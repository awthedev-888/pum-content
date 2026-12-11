import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  GitHubAlertClient, reconcileHealthAlerts, reconcileWorkflowAlert, runAlertNotifier,
} from '../scripts/notify-pum-alerts.mjs';

const repository = 'awthedev-888/pum-content';
const api = `https://api.github.com/repos/${repository}`;
const owner = { login: 'awthedev-888', type: 'User' };
const bot = { login: 'github-actions[bot]', type: 'Bot' };
const now = new Date('2026-12-14T02:45:00.000Z');
const closesAt = new Date('2027-04-30T02:00:00.000Z');

function report(incidents = [], complete = true) {
  return {
    schemaVersion: 2, campaignId: 'pum-instagram-2026', checkedAt: now.toISOString(),
    windowClosed: false, complete, incidents, successes: [],
    metrics: { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 },
  };
}
const disconnected = { key: 'buffer_disconnected', code: 'buffer_disconnected' };
const unavailable = { key: 'monitor_unavailable', code: 'monitor_unavailable' };
const disconnectMarker = '<!-- pum-cloud-alert:v1 health buffer_disconnected -->';
const postSent = { key: 'post_sent:01', code: 'post_sent', postId: '01', dueAt: '2026-12-14T02:00:00.000Z' };
const roundQueued = { key: 'round_queued:2', code: 'round_queued', round: 2 };
const postSentMarker = '<!-- pum-cloud-alert:v1 success post_sent:01 -->';
const roundQueuedMarker = '<!-- pum-cloud-alert:v1 success round_queued:2 -->';

function successReport(options = {}) {
  return {
    ...report(), successes: [postSent],
    metrics: { inspectedPosts: 1, matchedPosts: 1, duePosts: 1, sentPosts: 1 },
    ...options,
  };
}

function sentEvents(count) {
  const day = 24 * 60 * 60 * 1000;
  return Array.from({ length: count }, (_, index) => {
    const postId = String(index + 1).padStart(2, '0');
    const dueAt = new Date(Date.parse(postSent.dueAt) + (7 * Math.floor(index / 2) + 3 * (index % 2)) * day).toISOString();
    return { key: `post_sent:${postId}`, code: 'post_sent', postId, dueAt };
  });
}

function issue(number, body, { state = 'open', user = bot, assignees = [owner], ...extra } = {}) {
  return {
    number, body, state, user, assignees, title: 'PUM alert',
    closed_at: state === 'closed' ? '2026-12-13T02:45:00Z' : null,
    html_url: `https://github.com/${repository}/issues/${number}`, ...extra,
  };
}

function github({
  pages = [[]], omitAssignment = false, failWrite = false, failReopen = 0,
  failClose = 0, loseCreateResponse = 0, loseCloseResponse = 0,
  loseCommentResponse = () => false, loseBodyResponse = () => false,
} = {}) {
  const issues = pages.map(page => page.map(item => structuredClone(item)));
  const comments = new Map();
  const requests = [];
  const fetchImpl = async (input, init) => {
    const url = new URL(input);
    const body = init.body ? JSON.parse(init.body) : undefined;
    requests.push({ url, ...init, body });
    assert.equal(url.origin, 'https://api.github.com');
    assert.ok(url.pathname.startsWith(`/repos/${repository}/issues`));
    assert.equal(init.headers.Authorization, 'Bearer fixture-token');
    assert.equal(init.headers['X-GitHub-Api-Version'], '2026-03-10');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);

    if (failWrite && init.method !== 'GET') throw new Error('remote secret fixture');
    const page = Number(url.searchParams.get('page') ?? 1);
    const relative = url.pathname.slice(`/repos/${repository}/issues`.length);
    if (relative === '' && init.method === 'GET') {
      assert.equal(url.searchParams.get('state'), 'all');
      const link = page < issues.length ? `<${api}/issues?state=all&per_page=100&page=${page + 1}>; rel="next"` : '';
      return Response.json(issues[page - 1], { headers: { Link: link } });
    }
    if (relative === '' && init.method === 'POST') {
      const created = issue(10 + issues.flat().length, body.body, {
        title: body.title, assignees: omitAssignment ? [] : [owner],
      });
      issues.at(-1).push(created);
      if (loseCreateResponse > 0) {
        loseCreateResponse -= 1;
        throw new Error('fixture create response lost');
      }
      return Response.json(created, { status: 201 });
    }
    const match = /^\/(\d+)(\/comments)?$/.exec(relative);
    assert.ok(match);
    const number = Number(match[1]);
    const item = issues.flat().find(existing => existing.number === number);
    assert.ok(item);
    if (match[2]) {
      const existingComments = comments.get(number) ?? [];
      if (init.method === 'GET') return Response.json(existingComments);
      assert.equal(init.method, 'POST');
      const created = { id: existingComments.length + 1, body: body.body, user: bot };
      comments.set(number, [...existingComments, created]);
      if (loseCommentResponse(created)) throw new Error('fixture comment response lost');
      return Response.json(created, { status: 201 });
    }
    assert.equal(init.method, 'PATCH');
    if (body.state === 'open' && failReopen > 0) {
      failReopen -= 1;
      throw new Error('fixture reopen request lost');
    }
    if (body.state === 'closed' && failClose > 0) {
      failClose -= 1;
      throw new Error('fixture close request lost');
    }
    if (body.state) {
      item.state = body.state;
      item.closed_at = body.state === 'closed' ? '2026-12-14T02:45:00Z' : null;
    }
    if (body.assignees && !omitAssignment) item.assignees = [owner];
    if (Object.hasOwn(body, 'body')) {
      item.body = body.body;
      if (loseBodyResponse(item)) throw new Error('fixture issue body response lost');
    }
    if (body.state === 'closed' && loseCloseResponse > 0) {
      loseCloseResponse -= 1;
      throw new Error('fixture close response lost');
    }
    return Response.json(item);
  };
  return { fetchImpl, issues, comments, requests, writes: () => requests.filter(request => request.method !== 'GET') };
}

function makeClient(GitHubAlertClient, fixture, options) {
  return new GitHubAlertClient({ token: 'fixture-token', fetchImpl: fixture.fetchImpl, clock: () => now, ...options });
}

function event({
  id = 1100, run_number = 10, run_attempt = 1, name = 'PUM Buffer Mondays',
  conclusion = 'failure', ...extra
} = {}) {
  return {
    action: 'completed', repository: { full_name: repository },
    workflow_run: {
      id, run_number, run_attempt, name, conclusion, status: 'completed',
      event: 'schedule', head_branch: 'main',
      head_repository: { full_name: repository }, repository: { full_name: repository },
      ...extra,
    },
  };
}

function env(extra = {}) {
  return {
    PUM_ALERT_MODE: 'health', PUM_HEALTH_JOB_RESULT: 'success', PUM_ALERT_DRY_RUN: 'false',
    GITHUB_REPOSITORY: repository, GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'schedule',
    GITHUB_TOKEN: 'fixture-token', GITHUB_RUN_ID: '9999', GITHUB_RUN_ATTEMPT: '1',
    PUM_HEALTH_PRODUCING_ATTEMPT: '1', ...extra,
  };
}

async function jsonFixture(t, data) {
  const dir = await mkdtemp(join(tmpdir(), 'pum-alert-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'fixture.json');
  await writeFile(path, JSON.stringify(data));
  return path;
}

test('opens one issue in the fixed repository assigned to and mentioning the owner', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);

  await reconcileHealthAlerts({ client, report: report([disconnected]), now });

  const [write] = fixture.writes();
  assert.equal(fixture.writes().length, 1);
  assert.equal(write.method, 'POST');
  assert.deepEqual(write.body.assignees, ['awthedev-888']);
  assert.match(write.body.body, /^<!-- pum-cloud-alert:v1 health buffer_disconnected -->\n/);
  assert.match(write.body.body, /@awthedev-888\b/);
});

test('delivers and closes a single assigned issue for each Buffer-confirmed post and round', async () => {
  const checkedAt = new Date('2027-01-14T02:45:00.000Z');
  const sent = sentEvents(10);
  const alreadyDelivered = sent.slice(1).map(({ key }, index) =>
    issue(index + 1, `<!-- pum-cloud-alert:v1 success ${key} -->`, { state: 'closed' }));
  const fixture = github({ pages: [alreadyDelivered] });
  const client = makeClient(GitHubAlertClient, fixture, { clock: () => checkedAt });
  const observed = successReport({
    checkedAt: checkedAt.toISOString(), successes: [...sent, roundQueued],
    metrics: { inspectedPosts: 20, matchedPosts: 20, duePosts: 10, sentPosts: 10 },
  });

  await reconcileHealthAlerts({ client, report: observed, now: checkedAt });

  const deliveredIssues = fixture.issues[0].slice(alreadyDelivered.length);
  assert.equal(deliveredIssues.length, 2);
  const [post, round] = deliveredIssues;
  assert.equal(post.body.split('\n')[0], postSentMarker);
  assert.equal(round.body.split('\n')[0], roundQueuedMarker);
  assert.match(post.title, /postingan 01.*terkirim/i);
  assert.match(post.body, /Buffer.*postingan 01.*terkirim/i);
  assert.match(post.body, /2026-12-14T02:00:00.000Z.*UTC/);
  assert.match(post.body, /Waktu pemeriksaan.*2027-01-14T02:45:00.000Z/i);
  assert.match(round.title, /putaran 2.*Buffer/i);
  assert.match(round.body, /Buffer.*10 postingan.*putaran 2/i);
  assert.match(round.body, /Waktu pemeriksaan.*2027-01-14T02:45:00.000Z/i);
  for (const delivered of [post, round]) {
    assert.equal(delivered.state, 'closed');
    assert.deepEqual(delivered.assignees, [owner]);
    assert.equal(delivered.body.match(/@awthedev-888\b/g)?.length, 1);
  }
  assert.deepEqual(fixture.writes().map(request => request.method), ['POST', 'PATCH', 'POST', 'PATCH']);
});

test('exact closed bot success markers prevent repeats across reports and issue pages', async () => {
  const fixture = github({ pages: [[], [issue(1, postSentMarker, { state: 'closed' })]] });
  const client = makeClient(GitHubAlertClient, fixture);

  await reconcileHealthAlerts({ client, report: successReport(), now });

  assert.equal(fixture.writes().length, 0);
  assert.equal(fixture.requests.length, 2);
});

test('human, pull request and misplaced success markers cannot suppress a real notification', async () => {
  const fixture = github({ pages: [[
    issue(1, postSentMarker, { user: owner }), issue(2, postSentMarker, { pull_request: {} }),
    issue(3, 'Catatan\n' + postSentMarker), issue(4, postSentMarker + ' '),
  ]] });

  await reconcileHealthAlerts({ client: makeClient(GitHubAlertClient, fixture), report: successReport(), now });

  assert.equal(fixture.issues[0][4].body.split('\n')[0], postSentMarker);
  assert.equal(fixture.issues[0][4].state, 'closed');
  assert.ok(fixture.issues[0].slice(0, 4).every(item => item.state === 'open'));
});

test('duplicate bot success markers fail safely after processing an independent health incident', async () => {
  const fixture = github({ pages: [[issue(1, postSentMarker), issue(2, postSentMarker, { state: 'closed' })]] });

  await assert.rejects(reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture), report: successReport({ incidents: [disconnected] }), now,
  }), /multiple bot issues.*success marker/i);

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.issues[0][1].state, 'closed');
  assert.equal(fixture.writes().length, 1);
  assert.equal(fixture.issues[0][2].body.split('\n')[0], disconnectMarker);
});

for (const [options, expectedState, expectedReplayWrites] of [
  [{ loseCreateResponse: 1 }, 'open', ['PATCH']],
  [{ failClose: 1 }, 'open', ['PATCH']],
  [{ loseCloseResponse: 1 }, 'closed', []],
]) {
  test(`a success scan recovers ${Object.keys(options)[0]} without a second notification`, async () => {
    const fixture = github(options);
    const client = makeClient(GitHubAlertClient, fixture);
    const input = { client, report: successReport(), now };

    await assert.rejects(reconcileHealthAlerts(input), /outcome is uncertain/i);
    const [delivered] = fixture.issues[0];
    assert.equal(delivered.state, expectedState);
    const writesBeforeReplay = fixture.writes().length;

    await reconcileHealthAlerts(input);
    await reconcileHealthAlerts(input);

    assert.deepEqual(fixture.writes().slice(writesBeforeReplay).map(request => request.method), expectedReplayWrites);
    assert.equal(fixture.issues[0].length, 1);
    assert.equal(delivered.state, 'closed');
    assert.equal(delivered.body.match(/@awthedev-888\b/g)?.length, 1);
    assert.equal(fixture.comments.size, 0);
  });
}

test('an open success is assigned before being closed without a duplicate mention', async () => {
  const fixture = github({ pages: [[issue(1, `${postSentMarker}\n\n@awthedev-888, Buffer mengonfirmasi postingan 01.`, { assignees: [] })]] });

  await reconcileHealthAlerts({ client: makeClient(GitHubAlertClient, fixture), report: successReport(), now });

  assert.deepEqual(fixture.writes().map(request => request.body), [
    { state: 'open', assignees: ['awthedev-888'] }, { state: 'closed', state_reason: 'completed' },
  ]);
  assert.equal(fixture.issues[0][0].body.match(/@awthedev-888\b/g)?.length, 1);
});

test('resolves an existing open success before creating a newly observed success', async () => {
  const checkedAt = new Date('2026-12-17T02:45:00.000Z');
  const fixture = github({ pages: [[issue(1, `${postSentMarker}\n\n@awthedev-888, Buffer mengonfirmasi postingan 01.`)]] });
  const second = { ...postSent, key: 'post_sent:02', postId: '02', dueAt: '2026-12-17T02:00:00.000Z' };

  await reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture, { clock: () => checkedAt }), now: checkedAt,
    report: successReport({ checkedAt: checkedAt.toISOString(), successes: [second, postSent],
      metrics: { inspectedPosts: 2, matchedPosts: 2, duePosts: 2, sentPosts: 2 } }),
  });

  assert.deepEqual(fixture.writes().map(({ method }) => method), ['PATCH', 'POST', 'PATCH']);
  assert.ok(fixture.writes()[0].url.pathname.endsWith('/issues/1'));
});

test('leaves a new success issue open when GitHub omits the owner assignment', async () => {
  const fixture = github({ omitAssignment: true });

  await assert.rejects(reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture), report: successReport(), now,
  }), /assignment.*not.*confirmed/i);

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.issues[0][0].body.split('\n')[0], postSentMarker);
  assert.deepEqual(fixture.writes().map(request => request.method), ['POST']);
});

test('a full campaign can backfill its 43 success notifications alongside failure recovery', async () => {
  const checkedAt = new Date('2027-04-29T02:45:00.000Z');
  const sent = sentEvents(40);
  const fixture = github({ pages: [sent.map(({ postId }, index) => issue(index + 1, `<!-- pum-cloud-alert:v1 health post_unconfirmed:${postId} -->`)), []] });
  const client = makeClient(GitHubAlertClient, fixture, { clock: () => checkedAt });
  const rounds = [roundQueued, { ...roundQueued, key: 'round_queued:3', round: 3 }, { ...roundQueued, key: 'round_queued:4', round: 4 }];

  await reconcileHealthAlerts({ client, now: checkedAt, report: successReport({
    checkedAt: checkedAt.toISOString(), successes: [...sent, ...rounds],
    metrics: { inspectedPosts: 40, matchedPosts: 40, duePosts: 40, sentPosts: 40 },
  }) });

  assert.equal(fixture.issues[1].length, 43);
  assert.ok(fixture.issues.flat().every(item => item.state === 'closed'));
  assert.ok(fixture.requests.length <= 160);
});

test('paginates through closed and open issues before reconciling and ignores PRs and imitation markers', async () => {
  const fixture = github({ pages: [
    [issue(1, disconnectMarker, { user: owner }), issue(2, disconnectMarker, { pull_request: {} }),
      issue(3, 'Human prose\n' + disconnectMarker), issue(4, disconnectMarker.replace(':v1', ':v2'))],
    [issue(5, disconnectMarker)],
  ] });
  const client = makeClient(GitHubAlertClient, fixture);

  await reconcileHealthAlerts({ client, report: report([disconnected]), now });
  assert.equal(fixture.writes().length, 0);
  await reconcileHealthAlerts({ client, report: report(), now });
  assert.equal(fixture.issues[1][0].state, 'closed');
  assert.ok(fixture.issues[0].every(item => item.state === 'open'));
});

test('reopens a recurring health incident and mentions the owner once while it persists', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker, { state: 'closed' })]] });
  const client = makeClient(GitHubAlertClient, fixture);

  await reconcileHealthAlerts({ client, report: report([disconnected]), now });
  await reconcileHealthAlerts({ client, report: report([disconnected]), now });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.comments.get(1).length, 1);
  assert.match(fixture.comments.get(1)[0].body, /@awthedev-888\b/);
  assert.equal(fixture.writes().length, 2);
});

test('incomplete health creates an unavailability issue and preserves other open health incidents', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  await reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture), report: report([unavailable], false), now,
  });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.issues[0].length, 2);
  assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
});

test('a trusted invalid report becomes a fixed unavailability alert without remote or local text', async t => {
  const path = await jsonFixture(t, { ...report(), unexpected: 'sensitive fixture text' });
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  await runAlertNotifier({ env: env({ PUM_HEALTH_REPORT: path }), fetchImpl: fixture.fetchImpl, now });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.issues[0].length, 2);
  assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
  assert.doesNotMatch(fixture.issues[0][1].body, /sensitive fixture text/);
});

test('an unavailable health job overrides its healthy-looking report', async t => {
  const path = await jsonFixture(t, report());
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  await runAlertNotifier({
    env: env({ PUM_HEALTH_REPORT: path, PUM_HEALTH_JOB_RESULT: 'failure' }),
    fetchImpl: fixture.fetchImpl, now,
  });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
});

test('does not blindly retry an uncertain write or expose its raw error', async () => {
  const fixture = github({ failWrite: true });

  await assert.rejects(
    reconcileHealthAlerts({ client: makeClient(GitHubAlertClient, fixture), report: report([disconnected]), now }),
    error => /uncertain/i.test(error.message) && !/remote secret|fixture-token/.test(error.message),
  );
  assert.equal(fixture.writes().length, 1);
});

test('does not treat an unverified owner assignment as successful delivery', async () => {
  const fixture = github({ omitAssignment: true });

  await assert.rejects(
    reconcileHealthAlerts({ client: makeClient(GitHubAlertClient, fixture), report: report([disconnected]), now }),
    /assignment.*not.*confirmed/i,
  );
  assert.equal(fixture.writes().length, 1);
});

test('declines all writes when the GitHub request budget prevents a complete issue lookup', async () => {
  const fixture = github({ pages: [[], []] });
  const client = makeClient(GitHubAlertClient, fixture, { maxRequests: 1 });

  await assert.rejects(reconcileHealthAlerts({ client, report: report([disconnected]), now }), /budget/i);

  assert.equal(fixture.writes().length, 0);
  assert.equal(fixture.requests.length, 1);
});

test('rejects a foreign pagination link without forwarding credentials or creating an issue', async () => {
  let requests = 0;
  const client = new GitHubAlertClient({
    token: 'fixture-token', clock: () => now,
    fetchImpl: async () => {
      requests += 1;
      return Response.json([], { headers: { Link: '<https://example.com/issues?page=2>; rel="next"' } });
    },
  });

  await assert.rejects(reconcileHealthAlerts({ client, report: report([disconnected]), now }), /pagination/i);

  assert.equal(requests, 1);
});

test('only one owner mention per failing run, including a replay with a higher attempt', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });

  await reconcile(event());
  await reconcile(event());
  await reconcile(event({ id: 1200, run_number: 11, conclusion: 'timed_out' }));
  await reconcile(event({ id: 1200, run_number: 11, run_attempt: 2, conclusion: 'failure' }));

  const [incident] = fixture.issues[0];
  assert.equal(fixture.issues[0].length, 1);
  assert.match(incident.body, /@awthedev-888\b/);
  assert.match(incident.body, /actions\/runs\/1100/);
  const mentions = fixture.comments.get(incident.number);
  assert.equal(mentions.length, 1);
  assert.match(mentions[0].body, /@awthedev-888\b/);
  assert.match(mentions[0].body, /kehabisan waktu/);
  assert.match(mentions[0].body, /actions\/runs\/1200/);
});

test('startup failure and action required keep their distinct meanings', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);
  await reconcileWorkflowAlert({ client, event: event({ conclusion: 'startup_failure' }), now, currentRunId: '9999' });
  await reconcileWorkflowAlert({
    client, event: event({ name: 'PUM Health Monitor', id: 1200, conclusion: 'action_required' }),
    now, currentRunId: '9999',
  });
  assert.match(fixture.issues[0][0].body, /gagal dimulai/);
  assert.match(fixture.issues[0][1].body, /memerlukan tindakan/);
});

test('only newer successes close the matching workflow issue and a recovered event does not reopen it', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });

  await reconcile(event());
  await reconcile(event({ name: 'PUM Health Monitor', id: 1200 }));
  const [, publisher, healthWorkflow] = fixture.issues[0];
  await reconcile(event({ id: 1000, run_number: 9, conclusion: 'success' }));
  assert.equal(publisher.state, 'open');
  await reconcile(event({ id: 1300, run_number: 11, conclusion: 'success' }));
  assert.equal(publisher.state, 'closed');
  await reconcile(event());
  assert.equal(publisher.state, 'closed');
  assert.equal(healthWorkflow.state, 'open');
  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.comments.get(publisher.number).filter(comment => comment.body.includes('@awthedev-888')).length, 0);
});

test('rejects foreign, self, incomplete, unsupported and untrusted workflow events before GitHub access', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);
  const rejectedEvents = [
    { ...event(), action: 'requested' },
    { ...event(), repository: { full_name: 'another/pum-content' } },
    event({ head_repository: { full_name: 'another/pum-content' } }),
    event({ repository: { full_name: 'another/pum-content' } }),
    event({ head_branch: 'feature-x' }), event({ name: 'PUM Workflow Alerts' }),
    event({ id: 9999 }), event({ event: 'pull_request' }), event({ event: 'push' }),
    event({ status: 'in_progress' }), event({ conclusion: 'neutral' }), event({ conclusion: 'time_out' }),
  ];
  for (const source of rejectedEvents) await reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
  assert.equal(fixture.requests.length, 0);
});

test('health dry-run defaults to no GitHub reads or writes, even with a real incident report', async t => {
  const path = await jsonFixture(t, report([disconnected]));
  const fixture = github();

  await runAlertNotifier({ env: env({ PUM_HEALTH_REPORT: path, PUM_ALERT_DRY_RUN: undefined }), fetchImpl: fixture.fetchImpl, now });

  assert.equal(fixture.requests.length, 0);
});

test('health dry-run reports verified success keys without contacting GitHub', async t => {
  const fixture = github();
  const path = await jsonFixture(t, successReport({ incidents: [disconnected] }));

  const result = await runAlertNotifier({
    env: env({ PUM_HEALTH_REPORT: path, PUM_ALERT_DRY_RUN: 'true', GITHUB_TOKEN: undefined }),
    fetchImpl: fixture.fetchImpl, now,
  });

  assert.deepEqual(result, {
    status: 'dry-run', complete: true, incidentKeys: ['buffer_disconnected'], successKeys: ['post_sent:01'],
  });
  assert.equal(fixture.requests.length, 0);
});

test('untrusted success evidence leaves existing success issues untouched and emits no new successes', async () => {
  const failures = [
    { checkedAt: '2026-12-14T02:14:59.999Z' }, { checkedAt: '2026-12-14T02:50:00.001Z' },
    { complete: false, incidents: [unavailable] }, { schemaVersion: 1 },
    { successes: [{ ...postSent, dueAt: '2026-12-15T02:00:00.000Z' }] },
    { successes: [roundQueued], metrics: report().metrics },
  ];
  for (const invalid of failures) {
    const fixture = github({ pages: [[issue(1, postSentMarker)]] });
    await reconcileHealthAlerts({
      client: makeClient(GitHubAlertClient, fixture), report: successReport(invalid), now,
    });
    assert.equal(fixture.issues[0][0].state, 'open');
    assert.equal(fixture.writes().length, 1);
    assert.match(fixture.writes()[0].body.body, /health monitor_unavailable -->/);
  }
});

test('the new campaign cutoff prevents a real success at expiry', async () => {
  const fixture = github();
  const result = await reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture, { clock: () => closesAt }), now: closesAt,
    report: successReport({ checkedAt: new Date(closesAt - 1).toISOString() }),
  });
  assert.deepEqual(result, { status: 'expired' });
  assert.equal(fixture.requests.length, 0);
});

test('a success observation timestamped at closure is rejected before the current clock reaches closure', async () => {
  const fixture = github();
  const justBeforeClosure = new Date(closesAt - 1);
  await reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture, { clock: () => justBeforeClosure }), now: justBeforeClosure,
    report: successReport({ checkedAt: closesAt.toISOString() }),
  });

  assert.equal(fixture.writes().length, 1);
  assert.match(fixture.writes()[0].body.body, /health monitor_unavailable -->/);
});

test('a writer-only rerun cannot use a prior attempt to deliver a confirmed success', async t => {
  const fixture = github();
  const path = await jsonFixture(t, successReport());
  const input = { env: env({ PUM_HEALTH_REPORT: path, GITHUB_RUN_ATTEMPT: '2' }), fetchImpl: fixture.fetchImpl, now };

  await assert.rejects(runAlertNotifier(input), /fresh health observation required/i);
  assert.equal(fixture.requests.length, 0);

  await runAlertNotifier({ ...input, env: { ...input.env, PUM_HEALTH_PRODUCING_ATTEMPT: '2' } });
  assert.equal(fixture.issues[0][0].body.split('\n')[0], postSentMarker);
  assert.equal(fixture.issues[0][0].state, 'closed');
});

test('campaign closure skips all GitHub activity and leaves open incidents unresolved', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  for (const mode of ['health', 'workflow']) {
    await runAlertNotifier({
      env: env({ PUM_ALERT_MODE: mode, GITHUB_EVENT_NAME: 'workflow_dispatch', PUM_ALERT_TEST: 'true' }),
      fetchImpl: fixture.fetchImpl, now: closesAt,
    });
  }
  assert.equal(fixture.requests.length, 0);
  assert.equal(fixture.issues[0][0].state, 'open');
});

test('only an explicit live main-branch dispatch creates and closes an unmistakable test issue', async () => {
  const fixture = github();
  const testEnv = env({ PUM_ALERT_TEST: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' });

  for (const untrusted of [
    { PUM_ALERT_DRY_RUN: 'true' }, { GITHUB_EVENT_NAME: 'schedule' },
    { GITHUB_REF: 'refs/heads/review' }, { GITHUB_REPOSITORY: 'foreign/pum-content' },
  ]) await runAlertNotifier({ env: { ...testEnv, ...untrusted }, fetchImpl: fixture.fetchImpl, now });
  assert.equal(fixture.requests.length, 0);

  const input = { env: testEnv, fetchImpl: fixture.fetchImpl, now };
  const result = await runAlertNotifier(input);
  await runAlertNotifier(input);

  assert.equal(fixture.issues[0].length, 1);
  const [issue] = fixture.issues[0];
  assert.equal(issue.state, 'closed');
  assert.match(issue.title, /uji notifikasi/i);
  assert.match(issue.body, /@awthedev-888\b/);
  assert.match(issue.body, /uji pengiriman/i);
  assert.doesNotMatch(issue.body, /workflow .*gagal|terputus/i);
  assert.equal(result.issueUrl, 'https://github.com/awthedev-888/pum-content/issues/10');
});

test('a delivery test with unverified assignment does not claim success or close its issue', async () => {
  const fixture = github({ omitAssignment: true });

  await assert.rejects(runAlertNotifier({
    env: env({ PUM_ALERT_TEST: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' }),
    fetchImpl: fixture.fetchImpl, now,
  }), /assignment.*not.*confirmed/i);

  assert.equal(fixture.writes().length, 1);
  assert.equal(fixture.issues[0][0].state, 'open');
});

test('explicit success-format delivery tests have their own run marker and never emit real success', async t => {
  const fixture = github();
  const path = await jsonFixture(t, successReport());
  const testEnv = env({ PUM_ALERT_TEST: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', PUM_HEALTH_REPORT: path });
  await runAlertNotifier({ env: testEnv, fetchImpl: fixture.fetchImpl, now });
  const input = { env: { ...testEnv, PUM_ALERT_TEST_KIND: 'success' }, fetchImpl: fixture.fetchImpl, now };

  for (const untrusted of [{ PUM_ALERT_DRY_RUN: 'true' }, { GITHUB_EVENT_NAME: 'schedule' }]) {
    const requestCount = fixture.requests.length;
    await runAlertNotifier({ ...input, env: { ...input.env, ...untrusted } });
    assert.equal(fixture.requests.length, requestCount);
  }
  const result = await runAlertNotifier(input);
  await runAlertNotifier(input);

  const [generic, delivered] = fixture.issues[0];
  assert.equal(fixture.issues[0].length, 2);
  assert.equal(generic.body.split('\n')[0], '<!-- pum-cloud-alert:v1 test 9999 -->');
  assert.equal(delivered.body.split('\n')[0], '<!-- pum-cloud-alert:v1 test-success 9999 -->');
  assert.match(delivered.title, /uji.*keberhasilan/i);
  assert.match(delivered.body, /@awthedev-888\b/);
  assert.doesNotMatch(delivered.body, /post_sent|round_queued/);
  assert.deepEqual(delivered.assignees, [owner]);
  assert.equal(delivered.state, 'closed');
  assert.equal(result.issueUrl, `https://github.com/${repository}/issues/${delivered.number}`);
});

test('manual post and round simulations deliver distinct assigned and closed test issues once per run', async t => {
  const fixture = github();
  const path = await jsonFixture(t, successReport());
  const testEnv = env({ PUM_ALERT_TEST: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', PUM_HEALTH_REPORT: path });
  const formats = [
    ['post-success', /uji.*post terbit/i],
    ['round-success', /uji.*putaran/i],
  ];
  for (const [kind, title] of formats) {
    const input = { env: { ...testEnv, PUM_ALERT_TEST_KIND: kind }, fetchImpl: fixture.fetchImpl, now };
    const requestCount = fixture.requests.length;
    for (const untrusted of [{ PUM_ALERT_DRY_RUN: 'true' }, { GITHUB_EVENT_NAME: 'schedule' }]) {
      await runAlertNotifier({ ...input, env: { ...input.env, ...untrusted } });
    }
    assert.equal(fixture.requests.length, requestCount);

    const result = await runAlertNotifier(input);
    await runAlertNotifier(input);
    const delivered = fixture.issues[0].at(-1);

    assert.equal(result.status, 'delivery-test');
    assert.equal(delivered.body.split('\n')[0], `<!-- pum-cloud-alert:v1 test-${kind} 9999 -->`);
    assert.match(delivered.title, title);
    assert.match(delivered.body, /simulasi/i);
    assert.match(delivered.body, /@awthedev-888\b/);
    assert.doesNotMatch(delivered.body, /post_sent|round_queued/);
    assert.deepEqual(delivered.assignees, [owner]);
    assert.equal(delivered.state, 'closed');
    assert.equal(result.issueUrl, `https://github.com/${repository}/issues/${delivered.number}`);
  }

  assert.equal(fixture.issues[0].length, 2);
  assert.deepEqual(fixture.writes().map(({ method }) => method), ['POST', 'PATCH', 'POST', 'PATCH']);
});

test('an unknown live delivery test kind is rejected before any GitHub request', async () => {
  const fixture = github();
  await assert.rejects(runAlertNotifier({
    env: env({ PUM_ALERT_TEST: 'true', PUM_ALERT_TEST_KIND: 'unknown', GITHUB_EVENT_NAME: 'workflow_dispatch' }),
    fetchImpl: fixture.fetchImpl, now,
  }), /invalid PUM alert test kind/i);
  assert.equal(fixture.requests.length, 0);
});

test('the listener CLI facade consumes its own webhook payload with a fixed target and owner', async t => {
  const path = await jsonFixture(t, event({ event: 'workflow_dispatch', html_url: 'https://untrusted.example' }));
  const fixture = github();

  await runAlertNotifier({
    env: env({ PUM_ALERT_MODE: 'workflow', GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: path }),
    fetchImpl: fixture.fetchImpl, now,
  });

  assert.equal(fixture.issues[0].length, 1);
  assert.match(fixture.issues[0][0].body, /https:\/\/github.com\/awthedev-888\/pum-content\/actions\/runs\/1100/);
  assert.doesNotMatch(fixture.issues[0][0].body, /untrusted/);
});

test('stale and implausibly future health reports alert unavailability without closing prior incidents', async () => {
  for (const checkedAt of ['2026-12-14T02:14:59.999Z', '2026-12-14T02:50:00.001Z']) {
    const fixture = github({ pages: [[issue(1, disconnectMarker)]] });
    await reconcileHealthAlerts({
      client: makeClient(GitHubAlertClient, fixture), report: { ...report(), checkedAt }, now,
    });

    assert.equal(fixture.issues[0][0].state, 'open');
    assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
  }
});

test('reports on the freshness boundaries can close prior health incidents', async () => {
  for (const checkedAt of ['2026-12-14T02:15:00.000Z', '2026-12-14T02:50:00.000Z']) {
    const fixture = github({ pages: [[issue(1, disconnectMarker)]] });
    await reconcileHealthAlerts({
      client: makeClient(GitHubAlertClient, fixture), report: { ...report(), checkedAt }, now,
    });

    assert.equal(fixture.issues[0].length, 1);
    assert.equal(fixture.issues[0][0].state, 'closed');
  }
});

test('an oversized GitHub issue page fails before any writes and hides its raw contents', async () => {
  const methods = [];
  const client = new GitHubAlertClient({
    token: 'fixture-token', clock: () => now,
    fetchImpl: async (_url, init) => {
      methods.push(init.method);
      return Response.json([issue(1, 'fixture-secret'.repeat(400_000))]);
    },
  });

  await assert.rejects(
    reconcileHealthAlerts({ client, report: report([disconnected]), now }),
    error => /read failed or exceeded its limits/.test(error.message) && !error.message.includes('fixture-secret'),
  );
  assert.deepEqual(methods, ['GET']);
});

test('the deadline is enforced again before each request in an in-progress reconciliation', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });
  const moments = [new Date(closesAt - 1), closesAt];
  const client = makeClient(GitHubAlertClient, fixture, { clock: () => moments.shift() });

  await assert.rejects(
    reconcileHealthAlerts({ client, report: { ...report(), checkedAt: new Date(closesAt - 1).toISOString() }, now: new Date(closesAt - 1) }),
    /campaign window closed/i,
  );
  assert.equal(fixture.requests.length, 1);
  assert.equal(fixture.issues[0][0].state, 'open');
});

test('a later reconciliation finishes a lost health reopen without posting a second recurrence mention', async () => {
  const fixture = github({
    pages: [[issue(1, disconnectMarker, { state: 'closed' })]], failReopen: 1,
  });
  const input = {
    client: makeClient(GitHubAlertClient, fixture), report: report([disconnected]), now,
  };

  await assert.rejects(reconcileHealthAlerts(input), /uncertain/);
  assert.equal(fixture.issues[0][0].state, 'closed');
  assert.equal(fixture.comments.get(1)?.length, 1);

  await reconcileHealthAlerts(input);
  assert.equal(fixture.issues[0][0].state, 'open');
  assert.equal(fixture.comments.get(1).length, 1);
});

test('a replay finishes a lost workflow reopen without repeating the failing-run mention', async () => {
  const fixture = github({ failReopen: 1 });
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
  await reconcile(event());
  await reconcile(event({ id: 1200, run_number: 11, conclusion: 'success' }));
  const nextFailure = event({ id: 1300, run_number: 12 });

  await assert.rejects(reconcile(nextFailure), /uncertain/);
  const [incident] = fixture.issues[0];
  assert.equal(incident.state, 'closed');
  assert.equal(fixture.comments.get(incident.number).filter(comment => comment.body.includes('@awthedev-888')).length, 1);

  await reconcile(nextFailure);
  assert.equal(incident.state, 'open');
  assert.equal(fixture.comments.get(incident.number).filter(comment => comment.body.includes('@awthedev-888')).length, 1);
});

test('reconciliation repairs an omitted assignment on an existing active health issue without a repeat mention', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker, { assignees: [] })]] });

  await reconcileHealthAlerts({
    client: makeClient(GitHubAlertClient, fixture), report: report([disconnected]), now,
  });

  assert.deepEqual(fixture.issues[0][0].assignees, [owner]);
  assert.equal(fixture.comments.size, 0);
});

test('the listener CLI reports the GitHub timed_out conclusion as a timeout', async t => {
  const path = await jsonFixture(t, event({ conclusion: 'timed_out' }));
  const fixture = github();

  await runAlertNotifier({
    env: env({ PUM_ALERT_MODE: 'workflow', GITHUB_EVENT_NAME: 'workflow_run', GITHUB_EVENT_PATH: path }),
    fetchImpl: fixture.fetchImpl, now,
  });

  const [incident] = fixture.issues[0];
  assert.ok(incident, 'a completed GitHub timeout should alert');
  assert.match(incident.body, /eksekusi \*\*PUM Buffer Mondays\*\* kehabisan waktu/);
});

test('a later failed attempt reopens a recovered workflow issue without mentioning the owner again', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
  const recovered = event({ run_attempt: 2, conclusion: 'success' });
  const failedAgain = event({ run_attempt: 3 });

  await reconcile(event());
  await reconcile(recovered);
  const [incident] = fixture.issues[0];
  assert.equal(incident.state, 'closed');

  await reconcile(failedAgain);
  assert.equal(incident.state, 'open');
  const comments = fixture.comments.get(incident.number);
  assert.equal(comments.length, 1, 'only the preceding recovery should have posted a comment');
  assert.match(comments[0].body, /pum-cloud-alert-run:v1 success 1100 10 2/);
  assert.match(incident.body, /pum-cloud-alert-attempt:v1 1100 10 3/);
  await reconcile(failedAgain);
  await reconcile(recovered);
  assert.equal(incident.state, 'open');
  assert.equal(fixture.comments.get(incident.number).length, comments.length);

  await reconcile(event({ run_attempt: 4, conclusion: 'success' }));
  assert.equal(incident.state, 'closed');
});

for (const lost of ['reopen request', 'issue body response']) {
  test(`the same-run failure replay completes a lost ${lost} without a second attempt marker`, async () => {
    const fixture = github({
      failReopen: lost === 'reopen request' ? 1 : 0,
      loseBodyResponse: issue => lost === 'issue body response' && issue.body.includes('pum-cloud-alert-attempt:v1 1100 10 3'),
    });
    const client = makeClient(GitHubAlertClient, fixture);
    const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
    await reconcile(event());
    await reconcile(event({ run_attempt: 2, conclusion: 'success' }));
    const [incident] = fixture.issues[0];
    const failedAgain = event({ run_attempt: 3 });

    await assert.rejects(reconcile(failedAgain), /uncertain/);
    assert.equal(incident.state, 'closed');
    assert.equal(fixture.comments.get(incident.number).length, 1);
    assert.match(incident.body, /pum-cloud-alert-attempt:v1 1100 10 3/);

    await reconcile(failedAgain);
    assert.equal(incident.state, 'open');
    assert.equal(fixture.comments.get(incident.number).length, 1);
    assert.equal(fixture.writes().filter(write => Object.hasOwn(write.body, 'body') && write.method === 'PATCH').length, 1);
    assert.ok(fixture.comments.get(incident.number).every(comment => !comment.body.includes('@awthedev-888')));
  });
}

test('a writer-only rerun cannot reconcile an older report after a new observation opened an incident', async t => {
  const newer = await jsonFixture(t, { ...report([disconnected]), checkedAt: '2026-12-14T02:44:00.000Z' });
  const older = await jsonFixture(t, { ...report(), checkedAt: '2026-12-14T02:40:00.000Z' });
  const fixture = github();
  const configure = (path, current, producer) => ({
    env: env({ PUM_HEALTH_REPORT: path, GITHUB_RUN_ATTEMPT: current, PUM_HEALTH_PRODUCING_ATTEMPT: producer }),
    fetchImpl: fixture.fetchImpl, now,
  });

  await runAlertNotifier(configure(newer, '2', '2'));
  const [incident] = fixture.issues[0];
  assert.equal(incident.state, 'open');
  const count = fixture.requests.length;

  await assert.rejects(runAlertNotifier(configure(older, '2', '1')), /fresh health observation required.*rerun all health jobs/i);
  assert.equal(fixture.requests.length, count);
  assert.equal(incident.state, 'open');

  const fresh = await jsonFixture(t, report());
  await runAlertNotifier(configure(fresh, '3', '3'));
  assert.equal(incident.state, 'closed');
});

test('live successful health artifacts require two matching positive attempt values', async t => {
  const path = await jsonFixture(t, report([disconnected]));
  const fixture = github();
  for (const [current, producer] of [['0', '0'], ['02', '02'], ['2', undefined], [undefined, undefined]]) {
    await assert.rejects(runAlertNotifier({
      env: env({ PUM_HEALTH_REPORT: path, GITHUB_RUN_ATTEMPT: current, PUM_HEALTH_PRODUCING_ATTEMPT: producer }),
      fetchImpl: fixture.fetchImpl, now,
    }), /fresh health observation required.*rerun all health jobs/i);
  }
  assert.equal(fixture.requests.length, 0);
});

test('a missing current-attempt report can still alert monitoring unavailability', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  await runAlertNotifier({
    env: env({ GITHUB_RUN_ATTEMPT: '2', PUM_HEALTH_PRODUCING_ATTEMPT: '2' }),
    fetchImpl: fixture.fetchImpl, now,
  });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
});

test('repeated failures within one already reported run preserve the issue text and add no comments', async () => {
  const fixture = github();
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
  await reconcile(event());
  const [incident] = fixture.issues[0];
  incident.body += '\n\nCatatan pemilik isu.\n';
  const original = incident.body;

  await reconcile(event({ run_attempt: 2 }));
  await reconcile(event({ run_attempt: 3 }));
  await reconcile(event({ run_attempt: 2 }));

  assert.equal(incident.state, 'open');
  assert.equal(fixture.comments.get(incident.number)?.length ?? 0, 0);
  assert.match(incident.body, /pum-cloud-alert-attempt:v1 1100 10 3/);
  assert.equal(incident.body.replace(/^<!-- pum-cloud-alert-attempt:v1 [^\n]+ -->\n/m, ''), original);
  assert.equal(fixture.writes().filter(write => write.method === 'PATCH').length, 2);
});

test('a persisted new-run failure comment with a lost response remains unique on replay', async () => {
  const fixture = github({ loseCommentResponse: comment => comment.body.includes('pum-cloud-alert-run:v1 failure 1300 12 1') });
  const client = makeClient(GitHubAlertClient, fixture);
  const reconcile = source => reconcileWorkflowAlert({ client, event: source, now, currentRunId: '9999' });
  await reconcile(event());
  const nextFailure = event({ id: 1300, run_number: 12 });

  await assert.rejects(reconcile(nextFailure), /uncertain/);
  await reconcile(nextFailure);

  const [incident] = fixture.issues[0];
  assert.equal(fixture.comments.get(incident.number).length, 1);
  assert.match(fixture.comments.get(incident.number)[0].body, /@awthedev-888/);
});

test('an old or unknown producer cannot create unavailability on a writer-only rerun with no parsed artifact', async () => {
  const fixture = github();
  for (const [jobResult, producer] of [['success', '1'], ['failure', '1'], ['success', undefined], ['failure', undefined]]) {
    await assert.rejects(runAlertNotifier({
      env: env({ PUM_HEALTH_JOB_RESULT: jobResult, PUM_HEALTH_PRODUCING_ATTEMPT: producer, GITHUB_RUN_ATTEMPT: '2' }),
      fetchImpl: fixture.fetchImpl, now,
    }), /fresh health observation required.*rerun all health jobs/i);
  }
  assert.equal(fixture.requests.length, 0);
});

test('a first-attempt producer failure without attempt output can alert unavailability', async () => {
  const fixture = github({ pages: [[issue(1, disconnectMarker)]] });

  await runAlertNotifier({
    env: env({ PUM_HEALTH_JOB_RESULT: 'failure', PUM_HEALTH_PRODUCING_ATTEMPT: '' }),
    fetchImpl: fixture.fetchImpl, now,
  });

  assert.equal(fixture.issues[0][0].state, 'open');
  assert.match(fixture.issues[0][1].body, /health monitor_unavailable -->/);
});

test('a first-attempt success without producer metadata cannot report unavailability', async () => {
  const fixture = github();

  await assert.rejects(runAlertNotifier({
    env: env({ PUM_HEALTH_PRODUCING_ATTEMPT: '' }), fetchImpl: fixture.fetchImpl, now,
  }), /fresh health observation required.*rerun all health jobs/i);

  assert.equal(fixture.requests.length, 0);
});

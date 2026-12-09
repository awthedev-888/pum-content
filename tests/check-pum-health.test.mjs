import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BufferClient, loadCampaign } from '../scripts/refill-pum-buffer.mjs';

const api = () => import('../scripts/check-pum-health.mjs');
const script = fileURLToPath(new URL('../scripts/check-pum-health.mjs', import.meta.url));
const channelId = '6a977f85065799be466f19c3';
const early = new Date('2026-12-08T00:35:00.000Z');
const deadline = new Date('2026-12-14T02:30:00.000Z');
const closed = new Date('2027-09-14T02:00:00.000Z');
const campaign = await loadCampaign();
const first = campaign.posts[0];
const sentinel = 'private-remote-message-or-token';

function channel(overrides = {}) {
  return {
    id: channelId,
    name: 'pum_indonesia',
    service: 'instagram',
    type: 'business',
    timezone: 'Asia/Makassar',
    isDisconnected: false,
    isLocked: false,
    isQueuePaused: false,
    allowedActions: ['manageUpdates'],
    ...overrides,
  };
}

function post(entry = first, overrides = {}) {
  return {
    id: 'buffer-' + entry.id,
    channelId,
    text: entry.text,
    dueAt: entry.dueAt,
    status: 'sent',
    schedulingType: 'automatic',
    assets: [{ id: 'asset-' + entry.id, mimeType: 'image/png', source: 'https://example.invalid/' + sentinel }],
    metadata: { type: 'post', shouldShareToFeed: true },
    ...overrides,
  };
}

function oldPost(overrides = {}) {
  return post(first, { id: 'unrelated', text: 'Unrelated previous campaign', dueAt: '2025-02-03T02:00:00Z', status: 'error', ...overrides });
}

function incidentKeys(report) {
  return report.incidents.map(({ key }) => key);
}

function assertUnavailable(report) {
  assert.equal(report.complete, false);
  assert.equal(report.windowClosed, false);
  assert.deepEqual(report.incidents, [{ key: 'monitor_unavailable', code: 'monitor_unavailable' }]);
  assert.ok(!JSON.stringify(report).includes(sentinel));
}

const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
const page = (nodes = [], hasNextPage = false, endCursor = null) => ({
  posts: { edges: nodes.map(node => ({ node })), pageInfo: { hasNextPage, endCursor } },
});

function transport(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    const request = JSON.parse(options.body);
    calls.push({ url, method: options.method, authorization: options.headers.Authorization, ...request });
    const reply = responses[calls.length - 1];
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : json({ data: reply });
  };
  return { calls, client: new BufferClient({ token: sentinel, fetchImpl }) };
}

const organizations = (...ids) => ({ account: { organizations: ids.map(id => ({ id })) } });
const channels = (...entries) => ({ channels: entries });

test('a missing first post becomes unconfirmed exactly 30 minutes after its scheduled time', async () => {
  const { evaluatePumHealth } = await api();
  const input = { campaign, channel: channel(), posts: [] };
  const before = evaluatePumHealth({ ...input, now: new Date('2026-12-14T02:29:59.999Z') });
  assert.equal(before.complete, true);
  assert.equal(before.metrics.duePosts, 1);
  assert.deepEqual(before.incidents, []);
  const report = evaluatePumHealth({ ...input, now: deadline });
  assert.equal(report.complete, true);
  assert.deepEqual(report.incidents, [{
    key: 'post_unconfirmed:01', code: 'post_unconfirmed', postId: '01', dueAt: '2026-12-14T02:00:00.000Z',
  }]);
  assert.deepEqual(report.metrics, { inspectedPosts: 0, matchedPosts: 0, duePosts: 1, sentPosts: 0 });
});

test('an exact scheduled or sending post remains unconfirmed when overdue', async () => {
  const { evaluatePumHealth } = await api();
  for (const status of ['scheduled', 'sending']) {
    const report = evaluatePumHealth({ campaign, channel: channel(), posts: [post(first, { status })], now: deadline });
    assert.deepEqual(incidentKeys(report), ['post_unconfirmed:01']);
    assert.deepEqual(report.metrics, { inspectedPosts: 1, matchedPosts: 1, duePosts: 1, sentPosts: 0 });
  }
});

test('one exact automatic-feed image post is counted sent while unrelated history is ignored', async () => {
  const { evaluatePumHealth } = await api();
  const report = evaluatePumHealth({
    campaign, channel: channel(), now: deadline,
    posts: [oldPost(), post(first, { dueAt: '2026-12-14T10:00:00+08:00' })],
  });
  assert.equal(report.complete, true);
  assert.deepEqual(report.incidents, []);
  assert.deepEqual(report.metrics, { inspectedPosts: 2, matchedPosts: 1, duePosts: 1, sentPosts: 1 });
  for (const privateValue of [first.text, sentinel, 'buffer-01', 'example.invalid']) {
    assert.ok(!JSON.stringify(report).includes(privateValue));
  }
});

test('the first scheduled round, with later rounds absent, is healthy before the campaign starts', async () => {
  const { evaluatePumHealth } = await api();
  const posts = campaign.posts.slice(0, 10).map(entry => post(entry, { status: 'scheduled' }));
  const report = evaluatePumHealth({ campaign, channel: channel(), posts, now: early });
  assert.equal(report.complete, true);
  assert.deepEqual(report.incidents, []);
  assert.deepEqual(report.metrics, { inspectedPosts: 10, matchedPosts: 10, duePosts: 0, sentPosts: 0 });
});

test('a valid sent entry dated in the future does not increment sentPosts', async () => {
  const { evaluatePumHealth } = await api();
  const report = evaluatePumHealth({ campaign, channel: channel(), posts: [post()], now: early });
  assert.equal(report.metrics.sentPosts, 0);
  assert.equal(report.metrics.matchedPosts, 1);
});

test('an explicit matching Buffer error alerts immediately, before grace', async () => {
  const { evaluatePumHealth } = await api();
  const report = evaluatePumHealth({
    campaign, channel: channel(), posts: [post(first, { status: 'error' })],
    now: new Date('2026-12-14T02:00:00.000Z'),
  });
  assert.equal(report.complete, true);
  assert.deepEqual(incidentKeys(report), ['post_failed:01']);
  assert.equal(report.metrics.sentPosts, 0);
});

test('moved dates, edited captions and duplicate exact matches are post conflicts', async () => {
  const { evaluatePumHealth } = await api();
  for (const posts of [
    [post(first, { dueAt: '2026-12-14T03:00:00.000Z' })],
    [post(first, { text: first.text.toUpperCase() })],
    [post(first, { text: 'An unrelated caption at the campaign slot' })],
    [post(), post(first, { id: 'duplicate-01' })],
  ]) {
    const report = evaluatePumHealth({ campaign, channel: channel(), posts, now: deadline });
    assert.equal(report.complete, true);
    assert.deepEqual(incidentKeys(report), ['post_conflict:01']);
    assert.equal(report.metrics.sentPosts, 0);
  }
});

test('one mismatched remote post can conflict with two campaign entries without inflating matches', async () => {
  const { evaluatePumHealth } = await api();
  const report = evaluatePumHealth({
    campaign, channel: channel(), posts: [post(first, { dueAt: campaign.posts[1].dueAt })], now: deadline,
  });
  assert.deepEqual(incidentKeys(report), ['post_conflict:01', 'post_conflict:02']);
  assert.equal(report.metrics.matchedPosts, 0);
});

test('a nonautomatic, nonfeed, nonimage, multi-image or draft match is misconfigured', async () => {
  const { evaluatePumHealth } = await api();
  for (const change of [
    { schedulingType: 'notification' },
    { metadata: { type: 'story', shouldShareToFeed: true } },
    { metadata: { type: 'post', shouldShareToFeed: false } },
    { assets: [{ id: 'video', mimeType: 'video/mp4' }] },
    { assets: [] },
    { assets: [{ id: 'one', mimeType: 'image/png' }, { id: 'two', mimeType: 'image/png' }] },
    { status: 'draft' },
    { status: 'needs_approval' },
  ]) {
    const report = evaluatePumHealth({ campaign, channel: channel(), posts: [post(first, change)], now: deadline });
    assert.equal(report.complete, true);
    assert.deepEqual(incidentKeys(report), ['post_configuration:01']);
    assert.equal(report.metrics.sentPosts, 0);
  }
});

test('explicit disconnect, lock, pause and known incorrect channel settings are distinguished', async () => {
  const { evaluatePumHealth } = await api();
  for (const [change, code] of [
    [{ isDisconnected: true }, 'buffer_disconnected'],
    [{ isLocked: true }, 'buffer_locked'],
    [{ isQueuePaused: true }, 'queue_paused'],
    [{ timezone: 'Asia/Jakarta' }, 'channel_configuration'],
    [{ allowedActions: [] }, 'channel_configuration'],
    [{ type: 'profile' }, 'channel_configuration'],
  ]) {
    const report = evaluatePumHealth({ campaign, channel: channel(change), posts: [], now: early });
    assert.deepEqual(report.incidents, [{ key: code, code }]);
    assert.equal(report.complete, true);
  }
});

test('missing or unknown channel flags and malformed publication records leave monitoring unavailable', async () => {
  const { evaluatePumHealth } = await api();
  const input = { campaign, now: deadline };
  for (const change of [
    { isDisconnected: undefined }, { isDisconnected: 'false' }, { isLocked: null },
    { isQueuePaused: 0 }, { allowedActions: null }, { type: undefined },
  ]) {
    assertUnavailable(evaluatePumHealth({ ...input, channel: channel(change), posts: [post()] }));
  }
  for (const change of [
    { dueAt: 'invalid-' + sentinel }, { status: 'unrecognized' }, { text: undefined },
    { assets: undefined }, { metadata: undefined }, { channelId: 'unverified-channel' },
  ]) {
    assertUnavailable(evaluatePumHealth({ ...input, channel: channel(), posts: [post(first, change)] }));
  }
});

test('the pinned channel is selected from the correct organization and complete post pagination is query-only', async () => {
  const { readPumHealth } = await api();
  const wire = transport([
    organizations('org-other', 'org-pum'),
    channels(channel({ id: 'other-channel', name: 'other-account' })),
    channels(channel({ name: '@PUM_Indonesia' })),
    page([oldPost()], true, 'second'),
    page([post()]),
  ]);
  const report = await readPumHealth({ client: wire.client, campaign, now: deadline });
  assert.equal(report.complete, true);
  assert.deepEqual(report.incidents, []);
  assert.equal(report.metrics.sentPosts, 1);
  assert.equal(wire.calls.length, 5);
  assert.ok(wire.calls.every(call =>
    call.url === 'https://api.buffer.com' && call.method === 'POST' &&
    call.authorization === 'Bearer ' + sentinel && /^query\s/.test(call.query.trim())
  ));
  const channelReads = wire.calls.filter(call => call.query.includes('channels('));
  assert.deepEqual(channelReads.map(call => call.variables.organizationId), ['org-other', 'org-pum']);
  const postReads = wire.calls.filter(call => call.query.includes('posts('));
  assert.deepEqual(postReads.map(call => call.variables), [
    { organizationId: 'org-pum', channelId, after: null },
    { organizationId: 'org-pum', channelId, after: 'second' },
  ]);
  assert.ok(postReads.every(call => /status:\s*\[draft, error, needs_approval, scheduled, sending, sent\]/.test(call.query)));
  assert.ok(postReads.every(call => !/\bsource\b/.test(call.query)));
});

test('a fully inspected account without the pinned channel is different from a wrong or ambiguous identity', async () => {
  const { readPumHealth } = await api();
  for (const [entries, key] of [
    [[channel({ id: 'other-channel', name: 'other-account' })], 'channel_missing'],
    [[channel({ id: 'other-channel' })], 'channel_configuration'],
    [[channel({ name: 'other-account' })], 'channel_configuration'],
    [[channel({ service: 'facebook' })], 'channel_configuration'],
    [[channel(), channel({ id: 'other-channel' })], 'channel_configuration'],
  ]) {
    const wire = transport([organizations('org-pum'), channels(...entries)]);
    const report = await readPumHealth({ client: wire.client, campaign, now: deadline });
    assert.equal(report.complete, false);
    assert.deepEqual(incidentKeys(report), [key]);
    assert.equal(wire.calls.length, 2);
  }
});

test('the sixth authenticated request may finish history, but never starts a seventh request', async () => {
  const { readPumHealth } = await api();
  const prefix = [
    organizations('org-pum'), channels(channel()), page([post()], true, 'two'),
    page([], true, 'three'), page([], true, 'four'),
  ];
  const finished = transport([...prefix, page()]);
  const complete = await readPumHealth({ client: finished.client, campaign, now: deadline });
  assert.equal(complete.complete, true);
  assert.equal(complete.metrics.sentPosts, 1);
  assert.equal(finished.calls.length, 6);
  const unfinished = transport([...prefix, page([], true, 'five')]);
  const incomplete = await readPumHealth({ client: unfinished.client, campaign, now: deadline });
  assertUnavailable(incomplete);
  assert.equal(incomplete.metrics.sentPosts, 0);
  assert.equal(unfinished.calls.length, 6);
});

test('unknown connection state, transport errors, HTTP errors and incomplete history cannot become healthy', async () => {
  const { readPumHealth } = await api();
  for (const responses of [
    [new Error(sentinel)],
    [json({ error: sentinel }, 401)],
    [json({ error: sentinel }, 429)],
    [new Response(sentinel)],
    [json({ errors: [{ message: sentinel }], data: organizations('org-pum') })],
    [organizations('org-pum', 'org-pum')],
    [organizations('org-pum'), { channels: null }],
    [organizations('org-pum'), channels(channel({ isDisconnected: null }))],
    [organizations('org-pum'), channels(channel()), page([], true, 'repeat'), page([], true, 'repeat')],
    [organizations('org-pum'), channels(channel()), page([post()], true, 'two'), page([post()])],
    [organizations('org-pum'), channels(channel()), { posts: { edges: [], pageInfo: {} } }],
  ]) {
    const wire = transport(responses);
    assertUnavailable(await readPumHealth({ client: wire.client, campaign, now: deadline }));
  }
});

test('a confirmed disconnect survives a failed history read without publishing partial post conclusions', async () => {
  const { readPumHealth } = await api();
  const prefix = [
    organizations('org-pum'),
    channels(channel({ isDisconnected: true })),
    page([post(first, { status: 'error' })], true, 'second'),
  ];
  for (const reply of [json({ error: sentinel }, 429), page([], true)]) {
    const wire = transport([...prefix, reply]);
    const report = await readPumHealth({ client: wire.client, campaign, now: deadline });
    assert.equal(report.complete, false);
    assert.deepEqual(incidentKeys(report), ['buffer_disconnected', 'monitor_unavailable']);
    assert.deepEqual(report.metrics, { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 });
    assert.ok(!JSON.stringify(report).includes(sentinel));
  }
});

test('confirmed channel incidents survive malformed post metadata in evaluation', async () => {
  const { evaluatePumHealth } = await api();
  const report = evaluatePumHealth({
    campaign, channel: channel({ isLocked: true, isQueuePaused: true }), now: deadline,
    posts: [post(first, { status: 'error' }), post(campaign.posts[1], { assets: undefined })],
  });
  assert.equal(report.complete, false);
  assert.deepEqual(incidentKeys(report), ['buffer_locked', 'queue_paused', 'monitor_unavailable']);
  assert.deepEqual(report.metrics, { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 });
});

test('production campaign source validation happens before any authenticated request', async t => {
  const { runHealthCheck } = await api();
  const emptyRoot = await mkdtemp(path.join(tmpdir(), 'pum-missing-sources-'));
  t.after(() => rm(emptyRoot, { force: true, recursive: true }));
  const wire = transport([]);
  const report = await runHealthCheck({ root: emptyRoot, client: wire.client, now: early });
  assertUnavailable(report);
  assert.equal(wire.calls.length, 0);
});

test('an invalid loaded campaign cannot bypass source validation before metadata reads', async () => {
  const { runHealthCheck } = await api();
  const wire = transport([]);
  const invalidCampaign = { ...campaign, target: { ...campaign.target, channelId: sentinel } };
  const report = await runHealthCheck({
    client: wire.client, now: early, campaignLoader: async () => invalidCampaign,
  });
  assertUnavailable(report);
  assert.equal(wire.calls.length, 0);
});

test('the campaign closes at the fixed timestamp with no source or external reads', async () => {
  const { runHealthCheck, readPumHealth } = await api();
  let loaded = false;
  const wire = transport([]);
  const report = await runHealthCheck({
    now: closed, client: wire.client,
    campaignLoader: async () => { loaded = true; throw new Error(sentinel); },
  });
  assert.equal(loaded, false);
  assert.equal(wire.calls.length, 0);
  assert.deepEqual(report, {
    schemaVersion: 1,
    campaignId: 'pum-instagram-2026',
    checkedAt: '2027-09-14T02:00:00.000Z',
    windowClosed: true,
    complete: false,
    incidents: [],
    metrics: { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 },
  });
  assert.deepEqual(await readPumHealth({ now: closed }), report);
  assert.deepEqual(await runHealthCheck({ now: closed }), report);
});

function runCliAt(now, reportPath) {
  const freeze = `const RealDate = Date;
    globalThis.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [${now.getTime()}])); }
      static now() { return ${now.getTime()}; }
    };
    globalThis.fetch = async () => { throw new Error(${JSON.stringify(sentinel)}); };`;
  const preload = 'data:text/javascript,' + encodeURIComponent(freeze);
  return spawnSync(process.execPath, ['--import', preload, script], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PUM_HEALTH_REPORT: reportPath },
  });
}

test('the CLI writes valid unavailability and closed reports with exit zero and no Buffer secret', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'pum-health-report-'));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const reportPath = path.join(directory, 'health.json');
  const unavailable = runCliAt(early, reportPath);
  assert.equal(unavailable.status, 0, unavailable.stderr);
  assertUnavailable(JSON.parse(await readFile(reportPath, 'utf8')));
  const expired = runCliAt(closed, reportPath);
  assert.equal(expired.status, 0, expired.stderr);
  assert.equal(JSON.parse(await readFile(reportPath, 'utf8')).windowClosed, true);
});

test('a fatal CLI output write fails with a safe diagnostic without the private path', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), sentinel));
  t.after(() => rm(directory, { force: true, recursive: true }));
  const failed = runCliAt(closed, directory);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /PUM health report/i);
  assert.doesNotMatch(failed.stdout + failed.stderr, new RegExp(sentinel));
});

test('crossing the campaign close between pages prevents further Buffer requests', async () => {
  const { readPumHealth } = await api();
  const beforeClose = new Date('2027-09-14T01:59:59.999Z');
  const wire = transport([organizations('org-pum'), channels(channel()), page([post()], true, 'second')]);
  const report = await readPumHealth({
    client: wire.client, campaign, now: beforeClose,
    clock: () => wire.calls.length < 3 ? beforeClose : closed,
  });
  assert.equal(wire.calls.length, 3);
  assert.equal(report.windowClosed, true);
  assert.equal(report.complete, false);
  assert.deepEqual(report.incidents, []);
  assert.equal(report.checkedAt, '2027-09-14T02:00:00.000Z');
});

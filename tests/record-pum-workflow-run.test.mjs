import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const api = () => import('../scripts/record-pum-workflow-run.mjs');
const before = new Date('2026-12-07T06:00:00Z');
const sourceSha = 'a'.repeat(40);
const blobSha = 'b'.repeat(40);
const endpoint = 'https://api.github.com/repos/awthedev-888/pum-content/contents/campaigns/pum-instagram-2026/workflow-runs.json';
function environment(overrides = {}) {
  return { GITHUB_REPOSITORY: 'awthedev-888/pum-content', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ID: '47803257785', GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: sourceSha, VALIDATE_RESULT: 'success', REFILL_RESULT: 'success', GITHUB_TOKEN: 'private-test-token', ...overrides };
}
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const stored = records => ({ schemaVersion: 1, campaignId: 'pum-instagram-2026', runs: records });
function github({ records, failPut, putStatus = 201 } = {}) {
  const calls = [];
  return { calls, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') return records === undefined ? response({}, 404) : response({ type: 'file', path: 'campaigns/pum-instagram-2026/workflow-runs.json', encoding: 'base64', sha: blobSha, content: Buffer.from(JSON.stringify(stored(records))).toString('base64') });
    if (failPut) throw new Error('private-test-token remote body');
    const input = JSON.parse(options.body);
    return response({ content: { path: 'campaigns/pum-instagram-2026/workflow-runs.json', sha: 'c'.repeat(40) }, commit: { sha: 'd'.repeat(40) } }, putStatus);
  } };
}

test('a refill receipt writes only the fixed repository file on main and records real execution context', async () => {
  const { recordWorkflowRun } = await api();
  const wire = github();
  const result = await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: wire.fetchImpl });
  assert.equal(result.recorded, true);
  assert.deepEqual(wire.calls.map(c => [c.options.method, c.url]), [['GET', `${endpoint}?ref=main`], ['PUT', endpoint]]);
  const input = JSON.parse(wire.calls[1].options.body);
  assert.equal(input.branch, 'main'); assert.equal(input.sha, undefined);
  const journal = JSON.parse(Buffer.from(input.content, 'base64'));
  assert.equal(journal.runs.length, 1);
  assert.deepEqual(journal.runs[0], { runId: '47803257785', runAttempt: 1, runUrl: 'https://github.com/awthedev-888/pum-content/actions/runs/47803257785', executedAt: '2026-12-07T06:00:00.000Z', sourceSha, event: 'schedule', validateResult: 'success', refillResult: 'success', campaignWindow: { firstDueAt: '2026-12-14T02:00:00.000Z', lastDueAt: '2027-04-29T02:00:00.000Z', closesAt: '2027-04-30T02:00:00.000Z' } });
  assert.ok(!JSON.stringify(journal).includes('private-test-token'));
  assert.equal(wire.calls[0].options.redirect, 'error');
});

test('the journal records the refill checkout commit when it differs from the event commit', async () => {
  const { recordWorkflowRun } = await api();
  const checkoutSha = 'e'.repeat(40);
  const wire = github();
  const result = await recordWorkflowRun({ env: environment({ PUM_REFILL_SOURCE_SHA: checkoutSha }), clock: () => before, fetchImpl: wire.fetchImpl });
  assert.equal(result.recorded, true);
  const journal = JSON.parse(Buffer.from(JSON.parse(wire.calls[1].options.body).content, 'base64'));
  assert.equal(journal.runs[0].sourceSha, checkoutSha);
});

test('invalid checkout or event commits prevent GitHub journal requests', async () => {
  const { recordWorkflowRun } = await api();
  for (const overrides of [{ PUM_REFILL_SOURCE_SHA: 'bad-commit' }, { GITHUB_SHA: 'bad-commit', PUM_REFILL_SOURCE_SHA: 'e'.repeat(40) }]) {
    const wire = github();
    await assert.rejects(recordWorkflowRun({ env: environment(overrides), clock: () => before, fetchImpl: wire.fetchImpl }), /invalid workflow execution metadata/i);
    assert.equal(wire.calls.length, 0);
  }
});

test('PRs, pushes, dry manual runs, other branches and repositories cannot make journal requests', async () => {
  const { recordWorkflowRun } = await api();
  for (const overrides of [{ GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'push' }, { GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN: 'true' }, { GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_REF: 'refs/heads/topic' }, { GITHUB_REPOSITORY: 'someone/else' }]) {
    const wire = github();
    const result = await recordWorkflowRun({ env: environment(overrides), clock: () => before, fetchImpl: wire.fetchImpl });
    assert.equal(result.recorded, false); assert.equal(wire.calls.length, 0);
  }
  const wire = github();
  assert.equal((await recordWorkflowRun({ env: environment({ GITHUB_EVENT_NAME: 'workflow_dispatch', DRY_RUN: 'false' }), clock: () => before, fetchImpl: wire.fetchImpl })).recorded, true);
});

test('the closed campaign window makes no GitHub request or token demand and does not claim publication', async () => {
  const { recordWorkflowRun } = await api();
  const wire = github();
  const result = await recordWorkflowRun({ env: environment({ GITHUB_TOKEN: '' }), now: new Date('2027-04-30T02:00:00Z'), fetchImpl: wire.fetchImpl });
  assert.equal(result.recorded, false); assert.match(result.reason, /window closed/i); assert.doesNotMatch(result.reason, /all.*sent|published|complete/i); assert.equal(wire.calls.length, 0);
});

test('the journal does not start its read if the campaign closes after startup', async () => {
  const { recordWorkflowRun } = await api();
  const close = new Date('2027-04-30T02:00:00.000Z');
  const now = new Date(close.getTime() - 125);
  const wire = github();
  const result = await recordWorkflowRun({ env: environment(), now, clock: () => close, fetchImpl: wire.fetchImpl });
  assert.equal(result.recorded, false);
  assert.match(result.reason, /campaign window closed/i);
  assert.equal(wire.calls.length, 0);
});

test('the journal skips its write if its read reaches the campaign cutoff', async t => {
  const { recordWorkflowRun } = await api();
  const close = new Date('2027-04-30T02:00:00.000Z');
  const started = new Date(close.getTime() - 125);
  let now = started;
  const wire = github();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => new AbortController().signal);
  const result = await recordWorkflowRun({
    env: environment(), now: started, clock: () => now,
    fetchImpl: async (url, options) => {
      const result = await wire.fetchImpl(url, options);
      now = close;
      return result;
    },
  });
  assert.equal(result.recorded, false);
  assert.match(result.reason, /campaign window closed/i);
  assert.deepEqual(wire.calls.map(call => call.options.method), ['GET']);
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments), [[125]]);
});

test('failed validation and a skipped refill remain visible in the execution journal', async () => {
  const { recordWorkflowRun } = await api();
  const wire = github();
  await recordWorkflowRun({ env: environment({ VALIDATE_RESULT: 'failure', REFILL_RESULT: 'skipped', PUM_REFILL_SOURCE_SHA: '' }), clock: () => before, fetchImpl: wire.fetchImpl });
  const journal = JSON.parse(Buffer.from(JSON.parse(wire.calls[1].options.body).content, 'base64'));
  assert.equal(journal.runs[0].validateResult, 'failure'); assert.equal(journal.runs[0].refillResult, 'skipped');
  assert.equal(journal.runs[0].sourceSha, sourceSha);
});

test('an existing run ID is idempotent even on a rerun and updating another run uses its exact blob SHA', async () => {
  const { recordWorkflowRun } = await api();
  const initial = github();
  await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: initial.fetchImpl });
  const records = JSON.parse(Buffer.from(JSON.parse(initial.calls[1].options.body).content, 'base64')).runs;
  const repeat = github({ records });
  assert.equal((await recordWorkflowRun({ env: environment({ GITHUB_RUN_ATTEMPT: '2' }), clock: () => before, fetchImpl: repeat.fetchImpl })).recorded, false);
  assert.equal(repeat.calls.length, 1);
  const next = github({ records });
  await recordWorkflowRun({ env: environment({ GITHUB_RUN_ID: '47803257786' }), clock: () => before, fetchImpl: next.fetchImpl });
  const input = JSON.parse(next.calls[1].options.body);
  assert.equal(input.sha, blobSha); assert.equal(JSON.parse(Buffer.from(input.content, 'base64')).runs.length, 2);
});

test('the journal keeps eighty actual executions and drops only the oldest when bounded', async () => {
  const { recordWorkflowRun } = await api();
  const wire = github();
  await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: wire.fetchImpl });
  const receipt = JSON.parse(Buffer.from(JSON.parse(wire.calls[1].options.body).content, 'base64')).runs[0];
  const records = Array.from({ length: 80 }, (_, i) => ({ ...receipt, runId: String(100000 + i), runUrl: `https://github.com/awthedev-888/pum-content/actions/runs/${100000 + i}` }));
  const next = github({ records });
  await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: next.fetchImpl });
  const updated = JSON.parse(Buffer.from(JSON.parse(next.calls[1].options.body).content, 'base64')).runs;
  assert.equal(updated.length, 80); assert.equal(updated[0].runId, '100001'); assert.equal(updated.at(-1).runId, '47803257785');
});

test('uncertain writes and SHA conflicts are never retried and remote bodies or tokens never escape', async () => {
  const { recordWorkflowRun } = await api();
  for (const setting of [{ failPut: true }, { putStatus: 409 }]) {
    const wire = github(setting);
    await assert.rejects(recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: wire.fetchImpl }), error => /review|uncertain|conflict/i.test(error.message) && !error.message.includes('private-test-token') && !error.message.includes('remote body'));
    assert.equal(wire.calls.length, 2);
  }
});

test('invalid execution metadata and malformed existing journals fail before any write', async () => {
  const { recordWorkflowRun } = await api();
  for (const overrides of [{ GITHUB_RUN_ID: '../other' }, { GITHUB_SHA: 'arbitrary-command' }, { VALIDATE_RESULT: 'invented' }, { REFILL_RESULT: '' }, { GITHUB_RUN_ATTEMPT: '0' }]) {
    const wire = github(); await assert.rejects(recordWorkflowRun({ env: environment(overrides), clock: () => before, fetchImpl: wire.fetchImpl })); assert.equal(wire.calls.length, 0);
  }
  const wire = github({ records: [{ runId: 'bad' }] });
  await assert.rejects(recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: wire.fetchImpl }), /journal|receipt|record/i);
  assert.equal(wire.calls.length, 1);
});

test('the two original records are archived byte-for-byte and preserved during a new journal write', async () => {
  const archive = await readFile(new URL('../campaigns/pum-instagram-2026/workflow-runs-before-mon-thu.json', import.meta.url));
  const records = JSON.parse(archive).runs;
  assert.equal(createHash('sha256').update(archive).digest('hex'), 'ea4eb18e82640fb64cf5c3f298f5e359ab7238997a7f345f59c88cf7052b19f6');
  assert.deepEqual(records.map(r => r.runId), ['47952645062', '47959577367']);
  const { recordWorkflowRun } = await api();
  const wire = github({ records });
  assert.equal((await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: wire.fetchImpl })).recorded, true);
  const updated = JSON.parse(Buffer.from(JSON.parse(wire.calls[1].options.body).content, 'base64')).runs;
  assert.deepEqual(updated.slice(0, 2), records);
  assert.equal(updated[2].campaignWindow.lastDueAt, '2027-04-29T02:00:00.000Z');
});

test('a hybrid legacy/current campaign window is rejected before a journal write', async () => {
  const { recordWorkflowRun } = await api();
  const initial = github();
  await recordWorkflowRun({ env: environment(), clock: () => before, fetchImpl: initial.fetchImpl });
  const records = JSON.parse(Buffer.from(JSON.parse(initial.calls[1].options.body).content, 'base64')).runs;
  records[0].campaignWindow.lastDueAt = '2027-09-13T02:00:00.000Z';
  const wire = github({ records });
  await assert.rejects(recordWorkflowRun({ env: environment({ GITHUB_RUN_ID: '47803257786' }), clock: () => before, fetchImpl: wire.fetchImpl }), /invalid existing workflow journal/i);
  assert.equal(wire.calls.length, 1);
});

test('workflow credentials give only the journal contents-write access and only the refiller a Buffer token', async () => {
  const workflow = await readFile(new URL('../.github/workflows/pum-buffer-mondays.yml', import.meta.url), 'utf8');
  const jobs = [...workflow.matchAll(/^  ([a-z][a-z_-]*):\n([\s\S]*?)(?=^  [a-z][a-z_-]*:\n|$(?![\s\S]))/gm)];
  const permissions = new Map(jobs.map(([, name, body]) => [name, body.match(/^    permissions:\n((?:^      [^\n]*\n)+)/m)?.[1] ?? '      contents: read\n']));
  assert.match(permissions.get('journal') ?? '', /^ +contents: write$/m);
  assert.ok(permissions.get('journal')?.trim().split('\n').every(line => ['contents: write', 'actions: read'].includes(line.trim())));
  assert.ok([...permissions].filter(([name]) => name !== 'journal').every(([, value]) => !value.includes('write')));
  assert.equal(jobs.filter(([, , body]) => body.includes('secrets.BUFFER_API_KEY')).map(([, name]) => name).join(), 'refill');
  assert.ok(jobs.find(([, name]) => name === 'journal')?.[2].includes('needs: [validate, refill]'));
});

test('the publisher CLI exits offline after the final due date plus one day', () => {
  // Invalid sources are deliberately absent. A closed window needs no Buffer key or source reads.
  const code = `const { main } = await import(${JSON.stringify(new URL('../scripts/refill-pum-buffer.mjs', import.meta.url).href)}); await main({ now: new Date('2027-04-30T02:00:00Z') });`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  assert.equal(child.status, 0, child.stderr); assert.match(child.stdout, /window closed.*no additional posts/is); assert.doesNotMatch(child.stdout, /all.*sent|published|complete/i);
});

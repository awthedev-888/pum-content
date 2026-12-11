import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const campaignId = 'pum-instagram-2026';
const file = `campaigns/${campaignId}/buffer-bindings.json`;
const endpoint = `https://api.github.com/repos/awthedev-888/pum-content/contents/${file}`;
const campaign = JSON.parse(await readFile(new URL(`../campaigns/${campaignId}/campaign.json`, import.meta.url)));
const store = (...posts) => ({ schemaVersion: 1, campaignId, posts });
const post = (index = 0, changes = {}) => ({
  postId: campaign.posts[index].id, bufferPostId: `post-${index}`, assetId: `asset-${index}`,
  imageSha256: campaign.posts[index].imageSha256, ...changes,
});
const bindings = () => import('../scripts/pum-buffer-bindings.mjs');
const writer = () => import('../scripts/record-pum-bindings.mjs');
const now = new Date('2026-12-10T02:30:00.000Z');
const clock = () => now;
const checkedAt = '2026-12-10T02:25:00.000Z';
const receipt = changes => ({
  schemaVersion: 1, campaignId, runId: '47952645062', runAttempt: 2, checkedAt, bindings: store(post()), ...changes,
});

test('a verified store merges immutable entries in campaign order and reruns are idempotent', async () => {
  const { emptyBindings, validateBindings, mergeBindings } = await bindings();
  assert.deepEqual(emptyBindings(), store());
  assert.deepEqual(validateBindings(store(post()), campaign), store(post()));
  const current = store(post(1));
  assert.deepEqual(mergeBindings(current, store(post(), post(1)), campaign), store(post(), post(1)));
  assert.deepEqual(current, store(post(1)));
  assert.throws(() => mergeBindings(current, store(post(1, { bufferPostId: 'replacement' })), campaign), /conflict|rebind|immutable/i);
  assert.throws(() => mergeBindings(current, store(post(0, { bufferPostId: 'post-1' })), campaign), /duplicate|conflict|invalid/i);
});

test('invalid and duplicate binding identities or source hashes are refused', async () => {
  const { validateBindings } = await bindings();
  for (const candidate of [
    store(post(0, { postId: '00' })), store(post(0, { postId: '41' })),
    store(post(0, { postId: 1 })), store(post(0, { bufferPostId: '../unsafe' })),
    store(post(0, { assetId: 'a'.repeat(1000) })), store(post(0, { assetId: 5 })),
    store(post(0, { imageSha256: 'f'.repeat(64) })), store(post(), post()),
    store(post(), post(1, { bufferPostId: 'post-0' })),
    store(post(), post(1, { assetId: 'asset-0' })),
    store(...Array.from({ length: 41 }, () => post())), store(post(0, { raw: 'unexpected' })),
  ]) assert.throws(() => validateBindings(candidate, campaign), /binding|image/i);
  assert.deepEqual(validateBindings(store(post())), store(post()));
});

test('the local store is loaded only from the fixed file and rejects files larger than 40 KiB', async t => {
  const { loadBindings } = await bindings();
  const root = await mkdtemp(path.join(tmpdir(), 'pum-bindings-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = path.join(root, file);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(store(post())));
  assert.deepEqual(await loadBindings({ root, campaign }), store(post()));
  await writeFile(destination, JSON.stringify(store(post())) + ' '.repeat(40 * 1024));
  await assert.rejects(loadBindings({ root, campaign }), /bounded|size|large/i);
});

test('receipt construction and validation require exact campaign, run, attempt and timestamp metadata', async () => {
  const { makeBindingsReceipt, validateBindingsReceipt } = await bindings();
  assert.deepEqual(makeBindingsReceipt({ campaign, runId: '47952645062', runAttempt: '2', checkedAt: new Date(checkedAt), bindings: store(post()) }), receipt());
  for (const changes of [
    { campaignId: 'other' }, { runId: '../unsafe' }, { runId: 47952645062 }, { runAttempt: '2' }, { runAttempt: 0 },
    { checkedAt: '2026-12-10T02:25:00Z' }, { checkedAt: '2026-12-32T02:25:00.000Z' },
    { bindings: store(post(0, { imageSha256: 'f'.repeat(64) })) },
  ]) assert.throws(() => validateBindingsReceipt(receipt(changes), campaign), /binding/i);
});

async function envFixture(t, changes) {
  const root = await mkdtemp(path.join(tmpdir(), 'pum-binding-receipt-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const reportPath = path.join(root, 'receipt.json');
  await writeFile(reportPath, JSON.stringify(receipt(changes)));
  return {
    GITHUB_REPOSITORY: 'awthedev-888/pum-content', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'schedule',
    DRY_RUN: 'false', GITHUB_RUN_ID: '47952645062', GITHUB_RUN_ATTEMPT: '2', PUM_BINDINGS_PRODUCING_ATTEMPT: '2',
    GITHUB_TOKEN: 'private-test-token', PUM_BINDINGS_REPORT: reportPath,
  };
}

function github(current = store(), { status = 200, failPut = false, missing = false } = {}) {
  const calls = [];
  return { calls, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (options.method === 'GET') {
      if (missing) return Response.json({}, { status: 404 });
      return Response.json({
        type: 'file', path: file, encoding: 'base64', sha: 'a'.repeat(40),
        content: Buffer.from(JSON.stringify(current)).toString('base64'),
      });
    }
    if (failPut) throw new Error('private-test-token remote body');
    return Response.json({ content: { path: file, sha: 'b'.repeat(40) }, commit: { sha: 'c'.repeat(40) } }, { status });
  } };
}

test('the trusted writer performs an immutable merge with the exact main file SHA', async t => {
  const { persistBufferBindings } = await writer();
  const env = await envFixture(t);
  const wire = github(store(post(1)));
  await persistBufferBindings({ env, clock, fetchImpl: wire.fetchImpl });
  assert.deepEqual(wire.calls.map(({ url, options }) => [options.method, url]), [['GET', `${endpoint}?ref=main`], ['PUT', endpoint]]);
  const input = JSON.parse(wire.calls[1].options.body);
  assert.equal(input.branch, 'main');
  assert.equal(input.sha, 'a'.repeat(40));
  assert.deepEqual(JSON.parse(Buffer.from(input.content, 'base64')), store(post(), post(1)));
  assert.ok(wire.calls.every(({ options }) => options.redirect === 'error'));

  const repeat = github(store(post(), post(1)));
  await persistBufferBindings({ env: { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch' }, clock, fetchImpl: repeat.fetchImpl });
  assert.equal(repeat.calls.length, 1);
});

test('untrusted events and dry runs cannot read or write GitHub', async t => {
  const { persistBufferBindings } = await writer();
  const env = await envFixture(t);
  for (const changes of [
    { DRY_RUN: 'true' }, { DRY_RUN: undefined }, { GITHUB_REF: 'refs/heads/topic' },
    { GITHUB_REPOSITORY: 'another/repo' }, { GITHUB_EVENT_NAME: 'pull_request' }, { GITHUB_EVENT_NAME: 'push' },
  ]) {
    const wire = github();
    await persistBufferBindings({ env: { ...env, ...changes }, clock, fetchImpl: wire.fetchImpl });
    assert.equal(wire.calls.length, 0);
  }
});

test('stale receipts, future receipts, mismatched attempts and changed sources fail before GitHub', async t => {
  const { persistBufferBindings } = await writer();
  const env = await envFixture(t);
  for (const changes of [
    { checkedAt: '2026-12-10T01:59:59.999Z' }, { checkedAt: '2026-12-10T02:35:00.001Z' },
    { runAttempt: 1 }, { runId: '47952645063' },
    { bindings: store(post(0, { imageSha256: 'f'.repeat(64) })) },
  ]) {
    const wire = github();
    await writeFile(env.PUM_BINDINGS_REPORT, JSON.stringify(receipt(changes)));
    await assert.rejects(persistBufferBindings({ env, clock, fetchImpl: wire.fetchImpl }));
    assert.equal(wire.calls.length, 0);
  }
  await writeFile(env.PUM_BINDINGS_REPORT, JSON.stringify(receipt()));
  for (const changes of [{ PUM_BINDINGS_PRODUCING_ATTEMPT: '1' }, { GITHUB_RUN_ATTEMPT: '02' }, { GITHUB_RUN_ID: '0' }]) {
    const wire = github();
    await assert.rejects(persistBufferBindings({ env: { ...env, ...changes }, clock, fetchImpl: wire.fetchImpl }));
    assert.equal(wire.calls.length, 0);
  }
});

test('the writer refuses missing or conflicting stores and never retries a failed write', async t => {
  const { persistBufferBindings } = await writer();
  const env = await envFixture(t);
  for (const wire of [github(store(), { missing: true }), github(store(post(0, { assetId: 'different' })))]) {
    await assert.rejects(persistBufferBindings({ env, clock, fetchImpl: wire.fetchImpl }));
    assert.equal(wire.calls.length, 1);
  }
  for (const wire of [github(store(), { failPut: true }), github(store(), { status: 409 })]) {
    await assert.rejects(persistBufferBindings({ env, clock, fetchImpl: wire.fetchImpl }), error =>
      /review|uncertain|conflict/i.test(error.message) && !/private-test-token|remote body/.test(error.message));
    assert.equal(wire.calls.length, 2);
  }
});

test('the bindings writer exits at campaign close before requiring a token or receipt', async () => {
  const { persistBufferBindings } = await writer();
  const wire = github();
  const result = await persistBufferBindings({
    env: {
      GITHUB_REPOSITORY: 'awthedev-888/pum-content', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'schedule',
      DRY_RUN: 'false', GITHUB_RUN_ID: '47952645062', GITHUB_RUN_ATTEMPT: '2', PUM_BINDINGS_PRODUCING_ATTEMPT: '2',
    },
    now: new Date('2027-04-30T02:00:00.000Z'),
    fetchImpl: wire.fetchImpl,
  });
  assert.deepEqual({ recorded: result.recorded, added: result.added }, { recorded: false, added: 0 });
  assert.match(result.reason, /window closed/i);
  assert.equal(wire.calls.length, 0);
});

test('the writer checks the campaign clock again after local source verification and after the GitHub read', async t => {
  const { persistBufferBindings } = await writer();
  const beforeClose = new Date('2027-04-30T01:59:59.000Z');
  const closed = new Date('2027-04-30T02:00:00.000Z');
  const env = await envFixture(t, { checkedAt: '2027-04-30T01:58:00.000Z' });
  for (const expectedMethods of [[], ['GET']]) {
    const wire = github();
    const result = await persistBufferBindings({
      env, now: beforeClose, fetchImpl: wire.fetchImpl,
      clock: () => wire.calls.length < expectedMethods.length ? beforeClose : closed,
    });
    assert.deepEqual({ recorded: result.recorded, added: result.added }, { recorded: false, added: 0 });
    assert.match(result.reason, /window closed/i);
    assert.deepEqual(wire.calls.map(({ options }) => options.method), expectedMethods);
  }
});

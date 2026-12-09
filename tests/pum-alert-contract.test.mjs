import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const contract = () => import('../scripts/pum-alert-contract.mjs');
const checkedAt = '2026-12-08T09:08:00.000Z';
const closedAt = '2027-09-14T02:00:00.000Z';
const firstPost = { id: '01', dueAt: '2026-12-14T02:00:00.000Z' };
const firstFailure = { key: 'post_failed:01', code: 'post_failed', postId: '01', dueAt: firstPost.dueAt };
const zeroMetrics = { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 };

function report(overrides = {}) {
  return {
    schemaVersion: 1, campaignId: 'pum-instagram-2026', checkedAt,
    windowClosed: false, complete: true, incidents: [], metrics: { ...zeroMetrics },
    ...overrides,
  };
}

function campaign() {
  return JSON.parse(readFileSync(new URL('../campaigns/pum-instagram-2026/campaign.json', import.meta.url)));
}

function rejectsSafely(operation) {
  assert.throws(operation, { name: 'Error', message: 'Invalid PUM health report' });
}

test('exports the fixed destination and health code allowlist', async () => {
  const { ALERT_REPOSITORY, ALERT_OWNER, INCIDENT_CODES } = await contract();
  assert.equal(ALERT_REPOSITORY, 'awthedev-888/pum-content');
  assert.equal(ALERT_OWNER, 'awthedev-888');
  assert.deepEqual([...INCIDENT_CODES].sort(), [
    'buffer_disconnected', 'buffer_locked', 'channel_configuration', 'channel_missing',
    'monitor_unavailable', 'post_configuration', 'post_conflict', 'post_failed',
    'post_unconfirmed', 'queue_paused',
  ]);
});

test('makes an exact default report for a preflight check', async () => {
  const { makeHealthReport, validateHealthReport } = await contract();
  const health = makeHealthReport({ checkedAt });
  assert.deepEqual(health, report());
  assert.equal(validateHealthReport(health), health);
  assert.deepEqual(JSON.parse(JSON.stringify(health)), report());
});

test('uses stable keys and copies only post identity into incidents', async () => {
  const { healthIncident } = await contract();
  assert.deepEqual(healthIncident('buffer_disconnected'), { key: 'buffer_disconnected', code: 'buffer_disconnected' });
  assert.deepEqual(healthIncident('post_failed', {
    ...firstPost, text: 'fixture caption', imageBytes: Buffer.from('fixture image'),
  }), firstFailure);
  rejectsSafely(() => healthIncident('post_failed'));
  rejectsSafely(() => healthIncident('post_failed', { ...firstPost, id: '41' }));
  rejectsSafely(() => healthIncident('channel_missing', firstPost));
  rejectsSafely(() => healthIncident('constructor'));
});

test('makes closed or unavailable reports when no source campaign could be loaded', async () => {
  const { makeHealthReport, healthIncident } = await contract();
  const unavailable = { key: 'monitor_unavailable', code: 'monitor_unavailable' };
  assert.deepEqual(makeHealthReport({ checkedAt, complete: false, incidents: [healthIncident('monitor_unavailable')] }),
    report({ complete: false, incidents: [unavailable] }));
  assert.deepEqual(makeHealthReport({ checkedAt: closedAt, windowClosed: true, complete: false }),
    report({ checkedAt: closedAt, windowClosed: true, complete: false }));
});

test('rejects closed reports that assert completeness or carry incidents', async () => {
  const { makeHealthReport, validateHealthReport } = await contract();
  rejectsSafely(() => makeHealthReport({ checkedAt: closedAt, windowClosed: true }));
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: closedAt, windowClosed: true, complete: false,
    incidents: [{ key: 'buffer_disconnected', code: 'buffer_disconnected' }],
  })));
});

test('rejects a premature closure even one millisecond before the campaign closes', async () => {
  const { makeHealthReport } = await contract();
  rejectsSafely(() => makeHealthReport({
    checkedAt: '2027-09-14T01:59:59.999Z', windowClosed: true, complete: false,
  }));
});

test('rejects monitoring unavailability in a complete report', async () => {
  const { validateHealthReport } = await contract();
  rejectsSafely(() => validateHealthReport(report({
    incidents: [{ key: 'monitor_unavailable', code: 'monitor_unavailable' }],
  })));
});

test('requires a non-closed incomplete report to explain the incomplete check', async () => {
  const { makeHealthReport } = await contract();
  rejectsSafely(() => makeHealthReport({ checkedAt, complete: false }));
});

test('uses the canonical campaign calendar even without a supplied campaign', async () => {
  const { healthIncident, validateHealthReport } = await contract();
  const lastFailure = { key: 'post_failed:40', code: 'post_failed', postId: '40', dueAt: '2027-09-13T02:00:00.000Z' };
  assert.deepEqual(healthIncident(lastFailure.code, { id: '40', dueAt: lastFailure.dueAt }), lastFailure);
  const health = report({ incidents: [firstFailure, lastFailure] });
  assert.equal(validateHealthReport(health), health);
  for (const incident of [
    { ...firstFailure, key: 'post_failed:1', postId: '1' },
    { ...firstFailure, key: 'post_failed:00', postId: '00' },
    { ...firstFailure, key: 'post_failed:41', postId: '41' },
    { ...firstFailure, dueAt: '2026-12-21T02:00:00.000Z' },
    { ...firstFailure, key: 'post_unconfirmed:01' },
    { key: 'post_failed:01', code: 'post_failed', postId: '01' },
  ]) {
    rejectsSafely(() => validateHealthReport(report({ incidents: [incident] })));
  }
});

test('requires any supplied campaign to agree with all canonical pairs', async () => {
  const { validateHealthReport } = await contract();
  const spec = campaign();
  const health = report({ incidents: [firstFailure] });
  assert.equal(validateHealthReport(health, spec), health);
  rejectsSafely(() => validateHealthReport(health, { ...spec, campaignId: 'foreign' }));
  rejectsSafely(() => validateHealthReport(health, { ...spec, posts: spec.posts.slice(0, 39) }));
  spec.posts[39] = spec.posts[38];
  rejectsSafely(() => validateHealthReport(health, spec));
  spec.posts[39] = { id: '40', dueAt: '2027-09-20T02:00:00.000Z' };
  rejectsSafely(() => validateHealthReport(health, spec));
});

test('rejects invalid scalar values and noncanonical timestamps', async () => {
  const { validateHealthReport } = await contract();
  for (const overrides of [
    { schemaVersion: 2 }, { schemaVersion: '1' }, { campaignId: 'foreign' },
    { complete: 'true' }, { windowClosed: 0 }, { incidents: {} }, { metrics: null },
    { checkedAt: '2026-12-08T09:08:00Z' }, { checkedAt: '2026-12-08T17:08:00.000+08:00' },
    { checkedAt: '2026-11-31T09:08:00.000Z' }, { checkedAt: new Date(checkedAt) },
  ]) {
    rejectsSafely(() => validateHealthReport(report(overrides)));
  }
});

test('rejects fields that could carry raw data anywhere in the report', async () => {
  const { makeHealthReport, validateHealthReport } = await contract();
  rejectsSafely(() => makeHealthReport({ checkedAt, error: 'fixture raw error' }));
  for (const health of [
    report({ token: 'fixture value' }),
    report({ incidents: [{ ...firstFailure, caption: 'fixture caption' }] }),
    report({ metrics: { ...zeroMetrics, url: 'https://example.invalid' } }),
    report({ metrics: { inspectedPosts: 0, matchedPosts: 0, duePosts: 0 } }),
    report({ incidents: [{ key: 'monitor_unavailable', code: 'monitor_unavailable', postId: '01' }] }),
    report({ incidents: [{ key: 'other', code: 'other' }] }),
    report({ incidents: [{ key: 'channel_missing:01', code: 'channel_missing' }] }),
  ]) {
    rejectsSafely(() => validateHealthReport(health));
  }
});

test('rejects inherited, hidden, and accessor fields without invoking getters', async () => {
  const { validateHealthReport } = await contract();
  const withGetter = report();
  let getterCalled = false;
  Object.defineProperty(withGetter, 'checkedAt', { enumerable: true, get() {
    getterCalled = true;
    return checkedAt;
  } });
  rejectsSafely(() => validateHealthReport(withGetter));
  assert.equal(getterCalled, false);
  rejectsSafely(() => validateHealthReport(Object.assign(Object.create(report()), report())));
  rejectsSafely(() => validateHealthReport(Object.defineProperty(report(), 'hidden', { value: 'fixture' })));
  rejectsSafely(() => validateHealthReport(report({ [Symbol('hidden')]: 'fixture' })));
  const polluted = JSON.parse(JSON.stringify(report()).replace('{"schemaVersion"', '{"__proto__":{},"schemaVersion"'));
  rejectsSafely(() => validateHealthReport(polluted));
  rejectsSafely(() => validateHealthReport(report({ incidents: Array(1) })));
  rejectsSafely(() => validateHealthReport(report({ incidents: Object.assign([firstFailure], { secret: 'fixture' }) })));
});

test('rejects incident duplicates and caps the list at 100 entries', async () => {
  const { healthIncident, validateHealthReport } = await contract();
  rejectsSafely(() => validateHealthReport(report({ incidents: [firstFailure, { ...firstFailure }] })));
  const incidents = ['post_failed', 'post_unconfirmed', 'post_conflict']
    .flatMap(code => campaign().posts.map(post => healthIncident(code, post)));
  assert.equal(validateHealthReport(report({ incidents: incidents.slice(0, 100) })).incidents.length, 100);
  rejectsSafely(() => validateHealthReport(report({ incidents: incidents.slice(0, 101) })));
});

test('accepts missing overdue posts and enforces metric bounds', async () => {
  const { makeHealthReport, validateHealthReport } = await contract();
  const metrics = { inspectedPosts: 1_000_000, matchedPosts: 1, duePosts: 40, sentPosts: 1 };
  assert.deepEqual(makeHealthReport({ checkedAt, metrics }).metrics, metrics);
  for (const invalid of [
    { inspectedPosts: 1_000_001 }, { inspectedPosts: -1 }, { inspectedPosts: 1.5 },
    { inspectedPosts: Infinity }, { inspectedPosts: '0' }, { matchedPosts: 1 },
    { inspectedPosts: 41, matchedPosts: 41 }, { duePosts: 41 },
    { duePosts: 1, sentPosts: 1 }, { inspectedPosts: 1, matchedPosts: 1, sentPosts: 1 },
  ]) {
    rejectsSafely(() => validateHealthReport(report({ metrics: { ...zeroMetrics, ...invalid } })));
  }
});

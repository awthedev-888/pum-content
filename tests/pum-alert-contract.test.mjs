import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const contract = () => import('../scripts/pum-alert-contract.mjs');
const checkedAt = '2026-12-08T09:08:00.000Z';
const closedAt = '2027-04-30T02:00:00.000Z';
const firstPost = { id: '01', dueAt: '2026-12-14T02:00:00.000Z' };
const firstSuccess = { key: 'post_sent:01', code: 'post_sent', postId: '01', dueAt: firstPost.dueAt };
const secondRound = { key: 'round_queued:2', code: 'round_queued', round: 2 };
const firstFailure = { key: 'post_failed:01', code: 'post_failed', postId: '01', dueAt: firstPost.dueAt };
const zeroMetrics = { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 };
const secondRoundObservedAt = '2027-01-14T02:00:00.000Z';
const secondRoundMetrics = { inspectedPosts: 20, matchedPosts: 20, duePosts: 10, sentPosts: 10 };

function report(overrides = {}) {
  return {
    schemaVersion: 2, campaignId: 'pum-instagram-2026', checkedAt,
    windowClosed: false, complete: true, incidents: [], successes: [], metrics: { ...zeroMetrics },
    ...overrides,
  };
}

function campaign() {
  return JSON.parse(readFileSync(new URL('../campaigns/pum-instagram-2026/campaign.json', import.meta.url)));
}

function firstRoundSent() {
  return campaign().posts.slice(0, 10).map(({ id, dueAt }) => ({
    key: `post_sent:${id}`, code: 'post_sent', postId: id, dueAt,
  }));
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
    checkedAt: '2027-04-30T01:59:59.999Z', windowClosed: true, complete: false,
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
  const lastFailure = { key: 'post_failed:40', code: 'post_failed', postId: '40', dueAt: '2027-04-29T02:00:00.000Z' };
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
    { schemaVersion: 1 }, { schemaVersion: '2' }, { campaignId: 'foreign' },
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
  assert.deepEqual(makeHealthReport({
    checkedAt: '2027-04-29T02:00:00.000Z', metrics, successes: [firstSuccess],
  }).metrics, metrics);
  for (const invalid of [
    { inspectedPosts: 1_000_001 }, { inspectedPosts: -1 }, { inspectedPosts: 1.5 },
    { inspectedPosts: Infinity }, { inspectedPosts: '0' }, { matchedPosts: 1 },
    { inspectedPosts: 41, matchedPosts: 41 }, { duePosts: 41 },
    { duePosts: 1, sentPosts: 1 }, { inspectedPosts: 1, matchedPosts: 1, sentPosts: 1 },
  ]) {
    rejectsSafely(() => validateHealthReport(report({ metrics: { ...zeroMetrics, ...invalid } })));
  }
});


test('constructs both success event types without carrying source data', async () => {
  const { healthSuccess, makeHealthReport, validateHealthReport } = await contract();
  assert.deepEqual(healthSuccess('post_sent', { ...firstPost, text: 'private fixture' }), firstSuccess);
  assert.deepEqual(healthSuccess('round_queued', 2), secondRound);
  const secondPost = { id: '02', dueAt: '2026-12-17T02:00:00.000Z' };
  assert.deepEqual(healthSuccess('post_sent', secondPost), {
    key: 'post_sent:02', code: 'post_sent', postId: '02', dueAt: '2026-12-17T02:00:00.000Z',
  });
  rejectsSafely(() => healthSuccess('post_sent', { ...secondPost, dueAt: '2026-12-21T02:00:00.000Z' }));
  rejectsSafely(() => healthSuccess('round_queued', 1));
  rejectsSafely(() => healthSuccess('round_queued', 5));
  rejectsSafely(() => healthSuccess('round_queued', '2'));
  rejectsSafely(() => healthSuccess('post_failed', firstPost));
  const successes = [...firstRoundSent(), secondRound];
  const health = makeHealthReport({
    checkedAt: secondRoundObservedAt, metrics: secondRoundMetrics, successes,
  });
  assert.deepEqual(health.successes, successes);
  assert.equal(validateHealthReport(health), health);
});

test('rejects a fourth-round event before the campaign with zero observed posts', async () => {
  const { healthSuccess, makeHealthReport } = await contract();
  rejectsSafely(() => makeHealthReport({
    checkedAt: '2026-12-11T05:00:00.000Z', successes: [healthSuccess('round_queued', 4)],
  }));
});

test('requires complete sent metrics to equal the count of post success events', async () => {
  const { validateHealthReport } = await contract();
  for (const [sentPosts, successes] of [[0, [firstSuccess]], [1, []]]) {
    rejectsSafely(() => validateHealthReport(report({
      checkedAt: firstPost.dueAt,
      metrics: { inspectedPosts: 1, matchedPosts: 1, duePosts: 1, sentPosts },
      successes,
    })));
  }
});

test('rejects a round one millisecond before its last predecessor is due', async () => {
  const { validateHealthReport } = await contract();
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: '2027-01-14T01:59:59.999Z',
    metrics: { ...secondRoundMetrics, duePosts: 9, sentPosts: 9 },
    successes: [...firstRoundSent().slice(0, 9), secondRound],
  })));
});

test('rejects a later round with a missing predecessor despite an equal total of sent posts', async () => {
  const { validateHealthReport } = await contract();
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: '2027-01-18T02:00:00.000Z',
    metrics: { ...secondRoundMetrics, duePosts: 11 },
    successes: [
      ...firstRoundSent().slice(1),
      { key: 'post_sent:11', code: 'post_sent', postId: '11', dueAt: '2027-01-18T02:00:00.000Z' },
      secondRound,
    ],
  })));
});

test('rejects a later round when the total of matched posts falls short', async () => {
  const { validateHealthReport } = await contract();
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: secondRoundObservedAt,
    metrics: { ...secondRoundMetrics, matchedPosts: 19 },
    successes: [...firstRoundSent(), secondRound],
  })));
});

test('rejects a round with a post incident affecting the claimed entries', async () => {
  const { healthIncident, validateHealthReport } = await contract();
  const incident = healthIncident('post_conflict', campaign().posts[19]);
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: secondRoundObservedAt,
    metrics: secondRoundMetrics,
    successes: [...firstRoundSent(), secondRound],
    incidents: [incident],
  })));
});

test('accepts eligible rounds and sent-post evidence alongside unrelated post incidents', async () => {
  const { healthIncident, validateHealthReport } = await contract();
  const health = report({
    checkedAt: secondRoundObservedAt,
    metrics: secondRoundMetrics,
    successes: [secondRound, ...firstRoundSent()],
    incidents: [healthIncident('post_conflict', campaign().posts[20])],
  });
  assert.equal(validateHealthReport(health), health);
});

test('rejects malformed, duplicate, prematurely due, or contradictory success events', async () => {
  const { validateHealthReport } = await contract();
  const postMetrics = { inspectedPosts: 1, matchedPosts: 1, duePosts: 1, sentPosts: 1 };
  for (const event of [
    { ...firstSuccess, key: 'post_sent:02' },
    { ...firstSuccess, dueAt: '2026-12-14T10:00:00.000+08:00' },
    { ...firstSuccess, assetId: 'private fixture' },
  ]) {
    rejectsSafely(() => validateHealthReport(report({
      checkedAt: firstPost.dueAt, successes: [event], metrics: postMetrics,
    })));
  }
  const sent = campaign().posts.map(({ id, dueAt }) => ({ key: `post_sent:${id}`, code: 'post_sent', postId: id, dueAt }));
  const fullMetrics = { inspectedPosts: 40, matchedPosts: 40, duePosts: 40, sentPosts: 40 };
  for (const event of [
    { ...secondRound, round: 1, key: 'round_queued:1' },
    { ...secondRound, round: 3 },
    { ...secondRound, postId: '01' },
    { key: 'notice', code: 'notice' },
  ]) {
    rejectsSafely(() => validateHealthReport(report({
      checkedAt: '2027-04-29T02:00:00.000Z', successes: [...sent, event], metrics: fullMetrics,
    })));
  }
  rejectsSafely(() => validateHealthReport(report({
    successes: [firstSuccess], metrics: postMetrics,
  })));
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: firstPost.dueAt, successes: [firstSuccess, firstSuccess], metrics: postMetrics,
  })));
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: firstPost.dueAt, incidents: [firstFailure], successes: [firstSuccess], metrics: postMetrics,
  })));
  rejectsSafely(() => validateHealthReport(report({ successes: Array(1) })));
  rejectsSafely(() => validateHealthReport(report({
    checkedAt: firstPost.dueAt, successes: Object.assign([firstSuccess], { secret: 'fixture' }), metrics: postMetrics,
  })));
});

test('only complete and open reports may carry success evidence', async () => {
  const { validateHealthReport } = await contract();
  for (const overrides of [
    { checkedAt: firstPost.dueAt, complete: false, incidents: [{ key: 'monitor_unavailable', code: 'monitor_unavailable' }] },
    { checkedAt: closedAt, complete: false, windowClosed: true },
    { checkedAt: closedAt },
  ]) {
    rejectsSafely(() => validateHealthReport(report({ ...overrides, successes: [firstSuccess] })));
  }
});

test('accepts all forty post events and three later-round events within the bounded contract', async () => {
  const { healthSuccess, validateHealthReport } = await contract();
  const observedAt = '2027-04-29T02:00:00.000Z';
  const successes = [
    ...campaign().posts.map(post => healthSuccess('post_sent', post)),
    ...[2, 3, 4].map(round => healthSuccess('round_queued', round)),
  ];
  const metrics = { inspectedPosts: 40, matchedPosts: 40, duePosts: 40, sentPosts: 40 };
  assert.equal(validateHealthReport(report({ checkedAt: observedAt, successes, metrics })).successes.length, 43);
  rejectsSafely(() => validateHealthReport(report({ checkedAt: observedAt, successes: [...successes, firstSuccess], metrics })));
});

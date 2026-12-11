import { isProxy } from 'node:util/types';
import { CAMPAIGN_WINDOW, campaignDueAt } from './refill-pum-buffer.mjs';

export const ALERT_REPOSITORY = 'awthedev-888/pum-content';
export const ALERT_OWNER = 'awthedev-888';
export const INCIDENT_CODES = Object.freeze([
  'buffer_disconnected', 'buffer_locked', 'queue_paused', 'channel_configuration',
  'channel_missing', 'post_failed', 'post_unconfirmed', 'post_conflict',
  'post_configuration', 'monitor_unavailable',
]);

const CAMPAIGN_ID = 'pum-instagram-2026';
const CAMPAIGN_POST_COUNT = 40;
const ROUND_SIZE = 10;
const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);
const DUE_BY_ID = new Map(Array.from({ length: CAMPAIGN_POST_COUNT }, (_, index) => [
  String(index + 1).padStart(2, '0'),
  campaignDueAt(index),
]));
const POST_IDS = [...DUE_BY_ID.keys()];
const MAX_INCIDENTS = 100;
const MAX_SUCCESSES = 43;
const MAX_METRIC = 1_000_000;
const REPORT_OPTIONS = ['checkedAt', 'windowClosed', 'complete', 'incidents', 'metrics', 'successes'];
const REPORT_FIELDS = ['schemaVersion', 'campaignId', ...REPORT_OPTIONS];
const ZERO_METRICS = { inspectedPosts: 0, matchedPosts: 0, duePosts: 0, sentPosts: 0 };
const METRIC_FIELDS = Object.keys(ZERO_METRICS);

function requireValid(condition) {
  if (!condition) throw new Error('Invalid PUM health report');
}

function isPlainRecord(value) {
  return value !== null && typeof value === 'object' && !isProxy(value) &&
    Object.getPrototypeOf(value) === Object.prototype;
}

function hasDataField(record, key) {
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  return descriptor?.enumerable === true && Object.hasOwn(descriptor, 'value');
}

function checkFields(record, allowed, exact = true) {
  requireValid(isPlainRecord(record));
  const fields = Reflect.ownKeys(record);
  requireValid(!exact || fields.length === allowed.length);
  requireValid(fields.every(field => allowed.includes(field) && hasDataField(record, field)));
}

function checkList(values, limit) {
  requireValid(!isProxy(values) && Array.isArray(values) &&
    Object.getPrototypeOf(values) === Array.prototype && values.length <= limit);
  requireValid(Reflect.ownKeys(values).length === values.length + 1);
  for (let index = 0; index < values.length; index += 1) {
    requireValid(hasDataField(values, index));
  }
}

function isCanonicalTimestamp(value) {
  if (typeof value !== 'string' || (value.length !== 24 && value.length !== 27)) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value;
}

function checkPostIdentity(id, dueAt) {
  requireValid(DUE_BY_ID.has(id) && DUE_BY_ID.get(id) === dueAt);
}

function checkCampaign(campaign) {
  if (campaign === undefined) return;
  requireValid(isPlainRecord(campaign) && hasDataField(campaign, 'campaignId') &&
    campaign.campaignId === CAMPAIGN_ID && hasDataField(campaign, 'posts'));
  checkList(campaign.posts, CAMPAIGN_POST_COUNT);
  requireValid(campaign.posts.length === CAMPAIGN_POST_COUNT);
  const ids = new Set();
  for (const post of campaign.posts) {
    requireValid(isPlainRecord(post) && hasDataField(post, 'id') && hasDataField(post, 'dueAt'));
    checkPostIdentity(post.id, post.dueAt);
    requireValid(!ids.has(post.id));
    ids.add(post.id);
  }
}

function checkPostEvent(event) {
  checkFields(event, ['key', 'code', 'postId', 'dueAt']);
  checkPostIdentity(event.postId, event.dueAt);
  requireValid(event.key === `${event.code}:${event.postId}`);
}

function checkIncident(incident) {
  requireValid(isPlainRecord(incident) && hasDataField(incident, 'code') && INCIDENT_CODES.includes(incident.code));
  if (incident.code.startsWith('post_')) {
    checkPostEvent(incident);
    return;
  }
  checkFields(incident, ['key', 'code']);
  requireValid(incident.key === incident.code);
}

function checkSuccess(success, checkedTime, postIncidentIds) {
  requireValid(isPlainRecord(success) && hasDataField(success, 'code'));
  if (success.code === 'post_sent') {
    checkPostEvent(success);
    requireValid(Date.parse(success.dueAt) <= checkedTime && !postIncidentIds.has(success.postId));
    return;
  }
  checkFields(success, ['key', 'code', 'round']);
  requireValid(success.code === 'round_queued' && [2, 3, 4].includes(success.round) &&
    success.key === `round_queued:${success.round}`);
}

function checkMetrics(metrics) {
  checkFields(metrics, METRIC_FIELDS);
  requireValid(Object.values(metrics).every(value => Number.isInteger(value) && value >= 0 && value <= MAX_METRIC));
  const { inspectedPosts, matchedPosts, duePosts, sentPosts } = metrics;
  requireValid(matchedPosts <= Math.min(inspectedPosts, CAMPAIGN_POST_COUNT) &&
    duePosts <= CAMPAIGN_POST_COUNT && sentPosts <= Math.min(matchedPosts, duePosts));
}

function checkRoundEvidence(round, checkedTime, matchedPosts, sentPostIds, postIncidentIds) {
  const predecessors = POST_IDS.slice(0, (round - 1) * ROUND_SIZE);
  const roundEnd = round * ROUND_SIZE;
  requireValid(matchedPosts >= roundEnd && Date.parse(DUE_BY_ID.get(predecessors.at(-1))) <= checkedTime);
  requireValid(predecessors.every(id => sentPostIds.has(id)));
  requireValid(POST_IDS.slice(0, roundEnd).every(id => !postIncidentIds.has(id)));
}

export function validateHealthReport(report, campaign) {
  checkFields(report, REPORT_FIELDS);
  const { schemaVersion, campaignId, checkedAt, windowClosed, complete, incidents, metrics, successes } = report;
  requireValid(schemaVersion === 2 && campaignId === CAMPAIGN_ID && isCanonicalTimestamp(checkedAt) &&
    typeof windowClosed === 'boolean' && typeof complete === 'boolean');
  const checkedTime = Date.parse(checkedAt);
  checkList(incidents, MAX_INCIDENTS);
  checkList(successes, MAX_SUCCESSES);
  requireValid(successes.length === 0 || (complete && checkedTime < CLOSES_AT));
  if (windowClosed) {
    requireValid(!complete && incidents.length === 0 && checkedTime >= CLOSES_AT);
  } else {
    requireValid(complete || incidents.length > 0);
  }
  const keys = new Set();
  const postIncidentIds = new Set();
  for (const incident of incidents) {
    checkIncident(incident);
    requireValid(!keys.has(incident.key));
    keys.add(incident.key);
    if (incident.code.startsWith('post_')) postIncidentIds.add(incident.postId);
  }
  requireValid(!complete || !keys.has('monitor_unavailable'));
  const sentPostIds = new Set();
  const rounds = [];
  for (const success of successes) {
    checkSuccess(success, checkedTime, postIncidentIds);
    requireValid(!keys.has(success.key));
    keys.add(success.key);
    if (success.code === 'post_sent') sentPostIds.add(success.postId);
    else rounds.push(success.round);
  }
  checkMetrics(metrics);
  requireValid(!complete || sentPostIds.size === metrics.sentPosts);
  for (const round of rounds) {
    checkRoundEvidence(round, checkedTime, metrics.matchedPosts, sentPostIds, postIncidentIds);
  }
  checkCampaign(campaign);
  return report;
}

export function makeHealthReport(options, campaign) {
  checkFields(options, REPORT_OPTIONS, false);
  const {
    checkedAt, windowClosed = false, complete = true, incidents = [], metrics = { ...ZERO_METRICS }, successes = [],
  } = options;
  const report = { schemaVersion: 2, campaignId: CAMPAIGN_ID, checkedAt, windowClosed, complete, incidents, metrics, successes };
  return validateHealthReport(report, campaign);
}

function makePostEvent(code, post) {
  requireValid(isPlainRecord(post) && hasDataField(post, 'id') && hasDataField(post, 'dueAt'));
  checkPostIdentity(post.id, post.dueAt);
  return { key: `${code}:${post.id}`, code, postId: post.id, dueAt: post.dueAt };
}

export function healthIncident(code, post) {
  requireValid(INCIDENT_CODES.includes(code));
  if (code.startsWith('post_')) return makePostEvent(code, post);
  requireValid(post === undefined);
  return { key: code, code };
}

export function healthSuccess(code, postOrRound) {
  if (code === 'post_sent') return makePostEvent(code, postOrRound);
  requireValid(code === 'round_queued' && [2, 3, 4].includes(postOrRound));
  return { key: `round_queued:${postOrRound}`, code, round: postOrRound };
}

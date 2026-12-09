import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BufferClient, CAMPAIGN_WINDOW, loadCampaign, validateCampaign } from './refill-pum-buffer.mjs';
import { healthIncident, makeHealthReport } from './pum-alert-contract.mjs';

const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);
const GRACE_MS = 30 * 60 * 1000;
const MAX_REQUESTS = 6;
const PAGE_SIZE = 100;
const POST_STATUSES = ['draft', 'error', 'needs_approval', 'scheduled', 'sending', 'sent'];
const OPEN_POST_STATUSES = ['scheduled', 'sending', 'sent'];
const BUFFER_TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isNonempty = value => typeof value === 'string' && value.trim().length > 0;
const normalizeCaption = text => (text ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
const normalizeHandle = handle => handle.replace(/^@/, '').toLowerCase();

function requireMetadata(condition) {
  if (!condition) throw new Error('Incomplete Buffer health metadata');
}

function unavailable(now, channelIncidents = []) {
  return makeHealthReport({
    checkedAt: now.toISOString(),
    complete: false,
    incidents: [...channelIncidents, healthIncident('monitor_unavailable')],
  });
}

function closed(now) {
  return makeHealthReport({ checkedAt: now.toISOString(), windowClosed: true, complete: false });
}

function validateLoadedCampaign(campaign) {
  validateCampaign(campaign);
  requireMetadata(campaign.posts.every(post => isNonempty(post.text)));
}

function validateChannelIdentity(channel) {
  requireMetadata(isRecord(channel) && [channel.id, channel.name, channel.service].every(isNonempty));
}

function channelState(channel, target) {
  if (channel === null) return { usable: false, incidents: [healthIncident('channel_missing')] };
  validateChannelIdentity(channel);
  if (channel.id !== target.channelId || channel.service !== target.service || normalizeHandle(channel.name) !== target.handle) {
    return { usable: false, incidents: [healthIncident('channel_configuration')] };
  }

  const { isDisconnected, isLocked, isQueuePaused, allowedActions, timezone, type } = channel;
  requireMetadata([isDisconnected, isLocked, isQueuePaused].every(flag => typeof flag === 'boolean') &&
    Array.isArray(allowedActions) && allowedActions.every(isNonempty) && isNonempty(timezone) && isNonempty(type));

  const incidents = [];
  if (isDisconnected) incidents.push(healthIncident('buffer_disconnected'));
  if (isLocked) incidents.push(healthIncident('buffer_locked'));
  if (isQueuePaused) incidents.push(healthIncident('queue_paused'));
  if (timezone !== target.timezone || !allowedActions.includes('manageUpdates') || !['business', 'account'].includes(type)) {
    incidents.push(healthIncident('channel_configuration'));
  }
  return { usable: true, incidents };
}

function postMetadataComplete(post) {
  requireMetadata(
    (post.schedulingType === null || isNonempty(post.schedulingType)) &&
    Array.isArray(post.assets) &&
    post.assets.every(asset => isRecord(asset) && isNonempty(asset.id) && isNonempty(asset.mimeType)) &&
    (post.metadata === null || (isRecord(post.metadata) &&
      isNonempty(post.metadata.type) && typeof post.metadata.shouldShareToFeed === 'boolean')),
  );
}

function isAutomaticFeedImage(post) {
  return OPEN_POST_STATUSES.includes(post.status) &&
    post.schedulingType === 'automatic' &&
    post.metadata?.type === 'post' && post.metadata.shouldShareToFeed === true &&
    post.assets.length === 1 && post.assets[0].mimeType.startsWith('image/');
}

function validateHistory(posts, channelId) {
  requireMetadata(Array.isArray(posts));
  const ids = new Set();
  return posts.map(post => {
    requireMetadata(isRecord(post) && isNonempty(post.id) && post.channelId === channelId &&
      !ids.has(post.id) && (post.text === null || typeof post.text === 'string') && POST_STATUSES.includes(post.status));
    const due = post.dueAt === null ? null : Date.parse(post.dueAt);
    requireMetadata(due === null || (typeof post.dueAt === 'string' && BUFFER_TIMESTAMP.test(post.dueAt) && Number.isFinite(due)));
    ids.add(post.id);
    return { post, due, caption: normalizeCaption(post.text) };
  });
}

function evaluateHistory({ campaign, state, posts, now, graceMs }) {
  const checkedAt = now.toISOString();
  const incidents = [...state.incidents];
  if (!state.usable) return makeHealthReport({ checkedAt, complete: false, incidents }, campaign);

  requireMetadata(Number.isFinite(graceMs) && graceMs >= 0);
  const history = validateHistory(posts, campaign.target.channelId);
  const metrics = { inspectedPosts: history.length, matchedPosts: 0, duePosts: 0, sentPosts: 0 };

  for (const entry of campaign.posts) {
    const due = Date.parse(entry.dueAt);
    const caption = normalizeCaption(entry.text);
    const matches = history.filter(record => record.due === due || record.caption === caption);
    const [match] = matches;
    const isDue = now.getTime() >= due;
    const overdue = now.getTime() >= due + graceMs;
    if (isDue) metrics.duePosts += 1;

    if (matches.length > 1 || (match && (match.due !== due || match.post.text !== entry.text))) {
      incidents.push(healthIncident('post_conflict', entry));
      continue;
    }
    if (!match) {
      if (overdue) incidents.push(healthIncident('post_unconfirmed', entry));
      continue;
    }

    metrics.matchedPosts += 1;
    if (match.post.status === 'error') {
      incidents.push(healthIncident('post_failed', entry));
      continue;
    }
    postMetadataComplete(match.post);
    if (!isAutomaticFeedImage(match.post)) incidents.push(healthIncident('post_configuration', entry));
    else if (match.post.status === 'sent') {
      if (isDue) metrics.sentPosts += 1;
    } else if (overdue) incidents.push(healthIncident('post_unconfirmed', entry));
  }

  return makeHealthReport({ checkedAt, incidents, metrics }, campaign);
}

export function evaluatePumHealth({ campaign, channel, posts, now = new Date(), graceMs = GRACE_MS }) {
  if (now.getTime() >= CLOSES_AT) return closed(now);
  let state;
  try {
    validateLoadedCampaign(campaign);
    state = channelState(channel, campaign.target);
    return evaluateHistory({ campaign, state, posts, now, graceMs });
  } catch {
    return unavailable(now, state?.incidents);
  }
}

async function findChannel(request, target) {
  const data = await request('query HealthOrganizations { account { organizations { id } } }');
  const organizations = data.account?.organizations;
  requireMetadata(Array.isArray(organizations) && organizations.every(org => isNonempty(org?.id)));
  requireMetadata(new Set(organizations.map(org => org.id)).size === organizations.length);

  const matches = [];
  for (const { id: organizationId } of organizations) {
    const { channels } = await request(`query HealthChannels($organizationId: OrganizationId!) {
      channels(input: { organizationId: $organizationId }) {
        id name service type timezone isQueuePaused isDisconnected isLocked allowedActions
      }
    }`, { organizationId });
    requireMetadata(Array.isArray(channels));
    for (const channel of channels) {
      validateChannelIdentity(channel);
      if (channel.id === target.channelId || (channel.service === target.service && normalizeHandle(channel.name) === target.handle)) {
        matches.push({ organizationId, channel });
      }
    }
  }

  if (matches.length > 1) return { state: { usable: false, incidents: [healthIncident('channel_configuration')] } };
  const match = matches[0];
  return { organizationId: match?.organizationId, state: channelState(match?.channel ?? null, target) };
}

async function listHistory(request, organizationId, channelId) {
  const posts = [];
  const cursors = new Set();
  let after = null;
  do {
    const data = await request(`query HealthHistory($organizationId: OrganizationId!, $channelId: ChannelId!, $after: String) {
      posts(first: ${PAGE_SIZE}, after: $after, input: {
        organizationId: $organizationId
        filter: { channelIds: [$channelId], status: [${POST_STATUSES.join(', ')}] }
        sort: [{ field: createdAt, direction: asc }]
      }) {
        edges { node {
          id channelId text dueAt status schedulingType assets { id mimeType }
          metadata { ... on InstagramPostMetadata { type shouldShareToFeed } }
        } }
        pageInfo { hasNextPage endCursor }
      }
    }`, { organizationId, channelId, after });
    const page = data.posts;
    requireMetadata(Array.isArray(page?.edges) && page.edges.length <= PAGE_SIZE &&
      typeof page.pageInfo?.hasNextPage === 'boolean');
    for (const edge of page.edges) posts.push(edge?.node);
    if (!page.pageInfo.hasNextPage) return posts;
    after = page.pageInfo.endCursor;
    requireMetadata(isNonempty(after) && !cursors.has(after));
    cursors.add(after);
  } while (true);
}

export async function readPumHealth({ client, campaign, now, clock = () => now ?? new Date() } = {}) {
  const checkedAt = now ?? clock();
  if (checkedAt.getTime() >= CLOSES_AT) return closed(checkedAt);
  let requests = 0;
  let observedClosure;
  let channel;
  const assertOpen = () => {
    const current = clock();
    if (current.getTime() >= CLOSES_AT) {
      observedClosure = current;
      throw new Error('PUM campaign window closed');
    }
  };
  const request = (query, variables) => {
    assertOpen();
    requireMetadata(requests < MAX_REQUESTS);
    requests += 1;
    return client.request(query, variables);
  };

  try {
    validateLoadedCampaign(campaign);
    channel = await findChannel(request, campaign.target);
    const { organizationId, state } = channel;
    const posts = state.usable ? await listHistory(request, organizationId, campaign.target.channelId) : [];
    assertOpen();
    return evaluateHistory({ campaign, state, posts, now: checkedAt, graceMs: GRACE_MS });
  } catch {
    return observedClosure ? closed(observedClosure) : unavailable(checkedAt, channel?.state.incidents);
  }
}

export async function runHealthCheck({ root, client, now, clock = () => now ?? new Date(), campaignLoader = loadCampaign } = {}) {
  const checkedAt = now ?? clock();
  if (checkedAt.getTime() >= CLOSES_AT) return closed(checkedAt);
  try {
    const campaign = await campaignLoader({ root });
    const effectiveClient = client ?? new BufferClient({ token: process.env.BUFFER_API_KEY, maxRequests: MAX_REQUESTS });
    return await readPumHealth({ client: effectiveClient, campaign, now: checkedAt, clock });
  } catch {
    return unavailable(checkedAt);
  }
}

async function main() {
  const reportPath = process.env.PUM_HEALTH_REPORT;
  if (!reportPath) throw new Error('Missing health report destination');
  const report = await runHealthCheck();
  await writeFile(reportPath, JSON.stringify(report) + '\n', { mode: 0o600 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('Unable to write PUM health report.\n');
    process.exitCode = 1;
  });
}

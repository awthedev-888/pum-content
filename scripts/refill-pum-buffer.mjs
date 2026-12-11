import { createHash } from 'node:crypto';
import { appendFile, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAMPAIGN_PATH = 'campaigns/pum-instagram-2026/campaign.json';
const BATCHES = ['batches/2026-12-07-pum-instagram', 'batches/2026-12-07-pum-instagram-30'];
const ROUND_SIZE = 10;
const POST_COUNT = 40;
const START = Date.parse('2026-12-14T02:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
export const CAMPAIGN_WINDOW = Object.freeze({ firstDueAt: '2026-12-14T02:00:00.000Z', lastDueAt: '2027-04-29T02:00:00.000Z', closesAt: '2027-04-30T02:00:00.000Z' });
const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const VERIFIED_CHANNEL_ID = '6a977f85065799be466f19c3';
const POST_FIELDS = 'id channelId text dueAt status schedulingType assets { id mimeType source status } metadata { ... on InstagramPostMetadata { type shouldShareToFeed } }';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const normalize = text => String(text ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

export function campaignDueAt(index) {
  if (!Number.isInteger(index) || index < 0 || index >= POST_COUNT) throw new RangeError('PUM campaign index must be between 0 and 39');
  const days = 7 * Math.floor(index / 2) + 3 * (index % 2);
  return new Date(START + days * DAY).toISOString();
}

export function validateCampaign(campaign) {
  if (campaign?.campaignId !== 'pum-instagram-2026' || campaign.target?.handle !== 'pum_indonesia' || campaign.target?.channelId !== VERIFIED_CHANNEL_ID || campaign.target?.service !== 'instagram' || campaign.target?.timezone !== 'Asia/Makassar' || campaign.queueLimit !== 10) throw new Error('Invalid campaign or target channel configuration');
  if (!Array.isArray(campaign.posts) || campaign.posts.length !== POST_COUNT) throw new Error('Campaign must contain exactly 40 posts in four rounds of ten');
  const captions = new Set();
  const images = new Set();
  for (const [index, post] of campaign.posts.entries()) {
    const id = String(index + 1).padStart(2, '0');
    if (post.id !== id || !new RegExp(`^${id}-[a-z0-9-]+$`).test(post.slug)) throw new Error(`Invalid or duplicate campaign id/slug at entry ${id}`);
    if (post.dueAt !== campaignDueAt(index)) throw new Error(`Invalid Monday/Thursday 10:00 WITA schedule for ${id}`);
    const batch = BATCHES[index < ROUND_SIZE ? 0 : 1];
    if (post.imagePath !== `${batch}/images/${post.slug}.png` || post.captionPath !== `${batch}/captions/${post.slug}.md`) throw new Error(`Image/caption pairing mismatch for ${id}`);
    if (![post.imageSha256, post.captionSha256].every(s => /^[a-f0-9]{64}$/.test(s))) throw new Error(`Invalid source hash for ${id}`);
    if (images.has(post.imageSha256)) throw new Error(`Duplicate image hash for ${id}`);
    images.add(post.imageSha256);
    if (post.text !== undefined) {
      if (!post.text.trim() || [...post.text].length > 2200) throw new Error(`Empty or oversized Instagram caption for ${id}`);
      if (captions.has(normalize(post.text))) throw new Error(`Duplicate caption for ${id}`);
      captions.add(normalize(post.text));
    }
  }
  return campaign;
}

async function sourceBytes(root, relativePath) {
  const resolved = await realpath(path.resolve(root, relativePath));
  if (!resolved.startsWith(`${await realpath(root)}${path.sep}`)) throw new Error('Source path must stay inside the repository');
  return readFile(resolved);
}

function validatePng(bytes, expectedHash, id) {
  if (sha256(bytes) !== expectedHash) throw new Error(`Image hash mismatch for ${id}`);
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error(`Image exceeds Buffer 10 MB limit for ${id}`);
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || bytes.readUInt32BE(8) !== 13 || bytes.subarray(12, 16).toString('ascii') !== 'IHDR') throw new Error(`Invalid PNG bytes for ${id}`);
  if (bytes.readUInt32BE(16) !== 1080 || bytes.readUInt32BE(20) !== 1350) throw new Error(`Invalid PNG dimensions for ${id}; expected 1080x1350`);
  if (!bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))) throw new Error(`Incomplete PNG bytes for ${id}`);
}

export async function loadCampaign({ root = ROOT, campaignPath = CAMPAIGN_PATH } = {}) {
  const campaign = JSON.parse(await sourceBytes(root, campaignPath));
  validateCampaign(campaign);
  for (const post of campaign.posts) {
    post.imageBytes = await sourceBytes(root, post.imagePath);
    validatePng(post.imageBytes, post.imageSha256, post.id);
    const caption = await sourceBytes(root, post.captionPath);
    if (sha256(caption) !== post.captionSha256) throw new Error(`Caption hash mismatch for ${post.id}`);
    post.captionBytes = caption;
    post.text = caption.toString('utf8').trim();
  }
  return validateCampaign(campaign);
}

function timestamp(value) {
  if (value == null) return null;
  const result = Date.parse(value);
  if (!Number.isFinite(result)) throw new Error('Buffer returned an invalid post timestamp; review required');
  return result;
}

export function selectPostsToCreate({ campaign, existingPosts, bindingsById = new Map(), now = new Date() }) {
  validateCampaign(campaign);
  if (!Number.isFinite(now.getTime())) throw new Error('Invalid current time');
  const planned = [], skipped = [], expired = [], matchesById = new Map();
  const capacity = Math.max(0, campaign.queueLimit - existingPosts.filter(p => ['scheduled', 'sending'].includes(p.status)).length);
  for (const post of campaign.posts) {
    const due = Date.parse(post.dueAt);
    const bound = bindingsById.get(post.id);
    const matches = existingPosts.filter(p => (bound && p.id === bound.bufferPostId) || timestamp(p.dueAt) === due || normalize(p.text) === normalize(post.text));
    if (matches.length > 1) throw new Error(`Duplicate or conflicting Buffer posts for ${post.id}; review required`);
    if (bound && !matches.length) throw new Error(`Bound Buffer post is missing for ${post.id}; review required`);
    if (matches.length) {
      const match = matches[0];
      if (bound && match.id !== bound.bufferPostId) throw new Error(`Bound Buffer post identity changed for ${post.id}; review required`);
      if (timestamp(match.dueAt) !== due || match.text !== post.text) throw new Error(`Caption/date conflict for ${post.id}; review required`);
      if (!['scheduled', 'sending', 'sent'].includes(match.status)) throw new Error(`Campaign ${post.id} has an unexpected Buffer status; review required`);
      if (match.status === 'sent' && due > now.getTime()) throw new Error(`Campaign ${post.id} is marked sent before its due time; review required`);
      if (match.schedulingType !== 'automatic') throw new Error(`Campaign ${post.id} is not automatic publishing; review required`);
      if (match.metadata?.type !== 'post' || match.metadata?.shouldShareToFeed !== true) throw new Error(`Campaign ${post.id} is not the authorised feed post; review required`);
      if (match.assets?.length !== 1 || !match.assets[0].id || !match.assets[0].mimeType?.startsWith('image/')) throw new Error(`Campaign ${post.id} has no single image asset; review required`);
      if (bound && match.assets[0].id !== bound.assetId) throw new Error(`Bound Buffer asset identity changed for ${post.id}; review required`);
      matchesById.set(post.id, match);
      skipped.push({ ...post, bufferPostId: match.id, status: match.status });
    } else if (due <= now.getTime()) expired.push(post);
  }
  // A vacancy is not a completed round. Every predecessor must still be
  // provable as an exact, successfully sent post in the complete history.
  const rounds = Array.from({ length: POST_COUNT / ROUND_SIZE }, (_, index) => campaign.posts.slice(index * ROUND_SIZE, (index + 1) * ROUND_SIZE));
  const currentRound = rounds.findIndex(posts => !posts.every(post => matchesById.get(post.id)?.status === 'sent'));
  if (currentRound < 0) return { planned, skipped, expired, capacity, round: null, waiting: 'Campaign complete' };
  if (rounds.slice(currentRound + 1).flat().some(post => matchesById.has(post.id))) throw new Error('Future campaign round already exists before all predecessor posts were sent; review required');
  const current = rounds[currentRound];
  const missing = current.filter(post => !matchesById.has(post.id));
  let waiting = null;
  if (missing.some(post => Date.parse(post.dueAt) <= now.getTime())) waiting = 'Missing overdue entry in current round; review required';
  else if (!missing.length) waiting = 'Waiting for all ten current-round posts to be sent';
  else if (capacity < missing.length) waiting = 'Waiting for capacity for the entire remaining current round';
  else planned.push(...missing);
  return { planned, skipped, expired, capacity, round: currentRound + 1, waiting };
}

export class BufferClient {
  constructor({ token, fetchImpl = fetch, timeoutMs = 30_000, maxRequests = 120, clock = () => new Date() } = {}) {
    if (!token) throw new Error('BUFFER_API_KEY is required');
    this.token = token;
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.maxRequests = maxRequests;
    this.clock = clock;
    this.requests = 0;
  }

  async fetchOnce(url, options, { mutation = false, upload = false } = {}) {
    const now = this.clock();
    if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid current time for Buffer request');
    const remaining = CLOSES_AT - now.getTime();
    if (remaining <= 0) throw new Error('PUM campaign window closed; Buffer request skipped');
    if (++this.requests > this.maxRequests) throw new Error('Buffer request budget exceeded; refusing incomplete reconciliation');
    let response;
    try {
      response = await this.fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(Math.min(this.timeoutMs, remaining)) });
    } catch {
      throw new Error(mutation || upload ? 'Buffer write outcome uncertain; review Buffer before another run. No automatic retry.' : 'Buffer read request failed or timed out; no writes attempted by this request');
    }
    if (!response.ok) {
      const retry = response.headers.get('Retry-After');
      const safeRetry = retry && /^\d+$/.test(retry) ? `; Retry-After ${retry} seconds` : '';
      throw new Error(`Buffer ${upload ? 'upload' : 'API'} HTTP ${response.status}${safeRetry}${mutation || upload ? '; review write outcome before rerun' : ''}`);
    }
    return response;
  }

  async request(query, variables = {}, { mutation = false } = {}) {
    const response = await this.fetchOnce('https://api.buffer.com', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` }, body: JSON.stringify({ query, variables }),
    }, { mutation });
    let payload;
    try { payload = await response.json(); } catch { throw new Error(`Invalid Buffer response${mutation ? '; write outcome uncertain, review required' : ''}`); }
    // Remote messages may include submitted text or sensitive details. Never log their raw bodies.
    if (payload.errors?.length || !payload.data) throw new Error(`Buffer GraphQL request failed${mutation ? '; write outcome uncertain, review required' : ''}`);
    return payload.data;
  }

  async discoverInstagramChannel() {
    const data = await this.request('query CampaignOrganizations { account { organizations { id } } }');
    if (!Array.isArray(data.account?.organizations)) throw new Error('Invalid Buffer organization response');
    const matches = [];
    for (const org of data.account.organizations) {
      const result = await this.request(`query CampaignChannels($organizationId: OrganizationId!) {
        channels(input: { organizationId: $organizationId }) {
          id name service type timezone isQueuePaused isDisconnected isLocked allowedActions
          metadata { ... on InstagramMetadata { defaultToReminders } }
        }
      }`, { organizationId: org.id });
      if (!Array.isArray(result.channels)) throw new Error('Invalid Buffer channels response');
      for (const channel of result.channels) {
        if (channel.service === 'instagram' && String(channel.name).replace(/^@/, '').toLowerCase() === 'pum_indonesia') matches.push({ organizationId: org.id, channel });
      }
    }
    if (matches.length !== 1) throw new Error(`Expected exactly one Instagram channel @pum_indonesia; found ${matches.length}`);
    const { organizationId, channel } = matches[0];
    if (channel.id !== VERIFIED_CHANNEL_ID) throw new Error('PUM Buffer channel ID does not match the verified channel');
    if (channel.isDisconnected !== false || channel.isLocked !== false) throw new Error('PUM Buffer channel is disconnected, locked or unverified');
    if (channel.isQueuePaused !== false) throw new Error('PUM Buffer queue is paused or unverified');
    if (!channel.allowedActions?.includes('manageUpdates')) throw new Error('PUM Buffer channel lacks manageUpdates access');
    if (channel.timezone !== 'Asia/Makassar') throw new Error('PUM channel timezone must be Asia/Makassar');
    // Official Posts & Scheduling: Instagram personal profile only supports reminders.
    if (!['business', 'account'].includes(channel.type)) throw new Error('PUM Instagram channel does not verify automatic publishing support');
    return { organizationId, channelId: channel.id };
  }

  async listPosts({ organizationId, channelId }) {
    const posts = new Map(), cursors = new Set();
    let after = null;
    do {
      const data = await this.request(`query CampaignHistory($organizationId: OrganizationId!, $channelId: ChannelId!, $after: String) {
        posts(first: 100, after: $after, input: {
          organizationId: $organizationId
          filter: { channelIds: [$channelId], status: [draft, error, needs_approval, scheduled, sending, sent] }
          sort: [{ field: createdAt, direction: asc }]
        }) { edges { node { ${POST_FIELDS} } } pageInfo { hasNextPage endCursor } }
      }`, { organizationId, channelId, after });
      const page = data.posts;
      if (!Array.isArray(page?.edges) || typeof page.pageInfo?.hasNextPage !== 'boolean') throw new Error('Invalid Buffer pagination response');
      for (const { node } of page.edges) {
        if (!node?.id || node.channelId !== channelId) throw new Error('Buffer returned an invalid or wrong-channel post');
        if (posts.has(node.id)) throw new Error('Buffer pagination returned duplicate posts; rerun read-only reconciliation');
        posts.set(node.id, node);
      }
      if (!page.pageInfo.hasNextPage) return [...posts.values()];
      after = page.pageInfo.endCursor;
      if (!after || cursors.has(after)) throw new Error('Buffer pagination cursor is missing or repeated');
      cursors.add(after);
    } while (true);
  }

  async uploadImage({ organizationId, post }) {
    validatePng(post.imageBytes, post.imageSha256, post.id);
    const metadata = `filename ${Buffer.from(path.basename(post.imagePath)).toString('base64')},organizationId ${Buffer.from(organizationId).toString('base64')}`;
    const response = await this.fetchOnce('https://uploads.buffer.com/uploads', {
      method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream', 'Upload-Length': String(post.imageBytes.length), 'Upload-Metadata': metadata }, body: post.imageBytes,
    }, { upload: true });
    let asset;
    try { asset = await response.json(); } catch { throw new Error('Buffer upload outcome uncertain; review required, no retry'); }
    if (response.status !== 201 || !asset.id || asset.status !== 'ready' || asset.type !== 'image' || asset.mimeType !== 'image/png' || asset.size !== post.imageBytes.length || asset.image?.width !== 1080 || asset.image?.height !== 1350) throw new Error('Buffer upload did not return the expected ready 1080x1350 PNG; review required');
    return asset;
  }

  async verifyImageAsset({ post, asset }) {
    let url;
    try { url = new URL(asset.source); } catch { throw new Error(`Missing Buffer image source for ${post.id}; review required`); }
    const trustedHost = url.hostname.endsWith('.buffer.com') || /^buffer-[a-z0-9-]+\.s3(?:\.[a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname);
    if (url.protocol !== 'https:' || !trustedHost || url.username || url.password || url.port || asset.status !== 'ready') throw new Error(`Unverified Buffer image source for ${post.id}; review required`);
    // The public asset request deliberately has no Authorization header.
    const response = await this.fetchOnce(url.href, { method: 'GET', headers: { Accept: 'image/png' } });
    const declaredLength = Number(response.headers.get('Content-Length'));
    if (declaredLength > MAX_IMAGE_BYTES) throw new Error(`Buffer image exceeds size limit for ${post.id}; review required`);
    const chunks = [];
    let length = 0;
    try {
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.length;
        if (length > MAX_IMAGE_BYTES) { await reader.cancel(); throw new Error('oversized'); }
        chunks.push(Buffer.from(value));
      }
    } catch { throw new Error(`Buffer image could not be verified for ${post.id}; review required`); }
    validatePng(Buffer.concat(chunks, length), post.imageSha256, post.id);
  }

  async createScheduledImagePost({ channelId, post, assetId }) {
    const input = { channelId, text: post.text, dueAt: post.dueAt, schedulingType: 'automatic', mode: 'customScheduled', assets: [{ image: { id: assetId, metadata: { altText: post.altText } } }], metadata: { instagram: { type: 'post', shouldShareToFeed: true } } };
    const data = await this.request(`mutation CreateCampaignPost($input: CreatePostInput!) {
      createPost(input: $input) {
        __typename ... on PostActionSuccess { post { ${POST_FIELDS} } }
        ... on MutationError { message }
      }
    }`, { input }, { mutation: true });
    const result = data.createPost?.post;
    if (!result?.id || result.channelId !== channelId || result.status !== 'scheduled' || result.schedulingType !== 'automatic' || timestamp(result.dueAt) !== Date.parse(post.dueAt) || result.text !== post.text || result.metadata?.type !== 'post' || result.metadata?.shouldShareToFeed !== true || result.assets?.length !== 1 || result.assets[0].id !== assetId) throw new Error('Buffer did not confirm the exact scheduled automatic image post; review required');
    return result;
  }
}

export async function runRefill({ client, campaign, bindings: verifiedBindings, dryRun = true, now = new Date(), clock = () => new Date() }) {
  validateCampaign(campaign);
  // Check every source before the first API read or write, including entries already queued.
  for (const post of campaign.posts) {
    validatePng(post.imageBytes, post.imageSha256, post.id);
    if (!Buffer.isBuffer(post.captionBytes) || sha256(post.captionBytes) !== post.captionSha256 || post.text !== post.captionBytes.toString('utf8').trim()) throw new Error(`Loaded caption hash/text mismatch for ${post.id}`);
  }
  const { emptyBindings, loadBindings, mergeBindings, validateBindings } = await import('./pum-buffer-bindings.mjs');
  let bindings = verifiedBindings === undefined ? await loadBindings({ campaign }) : validateBindings(verifiedBindings, campaign);
  const bindingsById = new Map(bindings.posts.map(binding => [binding.postId, binding]));
  const bind = (post, bufferPostId, assetId) => {
    const verified = { postId: post.id, bufferPostId, assetId, imageSha256: post.imageSha256 };
    bindings = mergeBindings(bindings, { ...emptyBindings(), posts: [verified] }, campaign);
  };
  const target = await client.discoverInstagramChannel();
  const existingPosts = await client.listPosts(target);
  const plan = selectPostsToCreate({ campaign, existingPosts, bindingsById, now });
  for (const post of plan.skipped) {
    const match = existingPosts.find(p => p.id === post.bufferPostId);
    const asset = match.assets[0];
    await client.verifyImageAsset({ post, asset });
    bind(post, match.id, asset.id);
  }
  const created = [];
  const expiredDuringRun = post => {
    const current = clock();
    if (!(current instanceof Date) || !Number.isFinite(current.getTime())) throw new Error('Invalid current time');
    if (Date.parse(post.dueAt) > current.getTime()) return false;
    plan.expired.push(post);
    plan.planned = plan.planned.filter(p => p.id !== post.id);
    return true;
  };
  if (!dryRun) for (const post of [...plan.planned]) {
    try {
      if (expiredDuringRun(post)) break;
      const asset = await client.uploadImage({ organizationId: target.organizationId, post });
      if (expiredDuringRun(post)) break;
      const result = await client.createScheduledImagePost({ channelId: target.channelId, post, assetId: asset.id });
      created.push({ campaignId: post.id, bufferPostId: result.id, dueAt: result.dueAt });
      bind(post, result.id, asset.id);
    } catch (error) {
      error.createdPosts = created;
      error.failedCampaignId = post.id;
      throw error;
    }
  }
  return { ...plan, created, bindings, inspectedCount: existingPosts.length };
}

function summary(result, dryRun) {
  return [`## PUM Buffer — ${dryRun ? 'Read-only dry run' : 'Live refill'}`, '', `- Inspected: ${result.inspectedCount} Buffer posts`, `- Round: ${result.round ?? 'all four complete'} of 4`, `- Queue slots free: ${result.capacity} of 10`, ...(result.waiting ? [`- ${result.waiting}`] : []), `- ${dryRun ? 'Would schedule' : 'Scheduled'}: ${dryRun ? result.planned.length : result.created.length}`, `- Already queued/sent: ${result.skipped.length}`, `- Missing overdue (never caught up): ${result.expired.length}`, '- Original draft brand status: pending; scheduling was explicitly authorised.', '', ...result.planned.map(p => `- ${p.id}: ${p.dueAt} (Monday/Thursday 10:00 WITA)`) ].join('\n') + '\n';
}

export async function main({ clock = () => new Date(), now = clock() } = {}) {
  if (process.argv.slice(2).some(arg => arg !== '--validate-only')) throw new Error('Only --validate-only is supported');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid current time');
  if (!process.argv.includes('--validate-only') && now.getTime() >= CLOSES_AT) {
    const report = '## PUM Buffer — Campaign window closed\n\nNo additional posts; offline exit after the final due date plus one day. This is not proof of publication.\n';
    process.stdout.write(report);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
    return;
  }
  const campaign = await loadCampaign();
  if (process.argv.includes('--validate-only')) { process.stdout.write('Validated 40 original PNG/caption pairs in four rounds of ten and Monday/Thursday 10:00 Asia/Makassar dates.\n'); return; }
  const setting = process.env.DRY_RUN ?? 'true';
  if (!['true', 'false'].includes(setting)) throw new Error('DRY_RUN must be true or false');
  const dryRun = setting === 'true';
  const reportPath = dryRun ? undefined : process.env.PUM_BINDINGS_REPORT;
  let receiptFor;
  if (reportPath) {
    const { emptyBindings, makeBindingsReceipt } = await import('./pum-buffer-bindings.mjs');
    receiptFor = bindings => makeBindingsReceipt({
      campaign, runId: process.env.GITHUB_RUN_ID, runAttempt: process.env.GITHUB_RUN_ATTEMPT,
      checkedAt: new Date(), bindings,
    });
    receiptFor(emptyBindings());
  }
  const result = await runRefill({ client: new BufferClient({ token: process.env.BUFFER_API_KEY, clock }), campaign, dryRun, now, clock });
  const report = summary(result, dryRun);
  process.stdout.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
  if (receiptFor) {
    const receipt = receiptFor(result.bindings);
    try {
      await writeFile(reportPath, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    } catch {
      throw new Error('PUM bindings receipt could not be saved; review required');
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(async error => {
  const report = `## PUM Buffer — Failed\n\n${error.message}\n${error.failedCampaignId ? `Campaign entry: ${error.failedCampaignId}; confirmed created before failure: ${error.createdPosts.length}. Review Buffer before rerun.\n` : ''}`;
  process.stderr.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
  process.exitCode = 1;
});

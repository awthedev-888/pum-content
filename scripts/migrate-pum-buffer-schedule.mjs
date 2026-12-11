import { createHash } from 'node:crypto';
import { appendFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BufferClient, CAMPAIGN_WINDOW, loadCampaign, validateCampaign } from './refill-pum-buffer.mjs';
import { makeBindingsReceipt, validateBindings } from './pum-buffer-bindings.mjs';

const FIRST = Date.parse('2026-12-14T02:00:00.000Z');
const WEEK = 7 * 86400000;
const FIELDS = `id channelId text dueAt status schedulingType
  assets { id mimeType source status }
  metadata { ... on InstagramPostMetadata { type shouldShareToFeed } }`;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const normalize = text => String(text ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
const fail = () => { throw new Error('PUM schedule migration requires review; no automatic retry'); };
const requireValid = value => { if (!value) fail(); };

function time(value) {
  requireValid(typeof value === 'string' && Number.isFinite(Date.parse(value)));
  return new Date(value).toISOString();
}

function checkedTime(value) {
  requireValid(value instanceof Date && Number.isFinite(value.getTime()));
  return value.getTime();
}

function validateSources(campaign) {
  validateCampaign(campaign);
  for (const post of campaign.posts) {
    requireValid(Buffer.isBuffer(post.imageBytes) && hash(post.imageBytes) === post.imageSha256 &&
      Buffer.isBuffer(post.captionBytes) && hash(post.captionBytes) === post.captionSha256 &&
      post.text === post.captionBytes.toString('utf8').trim());
  }
}

function preserved(post) {
  return JSON.stringify({ id: post.id, channelId: post.channelId, text: post.text,
    status: post.status, schedulingType: post.schedulingType,
    metadata: { type: post.metadata?.type, shouldShareToFeed: post.metadata?.shouldShareToFeed },
    assets: post.assets?.map(asset => ({ id: asset.id, mimeType: asset.mimeType })) });
}

export function planScheduleMigration({ campaign, existingPosts, now = new Date() }) {
  validateCampaign(campaign);
  const moment = checkedTime(now);
  requireValid(Array.isArray(existingPosts));
  const seen = new Set();
  for (const remote of existingPosts) {
    requireValid(typeof remote?.id === 'string' && remote.id && !seen.has(remote.id) && remote.channelId === campaign.target.channelId);
    seen.add(remote.id);
  }
  const entries = campaign.posts.slice(0, 10).map((post, index) => {
    requireValid(Date.parse(post.dueAt) > moment);
    const matches = existingPosts.filter(remote => normalize(remote.text) === normalize(post.text));
    requireValid(matches.length === 1);
    const remote = matches[0];
    const dueAt = time(remote.dueAt);
    requireValid(remote.text === post.text && [post.dueAt, new Date(FIRST + index * WEEK).toISOString()].includes(dueAt) &&
      remote.status === 'scheduled' && remote.schedulingType === 'automatic' &&
      remote.metadata?.type === 'post' && remote.metadata.shouldShareToFeed === true &&
      remote.assets?.length === 1 && typeof remote.assets[0].id === 'string' && remote.assets[0].id &&
      remote.assets[0].mimeType === 'image/png');
    return { post, remote, postId: post.id, bufferPostId: remote.id, beforeDueAt: dueAt, dueAt: post.dueAt };
  });
  const own = new Set(entries.map(entry => entry.bufferPostId));
  const targets = new Set(entries.map(entry => entry.dueAt));
  requireValid(existingPosts.every(remote => own.has(remote.id) || remote.dueAt == null || !targets.has(time(remote.dueAt))));
  return entries;
}

export async function runScheduleMigration({ client, campaign, dryRun = true, now = new Date(), clock = () => new Date(), onProgress = async () => {} }) {
  requireValid(typeof dryRun === 'boolean');
  validateSources(campaign);
  requireValid(checkedTime(now) < Date.parse(CAMPAIGN_WINDOW.closesAt));
  const target = await client.discoverInstagramChannel();
  requireValid(target.channelId === campaign.target.channelId);
  const entries = planScheduleMigration({ campaign, existingPosts: await client.listPosts(target), now });
  // Verify every original before moving even the first queued date.
  for (const entry of entries) await client.verifyImageAsset({ post: entry.post, asset: entry.remote.assets[0] });
  const planned = entries.filter(entry => entry.beforeDueAt !== entry.dueAt);
  const updated = [];
  const bounded = entry => ({ postId: entry.postId, bufferPostId: entry.bufferPostId, beforeDueAt: entry.beforeDueAt, dueAt: entry.dueAt });
  let attemptingPostId;
  const progress = phase => onProgress({ phase, dryRun, planned: planned.map(bounded),
    updated: updated.map(post => ({ ...post })), posts: entries.map(bounded),
    ...(attemptingPostId ? { attemptingPostId } : {}) });
  await progress('preflight_verified');
  if (dryRun) return { dryRun, confirmed: false, planned: planned.map(bounded), updated, posts: entries.map(bounded) };

  try {
    for (const entry of planned) {
      attemptingPostId = entry.postId;
      await progress('editing');
      const moment = checkedTime(clock());
      requireValid(Date.parse(entry.dueAt) > moment && moment < Date.parse(CAMPAIGN_WINDOW.closesAt));
      const input = { id: entry.bufferPostId, mode: 'customScheduled', dueAt: entry.dueAt };
      const data = await client.request(`mutation ReschedulePumPost($input: EditPostInput!) {
        editPost(input: $input) {
          __typename ... on PostActionSuccess { post { ${FIELDS} } }
          ... on MutationError { message }
        }
      }`, { input }, { mutation: true });
      const result = data.editPost;
      requireValid(result?.__typename === 'PostActionSuccess' && result.post &&
        preserved(result.post) === preserved(entry.remote) && time(result.post.dueAt) === entry.dueAt);
      updated.push(bounded(entry));
      await progress('migrating');
    }

    const final = planScheduleMigration({ campaign, existingPosts: await client.listPosts(target), now: new Date(checkedTime(clock())) });
    for (const [index, entry] of final.entries()) {
      requireValid(entry.beforeDueAt === entry.dueAt && preserved(entry.remote) === preserved(entries[index].remote));
    }
    const bindings = validateBindings({ schemaVersion: 1, campaignId: campaign.campaignId,
      posts: final.map(entry => ({ postId: entry.postId, bufferPostId: entry.bufferPostId,
        assetId: entry.remote.assets[0].id, imageSha256: entry.post.imageSha256 })) }, campaign);
    attemptingPostId = undefined;
    await progress('complete');
    return { dryRun, confirmed: true, planned: planned.map(bounded), updated,
      posts: final.map((entry,index)=>({ ...bounded(entries[index]), observedDueAt: entry.beforeDueAt })), bindings };
  } catch (error) {
    await progress('review_required');
    throw error;
  }
}

export async function main({ env = process.env, clock = () => new Date(), now = clock() } = {}) {
  if (checkedTime(now) >= Date.parse(CAMPAIGN_WINDOW.closesAt)) {
    process.stdout.write('PUM migration window closed; no network calls.\n');
    return;
  }
  requireValid(env.GITHUB_REPOSITORY === 'awthedev-888/pum-content' && env.GITHUB_REF === 'refs/heads/main' &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && ['true', 'false'].includes(env.DRY_RUN ?? 'true'));
  const dryRun = (env.DRY_RUN ?? 'true') === 'true';
  const campaign = await loadCampaign();
  const onProgress = async report => {
    if (env.PUM_MIGRATION_REPORT) await writeFile(env.PUM_MIGRATION_REPORT,
      JSON.stringify({ ...report, checkedAt: clock().toISOString() }) + '\n', { mode: 0o600 });
  };
  const result = await runScheduleMigration({ client: new BufferClient({ token: env.BUFFER_API_KEY, maxRequests: 60, clock }), campaign, dryRun, now, clock, onProgress });
  const report = { ...result, phase: dryRun ? 'preview' : 'complete', checkedAt: clock().toISOString() }; delete report.bindings;
  if (env.PUM_MIGRATION_REPORT) await writeFile(env.PUM_MIGRATION_REPORT, JSON.stringify(report) + '\n', { mode: 0o600 });
  if (!dryRun && result.confirmed) {
    requireValid(typeof env.PUM_BINDINGS_REPORT === 'string' && env.PUM_BINDINGS_REPORT);
    const receipt = makeBindingsReceipt({ campaign, runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT,
      checkedAt: clock(), bindings: result.bindings });
    await writeFile(env.PUM_BINDINGS_REPORT, JSON.stringify(receipt) + '\n', { mode: 0o600 });
  }
  const summary = `## PUM Monday/Thursday schedule migration\n\n${dryRun ? 'Read-only preview' : 'Verified live migration'}; ${result.planned.length} date changes planned; ${result.updated.length} confirmed edits.\n\n` +
    result.posts.map(post => `- Post ${post.postId}: ${post.dueAt} (Monday/Thursday 10:00 WITA)`).join('\n') + '\n';
  process.stdout.write(summary);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('PUM schedule migration stopped. Inspect current Buffer dates and rerun a fresh preview before recovery; no automatic retry.\n');
    process.exitCode = 1;
  });
}

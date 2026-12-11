import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAMPAIGN_ID = 'pum-instagram-2026';
export const BINDINGS_PATH = `campaigns/${CAMPAIGN_ID}/buffer-bindings.json`;
export const MAX_BINDINGS_BYTES = 40 * 1024;
export const MAX_BINDINGS_RECEIPT_BYTES = MAX_BINDINGS_BYTES + 1024;

const POST_ID = /^(?:0[1-9]|[1-3][0-9]|40)$/;
const REMOTE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const IMAGE_HASH = /^[a-f0-9]{64}$/;
const RUN_ID = /^[1-9][0-9]{0,19}$/;
const RUN_ATTEMPT = /^[1-9][0-9]{0,3}$/;
const POST_KEYS = ['postId', 'bufferPostId', 'assetId', 'imageSha256'];

const matches = (value, pattern) => typeof value === 'string' && pattern.test(value);
const exactKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

export function emptyBindings() {
  return { schemaVersion: 1, campaignId: CAMPAIGN_ID, posts: [] };
}

export function validateBindings(store, campaign) {
  if (!exactKeys(store, ['schemaVersion', 'campaignId', 'posts']) || store.schemaVersion !== 1
    || store.campaignId !== CAMPAIGN_ID || !Array.isArray(store.posts) || store.posts.length > 40) {
    throw new Error('Invalid PUM bindings store; review required');
  }
  let canonicalImages;
  if (campaign !== undefined) {
    if (campaign?.campaignId !== CAMPAIGN_ID || !Array.isArray(campaign.posts)) throw new Error('Invalid campaign for PUM bindings');
    canonicalImages = new Map(campaign.posts.map(post => [post.id, post.imageSha256]));
  }
  const postIds = new Set(), remoteIds = new Set(), assetIds = new Set();
  for (const post of store.posts) {
    if (!exactKeys(post, POST_KEYS) || !matches(post.postId, POST_ID) || !matches(post.bufferPostId, REMOTE_ID)
      || !matches(post.assetId, REMOTE_ID) || !matches(post.imageSha256, IMAGE_HASH)) {
      throw new Error('Invalid PUM binding identity or image hash; review required');
    }
    if (canonicalImages && post.imageSha256 !== canonicalImages.get(post.postId)) throw new Error(`PUM binding image hash mismatch for ${post.postId}; review required`);
    if (postIds.has(post.postId) || remoteIds.has(post.bufferPostId) || assetIds.has(post.assetId)) throw new Error('Duplicate PUM binding identity; review required');
    postIds.add(post.postId);
    remoteIds.add(post.bufferPostId);
    assetIds.add(post.assetId);
  }
  return store;
}

export function mergeBindings(current, incoming, campaign) {
  const existing = validateBindings(current, campaign);
  const update = validateBindings(incoming, campaign);
  const posts = new Map(existing.posts.map(post => [post.postId, post]));
  for (const post of update.posts) {
    const previous = posts.get(post.postId);
    if (previous && POST_KEYS.some(key => post[key] !== previous[key])) throw new Error(`Conflicting PUM binding for ${post.postId}; review required`);
    posts.set(post.postId, post);
  }
  return validateBindings({ ...emptyBindings(), posts: [...posts.values()].sort((a, b) => a.postId.localeCompare(b.postId)) }, campaign);
}

export async function readBoundedBindingsJson(filename, maxBytes) {
  let bytes;
  try {
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      if (!(await file.stat()).isFile()) throw new Error('Not a regular file');
      bytes = await file.read({ buffer: Buffer.alloc(maxBytes + 1), position: 0 });
    } finally {
      await file.close();
    }
  } catch {
    throw new Error('PUM bindings file could not be read; review required');
  }
  if (bytes.bytesRead > maxBytes) throw new Error('PUM bindings file exceeds its bounded size; review required');
  try {
    return JSON.parse(bytes.buffer.toString('utf8', 0, bytes.bytesRead));
  } catch {
    throw new Error('Invalid PUM bindings JSON; review required');
  }
}

export async function loadBindings({ root = ROOT, campaign } = {}) {
  const directory = await realpath(root);
  const filename = path.join(directory, BINDINGS_PATH);
  if (await realpath(filename) !== filename) throw new Error('PUM bindings must use the fixed repository file');
  return validateBindings(await readBoundedBindingsJson(filename, MAX_BINDINGS_BYTES), campaign);
}

export function makeBindingsReceipt({ campaign, runId, runAttempt, checkedAt, bindings }) {
  const attempt = matches(runAttempt, RUN_ATTEMPT) ? Number(runAttempt) : runAttempt;
  const timestamp = checkedAt instanceof Date && Number.isFinite(checkedAt.getTime()) ? checkedAt.toISOString() : checkedAt;
  return validateBindingsReceipt({ schemaVersion: 1, campaignId: CAMPAIGN_ID, runId, runAttempt: attempt, checkedAt: timestamp, bindings }, campaign);
}

export function validateBindingsReceipt(receipt, campaign) {
  if (!exactKeys(receipt, ['schemaVersion', 'campaignId', 'runId', 'runAttempt', 'checkedAt', 'bindings'])
    || receipt.schemaVersion !== 1 || receipt.campaignId !== CAMPAIGN_ID || !matches(receipt.runId, RUN_ID)
    || !Number.isSafeInteger(receipt.runAttempt) || !matches(String(receipt.runAttempt), RUN_ATTEMPT)
    || typeof receipt.checkedAt !== 'string') {
    throw new Error('Invalid PUM bindings receipt; review required');
  }
  const checkedAt = new Date(receipt.checkedAt);
  if (!Number.isFinite(checkedAt.getTime()) || checkedAt.toISOString() !== receipt.checkedAt) throw new Error('Invalid PUM bindings receipt timestamp; review required');
  validateBindings(receipt.bindings, campaign);
  return receipt;
}

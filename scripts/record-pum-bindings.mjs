import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAMPAIGN_WINDOW, loadCampaign } from './refill-pum-buffer.mjs';
import {
  BINDINGS_PATH, MAX_BINDINGS_BYTES, MAX_BINDINGS_RECEIPT_BYTES, mergeBindings,
  readBoundedBindingsJson, validateBindingsReceipt,
} from './pum-buffer-bindings.mjs';

const REPOSITORY = 'awthedev-888/pum-content';
const ENDPOINT = `https://api.github.com/repos/${REPOSITORY}/contents/${BINDINGS_PATH}`;
const SHA = /^[a-f0-9]{40}$/;
const RUN_ID = /^[1-9][0-9]{0,19}$/;
const RUN_ATTEMPT = /^[1-9][0-9]{0,3}$/;
const MINUTE = 60 * 1000;
const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);

function remainingCampaignTime(current) {
  if (!(current instanceof Date) || !Number.isFinite(current.getTime())) throw new Error('Invalid PUM bindings writer time');
  return CLOSES_AT - current.getTime();
}

function campaignClosed() {
  return { recorded: false, added: 0, reason: 'Campaign window closed. No additional PUM bindings recorded.' };
}

async function githubBindingsRequest({ fetchImpl, token, method, body, remainingMs }) {
  const writing = method === 'PUT';
  const failure = writing
    ? 'GitHub bindings write unconfirmed; review the fixed file before rerun. No automatic retry.'
    : 'GitHub bindings read failed; no write attempted';
  try {
    const response = await fetchImpl(writing ? ENDPOINT : `${ENDPOINT}?ref=main`, {
      method, redirect: 'error', signal: AbortSignal.timeout(Math.min(30_000, remainingMs)),
      headers: {
        Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2026-03-10', ...(writing ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(writing ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status !== 200) throw new Error('Unexpected GitHub status');
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > MAX_BINDINGS_BYTES * 2) {
        await reader.cancel();
        throw new Error('Oversized GitHub response');
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
  } catch {
    throw new Error(failure);
  }
}

export async function persistBufferBindings({ env = process.env, clock = () => new Date(), now = clock(), fetchImpl = fetch } = {}) {
  if (remainingCampaignTime(now) <= 0) return campaignClosed();
  if (env.GITHUB_REPOSITORY !== REPOSITORY || env.GITHUB_REF !== 'refs/heads/main' || env.DRY_RUN !== 'false'
    || !['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    return { recorded: false, added: 0, reason: 'Execution is not authorised to record PUM bindings' };
  }
  if (typeof env.GITHUB_RUN_ID !== 'string' || !RUN_ID.test(env.GITHUB_RUN_ID)
    || typeof env.GITHUB_RUN_ATTEMPT !== 'string' || !RUN_ATTEMPT.test(env.GITHUB_RUN_ATTEMPT)
    || env.PUM_BINDINGS_PRODUCING_ATTEMPT !== env.GITHUB_RUN_ATTEMPT) {
    throw new Error('Invalid PUM bindings producing run attempt; no GitHub request attempted');
  }
  if (!env.GITHUB_TOKEN || !env.PUM_BINDINGS_REPORT) throw new Error('PUM bindings writer requires a GitHub token and a current receipt');
  const receipt = validateBindingsReceipt(await readBoundedBindingsJson(env.PUM_BINDINGS_REPORT, MAX_BINDINGS_RECEIPT_BYTES));
  const age = now.getTime() - Date.parse(receipt.checkedAt);
  if (receipt.runId !== env.GITHUB_RUN_ID || receipt.runAttempt !== Number(env.GITHUB_RUN_ATTEMPT)
    || age > 30 * MINUTE || age < -5 * MINUTE) {
    throw new Error('PUM bindings receipt is stale or belongs to another run attempt; no GitHub request attempted');
  }
  const campaign = await loadCampaign();
  validateBindingsReceipt(receipt, campaign);
  const request = { fetchImpl, token: env.GITHUB_TOKEN };
  const readRemainingMs = remainingCampaignTime(clock());
  if (readRemainingMs <= 0) return campaignClosed();
  const file = await githubBindingsRequest({ ...request, method: 'GET', remainingMs: readRemainingMs });
  if (file?.type !== 'file' || file.path !== BINDINGS_PATH || file.encoding !== 'base64'
    || typeof file.sha !== 'string' || !SHA.test(file.sha) || typeof file.content !== 'string') {
    throw new Error('Invalid fixed GitHub bindings file; no write attempted');
  }

  let current;
  try {
    const encoded = file.content.replaceAll('\n', '');
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length > MAX_BINDINGS_BYTES || bytes.toString('base64') !== encoded) throw new Error('Invalid file encoding');
    current = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new Error('Invalid GitHub bindings file contents; no write attempted');
  }
  const merged = mergeBindings(current, receipt.bindings, campaign);
  const added = merged.posts.length - current.posts.length;
  if (added === 0) return { recorded: false, added, reason: 'All verified bindings already recorded' };
  const bytes = Buffer.from(`${JSON.stringify(merged, null, 2)}\n`);
  if (bytes.length > MAX_BINDINGS_BYTES) throw new Error('Merged PUM bindings exceed their bounded size; no write attempted');
  const writeRemainingMs = remainingCampaignTime(clock());
  if (writeRemainingMs <= 0) return campaignClosed();
  const written = await githubBindingsRequest({
    ...request, method: 'PUT', remainingMs: writeRemainingMs, body: {
      branch: 'main', message: 'Record verified PUM Buffer bindings',
      sha: file.sha, content: bytes.toString('base64'),
    },
  });
  if (written?.content?.path !== BINDINGS_PATH || !SHA.test(written.content.sha ?? '') || !SHA.test(written.commit?.sha ?? '')) {
    throw new Error('GitHub bindings write outcome uncertain; review the fixed file before rerun. No automatic retry.');
  }
  return { recorded: true, added };
}

async function main() {
  const result = await persistBufferBindings();
  process.stdout.write(result.recorded ? `Recorded ${result.added} verified PUM Buffer bindings\n` : `${result.reason}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error => {
  process.stderr.write(`PUM Buffer bindings failed. ${error.message}\n`);
  process.exitCode = 1;
});

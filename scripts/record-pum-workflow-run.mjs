import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAMPAIGN_WINDOW } from './refill-pum-buffer.mjs';

const REPOSITORY = 'awthedev-888/pum-content';
const JOURNAL_PATH = 'campaigns/pum-instagram-2026/workflow-runs.json';
const ENDPOINT = `https://api.github.com/repos/${REPOSITORY}/contents/${JOURNAL_PATH}`;
const MAX_RECORDS = 80;
const MAX_BYTES = 128 * 1024;
const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);
const WINDOW_CLOSED = Symbol('campaign window closed');
const LEGACY_CAMPAIGN_WINDOW = Object.freeze({
  firstDueAt: '2026-12-14T02:00:00.000Z',
  lastDueAt: '2027-09-13T02:00:00.000Z',
  closesAt: '2027-09-14T02:00:00.000Z',
});
const RESULTS = ['success', 'failure', 'cancelled', 'skipped'];
const SHA = /^[a-f0-9]{40}$/;
const RUN_ID = /^[1-9][0-9]{0,19}$/;
const sameKeys = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const runUrl = id => `https://github.com/${REPOSITORY}/actions/runs/${id}`;

function matchesCampaignWindow(window, expected) {
  return sameKeys(window, Object.keys(expected)) && Object.entries(expected).every(([key, value]) => window[key] === value);
}

function validateReceipt(receipt) {
  if (!sameKeys(receipt, ['runId', 'runAttempt', 'runUrl', 'executedAt', 'sourceSha', 'event', 'validateResult', 'refillResult', 'campaignWindow']) || !RUN_ID.test(receipt.runId) || !Number.isSafeInteger(receipt.runAttempt) || receipt.runAttempt < 1 || receipt.runAttempt > 9999 || receipt.runUrl !== runUrl(receipt.runId) || !SHA.test(receipt.sourceSha) || !['schedule', 'workflow_dispatch'].includes(receipt.event) || !RESULTS.includes(receipt.validateResult) || !RESULTS.includes(receipt.refillResult)) throw new Error('Invalid workflow journal receipt; review required');
  const date = new Date(receipt.executedAt);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== receipt.executedAt || ![CAMPAIGN_WINDOW, LEGACY_CAMPAIGN_WINDOW].some(window => matchesCampaignWindow(receipt.campaignWindow, window))) throw new Error('Invalid workflow journal receipt date/window; review required');
  return receipt;
}

function validateJournal(journal) {
  if (!sameKeys(journal, ['schemaVersion', 'campaignId', 'runs']) || journal.schemaVersion !== 1 || journal.campaignId !== 'pum-instagram-2026' || !Array.isArray(journal.runs) || journal.runs.length > MAX_RECORDS) throw new Error('Invalid workflow journal structure; review required');
  const ids = new Set();
  for (const receipt of journal.runs) {
    validateReceipt(receipt);
    if (ids.has(receipt.runId)) throw new Error('Duplicate workflow journal run ID; review required');
    ids.add(receipt.runId);
  }
  return journal;
}

export async function recordWorkflowRun({ env = process.env, clock = () => new Date(), now = clock(), fetchImpl = fetch } = {}) {
  const closed = { recorded: false, reason: 'Campaign window closed; no additional execution receipts' };
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid journal execution time');
  if (now.getTime() >= CLOSES_AT) return closed;
  if (env.GITHUB_REPOSITORY !== REPOSITORY || env.GITHUB_REF !== 'refs/heads/main' || !(env.GITHUB_EVENT_NAME === 'schedule' || (env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.DRY_RUN === 'false'))) return { recorded: false, reason: 'Event is not authorised for a main-branch live execution journal' };
  // GitHub leaves the checkout output empty when refill never reached checkout.
  const sourceSha = env.PUM_REFILL_SOURCE_SHA || env.GITHUB_SHA;
  if (!RUN_ID.test(env.GITHUB_RUN_ID ?? '') || !/^[1-9][0-9]{0,3}$/.test(env.GITHUB_RUN_ATTEMPT ?? '') || !SHA.test(env.GITHUB_SHA ?? '') || !SHA.test(sourceSha ?? '') || !RESULTS.includes(env.VALIDATE_RESULT) || !RESULTS.includes(env.REFILL_RESULT)) throw new Error('Invalid workflow execution metadata; no journal request attempted');
  const receipt = validateReceipt({ runId: env.GITHUB_RUN_ID, runAttempt: Number(env.GITHUB_RUN_ATTEMPT), runUrl: runUrl(env.GITHUB_RUN_ID), executedAt: now.toISOString(), sourceSha, event: env.GITHUB_EVENT_NAME, validateResult: env.VALIDATE_RESULT, refillResult: env.REFILL_RESULT, campaignWindow: { ...CAMPAIGN_WINDOW } });
  if (!env.GITHUB_TOKEN) throw new Error('GITHUB_TOKEN is required for an authorised execution journal');
  const request = async (method, body) => {
    const currentTime = clock();
    if (!(currentTime instanceof Date) || !Number.isFinite(currentTime.getTime())) throw new Error('Invalid journal request time');
    const remaining = CLOSES_AT - currentTime.getTime();
    if (remaining <= 0) return WINDOW_CLOSED;
    let response;
    try {
      response = await fetchImpl(`${ENDPOINT}${method === 'GET' ? '?ref=main' : ''}`, { method, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'X-GitHub-Api-Version': '2026-03-10', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(Math.min(30_000, remaining)) });
    } catch { throw new Error(method === 'PUT' ? 'GitHub journal write outcome uncertain; review the fixed journal before rerun. No automatic retry.' : 'GitHub journal read failed; no write attempted'); }
    if (method === 'GET' && response.status === 404) return null;
    if (!response.ok || !(method === 'GET' ? response.status === 200 : [200, 201].includes(response.status))) throw new Error(`GitHub journal ${method === 'PUT' ? 'write' : 'read'} HTTP ${response.status}; review required${method === 'PUT' ? ', no automatic retry' : ''}`);
    try {
      const text = await response.text();
      if (Buffer.byteLength(text) > MAX_BYTES * 2) throw new Error('oversized');
      return JSON.parse(text);
    } catch { throw new Error(`Invalid GitHub journal response; review required${method === 'PUT' ? ', write outcome uncertain, no automatic retry' : ''}`); }
  };
  const current = await request('GET');
  if (current === WINDOW_CLOSED) return closed;
  let journal = { schemaVersion: 1, campaignId: 'pum-instagram-2026', runs: [] };
  let sha;
  if (current) {
    if (current.type !== 'file' || current.path !== JOURNAL_PATH || current.encoding !== 'base64' || !SHA.test(current.sha ?? '') || typeof current.content !== 'string' || current.content.length > MAX_BYTES * 2) throw new Error('Invalid GitHub journal file; no write attempted');
    try {
      const bytes = Buffer.from(current.content, 'base64');
      if (bytes.length > MAX_BYTES) throw new Error('oversized');
      journal = validateJournal(JSON.parse(bytes.toString('utf8')));
    } catch { throw new Error('Invalid existing workflow journal; no write attempted'); }
    sha = current.sha;
  }
  if (journal.runs.some(run => run.runId === receipt.runId)) return { recorded: false, reason: 'Execution run ID already recorded; preserved its original receipt' };
  journal.runs = [...journal.runs, receipt].slice(-MAX_RECORDS);
  const bytes = Buffer.from(`${JSON.stringify(validateJournal(journal), null, 2)}\n`);
  if (bytes.length > MAX_BYTES) throw new Error('Workflow journal exceeds its bounded size; no write attempted');
  const written = await request('PUT', { message: `Record PUM workflow execution ${receipt.runId}`, branch: 'main', content: bytes.toString('base64'), ...(sha ? { sha } : {}) });
  if (written === WINDOW_CLOSED) return closed;
  if (written?.content?.path !== JOURNAL_PATH || !SHA.test(written.content.sha ?? '') || !SHA.test(written.commit?.sha ?? '')) throw new Error('GitHub journal write was not confirmed; outcome uncertain, review required. No automatic retry.');
  return { recorded: true, runUrl: receipt.runUrl, commitSha: written.commit.sha };
}

async function main() {
  const result = await recordWorkflowRun();
  const report = `## PUM workflow execution journal\n\n${result.recorded ? `Recorded this execution: ${result.runUrl}` : result.reason}\n`;
  process.stdout.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(async error => {
  const report = `## PUM workflow execution journal — Failed\n\n${error.message}\n`;
  process.stderr.write(report);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, report);
  process.exitCode = 1;
});

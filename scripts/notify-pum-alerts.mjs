import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAMPAIGN_WINDOW } from './refill-pum-buffer.mjs';
import {
  ALERT_OWNER, ALERT_REPOSITORY, INCIDENT_CODES, healthIncident, makeHealthReport, validateHealthReport,
} from './pum-alert-contract.mjs';

const GITHUB_API = 'https://api.github.com';
const ISSUE_PATH = `/repos/${ALERT_REPOSITORY}/issues`;
const REPOSITORY_URL = `https://github.com/${ALERT_REPOSITORY}`;
const CLOSES_AT = Date.parse(CAMPAIGN_WINDOW.closesAt);
const MAIN = 'refs/heads/main';
const AUTOMATION_BOT = 'github-actions[bot]';
const ISSUES_PER_PAGE = 100;
const MAX_REQUESTS = 160;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_ISSUE_BODY_LENGTH = 65_536;
const MAX_EVENT_BYTES = 1024 * 1024;
const MAX_REPORT_BYTES = 64 * 1024;
const MAX_REPORT_AGE_MS = 30 * 60 * 1000;
const MAX_REPORT_CLOCK_SKEW_MS = 5 * 60 * 1000;
const RUN_ID = /^[1-9][0-9]{0,19}$/;
const WORKFLOWS = new Map([
  ['PUM Buffer Mondays', 'buffer-mondays'],
  ['PUM Health Monitor', 'health-monitor'],
]);
const FAILURE_TEXT = new Map([
  ['failure', 'gagal'],
  ['timed_out', 'kehabisan waktu'],
  ['action_required', 'memerlukan tindakan'],
  ['startup_failure', 'gagal dimulai'],
]);
const HEALTH_COPY = {
  buffer_disconnected: ['Kanal Buffer terputus', 'Buffer menyatakan bahwa kanal Instagram PUM terputus. Buka Buffer dan sambungkan kembali kanalnya.'],
  buffer_locked: ['Kanal Buffer terkunci', 'Buffer menandai kanal Instagram PUM sebagai terkunci. Periksa status kanal di Buffer.'],
  queue_paused: ['Antrean Buffer dijeda', 'Antrean Instagram PUM sedang dijeda di Buffer. Periksa pengaturan antrean dan lanjutkan bila sesuai.'],
  channel_configuration: ['Konfigurasi kanal Buffer perlu diperiksa', 'Pemeriksaan menemukan masalah pada identitas atau pengaturan kanal Instagram PUM. Periksa konfigurasi dan izin kanal di Buffer.'],
  channel_missing: ['Kanal Instagram PUM tidak ditemukan', 'Pemeriksaan tidak menemukan kanal Instagram PUM di Buffer. Periksa akses dan daftar kanal organisasi.'],
  post_failed: ['Publikasi Instagram gagal', 'Buffer melaporkan kegagalan pada postingan ini. Buka antrean Buffer dan periksa detailnya.'],
  post_unconfirmed: ['Publikasi Instagram belum terkonfirmasi', 'Setidaknya 30 menit setelah jadwal, Buffer belum mengonfirmasi postingan ini sebagai terkirim. Periksa antrean dan riwayat publikasi di Buffer.'],
  post_conflict: ['Data postingan Instagram bertentangan', 'Pemeriksaan menemukan beberapa kecocokan atau data yang bertentangan untuk jadwal ini. Periksa postingan terkait di Buffer.'],
  post_configuration: ['Konfigurasi postingan Instagram perlu diperiksa', 'Pengaturan publikasi postingan ini berbeda dari konfigurasi kampanye. Periksa pengaturan postingan di Buffer.'],
  monitor_unavailable: ['Pemantauan Buffer tidak tersedia', 'Pemeriksaan belum bisa memastikan kondisi kanal atau status publikasi. Periksa eksekusi PUM Health Monitor di GitHub Actions.'],
};

class AlertError extends Error {}

const issueUrl = number => `${REPOSITORY_URL}/issues/${number}`;
const runUrl = id => `${REPOSITORY_URL}/actions/runs/${id}`;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validInteger = value => Number.isSafeInteger(value) && value > 0;
const validRunId = value => typeof value === 'string' && RUN_ID.test(value);
const isBot = user => user?.login === AUTOMATION_BOT && user.type === 'Bot';
const hasOwner = issue => Array.isArray(issue.assignees) && issue.assignees.some(user => user?.login === ALERT_OWNER);
const firstLine = body => typeof body === 'string' ? body.split('\n', 1)[0] : '';
const trustedSourceEvent = name => name === 'schedule' || name === 'workflow_dispatch';

function windowClosed(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new AlertError('Invalid PUM alert execution time');
  return now.getTime() >= CLOSES_AT;
}

function assertIssueNumber(number) {
  if (!validInteger(number)) throw new AlertError('Invalid GitHub issue number');
}

async function readResponse(response) {
  if (!response.body) throw new AlertError('Missing GitHub response body');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        throw new AlertError('GitHub response exceeds its size limit');
      }
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
  } finally {
    reader.releaseLock();
  }
}

function hasNextPage(link, path, page) {
  if (!link) return false;
  const next = link.split(',').filter(part => /;\s*rel\s*=\s*"?next"?(?:\s*;|\s*$)/i.test(part));
  if (next.length === 0) return false;
  try {
    if (next.length !== 1) throw new Error();
    const match = /^\s*<([^>]+)>;\s*rel="?next"?\s*$/i.exec(next[0]);
    const url = new URL(match?.[1]);
    const aliasSuffix = path.slice(ISSUE_PATH.length);
    const aliasPath = new RegExp(`^/repositories/[1-9][0-9]*/issues${aliasSuffix}$`);
    if (url.origin !== GITHUB_API || url.username || url.password || url.hash ||
      (url.pathname !== path && !aliasPath.test(url.pathname)) ||
      url.searchParams.getAll('page').length !== 1 || url.searchParams.get('page') !== String(page + 1)) {
      throw new Error();
    }
    return true;
  } catch {
    throw new AlertError('Invalid GitHub pagination link');
  }
}

function validIssue(issue) {
  return isRecord(issue) && validInteger(issue.number) &&
    (issue.state === 'open' || issue.state === 'closed') &&
    (typeof issue.body === 'string' || issue.body === null);
}

function validateWrittenIssue(issue, state, number) {
  if (!validIssue(issue) || !isBot(issue.user) || Object.hasOwn(issue, 'pull_request') ||
    issue.state !== state || (number !== undefined && issue.number !== number) ||
    issue.html_url !== issueUrl(issue.number)) {
    throw new AlertError('GitHub issue write could not be confirmed. Its outcome is uncertain');
  }
}

function verifyAssignment(issue) {
  if (!hasOwner(issue)) throw new AlertError('GitHub issue owner assignment was not confirmed');
}

export class GitHubAlertClient {
  #token;
  #fetch;
  #clock;
  #maxRequests;
  #timeoutMs;
  #requests = 0;

  constructor({ token, fetchImpl = fetch, clock = () => new Date(), maxRequests = MAX_REQUESTS, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
    if (typeof token !== 'string' || !token || !/^[\x21-\x7e]+$/.test(token)) {
      throw new AlertError('GITHUB_TOKEN is required for live PUM alert delivery');
    }
    if (!validInteger(maxRequests) || maxRequests > MAX_REQUESTS || !validInteger(timeoutMs) || timeoutMs > REQUEST_TIMEOUT_MS) {
      throw new AlertError('Invalid GitHub alert client limits');
    }
    this.#token = token;
    this.#fetch = fetchImpl;
    this.#clock = clock;
    this.#maxRequests = maxRequests;
    this.#timeoutMs = timeoutMs;
  }

  async #request(method, path, data) {
    const moment = this.#clock();
    if (windowClosed(moment)) throw new AlertError('Campaign window closed during PUM alert delivery');
    if (this.#requests >= this.#maxRequests) throw new AlertError('GitHub alert request budget exceeded');
    this.#requests += 1;
    const expectedStatus = method === 'POST' ? 201 : 200;
    try {
      const response = await this.#fetch(`${GITHUB_API}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.#token}`,
          'X-GitHub-Api-Version': '2026-03-10',
          ...(data ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(Math.min(this.#timeoutMs, CLOSES_AT - moment.getTime())),
      });
      if (response.status !== expectedStatus) {
        void response.body?.cancel().catch(() => {});
        throw new Error();
      }
      return { value: await readResponse(response), link: response.headers.get('Link') };
    } catch {
      throw new AlertError(method === 'GET'
        ? 'GitHub alert read failed or exceeded its limits'
        : 'GitHub alert write outcome is uncertain. Review the issue before rerunning');
    }
  }

  async #list(path, query, identity) {
    const results = [];
    const seen = new Set();
    for (let page = 1; ; page += 1) {
      const params = new URLSearchParams({ ...query, per_page: String(ISSUES_PER_PAGE), page: String(page) });
      const { value, link } = await this.#request('GET', `${path}?${params}`);
      if (!Array.isArray(value) || value.length > ISSUES_PER_PAGE) throw new AlertError('Invalid GitHub list response');
      for (const item of value) {
        const id = item?.[identity];
        if (!validInteger(id) || seen.has(id)) throw new AlertError('Invalid or repeated item in GitHub pagination');
        seen.add(id);
        results.push(item);
      }
      if (!hasNextPage(link, path, page)) return results;
    }
  }

  async listIssues() {
    const issues = await this.#list(ISSUE_PATH, { state: 'all', sort: 'created', direction: 'asc' }, 'number');
    const candidates = issues.filter(issue => !Object.hasOwn(issue, 'pull_request'));
    if (!candidates.every(validIssue)) throw new AlertError('Invalid GitHub issue response');
    return candidates;
  }

  async listComments(number) {
    assertIssueNumber(number);
    return this.#list(`${ISSUE_PATH}/${number}/comments`, {}, 'id');
  }

  async createIssue({ title, body }) {
    const { value } = await this.#request('POST', ISSUE_PATH, { title, body, assignees: [ALERT_OWNER] });
    validateWrittenIssue(value, 'open');
    if (value.body !== body) throw new AlertError('GitHub issue body was not confirmed. Write outcome is uncertain');
    verifyAssignment(value);
    return value;
  }

  async updateIssue(number, state) {
    assertIssueNumber(number);
    if (state !== 'open' && state !== 'closed') throw new AlertError('Invalid GitHub issue state');
    const { value } = await this.#request('PATCH', `${ISSUE_PATH}/${number}`, {
      state, ...(state === 'open' ? { assignees: [ALERT_OWNER] } : { state_reason: 'completed' }),
    });
    validateWrittenIssue(value, state, number);
    if (state === 'open') verifyAssignment(value);
    return value;
  }

  async updateIssueBody(issue, body) {
    assertIssueNumber(issue.number);
    if (body.length > MAX_ISSUE_BODY_LENGTH) throw new AlertError('PUM issue body exceeds its size limit');
    const { value } = await this.#request('PATCH', `${ISSUE_PATH}/${issue.number}`, { body });
    validateWrittenIssue(value, issue.state, issue.number);
    if (value.body !== body) throw new AlertError('GitHub issue body update was not confirmed. Write outcome is uncertain');
  }

  async comment(number, body) {
    assertIssueNumber(number);
    const { value } = await this.#request('POST', `${ISSUE_PATH}/${number}/comments`, { body });
    if (!validInteger(value?.id) || !isBot(value.user) || value.body !== body) {
      throw new AlertError('GitHub issue comment was not confirmed. Write outcome is uncertain');
    }
  }
}

function healthKey(body) {
  const marker = /^<!-- pum-cloud-alert:v1 health ([a-z_]+)(?::([0-9]{2}))? -->$/.exec(firstLine(body));
  if (!marker) return null;
  const [, code, postId] = marker;
  if (!INCIDENT_CODES.includes(code)) return null;
  if (!code.startsWith('post_')) return postId === undefined ? code : null;
  return postId && Number(postId) >= 1 && Number(postId) <= 40 ? `${code}:${postId}` : null;
}

function healthIssueMap(issues) {
  const byKey = new Map();
  for (const issue of issues) {
    if (!isBot(issue.user)) continue;
    const key = healthKey(issue.body);
    if (key === null) continue;
    if (byKey.has(key)) throw new AlertError('Multiple bot issues have the same PUM health marker');
    byKey.set(key, issue);
  }
  return byKey;
}

const successMarker = key => `<!-- pum-cloud-alert:v1 success ${key} -->`;

function successIssueMap(issues) {
  const byKey = new Map();
  for (const issue of issues) {
    if (!isBot(issue.user)) continue;
    const match = /^<!-- pum-cloud-alert:v1 success (post_sent:(?:0[1-9]|[1-3][0-9]|40)|round_queued:[2-4]) -->$/.exec(firstLine(issue.body));
    if (!match) continue;
    const [, key] = match;
    if (byKey.has(key)) throw new AlertError('Multiple bot issues have the same PUM success marker');
    byKey.set(key, issue);
  }
  return byKey;
}

function invalidHealthReport(now) {
  return makeHealthReport({
    checkedAt: now.toISOString(), complete: false, incidents: [healthIncident('monitor_unavailable')],
  });
}

function verifiedReport(report, campaign, now) {
  try {
    const validated = validateHealthReport(report, campaign);
    const age = now.getTime() - Date.parse(validated.checkedAt);
    if (age >= -MAX_REPORT_CLOCK_SKEW_MS && age <= MAX_REPORT_AGE_MS) return validated;
  } catch {
    // A schema or campaign validation failure means the reading is unavailable.
  }
  return invalidHealthReport(now);
}

function healthDescription(incident) {
  const [label, description] = HEALTH_COPY[incident.code];
  const postLabel = incident.postId ? ` (postingan ${incident.postId})` : '';
  const schedule = incident.postId ? `\n\nPostingan ${incident.postId} dijadwalkan pada ${incident.dueAt} (UTC).` : '';
  return { title: `PUM Indonesia — ${label}${postLabel}`, body: `${description}${schedule}` };
}

function successDescription(success, checkedAt) {
  const observation = `Waktu pemeriksaan ${checkedAt} (UTC).`;
  if (success.code === 'post_sent') {
    const { postId, dueAt } = success;
    return {
      title: `PUM Indonesia — Postingan ${postId} terkonfirmasi terkirim`,
      body: `Buffer mengonfirmasi bahwa postingan ${postId} sudah terkirim ke Instagram. Postingan ini dijadwalkan pada ${dueAt} (UTC). ${observation}`,
    };
  }
  return {
    title: `PUM Indonesia — Putaran ${success.round} masuk antrean Buffer`,
    body: `Buffer mengonfirmasi bahwa 10 postingan Instagram pada putaran ${success.round} sudah masuk antrean. ${observation}`,
  };
}

async function closeSuccessIssue(client, issue) {
  if (!hasOwner(issue)) await client.updateIssue(issue.number, 'open');
  await client.updateIssue(issue.number, 'closed');
}

async function reconcileHealthSuccesses(client, report, issues) {
  const tracked = successIssueMap(issues);
  let successCreated = 0;
  let successClosed = 0;
  // Finish durable deliveries before creating any new Issue.
  for (const success of report.successes) {
    const issue = tracked.get(success.key);
    if (issue?.state !== 'open') continue;
    await closeSuccessIssue(client, issue);
    successClosed += 1;
  }
  for (const success of report.successes) {
    if (tracked.has(success.key)) continue;
    const { title, body } = successDescription(success, report.checkedAt);
    const issue = await client.createIssue({ title, body: `${successMarker(success.key)}\n\n@${ALERT_OWNER}, ${body}` });
    successCreated += 1;
    await closeSuccessIssue(client, issue);
    successClosed += 1;
  }
  return { successCreated, successClosed };
}

function isClosureTime(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function reopenMarker(issue) {
  const closedAt = issue.closed_at;
  if (!isClosureTime(closedAt)) {
    throw new AlertError('GitHub closed issue is missing a valid closure timestamp');
  }
  return `<!-- pum-cloud-alert-reopen:v1 ${closedAt} -->`;
}

async function reopenHealthIssue(client, issue, body) {
  const marker = reopenMarker(issue);
  const comments = await client.listComments(issue.number);
  // Record delivery first so a subsequent run can finish a lost state update.
  if (!comments.some(comment => isBot(comment.user) && firstLine(comment.body) === marker)) {
    await client.comment(issue.number, `${marker}\n\n@${ALERT_OWNER}, masalah ini muncul kembali. ${body}`);
  }
  await client.updateIssue(issue.number, 'open');
}

export async function reconcileHealthAlerts({ client, report, campaign, now = new Date() }) {
  if (windowClosed(now)) return { status: 'expired' };
  const verified = verifiedReport(report, campaign, now);
  if (verified.windowClosed) return { status: 'expired' };
  const issues = await client.listIssues();
  const tracked = healthIssueMap(issues);
  const active = new Set(verified.incidents.map(incident => incident.key));
  const result = { status: 'reconciled', created: 0, reopened: 0, closed: 0 };
  for (const incident of verified.incidents) {
    const existing = tracked.get(incident.key);
    const { title, body } = healthDescription(incident);
    if (!existing) {
      await client.createIssue({
        title, body: `<!-- pum-cloud-alert:v1 health ${incident.key} -->\n\n@${ALERT_OWNER}, ${body}`,
      });
      result.created += 1;
    } else if (existing.state === 'closed') {
      await reopenHealthIssue(client, existing, body);
      result.reopened += 1;
    } else if (!hasOwner(existing)) {
      await client.updateIssue(existing.number, 'open');
    }
  }
  if (verified.complete && !active.has('monitor_unavailable')) {
    for (const [key, issue] of tracked) {
      if (active.has(key) || issue.state !== 'open') continue;
      await client.updateIssue(issue.number, 'closed');
      result.closed += 1;
    }
    return { ...result, ...await reconcileHealthSuccesses(client, verified, issues) };
  }
  return result;
}

function approvedWorkflowRun(event, currentRunId) {
  const run = event?.workflow_run;
  if (event?.action !== 'completed' || event.repository?.full_name !== ALERT_REPOSITORY ||
    run?.status !== 'completed' || run.repository?.full_name !== ALERT_REPOSITORY ||
    run.head_repository?.full_name !== ALERT_REPOSITORY || run.head_branch !== 'main' ||
    !trustedSourceEvent(run.event) || !WORKFLOWS.has(run.name) ||
    (run.conclusion !== 'success' && !FAILURE_TEXT.has(run.conclusion)) ||
    !validInteger(run.id) || !validInteger(run.run_number) || !validInteger(run.run_attempt) ||
    String(run.id) === currentRunId) return null;
  return {
    id: String(run.id), number: run.run_number, attempt: run.run_attempt,
    key: WORKFLOWS.get(run.name), name: run.name, conclusion: run.conclusion,
  };
}

function parseRunFields(id, number, attempt) {
  const run = { id, number: Number(number), attempt: Number(attempt) };
  return validRunId(id) && validInteger(run.number) && validInteger(run.attempt) ? run : null;
}

function workflowIssue(issues, key) {
  let selected;
  for (const issue of issues) {
    if (!isBot(issue.user)) continue;
    const marker = /^<!-- pum-cloud-alert:v1 workflow (buffer-mondays|health-monitor) ([1-9][0-9]*) ([1-9][0-9]*) ([1-9][0-9]*) -->$/.exec(firstLine(issue.body));
    if (!marker || marker[1] !== key) continue;
    const firstFailure = parseRunFields(...marker.slice(2));
    if (!firstFailure) continue;
    if (selected) throw new AlertError('Multiple bot issues have the same PUM workflow marker');
    selected = { issue, firstFailure };
  }
  return selected;
}

function workflowComment(comment) {
  if (!isBot(comment?.user)) return null;
  const marker = /^<!-- pum-cloud-alert-run:v1 (failure|success) ([1-9][0-9]*) ([1-9][0-9]*) ([1-9][0-9]*) -->$/.exec(firstLine(comment.body));
  if (!marker) return null;
  const run = parseRunFields(...marker.slice(2));
  return run ? { ...run, type: marker[1], reopenMarker: comment.body.split('\n', 2)[1] } : null;
}

function workflowAttempt(issue) {
  const line = issue.body.split('\n', 2)[1] ?? '';
  const marker = /^<!-- pum-cloud-alert-attempt:v1 ([1-9][0-9]*) ([1-9][0-9]*) ([1-9][0-9]*)(?: (\S+))? -->$/.exec(line);
  if (!marker) return null;
  const run = parseRunFields(...marker.slice(1, 4));
  const closedAt = marker[4];
  if (!run || (closedAt !== undefined && !isClosureTime(closedAt))) return null;
  return { ...run, reopenMarker: closedAt === undefined ? undefined : reopenMarker({ closed_at: closedAt }) };
}

const compareRuns = (left, right) => left.number - right.number || left.attempt - right.attempt;
const runFields = run => `${run.id} ${run.number} ${run.attempt}`;
const failureDescription = run => `@${ALERT_OWNER}, eksekusi **${run.name}** ${FAILURE_TEXT.get(run.conclusion)}. Periksa [eksekusi GitHub Actions](${runUrl(run.id)}).`;

function withWorkflowAttempt(issue, run, previousAttempt) {
  // Keep the original failure marker and all visible body text intact.
  const lines = issue.body.split('\n');
  const closure = issue.state === 'closed' ? ` ${issue.closed_at}` : '';
  lines.splice(1, previousAttempt ? 1 : 0, `<!-- pum-cloud-alert-attempt:v1 ${runFields(run)}${closure} -->`);
  return lines.join('\n');
}

async function reconcileApprovedWorkflow(client, run) {
  const tracked = workflowIssue(await client.listIssues(), run.key);
  if (!tracked) {
    if (run.conclusion === 'success') return { status: 'reconciled' };
    await client.createIssue({
      title: `PUM Indonesia — ${run.name} perlu diperiksa`,
      body: `<!-- pum-cloud-alert:v1 workflow ${run.key} ${runFields(run)} -->\n\n${failureDescription(run)}`,
    });
    return { status: 'reconciled', created: 1 };
  }

  const { issue, firstFailure } = tracked;
  const history = (await client.listComments(issue.number)).map(workflowComment).filter(Boolean);
  const notifiedFailures = [firstFailure, ...history.filter(item => item.type === 'failure')];
  const attempt = workflowAttempt(issue);
  const failures = attempt ? [...notifiedFailures, attempt] : notifiedFailures;
  const successes = history.filter(item => item.type === 'success');
  const reopening = issue.state === 'closed' ? reopenMarker(issue) : null;
  if (run.conclusion === 'success') {
    const pendingReopen = reopening && failures.some(item => item.reopenMarker === reopening);
    if ((reopening && !pendingReopen) || failures.some(item => compareRuns(item, run) >= 0) ||
      successes.some(item => compareRuns(item, run) > 0)) return { status: 'reconciled' };
    if (!successes.some(item => item.id === run.id && item.attempt === run.attempt)) {
      await client.comment(issue.number, `<!-- pum-cloud-alert-run:v1 success ${runFields(run)} -->\n\nEksekusi **${run.name}** kembali berhasil. Lihat [eksekusi GitHub Actions](${runUrl(run.id)}).`);
    }
    if (reopening) return { status: 'reconciled' };
    await client.updateIssue(issue.number, 'closed');
    return { status: 'reconciled', closed: 1 };
  }
  if (successes.some(item => compareRuns(item, run) >= 0)) return { status: 'reconciled' };
  const previousAttempts = failures.filter(item => item.id === run.id);
  if (previousAttempts.some(item => item.attempt > run.attempt)) return { status: 'reconciled' };
  const priorFailure = previousAttempts.find(item => item.attempt === run.attempt);
  const result = { status: 'reconciled' };
  if (!priorFailure) {
    if (previousAttempts.length) {
      // A newer run already blocks recovery on behalf of this older run.
      if (failures.some(item => compareRuns(item, run) > 0)) return result;
      await client.updateIssueBody(issue, withWorkflowAttempt(issue, run, attempt));
    } else {
      const reopenLine = reopening ? `\n${reopening}` : '';
      await client.comment(issue.number, `<!-- pum-cloud-alert-run:v1 failure ${runFields(run)} -->${reopenLine}\n\n${failureDescription(run)}`);
      result.commented = 1;
    }
  }
  if (reopening && (!priorFailure || priorFailure.reopenMarker === reopening)) {
    await client.updateIssue(issue.number, 'open');
    result.reopened = 1;
  } else if (!reopening && !hasOwner(issue)) {
    await client.updateIssue(issue.number, 'open');
  }
  return result;
}

export async function reconcileWorkflowAlert({ client, event, currentRunId, now = new Date() }) {
  if (windowClosed(now)) return { status: 'expired' };
  const run = approvedWorkflowRun(event, currentRunId);
  if (!run) return { status: 'ignored' };
  return reconcileApprovedWorkflow(client, run);
}

async function readJsonFile(path, limit) {
  if (typeof path !== 'string' || !path) throw new AlertError('PUM alert input file is missing');
  const file = await open(path, 'r');
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size > limit) throw new AlertError('Invalid PUM alert input file');
    const bytes = Buffer.alloc(limit + 1);
    let size = 0;
    while (size <= limit) {
      const { bytesRead } = await file.read(bytes, size, bytes.length - size, size);
      if (bytesRead === 0) break;
      size += bytesRead;
    }
    if (size > limit) throw new AlertError('PUM alert input file exceeds its size limit');
    return JSON.parse(bytes.toString('utf8', 0, size));
  } finally {
    await file.close();
  }
}

function flag(setting, defaultValue) {
  if (setting === undefined) return defaultValue;
  if (setting === 'true' || setting === 'false') return setting === 'true';
  throw new AlertError('Invalid PUM alert boolean setting');
}

async function deliveryTest(client, runId, kind) {
  const success = ['success', 'post-success', 'round-success'].includes(kind);
  const label = kind === 'post-success' ? 'test-post-success' : kind === 'round-success' ? 'test-round-success' : success ? 'test-success' : 'test';
  const marker = `<!-- pum-cloud-alert:v1 ${label} ${runId} -->`;
  const matches = (await client.listIssues()).filter(issue => isBot(issue.user) && firstLine(issue.body) === marker);
  if (matches.length > 1) throw new AlertError('Multiple bot issues have the same PUM delivery-test marker');
  const title = kind === 'post-success' ? 'PUM Indonesia — Uji notifikasi post terbit'
    : kind === 'round-success' ? 'PUM Indonesia — Uji notifikasi putaran Buffer'
    : success ? 'PUM Indonesia — Uji notifikasi keberhasilan Buffer' : 'PUM Indonesia — Uji notifikasi GitHub';
  const copy = kind === 'post-success'
    ? 'ini simulasi untuk menguji notifikasi saat post PUM dikonfirmasi terkirim oleh Buffer. Simulasi ini memeriksa pengiriman ke GitHub Inbox.'
    : kind === 'round-success'
    ? 'ini simulasi untuk menguji notifikasi saat sepuluh post putaran berikutnya terkonfirmasi masuk Buffer. Simulasi ini memeriksa pengiriman ke GitHub Inbox.'
    : success
    ? 'ini uji format notifikasi keberhasilan Buffer untuk PUM Indonesia. Pesan simulasi ini memeriksa pengiriman ke GitHub Inbox.'
    : 'ini uji pengiriman notifikasi GitHub untuk PUM Indonesia. Tidak ada tindakan yang diperlukan.';
  const issue = matches[0] ?? await client.createIssue({
    title, body: `${marker}\n\n@${ALERT_OWNER}, ${copy}`,
  });
  if (success && issue.state === 'open') {
    await closeSuccessIssue(client, issue);
  } else {
    verifyAssignment(issue);
    if (issue.state === 'open') await client.updateIssue(issue.number, 'closed');
  }
  return { status: 'delivery-test', issueUrl: issueUrl(issue.number) };
}

export async function runAlertNotifier({
  env = process.env, fetchImpl = fetch, now, clock = now === undefined ? () => new Date() : () => now, campaign,
} = {}) {
  const startedAt = clock();
  if (windowClosed(startedAt)) return { status: 'expired' };
  if (env.GITHUB_REPOSITORY !== ALERT_REPOSITORY || env.GITHUB_REF !== MAIN) return { status: 'ignored' };
  const makeClient = () => new GitHubAlertClient({ token: env.GITHUB_TOKEN, fetchImpl, clock });
  if (env.PUM_ALERT_MODE === 'workflow') {
    if (env.GITHUB_EVENT_NAME !== 'workflow_run') return { status: 'ignored' };
    if (!validRunId(env.GITHUB_RUN_ID)) throw new AlertError('Invalid GitHub listener run ID');
    let event;
    try {
      event = await readJsonFile(env.GITHUB_EVENT_PATH, MAX_EVENT_BYTES);
    } catch {
      throw new AlertError('GitHub workflow event could not be read or validated');
    }
    const run = approvedWorkflowRun(event, env.GITHUB_RUN_ID);
    return run ? reconcileApprovedWorkflow(makeClient(), run) : { status: 'ignored' };
  }
  if (env.PUM_ALERT_MODE !== 'health') throw new AlertError('PUM_ALERT_MODE must be health or workflow');
  if (!trustedSourceEvent(env.GITHUB_EVENT_NAME)) return { status: 'ignored' };
  const dryRun = flag(env.PUM_ALERT_DRY_RUN, true);
  const testDelivery = flag(env.PUM_ALERT_TEST, false);
  if (testDelivery) {
    if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || dryRun) return { status: 'ignored' };
    if (!validRunId(env.GITHUB_RUN_ID)) throw new AlertError('Invalid GitHub delivery-test run ID');
    const kind = env.PUM_ALERT_TEST_KIND;
    if (kind !== undefined && kind !== '' && !['generic', 'success', 'post-success', 'round-success'].includes(kind)) {
      throw new AlertError('Invalid PUM alert test kind');
    }
    return deliveryTest(makeClient(), env.GITHUB_RUN_ID, kind);
  }
  if (!dryRun) {
    const currentAttempt = env.GITHUB_RUN_ATTEMPT;
    const producerAttempt = env.PUM_HEALTH_PRODUCING_ATTEMPT;
    const firstAttemptFailure = currentAttempt === '1' && (producerAttempt === undefined || producerAttempt === '') &&
      ['failure', 'cancelled', 'skipped'].includes(env.PUM_HEALTH_JOB_RESULT);
    if (!firstAttemptFailure && (!validRunId(currentAttempt) || producerAttempt !== currentAttempt)) {
      throw new AlertError('Fresh health observation required. Rerun all health jobs');
    }
  }
  let candidate;
  if (env.PUM_HEALTH_JOB_RESULT === 'success') {
    try {
      candidate = await readJsonFile(env.PUM_HEALTH_REPORT, MAX_REPORT_BYTES);
    } catch {
      // A missing or invalid local report is actionable monitoring unavailability.
    }
  }
  const report = verifiedReport(candidate, campaign, startedAt);
  if (report.windowClosed) return { status: 'expired' };
  if (dryRun) {
    return {
      status: 'dry-run', complete: report.complete,
      incidentKeys: report.incidents.map(incident => incident.key), successKeys: report.successes.map(success => success.key),
    };
  }
  return reconcileHealthAlerts({ client: makeClient(), report, now: startedAt });
}

async function main() {
  const result = await runAlertNotifier();
  process.stdout.write(`PUM alert delivery ${JSON.stringify(result)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    const message = error instanceof AlertError ? error.message : 'PUM alert delivery could not be completed';
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const files = new URL('../.github/workflows/', import.meta.url);
async function workflow(name) {
  try { return await readFile(new URL(name, files), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return ''; throw error; }
}
function job(source, name) {
  const start = source.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `Expected ${name} job`);
  const rest = source.slice(start + 1);
  const next = rest.slice(1).search(/\n  [a-zA-Z][a-zA-Z0-9_-]*:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

test('health checks are hosted in GitHub and use daily safe refill and both Monday/Thursday publication checks', async () => {
  const health = await workflow('pum-health-monitor.yml');
  assert.ok(health, 'Cloud health workflow must exist');
  assert.match(health, /cron: '35 0,6,12,18 \* \* \*'/);
  assert.match(health, /cron: '45 2 \* \* 1,4'/);
  assert.doesNotMatch(health, /self-hosted|macos-/);
  assert.equal((health.match(/runs-on: ubuntu-latest/g) || []).length, 2);
  const publisher = await workflow('pum-buffer-mondays.yml');
  assert.match(publisher, /cron: '15 2 \* \* \*'/);
});

test('health read and notification writes have separate permissions and secrets', async () => {
  const source = await workflow('pum-health-monitor.yml');
  assert.ok(source, 'Cloud health workflow must exist');
  const reader = job(source, 'health'), writer = job(source, 'notify');
  assert.match(reader, /contents: read/);
  assert.match(reader, /BUFFER_API_KEY: \$\{\{ secrets\.BUFFER_API_KEY \}\}/);
  assert.doesNotMatch(reader, /issues: write|GITHUB_TOKEN:/);
  assert.match(writer, /issues: write/);
  assert.match(writer, /GITHUB_TOKEN: \$\{\{ github\.token \}\}/);
  assert.doesNotMatch(writer, /BUFFER_API_KEY|secrets\./);
  assert.match(source, /permissions: \{\}/);
  for (const part of [reader, writer]) {
    assert.match(part, /github\.repository == 'awthedev-888\/pum-content'/);
    assert.match(part, /github\.ref == 'refs\/heads\/main'/);
  }
});

test('manual health dispatch is read-only by default and delivery tests are explicit', async () => {
  const source = await workflow('pum-health-monitor.yml');
  assert.ok(source, 'Cloud health workflow must exist');
  assert.match(source, /dry_run:[\s\S]*?type: boolean[\s\S]*?default: true/);
  assert.match(source, /test_notification:[\s\S]*?type: boolean[\s\S]*?default: false/);
  assert.match(job(source, 'notify'), /PUM_ALERT_DRY_RUN:/);
  assert.match(job(source, 'notify'), /PUM_ALERT_TEST:/);
  assert.match(source, /test_kind:[\s\S]*?type: choice[\s\S]*?default: generic/);
  assert.match(job(source, 'notify'), /PUM_ALERT_TEST_KIND: \$\{\{ inputs.test_kind \|\| 'generic' \}\}/);
});

test('publisher binding receipts are tied to the producing attempt and use an isolated contents writer', async () => {
  const source = await workflow('pum-buffer-mondays.yml');
  const validation=job(source,'validate'), reader=job(source,'refill'), writer=job(source,'journal');
  assert.match(reader,/bindings_artifact: \$\{\{ steps\.binding_identity\.outputs\.name \}\}/);
  assert.match(reader,/bindings_attempt: \$\{\{ steps\.binding_identity\.outputs\.attempt \}\}/);
  assert.match(reader,/PUM_BINDINGS_REPORT: \$\{\{ runner\.temp \}\}\/bindings\.json/);
  assert.match(validation,/source_sha: \$\{\{ steps\.source_identity\.outputs\.sha \}\}/);
  assert.match(validation,/ref: \$\{\{ .*'refs\/heads\/main' \|\| github\.sha \}\}/);
  assert.match(reader,/ref: \$\{\{ needs\.validate\.outputs\.source_sha \}\}/);
  assert.match(writer,/ref: \$\{\{ needs\.validate\.outputs\.source_sha \|\| github\.sha \}\}/);
  assert.match(reader,/source_sha: \$\{\{ steps\.source_identity\.outputs\.sha \}\}/);
  assert.match(reader,/actions\/upload-artifact@v4/);
  assert.match(writer,/actions\/download-artifact@v4/);
  assert.match(writer,/name: \$\{\{ needs\.refill\.outputs\.bindings_artifact \}\}/);
  assert.match(writer,/PUM_BINDINGS_PRODUCING_ATTEMPT: \$\{\{ needs\.refill\.outputs\.bindings_attempt \}\}/);
  assert.match(writer,/PUM_REFILL_SOURCE_SHA: \$\{\{ needs\.refill\.outputs\.source_sha \}\}/);
  assert.match(writer,/run: node scripts\/record-pum-bindings\.mjs/);
  assert.match(writer,/actions: read/);
  assert.doesNotMatch(reader,/GITHUB_TOKEN:|contents: write/);
  assert.doesNotMatch(writer,/BUFFER_API_KEY|secrets\./);
});

test('one-time rescheduling is explicit manual main-only with read and write credentials isolated', async () => {
  const source=await workflow('pum-reschedule.yml');
  assert.ok(source);
  const migration=job(source,'migrate'), writer=job(source,'bindings');
  assert.match(source,/workflow_dispatch:/); assert.doesNotMatch(source,/schedule:|pull_request:/);
  assert.match(source,/dry_run:[\s\S]*?default: true/);
  assert.match(migration,/github\.ref == 'refs\/heads\/main'/);
  assert.match(migration,/secrets\.BUFFER_API_KEY/);
  assert.doesNotMatch(migration,/GITHUB_TOKEN:|contents: write/);
  assert.match(migration,/run: node scripts\/migrate-pum-buffer-schedule\.mjs/);
  assert.match(writer,/contents: write/); assert.match(writer,/actions: read/);
  assert.doesNotMatch(writer,/BUFFER_API_KEY|secrets\./);
  assert.match(writer,/inputs\.dry_run == false/);
  assert.match(writer,/PUM_BINDINGS_PRODUCING_ATTEMPT: \$\{\{ needs\.migrate\.outputs\.bindings_attempt \}\}/);
  assert.match(writer,/run: node scripts\/record-pum-bindings\.mjs/);
  assert.doesNotMatch(source,/self-hosted|macos-/);
});

test('refill refuses stale or missing validation identities before the Buffer credential step', async () => {
  const source=await workflow('pum-buffer-mondays.yml');
  const validation=job(source,'validate'), reader=job(source,'refill');
  assert.match(validation,/source_attempt: \$\{\{ steps\.source_identity\.outputs\.attempt \}\}/);
  const step=reader.match(/- name: Verify this attempt's source validation\n([\s\S]*?)(?=\n      - )/);
  assert.ok(step,'A failed-only rerun must not reuse a successful older validation job');
  assert.ok(reader.indexOf(step[0])<reader.indexOf('BUFFER_API_KEY:'));
  const script=step[1].match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n\s*NODE/);
  assert.ok(script);
  for(const [sha,producer,current,status] of [['a'.repeat(40),'2','2',0],['a'.repeat(40),'1','2',1],['','2','2',1],['a'.repeat(40),'','2',1],['not-a-sha','2','2',1]]) {
    const child=spawnSync(process.execPath,['--input-type=module'],{input:script[1],encoding:'utf8',env:{PUM_VALIDATED_SHA:sha,PUM_VALIDATED_ATTEMPT:producer,GITHUB_RUN_ATTEMPT:current}});
    assert.equal(child.status,status,child.stderr);
    if(status) assert.match(child.stderr,/Re-run all jobs/);
  }
});

test('health artifacts come only from this trusted run and missing health results reach the notifier', async () => {
  const source = await workflow('pum-health-monitor.yml');
  assert.ok(source, 'Cloud health workflow must exist');
  const reader = job(source, 'health'), writer = job(source, 'notify');
  assert.match(reader, /actions\/upload-artifact@v4/);
  assert.match(writer, /actions\/download-artifact@v4/);
  assert.match(reader, /report_artifact: \$\{\{ steps\.report_identity\.outputs\.name \}\}/);
  assert.match(reader, /PUM_ARTIFACT_NAME: pum-health-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}/);
  assert.match(reader, /name: \$\{\{ steps\.report_identity\.outputs\.name \}\}/);
  assert.match(writer, /name: \$\{\{ needs\.health\.outputs\.report_artifact \}\}/);
  assert.match(reader, /PUM_HEALTH_REPORT: \$\{\{ runner\.temp \}\}\/report\.json/);
  assert.match(reader, /path: \$\{\{ runner\.temp \}\}\/report\.json/);
  assert.match(writer, /PUM_HEALTH_REPORT: \$\{\{ runner\.temp \}\}\/pum-health\/report\.json/);
  assert.match(writer, /always\(\)/);
  assert.match(writer, /PUM_HEALTH_JOB_RESULT: \$\{\{ needs\.health\.result \}\}/);
  assert.doesNotMatch(writer, /run-id:|repository:|github\.event\.workflow_run/);
});

test('workflow failure listener admits only approved main-branch production workflows', async () => {
  const source = await workflow('pum-workflow-alerts.yml');
  assert.ok(source, 'Cloud workflow failure listener must exist');
  assert.match(source, /workflow_run:/);
  assert.match(source, /workflows: \['PUM Buffer Mondays', 'PUM Health Monitor'\]/);
  assert.match(source, /types: \[completed\]/);
  assert.match(source, /branches: \[main\]/);
  const writer = job(source, 'notify');
  assert.match(writer, /workflow_run\.head_repository\.full_name == 'awthedev-888\/pum-content'/);
  assert.match(writer, /workflow_run\.head_branch == 'main'/);
  assert.match(writer, /workflow_run\.event == 'schedule'/);
  assert.match(writer, /workflow_run\.event == 'workflow_dispatch'/);
  assert.doesNotMatch(source, /BUFFER_API_KEY|secrets\.|download-artifact|workflow_run\.head_sha/);
  assert.match(writer, /PUM_ALERT_MODE: workflow/);
});

test('all Issue writers share a non-cancelling serialization group', async () => {
  for (const filename of ['pum-health-monitor.yml', 'pum-workflow-alerts.yml']) {
    const source = await workflow(filename);
    assert.ok(source, `${filename} must exist`);
    const writer = job(source, 'notify');
    assert.match(writer, /group: pum-alert-writer/);
    assert.match(writer, /cancel-in-progress: false/);
    assert.match(writer, /queue: max/);
    assert.match(writer, /contents: read/);
    assert.match(writer, /issues: write/);
    assert.match(writer, /run: node scripts\/notify-pum-alerts\.mjs/);
    assert.match(writer, /persist-credentials: false/);
  }
});

test('health observations are serialized and live writers receive their producing attempt', async () => {
  const source = await workflow('pum-health-monitor.yml');
  const header = source.split('\njobs:')[0];
  assert.match(header, /group: pum-health-observation/);
  assert.match(header, /cancel-in-progress: false/);
  assert.match(header, /queue: max/);
  const reader = job(source, 'health'), writer = job(source, 'notify');
  assert.match(reader, /report_attempt: \$\{\{ steps\.report_identity\.outputs\.attempt \}\}/);
  assert.match(reader, /PUM_ARTIFACT_ATTEMPT: \$\{\{ github\.run_attempt \}\}/);
  assert.match(writer, /PUM_HEALTH_PRODUCING_ATTEMPT: \$\{\{ needs\.health\.outputs\.report_attempt \}\}/);
  const identity = reader.match(/run: (printf[^\n]+)/);
  assert.ok(identity, 'The producer identity must expose its artifact name and attempt');
  const dir = await mkdtemp(path.join(tmpdir(), 'pum-attempt-'));
  try {
    const output = path.join(dir, 'output');
    const child = spawnSync('/bin/sh', ['-c', identity[1]], {
      encoding: 'utf8', env: { GITHUB_OUTPUT: output, PUM_ARTIFACT_NAME: 'pum-health-123-2', PUM_ARTIFACT_ATTEMPT: '2' },
    });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(await readFile(output, 'utf8'), 'name=pum-health-123-2\nattempt=2\n');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a local guard skips networked steps after closure before checkout or artifact transfer', async () => {
  for (const filename of ['pum-health-monitor.yml', 'pum-workflow-alerts.yml']) {
    const source = await workflow(filename);
    assert.match(source, /PUM_ALERT_CLOSE_AT: '2027-04-30T02:00:00\.000Z'/);
    for (const name of filename === 'pum-health-monitor.yml' ? ['health', 'notify'] : ['notify']) {
      const block = job(source, name);
      const script = block.match(/node --input-type=module <<'NODE'\n([\s\S]*?)\n\s*NODE/);
      assert.ok(script, `${filename}/${name} must check the clock without checkout`);
      assert.ok(block.indexOf('id: window') < block.indexOf('actions/checkout@'), 'Clock guard must precede checkout');
      assert.match(block, /if: .*steps\.window\.outputs\.open == 'true'/);
      const dir = await mkdtemp(path.join(tmpdir(), 'pum-window-'));
      try {
        for (const [index, now, expected] of [[0, '2027-04-30T01:59:59.999Z', 'true'], [1, '2027-04-30T02:00:00.000Z', 'false']]) {
          const output = path.join(dir, String(index));
          const freeze = `data:text/javascript,${encodeURIComponent(`Date.now = () => Date.parse('${now}');`)}`;
          const child = spawnSync(process.execPath, ['--import', freeze, '--input-type=module'], {
            input: script[1], encoding: 'utf8', env: { GITHUB_OUTPUT: output, PUM_ALERT_CLOSE_AT: '2027-04-30T02:00:00.000Z' },
          });
          assert.equal(child.status, 0, child.stderr);
          assert.equal(await readFile(output, 'utf8'), `open=${expected}\n`);
        }
      } finally { await rm(dir, { recursive: true, force: true }); }
    }
  }
});

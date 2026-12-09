# PUM Cloud Alerts Implementation Plan

> **For agentic workers:** Use Superpowers test-driven development and independent review. Steps use checkbox syntax for tracking.

**Goal:** Deliver owner-addressed GitHub Inbox failure alerts without changing publication dates or requiring a local machine.

**Architecture:** New metadata-only Buffer checks produce a bounded typed report. Separate trusted issue-writer jobs reconcile incidents; a completed-workflow listener reports production execution failures. The publisher remains untouched.

**Tech Stack:** Node22 standard library, existing BufferClient/read helpers, GitHub REST API, GitHub-hosted Actions.

**Spec:** `docs/superpowers/specs/2026-12-08-pum-cloud-alerts-design.md`

## Global constraints

- Fixed repository `awthedev-888/pum-content`, recipient `awthedev-888`, channel `6a977f85065799be466f19c3`.
- Preserve existing publisher/workflow/campaign and all40PNG/caption bytes.
- Buffer reads only; no asset downloads, uploads, post writes or direct Meta calls.
- Grace30minutes; six authenticated requests maximum per health check; no API requests after campaign close.
- No raw remote errors, captions or credentials in alerts/artifacts/logs.
- Health secret and Issue-write credentials are isolated to separate jobs; only trusted main production events can notify.

## Review focus

- A green publisher run with a still-scheduled post past its grace must produce a post-unconfirmed incident.
- Incomplete/auth/rate-limited reads cannot falsely resolve earlier incidents or claim a disconnect.
- Future absent later rounds and unrelated historical error posts do not alert.
- Duplicate/replayed workflow events and persistent health errors do not spam.
- Upstream PR artifacts/foreign repos cannot gain secrets or Issue-write access.

## Task1 — Shared bounded report contract

Owner: contract worker. Create `scripts/pum-alert-contract.mjs` and `tests/pum-alert-contract.test.mjs` only.

- [x] Write meaningful failing tests for the spec's exact report shape, incidents, limits and foreign/secret-bearing input rejection.
- [x] Run tests red, implement exports specified in the design, then run green.
- [x] Return evidence and any unresolved questions; root owns final commits.

Interfaces: `makeHealthReport({checkedAt,windowClosed=false,complete=true,incidents=[],metrics=zeroMetrics},campaign)` returns a validated report; `validateHealthReport(report,campaign)` returns it or throws a safe fixed error; `healthIncident(code,post?)` returns the exact stable incident shape. The campaign carries posts with IDs/dueAt; validation checks against it.

## Task2 — Read-only Buffer health

Owner: health worker. Create `scripts/check-pum-health.mjs` and `tests/check-pum-health.test.mjs` only. Consume Task1's report helpers and existing publisher exports without modifying them.

- [x] Write red tests covering delivery deadline boundaries, explicit errors, healthy sent/feed metadata, mismatches/duplicates, future missing posts, channel states, incomplete/paginated reads, source validation before network, zero writes/media reads, sanitization and expiry.
- [x] Implement `evaluatePumHealth({campaign,channel,posts,now,graceMs=1800000})`, `readPumHealth({client,campaign,now})`, and `runHealthCheck({root,client,now,campaignLoader=loadCampaign})` with injectable dependencies.
- [x] CLI writes a report to `PUM_HEALTH_REPORT`; valid reports (including incidents/unavailability) exit0 so the isolated notifier can deliver them. Output failures exit nonzero with a safe fixed message. No credentials needed or network after closure.
- [x] Run green focused tests. Return evidence; root owns commits.

## Task3 — GitHub incident delivery

Owner: notifier worker. Create `scripts/notify-pum-alerts.mjs` and `tests/notify-pum-alerts.test.mjs` only. Consume Task1's report validator, current campaign and `CAMPAIGN_WINDOW`.

- [x] Write red tests for fixed-target/paginated bot Issue reconciliation, owner assignment and @mention, deduplication, new failed-run comments once, scoped recovery, incomplete reports, uncertain write handling, foreign event rejection, expiry and explicit test delivery.
- [x] Implement exported `GitHubAlertClient`, `reconcileHealthAlerts`, `reconcileWorkflowAlert` and `runAlertNotifier` with injected fetch/time/env.
- [x] CLI modes are `PUM_ALERT_MODE=health|workflow`. Health consumes `PUM_HEALTH_REPORT`, `PUM_HEALTH_JOB_RESULT`, `PUM_ALERT_DRY_RUN` (defaulttrue), and optional `PUM_ALERT_TEST` (defaultfalse). Workflow mode validates `GITHUB_EVENT_PATH`; exact approved source names/events/main/repo only. `GITHUB_RUN_ID` supplies current run identity. Never include the Buffer key.
- [x] A live manual test creates a clearly marked notification-test Issue, verifies assignment, closes it, and reports its URL. No false production incident is emitted.
- [x] Run green focused tests and return evidence; root owns commits.

## Task4 — Cloud integration and verification

Owner: root. Create `.github/workflows/pum-health-monitor.yml`, `.github/workflows/pum-workflow-alerts.yml`, meaningful workflow-security tests and operational documentation.

- [x] Test trust/permission/cadence invariants first; wire the agreed CLI environment interfaces.
- [x] Run the complete Node suite, both strict batch validators and40-source validation. Independently verify unchanged publisher, workflow, campaign and source hashes against baseline0af3461.
- [x] Obtain independent spec/quality review and fix findings.
- [x] Push a draft PR; run CI and manual health dry checks; merge when clean. PR #7 merged; preview run 48237753814 passed.
- [x] Execute one clearly labelled live notification delivery test on main, verify Issue/assignee/closed test state, and verify real channel health with no false incidents. Issue #8 matched the recipient's actual Inbox; ordinary live run 48237973494 reconciled with zero mutations.
- [x] Confirm both workflows active, document actual alert limits and final evidence, preserve unresolved alerts at expiry. See `docs/superpowers/verification/2026-12-09-pum-alerts.md`.

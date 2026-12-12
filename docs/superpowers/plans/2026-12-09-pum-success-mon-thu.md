# PUM Success Notifications and Monday/Thursday Implementation Plan

> **For agentic workers:** Use superpowers:subagent-driven-development with explicit disjoint file ownership. Steps use checkbox syntax for tracking. The user approved the design and explicitly instructed execution; proceed through deployment and live verification.

**Goal:** Publish the forty existing PUM posts on Mondays and Thursdays at 10:00 WITA and send deduplicated owner Inbox success notifications for sent posts and complete later queued rounds.

**Architecture:** Share a deterministic calendar; preserve image/caption hashes. Persist verified Buffer post/asset bindings from isolated publisher/migration readbacks, then extend complete health reports with bounded success evidence. Reuse the isolated GitHub Issue writer and current failure safeguards. Cut over the ten existing Buffer posts in place through a one-time cloud workflow.

**Tech Stack:** Node22 standard library, GitHub-hosted Actions, existing Buffer GraphQL API and encrypted secret.

**Spec:** `docs/superpowers/specs/2026-12-09-pum-success-mon-thu-design.md`

## Global Constraints

- Fixed repository `awthedev-888/pum-content`, owner `awthedev-888`, Instagram channel `6a977f85065799be466f19c3`.
- Forty posts, unchanged PNG/caption bytes and hashes, original order, four rounds of ten. No immediate publication or paid services.
- Start `2026-12-14T02:00:00.000Z`; index i maps to start plus `7*floor(i/2)+3*(i%2)` days. Last `2027-04-29T02:00:00.000Z`, close `2027-04-30T02:00:00.000Z`.
- Buffer credentials only in read/refill/migration jobs; GitHub write credentials only in separate trusted writer jobs. Same-run producer-attempt/freshness protection and no uncertain-write retry.
- Refill daily `15 2 * * *`; health `35 0,6,12,18 * * *` plus `45 2 * * 1,4`. Only fixed Monday/Thursday dates can be published.
- Existing failure notifications remain functional. Keep the historical publisher name/key for listener compatibility; explain new cadence in its display comments/docs.

## Review Focus

- Mixed old/new dates during migration; drain old jobs and verify future targets immediately before writes.
- False success from partial histories, wrong assets, early sent, stale artifacts, failed writes or manual previews.
- Duplicate success Issues after lost responses, scheduled repeats or reopened test records.
- Historical journal validation when its window changes and bounded retention rotates.
- Partial migration/refill recovery without duplicating or overwriting posts or verified bindings.

## Task 1: Calendar, verified bindings and publisher receipts

Owner: calendar worker. Files: create `scripts/pum-buffer-bindings.mjs`, `scripts/record-pum-bindings.mjs`, `tests/pum-buffer-bindings.test.mjs`; modify `scripts/refill-pum-buffer.mjs`, `scripts/record-pum-workflow-run.mjs`, `tests/refill-pum-buffer.test.mjs`, `tests/record-pum-workflow-run.test.mjs`, `campaigns/pum-instagram-2026/campaign.json`. Create `campaigns/pum-instagram-2026/buffer-bindings.json` initially empty; archive original `workflow-runs.json` unchanged as `workflow-runs-before-mon-thu.json`.

Interfaces:
- `campaignDueAt(index)` exported by refill script, bounds 0..39, returns exact new ISO date. `CAMPAIGN_WINDOW` uses new last/close. Keep helpers inside refill to preserve isolated CLI pattern.
- Binding store shape `{schemaVersion:1,campaignId:'pum-instagram-2026',posts:[{postId,bufferPostId,assetId,imageSha256}]}`; at most40 unique canonical IDs, unique remote IDs/assets, safe bounded ID strings, exact canonical image hashes when campaign supplied.
- `emptyBindings()`, `validateBindings(store,campaign)`, `mergeBindings(current,incoming,campaign)`, `loadBindings({root,campaign})` in `pum-buffer-bindings.mjs`. Immutable entries: conflicting rebinding fails; same entry is idempotent. `loadBindings` reads fixed repository file, bounded40KiB.
- Receipt shape `{schemaVersion:1,campaignId,runId,runAttempt,checkedAt,bindings:<store>}`. Export `makeBindingsReceipt({campaign,runId,runAttempt,checkedAt,bindings})` and `validateBindingsReceipt(receipt,campaign)`.
- `runRefill` adds `bindings` store for all verified skipped and confirmed created entries. CLI writes receipt to `PUM_BINDINGS_REPORT` when provided on a successful live run; exact current env run/attempt, no receipt on preview/failed run. Avoid printing tokens/raw remote data.
- `persistBufferBindings({env=process.env,now,fetchImpl})` in `record-pum-bindings.mjs`: fixed repo/main schedule|manual only; live only, positive run/attempt and `PUM_BINDINGS_PRODUCING_ATTEMPT` match, bounded local receipt from `PUM_BINDINGS_REPORT`, fresh <=30min/future<=5min. GET/PUT only fixed bindings file using contents API and SHA precondition; full validation/immutable merge, no retry on uncertain writes. Sources/campaign may be loaded locally; no Buffer access. CLI logs only added count/status.
- Journal accepts exact original full window or new full window, never hybrid. New receipts use new window. Existing two legacy receipts stay unchanged, plus byte-exact archive. Existing retention stays80.

- [x] Write failing calendar/binding/receipt/history tests; observe red before implementation.
- [x] Implement interfaces and new dates; update existing legitimate schedule expectations without weakening safeguards.
- [x] Run focused test files green, source validator and full suite; report temporarily dependent failures precisely. Root owns staging/commits.

## Task 2: Bounded health success evidence

Owner: health worker. Files: `scripts/pum-alert-contract.mjs`, `scripts/check-pum-health.mjs`, `tests/pum-alert-contract.test.mjs`, `tests/check-pum-health.test.mjs` only.

Interfaces:
- Report becomes schemaVersion2, same exact existing fields plus `successes` array, max43. `makeHealthReport` defaults empty successes. Existing incomplete/closed reports require empty successes.
- Post event `{key:'post_sent:01',code:'post_sent',postId:'01',dueAt:<canonical>}`; round event `{key:'round_queued:2',code:'round_queued',round:2}` with rounds2..4 only. Export `healthSuccess(code,postOrRound)` alongside incidents. Unique keys, no conflicting same-post incident, post due<=checkedAt. Canonical dates come from `campaignDueAt`, not weekly arithmetic.
- `evaluatePumHealth` and `readPumHealth` accept `bindings` store; `runHealthCheck` uses fixed `loadBindings` after source validation. Tests inject valid bindings for relevant observations; missing bindings must never create success.
- Require exact pinned remote post and asset IDs bound to canonical image hash for success. For a due `sent` entry whose binding is absent, report monitor_unavailable/completefalse; binding mismatch yields post_configuration. Incomplete read produces no success.
- Sent event only for exact automatic feed single image and due passed. Complete later-round evidence requires all predecessors due and sent, every ten round entries exact bound scheduled/sending/sent, no premature sent or conflicts. Support history recovery even if a round has begun before health resumes.
- Continue metadata-only API reads, six-query budget, same failure distinctions and expiry; no asset downloads/mutations.

- [x] Add failing evidence/schema/asset/partial/early-sent/calendar tests, then implement.
- [x] Run both focused files plus full suite; report dependency failures. Root owns staging/commits.

## Task 3: GitHub success delivery

Owner: notifier worker. Files: `scripts/notify-pum-alerts.mjs`, `tests/notify-pum-alerts.test.mjs` only.

Interfaces:
- Consume Task2's schemaVersion2 `successes`. `reconcileHealthAlerts` processes valid complete fresh success events, in addition to existing incident behaviour. `dry-run` output includes successKeys without GitHub requests.
- Immutable first-line marker `<!-- pum-cloud-alert:v1 success post_sent:01 -->` or `<!-- pum-cloud-alert:v1 success round_queued:2 -->`. Match exact bot-owned markers across open/closed Issue listings. No real success if incomplete/invalid/stale/closed.
- One Issue per logical event assigned/mentioning owner, then close automatically. Existing open success Issue from a lost close response is assigned/closed without duplicate mention or creation. Duplicate counterfeit/human markers cannot suppress delivery; multiple bot markers fail safely. Keep incident scopes separate.
- Indonesian messages explicitly identify Buffer confirmation and canonical post/round; observation time is not invented Instagram publish time. No captions/raw remote data.
- Add optional explicit manual `PUM_ALERT_TEST_KIND=success` branch to current delivery-test: clearly titled success-format **uji**, own run marker, assigned+mention+closed, never a real post/round success key. Existing generic test remains supported. Root wires input.

- [x] Red tests for sent/round delivery, persistent/replayed events, uncertain create/close, bad assignment, partial/stale reports, dry run and success-format test.
- [x] Implement; run focused and full suite, report dependency failures. Root owns commits.

## Task 4: Migration, cloud integration, review and activation

Owner: root. Files: new `scripts/migrate-pum-buffer-schedule.mjs`, `tests/migrate-pum-buffer-schedule.test.mjs`, `.github/workflows/pum-reschedule.yml`; update three existing YAMLs, workflow security tests and operational/calendar docs.

- [x] Test and implement pinned preflight for ten scheduled old/new dates, exact captions/images/settings, no unrelated active targets; ascending in-place `editPost` with ONLYid/mode/dueAt; targets future at every edit; uncertain results stop; reruns skip exact targets; final complete readback confirms all ten unchanged IDs/assets/settings with new dates. Export injectable `runScheduleMigration`; CLI dry defaulttrue, main-only cloud env, same finite window. Produce bounded before/after dates and binding receipt only after complete confirmation.
- [x] Wire daily refill and same-attempt bindings artifact to isolated journal writer; migration gets isolated binding writer. Add manual success-format test input. Update close guards/MonThu health cron; no new credential scopes.
- [x] Run all tests, strict batch/source validators, validate YAML and image/caption hash preservation. Independent review and fixes before deployment.
- [x] Push draft PR; CI; pause/drain publisher+health including old jobs; merge and run migration dry then live on main. Read back ten dates and publish verified bindings before restoring prior workflow states. Keep durable cutover evidence/recovery steps if interrupted.
- [x] Run ordinary live health, trusted completion listener, publisher preview and labelled success-format notification test; verify actual recipient Inbox. Do not induce or fake real post/round success.
- [x] Persist editorial calendar and live evidence; merge verification docs; confirm all cloud workflows active and final tests passing.

Activation verified 11 December 2026; evidence: `docs/superpowers/verification/2026-12-11-pum-mon-thu.md`. Runtime/source checks and both actual Inbox simulations passed; final audit files are shipped together in the activation-record PR.

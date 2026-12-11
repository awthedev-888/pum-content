# Monday and Thursday schedule cutover

The approved change reschedules posts 02–10 in place on Buffer's @pum_indonesia channel. Post 01 keeps **14 December 2026 at 10:00 WITA** as the first slot. All ten existing post and asset IDs, approved captions and images, and automatic feed settings carry over. The workflow changes only the exact scheduled dates. Buffer publishes through its normal schedule, beginning with post 01. [Editorial calendar](EDITORIAL-CALENDAR.csv) · [Approved design](../../docs/superpowers/specs/2026-12-09-pum-success-mon-thu-design.md)

## Pause and drain

1. Finish before the first slot, **14 December 2026 at 10:00 WITA (02:00 UTC)**. Record the publisher and health workflows' prior enabled states and the current `main` commit.
2. Disable **PUM Buffer Mondays** and **PUM Health Monitor** in GitHub Actions. Wait for every queued or running publisher or health run to finish, including old revisions, manual runs and their writer jobs. Check both Actions run lists after disabling. Disabling scheduled triggers alone leaves queued and running jobs in place. Let any in-progress Buffer write finish and reconcile its result before continuing. Once clear, keep both workflows disabled throughout migration.
3. Merge the reviewed cutover change to `main` with the updated manifest, workflows and binding store available in that revision. Check that **PUM Schedule Migration** is available for manual dispatch on `main`. Use the GitHub-hosted workflow with the existing encrypted Buffer secret. [Campaign Actions runs](https://github.com/awthedev-888/pum-content/actions)

## Preview, apply and verify

1. Dispatch **PUM Schedule Migration** on `main` with `dry_run=true`. Review the run summary and audit artifact. The preview reconciles the full channel history, checks unrelated scheduled-date conflicts, and verifies each original caption and image SHA-256, automatic feed settings, pinned channel, original or target date and scheduled status. An initial untouched queue should show ten verified posts and nine planned changes. Every later slot below is at **10:00 WITA**.

   | Post | Original date | Target date |
   | --- | --- | --- |
   | 01 | 14 December 2026 | 14 December 2026 |
   | 02 | 21 December 2026 | 17 December 2026 |
   | 03 | 28 December 2026 | 21 December 2026 |
   | 04 | 4 January 2027 | 24 December 2026 |
   | 05 | 11 January 2027 | 28 December 2026 |
   | 06 | 18 January 2027 | 31 December 2026 |
   | 07 | 25 January 2027 | 4 January 2027 |
   | 08 | 1 February 2027 | 7 January 2027 |
   | 09 | 8 February 2027 | 11 January 2027 |
   | 10 | 15 February 2027 | 14 January 2027 |

2. After a successful preview and with both workflows still paused, dispatch a fresh **PUM Schedule Migration** run on `main` with `dry_run=false`. This repeats preflight and edits the remaining dates in ascending post order to free overlapping original slots. Each edit checks the target is still future and sends only the existing post ID, custom scheduling mode and target date. A post already at its target is verified and skipped.
3. Verify the live audit shows a complete final readback of **all ten posts with their canonical new dates**, the same post and asset identities and the exact feed configuration. Verify the separate **Record verified migration identities** job succeeded and [buffer-bindings.json](buffer-bindings.json) on `main` contains verified entries for posts 01–10, including their matching post IDs, asset IDs and original image hashes. A succeeded migration job alone does not satisfy this check.
4. Keep durable evidence in the repository before the GitHub artifacts expire. Record the paused and restored workflow states, source and binding-store commit SHAs, run IDs and attempts, the bounded before/after date evidence for all ten posts, and written verification of the final queue and bindings. Migration audit artifacts have **seven-day retention**. Preserve relevant evidence promptly when a run fails as well. Record only the bounded identifiers, dates, outcomes and run or Issue links needed to verify the cutover.

## Restore and verify cloud operation

Once the queue dates and committed bindings are uniformly verified, restore the publisher and health workflows to their recorded prior enabled states. Confirm the failure listener is enabled and check trusted completion runs for the publisher and health monitor. Keep the first scheduled publication in Buffer at **14 December 2026, 10:00 WITA**.

Run publisher preview on `main` and confirm ten exact matches and zero planned additions. Run ordinary health reconciliation and confirm the health reader and Issue writer complete against fresh evidence. Verify the separate **PUM Failure Alerts** listener acknowledges trusted completion events. For an Inbox delivery check, run the explicitly labelled success-format test and match its closed test Issue to the notification in @awthedev-888's Inbox. Record each verified result in the cutover receipt. The test proves delivery of a test notification. A real post success requires an observed `sent` status after the first publication slot. [Health and success-format test inputs](ALERTS.md#uji-dan-operasional)

## Interrupted or failed migration

1. Keep the publisher and health disabled. Confirm the migration run and its writer job have reached a terminal state. Record the failure explicitly in the durable cutover evidence. Save the bounded audit artifact if present, including the confirmed edits and the point at which work stopped. Treat the dates after an uncertain write as unverified until the next Buffer readback.
2. Check current Buffer dates and workflow results. Then start a **fresh read-only migration run** on `main` with `dry_run=true`. It reconciles original and target dates, rechecks approved identities and assets, and lists only outstanding edits. Use its readback to resolve whether an uncertain write took effect. Avoid live reruns from an old plan or an old attempt's artifact.
3. If fresh preflight proves a reconcilable state and every target is still future, start a new live migration. If all dates already match and only the binding write failed, the live run re-verifies the queue and issues a fresh binding receipt without moving dates again. If any date is no longer future or there is a conflict, keep both workflows paused and record the affected posts for operator review. Buffer's already scheduled posts remain governed by Buffer during the Actions pause.
4. Resume only after all ten exact target dates and verified bindings are confirmed together. The published cutover evidence should identify any interrupted runs, the fresh reconciliation and the successful readback.

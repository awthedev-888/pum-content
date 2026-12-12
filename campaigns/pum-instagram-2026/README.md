# PUM Indonesia Monday and Thursday campaign

This finite campaign schedules forty images with their corresponding Bahasa Indonesia captions to **@pum_indonesia**, via Buffer, in four fixed rounds of ten. The user authorised the original ten review drafts and thirty additional posts on 7 December 2026 and approved the Monday/Thursday schedule and success notifications on 9 December 2026. The brand was verified against the available official Canva kit, which the user accepted as the final reference on 8 December. The palette, available Heading/Bold and CTA font families, and original logo identity match. The audit documents the limits of the available logo-placement, illustration and social-typography guidance. [Current brand audit](../../docs/superpowers/verification/2026-12-08-pum-brand-kit-audit.md)

The **Monday/Thursday cutover** covers ten posts already queued in Buffer. Post 01 keeps its date and posts 02–10 move earlier in place. The cutover runbook covers the queue readback, durable evidence and recovery. [Schedule cutover and recovery](SCHEDULE-CUTOVER.md)

**Activated and verified on 11 December 2026:** nine dates changed, ten preserved post/image identities and target dates confirmed, both success simulation notices matched the recipient's actual GitHub Inbox, and all four cloud workflows are active. [Live verification](../../docs/superpowers/verification/2026-12-11-pum-mon-thu.md) · [Durable cutover receipt](schedule-cutover-2026-12-11.json)

Buffer is scheduled to publish one automatic feed image with its matching caption every **Monday and Thursday at 10:00 WITA (02:00 UTC)**, from **14 December 2026 to 29 April 2027**. The source batches are `batches/2026-12-07-pum-instagram/` (01–10) and `batches/2026-12-07-pum-instagram-30/` (11–40). Their approved image and caption bytes, hashes and order carry over to the new calendar. The pinned Buffer channel ID is `6a977f85065799be466f19c3` in timezone Asia/Makassar. [Editorial calendar](EDITORIAL-CALENDAR.csv) · [Campaign source manifest](campaign.json)

| Round | Posts | First slot | Last slot |
| --- | --- | --- | --- |
| 1 | 01–10 | 14 December 2026 | 14 January 2027 |
| 2 | 11–20 | 18 January 2027 | 18 February 2027 |
| 3 | 21–30 | 22 February 2027 | 25 March 2027 |
| 4 | 31–40 | 29 March 2027 | 29 April 2027 |

GitHub Actions reconciles the queue **daily at 10:15 WITA (02:15 UTC)**. The daily check lets refill try again after a delayed predecessor confirmation. Only the fixed Monday/Thursday slots can be created. Each later round opens once complete Buffer history verifies every post in all preceding rounds as `sent` and ten slots are free, counting unrelated scheduled or sending posts against capacity. A partially created round can resume after full reconciliation if all missing entries are still future and fit. Any missing overdue entry blocks further creation in that round. An entry in a later round before all predecessors have finished requires review. GitHub Actions runs the refiller and Buffer handles publication independently of a running Mac or Codex session.

The health monitor checks every six hours and additionally **Mondays and Thursdays at 10:45 WITA (02:45 UTC)**. The isolated Issue writer sends success and failure notifications to the GitHub Inbox of **@awthedev-888**. Success covers each due post confirmed as `sent` by Buffer and complete verified queues for rounds 2–4. Run completion also feeds the existing publisher and health workflow failure listener. [Notification operation and limits](ALERTS.md)

## Validation

Run from the repository root with Node 22 and Python 3. The commands use the committed sources and require no Buffer key.

```sh
node --check scripts/refill-pum-buffer.mjs
node --check scripts/record-pum-workflow-run.mjs
node --test tests/*.test.mjs
node scripts/refill-pum-buffer.mjs --validate-only
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram --expected 10
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram-30 --expected 30
```

Pull requests and pushes run read-only validation without Buffer secrets. CI retains `--allow-drafts` in its source-batch commands for the authorised review-draft workflow. The refill job uses the daily schedule or an explicit manual dispatch on `main`. The workflow display name **PUM Buffer Mondays** preserves its existing failure-listener identity.

## Deployment and operation

1. The cloud workflows use the authorised key in the encrypted repository Actions secret `BUFFER_API_KEY`, with `account:read`, `posts:read`, `posts:write`, `assets:read` and `assets:write`. The key expires **8 December 2027**, after the campaign closes. Keep the key out of commits, summaries and command output.
2. For the initial migration, follow the [schedule cutover runbook](SCHEDULE-CUTOVER.md). Resume publisher and health only after all ten queued posts and their verified bindings match the new calendar.
3. To inspect normal refill operation, dispatch **PUM Buffer Mondays** on `main` with `dry_run=true` (the default). Check the pinned channel, current round, exact existing matches, queue capacity and any planned dates. A preview is read-only. Before the first post is published, a successful preview should verify ten exact matches and plan zero additions.
4. To refill a later round, use the daily run or an authorised manual live dispatch after the predecessor and capacity gates open. Inspect the live result and use a fresh preview to confirm the exact automatic feed posts and identify any remaining gaps.

The refiller checks the exact Instagram handle and pinned channel ID, `manageUpdates`, connected/unlocked/active state, Makassar timezone, and automatic-publishing account type. Instagram personal profiles use reminder publishing and therefore fail this check. The refiller explicitly sets `schedulingType: automatic` for the supported professional channel.

Before any Buffer call, the scripts verify the forty source PNG files, dimensions, caption bytes, SHA-256 hashes and canonical dates. The refiller examines all six Buffer post statuses across all pages without a date filter, within a bounded request budget. For matching scheduled, sending and sent posts it verifies the exact caption, date, automatic feed settings and single image. It retrieves the existing asset from Buffer's HTTPS storage without credentials and checks its PNG dimensions and SHA-256. A changed or inaccessible image, moved or duplicate caption, unexpected status or incomplete scan stops the run for review.

In live refill, the refiller uploads approved PNG bytes through Buffer's tus endpoint, requires a ready image, and verifies the creation response for the exact scheduled automatic feed post and asset ID. The publisher checks the current time immediately before each upload and creation to avoid creating missed slots. A full queue causes zero additions and unrelated posts are preserved. A timeout, partial creation, approval or API error calls for a fresh reconciliation. Inspect the run and Buffer before a new dispatch. The workflow skips confirmed posts and avoids automatic write retries.

## Verified Buffer bindings

The [binding store](buffer-bindings.json) pins each campaign post ID to the exact Buffer post ID, asset ID and approved image SHA-256. The migration verifies original image bytes and all ten post identities with a full readback. Live refill verifies existing images and newly created posts before producing its own binding receipt. Both hand off a fresh, bounded receipt tied to the producer's run and attempt. The GitHub contents writer validates the receipt and makes a SHA-conditional, append-only update. A conflicting binding requires review. The Buffer jobs have read-only repository permissions and the contents writer receives only a scoped GitHub token.

Health reads the committed bindings and Buffer metadata to confirm that the post still references the verified image. Health emits a post success only when the due date has passed and Buffer reports the exact automatic feed post as `sent`. Later-round success also requires all predecessors to be due and verified as sent and all ten posts of that round to match their verified bindings. Health evaluates completed evidence, and the Issue writer uses an isolated, trusted run-and-attempt handoff.

## Execution journal and finite shutdown

GitHub disables scheduled workflows in public repositories after 60 days without repository activity. Scheduled refill and live manual runs on `main` record actual run receipts, including failed or skipped refill outcomes. Receipt commits provide repository activity and an audit trail with the run ID, attempt, URL, recording time, source commit SHA, job outcomes and campaign window. Read-only previews, pull requests and push validation are excluded. The [active execution journal](workflow-runs.json) retains the latest **80 executions** within **128 KiB**, and its [preserved pre-cutover journal](workflow-runs-before-mon-thu.json) retains the original receipts after rotation. [GitHub scheduled workflow documentation](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)

A rerun with an existing run ID preserves its first receipt. Follow the run link for the latest attempt. The journal writer reads the current blob SHA, rejects malformed history and stops on uncertain writes or concurrent changes. Branch protection needs to allow the writer's scoped Contents API updates to `main`. Verify the committed run receipt and binding store after a live run. [GitHub Contents API](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents)

The campaign window closes **30 April 2027 at 10:00 WITA (02:00 UTC)**. Publisher, health, alerting, migration and journal steps stop campaign network calls at the cutoff. Offline source validation remains available. Closure describes the calendar window only. Confirm individual delivery through Buffer evidence.

## Buffer API references

- [Introduction and API endpoint](https://developers.buffer.com/guides/introduction.html)
- [Exact scheduled posts](https://developers.buffer.com/examples/create-scheduled-post.html)
- [Image posts using asset IDs](https://developers.buffer.com/examples/create-image-post.html)
- [Hosting Media: single-request tus file upload](https://developers.buffer.com/guides/hosting-media.html)
- [Automatic publishing and post lifecycle](https://developers.buffer.com/guides/posts-and-scheduling.html)
- [Editing scheduled posts](https://developers.buffer.com/types/EditPostInput.html)
- [Cursor pagination](https://developers.buffer.com/examples/get-paginated-posts.html)
- [Rate limits](https://developers.buffer.com/guides/api-limits.html)
- [GraphQL reference](https://developers.buffer.com/reference.md)

## Historical activation evidence

The following records describe the original weekly schedule as it stood on 7–8 December 2026. The Monday/Thursday configuration and calendar are documented above.

## Activation verified — 7 December 2026

The original ten-post campaign was activated on `main` with an encrypted repository secret `BUFFER_API_KEY` expiring 7 March 2027. That credential was replaced on 8 December 2026 as recorded below; the original activation evidence remains:

- [Initial dry run](https://github.com/awthedev-888/pum-content/actions/runs/47802977147): inspected 73 historical posts; planned all ten, with no conflicts.
- [Live scheduling](https://github.com/awthedev-888/pum-content/actions/runs/47803128041): confirmed all ten automatic feed posts with exact captions and custom dates.
- [Final dry run](https://github.com/awthedev-888/pum-content/actions/runs/47803257784): inspected 83 posts; verified all ten existing image/caption/date matches, including original image bytes; would create zero additional posts.

Buffer's refreshed publishing interface shows ten queued posts and Makassar timezone. See the [verification report](../../docs/superpowers/verification/2026-12-07-pum-buffer.md) and [activation receipt](../../batches/2026-12-07-pum-instagram/publishing-receipt.json). These confirm scheduling; future publication remains dependent on Buffer's connected Instagram account.

## Four rounds and extended credential verified — 8 December 2026

The four-round campaign and all thirty additional original PNG/caption pairs are deployed on `main`. All forty actual source hashes and fixed Monday dates validate; the original ten entries remain unchanged. The replacement key **PUM four rounds - GitHub Actions** expires **8 December 2027** with only `account:read`, `posts:read`, `posts:write`, `assets:read`, `assets:write`. GitHub confirmed the encrypted secret update at **09:03 WITA on 8 December 2026**.

- [New-key dry run](https://github.com/awthedev-888/pum-content/actions/runs/47959332433) passed all 42 tests, both batch validators and the forty-source validator; it verified ten exact existing posts and planned zero additions.
- [New-key live check](https://github.com/awthedev-888/pum-content/actions/runs/47959577367) passed all three jobs: 83 posts inspected, round 1 of 4, ten exact matches, zero free slots, zero additions and zero overdue entries. Its actual validation/refill receipt was committed to the weekly journal.

The ten original posts remain queued in Buffer. The thirty additional posts wait in GitHub for each preceding round to be fully sent and ten queue slots to be available. These checks confirm the deployed automation and current scheduling, not future successful publication. See the [four-round verification report](../../docs/superpowers/verification/2026-12-08-pum-next-30.md) and [campaign receipt](../../batches/2026-12-07-pum-instagram-30/campaign-receipt.json). Brand status is now verified within the user-approved available Canva kit scope; unavailable-rule limits remain documented in the current brand audit.

# PUM Buffer publishing verification — 7 December 2026

## Source content
10 original 1080 × 1350 PNG/caption pairs validate against immutable SHA-256 hashes in the campaign. Dates are exactly ten Mondays, 14 December 2026–15 February 2027 at 02:00 UTC / 10:00 WITA. Original brand-pending status is preserved; the user's subsequent publishing request authorises scheduling those assets.

## Publisher tests
25/25 Node tests passed on the final implementation, locally and in GitHub Actions. These cover full pagination, exact caption/feed/media identity, verified channel ID, pause/disconnection/permission gates, capacity, no-late-posting deadline checks, read-only dry runs, original PNG uploads through the documented Buffer tus endpoint, no blind retries, partial writes and repeat-run idempotency. The unit tests use local fake transports; live verification is recorded below.

The suite also passed with default Date frozen to 14 December 2026 03:00 UTC and 16 February 2027 03:00 UTC, preventing CI failures caused by test fixtures ageing past campaign dates. An independent post-expiry simulation produced zero uploads and zero post creations.

## Existing Python checks
All 10 standalone Python test scripts passed with credential environment removed, dotenv disabled and outbound sockets blocked. Three existing stale template-dispatch assertions were corrected to include the established optional `photo=None` parameter. No Python production behaviour changed. Three optional live checks remain skipped. See [baseline report](2026-12-07-python-baseline.json).

## Independent review
Independent review identified wrong image/Story reconciliation, exact caption drift and stale deadline/fixture clock defects. Regression tests and implementation corrections address them. An independent offline accepted-write/lost-response reconciliation experiment verified that a later visible matching Buffer post is skipped; this is not an exactly-once guarantee under eventual consistency.

## Workflow
Read-only validation runs on PR/push; publishing runs only on schedule/manual dispatch. Manual `dry_run` defaults to true. Cron Monday 02:15 UTC refills future dates; Buffer's explicit `dueAt` handles 10:00 WITA publication. Shared concurrency group, cancellation disabled, repository contents read-only, no secret in PR jobs. [Implementation PR #1](https://github.com/awthedev-888/pum-content/pull/1) was merged into `main`; the workflow is active.

## Browser verification
The signed-in Buffer profile Anita (Mail4/PUM) shows `pum_indonesia` as an Instagram Professional Account, channel `6a977f85065799be466f19c3`, Makassar timezone. After refreshing, the publishing interface showed **Queue 10 posts**, **Drafts 0**, and the first scheduled posts at **10:00 AM (Asia/Makassar)** on 14 and 21 December.

After the user's explicit action-time approval, the API key **PUM Monday Instagram - GitHub Actions** was created on 7 December 2026 with expiry **7 March 2027** and only `account:read`, `posts:read`, `posts:write`, `assets:read`, `assets:write`. GitHub confirmed the repository Actions secret `BUFFER_API_KEY` exists. The key was transferred through the local clipboard into GitHub's secret form; its value was not printed, committed, or saved in project files.

## Authenticated execution evidence

| Check | Result | Evidence |
| --- | --- | --- |
| Initial read-only reconciliation | 73 historical posts inspected; 10 would schedule; 0 duplicates; 0 overdue | [Run 47802977147](https://github.com/awthedev-888/pum-content/actions/runs/47802977147) |
| Live initial scheduling | 10 exact automatic image feed posts confirmed; 0 overdue | [Run 47803128041](https://github.com/awthedev-888/pum-content/actions/runs/47803128041) |
| Final read-only reconciliation | 83 posts inspected; all 10 campaign entries matched; 0 new posts needed | [Run 47803257784](https://github.com/awthedev-888/pum-content/actions/runs/47803257784) |

Final reconciliation passed at **7 December 2026 18:45 WITA**. It checked exact captions, timestamps, automatic feed metadata, single image attachments, and downloaded original Buffer asset bytes to verify 1080 × 1350 PNG dimensions and SHA-256 identity. The final dry run made no changes.

## Deployment status
**Active and scheduled.** All ten image/caption pairs are held in Buffer for one post every Monday at 10:00 WITA, 14 December 2026–15 February 2027. GitHub Actions and Buffer run in the cloud; no Mac or Codex session must remain running. This is scheduling confirmation, not proof of future successful publication. Buffer handles its Instagram connection; the project uses no direct Meta API credentials.

The missing official typography/guideline review remains recorded as brand-pending. The Buffer key expires after this campaign's last scheduled date; future refills beyond 7 March 2027 require authorised renewal. [Machine-readable activation receipt](../../../batches/2026-12-07-pum-instagram/publishing-receipt.json).

Update — 8 December 2026: the user authorised a replacement key expiring **8 December 2027**. GitHub confirmed the secret update and fresh authenticated checks passed for the deployed forty-post campaign. The expiry above describes the original credential only. See the [current four-round verification](2026-12-08-pum-next-30.md).

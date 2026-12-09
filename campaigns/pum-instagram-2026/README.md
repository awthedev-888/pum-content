# PUM Indonesia Monday campaign

This finite campaign schedules forty images with their corresponding Bahasa Indonesia captions to **@pum_indonesia**, via Buffer, in four fixed rounds of ten. The user authorised the original ten review drafts and thirty additional posts on 7 December 2026. Current brand status is **verified against the available official Canva kit**, explicitly accepted by the user as the final reference on 8 December. Palette, available Heading/Bold and CTA font families, and original logo identity match. Unavailable written logo-placement, illustration and social-typography rules remain documented limits; full external-policy compliance is not claimed. See the [current brand audit](../../docs/superpowers/verification/2026-12-08-pum-brand-kit-audit.md).

Cloud failure alerts target **GitHub Inbox @awthedev-888** using owner-assigned Issues. Channel/delivery health is checked every six hours and Mondays at 10:45 WITA, independently of the unchanged 10:00 WITA publication times. Completed production workflow failures also trigger a listener. See [notification operation and limits](ALERTS.md).

The original ten use `batches/2026-12-07-pum-instagram/`; entries 11–40 use `batches/2026-12-07-pum-instagram-30/`. The original ten slugs, dates, captions and image hashes remain unchanged.

Each Monday, **14 December 2026–13 September 2027 at 10:00 Asia/Makassar (02:00 UTC)**, Buffer automatically publishes one image with its matching caption. The forty dates and source SHA-256 hashes are fixed in [campaign.json](campaign.json). The verified Buffer channel ID is `6a977f85065799be466f19c3`.

GitHub Actions runs the refiller Monday at **10:15 WITA (02:15 UTC)**, after that day's publication. It reconciles Buffer's complete channel history. A new round can start only when every post in all preceding rounds is verified as successfully `sent` and all ten queue slots are free, including capacity occupied by unrelated scheduled or sending posts. It never fills individual vacancies with posts from the next round. Buffer holds the posts and publishes them independently; a Mac or open Codex session is unnecessary.

| Round | Entries | Mondays, 10:00 WITA |
| --- | --- | --- |
| 1 | 01–10 | 14 December 2026–15 February 2027 |
| 2 | 11–20 | 22 February–26 April 2027 |
| 3 | 21–30 | 3 May–5 July 2027 |
| 4 | 31–40 | 12 July–13 September 2027 |

A partially created current round can recover its own missing future posts after a fresh complete reconciliation, only when all missing entries fit. Existing exact posts are verified and skipped; uploads and creation calls are never retried blindly. An empty queue is not proof of publication: a deleted or missing overdue predecessor blocks advancement. A missing overdue entry blocks further creation in its current round. Any post already present in a later round before its predecessor finishes, including drafts, failures or approvals, fails closed for review. After all forty posts are sent, no further entries exist to schedule.

## Validation

Run from the repository root; no npm packages or Buffer token are required:

```sh
node --check scripts/refill-pum-buffer.mjs
node --check scripts/record-pum-workflow-run.mjs
node --test tests/*.test.mjs
node scripts/refill-pum-buffer.mjs --validate-only
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram --expected 10 --allow-drafts
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram-30 --expected 30 --allow-drafts
```

Pull requests and pushes run the read-only validation job without Buffer secrets. The separate refiller job runs only for the Monday schedule or an explicit manual workflow dispatch. Node 22 is selected in CI. Only the execution-journal job has `contents: write`; validation and refill each explicitly have `contents: read`. No Buffer key is passed to the journal.

## Deployment and operation

1. Store the authorised Buffer API key as the encrypted repository Actions secret `BUFFER_API_KEY`. Required access: `account:read`, `posts:read`, `posts:write`, and `assets:write`; including `assets:read` allows later asset inspection. Never commit the key or print it in a command.
2. Run **PUM Buffer Mondays** manually with `dry_run=true` (the default). Verify the channel, current round, free queue capacity and planned dates in the Actions summary. Dry runs upload no assets and mutate no posts.
3. The original ten are already scheduled; a repeat run must verify them and create zero posts until all ten are sent. For a later round, the scheduled workflow or an authorised manual `dry_run=false` run can queue that round once its gate opens. Follow any live run with a dry run to verify all exact image/caption/date pairings and automatic feed publishing.
4. The Monday workflow starts only the next eligible fixed round. After the last date there are no more posts to create; the workflow remains a no-op. The execution journal below provides meaningful repository activity during the finite campaign.

The current user-approved key expires **8 December 2027**, after the campaign's final scheduled date. GitHub confirmed its encrypted `BUFFER_API_KEY` secret update on 8 December 2026, and authenticated dry/live checks passed. The key must remain valid for future refills; do not print it during renewal. Existing unrelated Buffer posts are preserved. A full queue causes no additions. Missing past dates are reported as overdue and are **never** posted late or moved to another date.

The refiller checks the exact Instagram handle and pinned channel ID, `manageUpdates`, connected/unlocked/active state, Makassar timezone, and automatic-publishing account type. An Instagram personal profile is rejected because Buffer supports only reminder publishing for that account type. It explicitly sends `schedulingType: automatic` for the supported professional channel.

Exact approved caption/date matches are reconciled across scheduled, sending and sent statuses only when they are automatic feed posts. Each matching asset is fetched from its original HTTPS Buffer storage source without credentials, with bounded size/time, and its PNG dimensions and SHA-256 must match the original approved file. A replaced or unavailable image fails for review before writes. Caption/date conflicts, duplicate matches, failed posts, drafts, approvals, reminders or missing image attachments require review and fail the run. All six documented post statuses and every pagination page are read without a date filter, so a moved caption is detected outside the campaign dates. A bounded request budget stops safely before trusting an incomplete scan.

All forty original PNG files and captions, dimensions, image/caption hashes and fixed dates are validated before any API calls. CI validates both source batches from the checked-out commit; local or untracked artwork is not available to Actions. Live runs upload those bytes directly to Buffer's tus upload endpoint, require a ready image, and attach its returned asset ID. No public image hosting, direct Meta API, additional paid service, image regeneration, local scheduler, post deletion or post editing is used.

The current time is checked again immediately before upload and immediately before post creation, so an upload that crosses a deadline stops further writes in that run and cannot cause late posting. Requests have 30-second timeouts. Rate limits fail with a safe `Retry-After` value; raw remote response bodies and credentials are never logged. There are no automatic retries of uploads or post creation. After an uncertain timeout, partial creation, approval or API error, inspect Buffer before dispatching another run. A rerun always performs a complete read-only reconciliation before attempting any new write; confirmed entries are skipped.

## Weekly execution journal and finite shutdown

GitHub [automatically disables scheduled workflows in public repositories after 60 days without repository activity](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows). This public repository's campaign spans forty weeks, so relying on scheduled execution alone would leave a gap before later rounds.

After each scheduled execution, or an explicitly live manual execution on `main`, a separate job commits an actual run receipt to `campaigns/pum-instagram-2026/workflow-runs.json`. Receipts include the real run ID and URL, attempt number, UTC recording time, source commit SHA, validation/refill job outcomes and the fixed campaign window. Failed validation and skipped or failed refill results are recorded too. This creates useful audit history and ongoing repository activity; the receipt makes no claim that an Instagram post was published. PRs, pushes, other branches and read-only manual runs never write the journal.

The journal keeps the latest **80 executions**, bounded to **128 KiB**. Forty weekly runs fit with room for manual checks; sufficiently many extra manual live runs will evict the oldest receipts. A rerun with an existing run ID preserves its first receipt and creates no extra commit, so use the linked Actions run for its latest attempt status. The job receives only GitHub's short-lived `GITHUB_TOKEN`, with repository contents-write permission, and never receives `BUFFER_API_KEY`. Repository/branch protections must permit this specific Contents API commit; the first post-merge live dispatch should verify an actual receipt commit and surface any permission denial.

The implementation uses [GitHub's official Contents API](https://docs.github.com/en/rest/repos/contents#create-or-update-file-contents), with a fixed repository, file path and `main` branch. It reads the current blob SHA before updating, rejects malformed histories, and never retries an uncertain PUT or overwrites a SHA conflict. If a write fails, inspect the journal and its Actions run before a fresh dispatch. The API token, remote bodies and credentials are absent from the journal and error output. No empty keepalive commits or synthetic Buffer receipts are created. GitHub's [built-in token does not recursively trigger the push workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) for its own commit.

Both the journal and the publisher CLI stop making external requests at **14 September 2027, 10:00 WITA (02:00 UTC)**, one day after the final scheduled post. The CLI reports **campaign window closed; no additional posts** and requires no Buffer key after that instant. This expiry is independent of successful publication and must never be treated as proof that all forty posts were sent. Offline `--validate-only` remains available after closure, and direct reconciliation functions remain usable for deliberate review.

## Buffer API references

Verified against the current official documentation on 7 December 2026:

- [Introduction and API endpoint](https://developers.buffer.com/guides/introduction.html)
- [Exact scheduled posts](https://developers.buffer.com/examples/create-scheduled-post.html)
- [Image posts using asset IDs](https://developers.buffer.com/examples/create-image-post.html)
- [Hosting Media: single-request tus file upload](https://developers.buffer.com/guides/hosting-media.html)
- [Automatic versus notification publishing and post lifecycle](https://developers.buffer.com/guides/posts-and-scheduling.html)
- [Cursor pagination](https://developers.buffer.com/examples/get-paginated-posts.html)
- [Rate limits](https://developers.buffer.com/guides/api-limits.html)
- [GraphQL reference](https://developers.buffer.com/reference.md)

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

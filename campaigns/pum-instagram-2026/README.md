# PUM Indonesia Monday campaign

This finite campaign schedules the ten existing images and Bahasa Indonesia captions from `batches/2026-12-07-pum-instagram/` to **@pum_indonesia**, via Buffer. The user explicitly authorised using these review drafts on 7 December 2026. Their original brand status remains **pending**; scheduling permission does not certify the missing typography/guideline review.

Each Monday, **14 December 2026–15 February 2027 at 10:00 Asia/Makassar (02:00 UTC)**, Buffer automatically publishes one image with its matching caption. The ten dates and source SHA-256 hashes are fixed in [campaign.json](campaign.json). The verified Buffer channel ID is `6a977f85065799be466f19c3`.

GitHub Actions runs the refiller Monday at **10:15 WITA (02:15 UTC)**, after that day's publication. It reconciles Buffer's complete channel history and schedules only missing future campaign entries within a conservative ten-post queue limit. Buffer holds the posts and publishes them independently; a Mac or open Codex session is unnecessary. The first live run can queue all ten when the channel has ten free slots.

## Validation

Run from the repository root; no npm packages or Buffer token are required:

```sh
node --check scripts/refill-pum-buffer.mjs
node --test tests/refill-pum-buffer.test.mjs
node scripts/refill-pum-buffer.mjs --validate-only
python3 scripts/validate_batch.py batches/2026-12-07-pum-instagram --expected 10 --allow-drafts
```

Pull requests and pushes run the read-only validation job without Buffer secrets. The separate refiller job runs only for the Monday schedule or an explicit manual workflow dispatch. Node 22 is selected in CI.

## Deployment and operation

1. Store the authorised Buffer API key as the encrypted repository Actions secret `BUFFER_API_KEY`. Required access: `account:read`, `posts:read`, `posts:write`, and `assets:write`; including `assets:read` allows later asset inspection. Never commit the key or print it in a command.
2. Run **PUM Buffer Mondays** manually with `dry_run=true` (the default). Verify the channel and ten planned dates in the Actions summary. Dry runs upload no assets and mutate no posts.
3. Run manually with `dry_run=false` to populate Buffer, then run another dry run. Verify ten scheduled Buffer entries, the exact image/caption pairings, automatic publishing, and the requested dates in Buffer's interface.
4. The Monday workflow refills only missing future entries. After the last date there are no more posts to create; the workflow remains a no-op. GitHub may disable inactive scheduled workflows, so check its state if future operation is needed.

The key must remain valid for future refills; do not print it during renewal. Existing unrelated Buffer posts are preserved. A full queue causes no additions. Missing past dates are reported as overdue and are **never** posted late or moved to another date.

The refiller checks the exact Instagram handle and pinned channel ID, `manageUpdates`, connected/unlocked/active state, Makassar timezone, and automatic-publishing account type. An Instagram personal profile is rejected because Buffer supports only reminder publishing for that account type. It explicitly sends `schedulingType: automatic` for the supported professional channel.

Exact approved caption/date matches are reconciled across scheduled, sending and sent statuses only when they are automatic feed posts. Each matching asset is fetched from its original HTTPS Buffer storage source without credentials, with bounded size/time, and its PNG dimensions and SHA-256 must match the original approved file. A replaced or unavailable image fails for review before writes. Caption/date conflicts, duplicate matches, failed posts, drafts, approvals, reminders or missing image attachments require review and fail the run. All six documented post statuses and every pagination page are read without a date filter, so a moved caption is detected outside the campaign dates. A bounded request budget stops safely before trusting an incomplete scan.

The original PNG bytes, dimensions and image/caption hashes are validated before any API calls. Live runs upload those bytes directly to Buffer's tus upload endpoint, require a ready image, and attach its returned asset ID. No public image hosting, direct Meta API, additional paid service, image regeneration, local scheduler, post deletion or post editing is used.

The current time is checked again immediately before upload and immediately before post creation, so an upload that crosses a deadline cannot cause late posting. Requests have 30-second timeouts. Rate limits fail with a safe `Retry-After` value; raw remote response bodies and credentials are never logged. There are no automatic retries of uploads or post creation. After an uncertain timeout, partial creation, approval or API error, inspect Buffer before dispatching another run. A rerun always performs a complete read-only reconciliation before attempting any new write; confirmed entries are skipped.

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

The campaign is active on `main`. The user-approved Buffer key is stored only as the encrypted repository secret `BUFFER_API_KEY`, with the five scopes listed above and expiry 7 March 2027.

- [Initial dry run](https://github.com/awthedev-888/pum-content/actions/runs/47802977147): inspected 73 historical posts; planned all ten, with no conflicts.
- [Live scheduling](https://github.com/awthedev-888/pum-content/actions/runs/47803128041): confirmed all ten automatic feed posts with exact captions and custom dates.
- [Final dry run](https://github.com/awthedev-888/pum-content/actions/runs/47803257784): inspected 83 posts; verified all ten existing image/caption/date matches, including original image bytes; would create zero additional posts.

Buffer's refreshed publishing interface shows ten queued posts and Makassar timezone. See the [verification report](../../docs/superpowers/verification/2026-12-07-pum-buffer.md) and [activation receipt](../../batches/2026-12-07-pum-instagram/publishing-receipt.json). These confirm scheduling; future publication remains dependent on Buffer's connected Instagram account.

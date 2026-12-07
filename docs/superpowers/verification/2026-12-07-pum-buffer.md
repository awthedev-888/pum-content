# PUM Buffer publishing verification — 7 December 2026

## Source content
10 original1080x1350 PNG/caption pairs validate against immutable SHA-256 in the campaign. Dates are exactly ten Mondays14December2026–15February2027 at02:00UTC/10:00WITA. Original brand-pending status is preserved; the user's subsequent publishing request authorises scheduling those assets.

## Publisher tests
25/25 Node tests passed on the final local implementation. These cover full pagination, exact caption/feed/media identity, verified channel ID, pause/disconnection/permission gates, capacity, no-late-posting deadline checks, read-only dry runs, original PNG uploads through the documented Buffer tus endpoint, no blind retries, partial writes and repeat-run idempotency. Tests use local fake transports; no Buffer write occurred.

Suite also passed with default Date frozen to14December2026 03:00UTC and16February2027 03:00UTC, preventing CI failures caused by test fixtures ageing past campaign dates.

## Existing Python checks
All10 standalone Python test scripts passed with credential environment removed, dotenv disabled and outbound sockets blocked. Three existing stale template-dispatch assertions were corrected to include the established optional photo=None parameter. No Python production behaviour changed. Three optional live checks remain skipped. See2026-12-07-python-baseline.json.

## Independent review
Independent review identified wrong image/Story reconciliation, exact caption drift and stale deadline/fixture clock defects. Regression tests and implementation corrections address them. An independent offline accepted-write/lost-response reconciliation experiment verified that a later visible matching Buffer post is skipped; this is not an exactly-once guarantee under eventual consistency.

## Workflow
Read-only validation on PR/push; publishing job only schedule/manual dispatch. Manual dry_run defaults true. CronMonday02:15UTC refills future dates; Buffer's explicit dueAt handles10:00WITA publication. Shared concurrency group, cancellation disabled, repository contents read-only, no secret in PR jobs.

## Browser verification
The signed-in Buffer profile Anita(Mail4/PUM) shows pum_indonesia as an Instagram Professional Account, channel6a977f85065799be466f19c3, Makassar timezone, queue0. API key form prepared for90days, account:read/posts:read/posts:write/assets:read/assets:write only; no key generated yet. GitHub developer Chrome profile has access to repository secret settings.

## Deployment status
Local implementation and tests verified. GitHub CI, credential creation, authenticated dry-run, live scheduling and final Buffer receipts require subsequent verification; they are not claimed complete here.

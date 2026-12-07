# PUM Monday Buffer publishing design

User-authorised scope, 7 December2026: use the existing Buffer pattern from @alanawinatrudi, GitHubActions repository awthedev-888/pum-content, publish these ten existing images plus their exact Bahasa Indonesia captions to @pum_indonesia, one each Monday10:00 Asia/Makassar. No custom Meta API integration, no Mac/Codex runtime dependency, no paid service purchase.

## Approach
GitHub reads an immutable ten-item campaign from the generated batch, validates file hashes/dimensions/caption pairing, discovers exactly the Instagram channel pum_indonesia, and creates automatically published Buffer posts with explicit customScheduled timestamps. Buffer holds future posts and publishes independently. A single Monday10:15WITA refiller reconciles the complete queue/history and adds only missing future items within available slots. The first live setup may queue all ten future posts if capacity allows.

Alternatives considered: direct private Instagram login is unnecessary; native manual scheduling does not provide the requested GitHub integration. The user explicitly selected Buffer with GitHub, following the existing account.

## Exact schedule
Start next Monday14December2026 because today7December10:00WITA has passed. End15February2027. Dates are seven days apart at02:00:00UTC (10:00WITA), chronological IDs01–10. No late catch-up posting or publication outside these dates.

## Safeguards and limits
- Exact channel handle/service, connected/unlocked, automatic publish support, active queue and Asia/Makassar timezone.
- One workflow concurrency group. Read live scheduled/sending/draft/sent/error/approval statuses with complete pagination; do not blindly resend uncertain/failed items or duplicates.
- Identical caption/slot matches reconcile; conflicting occupied slot or same caption at a wrong date requires review.
- Capacity protects other scheduled content. Stop/no-op when all ten are already queued/sent; never generate replacement content.
- Native Buffer API only, current documented media upload and createPost schema. Dry-run performs no mutation/upload. Secrets never logged or committed.
- Original batch brand_status remains pending; this publishing request authorises using the reviewed drafts as supplied, and does not assert new brand verification.
- Existing email-generation workflow need not be reenabled/altered.
- User Chrome session is used for account verification and credential setup. Creating new API access or transmitting its secret must follow the browser's action-time confirmation requirements.

## Verification
Meaningful tests: exact date conversion/order/count, missing or changed files, duplicate slots/captions, ambiguous matches, failed posts, full capacity, rerun idempotency, channel mismatch/disconnected/paused, read-only dry-run, partial/uncertain errors, current media upload/createPost payload. Run existing script-style Python tests and newNode tests, review diff, then GitHub dry-run. Live scheduling is verified against Buffer's actual ten resulting entries and dueAt times.

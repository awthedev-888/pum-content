# PUM success notifications and Monday/Thursday schedule

## Requested outcome

The user requests GitHub Inbox notifications when each PUM post is successfully published and when the next round successfully enters Buffer. Publication changes to Mondays **and** Thursdays at **10:00 WITA**, without a local Mac/Codex running. Existing failure notifications remain active. The recipient remains `awthedev-888`; the service remains GitHub Actions plus the connected Buffer channel `6a977f85065799be466f19c3` for `pum_indonesia`.

## Concrete calendar

My proposed default is to retain the existing first publication, Monday **14 December 2026**, and the exact order of all 40 existing images/captions. Insert the Thursday slot every week. Nothing is published immediately.

| Round | Posts | First slot | Last slot |
| --- | --- | --- | --- |
| 1 | 01–10 | 14 December 2026 | 14 January 2027 |
| 2 | 11–20 | 18 January 2027 | 18 February 2027 |
| 3 | 21–30 | 22 February 2027 | 25 March 2027 |
| 4 | 31–40 | 29 March 2027 | 29 April 2027 |

Every slot is at 10:00 Asia/Makassar (02:00 UTC). As before, network activity stops one day after the last slot: **30 April 2027 at 10:00 WITA**. Historic receipts retain their original dates; new campaign state uses the new dates.

## Approach and tradeoff

Extend the existing read-only Buffer health report and isolated GitHub Issue writer. This reuses the already verified Inbox delivery, trust restrictions, freshness/attempt validation and incident deduplication. A separate notification service is unnecessary. Attaching a second writer to the refill job would deliver queue notifications sooner, but adds an artifact path and cannot replace health observations of actual publication; the proposed shared-health approach confirms both event types with complete Buffer evidence.

Success checks run every six hours and additionally **Mondays and Thursdays at 10:45 WITA**. A queued round is announced at the next successful health check, usually the same day's 10:45 check after refill. This is observed confirmation, not a promise of instantaneous delivery.

## Success evidence and notifications

- For each post: exact campaign caption, canonical new due date, pinned channel, a single image, automatic Instagram feed delivery, status `sent`, and a due date that has passed. The Issue describes the result as **confirmed by Buffer**; no direct Instagram check or invented actual publish time is claimed.
- For rounds **2–4**: all predecessors must have reached their due dates and be exact successfully sent campaign posts, and all ten new-round entries must be exact automatic-feed image matches in scheduled/sending/sent states. Bind per-post Buffer and image asset IDs to verified migration/upload readbacks; a MIME type alone is not image identity. Reject premature `sent` entries. A partial round, dry-run plan, exit-success result, or old journal is insufficient. The ten already queued posts in round 1 do not produce a misleading new-round notification.
- Send one clearly labelled success Issue per logical post/round, assigned to and mentioning `awthedev-888`, then close it automatically. Match bot-owned markers across open and closed Issues to prevent repeat notifications on scheduled checks and reruns. A lost response is reconciled against durable Issues before creating anything else.
- Incomplete, stale, conflicting or closed reports cannot emit success. Success events are bounded and contain only canonical campaign IDs/dates/rounds. Existing failure incidents remain independent and retain their recovery protections.

## Safe schedule migration

Update the forty canonical dates and every date validator together. Retain original image/caption bytes and hashes, brand decisions, post order, target identity and four rounds of ten. Archive the original execution journal byte-for-byte before cutover so the existing bounded 80-receipt rotation cannot erase its historical evidence. Accept only the exact prior or new calendar window when reading receipts. Never combine fields from both windows.

The existing ten Buffer posts are edited in place: post 01 retains its date; posts 02–10 move earlier. Fresh preflight must prove each post's exact caption, original image hash, automatic feed settings, original or target date, identity, and scheduled state. Save bounded before/after identities and dates, and check unrelated occupied slots before any mutation. Send only `id`, `mode: customScheduled`, and `dueAt` to `editPost`; omit text, assets and metadata. Process ascending campaign IDs to free overlapping old slots. Read back all ten dates and unchanged identities/assets/settings. A rerun skips already verified target dates; an uncertain write stops for fresh reconciliation, without blind retries.

Use a short coordinated maintenance interval for the publisher and health workflows so neither observes a mixed old/new calendar. Drain queued/running old-revision readers and writers; pausing cron alone is insufficient. Preserve their prior enabled states and restore them after uniform state is verified. Keep durable cutover/recovery evidence and explicitly report a failure if migration is interrupted; do not resume a publisher against mixed dates. Recheck that each target date is still future immediately before its edit. The one-time migration runs on GitHub with the existing encrypted Buffer secret. No key is copied locally or printed.

Refill reconciliation runs daily at **10:15 WITA** as a retry opportunity when the final post of a round is slow to confirm. It can create only the fixed Monday/Thursday slots and only after predecessor/capacity checks; this does not add daily publications. Keep failure-listener compatibility with the publisher's historical workflow identity. Repeated API polling remains bounded and within the documented shared Buffer quota under ordinary operation.

## Acceptance

Test the alternating Monday/Thursday calendar, old-calendar rejection, both cutoff boundaries, historic journal preservation, success evidence/deduplication, partial/conflicting observations, expiry, and safe migration/reruns. Review the complete branch independently. Run all tests, forty-source validation and both strict batch validators. Deploy via reviewed GitHub PR, execute dry-run and live migration, verify the exact ten new Buffer dates, ordinary health reconciliation, trusted completion listeners and actual Inbox delivery of a clearly labelled success-format test. Do not generate a false real-post or round-success event during testing.

Save durable live verification and the new editorial calendar in the repository. GitHub delays/outages, user notification preferences and provider-reported `sent` remain explicit limits.

## Official references

- [Buffer EditPostInput](https://developers.buffer.com/types/EditPostInput.html)
- [Buffer edit scheduling and preservation semantics](https://developers.buffer.com/guides/integrations/mcp.html#edit_post)
- [Buffer publication lifecycle](https://developers.buffer.com/guides/posts-and-scheduling.html#post-status-lifecycle)
- [Buffer API limits](https://developers.buffer.com/guides/api-limits.html)

## Review and approval

Prepared from the user's requested behaviour and the existing implementation. A fresh builder review passed; its asset-identity, workflow-draining, journal-retention and quota considerations are incorporated above. The first-date default and coordinated migration are implementation proposals, not additional user instructions. Pending user confirmation of this concrete design before implementation, as required by the invoked Superpowers brainstorming skill.

# PUM Monday/Thursday cutover and success Inbox verification

**Verified on 11 December 2026, Asia/Makassar.** The forty-post campaign now uses Mondays and Thursdays at **10:00 WITA**, beginning **14 December 2026**. All ten queued Buffer posts were verified. Nine were rescheduled in place, and post 01 kept its date. The thirty later posts remain ready in GitHub for three further complete rounds. GitHub Inbox success and failure automation is active without a running Mac or Codex session.

## Schedule and original content

| Round | Posts | First publication | Last publication |
| --- | --- | --- | --- |
| 1 | 01–10 | 14 December 2026 | 14 January 2027 |
| 2 | 11–20 | 18 January 2027 | 18 February 2027 |
| 3 | 21–30 | 22 February 2027 | 25 March 2027 |
| 4 | 31–40 | 29 March 2027 | 29 April 2027 |

Every slot is 10:00 WITA (02:00 UTC). [The complete editorial calendar](../../../campaigns/pum-instagram-2026/EDITORIAL-CALENDAR.csv) lists all forty entries. Compared with baseline `18f4dc2a6d70b6ad549e2dcfe86b43caf4a50f90`, all forty PNGs and forty caption files remain byte-identical and match their recorded SHA-256. The campaign changes only 39 `dueAt` values; post 01 retains its original date. All target fields, source hashes, post order and brand metadata are preserved. The original execution journal is archived byte-for-byte.

## Cloud deployment and queue evidence

[Implementation PR #10](https://github.com/awthedev-888/pum-content/pull/10) merged as `eaba571c697a9d14fed9b51df9e58996fd3372ec`. Both push and PR checks passed. Independent whole-branch review approved the fixes for binding preservation, premature sent statuses, contradictory success evidence, request deadlines and a shared validated revision/attempt across production jobs.

Publisher and health were recorded as active, disabled temporarily and drained of running/queued jobs before cutover. Both remained disabled during the migration and were restored after all ten dates and the committed bindings were verified.

| Check | Actual result |
| --- | --- |
| [Migration preview 48761601576](https://github.com/awthedev-888/pum-content/actions/runs/48761601576) | Ten original post/image matches; nine planned date edits; zero writes |
| [Live migration 48761721394](https://github.com/awthedev-888/pum-content/actions/runs/48761721394) | Nine confirmed edits, only existing ID/custom scheduling mode/due date submitted; complete final readback of ten preserved post IDs and exact target dates |
| Isolated binding writer | Ten Buffer post/asset identities and original image hashes committed as `1b4353d3c82d25694b64d2a8b3b2360b29b62e9a`; binding blob `5d6e1b14dc01d3a9eef85801482b945975cb23ff` |
| [Ordinary live health 48761938415](https://github.com/awthedev-888/pum-content/actions/runs/48761938415) | Complete schema-v2 report: 86 channel posts inspected, ten campaign matches, zero due/sent, no incidents or successes. Writer reported `reconciled`, all mutation counts zero |
| [Live refill/journal 48762032733](https://github.com/awthedev-888/pum-content/actions/runs/48762032733) | Ten exact queued matches, zero free slots, zero new posts, zero overdue; immutable binding writer correctly no-op; real run receipt committed as `fd6298e135a89f3dfc7272979f310cd3b788214d` |
| [Final publisher preview 48762290786](https://github.com/awthedev-888/pum-content/actions/runs/48762290786) | Ten exact queued matches, zero would schedule, zero overdue; journal skipped; all **205 Node tests passed**, forty-source validator and both batch validators passed |
| Trusted completion listeners | [Health 48762033735](https://github.com/awthedev-888/pum-content/actions/runs/48762033735) and [publisher 48762367607](https://github.com/awthedev-888/pum-content/actions/runs/48762367607) succeeded with notifier `status=reconciled`, not ignored |

The migration did not regenerate images, modify captions, replace media, delete posts or publish immediately. Original media were verified before the first date edit. Bounded progress records and final observed dates are preserved in the durable [cutover receipt](../../../campaigns/pum-instagram-2026/schedule-cutover-2026-12-11.json).

## Two real Inbox delivery tests

The authenticated recipient was verified as `awthedev-888`. Both manual tests used `dry_run=false`, `test_notification=true` and separate `post-success` / `round-success` kinds. Each Issue was created by `github-actions[bot]`, assigned to and mentioning `awthedev-888`, clearly titled **Uji** with simulation wording, and closed automatically.

| Format | Run and Issue | Actual recipient Inbox result |
| --- | --- | --- |
| Post publication | [Run 48762038303](https://github.com/awthedev-888/pum-content/actions/runs/48762038303), [Issue #11](https://github.com/awthedev-888/pum-content/issues/11) | Exact repository notification subject matched; `reason=mention`, `unread=true`, updated 18:17:09 WITA |
| Complete next round | [Run 48762116819](https://github.com/awthedev-888/pum-content/actions/runs/48762116819), [Issue #12](https://github.com/awthedev-888/pum-content/issues/12) | Exact repository notification subject matched; `reason=mention`, `unread=true`, updated 18:17:34 WITA |

The verification did not mark notifications read. These are transport/format simulations. No campaign post was due during verification, and no actual post or round-success event was invented. Controlled tests cover the real success triggers, strict evidence, deduplication, partial failures, lost write responses and retry boundaries. Future real post notices require Buffer's valid automatic-feed `sent` confirmation after the due time; rounds 2–4 require every predecessor due and sent plus all ten exact bound round entries.

## Active runtime and limits

All four workflows were read back as **active**: publisher `443992421`, health `446490262`, failure listener `446490265`, manual migration `449642846`. They use GitHub-hosted Ubuntu runners.

- **Publication:** Monday and Thursday 10:00 WITA, held and delivered by Buffer.
- **Refill:** daily 10:15 WITA; it may add only fixed Monday/Thursday entries after full predecessor/capacity verification. The extra days provide retries without daily publication.
- **Health and success checks:** daily 02:35, 08:35, 14:35, 20:35 WITA, plus Monday and Thursday 10:45 WITA. Post grace is thirty minutes. Notices are sent on the next successful observation; scheduling and Inbox propagation can be delayed.
- **Failure notices:** trusted production workflow completion, disconnected/paused/misconfigured Buffer state and failed/unconfirmed posts remain monitored. Persistent incidents and success events are deduplicated.
- **Finite end:** campaign API activity stops 30 April 2027 at 10:00 WITA. This does not prove successful delivery or clear unresolved incidents.

GitHub cannot self-report a total outage while its monitor is not running. Device push and email follow account preferences; this verification establishes actual GitHub Inbox receipt. Buffer's `sent` is provider-reported confirmation; direct Instagram verification or an unavailable actual publication timestamp is not claimed. No paid service, direct Meta credential or local recurring scheduler was introduced.

The publisher still prints a historical hard-coded “original draft brand status: pending” summary line. Current metadata and the [approved Canva-kit audit](2026-12-08-pum-brand-kit-audit.md) record verified status within the accepted available-kit scope. That legacy text is not a new brand verdict.

Operational guide: [ALERTS.md](../../../campaigns/pum-instagram-2026/ALERTS.md). Recovery guide: [SCHEDULE-CUTOVER.md](../../../campaigns/pum-instagram-2026/SCHEDULE-CUTOVER.md).

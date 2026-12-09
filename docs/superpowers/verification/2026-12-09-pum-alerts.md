# PUM cloud notification activation — 9 December 2026

Automatic alerts are active for **GitHub Inbox @awthedev-888**, using bot-created Issues assigned to and mentioning that account. A real delivery test was found in the recipient's repository Inbox as **unread**, reason **mention**. No email or device-push delivery is claimed.

## Deployment and live evidence

Implementation [PR #7](https://github.com/awthedev-888/pum-content/pull/7) merged as `52e39dc584dbaa65896098cfc5c627fa991840b3`. Push and PR CI passed; the push validation log reports **126 tests, 126 passed, zero failed**, all 40 source pairs valid, and both batch validators passed. Both strict local batch validations also passed without `--allow-drafts` before deployment. Independent code review found no remaining Critical or Important findings.

| Check | Observed evidence |
| --- | --- |
| Health preview | [Run 48237753814](https://github.com/awthedev-888/pum-content/actions/runs/48237753814), success; complete report, no incidents |
| Explicit notification delivery | [Run 48237856057](https://github.com/awthedev-888/pum-content/actions/runs/48237856057), success; `status=delivery-test` |
| Test Issue routing | [Issue #8](https://github.com/awthedev-888/pum-content/issues/8), clearly labelled test, author `github-actions[bot]`, assignee and mention `awthedev-888`, automatically closed |
| Actual Inbox receipt | Read-only repository notifications lookup matched exactly `https://api.github.com/repos/awthedev-888/pum-content/issues/8`, `reason=mention`, `unread=true`, updated at 13:41:54 WITA on 9 December 2026. No notification was marked read |
| Ordinary live health writer | [Run 48237973494](https://github.com/awthedev-888/pum-content/actions/runs/48237973494), success with both test and preview disabled; `status=reconciled`, created/reopened/closed all zero |
| Same-attempt artifact | Ordinary writer downloaded `pum-health-48237973494-1`; producing attempt `1` matched its run attempt. Complete report at 13:41:59 WITA: 84 posts inspected, 10 campaign matches, zero due, zero sent, no incidents |
| Trusted health completion listener | [Run 48238030278](https://github.com/awthedev-888/pum-content/actions/runs/48238030278), success; notifier reported `status=reconciled`, not ignored |
| Unchanged publisher, read-only check | [Run 48237893178](https://github.com/awthedev-888/pum-content/actions/runs/48237893178), success; 84 posts inspected, round 1/4, 10 exact queued/sent matches, zero free slots, zero would schedule, zero overdue. Journal writer skipped |
| Publisher completion listener | [Run 48237968090](https://github.com/awthedev-888/pum-content/actions/runs/48237968090), success; `status=reconciled` |

The three workflows were read back as **active**: `PUM Buffer Mondays` (443992421), `PUM Health Monitor` (446490262), and `PUM Failure Alerts` (446490265). Live acceptance checks used metadata reads and the explicitly authorised notification test; no Buffer posts were uploaded, edited, deleted, published or rescheduled.

## Schedule and campaign preservation

Baseline `0af3461b68f7085bdb6bf111a3f8981a2bef6ade` and deployed main have identical Git blob IDs and modes for **84 protected files**: the original publisher workflow, refill script, journal script, campaign manifest, 40 PNG images and 40 captions. Every image/caption SHA-256 also matches its campaign record.

Publication remains **one post every Monday at 10.00 WITA**, with four rounds of ten:

| Round | Publication dates |
| --- | --- |
| 1 | 14 December 2026–15 February 2027 |
| 2 | 22 February–26 April 2027 |
| 3 | 3 May–5 July 2027 |
| 4 | 12 July–13 September 2027 |

The existing refill still runs Monday at **10.15 WITA**, waiting for all ten predecessor posts to be sent and ten free slots before adding the next round. The 30 future posts remain ready in GitHub. The health monitor does not change this behaviour.

The unchanged publisher prints a historical, hard-coded “brand status: pending” summary line. Current campaign/batch metadata and the [approved brand audit](2026-12-08-pum-brand-kit-audit.md) already record verified status within the user-approved available Canva Kit scope. This legacy log line is not a new brand verdict; no artwork or brand decision was changed by the notification task.

## Notification timing and limits

- Workflow failures are assessed after trusted production runs finish. Persistent incidents are deduplicated; complete fresh evidence can resolve them, while partial/stale observations cannot clear them.
- Buffer metadata is checked daily at **02.35, 08.35, 14.35 and 20.35 WITA**. An additional check runs **Monday 10.45 WITA**, after the 10.00 publication and 30-minute grace.
- Explicit Buffer post errors alert immediately when observed. A due post without a valid automatic-feed `sent` match after the grace period alerts as unconfirmed. Intentionally absent future rounds are not failures.
- Connectivity, locked/paused channels and configuration changes are distinguished from API/auth/rate-limit or incomplete monitoring failures. Checks are limited to six authenticated Buffer queries each.
- The cloud workflows require no Mac/Codex to remain running. GitHub scheduling may be delayed, and a total GitHub outage cannot be reported by a monitor running on GitHub itself. Account preferences control Inbox/email/device presentation.
- API activity ends **14 September 2027 at 10.00 WITA**. Minimal scheduled runner startup can still occur. Ending monitoring does not establish successful publication or resolve an unverified incident.
- Negative failure cases, retries, duplicate delivery, incomplete observations and expiry were tested with controlled fixtures. Production failures/disconnections were not deliberately induced. Live tests verified healthy reads, ordinary reconciliation, trusted completion events and real Inbox transport.

Operational guide: [ALERTS.md](../../../campaigns/pum-instagram-2026/ALERTS.md). Machine-readable acceptance evidence: [2026-12-09-alert-verification.json](../../../campaigns/pum-instagram-2026/2026-12-09-alert-verification.json).

# PUM cloud failure alerts

## Intent and authority

The user requests automatic alerts for failed GitHub Actions, a disconnected Buffer channel, and PUM posts that fail to publish, while preserving Monday10:00WITA publication and requiring no running Mac/Codex. The user explicitly selected **GitHub Inbox account awthedev-888** as the destination. Creating owner-assigned alert Issues and a clearly marked delivery test implements that requested destination. No email, paid service, new persistent credential or direct Meta integration is introduced.

## Approach

Use a separate metadata-only Buffer health workflow and a completed-production-workflow listener. Both run on GitHub-hosted Ubuntu. Alerts are Issues in `awthedev-888/pum-content`, assigned to and mentioning `awthedev-888`. Native Actions mail alone cannot detect a post remaining scheduled after its deadline; a local Codex automation would conflict with the no-Mac requirement. These are implementation choices supporting the user's requested GitHub destination, not claims that the user chose their technical details.

The existing publisher, its cron, campaign,40PNG/caption pairs and four-round gates remain byte-for-byte unchanged.

## Checks and cadence

- Health checks at00:35,06:35,12:35,18:35UTC daily (08:35,14:35,20:35,02:35WITA), plus Monday02:45UTC /10:45WITA.
- A post is late/unconfirmed once its fixed `dueAt` plus **30minutes** has elapsed without an exact, valid automatic-feed `sent` match. An explicit Buffer `error` is reported as failure. Future intentionally absent posts are normal.
- Explicit `isDisconnected:true` is a confirmed disconnect. Locked/paused/wrong-channel/permission/timezone/account-type problems are separately classified. Transport, authentication, rate-limit, malformed or incomplete reads mean monitoring unavailable, never a confirmed disconnect or healthy result.
- Inspect all pagination pages within a **six authenticated-request** per-check budget; stop safely when exhausted. No upload/create/delete, image download, or Instagram call occurs. Expected current usage is around3–4queries per check, comfortably below the documented1000requests/30days for one Free channel absent substantial other API usage. Limits are shared with other clients; exhaustion is reported rather than retried blindly.
- A `workflow_run` listener handles only completed **PUM Buffer Mondays** or **PUM Health Monitor** production executions from `main`, the fixed repository and `schedule`/`workflow_dispatch` events. Failed/time-out/action-required conclusions alert; a later successful execution can close the matching workflow incident. PR/push runs and the alert listener itself are excluded.
- Scripted Buffer/Issue requests stop at the existing campaign close, **2027-09-14T02:00:00.000Z**. A local, no-checkout clock step skips checkout/setup/artifact/notification steps for runs starting after closure; minimal hosted job startup still occurs. Requests already in flight cannot be recalled. Expiry never closes unresolved incidents or implies publication success.

## Delivery and isolation

Only the health-read job receives `BUFFER_API_KEY`, with contents-read access. Only the separate issue-writer jobs have `issues:write`, and receive no Buffer key. Health reports cross jobs through an artifact from the same trusted run. Its name includes the producing run and attempt; health-job outputs supply both that exact name and the producing attempt to the notifier. The entire health workflow is serialized, including the reader. A live health writer rejects any successful report from a prior attempt, so a writer-only rerun cannot replay an older observation after a newer run. Re-run-all or a fresh dispatch obtains a new reading; immutable artifacts do not collide. Upstream workflow artifacts/code are never executed. Manual health dispatch defaults to a health-incident dry run; a real execution failure still belongs to the separate failure listener. An explicit live manual delivery test creates an unmistakably labelled test Issue, verifies owner assignment, then closes it.

Deduplicate by a versioned body marker and a stable incident key. Only bot-created matching Issues are modified. Persistent health incidents create no repeated comments while open. A new failed workflow run gets one new failure comment, not one per poll/rerun. Recovery closes only the relevant confirmed-health/workflow scope; incomplete monitoring never resolves existing incidents. Already verified channel incidents survive a later incomplete post read alongside monitoring-unavailable. Uncertain writes are not retried within a run. A shared writer concurrency group with documented `queue:max` and no cancellation serializes up to100pending writers instead of replacing the previous pending event.

## Shared report contract

`scripts/pum-alert-contract.mjs` exports `ALERT_REPOSITORY`, `ALERT_OWNER`, `INCIDENT_CODES`, `makeHealthReport`, `validateHealthReport`, and `healthIncident`.

Health JSON contains exactly `schemaVersion:1`, `campaignId:'pum-instagram-2026'`, `checkedAt` (canonical ISO timestamp), `windowClosed` (boolean), `complete` (boolean), `incidents` (array), and `metrics` (object with non-negative integer `inspectedPosts`, `matchedPosts`, `duePosts`, `sentPosts`). An incident contains only `key`, `code`, optional `postId` and optional `dueAt`. No remote error text, caption, secret, URL or media bytes are serialized.

Allowed health codes: `buffer_disconnected`, `buffer_locked`, `queue_paused`, `channel_configuration`, `channel_missing`, `post_failed`, `post_unconfirmed`, `post_conflict`, `post_configuration`, `monitor_unavailable`. Post codes require a canonical two-digit campaign postId and its exact dueAt. Their key is `code:postId`; channel/monitor keys are exactly their code. Duplicates, unknown fields/codes, bad timestamps, foreign campaign data, more than100incidents or inconsistent metrics are rejected. `windowClosed:true` requires `complete:false` and no incidents. Factories normalize through the same validator and return bounded data.

The optional campaign argument may be unavailable when source validation fails. Non-post monitoring-unavailable/closed reports must still be constructible so a broken campaign does not disable its own alert. The canonical40ID/date pairs can be derived independently from `CAMPAIGN_WINDOW.firstDueAt` plus weekly offsets, with IDs01–40; a provided campaign must agree with that table. Metrics require `matchedPosts <= min(inspectedPosts,40)`, `duePosts <=40`, and `sentPosts <= min(matchedPosts,duePosts)`. A missing overdue post can make duePosts greater than matchedPosts; this is valid. All integer metrics are bounded at1000000. The checkedAt timestamp need not be within the campaign publication dates, because preflight checks start immediately.

Completeness must be honest: `monitor_unavailable` requires `complete:false`; an incomplete, non-closed report requires at least one incident. `windowClosed:true` is valid only when checkedAt is at/after the campaign close. A notifier also checks current time and report freshness before allowing recovery; an old/implausibly future report is monitoring unavailable, not evidence to close an incident.

## Limits to state candidly

GitHub notifications/email follow account delivery preferences; Issue creation and owner assignment are verifiable, not a guarantee that a device displays a push. Scheduled checks can be delayed or dropped. Same-provider monitoring cannot report its own total GitHub Actions outage/stoppage while it cannot run. The existing weekly execution journal mitigates public-repository inactivity disabling. Buffer `sent` on an automatic post is Buffer's reported delivery; no unavailable exact publication timestamp is invented.

## Primary references checked 8 December 2026

- https://developers.buffer.com/guides/api-limits.html
- https://developers.buffer.com/guides/posts-and-scheduling.html
- https://developers.buffer.com/reference.md
- https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run
- https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#permissions
- https://docs.github.com/en/rest/issues/issues#create-an-issue
- https://docs.github.com/en/subscriptions-and-notifications/get-started/configuring-notifications
- https://docs.github.com/en/actions/concepts/security/github_token
- https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency

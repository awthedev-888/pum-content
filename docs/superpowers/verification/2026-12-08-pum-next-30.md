# PUM four-round campaign verification — 8 December 2026

## Production evidence

Thirty additional original images, IDs 11–40, are complete in `batches/2026-12-07-pum-instagram-30/`. Thirty separate native GPT Image calls produced thirty distinct 1122 × 1402 originals and artifact IDs. Final files are thirty separate 1080 × 1350 PNGs with exact Indonesian headlines and authentic original PUM logo composition. All thirty were individually inspected at full and phone size, with SHA-256-bound QA. Full native originals and phone previews remain locally in `work/`; curated repository/ZIP delivery contains exactly thirty final PNGs and no redistributed fonts.

All thirty complete Bahasa Indonesia captions, individual source notes, Golden Circle metadata, topic distinctions and editorial recommendations passed editorial and independent review. Captions are 886–1000 characters, with no invented statistics, clients, PUM outcomes, fees or future programme claims. Current official/institutional research records twenty-one source URLs. The logged-out Instagram audit covers visible grid/link metadata only; full historical captions were not available. Post 36's official ASEAN indexed-excerpt limitation is disclosed.

Current Canva kit identity was rechecked. Original logo and social-export palette are verified; current heading-font approval and complete guidelines remain unavailable. **Brand status remains pending** and full brand compliance is not claimed. The user explicitly requested publication of these additional posts.

## Immutable campaign and schedule

All forty real image/caption pairs and hashes validated. The first ten campaign objects remain exactly equal to the deployed original campaign; no original PNG, caption or date changed.

| Round | IDs | Monday publication dates at 10:00 WITA |
| --- | --- | --- |
| 1 | 01–10 | 14 December 2026–15 February 2027 |
| 2 | 11–20 | 22 February–26 April 2027 |
| 3 | 21–30 | 3 May–5 July 2027 |
| 4 | 31–40 | 12 July–13 September 2027 |

Each new group requires all predecessor entries to be provably `sent` with exact captions, dates, automatic-feed metadata and original image identity, plus capacity for the entire next ten. Partial current-round writes reconcile before recovery. Deleted/missing/error predecessors cannot silently advance the campaign. Missed dates are never shifted or posted late.

GitHub reconciles Mondays at 10:15 WITA; Buffer publishes queued custom dates at 10:00. An isolated job commits actual execution outcomes, including failed checks, to a bounded weekly journal on `main`. Only that job has contents-write permission, and it receives no Buffer key. PR/push/manual-dry runs cannot write the journal. This addresses GitHub's documented public-repository inactivity limit using meaningful execution records. Both scripts stop API access after 14 September 2027 02:00 UTC and do not infer successful publication from expiry.

## Tests and independent review

- Root reran all **42 Node tests** and both syntax checks successfully.
- Real **40-source validation** and batch validators with expected 10 and 30 passed. `--allow-drafts` preserves the disclosed brand-pending status; it does not certify branding.
- Independent review passed **484** round/partial/capacity combinations and **24** journal event/branch/dry-run combinations, including failed/cancelled/skipped outcomes and sanitized HTTP failures.
- Source tampering, altered fortieth caption, wrong media, Stories, pagination, duplicate/conflicting entries, deadline crossings, uncertain writes, journal SHA conflicts and expiry were covered.
- No Buffer or GitHub credential value was printed or saved in repository/artifact files. No paid API service or direct Meta credentials were used.

## Deployment and authenticated checks

[PR #3](https://github.com/awthedev-888/pum-content/pull/3) merged into `main` as `93c99e3bdc8d1e70872a95fc982f02c413dfdbd9`. Both [push CI](https://github.com/awthedev-888/pum-content/actions/runs/47952113307) and [PR CI](https://github.com/awthedev-888/pum-content/actions/runs/47952155965) passed. The PUM Buffer Mondays workflow is active.

| Check | Verified outcome | Evidence |
| --- | --- | --- |
| Authenticated dry run | 83 Buffer posts inspected; round 1 of 4; 0 free slots; 10 exact originals matched; 0 additions; 0 overdue | [Run 47952300801](https://github.com/awthedev-888/pum-content/actions/runs/47952300801) |
| Live gate/journal check | Same exact 10 matches; 0 uploads/posts created while round 1 waits; all jobs successful | [Run 47952645062](https://github.com/awthedev-888/pum-content/actions/runs/47952645062) |
| Durable execution record | Actual successful validation/refill outcomes committed at 8 December 2026 08:20 WITA | [workflow-runs.json](https://github.com/awthedev-888/pum-content/blob/main/campaigns/pum-instagram-2026/workflow-runs.json) |

The ten original posts remain queued in Buffer. The thirty new posts are stored in the GitHub campaign and deliberately wait for later rounds; they are not claimed already queued in Buffer or published.

## Remaining credential step

The current encrypted `BUFFER_API_KEY` works, but its Buffer key expires **7 March 2027**. Rounds 3 and 4 require longer-lived access. A new key form is prepared for **8 December 2027**, with only `account:read`, `posts:read`, `posts:write`, `assets:read`, `assets:write`; it has **not** been generated and the GitHub secret has **not** been replaced. Browser security requires action-time approval because access duration increases. Long-term activation remains pending that approval and a final authenticated verification using the new key.

## References

- [GitHub workflow inactivity](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows)
- [Current GitHub REST API versions](https://docs.github.com/en/rest/about-the-rest-api/api-versions)
- Batch `research-sources.md`, `qa-report.md`, `visual-qa.json`, `generation-records.json` and `composition-report.json` hold the content/source/visual evidence.

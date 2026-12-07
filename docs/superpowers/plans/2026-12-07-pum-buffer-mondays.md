# PUM Monday Buffer publishing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Schedule the existing10PUM image+caption posts through Buffer everyMonday10:00WITA without a local runtime.
**Architecture:** A finite campaign backed by original batch files and explicit UTC dates, reconciled idempotently into Buffer by a GitHub-hosted refiller. Buffer publishes at the exact requested time; GitHub refills at10:15WITA.
**Tech Stack:** Node22 builtin fetch/fs/crypto/test, Buffer GraphQL API, GitHubActions; Python content validator.
**Spec:** docs/superpowers/specs/2026-12-07-pum-buffer-mondays-design.md

## Global Constraints
- Repo awthedev-888/pum-content; Instagram handle pum_indonesia; timezone Asia/Makassar.
- Exactly10 existing1080x1350 PNGs and matching captions, Mondays14December2026–15February2027 at02:00UTC.
- No custom MetaAPI, unofficial Instagram login, paid services, new image generation or unrelated content changes.
- Preserve brand-pending provenance and explicit user publishing authorisation.
- Store BUFFER_API_KEY only as an encrypted repository Actions secret; no credential disclosure.

## Review Focus
- Existing content at a targetMonday/time must not be overwritten or duplicated.
- A request accepted by Buffer followed by a timeout must be reconciled, never blindly retried.
- Expired/revoked credentials, paused/disconnected channels and notification-only publishing must fail clearly.
- Full or paginated queues must not yield incomplete duplicate/capacity checks.
- Modified source PNG/caption or wrong target channel must stop before writes.

### Task1: Campaign and idempotent Buffer refiller
Files: campaigns/pum-instagram-2026/campaign.json; scripts/refill-pum-buffer.mjs; tests/refill-pum-buffer.test.mjs; .github/workflows/pum-buffer-mondays.yml; campaigns/pum-instagram-2026/README.md.
- [ ] Write focused failing tests for the spec's behaviours; observe expected failure.
- [ ] Build campaign loading/validation and current Buffer client; use documented asset upload.
- [ ] Add exact scheduled workflow, manual dry-run defaulttrue, concurrency and dependency-freeNode tests.
- [ ] Run targeted suite and source validation; review code.

### Task2: Integrate and activate
Files: curated existing batch deliverables; docs; workflow verification report.
- [ ] Check existing Python script-style tests without external sends.
- [ ] Independent review of publishing/auth/duplicate failure paths; resolve findings.
- [ ] Commit only reviewed files, push branch, create draftPR and verify GitHub checks.
- [ ] Verify Buffer channel via Chrome; obtain any required credential approval at the concrete final step.
- [ ] Store approved credential securely, run GitHub dry-run, merge/deploy and run live schedule setup.
- [ ] Verify ten Buffer dates/captions/media and a no-duplicate repeat dry-run; report URLs and any actual blocker.

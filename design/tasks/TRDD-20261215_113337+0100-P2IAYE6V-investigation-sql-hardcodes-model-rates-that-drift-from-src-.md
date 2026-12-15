---
trdd-id: P2IAYE6V
title: Investigation SQL hardcodes model rates that drift from src/shared/pricing.ts
column: todo
status: tasked
created: 2026-12-15T11:33:37+0100
updated: 2026-12-15T11:33:37+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: bugfix
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-15T11:33:37+0100
---

# Investigation SQL hardcodes model rates that drift from src/shared/pricing.ts

Found 2026-12-15. The burn-investigation SQL priced claude-opus-5-5 at the opus-5 rates (5, 0.5, 6.25, 10, 25 USD per MTok) while src/shared/pricing.ts lines 208-214 carry 4, 0.20, 5, 8, 20 for claude-opus-5-5 (read from the live pricing page 2026-09-24). Opus 5.5 dollar figures reported earlier in the session were therefore overstated by an amount still being measured (rerun: reports_dev/burn-investigation/20261215_opus55-rate-correction.md). Also: claude-fable-5-2 has no exact key and falls back to claude-fable-5 (cache read 1.00) by prefix, while fable-5-1 reads 0.25 - verify which is right for 5-2. Fix: shortcut verbs price in TypeScript with calcTokenCostUsd (card F1M77C5O); add a test that every model id seen in transcripts has an exact or intended prefix key; print an unpriced and a prefix-matched count. Acceptance: no SQL in the CLI carries a rate constant.

## Approval log

- 2026-12-15T11:33:37+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

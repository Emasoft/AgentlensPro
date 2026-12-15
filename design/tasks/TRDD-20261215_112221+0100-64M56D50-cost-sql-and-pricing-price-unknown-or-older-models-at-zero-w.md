---
trdd-id: 64M56D50
title: Cost SQL and pricing price unknown or older models at zero without saying so
column: todo
status: tasked
created: 2026-12-15T11:22:21+0100
updated: 2026-12-15T11:22:21+0100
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
approval-datetime: 2026-12-15T11:22:21+0100
---

# Cost SQL and pricing price unknown or older models at zero without saying so

Found 2026-12-15 from the catalog review. The investigation SQL prices only haiku-5, sonnet-5, fable, mythos and opus; haiku-4.x and sonnet-4.x are priced 0 yet counted; every opus id gets opus-5 rates; lookupRates null makes calcTokenCostUsd return 0 silently; date filters compare MM-DD strings (break at year rollover). UNVERIFIED lead: a Haiku over-100k-prompt tier is absent from the SQL, not yet checked against src/shared/pricing.ts (which applies a 200k surcharge step). Acceptance: the shortcut verbs print an unpriced-call count and use calcTokenCostUsd as the single price source.

## Approval log

- 2026-12-15T11:22:21+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

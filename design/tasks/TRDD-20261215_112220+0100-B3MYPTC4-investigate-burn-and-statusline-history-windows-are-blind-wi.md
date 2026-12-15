---
trdd-id: B3MYPTC4
title: investigate_burn and statusline-history windows are BLIND with an empty OTEL spool
column: todo
status: tasked
created: 2026-12-15T11:22:20+0100
updated: 2026-12-15T11:22:20+0100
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
approval-datetime: 2026-12-15T11:22:20+0100
---

# investigate_burn and statusline-history windows are BLIND with an empty OTEL spool

Found 2026-12-15. With the collector disabled the OTEL spool is empty: investigate_burn returns nothing and statusline-history windows has no samples, so the main burn tools could not answer the owner question and a hand-written DuckDB query was needed. Acceptance: investigate_burn falls back to the transcripts on disk and says which source it used.

## Approval log

- 2026-12-15T11:22:20+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

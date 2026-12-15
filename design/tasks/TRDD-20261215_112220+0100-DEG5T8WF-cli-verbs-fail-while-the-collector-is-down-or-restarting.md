---
trdd-id: DEG5T8WF
title: CLI verbs fail while the collector is down or restarting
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

# CLI verbs fail while the collector is down or restarting

Found 2026-12-15. run_transcript_sql and other server-backed verbs fail when the collector (port 4316) restarts about every 10 minutes (pids 36909 then 81277); GitHub issues 56 and 25. Owner rule: the CLI must keep working with less information (memory L5TUFALF). Acceptance: transcript-backed verbs run from disk with no server (card F1M77C5O).

## Approval log

- 2026-12-15T11:22:20+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

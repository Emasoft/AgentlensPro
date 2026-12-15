---
trdd-id: 2H1ZL4O0
title: Server crash-loops (rss guard cap) and fan-out advisory naming a missing command
column: todo
status: tasked
created: 2026-12-15T16:33:08+0100
updated: 2026-12-15T16:33:08+0100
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
approval-datetime: 2026-12-15T16:33:08+0100
---

# Server crash-loops (rss guard cap) and fan-out advisory naming a missing command

GitHub issue 25. Triage 2026-12-15 (reports_dev/issue-triage2): advisory text fixed on main (src/agentGate.ts 607-644); crash loop still open, rss_guard.rs default cap 2048 MB unchanged, cause not established. Verify-investigate-fix: find the memory growth source or decide the cap with the owner; reproduce before changing the cap.

## Approval log

- 2026-12-15T16:33:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

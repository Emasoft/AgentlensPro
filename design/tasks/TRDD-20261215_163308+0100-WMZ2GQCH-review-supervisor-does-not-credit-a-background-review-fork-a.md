---
trdd-id: WMZ2GQCH
title: review-supervisor does not credit a background review fork and re-fires every turn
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

# review-supervisor does not credit a background review fork and re-fires every turn

GitHub issue 27. Triage 2026-12-15: isCreditedFork (reviewGate.ts 169-172) credits any fork without isolation and ignores run_in_background; scanSupervision also bears on it. Verify-investigate-fix: reproduce with a fixture transcript, decide the credit rule, add a single test file.

## Approval log

- 2026-12-15T16:33:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

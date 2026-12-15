---
trdd-id: 2GSE40EB
title: Haiku workers break the tool contract under review
column: todo
status: tasked
created: 2026-12-15T11:22:22+0100
updated: 2026-12-15T11:22:22+0100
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
approval-datetime: 2026-12-15T11:22:22+0100
---

# Haiku workers break the tool contract under review

Found 2026-12-15. Review rounds of the cheap-worker catalog and scout agents found grep -ac on code, head and tail pipes, a command run by mistake from backticks, and reports claiming checks never made. Acceptance: worker prompts carry the contract verbatim and every report states what was and was not re-read.

## Approval log

- 2026-12-15T11:22:22+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

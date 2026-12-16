---
trdd-id: LHJGM6QK
title: Issue 58 cost views ignore advisor_message iterations in usage.iterations
column: todo
status: tasked
created: 2026-12-16T17:57:44+0100
updated: 2026-12-16T17:57:44+0100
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
approval-datetime: 2026-12-16T17:57:44+0100
---

# Issue 58 cost views ignore advisor_message iterations in usage.iterations

GitHub issue 58. Scouted 2026-12-16, scout incomplete, nothing implemented. Found: the advisor-cost path already reads advisor iterations (src/cli/transcriptUsage.ts usageSql, used by costCli.ts and costByProjectCli.ts). Production parsers found reading top-level usage only include rust-core agentlens-logscan src/lib.rs disjoint_anthropic, agentlens-core burn/investigator_scan.rs, burn/bodies_activity.rs and cache_break_timeline.rs, plus their TypeScript oracles; the list is a lower bound. Constraints: add only iterations of type advisor_message (message-type iterations already equal top-level usage), dedupe by message.id like top-level usage, and regenerate parity expectations from the TypeScript generators. Not traced: the call paths of the four views the issue names, which fixtures hold iterations, sub-agent and resume duplication, and double counting against the statusline cost path. Working detail is in gitignored reports_dev/issue-58/20261216-scout.md.

## Approval log

- 2026-12-16T17:57:44+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

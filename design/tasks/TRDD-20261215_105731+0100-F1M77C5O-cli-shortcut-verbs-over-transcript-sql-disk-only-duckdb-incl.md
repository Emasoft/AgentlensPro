---
trdd-id: F1M77C5O
title: CLI shortcut verbs over transcript SQL (disk-only DuckDB) incl advisor iterations
column: todo
status: tasked
created: 2026-12-15T10:57:31+0100
updated: 2026-12-15T15:21:11+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-15T10:57:31+0100
---

# CLI shortcut verbs over transcript SQL (disk-only DuckDB) incl advisor iterations

Owner order 2026-12-15 (verbatim): add the missing commands to the agentlenspro cli so the sql is never written explicitly; create as many shortcut commands as possible; the cli is a thin wrapper around duckdb queries. Sources: reports_dev/cli-sql-shortcuts/20261215_query-catalog.md (+ addendum-advisor, scout), SQL in reports_dev/burn-investigation/. Verbs: cost-by-day, cost-by-account, cost-by-model, heartbeat-cost, advisor-cost, advisor-calls, usage-check, usage-shape, rate-limit-errors, top-subagents, who-spawned, top-sessions. Rule: every cost verb adds advisor iterations (usage.iterations type advisor_message) as advisor_usd; print unpriced-row and skipped-line counts; ISO dates; windows from a file; disk-only, no collector.

## Approval log

- 2026-12-15T10:57:31+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Progress notes

2026-12-15 OWNER METHOD (verbatim): 'a query determines the percentage of the total week expenditure for each project. (table of all projects+pie chart in html) - another query pick each of those projects percentages, and does a breakdown of all bash-commands/tools-calls/read/writes/subagent-output and makes a table with all the commands aggregated by type and sorted from the biggest spender to the cheaper. - a third query goes among each type of command type and shows the table with the individual commands (the precise steps in the precise turn in the precise session, all referenced and verifiable on the jsonl transcripts corresponding entries/blocks) sorted from the most expensive command to the less expensive. a path to the output of the command/tool/file/subagent must be provided so it will be possible to read the exact output that consumed so much tokens. 3 queries, 3 shortcut commands in the agentlenspro cli. this is the method.' Design: 3 verbs = (1) cost-by-project (week window per account, table of all projects with percent + HTML pie), (2) project-breakdown (per project, by command type), (3) top-calls (per type: every call with session file, jsonl line, turn, cost, output path). Base: one record per message (GROUP BY message key, tools flattened), see reports_dev/burn-investigation/xcheck/ and the verified report. Cross-check each verb against costCli totals.

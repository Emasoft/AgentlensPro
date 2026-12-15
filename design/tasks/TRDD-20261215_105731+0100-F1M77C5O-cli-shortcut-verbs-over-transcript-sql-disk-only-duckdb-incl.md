---
trdd-id: F1M77C5O
title: CLI shortcut verbs over transcript SQL (disk-only DuckDB) incl advisor iterations
column: todo
status: tasked
created: 2026-12-15T10:57:31+0100
updated: 2026-12-15T10:57:31+0100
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

---
trdd-id: C5SIBAKX
title: Issue 56 remaining CLI verbs that need the collector
column: todo
status: tasked
created: 2026-12-16T17:56:24+0100
updated: 2026-12-17T14:23:45+0100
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
approval-datetime: 2026-12-16T17:56:24+0100
---

# Issue 56 remaining CLI verbs that need the collector

GitHub issue 56. run_transcript_sql is fixed in source by 5c8c1dfa, unreleased. From code reading on 2026-12-16, none run with the collector down: still going through the collector are get_account_status without --all, get_account_burners, list, call, batch and any other tool name, help for a tool name, cache-expired, heartbeat-cost, and at least parts of watch and budget. A tool name followed by --help appears to exit 0 with global usage and hide the outage (inferred). store repair-parked is gated on several conditions. Other verbs were not traced. Working detail is in gitignored reports_dev/issue-56/20261216-scout.md.

## Approval log

- 2026-12-16T17:56:24+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Scout 2026-12-17

- Source: gitignored reports_dev/issue-56/20261217-scout.md (read whole by main agent; scout stopped during review rounds). Verified by main agent: commit 5c8c1dfa (run_transcript_sql answers from disk with the collector down) is NOT an ancestor of tag v2.37.2, so the installed 2.37.2 lacks it; the fix ships with the next release. From the scout, code reading, not run: get_account_burners, help for non-management tools, watch (pastBaseline still MCP), budget, heartbeat-cost and cache-expired still need the collector; get_account_burners reads account segments from disk but its event source (accountBurners.ts:385) is unread, so disk-only feasibility is open. Tests exist for the run_transcript_sql disk path (transcriptSql.test.ts:130-164).

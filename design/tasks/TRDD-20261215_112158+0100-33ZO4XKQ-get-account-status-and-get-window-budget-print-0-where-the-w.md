---
trdd-id: 33ZO4XKQ
title: get_account_status and get_window_budget print 0 where the window is unreadable
column: todo
status: tasked
created: 2026-12-15T11:21:58+0100
updated: 2026-12-15T11:21:58+0100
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
approval-datetime: 2026-12-15T11:21:58+0100
---

# get_account_status and get_window_budget print 0 where the window is unreadable

Found 2026-12-15. Plain get_account_status and get_window_budget show 0 or n/a while get_account_status --all reads real 7d values. A blind value must print BLIND, never 0. Related GitHub issue 57.

## Approval log

- 2026-12-15T11:21:58+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

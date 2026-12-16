---
trdd-id: H47U7SGE
title: Issue 57 get_window_budget and get_account_status report BLIND when nothing was captured in the window
column: todo
status: tasked
created: 2026-12-16T17:56:24+0100
updated: 2026-12-16T17:56:24+0100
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

# Issue 57 get_window_budget and get_account_status report BLIND when nothing was captured in the window

GitHub issue 57. Scouted 2026-12-16, nothing implemented, live cause not verified. Proposed rule: a window is BLIND when no span, card or api_request timestamp falls inside it; then null its measured fields and add the blind note; otherwise zeros are real. Sites: rust-core agentlens-core src/mcp_tools.rs get_window_budget and get_account_status, inputs passed from ui.rs, tests in tests/mcptools_parity.rs (the parity helper without_blind must change too). Open decisions, with the proposed answer: (1) idle machine with no in-window session reads BLIND instead of 0 (proposed BLIND; cost: a true idle zero is lost); (2) capture that started inside the 7d window leaves part of it unmeasured (proposed unflagged for now); (3) account row absent while other capture exists (proposed 0 with no BLIND); (4) events with no account id (proposed note only, never shown as the live account). Working detail is in gitignored reports_dev/issue-57/20261216-scout.md.

## Approval log

- 2026-12-16T17:56:24+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

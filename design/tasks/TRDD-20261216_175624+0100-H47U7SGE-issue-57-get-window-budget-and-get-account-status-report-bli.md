---
trdd-id: H47U7SGE
title: Issue 57 get_window_budget and get_account_status report BLIND when nothing was captured in the window
column: todo
status: tasked
created: 2026-12-16T17:56:24+0100
updated: 2026-12-17T14:08:51+0100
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

## Scout 2026-12-17

- Source: gitignored reports_dev/issue-57/20261217-scout.md (scout stopped during review rounds, unreviewed; claims below are its code reading, nothing was run). The no-row BLIND is already committed: 67c5ad0a and 009dd734 (2026-12-16), after the issue was filed (2026-12-15), and neither is in tag v2.37.2. BLIND text at mcp_tools.rs:709, gates at :481-483 and :695.
- Candidate gap, not reproduced: an account row whose 7d event count is 0 (monitor.rs:653-681 builds rows from events of any age) prints zeros with no BLIND. Smallest change: mcp_tools.rs:481-483 and :695 treat events == 0 as blind; red-first tests beside mcptools_parity.rs:252-271 (zero-event row expects blind, row with events expects none).
- Fact for the live symptom: the running alcore has --no-collection, added because the file DISABLED in the data directory exists (text: all background ingestion OFF, armed 2026-10-27, read directly). Under it OTLP telemetry and raw bodies are not stored, so zero consumption is expected there. Whether transcript ingestion is also off is NOT resolved. Open for the owner: is DISABLED armed on purpose?
- Implemented 2026-12-17 by a haiku worker, committed by the auto-committer as d45cb82c (tests) and 9fbd1731 (gates at mcp_tools.rs:481 and :695): zero 7d events on the account row now gives BLIND. mcptools_parity: 17 passed, red-first confirmed. Not covered: multi-row all() case, zero-event row with capacityConfigured true (BLIND suffix next to a calibrated 0 percent), other test targets (ui.rs tests) until CI. Semantics open: a truly idle account is now labelled BLIND; this closes a hypothetical case only, issue 57 stays open until the live cause (stale build or DISABLED) is settled.

## Merge note 2026-12-17

- On main via PR 62. Revert path: 9fbd1731 (gates) and d45cb82c (tests). Idle-account semantics provisional: a truly idle account is labelled BLIND. 245 ubs warnings on the two files were not read (0 critical).

## Owner decision 2026-12-17

- Owner (verbatim, answering the open questions about PR 62 and the open issues): "decide by yourself. but careful. verify every assumption first. and fix all the issues open on the github repo." Reading: the main agent decides keep or revert on its own, verifies each assumption before acting, and fixes every open issue. Standing limit unchanged: no restart or change of the live collector or the data directory without an explicit order.

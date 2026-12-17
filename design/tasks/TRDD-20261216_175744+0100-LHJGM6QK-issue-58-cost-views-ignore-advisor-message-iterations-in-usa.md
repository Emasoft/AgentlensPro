---
trdd-id: LHJGM6QK
title: Issue 58 cost views ignore advisor_message iterations in usage.iterations
column: todo
status: tasked
created: 2026-12-16T17:57:44+0100
updated: 2026-12-17T13:06:37+0100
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

## Scout 2026-12-17

- Complete trace in gitignored reports_dev/issue-58/20261217-scout2.md (read by main agent). Only src/cli/transcriptUsage.ts usageSql reads usage.iterations (advisor_message, own model, deduped by the calls CTE); no Rust production code reads it; no committed fixture holds an advisor_message.
- Four named views: investigate_burn reads captured raw response bodies (burn/investigator_scan.rs, store api_call), get_cost_rollup and get_agent_tokens read card totals priced at ONE card model (mcp_tools.rs session_cost), get_cost_by_cause reads OTEL api_request spans. Card chain: logscan lib.rs on_entry usage, then log_reader, LOG_INGEST_VERSION 7 in Rust and TS must be bumped together.
- Blocking unknowns before any code: (1) do real captured response bodies carry usage.iterations advisor_message (only sample has type message); (2) does statusline cost.total_cost_usd already include advisor cost (burn/monitor.rs card_cost_usd prefers it, adding advisor cost there could double count); (3) does toolUseResult.usage carry iterations. Design question: advisor tokens need a separate field or column, not a fold into card tokens (different model rate). Fix needs red tests first and parity regeneration (gen-*-expected.mjs after pnpm run compile-tests).
- Caveat: the claim that only transcriptUsage.ts reads usage.iterations is a lower bound from the scout's name searches (source: reports_dev/issue-58/20261217-scout2.md, stopped before its final review round). Unread areas: ui.rs resolve_session_card_offlock, burn_seismic.rs past line 772, burn/investigator.rs attach_causing_calls. Re-verify with a regex search for iterations over rust-core and src before designing.

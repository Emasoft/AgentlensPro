---
trdd-id: LHJGM6QK
title: Issue 58 cost views ignore advisor_message iterations in usage.iterations
column: todo
status: tasked
created: 2026-12-16T17:57:44+0100
updated: 2026-12-17T21:35:14+0100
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

## Measurement 2026-12-17: real advisor_message iterations

- agentlenspro search over 4009 transcripts (4971 MB): the literal advisor_message gave 2652 hits, nearly all this session quoting it; the exact text type advisor_message in quotes gave 4 hits, 2 of them this session's own commands and 2 elsewhere: session c3f13bb1 line 142187 (a tool result showing usage text with an advisor_message iteration, model claude-fable-5-2) and session 8928f6cc line 725 (a count of such strings). So no native assistant usage row carrying iterations of type advisor_message was found by this search; both real hits are text quoted inside tool results.
- Inconclusive, not a refutation: the search may match escaped text differently from native rows, and the transcript row layout was not checked. Next: open one transcript line with show SESSION:LINE and read its usage object before any claim about the cost views. The three unmeasured facts of this card (response bodies, statusline cost, toolUseResult.usage) stay open.
- RESOLVES the inconclusive line above for fact 1: session c3f13bb1 line 142187 holds a tool output (a query over transcripts, row dated 2026-12-10T07:51) that prints a real usage.iterations array of three entries: a message entry (output 505), then an advisor_message entry (model claude-fable-5-2, input_tokens 584521, output_tokens 10912, all cache fields 0), then a message entry (output 650). So transcripts do carry advisor_message iterations with large token counts, as the issue says. Shown by agentlenspro search --show, 5 lines.
- Still open: whether statusline cost.total_cost_usd includes the advisor cost, whether toolUseResult.usage carries the iterations, and the dollar value (needs the Fable rate from src/shared/pricing.ts; the advisor_message entry has no cache split, so it prices as plain input plus output). Also unknown: the row shown is a quoted query result, not the native JSONL line; read the native line before wiring any cost view.

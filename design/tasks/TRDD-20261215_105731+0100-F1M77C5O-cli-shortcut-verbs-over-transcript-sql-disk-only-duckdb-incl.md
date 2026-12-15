---
trdd-id: F1M77C5O
title: CLI shortcut verbs over transcript SQL (disk-only DuckDB) incl advisor iterations
column: todo
status: tasked
created: 2026-12-15T10:57:31+0100
updated: 2026-12-15T17:31:07+0100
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
SPEC STAGE 1 (2026-12-15, main agent): shared message loader + verb cost-by-project. A. New module src/cli/messageCalls.ts, export loadMessageCalls(opts: {files: string[], sinceIso?: string, untilIso?: string}): Promise<MessageCall[]>. Reads assistant lines with DuckDB (same read_ndjson pattern as src/cli/transcriptUsage.ts) and returns ONE record per message key (filename, message.id, requestId) built with GROUP BY, never QUALIFY row pick: tokens = max per column over the streamed rows (input, output, cache_read, cache_creation, ephemeral_1h), ts = last row ts, firstLine/lastLine = 1-based jsonl line numbers (use file_row_number or row_number over the file) of first and last row, model, tools = tool_use block names in file order across all rows. Price each record in TypeScript with calcTokenCostUsd from src/shared/pricing.ts (same call transcriptUsage.ts uses; the Haiku step is inside it). Project = folder name under projects/ with worktree suffixes (--claude-worktrees-, -claude-worktrees-, --worktrees-) removed. Message-level usd must equal the sum transcriptUsage.ts gives for the same files (same pricing); advisor calls stay in transcriptUsage.ts (source advisor) and are NOT in this module. B. New verb cost-by-project in src/cli/costByProjectCli.ts: flags --since --until (same parsing as costCli.ts, reuse its helpers by exporting them), --all-projects default, --account NAME (uses account-state.ndjson switch timeline: first record per switch gives the account active; attribute a message to the account whose switch time is the latest at or before its ts; --account keeps only that account), --group-by project (default), --json, --html FILE, --out FILE. Output text table: project, calls, message usd, advisor usd, total usd, percent of total, sorted by total desc; last row TOTAL. Advisor usd per project comes from loadUsageRows source advisor grouped by project (transcriptUsage.ts rows must expose the project; add it if missing). JSON usd 6 decimals, text 2. C. --html FILE writes ONE self-contained HTML file: table of all projects plus an inline SVG pie chart (top 12 slices + Other), light and dark via prefers-color-scheme, no JavaScript needed, NO inner scrollbars: no overflow:auto/scroll anywhere, html/body overflow-x:auto only, no max-height. D. Wire like cost-by-day (MANAGEMENT_VERBS, DISPATCHED_VERBS, LATENCY_EXEMPT, help intercepts, case label, USAGE lines, READ_ONLY_VERBS); help prints via console.log. E. Tests src/test/costByProject.test.ts: fixture with two projects, one message split over 3 streamed rows (partial output on the first, zero usage on one row) must count once with max tokens; percent column sums to 100.0 within 0.05; html file contains an svg and no 'overflow:auto'; usage errors exit 2. Run single test files only. Cross-check (report, not a test): run cost-by-project --account ipazia --since 2026-12-09T16:00:00Z --until 2026-12-16T16:00:00Z --json and compare the SVG-BBOX row with costCli (cost-by-day --project <slug> over the ipazia slots Dec 10 07:45:01Z-Dec 11 20:46:08Z): message usd must agree with 338.05 within 0.01 and advisor 208.95. 

## Progress 2026-12-15

Main-agent ruling on --account (reason: spec acceptance command --account ipazia must work, the account email local part is longer than the name): exact match on label, full email, local part or uuid first; else a unique prefix of one local part; an ambiguous prefix or no match exits 2. Provisional: owner may overrule; a prefix could pick another account, so the table header must print the resolved account.

## Stage 1 status 2026-12-15

Stage 1 accepted as PARTIAL (report reports_dev/stage1/20261215_stage1-report.md; suites worker-reported: costByProject 10, cliUsageContract 5, cliDispatch 40, autoSetup 131, costCli 5 passing, check-types 0; I did not rerun them). Real window 2026-12-08..11: named accounts partition 48260 calls with no loss or overlap. My boundary check at the 2026-12-10T07:45:01Z switch: ipazia after = 242 calls 63.55 usd, emanuele.sabetta after = 0; the 15 minutes before have no messages at all (unfiltered 0), so the before side is untested on real data. Line cap stays 64 MB (256 MB fails: could not allocate block of size 4.0 GiB, worker probe linecap-probe-out2.txt). OPEN: scanLines timing, lone CR test, per-file unreadableFiles instead of a whole-load throw, verb-level oversize skippedLines test, a real-data before-side boundary check. Then verbs 2 project-breakdown and 3 top-calls.

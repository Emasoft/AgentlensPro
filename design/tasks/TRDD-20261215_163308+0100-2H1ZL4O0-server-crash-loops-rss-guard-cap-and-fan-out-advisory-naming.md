---
trdd-id: 2H1ZL4O0
title: Server crash-loops (rss guard cap) and fan-out advisory naming a missing command
column: todo
status: tasked
created: 2026-12-15T16:33:08+0100
updated: 2026-12-15T16:36:57+0100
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
approval-datetime: 2026-12-15T16:33:08+0100
---

# Server crash-loops (rss guard cap) and fan-out advisory naming a missing command

GitHub issue 25. Triage 2026-12-15 (reports_dev/issue-triage2): advisory text fixed on main (src/agentGate.ts 607-644); crash loop still open, rss_guard.rs default cap 2048 MB unchanged, cause not established. Verify-investigate-fix: find the memory growth source or decide the cap with the owner; reproduce before changing the cap.

## Approval log

- 2026-12-15T16:33:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Progress notes

2026-12-15 crash-loop investigation (main agent, read-only, from ~/.agentlens/server.log 1,222,854 lines, rss-hard-cap.log, collector-lifecycle.json): FACTS - (1) server.log holds 2489 RSS HARD CAP exits, first 2026-10-25, e.g. 13 on Oct 25, 37 on Oct 26; the loop is not new and not a Dec regression. (2) collector-lifecycle.json keeps the last 200 runs, 2026-12-11 to 12-15: 78, 84, 33, 1, 4 starts per day, median run 507 s, p10 0 s, p90 1975 s; the run now live started 10:35 local on Dec 15 and its process was at 1.96 GB RSS after 6 h, i.e. at the cap, so another exit is near. (3) In 445 runs that logged a memory-pressure stage, stage 0 to 1 came a median 0.7 min after start (p10 0.2, p90 2.9), at about 1435-1650 MB (stage 1 starts near 70 percent of the 2048 MB cap), then stages 2 and 3 within seconds; the summarization window is cut from 24 h to 12 h to 6 h and the process still reaches the cap. (4) At exit, resident spans are 0 to 470 and the span store is empty, so spans are not the cause; card store rows grew from 38,413 to 129,007 between the first and last logged exit. (5) Lock waits of 4-5 s are logged on the state lock (ui.rs:1836 held while log_reader.rs:2091 waits) just before exits. INFERENCE (not proven) - the boot working set is already about 1.4-1.6 GB, leaving under 0.6 GB of headroom for sweeps; days with few exits were days the collector was mostly off. NOT KNOWN - which allocation builds the 1.4 GB. A worker is measuring RSS against boot phases on an isolated copy (reports_dev/boot-probe). Do not change the 2048 MB cap before that result.

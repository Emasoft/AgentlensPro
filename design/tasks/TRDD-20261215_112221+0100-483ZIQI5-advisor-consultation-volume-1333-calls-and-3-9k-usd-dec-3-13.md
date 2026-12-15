---
trdd-id: 483ZIQI5
title: Advisor consultation volume - 1333 calls and 3.9k USD Dec 3-13 from workers and main sessions
column: todo
status: tasked
created: 2026-12-15T11:22:21+0100
updated: 2026-12-15T11:36:41+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: audit
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-15T11:22:21+0100
---

# Advisor consultation volume - 1333 calls and 3.9k USD Dec 3-13 from workers and main sessions

Found 2026-12-15. The advisor tool forwards the whole conversation to Fable uncached (all 1333 iterations cache_read 0; 324.9M input tokens). In the ipazia window: 445 calls and 1273 USD, 251 calls from sonnet-worker (583 USD), 126 from main sessions (512 USD). The fable-advisor plugin injects a worker policy (verification review before finishing a change, consult after two failed attempts) and a SubagentStop hold. Owner decision needed: cap, scope or disable advisor use by subagents; the plugin is not owned by Emasoft so no upstream post. Evidence: q14-advisor-by-agenttype.sql, 20261215_fable-advisor-policy.md when delivered.

## Approval log

- 2026-12-15T11:22:21+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings update 2026-12-15

CORRECTION: the fable-advisor plugin is DISABLED at user scope (enabledPlugins fable-advisor@z13z4ck-plugins false in ~/.claude/settings.json; project settings and settings.local.json name no fable plugin), and settings.json sets advisorModel fable. So the 1333 advisor_message iterations come from the BUILT-IN advisor tool (it forwards the whole conversation to the advisor model, uncached), not from the plugin hooks; the earlier hook-policy analysis is moot. Driver: the owner global rule turn-protocol-and-review.md tells every agent to consult the advisor before architectural decisions, plans over 3 files, and 'ask the advisor more often' (owner 2026-12-04); subagents inherit global rules. Decision options for the owner: advisorModel to a cheaper model, narrow the rule so workers never consult, or cap calls by context size. Not changed by me.

## Findings update 2026-12-15 opus rate

CORRECTION (rate): earlier Opus dollars used 5/0.5/6.25/25 per MTok; pricing.ts has claude-opus-5-5 at 4/0.20/5/8(1h)/20, and claude-opus-5-5 is 100 percent of the in-window opus rows. Rerun on the 16:00Z windows (reports_dev/burn-investigation/20261215_opus55-rate-correction.md): ipazia in-window non-advisor 1927 (was 2874), fmuaddib 1381 (was 1779). With advisor (Fable, no cache reads so unaffected): ipazia about 3200, fmuaddib about 1880. Opus family in ipazia window 995 (was 1942), so the sonnet-worker-as-Opus 1560 figure is overstated by about the same factor and not yet recomputed. Rough shares of ipazia 3200: advisor about 40 percent, Opus about 31 percent, heartbeat turns about 16 percent. Snapshots are live data, sums of rounded rows; same-snapshot control differs by 1 USD.

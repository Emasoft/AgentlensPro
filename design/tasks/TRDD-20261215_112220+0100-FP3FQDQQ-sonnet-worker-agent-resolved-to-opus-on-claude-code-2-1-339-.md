---
trdd-id: FP3FQDQQ
title: sonnet-worker agent resolved to Opus on Claude Code 2.1.339 - cause unproven
column: todo
status: tasked
created: 2026-12-15T11:22:20+0100
updated: 2026-12-15T11:36:40+0100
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
approval-datetime: 2026-12-15T11:22:20+0100
---

# sonnet-worker agent resolved to Opus on Claude Code 2.1.339 - cause unproven

Found 2026-12-15. 149 sonnet-worker runs Dec 8-13 billed as Opus (about 1560 USD, 54 percent of the ipazia window before the advisor was counted). Definition pins sonnet[1m]; spawn calls had no model parameter; meta.model was opus (named) from Dec 8 on 2.1.339; the same version also gave inherited Sonnet runs. Two probes on Dec 15 resolved to Sonnet. Ruled out: gate --stamp has no updatedInput string; fable-advisor 1.19.2 pre_agent only sets effort for the advisor type. Open: fable-advisor 1.12-1.15, CLAUDE_CODE_FORK_SUBAGENT, Claude Code behavior; the installed agent file was rewritten Dec 15 10:19 by auto-restore and no backup exists. Mitigation in force: cheap-worker or fast-worker only. Acceptance: reproduce or rule out, then close.

## Approval log

- 2026-12-15T11:22:20+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings update 2026-12-15 opus rate

CORRECTION (rate): earlier Opus dollars used 5/0.5/6.25/25 per MTok; pricing.ts has claude-opus-5-5 at 4/0.20/5/8(1h)/20, and claude-opus-5-5 is 100 percent of the in-window opus rows. Rerun on the 16:00Z windows (reports_dev/burn-investigation/20261215_opus55-rate-correction.md): ipazia in-window non-advisor 1927 (was 2874), fmuaddib 1381 (was 1779). With advisor (Fable, no cache reads so unaffected): ipazia about 3200, fmuaddib about 1880. Opus family in ipazia window 995 (was 1942), so the sonnet-worker-as-Opus 1560 figure is overstated by about the same factor and not yet recomputed. Rough shares of ipazia 3200: advisor about 40 percent, Opus about 31 percent, heartbeat turns about 16 percent. Snapshots are live data, sums of rounded rows; same-snapshot control differs by 1 USD.

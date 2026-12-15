---
trdd-id: Y92R9YWC
title: Weekly cap does not fit one value across the three accounts and advisor metering is unverified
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

# Weekly cap does not fit one value across the three accounts and advisor metering is unverified

Found 2026-12-15. ipazia read 100 percent at about 4.1k API-equivalent USD with advisor (2.9k without); fmuaddib 100 percent at about 2.3k (1.8k without); the earlier cap estimate was 2.8-3k. Candidates: different plans or caps, incomplete attribution (the fmuaddib shortfall predates the advisor finding), advisor tokens metered differently. Test: bulk /usage percentage delta over a quiet interval against summed transcript cost with and without advisor. Part of checklist CM5T5MQV items 4, 5, 7.

## Approval log

- 2026-12-15T11:22:21+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings update 2026-12-15 opus rate

CORRECTION (rate): earlier Opus dollars used 5/0.5/6.25/25 per MTok; pricing.ts has claude-opus-5-5 at 4/0.20/5/8(1h)/20, and claude-opus-5-5 is 100 percent of the in-window opus rows. Rerun on the 16:00Z windows (reports_dev/burn-investigation/20261215_opus55-rate-correction.md): ipazia in-window non-advisor 1927 (was 2874), fmuaddib 1381 (was 1779). With advisor (Fable, no cache reads so unaffected): ipazia about 3200, fmuaddib about 1880. Opus family in ipazia window 995 (was 1942), so the sonnet-worker-as-Opus 1560 figure is overstated by about the same factor and not yet recomputed. Rough shares of ipazia 3200: advisor about 40 percent, Opus about 31 percent, heartbeat turns about 16 percent. Snapshots are live data, sums of rounded rows; same-snapshot control differs by 1 USD.

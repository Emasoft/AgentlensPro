---
trdd-id: 6J0YC8BA
title: Cost math ignores price overrides and the models.json feed outside effectiveRates
column: todo
status: tasked
created: 2026-12-18T09:36:44+0100
updated: 2026-12-18T09:42:49+0100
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
approval-datetime: 2026-12-18T09:36:44+0100
---

# Cost math ignores price overrides and the models.json feed outside effectiveRates

calcTokenCostUsd (src/shared/pricing.ts:437) prices from the built-in RATES table only and returns 0 for an id it lacks.
Fixed on branch fix/unpriced-cost-20261218: cacheEventLog rowOf and the statusline-history cache view show unpriced instead of a zero cost. A model priced only by a user override or the feed now reads unpriced there.
Open: cost math ignores pricing-overrides.json and models.json; other callers of calcTokenCostUsd still return 0 for unknown ids (cacheBreakTimeline, cacheCreationForensics, heartbeatCost and others, not checked one by one).
Decisions taken by the main agent 2026-12-18 under the owner's autonomy, from reports/sonnet-worker/20261218-ts-feed-rates.md:
1 feed reaches cost math through a rate resolver registered from the Node side into src/shared.
2 a separate feed cost path returns null for partial or unknown rows.
3 keep -latest resolution, after the local prefix match.
4 host only now; the webview gets its own card.
5 agentlenspro-review-mod is out of scope.

## Approval log

- 2026-12-18T09:36:44+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Review follow-up 2026-12-18

Correction: the zero-cost fix is NOT yet committed or tested; it is in progress on fix/unpriced-cost-20261218.
Also open: alias chaining in mergeRateOverrides differs from the Rust one-hop rule; loadPricingFeedRates opens and stats models.json on every call; ratesForModel has no callers.
Also open: cacheEventLog costOf ranks an unpriced call as 0, so peak mode can centre on a cheaper row; the statusline-history gate has no test.
Cost of decisions: 1 applying overrides in the resolver changes existing numbers; 3 keeping -latest makes TS resolve names Rust does not; 4 host and dashboard differ for feed-only models.

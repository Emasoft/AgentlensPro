---
trdd-id: WZ5ILQMY
title: Runtime pricing and model-name overrides for gateway models
column: todo
status: tasked
created: 2026-12-03T06:58:38+0100
updated: 2026-12-03T07:00:22+0100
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
approval-datetime: 2026-12-03T06:58:38+0100
---

# Runtime pricing and model-name overrides for gateway models

## Approval log

- 2026-12-03T06:58:38+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Summary

A gateway can report a model id the shipped pricing table lacks (e.g. subq-savant-latest), so its turns price at zero and the counter shows a raw id. The owner directive (2026-12-03) is to keep the rates and the display names in a user-owned file, not hardcoded: <dataDir>/pricing-overrides.json with { rates: { <model-id>: partial ModelRates }, modelNames: { <model-id>: <label> } }.
Shipped: src/pricingOverrides.ts (cached loader: AGENTLENS_DATA_DIR > DATA_DIR > ~/.agentlens), mergeRateOverrides in src/shared/pricing.ts, effectiveRates() passed by the Node callers (burnSeismic, cacheEventLog, statuslineHistoryCli, contextCompositionIndex, forensicsDb); buildCacheBreakReport takes an optional ratesTable but its dashboard callers keep the shipped RATES default. Rust core merges the same file in pricing.rs (merge_over / override_rates_from). The status line (~/.claude/statusline.py, outside this repo) maps the display name through modelNames, verified against a stub payload only.
Rates are keyed on versioned ids (subq-savant-1.4, subq-snap-1.2): a -latest alias moves and must not carry a rate. Seeded values parsed from https://docs.subq.ai/using-the-api/models/ : Savant 1.4 input 0.10, cached input 0.01, output 0.50 per 1M, context 4M; Snap 1.2 input 0.04, output free. No cache-write price is documented for either.

## Implementation

Commits d928fa0e (TS override core + callers), 403f11b3 (pricing.test.ts: 4 tests, 44 passing in that file), 0c2d649a (Rust overlay, TRDD-DMWOBWFH). Open: confirm the status line against a real payload; the dashboard does not read the override file (no filesystem access in media/src).
2026-12-03: real sealed payloads (~5.4M rows under ~/.agentlens/statusline) show the harness sends model_display_name as a LABEL ('Opus 5.5') beside model_id ('claude-opus-5-5'), and the raw-id case is a fallback (display == id: 'faable', 'high'). statusline.py therefore resolves modelNames by model id FIRST, then display name; stub-verified both ways (id subq-savant-1.4 + display subq-savant-latest resolves to 'SubQ Savant 1.4'). Still open: no real gateway payload has been observed yet.

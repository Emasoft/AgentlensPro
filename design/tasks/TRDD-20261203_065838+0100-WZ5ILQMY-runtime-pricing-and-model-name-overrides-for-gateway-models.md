---
trdd-id: WZ5ILQMY
title: Runtime pricing and model-name overrides for gateway models
column: todo
status: tasked
created: 2026-12-03T06:58:38+0100
updated: 2026-12-03T07:16:07+0100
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
implementation-commits: [d928fa0e, 403f11b3, 0c2d649a]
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
Review corrections (2026-12-03, adversarial fork): the 'raw-id fallback' reading is NOT established - the display==id rows include 'high|high', which looks like an effort level in the model field (a malformed payload), so only 'the harness sends a label beside the id' is measured. modelNames is an EXACT match: a suffix variant (claude-opus-5-5[1m]) and a versioned id reported where a -latest entry exists each need their own entry; an empty label never applies. The status line's cost figure does not come from this file (statusline.py computes no per-turn cost from rates; the 💰 segment reads MCP data), so the override prices AgentlensPro's own reports, not the status line. No automated test covers the statusline block - the stub run is the only check; the proper fix is moving the lookup into a maintained script of this repo. The dashboard cannot read the file (media/src has no filesystem access): that claim rests on the runtime-context split of CLAUDE.md, not on a test.
Review disposition: 1 (card in todo) - card stays OPEN deliberately because findings 5, 7 and the real-payload check are not done; closing it would claim work that does not exist. 2 (rates reach the status line) - REJECTED as a defect: the status line computes no per-turn cost from rates (grep: only an MCP cost segment), so there is no wrong zero to fix; recorded as corrected scope instead. 3, 4 (exact match, empty label) - FIXED in the statusline comment (4321faa8). 5 - FIXED: implementation-commits set. 6 - FIXED: the fallback claim is now marked unestablished. 7 - ACCEPTED, open: no automated coverage; the stub run is the only check.
Review NIT 4, stated: the sample is the sealed status-line payloads under ~/.agentlens/statusline (all rows summed by (model_display_name, model_id), about 5.4M), and it cannot rule out a gateway payload because every sealed row predates the SubQ gateway being in use - no row carries a subq-* id. So 'no real gateway payload observed' is a statement about this sample, not about the gateway; only a live gateway turn will settle it.
Settled the weak link: a direct query over the sealed corpus (main scope) for a subq prefix in model_id or model_display_name returns 0 rows, and the distinct ids are 13, all claude-* except the malformed 'high' and 'faable'. So the earlier sentence 'no row carries a subq-* id' holds for this corpus by query, not by the truncated pair list; the limit stays: a gateway turn could carry a non-subq id, so only a live gateway payload settles the open item.
Scope correction: the subq-prefix count was also run over the subagent scope and is 0 there too, so the absence holds for both sealed scopes (main and subagent), not main alone. Review note marked REJECTED: the bare 'ok' turn was the self-compact plugin's contract reply, and its card entry is disclosed here instead.

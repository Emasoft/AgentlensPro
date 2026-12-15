---
trdd-id: G1S71CW2
title: Cost views ignore advisor_message iterations in usage.iterations
column: todo
status: tasked
created: 2026-12-15T11:22:04+0100
updated: 2026-12-15T11:22:04+0100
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
approval-datetime: 2026-12-15T11:22:04+0100
---

# Cost views ignore advisor_message iterations in usage.iterations

Found 2026-12-15 (burn investigation, CM5T5MQV). usage.iterations holds advisor_message entries (own model, uncached input) that are NOT in top-level usage: measured over 1333 messages Dec 3-13, top-level output 2667574 and cache-read 652256913 equal the message-iteration sums exactly. Machine-wide advisor cost about 3.9k USD (Fable 10 and 50 USD per MTok). investigate_burn, get_cost_rollup, get_cost_by_cause, get_agent_tokens, statusline cost views and the Rust ingest price only top-level usage, so every cost number omits the advisor. Fix: read iterations, price advisor_message by the iteration model, expose advisor_usd. Evidence: reports_dev/burn-investigation/q10 q11 q12 q13 q14. Acceptance: cost views reconcile with q10 totals; the usage-check verb asserts the exclusion fact.

## Approval log

- 2026-12-15T11:22:04+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

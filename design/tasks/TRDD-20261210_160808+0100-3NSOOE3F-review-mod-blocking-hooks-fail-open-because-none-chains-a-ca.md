---
trdd-id: 3NSOOE3F
title: Review mod blocking hooks fail open because none chains a catch
column: testing
status: tasked
created: 2026-12-10T16:08:08+0100
updated: 2026-12-10T19:54:23+0100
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
approval-datetime: 2026-12-10T16:08:08+0100
implementation-commits: [5e93a2c9]
---

# Review mod blocking hooks fail open because none chains a catch

## Problem

Reported 2026-12-10 by the main agent of the CLAUDE-PLUGIN-VALIDATION project (unreleased CPV 5.34.0, rule MOD-CAP-GATE-FAILS-OPEN, MAJOR). Verified in repo HEAD: in agentlenspro-review-mod/hooks/register.js the on() calls for classic.Stop (lines 2240-2282), classic.SubagentStop (2294-2323) and tool.call SubagentHandback (2334-2359) chain no catch. A throw or timeout skips the hook, so the stop or handback passes unreviewed.

## Fix

Chain a catch on each of the three and refuse there. The two Stop catches must be bounded (at most one block per turn), or a repeating error keeps a session from ever stopping.

## Acceptance

- [x] A throw in each of the three handlers refuses the action once and names the error.
- [x] A handler that throws on every call never blocks the same turn twice.
- [x] The mod validates, its new tests pass, and a probe session loads it.

## Approval log

- 2026-12-10T16:08:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
2026-12-10 - 5e93a2c9. gate-catch, fail-closed and continuation-limit tests 25 pass (main agent run). validate passed and a probe loaded the mod (by mods agent report). No catch has run live. Owner question open - a harness failure now blocks a subagent stop once, formerly never.

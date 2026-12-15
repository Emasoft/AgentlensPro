---
trdd-id: FP3FQDQQ
title: sonnet-worker agent resolved to Opus on Claude Code 2.1.339 - cause unproven
column: todo
status: tasked
created: 2026-12-15T11:22:20+0100
updated: 2026-12-15T11:22:20+0100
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

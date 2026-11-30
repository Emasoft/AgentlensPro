---
trdd-id: N95SCQBS
title: Distinguish a worker pause from its final review handback
column: backburner
status: tasked
created: 2026-11-30T18:05:03+0100
updated: 2026-11-30T18:05:07+0100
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
approval-datetime: 2026-11-30T18:05:03+0100
relevant-rules: [1.1]
---

# Distinguish a worker pause from its final review handback

## Evidence and scope
GitHub Emasoft/AgentlensPro#36 reports one false BLOCK when a worker yielded after its foreground test was auto-backgrounded. It resumed on completion; polling in the continuation was then flagged. Whole-run totals do not measure the cost of either review. See TRDD-AVUGZV1K for campaign ordering.

## Diagnostic mod proposal
Audience is the maintainer in one isolated probe session. It has no UI placement, command, permissions grant, new settings, persistence, timers, model calls, or installation. In a passive scratch fixture only, observe classic.PostToolUse for synthetic Bash markers and classic.SubagentStop. Send next(e) unchanged. Log only fixed labels, typed IDs and shell status, no command text, contents, paths or environment. Validate the fixture and capture paired hook events. Do not publish it.

## Acceptance
- [ ] Demonstrate exact owner-to-task correlation on a live own-task pause; distinguish a simultaneously running sibling task, a completed task and a final handback. Test or disclose the gap for implicit auto-backgrounding.
- [ ] Keep review in the same turn. At a proven pause, don’t block merely for unfinished steps that depend on the active task; still review independent significant work. Missing, ambiguous or stale evidence must not make the agent exempt.
- [ ] Verify a final stop and unrelated-task control still get ordinary review; retain findings without forcing a poll. Preserve npm packaging constraints under PRRD G1.1; no install-time lifecycle script.

## Approval log

- 2026-11-30T18:05:03+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

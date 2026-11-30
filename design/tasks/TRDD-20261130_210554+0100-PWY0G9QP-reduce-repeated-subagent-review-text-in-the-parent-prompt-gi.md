---
trdd-id: PWY0G9QP
title: Reduce repeated subagent review text in the parent prompt (GitHub 38)
column: backburner
status: tasked
created: 2026-11-30T21:05:54+0100
updated: 2026-11-30T21:08:30+0100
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
approval-datetime: 2026-11-30T21:05:54+0100
relevant-rules: [1.1]
---

# Reduce repeated subagent review text in the parent prompt (GitHub 38)

## Problem
Source: https://github.com/Emasoft/AgentlensPro/issues/38. The reporter observed eight review reports injected into the parent in roughly 70 minutes. About 5,000 words is the reporter’s estimate, not a measurement. Repeated full reports stay in context on later turns.

## Evidence and scope
agentlenspro-review-mod/hooks/register.js:1183–1194 combines waiting text in the pending atom. The subagent path at lines 1891–1904 queues the full report even before returning for a PASS or for parent-directed findings. An atom is not proof of a readable report file. TRDD-14468RRX requires whole reports for the agent and screen; its existing tests pin full model delivery. Do not weaken that requirement by inference from the issue suggestion. PRRD G1.1 applies to any package change: no install-time lifecycle scripts.

## Acceptance
- [ ] Verify which findings the parent still needs and reconcile compact parent delivery with TRDD-14468RRX before changing behavior.
- [ ] Verify that BLOCK, parent-directed findings, and unclassified cases retain full actionable evidence; the reviewed worker and screen still get the required full report.
- [ ] If compact parent delivery is authorized, prove the complete report is readable before substituting a pointer. Verify failure retains the full report and disclose any output-limit truncation.
- [ ] Check multiple reports arriving before one prompt, once-only delivery, and actual parent input reduction separately from screen rendering.

## Approval log

- 2026-11-30T21:05:54+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

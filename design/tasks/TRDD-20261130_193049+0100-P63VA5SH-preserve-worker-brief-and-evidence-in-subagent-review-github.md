---
trdd-id: P63VA5SH
title: Preserve worker brief and evidence in subagent review (GitHub 37)
column: backburner
status: tasked
created: 2026-11-30T19:30:49+0100
updated: 2026-11-30T19:30:50+0100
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
approval-datetime: 2026-11-30T19:30:49+0100
relevant-rules: [1.1]
---

# Preserve worker brief and evidence in subagent review (GitHub 37)

## Problem
Source: https://github.com/Emasoft/AgentlensPro/issues/37. The reviewer mistakes omitted task instructions for noncompliance. A follow-up reports a missing parent correction; whether the host or the mod omitted it remains unverified.

## Verified baseline
agentlenspro-review-mod/hooks/register.js:1540–1549 and :1694–1742 separately cap the first brief at 16000 characters and the row copy at 120000 characters. The newest row can be omitted. :1772–1785 reads the host rows, and :1874–1896 uses verdict and severity to decide holds. The first-brief test covers roughly 6000 characters. These are source observations, not a live reproduction.

## Acceptance
- [ ] Preserve the full first brief when it fits alongside reserved recent evidence in a verified input budget. Test boundary fit, an oversize brief, and a large newest row. Disclose omissions; character counts alone are not model capacity.
- [ ] Preserve host-supplied parent corrections. Test visible correction text and proven delivery without visible text separately. Do not infer delivery or absence from silence.
- [ ] Route missing-evidence-only questions to the parent without a hold. Test actual routing and that a mixed report still holds for an independently supported blocker. Preserve the full report.
- [ ] Validate on the packaged mod; distinguish fixture outputs from live host evidence.
- [ ] Preserve PRRD G1.1; no install lifecycle scripts or installer changes.

## Approval log

- 2026-11-30T19:30:49+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

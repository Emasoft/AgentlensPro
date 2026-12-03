---
trdd-id: P63VA5SH
title: Preserve worker brief and evidence in subagent review (GitHub 37)
column: dev
status: tasked
created: 2026-11-30T19:30:49+0100
updated: 2026-12-01T15:57:28+0100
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
implementation-commits: [c6426bcfe037fd99d924167cbe9c2f5af5957d7a, a30510e7a0a7d34b45c8abcbc80223cfee9c3d61, 7edd63a0e06f5ff5cce14fdd1855e957a76284bc]
---

# Preserve worker brief and evidence in subagent review (GitHub 37)

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-12-01

The bounded row copy is in c6426bcfe. Commit a30510e7 adds PARENT-VERIFY for questions that depend only on unseen evidence. It sends the entire report to the parent without a hold for that label alone. BLOCK and SHOULD-FIX still hold independently before handback, and an already-ended handback still routes to the parent. Commit 7edd63a0 pins the subagent prompt grammar and leaves the interrupted-main control unchanged. Strict UBS on both routing files and the subsequent test-only change exited 0.

An isolated review-view.test.ts fixture at 7edd63a0 on Claude Code 2.1.333 ran 15 tests, all passing, with seven matched source and fixture hashes and runner and workflow exits 0. Load1 was 8.38 and free space was 137507564 KiB at preflight. The earlier above-limit worktree run did not qualify. This confirms fixture behavior, not live delivery, model capacity, or packaged-mod behavior. All acceptance boxes stay open. NEXT ACTION: independently verify host-supplied parent correction visibility and delivery; validate whole-request budget and the packaged mod. No installer or lifecycle script changed (PRRD G1.1).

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
- 2026-12-01T05:01:44+0100 — column → design. Start the narrowly scoped row-copy correction on this already mandated standalone card.
- 2026-12-01T05:01:44+0100 — column → design_ai_review. The main harness measured six assumptions and passed the proposal with exact-anchor, joined verification, and boundary controls required.
- 2026-12-01T05:08:14+0100 — column → todo. The harness passed the measured first-increment design for standalone work; no acceptance was checked.
- 2026-12-01T05:08:14+0100 — column → verify_assumptions. The selector, 120000-unit cap, warning, host selection, hold predicate and existing oversized fixture were read at exact anchors.
- 2026-12-01T05:08:14+0100 — column → plan. Keep the change within boundedRows and its existing focused fixture; test baseline failure and joined success without claiming host coverage.
- 2026-12-01T05:08:14+0100 — column → dispatch. Assign distinct source and test files to separate workers after the card checkpoint.
- 2026-12-01T05:08:15+0100 — column → dev. The next batch implements only the reviewed first increment; the wider issue stays open.

## First increment design

Change only boundedRows in the review mod and its focused review-view fixture. Keep the first formatted row and a contiguous newest suffix within 120,000 UTF-16 code units, including every join separator and omission marker. Charge the marker again after each eviction. If no newest row fits whole, retain its head and tail within the remaining allowance, reserving room before any aggregate first-row cut; disclose row and part cuts without promising every part marker remains visible. Render a single row once. Tests assert both result markers inside the bounded conversation, exact fit, a 9-to-10 omission count transition, and truthful truncation. Hold and routing logic do not change. This does not establish full model input capacity, invisible parent corrections, or packaged-host behavior; all acceptance boxes remain open.

## First increment evidence

Commit c6426bcfe037fd99d924167cbe9c2f5af5957d7a changes only the review copy and its focused fixtures. With the same review-view.test.ts, the old hook failed on the missing newest head and the 11-message omission marker; the candidate passed all 11 cases, including exact fit and Unicode edges. The baseline run did not report a Unicode case result. The scoped UBS scan found zero critical issues and zero warnings. This proves local copy behavior, not host delivery, whole-request token capacity, missing-evidence routing, or packaged-host acceptance. All acceptance boxes remain open; no installer or lifecycle script changed (PRRD G1.1).

---
trdd-id: W2APMABD
title: Close out the open review-gate issues 21 27 39 43 48 49 52 54
column: todo
status: tasked
created: 2026-12-17T02:33:24+0100
updated: 2026-12-17T14:50:32+0100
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
approval-datetime: 2026-12-17T02:33:24+0100
---

# Close out the open review-gate issues 21 27 39 43 48 49 52 54

Worker triage of 2026-12-17 (reports_dev/issues/20261217-triage-gate.md, verdicts not re-verified by the main agent): none fully fixed on main. PARTLY #21 #39 #43 #48 #49 #52 #54. NOT-FIXED #27, on the marker shape (a REVIEW prompt whose first line has text after 'ROLE: REVIEW'); a failure due to background spawning was not shown. Done when each issue is either fixed with a test or closed with a stated reason, verified against a commit.

## Approval log

- 2026-12-17T02:33:24+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Owner decision 2026-12-17

- Owner (verbatim, answering the open questions about PR 62 and the open issues): "decide by yourself. but careful. verify every assumption first. and fix all the issues open on the github repo." Reading: the main agent decides keep or revert on its own, verifies each assumption before acting, and fixes every open issue. Standing limit unchanged: no restart or change of the live collector or the data directory without an explicit order.

## Gate worker result 2026-12-17

- Committed in the gate-fix commit (303 tests passing, tsc clean, main agent run): stand-down on long and compacted turns (replay of 75 real turns: false demands 12 before, 0 after), uncredited REVIEW spawn count, directive text for issues 21 and 54, marker-alone wording for 27, denied REVIEW spawns not credited by the supervisor (39). Worker report: reports_dev/issues/20261217-gate-fix.md (read by main agent).
- Left open, each with the worker's reason: 21 fix 3 (accept the spawn in the next turn) conflicts with owner ruling 2026-10-14; 21 fix 4 and the advisor-context point are not in this code; 27 earlier-fork credit conflicts with decision of no round rules; 39 unreadable worker transcript stays fail-open by a pinned test (fail-closed would re-arm at every notification); 52 repeats after the exit line not reproduced; 54 second exit line COVERED BY REVIEW MOD not added (the existing sentinel accepts any reason of 8 or more characters, documented instead); mod-side cause for turns that carry no mod attachment (janitor, task-notification, peer turns get the gate). Do not close these issues before the owner or a release; comment the disposition on each when closing.

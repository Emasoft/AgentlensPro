---
trdd-id: SPEW0FXO
title: Review mod sends the contents of untracked files the turn did not write (issue 45)
column: dev
status: tasked
created: 2026-12-17T02:32:05+0100
updated: 2026-12-17T14:08:51+0100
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
approval-datetime: 2026-12-17T02:32:05+0100
---

# Review mod sends the contents of untracked files the turn did not write (issue 45)

GitHub issue #45. The 2026-12-17 worker triage of review-mod issues (reports_dev/issues/20261217-triage-mod.md, verdicts not re-verified by the main agent) classes it PARTLY: draftArtifacts still sends bodies of design_dev/ files that the reply names. Same triage: #35 #36 #37 #38 #46 partly fixed, #44 #53 not fixed, none fully fixed on main. Done when no path sends the contents of an untracked file the reviewed turn did not write, with a test per path.

## Approval log

- 2026-12-17T02:32:05+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Merge note 2026-12-17

- Merged to main with PR 62 (merge commit 6f20f4ab) before the owner answered; I judged that premature. Revert path: git revert d8c146af (review-mod files only). Owner decision pending: keep or revert. Issue 45 stays open until the owner confirms.

## Owner decision 2026-12-17

- Owner (verbatim, answering the open questions about PR 62 and the open issues): "decide by yourself. but careful. verify every assumption first. and fix all the issues open on the github repo." Reading: the main agent decides keep or revert on its own, verifies each assumption before acting, and fixes every open issue. Standing limit unchanged: no restart or change of the live collector or the data directory without an explicit order.

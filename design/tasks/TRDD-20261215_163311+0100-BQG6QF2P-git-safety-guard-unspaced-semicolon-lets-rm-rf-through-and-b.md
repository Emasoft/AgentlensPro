---
trdd-id: BQG6QF2P
title: git_safety_guard unspaced semicolon lets rm -rf through and blocks rm -rf in tmp followed by echo
column: todo
status: tasked
created: 2026-12-15T16:33:11+0100
updated: 2026-12-15T16:33:11+0100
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
approval-datetime: 2026-12-15T16:33:11+0100
---

# git_safety_guard unspaced semicolon lets rm -rf through and blocks rm -rf in tmp followed by echo

GitHub issue 47. Triage: guard file not found under src, agentlenspro-review-mod or scripts; it may live in a user hook outside the repo. Verify-investigate-fix: locate the guard, fix tokenisation of command separators, add a matrix test; edit the wording of the existing comment to say consistent with, not confirmed.

## Approval log

- 2026-12-15T16:33:11+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

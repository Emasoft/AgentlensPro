---
trdd-id: I108BQOD
title: Status line cancel does not reach the program when SHELL forks a lone command (Linux sh)
column: backburner
status: tasked
created: 2026-11-29T18:25:44+0100
updated: 2026-11-29T19:06:55+0100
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
approval-datetime: 2026-11-29T18:25:44+0100
---

# Status line cancel does not reach the program when SHELL forks a lone command (Linux sh)

On GitHub Actions ubuntu, /bin/sh -c '<one command>' forks instead of replacing itself (CI log of PR 41, build-and-test 20 and 22, 2026-11-29). runInner forwards a pid-only cancel to its child, which is then the shell, so the status-line program outlives the cancel. Documented as NOT covered in runInner's WHY comment (gh#26, TRDD-41SD57RL). Options to weigh: re-add exec only for a first word that is an executable on PATH (never a builtin), or signal the child's own children from the process table. Must not blank the status line on a builtin and must not let the child escape a group kill.

## Approval log

- 2026-11-29T18:25:44+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Measurements

2026-11-29 CI on ubuntu (PR 41 run 46290337979, Node 22): /bin/sh forks; /bin/bash in place; /bin/dash forks; /usr/bin/dash forks. macOS: sh, zsh, bash, dash all in place. zsh on Linux not measured (absent on the runner).

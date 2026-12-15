---
trdd-id: 8QTM49OX
title: Rust test sigterm_flushes_the_buffered_spans_before_exit failed once in CI at the no-flush-per-payload assertion
column: todo
status: tasked
created: 2026-12-15T16:33:14+0100
updated: 2026-12-15T16:33:14+0100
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
approval-datetime: 2026-12-15T16:33:14+0100
---

# Rust test sigterm_flushes_the_buffered_spans_before_exit failed once in CI at the no-flush-per-payload assertion

GitHub issue 55. Triage 2026-12-15: OPEN, shutdown_flush.rs 130-131 sleeps 300 ms then asserts no flush; chores.rs 1636-1641 first tick of a 5 s interval fires immediately and can land after the POST. Verify-investigate-fix: reproduce, replace the timing assertion with a probe that waits for the first flush tick.

## Approval log

- 2026-12-15T16:33:14+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

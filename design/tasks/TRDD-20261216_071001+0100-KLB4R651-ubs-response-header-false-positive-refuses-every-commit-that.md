---
trdd-id: KLB4R651
title: UBS response-header false positive refuses every commit that touches ui.rs
column: todo
status: tasked
created: 2026-12-16T07:10:01+0100
updated: 2026-12-16T07:10:01+0100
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
approval-datetime: 2026-12-16T07:10:01+0100
---

# UBS response-header false positive refuses every commit that touches ui.rs

Measured 2026-12-16 at a424c2be. The pre-commit hook (janitor shield, runs ubs) refused a commit that only added a unit test to rust-core/crates/agentlens-core/src/ui.rs. The two criticals are rule rust.security.response-header on unchanged lines: ui.rs:4542 and ui.rs:4611, Access-Control-Allow-Origin set from the request Origin. Both values already go through HeaderValue::from_str, which refuses CR and LF, after the cross-origin check. Tried: routing both through a helper that refuses CR/LF explicitly, as the UBS message suggests; ubs still exits 1 with the same 2 criticals, attempt reverted. Effect: any change to ui.rs cannot be committed; TRDD-4V9TY6KN waits on this. Options: an inline ubs suppression with the reason at the two lines (a suppression on a security rule, owner may want a say), a fix of the rule in the scanner, or a restructure the scanner accepts.

## Acceptance criteria

- [ ] a commit touching ui.rs passes the pre-commit hook without --no-verify.

## Approval log

- 2026-12-16T07:10:01+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

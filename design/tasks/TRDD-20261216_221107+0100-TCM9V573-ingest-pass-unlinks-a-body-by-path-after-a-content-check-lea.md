---
trdd-id: TCM9V573
title: Ingest pass unlinks a body by path after a content check, leaving a check-then-delete race
column: todo
status: tasked
created: 2026-12-16T22:11:07+0100
updated: 2026-12-16T22:13:42+0100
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
approval-datetime: 2026-12-16T22:11:07+0100
---

# Ingest pass unlinks a body by path after a content check, leaving a check-then-delete race

Seen 2026-12-16 while fixing TRDD-75TTFD5U. pass.rs:725 calls fs::remove_file(&b.p) after ContentGate::Unchanged, and pass.rs:770 is a second unlink of a body path (line numbers at commit after 0aaca7f8). A re-emission of the same name landing between the check and the unlink is deleted unread. This is the normal ingest path, so fixing relocation alone does not close the race. Done when both sites cannot delete bytes they did not verify, with a test that rewrites the file in the window.

## Approval log

- 2026-12-16T22:11:07+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- This is a release blocker on the same grounds as TRDD-75TTFD5U, and more so: relocation is opt-in, this path is the default.

---
trdd-id: 7UXZKKRL
title: cards.duckdb.tmp spill with no cap, about 100000 temporary-file entries in three days
column: todo
status: tasked
created: 2026-12-15T16:33:13+0100
updated: 2026-12-16T17:11:35+0100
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
approval-datetime: 2026-12-15T16:33:13+0100
---

# cards.duckdb.tmp spill with no cap, about 100000 temporary-file entries in three days

GitHub issue 51. Triage 2026-12-15: OPEN, rust-core/crates/agentlens-core/src/card_store.rs fn configure (line 480) sets only memory_limit and threads, no max_temp_directory_size; agentlens-store lib.rs 370-376 caps at 4GB. Verify-investigate-fix: reproduce the spill, add the cap (value to confirm), run one cargo test filter in the project target dir.

## Approval log

- 2026-12-15T16:33:13+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- The revert of the 4 GB cap landed locally as 38ea47f3 (made by the auto-committer). HEAD sets no max_temp_directory_size. The cap commits a3f3eb9a and 8f612793 remain in unpushed history, followed by the revert.

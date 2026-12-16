---
trdd-id: IAUBGHZQ
title: an unmovable unreadable pass state stops the drain with only one log line
column: complete
status: archived
created: 2026-10-29T02:03:42+0100
updated: 2026-12-16T17:57:43+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-10-29T02:03:42+0100
priority: medium
---

# an unmovable unreadable pass state stops the drain with only one log line

Found by the review of 805eea34. TRDD-FINMFYDE: when .pass-state.json cannot be read AND cannot be renamed aside, alcore bodies_pass skips every tick, counting it only in the static STATE_LOAD_FAILS (rust-core/crates/agentlens-core/src/chores.rs) and logging once. No save runs, so TRDD-5K0YLLEF's stateSaveFails does not see it. Direction: expose the consecutive skipped-tick count and the last time in /api/server-stats bodies, same pattern as stateSaveFails/lastStateSaveFailAt (state_save_failures getter, frozen key-order test). Acceptance: see the checklist below.

## Approval log

- 2026-10-29T02:03:42+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-16T17:57:43+0100 — COMPLETE by main-agent@agentlenspro. Test pins the endpoint count at 1, 2 on a second skipped tick and 0 after a tick with no state file. Mutation run 2026-12-16: stateLoadFails hardcoded to 0 in server_stats.rs fails the test on its count assertion, restored file passes..

## Acceptance criteria

- [x] /api/server-stats reports the consecutive skipped-tick count and the last time (test forcing a read failure plus a failed rename through bodies_pass).
- [x] the test fails when the count is not exposed (mutation-checked).

## Findings 2026-12-16

- Box 1: tests/chores_bodies_unmovable_state.rs (unix only, needs a non-root user). Box 2, the mutation check, has not been run.
- Correction: box 1 unticked. The test shows the count rises and the time is set. chores.rs resets STATE_LOAD_FAILS to 0 at lines 711 and 751, but no test pins that the count is consecutive. Needed: a test that a successful tick after a skip brings it back to 0.
- Box 1 also needs the endpoint asserted. The test must read bodies.stateLoadFails from server_stats() after the skip and again after a successful tick, or a hardcoded 0 in server_stats.rs would pass.

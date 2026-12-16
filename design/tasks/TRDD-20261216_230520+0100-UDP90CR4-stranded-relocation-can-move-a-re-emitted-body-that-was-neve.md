---
trdd-id: UDP90CR4
title: Stranded relocation can move a re-emitted body that was never ingested
column: todo
status: tasked
created: 2026-12-16T23:05:20+0100
updated: 2026-12-17T00:32:02+0100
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
approval-datetime: 2026-12-16T23:05:20+0100
---

# Stranded relocation can move a re-emitted body that was never ingested

Found 2026-12-16 reviewing the rename fix for TRDD-75TTFD5U (70c309da). relocate_stranded_file moves a parked body without checking that the store holds its current bytes. A re-emission that lands before the rename travels to the --relocate-to directory, the name is unparked and counted as relocated, and nothing ingests the new bytes. No bytes are deleted. The copy-based code had the same outcome for a rewrite between two passes, and kept the source only for a rewrite between its read and its re-read. Done when such a body is either ingested or reported by name as not ingested, with a test that rewrites the file in the window and asserts on the store.

## Approval log

- 2026-12-16T23:05:20+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-17

- agentlenspro setup also relocates (setup.ts:683), but across volumes, which takes the copy path. This card is about the same-volume rename, so it is reached through alstore --relocate-to on one volume. Not a release blocker on that basis: it deletes nothing.
- The rename that motivated this card is reverted. The case remains in the shipped copy path, including for setup: a parked body rewritten between two passes is relocated without being ingested. It predates this release, and no bytes are deleted.
- Correction: that it happens through setup is not established. setup relocates into <data>/otel-bodies, which the ordinary pass drains, and the code comment at pass.rs:845 says a legacy parked body is routed to the normal gate there, so it is probably ingested later. Not tested.

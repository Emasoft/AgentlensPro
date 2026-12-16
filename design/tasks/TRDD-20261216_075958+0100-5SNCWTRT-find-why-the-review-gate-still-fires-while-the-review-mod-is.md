---
trdd-id: 5SNCWTRT
title: Find why the review gate still fires while the review mod is live (issue 54)
column: todo
status: tasked
created: 2026-12-16T07:59:58+0100
updated: 2026-12-16T12:06:59+0100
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
approval-datetime: 2026-12-16T07:59:58+0100
---

# Find why the review gate still fires while the review mod is live (issue 54)

Issue 54 reproduces on 2.37.2, which already contains the stand-down of TRDD-RGF48XSW. Hypothesis, NOT measured: reviewModLive reads the last 4 MiB of the transcript (readTranscriptTail default) and the mod marker is written once at prompt.submit, so in a turn over 4 MiB the marker is out of reach. Harness review of 2026-12-16 blocked a plain widening of the window: promptIds resume after foreign rows (2418 runs for 2376 ids in one real transcript), a wider window can reach a marker it should not, and a mod-less turn would re-read on most Stops. The supervisor mostly judges lines its own scan already read, so issues 48, 52 and 27 need their own investigation. The resumed-run veto hole found by that review is fixed separately (reviewModLive, 2026-12-16).

## Acceptance criteria

- [ ] one real gate firing with the mod live is explained by measurement (distance from the turn's marker to the firing, or another shown cause).
- [ ] the fix for the shown cause has a test that fails before it and cannot stand the gate down on a turn with a self-review veto.
Correction 2026-12-16: the body says issues 48, 52 and 27 need their own investigation because the supervisor judges lines its scan already read. That holds only without a compaction; after one, the supervisor uses the same 4 MiB reader.

## Approval log

- 2026-12-16T07:59:58+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

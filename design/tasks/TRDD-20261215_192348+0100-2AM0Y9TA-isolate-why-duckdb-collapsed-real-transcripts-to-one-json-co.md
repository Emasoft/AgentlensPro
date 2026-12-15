---
trdd-id: 2AM0Y9TA
title: Isolate why DuckDB collapsed real transcripts to one json column - the 200-key cause of 5F1AUV0B is not established
column: todo
status: tasked
created: 2026-12-15T19:23:48+0100
updated: 2026-12-15T19:23:48+0100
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
approval-datetime: 2026-12-15T19:23:48+0100
---

# Isolate why DuckDB collapsed real transcripts to one json column - the 200-key cause of 5F1AUV0B is not established

## Why

Card 5F1AUV0B (archived, immutable) names a 200-key MAP threshold as the cause of the transcripts view collapsing to one json column. That cause is NOT established: the fixed read had 167 columns, below 200, and map_inference_threshold=100000 did not help. The code comment in src/transcriptSql.ts was corrected in b312ea1b; the archived card cannot be.

## Measured

Default map inference collapsed 2 of 10 recent real transcripts (49.9 MB and 411 MB) to one json column. map_inference_threshold=-1 gives 167 columns and all 20,860 rows typed on the 49.9 MB file. A bisect of that file first broke at the 484-line prefix (line 484 is a 138-character queue-operation record adding one new key).

## Open

1. Isolate the trigger: json_keys over the first 483 and 484 lines, compare; test other DuckDB options.
2. A regression fixture shaped like the real break, not only the 300-key case.
3. Time and memory of a query over the 411 MB main transcript with inference on (unmeasured).

## Acceptance checklist

- [ ] The trigger of the collapse is named from a measurement, or marked not isolatable with the evidence
- [ ] A test reproduces the real shape (fails without map_inference_threshold=-1)
- [ ] One query over the 411 MB main transcript is timed and its memory noted

## Approval log

- 2026-12-15T19:23:48+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

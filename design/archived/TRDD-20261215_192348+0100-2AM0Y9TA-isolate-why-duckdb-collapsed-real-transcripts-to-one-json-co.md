---
trdd-id: 2AM0Y9TA
title: Isolate why DuckDB collapsed real transcripts to one json column - the 200-key cause of 5F1AUV0B is not established
column: complete
status: archived
created: 2026-12-15T19:23:48+0100
updated: 2026-12-16T06:46:13+0100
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

- [x] The trigger of the collapse is named from a measurement, or marked not isolatable with the evidence
- [x] A test reproduces the real shape (fails without map_inference_threshold=-1)
- [x] One query over the 411 MB main transcript is timed and its memory noted

## Approval log

- 2026-12-15T19:23:48+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-16T06:46:13+0100 — COMPLETE by main-agent@agentlenspro. archived as complete (from column dev).

## Result 2026-12-16

Trigger: DuckDB infers an object as a MAP when average field appearance (mean over keys of records-with-key / records) is below field_appearance_threshold, default 0.1. Real prefix 483: 0.10117 typed; 484: 0.09999 collapsed. Measured by a worker, evidence in reports_dev/2AM0Y9TA/findings.md (gitignored). The boundary at exactly 0.1 is unstable. Separate key-count rule seen only for uniform string-valued objects.
Test: sparse root keys case in src/test/transcriptSql.test.ts; run by the main agent: 19 pass, fails without map_inference_threshold=-1 with the real Binder error, passes again after restore.
418 MB main transcript of session c3f13bb1, one count query with the fix: 2.26 s wall, about 1.0 GB max RSS, 161154 of 161154 rows typed. One run, warm machine.

---
trdd-id: 5F1AUV0B
title: run_transcript_sql returns a Binder error on live data - the transcripts view has only the filename column
column: todo
status: tasked
created: 2026-12-15T18:19:08+0100
updated: 2026-12-15T18:19:08+0100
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
approval-datetime: 2026-12-15T18:19:08+0100
---

# run_transcript_sql returns a Binder error on live data - the transcripts view has only the filename column

## Found 2026-12-15 while verifying issue 56

Running the verb through a scratch esbuild bundle of the current source, with the collector unreachable, on live data:

    AGENTLENS_MCP_URL=http://127.0.0.1:1/mcp node cli-scratch.js run_transcript_sql --sql "SELECT count(*) AS n FROM transcripts" --window 1

exit 1, result error: "query failed: Binder Error: Referenced column type not found in FROM clause! Candidate bindings: filename" at the engine own probe "SELECT count(*) AS total, count(type) AS withCol FROM transcripts". coverage: filesTotal 77909, filesQueried 10, windowHours 1.

So the transcripts view held only the filename column over 10 real transcripts, while the 17 unit tests (small fixtures) pass. The verb itself is fine: it reached DuckDB with no server and reported the error with exit 1. The defect is in runTranscriptSql (src/transcriptSql.ts) on real data.

## Not established

Cause. Hypothesis, unverified: lines larger than DuckDB default maximum object size are dropped by ignore_errors, and if the sampled lines of the union are all dropped no column is inferred. Real transcripts hold lines of many MB (api-request blobs); src/cli/messageCalls.ts needed a 64 MB line cap for the same reason.

## Next action

Reproduce on one small real transcript with --sessionId, then on the largest; bisect by file; compare with the maximum_object_size and sample_size settings of the reader; add a test with one line above 16 MB. Check whether the MCP tool of the same name fails the same way.

## Approval log

- 2026-12-15T18:19:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

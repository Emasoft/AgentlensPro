---
trdd-id: G5ZEU0NL
title: Review and measure reports must write their token usage into the context so the jsonl transcript records it
column: todo
status: tasked
created: 2026-12-15T18:18:07+0100
updated: 2026-12-15T19:25:33+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-15T18:18:07+0100
---

# Review and measure reports must write their token usage into the context so the jsonl transcript records it

## Owner order 2026-12-15 (verbatim)

"and by all means: make the reviews and measurements report their token usage! they print them on the terminal, they can also write it somewhere in the context so it will be recorded in the jsonl transcript for duckdb to parse!"

## Why

The review mod prints the cost of every review and every measurement only to the terminal (a ui.log box). Those calls are not in the session transcripts, so cost-by-day, cost-by-project and any DuckDB query cannot see them. The burn investigation of 2026-12-15 could only estimate them: about 248 review reports were delivered in one project that day and their cost is unmeasured. The 2026-11-14 rule that kept the usage out of the model context is superseded by this order, for the usage line only.

## Requirement

1. Every review and every measurement result that the mod delivers into the context (hook additional context, stop-block reason, subagent handback refusal, any other path) ends with ONE machine-parseable line, for example:
   [REVIEW-MOD-USAGE] kind=review|measure target=main|subagent:TYPE:ID model=ID input=N output=N cache_read=N cache_create=N cache_ttl=5m|1h usd=X.XXXXXX calls=N status=ok|failed|aborted id=UUID ts=ISO_UTC_TIME
   One line, fixed key order, no spaces inside values, numbers exactly as the mod already computes them for its terminal box.
2. A review or measurement that fails or is aborted still writes the line, with what was consumed so far and the matching status.
3. The line is findable by the plain substring REVIEW-MOD-USAGE in the transcript, so a DuckDB query can sum it per day, per project and per kind.
4. The terminal box stays as it is.
5. Add a test that parses the line back to the numbers the box shows, and a README note on the format. Bump the mod version.

## Out of scope (separate cards)

A cost-by-day or cost-by-project column that parses these lines. Any path of the mod that does not deliver text into the context: list which ones exist in the report, do not change them.

## Constraints

Mod work goes to mods-expert-developer-agent. Run single test files only. Never push. Report path and result in 3 lines.

## Approval log

- 2026-12-15T18:18:07+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Acceptance checklist

- [x] Every review and measure text sent to the model ends with a [REVIEW-MOD-USAGE] line carrying the numbers of the terminal box (commit 0e34a497, README documents the format)
- [x] The line has id and ts so a DuckDB sum can count each review once; the terminal box is unchanged
- [x] Mod suite green after the change (claude plugin test: 210 pass, 0 fail, 19 files; commit d851e2dc fixes the one exact-text test)
- [ ] A line is observed in a real transcript and summed by a DuckDB query (NOT done: needs a session restart to load the new mod version; separate follow-up)

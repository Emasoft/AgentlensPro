---
trdd-id: 5OTIRG25
title: Close out the open review-mod issues 35 36 37 38 44 46 53
column: todo
status: tasked
created: 2026-12-17T02:35:54+0100
updated: 2026-12-17T16:16:44+0100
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
approval-datetime: 2026-12-17T02:35:54+0100
---

# Close out the open review-mod issues 35 36 37 38 44 46 53

Parent tracker; split into one card per issue when each is pulled. Worker triage of 2026-12-17 (reports_dev/issues/20261217-triage-mod.md, not re-verified by the main agent): PARTLY #35 #36 #37 #38 #46; NOT-FIXED #44 #53. One ask of #53 (a round cap) conflicts with the owner order implemented in 7a24fadb / issue #49 and needs an owner decision or a close with that reason. #45 has its own card.

## Approval log

- 2026-12-17T02:35:54+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Mod worker result 2026-12-17

- Source: gitignored reports_dev/issues/20261217-mod-fix.md (read whole by main agent); verdicts are the worker's, code lines not re-verified by the main agent. Mod suite 233 pass 0 fail (worker run, and a main-agent run just after it, tree not pinned to a commit). Commits: 623abb7a (38), d8ad9e2a (35 plus red 46 tests), 7d5eaa82 (tests for 36, 38, 53: passed on already-committed code, not red-first), b9f4d162 (46), all auto-committed by the auto-commit mod, not reviewed by the main agent before commit.
- Verdicts: 35 FIXED (open window: a missed turn.complete may over-exempt the next turn, unmeasured), 36 PARTLY (only shell waits count; stale comment at register.js 2274-2276), 37 PARTLY (assumes a parent message arrives as an empty-text user row, unmeasured), 38 FIXED, 44 NOT-POSSIBLE (types say workflow transcripts cannot be read back; only route is building the copy from the agent own events), 46 FIXED (wide hook match on purpose), 49 FIXED except CONTINUATION_LIMIT 6 kept from a measured host cap of 8, 53 FIXED at the cause with no cap (a reviewer raising a new BLOCKER each round still loops). None of these was run in a live session; issue acceptance checks need one. Closing issues is the agent own plan to do after a release, not an owner order.

## Main agent code read 2026-12-17

- Read by the main agent: b9f4d162 (issue 46) and d8ad9e2a register.js hunks. No defect found in either. d8ad9e2a carries more than its subject says: issue 35 (opener decides whenever it is a janitor prompt, scanner origin or not), issue 36 (two own tasks: lastLive, one pause per ended task) and issue 37 (FIRST_PROMPT_MAX 60000 to 240000, UNREAD_LABEL for user rows with no readable text).
- Cost risk to measure before release: FIRST_PROMPT_MAX 240000 chars lets a subagent review prompt reach about 340000 chars (about 133000 tokens by the code own estimate) per round; the cap is recorded in the code as a decision of 2026-12-17 but that decision came from the main agent brief to the worker, not from the owner. Not yet read: 623abb7a (issue 38) register.js hunks.

## Main agent code read

- 2026-12-17: main agent read 623abb7a register.js (issue 38 parentDigest, PARENT_COPY_MAX 4000, fail-open whole report when write fails; issue 53 st.held, passAgain, hold texts). No defect found. Not run live. PR 63 CI all 9 checks green on 75a233cd; mod suite 233 pass.

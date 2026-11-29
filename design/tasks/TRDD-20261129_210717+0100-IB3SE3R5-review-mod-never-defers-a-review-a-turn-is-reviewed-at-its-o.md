---
trdd-id: IB3SE3R5
title: Review mod never defers a review - a turn is reviewed at its own stop or not at all, and a waiting session is woken
column: backburner
status: tasked
created: 2026-11-29T21:07:17+0100
updated: 2026-11-29T21:15:22+0100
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
approval-datetime: 2026-11-29T21:07:17+0100
---

# Review mod never defers a review - a turn is reviewed at its own stop or not at all, and a waiting session is woken

USER ruling 2026-11-29 (verbatim): "do you realize that the per turn fork-agent adversarial review cannot be deferred? because if it does not happen exactly and immediately at the very end of the turn, the warm-cache advantage is gone. And the only thing that makes possible the adversarial reviews without duplicating the token expenditure is the trick of using the fork of the same agent that just ended the turn to write the review without almost no cache writes except for the tiny prompt added on top of the same context inherited when forking and still warm in the cache. If such operation is deferred, the next turn of the agent can invalidate the whole cache with new context content and when the moment arrives to run the adversarial review in a deferred way, the whole context must be rewritten in the cache from scratch. This should never happens. So no deferred adversarial reviews must be allowed. either is done or not done."

USER report 2026-11-29 (verbatim): "do you realize that the adversarial review is still not working consistently? most claudes are stuck because of it. for example this is happened just now in another session: what are you waiting for? / Waiting on the harness review, which was deferred."

Traced case (llm-externalizer session 2193d068, times UTC): turn ended 15:18:12 with a revised proposal after two BLOCK reviews (15:09:38, 15:13:36); the third stop at 15:18:15 hit the cap (MAX_ROUNDS=2) and printed 'REVIEW DEFERRED to the next stop (not dropped)'; the stop went through and nothing woke the model; 16:09:46 was an idle compaction (no assistant turn); next activity was the user's prompt at 19:52:46, which delivered deferredLine. Code paths (agentlenspro-review-mod/hooks/register.js): defer() and deferFromTimer(), the two cap branches in the Stop handler, deferredLine, the debt fields of the pending record. A passing review of a proposal turn is stored for the next prompt and the stop goes through (storeForModel then return null); that path is inferred from code, no transcript traced yet.

## Approval log

- 2026-11-29T21:07:17+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## USER decisions

2026-11-29 (AskUserQuestion, verbatim choices): cap case = 'Review again, no cap (Recommended)' - every stop gets its own immediate fork review, however many rounds, bounded only by Claude Code's own 9-block limit; after PASS = 'Continue at once (Recommended)' - the PASS report of a proposal turn is handed to the agent immediately on the warm cache with an instruction to carry the proposal out, once per proposal, and turn-protocol-and-review.md is updated to match.
2026-11-29, re-asked after the premise changed (the Claude Code limit is 8 consecutive stop-hook continuations and resets on every tool call, so no cap means unbounded paid rounds when rounds call tools): USER chose 'Keep no cap' (verbatim option label).

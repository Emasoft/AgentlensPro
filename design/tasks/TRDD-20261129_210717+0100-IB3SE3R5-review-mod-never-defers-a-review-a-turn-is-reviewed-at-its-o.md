---
trdd-id: IB3SE3R5
title: Review mod never defers a review - a turn is reviewed at its own stop or not at all, and a waiting session is woken
column: backburner
status: tasked
created: 2026-11-29T21:07:17+0100
updated: 2026-11-29T21:20:22+0100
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
2026-11-29, USER (verbatim): "anyway, it is not correct that any stop gets its own fork. i told you that a check must be done by the mod on the content of the previous turn to decide if the turn was not significant enough to require an adversarial review. for example if a turn is only a chron beat of the janitor, the fork should not happen. if the turn only contains answers to user questions, and not actual decisions or proposals or changes to the codebase, it should not trigger the review. if it only consist in plugins loading and updating, janitor arming, just installing a tool or running a chore basic workflow, or scanning for secrets leaks, or just running ubs or a linter without acting on the results, or running a skill or a command with a predefined procedure that involves no decision, then the fork must not happen. the check must be smart heuristic code, not consuming any token. Is this clear?" Fact found the same turn: shouldReview in agentlenspro-review-mod/hooks/register.js returns true for ANY turn with a non-empty final message, so today every answer-only turn is reviewed, against this ruling.

## Implementation spec

2026-11-29, revision 3 (harness review PASS) plus its findings. All in agentlenspro-review-mod/hooks/register.js; locate code by symbol with tldr, not by line number. (1) Split MAX_ROUNDS: main turns have NO round cap (owner); the interrupted-turn BLOCK re-check (pendingBlock && roundsThisTurn < MAX_ROUNDS) follows the main rule, no cap; a new subagent-only constant keeps 2 rounds; a failed main review is retried once on the same stop only if the Stop hook timeout and the review call timeouts leave room for it (read them first; if not, no retry), and a second failure marks the turn NOT REVIEWED. (2) No deferral: remove defer, deferFromTimer, deferredLine, the debt fields of the pending record and the prompt.submit debt line. A main turn the mod could not review takes the TRDD-BFF6P9Z3 path: block once with the existing no-harness-review marker text (keep REVIEW_MOD_VETO_KEY_1/KEY_2 matching, src/cli/reviewModLive.ts) that allows one review fork; remove the self-review request. An answer-only or read-only turn whose review fails is marked NOT REVIEWED to the user and gets no fork (the legacy gate asks for one only after writes or a proposal). An interrupted-turn review that cannot run (the four former deferFromTimer callers) is marked NOT REVIEWED, shown to the user, and not carried forward. (3) Continue on PASS of a proposal turn: block the stop once with the report plus 'the harness reviewed your proposal (PASS); carry it out now, applying the findings'. The guard is a per-turn flag (set when the continuation is sent, reset at the next prompt); a hash of the proposal text from last_assistant_message only tells two different proposals in one turn apart. Never key on proposalIndex (unset for a text-only proposal at Stop). (4) Continuation limit: count consecutive stops of this turn that ended with no tool call; after 6 (margin 2 under Claude Code's 8, which counts every stop hook and resets on each tool call) hand nothing back: a PASS report of a proposal waits for the next prompt with 'review done (PASS); continuation limit reached; resume to carry out the proposal', a BLOCK is shown to the user and delivered at the next prompt with 'this revision was BLOCKED and the turn was ended by the continuation limit'. This is the ONE remaining place a session can sit idle; it is shown to the user. (5) Tests: update tests/deferred-review.test.ts and tests/fail-closed.test.ts; add: a text-only proposal passes, continues once, is implemented, and the implementation stop passes without a second continuation; no-cap rounds; the failed-review NOT REVIEWED path; the continuation limit. Run only the mod's own test files. (6) Bump the mod to 0.8.0 (plugin.json, README, CHANGELOG). The agentlenspro side needs no code change: the release ships the committed veto (8625a039) with the new mod. (7) Acceptance probes before release, each in a throwaway session: the proposal continuation fires once; the no-harness-review veto path runs live; whether Claude Code still runs the Stop hook on the stop where it overrides a block.

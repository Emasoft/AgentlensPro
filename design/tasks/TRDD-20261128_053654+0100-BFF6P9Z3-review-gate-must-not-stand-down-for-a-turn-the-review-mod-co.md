---
trdd-id: BFF6P9Z3
title: Review gate must not stand down for a turn the review mod could neither review nor defer
column: testing
status: tasked
created: 2026-11-28T05:36:54+0100
updated: 2026-11-28T23:17:19+0100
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
approval-datetime: 2026-11-28T05:36:54+0100
implementation-commits: [8625a039]
---

# Review gate must not stand down for a turn the review mod could neither review nor defer

Owner order 2026-09-03, verbatim, as quoted at src/cli/reviewGate.ts: «it must NEVER BE STOPPED OR BYPASSED, no matter what». Since TRDD-RGF48XSW the review-gate and review-supervisor command hooks stand down for a turn whose main transcript shows the review mod prompt.submit line (src/cli/reviewModLive.ts). When the mod can neither run the review nor store its deferral, it blocks one stop with a self-review request and keeps the debt in memory (agentlenspro-review-mod 0.7.14 README, Known hole, narrowed; a mod reload loses that debt, and /clear, /resume and /branch drop it), but the gate still stands down, so that turn has no harness review. Fix: a reader veto in src/cli/reviewModLive.ts, so the gate does not stand down when the judged turn holds the mod NO harness review marker. A veto can only add a review, so it may match loosely. How a mod Stop block lands in the transcript is measured below. Must land before increment 4 of TRDD-RGF48XSW. The veto must ship together with mod text that orders the review fork on that path: every mod report and the self-review text say Do not spawn a review fork, while a gate that does not stand down demands one; the pre-3b setup code gave exactly this conflict of orders as its reason to strip the gate entries when the mod was installed. Measured 2026-11-28 on Claude Code 2.1.332 (probe probe-runner-f7zo1_zk, n=3 blocked turns, one session, a stand-in block text, one blocking plugin hook; transcript rows read from the probe capture files by the probe agent, the prompt-id logs read by the main agent): a mod Stop block lands inside the judged window as (A) a user row with isMeta true whose message.content is the string Stop hook feedback: plus a newline plus the block text, carrying the turn promptId, and (B) a system row, subtype stop_hook_summary, with the text in hookErrors and no promptId; neither row is in the transcript at the blocked stop (0/3), both are there at the next stop (3/3) and at the next UserPromptSubmit (2/2); the Stop prompt_id stays the same at the blocked stop and the next one (3/3). Built in the working tree, uncommitted: the reader veto (KEY_1 at a line start, KEY_2 anywhere after it) and the mod text that allows the one fork the gate asks for; the test title at src/test/reviewModLive.test.ts:137 was renamed. Still open: (1) the veto brings back only the coverage of the gate, which by the turn-protocol rule asks for a review fork only after file writes or a proposal, so an answer-only or read-only turn on this path still gets only the self-review; (2) the gate demand text and the user rule turn-protocol-and-review (with the mod installed, do not spawn review forks) still contradict the gate on a vetoed turn; (3) how Claude Code joins the texts of several blocking Stop hooks, and any label in front of the mod text, are not measured (a label on the same line would miss the veto); (4) the real self-review path (a store that refuses writes) has never run live.

## Approval log

- 2026-11-28T05:36:54+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Decisions

- 2026-11-28, owner, verbatim: «decide yourself on the other issues, but base your decisions on verified facts.» Decision of the main agent on open point (1), for 3b: accepted. Fact: decideGate (src/cli/reviewGate.ts) returns no demand for a turn with no work, so the gate has never asked a review fork for a turn that only answered; the veto is built to keep the gate from standing down on this path (checked by unit tests, not run live), which would keep the coverage the gate had before the mod, with the self-review request on top. Whether the gate should demand a fork for a vetoed turn with no work stays open: there is no data yet on why mod reviews fail in practice.
- 2026-11-28: the column testing means the code is committed (8625a039) with its unit tests and waits for the live check of TRDD-RGF48XSW increment 4; the veto has not run live.
- 2026-11-28, live check of TRDD-RGF48XSW increment 4 (report reports_dev/cheap-worker/20261128_230737+0100-gate-standdown-live.md; Claude Code 2.1.332; in each session a file write, then a one-word reply): with the mod 0.7.14 loaded from the installed package, the mod reviewed both turns and no review gate block and no review-supervisor line appeared in the pane captures; in a session started with --settings /tmp/rgf-nomod-settings.json, which sets CLAUDE_CODE_PLUGIN_DIRS to an empty folder (file contents checked by the main agent; no mod loaded; 8 stop hooks ran), the gate blocked the write turn with its Review gate demand and the session spawned the review fork. The veto path (a vetoed turn) has still not run live, so the column stays testing.
- 2026-11-28, observation, not diagnosed: in the main session of TRDD-RGF48XSW, the first prompt after a context compaction got the supervisor warning that 1 change in the turn had no adversarial review fork after it, while a review mod was active. Not attributed: that session started before the installed copy existed, so it ran the marketplace copy 0.7.10 or the clone copy, and before 0.7.14 the mod added a prompt.submit line only when a report waited (TRDD-RGF48XSW measured a line on 17 of 19 prompts before 0.7.14; the 2 without were typed while a turn ran); whether a compaction moves the judged turn out of the 4 MiB window or away from its prompt id is not checked.

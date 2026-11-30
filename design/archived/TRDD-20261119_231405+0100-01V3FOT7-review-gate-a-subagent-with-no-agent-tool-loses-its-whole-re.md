---
trdd-id: 01V3FOT7
title: review-gate a subagent with no Agent tool loses its whole report to the NO REVIEW POSSIBLE exit line (GitHub 24)
column: complete
status: archived
created: 2026-11-19T23:14:05+0100
updated: 2026-11-30T21:48:17+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-11-19T23:14:05+0100
---

# review-gate a subagent with no Agent tool loses its whole report to the NO REVIEW POSSIBLE exit line (GitHub 24)

Source: GitHub issue Emasoft/AgentlensPro 24, https://github.com/Emasoft/AgentlensPro/issues/24, opened 2026-10-18. Imported 2026-11-19 by owner order (every open GitHub issue becomes a TRDD).

## Approval log

- 2026-11-19T23:14:05+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-11-30T19:49:51+0100 — column → verify_assumptions. Verify the already shipped fix and current handback evidence without reconstructing the historical session.
- 2026-11-30T19:56:37+0100 — column → plan. Verification scope and already-shipped evidence defined; no new implementation planned.
- 2026-11-30T20:02:20+0100 — column → dispatch. Installed CLI controls confirmed; dispatching verification-only acceptance for the already shipped fix.
- 2026-11-30T20:16:38+0100 — column → dev. Running the verification-only closure plan for the shipped fix; no new runtime change.
- 2026-11-30T20:16:38+0100 — column → testing. Confirmed fix ancestry and the legacy capability guard. Check the two recorded execution outcomes separately.
- 2026-11-30T20:16:38+0100 — column → ai_review. Installed CLI controls and the separate live first handback support limited acceptance. Send the closure disposition to review; no historical-session replay is claimed.
- 2026-11-30T21:48:17+0100 — COMPLETE by main-agent@agentlenspro. Project main review accepts the shipped 2.35.0 fix based on the separate synthetic installed hook controls and the live first handback. The original reporter session was not replayed..

## Problem

Symptom: a subagent with no Agent tool (for example one with Bash, Read, Edit, Write and advisor) that writes files gets a SubagentStop REVIEW demand it cannot meet.
Its only exit, a final block reading REVIEW-GATE: NO REVIEW POSSIBLE, must be the last block, so the subagent's real report is replaced; the parent receives only that line and must resume the agent.
Frequency: on 2026-10-18, more than 20 completions across at least 10 subagents each needed a second round-trip; two returned the gate line even after being told to put their result first.
Repro: define a subagent with tools Bash, Read, Edit, Write only; spawn it to write one file outside /tmp, reports/ and *_dev/; its task notification then carries only the gate line.
Proposed fixes: exit cleanly when the subagent has no Agent tool, since the parent gate already demands a fork for its writes; or accept the exit line as the last line of the message; or append the exit line to the final message instead of requiring the whole block.

## Next action

Mod work, route to mods-expert-developer-agent. First check whether it still reproduces on agentlenspro-review-mod 0.4.x (TRDD-KZCSO0R2 moved the gate into a mod); if it does not, close this card citing the check.

## Related

Overlaps QQ2XIIZ6 (todo) and GI1LC8FX (todo, three gate rules with no failing test).
The links above come from board titles only; read each linked card before using it in a fix.

## Triage

2026-11-19T23:45+0100 mods-expert-developer triage (reports_dev/review-gate-issues/20261119-triage.md, code reading only, no probes): verdict in that report under this id. Repo mod source is 0.7.13, the installed mod 0.7.10; the cited behaviours were re-checked by grep in 0.7.10 (report header), the 320-line register.js diff was not read in full.

2026-11-30 — Verified on the installed npm CLI 2.35.0 with a synthetic Edit transcript: the scanner found the write, the legacy SubagentStop hook released fast-worker with exit 0 and empty stdout, and the general-purpose control returned a block naming the same Edit. src/cli/reviewGate.ts:1305–1335 checks capability before demanding a fork; e26d6a5f, 0ef011dd and 51615ecf are reachable from v2.35.0. This exercises the CLI, not the original reporter session or its parent notification. Separately, in a session with the inline mod 0.7.15 loaded, a restricted fast-worker that wrote a tracked TRDD returned its substantive result after review feedback without the legacy sentinel. No new implementation was needed for the checked paths.

## Acceptance

- [x] Current-mod handback check (2026-11-30): a fast-worker without Agent created project TRDD-P63VA5SH outside scratch. The inline mod reported a NIT-only review and no hold. The first completion notification contained the substantive result, with no legacy sentinel and no resume. The separate installed 2.35.0 CLI check and general-purpose control are in Triage. This does not reconstruct the historical session or identify which legacy hook ran on the live handback.

## Closure verification plan

Verification-only plan for the already shipped fix. (1) Check the three cited fixes are ancestors of v2.35.0 and the integration branch, and confirm the installed CLI version. (2) Feed the same synthetic Edit transcript to the installed scanner and legacy SubagentStop hook. Require scanner demand for the write, fast-worker exit 0 with empty stdout, and a general-purpose control that blocks on the same Edit. (3) Check the separately recorded current-mod first handback for substantive content without the sentinel or a resume. Treat the historic counts as reporter observations, not a replay, and do not infer which legacy hook ran during the live handback. (4) Present the evidence for review and complete through supported stages. Close GitHub 24 only with the two results stated separately. No new runtime change is planned.

---
trdd-id: BK16S9QA
title: Keep the janitor review exemption tied to the turn opener (GitHub 35)
column: backburner
status: tasked
created: 2026-11-30T15:45:03+0100
updated: 2026-11-30T16:33:10+0100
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
approval-datetime: 2026-11-30T15:45:03+0100
implementation-commits: [ce47364e97b3b779b7c51ff57066568014431ee7, 0744d760e2c2b25eba9f862487cb32dc7ecc1381]
release-via: publish
---

# Keep the janitor review exemption tied to the turn opener (GitHub 35)

## Evidence
https://github.com/Emasoft/AgentlensPro/issues/35

`agentlenspro-review-mod/hooks/register.js:1943-1950` overwrites the prompt on main UserPromptSubmit; the Stop and interrupted paths classify from that mutable text. Reporter correlated handbacks with reviewed heartbeat turns, but the exact event sequence was not reproduced locally. Related TRDD-IB3SE3R5 and TRDD-4BV8F9B9.
Local evidence: The scanner test file passed 233 tests; the mod significance file passed 40 with the production hook and rig copied byte-for-byte into the single-file fixture. Both UBS runs exited 0 (no critical findings). The older resolved CLI accepted the opt-in flag and omitted origin metadata. The fixture covers selected opener, subsequent handback, interrupted call and report preservation, including no captured submit prompt. This does not prove a live heartbeat plus handback, reload, or installed package behavior. Those checks and publication remain open; do not close GitHub #35.

## Acceptance
[ ] Real heartbeat opener stays exempt from measurement/review after a handback or reload, in both paths.
[ ] An ordinary turn with significant work is not exempt from janitor text delivered later.
[ ] Missing opener is not proof of janitor origin; preserve delivery of completed reports and pending blocks.
[ ] Record local acceptance and require verified publication before calling it shipped.

## Approval log

- 2026-11-30T15:45:03+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

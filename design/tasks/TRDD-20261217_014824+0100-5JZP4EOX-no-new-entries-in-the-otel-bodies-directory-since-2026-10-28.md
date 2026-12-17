---
trdd-id: 5JZP4EOX
title: No new entries in the otel-bodies directory since 2026-10-28
column: todo
status: tasked
created: 2026-12-17T01:48:24+0100
updated: 2026-12-17T13:24:52+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: spike
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-17T01:48:24+0100
---

# No new entries in the otel-bodies directory since 2026-10-28

Seen 2026-12-17 while measuring for TRDD-TCM9V573: the mtime of the otel-bodies directory in the live data dir is 2026-10-28, and a 180 s poll saw no new name. Not established whether raw body capture is off on purpose, redirected to another directory, or broken. Done when the cause is established read-only, and either recorded as intended or carded as a bug.

## Approval log

- 2026-12-17T01:48:24+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Finding 2026-12-17

- Likely cause, from the issue 57 scout: the data directory holds a DISABLED file armed 2026-10-27T11:35Z and the live alcore runs with --no-collection (ps, file text read directly), which stops raw body storage. The otel-bodies mtime of 2026-10-28 fits this. Not proven as the cause. Owner question: was DISABLED armed on purpose, and may it be lifted?

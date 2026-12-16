---
trdd-id: J63MSTH3
title: setupVerb virgin HOME test failed waiting 120 s for the alcore composition line
column: todo
status: tasked
created: 2026-12-17T00:30:02+0100
updated: 2026-12-17T00:30:02+0100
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
approval-datetime: 2026-12-17T00:30:02+0100
---

# setupVerb virgin HOME test failed waiting 120 s for the alcore composition line

Seen 2026-12-16 in the full test:unit run at 73634c1b (4034 passing, 1 failing). The test 'first run converges a virgin HOME' failed in awaitCompositionLine: no 'alcore: composition:' line in the server log within 120 s. Cause unknown: the server log was not read and the test was not rerun alone. Full output: reports_dev/prepush-20261216/unit.txt. Done when the cause is established and fixed, or shown to be host load with a discriminating run.

## Approval log

- 2026-12-17T00:30:02+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

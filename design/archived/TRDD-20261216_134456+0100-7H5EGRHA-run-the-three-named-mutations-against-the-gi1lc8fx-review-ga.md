---
trdd-id: 7H5EGRHA
title: Run the three named mutations against the GI1LC8FX review-gate tests
column: complete
status: archived
created: 2026-12-16T13:44:56+0100
updated: 2026-12-16T17:34:47+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: audit
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-16T13:44:56+0100
---

# Run the three named mutations against the GI1LC8FX review-gate tests

GI1LC8FX was closed on 2026-12-16 with three new tests passing, but its done condition also asks that each test go red under the mutation it names. Those mutations were not executed. Done when each of the three mutations named in TRDD-GI1LC8FX is applied in a scratch copy and its test fails. The read-only test also needs a row on a non-ephemeral path, since /tmp is exempt from arming.

## Approval log

- 2026-12-16T13:44:56+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-16T17:34:47+0100 — COMPLETE by main-agent@agentlenspro. Three mutations red on compiled output, plus a targeted mutant red at the new ls /Users/Shared row. Report reports_dev/7H5EGRHA/20261216-worker-report.md..

## Acceptance criteria

- [x] the three named mutations each turn a test red, with a no-arm row on a non-ephemeral path

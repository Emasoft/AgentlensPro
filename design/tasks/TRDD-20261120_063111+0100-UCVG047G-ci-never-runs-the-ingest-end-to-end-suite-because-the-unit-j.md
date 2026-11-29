---
trdd-id: UCVG047G
title: CI never runs the ingest end-to-end suite because the unit job builds no debug alcore or aldigest
column: backburner
status: tasked
created: 2026-11-20T06:31:11+0100
updated: 2026-11-20T06:31:11+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: infra
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-11-20T06:31:11+0100
---

# CI never runs the ingest end-to-end suite because the unit job builds no debug alcore or aldigest

Found 2026-11-20 while closing TRDD-EJDNNDY3. src/test/ingestEndToEnd.test.ts:81-86 marks its whole suite PENDING when the debug binaries ALCORE, ALDIGEST or MANIFEST are missing ('CI's unit job builds no Rust'). On main run 44676052072 both build-and-test legs listed its test 'AGENTLENS_INGEST=on: tap is ON, default sources, a hook event is spooled, ingest/ exists; stop reaps the child' as pending, so the CLI start path with a real alcore and aldigest is never exercised in CI. Next: decide whether build-and-test downloads a debug alcore plus aldigest from a build job, or the suite accepts the release alcore the job already stages (AGENTLENS_ALCORE, ci.yml:132) and a release aldigest; then make the suite run in CI and record its result.

## Approval log

- 2026-11-20T06:31:11+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

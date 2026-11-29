---
trdd-id: 409Z8F6H
title: README Docker examples pull the upstream image and mount the native server's data folder
column: dev
status: tasked
created: 2026-11-20T06:31:11+0100
updated: 2026-11-20T06:31:11+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: docs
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

# README Docker examples pull the upstream image and mount the native server's data folder

Found 2026-11-20 while preparing 2.34.1 (TRDD-A88PF0WA). README.md lines 617 and 623-625 ran 'agentlens/agentlens', the upstream image, not ghcr.io/emasoft/agentlenspro; lines 231-238 and 617-625 bind-mounted ~/.agentlens (Windows: $env:USERPROFILE\.agentlens), the data folder a native AgentlensPro server owns, while exactly one server may own a data folder (CLAUDE.md Operations, pid_lock.rs). Fix in progress by a worker: named volume agentlenspro-data, the published image, a 'do not mount ~/.agentlens' paragraph, and a CHANGELOG Fixed bullet. Acceptance: grep for 'agentlens/agentlens', '-v ~/.agentlens' and 'USERPROFILE' in README.md prints nothing; the diff reads clean (no duplicate blank lines); CHANGELOG names this card.

## Approval log

- 2026-11-20T06:31:11+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

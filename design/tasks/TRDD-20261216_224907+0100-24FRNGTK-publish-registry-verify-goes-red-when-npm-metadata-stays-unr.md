---
trdd-id: 24FRNGTK
title: Publish registry verify goes red when npm metadata stays unreadable for the whole retry budget
column: todo
status: tasked
created: 2026-12-16T22:49:07+0100
updated: 2026-12-16T22:49:07+0100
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
approval-datetime: 2026-12-16T22:49:07+0100
---

# Publish registry verify goes red when npm metadata stays unreadable for the whole retry budget

Publish run 48025115226 (2.37.0) failed at the step Verify the REGISTRY tarball: dist.integrity was unreadable and the tarball download unavailable for the whole retry budget, after npm had accepted the package (reported by the 2026-12-16 testing audit; read that run's log first). TRDD-JX7DI01O, closed on the 2.37.2 run, assumed the metadata is live within seconds. Done when a valid publish with slow registry propagation does not end red, or the red run tells the operator how to verify later, with the step executed against stubs for that case.

## Approval log

- 2026-12-16T22:49:07+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

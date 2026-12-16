---
trdd-id: 3OYGQR6X
title: jr-pkg-guard reads a shell redirect after pnpm install as a package name
column: todo
status: tasked
created: 2026-12-16T21:32:58+0100
updated: 2026-12-16T21:32:58+0100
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
approval-datetime: 2026-12-16T21:32:58+0100
---

# jr-pkg-guard reads a shell redirect after pnpm install as a package name

Seen 2026-12-16. A command running pnpm install --frozen-lockfile with output redirected to a file was refused: the guard took the redirect operator for an npm package that does not exist on the registry. The same install without the redirect ran.

## Approval log

- 2026-12-16T21:32:58+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

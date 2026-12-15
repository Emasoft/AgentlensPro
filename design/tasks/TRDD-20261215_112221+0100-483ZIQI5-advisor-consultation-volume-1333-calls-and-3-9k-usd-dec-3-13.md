---
trdd-id: 483ZIQI5
title: Advisor consultation volume - 1333 calls and 3.9k USD Dec 3-13 from workers and main sessions
column: todo
status: tasked
created: 2026-12-15T11:22:21+0100
updated: 2026-12-15T11:22:21+0100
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
approval-datetime: 2026-12-15T11:22:21+0100
---

# Advisor consultation volume - 1333 calls and 3.9k USD Dec 3-13 from workers and main sessions

Found 2026-12-15. The advisor tool forwards the whole conversation to Fable uncached (all 1333 iterations cache_read 0; 324.9M input tokens). In the ipazia window: 445 calls and 1273 USD, 251 calls from sonnet-worker (583 USD), 126 from main sessions (512 USD). The fable-advisor plugin injects a worker policy (verification review before finishing a change, consult after two failed attempts) and a SubagentStop hold. Owner decision needed: cap, scope or disable advisor use by subagents; the plugin is not owned by Emasoft so no upstream post. Evidence: q14-advisor-by-agenttype.sql, 20261215_fable-advisor-policy.md when delivered.

## Approval log

- 2026-12-15T11:22:21+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

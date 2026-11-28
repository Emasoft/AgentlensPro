---
trdd-id: O7Y8WD4V
title: Review mod deactivation only by a deliberate user action, and discouraged
column: design
status: tasked
created: 2026-11-28T06:59:53+0100
updated: 2026-11-28T07:11:05+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-11-28T06:59:53+0100
---

# Review mod deactivation only by a deliberate user action, and discouraged

Owner order 2026-11-28, verbatim: «the review mod must always be installed and active. only the user can deactivate it deliberately via the dashboard or some explicit cli commands. but it must be discuraged.» Earlier owner orders, verbatim as quoted in TRDD-RGF48XSW: «it must NEVER BE STOPPED OR BYPASSED, no matter what» (2026-09-03) and «the disabled state should never disable the adversarial review hook!» (2026-11-03). Work: (1) list every code path that removes the review mod from env.CLAUDE_CODE_PLUGIN_DIRS or keeps it from loading (the users of PLUGIN_DIRS_KEY in src/cli/hookInstall.ts, src/cli/setup.ts, src/cli/autoSetup.ts, the disabled state, the foreign-telemetry branch, the uninstall-hooks flag), each read in the code; (2) every path that is not a deliberate user action keeps the mod installed; (3) each deliberate CLI path warns that it turns off the adversarial review and needs an explicit confirmation flag; (4) a dashboard control, if one is added, carries the same warning. Comes after the foreign-telemetry commit of TRDD-RGF48XSW, which puts the mod step in the foreign branch.

## Approval log

- 2026-11-28T06:59:53+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

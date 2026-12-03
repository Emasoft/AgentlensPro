---
trdd-id: ETE5V64J
title: Every agentlenspro build rewrites CLAUDE_CODE_PLUGIN_DIRS to its own review-mod path on non-setup verbs
column: backburner
status: tasked
created: 2026-12-03T18:27:25+0100
updated: 2026-12-03T18:27:25+0100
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
approval-datetime: 2026-12-03T18:27:25+0100
---

# Every agentlenspro build rewrites CLAUDE_CODE_PLUGIN_DIRS to its own review-mod path on non-setup verbs

Observed 2026-12-03: node standalone/cli.js pricing-sync --dry-run (repo bundle) printed 'restored review mod' and rewrote ~/.claude/settings.json env.CLAUDE_CODE_PLUGIN_DIRS from the homebrew path to the repo path; within 35 s the homebrew build wrote its own path back (backups settings.json.agentlens-bak-20261203_143219909260-97451 and -143254614661-7874). Under an isolated HOME the same verb ran a first-run setup that wrote settings.json. A --dry-run verb must not write user settings, and two installs must not fight over one key. The repair is the review-mod install path covered by src/test/reviewModInstall.test.ts. Observed only on pricing-sync; other verbs not tested.

## Approval log

- 2026-12-03T18:27:25+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

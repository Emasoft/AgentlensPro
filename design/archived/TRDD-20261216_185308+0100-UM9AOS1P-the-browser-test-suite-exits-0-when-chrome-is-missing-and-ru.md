---
trdd-id: UM9AOS1P
title: The browser test suite exits 0 when Chrome is missing and runs no tests
column: complete
status: archived
created: 2026-12-16T18:53:08+0100
updated: 2026-12-16T22:06:55+0100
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
approval-datetime: 2026-12-16T18:53:08+0100
---

# The browser test suite exits 0 when Chrome is missing and runs no tests

Seen 2026-12-16 in a pre-push run. pnpm run test:browser printed 'SKIPPED - no Chrome/Chromium executable found' and '0 passing', and exited 0, so a caller reading the exit code records the browser tests as passed. Done when a skipped run is distinguishable from a passing one by exit code or the pre-push check reports it.

## Approval log

- 2026-12-16T18:53:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-16T22:06:55+0100 — COMPLETE by main-agent@agentlenspro. 0aaca7f8 adds the failure; both outcomes run on a Chrome-less host, see reports_dev/UM9AOS1P/20261216-report.md.

## Acceptance criteria

- [x] test:browser exits non-zero without Chrome, and exits 0 only with AGENTLENS_REQUIRE_BROWSER=0

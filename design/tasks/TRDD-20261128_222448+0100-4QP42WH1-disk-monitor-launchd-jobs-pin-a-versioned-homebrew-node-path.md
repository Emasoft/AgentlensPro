---
trdd-id: 4QP42WH1
title: disk-monitor launchd jobs pin a versioned Homebrew node path and stop at the next node upgrade
column: backburner
status: tasked
created: 2026-11-28T22:24:48+0100
updated: 2026-11-28T22:24:48+0100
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
approval-datetime: 2026-11-28T22:24:48+0100
---

# disk-monitor launchd jobs pin a versioned Homebrew node path and stop at the next node upgrade

Found 2026-11-28 during TRDD-RGF48XSW increment 4. diskMonitorInstall in src/cli/diskLaunchd.ts writes process.execPath into both launchd plists. Under Homebrew that is the versioned Cellar path (/opt/homebrew/Cellar/node/VERSION/bin/node). After a node upgrade that path is gone and launchd cannot start the jobs: on the machine of the deploy the walk job had last exit 78 while its plist named /opt/homebrew/Cellar/node/26.12.1_1/bin/node, which no longer existed. daemonInstall in src/cli/serverControl.ts follows the same pattern (not checked). Fix to decide: write a node path that survives an upgrade (for example the node on PATH when it resolves to process.execPath), or have setup and the launch check re-run disk-monitor install when the plist node path is missing.

## Approval log

- 2026-11-28T22:24:48+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

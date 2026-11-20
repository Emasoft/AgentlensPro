---
trdd-id: VXVBTKQI
title: Release 2.34.1 with the MCP SDK dev move, the container bodies-dir fix and the README Docker fix
column: dev
status: tasked
created: 2026-11-20T06:37:47+0100
updated: 2026-11-20T06:37:47+0100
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
approval-datetime: 2026-11-20T06:37:47+0100
---

# Release 2.34.1 with the MCP SDK dev move, the container bodies-dir fix and the README Docker fix

Owner authority: 'i remember telling to publish whenever you want, and to deploy the most up to date version so it can be used. also the updates must trigger the updates of all installed extensions and hooks in claude.' and 'remember to update the changelog, the readme, and any documentation or --help page before publishing.' Content: TRDD-87HO5IFJ (merged 45cd3fdb), TRDD-A88PF0WA (Dockerfile CMD mkdir), TRDD-409Z8F6H (README). Route (advisor 2026-11-20): one release PR from branch release/2.34.1, merged by GitHub with its checks green; nothing pushed straight to main; after the merge, merge origin/main into local main. Checklist: (1) CHANGELOG: README bullet cites TRDD-409Z8F6H; [Unreleased] becomes [2.34.1] with the release date; the 2.34.0 heading date becomes 2026-11-20 (registry time 2026-11-20T02:34:38Z, 03:34 +0100). (2) package.json version 2.34.1, scripts/stamp-surfaces.js run, check-stamps passes. (3) Docker parse check of the new CMD line: a throwaway Dockerfile with the same CMD line is built and docker inspect .Config.Cmd equals sh, -c and the tested string. (4) the compile script passes. (5) pack the tarball, install it with omit=dev and ignore-scripts in a builds_dev dir, run offline CLI verbs; the MCP SDK is absent and the CLI works without it. (6) release PR CI green, GitHub merge, tag v2.34.1 on the merge commit, publish.yml and docker.yml green. (7) post-publish: registry _npmUser shows trustedPublisher and attestations exist; the publish run's registry-tarball step log is saved for TRDD-JX7DI01O; the published 2.34.1 image is probed for TRDD-A88PF0WA box 2; the global install of agentlenspro 2.34.1 is updated and its first run updates the installed extensions. The collector stays disabled (owner decision 'Fix memory first').

## Approval log

- 2026-11-20T06:37:47+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

---
trdd-id: VXVBTKQI
title: Release 2.34.1 with the MCP SDK dev move, the container bodies-dir fix and the README Docker fix
column: dev
status: tasked
created: 2026-11-20T06:37:47+0100
updated: 2026-11-20T06:53:22+0100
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

## Process log

2026-11-20: basis for the 2.34.0 date change: tag v2.34.0 has tagger date 2026-11-20 02:08:01 +0100 on commit 7edd1f25 (2026-11-20 02:07:49 +0100), and the registry time is 2026-11-20T02:34:38Z, so 2026-11-19 in the CHANGELOG heading was wrong. Review answers: the release worker was told to pack with the repo path as argument and to run every installed-CLI verb under env -i with a throwaway HOME and data dir, and to check the real ~/.claude stamp read-only if any verb ran before that. Dockerfile and README were committed (4a390a4a) before the worker's CHANGELOG, package.json and stamp edits; CHANGELOG's earlier Fixed entries go into the release commit with the version heading.
2026-11-20 06:5x BLOCKER check (harness review of the prep worker: its first installed-CLI verb ran first-run setup and started an alcore, pid 50357, on 4318/3000/4316; the reviewer says the running alcore and helper were the REPO's bin-native and standalone/cli.js, not the installed tarball). Checked by the main agent, read-only: no 'alcore serve' process in a ps snapshot; real ~/.claude/settings.json mtime Nov 20 03:45 (before the task); real ~/.claude/skills/agentlenspro-diagnostics/SKILL.md still stamped 2.34.0; ~/.agentlens/DISABLED (Oct 27) and NO_REVIVE (Nov 18) still present; nothing in ~/Library/LaunchAgents newer than the release card. Not attributed: real ~/.agentlens/.daemon-revive.lock (06:48) and disk.duckdb (06:45) changed during the task; the status-line and hook paths write them routinely, so the worker is not shown to be the writer. OPEN before tagging: item 5 is NOT passed: help search exit 64 (wrong verb), last-compact and cache-state exit 2; which copy of the CLI ran is unproven; redo with a verb that is read-only and an explicit path into builds_dev/rel-2341/install, and inspect builds_dev/rel-2341/home (Library, .agentlens) for leftovers.
2026-11-20 07:2x item 5 settled by the main agent. node builds_dev/rel-2341/install/node_modules/agentlenspro/standalone/cli.js --version under env -i HOME=builds_dev/rel-2341/home PATH=/usr/bin:/bin: exit 0, prints 2.34.1; a ps snapshot after it shows no alcore server (the only pattern match was the shell running the check). The tarball's alcore printing 2.34.0 is the stale LOCAL build: alcore version prints server_stats::package_version(), which is include_str! of package.json at compile time (rust-core/crates/agentlens-core/src/server_stats.rs:76-82), so CI's build from the tagged tree embeds 2.34.1. Post-publish check added: the PUBLISHED alcore must print 2.34.1. Real ~/.agentlens/.daemon-revive.lock holds epoch 1795153877 (06:51:17 +0100), written after the worker's alcore exited (06:44:26) with no server running since, so its writer is the machine's own hooks, not the worker. Throwaway home holds only Python bytecode cache and a .agentlens data dir; no LaunchAgent, no process. Worker review findings: 1 settled here; 2 fixed (both old reports start with a SUPERSEDED line, read); 3, 4, 5 disclosed in the worker's final message (pid 7242 is the real pre-existing disk-sample; kill 50357 hit an exited pid; compile ran its own guard and stamp tests); 6: publish.yml:360 records that the CI package job's clean tree has no bin-native/ and :497 fails the run unless the published tarball carries exactly 16 bin-native files, so the 9 stale local backups cannot ship from CI; 7 accepted (the throwaway HOME did not isolate PATH-resolved hooks).

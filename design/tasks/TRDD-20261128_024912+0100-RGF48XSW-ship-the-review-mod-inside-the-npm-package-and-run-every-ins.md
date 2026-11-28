---
trdd-id: RGF48XSW
title: Ship the review mod inside the npm package and run every install from the installed package, not the dev clone
column: todo
status: tasked
created: 2026-11-28T02:49:12+0100
updated: 2026-11-28T02:53:05+0100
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
approval-datetime: 2026-11-28T02:49:12+0100
---

# Ship the review mod inside the npm package and run every install from the installed package, not the dev clone

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-11-28
- Owner orders, verbatim, 2026-11-28: «AgentLensPro is installed in the npm cache, not in this folder. this folder we are using to develop it is a temporary clone of the github repo. it will go away. i hope you configured the package and the installs to be relative to ther actual npm package installed.» «fix those mess you made. you know how a proper npm package should be, right? so fix all yourself. this is not a plugin and not a marketplace. the extensions are installed from the npm package after the install on the user system, and at the first execution (if i remember correctly) to avoid using the npm post install scripts (bcause they are prone to be exploited).» «be careful when checking the installed extensions. we often edited them in place (hooks, agents, skills, etc) so they may have drifted from the original ones in the project folder. compare them before deciding which to keep.»
- Found 2026-11-28: the global agentlenspro is an npm link to the dev clone (/opt/homebrew/lib/node_modules/agentlenspro -> the clone); every settings hook, the status line, the running alcore (bin-native and --media-dir) and the two launchd jobs com.agentlens.disk-walk and com.agentlens.disk-sample (absolute path to the clone's standalone/cli.js) run from the clone. agentlenspro-review-mod is installed from the GitHub marketplace emasoft-plugins (cache 0.7.10), while its source in the repo is 0.7.13. CLI paths resolve from __dirname (findMediaDir, alcoreBin, cliJsPath, findPackageRoot), so a real install is package-relative; ~/.agentlens/bin does not exist.
- Plan, one increment at a time, each committed and reviewed:
  1. Compare every installed extension (skills, agents, mod, hooks) with the repo, and port every installed-newer hunk into the repo before anything runs installSkill or installAgents (they overwrite on a byte difference). Run agentlenspro setup --dry-run before any real setup.
  2. TRDD-19GRY114: move the alcore.* backups out of bin-native into builds_dev, and make check-dist-contents fail on any other bin-native path.
  3. Ship the mod in the package: explicit subpaths of agentlenspro-review-mod in package.json files (no tests/, no tsconfig.json); check-dist-contents asserts them. A first-run step (ensureInstalled and setup, never a postinstall script) puts the installed package's mod directory into CLAUDE_CODE_PLUGIN_DIRS in the settings env through safeConfigEdit, and follows a package move or upgrade. reviewModInstalled() must detect it, or setup re-adds the command-hook review entries and the review runs twice. --uninstall-hooks removes it. Mechanism measured 2026-11-28 on Claude Code (report reports_dev/sonnet-worker/20261128_025027+0100-plugindirs-probe.md): CLAUDE_CODE_PLUGIN_DIRS loads the mod as <name>@inline from the process environment, from a --settings file, and from the env block of settings.json in an isolated CLAUDE_CONFIG_DIR; the real ~/.claude/settings.json was not measured; project .claude/settings.json did not load it (cause unknown).
  4. Move this machine off the link: build, npm pack, check-dist-contents against the tarball, npm install -g of the tarball, agentlenspro setup, disk-monitor install, server restart, and uninstall agentlenspro-review-mod@emasoft-plugins so the mod loads only once. Verify that readlink of the command no longer points into the clone. Hook changes need a Claude Code restart.
- Unpushed work that dies with the clone (2026-11-28, after git fetch --prune): 41 commits on 14 local branches are not reachable from any remote-tracking ref (main 7, fix/7yp-1a-followups 15, feat/duckdb-is-the-memory 13, fix/review-gate-loop 6, fix/drop-mcp-sdk-runtime-dep 4, and 1 or 2 each on the rest); feat/rbbex59r-c2 has 0 (its commits are reachable from a remote-tracking ref); 54 stashes and 838 worktrees exist only in the clone, contents not checked; tag v2.34.1 is not on origin, and pushing it starts the npm publish workflow. Pushing needs the owner's word.

## Approval log

- 2026-11-28T02:49:12+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

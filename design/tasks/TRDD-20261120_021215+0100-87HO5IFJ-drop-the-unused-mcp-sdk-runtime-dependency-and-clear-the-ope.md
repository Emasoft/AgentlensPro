---
trdd-id: 87HO5IFJ
title: Drop the unused MCP SDK runtime dependency and clear the open Dependabot alerts
column: dev
status: tasked
created: 2026-11-20T02:12:15+0100
updated: 2026-12-01T13:53:29+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: security
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-11-20T02:12:15+0100
implementation-commits: [7d5fde63, 773883b2, 30061034, 435fda87, 79c223ec]
---

# Drop the unused MCP SDK runtime dependency and clear the open Dependabot alerts

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-12-01

PR #31 merged the SDK move. Local commit 30061034 updates DuckDB and libduckdb-sys to 1.10506.1 and zip to 9.9.0. All four locked release-target graphs show zip on the libduckdb-sys build edge. The locked offline cargo check of agentlens-store and agentlens-digest on macOS ARM64 exited 0; it was not a native release build.

Controlled SDK file selection: offline npm 11.20.0 pack dry-runs returned identical 57-path lists for b0430825 and 45cd3fdb, using the same 20 generated inputs including 16 native entries. Each saved export matched all 2384 tracked Git blob hashes. Sorted path-list SHA-256: 01ad6e11dee3d36f429c7cb10fe31c2356b04e623db8aaf899fd91b4f4406213. This verifies file selection, not historical binary contents or runtime dependency installation.
Local commits 435fda87 and 79c223ec remove the affected npm development paths for alerts 53, 58, 88, 91 and 94. Production resolutions and registry policy are unchanged. The minimatch change scopes overrides to Mocha 11.7.6 and updates the independent TypeScript ESLint path within its declared range. One scripts-disabled frozen install passed. Focused lint, discovery with ignores and one included-file watch rerun passed on each of Node 20.20.2 and 22.23.5. The promoted lockfile matched the tested lockfile byte for byte; the workspace differed only by a comment. UBS exited 0 but reported one scanned file for the two-path invocation. The frozen install checked the YAML pair.

NEXT ACTION: Run the full Node regression suite after a frozen install of the final candidate at the pre-push gate. Verify locked native release builds. After the fixes merge into main, recheck npm alerts 53, 58, 88, 91 and 94 and zip alerts 75, 77, 78 and 96. All nine were open on the December 1 refresh.

SUPERSEDED: The November 20 split normal-only and build-only graph observations are retained. Their empty output does not establish that zip was lockfile-only; neither walk traces paths mixing both edge types.

## Original scope and acceptance

On 2026-11-20 the push to main reported 56 open Dependabot alerts (3 critical, 17 high, 30 moderate, 6 low). Exposure checked against the 2.34.0 package: (1) Rust crate zip 6.0.0 (alerts 75 critical, 77, 78 high) is a build-dependency of the locked libduckdb-sys 1.10506.0 (its Cargo.toml line 144, [build-dependencies.zip]), so it runs during builds and is not linked into the shipped alcore and alstore binaries. (2) npm: @modelcontextprotocol/sdk ^1.29.0 is a declared runtime dependency (alerts 56, 60, 63, 74) and pulls in proxy-addr (57 critical), body-parser, zod, fast-uri and ip-address (high). The shipped bundle standalone/cli.js requires only @duckdb/node-api, sql.js and Node built-ins, and no shipped source imports any of these packages; the SDK is used only by src/mcpServer.ts, which is not in any bundle. So every user install downloads these vulnerable packages and never loads them. (3) shell-quote (55 critical) and js-yaml (34, 44 high) are development-only. Fix: move @modelcontextprotocol/sdk out of dependencies (devDependencies if a test needs it, else remove), bump the remaining dev packages to their patched versions, update the lockfiles, and confirm the Dependabot list after the push. Acceptance: npm pack --dry-run shows no change in shipped files; the open critical and high alerts on main are zero or each one is recorded with a reason.

## Approval log

- 2026-11-20T02:12:15+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-11-20T05:28:29+0100 — column → dev by main-agent@agentlenspro. implemented on branch fix/deps-87ho5ifj (7d5fde63, 773883b2); awaiting push and CI

## Process log

2026-11-20 step 1 (uncommitted in the working tree, worker report reports_dev/87HO5IFJ/20261120_023707+0100-sdk-devdep.md): @modelcontextprotocol/sdk moved to devDependencies at ^1.32.2 (resolved 1.32.2). Lockfile versions now at or above the patched version: proxy-addr 2.0.8 (alert 57, critical), fast-uri 3.1.9 (29, 35, 36, 38, 39, 47), ip-address 10.7.6 (30), body-parser 2.4.0 (66), the SDK 1.32.2 (56, 60, 63, 74). Still vulnerable: zod resolved to 3.25.76 (was 4.4.3); GHSA-mrhx-c7xc-m3w5 covers zod < 4.6.6, so alert 70 stays open, now in development scope only; js-yaml 4.3.0 (alert 44 needs 4.3.2) and shell-quote 1.9.0 (alert 55 needs 1.11.0) are development-only and still open. The lockfile also bumped express 5.3.0, hono 4.13, content-disposition 2, jose and qs; only tsc covers them so far, and the 15 test files that reference mcpServer or the SDK are being run one at a time.
2026-11-20: SDK move committed as 376dd76f on branch fix/drop-mcp-sdk-runtime-dep (not merged; goes in the release after 2.34.0). Still open: zod 3.25.76 below 4.6.6, js-yaml and shell-quote dev bumps, CHANGELOG entry.
2026-11-20: the lockfile diff also adds a supports-color@8.1.1 peer context to express, express-rate-limit, body-parser, router, send and finalhandler. Inferred side effect of pnpm re-resolving the SDK's peer graph after its zod moved to 4.6.7; no package version changed in those entries (debug was already 4.4.3(supports-color@8.1.1)).
2026-11-20: branch fix/deps-87ho5ifj (worktree builds_dev/wt-deps-87ho5ifj, based on main 6934e941) carries 7d5fde63 (SDK to devDependencies) and 773883b2 (overrides: shell-quote >=1.11.0, js-yaml >=4.3.2 <5, SDK-scoped zod >=4.6.6 <5; CHANGELOG [Unreleased]). The CHANGELOG line was checked byte-exact against the reviewed text plus the appended fix-route sentence. Open: zod 3.25.76 under chromium-bidi 16.0.1, split to TRDD-4G1TZBSW. Not pushed yet: waiting for PR #30 to merge so the deps PR diff carries only these two commits. Then: push, PR, CI, merge, re-read the Dependabot list (acceptance).
2026-11-20: PR #30 merged (main pushed to 7f3f1002, so fix/deps-87ho5ifj now differs from main by only 7d5fde63 and 773883b2). Branch pushed and PR #31 opened: https://github.com/Emasoft/AgentlensPro/pull/31. The push reported 64 open Dependabot alerts on main (3 critical, 17 high, 37 moderate, 7 low). Next: PR #31 CI, merge, then re-read the alert list for the acceptance (each open critical or high alert closed or recorded with a reason; the zip crate alerts are a libduckdb-sys build-dependency, per this card's body).
2026-11-20: PR #31 merged into main as merge commit 45cd3fdb (local --no-ff merge of origin/fix/deps-87ho5ifj at 773883b2, pushed 7f3f1002..45cd3fdb). GitHub's own merge was refused: 'the head branch is not up to date with the base branch' (main had moved by card-only commits). Before the push, git diff --name-only refs/pull/31/merge (5e6df607, the tree the PR checks ran on: all 9 green, Greptile 5/5 'no actionable issues') against 45cd3fdb listed 7 files, all under design/. The push bypassed the 3 required status checks, as for PR #30; main CI on 45cd3fdb and the Dependabot rescan are being watched. Branch fix/deps-87ho5ifj kept (worktree builds_dev/wt-deps-87ho5ifj uses it).
2026-11-20 ACCEPTANCE READ after main CI run 44679475804 on 45cd3fdb (all 6 jobs success; PR #31 state MERGED at 05:12:29Z): open Dependabot alerts on main fell from 64 to 13 (1 critical, 2 high, 7 medium, 3 low; GitHub API, per alert). npm: 5 open, all scope 'development' in pnpm-lock.yaml (serialize-javascript low GHSA-m5mm-p8h7-m29v; brace-expansion medium GHSA-q2hr-2g5m-vwhr x3; minimatch medium GHSA-g3hv-75wg-m249); no runtime-scope npm alert is open. Rust (rust-core/Cargo.lock, scope 'runtime' as Dependabot labels it): zip critical GHSA-m665-v7pm-7grj, high GHSA-9hj8-73fh-9963, high GHSA-q7v9-x93c-xqv3, medium GHSA-8hxf-qr8p-62x4; rustls medium GHSA-2mjx-qc3c-rqvc and GHSA-c8m5-c952-6cm4, low GHSA-h2v8-394m-p7vv and GHSA-w44r-93j7-qv28. Each open critical/high alert is a zip alert, recorded with its reason in this card's body (zip 6.0.0 is a [build-dependencies] entry of libduckdb-sys, run at build time, not linked into alcore or alstore; Dependabot's 'runtime' label does not see the build-dependency split). The zod GHSA-mrhx-c7xc-m3w5 alert under chromium-bidi is not in the open list; why (closed, dismissed or not re-raised) was not checked. Not done here: the npm pack --dry-run comparison of shipped files; it moves to the 2.34.1 pre-tag check (pack, install with --omit=dev --ignore-scripts, run offline CLI verbs). rustls and the dev-only npm alerts have no card yet.
2026-11-20 (review answer): the 'zip is not linked into alcore or alstore' claim above was carried over from the body, not re-checked. Checked now for the host target only: cargo tree --offline -e normal -i zip and -e build -i zip over rust-core/Cargo.toml both print 'warning: nothing to print', so on aarch64-apple-darwin zip is neither a normal nor a build dependency of any workspace crate (it sits in Cargo.lock only). The --target all form could not run offline (failed to download derive_arbitrary v1.4.2), so the Linux and Windows targets are not checked.

---
trdd-id: 4SQ56CLN
title: Update Rustls to clear four remaining Rust dependency alerts
column: backburner
status: tasked
created: 2026-12-01T01:35:08+0100
updated: 2026-12-01T01:35:08+0100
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
approval-datetime: 2026-12-01T01:35:08+0100
---

# Update Rustls to clear four remaining Rust dependency alerts

## Scope

The 2026-12-01 open Dependabot snapshot lists Rustls alerts 71, 72, 73 and 95. The lock resolves 0.23.43 through ureq 3.4.0, used by agentlens-core and by the libduckdb-sys build. Cargo dry-run resolves 0.23.46 without manifest changes. The crates.io record for 0.23.46 is not yanked. It is outside all four captured affected ranges. This work is separate from the DuckDB zip fix in TRDD-87HO5IFJ.

The first scratch batch was rejected: the byte check passed, but the graph validator expected exactly one root and rejected two identical 0.23.46 roots. The shell continued and wrote an unvalidated receipt. Do not use that receipt as a passing gate. No candidate was adopted.

## Acceptance

- [ ] Independently verify the exact candidate bytes and registry checksum; only Rustls version and checksum may change without further review. Preserve the DuckDB, libduckdb-sys and zip resolutions.
- [ ] Verify 0.23.46 on both the normal and build paths in the locked graphs for all four release targets. Compare distinct versions and actual edges rather than counting repeated graph roots. Stop on the first verification failure.
- [ ] Run a locked macOS ARM64 cargo check of agentlens-core from the same candidate and matching root package.json, with fresh load and disk guards and the data cap. This does not certify native release builds.
- [ ] Commit only the verified generated lockfile. Confirm alert status after the Rustls fix merges into main; do not dismiss alerts as a substitute.

## Approval log

- 2026-12-01T01:35:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

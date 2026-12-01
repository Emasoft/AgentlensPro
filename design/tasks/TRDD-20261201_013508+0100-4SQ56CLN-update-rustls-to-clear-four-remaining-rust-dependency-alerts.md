---
trdd-id: 4SQ56CLN
title: Update Rustls to clear four remaining Rust dependency alerts
column: dev
status: tasked
created: 2026-12-01T01:35:08+0100
updated: 2026-12-01T02:55:49+0100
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
implementation-commits: [307cf24a7b6203eed5abda73e91efee8adfc5ede]
---

# Update Rustls to clear four remaining Rust dependency alerts

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-12-01

The first scratch batch remains failed. An independent comparison verified Cargo-generated blob 1cf48bbf2e89c72e22cf47284520b4ce83943ca2: only the Rustls version and crates.io checksum change. Four locked release-target graphs independently verified 0.23.46 through ureq on the agentlens-core normal and libduckdb-sys build paths. A locked offline cargo check of agentlens-core on macOS ARM64 exited 0. No native release builds or alert closure are claimed.

NEXT ACTION: Rustls 0.23.46 is committed locally in 307cf24a. Verify locked native release builds before tagging. Recheck alerts 71, 72, 73 and 95 after the Rustls fix merges into main; do not dismiss them.

## Adoption plan

Check that the tracked lock remains the DuckDB update from 30061034 and that the candidate matches the verified blob above. Replace only the Rustls version and checksum with the exact generated lines. Stop if the resulting hash differs, any other tracked file changes, or the whitespace check fails. Commit the lockfile separately. Native release builds must use the reviewed lock. Recheck alerts 71, 72, 73 and 95 after this Rustls update merges into main; do not dismiss them.

## Scope

The 2026-12-01 open Dependabot snapshot lists Rustls alerts 71, 72, 73 and 95. The lock resolves 0.23.43 through ureq 3.4.0, used by agentlens-core and by the libduckdb-sys build. Cargo dry-run resolves 0.23.46 without manifest changes. The crates.io record for 0.23.46 is not yanked. It is outside all four captured affected ranges. This work is separate from the DuckDB zip fix in TRDD-87HO5IFJ.

The first scratch batch was rejected: the byte check passed, but the graph validator expected exactly one root and rejected two identical 0.23.46 roots. The shell continued and wrote an unvalidated receipt. Do not use that receipt as a passing gate. No candidate was adopted.

## Acceptance

- [x] Independently verify the exact candidate bytes and registry checksum; only Rustls version and checksum may change without further review. Preserve the DuckDB, libduckdb-sys and zip resolutions.
- [x] Verify 0.23.46 on both the normal and build paths in the locked graphs for all four release targets. Compare distinct versions and actual edges rather than counting repeated graph roots. Stop on the first verification failure.
- [x] Run a locked macOS ARM64 cargo check of agentlens-core from the same candidate and matching root package.json, with fresh load and disk guards and the data cap. This does not certify native release builds.
- [ ] Commit only the verified generated lockfile. Confirm alert status after the Rustls fix merges into main; do not dismiss alerts as a substitute.

## Approval log

- 2026-12-01T01:35:08+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-01T01:53:25+0100 — column → design. Recorded exact adoption scope and verified assumptions
- 2026-12-01T01:53:26+0100 — column → design_ai_review. Design and stop conditions ready for review
- 2026-12-01T02:13:31+0100 — column → todo by main-agent@agentlenspro. Standalone design review accepted exact lock-only adoption
- 2026-12-01T02:13:31+0100 — column → verify_assumptions by main-agent@agentlenspro. Verify pinned candidate evidence before implementation
- 2026-12-01T02:13:32+0100 — column → plan by main-agent@agentlenspro. Independent exact-byte comparison, four target graphs and scoped host check recorded
- 2026-12-01T02:13:32+0100 — column → dispatch by main-agent@agentlenspro. Exact lock-only plan and failure guards are recorded on this card
- 2026-12-01T02:13:32+0100 — column → dev by main-agent@agentlenspro. Self-assigned exact generated lockfile adoption

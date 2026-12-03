---
trdd-id: 19GRY114
title: Local npm pack ships stale alcore backup binaries from bin-native
column: backburner
status: tasked
created: 2026-11-20T06:53:31+0100
updated: 2026-12-01T11:06:22+0100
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
approval-datetime: 2026-11-20T06:53:31+0100
---

# Local npm pack ships stale alcore backup binaries from bin-native

Found 2026-11-20 during the 2.34.1 release prep (TRDD-VXVBTKQI, report reports_dev/VXVBTKQI/20261120_070500+0100-prep-v2.md). package.json files lists bin-native/ as a directory, so npm pack from a dev checkout ships every file in it: the local pack was 191,406,817 bytes with 13 bin-native entries, 9 of them local backups (alcore.oct01.bak, alcore.new-20261003, alcore.pre-5JZQFVO8, alcore.pre-corecap-20261022, alcore.oct20.pre-deploy, alcore.pre-rbbex59r-20261118, alcore.pre-twin-20261022, alcore.prev, alcore.prev-20260924). scripts/check-dist-contents.js only counts bin-native files (lines 97-103) and passes. CI is not affected: its clean checkout has no bin-native/ and publish.yml:497 asserts exactly 16 bin-native files in the published tarball. Fix: make check-dist-contents fail on any bin-native path that is not <platform>-<arch>/{alcore,alstore,alscan,allogscan}, and move the local backups out of bin-native/ (safe-delete or a _dev folder). Acceptance: npm pack --dry-run from this checkout lists only the four binaries per present platform, and check-dist-contents fails on a planted bin-native/darwin-arm64/alcore.bak.

## Approval log

- 2026-11-20T06:53:31+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Acceptance evidence

2026-12-01: Guard commit 5778407a is in v2.35.0, with the same guard blob as b5493ff9. An offline npm pack dry-run of the checkout at b5493ff9 selected exactly the four named darwin-arm64 binaries. An isolated dry-run canary with the same guard accepted the four release paths (exit 0) and rejected the same inventory plus bin-native/darwin-arm64/alcore.bak (exit 1, naming the backup). These checks did not create an actual tarball or alter native backups in the checkout.
- [x] Offline npm pack dry-run of this checkout lists only alcore, alstore, alscan and allogscan for its present platform.
- [x] The same guard rejects the isolated dry-run inventory with bin-native/darwin-arm64/alcore.bak added (exit 1).

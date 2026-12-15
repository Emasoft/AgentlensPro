---
trdd-id: X4NXVA1L
title: Identify the actual writer in worker review notifications
column: complete
status: tasked
created: 2026-11-30T13:50:19+0100
updated: 2026-12-15T19:30:39+0100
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
approval-datetime: 2026-11-30T13:50:19+0100
implementation-commits: [4d8fb0b23e794a88576a6149066a1985786f5efc, df417123316d35fba2b50f94f7e1d0dddd3e8736]
release-via: publish
---

# Identify the actual writer in worker review notifications

GitHub issue #43 under the TRDD-AVUGZV1K campaign. Existing code uses only the spawn ID, picks the first matching sidecar, and labels every entry with its type. Current harness samples show both task-plus-spawn and task-only queue headers. No claim about the original incident cause.

Acceptance: Validate task-notification header IDs; ignore body IDs and non-agent task returns. A corroborated exact transcript takes precedence. Ambiguous legacy/conflicting matches with qualifying writes arm review and identify candidates. Unreadable transcripts log separately without arming or hiding other candidates. Group by recorded writer ID; use each writer metadata or mark the type unknown. An absent writer ID stays unknown. Preserve existing write classification and test parser, selection, attribution and gate decisions. Issue #39 repeat suppression is separate.

## Approval log

- 2026-11-30T13:50:19+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-11-30T14:58:48+0100 — column → complete. Local acceptance met; keep on the publication lane until a verified release
- 2026-12-15T19:30:39+0100 — column → complete by main-agent@agentlenspro.

## Process log

Local checkpoint 4d8fb0b2: task header parsing and actual-writer attribution; compile-tests exit 0, worker-write Mocha 69 passing, UBS exit 0. The late-sidecar timing edge remains open: an exact lookup can cache ENOENT before fallback sees the new name. The attempted correction was refused by fastedit and did not change either source file. Not pushed, published, or installed.
Supersedes the previous timing note: df417123 retries a newly listed exact sidecar. Compile-tests and focused Mocha exited 0 (70 passing); UBS exited 0 (0 critical, 152 warnings). Harness review passed with no findings. Local acceptance met; not pushed, published, or installed. Issue #39 remains separate.

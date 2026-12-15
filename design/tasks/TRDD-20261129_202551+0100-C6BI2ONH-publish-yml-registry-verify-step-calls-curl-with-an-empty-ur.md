---
trdd-id: C6BI2ONH
title: publish.yml registry verify step calls curl with an empty URL and fails a successful publish
column: complete
status: tasked
created: 2026-11-29T20:25:51+0100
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
approval-datetime: 2026-11-29T20:25:51+0100
implementation-commits: [811c3ea3d5dde0387b59de695eb3b4c50039b08e]
release-via: publish
---

# publish.yml registry verify step calls curl with an empty URL and fails a successful publish

Release v2.35.0 (run 46294932446, job publish-npm, 2026-11-29): npm publish succeeded (registry latest 2.35.0, _npmUser GitHub Actions OIDC, SLSA attestations; the registry tarball sha512 equals dist.integrity and holds 16 executable bin-native files), but the step 'Verify the REGISTRY tarball (not a local copy)' logged 'curl: option : blank argument where content is expected' and after 10 min failed with 'registry bytes NOT verified: dist.integrity was unreadable'. A variable that should hold the tarball URL or integrity was empty. Fix the variable source, add a guard that fails loudly on an empty value before curl runs, and keep the do-not-re-run message.

## Approval log

- 2026-11-29T20:25:51+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-11-30T17:20:16+0100 — column → complete. Local acceptance met; real release verification remains on the publication lane
- 2026-12-15T19:30:39+0100 — column → complete by main-agent@agentlenspro.

## Process log

Local acceptance: the exact YAML-selected registry verification step passed eight capped offline cases (empty and delayed URL, wrong URL, nonzero lookup with output, metadata-only proof, mismatches, partial download, and simulated expiry). actionlint and whitespace checks exited 0. The controls prove no empty URL reaches curl and neither-matching proof fails with do-not-republish guidance. They do not prove actual CDN timing or a live publish. UBS exit 3 on YAML means unsupported, not a pass.

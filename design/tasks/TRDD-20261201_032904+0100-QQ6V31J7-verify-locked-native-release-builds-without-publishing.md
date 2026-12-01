---
trdd-id: QQ6V31J7
title: Verify locked native release builds without publishing
column: dev
status: tasked
created: 2026-12-01T03:29:04+0100
updated: 2026-12-01T04:50:56+0100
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
approval-datetime: 2026-12-01T03:29:04+0100
relevant-rules: [1.1]
implementation-commits: [45bd0c24ea359d5781c3d8d6be4a8fd17fa47f9a]
---

# Verify locked native release builds without publishing

## Design
The Release workflow currently builds four native targets on v-tag pushes or manual dispatch. The package job depends on the native matrix without a job-level condition; it can create a GitHub Release. The npm job can publish. Neither workflow dispatch nor a release tag is a safe compile-only check.
Use branch pushes under release-preflight/** to run the existing four native jobs. Add --locked to their existing release Cargo command so the build fails if it would change the committed dependency resolution. Independently exclude refs/heads/release-preflight/ in both the package and npm job conditions, even on manual dispatch. For other refs preserve v-tag push and manual retry behavior, including branch and tag retries. Keep publish.yml, the native runner matrix, artifact paths, the existing trusted-publisher and release steps, and the PRRD G1.1 install contract unchanged. Do not add a new dependency or a publishing route.
## Acceptance
- [x] Check the actual YAML and evaluate all three job conditions offline: v-tag push, normal branch dispatch, tag dispatch, preflight branch push and preflight branch dispatch. Unrelated branch pushes must not trigger the workflow. Both publishing jobs must reject preflight refs regardless of native result. Run actionlint and compare zizmor findings to the baseline before pushing.
- [ ] After branch review and pre-push checks, verify the exact local source SHA and its workflow and lockfile blobs before pushing that SHA to a qualified refs/heads/release-preflight/ branch. Never use workflow_dispatch or a test tag. Check the reviewed workflow and lock blobs at the pushed SHA. Verify the run event and head SHA, all four successful native builds and both publishing-capable jobs skipped. Do not use any artifact here as a published artifact.
- [ ] Before release require the successful preflight head SHA to equal the proposed tag target. If merge, version, or changelog changes that SHA, repeat the preflight on the new target. Four green builds are only one prerequisite; all other issue, TRDD, CI, and release gates still apply.
## Rationale
The preflight reuses the release matrix instead of maintaining two build definitions. A stale copy of the current tag-only workflow ignores the branch push rather than publishing. TRDD-4SQ56CLN and TRDD-87HO5IFJ require native verification; their alert checks still depend on main. Fable headroom check exited 1, so no advisor verdict was obtained.

## Approval log

- 2026-12-01T03:29:04+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-01T03:39:13+0100 — column → design by main-agent@agentlenspro. Record branch-only preflight and independent publish guards on this card
- 2026-12-01T03:39:14+0100 — column → design_ai_review by main-agent@agentlenspro. Review exact SHA checks and preserve tag and manual release routes
- 2026-12-01T03:39:14+0100 — column → todo by main-agent@agentlenspro. Standalone design review passed with exact source and tag SHA safeguards recorded
- 2026-12-01T03:39:14+0100 — column → verify_assumptions by main-agent@agentlenspro. Verify existing triggers, job permissions and runner mapping before writing
- 2026-12-01T03:39:14+0100 — column → plan by main-agent@agentlenspro. Baseline job map, branch filter semantics and action pins verified; live builds remain untested
- 2026-12-01T03:39:15+0100 — column → dispatch by main-agent@agentlenspro. Use the guarded workflow-only edit and event matrix in Design and Acceptance
- 2026-12-01T03:39:15+0100 — column → dev by main-agent@agentlenspro. Self-assigned edit to the existing release workflow; no remote action

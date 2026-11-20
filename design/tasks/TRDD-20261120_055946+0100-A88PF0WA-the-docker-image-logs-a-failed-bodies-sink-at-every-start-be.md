---
trdd-id: A88PF0WA
title: The Docker image logs a failed bodies sink at every start because /data/otel-bodies is never created
column: dev
status: tasked
created: 2026-11-20T05:59:46+0100
updated: 2026-11-20T06:14:08+0100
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
approval-datetime: 2026-11-20T05:59:46+0100
---

# The Docker image logs a failed bodies sink at every start because /data/otel-bodies is never created

## Approval log

- 2026-11-20T05:59:46+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-11-20T06:13:59+0100 — column → dev by main-agent@agentlenspro. Dockerfile fix and a volume check dispatched

## Problem

Found by the TRDD-6MG5N1ZF post-release probe of ghcr.io/emasoft/agentlenspro:2.34.0 (linux/amd64, digest sha256:674c8341298bc5f442c526db4611a25dbfee68307f78582a64f5391a610e6f2e), report reports_dev/6MG5N1ZF/20261120_055157+0100-amd64-image-probe.md. One second after boot the container logs: 'alcore: bodies sink precondition FAILED: /data/otel-bodies does not exist (volume unmounted?) (TRDD-4FMHW124)'. Mechanism (read at HEAD 0780e836): chores.rs bodies_pass calls server_stats::probe_sink(<data>/otel-bodies) on every pass; probe_sink only reports a missing dir and never creates it (server_stats.rs:425-440); the Dockerfile creates only /data (line 96: RUN mkdir -p /data). Raw bodies are written to that dir by a LOCAL Claude Code (OTEL_LOG_RAW_API_BODIES=file:<dir>), which a container receiving OTLP over the network never has, so in the default container the dir is never created and the failure stays.
Effect, INFERRED not measured: every Docker deployment reports a failed sink (the state is kept in CoreState.sink_problem, which /api/server-stats and the CLI's SINK line read), a false alarm that hides a real one. Serving was not affected in the probe: UI and OTLP answered 200 after the line. Not checked: whether a native fresh install shows the same line before its first raw body arrives (agentlenspro setup may create the dir), and whether any ingestion path writes into otel-bodies inside the container.
2026-11-20 checked (supersedes the 'not checked' part above for native installs): src/telemetryConfig.ts:185 sets OTEL_LOG_RAW_API_BODIES to file:<bodiesDir> (default ~/.agentlens/otel-bodies, line 36), and line 597 runs fs.mkdir(bodiesDir, { recursive: true }) during the telemetry install. So a native install creates the dir and a local Claude Code writes the body files; a container gets neither, which matches the probe (no otel-bodies under /data after two minutes, run 2). The cheap-worker found no write site for that dir in agentlens-core, consistent with Claude Code being the writer.

## Acceptance

- [ ] Decide where the dir is made: in the Dockerfile (mkdir -p /data/otel-bodies, owned by agentlens) or by alcore at boot; record why.
- [ ] A container started from the fixed image logs no 'bodies sink precondition FAILED' line, and /api/server-stats reports no sink problem.
- [ ] The answer for a native fresh install (same line or not) is recorded.

## Process log

2026-11-20 decision (box 1): create the dir in the Dockerfile (mkdir -p /data/otel-bodies, chown -R agentlens:agentlens /data), not in alcore at boot. Why: probe_sink exists to report an unmounted sink volume (TRDD-4FMHW124); a boot-time create_dir_all would turn an unmounted volume into an empty directory on the wrong disk and hide that failure on native installs. Docker copies the image's /data into a new named or anonymous volume; a bind-mounted /data gets no copy, so the CHANGELOG tells the user to create otel-bodies there. Box 3, VERIFIED by reading code, not by a run: alcore never creates the dir (server_stats.rs:425-440), and src/telemetryConfig.ts:597 creates it during the telemetry install, so a native install logs the same line only until --install-otel or setup has run.

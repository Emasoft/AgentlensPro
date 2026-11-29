---
trdd-id: A88PF0WA
title: The Docker image logs a failed bodies sink at every start because /data/otel-bodies is never created
column: dev
status: tasked
created: 2026-11-20T05:59:46+0100
updated: 2026-11-20T06:31:29+0100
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
2026-11-20 revision of the box-1 decision (advisor review): the RUN-line create covers only a NEW empty volume (Docker copies image content into a volume only then), so an existing named /data volume from an earlier release and any bind mount keep the false alarm, and the RUN line hardcodes /data while DATA_DIR is an overridable ENV. Revised: the CMD wrapper, which already does cd "$DATA_DIR", runs mkdir -p "$DATA_DIR/otel-bodies" first; the RUN line goes back to creating /data only. The objection to creating it in alcore (hiding an unmounted sink on native installs) does not apply to the container wrapper. Test before release, without a rebuild: run published 2.34.0 with the command overridden to the new CMD string on a fresh volume AND on a volume first initialised by plain 2.34.0 (the case that separates RUN-only from CMD). The pre-created-dir volume check shows the mechanism only; box 2 is ticked only from a probe of the next published image. Related: TRDD-2HRA270Y's empty-dir arm (2026-11-15 21:44) showed no bodies-open phases with an empty otel-bodies, so an empty dir does not re-arm that card's growth.
2026-11-20: Dockerfile now carries the CMD-wrapper create (uncommitted; worker report reports_dev/A88PF0WA/20261120_062209+0100-cmd-mkdir-edit.md): RUN line back to 'mkdir -p /data && chown agentlens:agentlens /data', CMD starts 'mkdir -p "$DATA_DIR/otel-bodies" && cd "$DATA_DIR" && exec ...'. Review dispositions: (1) '&&' kept, '|| true' rejected (fail fast): mkdir -p fails only when otel-bodies is missing AND $DATA_DIR is not writable, and alcore cannot start on an unwritable data dir anyway (pid lock, card store); an existing otel-bodies, writable or not, makes mkdir -p succeed. (2) 'the container mkdir hides an unmounted sink' rejected: Docker creates a missing -v bind source and refuses a missing --mount source before CMD runs, and a named volume at /data/otel-bodies always exists, so the mkdir only creates the dir when no sink is mounted at all. First volume check (reports_dev/A88PF0WA/20261120_061608+0100-volume-check.md), by its report: published 2.34.0 with the dir pre-created logged no FAILED line, and a control without the dir on the same image did; the image copy-up path was not tested. Three-arm test of the new command (control, fresh volume, volume initialised by plain 2.34.0) is running.
2026-11-20 three-arm test of the new command (reports_dev/A88PF0WA/20261120_062437+0100-cmd-arms.md, read whole; published 2.34.0 image with the command overridden; emulated linux/amd64 on an aarch64 host; one run per arm): A control (fresh volume, plain command): sinkProblem '/data/otel-bodies does not exist (volume unmounted?)', no otel-bodies, one FAILED line. B (fresh volume, new command): sinkProblem null, otel-bodies present, no FAILED line. C (volume initialised by arm A, new command): sinkProblem null, otel-bodies present, no FAILED line. Not tested: a docker build of the edited Dockerfile (the CMD text was matched to the tested string character for character, not parsed by Docker), bind mounts, a DATA_DIR override, the mkdir failure path. Box 2 stays open for a probe of the next published image. Corrections to the earlier dispositions: 'Docker creates a missing -v bind source and refuses a missing --mount source' is INFERRED from Docker's documented behaviour, not checked this session; 'alcore cannot start on an unwritable data dir' is INFERRED: pid_lock::claim writes <data>/server.pid (pid_lock.rs:11, :128), but what serve does when the claim cannot write was not read.

---
trdd-id: EJDNNDY3
title: CI unit and browser-smoke jobs never see the alcore binary
column: human_review
created: 2026-09-02T21:31:43+0200
updated: 2026-11-20T06:31:28+0100
implementation-commits: [48e8193a]
current-owner: main-session
task-type: infra
priority: high
min-approval-requirement: manager
blocked-by: []
related: [1B98LCVR]
external-refs: [https://github.com/Emasoft/AgentlensPro/actions/runs/33667160582]
status: tasked
---

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-09-03

Approved and implemented (`48e8193a`). **NEXT ACTION:** the USER pushes to `main`; verify
the next CI run is green (`gh run view <run-id> --repo Emasoft/AgentlensPro --json jobs
--jq '.jobs[] | {name,conclusion}'`), then tick the remaining Acceptance boxes and close.

## Why

CI on `main` has been red since commit `a306d12e` (last green: `f8b7560e`,
2026-09-01T20:35:04Z) — 3+ hours and several commits before the failure was even noticed
(3e294e16). A red `main` hides real regressions behind noise everyone learns to ignore.
Root cause is CI-config-only: no product code is broken.

Evidence: `reports/ci-triage/20260902_212902+0200-run-3366716058.md` (run 33667160582).
Likely introduced by `eb7a6a5f` ("ci: provide release alcore before test:unit in ci.yml and
publish.yml", TRDD-1B98LCVR box-4 precondition), which added binary *staging* but not the
*env var* the consumers actually read.

## Root cause (verified)

`.github/workflows/ci.yml`, `build-and-test` job:
- Downloads the pre-built `alcore` binary to `rust-core/target/release/alcore` ("Download
  alcore binary", lines 109–113) and chmods it executable (lines 116–117).
- The **`Unit tests`** step (lines 122–123, `run: npx mocha`) never sets `AGENTLENS_ALCORE`
  in its env. `src/test/setupVerb.test.ts` and `src/test/hookSpool.test.ts` exercise the real
  `setup` verb, which resolves the server binary via `alcoreBin(process.env, …)`
  (`src/rustBinResolve.ts`) — reading `process.env.AGENTLENS_ALCORE` or a packaged
  `bin-native/<platform>-<arch>/` dir that CI never stages. Neither is populated → 6 test
  failures (2510 passing, 6 failing) on both Node 20 and 22 matrix legs.
- Other integration tests pass because `src/test/helpers/freePort.ts` independently falls
  back to `rust-core/target/release/alcore` as a path — only the `setup`/`hookSpool` real-spawn
  tests go through `alcoreBin()` and fail.

`browser-smoke` job (lines 130–178): has **no `needs: [build-alcore]`** and **no binary
download step at all** — `dashboardSmoke.test.js`'s `before all` hook asserts "no alcore
binary found" and fails outright.

## Proposed edits to `.github/workflows/ci.yml`

1. `build-and-test` job's **Unit tests** step (currently lines 122–123):
   ```yaml
      - name: Unit tests
        env:
          AGENTLENS_ALCORE: ${{ github.workspace }}/rust-core/target/release/alcore
        run: npx mocha
   ```

2. `browser-smoke` job (currently lines 130–178): add, mirroring `build-and-test`'s existing
   pattern (lines 109–117) —
   - `needs: [build-alcore]` on the job (it already exists on `build-and-test` at line 23).
   - A "Download alcore binary" step (same as lines 109–113, `path:
     rust-core/target/release`) + "Make alcore executable" step (same as lines 116–117),
     inserted before the "Browser smoke suite" step.
   - `AGENTLENS_ALCORE: ${{ github.workspace }}/rust-core/target/release/alcore` added to the
     existing `env:` block on the "Browser smoke suite" step (currently lines 175–178, which
     only sets `AGENTLENSPRO_BROWSER_TESTS: '1'`).

## Acceptance

- [x] `git push` to a branch triggers a green `build-and-test` (both Node 20 and 22 legs) and
      a green `browser-smoke` job.
- [x] The 6 previously-failing tests (`setupVerb.test.ts`, `hookSpool.test.ts`) pass.
- [x] `dashboardSmoke.test.js`'s `before all` hook no longer raises "no alcore binary found".
- [x] `gh run view <run-id> --repo Emasoft/AgentlensPro` shows every job `success`.
- [x] Merged to `main`; the next `main` CI run is green.

## Verification steps

```bash
gh workflow run ci.yml --repo Emasoft/AgentlensPro --ref <branch>
gh run watch <run-id> --repo Emasoft/AgentlensPro
gh run view <run-id> --repo Emasoft/AgentlensPro --json jobs --jq '.jobs[] | {name,conclusion}'
```

## Approval log

- 2026-09-03T11:08:50+0200 — APPROVED by main-session on the USER's delegation
  (min-approval-requirement: manager). Failure reconfirmed live on CI run 33667160582 (main
  red since f8b7560e); diagnosis verified line-by-line in the review sweep.
- 2026-10-16T11:13:19+0200 — column → human_review by main-agent@agentlenspro. waits on the owner's push to main and a green CI run; row 7

## Owner-stead review

2026-11-16 23:00 — REVIEW IN THE OWNER'S STEAD (owner order 2026-11-16, verbatim: "review in my stead. decide yourself."): NOT CLOSED, stays in human_review. All 5 acceptance boxes are unticked and each needs a CI run on main. This is an act the main agent does not take: pushing to the remote. Read from the card's own state and acceptance list on 2026-11-16; no test was run for this note.

## Process log

2026-11-20: evidence on main run 44676052072 (head 7f3f1002, all 5 jobs success; logs read from the API): build-and-test (20) and (22) each '3708 passing' and '72 pending', no 'failing' line; 'no alcore binary found' occurs 0 times in all three job logs; browser-smoke '7 passing (18s)', including the dark and light dashboard smoke tests. Real-alcore tests that used to fail without AGENTLENS_ALCORE pass on (22): all six tests of 'setup — virgin HOME full converge (real server on ephemeral ports)' and 'hook spool — real server drains it on boot (integration)'. The six failures named in the Why section were not mapped one by one to test names. Open item: 72 tests are pending; 4 of them name alcore, the hook spool or the status-line hook (repair-matrix legs AGENTLENS_INGEST=on, leg 5, leg 8, leg 10); why they are pending (opt-in gate or a skip) was not checked. Branch run 44672073873 (PR #30) was also all green. ci.yml carries AGENTLENS_ALCORE at lines 132 and 202 and needs: [build-alcore] on browser-smoke (line 141).
2026-11-20 (box 2 basis): none of the 72 pending tests is in src/test/setupVerb.test.ts or src/test/hookSpool.test.ts (each pending title's first 60 characters searched in both files: 0 of 72 found; a title built from a template string could escape this match). The 4 alcore-related pending tests are in src/test/ingestEndToEnd.test.ts:89 and src/test/noCollectionJoint.test.ts:320, :401 and :494, not in the files this card fixed. So every test in the two named files ran, and the job has no failing test.
2026-11-20 (review answers): why the 4 alcore-related tests are pending, read in source: noCollectionJoint.test.ts legs 5, 8 and 10 are opt-in (line 22: ENABLED = process.env.AGENTLENS_RBBEX59R_JOINT === '1'; line 212 skips when unset; leg 8 also skips on hazards, line 446), so they are gated by design, not by a missing binary. ingestEndToEnd.test.ts:81-86 skips its suite when the DEBUG alcore, aldigest or manifest is missing (CI's unit job builds no Rust): a binary gap, but a different one from this card's (this card staged the RELEASE alcore for alcoreBin()); filed as TRDD-UCVG047G. The 0-of-72 in-scope check also holds on the Node 20 leg (72 pending, 0 in setupVerb.test.ts or hookSpool.test.ts). Process lesson: the five boxes were ticked one command before box 2's basis (the pending-title check) was run; the basis was added after.

---
trdd-id: 8PBKEEBC
title: Goal 2026-12-09 - drain the board and the 16 open issues then release
column: dev
status: tasked
created: 2026-12-09T05:30:04+0100
updated: 2026-12-11T23:04:34+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-09T05:30:04+0100
---

# Goal 2026-12-09 - drain the board and the 16 open issues then release

## STATE - READ THIS FIRST ON RESUME (authoritative) - 2026-12-09

USER goal (verbatim, /goal 2026-12-09): complete all TRDD tasks, and fix all the open issues on github. then test and publish/install the new version of AgentlensPro.

### Buckets (per-card judgement, never a column sweep)
- Mine to finish: dev 16, testing 9, ai_review 3, publish 2, deploy 3, plan 1, todo 137.
- User-gated, never self-close: human_review 15, approval 4, proposals (incl. janitor CRED-002), blocked needing a decision (TRDD-81BW1CS9).
- Backburner 86: deferred by design, last.

### Order
1. Install 2.37.0 (covered by the original publish-and-install order); push ecc7d5bb with it; JD8XGKDL leaves testing only after install is verified.
2. Close-out pass on the 34 in-flight cards: read STATE, compare with commits, close what is done.
3. Issues: review-gate/review-mod cluster (#21 #25 #27 #35 #36 #37 #38 #39 #43 #44 #45 #46 #48 #49), plus #47 safety guard, #51 cards.duckdb.tmp. Search the board for each number before minting a card. Review-mod work goes to the mods expert agent; test in a probe session before reload. JX7DI01O (registry tarball check) must land before the next tag.
4. Then todo in trddgrep next rank.

### Constraints
- Host load 56-74 on 14 cores: max 2-3 parallel workers, one cargo target dir, df -h / before any build; rerun load-sensitive tests on a quiet host before blaming code.
- Cost the first three cards, then give the user a projected scale in a status line.
- One release at the end: full suite once, one tag.
- Not mine whatever the goal says: rotating the three keys, killing other sessions' tldr processes, approving janitor proposals, moving human_review/approval cards to complete, closing an issue without a landed fix.

### End state
When only user-gated work remains, say so plainly and list the cards. The Stop hook may not be satisfied by closing unfinished work.
Resume note 2026-12-11: USER ordered release, publish, install, then a test run. Release 2.37.1 (review mod 0.8.2): bump committed 2adae8a5; gates running; publish.yml verify step (JX7DI01O) being fixed by a worker; then git-cliff changelog, one push of main, one tag. Committed fixes: #39 daec0e6a (two holes: unreadable returning sidecar; main gate credits a refused REVIEW spawn), #49 7a24fadb (6-stop limit kept; timeout may let a retry through), #45, #52/#48 partial. Ships unread: the writtenPaths and reviewSupervisor changes. Open question to USER: drop the real-fork-agent idea and 'Agent forks on failure'? Spawning via $.agent.spawn is not allowed without a USER decision. No issue closed yet.

## Approval log

- 2026-12-09T05:30:04+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
2026-12-09 09:5x - FINDING (main agent read reports_dev/cheap-worker/20261209_092452+0100-collector-timeline.md): the live collector self-exits on its RSS HARD CAP (mimalloc commit above 2048 MB, log lines 1045029 and 1045244) and hook-revive restarts it 29-75 s later; no external stop line. Card 2HRA270Y records the owner decision of 2026-11-15, verbatim label 'Fix memory first (Recommended)': keep the collector stopped and disabled, fix memory (7YPQWKPG cards fix, then 2HRA270Y), redeploy only after a clean run with real headroom. The running collector therefore contradicts that decision until the memory fix lands. Capture STALLED line is a status false alarm while DISABLED is armed; its predicate (serverControl.ts:685) also fires with collection on. Survey classes unverified; no card closed from it.
2026-12-10 - Memory loop, by sonnet-worker report reports_dev/sonnet-worker/20261210_165911+0100-collector-memory-next-fix.md (not re-verified by main): of 25 exits on 12-10, 19 were cap exits, 5 died silently mid boot restore, 1 followed a stop request (sender unknown). Proposed next fix, unbuilt, saving about 0.7-0.8 GB inferred, effect on exits unknown - keep parsed card trees only for the 14-day window. Cause of issue 51 unknown. Unmerged step 9a throttles instead of exiting by design, untested on HEAD.
2026-12-10 - Carried across compaction - unfinished separate work owed by this session: the review-mod one-fork lifecycle redesign, and TRDD-OC3ET5M5 (transcript SQL view plus docs). Standing user order - do not switch the main model. Release limits - no local npm publish, no token or registry-url in the workflow, no moved tag. User-gated - key rotation, killing other sessions' tldr processes. Heartbeat cron 9dad6c1e (session-only). Issue 49 says the owner asked for it (issue text, not a message in this session).
2026-12-10 #52/#48 supervisor fix committed, both issues stay open: 4 MiB transcript lookback limit; live Stop prompt_id == summary promptId only inferred; #48 cause unconfirmed, it may not be fixed; #52 exit-line repeat not verified; top-level *_dev writes are already exempt (reviewGateTriggers.ts:189), other nested *_dev folders not verified; gate and supervisor still judge only the post-compaction part of a turn.
2026-12-10 #45 follow-up: only absolute targets will select an untracked file, so a file written through a relative Bash path is no longer reviewed. To restore it, the CLI must resolve targets against the command directory. Draft code may read a.target only as a string (unverified).
2026-12-11 #45 committed; issue not closed. Still sent by design: a design_dev draft named in a proposal reply, written or not (draftCandidates). New bug found by reading code: draftCandidates and draftsNamed accept a.target only as a string, but the CLI emits { path } (reviewGateTriggers.ts:1293), so draft actions from the real CLI are probably never picked up; not tested live. When fixing it, require absolute targets there too.
2026-12-11 owed: rewrite the draft test in tests/untracked-scope.test.ts as a proposal turn (it never runs the draft section), after the issue 49 agent is done with the mod. Paste the tool contract verbatim into later worker prompts. Full suite must pass before any push.
2026-12-11 owed before push: read writtenPaths and the reviewSupervisor.ts change; #45 also drops touch/cp/mv writes and, inferred, files written by background workers; #47 false-block half (rm -rf /tmp/x; echo done) unchecked.
2026-12-11 issue 51, by the investigator's report: cause is an UNCONFIRMED hypothesis, the boot sort exceeds the 256MiB DuckDB limit and spills (card_store.rs:77,130). It rests on one cards.duckdb.tmp mtime, no temp file was seen, a second 256MiB out-of-memory in that boot left the folder untouched, and steady state is not ruled out. Untested fix: MEMORY_LIMIT 1024MiB, which raises the ceiling on a collector already exiting on its memory cap. Test needs the current build to reproduce first, on a database copy. Report: reports_dev/sonnet-worker/20261211_044011+0100-issue51-cause.md
2026-12-11 triage of issues 27, 43, 21 by a worker, not re-read by main: 27 partly fixed (9105ecde; remaining cause inferred, credit needs the exact first line ROLE: REVIEW). 43 ask 1 fixed (4d8fb0b2, df417123), ask 2 unchanged and depends on the uncommitted 39 change. 21 partly fixed (f70e1df7 untested, 6ba4c1f7 tested), fixes 3 and 4 not done. Report: reports_dev/sonnet-worker/20261211_054525+0100-gate-issues-triage.md
2026-12-11 correction: issue 43 ask 2 does NOT depend on 39 (only its repeat trigger is 39). Gaps to fix before committing 39 and 49: (1) reviewGate.ts:673 accepts a tool-use-id match alone; (2) workerReviewedUntil does not exclude a denied REVIEW spawn; (3) register.js !res.ok returns before st.open = false; (4) wording says blocked once and a harness failure never blocks (register.js:71 and 2190, README:118), and omits that after a gate failure later handbacks in that turn pass unreviewed.
- 2026-12-11 USER answered the question 'resume the goal (fix 39/49, test, validate, commit locally, continue; nothing pushed)?' with: "Resume, drop rule (Recommended)" (drop = README rule 'A correction is not a new approval').
- 2026-12-11 USER (mid-turn): "check the github repo for issues.. many are reporting that the agents are not doing the review because they think the mod will spawn the fork agent, but the mod doesn't do that. fix." Asked how; USER chose "Agent forks on failure (Recommended)" = mod keeps reviewing itself and says so; when it cannot review a turn it orders the agent to spawn the review fork. Dispatched to the 49 mod worker together with its gaps; 39 gaps dispatched to a sonnet worker.
- 2026-12-11 USER (mid-turn): "but why you need to wait for the caller agent to fork the review agent from itself? doesn't the claude code harness allows to fork an agent from a command/tool? and the mods can execute all tools directly, so it can handle the whole procedure programmatically. why trusting an agent to fork itself? just do it with the mod programmatically and ensure that the fork is made at every turn (except those that are exempted) and that the fork is of the called agent, so the cache will be preserved since the fork will reuse the exact context (plus the prompt). Or I'm missing something? ask the mods-expert and the advisor on this matter." The earlier choice 'Agent forks on failure' is ON HOLD pending the research.
- 2026-12-11 Fork research returned (reports/mods-expert-developer-agent/20261211_083805+0100-mod-spawned-fork.md): main turns are already forked by the mod with $.model.fork. A probe's $.agent.call(Agent) was refused by the auto-mode classifier as Auto-Mode Bypass; the same probe hook then launched the same fork with $.agent.spawn, which nothing stopped. That route must not be used without an owner decision. Untested option for subagent turns: $.model.complete({from:{agentId}}).
- 2026-12-11 issue 39 fix committed locally (check-types 0, new tests 14 pass, reviewGate 234 pass, ubs 0 critical). Owed: scanTranscriptLines still credits a refused REVIEW spawn; the returning sidecar unreadable at the earlier return is still covered.
- 2026-12-11 issue 49 fix committed locally (46 mod tests in 5 files pass, validate 0, ubs 0 critical; full suite not run). Owed: a gate timeout with the review still running may let an identical handback retry through (inferred); tsc error in tests/pricing-overrides.test.ts line 344 reported by the worker.
- 2026-12-11 USER (mid-turn): "then relase, publish and install the new version with the fixes, so you can do a test run of the real updated agentlenspro"
- 2026-12-11 owed-checks worker (report reports_dev/sonnet-worker/20261211_224754+0100-owed-checks.md, not re-verified by main except line 1272): (1) DEFECT, small: fastedit create --content-file SRC DST sends the text of the untracked SRC (reviewGateTriggers.ts:1272 takes the first non-dash arg after the verb). cp/mv/touch/tee, relative-path and worker-written untracked files are listed by name only (the cost of the 45 fix). draftsNamed/draftCandidates take only string targets (register.js:1087,1100), pre-existing. (2) UNCLEAR: the supervisor stand-down is silent whenever the mod hook ran but did not review (continuation limit, repeat or not-significant skip, janitor turn); a stale summary promptId on UserPromptSubmit unmeasured. (3) 47: the guard blocks the reproducer; separate DEFECT in the user-level guard (outside the repo): (rm -rf ...), { rm -rf ...; }, sudo rm -rf, bash -c and $(rm -rf ...) are allowed (guard line 505). Release 2.37.1: second full unit run failed 5 tests at host load about 490 (cliDispatch, ingestEndToEnd, testDataCap timeouts and 2 unread), first run 2 timing failures that passed alone; no clean full run yet.

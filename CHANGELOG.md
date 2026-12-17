# Changelog

All notable changes to AgentlensPro are documented here.

> **Lineage note:** AgentlensPro continues the history of [AgentLens](https://github.com/RogerReed/agentlens), from which it was forked. Entries below that predate the fork refer to the original AgentLens lineage.

## [Unreleased]

## [2.38.0] - 2026-12-17

### Added

- **cli:** TranscriptUsage module and cost-by-day / advisor-cost verb bodies (TRDD-F1M77C5O), not yet wired (47188b97)
- **cli:** Cost-by-day and advisor-cost verbs, wired and tested (TRDD-F1M77C5O) (834b82fa)
- **cli:** Per-message priced calls from transcripts (cbdd6156)
- **cli:** Cost-by-project verb with per-project cost table and HTML pie (105a9908)
- **cli:** Resolve --account by label, email or uuid (ed936801)
- **review-mod:** Write usage lines into review texts (TRDD-G5ZEU0NL) (99db196c)
- **review-mod:** Put usage lines in the model context (TRDD-G5ZEU0NL) (0e34a497)
- **core:** Report skipped pass-state loads in server stats (0419d31b)
- **core:** Rate-limit repeated bodies store failure logs (c44b9886)

### Fixed

- **review-mod:** Janitor exemption reads the turn's opener when the scanner gives no answer (#35) (8590c0cb)
- **review-gate:** A compaction summary is never a turn start (#35) (667f6731)
- **cli:** Skip review spawns refused by a PreToolUse hook (c628a9ed)
- **cli:** Take fastedit create target after --content-file value (152d98b1)
- **review-mod:** Send held subagent PASS to parent as short summary (375d219f)
- **cli:** Run_transcript_sql answers from disk with the collector down (#56) (5c8c1dfa)
- **transcript-sql:** Read wide transcripts as records, and never drop a good result on a failing probe (TRDD-5F1AUV0B) (4e3111b2)
- **cli:** Warn when alcoreServeArgs drops a set port env (TRDD-EGGERLEO) (f2adcd24)
- **cli:** Warn when setup drops a set port env (TRDD-EGGERLEO) (916b6c50)
- **setup:** Show the reason of a failed alstore drain (TRDD-Y7UOM67D) (d5bd749b)
- **build:** Compile-tests empties out/test before compiling (TRDD-L2HVOB5K) (d633c489)
- **cli:** A throw in the first-run setup reports as a failed first run (TRDD-QOKZ7RIL) (c337adef)
- **mcp:** Window tools say BLIND when no window was captured (67c5ad0a)
- **cli:** Warn about a rejected port env on server start too (TRDD-EGGERLEO) (0b3f0f47)
- **mcp:** Say BLIND in the summary when the asked account has no captured window (009dd734)
- **statusline-history:** Show a subagent's last sampled status (7aa0ee41)
- **review-gate:** A self-review veto in a resumed run of the turn keeps the gate running (eea970f6)
- **review-gate:** Veto on a stop summary that lands before the judged turn resumes (32c4b2d4)
- **core:** Report a name clash instead of skipping a differing body (633f38cd)
- **causing-tool-call:** Sort directory reads for a stable burst order (cd3da52b)
- **review-gate:** Read gh api short flags one letter at a time (991af1a1)
- **store:** Propagate row errors instead of dropping them (8abd6b6f)
- **forensics:** Clamp 1h cache tier to cache_creation in weight (0acfc24f)
- **core:** Cap DuckDB temp spill at 4GB (a3f3eb9a)
- **cli:** Treat unreadable GraphQL queries in gh api as writes (83aa2247)
- **setup:** Never run npm rm -g when HOME is not the account home (TRDD-22BOPTBU) (41940d52)
- **store:** Re-check a stranded source before unlinking it, keep the old bytes (TRDD-75TTFD5U) (b1dcb17d)
- **store:** Drop the temp spill cap on card connections (38ea47f3)
- **store:** Give destination refusals their own relocate budget (1da4d934)
- **store:** Skip a stranded relocate only when the size differs (990a2d9a)
- **store:** Bound relocate refusals per pass so they cannot starve a str (c5147e06)
- **check-identities:** /Users/Shared is a macOS system folder, not a username (602883b8)
- **store:** Lock the bodies dir so two passes cannot race (9c42bbd2)
- **review-mod:** Keep a listed subagent's steps made while a review is running (TRDD-KZCSO0R2) (29c267cb)
- **review-mod:** Send only drafts the turn wrote to the review model (issue 45, SPEW0FXO) (d8c146af)
- **mcp-tools:** Flag BLIND when an account has zero recorded events (9fbd1731)
- **review-mod:** Cap subagent reports injected into the parent prompt (623abb7a)
- **review-gate:** Stand down for the review mod on long and compacted turns, credit a later review (issues 21 27 39 48 52 54) (eba11dd2)
- **review-mod:** Exempt janitor turns by recorded opener after compactio (d8ad9e2a)
- **review-mod:** Tag git hook lookups as runner-only output (b9f4d162)

### Changed

- **cli:** Match account by exact name, count torn lines in load (b6b0b47d)

### Documentation

- **transcript-sql:** Word the map-inference cause as not isolated (TRDD-5F1AUV0B) (b312ea1b)
- **transcript-sql:** Name the measured cause of the map collapse (TRDD-2AM0Y9TA) (b5f3993e)
- **transcript-sql:** Stop stating the disproven 200-key cause in the test comment (TRDD-2AM0Y9TA) (7e0c5a78)
- **memory:** A promptId can resume after rows of another turn (5de3528e)
- **memory:** Janitor split of the oversized transcript turn-shapes atom (df78926c)
- **memory:** State that the review-gate bug was reproduced on synthetic rows only (08521d19)

### Tests

- **cost-by-project:** Cover physical lines and --account filter (37067b09)
- **reviewGate:** Cover fastedit target order and refused spawn (b8456e6c)
- **cost-by-project:** Write real newlines in fixture files (efc573d6)
- **review-mod:** #38 - cover short parent copy of held PASS report (0eca3b5e)
- **review-view:** Cover held PASS report reaching the parent (bfd9aa44)
- **review-mod:** Full-report test expects the usage lines after the report (TRDD-G5ZEU0NL) (d851e2dc)
- **transcript-sql:** Reproduce the real collapse with sparse root keys (TRDD-2AM0Y9TA) (c4739fcc)
- **cli:** Cover the rejected-port warning at alcoreServeArgs (TRDD-EGGERLEO) (3f811182)
- **setup:** A long drain failure keeps alstore's reason (TRDD-Y7UOM67D) (eb045f56)
- **cli:** Pin the notice for a throwing first-run setup (TRDD-QOKZ7RIL) (f9197216)
- **core:** Assert the non-Claude span is ingested before the clock assertion (TRDD-4QNK59A0) (677da4f6)
- **mcp:** Window tools are BLIND only without a captured window (ef92e852)
- **cli:** Cover the port warning with pre-chosen ports (TRDD-EGGERLEO) (40a95f41)
- **cli:** Pin the exit code of a throwing forced first-run setup (TRDD-QOKZ7RIL) (ff2216af)
- **statusline-history:** Pin the latest status of a subagent (6e3267b0)
- **core:** Let the first flush tick pass before shutdown_flush posts a span (352356dc)
- **review-gate:** Pin the veto in a resumed run of the judged turn (1c34797d)
- **review-gate:** Pin the promptId-less veto inside an interleaved turn (e7a6abb2)
- **core:** Wait for a real flush tick before shutdown_flush posts its span (d0ea28fd)
- **core:** Run the shutdown_flush tests one at a time, they raced for a free port (add304db)
- **core:** Pin mcp_port_from_env to the envPort parsing rule (cd6a669f)
- **review-gate:** Pin grouped short flags on gh api as write or read (81866cdc)
- **spool:** Signal s08 once the seal child opens current.ndjson (e2e827f8)
- **card_store:** Pin the spill cap error text scan_refusal relies on (8f612793)
- **review-gate:** Pin the cause text, read-only no-arm and the sentinel length floor (TRDD-GI1LC8FX) (4c444252)
- **setup:** Accept the isolated-HOME skip of the old-package step (TRDD-22BOPTBU) (e51d72ab)
- **core:** Pin the causing-call tie order and the 1h clamp in Rust (TRDD-TQKK17XZ, TRDD-M6SVB8UY) (f3654b42)
- **store:** Pin that a same-size relocate conflict past the refusal limit is still read and refused (TRDD-75TTFD5U) (06d99766)
- **store:** Assert the per-pass summary of skipped stranded relocations (TRDD-75TTFD5U) (4ab4cd6f)
- **store:** Rewrite the NULL-ts fixture through the store's own connection (dd441869)
- **shutdown:** Kill the spawned alcore on drop so panics don't leak it (46ee3ff3)
- **chores:** Pin that an unmovable pass-state skips and counts the tick (53443099)
- **reviewGate:** Assert read-only ls of shared paths is not gated (9148313f)
- **core:** Assert server_stats reports and clears bodies skip count (feb46b1a)
- **core:** Pin stateLoadFails at the endpoint and its reset (TRDD-IAUBGHZQ) (68d03ec7)
- **core:** Pin that the skipped-tick count is consecutive (TRDD-IAUBGHZQ) (344deaae)
- **core:** Check only production code in the body_archive no-store guard (c036a7d8)
- **core:** Anchor the no-store guard's cut on the mod tests block (c5a89c48)
- **browser:** Fail smoke suite when Chrome is missing (0aaca7f8)
- **browser:** Make the comments match the missing-Chrome failure (TRDD-UM9AOS1P) (36e44a67)
- **mcptools:** Cover BLIND for zero-event account rows (issue 57) (d45cb82c)
- **review-mod:** Pin issue 36 two-task wait, the parent digest shape and pass-round behaviour (issues 36 38 53) (7d5eaa82)

### Maintenance

- **deps:** Bump cross-spawn and minimatch in lockfile (5cf9b2b3)
- **deps:** Move minimatch to 11.0.12 (TRDD-9O6ZH1DP) (55338ad2)
- **workflows:** Add duckdb-only store opener check (4d2451e0)

### Merge

- Origin/main (PRs 59 and 60) into main (73634c1b)



### Known issues

- **store:** The stranded-file relocation unlinks a source after a re-check, which narrows but does not close the check-then-delete window; the default ingest path has the same window as in 2.37.2 (TRDD-75TTFD5U, TRDD-TCM9V573). The fix is designed, not shipped.
- Open issues not fixed in this release: 25, 47, 51, 55, 56 (the other verbs), 57 (live cause), 58 (advisor cost).

## [2.37.2] - 2026-12-13

### Fixed

- **review-mod:** Do not hold a subagent that waits on its own background shell; give the reviewer the whole brief (#36, #37) (b026948d)
- **review-mod:** Each background task exempts only one stop of a subagent (#36) (c9113ca8)

Issue #36 stays open: the first stop that finds a task live is still exempt, and the carry-over across agent turns is tested with hand-fired events only. Issue #37 is only partly fixed. Issue #35 is not changed.

## [2.37.1] - 2026-12-12

### Fixed

- **review-mod:** Refuse once when a blocking hook fails (TRDD-3NSOOE3F) (5e93a2c9)
- **supervisor:** Stand down after a mid-turn compaction when the review mod is live (#52, #48; partial fix, both issues stay open) (ce62f8de)
- **review-mod:** Send untracked file text only for files the turn wrote (#45) (3954c025)
- **review-gate:** Do not re-arm on a worker write already returned and reviewed (#39) (daec0e6a)
- **review-mod:** Remove the two-round review cap on subagent turns (#49) (7a24fadb)
- **publish:** Keep reading registry integrity while npm is still propagating (TRDD-JX7DI01O) (de04efdc)
- **publish:** Print only npm error lines when the integrity lookup fails (TRDD-JX7DI01O) (8e2f2f3a)

## [2.37.0] - 2026-12-08

### Added

- **cli:** Pricing-sync publishes the official feeds through alcore (TRDD-JD8XGKDL) (aa4b7290)
- **pricing:** Collector downloads the two llmpricing.dev feeds daily (TRDD-JD8XGKDL) (1037b4bc)

### Fixed

- **review-mod:** Usage banner prices from the saved feed and never guesses (TRDD-JD8XGKDL) (53ad6ae8)

### Documentation

- **review-mod:** README entry for 0.8.1 (TRDD-JD8XGKDL) (513baff3)
- **changelog:** Generate 2.37.0 with git-cliff (TRDD-JD8XGKDL) (49bae6e4)

### Maintenance

- **release:** Raise build-binaries timeout to 60 minutes (0c5a5b9c)

## [2.36.0] - 2026-12-03

### Added

- **review-gate:** Chore, decision, design and draft classes in the scanner (TRDD-IB3SE3R5) (125c8350)
- **review-gate:** Task owner is a decision, bookkeeping tools read-only, memgrep lint a chore (TRDD-IB3SE3R5) (939ef9be)
- **review-mod:** 0.8.0 - no deferred reviews, continue a passing proposal, significance gate (TRDD-IB3SE3R5) (906c1ad7)
- **pricing:** Runtime rate overrides from <dataDir>/pricing-overrides.json (d928fa0e)
- **pricing:** Merge the override file in the Rust core too (TRDD-DMWOBWFH) (0c2d649a)
- **cli:** Add verify-commit verb that classifies HARNESS vs COMMIT failure (TRDD-SVCUAPES) (fdc57f99)
- **store:** Guard against parquet column type drift (TRDD-HCK5162J) (9fa89272)
- **pricing:** Price gateway -latest aliases and sync prices from llmpricing (17b822e2)
- **pricing:** Alias table in pricing-overrides.json and provider-page sync (TRDD-5662UFCK) (4488f84f)

### Fixed

- **review-mod:** Phrase check off until measured, opt-in plugin option (TRDD-IB3SE3R5) (be9a7885)
- **review:** Attribute worker writes to the recorded writer (TRDD-X4NXVA1L) (4d8fb0b2)
- **review:** Honor exact sidecars found during fallback (TRDD-X4NXVA1L) (df417123)
- **review:** Classify the selected turn opener (TRDD-BK16S9QA) (ce47364e)
- **review-mod:** Exempt turns by their opener (TRDD-BK16S9QA) (0744d760)
- **ci:** Reject empty registry tarball lookups (TRDD-C6BI2ONH) (811c3ea3)
- **review:** Hand off available legacy review evidence (TRDD-U5LN57A5) (6ba4c1f7)
- **deps:** Refresh DuckDB build-time zip (TRDD-87HO5IFJ) (30061034)
- **deps:** Update Rustls to 0.23.46 (TRDD-4SQ56CLN) (307cf24a)
- **review-mod:** Preserve the newest bounded review evidence (TRDD-P63VA5SH) (c6426bcf)
- **review-gate:** Keep the evidence handoff under the block limit (TRDD-U5LN57A5) (b5493ff9)
- **deps:** Patch four npm development advisories (TRDD-87HO5IFJ) (435fda87)
- **deps:** Remove vulnerable minimatch paths (TRDD-87HO5IFJ) (79c223ec)
- **review:** Route missing-evidence questions to the parent (TRDD-P63VA5SH) (a30510e7)
- **cli:** Reword verify-commit --project help so UBS's jwt rule stops firing (TRDD-SVCUAPES) (d625acbf)
- **pricing:** Read the provider page's real alias format; make the mod alias test able to fail (TRDD-5662UFCK) (86b5eb1c)

### Documentation

- **changelog:** Regenerate 2.36.0 with git-cliff (f493128f)

### Tests

- **review-gate:** Placeholder home paths in the scanner tests (TRDD-IB3SE3R5) (dcaa2e5a)
- **browser:** Cancel the losing server shutdown timer (f05acc28)
- **review:** Pin subagent finding grammar (TRDD-P63VA5SH) (7edd63a0)
- **burn:** Pin merge-before-seen in the bodies scan (TRDD-H3D5ZBO1) (8b14e46f)
- **pricing:** Pin the override merge (partial rows, non-finite values, no-op) (403f11b3)
- **review-mod:** Pin gateway pricing from pricing-overrides.json (c6b710d6)

### Maintenance

- **gitignore:** Ignore credential files (.env, .env.*, id_rsa*, *.pem, *.key) (445de17e)
- **changelog:** Add cliff.toml, the CHANGELOG is generated with git-cliff (4f4fab46)
- **ci:** Refresh release action pins (TRDD-AVUGZV1K) (727fbd15)
- **release:** Verify locked native builds without publishing (TRDD-QQ6V31J7) (45bd0c24)

## [2.35.0] - 2026-11-29

### Added

- **The npm package ships the review mod, and setup loads it from the installed package (TRDD-RGF48XSW).** The tarball carries five files of `agentlenspro-review-mod` (`.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.js`, `hooks/show.py`, `types/index.d.ts`); its tests and `tsconfig.json` are not shipped. `agentlenspro setup` and the first-run check of the CLI write the installed package's mod folder into `env.CLAUDE_CODE_PLUGIN_DIRS` of `~/.claude/settings.json` through `safeConfigEdit`, and replace an entry of ours that names another folder, so the entry follows a package move or upgrade. Nothing runs at `npm install` time. In a test with an isolated Claude Code config folder, Claude Code loaded the mod from that entry as `agentlenspro-review-mod@inline` when a session started. A copy of the mod installed from a plugin marketplace is a separate plugin and keeps loading until it is disabled.

### Changed

- **The review-gate and review-supervisor hooks are always registered, and stand down only for a turn the review mod ran in (TRDD-RGF48XSW, TRDD-BFF6P9Z3).** Each hook reads the session transcript and exits without output only when the turn it judges holds a prompt.submit line of the review mod that starts with `[agentlenspro-review-mod]`, and no veto; in every other case it runs as before. Review mod 0.7.14 writes `[agentlenspro-review-mod] active` on a prompt where it has no report or deferral to deliver. When its review cannot run past its retries and the deferral cannot be stored, it blocks one stop with a self-review request, and that request makes the gate judge the turn.
- **setup installs the review mod entry before it checks the telemetry setup, and a foreign telemetry setup no longer keeps it out (TRDD-RGF48XSW).** A launch or a server start under a foreign telemetry setup now writes the review mod entry; everything else a foreign setup stops stays stopped. The line `server start` prints when it skips the install names the review mod entry as the exception.
- **Review mod: an over-limit report is saved whole and the screen names its file, and completion reviews run at 10000 output tokens (TRDD-14468RRX).** The measure report counts the assumptions it dropped, and a review answer cut at the token limit says that it was cut.

### Fixed

- **`check-dist-contents` fails on any file under `bin-native/` that is not a release binary (TRDD-19GRY114).** A backup copy left next to a binary would otherwise ship in the tarball.
- **Review gate: one rule for removals (gh#22).** `rm`, `unlink` and `rmdir` are released only when the target is a literal path strictly inside an exempt directory (`$$` is the one expansion allowed); every other removal arms, with a reason that points at the janitor safe-delete. For other write verbs, a dynamic file name under a literal scratch directory (a timestamp, a `$$`, a literal loop value) and the macOS `TMPDIR` under `/var/folders` are exempt.
- **Review gate: a worker's writes are listed in full (gh#23).** The gate no longer shows the first three and "(+N more)".
- **Review gate: a tool call refused before it ran is not a write (gh#28).** A result that starts with a PreToolUse hook refusal, the built-in safety-check refusal or the user refusal is skipped; a command that ran and failed is still counted. The directive states the exact shape of the `REVIEW-GATE: NO REVIEW POSSIBLE` line.
- **Review gate: `gh api` calls are classed by their method and endpoint (TRDD-1ZVRZGF1), and a bare agent type is looked up by the agent's name field, in project agents and subfolders too (TRDD-EYBPFPJK).**
- **Review supervisor: it stays silent in a turn the review mod ran in, and only for the turn the hook fires in (gh#34).** A hook with no prompt id, or a Stop whose prompt id is not the judged turn, keeps it running.
- **Review mod 0.7.15: the reviewer sees the end of each tool result, knows what was cut, and keeps the session's tool rules (gh#32, gh#33; partly gh#21).** Long results keep their head and tail, the reviewer is told how much it did not see, and SETTLE WITH commands follow the commands the reviewed agent may run. The legacy REVIEW fork still cannot see the response that spawns it; the review mod, which replaces it, is not affected.
- **Status line: the inner command runs through the shell without an `exec` prefix, a cancel sent to the wrapper ends it where the shell runs a lone command in place (macOS sh, zsh, bash), and a signal death is reported as 128+n (gh#26).** A shell that forks the command instead (ubuntu `/bin/sh` in CI) still leaves it running after a pid-only cancel; tracked by TRDD-I108BQOD.
- **Advisories name the `agentlenspro` command, not the retired `agentlenspro-cli`, and the bundled MCP tool list is regenerated from the current source (gh#25).**

## [2.34.1] - 2026-11-20

### Changed

- **The MCP SDK (`@modelcontextprotocol/sdk`) moved from `dependencies` to `devDependencies` (TRDD-87HO5IFJ).** Installs no longer download it or the packages only it pulls in; the shipped bundles (`standalone/cli.js`, `media/*.js`) contain no reference to it, and the server that serves MCP is alcore. Dev-only transitive packages were raised for Dependabot alerts through `pnpm-workspace.yaml` overrides: `shell-quote` to `>=1.11.0`, `js-yaml` to `>=4.3.2 <5`, and `zod` to `>=4.6.6 <5` for the MCP SDK only (GHSA-mrhx-c7xc-m3w5; zod 3.x has no patch). Not fixed: `zod` 3.25.76 stays under `chromium-bidi` (puppeteer-core, dev only), because that package declares zod ^3.24.1 and breaks its error path on zod 4. Bumping puppeteer-core to 25.18.1 (chromium-bidi 157.0.8090-0, zod ^4.6.5) would clear it; tracked in TRDD-4G1TZBSW.

### Fixed

- **Docker containers no longer report a failed bodies sink at start (TRDD-A88PF0WA).** Before, each container start logged `alcore: bodies sink precondition FAILED: /data/otel-bodies does not exist (volume unmounted?) (TRDD-4FMHW124)` once, on its first chore pass, and reported a sink problem. alcore checks that directory on every chore pass but never creates it, so an unmounted volume stays visible; a native install creates it during `--install-otel`, and a container never runs that install. The container command now runs `mkdir -p "$DATA_DIR/otel-bodies"` before it starts alcore, so new volumes, volumes kept from an earlier release and bind-mounted data folders the container user can write all get the directory.

- **README: the Docker examples use the published image and a named volume (TRDD-409Z8F6H).** Two examples pulled the upstream image `agentlens/agentlens`, and the persistent examples bind-mounted `~/.agentlens`, the data folder a native AgentlensPro server owns; exactly one server may own a data folder. They now run `ghcr.io/emasoft/agentlenspro` with `-v agentlenspro-data:/data`. Data already in `~/.agentlens` does not move into `agentlenspro-data`, so an upgrade that follows the old examples starts without that history.

## [2.34.0] - 2026-11-20

### Upgrade notes

- **UPGRADE WARNING, destructive for one kind of data folder (TRDD-JDQR0HDT, e9782faf): at the first start of 2.34.0, a data folder whose card store already carries an interrupted clear (`clear_in_progress = 1`) has its card snapshot tombstoned, cards of deleted transcripts included (their only copy), where the code before this change restored them.** An interrupted clear is a `/api/clear` that emptied the card store and was killed before the first card save after the rescan. The card store (`cards.duckdb`, with its `clear_in_progress` flag) is not in the 2.33.1 source tree, so a data folder last run by 2.33.1 or earlier cannot carry the flag; one last run by a pre-release build can. Before the first start of 2.34.0 on such a folder, read `clear_in_progress` in the `meta` table of `cards.duckdb`; if it is `1`, decide first whether the cards of deleted transcripts matter to you. After an interrupted clear the read positions are tombstoned too, so the next start rescans every transcript from zero.

### Changed

- **The summary is built over recent log session cards only (TRDD-ER88PXNB).** New knob `summaryCardDays` (default 14, `AGENTLENS_SUMMARY_CARD_DAYS`, `0` = every card): the in-memory summary includes a log session card only when it was active at or after 00:00 UTC that many whole days before today (a fraction rounds up). A spawn placeholder and its `agent-` transcript enter together, so a pair split by the cutoff stays linked. Every card stays in memory and on disk. An MCP tool given a `sessionId` still answers a session older than the window: it builds that session's family (parent, children and link twin) on demand, outside the summary cache. Answers built on the summary say what they cover: `/api/summary`, `GET /` and the dashboard update frames carry a `summaryWindow` object (`cardDays`, `cutoffMs`, `basis`, `cardsIncluded`, `cardsResident`), and the aggregate answers of 17 MCP tools start with a `summaryWindow` sentence ("covers only log sessions active since <date> (the last 14 UTC days): N of M resident session cards; older sessions are left out of these totals and are still answered when asked for by sessionId"). Measured in an isolated run at the production cap on a copy of a 110,619-row card store (release build, placeholder and transcript pairing included): the first summary build added 114-130 MB of allocator commit at 14 days (700-790 MB before; 288-294 MB at 30 days, measured before the pairing), and alcore's peak allocator commit over 300 s idle, three burn reads, two concurrent reads and an old-session lookup by id was 1479-1488 MB in the two runs that ran that whole sequence, under the 2048 MB cap. Process RSS, which includes DuckDB's memory outside that cap, reached 4157 MB during the two concurrent reads. Not covered: the dashboard does not display the window; `get_instruction_suggestions` carries no window when it answers with a list; CLI stdout does not show the sentence for `get_window_eta` and `get_account_burners` (verdict line) or `get_body_writers` (text head), while their `--out` file has it; `get_window_eta` and `get_account_burners` have no executed test of the window.

- **A status-line write-ahead file the seal refuses is marked and retried with a backoff (TRDD-RTHA7EWK item 5).** `alcore statusline-seal` and the server chore write `sealfail-<file name>.json` (keys `file`, `firstFailMs`, `lastFailMs`, `attempts`, `nextRetryMs`, `reason`) beside a refused file, skip it until its window has passed (5 minutes, doubling per refusal, capped at 6 hours; `AGENTLENS_STATUSLINE_SEAL_RETRY_BASE_MS` sets the base, `0` turns the backoff off), print at least one stderr line per refusal, and remove the marker after a successful seal. The stdout line is now `statusline-seal: sealed N WAL(s), refused R`, with `, in backoff W` appended only when W is above 0; R was `corrupt_wals`, it is now the files refused in that call. The status-line hook appends the output of the sealer it starts to `<dataDir>/statusline-seal.log` (moved to `statusline-seal.log.1` over 1 MiB) instead of discarding it, and `agentlenspro statusline-history refused` lists the markers off disk with no server (`--json` for the rows); the next retry it shows is the time the sealer wrote in the marker at that refusal. Not covered: a failure that is not about the file (DuckDB cannot open, a full disk) is not paused store-wide, each new rotated file gets its own first attempt; a busy lock or heavy slot prints the same line as nothing to do; an empty rotated file stays; a refused file still costs one DuckDB open and copy per window; a cause that clears quickly waits up to 6 hours unless the base is 0 or the marker is deleted.

- **The kill-switch stops only collection of telemetry, raw bodies and hook event logging (TRDD-RBBEX59R step d).** No verb is refused while the switch is armed: bare `agentlenspro`, `dashboard`, `--hooks`, `--stop-server`, `--install-*`, `telemetry`, singular `get_account_status` and every diagnostics tool run as usual, and the kill-switch refusal (exit code 69, `EXIT.DISABLED`) is removed. The status line is not collection: it always POSTs to the server, which stores the sample even in no-collection mode, so `cache-state`, `cache-expired` and `statusline-history` keep their data under the switch. With no server answering, the status-line hook appends the sample to the write-ahead file of the store (TRDD-VS1FCUMU, under Added), so the sample is kept; it never enters the hook spool, and the detached revive still fires. A foreign telemetry setup still refuses a verb with exit 78 and its own "agentlenspro is DISABLED" message. `disable` no longer parks skills; skills parked by a pre-upgrade `disable` reappear at the next launch, and the switch stays armed. The `agentlenspro-diagnostics` skill, the usage text and the "Emergency stop" reference now name the real brakes (dashboard right-panel switches, `--hooks`, `AGENTLENS_GATE=off`, `--uninstall-hooks`).

- **`agentlenspro last-compact` no longer reports a pre-switch compaction as the latest while the kill-switch is armed (TRDD-RBBEX59R step e).** Hook events, PreCompact included, are not stored under the switch, so the newest record on disk is only the last one from before it. With the `DISABLED` flag file armed, a newest record older than the flag file's mtime (or no record) now exits `2` with stdout empty and one stderr line naming the arm time; a newer record answers as before. With only `AGENTLENS_DISABLED=1` set there is no arm time, so it exits `2` too, and the stderr line says the CLI reads that variable from its OWN environment, which may differ from the server's and the hooks' environment. The guard also holds under `--force-install-telemetry`, whose in-process override of the env half does not reach the hooks of the running sessions. `cache-expired --json` and `cache-state --json` likewise drop `resumeStaleness` under the same conditions. Not fixed in this step: after `agentlenspro enable`, a compaction made while the switch was armed is still missing, so `last-compact` may report the pre-switch one; and a flag file whose mtime is older than the real arm time (restored with `cp -p`, a backup) lets pre-switch records stamped between that mtime and the real arm time pass as the latest (B6 inside the armed window). Also not fixed: when `enable` removes the flag but does not restart the server (the NO_REVIVE brake, the env half still set, the env-resolved data dir differing from this one), the server stays in no-collection mode, hooks are still not stored, there is no flag file, and `last-compact` trusts the old records again; and a record stamped in the seconds between the flag write and the server stop is trusted, although later compactions are not stored.

- **`agentlenspro disable --keep-statusline` is removed (TRDD-RBBEX59R step d).** The status line now always POSTs to the server, so the flag, its `DISABLED-KEEP-STATUSLINE` marker file and the direct-to-disk status-line write are removed. With the server kept down (`agentlenspro server stop --stay-down`, or the NO_REVIVE brake), the status-line hook appends every sample to the write-ahead file of the store by itself (TRDD-VS1FCUMU, under Added), with or without the kill-switch. The flag is silently ignored, like any other dash argument of `disable`; a marker file left behind by an earlier version is inert.

- **`agentlenspro disable` now stops storing, not the guards (TRDD-RBBEX59R).** The kill-switch (the `DISABLED` flag file or `AGENTLENS_DISABLED=1`) used to turn off the hooks, the server auto-revive and ingestion, which also turned off the burn-gate that denies disaster agent launches. Now the server keeps running in **no-collection mode**: it answers exporters and hooks but stores no telemetry, no raw API bodies and no hook events, and the CLI hook spool is off. The hooks keep running, so the burn-gate, the image cache-guard, the in-band advisor, the review gate, the review supervisor and the other dashboard right-panel switches keep working. `disable` stops a running server (a server reads its mode only at boot) and the next hook revives it in no-collection mode; `agentlenspro server stop --stay-down` keeps it down. The status line keeps POSTing to the server, which stores it; when no server takes the sample, the hook stores it on disk itself (TRDD-VS1FCUMU). `agentlenspro enable` also restarts a server that still reports no-collection mode, except in its no-restart cases (for example the NO_REVIVE brake, the env half still set, the env-resolved data dir differing from this one). The supervisor no longer refuses a disabled install, and the server no longer exits 78 under the switch (exit 78 stays the embed-key refusal); an exit 64 is respawned, and crash.log names the version skew when an older alcore rejects `--no-collection`.

- **Turning the dashboard "Burn gate" switch off no longer silences the image cache-guard (TRDD-RBBEX59R).** The image guard is governed by its own `cacheGuardEnabled` switch, which now has its own "Image cache-guard" row in the Hook switches panel. The env `AGENTLENS_GATE=off` still disarms every guard, images included.

- **The server now deletes per-call usage rows (`store/api_calls` parquet parts) older than `apiCallsRetentionDays` (default 90 days, environment variable `AGENTLENS_API_CALLS_RETENTION_DAYS`, settable with `agentlenspro config set`) (TRDD-OBJ4FK2T).** Before, that folder grew without limit. The age is read from each part's file name and a file whose name does not match is never deleted; a store younger than 90 days loses nothing at the first boot. The default equals the status-line retention, which the cache-turns view joins these rows to.

- **`agentlenspro setup` refuses, rather than migrating, when a server owns a different data directory (TRDD-V2HFI30L, 973aead7, 29ec567a).** Changing `DATA_DIR` and re-running setup no longer stops the old server: setup names the foreign server (its pid and data dir) and gives the exact stop command, `AGENTLENS_DATA_DIR=<dir> agentlenspro server stop`, or the remedy of pinning `UI_PORT`, `MCP_PORT` and `OTLP_PORT` to free ports. Before, setup took any server that answered on the UI port for its own and sent it SIGTERM, so an isolated setup on the default ports could stop another instance, and a foreign HTTP service could aim the signal at any pid it named.

### Added

- **Every hook registration carries the package version (TRDD-YL3EWT6N item 5 part B).** The commands `agentlenspro hook`, `gate`, `review-gate` and `review-supervisor` are now registered as `<command> --stamp X.Y.Z`, so an older CLI recognises a newer CLI's registrations and never edits them: setup and the launch repair leave a newer stamp in place (the launch repair prints one notice per (installed, running) pair; setup names the kept stamp in its hooks step), and the explicit `--install-hooks` verb rewrites to the running version and logs the stamp it replaced. An unstamped or older registration is replaced by the stamped one at the first run after an update, which rewrites `~/.claude/settings.json` once through safeConfigEdit and leaves a `settings.json.agentlens-bak-<time>-<pid>` as the rollback. A version from before the stamps is expected to rewrite stamped entries back (at v2.33.1 its hook comparison treats a stamped `hook`, `gate` or `review-gate` entry as one to replace), so running it beside a stamped version can rewrite the file on alternating launches.

- **The status line commands carry the package version, and a stale one is refreshed (TRDD-YL3EWT6N item 8).** `agentlenspro --install-statusline` now writes `agentlenspro statusline --stamp X.Y.Z` for `statusLine` and `agentlenspro statusline --subagent --stamp X.Y.Z` for `subagentStatusLine`, each followed by `--inner '<command>'` when it wraps a status line of yours. `agentlenspro setup` and the launch check refresh an agentlenspro status line command that carries an older stamp or none: the first run after an update is expected to rewrite `~/.claude/settings.json` once through safeConfigEdit, keeping the wrapped command byte-identical and leaving a `settings.json.agentlens-bak-<time>-<pid>` as the rollback. They never install a missing status line and never wrap a foreign one; `--install-statusline` stays the way to do that (whether setup should install it is open, TRDD-FBLI5FNQ). A command stamped newer than the running CLI is left in place with one notice, and `--install-statusline` rewrites it to the running version. An agentlenspro command that does not parse is never rewritten: setup reports it in its status line row without changing its exit code, the launch check still refreshes the other key, and `--install-statusline` refuses it, naming the key.

- **An out-of-date running server is restarted after an ordinary command (TRDD-YL3EWT6N item 10).** `alcore version` prints the version of the binary and exits. After a command whose launch check passed, the CLI compares the version the running server reports with the version of the binary it would start; when they differ it stops the server and starts the new binary (or lets the supervisor respawn it), then prints one line after the output of the command. After a check that found the server current, later commands make no network call until the install or the running server changes: they read the pidfile, check the process and the brake, stat the binary and read a small memo file. It never runs for the hook, read-only, `server`, `daemon`, `setup`, `disable`, `enable`, `telemetry` or `help` commands, after a refused tool call, under the NO_REVIVE brake, or with `AGENTLENS_NO_AUTOSETUP=1` or `AGENTLENS_NO_REVIVE=1`. It acts only on a server that owns this data dir, never lifts a brake, and never changes the exit code of the command. A restart that does not converge prints `agentlenspro server restart` as the fix and is not retried for the same binary and running version.

- **Installed skills and agents are overwritten by version, and a copy is kept before it is replaced (TRDD-YL3EWT6N item 4).** The first run after an update used to overwrite an installed skill or agent whenever its content differed, with no copy kept and no way to tell an older copy from a newer or an edited one. It now compares the version stamp of the installed file with the stamp in the shipped file: an older, unstamped or unreadable copy is replaced, a copy stamped newer is left in place, and a copy that differs while carrying the same version is replaced in a git checkout and left in place in a release. Every file that is replaced is first copied to `<data dir>/surface-backups/<UTC time>-<pid>/` (`agents/<name>.md`, `skills/<name>/<path>`); the folder is not purged. A copy that is left in place is reported once at launch (an edited one with the file to delete and `agentlenspro setup` to restore it), and `agentlenspro setup` lists it as kept instead of failing its check. The stamp file of a skill (`SKILL.md`) is written last and every file is written through a temporary file and a rename, so an install that fails part way through an older tree is replaced on the next run and is not kept as an edit.

- **Shipped skills and agents carry the package version (TRDD-YL3EWT6N item 5).** Every shipped `skills/<name>/SKILL.md` (5) and `agents/<name>.md` (9) now ends its frontmatter with one comment line, `# agentlenspro-version: X.Y.Z`. `node scripts/stamp-surfaces.js --write` writes it from `package.json`; `pnpm run check-stamps` (in `compile` and `package`) fails when a surface lacks the stamp of the current version, so a version bump is followed by one `--write`. A probe session on Claude Code 2.1.327 spawned an agent and loaded a skill that carried only this line, at plugin scope; user scope was not probed. The CLI does not read the stamp yet.

- **Footprint backstop in the memory guard of alcore (TRDD-12FGMAEP).** The commit cap does not charge memory outside mimalloc (DuckDB, the system malloc), so a runaway there ended in an OS kill with no log. When the mimalloc commit is at or under the cap, the guard now also reads the macOS physical footprint and, above a backstop, exits 1 with a culprit log (label `FOOTPRINT BACKSTOP`, same counters as the commit-cap log, written to `rss-hard-cap.log`). The backstop is 3 x the commit cap (6144 MB at the default 2048 MB), lowered to half of the physical memory when that is smaller and still above the cap; `AGENTLENS_FOOTPRINT_BACKSTOP_MB` overrides it when it is above the cap. `alcore serve` prints both limits once at start (the line lands in the server log). Not covered: hosts where the footprint cannot be read (not macOS); hosts whose half of physical memory is at or below the cap (the 3 x value is used there); the store open and the boot sweep before the guard tick starts; the time between two 5 s ticks and any time the tick waits for the state lock; `alsummarize`, `alstore`, `aldigest` and the status-line sealer; a server that lives 5 minutes or more and then exits on the backstop is restarted by the next hook at once (the crash-loop backoff counts only deaths within 5 minutes of the spawn), as after a commit-cap exit today. No test drives the real footprint reader or the environment read to a breach: the branch is tested with injected readers only.

- **The status line is stored with no server (TRDD-VS1FCUMU).** When no server takes a status-line sample (connection refused, an error, a non-2xx answer, or no answer 50 ms after the render) the hook appends it to the write-ahead file of the store, `<dataDir>/statusline/<stream>/<UTC day>/wal-cli.ndjson`, with one append and no child process. `statusline-history`, `cache-state` and `cache-expired` read that file at once. New command `alcore statusline-seal --data-dir DIR` turns full (16 MiB, `AGENTLENS_STATUSLINE_CLI_SEAL_BYTES`) and past-day write-ahead files into parquet parts with no server: it binds no port, takes no pidfile, runs at nice 15 and never purges a day. The hook starts it detached at most once per 30 s, never under `AGENTLENS_NO_REVIVE=1` and never while a live server owns the data dir (the 60 s chore of the server seals the same files). One sealer runs per store at a time (`.seal.lock`), and one call starts no new seal after 20 s (`AGENTLENS_STATUSLINE_SEAL_BUDGET_MS`). A sample whose POST had not settled 50 ms after the render can be stored twice, once by the hook and once by the server. The copy is one more render row of the same turn: the `sessions`, `peaks` and `cache` views of `statusline-history` show it as one more render, and SQL of your own that sums raw rows counts it twice. Not covered: a hook write that lands between the length check of the sealer and its delete of a sealed file loses that one sample.
  Also not covered (TRDD-ETFX9JFM): with no server, `cache-expired` and `cache-state` exit 2 (cannot answer) once the newest sample of a session is only in a sealed part; `statusline-history` still lists the session.

- **`agentlenspro search <pattern>` — grep every transcript of the current project.** Reads the project's Claude transcripts (main and sub-agent, every session) off disk with DuckDB, with no server. Match modes: literal, `--regex`, `--mask`, `--word`, `--fuzzy`. Element mode (`--kind`, `--tool`, `--file`, `--commit`) matches prompts, responses, tool calls and outputs, diffs, sub-agent results and hooks as readable text, and `--kind model-change` lists where the model changed; `--show SESSION:LINE` prints one entry. Scope, filter and output flags are listed by `agentlenspro search --help`.

- **get_account_status --all reads the owner's long-lived OAuth keys.** Set CLAUDE_CODE_LONG_OAUTH_KEY_01 through _10 to '<email>|<token>' in the environment. Each valid key is probed with a max_tokens 0 claude-fable-5-1 message (about 33 input tokens, no output), at most once per 10 minutes per key; that message is billed, and on an idle account it probably opens a new 5-hour window. The reply's anthropic-ratelimit-unified headers become the 5-hour, 7-day and Fable windows, filed under the account whose email matches and cross-checked against the 7-day reset within 60 seconds (refused on a mismatch). The usage endpoint answers 403 oauth_scope_insufficient to these keys, which is why this path exists. --no-refresh reads the files only. Tokens are read only from the environment and are never printed or stored (TRDD-HO94JMKD, increment 2).

- **A long-lived key whose check failed inside the 10-minute wait now shows its error with no figures and when it was checked, instead of an old archived reading.** (TRDD-HO94JMKD)

- **The burn tick's otel-bodies scan no longer holds the server state lock.** The first pass after boot held it for up to ~10 minutes (534-588 s measured), stalling every request that needed the state. The scan now runs in a background task off the lock and merges its findings in one short step. `/api/burn-risk` and MCP `check_burn_risk` report the last background scan rather than polling the bodies folder at call time, so a body file written just now shows up on the next scan, not the next call. `/api/burn-risk` gains a top-level `bodiesScan: { seeded, inProgress, lastMergeAgeMs }` field; `agentlenspro --risk` prints a `bodies feed:` line while the feed is unseeded or a scan is running (TRDD-H3D5ZBO1).

- **`/api/server-stats` reports failed `.pass-state.json` saves.** `bodies.stateSaveFails` is the number of consecutive failed saves of the bodies pass state file (0 = healthy), and `bodies.lastStateSaveFailAt` is the epoch ms of the last failed save (0 = never). A full disk that also loses the one-time log line now shows here. The count resets on the next successful save; the timestamp does not (TRDD-5K0YLLEF).

- **`server status` shows failed `.pass-state.json` saves.** When `/api/server-stats` reports `bodies.stateSaveFails` above zero, `agentlenspro server status` prints one `save:` line with the consecutive-failure count and the time of the last failure. A zero or absent count prints nothing (TRDD-LDWBRV9B).

- **`cheap-worker` and `fast-worker` — two more shipped worker agents, both on Haiku 5.5.**
  `cheap-worker` is `haiku[1m]` at `xhigh` effort (maximum depth on the smallest, cheapest model);
  `fast-worker` is the same shape at `medium` (the quickest model, shallower reasoning). Both take the
  same `Bash, Read, Write, Edit, Grep` surface, and their bodies teach the four binding CLIs — a worker
  reads with `tldr`, locates with `jgrep`, triages with `qs.mjs` when quicksilver is installed, writes
  with `fastedit`, and reports (then falls back to the built-in tools) when a CLI is missing.
  The skills are not shipped, so the recipes also live in the bodies. Pick
  `cheap-worker` when the prompt already carries every fact the task needs; pick `lean-worker`
  (Haiku 5.5 at `high`) when the task needs real judgement; pick
  `fast-worker` when the task is mechanical and latency matters more than the last bit of depth. Both
  install into `~/.claude/agents/` alongside the existing three.
- **The shipped worker bodies now teach the four binding CLIs.** `lean-worker`, `cheap-worker` and
  `fast-worker` read a named path with `tldr body "<file>" --from A --to B -f text` instead of pulling a
  whole file into context, and write with `fastedit` rather than `Edit`/`Write`/`sed -i`/a heredoc —
  `fastedit` validates every write and keeps a backup, and `fastedit diff <file>` then confirms that
  exactly the intended change landed. `micro-worker` gets the same `tldr body` reading recipe while
  keeping its no-CLAUDE.md footprint (measured 2026-09-24, before the workers preloaded skills: first
  request 61,119 -> 11,167 tokens).
- **The shipped workers move to Haiku 5.5, set `permissionMode: auto`, and carry their tool commands inline instead of preloading skills.** `lean-worker`
  (was `sonnet[1m]`/`medium`, now `haiku[1m]`/`high`), `micro-worker` (was `sonnet[1m]`, now
  `haiku[1m]`, effort unchanged) and `agentlens-tldr-worker` (was `sonnet[1m]`/`low`, now
  `haiku[1m]`/`medium`) leave Sonnet. Every shipped worker sets `permissionMode: auto`.
  `micro-worker` gains `Grep` and keeps `omitClaudeMd: true`; `agentlens-tldr-worker` gains `Write`.
  `cheap-worker`, `fast-worker`, `lean-worker` and `micro-worker` do not preload skills: each carries one
  identical `## Tools` section with the basic `tldr`, `jgrep`, `qs.mjs`, `fastedit` and `graphify`
  commands inline, as `agentlens-tldr-worker` already does. AgentlensPro does not ship those CLIs.
  Basis: the Claude Code docs say a `skills:` preload injects the full skill content at spawn, and the
  five `SKILL.md` files measured 2026-11-04 total 126,557 bytes (a documentation-sourced byte count, not
  a measured per-spawn token count). `agentlens-tldr-worker`'s `tldr definition` example is corrected to `--symbol`/`--file` (the positional form exits 2).
- **`sonnet-worker` and `smart-worker` now ship and install with agentlenspro.** `sonnet-worker` is `sonnet[1m]` at `high` effort (judgement tasks), `smart-worker` is `opus[1m]` at `medium`; both take the same `Bash, Read, Write, Edit, Grep` surface with `permissionMode: auto`. Neither preloads skills: each carries the same inline `## Tools` section as the other four workers, byte-identical (the shipped-agent test now checks all six).
- **`js-test-writer` and `python-test-writer` now ship and install with agentlenspro.** Both are `opus[1m]` at `high` effort with large bodies (48.4 and 50.3 KB measured) read on every spawn, so spawn them for real test-writing work only. They preload no skills and carry the same inline `## Tools` section as the other workers, byte-identical (the shipped-agent test now checks all eight agents).
- **A test pins the shipped-agent set.** Every file in `agents/` must be listed in `AGENT_NAMES` (so it
  actually installs), its frontmatter `name:` must match its filename, and its body must not name a
  sibling worker (a body that tells the model to dispatch a different worker is the defect this
  catches). The `description:` is deliberately exempt from that last check — it is the field the parent
  model reads to CHOOSE a worker, and "Identical shape to lean-worker…" is exactly the routing hint it
  needs.

- **Opt-in digest ingest path (off by default).** A second, typed ingestion path next to the existing
  stores, which stay the system of record. `alcore serve --ingest-manifest PATH --aldigest-bin PATH
  [--ingest-sources LIST]` makes `alcore` write each hook event, status-line sample, telemetry event and
  span as a spool line and, every 60 s, seal the spool and run `aldigest collect` as a child process into
  `<dataDir>/ingest/events.duckdb` (one typed table per producer, 98 producers; schemas in
  `rust-core/crates/agentlens-digest/schemas/`). Without both flags nothing changes; half a configuration
  is a startup error; a failed tap write never fails capture. API bodies are not spooled unless listed in
  `--ingest-sources`. New binaries: `aldigest` (`describe`, `spools`, `rehash`, `register`,
  `collect [--max-files]`, `views`) and `alspool` (`append [--seal-bytes]`, `seal`). Opt in from the CLI
  with `AGENTLENS_INGEST=on` (sources: `AGENTLENS_INGEST_SOURCES`; binary and manifest overrides:
  `AGENTLENS_ALDIGEST_BIN`, `AGENTLENS_INGEST_MANIFEST`). Not enabled by default and not yet packaged
  with the npm tarball. After a collect the tap runs `aldigest views` once per process, and
  `ALCORE_INGEST_DONE_RETENTION_SECS` (off by default) deletes loaded `done/` files that the ledger lists
  as complete and that old.
- **`agentlenspro hook-context-cost`** reports, per hook matcher, how many hook dispatches ran and how
  much context their output injected (`--hours`, capped at 168; `--json` keeps the raw field names).
  `hook_name` is the matcher that fired, not the hook that injected, and `stdout_chars` is shown but not
  counted as injected context (TRDD-ZQQYRYBO I15).
- **Past idle gaps are judged by the tier the cache was written at, not today's TTL regime.** The
  per-turn timeline entry gains `cacheCreateTokens1h` (`cache_create_tokens_1h` in Rust), unset when the
  transcript carries no tier split, which is distinct from 0. A new cache-break cause,
  `IDLE_TTL_PARTIAL_EXPIRY`, covers a last write that had both a 5m and a 1h slice with a gap between
  5 min and 1 h, and every idle-gap verdict carries `ttlGapSource`: `measured` only when a tier was
  read, otherwise `assumed` (the 5-minute floor; silence never implies 1h). The label also falls back to
  `assumed` when an earlier write in the same prefix segment carried a 1h slice or an unobserved tier
  (TRDD-ZQQYRYBO I6c2, TRDD-EJ6DIP5D).
- **Context composition counts the CC 2.1.281 `instructions` and `prompt_snapshot` attachments**: one
  `claudemd` row per non-empty instructions file and one `system` row for the system prompt (auto-memory
  files fold into `claudemd`). Raw response bodies are paired with their request by `request_body_id`
  when the capture carries it, falling back to span id and timestamp (TRDD-ZQQYRYBO I9, I12a).

### Changed

- `call`/`batch` with a missing or malformed argument (or a batch member without a tool) now exit 64 instead of 1, and the check runs before the tool session opens, so an unreachable server no longer masks the usage error. The launch self-heal still runs first. A malformed JSON flag value is also refused with exit 64, after the schema lookup. (TRDD-HO94JMKD)

- **The warm log sweep streams transcripts line by line instead of reading each changed file whole**, cutting about 850 MiB of reserved memory after a large boot sweep in a test build. No change to what is parsed (TRDD-735Q3JF4).

- **The alcore boot summary log line now includes `flushes=`.** It counts the `ingest` calls made inside the boot sweep: on a warm boot those are the mid-sweep saves, now one every 200 changed files instead of every 2,000; on a first boot with no state, one per 2,000-file chunk, the last partial chunk included (TRDD-735Q3JF4).

- **The RSS hard cap and the memory-pressure ladder now measure the mimalloc committed heap of alcore, not whole-process physical footprint.**
  `AGENTLENS_RSS_HARD_CAP_MB` is charged only for mimalloc committed bytes, so DuckDB memory (system malloc, governed by the
  DuckDB memory_limit setting) is no longer charged to the cap. The breach log line now leads with
  `mimalloc commit N MB > cap M MB` and records footprint (RSS off macOS) as evidence.

- **`UI_PORT` / `MCP_PORT` / `OTLP_PORT` values that are not plain decimal integers (for example `3e3`,
  `0x50`, `80.5`) are now rejected by the CLI**, as the server already rejected them, with a stderr
  warning, and fall back to the default port (TRDD-EGGERLEO). A leading `+` is still accepted, as by the server.
- **The install heals itself at every CLI launch.** Each non-hook launch checks the skills (tree hash),
  agents (bytes), hook registrations (now at a 120 s timeout, was 30 s) and the per-key telemetry env,
  and repairs only what is missing or stale through the same steps as `setup`, all via the verified
  `safeConfigEdit` transaction. Silent when current (~2-4 ms). A full `setup` runs only when nothing is
  installed. `AGENTLENS_NO_AUTOSETUP=1` turns it off; hook-path verbs are never touched.
  `setup` gains a read-only memory-composition self-check and runs its telemetry step first.
- **BREAKING: raw body capture is mandatory.** `OTEL_LOG_RAW_API_BODIES` is an always-owned telemetry
  key converged on install and written by every CLI launch. `AGENTLENS_CAPTURE_RAW_BODIES` and the config
  key `capture.rawBodies` are removed and ignored if still set, as is the `captureRawBodies` knob; the
  capture-off delete path is gone. Stored bodies are bounded only by `bodiesMaxGb` for the live dir —
  age pruning is not yet implemented (TRDD-Y1M56VMY).
- **Foreign telemetry stops agentlenspro.** If settings.json, an enterprise managed-settings file or the
  shell already configures another telemetry pipeline (company gateway), agentlenspro writes nothing,
  disables itself (kill-switch armed: nothing is stored, the server runs in no-collection mode and the guards keep running; skills parked in `<data-dir>/disabled-surfaces/`;
  agents stay) and exits 78 with the conflicting keys (credentials withheld). It re-enables on its own
  once the other setup is removed. Only ROUTING keys (endpoint, protocol, exporters, headers, raw-body path) can be foreign; tuning keys (intervals, OTEL_LOG_* flags) simply converge, loopback spellings of our endpoint are equivalent, and under Claude Code a differing shell OTEL_* value is a stale session snapshot (warning, never a disable). `agentlenspro setup --dry-run` prints the per-key verdict and writes nothing. `agentlenspro --force-install-telemetry <command>` replaces the
  foreign telemetry (managed file only if writable), overrides `AGENTLENS_DISABLED` and OTEL_* shell
  variables for that run only, and implies `enable`.
- **A disabled agentlenspro says how to come back.** Any command run while disabled prints
  `agentlenspro is DISABLED`, the reason and the exact reactivation command, and exits 69.
  `disable`/`enable` now park/restore the skills too. The content-logging flags (`OTEL_LOG_USER_PROMPTS`,
  `OTEL_LOG_TOOL_DETAILS`, `OTEL_LOG_TOOL_CONTENT`, `OTEL_LOG_ASSISTANT_RESPONSES`, raw bodies) are forced on; overriding an
  explicit 0/false prints a multi-line warning once, with `agentlenspro disable` as the opt-out. `server`/`daemon` restarts do not self-heal: run any other
  agentlenspro command or `agentlenspro enable` to repair. The read-only diagnostics `cache-state`, `last-compact`,
  `model-headroom` and `statusline-history` skip both the per-launch check and the DISABLED stop.

- **BREAKING: the RAM-disk body spool is removed completely (TRDD-Z53IJFE9).** The `agentlenspro
  spool` CLI verb, the `bodiesMaxAgeHours` config knob, the `AGENTLENS_BODIES_MAX_AGE_HOURS` env
  var, and the `summary.bodies.spool` summary key are removed or ignored — the CLI verb and the
  config knob refuse; the env var and the summary key are ignored, not errors (deliberately: a
  legacy file must migrate cleanly). Raw API bodies now write
  straight to the SSD bodies dir (`~/.agentlens/otel-bodies`), drained by alcore's 60 s pass
  (10 s age cutoff, durable fsync-before-delete) — the intermediate RAM buffer slowed ingestion
  and occupied space without benefit, and its drain trigger died with each node upgrade
  (LaunchAgent exit 78), the exact 2026-08-06 capture-outage class. `agentlenspro setup` gains a
  one-shot migration for upgraded installs: drain the spool into the store (stranded bodies
  relocated; the drain LOOPS until a full pass ingests nothing and the volume is provably empty,
  so a live writer cannot lose a body to the detach), detach the RAM disk, rewrite
  `OTEL_LOG_RAW_API_BODIES` via safeConfigEdit (SSD path when capture is on, key deleted when
  off), boot out the dead `com.agentlens.spool` agent and move its plist aside (never
  overwriting an existing backup). Refusals are fail-safe: no alstore binary, a failed drain, or
  any residue leaves the volume mounted and nothing rewritten. The removed spool CLI verb and
  config keys (`bodiesMaxAgeHours`) are gone; the `summary.bodies.spool` summary key and
  `AGENTLENS_BODIES_MAX_AGE_HOURS` env var are ignored, not errors.

- **Doctrine aligned with Claude Code 2.1.217–2.1.232** (TRDD-0YG37FXM). The `CACHING_DISABLED`
  cache-break explanation now dates its "Claude Code's small Haiku utility calls do not cache"
  claim (measured on CC ≤2.1.220; 2.1.221 moved auto-mode permission checks onto the cached
  conversation prefix), and the FORK_STORM / fork-cost doctrine is version-conditioned: CC ≥2.1.229
  staggers Workflow same-prefix siblings (first sibling writes, the rest read —
  `CLAUDE_CODE_WORKFLOW_PREFIX_STAGGER_MS=0` disables), and ≥2.1.232 makes cache-inheriting fork
  spawning the default. Detection logic is unchanged — it keys on observed writes, so the harness
  improvements only make storms rarer, never the verdicts wrong. Fable/Mythos pricing and
  min-cacheable rows were verified already present.

### Fixed

- **The first-run setup notice names the step that failed (TRDD-HSPUF5XH).** When the first launch's full setup fails, the notice now reads ``agentlenspro: first-run setup failed at <step>: <detail> — run `agentlenspro setup` to see why`` instead of a generic line, with the detail folded to one line of at most 160 characters.

- **The burn guard's raw-body scan reads its directory in sorted order (TRDD-HSPUF5XH).** The Rust scan and the TypeScript oracle both kept the order the filesystem returned, and the per-session model is taken from the first body that carries one, so the result could differ between filesystems. On the Linux CI runner the parity test reported `sonnet` where the fixture expects `fable`; an unsorted listing explains that, but the Linux listing order itself was not observed. Both now sort the names first, so the order is the same on every filesystem.

- **The transcript, status-line and store readers read exactly the file they name, not a file pattern (TRDD-CXNUWXX7, same root cause as TRDD-E3Y37BU8).** A path holding `*`, `?` or `[` that was only quote-doubled was expanded by DuckDB as a file pattern in `read_json`, `read_json_auto`, `read_ndjson_objects` and `read_parquet` (single path and list form), so a folder named `a*b` also read the files of `axb`, with no error. The one helper (`sqPath`, new `src/duckPath.ts`, moved out of `src/cli/searchCli.ts` together with `sq`) is now used at every file read site of `src/ndjsonDuck.ts` (`transcriptReadSpec`), `src/statuslineStore.ts` (the reader and the four reads of the seal) and `src/store/db.ts` (`parquetScan`). Every `COPY ... TO` target keeps plain quoting: with plain quoting the written file landed in the folder with the special name (measured with no sibling folder present; a `COPY ... TO` with an escaped target was not run). Test: `src/test/duckPathPattern.test.ts` (22 tests: three pairs of folders, each with a canary that shows the plain literal reads the sibling and a fix test per reader, plus the seal of a write-ahead file under `a*b` only, and three `sqPath` unit tests); before the change the 10 fix tests failed and the 12 others (canaries, unit tests) passed; after it all 22 pass. After the change 22 existing test files that import the touched modules, and `src/test/autoSetup.test.ts`, were run one file at a time; each ended with rc 0 and a passing count, none with a failing count. Not covered: Windows paths with a backslash; the Rust readers (TRDD-C6W0SWUT); the other local quoting helpers of `src/burnSeismic.ts`, `src/causingToolCall.ts`, `src/cli/statuslineHistoryCli.ts` and `src/store/bodiesEvidence.ts`; the seal for `?` and `[` folder names; six test files that also import the touched modules and were not run (`noCollectionJoint`, `rustStore`, `rustStorePass`, `ingestPass`, `ingestPassSkipSet`, `cliUsageContract`); the full suite.

- **`agentlenspro setup` no longer reports `Stop: expected exactly one 'agentlenspro review-gate' entry, found 0` when the review mod is installed (TRDD-YL3EWT6N item 11).** The installer's `rebuildEventMatchers` registers the review-gate and the review-supervisor entries only when `reviewModInstalled()` is false, but the hooks verifier `verifyHooksState` demanded exactly one of each always, so the hooks step of every converge failed on a machine with the mod. The verifier now wants 0 of each when `reviewModInstalled()` is true (it reads `~/.claude/plugins/installed_plugins.json` for a key starting `agentlenspro-review-mod@`) and 1 otherwise; the message for the 1 case is unchanged, and for the 0 case it reads `<event>: expected no '<command>' entry while the review mod is installed, found N`. `hooksConverged` and `hookDriftList` (the launch drift check) already go through `rebuildEventMatchers`, so they agree with the verifier; an earlier install that holds the entries is stripped by the converge (`rebuildEventMatchers` removes every entry of ours and re-adds only the allowed ones). Test: three cases in `src/test/autoSetup.test.ts` run the real hooks step in a scratch HOME (mod present on fresh settings, mod present over pre-seeded review-gate and supervisor entries, no mod); the mod-present fresh case ran red before the fix and green after, the pre-seeded case was added afterwards and was not run red. Not covered: the hooks step's execution check still runs `agentlenspro review-gate` with a synthetic payload even when that hook is not registered; the registry is read through `os.homedir()`, so a Windows `USERPROFILE`-only environment was not run; the other test files, the full suite and a build of the standalone bundle were not run.

- **The Rust status-line reader sees a key first sent late in a write-ahead file (TRDD-ZKNP5IJY).** The reader relation read each write-ahead file with `read_json_auto(..., ignore_errors=true)` and DuckDB's default schema sample of 20,480 rows, so a key that first appears after them was no column at all and a query naming it failed with `Binder Error: Referenced column ... not found`. The relation now passes `sample_size=-1` (the seal path already did, TRDD-VS1FCUMU), the same fix the TypeScript reader got in 3bc89368. Cost: the reader now scans each whole write-ahead file to infer the schema, so a query over a large file reads more than before. Test: `rust-core/crates/agentlens-core/tests/statusline_late_key_reader.rs` (20,481 rows without the key, then one row with it; ran red before the fix, green after). Not covered: no timing of the extra scan was taken, and the other test binaries, clippy and a release build were not run.

- **`agentlenspro search --help` and `agentlenspro help search` print the help of the search verb (all its flags), not the global usage.** `search` is a management verb, so the help-is-total branch of the dispatcher answered both before the verb saw the flag, and the verb's own usage text was unreachable. Static text only: no socket, no launch check, no search. Not covered by the vanished-transcript fix below: `search --show` (not run with a deleted file). The backslash rule of the path fix below was measured on macOS only.

- **`search` reads exactly the transcript it names, and fails clearly on two other conditions (TRDD-E3Y37BU8, TRDD-IHCB2GWA; message part of TRDD-V50CQS22).** A transcript path holding `*`, `?` or `[` was read by DuckDB as a file pattern, so a search could report hits from a sibling folder or miss the file; every read now goes through one helper that wraps those characters in a bracket class (a path holding a backslash is not expanded by DuckDB and is passed as it is; measured on macOS only, so a Windows path with a backslash and a `[` or `*` is not fixed). A transcript deleted between listing and scan now ends the search with exit 2 and one message that names the file and says to rerun, instead of a raw DuckDB error. A DuckDB out-of-memory error now ends the search with exit 2 and one line that names the memory limit in force, `AGENTLENS_DUCKDB_MEMORY_LIMIT` as the way to raise it, and `--since`, `--session` and `--kind` as the way to narrow it; there is no automatic retry. This changes the message only: it does not lower the memory a search needs. The `agentlenspro --help` entry for `search` described the old one-session form and now describes the project-wide search.

- **`cache-state` and `cache-expired` answer with no server when the newest sample is only in a sealed part (TRDD-ETFX9JFM).** Both verbs read the write-ahead files of the two newest days first, as before; when no row there matches, they now read the last seven days of the status-line store (sealed parts included) through the DuckDB reader the CLI already ships, instead of printing `cannot answer` (`cache-state`) or asking the server (`cache-expired`). A write-ahead file larger than 32 MiB is read from its last 32 MiB only. Exit codes and the one-word output are unchanged. With `--json`, a row read from a sealed part carries every `prompt_cache_*` column of those seven days, `null` where the sample had no such field. Not covered: a session whose last sample is older than seven days still gets `cannot answer`; a sample sealed by one writer that is newer than the newest write-ahead row of another writer is still missed (TRDD-NY373D41).

- **The review gate ignores the kill-switch now.** Setting the `DISABLED` flag file or `AGENTLENS_DISABLED=1` used to make `agentlenspro review-gate` allow every stop unreviewed, so no adversarial review was demanded while the switch was set. The gate has no side effects (it reads the transcript and prints to stdout), so the switch no longer reaches it. Its brake is now a sequence: `agentlenspro enable`, `agentlenspro --uninstall-hooks`, then `agentlenspro disable` again (a disabled AgentlensPro refuses `--uninstall-hooks`, and an enabled one re-registers its hooks on the next CLI launch). Removing the `review-gate` entries from `settings.json` by hand also works. Either way each running session keeps the hook until it restarts; the in-band exit is the gate's NO-REVIEW sentinel. (TRDD-8D26QVBC).

- **The review gate self-exemption now requires the role marker on the first line of a non-fork agent brief.** A `ROLE` line buried in quoted text no longer exempts the agent, and a brief with `ROLE: MEASURE` first and `ROLE: REVIEW` later now resolves to measure (TRDD-8YM21R5X).

- **Haiku 5.5 calls priced at zero are now priced.** Calls on claude-haiku-5-5 (Haiku 5.5 subagent sessions, including the [1m] alias) matched no rate-table key, so they were priced at $0 or reported as unpriced. The rate table now carries the entry with the two prompt-length tiers from the Anthropic pricing page: a call whose total input is over 100,000 tokens bills every bucket, output included, at the over-100,000 rates. (TRDD-KQ549VCQ)

- **get_account_status --all review fixes.** A cached key row keeps its last check's verdict and date and says when its next check is allowed; the "Exception" sentence counts only readings a key actually took, and the archive warning names the rows that no working key refreshes; a corrupt key stamp names its file; the usage cache and cooldown files are written atomically; the usage-fetch lock reclaims a stale lock (older than three request timeouts) through the exclusive create and releases only its own lock. (TRDD-HO94JMKD)

- **`get_account_status --all` now answers while AgentlensPro is disabled.** The plural form only reads files (the account-state timeline and the per-account usage archive), but the off-switch gate refused it with exit 69 like the server-only verbs. It now passes the gate and skips the launch self-heal, so it never writes settings; rows do not refresh while disabled. The singular `get_account_status` still needs the server and exits 69, and its disabled notice now points to `get_account_status --all` instead of only telling the reader to re-enable. Also fixed: the dispatcher rejected `--all` as an unknown flag (exit 64) since TRDD-PIB6T4RU (TRDD-HO94JMKD).

- **A failed save of the bodies-pass state file is now reported instead of silently dropped (TRDD-ZR3OGSAV).**
  `save_pass_state` discarded both the temp-file write error and the rename result, so a full disk or
  a permission error lost stranded/skip names with no trace. It now returns the error and removes a
  stale `.pass-state.json.tmp` after a failed rename. alcore logs `FAILED to persist <path>` on the
  first failing tick, suppresses the repeats of the 60s chore (counting them), and logs one
  `recovered after N failed saves` line on the next successful save; on a full disk that server.log
  line may itself be lost. **alstore CLI contract change:** `alstore pass` still prints its result
  JSON, then exits 3 when the state was not saved; `alstore unpark` exits 3 and prints no counts.
  Exit 3 is new (2 stays reconstruct/verify errors); every in-repo caller already treats any non-zero
  exit other than 75 as a failure.
- **An unreadable pass state file is no longer read as empty, and alcore moves it aside instead of stopping (TRDD-FINMFYDE).**
  `load_pass_state` treated a corrupt or unreadable `.pass-state.json` as empty sets, and `alstore unpark`
  then saved those empty sets over the real file, destroying every persisted skip and stranded name. An
  absent file still loads as empty; a present file that cannot be read or is not valid JSON is now an error.
  alcore's bodies pass moves such a file aside to `.pass-state.json.corrupt-<unix_ms>`, logs one line naming
  both paths and the cause, and rebuilds the state from empty sets; if the move fails it logs once and skips
  that tick, so the unreadable file is never overwritten. It does this only on a tick with staged bodies,
  because an idle tick never reads the state. **alstore CLI contract change:** `alstore pass` and
  `alstore unpark` refuse before any ingest or delete when the state cannot be read: they print
  `alstore: cannot read pass state` with the cause on stderr, print nothing on stdout, leave the file in place
  and exit with the new code 4 (1, 2, 3, 64 and 75 keep their meanings). The CLI refuses instead of moving the
  file aside because a person runs it and decides. The save now fsyncs the temp file and the directory (the
  directory sync is skipped where the volume cannot sync a directory), so a power cut cannot leave a zero-byte
  state under the real name.
- **`api_calls.cost_usd` now prices 1h-tier cache writes at the 1h rate (TRDD-K4XQ7M2B).** The
  forensics indexer (`forensics_scan.rs`, the live one; `src/forensicsIndex.ts` `apiCallParams` is its
  TypeScript parity twin, not in the shipped bundle; imported only by tests, the parity generators and the unbundled `src/mcpServer.ts`) passed `0` as the 1h
  cache-write argument, so every 1h write was priced at the 5m rate (1.25x input instead of 2x) while
  the same row's `billable_weight` already used the measured tier split. It now passes the row's
  `tier_1h_tokens`. **Numbers for 1h-heavy rows of Claude (Anthropic-priced) models go UP**, by up to x1.6 on the cache-write bucket (the
  old figure was 37.5% low); flat-total rows (both tiers 0) and 5m-only rows are unchanged. **Cutover:**
  a cost series spanning this version shows a step up that is an accounting correction, not a cost
  increase. **Only rows indexed from this version on use the 1h rate; existing rows keep the old
  value**: there is no rebuild command, and the indexer rewrites a row (keyed on `call_id`) only when
  it re-scans that call's response body inside its bounded window. `cost_usd` and `billable_weight` now
  read the same tier field; they can still disagree on a row whose tier split does not match its
  cache-write total, which `cost_usd` reconciles and `billable_weight` does not (TRDD-M6SVB8UY).
- **The burn tick and the scope pass stopped copying the whole corpus per session.** The live profile
  put 14,071 of 14,071 samples in `composition_project_map` -> `IndexMap::get_index_of` ->
  `_platform_memcmp`: the `sessionId -> project` map was rebuilt once per session, and the burn tick
  deep-cloned the entire consumption-event corpus once per session, once more per account, and once
  more per session status. The map is now built ONCE per scope pass, and the burn helpers borrow
  (`&[&Value]`) instead of cloning. One burn-status pass over 40 sessions now allocates 385,015 B
  against the old shape's 58,945,536 B — 153x less — and the scope-pass test is mutation-verified
  (reinstating the per-session build fails it with 13 builds over 12 sessions). No client-visible
  output changed: every string and every JSON shape is byte-identical, and the TS oracle parity test
  still passes (TRDD-9VX3WTGU).
- **The hook-spool drain's durability verification is an OFFSET SEEK, and the read volume is now
  measured rather than asserted.** The Rust port had re-read the whole 69 MB day bucket and scanned
  every line, once per spooled event; a drain tick over ~1,248 spooled events therefore read ~86 GB
  and allocated ~86 GB of transient strings. It now seeks to the recorded byte offset and reads
  exactly that many bytes. The verification also reports how many bytes it actually read, so the
  read volume is a number the code produces instead of a claim about the code — a new test pads the
  bucket past 4 MB and asserts the verification read exactly the appended line length. The
  verify-before-delete rule is unchanged: the spool file is unlinked only after the verification
  returns true, and every shortfall keeps it (TRDD-K3WDPR7M, TRDD-VIEFSSKZ).
- **The store's CLI DuckDB sizing is bounded.** `alstore pass` sized its DuckDB from the machine's
  resources, and one pass grew to 4.8 GB RSS. The CLI now sizes DuckDB to 1 GiB with 2 threads, and
  an override is accepted only through `AGENTLENS_DUCKDB_MEMORY_LIMIT` /
  `AGENTLENS_DUCKDB_THREADS` — a rejected override falls back to the bounded default with a message
  on stderr, and stdout stays exactly one JSON line so the drain loop's parser is unaffected
  (TRDD-CQ4652DQ).
- **The deploy ships the Rust half.** `scripts/safe-deploy.sh` built only the JavaScript bundle, so a
  deploy left 81 rust-core commits unshipped — the deployed `alcore` IS the server (the TypeScript
  server was retired in 567fc5c2), so nothing in Rust reached the running binary. The script now
  builds, stages, code-signs and verifies the Rust binary as well, and the verify compares the
  running server's binary by INODE rather than by path. A Rust stage that fails says the Rust half
  is SUSPECT instead of reporting a healthy deploy (TRDD-KRJNTSQH).
- **Cache-risk causes are graded by the Claude Code version that ran them.** From 2.1.273 `/upgrade` and
  `/extra-usage` are no longer a cache risk and `/login`/`/logout` are `ambiguous`; from 2.1.267 plugin
  reload, plugin change and MCP toggle are `ambiguous`; from 2.1.260 an `/effort` change on Fable 5.1 is
  `ambiguous`. Every other model and version stays `certain` (TRDD-ZQQYRYBO I6).
- **Compaction is detected by one shared predicate** (`system`+`compact_boundary`, `isCompactSummary`, or
  `type: "summary"`) in both engines; a boundary-only compaction previously never reset the dedup set and
  rendered no post-compact block. Dedup is now by content hash since the last boundary, and
  `meta.attachmentKind` can no longer be `"instructionsRule"` (a rules file reads `claudemd`)
  (TRDD-ZQQYRYBO I9b).
- **`hook-context-cost` counts dispatches, not hook fires**: Claude Code emits one event per dispatch
  covering every matching hook, so the SubagentStart average already is the per-spawn figure
  (TRDD-ZQQYRYBO I15).
- **The 1h cache-write backfill replaces the withdrawn re-parse** described in the cost entry below: a
  card missing `cacheCreate1hTokens` is patched from a usage-only read of its transcript, never rebuilt;
  it runs one 200-file chunk per sweeper iteration after waiting changes drain, saves only the patched
  cards, and the 60 s full sweep can no longer be skipped by a steady stream of changes
  (TRDD-ORGJ0E3G, TRDD-TWDGR75R).
- **A session/card's `cost_usd` (and `speedBlendedCostUsd`) billed every cache write at the
  5-minute rate, even when the transcript's own `usage.cache_creation.ephemeral_1h_input_tokens`
  showed it was 1-hour tier.** Main-conversation sessions on a subscription are ~100% 1h-tagged
  (CLAUDE.md cache doctrine #3), so this undercounted them by roughly 10% (measured: $29.2513
  reported vs $32.4828 tier-aware recompute on one 230-call session,
  `reports/cc-alignment/20260924_142509+0200-acceptance-7ab3ebfc.md`). Root cause: the log-scan
  accumulator (`agentlens-logscan`'s `Buckets`/`ClaudeAccum`) never extracted the 1h/5m split at
  all, so `mcp_tools.rs`'s `session_cost` and `log_reader.rs`'s `speedBlendedCostUsd` had nothing
  to pass `calc_token_cost_usd` but a hardcoded `0.0` for the 1h argument. Now `Card` carries a
  `cache_create_1h_tokens` subtotal and both call sites use it. **The idle-session backfill is
  NOT SHIPPED YET.** A targeted re-parse (`LOG_INGEST_VERSION` stays 7 — a proposed 7→8 whole-corpus
  bump was reviewed and rejected, see below) was implemented — a card restored from a pre-fix delta
  log, or one whose backing transcript file hadn't changed since a restart (so the sweeper's
  `unchanged()` short-circuit would otherwise skip it forever), would have its missing
  `cacheCreate1hTokens` rebuilt by dropping that ONE file's saved offset and re-parsing it on the
  next sweep — but it was WITHDRAWN (`TRDD-ORGJ0E3G`) after an isolated full-size run of the
  re-parse build caused a card-store OOM (`TRDD-TWDGR75R`: re-parsed cards are larger, roughly
  doubling `cards.duckdb`, which then exceeds DuckDB's 256 MiB buffer-pool limit on the next
  summary scan). Until a replacement (a usage-only patch that adds just the 1h token count to a
  restored card, instead of rebuilding it) ships, a session missing `cacheCreate1hTokens` keeps
  reading it as `0` (the exact pre-fix behavior, never a crash or a wrong-direction change), so a
  cross-session total mixes tier-aware and 5m-rate cards (~10% measured on one session). This is the same defect
  *shape* as `TRDD-K4XQ7M2B` (unfixed as of this entry) but in the session
  **card**, not the per-call `api_calls` forensics row — the two are tracked and fixed separately.
  Other `calc_token_cost_usd` call sites that still pass a hardcoded `0.0` (e.g.
  `context_composition_index.rs`, `heartbeat_cost.rs`, `forensics_db.rs`) were left unaudited;
  each is a candidate for the same bug and out of this fix's scope.
- **A `LOG_INGEST_VERSION` 7→8 bump (see above) was proposed for the backfill, then RETRACTED
  before shipping.** `DurableState::restore()` treats a version mismatch as "restore nothing", and
  the cold rescan that follows only rebuilds cards from transcripts still on disk — so any session
  whose transcript Claude Code's own `cleanupPeriodDays` had already deleted, or whose
  Codex/Copilot/OpenCode source had rotated, would have vanished from the dashboard permanently: an
  unbounded history loss to backfill one bounded field. `restore()` now keeps every card
  unconditionally, and only for a card that is missing `cacheCreate1hTokens` AND whose source file
  still exists does it drop that one file's saved read offset — forcing exactly one targeted
  re-parse instead of a whole-corpus cold rescan. `LOG_INGEST_VERSION` stays 7.
- **`claude-sonnet-5` was being priced 50% high since 2026-09-01.** Its entry carried a
  `scheduledChange` reverting the $2/$10 per-MTok introductory rate to a $3/$15 sticker on that
  date; the reversion was withdrawn upstream (CC 2.1.243, 2026-08-25) but the flip had already
  fired, so every sonnet-5 cost figure — `/cost`-style rollups, `investigate_burn`, the dashboard,
  and the Rust core's embedded copy of the table — read high for three days. Now $2/$10 at every
  timestamp, **measured** rather than taken from the changelog: 7 real post-2026-09-01 sessions each
  solved to exactly $2.0000/MTok against Claude Code's OWN reported `costUSD` and token counts
  (at $3 the largest sampled session would have cost $60.58 against the $40.39 actually reported).
  **Rows already written are not healed** — `api_calls.cost_usd` / `sessions.cost_usd` indexed
  between 2026-09-01 and 2026-09-04 keep their high figures until reindexed; only future
  computation is corrected. The `scheduledChange` mechanism itself is retained for the next real
  rate change; no entry uses it today, so its behaviour is now pinned directly in both languages
  rather than through whichever model happens to have a promo. Also regenerates
  `rust-core/.../pricing.json` and the pricing parity fixture, which had additionally been stale for
  `claude-fable-5-1`.
- **The diagnostics skill armed `Monitor` with `persistent`, removed in Claude Code 2.1.271.**
  Added a `check-no-monitor-persistent` guard.
- **Opus 5.5 (the default Opus since Claude Code 2.1.280) was priced at Opus 5 rates, about 2x
  too high** — the table had no key for `claude-opus-5-5`, so the longest-prefix match fell back
  to `claude-opus-5`. Added `claude-opus-5-5`, `claude-opus-5-5-fast`, and `claude-mythos-5-1`.
  `billableWeight` (the ranking used by `investigate_burn` and "worst config" comparisons) also
  hardcoded cache reads at a flat 0.1x input and writes at 1.25x/2x; it now uses each model's own
  cache-read/write rates from the pricing table, since Opus 5.5 and Fable/Mythos 5.1 read caches
  at 0.05x/0.025x, not the historical 0.1x. **Rows already written are not healed** — same as the
  `claude-sonnet-5` entry above, `api_calls.cost_usd` / `api_calls.billable_weight` indexed before
  this fix keep their high figures until the forensics index is rebuilt.

- **`agentlenspro setup` and the launch repair now honour `AGENTLENS_DATA_DIR` (TRDD-TYOQA14F, c24058ce).** Setup read only `DATA_DIR` and ignored `AGENTLENS_DATA_DIR`, the variable every other verb reads first, so for a user who set it, setup and the launch repair converged and started a server in `~/.agentlens` while `server stop`, `server status`, the hooks and the server lookup used the chosen folder. It now resolves the folder like every other verb (`AGENTLENS_DATA_DIR`, then `DATA_DIR`, then `~/.agentlens`) and reads the revive brake and the kill-switch in that folder. A user who sets only `AGENTLENS_DATA_DIR` and still has a server running in `~/.agentlens` meets a one-time refusal that names that server and gives its stop command (`AGENTLENS_DATA_DIR=<dir> agentlenspro server stop`). The environment step also no longer counts any answer on the UI port as our own server: it requires our own server to report the OTLP port.

- **`agentlenspro cache-expired` no longer runs the first-run self-heal (TRDD-CS2W7E77, TRDD-YL3EWT6N, 42017224).** It was the one polled read verb missing from the read-only list, so on a fresh machine a looped `agentlenspro cache-expired` ran a full first-run setup (settings.json, hooks, telemetry env, the server step). It now never writes user config, like `cache-state`.

- **`agentlenspro setup` bounds its own waits (TRDD-V2HFI30L, 973aead7).** Its HTTP calls have an overall deadline of 10 seconds and its MCP calls of 15 seconds, on top of the idle timeouts, and its stop, verify and self-test loops are bounded by wall-clock deadlines, so a stalled or trickling server fails setup within seconds instead of hanging it.

- **`agentlenspro setup` checks ownership per port and refuses a stranger on the OTLP port (TRDD-V2HFI30L, 973aead7).** A port counts as ours only when our own server reports it as its own. Before, our server answering on the UI port let a stranger holding the OTLP port through the refusal.

- **`agentlenspro setup` never stops or restarts a server it cannot prove is its own (TRDD-V2HFI30L, 973aead7, 29ec567a).** A server is ours when `<data dir>/server.pid` names it as the live owner and its command line is a server (`alcore`, or the legacy TypeScript server), or when a process snapshot shows `alcore serve --data-dir <ours>`; a pid that a server reports about itself is never enough, and a CLI process is never taken for a server. A server that meets neither test is refused as "not provably ours", with the advice to stop it yourself or pin `UI_PORT`, `MCP_PORT` and `OTLP_PORT` to free ports.

- **The review gate no longer demands a review for the scratch writes of a declared-role worker (TRDD-QQ2XIIZ6, df8bfc70, d476914a, ed0fbd5e).** A fork whose directive declares its role (for example `ROLE: MEASURE`) was never recognised, because its first entry holds a tool result, so every scratch write it made re-armed the gate. The role is now read from the fork directive line, and it relaxes only a write whose target cannot be resolved and sits in an ephemeral directory (a temp, `mktemp` or date-stamped path); a write outside the ephemeral directories still arms the gate, and a worker with no declared role still arms it. Known residual, open on TRDD-QQ2XIIZ6: an `mktemp` assignment that may not run (a compound-command body, a continuation) can leave the variable holding an inherited value; exploiting it needs a declared-role worker evading on purpose.

- **The periodic card save no longer scans DuckDB under the state lock (TRDD-DA0GN1CS, e3c3c388).** The save read the whole card table while holding the state lock; a DuckDB out-of-memory there panicked the log sweeper and poisoned the lock, and ingestion stopped while the server still looked alive. The records now come from the in-memory card layer, with no DuckDB call under the lock.

- **An out-of-memory read of `cards.duckdb` at boot no longer deletes it (TRDD-0BDOV3WC, 4d5db2dc).** The old path deleted the file and rebuilt it from the card snapshot, which lags the saved read positions, so cards could be lost. The file is now reopened at a boot-only 1024 MiB limit and rewritten losslessly, which also compacts it. A failure of the rewrite itself, or an out-of-memory in the meta stage, still takes the old delete-and-rebuild path. A rewrite boot peaks at 1.84 to 1.88 GB of resident memory, against 1.33 to 1.34 GB for an ordinary boot.

- **Any panic now ends the server process, so the hook revive restarts it (TRDD-3RVTC1HY, 542ceca2).** A panic on any thread but the main one (the log sweeper, a request task) left the process running with nothing ingested (28 hours or more on 2026-10-14), and the hook revive, which looks only at the pid, never replaced it. The process now writes a `FATAL` line naming the panic location and exits with status 1; a 10 second alarm backstops a stuck exit. Request handler panics therefore restart the server instead of being absorbed.

- **When the card database is missing, unreadable or refused at startup, the server no longer trusts saved read positions that ran ahead of the card snapshot (TRDD-6B7VV2Z7, 3a5874a5).** It re-reads every log file, so missing or stale session cards are rebuilt; the cost is a full re-read of the transcripts on such a start. After an ingest-version upgrade, the stale card of a deleted transcript no longer comes back.

- **The first start on a reused card store brings the card log level with the store (TRDD-YR6WX7VQ, eef01b1d).** A card the store held and the card-log files lacked counted as already written and was never appended, and a key the store had dropped was never tombstoned. The first timed tick of the sweeper (about 60 seconds after start) now re-derives the hashes from the files and marks the cards dirty only when they differ, so the first save appends the missing cards in one save: 43,569 keys and 63,345,885 bytes on a copy of a 74,730-card store, with no tombstone and no compaction. Once per reused start the sweeper spends one file pass before its next loop: 0.34 s on that copy on a quiet host, 32.9 s under heavy host load. A stop that lands inside the pass exits without the forced save, as a kill would (TRDD-QXODI7TR); a start that dies before the first timed tick leaves the gap open until a later start lives a minute.

- **The launch message about lifting a kill-switch armed for a foreign telemetry setup now says that collection stays off under `AGENTLENS_DISABLED=1` (TRDD-RTHA7EWK item 4, abe31c03).** The message said only that the switch is lifted once the launch repairs succeed, which reads as if collection came back; with `AGENTLENS_DISABLED=1` set it does not, because the environment half keeps it off. The message now ends with "; collection stays off while AGENTLENS_DISABLED=1 is set" in that case.

### Changed

- **`config set captureRawBodies on` no longer mounts a RAM disk.** Bodies now write straight to
  `<dataDir>/otel-bodies`; the spool is being removed. The old code refused to write bodies to the
  SSD on purpose — capture now writes roughly 20 GB/day there (measured ~14 MB/min; the old code's
  own estimate was 30-35 GB/day), and until the drain change lands bodies are loaded only after 72
  hours or once the folder passes 8 GB.
- **`micro-worker` now starts without the user/project/local `CLAUDE.md` files** (CC >= 2.1.271;
  measured on this repo, 2026-09-24: first request 61,119 -> 11,167 tokens, Sonnet 5, 5-minute
  write tier), so user `CLAUDE.md` conventions no longer reach it. `agentlens-tldr-worker` is
  unchanged — it edits code in whatever project it is dispatched into, so that project's own
  conventions still need to reach it.

### Fixed (latent)

- **`forensicsIndex` priced every `api_calls` row at index time, not call time.** `calcTokenCostUsd`
  was called without its trailing `atIso` although the call's own `ev.ts` was in scope, so a
  historical row's cost depended on the day the indexer ran and a reindex would silently rewrite
  history — the exact failure the `scheduledChange` mechanism exists to prevent, unwired at the one
  call site that writes every cost row. No number changes today (no entry carries a scheduled
  change); the next real rate change now lands correctly.

### Known issues

Failure modes accepted for this release, none of them fixed in it.

- **The linux/amd64 Docker image was not started before the tag (TRDD-6MG5N1ZF).** It may fail to build, in which case no image is pushed, or build and fail to start, in which case a broken image is published as `latest` and under the version tags. The npm package is unaffected, and its publish does not wait for the image. The image is checked after the tag.

- **A sweeper that stalls without a panic leaves a server that looks alive while session cards stop updating until a restart (TRDD-WCENKH6T).** Nothing detects it. It may be a regression from 2.33.1: the steady sweeper loop takes the state lock directly at one site both at the 2.33.1 tag and now, but the functions it calls were not compared.

- **A stop that times out waiting for the state lock skips its final flush (TRDD-N60JUWU3).** The wait is bounded at 8 seconds now; at 2.33.1 it was unbounded. A lock held for 120 seconds was not run end to end.

- **The server exits when it reaches the 2048 MB memory cap or the whole-process footprint backstop (TRDD-7YPQWKPG, TRDD-768NEX6E, TRDD-12FGMAEP).** The hook revive restarts it with a backoff; that path was not run in the release checks.

- **A panic in a request handler ends the server process (TRDD-OLKITCS7).** It is then restarted by the hook revive, as above. The class of failure existed in 2.33.1, which already shipped the Rust server; how many panic sites a handler can reach now, against 2.33.1, was not measured.

- **At live size under host load, the forced save at stop can overrun its budget and the last read-position save is lost (TRDD-QXODI7TR), and the card-log file pass runs 5 to 59 times slower (TRDD-JKVUBKLR).** Neither was measured at live size for this release.

- **The durable cache-event history can be incomplete (TRDD-CAJ5RCP9).** Its growth bound is the api_calls retention (TRDD-OBJ4FK2T).

- **A single-card read can hold the state lock while it parses one transcript (TRDD-058RS3FB).** Everything else that needs the state lock waits for that read.

## [2.33.2] - 2026-09-01

Never published to npm; these changes ship in 2.34.0.

### Added

- **`agentlenspro cache-state [--project DIR] [--session ID] [--json]`** — is this project's main
  conversation's prompt cache warm or cold *right now*? Prints exactly `warm` or `cold` and exits
  0/1; a question it cannot resolve (no recent status-line sample carrying the `prompt_cache` block)
  exits 2 with stdout EMPTY, never `cold`. Issue #19 asked for a one-word verb over the persisted
  block; the block was already stored and `cache-expired --json` already resolved the row, so this
  is that row projected to one word through the same WAL reader. The verdict is anchored on the
  harness-reported `expires_at` and the `warm` bit together — the bit alone goes stale on an idle
  session (the status line refreshes only on activity) — and the formula was checked against
  26,690 live rows before shipping. `--json` echoes the stored `prompt_cache_*` fields verbatim
  plus `state`, `session_id` and `captured_at`; `cache-expired --json` now carries the same
  `promptCache` object additively, and its `warm` field is tri-state (`null` for a sample that
  states the deadline but no warm bit — a shape no captured row has had, but the verb refuses to
  read it as `false`).
- **alcore names the holder of a slow state lock** (TRDD-2R36W8Q1): every acquisition of the core
  state mutex records its call site, and a waiter that blocks for ≥ `AGENTLENS_LOCK_TRACE_MS`
  (default 250) logs `state lock waited N ms at file:line; holder file:line (holding for M ms when we
  queued)`; a guard held that long logs `state lock held N ms by file:line` on release. Profiler captures of a stalled
  server showed handlers parked on the lock with no holder in any stack — the holder had already
  returned by the time the sampler walked it — so the lock now attributes itself.

### Changed

- **rust-core dev builds write far less, for contributors building from the clone** (issue #18,
  TRDD-2C23ROPZ): `[profile.dev]` is now `debug = "line-tables-only"` and dependencies get no
  debuginfo at all. Measured like-for-like on the same target dir (decimal units): the statically
  linked DuckDB's C++ build output 3.10 GB → 0.47 GB per full rebuild (`libduckdb.a` 1.57 GB →
  0.25 GB), its rlib 5.7 → 3.3 MB, the `agentlens-core` test binary 39.4 → 34.0 MB. Workspace
  backtraces keep file:line; the shipped `--release` binaries are untouched. CI's rust-cache is
  now keyed on the root manifest too, so a profile change rotates the cache instead of restoring
  stale artifacts on every run.
- **The TypeScript server is gone.** `standalone/server.ts` (4,177 lines) and its private modules
  are deleted; alcore is the only backend on every spawn path (`server start`, the hook revive,
  `setup`, bare `agentlenspro`). A platform without a prebuilt binary gets a clear error naming
  it — there is no degraded TypeScript mode. `AGENTLENS_TEST_ENGINE=ts` no longer exists.

### Fixed

- **The composition routes and the `check_cache_expiry` tool no longer rebuild the session
  summary under the state lock** (TRDD-UTFVMVT8): the lock attribution above named the scoped
  compositions guard as the top holder on the live server — 82 holds on one pid, 16 of them ≥ 10 s,
  the worst 274 s, with the log sweeper queued 273 s behind it — and a per-statement split then
  measured 100 % of each hold in the inline summary rebuild the project-map resolver ran on a cache
  miss (12.6 s and 30.1 s per call at 27.7k sessions), with the other two statements at 0 ms. The
  three routes now read the summary through the off-lock path every other server route already
  uses (warm hit, else the freshest stale value, cold boot builds once) and take the lock only for
  the body refs, the scope resolution and the TTL context; the `check_cache_expiry` handler also
  clones its cards off the lock. The trade is stated, not hidden: the old path was always current
  at the price of that hold; the new one serves the snapshot the last completed rebuild started
  from, so its data age is up to about two rebuild durations — and a rebuild on the machine this
  was measured on (27.7k log sessions, 145k spans) takes about 6 s at its quietest, not
  milliseconds. A session younger than that answers `project: "unknown"` on a single-session
  composition (served, not cached — the next call resolves it) and is silently omitted from a
  project-scoped composition query until the next rebuild lands. Eighteen MCP tool handlers keep
  the old shape (TRDD-QE114936).
- **The hook spool never drained while the server stayed up** (TRDD-L6V1UUW0): alcore drained
  `<dataDir>/hook-spool` once at boot and never again, so a hook event spooled after boot (a 1 s
  delivery timeout during a stall is enough) sat there until the next restart — measured: 28 files
  spooled, 0 drained over 40 minutes of uptime. The drain now runs every 30 s
  (`AGENTLENS_HOOK_SPOOL_DRAIN_MS`, 5 s floor — the retired TypeScript server's cadence) with a
  200-file cap per tick so it never holds the state lock across an unbounded backlog. And a hook
  whose delivery fails no longer spawns a revive when `server.pid` names a live owner: 781
  `Refusing to start: another AgentlensPro server … already owns this data directory` lines in
  `server.log` were doomed twins launched by timed-out hooks against a server that was merely slow.
- **The in-server bodies pass was sized like the offline CLI and re-read the blob corpus on every
  verify** (TRDD-768NEX6E): each 60 s pass opened DuckDB with `memory_limit` 8 GB and
  `available_parallelism()-2` threads, and the verify-before-delete read `sha, data` from EVERY
  blob part file ever written (15k file opens, ~1.3 GB decompressed per minute on the reference
  store); five profiler captures of a stalled alcore were nearly all inside that multi-file parquet
  scan. The pass now runs at 2 threads / 2 GB like the server's other resident DuckDB uses, keeps
  a sha→owning-part-file index (built from the scan `open_store` already does, kept current on
  every flush), and scopes the verify read to only the files that own this pass's shas — falling
  back to the full scan whenever a sha is not yet indexed, so the delete gate never skips one. The
  `bodies pass:` log line now carries the pass's wall time.
- **`ensureRamDisk` leaked a twin RAM volume on a name collision** (TRDD-UIDUVNY8): when two callers
  raced (the login LaunchAgent's `spool ensure` against a `setup`/`config set`), both saw the mount
  point empty, both attached a device, and `diskutil erasevolume` mounted the loser at
  `/Volumes/AgentLensSpool 1`; the post-check then threw without detaching it, leaving a 2 GB RAM
  disk holding nothing but `.fseventsd` (and 1.4 GB of `diskimages-helper` RSS) for three days.
  The loser now detaches its own device and, if the winner's volume is visible on re-check,
  returns that mount — the race is idempotent instead of a leak.
- **`/api/server-stats` now reports the RAM-disk spool** (`bodies.spool`, TRDD-ZW4APOPI): dir,
  mounted, files, staged bytes, free/total bytes from `statvfs`, the back-pressure floor and the
  chore's active/spills state — it was a hardcoded `null`, so a spool at 100% (capture silently
  losing bodies) needed a `df` on the box to notice. `null` only when no spool is configured;
  `exists` says whether the path is there and `ownVolume` whether it is a real mount (a
  different device from the data dir) — a plain directory left on the boot volume after the RAM
  disk went away reports `exists: true, ownVolume: false` instead of the SSD's free space.
- **Bodies parked before 2.30.0's re-emit fix stayed parked forever** (TRDD-6SPXOV0P): a name already
  in `.pass-state.json`'s `strandedNames` was skipped before the verify gate on every pass, so the
  reclaim that makes a ts-only mismatch benign could never see it — 307 files (144 MB) sat
  "PARKED" on the reference machine a week after the fix shipped, across restarts. The pass now
  routes a legacy stranded name through the gate as the durable body it is (reclaimed, or
  re-ingested on a byte mismatch) and drops the park; an operator `--relocate-to` still wins.
- **alcore was shedding its own dashboard, hooks and MCP on machines with a large log corpus.**
  The admission controller's RSS wall was the Node server's absolute 5120 MB default; alcore's
  steady RSS is dominated by the parsed session corpus (~7 GB for 27k sessions), which the memory
  valve cannot shrink, so every non-exempt request answered `503 {reason: rss}` and each hook's
  503 fired a revive attempt. The wall is now half of physical RAM (5120 MB floor);
  `AGENTLENS_MAX_RSS_MB` still overrides.
- The publish workflow's registry-tarball verification retries for 10 minutes and warns instead
  of failing on CDN propagation — 2.33.1's run went red for a publish that had fully succeeded.
- `agentlenspro setup` recognised only the Node server in its PID-signature check, so a live alcore
  read as a foreign process.
- alcore reported spool backpressure as hardcoded `0 / false`; the free-space floor
  (`AGENTLENS_SPOOL_FLOOR_MB`, 64 MiB) is now probed every bodies pass and the counters are real.
- `investigate_burn` named `FORK_STORM` for one fat session rewriting its own prefix: sharing a
  transcript fingerprint only proves a shared transcript, not who wrote it. The storm verdict now
  requires ≥2 distinct session ids in the biggest fingerprint family; one id (or none extractable)
  is reported as `FAT_SESSION_REWRITES`, whose remedy is the opposite one (`/compact` the parent,
  not "stop the fan-out").
- `investigate_burn` priced every call at today's rate instead of the rate in force at the call's
  own timestamp, so a window straddling a scheduled price change (claude-sonnet-5's introductory
  rate ended 2026-08-31) was mis-costed, and re-running the same window on a later day changed its
  dollar total. Each response is now priced at its own timestamp, on both the TS and Rust sides.
  Per-call pricing is also what the >200K long-context surcharge requires (a per-request step on
  the models that carry one: the Gemini Pro rows, gpt-5.4, gpt-5.5, the legacy claude-sonnet-4 1M
  beta); the captured bodies are Claude traffic, which carries no surcharge today, so no existing
  estimate moves on that account.
- alcore's `investigate_burn` coverage lacked the `captureGaps` report (bodies silent ≥30 min while
  hook events kept arriving) that the TypeScript investigator had shipped in 2.30.0; ported.
- alcore's embedded rates table had fallen behind `pricing.ts` (no `claude-fable-5-1` row, so that
  model priced by prefix match); re-exported.

## [2.33.1] - 2026-09-01

> 2.33.0 was tagged but never reached npm: its publish run failed in the unit-test gate because the
> workflow restored the executable bit on `alcore` only, and the cross-engine parity tests — which
> now find the other three Rust binaries — failed with `EACCES`. 2.33.1 is the first published build
> of this line and carries everything listed under 2.33.0.

### Fixed

- The publish workflow restores the executable bit on all four downloaded Rust binaries.

- **`claude-fable-5-1` (Claude Code 2.1.257's new default Fable) now has its own rate-table entry**
  — $10/$50 per MTok with the documented $0.25/MTok cache read. Without an explicit key the
  longest-prefix lookup silently priced it at `claude-fable-5`'s $1.00 cache read (4× high). Rates
  are doc-sourced from the changelog; a test pins the entry as distinct from fable-5.

## [2.33.0] - 2026-09-01

### Changed

- **The Rust server (alcore) is now the backend everywhere on a machine.** All 14 measured parity
  gaps vs the TypeScript server are closed (admission control + body cap, hook-spool drain, MCP
  CORS, P5 burn calibration, the account join in span summaries); the full unit suite runs green
  against alcore and boots it BY DEFAULT (`AGENTLENS_TEST_ENGINE=ts` opts out); and every server
  spawn path — `server start`, the hook auto-revive, and `setup` — now picks the engine through the
  same resolver, so the TS bundle can no longer resurrect itself after a restart.
- CI builds a release `alcore` before running the unit suite (and the publish workflow reuses the
  linux-x64 binary artifact), so CI exercises the Rust engine instead of silently riding the TS
  fallback.

### Added

- **`agentlenspro cache-expired` is now authoritative on Claude Code ≥2.1.252**: the harness
  states the prompt-cache deadline itself (`prompt_cache.expires_at` in the statusline payload),
  and the verb reads the newest captured sample off disk — no server, no idle-time inference.
  Older payloads and `--threshold-minutes` keep the server-side inference.
- The statusline store guarantees all 12 flattened `prompt_cache_*` columns, and
  `statusline-history cache` resolves its 5m/1h cost bracket to ONE figure from the harness's own
  `ttl` field, printing the harness `misses` counter beside the computed verdict.
- `PreModelSwitch`/`PostModelSwitch` lifecycle hooks (Claude Code 2.1.251) are captured — the
  automatic model switches (safety-classifier fallback, plan-mode toggles) that invalidate the
  prompt cache with no transcript trace now get timestamped.
- alcore's `/api/server-stats` reports the capture gauges (`bodies.live`, `bodies.parked`), so
  `server status` prints the full capture line against the Rust server.

### Fixed

- The `cacheBreakTimeline` unit tests no longer scan the live hook-events store through an
  unset `hookEventsDir` — the source of their load-dependent timeouts.
- Two sonnet-5 pricing tests are pinned to a promo-era timestamp; the scheduled 2026-09-01 rate
  change (intro → sticker) fires correctly and no longer fails undated lookups.

## [2.32.0] - 2026-08-29

### Added

- **`agentlenspro model-headroom <model>` — is THIS model's own weekly window spent?** Some models
  (Fable) are metered by a weekly window separate from `weekly_all`, so the aggregate cannot answer
  whether that one model is callable: at `weekly_all` 37% and Fable 100% the account looks healthy
  and the advisor is unreachable. The interface is the exit code — `0` ok, `1` exhausted (at/above
  95% of its own window), `2` unknown — so an agent can branch on it before spawning a minutes-long
  consultation: `agentlenspro model-headroom fable -q && …`. It never reports `ok` for a question it
  could not answer: a payload carrying only `weekly_all` is `unknown`, not headroom (TRDD-VNKPUAY4).

### Fixed

- **The dashboard/API stopped answering under a parallel-session fleet, while ingest stayed
  healthy.** `summary_cache` is keyed on `data_version`, which bumps on every ingest — so at
  2,600 spans/s (100 sessions × 26/s) the key moved ~130×/s while one rebuild over the 1M-span
  window took over 20 s. The exact-match key could never be satisfied, every reader missed, and
  every reader then *queued on the rebuild mutex*: `/api/server-stats` returned nothing at 20 s
  while `/v1/traces` answered HTTP 200 in 0.3 ms. Admission is now `try_lock` — a reader whose
  cache missed while a rebuild is in flight is served the last good summary instead of blocking,
  so at most one request ever pays for a rebuild (TRDD-2R36W8Q1). A staleness *tolerance* was
  rejected as a non-fix: it controls how often a rebuild starts, not how long a reader waits.
  Rebuilds still run back-to-back at one core under sustained ingest; the upgrade for that is an
  incremental summarizer, tracked separately.
- **The subagent adversarial-review gate never enforced.** `agentlenspro review-gate` on
  `SubagentStop` was observe-only unless `AGENTLENS_SUBAGENT_REVIEW=on`, and no hook environment
  sets that — so a subagent that edited files and returned without a review was always allowed
  (measured: one `Write`, no fork, allowed live and on replay). It now has the main gate's
  polarity: enforced unless `AGENTLENS_SUBAGENT_REVIEW=off` (TRDD-6QV50JNN). Two guards came
  with the flip: both gates honour Claude Code's `stop_hook_active` and never issue a demand they
  could not persist (an unwritable tmpdir used to block every fire, forever), and a subagent whose
  definition lists `tools:` without `Agent` is not asked to spawn a reviewer it cannot spawn.
- **`--install-hooks` removes the loose review-gate `.js` scripts the verb replaced.** Both were
  wired to the same events and shared the same tmp state files, so every Stop/SubagentStop ran the
  gate twice and burned the breakers at double rate.
- **OTLP ingest no longer serialises behind one fsync per payload** (TRDD-HFV4AIT7): the JSON parse
  runs before the state lock on the request's worker thread, and durability is the existing 5 s
  flush tick. Measured 131 → 300 req/s on the flood benchmark (`scripts/bench/`); the remaining
  one-core ceiling is the summary rebuild under the same lock, addressed next.

## [2.31.1] - 2026-08-28

### Fixed

- **Shell-template injection (both servers, introduced in 2.31.0).** The six `@@TOKENS@@` were
  filled by a CHAIN of replaces, so each step rescanned the previous step's output — including the
  inlined session JSON. A session whose prompt was the literal `@@SIDEBAR_INIT_JSON@@` had the
  sidebar JSON spliced into the summary JSON string, terminating the literal and running the rest
  as JavaScript in the dashboard's origin. The first victim would have been a maintainer working
  on this repo, whose transcripts contain exactly those tokens. Substitution is now ONE scan
  (`src/shellTemplate.ts` / `ui.rs::substitute_tokens`), unit-tested with a token-carrying value.
- **alcore emitted base-path-prefixed asset URLs it could not route.** With `AGENTLENS_BASE_PATH`
  set, the Rust shell said `src="/lens/dashboard.js"` while `handle()` still routes the unstripped
  path — a 200 page that never loads. alcore now emits root-absolute URLs until the strip is ported
  too (both halves are on `ui.rs`'s deferred list; the TS server is unchanged).
- **Dotfile extension parity.** alcore's static route derived the extension from the whole path,
  so a media file literally named `.js` served where Node's `path.extname` (and the TS route) sees
  no extension and 404s. Now derived from the last component with a non-empty stem.

  All three were found by the adversarial review fork on the 2.31.0 commit
  (`reports/review-fork/20260828_223718+0200-85f0b08-review.md`).

## [2.31.0] - 2026-08-28

### Added

- **The Rust core serves the dashboard.** `alcore` answered `/api/*`, `/events` and MCP but had no
  route for `/` or the static assets, so with the Rust core selected (the default once real
  binaries ship inside the package, as of 2.30.1) `http://localhost:3000/` was a bare 404 while
  every programmatic surface reported healthy — a dark dashboard that looked like a dead server
  (TRDD-VHH7FXGC). `GET /` and `/index.html` now render the shell with the same two contract
  headers the TypeScript server sends (`Vary: X-Agentlens-Viewer`, the loopback-only
  `frame-ancestors` CSP), and the static route serves `media/` through the same 4-entry MIME map
  and the same separator-terminated containment check.

  The shell itself moved out of `server.ts` into **`media/index.html`**, one template with six
  `@@TOKENS@@` that BOTH servers read and substitute — the alternative was a 540-line copy inside
  the Rust crate that `check-no-mirrors` cannot see. The TypeScript server's output is byte-identical
  to before; the two servers' `/` responses are byte-identical after normalizing the three inlined
  data lines (build id, summary, sidebar).

  `alcore serve` now REQUIRES `--media-dir` and refuses to boot without an `index.html` there —
  a wrong dir would otherwise report "UI/API listening" and hand every browser the same silent
  404. The CLI passes it from the package root; a `cargo run` dev passes `--media-dir ../media`.

## [2.30.1] - 2026-08-28

### Fixed

- **v2.30.0 shipped to npm with none of its Rust binaries.** The registry tarball was 23 files /
  3.75 MB while the attested GitHub Release asset for the same tag was 144 MB. Cause: the
  `publish-npm` job did a fresh checkout and ran `npm publish`, packing its own copy from a tree
  with no `bin-native/` — so every guard in the `package` job (`verify-bin-native.js`, the
  16-executables-inside-the-tarball assertion, the SLSA attestation) passed against an artifact
  that was never published. Two different artifacts under one version, and the verified one was
  not the one users installed.

  `package` now uploads the tarball it verified, and `publish-npm` downloads and publishes
  exactly those bytes — which also means the published bytes are the attested bytes. Publishing
  a prebuilt tarball deliberately skips `prepublishOnly`: re-running the build there would
  produce different bytes than the ones that were signed.

  Two new gates, because the old ones could not have caught this: the binaries are re-asserted
  after the upload/download round-trip, and — the only check that actually measures what users
  get — the published tarball is read back **from the registry** and must carry 16 `bin-native`
  files. Anyone on 2.30.0 gets a working CLI that silently falls back to the TypeScript server;
  upgrade to 2.30.1 for the native core.

## [2.30.0] - 2026-08-27

### Added

- **`agentlenspro review-gate`** — a new CLI verb implementing the adversarial review gates for
  both the main agent (`Stop`) and subagents (`SubagentStop`), registered by `--install-hooks`
  and removed by `--uninstall-hooks`. Previously these gates existed only as loose per-machine
  scripts the package neither shipped nor installed. The `Stop` half forces an adversarial review
  fork after a claim-making turn before the agent may stop; the `SubagentStop` half is
  observe-only until `AGENTLENS_SUBAGENT_REVIEW=on`. `agentlenspro review-gate --directive` prints
  the directive the gate points at; the whole gate is sync (reads a local transcript tail off
  disk — no network) and disables with `AGENTLENS_REVIEW_FORK=off`.
- **`agentlenspro server stop --stay-down`** and a repair/unpark path for permanently-parked
  bodies (TRDD-8TM7I49X). A launchd-supervised server used to be revived out from under a
  deliberate stop; `--stay-down` now braces the supervisor's own entry point too, and 1,045
  bodies that were durably written but permanently stuck get an explicit repair pass. Server
  status also reports a `PARKED` bodies gauge and a `capture:` line showing the directory the
  server is actually capturing to (TRDD-0SA5QZTG).
- **Capture-liveness detection and honest burn-coverage gaps** (TRDD-4FMHW124): the server now
  tracks whether log capture is actually alive (statusline samples count as liveness signal,
  TRDD-8ADTIGKT) instead of silently reporting stale coverage as current.
- **A rejected credential is no longer indistinguishable from a server fault** (TRDD-NOASO2PC) —
  `get_account_status` and related usage tools now surface an auth-rejected state explicitly.
- **Pricing: long-context surcharge extended to 5 more models, and the GPT-5.4/5.5 context window
  corrected to 1,050,000** (TRDD-R4DHDK7L) — the surcharge is now encoded as a whole-request step
  rather than a per-token multiplier, matching how providers actually bill it.
- Internal: a from-scratch Rust core (`alcore`) reimplementing the server's ingest, storage, and
  MCP surface has been under active development this cycle (TRDD-DMWOBWFH, the bulk of this
  release's commit volume) as an opt-in sidecar behind explicit cutover flags. **It does not ship
  to users in this release** — the `agentlenspro-<platform>` companion packages are built but not
  yet published to npm, so every install still runs the TypeScript engine exclusively.

### Fixed

- **A kill-switch / brake bug where stopping the server could leave it un-liftable, or leave the
  brake silently unhonored on the next boot** (TRDD-8VGQK9L9). `ensureServer()` now honors the
  `NO_REVIVE` brake, the brake gate refuses the spawn rather than a still-reachable server, and
  boot logs record who started the server and whether the brake was set.
- **`server stop` from an isolated `DATA_DIR` could stop the wrong (live) server** (TRDD-BSDR4TRM).
  The server is now resolved by its own data directory — lock file first, PID cross-checked only
  on a data-dir match — instead of trusting a bare PID/port lookup that could hit a sibling
  instance.
- **The DuckDB memory ceiling no longer OOMs a full-store validate on smaller machines**
  (TRDD-IXVHM52P) — the default now scales to the machine's available memory, and the knob is
  named on the OOM error instead of failing silently.
- **A hook-revived server now logs** — it was being spawned with stdio set to `'ignore'`, so a
  supervisor-triggered restart left zero trace (TRDD-4FMHW124).
- **Burst-mode body reclaim is now distinguishable from a genuinely stuck spool** (TRDD-C5L779YI).
- **`validateStore` was unrunnable, leaving 493 bodies reported as unreadable for a fixable
  reason** — now fixed and runnable.
- Supervisor/writer-gate matching bugs that could leave `--stay-down` braking nothing: an
  `out/`-layout arm matched on an unrelated substring (`checkout/cli`), and the writers gate
  now also recognizes `out/`-layout supervisors, anchored to this product's own argv
  (TRDD-8TM7I49X).

### Performance

- **`check_cache_expiry` is memoized and abandons its walk on client disconnect** (TRDD-YST9ZJ90),
  cutting redundant work on repeated calls.

## [2.29.0] - 2026-08-18

### Added

- **`agentlenspro search` — transcript jsonl search via DuckDB** (TRDD-P31SWA8I). Search one
  session's transcript (tool outputs, agent responses, prompts) by literal substring
  (case-insensitive) or `--regex`, with `--role`/`--type` filters, `--limit`, and `--json`.
  `--session` takes an exact id or a unique >=6-char prefix. The whole query — line numbering,
  filtering, match-windowed excerpts, the honest total — runs in DuckDB's streaming NDJSON reader,
  so MB-sized tool_result lines never enter V8. Measured: a 147.6MB transcript, 20,792 matches,
  365ms. Disk-only (works with the server down); matches on stdout, coverage on stderr; exit 2
  when the transcript is not found (stdout empty), 64 on bad usage.

### Performance

- **`get_cache_event_log` no longer rescans the whole span store per call** (TRDD-7I5805QM).
  Sealed UTC-day segments are extracted once into a sidecar index; only today's live segment is
  parsed per call. Measured: 32.7s per all-history call → 3.9s (2.0s for the default 24h window,
  which the tool now uses unless `window: 0` asks for everything).
- **DuckDB thread pool is machine-scaled** (TRDD-7I5805QM): `availableParallelism - 2` (floor 4,
  `AGENTLENS_DUCKDB_THREADS` override) instead of a hardcoded 4 — 12 threads on this machine.

## [2.28.0] - 2026-08-18

### Fixed

- **`cache-expired` cold probes are tail-read bounded — no more intermittent 20-40s calls**
  (TRDD-CXPLAT01). The newest-session probe reparsed up to 12 transcripts synchronously (163.6MB
  measured on a 6-session pool); it now ranks candidates by a bounded 256KB tail read of each
  transcript, and the winner's verdict reuses the probed timestamp so the biggest transcript is not
  reparsed either. Measured: cold probe after a full server restart 2.29s (was 20-40s); warm 0.05s.
- **Codex telemetry auto-config no longer fails on configs that declare the exporter as a table**
  (TRDD-CODXTOML1). `safeConfigEdit`'s TOML op now consults the parsed tree before inserting: a key
  already present in ANY form — including a `[otel.exporter.otlp-http]` sub-table header the
  line-scan could not see — is the user's explicit choice and is skipped, never re-declared (the
  duplicate declaration made tomllib refuse the whole edit, leaving Codex silently unconfigured).
- **Stranded ts-mismatch body files no longer pin RAM-spool capacity forever** (TRDD-P8JGIEOG).
  Parked files are relocated once to the durable legacy bodies dir — destination proven
  byte-identical and fsynced before the spool copy is unlinked, mtime (the only true capture
  record) preserved — so a bulk wrong-ts event can no longer hold the fixed-size spool below the
  backpressure floor indefinitely.

### Added

- **Compaction cache-break causes carry evidence, not just inference** (TRDD-8ENYLEIO phase 3).
  The cache-break reports annotate COMPACTION events with `causeEvidence: 'hook' | 'inferred'`
  from PreCompact/PostCompact lifecycle hook events; an unlocalizable break inside a
  hook-attested compaction window is positively identified as COMPACTION. Sessions without hook
  coverage keep the text-shape heuristic, explicitly tagged `'inferred'`.

## [2.27.0] - 2026-08-18

### Fixed

- **The standalone server no longer grows its heap to the ceiling and dies** (TRDD-MFSUMOJ9 /
  TRDD-66IXMIGN). Four measured layers, each pinned by a heap snapshot on a cold-start OOM repro:
  per-card timeline entry + byte bounds; flattened truncations (a V8 `slice()` retains its whole
  parent string — a 200-char `resultSummary` was pinning a 352KB tool output); bounded accumulator
  pending maps; and a hot-tier policy — only sessions active within `AGENTLENS_TIMELINE_HOT_AGE_HOURS`
  (24h) carry timelines out of the parser, and only the `AGENTLENS_TIMELINE_HOT_CARDS` (50) most
  recent keep them resident. The repro that OOM'd in 45s under a 1GB cap now settles at ~350-530MB RSS.
  Cards report evictions via `timelineTruncatedCount`. Knobs: `AGENTLENS_TIMELINE_MAX_ENTRIES`,
  `AGENTLENS_TIMELINE_MAX_BYTES`, `AGENTLENS_TIMELINE_HOT_AGE_HOURS`, `AGENTLENS_TIMELINE_HOT_CARDS`.
- **Unknown flags now exit 64 on every CLI entry point** (TRDD-PIB6T4RU). `list`, `server status`,
  `statusline-history`, and every other subcommand reject unrecognized flags with usage on stderr
  instead of silently ignoring them.
- **`server status` no longer reports NOT RUNNING for a live but busy server** (TRDD-TABN063T).
  A pidfile-alive pid outranks a timed-out 800ms HTTP probe; the verdict is RUNNING (busy). A dead
  pid still reports NOT RUNNING with a non-zero exit.

## [2.26.0] - 2026-08-15

### Added

- **Per-model headroom rotation query on `get_account_status --all`** (TRDD-1UTH3B3V, USER-ordered).
  New flags `--model NAME` (which accounts still have headroom in that model's OWN weekly window —
  e.g. Fable — AND in both account-wide windows), `--with-headroom` (5h AND 7d both under the cut),
  and `--threshold N` (default 100 = "not used up"). The answer carries an explicit three-way
  verdict — `available` / `none-with-headroom` (every account POSITIVELY spent: the switch-model
  signal, never emitted on unknowns) / `indeterminate` — plus the live account, so a rotator never
  infers a verdict from an empty list. `--json` ADDS a `selection` block to the unchanged full
  answer (backward compatible), and every `AccountStatusRow` now also carries `modelWindows`: the
  `weekly_scoped` buckets classified through the same freshness/bound machinery as the account-wide
  windows (the verbatim `scopedWeekly` stays).

## [2.25.0] - 2026-08-14

### Added

- **Spool overflow now evacuates to disk instead of ever losing a body.** The 2.24.0 redirect
  protects only sessions that *start* after pressure hits — Claude Code's exporter reads its target
  directory once at launch, so an in-flight subagent keeps writing into the spool and its bytes died
  with an ENOSPC when the spool filled. Now, when free space drops under 256 MB
  (`AGENTLENS_SPOOL_EVAC_MB`), the oldest quiescent files (mtime ≥ 3 s — never a file still being
  written) are moved verbatim to the durable on-disk bodies dir: copy, fsync, rename, fsync the
  directory, and only then delete the source — a crash at any point leaves either the source intact
  or a durable complete copy, never neither. Compression to Parquet happens later on disk via the
  normal ingest pass. SSD wear is paid only during rare bursts; losing data is not.
- **The bodies pass is now driven by a flush law, not a bare clock:** it fires when staged bytes
  reach 12 MB, OR the 60 s latency backstop elapses, OR the spool is under pressure — whichever
  comes first. A fixed interval flushed 26 MB one hour and 200 KB the next; bytes are the direct
  signal for "how much would be lost on an unclean stop".
- **Sealed span-store segments are gzipped transparently** (measured 19.5× on a real day). Every
  reader handles both forms; a rare day where both forms exist (compression crash-recovery, or a
  late-arriving span) is merged by span identity rather than picking a winner, so neither a
  double-count nor a silent drop is possible.
- **Fallback burn costs are labeled for what they are.** When a model has no pricing entry (the day
  a new model ships) the burn monitor falls back to the cumulative statusline delta — which can span
  every turn since the previous sample and used to present a whole idle gap's spend as one turn,
  spiking the rolling $/hr ~4× silently. The event now carries `costIsIntervalTotal` and
  `intervalMs`, so consumers render "$X over Y ms" instead of a false per-turn cost. Cost is still
  never lost.

### Fixed

- **`server status` answered NOT RUNNING against a healthy, working server** whenever a full-store
  scan was in flight: the walk over millions of spans held the event loop for its whole 60 s+
  duration, so every listener starved. Two halves, both measured live: a line prefilter skips
  >90 % of `JSON.parse` calls (the parse-then-discard churn was also the mechanism behind the
  server's silent memory kills — rss sawtoothed 2.6→4.7 GB before, 3.0–3.3 GB after), and the walk
  now yields to the event loop between chunks, so status probes, ingest, and the dashboard are
  served *during* a scan (8/8 probes RUNNING mid-scan vs. every probe dropped before).
- **The single-instance lock could hand the store to two servers at once.** The pidfile write was
  not atomic (a live file was observed holding two interleaved pids), and the stale-lock takeover
  trusted `kill -0` — which lies for a recycled pid, with an observed ≥67 s window where two
  servers appended to one store. The lock is now published atomically (staged, fsynced, then
  `link(2)` — exclusive by construction) and records the owner's process start time (locale-pinned),
  so takeover happens only from a dead or recycled pid; a live owner is never taken over. Old-format
  locks keep the previous rule, so running installs are unaffected.
- **A `server start` that lost the boot race to an already-starting server reported a death.** The
  starter now recognizes the single-instance refusal in its own log window and reports the winner's
  pid instead of a false failure.
- **The analytics rollup could crash on large windows** — `Math.min/max(...times)` over one entry
  per session blows V8's argument limit past ~125 k sessions, the same defect class fixed across
  the summarizers; replaced with a bounded loop and pinned by a 200 k-span regression test.
- **Capture-hook timeouts were sized for an idle machine.** At the load averages a busy box actually
  runs (130+ observed), a cold CLI start alone exceeded the old 2 s budget, so hooks timed out and
  capture events were silently dropped. Lifecycle hooks now get 5 s (async — never delays a turn)
  and the gate 5 s; re-run `agentlenspro --install-hooks` and restart sessions to pick it up.

## [2.24.0] - 2026-08-12

### Fixed

- **Captured bodies were being dropped, and the cause was a drain too slow to keep up rather than
  a spool too small.** The RAM spool takes Claude Code's raw request bodies — about 21 MB/min,
  ~30 GB/day — and the ingest pass drains them into compressed Parquet. That pass was reclaiming
  roughly **1 file/s (~53 MB/min) against ~80 MB/min of burst inflow**, and `53 < 80` is the whole
  incident: the spool filled, and what arrived after that had nowhere to go. No flush cadence and
  no spool size appears anywhere in that inequality, which is why growing the spool would have
  bought minutes and fixed nothing.
  The delete gate is what cost the time. Before deleting a spooled file it reconstructs the body
  *from the store* and compares sha256 against the source's own bytes — sound, and deliberately
  kept — but it did that one file at a time, at **two DuckDB round trips each**, so a 200-file
  batch spent ~400 round trips. The row/timestamp check is now one bulk query over the batch's
  `(body_id, src_name)` pairs, and reconstruction runs in chunks of 32 rather than all at once
  (200 × ~881 KB is ~176 MB of strings in a single result set — bulk reconstruction was the named
  memory risk, so the chunking is load-bearing, not tidiness). ~400 round trips became ~15.
  **What is proven did not change, only how it is executed.** A body missing from the bulk result
  map defaults to *not* verified, so a silently dropped row can never authorize a delete — the
  fail-closed direction matters more here than the speed. Measured on the live server after
  deploying: drain **92.3 files/min against 24.9 arriving** (previously ~60), zero verification
  failures, and the backlog fell 600→255 files in nine minutes. The measurement counts deletions
  from a snapshot rather than net file count, because during recovery the net count *rises* while
  the drain is winning — a net count would have read as a regression.

- **The delete gate called a Parquet part "durable" before it was, and then deleted the source.**
  `flush()` never fsynced, so the read-back that authorized the delete could be served from the OS
  page cache — proving the bytes were *readable*, which is not the same claim. Severity depends
  entirely on where the source lived, which is why the barrier is gated rather than global: when
  draining the RAM spool the source is volatile anyway and a power loss takes it either way, but
  when draining the legacy on-disk bodies directory the source was already safe, and deleting it
  after a non-durable flush can lose data that was in no danger. The part files and their
  directories are now fsynced before the unlinks **when, and only when, the source was durable**.
  One honest limit, because overstating a durability guarantee is worse than not making one:
  `fs.constants.F_FULLFSYNC` is `false` in Node (verified empirically), so on macOS pure Node
  cannot force the drive's own write cache to media. `fsync(2)` asks the OS to flush its buffers
  to the device, which is a real improvement over never asking, and that is the entire claim.

- **A failed `server start` quoted other processes' history as its own diagnosis.** When a start did
  not answer, the error appended the last 8 lines of `server.log` — one append-only file shared by
  every process that ever started a server for that data directory (every hook's `ensureServer`,
  every concurrent CLI), carrying **no timestamps**. Measured on one machine: 29 accumulated
  `Refusing to start` blocks naming four different owner pids, three lines per block, so a default
  8-line tail straddled ~2.7 unrelated eras. The damage is an inversion, not mere noise — a refusal
  names the pid that **won** (*"another server (pid N) already owns this data directory"*), so the
  tail printed under a failed command reads as "N failed to start" when N is the healthy server you
  are being protected by. That misreading costs a restart that was never needed, and on this machine
  a restart interrupts every attached session. The tail is now scoped to the bytes appended since
  our own spawn: an attempt that wrote nothing says so, a log rotated underneath is reported as
  rotated rather than quoted from a stale offset, and the header states the scope, because "the last
  8 lines" and "the last 8 lines we wrote" are different claims. The guard's message is **not**
  silenced — a refusal your own child emits still prints in full, so a false alarm was not traded
  for a silent one.

- **A usage mistake exited 1, which is the watchers' abort signal.** `agentlenspro server` with the
  subcommand omitted exited 1, while `budget`, `watch` and `ctxmap` all exited **64** for the
  identical missing-argument shape. Exit 1 is reserved — `budget --watch` uses it to mean "stop the
  run" — so a typo was indistinguishable from a legitimate abort: the batch stops and the operator
  goes hunting for a burn that never happened. The fix throws `UsageError` and lets the existing
  type-based mapping produce 64, rather than hardcoding the number at the throw site where it would
  drift the moment the mapping moves. Found by running every verb and diffing the matrix; each site
  reads fine on its own.
  **`help <verb>` now answers for every management verb**, from the static usage text, touching no
  socket. It used to fall through to the diagnostics path, which resolves names against the
  server's live tool schema, and failed with `unknown tool "budget" (agentlenspro list)` — a remedy
  that leads nowhere, since `list` enumerates diagnostics tools and never CLI verbs. An
  unrecognised name still falls through and fails loudly: answering a typo with usage and exit 0
  would be worse than the dead end, because nothing would tell you the name was wrong.

### Added

- **`requests.log` now records RSS beside heap.** Each line reads `heap=…MB rss=…MB`, from a single
  `process.memoryUsage()` call so the two can never be sampled at different instants and report the
  impossible `rss < heap`. This is diagnostic groundwork rather than a fix: an investigation into a
  server death had stalled three times because heap alone cannot explain it. Heap sat at 1768 MB
  against a 6144 MB cap right up to the kill, which looks perfectly healthy — while on a *healthy*
  server heap measures 860 MB against an RSS of 2624 MB, so roughly two thirds of the real footprint
  (DuckDB's native arena, buffers, the segment index) is off-heap and invisible to that number.
  `--max-old-space-size` bounds V8's old space, never RSS, and an external kill acts on RSS. The
  underlying crash is **not** fixed and its mechanism is still not established.

- **The spool redirects to disk under pressure instead of dropping what it cannot hold.** When free
  space falls below a floor (64 MB), new bodies are written to the on-disk directory rather than
  discarded, and the valve releases only after free space recovers past twice the floor, so a spool
  hovering at the threshold cannot oscillate. It fires on transition rather than continuously, and
  it **fails open** — if free space cannot be read at all, capture continues rather than silently
  routing everything to disk on an unknown. This is a safety valve and is described as one: the
  throughput fix above is what actually keeps the spool from filling, and back-pressure is what
  happens when something else goes wrong. Its arrival is also what promoted the durability gap
  above from latent to live, since the redirect makes the durable-source path the travelled one.

## [2.23.1] - 2026-08-06

### Changed

- **The hooks stopped narrating other people's work into your agent's context.** AgentlensPro
  injects text into every agent through its gate hooks, and three of the four PostToolUse
  advisories had drifted into noise. Measured in one real session: `FANOUT_HEADSUP` printed
  `session f7385521… in …/EMASOFT-ASSISTANT-MANAGER; session 9e1dc393… in …/llm-externalizer` into
  an agent working on neither — other projects' session ids and directories, which the reader can
  neither act on nor is owed. `FAN_OUT_COLD_START` ended with the words "No action needed", which
  is the definition of a fact rather than an alert. `THRASH_UNATTRIBUTED` fired on writes that
  "could not be attributed to any session" — never provably the reader's — and its only
  instruction was to go run a CLI command later.
  The drift had one shape: each was added to explain a real finding to a *human* mid-debugging,
  and explaining is not interrupting. So the fix is a policy rather than four edits — text put in
  front of a model must be about its **own project**, **actionable right now**, and
  **significant**. The two non-actionable advisories are gone; the fan-out one now counts only the
  caller's own launches and names agent *kinds* instead of sessions and paths; the two denies and
  the stall messages keep firing (they stop the action, which is the whole point) but no longer
  name a foreign session or workspace; and thrash suspects — whose records carry no cwd, so they
  can never be shown to be yours — are counted rather than named.
  **Nothing was deleted from the detection, only from the interruption** — with one honest caveat:
  the fan-out and thrash *magnitudes* remain available through `--risk`, `investigate_burn` and the
  diagnostics skill, but `thrash.unattributed` and `thrash.coldStartSessions` had no consumer
  outside the gate, so those two numbers are now computed and surfaced nowhere. Giving them a home
  is open work; an earlier draft of this entry claimed they were still visible, which was wrong.
  Scoping matches the caller's own session first and its cwd second (a worktree subagent runs in a
  different directory but is still unambiguously the caller's launch) and fails *quiet*: a caller
  that cannot be identified gets silence, because an unprovable match must never become a
  claim. Verified first that `cwd` really is on both gate payloads before relying on it — an
  earlier inference from 173 stale records said it was not, and acting on that would have deleted
  a working advisory on a false premise. Ten tests, three watched to fail against the
  reintroduced leak.

### Added

- **The two events that say a session's working directory changed are now captured.** Claude Code
  2.1.219 added a `DirectoryAdded` hook and ships a `CwdChanged` one alongside it; both are now
  registered. They matter here more than they might elsewhere, because project attribution is keyed
  on cwd from end to end — the agent gate's own-project check, the hard scoping boundary in
  `get_cache_event_log`, `--project` — and all of it silently assumes one directory per session.
  `/add-dir` and `/cd` break that assumption and nothing else records the moment they do: the
  transcript keeps only the session id, and the OTEL bodies carry no cwd at all. Both are deliberate
  user actions, so they are rare rather than per-turn, which is the bar this hook list has always
  held to. The three siblings in the same family are deliberately left out — `FileChanged` and
  `MessageDisplay` fire constantly, and `InstructionsLoaded` only duplicates what `ctxmap` already
  reads out of the captured request body. The receiver needed no change (it accepts any
  `hook_event_name`), and `agentlenspro setup` migrates an existing install; **a hook change needs a
  Claude Code session restart to take effect.**

### Fixed

- **`get_cache_event_log` without `--window` killed the server, and with it every project's
  ingestion.** The command returned `socket hang up` and the server's pid changed; the log's last
  line was `tool get_cache_event_log start` and nothing after. Reproduced out-of-server, where the
  cause the fatal abort could not print appeared: `FATAL ERROR: Ineffective mark-compacts near heap
  limit — JavaScript heap out of memory`, at ~4 GB after 62 s. `windowHours` is optional, so the
  default was `undefined` — read by the scan as *all of history* — and `SegmentedSpanStore.loadRange`
  returns every span in the window in ONE array while the cache-ledger scan keeps only `api_request`
  and `compaction` spans. About a million span objects were materialized to be discarded on the very
  next line. Memory grew with the window, not with the answer: 1 h → 19 MB, 24 h → 478 MB, 168 h →
  dead, for a result that was 7 rows either way. It degrades with age rather than failing on day
  one, which is how it shipped.
  The store now exposes `forEachInRange(since, until, visit)` and `loadRange` is a thin wrapper over
  it, so the two cannot drift; the scan uses the visitor and holds only what it keeps. Measured
  across a 168× window range afterwards: **69 MB / 121 MB / 147 MB / 170 MB** — the residual growth
  is the retained events themselves, which any function returning them must hold. Out-of-process the
  call now COMPLETES where it previously aborted at ~4 GB, and one live run processed **184,212
  calls across the whole store history** in 36 s with the server's pid unchanged — a query that had
  never once finished. **The default was deliberately NOT capped** — a window cap would have hidden
  the accumulation rather than removing it, and made a legitimate full-history question silently
  partial.
  **Partial fix, stated plainly:** a later CLI audit re-ran the same command against this same fixed
  bundle and the server died again (pid 83918 → 37104, an OOM-kill signature in `requests.log`). So
  the tool's own allocation is bounded and that is verified, but the call is still not safe under the
  server's concurrent load, and the mechanism for the in-server death is not yet established. One
  passing live run was true and insufficient; the residual is tracked separately. Until it is fixed,
  pass `--window`. Wall time improved as a
  side effect (warm, same store, 24 h: 28.7 s → 3.1–5.0 s). Seven new tests, including the first
  ones this scan has ever had, falsified by deleting the `return` from the compaction branch — the
  exact bug a loop→callback rewrite invites.

- **Every 1M-context model was scored against a 200k window, so `ctxmap` reported context ~5×
  fuller than it was.** `windowSizeFor` inferred the window from a private regex that knew only
  `fable` and an explicit `[1m]` tag, while `shared/pricing.ts` has declared `contextWindowTokens`
  per model all along — two sources of truth for one fact, and the regex was the one that fell
  behind. It stopped being an edge case when Claude Code 2.1.219 made `claude-opus-5` (1M native,
  untagged) the default Opus: a 400k conversation on it read as 200% full. The inference now reads
  the pricing table, and keeps the tag regex only as a fallback for an id the table does not carry —
  so a long-context session on an unknown model still is not silently capped at 200k.
  The request's `betas` list now refines that **upward only**, and the asymmetry is the finding. The
  `[1m]` a user selects never reaches the wire — every captured body says `claude-opus-5`, never
  `claude-opus-5[1m]` — so `context-1m-*` in `betas` is the only in-band proof a call opted into 1M,
  and it is now honoured even for a model the table calls 200k. Its **absence proves nothing**, and
  the tempting inverse is measurably false: across this machine's spool all 180 `claude-opus-5`
  requests carried the beta while 137 `claude-fable-5` requests carried none — and fable still
  reached 645,803 input tokens in a single call, which a downgrade-on-absence would have reported as
  323% of a 200k window. The honest consequence is recorded rather than papered over:
  `CLAUDE_CODE_DISABLE_1M_CONTEXT` is real (it is in the 2.1.224 binary), but under it Claude Code
  simply omits the beta, which is indistinguishable from a model that never needed one — so it is not
  detectable from a body, and a 1M-capable model still reads as 1M. Seven tests: the two proof cases
  watched to fail with the beta path disabled, and the no-downgrade guard watched to fail against a
  version that adds the inverse inference.

- **A project path over ~200 characters made three different views silently report nothing.** Claude
  Code names a project's log directory after its path with every non-alphanumeric character replaced
  by `-`, and three places here re-derived that rule independently. It is no longer the whole rule:
  measured against 2.1.224 by running a real session from a 237-character path, a slug longer than
  200 characters is **truncated to exactly 200 and given a `-` plus a 6-character hash** (the
  observed directory was 207 chars ending `-4gwysy`, its first 200 identical to the naive slug). So
  all three derivations named a 245-character directory that cannot exist — and each failed
  silently in its own way rather than erroring. Measured end-to-end from a real 237-character path:
  `get_cache_event_log` compares its derived slug against *real* directory names, so it reported
  **0 rows and "1283 call(s) excluded as belonging to another project"** — and labelled that
  exclusion *"the scoping boundary working as intended"*, which is the failure describing itself as
  correct. `burnSeismic` and the spawn-call attributor read a directory that isn't there and found
  no transcripts, which is indistinguishable from a quiet machine. After the fix the same command
  from the same directory resolves to the real `…-4gwysy` name and returns the call.
  There is now one definition (`src/projectSlug.ts`), and it resolves an over-long path by reading
  what is **actually on disk** rather than computing a name. The hash is deliberately not
  reproduced: it matched none of md5/sha1/sha256/sha512 over the path or the slug, in hex or base36,
  from either end — so any formula written today would be a guess that resolves to a directory that
  does not exist, which is the bug again with more steps. A short path still resolves without
  touching the disk. Seven tests, three watched to fail against the old derivation (including the
  `< 200` boundary, falsified by changing it to `<=`).

- **A body the store already held was never reclaimed, so a fixed-size spool filled until capture
  died.** `ingestPass` took its `skipNames` set — seeded each boot from every `src_name` already in
  the Parquet store — and used it to filter candidates out of the pass entirely. The intent was to
  skip the re-read and re-hash of something already durable, which is right; the effect was that such
  a file was also never *deleted*, which is not. On a 2 GB RAM spool that is terminal rather than
  merely wasteful: the spool accumulates files the store already has, hits 100%, and raw-body capture
  stops silently. Measured on one machine: 3,615 bodies stranded, ~300 KB of headroom left, bodies
  being dropped. The skip now applies to the ingest alone — an already-durable file goes straight to
  the same verify-then-delete gate as everything else, so it is re-read, re-proven byte-identical
  against the store (bytes *and* its `(src_name, capture-ts)` row), and only then unlinked. A file
  whose name is durable but whose **bytes** are not is still kept and named in `failed`, because
  reclaiming on the strength of a filename is exactly the mistake the gate exists to prevent. Both
  regression tests were watched to fail against the unfixed filter, and the two pre-existing
  skip-set tests still pass, which is what proves the optimization itself was not thrown away. The
  server's pass log also gated on `ingested > 0`, so a pass that reclaimed thousands of files and
  ingested none printed nothing at all — it now reports reclaims, and how many needed no re-ingest.

- **`safe_config_edit` refused any transaction that removed a hook and re-added it.** The
  `remove_by_substring` postcondition asserted that no surviving element still matched the needle,
  but it was checked against the *final* document — after later ops in the same transaction had run.
  Re-registration is exactly that shape (remove the old entry, append the current one), so the very
  operation `agentlenspro setup` performs to repair a stale hook failed its own verification and
  rolled back, leaving the drift it was invoked to fix. The check now ignores elements that a LATER
  op in the same transaction re-added, and still fails when a survivor was never re-added. Two tests,
  the first watched to fail with the production error.

- **Turning raw-body capture OFF left the sink wired, and the repairer could never close it.** The
  capture-OFF delete guard compared `OTEL_LOG_RAW_API_BODIES` against `file:${bodiesDir}`, where
  `bodiesDir` came from `effectiveBodiesDir(dataDir, captureRawBodies)`. At delete time capture is
  false by definition and that resolver only consults the spool when capture is ON — so it returned
  the LEGACY dir and could never equal a key holding the SPOOL path. That is the ordinary lifecycle
  (capture ON writes the spool value; capture OFF then fails to recognise its own write), so the key
  outlived every `setup` run. Measured on one machine: `disable` set `rawBodies: false`, the server
  consequently stopped draining and size-capping the spool, while Claude Code kept honouring the
  stale key and writing — filling a 2 GB RAM spool to 100%, at which point capture died silently
  (332 zero-byte files) and 23 hours of raw bodies were never captured. The two halves of the
  mechanism also disagreed: `cli/setup.ts` already tested PRESENCE, so `setup` reported drift,
  reported "wired", verified, and FAILED — a repairer that could not repair, on every run.
  `resolveOptions` now returns `ownedBodyValues` (the resolved bodies dir, the legacy dir, and the
  configured spool) and the guard deletes when the live value is any of them. A value we never wrote
  is still left alone, because silently deleting a user's own sink would be real overreach.
  Two regression tests, both watched to fail against the unfixed code: the spool-dir delete, and the
  foreign-key counter-case that keeps the widening honest.

## [2.23.0] - 2026-08-05

### Fixed

- **`claude-sonnet-5` would have silently under-billed by 50% from 1 September.** Its table row
  carried the introductory $2/$10 rate with only a comment asking a future human to flip four
  numbers when the promo ends 2026-08-31 — and nothing fires on a date. The flip is now data
  (`ModelRates.scheduledChange`), resolved by `lookupRates` against the **call's own timestamp**,
  so a session recorded during the promo keeps reporting what it actually cost forever (the same
  reason `claude-opus-4-7-fast` is retained at its old premium rates) while a September call bills
  at the $3/$15 sticker. An unparseable timestamp resolves like an absent one — never to the
  pre-change rate, which a naive NaN comparison would have pinned it to.
- **`ctxvis` presented partially-measured turns as fully measured.** Its usage text promises "every
  number that says measured came from count_tokens; nothing is estimated" — but an element whose
  prefix could not be counted keeps its estimated value and is still summed into the turn total, and
  the warning fired only when *every* element failed. Ten estimated elements out of five hundred went
  out silently as a measured figure, into the persisted baseline store that later runs compare
  against. Any measurement failure is now named, and a partial one says so.
- **`ctxvis` dropped flags whose value was missing, and reported every failure as exit 64.**
  `--subject --json` left no agent marked as the subject (so the environment fingerprint that
  validates cached baselines came from an arbitrary one), `--baselines --json` wrote the baseline
  store to its default path while the caller believed they had redirected it, and `--html --json`
  produced no report — all exiting 0. Separately, every thrown error returned 64, so an unreadable
  baseline store or a corrupt capture told a caller its command line was wrong. `--html` is also
  validated up front now rather than after the run has already spent its `count_tokens` calls.
- **A wedged server froze the status line it was only supposed to observe.** The capture wrapper is
  documented as fire-and-forget — "a hung socket must not hold the status line hostage" — but it
  awaited the capture outright once the inner command had finished, so a server that *accepts* the
  connection and never answers cost the capture's whole 700 ms timeout on the render path. Measured
  through the installed command: **102 ms healthy vs 787 ms** against an endpoint that drops, past
  Claude Code's own 300 ms debounce, on every render. (A closed port refuses instantly and looks
  fine, which is why a suite that only tested "server down" never saw it.) The capture now gets a
  small residual budget after the child — it has already had the child's entire runtime to finish a
  ~5 ms localhost POST — so the healthy path is unchanged and the wedged path is now **157 ms**. With
  no inner command the capture is still awaited in full: there is no render to hold up.
- **`statusline --inner --subagent` ran the flag as the command.** `sh -c "--subagent"` exits
  non-zero, and a non-zero exit *blanks the user's status line* — the worst outcome this wrapper has.
  A flag where the command belongs is now treated as absent (capture-only, exit 0); deliberately not
  an error, because an error exits non-zero too and would cause the very thing it diagnosed.
- **`budget` could run its projection on one rate-limit window and its account cross-check on
  another.** `bindingWindow` has three values (`5h` / `7d` / `none`), and `none` — "neither window is
  projected to exhaust" — is truthy, so it slipped past the `|| '5h'` fallback and became the window
  key. Two consumers then resolved that key differently: the projection read the **5h** window while
  the account cross-check read the **7d** buckets, and `none` was printed as if it were a window
  name. Measured live: `bindingWindow: none`, 5h at **81%**, 7d at 31% — the "downgrade at ≥80%" rule
  was handed 31 and never fired, so `budget` answered **GO** with the 5h window at 81%.
- **`budget --with-risks` failed silently.** A dead risk endpoint produced zero `[burn-guard]` lines
  and no indication the feed was down — which reads as "no burn risks", the one conclusion the
  silence cannot support. Now reported once per outage, and once on recovery.
- **`budget --watch` overran the run window** by up to one poll interval before reporting completion,
  and reported the requested duration rather than the actual: 33 s for a 15 s window, printed as
  "(0m)". Now trimmed to the deadline (15 s), with both figures stated.
- **`budget` explained a rejected usage reading with a cause that had not fired.** Staleness has two
  causes — too old, or a window that has already reset — and every stale reading was rendered as an
  age in whole hours, so one dropped for the *reset* reason printed `NOT USABLE — the cached reading
  is 0h old (fresh)`. Every part of that contradicts the rejection, on the line whose job is
  justifying it. The cause is now named, sub-hour ages render in minutes, and the fetch reason is
  labelled `fetched:` (it describes how the reading was obtained, not why it was rejected).
- **`watch --metric tokens-per-min` reported a blind feed as a quiet machine.** The reader summed
  `fiveMinTokensPerMin || 0` across the account windows, which guarded an empty array but not an
  array of windows that carry no rate — those summed to a measured **0**, and a `NaN` did too.
  For a burn watcher `0/min` reads as "nothing is burning", so a threshold watch sat silent while
  blind, and the loop's own `blind` transition line (which exists to announce exactly that) fires
  only on `null` and so never could. It now sums the windows that carry a number and answers `null`
  when none do; a partially-reporting feed still sums what it has, and a genuine idle `0` is still
  `0`.
- **`watch --for N` was not a deadline.** The window was only checked at the top of the poll loop
  while the sleep was always a full interval, so the watch overshot by up to one interval and took
  one more sample — alerts included — after the window had closed, then reported the *requested*
  duration. Measured: `--for 1 --interval 900` ran ~15 minutes and printed "watch window elapsed
  (1m)". The sleep is now trimmed to whatever is left of the window, and the stop line states the
  actual elapsed time beside the requested one — verified end to end at **68 s** for that same
  command.
- **`statusline-history --session --json` answered about every session instead of the one you
  asked for.** `ctxmap` and `statusline-history` each looked flag values up through a private helper
  that mapped a flag-shaped value to `undefined` — deliberately, so `--out --json` could not create a
  file named `--json`. Avoiding the junk file was right; doing it by discarding the flag was not, and
  the command then ran as though the flag had never been typed. Measured: `--session --json` returned
  **14 sessions instead of 1** with exit 0, and the `--json` output reported no session filter at all;
  `ctxmap --list --limit --json` silently fell back to the default 20; both `--out --json` wrote no
  file and exited 0. A missing file is a nuisance — an unfiltered answer presented as a filtered one
  is a wrong answer with nothing in the output to say so. All of these now exit 64. Bare `--project`
  is unaffected: it is the documented spelling for "the directory I am in". Two latent issues
  surfaced in the process and are also fixed — `statusline-history` read its flag values inside the
  `try` meant for the time parser (so one flag would have reported a caller mistake as a return code
  while its siblings threw), and `ctxmap`'s catch had no `UsageError` branch, so a mistyped flag would
  have returned **1** — the code this project reserves as the watchers' ABORT signal.
- **`env --out` silently did nothing when given no path, and wrote a file named after the next flag
  when given one.** `agentlenspro env --out` printed the report to stdout and exited 0 — the caller
  asked for a file, got none, and was told everything was fine; `env --out --json` wrote a file
  literally named `--json` and never applied `--json`; `--out=` with an empty value was the same
  silent drop. All three now exit 64 with the reason. The underlying finding is that
  `argHelpers.strArg` had always implemented exactly this check for `watch` and `budget`, and three
  surfaces simply did not route through it — so the fix consolidates on that one validator (which
  gains an optional named expectation, e.g. "expects a path") rather than adding a fourth copy.
- **`--export-bodies --json` exported your whole raw-body archive into a directory named
  `--json`.** The ops flags took the next token as their value without checking that it was one, so a
  flag written where a value belongs was read as the value and the request was misread twice —
  silently, and reported as success. Measured: **345 MB / 542 captured request bodies** written into
  a directory named `--json` in the current working directory, untracked and un-gitignored, i.e. raw
  API payloads one careless `git add -A` from being published. Exiting the CLI does not stop it: the
  export runs server-side. `--out --json` was the same defect in miniature — exit 0, a file literally
  named `--json`, and the `--json` the caller asked for silently dropped. `--out`,
  `--export-bodies`, `--since` and `--until` now refuse a flag as their value (exit 64).
- **`--out` threw away the answer when its directory did not exist.** The tool call succeeded, the
  server did the work, and the very last statement failed with `ENOENT` — exit 1, payload gone,
  nothing to retry from but the whole call. `ctxmap`'s equivalent had always created the parent
  directory; the diagnostics path now does too, where the discarded work is most expensive.
- **The burn guard printed its advice line for the first episode only, then never again for the
  life of the process** — a guard meant to be armed for days. Its state Set held risk codes *and*
  two control sentinels, so `size > 0` (the test for "is an episode running") stayed true forever
  once the advice flag was added, the "episode over" branch never ran, and the flag was never
  cleared. The two flags are now their own fields, and the transition logic is a pure exported
  function: it went unverified because it lived inside an infinite polling loop with no seam to test.
- **`ctxmap --find` reported `(no match)` for text that was in the request.** Captures are JSON on
  disk, so a needle containing a quote or a backslash matches only its escaped form. The raw
  prefilter knew that and accepted either spelling; the stage that actually decides re-serialised the
  parsed body (escaping those characters again) and tested only the literal needle — so the file
  passed the first stage and was dropped by the second. In a tool whose job is answering "is X in my
  context", a false negative is indistinguishable from a true one.
- **`ctxmap --list` reported nothing when any one body directory was unreadable**, instead of
  reporting the ones that were: it was the last scan still calling `readdirSync` unguarded, and the
  configured spool is scanned first, so a single `EACCES` suppressed every capture. It also returned
  `EX_USAGE` (64) for an empty spool — a healthy machine that has captured nothing yet — which sends
  a harness looking for a bug in its own call; it now returns 2 and says when capture is simply off.

- **Every CLI verb on the MCP transport hung for ~75 seconds against an unreachable-but-not-refusing
  address.** `rpc()` (and its REST sibling) called `http.request` with no bound at all, so a
  black-holed connect waited out the OS timeout. Measured: `agentlenspro cache-expired` took
  **75,103 ms** — a verb documented to answer with the server DOWN — where the stall that motivated
  the hot-path work was 10.6 s. The earlier fix bounded `hook`/`gate`/`statusline`, which use a
  different transport; everything on this one was still unbounded. There is now a **connect
  deadline** (`AGENTLENS_CONNECT_TIMEOUT_MS`, default 800 ms) that bounds the CONNECT and
  deliberately not the response — a legitimate call can be slow server-side (`ctxvis` spawns an
  agent and measures two of its turns), while an unanswered connect is never anything but a dead
  endpoint. Same five commands now: 1,432 / 1,225 / 931 / 1,018 / 1,006 ms.
- **Nothing stopped the next hot-path command from shipping without that guard**, which is how this
  one existed at all. Every dispatched subcommand is now classified beside the dispatch — a
  wall-clock ceiling (`HOT_PATH_BUDGET_MS`) or an exemption **with a written reason**
  (`LATENCY_EXEMPT`) — and a table-driven test derives the command set from the source, so adding a
  `case` without classifying it fails rather than joining the untested set silently. It runs against
  an address that **DROPS**, never a closed port: a closed port refuses instantly, which is exactly
  why a thorough "server down" suite stayed green while the stall was live, and the test SKIPS loudly
  where the sandbox refuses instead of blackholing rather than banking a meaningless pass. The
  paired invariant (a write past the ~64 KiB pipe buffer must not be discarded by exiting early) is
  asserted on `exitNow` itself, so it covers commands added later too.

- **`--install-hooks` / `--uninstall-hooks` could delete another tool's hook from your
  `settings.json`.** Adding was already safe (`append_unique`, evaluated inside the transaction
  lock); *stripping* — migrating a previous-generation entry, or clearing dead spyglass ones — still
  committed the surviving array computed from the read taken BEFORE the lock, so a hook another tool
  appended in between was silently replaced away. Same for the now-empty case, which issued a
  `delete` on the same stale conclusion. Both are now predicates the transaction evaluates on the
  fresh array (`remove_by_substring`, with a new `prune_empty` for the empty case), so a concurrent
  foreign entry survives. One narrow exception is stated rather than hidden: a registration whose
  command no literal needle can express (the ours-matcher is a regex) keeps the whole-array replace
  for that event alone, because emitting a filter that matches nothing would report a strip that
  removed nothing.

- **The report named a perpetrator for a break that never happened.** `msg[0]` carries the
  CONVERSATION's identity — its `usertext` segment is the caller's own opening words, which are
  immutable within one conversation — but the block diff treated a divergence there as a changed
  block and filed it as `UNCLASSIFIED`. Measured over 2,003 consecutive real turn-pairs: **397
  diverge first exactly there, and every sampled one is a different sub-agent TASK PROMPT** sharing
  the parent's session id (sub-agent calls carry it). Nothing broke — each stream keeps its own cache
  — yet `get_cache_break_causes` crowned that segment *"Dominant AVOIDABLE perpetrator, 23.2%"*, i.e.
  told the operator to fix something that never happened. The existing A→B→A signature cannot catch
  these: it keys on model + tool catalog, and two sub-agents of the same type share both. Such pairs
  are now `SUBAGENT_INTERLEAVE` (an EXPECTED cause, excluded from the avoidable ranking).
  On the same 24 h window `UNCLASSIFIED` fell from **29.1% to 5.7%** (39 events → 4), the verdict
  moved to a real actionable cause (a mid-session model switch), and `MEMORY_FILE_CHANGED` — a
  genuinely avoidable 251k-token break — surfaced from underneath the noise. The discriminator is the
  segment KIND on BOTH sides: CLAUDE.md, the rules and the memory index are injected INTO `msg[0]`
  and DO change mid-conversation (a memory rewrite alone was 19% of classified break tokens here),
  so they keep their own kinds and their own causes; a compaction rewrite stays `COMPACTION`.

### Added

- **The cache-break classifier now models the documented causes it was missing** (TRDD-B9ERTBZ9), each
  detectable from raw request bodies we already capture — a documented cause we could NOT detect was
  deliberately left out, because an enum value nothing can emit implies coverage that does not exist.
  - `CACHING_DISABLED` / `BELOW_MIN_CACHEABLE` — the two ways to get **no cache at all, with no
    error**: a request with no `cache_control` marker anywhere, and a prompt under the model's minimum
    cacheable length. Both report `cache_read: 0` *and* `cache_creation: 0`, so the cache_creation
    floor used to drop exactly the turns that pay full input rate on every call; they are now admitted
    through it. The minimum is read from a **per-model table** (512 → 4,096 tokens, an 8× spread) and
    an unknown model yields no verdict rather than a borrowed threshold.
  - `LOOKBACK_OVERFLOW` — an unchanged prefix that still read nothing because ≥20 blocks were appended
    since the last write and the 20-block lookback window walked past the entry. Claimed only when
    `cache_read` is 0, which is what separates it from ordinary growth (growth finds its entry and
    reads it).
  - `WORKING_DIR_CHANGED` / `GIT_STATE_CHANGED` — the environment block and the startup git snapshot
    ride inside one large system block, so the positional block diff could only ever report "that
    block changed" and filed both under `UNCLASSIFIED`. Extracted as their own regions, hashed
    pointer-only (a cwd is an absolute home path and must never reach a report), and guarded so a
    region differing only by a timestamp is still named `SYSTEM_TIMESTAMP`.
  - `THINKING_CONFIG_CHANGED` / `EFFORT_PARAM_CHANGED` / `TOOL_CHOICE_CHANGED` — the request
    parameters rendered into the prompt, split out of the old blended `EFFORT_SWITCH` signature (which
    now covers only `speed`/fast mode). `output_config.effort` is present on **every** sampled request
    and was not captured at all, so an effort change simply landed in `UNCLASSIFIED`. Each fires only
    between two different EXPLICIT values: setting a parameter explicitly to the model default is a
    documented no-op and the per-model defaults are unpublished, so an absent→explicit transition is
    undecidable and stays unnamed rather than guessed.

## [2.22.0] - 2026-08-04

### Fixed

- **`statusline-history` rendered UTC under a bare `time` header while every sibling surface renders
  local.** On a UTC+2 machine two views of the SAME store disagreed by two hours with nothing marking
  the difference, so the newest row always looked ~2h old. Combined with the second defect below, the
  `cache` view — *the* falsifier for a claimed cache miss — was declared BLIND and abandoned
  mid-measurement while capture was live and 41s fresh. Times now render **local**, and every time
  column header carries the machine's `±HHMM` offset.
- **`statusline-history` gave no way to tell truncation from stale capture.** Most views are RANKED
  (by cost / write / peak) and every view is capped by `--limit` (default 40), so the newest row in
  the OUTPUT is unrelated to the newest row in the STORE. Every run now prints a coverage line naming
  the sort, the sample count, and the store's true newest sample with its age; a ranked result that
  hit the limit says so explicitly. `--json` carries `sortedBy` / `newestSampleTs` / `samplesInWindow`.
- **The cache-break classifier presented a guess as a verdict.** `cacheBreak.ts` set-diffs injected
  context blocks and names the first that changed — not the API's criterion, which caches the prefix
  ending at a `cache_control` breakpoint with a 20-block lookback. Measured: `system[0]` changes on
  every request while those turns bill 0.3–0.7% write, which alone disproves "first changed block
  wins". Every set-diff attribution now carries `attribution: 'block-diff-only'` and
  `confidence: 'low'`; `get_cache_break_timeline` (raw bodies, breakpoint-aware) remains the
  authoritative path and is what the remediation now points to.
- **Reload/MCP remediation text was wrong, not just imprecise.** `PLUGINS_RELOADED` told users to
  stop reloading plugins mid-conversation; the docs say skills, commands, agents, hooks, LSP servers,
  monitors and themes **never** invalidate the cache, only a plugin supplying an MCP server whose
  tools load into the prefix does, and since v2.1.163 the command refuses that reload without
  `--force`. `SKILLS_RELOADED` is not documented as a cache event anywhere and is now labelled
  INFERRED.

### Added

- **`UNATTRIBUTABLE` cache-break cause.** A write that dominates its turn (more written than read)
  with nothing in the diff to blame previously reported `broke: false` / `wastedTokens: 0` — silently
  hiding the costliest event the analyzer exists to surface. It is now reported with its real cost and
  **no culprit named**, because a wrong name sends someone to fix the wrong component. A modest write
  with no divergence still stays silent, so this cannot become a false-positive generator.

## [2.21.0] - 2026-08-02

### Added

- **`agentlenspro get_account_status --all` — where EVERY account stands, not just the live one.**
  A rotator deciding whether to switch needs the headroom of the accounts it is *not* on, and until now
  the only way to learn an account's status was to already be on it: you had to rotate to find out
  whether you should. No credential is read (the OAuth token contract is unchanged) — each row is what
  was already observed while that account was live, stamped, with a **per-window** freshness: `fresh`
  (measured), `aged` (past the TTL but not reset, so a LOWER bound), `rolled` (reset **and** this
  machine was already off the account when the new window began, so an INFERRED ~0%), `stale` and
  `unreadable` (both `null` **with a reason**). `unreadable` is never an absent row — "cannot read this
  account" and "this account has no headroom" are opposite signals, and a missing row reads as the
  second. It is assembled entirely from files, so it **answers with the server down**, which is when a
  wedged machine is asking. Per-model weekly buckets are reported separately and never folded into the
  verdict: a spent per-model bucket does not block other models.

- **Each account's usage reading is now archived instead of overwritten.** The cache was one file,
  replaced on every fetch, so a rotation destroyed the previous account's numbers outright. Readings
  are filed per account (`subscription-usage/<accountUuid>.json`, atomic write-then-rename) — the data
  `--all` reports from, and the part that cannot be backfilled.

- **`agentlenspro statusline-history` — the per-turn series Claude Code renders and never keeps.**
  The status-line payload is the richest per-turn signal on the machine: the 5h/7d windows at full
  float precision (every other source quantizes them to integers, a ±25% capacity error at low
  fill), the context window split by cache_creation/cache_read, the harness's own tier-aware
  `cost.total_cost_usd`, and — from `subagentStatusLine` — the **only** published per-subagent
  `tokenCount` against `contextWindowSize`, with the `effort` it runs at and the `cwd` that marks a
  worktree-isolated agent. It is captured into a compressed Parquet store (WAL → seal → ZSTD parts,
  ~15–18× on real samples, 90-day retention) and read by a fileless DuckDB, so **queries work with
  the server down** — which is exactly when someone is investigating a burn.

  Views: `project` · `sessions` · `subagents` · `windows` · `peaks` · `cache`. `--project [DIR]`
  narrows any of them to one repo — matching the workspace dirs **and** `cwd`, at the root or under
  it, so worktree agents are included and a same-prefix sibling is not; bare `--project`, and the
  `project` view on its own, mean the current directory. An empty result reads as **BLIND** (exit 1,
  "cannot see") and is never reported as "no burn".

- **`cache` view — the falsifier for a claimed cache miss.** Per-turn WRITE vs READ, with the cost
  bracketed 5m/1h because the write rate is TTL-tiered and the tier is not in the payload. Validated
  against the harness's own `cost_usd`: the 1h figure matches to four decimals on every sampled
  turn, the 5m figure matches none.

### Fixed

- **`resets_at` in a shape we did not accept was serving windows that no longer existed.** The endpoint
  sends it as unix seconds *or* milliseconds, as a number *or* a numeric string, *or* RFC3339; only the
  string form parsed, so a numeric epoch became `null` — and a null `resetsAt` silently disables the
  already-reset check, reporting a rolled window as current. Also: an unparseable percentage became
  `0` ("this window is empty") rather than `null`, and a window percentage spelled `used_percentage`
  rather than `utilization` read as no data at all.
- **A session's LIFETIME cost was billed as one turn on every server restart.** `total_cost_usd` is
  cumulative, so re-meeting a live session at `prev = 0` differenced its whole history into a single
  event — one account window read **$2,097.68** against 265,845 tokens, an implied $7,890/MTok
  against a $25 ceiling. The first sample of a session now establishes a baseline instead of a
  delta.
- **`peaks` presented an interval as a turn.** Sampling stops while a session is idle, so the pair
  bracketing an idle stretch carries every turn in between — a warm $0.35 turn read as a $5 cold
  write. The view now carries the gap and labels anything over 60 s `INTERVAL`.
- **One non-UUID session id blinded three of five views.** DuckDB infers a UUID-*shaped* string as
  the UUID type **per file**, and `UNION ALL BY NAME` then reconciles a VARCHAR file into it and dies
  (`Could not convert string 'x' to INT128`). Sources are normalized one file at a time, under a
  zero-row typed template that also guarantees every queried column BINDS — a column absent from
  every file in the window is a hard binder error that takes the whole view down, and the workspace
  block hits it on the entire subagent stream.
- **A WAL whose records could not be read was sealed anyway**, as all-NULL rows over a row count that
  passed verify-before-delete. One malformed line collapses DuckDB's inference to a single opaque
  `json` column; the store now refuses to seal that file rather than converting a recoverable
  degradation into permanent data loss.
- **An unreachable server froze the status line for 10.6 s per render**, and the same stall hit
  `hook` and `gate` on every tool call. The timeout was firing correctly — it bounds the REQUEST,
  while the aborted socket keeps the event loop alive. The paired fix is that a hot-path command
  which exits early must still flush stdout past the ~64 KiB pipe buffer, or `gate`'s verdict is
  truncated into a corrupted safety decision.
- Samples filed near a UTC-day boundary read as BLIND rather than as themselves; orphaned WALs from
  dead pids stayed raw instead of being sealed; `tasks[]` fields are read through JSON so a key
  missing from one part cannot kill the `subagents` view; one billing event is emitted per TURN, not
  per status-line render.
- **The account-window numbers were wrong three ways**, and `budget` rode the worst of them: a
  pre-upgrade cache file was reported as another account's, the window was labelled from the config
  file's claim rather than the token's own account, and `budget` now reports every model-scoped
  window by name and says which one binds.
- **Injected MEMORY files are named in cache-break analysis** instead of being filed as
  `UNCLASSIFIED`.

### Changed

- `ctxmap` caches exact counts and no longer uploads the preamble that cancels out; the fast paths
  now run the same checks that made the slow path trustworthy.

## [2.20.0] - 2026-07-31

### Added

- **`micro-worker` — the first of the shipped superoptimized agents.** A minimal-footprint worker
  for one bounded, fully-specified task, pinned to `sonnet[1m]` at medium effort with a four-tool
  surface (`Bash, Read, Edit, Write`). Omitting the `Skill` tool drops the entire skill catalog
  from its prefix, and carrying no MCP keeps the tool tier small — the two levers that dominate a
  subagent's startup cost.

  Two properties are structural rather than advisory. **Verification is unconditional**: the
  `obra/superpowers` Iron Law (*no completion claims without fresh verification evidence*) is
  inlined, and the evidence is folded into the output format, so a `[DONE]` without its
  `verified:` clause is malformed — a task cannot waive it and neither can the agent. When a
  prompt names no check, the agent derives the narrowest falsifying one and says which it used,
  or reports `[UNVERIFIED]`. **Its reply is one project-relative path and nothing else**: the
  report goes to `reports/micro-worker/<ts±tz>-<slug>.md` under the *parent project root* — never
  a linked worktree's `reports/`, which is thrown away with the branch — and its first line is
  the status line, so a caller reads the verdict with `head -1` instead of paying for the detail
  in context.

- **`verification-before-completion` skill**, vendored verbatim from `obra/superpowers` (MIT) with
  a provenance header pinning the upstream ref. The agent carries an inlined condensation because
  it ships without the `Skill` tool; the copy exists so the two can be kept in step.

### Changed

- **The npm tarball now ships `.claude/agents/` and `.claude/skills/`.** Without this the agent
  work existed only in the repo — the allowlist excluded it, so a published version delivered
  none of it. `.claude/project/memory/` (1.6 MB of internal engineering notes) and
  `.claude/settings.json` (whose hook references a script outside the allowlist) are deliberately
  left out; verified against `npm pack --dry-run` rather than assumed, since npm's handling of
  dot-directories in `files` is not obvious.

## [2.19.0] - 2026-07-31

### Added

- **`agentlenspro ctxvis` + the `/agentlenspro-visualize-context` skill — what an agent costs to
  KEEP RUNNING, not just to start.** `ctxmap` answers "what is in one request", which compares agents
  at startup. It says nothing about the number that actually decides the bill: whether a turn's
  prefix survives byte-exact into the next turn. A turn whose prefix holds is re-read at 0.1×; a turn
  whose prefix broke pays the write rate on everything from the break onward — so a lean agent that
  breaks its prefix every turn is more expensive than a fat agent that never does. The skill spawns
  the named agent(s) for real, reads their raw OTLP captures, and reports turn 1, turn 2, the exact
  diff, and a cache verdict. Accepts one or more agents; the subject is always spawned (a new agent
  has nothing on disk to read) while `Explore` / `Plan` / `general-purpose` are cached baselines,
  re-validated against the environment the subject was just measured in.
  - **Capture selection is exact, not heuristic.** A subagent shares its parent's `session_id` and
    one session interleaves concurrent streams, so session id cannot isolate a spawned agent. The
    skill plants a nonce — but the nonce alone is not enough, because the *parent's* requests carry
    it too (it emitted the `Agent` tool_use and receives the tool_result) and they are larger and
    more numerous. The discriminator is position: a subagent's injected prompt is `messages[0]` and
    the parent's copy never is. Verified on a live run, where it rejected 41 captures from the
    spawning session.
  - **The cache verdict is predicted, then checked against what was billed.** `divergence()` walks
    the canonical `tools → system → messages` order; turn 2's response `usage` is ground truth. Both
    are shown. Where they disagree the report says so rather than picking the flattering number —
    which already caught a wrong prediction of its own during development.
  - **What survives is bounded by the last `cache_control` breakpoint BEFORE the change**, not by the
    change's own position. A byte-identical prefix sitting before the first breakpoint is still
    re-written in full.
  - `--html FILE` writes a self-contained report that opens offline: measured bands, per-band
    expansion with full paths, a billing bar showing reused-versus-re-written at the same scale as
    the content bar, light/dark, no inner scrollers.

- **`AGENTLENS_BASE_PATH` — serve the dashboard under a path prefix (closes #4).** ai-maestro
  root-mounted the dashboard on a separate port purely because the assets and `/api/*` are
  root-absolute: under a prefix on their existing port the browser resolves them against *their*
  origin and they hit ai-maestro's own `/api/*`, silently cross-wiring two APIs. The separate port is
  a different origin, so `frame-ancestors 'self'` no longer covered the parent and they had to drop
  and re-issue the CSP. With a base path they can serve same-origin and the CSP as written is
  satisfied. Stripping is **conditional** — an unprefixed path still serves, because hooks and the
  CLI talk to the server directly and know nothing about a proxy prefix; a base path is a serving
  concern, never an access gate.

- **`safe_config_edit.py` gained a `remove_by_substring` op — the symmetric counterpart of
  `append_unique`, and it exists for the same reason.** Removing entries could only be expressed as
  a whole-array `set`, whose value the caller computes from a read taken *before* the editor's lock,
  so a hook another tool appends in between is silently clobbered (the S3-F5 TOCTOU that
  `hookInstall.ts` already names, and already dodges on the pure-add path by using `append_unique`).
  The new op names only the substring, never a surviving array, so the filter runs on the tree the
  editor itself read under the lock; optional `nested_key` keeps a sibling hook sharing our matcher
  and drops the matcher only when it held nothing else. `verify_diff` asserts the promise, scoped to
  the nested arrays when `nested_key` is set. The script is in the published `files` allowlist, so
  this reaches anyone driving the editor directly.

### Changed

- **The no-OAuth-token guarantee on the account tools is now asserted by tests (closes #3).**
  `get_account_status` / `get_account_burners` / `get_window_budget` never emitted token material,
  but nothing locked it. `parseOauthAccount` and `parseSubscriptionType` — the two choke-points
  everything account-facing is built from — are now fed inputs that really do carry access and
  refresh tokens and asserted to leak neither the literal values nor anything credential-shaped,
  including on the malformed path where a passthrough would hide.
- **`ctxmap` keeps the full path of each injected file** (`CtxElement.full`). The label stays the
  basename because that is what fits a chart axis, but `gh-actions.md` alone is not something a
  reader can paste back into a conversation and act on.
- **`ctxmap` and `ctxvis` now appear in `agentlenspro --help`.** Both are dispatched before
  `runDiagnosticsCli`, and `list`/`help` read the running server's tool list, so neither was
  discoverable anywhere — `ctxmap` had that blind spot since it shipped.

## [2.18.0] - 2026-07-30

### Added

- **`agentlenspro ctxmap` — what is actually INSIDE a captured API request, with EXACT token
  counts.** Every other surface in this product measures what a request *cost*; none could say what
  was *in* it. The session JSONL is not a substitute — it records neither the system prompt, nor tool
  schemas, nor the injected context block. `ctxmap` decomposes the captured raw body into every
  system block, tool schema, message block, and named file section, and **measures** each one with
  Anthropic's `count_tokens` endpoint (free of inference charges) rather than estimating it: an
  element's cost is the difference between two prefix counts. `--diff A B` shows what changed between
  two turns, `--find` searches captured requests, `--list` enumerates them, `--estimate` skips the
  network. Needs `ANTHROPIC_API_KEY` or a Claude Code login.
  - **Completeness is checked, not claimed.** The residual (`exact total − Σ elements`) is computed
    and printed; it is 0 on both verified requests. Every top-level request field is classified as
    decomposed or non-tokenizing, and an unrecognised field raises a warning instead of being
    silently dropped.
  - First measurements: a lean 4-tool subagent's context is 96.8% a single injected user block, of
    which CLAUDE.md is 64,868 tokens (28.6%), while the entire tool surface is 2.2%; the `Agent`
    tool's agent-type catalog costs **65,177 tokens** in a full session. The local estimator reads
    **~29% low** on this content (161,685 vs 226,910 measured; 2.56 chars/token).
  - Evidence: `reports/ctxmap/20260730_145401+0200-exact-token-decomposition.md`.

### Fixed

- **`cache_control` made `count_tokens` reject every request.** Captured bodies carry
  `cache_control.ephemeral.scope`, which the endpoint refuses ("Extra inputs are not permitted").
  It is now stripped before counting — lossless, since `cache_control` selects a caching policy and
  changes no token, and immune to future drift in that field's shape.
- **A blanket "any 400 means merge this block" rule turned total failure into a confident empty
  answer.** The systemic `cache_control` 400 failed all 456 elements of a request, each was silently
  "merged" to zero, and the report still claimed `mode=exact` with a total of nothing. The rule now
  matches only the two message-sequence errors it may legitimately forgive (an assistant message
  cannot end with `thinking`; a `tool_use` requires its `tool_result`), a run that measures zero
  elements refuses outright, and a row that absorbs a merged block is renamed to say what it contains
  (`tool_use:Edit+tool_result`).
- **`ctxmap --find` searched only the system prompt** and so could not locate the single largest
  thing in the context: CLAUDE.md and the rules arrive as `messages[0]`, not as `system`. It now
  searches the whole request and reports where the match was found — the tool's own headline finding
  was unfindable with its own search.
- **An ambiguous id prefix resolved to whichever file `readdir` returned first.** `ctxmap 1` silently
  analyzed one of 63 matching captures; it now refuses and lists them. A directory path passed as a
  request now reports itself as a directory instead of failing deep inside with `EISDIR`, and
  `--out --json` no longer creates a file named `--json`.

## [2.17.2] - 2026-07-30

### Fixed

- **A window at 64% by cost was reported as 171% and "~0 min to exhaustion".** `capacityExceeded`
  in `src/burnMonitor.ts` ORed the observed *raw-token* bound with the cost bound, and raw tokens
  systematically overstate fill — a cache read bills at 0.1× and is ~96% of volume here. Once
  "exceeded" was set, `windowFillPct` returned `null`, discarding the cost percentage that is the
  authoritative one. It reproduced on its own example: 171.51% by tokens, 64.49% by cost. Now
  cost-first with the token bound as fallback. The unit test had missed it only because it
  hardcoded `capacityExceeded: false` instead of letting the pipeline decide; the new tests let
  `computeWindowBudget` produce it in both directions.

- **The same self-falsifying 171% still reached the dashboard as a `severity: 'error'`
  rotate-now alert**, because the window-pct alert rules kept keying off raw-token `pctConsumed`
  and ignored `capacityExceeded`. The false alarm the fix was written to kill was surviving on
  the loudest surface in the product.

- **One account that burned once six days ago permanently stripped the pooled 5h capacity.**
  `observedCapacityFor` built its "who actually burned" set from the entire retained event
  stream instead of the window being reported. It is now scoped per window, and
  `computeWindowBudget` resolves capacity and the lower-bound flag separately for each.

- **The data-directory lock in `standalone/server.ts` landed ~570 lines too late** — after
  `migrateLegacySpansFile()` and the store boot. A second server that would be refused had
  already migrated and written to the shared span store (leaving a `spans.json.bak`) before
  printing "Refusing to start", which is exactly the corruption the lock exists to prevent. The
  claim now happens immediately after the `DATA_DIR` mkdir, and the ordering is stated as part of
  the contract. Stale-lock takeover is `unlink` + re-`wx` so exactly one racer wins the create;
  the previous `atomicWriteFileSync` let two servers both "take over" the same stale lock.

- **The image cache-guard shipped the noise it warns about.** `IMG_RESIDENT` fired once per image
  with no dedupe, on `Read` — the one hot tool in `GATE_MATCHER` — so following the warning's own
  advice ("read every image you need in ONE message") produced one ~700-character `systemMessage`
  per image in a single turn. It is now deduped per session on the PostToolUse advisory's existing
  10-minute cadence.

- **`leanResponse` breached its own ceiling with the text explaining that it had not.** `stage()`
  compared a candidate against the current payload *before* attaching the ~110-character note it
  was about to add, and each loop appended one note per iteration (up to ~15). Measured against a
  60-token ceiling: 203 tokens out, of which 7 notes were essentially the whole payload. The note
  is now one line per ceiling pass, rewritten in place and attached *before* the shrink
  comparison, so a stage that cannot pay for its own disclosure is rejected. Rewriting in place is
  also the honest form — the intermediate lines were false by the time a loop settled ("arrays
  reduced to 3" when they ended at 1).

- `windowSource` reported `'calibrated'` even when both percentages were nulled, making a
  stale/exceeded bound indistinguishable from "calibrated but no data"; that case is now
  `'calibrated-exceeded'`. Plus an error string naming the wrong skill and a broken column in
  `--hooks`.

### Changed

- Five janitor proposal TRDDs refused with their evidence recorded (`design/refused/`). All four
  typosquat findings cite lockfiles inside gitignored `downloads_dev/` archives that have no
  `node_modules` — nothing was installed and no install script ran — and three of the names are
  not in this project's dependency tree at all. The fourth, `preact`, **is** our real dependency
  (`package.json`), so the ticket's "if it is a squat, remove it" would have deleted the package
  the whole dashboard is built on.

## [2.17.1] - 2026-07-29

### Security

- **Patched all 7 open Dependabot advisories (5 high, 1 moderate, 1 low).** Every one was
  **transitive** — nothing in `dependencies` was itself vulnerable — and three of the four packages
  arrive through a single parent, `@modelcontextprotocol/sdk`:

  | package | path | scope | fix |
  |---|---|---|---|
  | `fast-uri` | ← `ajv` ← MCP SDK | runtime | `>=3.1.4 <4` |
  | `body-parser` | ← `express` ← MCP SDK | runtime | `>=2.3.0 <3` |
  | `@hono/node-server` | ← MCP SDK | runtime | `>=2.0.5` |
  | `brace-expansion` | ← `minimatch` ← eslint/typescript-eslint | dev only | per-major, in place |

  Applied as `overrides` in `pnpm-workspace.yaml`, which already held the previous security round —
  the shipped `standalone/*.js` bundles these packages, so the rebuild is what actually reaches
  consumers.

  Three details that decided the pins rather than being incidental:
  - **`fast-uri` takes `>=3.1.4`, not `3.1.3`.** CVE-2026-13676 is fixed in 3.1.3, but
    CVE-2026-16221 lists 3.1.3 *itself* as vulnerable. Pinning the lower version would have closed
    one alert, left the other open, and looked finished.
  - **Every override is upper-bounded.** A first attempt at a bare `fast-uri: '>=3.1.4'` resolved
    **4.1.1** — a major `ajv` never asked for (it declares `^3.0.1`). An override with an open upper
    bound silently hands a consumer a major it does not support, which is the same class of
    breakage the overrides exist to prevent.
  - **`@hono/node-server` has no 1.x patch** — the fix is 2.0.5, a major, and the SDK we resolve
    (1.29.0) declares only `^1.19.9`. Taken anyway because the SDK's own next release widens that
    range to `^1.19.9 || ^2.0.5`, i.e. upstream states 2.x is compatible; 1.30.0 could not simply be
    adopted today because it is younger than this repo's `minimumReleaseAge` window, and weakening a
    supply-chain gate to close a medium advisory is a bad trade. Verified at runtime rather than
    assumed: a server booted on an isolated `DATA_DIR`/`HOME` answers a real JSON-RPC `initialize`
    over the hono 2.x adaptor.

- **No change to the Docker workflow.** The janitor's `prov-in-toto-attestation-missing-on-build`
  finding against `docker.yml:59` is a **false positive** — there is exactly one
  `build-push-action` use and the same `with:` block already sets `provenance: mode=max` and
  `sbom: true` fifteen lines below. The detector matches the `uses:` line without parsing the block.

## [2.17.0] - 2026-07-28

### Added

- **Image cache-guard — a pre-flight warning at the moment it can still change the decision.** A
  `PreToolUse` hook on `Read` that speaks when the target is an image *and* the session is already
  large. Until now every image accounting path here was post-hoc, reconstructed from OTEL bodies
  after the money was spent. Technique credit:
  [`0x0funky/claude-cache-guard`](https://github.com/0x0funky/claude-cache-guard).
  - **Its central premise is deliberately NOT adopted.** That project reports that an image
    *anywhere* in a request invalidates the whole message cache, so the next call rewrites the
    entire conversation at the write rate (~700× overhead). This repo measures 14 distinct
    `CacheBreakCause` values — tools changed/reordered, model / effort / fast-mode switches, MCP
    toggles, plugin and skill reloads, account switch, tool deny, injected-block mutation,
    compaction — and an image read is **not one of them**. Denying a hot-path tool on an
    uncorroborated mechanism is exactly the confident-false-culprit failure the cost doctrine warns
    about, so the guard asserts only what is measured here: **resident cost**
    (`cost ≈ turns × per-turn-context`, `src/shared/residentCost.ts`) — the image rides forward and
    is re-billed on every later turn until a compaction evicts it. Every remedy is the same either
    way, so the advice survives the correction intact; only the mechanism sentence changes.
  - **Warn-only, by construction.** `src/agentGate.ts`'s contract is "deny only high-confidence
    disaster signatures … a gate that cries wolf gets `AGENTLENS_GATE=off`'d and then prevents
    nothing", and a per-turn resident tax is not the same class of event as a forming fork storm.
    `imgDenyTokens` (300k) exists and escalates the *phrasing*; arming it to deny is a one-line
    change once the per-image token cost is measured here (the two figures available today disagree
    by ~40×, so the guard quotes no per-image number at all rather than a wrong one).
  - **`Read` is the first non-rare tool in `GATE_MATCHER`, and its cost is bounded on the CLI
    side**, not by the matcher: `runGateCheck` answers a non-image `Read` locally with one JSON
    parse and no network call, so ordinary source reading never reaches the server. The shared
    predicate lives in `src/shared/imageReads.ts` — two copies would drift silently in the
    safe-looking direction.
  - **Its own switch**, so "this warning annoys me" never costs you the agent-launch gate:
    `agentlenspro --hooks cacheguard=off` (instant, all sessions, no restart) or
    `AGENTLENS_CACHE_GUARD=off` (per process, short-circuits before any network call).
    Thresholds: `AGENTLENS_GATE_IMG_WARN_TOKENS` (50k) / `AGENTLENS_GATE_IMG_DENY_TOKENS` (300k).
  - New model-invoked skill **`agentlenspro-cache-guard`** teaching the batching / delegate-to-a-
    subagent / write-it-down discipline with this project's verified numbers (read 0.1×, output 5×,
    write 1.25× at 5-min and **2× at the 1-hour tier** — a 20× spread, not the 12.5× quoted
    upstream). `--install-skill` and `setup` now install and drift-check **every** shipped skill
    rather than only the first.

### Fixed

- **No raw control bytes in source — they make `grep` silently blind.** Five separator sentinels
  across four modules (`burnMonitor`, `accountStateTimeline`, `sessionBurnProfile`,
  `forensicsIndex`) were raw `0x00` / `0x01` bytes inside string literals. A single sub-`0x09` byte
  makes `file(1)` classify the module as binary `data`, and a content `grep` over it stops
  reporting lines — so an audit gets a confident, wrong "not found". One of these was introduced in
  2.16.0 and immediately caused a verification pass to report a present, correct fix as *missing*.
  They are now source **escapes** (`'\x01'` is four printable characters producing the identical
  byte at runtime — an exact behavioural no-op), and a mechanical source-hygiene check guards
  against the next one, since the prose lesson warning about it had already existed for eleven days
  and did not prevent the recurrence.

## [2.16.0] - 2026-07-26

### Added

- **`get_subscription_usage` — the AUTHORITATIVE 5h / 7d window utilization.** Every other window
  tool here *infers* the cap: `capacityCalibration` derives a lower bound from observed rate-limit
  hits and `computeWindowBudget` projects against it (`capacitySource: observed | same-plan-proxy |
  none`, and no ETA at all when uncalibrated). Anthropic publishes the real percentage — the same one
  `/usage` renders — so this replaces an estimate with a measurement. Parses the generic **`limits[]`**
  array (`{kind, group, percent, severity, resetsAt, isActive, scopeLabel}`, kinds `session` /
  `weekly_all` / `weekly_scoped`) rather than only the two named windows, because the payload already
  carries per-model buckets that named-field parsing silently drops. Also reports
  **`usageCreditsEnabled`**, the live oracle for the prompt-cache TTL regime (credits off = the
  automatic 1-hour TTL, so main-conversation writes bill at 2×; credits on = 5 minutes, 1.25×).
  Technique credit: [`pizzimenti/ccgauge`](https://github.com/pizzimenti/ccgauge).
  - The endpoint is **undocumented and 429s hard — re-knocking RE-ARMS the lockout** rather than
    queueing. Hence a 10-minute cache, `Retry-After` honored (delta-seconds *or* HTTP-date, then
    Anthropic's own `anthropic-ratelimit-*-reset` headers), exponential back-off on **consecutive**
    429s (10 min → 2 h), and a cross-process lock with a TOCTOU re-check so two callers cannot
    double-hit and then fail to escalate.
  - Failures degrade to the last reading with an explicit **`reason`** (`cooldown` / `no_token` /
    `opt_in_required` / `lock_contended` / `http_error`) rather than a re-derived guess, and a stale
    reading **suppresses its reset countdowns** — a countdown computed from a cached `resets_at`
    renders as live for a window that may already have rolled.
  - On macOS the OAuth token is in the login keychain, not `~/.claude/.credentials.json` (which does
    not exist there). The keychain read is **opt-in** via `AGENTLENS_READ_KEYCHAIN_USAGE=1`, because
    an un-ACL'd read pops a password prompt — the same discipline `accountInfo.ts` already uses.

### Changed

- **`get_cache_event_log` now reads the OTEL span store first**, with the raw bodies as enrichment
  and fallback. `claude_code.api_request` events carry **`session.id` directly**, so attribution no
  longer depends on the `previous_message_id` chain — which structurally cannot attribute a session's
  most recent call, nor **a compaction's own summarization call** (the next request does not chain to
  it). Live, the `unattributable` count went **91 → 0**. New columns: **query source** (which labels
  the compaction call `compact`), **cache miss reason** — the API's own verdict from the
  cache-diagnosis beta (`system_changed` / `tools_changed` / `messages_changed` / …), where we
  previously *inferred* the cause statistically — and a `costSource` marking each row `harness` or
  `computed`. The join back to a raw body is **`request_id`**, the API id the body files are named
  after (measured: 482/2046 matches in a day, the shortfall being spool eviction), **not**
  `client_request_id` (0/1993 — the similar name is a trap).
- **The CLI prints pre-rendered output as text.** A tool returning `{format: 'table'|'markdown', text}`
  was passed through `JSON.stringify`, so a carefully aligned table arrived as one unreadable
  `\n`-riddled line — the exact opposite of asking for a table. `format: 'json'` is untouched.

### Fixed

- **Cache writes were priced at a flat 1.25×, under-reporting the common case by 60%.** The write
  rate is **tiered by TTL**: 5-minute writes bill at 1.25× base input, **1-hour writes at 2×** — and
  Claude Code puts every main-conversation turn on a subscription into the 1h tier automatically.
  Verified against Claude Code's OWN `cost_usd` rather than extrapolated from the API pricing page:
  solving the implied rate over ~700 opus calls gives a median of **exactly $10.00/MTok** with a p10
  of **exactly $6.25** (both tiers occur, so neither flat rate is correct); joined to their raw
  bodies the implied rate matches the body's `usage.cache_creation.ephemeral_{5m,1h}` tier **26/26**;
  and one call reconciles to the cent (in=2, read=62,610, write=405,521 all-1h, out=133 → `cost_usd`
  4.089850, which only $10/MTok produces). `calcTokenCostUsd` gained a trailing `cacheWrite1hTokens`
  argument defaulting to 0 — a caller that does not know the split keeps today's pricing exactly, so
  the correction is opt-in per call site and can never silently move a number. `cacheWrite1hRate`
  derives 2× **only** for entries with the Anthropic 1.25× shape, so a provider that prices writes
  differently (or not at all) is never handed a rate it does not charge.

## [2.15.0] - 2026-07-26

### Added

- **`get_cache_event_log` — the per-call cache ledger, in ONE call.** Answering "did that compaction
  burn tokens on a cache miss?" previously took ~8 turns of ad-hoc `jq` over the raw spool. Every
  number was already on disk; what was missing was a single tool that puts them in a table. One row
  per API call with each bucket spelled out (input tokens, cache write, cache read, output tokens),
  its cache-write **TTL tier** (1-hour = a main-conversation turn on a subscription; 5-minute = a
  subagent or a usage-credits session), the **cost-weighted size in input-equivalent tokens**, and the
  exact USD.
  - **`mode=peak`** (default) centres the costliest call in the window and shows the `context` calls
    **before and after** it — a cold write is only interpretable next to the warm turns around it (a
    137k write reads as a disaster alone, and as a cheap one-off beside the 613k prefix it replaced).
    **`mode=recent`** lists the last `limit` calls regardless of cost.
  - **Cache writes carry a 🔥 marker repeated 1–5 times by order of magnitude** (1+ / 10k+ / 50k+ /
    150k+ / 400k+), so a full-prefix rewrite never looks like a routine suffix write. Column widths
    count an emoji as the two terminal columns it occupies, not the one code point it is.
  - **Scoped to ONE project as a hard boundary, not a filter.** This machine interleaves ~20
    concurrent sessions from unrelated repositories into one shared bodies directory. Rows are emitted
    only for sessions the project provably owns (`~/.claude/projects/<slug>/<sessionId>.jsonl`); the
    CLI forwards its own cwd so the default is "the project I am in", never "everything on this
    machine". Pass `project` (an absolute path or a slug) to read elsewhere. Exclusions are reported
    **split** into `otherProject` (the boundary working) and `unattributable` (a coverage gap) —
    one merged number would hide the gap behind the guarantee.
  - Reads the **OTEL response bodies, not the session transcript**: a compaction's own summarization
    request never appears in the transcript, so read from the `.jsonl` a compaction looks free.
    It is attributed through the following request's `previous_message_id`, which a post-compaction
    request does not chain to — so that one call is counted as `unattributable` rather than guessed
    into a project by timing.

### Fixed

- **`claude-opus-5` was unpriced — every call on the current default Opus model costed $0.** The
  rate table stopped at `claude-opus-4-8`, and `lookupRates` prefix-matches only keys *shorter* than
  the query, so `claude-opus-5` matched nothing at all and fell through to the `unpriced` path. Same
  silent-$0 failure `claude-sonnet-5` hit in 2.9. Added at the documented $5 / $6.25 / $0.50 / $25 per
  MTok, plus `claude-opus-5-fast` at $10 / $50 (fast mode now applies to Opus 5 and Opus 4.8 —
  Claude Code 2.1.219). Verified against the Anthropic pricing doc on 2026-07-26.
- **`claude-opus-4-6-fast` over-billed 6×.** Opus 4.6 accepts `speed:"fast"` but runs at standard
  speed and *is billed at standard rates*; the entry priced it at the $30/$150 premium. Now standard.
  `claude-opus-4-7-fast` is retained at the premium rates — 2.1.219 removed 4.7 from fast mode so no
  new call can carry that id, but sessions recorded while it existed must keep pricing at what they
  actually cost.

## [2.14.0] - 2026-07-24

### Changed

- **`burn_seismic` — the background is now LOCAL (CFAR), which is what finally calibrates the null.**
  v2.13 gave each factor its correct tail but measured both against ONE window-wide background, i.e.
  it asserted a **stationary** series. Fleet activity is not stationary (day/night, session regimes),
  so every busy-but-NORMAL minute read as improbable: the live run's own calibration self-check
  reported a **13.5% background false-alarm share against the 5% target** — a mis-specified null, not
  a mis-computed tail. Each bucket now takes its background from its own neighbourhood:
  - **CFAR reference window** (Finn & Johnson 1968; trimmed-mean variant for a non-homogeneous
    background, Gandhi & Kassam 1988; cf. Rohling's OS-CFAR 1983): reference cells on both sides,
    minus a **guard band**, so an event can never set its own baseline. Trimmed mean for the local
    Poisson λ̂ₜ, local median/MAD for the intensity and the $ baselines.
  - **Per-bucket λ̂ₜ** now drives the exact Poisson tail (and is passed per row to the `stochastic`
    extension), replacing one global λ̂; **excess** is measured against the summed LOCAL expectation
    of the event's own buckets, so a busy-hour event is not credited with the hour's normal spend.
  - **Degeneracy guards, both stated in code**: a finite window of zeros cannot prove a zero rate, so
    λ̂ₜ is floored at the Jeffreys-smoothed ½-event rate (λ̂=0 would make any single turn infinitely
    significant); and a perfectly flat reference window supplies no scale, so the intensity z uses
    the **local location with the window-wide scale** rather than degenerating to 0 (no evidence) or
    ±∞ (infinite confidence from a few dozen samples).
  - **Disclosure**: every result/report carries `localBaseline {reference, guard, trim,
    fallbackShare}` — including the share of buckets that had too few reference cells and fell back
    to the global estimate (series edges, short windows). `cfarReference: 0` restores the v2.13
    stationary null for an explicit A/B.
  - **Documented limit**: an event longer than the trim fraction of the reference window partially
    sets its own background and is attenuated — widen `cfarReference`, or rely on the PELT
    segmentation, which is independent of this estimate.
  - New fixture `(f)`: on a day/night series with one real burst, three configurations isolate the
    two mechanisms — forced-Poisson + global reproduces the defect (>20% background share), the NB
    restores calibration by absorbing the regime as dispersion, and the LOCAL background collapses
    that dispersion, tracks λ̂ₜ per regime (1 vs 20 instead of one 10.5), and resolves the burst
    ~10⁴× more sharply. All configurations still name it `FANOUT_RATE`.

- **The rate law is now the NEGATIVE BINOMIAL where the background is over-dispersed — this is what
  the 13.5% false-alarm share actually was.** Measuring the live p-values decomposed the miss: the
  intensity factor was fine (3.2% of background below 0.05) while the RATE factor carried 13.5%.
  Turn counts are not Poisson — turns arrive in CLUSTERS (one action triggers a burst; sessions
  start and stop), so variance ≫ mean (measured median σ²/μ ≈ 1.9 locally, 7.2 globally) and a
  Poisson tail calls ordinary busy minutes improbable. The NB (Poisson–Gamma mixture, method-of-
  moments from the local **winsorized** variance) adds exactly one parameter for that excess
  variance and **contains Poisson as its limit**, so it can only remove false alarms, never
  manufacture significance. `rateLaw: 'poisson'` forces the old law as an explicit falsifier.
  The `stochastic` cross-check survives fractional sizes through the exact identity
  P(X ≥ k) = 1 − I_p(r, k) (regularized incomplete beta), since the extension's own
  `dist_negative_binomial_*` accepts only an integer size.

### Fixed

- **The calibration self-check was itself confounded — it now reports what it can actually
  measure.** "Share of background buckets with p < 0.05, expect ≤5%" is not a calibration statistic
  when real anomalies are present: a MORE sensitive detector finds more true anomalies that miss the
  stricter FDR bar, so the number RISES as the null improves (measured: the better-specified local
  null read 13.3% against the worse global null's 9.8%). The report now separates the two with named
  methods — **Storey's π̂₀** (2002) for the true-null share, the **null-attributable part** α·π̂₀, and
  the **upper-half histogram uniformity** (signal cannot bend the p > 0.5 half, so a ratio near 1 is
  direct evidence the null is well specified). The live fleet now reads: `background p<0.05 = 11.5%,
  of which 4.6% is null-attributable (π̂₀=0.92 ⇒ ~8% genuine signal); upper-half uniformity 2.6×`.
  Chasing the raw share instead would have selected the global-NB configuration, which scores 5.4%
  by detecting **nothing at all** — calibration bought with blindness.

## [2.13.0] - 2026-07-24

### Changed

- **`burn_seismic` v2 — the statistics rebuilt on the series' true generative model.** An honest
  re-evaluation of v1 found its composition flawed: it asserted a **Gaussian null on raw $/min**
  (a non-negative, right-skewed, zero-inflated series), so its p-values were mis-calibrated and the
  advertised BH-FDR false-discovery bound did not actually hold; event boundaries came from ad-hoc
  gap-bridging; and rankings used raw totals that conflate baseline with anomaly. v2 replaces the
  model, keeping every already-sound part (DuckDB streaming extraction, single pricing source,
  robust median/MAD core, `stochastic`-extension engine with disclosure):
  - **Null = marked point process**: cost/min = (Poisson turn count) × (lognormal per-turn cost).
    An exact Poisson **RATE** test (trimmed background λ̂) and a robust lognormal **INTENSITY** test
    (log per-turn cost, active buckets only — the hurdle that fixes zero-inflation), combined by
    **Fisher's method** (χ²₄ closed form; independent by Poisson thinning). The decomposition IS
    the root cause: `FANOUT_RATE` (spawn storm) / `FAT_TURN_THRASH` (cold-write) /
    `FAT_TURN_MARATHON` (fat-prefix re-read) / `COMPOUND`.
  - **FDR with documented dependence handling**: BH default (PRDS-valid per Benjamini–Yekutieli
    2001), new `fdrMethod: 'by'` for the arbitrary-dependence guarantee — plus a **calibration
    self-check** (background false-positive share) printed in every report.
  - **Events from PELT** (Killick–Fearnhead–Eckley 2012, exact penalized changepoint detection on
    log1p cost) instead of gap-bridging; a sustained plateau is taken whole, a lone spike is not
    diluted by quiet minutes.
  - **Excess-based ranking + per-event attribution**: events and sessions rank by $ above baseline,
    and each event carries its per-session excess culprits with `COLD_REWRITE` (single-turn
    cache_creation ≈ the session's whole prefix) and `MODEL_SWITCH` cause tags.
  - New math primitives (`fisherCombine`, `chiSquaredSF4`, `benjaminiYekutieli`, `pelt`,
    `robustNoiseSigma`) each unit-tested against hand-computed textbook constants; the PELT noise
    estimator survived a real degenerate case the tests caught (majority-identical diffs leave a
    float-residue MAD ~1e-16 — the collapse gate is now relative, not `> 0`).

## [2.12.0] - 2026-07-23

### Added

- **`burn_seismic` — a proven statistical (seismology-style) burn analysis.** When a heuristic
  verdict isn't enough, this reconstructs a per-minute **cost** series ($/min) from each turn's
  `message.usage` × the real per-model rates (streamed from the raw session JSONL by DuckDB, so it
  works with OTEL capture off and image-bloated lines are skipped, never aborting the read), then
  runs a stack of **named, textbook methods**, each unit-tested against its published constant:
  a robust **median/MAD → Iglewicz–Hoaglin modified-z** baseline (immune to the outliers it
  detects), distribution p-values from the **`stochastic` DuckDB community extension** when
  available (an independent engine cross-checked to Δ≤2e-16 Poisson / ≤7e-8 normal against the
  internal core, else the core — the engine used is disclosed), **Benjamini–Hochberg FDR** (a
  proven false-discovery bound, not a hand-picked threshold), **STA/LTA** (Allen 1978) and
  **CUSUM** (Page 1954) as onset / change-point diagnostics, and a Gutenberg–Richter log-magnitude.
  It segments the window into FDR-significant **events**, decomposes each into the two burn modes —
  **CACHE_THRASH** (cold-write dominated: an unstable MCP tool surface / model|effort switch
  cold-invalidates the whole prefix) and **MARATHON RE-READ** (read dominated: a fat session
  re-reads its huge prefix every turn) — ranks the top burning sessions, and lists every spawn
  call inside the mainshock verbatim. `agentlenspro burn_seismic --windowHours 8` (scope
  `fleet` | `workspace` | `session`). Motivated by a real incident where a spawn-count view and a
  cost view disagreed about the cause; the cost seismogram resolves it with math, not opinion.

## [2.11.4] - 2026-07-23

### Fixed

- **A quoted phrase could impersonate a workspace in burn attribution.** The scanner took the
  first `Primary working directory: ` hit anywhere in a request body, but a transcript *quotes*
  that phrase whenever the conversation is about this code — so a session that had read
  `burnInvestigator.ts` captured the regex's own source and `investigate_burn` reported `([^` as
  the machine's top-burning workspace, with 110.8 MB attributed to a string. Every hit is now
  checked and the first one actually shaped like an absolute path wins, so a real Environment
  block always beats an earlier quotation.
- **`--risk` told you to start a server that was already running.** Its failure path appended
  "— start it: `agentlenspro server start`" unconditionally, so a busy or wedged server (observed
  at rss 5.4 GB under backpressure) gave advice identical to no server at all — during exactly the
  incident the command exists to diagnose. The hint now follows the failure shape: connection
  refused says start it; anything else points at `server status`, the log, and `server restart`.

### Added

- **`/api/server-stats` reports the server's `version`.** It exposed pid, uptime and ports but
  nothing identifying the build, so "is the running server current?" required a process-table
  lookup plus a bundle grep — a stale server looked identical to a fresh one. Resolved once at
  boot from the shared `packageVersion()` the CLI already used (moved to `src/packageVersion.ts`
  so both surfaces read one implementation rather than two copies of the same walker).

## [2.11.3] - 2026-07-23

### Fixed

- **`investigate_burn` reported "nothing burned here" while it was blind.** Measured at one
  instant: `get_burn_status` showed 2,315,075 tokens/min across 7 active sessions while
  `investigate_burn --windowHours 1` answered *"No API traffic found in the window — nothing burned
  here"* with `requestFilesScanned: 0`, `complete: true`, *"full coverage of the window"*. An
  absence of DATA was being presented as an absence of BURN — and because the diagnostics skill
  routes agents to this tool first, that verdict was closing real investigations.

  Two independent defects:

  1. **The wrong directory.** Seven readers hardcoded `~/.agentlens/otel-bodies` and never consulted
     the configured `capture.spoolDir`, so every install that redirects raw bodies — the documented
     setup, since capture writes ~35 GB/day — scanned an empty path. The failure becomes total
     exactly when the legacy corpus finishes draining: 1,876 live body files in the spool, 0 in the
     directory being read. A new resolver, `resolveBodiesReadScope`, answers the *reader's* question
     (every directory that can still hold bodies, spool first, plus the ones that are missing) as
     distinct from `effectiveBodiesDir`, which answers the *writer's*. `DEFAULT_BODIES_DIR` is now
     `defaultBodiesDir()`, resolved per call — the constant froze one value for the process
     lifetime, and the spool is a RAM disk remounted after reboot.
  2. **The dishonest zero.** A scan that read nothing now sets `coverage.complete: false` and
     returns a `BLIND` verdict naming the cause (`capture-off`, `no-bodies-dir`,
     `dirs-empty-in-window`), stating plainly that this is not evidence nothing burned, and pointing
     at `--risk` / `get_burn_status`, which read the live feed and never go blind.
     `coverage.dirsScanned` / `dirsMissing` report where it actually looked.

  Same fix reaches `--risk` (burn guard), the cache-break timeline, cache-creation forensics,
  heartbeat cost and session burn profiles, which shared the hardcoded path. Verified on the real
  corpus over the same one-hour window: `0 files / "nothing burned here"` became **614 request +
  613 response bodies, 32,060,504 input-equivalent tokens, est $179.03, 3 findings** (top:
  `FORK_STORM`).

### Changed

- The diagnostics skill now warns, in the router and the cheat-sheet, that `investigate_burn` is
  forensic — only as good as raw-body capture — and names the checks that never go blind.

## [2.11.2] - 2026-07-23

### Added

- **Every peak and every abort now names WHO caused it.** An alert reading "cache-create hit
  2M/min" answered half the question: the reader's next thought is always *is that my project, a
  sub-agent, or another workdir on this machine?*, and finding out meant leaving the alert to run a
  second investigation — usually finishing after the excursion had passed. `watch`'s `PEAK-START` /
  `PEAK` lines and `budget`'s `ABORT` / `TIGHT` lines now carry `who: project (session, rate, share
  of machine total)`, heaviest first, with the session being watched tagged `←THIS`. `--json`
  consumers get the same ranking as a structured `culprits` array. The data already existed in
  `get_burn_status.topSessions`; the alerts simply were not using it.

  Three deliberate properties: the lookup runs **only when an event actually fires**, so a quiet
  watch costs exactly what it did before; a **peak** ranks on the one-minute window (that is what
  spiked) while an **abort** ranks on five minutes (a sustained drain, which a single fat turn
  would otherwise misname); and attribution is **additive** — if the feed cannot name anyone the
  alert still goes out unadorned, because an alert suppressed by a failed garnish is the worst
  possible trade.

### Fixed

- **A test fixture embedded real local project names and session ids.** `attribution.test.ts`
  shipped with one machine's actual workdir names and live session UUIDs, which are meaningless on
  any other contributor's checkout and are published to a public repository. The fixture keeps the
  verified payload SHAPE and is now entirely synthetic (`/workspaces/alpha-service`, invented
  ids), matching the convention the rest of the suite already followed.

## [2.11.1] - 2026-07-23

### Changed

- **The diagnostics skill states its version floor and teaches every worked example to completion.**
  2.11.0 shipped the skill without recording that `budget`, `watch`, and the four tools it newly
  documents (`get_lifecycle_events`, `get_cache_risk_costs`, `get_skill_attribution`,
  `get_loaded_plugin_versions`) **all first exist in 2.11.0** — so a reader on an older install
  followed it into `unknown command`, which reads as a broken skill rather than an old binary. The
  floor, the one-line check, and a failure-triage row are now up front, along with the note that a
  stale session needs `/reload-skills` (this is a standalone skill; `/reload-plugins` does not
  refresh it).
- **Every worked example now covers reading the output, not just issuing the command.** The
  agent-orchestration scenario — preflight, one monitor for budget + burn guard, a per-line
  reaction table for `[budget] ABORT`/`TIGHT` and each `[burn-guard]` risk, and the explicit
  statement that AgentlensPro cannot stop your batch — is promoted to example 1, and the thin
  four-line version it duplicated is gone. The burn investigation now explains the order to read
  `--risk` → `investigate_burn` → `get_skill_attribution` and decodes all seven finding codes
  (`FORK_STORM`, `SUBAGENT_BOOT_TAX`, `PREMIUM_MODEL_FANOUT`, `FAT_SESSION_REWRITES`,
  `IDLE_FLEET_KEEPWARM`, `IMAGE_BLOB_RESIDENT`, `RATE_LIMIT_COLD_RESUME`) into what happened and
  what to change. The alerting example explains how to size a threshold instead of guessing one;
  the cost example says why `--mode since` with a past instant is refused for `cost`; the logging
  example states that rotation is not built in; and the post-mortem example names `--untilIso` as
  the flag that moves the analysis back to the drain instead of a window that has already rolled.

## [2.11.0] - 2026-07-23

### Added

- **`agentlenspro budget` — will the rate-limit window outlast a timed run, and abort it if not.**
  Answers the question behind every scenario suite, audit sweep, and fan-out: *may I start this?*
  Projected on **cost**, because Anthropic meters the 5h/7d windows by cost (cache-read weighted
  ~0.1×), so a token projection is simply wrong. One-shot it for a preflight
  (`--minutes 90`), or `--watch` the whole run — the minutes still to go are re-derived from t0,
  so the verdict sharpens by itself instead of trusting a number the caller has to keep updating.
  **The exit code is the interface** — `0` go · `1` ABORT · `2` cannot project — so a harness wires
  it straight to its kill path. `--with-risks` folds the burn guard into the same stdout stream, so
  ONE background monitor covers both the budget and the realtime risks. Capacity provenance is
  labeled (`observed` vs `same-plan-proxy`), and when no capacity is calibrated it says no ETA can
  be projected rather than inventing one.
- **`agentlenspro watch` — peak alerting over any usage metric, without ever stopping.** 14 metrics
  across three scopes (session tokens/cost/turns · account 5h/7d percent and dollars · machine-wide
  live burn) × three modes (`total`, `rate` per minute, `since` a baseline that defaults to the
  moment the watch started). A past `--since` is reconstructed from the transcript, deduped by
  message id — Claude Code repeats one message's full usage on every content-block row, and the
  naive sum over-counted cache-read by 1.7× and output by 2.1× on a real session. Peaks are reported
  as **excursions**: one line when the value crosses the threshold, one when it falls back carrying
  the maximum reached and how long it lasted, with hysteresis so a value oscillating on the
  threshold does not report a "peak" every poll. Silence between the two is deliberate — a line per
  sample would flood a monitor, and a monitor that floods is stopped automatically.
- **Durable, SSD-friendly logging on both watchers** (`--log FILE`, `--flush-ms N`). Lines coalesce
  for a second (configurable, `0` = write through) and land as one append, so a multi-day watch does
  not turn every 200-byte event into a flash page-program cycle. The trade is explicit and bounded —
  at most `flush-ms` of lines are lost to an unclean kill — but integrity is not traded: only
  complete lines are buffered, a flush is a single `O_APPEND` write (so two watchers on one file
  interleave rather than clobber), the buffer is capped and a failing disk drops the oldest lines
  **and counts them**, and `exit`/`SIGINT`/`SIGTERM` all flush first.

### Fixed

- **A mistyped flag exited `1` — the same code `budget` uses to mean ABORT.** The CLI shim maps every
  thrown error to exit 1, so a bad command line killed a batch *and* told the operator it was a burn.
  Argument validation now raises a typed error that both watchers return as **`EX_USAGE` (64)**,
  consistent with the server's existing `EX_CONFIG` (78) refusal. Runtime failures still exit 1.
- **A `SIGINT` handler added for flush-on-exit disabled Ctrl-C.** Installing a listener removes
  Node's default termination, so a watcher with `--log` flushed on Ctrl-C and then kept running,
  needing `kill -9`. The handler now flushes, detaches, and re-raises — terminating with the
  conventional 128+signum status.
- **Excursion hysteresis was inverted for negative thresholds.** The exit level was
  `threshold × hysteresis`, which at `-100 × 0.9 = -90` sits *above* the trigger, closing an
  excursion while still past its own threshold. Reachable: a falling cumulative yields a negative
  rate. It is now `threshold − |threshold| × (1 − hysteresis)`, correct for either sign.
- **A permanently blind feed was indistinguishable from a quiet one** — both produced no output
  forever. The watch now reports the transition once, and again on recovery.
- **A threshold on a cumulative total is a silent dead end** — an odometer crosses once and can never
  cross back, so exactly one alert fires and the following silence looks like a dead feed. The watch
  now says so at arm time and names the modes that do what was meant.

### Changed

- **The diagnostics skill leads with the question, not the install guide.** It opened with
  installation, config, and environment detection — the three things an agent never needs first.
  New sections above all of that: a router from 16 real questions to one command; a taxonomy of the
  four measurement kinds (cumulative, rolling gauge, live rate, instant gauge) and which modes each
  can honestly answer; six worked end-to-end examples; and a failure-triage table. The skill also
  documents the four diagnostic tools added since its last refresh (`get_lifecycle_events`,
  `get_cache_risk_costs`, `get_skill_attribution`, `get_loaded_plugin_versions`) — coverage is back
  to 50/50 — and corrects a report-path recipe whose `git worktree list | awk '{print $1}'`
  truncated any repository path containing a space.

## [2.10.1] - 2026-07-17

### Fixed

- **A bad or exposed embed-key refuses to boot, fail-closed** (TRDD-F1VX3M7C, over TRDD-WYC4KB50's
  remediation of the xhigh code review of the 2.10.0 viewer-role work). The `~/.agentlens/embed-key`
  is a shared HMAC secret — ai-maestro's proxy signs viewer-role assertions with the same file. If
  it is unusable (corrupt hex) or **wider than `0600`** on POSIX (a world/group-readable shared
  secret any local account could read to mint `maestro` assertions), the server refuses to boot with
  a clear remediation message (`chmod 600` it, or delete it and a fresh `0600` key is created next
  boot) rather than run on with an undecidable or leaked signing key. The refusal exits `EX_CONFIG`
  (78), which the supervisor treats as **terminal** — it does not respawn — so a misconfiguration
  surfaces once instead of respawn-looping (the earlier soft-fail's crash-loop hazard, now closed).
  A present `X-Agentlens-Viewer` header is still refused with 403; an absent header is still full
  standalone access. On Windows the POSIX `0600` check is skipped (Node reports a `0600`-created file
  as `0666` there, which had made every second boot fail).
- **Hardening from the same review:** `GET /` and `/api/embed-status` now send
  `Vary: X-Agentlens-Viewer` so a cache can't serve one viewer role's page to another; the
  restricted-viewer tab policy is centralized in one predicate (tab bar, deep-link, and host-message
  guards can no longer drift apart); the bell dropdown's "Configure alerts →" button is hidden for
  restricted viewers (it opened nothing); `resolveViewerRole` guards against non-object JSON payloads;
  and `ensureEmbedKey`'s create path reuses the hardened atomic-write helper (fsync + temp cleanup).
  The MCP-port viewer-role non-goal (loopback, server-to-server, never proxied to viewers) and the
  Docker embed-key volume requirement are now documented.

### Changed

- **The dashboard time-range picker now scopes more of the UI, and matches on activity rather than
  just start time** (TRDD-06Q5AXYN). A single `sessionInWindow` authority (interval-overlap:
  `start ≤ until && start + duration ≥ since`) drives the window, so a long or resumed session that
  is active *now* but began before the selected range is correctly included. The picker now also
  scopes the History, Alerts, and Automation surfaces (previously unscoped), alongside the sessions
  list and every statistic, bar chart, and pie derived from it.
- **The "collector offline" banner now reads as historical and is scoped to the window**
  (TRDD-06Q5AXYN). It reflects only collector gaps that intersect the selected time range and is
  worded in the past tense ("was offline … telemetry lost during these windows"), so an embedded
  dashboard no longer looks like the collector is down when it is actually up (the gap detector only
  ever reports past windows).

## [2.10.0] - 2026-07-17

### Added

- **Signed viewer-role assertion — the settings panel can now be restricted per viewer behind a
  trusted proxy** (TRDD-1ZH1D5EG, co-designed with the ai-maestro Claude on
  [#4](https://github.com/Emasoft/AgentlensPro/issues/4); owner-directed). A host that
  reverse-proxies the dashboard stamps an HMAC-signed `X-Agentlens-Viewer` header per request
  (`{v:1, role, iat, exp, nonce}` signed over the base64url payload with the shared
  `~/.agentlens/embed-key`, created 0600 on first boot). No header = standalone mode, byte-for-byte
  today's behavior. `role:"user"` = restricted viewer: one blanket server gate allows only
  GET/HEAD/OPTIONS (plus refuses the config read `GET /api/hook-config`), and the served page
  hides the settings panel, gear, and Import tab at every entry point (tab bar, deep-link, host
  message). Any unverifiable header is refused outright with 403 — never downgraded to full
  access, so a deliberately broken header cannot be used to shed the restriction. The #4
  cross-repo test vector is pinned in CI so the two implementations cannot silently diverge, and
  `GET /api/embed-status` lets the embedding side PROVE the gate is live.

## [2.9.0] - 2026-07-17

### Added

- **The dashboard is now embeddable by loopback apps — the ai-maestro iframe contract**
  (TRDD-FMIZO8Y4). The HTML response carries an explicit
  `Content-Security-Policy: frame-ancestors` allowing `'self'` + any `localhost`/`127.0.0.1`
  port (the ai-maestro UI on :23000) while refusing remote-page framing of the local dashboard.
  New query params: `?tab=<id>` deep-links a validated initial tab; `?embed=1` hides
  host-integration chrome (the sidebar toggle). Parser lives in the runtime-neutral
  `src/shared/embedParams.ts` (unit-tested; an unknown `tab` can never reach the UI state).
  README gains an "Embedding the dashboard" section documenting the contract.

- **`run_transcript_sql` — ad-hoc DuckDB SQL directly over the Claude session `.jsonl` transcripts**
  (TRDD-YJQXLHPA, the last DuckDB-corpus shortlist item). The bounded file set (a `sessionId` fast
  path, else an mtime window, default 24h — never the whole 17k-file corpus) is exposed as one
  `transcripts` relation (`read_ndjson_auto`, union-by-name, live still-growing files tolerated,
  64MB lines). Frozen presets (`record_type_histogram`, `usage_by_model`, `cache_heavy_turns`,
  `sessions_by_output`) plus a raw read-only SELECT surface behind the same statement gate as
  `run_diagnostics_sql`; every result carries a coverage block naming exactly which files were
  queried, and the row cap reports itself. An analysis surface BESIDE the cards/drills, not a
  LogReader replacement.

- **The cache-health tool surface is now a locked CLI contract (AgentlensPro#3).** The
  ai-maestro-tailored janitor consumes `check_cache_expiry`, `get_cache_break_report`,
  `get_cache_break_gap_report`, and `get_cache_break_timeline` to prevent cache-miss/expiration;
  their consumed field paths (incl. `marginMs` TTL-remaining, the 6 fixed gap-bucket keys, the
  `ttlTier`/`TTL_EXPIRY` idle-vs-break distinction) are pinned in `cliContract.aimaestro.test.ts`
  — any reshape fails CI with a message routing the author to issue #3 first. All pinned fields
  ship in 2.8.0 except the additive scan-honesty metadata (`check_cache_expiry` `coverage{...}`
  / `note`, `get_cache_break_report` `scanStoppedEarly`/`scanNote`), which lands with this
  release.

### Changed

- **The DuckDB store connection now enables the Parquet object cache** (`enable_object_cache=true`,
  TRDD-802FP7ZL — adopted from the DuckDB-skills corpus mining): footers/metadata of the immutable,
  content-addressed parts are cached across the store's constant part-glob re-scans (dedup reload
  at open, body reconstruction, ingest verification). Staleness is impossible by construction —
  parts are never rewritten in place. Also pinned by contract test: running the store migration
  twice is a byte-level no-op (no re-migration, no stacked `.old-vN` backups, manifest untouched).

### Fixed

- **Raw-body capture no longer gets silently re-pointed at the SSD by a server restart
  (TRDD-BKF5NZD3 × K3WDPR7M).** Turning capture on wires `OTEL_LOG_RAW_API_BODIES` at the RAM-disk
  spool — but the server-boot converge computed the bodies dir independently, defaulting to the
  legacy SSD path, and overwrote the spool value on the next boot (two writers, two answers, last
  one wins). There is now ONE resolution (`effectiveBodiesDir`: spool when capture is on, else
  legacy) shared by every writer, and the server boot converges MOUNT truth (`PRIMARY_BODIES_DIR`)
  so a failed spool remount can never leave the key pointing at an unmounted `/Volumes` path that
  nothing drains.

- **Every corpus-fanning drill is now scan-bounded, and any future wedge names itself
  (TRDD-X2E6OSWK, final deliverables).** `check_cache_expiry` still carried the wedge shape the
  2.8.0 fix closed for `get_cost_by_cause`: its default path reparsed EVERY main transcript
  synchronously just to find the caller's newest session (thousands of multi-MB reparses right
  after a restart — a 20+ minute hang, now 6.5s via a 12-card newest-activity probe), and `--all`
  mapped the entire corpus inline (now newest-first under the shared 20s budget with an honest
  `coverage` block — live: "SAMPLE: 78 of 13248"). `get_cache_break_report` workspace mode gained
  the same yield+budget treatment. All drills share one bounded-scan primitive (`scanWithBudget`:
  one macrotask per card + deadline). The MCP endpoint also logs `tool <name> start` / `done in
  Xms` per call — a wedged handler never finishes, so the last start line with no done in
  `server.log` names the culprit.

## [2.8.0] - 2026-07-16

### Fixed

- **Per-cause attribution feed restored (TRDD-5GFSFX0Q).** The Phase B log-wins merge dropped the
  colliding OTEL card wholesale — and with it the `api_request` timeline entries that are the ONLY
  per-call attribution ground truth (exact `cost_usd` + query-source/agent/skill/plugin/MCP
  causes). Every transcript-covered Claude session — i.e. all interactive sessions — reported
  **zero** attributed calls in `get_cost_by_cause`, the dashboard per-cause toggle, and the burn
  monitor's last-call cost. The served log card now gets the OTEL twin's `api_request` entries
  grafted onto its timeline at drill time (totals-neutral by construction; log totals still win;
  reconciliation stays honest). Live proof: 0 → 957 attributed calls on the fixing session, with
  real per-skill and per-agent cost rows.

- **Server wedge under drill load closed + leaderboard pool corrected (TRDD-X2E6OSWK).** The
  `get_cost_by_cause` cross-session scan ran up to 50 synchronous full-transcript reparses inline
  in one request (worst right after a restart, when every disk-restored card is timeline-stripped)
  — minutes of unyielding event-loop work that starved the server into a 100%-CPU wedge where
  every request hung. The scan now yields one macrotask per session and stops at a 20s time budget
  with honest `coverage.stoppedEarly` disclosure. Separately, the scan pool ranked and windowed by
  `startTime`, so on a busy fleet the pool filled with ephemeral just-started subagent cards and
  machine-wide attribution read 0 while heavy active sessions never got scanned; the pool now
  ranks and windows by last activity (live: 0 → 5974 attributed calls machine-wide).

### Added

- **Event-loop watchdog + self-heal (TRDD-X2E6OSWK).** A worker thread monitors a SharedArrayBuffer
  heartbeat the main loop writes every second; on a sustained stall (default 60s,
  `AGENTLENS_WATCHDOG_STALL_S`) it SIGKILLs the wedged process via a detached restarter and
  respawns the same server config — because a starved loop provably ignores SIGTERM and a wedged
  observability server is worse than a restarted one. System-sleep and 120s min-uptime guards
  prevent wake-from-sleep and boot-wedge crash-loops. `AGENTLENS_WATCHDOG=off` disables.

- **Locked CLI field contracts for downstream consumers (AgentlensPro#2, #3).** The exact JSON
  paths consumed by ai-maestro and its janitor (`get_account_status`, `get_burn_status`,
  `investigate_burn`, `get_agent_tokens`, `get_cost_rollup`, `get_context_growth`,
  `get_window_budget`, `get_conversation`) are now pinned by CI contract tests — a rename fails
  the gate and routes the author to the coordination issue before shipping.

- **`get_conversation` — the narrative per-turn session reader (TRDD-B22NYTOY).** Reconstructs a
  session as a readable conversation, verbatim from its `.jsonl` transcript: each user prompt, the
  assistant's thinking and reply, every tool call with its input AND paired output
  (`tool_use_id`), subagent (sidechain) turns labeled, compaction boundaries with exact
  pre/post/dropped token counts, per-turn wall duration, and usage including the cache-TTL tier
  split (ephemeral 5m/1h). Assistant streaming chunks merge by `message.id`; blocks stay in
  verbatim order (never merged — `get_context_history` remains the composition/cost lens).
  Harvests the transcript signals nothing parsed before: `system/turn_duration`,
  `system/compact_boundary`, `ai-title`, `agent-name`, `entrypoint`,
  `usage.cache_creation.ephemeral_5m/1h`. Progressive drill-down (`--turn N`,
  `--turnFrom/--turnTo`); served to the dashboard at `GET /api/conversation/:id`.

- **Dashboard Transcript sub-tab — the session as a readable conversation (TRDD-B22NYTOY).**
  Every session's drill-in gains a Transcript view: role-colored turns (user amber / assistant
  blue / subagent violet), user prompts and assistant replies open as wrapped text, thinking and
  tool input/output as collapsibles that grow the page (no inner scrollbars), compaction dividers
  with pre→post token counts, last-300 paging with "Show earlier turns". Header shows the AI
  session title, entrypoint badge, and totals (incl. cache-read and 1h-tier volume).

- **Session cards carry the AI-generated title and entrypoint (TRDD-B22NYTOY).** The log parser
  harvests `ai-title` (latest wins) and the top-level `entrypoint` field (first wins) into
  `card.title`/`card.entrypoint`; the Sessions list headlines the title when present (the first
  prompt moves to the tooltip). Forward-only: a session gets its title on its next transcript
  append/scan — dormant snapshot-served sessions keep the prompt headline.

- **Setup environment probe — heuristic incompatibility checks, Windows is WSL2-only
  (TRDD-KVDT1XMS).** `agentlenspro setup` now opens with a read-only environment step: platform
  and WSL detection, Node version vs the `engines.node` floor, runtime-dep resolvability
  (`@duckdb/node-api` hard, `sql.js` degradable), a foreign-process-on-the-OTLP-port heuristic,
  `~/.claude` presence, and free-disk. Hard incompatibilities fail fast BEFORE anything is
  touched; native win32 is refused with WSL2 guidance (macOS + Linux + Windows-via-WSL2 are the
  supported platforms). CLI help and the diagnostics skill document the probe and the platform
  matrix.

### Changed

- **`get_recent_sessions` ranks by LAST ACTIVITY, not start date (TRDD-RS3NGN53).** A
  long-running session still emitting spans now ranks first instead of falling off the top-10
  behind fresh idle sessions. Rows gain `lastActive`, `active: true` (within a 5-minute liveness
  window; absent when idle), and the session `title`/`entrypoint` when the transcript carries
  them.

### Security

- **MCP endpoint hardened like the UI server (review sweep).** The standalone MCP HTTP endpoint
  no longer sends `Access-Control-Allow-Origin: *` — the origin policy is now shared with the UI
  server (`src/httpOrigin.ts`, one source of truth): allowed same-origin/loopback origins are
  echoed, anything else gets no ACAO and cross-origin browser POSTs are refused with 403 before a
  tool executes. Request bodies are hard-capped at 4 MB (the one previously uncapped POST body —
  an OOM vector), and the per-request transport is closed on response `close` (it used to leak on
  handler rejection). Bonus fix the new tests surfaced: IPv6 loopback origins (`http://[::1]`)
  were silently refused because WHATWG `URL.hostname` keeps the brackets — now allowed as intended.

- **Release-path provenance hardening (TRDD-OMMPS5TF).** Every GitHub Release now ships
  `SHA256SUMS.txt` and an SPDX SBOM (anchore/sbom-action, SHA-pinned) next to the tarball; the
  Docker image is built with `provenance: mode=max` + `sbom: true` attestations. All first-party
  actions across ci/publish/docker workflows are SHA-pinned, every checkout sets
  `persist-credentials: false`, and the release path installs dependencies cold (no cache — a
  poisoned store must not flow into signed artifacts). zizmor: 0 high/medium/low findings.

- **Log-event sink — gated-out OTEL log events are persisted, never dropped (TRDD-AMEA4O4Z).**
  The OTLP rich-event gate converts only `api_request`/`compaction`/`api_error`/
  `api_retries_exhausted` + `tool_result` into spans; everything else (`user_prompt`,
  `assistant_response`, `tool_decision`, `hook_execution_*`, `mcp_server_connection`,
  `plugin_loaded`, `hook_registered`, `skill_activated`, `subagent_completed`) used to be counted
  and DISCARDED — several of those exist nowhere else (permission decisions and lifecycle events
  are not in the transcripts). Now every rejected event is appended in full (merged attributes,
  ids, body) to `~/.agentlens/log-events/YYYY-MM-DD.ndjsonl`, with a new retention knob
  `AGENTLENS_LOG_EVENTS_RETENTION_DAYS` (default 31). `server status` gains a `log-events sink:`
  line; `/api/server-stats` gains `logEvents`. The generic daily-bucket machinery was extracted
  to `src/ndjsonBuckets.ts` (shared with hook-events — the purge date logic has a subtle
  overflow-date trap and must have exactly one implementation).

## [2.7.0] - 2026-07-15

### Added

- **`get_window_eta` — how long until the current account exhausts its rate-limit windows, by COST.**
  `agentlenspro get_window_eta` projects time-to-exhaustion on dollars, not tokens: Anthropic meters
  the 5h/7d windows by cost (cache-read weighted ~0.1×), so a token projection over-counts the
  ~96%-cache-read stream. Returns both windows with consumed $ vs the calibrated $ cap, % used, the
  account's current $/min (over `--rate_window_min`, default 30), an ETA, and marks which window
  EXHAUSTS FIRST. It models the ROLLING window correctly: a window sheds consumption older than its
  length, so at a steady rate it plateaus at rate×length — if that is below the cap the window
  **cannot** exhaust at that rate and the tool says so (a plateau, not a fictional countdown) rather
  than reporting an impossible multi-window ETA. The rate is the account's own burn (rate limits are
  per OAuth account); capacity is the account's observed calibration, else a same-plan account's as a
  labeled proxy, else no ETA is projected (never guessed). (TRDD-8ZMZ4I6B)

- **`get_account_burners` — who exhausted a given OAuth account's rate-limit windows.** After a
  forced account rotation, `agentlenspro get_account_burners` (default `--account previous`) answers
  in one call with BOTH windows — a 5h table and a 7d table, each grouped by PROJECT/agent (sessions
  pooled by workspace, so a restarted agent stays one row) with share%, billable-weighted equiv
  (input×1, output×5, cacheRead×0.1, cacheCreate×1.25), cost, explicit **cache-created** and
  **cache-read** token columns, session count and top model; per-session rows ride in the JSON. The
  window nearer/over its calibrated capacity at the rotation moment is marked **MOST LIKELY
  EXHAUSTED** (the rotation trigger) — capacity from the account's own auto-calibration, else a
  same-plan account's as a labeled proxy, else the verdict says undetermined rather than guessing.
  `--interval` chooses the window end: `last` (default — the account's rotation-out moment, the
  windows it last filled), `current` (ongoing, ends now), or an ISO date (the windows ending at that
  instant). Attribution is TIME-based against the machine's account-state timeline (one OAuth token
  is active machine-wide at a time), so a session alive across a rotation splits correctly between
  the two accounts instead of pooling onto one card. Fills the gap between `investigate_burn`
  (window culprits, but no account filter) and `get_window_budget` (per-account, but no ranking).
  Coverage gaps are disclosed — totals older than the event sources reach are labeled a lower bound.
  (TRDD-1XM0YSWQ)

- **`get_body_writers` — which sessions are still writing raw OTEL bodies, ranked.** A session keeps
  its launch-time `OTEL_LOG_RAW_API_BODIES` env until restarted, so stale sessions keep writing
  ~0.7–1.9 MB request bodies per LLM call. The new diagnostic (`agentlenspro get_body_writers
  [--window_min 30] [--active_min 10] [--limit 20]`) names each writer session with its workspace and
  model, its recent write rate (MB/min over the window), an `active` flag (wrote within
  `--active_min`), and its total bytes — ranked by rate, then total, so the terminals to restart are
  the top rows. Attribution unit is the request body (its tail carries `session_id`; responses carry
  no session metadata and are reported in aggregate, never guessed). Totals are the exact union of
  the ingested store history and not-yet-ingested live files — a file present in both is counted
  once — and a down/absent store degrades to live-dir-only with an explicit note. (TRDD-1FEIW17E)

- **`check_cache_expiry` — is a session's prompt cache expired yet?** A new diagnostic that
  measures idle time since a session's last LLM (`api_request`) call and compares it to that
  session's TTL — 1h for a subscription main conversation, 5min for a subagent (always) or a
  usage-credits/API session — so `expired` means the cached prefix was likely evicted and the next
  request pays a full cache-creation write (~1.25× the prefix). Per session it returns `verdict`
  (fresh|expired|unknown), `idleHuman` (e.g. "1h 12m"), `ttlMin`/`ttlSource`/`ttlBasis` (the same
  honesty contract as the rest of the TTL surface — unknown auth surfaces an `assumed` 5-min floor,
  never a silent guess), `lastRequestAt`, and a human `reason`. Default target is the newest MAIN
  session (`agentlenspro check_cache_expiry`); `--all` covers every session, `--sessionId <id>` one,
  and `--thresholdMinutes N` overrides the TTL with an explicit cutoff (e.g. `60` to probe "> 1h
  idle"). Reuses the doc-verified TTL classifier (`src/shared/cacheTtl.ts`) — no TTL number is
  re-declared. Pure core in `src/cacheExpiry.ts` (15 unit tests). (TRDD-OCNHOHE9)

- **Global kill switch — `agentlenspro disable [reason]` / `agentlenspro enable`.** A single flag
  file now disarms every hook, the burn-gate, server auto-revive, and background ingestion in
  **every** Claude Code session already running, on that session's very next hook fire — no
  restart needed, which a `settings.json` edit cannot achieve (a running session keeps using the
  config it loaded at launch). `disable` also stops a running server and turns raw-body capture
  off (removing `OTEL_LOG_RAW_API_BODIES` from `settings.json`), so "disabled" actually means
  nothing is still writing. `enable` clears the flag; hooks resume on their next fire.
  (TRDD-K3WDPR7M)

- **Raw-body capture is now opt-in, off by default.** `agentlenspro config set captureRawBodies
  on|off` (env `AGENTLENS_CAPTURE_RAW_BODIES`) toggles it. Turning it on (macOS only) mounts a
  RAM-disk spool (`AgentLensSpool`, 2 GB default, `AGENTLENS_SPOOL_MB` to resize), points
  `OTEL_LOG_RAW_API_BODIES` at the spool instead of a real disk path, and installs a boot-remount
  LaunchAgent (`agentlenspro spool ensure`) so a reboot doesn't strand capture pointed at a
  vanished RAM disk. If the RAM disk cannot be created, capture is refused rather than silently
  falling back to writing raw bodies to the SSD. Previously this was force-armed on every server
  boot with no way to turn it off. (TRDD-BKF5NZD3)

- **Content-addressed body store — fileless DuckDB → immutable zstd Parquet.** Captured bodies are
  now ingested into `<dataDir>/store/` and deduplicated across turns instead of accumulating as
  loose JSON files or feeding an ever-growing gzip archive. A body is deleted from its source only
  after it is proven to reconstruct byte-identically from the durable store (verify, then delete).
  Measured on this project's own captured history: ~52 GB of raw bodies (live capture plus the
  drained legacy `.wad` archive) compressed to ~270 MB of Parquet on disk (~190×), with every body
  verified byte-identical at ingest time, then re-proven by an independent full-corpus validation
  sweep — 328,606/328,606 spans content-address OK and 100,600/100,600 bodies reconstructing to
  the exact sha256 of their original source files, zero dangling references
  (`reports/storage-migration/20260715_003054+0200-backfill-and-drain.md`). A smaller,
  independently-run dry run measured 167× (4.00 GB → 24 MB, 7,439/7,439 bodies verified).
  `--export-bodies` now reads from both the store and the legacy `.wad` archive (kept as a
  read-only fallback, never deleted automatically), so a time-window export can no longer silently
  miss a body that has already been reclaimed from disk. (TRDD-K3WDPR7M)

- **Delta persistence for session/offset state.** `log-sessions.json` and `log-offsets.json` no
  longer get rewritten in full on every save — previously ~9.4 MB/min of device writes combined,
  regardless of how much actually changed. Only the records that changed are now appended to a
  delta log, with periodic compaction back into a fresh snapshot. (TRDD-K3WDPR7M)

- **Verify-before-delete is now a universal invariant, not just a body-store rule.** Every code
  path that deletes a source after ingesting it first proves the durable store holds *all* of that
  record's data — the exact bytes *and* the `(src_name, capture-time)` row (±2s) — through one
  shared gate (`src/store/verifyInStore.ts`) so the bar cannot drift apart per call site.
  Byte-identity alone is not enough: the first backfill held every byte perfectly (hash-proven
  twice) while stamping 100,600 rows with ingest time instead of capture time, so a bytes-only gate
  would have blessed broken metadata. The gate now guards the live/spool reclaim, the legacy `.wad`
  drain, the retention purge, and the explicit purge endpoint. Two lifecycle sources previously
  trusted on faith are now gated the same way: appended hook-event lines are read back from their
  daily bucket byte-for-byte before the spool file is unlinked, and delta-log compaction re-parses
  the candidate snapshot from disk (record count + per-record hash) before the delta is dropped, so
  a short or corrupt snapshot write aborts with the old snapshot and the delta both intact. A hook
  payload that can never ingest (unparseable, or rejected with a 400) is now **quarantined** to
  `hook-spool/rejected/` rather than deleted — it is still data. `POST /api/bodies/purge` now
  verifies each archive volume individually and returns `{removed, kept, freedBytes}`; an unproven
  volume is kept and named, and the `.idx` sidecars are always retained. (TRDD-K3WDPR7M)

- **Store schema v2 — capture-time recovery.** A staged migration (`src/store/tsRecovery.ts`,
  `migrate.ts`, `CURRENT_SCHEMA=2`) corrects `body.ts` from the archive `.idx` sidecars' ground
  truth and materializes **alias rows** so content captured under several names has one queryable
  row per name — previously content-dedup meant the second and later names got no row at all. It
  runs the store's crash-safe migration protocol (build in `<dir>.migrating`, full validation,
  body-id set-equality, atomic swap, old store kept as `.old-v<from>`) and aborts with the live store
  untouched on any alias it cannot prove. **Not every timestamp is recoverable, and the docs do not
  pretend otherwise:** of the ~100,600 backfilled rows, the ~78,031 that join an archive `.idx` can
  be corrected to their true capture time, but the remaining ~22,569 were reclaimed from live files
  that had already been deleted (no `.idx` to recover from) — their capture times are unrecoverable,
  so those rows keep their ingest-time `ts`. Inventing a capture time would be fabrication. Related:
  `ingestBody` now records a `(src_name, ts)` row for every capture event even when the content
  dedups, so a duplicate-content capture is still queryable by name and can pass the
  verify-before-delete gate. (TRDD-K3WDPR7M)

### Fixed

- **Server CPU spin under sustained load.** The dashboard rebuild is now memoized (an unchanged
  model is not rebuilt), and log scanning is now targeted at the specific paths `fs.watch` names
  instead of a full directory sweep on every tick, with a 60-second full sweep kept only as a
  correctness backstop for events the watcher coalesces or misses. Measured under identical
  synthetic load: 17.1% → 3.0% CPU with one writing session, 28.8% → 8.2% with four.
  (TRDD-X2E6OSWK)

- **Transcript tailer could resume mid-file on a replaced transcript.** Claude Code ≥2.1.208
  prunes superseded file-history backups from session transcripts (replace-by-rename ⇒ new
  inode), breaking the old append-only assumption. The live tail's resume guard checked only
  that the file had not shrunk — a prune combined with an append inside one scan interval can
  leave the new file at least as large as the old read offset, and the tailer would then resume
  mid-file on a different file, welding misaligned bytes onto the stale session accumulator.
  The resume guard now also requires the inode to match (the boot-time offset import already
  did); any replacement rebuilds the card from offset 0. (TRDD-K3WDPR7M)

- **The bundle build silently never shipped the body store.** `@duckdb/node-api` loads prebuilt
  native `.node` binaries that esbuild cannot bundle, so every build since the store landed
  failed — and because a failed esbuild leaves the previous outfile untouched, the stale
  `standalone/server.js` looked current while containing none of the new code. The package is now
  marked `external` in both node bundle targets and resolves from `node_modules` at runtime (it is
  a declared runtime dependency — the same stance `sql.js` already takes). (TRDD-K3WDPR7M)

## [2.6.0] - 2026-07-13

### Added

- **`agentlenspro env` — environment/system detection surface.** A new client-side diagnostic
  (no server needed) that reports the full nature of the runtime environment, queryable one facet
  at a time or all at once as a single JSON report. `--out FILE` writes the full JSON to disk and
  prints only a one-line digest, keeping big reports out of the terminal / an agent's context.
  Ten facets: **terminal** (hosting terminal by *process ancestry* — iTerm/Ghostty/WezTerm/kitty/
  Alacritty/Warp/Hyper/Windows Terminal/macOS Terminal/VS Code/tmux — not `$TERM_PROGRAM`, which
  lies across subshells/ssh/multiplexers — plus ai-maestro agent, multiplexer, ssh, tmux),
  **os**, **runtime** (CI runner, container/dev-container/WSL/sandbox, Claude Code context),
  **claude** (config dir, settings permission summary, plugins, CLI version), **filesystem**
  (fs type, git repo + worktree main-vs-linked + branch, free disk), **user**, **network**
  (interfaces, VPN incl. Tailscale, proxy, DNS, listening ports, gateway — no outbound calls),
  **cloud** (AWS/Azure/GCP via env/config/CLI — never contacts a metadata server), **tooling**
  (runtimes, package managers, compilers, linters, version managers), **mcp** (configured MCP
  servers). Every detector is fail-soft and time-boxes its probes. `agentlenspro env list` shows
  the facets. New "Environment diagnostics" section in the README.

### Changed

- **`agentlenspro-diagnostics` skill + README** now document the `config` (data retention) and
  `env` (environment detection) commands with recipes and use cases, so the full CLI surface is
  covered.

## [2.5.1] - 2026-07-13

### Added

- **Persistent, discoverable data-retention config.** Retention was already tunable via the
  `AGENTLENS_*` environment variables, but env vars are ephemeral and never reach the launchd
  daemon. A new `agentlenspro config` CLI now reads and writes the five retention knobs
  (`spansRetentionDays`, `summaryWindowHours`, `bodiesMaxAgeHours`, `bodiesMaxGb`,
  `bodiesRetentionDays`) to a persistent `~/.agentlens/config.json` that survives an
  uninstall/upgrade/CLI-path-change like the data it governs, and the always-on daemon re-reads
  it every boot. `agentlenspro config` lists every knob with its effective value and source;
  `config get <key>` / `config set <key> <value>` inspect and persist one. The server resolves each
  knob at boot with the precedence **env var > config.json > built-in default** (env stays the ops
  override), each value min-floored. A `set` on a corrupt config file refuses to write rather than
  clobbering it. New "Data retention" section in the README documents all five knobs.

## [2.5.0] - 2026-07-12

### Added

- **Dashboard custom datetime range.** The time-range picker gains a `15m` quick preset and explicit
  from/to `datetime-local` inputs (local time) for an arbitrary custom window, plus an active-window
  chip showing the exact selected range. Setting either input switches to a `custom` range and fires
  the same server query as a preset. (Text/agent/type/workspace filtering was already instant —
  Preact computed signals recompute on every keystroke with no debounce.)
- **Always-on, no-loss ingestion + resource-aware admission control (D3K7QM2P).** Ingestion now
  survives the server being down AND 20+ concurrent Claude instances hammering it:
  - **Durable hook-spool + auto-revive.** A hook event that can't be delivered (server down, or shed
    under load) is now spooled to `~/.agentlens/hook-spool/` and a detached, stampede-locked server
    revive is fired, instead of being silently dropped. The server reingests the spool on boot and on
    a slow tick, so nothing a live Claude instance emits is lost across the revive window. (JSONL
    transcripts were already loss-less via offset-backfill; this closes the OTEL/hook gap.)
  - **`agentlenspro daemon start|stop|restart|status|install|uninstall`.** Names the always-on
    ingestion role (the same process as the server); `status` shows the hook-spool depth; `install`
    sets up a launchd agent (macOS) to keep it up 24/7 across reboot (opt-in — hooks already revive
    it whenever Claude is active).
  - **Admission control.** Both HTTP servers (UI :3000, OTLP :4318) share a resource monitor
    (RSS / per-core load / free disk) and a bounded-concurrency controller that queues overflow
    briefly and sheds (`503 + Retry-After`) only at a hard wall — never blocking a caller unbounded.
    Shedding is loss-free (a shed hook spools, a shed OTLP export retries, a shed gate fails open).
    `/events`, `/api/server-stats`, and the hook-config kill-switch read are exempt; limits are
    env-tunable and CPU-scaled. `/api/server-stats` now reports live admission + resource counters.
- **Copy a fully-expanded branch tree from the dashboard.** Each session in the Sessions detail —
  plus every sub-agent branch and the Flow view — gains a **⧉ tree** button that copies the whole
  branch (the session and its recursive sub-agents, every timeline step, thinking/response/tool I/O)
  as a self-describing TEXT tree. The header carries the session id + project slug + source; every
  LLM/tool node carries a grep-able **OTEL match key** `⟨span=… req=… trace=…⟩` so the raw OTEL
  request is trivially found; and any node whose output exceeds ~8 KB is written to a dump file under
  `~/.claude/projects/<slug>/agentlens-branch-dumps/` — via the new localhost-only
  `POST /api/branch-dump`, confined to the Claude projects tree (slug must name a real project dir;
  path-traversal + CSRF guarded) — with its path substituted inline, keeping the clipboard small
  while preserving the full output on disk.

### Fixed

- **Hook-revive stampede lock no longer re-arms on a just-written lock.** The freshness check used
  `age >= 0 && age < TTL`, but `fs.statSync().mtimeMs` carries sub-ms precision while `Date.now()`
  truncates to integer ms — so a lock written in the same millisecond as the check reads a tiny
  *negative* age (~97 % of the time on a fast machine), failed the `>= 0` guard, and was treated as
  stale. A burst of hooks then each fired a revive instead of collapsing to one (benign — the server
  pidfile rejects a second instance — but a real defect). The window is now `[−skew, TTL)` with a 2 s
  clock-skew tolerance.

### Changed

- **Codex per-prompt grouping — the two drift-prone atoms are now single-sourced.** The
  prompt-cycle event predicate and the `codex:<conv>:prompt-N` key format were duplicated
  between the ingest-side `CodexSessionNormalizer` and the summarizer's batch grouper
  (`groupCodexSpansBySession`); both now share one definition, so the ingest store-key and the
  user-visible `/api/summary` grouping cannot diverge on those. The two grouping *algorithms*
  intentionally stay distinct (a streaming resolver vs a batch grouper) — a full merge was
  rejected because it would change the summarizer's output; a new characterization test locks
  that output. No user-facing behavior change.

### Added

- **Assistant response text for gen_ai agents (Codex/OpenAI) in the dashboard (S3-F3b).** The
  gen_ai_latest_experimental instrumentation emits the assistant's reply as a separate
  `gen_ai.choice` / `gen_ai.assistant.message` log event correlated to its LLM span by
  traceId:spanId — which the shipped standalone ingest path previously DROPPED, so those
  sessions showed no response text. The server now formats that event into `gen_ai.output.messages`
  and merges it into the matching span via a new read-time attribute overlay on the segmented
  span store (`SegmentedSpanStore.injectSpanAttribute`), applied when the span is read so the
  event may arrive before or after the span and no persisted segment is ever rewritten. The
  formatter is now the one shared `src/genAiContent.ts` both ingest paths import (no duplicate).
  New read-only localhost debug endpoint `/api/debug/span-attr` exposes one stored span attribute
  for verification.

## [2.4.1] — 2026-07-11

### Fixed

- **Docker image build (broken since 2.3.1).** The Dockerfile's builder stage copied
  `media/dashboard.css` from the build context, but that file became a gitignored esbuild
  build artifact in 2.3.1 — so it is absent from a clean checkout and `docker build` failed
  with `"/media/dashboard.css": not found`. Both the v2.3.1 and v2.4.0 image publishes
  failed as a result, leaving `ghcr.io/emasoft/agentlenspro:latest` stuck at 2.3.0. The
  stale `COPY` is removed (esbuild generates the CSS in the builder stage and the runtime
  stage copies it from there), and `media/dashboard.css` is added to `.dockerignore`
  alongside its `dashboard.js` sibling so the build context matches the git checkout.
  Verified with a local `docker build`. The npm package was unaffected — 2.4.0 published
  normally; 2.4.1 is functionally identical on npm (the Dockerfile is not in the tarball).

## [2.4.0] — 2026-07-11

Round-2 remediation of the whole-codebase code review (TRDD-4AFOFVFD), plus a security
hardening surfaced during the follow-up evaluation.

### Security

- **Scoped the dashboard server's `Access-Control-Allow-Origin` to allowed origins (TRDD-F6BM1BDI).**
  The standalone UI server previously returned `Access-Control-Allow-Origin: *` on every response.
  The CSRF guard added earlier only refused cross-origin *writes*; reads were left open, so any web
  page you happened to be browsing could `fetch("http://localhost:<UI_PORT>/api/summary")` and read
  your local AI-session data (prompt text, costs, model names, project file paths) cross-origin. The
  server now echoes `Access-Control-Allow-Origin` only for same-origin / loopback origins (reusing the
  existing `isDisallowedCrossOrigin` predicate) plus `Vary: Origin`; a cross-origin page receives no
  CORS header, so the browser blocks it from reading the response. The same-origin dashboard and
  loopback tooling are unaffected — there was no legitimate cross-origin browser consumer.

### Fixed

- **Unified Codex per-prompt session grouping into one shared normalizer (S3-F3a).** The three
  OTLP-log ingest paths — `standalone/server.ts` `processLogs` (the shipped npx/Docker path),
  `src/otlpCollector.ts`, and `src/otlpParser.ts` — each carried their own copy of the
  `codex:<conversation>:prompt-N` grouping logic, and the shipped path had drifted to group Codex by
  conversation id alone. The logic now lives once in the new `src/codexSessionNormalizer.ts`
  (net −158/+79 LOC); the shipped path groups per prompt and stamps `codex.session.id`. No change to
  summarized sessions (the summarizer re-derives per-prompt grouping downstream) — this removes
  duplication and closes the ingest-side drift.
- **Cache-break waste uses the model's own cache-read rate (S2-F5)** — `priceWaste` no longer
  hardcodes a 0.1× cache-read multiplier, so non-0.1× models (e.g. codex-mini at 0.25×) report the
  correct wasted figure.
- **`SessionStore.tokensUsed` no longer double-counts (S1-F7)** — one token-key family per provider
  instead of summing native + `gen_ai.*` + cache + output into one scalar.
- **`tool_result` attributed to its own `toolUseResult` (S1-F8)** — a multi-`tool_result` user entry
  no longer attributes one entry-level usage to every block.
- **Per-turn fast-mode pricing (S1-F9)** — a single fast turn no longer flips a whole mixed session
  to `-fast` pricing; each turn is priced at its own speed.
- **OpenCode WAL commit-boundary (S1-F6)** — `_mergeWal` now stops at the last committed frame, so an
  in-flight (uncommitted) transaction can no longer surface as committed rows.
- **Race-safe hook install (S3-F5)** — hook installation appends via `append_unique` instead of
  rewriting the whole `hooks.<event>` array from a stale snapshot, so a foreign hook added
  concurrently is preserved.

### Added

- **`GET /api/debug/codex-store-groups`** — a read-only, localhost-only debug endpoint returning the
  distinct stored `codex.*` span trace IDs, exposing the ingest-level Codex grouping that the summary
  API masks (added to make the S3-F3a store-grouping directly testable).

## [2.3.1] — 2026-07-11

### Fixed

- **Docs consistency audit (TRDD-1758VB34)** — brought the documentation in line with the shipped
  TTL-regime model. `ARCHITECTURE.md`'s keepWarm section no longer claims a fixed "~5 minutes
  (`CACHE_TTL_MS`)" cache TTL (that constant was removed by the TTL work) — it now describes the
  per-session `TtlRegime` (1h subscription main / 5m subagent+usage-credits+API / fork inherits) and
  `computeKeepWarm(timeline, regime)`. The diagnostics skill's `COLD_RESUME_RISK` row is regime-aware
  (subagents always ride the 5-min tier even when the main session is on the 1-hour tier). Verified
  every doc command reference (`pnpm run local`/`capture`/`demo`/…) still exists.

### Changed

- **`media/dashboard.css` is now a gitignored build artifact (TRDD-1758VB34)** — it is an esbuild
  output (bundled from `media/src/styles/*.css` via the dashboard entry's CSS imports), so it was
  dirtying the tree on every build while ALSO being git-tracked — two owners. It now joins its already-
  ignored siblings (`media/dashboard.js`, `standalone/*.js`, `media/dashboard.css.map`); the single
  owner is `media/src/styles/*.css`. The publish workflow builds before `npm pack`, so the tarball
  still ships a freshly-built CSS (it stays in the `files` allowlist).

## [2.3.0] — 2026-07-11

### Added

- **Account-state timeline (TRDD-YQZ9P8IL)** — every past request/span is now attributable to the
  subscription state (account / billing mode / plan / cache-TTL regime) that was active AT THAT TIME,
  without hammering the SSD. The state is a slowly-changing dimension, so it is logged as a
  change-detected append-only timeline (`~/.agentlens/account-state.ndjson`) — one record only when
  the DISCRETE dims change (account/mode/plan/ttl), never per-request. The continuously-moving 5h/7d %
  are deliberately excluded from the change key (query them live). Result: ~a few disk writes/hour, not
  thousands. An in-memory buffer flushes on a 60-second timer (tunable via
  `AGENTLENS_ACCOUNT_STATE_FLUSH_MS`), at 32 records / ~16 KB, or on graceful shutdown (SIGTERM);
  fsync is once per batch, never per record. A restart into an unchanged state does not re-log it.
- **`get_account_state_at` diagnostic tool** — resolves "which account/mode/plan/TTL was I on at
  instant T" by binary-searching the timeline (last record with `ts <= T`). Accepts a ms-epoch `ts` or
  an ISO-8601 `iso`; returns the matching state or null (never a fabricated state) when the timeline
  doesn't reach that far back.

### Changed

- Plan/mode formatting (`describePlan`/`describeAccountMode`) and the auth-regime resolver now live in
  one module shared by `get_account_status` and the timeline sampler — a single source of truth (no
  drift between the live status and the recorded state).

## [2.2.0] — 2026-07-11

### Fixed

- **Cache-TTL misclassification on subscription accounts (TRDD-VY1IUVUM)** — `resolveAuthRegime`
  compared `billingType === 'subscription'` EXACTLY, but the real `~/.claude.json` oauthAccount value
  is `stripe_subscription` (Anthropic prefixes the billing shape with the payment processor). Every
  subscription account fell through to the API-key branch → the wrong 5-min cache TTL → the burn-gate
  and keepWarm emitted FALSE cold-rewrite warnings on sessions that actually ride the 1-hour tier. Now
  any billingType whose lowercased value CONTAINS `subscription` resolves to the subscription regime
  (also survives any future processor prefix). Regression-tested.

### Added

- **TTL-aware cache diagnostics (TRDD-VY1IUVUM)** — the doc-verified TTL matrix lives in ONE runtime-
  neutral module (`src/shared/cacheTtl.ts`): main+subscription = 1h, usage-credits/API/subagent = 5m,
  fork inherits the parent, `FORCE_PROMPT_CACHING_5M`/`ENABLE_PROMPT_CACHING_1H` overrides honored.
  keepWarm, the burn-gate COLD_RESUME/COLD_FORK, and gap-based warnings now classify against the
  session's resolved regime instead of a hardcoded 5-min constant, each number stamped with a
  `ttlSource` (`doc-matrix`/`config`/`measured`/`assumed`) — the measured falsifier flips to
  `measured` when observed cache behaviour contradicts the assumption. No silent guesses.
- **`get_account_status` Part-5 enrichment** — now returns a one-line human `summary` plus `plan`
  ("Max 5x"/"Max 20x"/"Pro" from planType + rateLimitTier), billing `mode` (subscription-within-plan
  vs drawing-usage-credits vs API pay-per-token), the session `cacheTtl` {minutes, regime, ttlSource},
  and `usageWindows` {fiveHourPct, sevenDayPct, windowSource} — Claude Code's own `rate_limits`
  utilization when the statusline persists it (`windowSource: cc-rate-limits`), else AgentlensPro's
  calibrated pct (`calibrated`), else null (`none`) — a null is NEVER presented as 0.
- **SKILL.md "Cache TTL tracking" section** — the matrix, how to read the TTL-aware output (the four
  `ttlSource` values), true cold rewrites (full-prefix spikes) vs normal suffix writes, and the audit
  one-liners.

## [2.1.0] — 2026-07-11

### Added

- **`get_agent_tokens` diagnostic tool (TRDD-9YT1UR2F)** — exact tokens + cost for ONE agent:
  `agentlenspro get_agent_tokens --agentId <id>` (also on the MCP surface; the CLI picks it up
  from the live schema automatically). Accepts a bare agent id, its `agent-<id>` transcript
  form, or a full sessionId — case-insensitive; optional `--parentSessionId` scopes the lookup;
  an ambiguous id returns an error LISTING the candidates, never a silent guess. Returns the
  four disjoint billing buckets + `totalTokens`/`cost_usd` under the exact same conventions as
  `get_subagent_tree` children (cross-tool consistent by construction, asserted in tests),
  spawn metadata (`spawnKind`/`warm`/`model`/`parentSessionId`/`spawnedByTurn`), P7
  `tokensSource`/`coverageNote` provenance, and `ccDisplayEquivalent` — the reconciliation
  block for Claude Code's per-agent ↓ footer, whose semantics were empirically decoded
  (2026-07-11): **CC's ↓ ≈ `cumulativeInputSideTokens`** (cumulative
  input+cacheRead+cacheCreation across ALL the agent's turns, launch turn included — a fork's
  turn-1 inherited-prefix cache read dominates it; output excluded or below CC's 0.1k display
  rounding). The ↓ figure is volume moved, not billing — `cost_usd` is the spend figure;
  `lastTurnContextRead` is the live context-size proxy. Zero buckets on an async child with no
  transcript stay flagged `asyncTokensUnknown` (unknown, never measured-free).

## [2.0.0] — 2026-07-11

ONE executable + the `setup` verb (TRDD-7284WCW7).

### Breaking

- **The package now publishes exactly ONE bin: `agentlenspro`.** The bins
  `agentlenspro-cli`, `agentlenspro-hook`, `agentlenspro-gate`, and
  `agentlenspro-heartbeat-cost` are removed, along with the loose scripts they wrapped
  (`spy-agentlens*.{sh,mjs}`, `agentlens-up.sh`, `agentlens-supervise.js`, `install.sh`,
  `configure-*.{sh,ps1}`). Everything is a subcommand of the single executable:
  `agentlenspro setup | server start|stop|restart|status [--supervise] | dashboard | hook |
  gate | heartbeat-cost | telemetry | list | help <tool> | <tool> …` plus the existing
  `--install-otel/--install-hooks/--install-skill/--start-server` flags. Bare
  `npx agentlenspro` still runs the server in the foreground, `~/.agentlens` and every
  `AGENTLENS_*` env var are unchanged.
- **Hook registrations are now the command strings `agentlenspro hook` / `agentlenspro gate`.**
  Registrations written by earlier versions (the v1 `agentlenspro-hook`/`agentlenspro-gate`
  PATH bins and the v0 absolute-path `spy-agentlens*` entries) are auto-migrated by
  `agentlenspro setup` or a re-run of `--install-hooks`; `--uninstall-hooks` strips every
  generation.

### Added

- **`agentlenspro setup [--dry-run] [--yes]`** — the idempotent installer/repairer:
  detect → converge → verify-per-step → final end-to-end self-test. Every step re-verifies
  real state through an independent path (fresh JSON re-parse after safeConfigEdit, sha256
  compare after the skill copy, HTTP/pid/span-count probes after a server start, EXECUTION of
  the registered hook commands against synthetic payloads), fails fast non-zero on any
  verification failure, and repairs broken/maimed installs: missing/wrong/truncated telemetry
  env, duplicated or stale hook registrations of every past generation, skill content drift,
  corrupt `forensics.db` (backed up aside as `.corrupt-<ts>` — data is never wiped), and
  old-generation `agentlens-dashboard` installs (removal gated on `--yes`). A second run is
  all no-ops. The final self-test posts a synthetic OTLP span and reads it back through
  `get_recent_sessions`, then runs the hook + gate handlers against synthetic stdin payloads,
  reporting a per-step unicode result table.
- **`agentlenspro --version` / `-v` and `--help`** answer from static data with ZERO side
  effects — no data-dir creation, no server checks (previously `npx agentlenspro --version`
  booted the span store and exited 1).

### Fixed

- **`--install-otel` now delegates to the telemetry-config module** instead of a second
  hand-synced env-key table (which had already drifted — it lacked
  `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA`); uninstall now restores pre-existing values
  byte-identically instead of blind-deleting keys.

## [1.0.1] — 2026-07-11

Five field defects found dogfooding the P6 burn-gate + cache diagnostics (all live-verified).

### Fixed

- **Burn-gate: keep-warm pinger allowance (user order).** A fork (or type-less) launch whose
  prompt matches the keep-warm signature is never denied — every deny state (THRASH_ACTIVE,
  COLD_RESUME, FORK_STORM, fan-out) downgrades to at most an advisory. The pinger prevents the
  cold cache the gate guards against; under COLD_RESUME it *is* the warm-up.
- **Burn-gate: cache-thrash is now attributed per SOURCE session.** THRASH_ACTIVE requires the
  SAME session re-writing its prefix ≥3× in the window; N distinct fresh sessions' one-time
  cold-start writes are reported as FAN_OUT_COLD_START (advisory only). Fixes the measured
  false positive that blamed 4 freshly-spawned agents' cold starts (~463k tokens) while the
  parent read its cache warm.
- **Burn-gate: SendMessage denies only DEAD targets.** Target liveness resolves from the
  SubagentStart/Stop hook events: live targets always pass (delivery rides the existing run),
  unknown liveness downgrades the deny to a warning — never a hard deny of live messaging.
- **Burn-gate: COLD_RESUME disarms on evidence.** A post-stall response from the stalled session
  showing warm cache (big cache_read, small cache_creation) ends the cold-resume rule
  immediately; the 10-min window remains only as the no-evidence fallback (it was measured
  denying 6 minutes after recovery).
- **get_cache_break_timeline: `agent-<id>` child sessions now classify.** Child API calls carry
  the parent's session id in the raw bodies, so exact child-id lookups returned
  turnsClassified 0; the child's stream is now carved out of the parent bucket via its
  subagents transcript's message-id chain (stream head recovered by first-block fingerprint).

## [1.0.0] — 2026-07-10

First stable release of **AgentlensPro**, the professional continuation of the
[AgentLens](https://github.com/RogerReed/agentlens) fork: the VS Code extension host was removed
pre-fork and the product reshaped around a CLI + npx/standalone server + Docker image + Claude Code
skills, while keeping `~/.agentlens`, the `AGENTLENS_*` env vars, and the hook script names
byte-compatible. The road to 1.0.0 (P2–P9, shipped across 0.10.x–0.12.0):

- **P2** — one source of truth for host/webview shared modules in `src/shared/` (mirror drift killed by `scripts/check-no-mirrors.js`)
- **P3** — the four-disjoint-token-buckets invariant (`tokenBuckets.ts`), one convention on disk and on every card/entry
- **P4** — segmented append-only span store: restarts no longer destroy spans, no cap, no eviction
- **P5** — window-capacity auto-calibration from observed rate-limit hits (zero manual config)
- **P6** — keep-warm/cache-gap diagnostic, burn-gate `SendMessage` coverage, named fallback counters (silence is never invisible)
- **P7** — provenance on every served number (`tokensSource`/`coverageNote` stamped at the merge decision points)
- **P8** — async sub-agent token resolution from the children's own transcripts
- **P9** — headless dashboard browser smoke suite (real server, both themes, dedicated CI job)

### Added

- **PATH-bin hook registration (Homebrew-safe).** Two new package bins — `agentlenspro-hook` and
  `agentlenspro-gate` — thin wrappers that resolve the real spy scripts relative to their own
  installed location at every fire. `--install-hooks` now registers those **bare PATH names** in
  `~/.claude/settings.json` instead of absolute paths into the package tree (which dangle under
  Homebrew's versioned Cellar after every upgrade), and refuses to install when the bins are not on
  `PATH`. `--uninstall-hooks` removes both generations (bare names AND legacy absolute
  `spy-agentlens*` entries); a re-run migrates legacy registrations in place.
- **SLSA provenance on the release path.** The tag-triggered release workflow packs the npm tarball,
  attests it with `actions/attest-build-provenance`, and attaches it to the GitHub Release;
  `npm publish --provenance` covers the registry copy; the Docker workflow builds with
  `provenance: true` and now publishes to **GHCR only** (`ghcr.io/emasoft/agentlenspro`) — the
  fork-inherited Docker Hub push targeted the upstream project's repository.

### Fixed

- **Codex fixture under-counted LLM turns.** `demo/generate-fixtures.js` modeled a tool-calling
  Codex session with a single `response.completed` event; real captures emit one per API turn. The
  fixture now carries both terminal events, and all 5 fixtures validate clean through
  `summarizeSpans` (`pnpm run fixtures:check`).
- **Release workflow could never have passed** (first run is this tag): pnpm 11.9 needs Node ≥ 22.13
  (was pinned to 20), and the unit suite boots the esbuild server bundle, which was never built.
  Both fixed; lint/type-check/tests now gate the Release + npm publish on the tag.

### Docs

- README documents the PATH-binary contract and the GHCR image; ARCHITECTURE now covers the P7
  provenance stamps and the keep-warm diagnostic, and no longer describes the removed VS Code
  extension host as shipped reality; `pnpm run standalone` → `pnpm run local` stale mentions fixed.

## [0.12.0] — 2026-07-10

### Added

- **Provenance on every served number** (P7). Session cards carry `tokensSource: 'log' | 'otel' | 'merged'` (+ optional `coverageNote`), stamped at the `feedMergePolicy` decision points — log-wins collisions say what was displaced, OTEL-only sessions say so, identity merges say 'merged'. Surfaced on `get_session_status`, `get_recent_sessions`, `get_cost_rollup` session rows, `get_session_burn_profile`, and a source chip on the dashboard session detail. Cards persisted before this release render as "unknown" — never fabricated.
- **Async sub-agent token resolution** (P8). Background/async Agent launches used to leave zero-bucket placeholder children flagged `asyncTokensUnknown` (the parent transcript never carries their usage — upstream gap filed as anthropics/claude-code#76484). The children's OWN transcripts (`subagents/*.jsonl`) are now linked to the placeholders at read time: real totals replace the zeros, spawn rollups bill them, `asyncTokensUnknown` clears when resolved, and a missing transcript honestly stays unknown. `LOG_INGEST_VERSION` 6→7 relinks all history.
- **Headless dashboard smoke suite** (P9). `puppeteer-core` harness (`src/test/browser/`) boots the built standalone server on an ephemeral port with a temp data dir and asserts full-tab render in BOTH themes, one-card-per-fixture-session, hook-config round-trip, zero console errors. Gated behind `AGENTLENSPRO_BROWSER_TESTS=1` (`pnpm run test:browser`) + a dedicated CI job — the default suite is untouched.

### Fixed

- **Installed skill is PATH-portable**. The `agentlenspro-diagnostics` skill referenced the developer checkout (repo `scripts/`, `npm link`, an absolute Homebrew path); end users install via npm/npx/Homebrew where no repo exists. The skill now relies exclusively on PATH binaries, and the janitor-facing heartbeat-cost helper ships as a real package bin: `agentlenspro-heartbeat-cost`.

## [0.11.0] — 2026-07-10

### Added

- **Keep-warm / cache-gap diagnostic** (P6). The Anthropic prompt cache expires ~5 min after the last request; a session whose turns are spaced past the TTL re-pays the full prefix at the cache-WRITE rate (1.25×) instead of the read rate (0.1×) — invisible in per-turn totals because the turn still "works". New runtime-neutral engine `src/shared/keepWarm.ts` measures it per session from the `api_request` timeline entries (exact timestamps + the four disjoint cache buckets): a turn is **warm** when its gap since the previous request is under the TTL, **cold** when the gap is ≥ TTL *and* the call re-wrote the prefix (`cacheCreate > cacheRead`); cold turns' cache-creation tokens are the attributed waste, and a ≥TTL gap without the re-write signature counts in neither bucket (a penalty that wasn't observed is never invented). Surfaced as `keepWarm: {warmTurns, coldTurns, wastedWriteTokens, worstGapMin}` on `get_session_status` and per-entry on `get_burn_status.topSessions`, plus a compact badge on the dashboard session detail (amber `❄ N cold turns · ~Xk re-written · worst gap Ym`, green `♨ cache kept warm`). Honest absence throughout: sessions without `api_request` entries report `keepWarm: null` (and get no badge), never zeros presented as measurements
- **Burn-gate `SendMessage` coverage**. Resuming a DEAD agent via `SendMessage` re-runs the request that killed it — when the target died in a rate-limit stall, the prompt cache is past its TTL and the resume re-pays the agent's full prefix at the write rate. The hook matcher widens to `^(Task|Agent|Workflow|SendMessage)$`, but `SendMessage` routes to a NARROWER evaluator (`evaluateSendMessageGate`): only an active cache-thrash (`THRASH_ACTIVE`) or a stall inside the cold-resume window (new `COLD_RESUME_MESSAGE`) may deny; fan-out/fork signatures never apply, so routine team messaging is never gated — proven by quiet-state and runaway-state pass tests at both the pure-function and real-server-endpoint levels. Re-run `agentlenspro-cli --install-hooks` to pick up the widened matcher
- **`degradations` in `/api/server-stats` — silence is never invisible**. The ingest paths stay fail-open (a corrupt line must never take the collector down), but every silent catch-fallback now has a name and a count via `src/shared/fallbackCounters.ts`: OTLP non-JSON payloads and unparseable `gen_ai` content, JSONL line drops and file read errors in the log reader, the OpenCode DB→JSON fallback, and corrupt collector-state sidecars (a MISSING sidecar — normal first boot — is deliberately not counted). Zero behavior change at the swallow sites: count, don't throw; unfired counters are absent, not zero

## [0.10.4] — 2026-07-10

### Added

- **Window-capacity auto-calibration from rate-limit hits** (P5). `get_window_budget`'s % consumed and time-to-exhaustion projections needed a manual capacity (`AGENTLENS_WINDOW_5H_TOKENS`/`_7D_TOKENS`) because Anthropic doesn't publish the raw window caps — on unconfigured machines the tool's core promise was dead (`capacitySource: none`). The cap IS observable, once: when a rate-limit-class `StopFailure` kills a turn **before** the account's 5h window rolled, the consumption accumulated since the window started is a proven lower bound on the cap. The standalone hook-event ingest path (`POST /api/hook-events`) now measures exactly that (`src/capacityCalibration.ts`) and persists it per account (`accountUuid`-keyed `observed` section of `~/.agentlens/burn-config.json`, atomic temp+rename); `computeWindowBudget` consumes it so projections, time-to-exhaustion and the `check_burn_risk` remaining-window clause work with **zero manual config**, reported as `capacitySource: "observed"` + `capacityObservedAt` (the calibration date). Guards: only rate-limit-class errors calibrate; a natural 5h rollover never does (consumption straddling the 5h boundary measures elapsed time, not the cap); observed figures only ratchet **up** (a later larger window raises them, a smaller one is ignored); any manual cap (env or file) disables calibration outright — user config is never clobbered, and an existing-but-unparseable `burn-config.json` is refused, never replaced. The running server reloads its burn config after each calibration, so the very next 4s burn tick projects against the measured cap without a restart. Covered by 16 real-fs unit tests + a 5-test real-boot suite that replays synthetic StopFailure fixtures through the actual OTLP + hook-event ingest against a temp data dir

## [0.10.3] — 2026-07-10

### Changed

- **Segmented append-only span store — restarts no longer destroy spans** (P4). The standalone server's single-file `~/.agentlens/spans.json` with its `MAX_SPANS=50,000` eviction was measured losing 1,700 spans in ONE restart (`Loaded 50000 spans (capped from 51700)`) — the root mechanism behind "OTEL is a lossy lower bound". Spans now persist as daily append-only NDJSON segments under `~/.agentlens/spans/` (`2026-07-10.ndjson`, one JSON span per line) with a per-segment index (span count + time range + bytes, atomic, self-healing after a crash): append cost is O(record), a segment is **never rewritten** (the whole-store shutdown rewrite — the last survivor of the 420GB/4.4h SSD-wear pattern — is gone too), and there is **no span-count cap and no eviction**. In-memory the server keeps only the rolling summarization window (`AGENTLENS_SUMMARY_WINDOW_HOURS`, default 24h; halves down to a 5-minute floor under heap pressure, logged loudly) — trimming memory is not data loss, since boot and range queries load only the segments overlapping the requested time range. Retention (`AGENTLENS_SPANS_RETENTION_DAYS`, default 30) runs on boot + daily and deletes whole EXPIRED segments only, one explicit line per deletion (`retention: deleted segment 2026-06-01.ndjson, N spans, age 39d`). First boot migrates the legacy `spans.json` into segments and preserves it as `spans.json.bak` (never deleted). Deliberately no native deps (better-sqlite3) to keep `npx` portability. `AGENTLENS_MAX_SPANS` is retired; `/api/server-stats` `spans` now reports `{windowMs, retentionDays, pendingAppends, store:{segments,totalSpans,totalBytes}}` and `agentlenspro-cli --status` renders both the new and the pre-P4 shape

## [0.10.2] — 2026-07-10

### Added

- **`src/shared/tokenBuckets.ts` — the four-disjoint-buckets invariant, compile-shaped** (P3). Every card AND every timeline entry carries four DISJOINT buckets (raw uncached `inputTokens` / `cacheReadTokens` / `cacheCreateTokens` / `outputTokens`), each billed at its own rate. `disjointBuckets()` is the ONE constructor every producer routes through (OpenAI-shaped usage sheds its `cached ⊂ input` share at construction; Anthropic-shaped passes through); `contextTokens()` is the one derivation of context size (input + cacheRead + cacheCreation). Grounded by the 2026-07-10 OTEL-vs-JSONL measurement (same session read up to ~1,246× apart across feeds)
- **Entry-level parity contract** — `tokenConventionParity.test.ts` now also proves the SAME call through the OTEL and JSONL feeds yields bucket-identical timeline entries and an identical per-entry cost; real sql.js round-trip tests cover the v6 re-ingest guard

### Changed

- **Timeline entries normalized to RAW** — OTEL-produced `llm` entries stored incl-cache input (`input+cacheRead+cacheCreate`) while log-produced entries were raw; both now store the raw uncached share with the cache buckets in their own fields (codex/copilot/opencode entries gain those fields). All producers (`src/summarizers/*`, `src/logReader.ts`, standalone paths) construct through `disjointBuckets()`
- **`LOG_INGEST_VERSION` → 6 with an in-place SQLite migration** — persisted OTEL `llm` timeline entries are normalized by subtracting each row's own cache columns (clamped at 0); log-sourced rows and sidecars cold-rescan from the durable transcripts. One convention on disk, ever. Pre-v6 codex/copilot OTEL entry rows without per-entry cache data are left unchanged (their incl-cache share is unknowable — same documented discontinuity stance as the v5 card migration)

### Fixed

- **Webview compensations that assumed incl-cache entries deleted** — `calcEntryCost` no longer subtracts the caches out of `entry.inputTokens` (it silently under-billed raw log entries all along); `getPeakContextUsage`, the per-turn cost curve, the context-growth insight, the oversized-start insight, the growth chart, and Flow's per-turn size now derive context as input + cacheRead + cacheCreation via `contextTokens()`. `tokenBreakdown()` stops undoing incl-cache on cards that have been raw since v5 (it clamped "fresh" to ~0 on every cache-heavy session); `computeTurnGrowth` (MCP) and the standalone sidebar sparkline same fix

## [0.10.1] — 2026-07-10

### Changed

- **One source of truth for the host/webview shared modules** — the runtime-neutral engines and type definitions (`pricing`, `summarizerTypes`, `telemetryTypes`, `cacheBreak`, `residentCost`, `spawnRollup`, `tokensByCause`) moved to `src/shared/`, imported by BOTH the extension-host/standalone code and the webview. The hand-synced `media/src/` mirror copies are deleted; `media/src/types.ts` now re-exports the shared types and keeps only webview-specific message/UI shapes. The two diverged pricing tables merged into one (`ModelRates` now carries `contextWindowTokens` AND the Copilot request multipliers)

### Fixed

- **Webview cache-break analysis detects FAST_MODE again** — the drifted `media/src/cacheBreak.ts` mirror had silently lost the fast-mode-toggle break cause; the Cache tab / trace markers now run the same classifier the MCP tools use. The webview session cards also gain the `spawnSubagentType` and `statusline` fields the old types mirror was missing

### Added

- **Anti-mirror CI guard** — `scripts/check-no-mirrors.js` (`pnpm run check-mirrors`, wired into CI after Lint) fails the build if any file under `media/src/` re-declares a symbol `src/shared/` exports, so this duplication class cannot come back. First real catch: both tokenEstimators re-declared the shared `TokenSource` type (removed)

## [0.10.0] — 2026-07-10

### Added

- **The burn-gate — token disasters PREVENTED at agent-launch time, not just warned about** (TRDD-GOD0108C). `--install-hooks` now also registers `scripts/spy-agentlens-gate.sh` on `PreToolUse`/`PostToolUse` matched to `^(Task|Agent|Workflow)$` only — the rare, high-stakes moments explosions start, never per-tool-call overhead. Before each agent launch the resident server decides in-memory (measured: decision p50 0.9ms, hook end-to-end 14ms) and **denies the four measured disaster signatures**, feeding the reason back to the agent so it adapts: `THRASH_ACTIVE` (cache-thrash in progress — more agents multiply the re-billing), `RUNAWAY_FANOUT` (≥8 launches/60s), `COLD_RESUME_FANOUT` (a rate-limit stall just ended and one agent is already in flight — that first launch is the cache warm-up; the incident this encodes: 14 forks resumed into a cold cache = 883k tokens in 33s), `FORK_STORM_FORMING` (forks of a ≥200k-token parent into a TTL-expired cache during a fan-out). Real parent size comes from the transcript's last `message.usage` via a bounded 256KB tail read — never bytes/4 over the append-only JSONL. Ambiguous situations get a `systemMessage` warning (with the real token numbers and a "pin a cheaper model" hint when recent traffic is premium) or a silent allow. Fail-open by construction: server down = 13ms silent no-op; `AGENTLENS_GATE=off` kill-switch checked before any network; `AGENTLENS_GATE_MODE=warn` downgrades denies; thresholds tunable via `AGENTLENS_GATE_*` envs; deny/warn/advisory counts in `/api/server-stats` under `gate`
- **`CACHE_THRASH` — the 6th `check_burn_risk` flag**: ≥3 responses in 5min with big `cache_creation` and ~zero `cache_read` (Anthropic's exact usage numbers from the raw response bodies, which land as files the instant calls complete) means the context prefix is being INVALIDATED every turn instead of read — the pattern class behind the lean-ctx incident. Detail names the model and the re-billed tokens; `--guard` picks it up automatically
- **PostToolUse in-band advisory** — when an agent wave completes while `CACHE_THRASH`/a fan-out burst is active, the gate injects ONE `additionalContext` warning to the model, deduped per session+risk per 10min (per-call injections that later get stripped in place are themselves a cache-break cause — the #778 lesson)
- **Every gate/guard message names the culprit** (TRDD-9CNHP8CN) — cause, entity, and who is affected, in one line: spawning sessions with workspace + agent types (exact, from SubagentStart payloads), the stalled session behind a cold-resume deny (StopFailure payload), and thrash/fat-request "likely source" senders (session + model + MB, from a bounded 6KB head/tail read of each fat request — `Primary working directory` sits ~92% into a body and is not tail-reachable, so workspaces ride the hook events instead). Unattributable thrash says so and points at `investigate_burn` — never a guess. Top-2 + "+N more" keeps the one-line hook budget
- **`predict_session_cost` — precedent-based cost prediction** (TRDD-O981ZJKV item 9): "what will this code review / ultracode workflow cost?" answered as a p25/p50/p75 DISTRIBUTION over real matched past sessions (task keywords + sub-agent type + soft file-size band), precedents listed for auditability, flat p50/p75 headline fields, no-match = no prediction (never fabricated)
- **`get_runtime_inventory` — every Claude Code instance with its total memory footprint** (TRDD-O981ZJKV item 13): one `ps` snapshot + pure process-tree rollup — each claude root instance with EVERYTHING it spawned (subshells, worktree/subagent processes, plugin crons, MCP servers, background tasks), ranked by total tree RSS, project dir via lsof, 5 heaviest descendants listed, Claude Code client version reported. Nested claude processes fold into their root; matching is argv0-exact so command lines mentioning `~/.claude/...` paths never false-positive; ppid-cycle-safe. POSIX (macOS/Linux/WSL) with an honest note on native Windows
- **Warnings are now-focused** (user directive): every warning speaks only about CURRENT events (all detection windows ≤10min), past-incident references removed from warning texts, and the one future-looking fact added — how long until the current 5h/7d window fills at the current rate (from the per-account budget projection; honestly absent when window capacity is not configured, never invented)
- **Dashboard hook-switches card** (Alerts tab): realtime toggles for the burn-gate / lifecycle capture / in-band advisor + gate-mode selector, driven purely by the server's response state (never optimistic); hides itself in the VS Code webview where the REST endpoint doesn't exist. Gate denies/warnings/advisories render on the same tab via SSE
- **Cross-platform: Python interpreter resolved, not hardcoded** — `safeConfigEdit` (the sole config-mutation path) and the CLI's transaction runner probe `python`/`py`/`python3` platform-aware instead of assuming `python3`, fixing config management on native Windows (audit blocker #1); POSIX resolution order unchanged
- **Realtime hook switches — enable/disable every AgentLens hook for ALL running sessions at once, no restarts** (`~/.agentlens/hook-config.json` + `GET/POST /api/hook-config` + `agentlens-cli --hooks gate=off|warn|enforce capture=on|off advisor=on|off`). Claude Code reads hook registrations only at session start, so the switches live where they can act in realtime: the resident server every hook curls. Atomic config writes; junk patches degrade instead of failing; `AGENTLENS_GATE_MODE` env honored until a config file exists. Gate denies/warnings/advisories also mirror onto the dashboard's SSE alert channel, so the notification panel shows every gate intervention live
- **`get_cost_rollup` — interval cost/usage rollup with the 5-value breakdown** (TRDD-O981ZJKV): groupBy `project` / `all` / `session` / `model` / `subagent` (spawned agents ranked with spawn kind/type + parent), window by `windowHours` or `sinceIso`/`untilIso`, filters `subagentsOnly` / `parentSessionId` / `liveOnly` (the "what are my running subagents burning" view), sortBy any of the 5 values, tokens-and-$ per hour on every row. Honest semantics: sessions count when they OVERLAP the window (totals are whole-session — disclosed), unpriced and undated sessions counted, never silently mixed or dropped
- **`get_rate_limit_report` — rate-limit forensics** (TRDD-O981ZJKV): StopFailure hook events grouped into stall EPISODES (≤10min apart = one incident) with affected sessions/workspaces and the verbatim error head; the newest episode is deep-attributed by scanning the 5h window that ENDED at the stall — the exact billed usage that filled the rate-limit window (Anthropic's own response-body numbers) with `investigate_burn`'s ranked culprit findings; verdict/cost/topFindings hoisted to flat fields so the default (shaped) view carries the answer. Live-verified against the 2026-07-10 incident: 93 turn-deaths → one episode, FORK_STORM named, $167.78 window
- **`agentlens-cli --risk` + `GET /api/burn-risk` — realtime culprit check in ~40ms** (was ~700ms via MCP): a plain-REST fast path with the FULL unshaped risk list (the MCP lean-shaper's 5-row array cap once hid the 6th risk from naive callers); `--guard` rides it too, with a one-time MCP fallback for older servers. Server-side: the 4s burn tick now caches its status for hot paths (recomputing it per request measured ~270ms) and bodies-tracker polls moved to a 5s background timer so a poll landing on new multi-MB response files can never spike request latency (measured endpoint p50 2.1ms)

### Changed

- **Guard/gate hot path is now fully in-memory** — the server keeps an in-memory hook-event ring (fed by `POST /api/hook-events`, boot-seeded from the last hour on disk) and an incremental `BodiesActivityTracker` (readdir + stat only unseen names — bodies are write-once, so this is exact; the seed pass runs 3s after boot, off the interactive path). `check_burn_risk` served by the standalone server no longer reads NDJSON buckets nor stats every body file per call
- `appendHookEvent` returns the record alongside the byte count so the disk line and the server's ring share one construction point

### Fixed

- **ONE token convention — the OTEL-vs-JSONL discrepancy** (user-reported; root-caused by a 2,340-call three-way measurement against the raw Anthropic response bodies, 0 per-call mismatches — neither parser corrupts numbers). OTEL cards stored `inputTokens` INCLUDING the cache buckets while log cards stored it RAW, so the same session read 318×–1,246× apart between feeds, and the write-time cost DOUBLE-BILLED every cache token on OTEL cards at the full input rate. The schema invariant is now **four disjoint buckets** normalized at every ingestion site (claude/copilot/codex summarizers + log sub-agent cards; OpenAI-shaped input sheds its contained cached tokens); the structurally-unsound read-time detection heuristic is deleted; persisted OTEL rows are normalized in place with cost recomputed; the standalone's restart sidecars are version-stamped so stale-convention cards rebuild on next boot. A standing parity test feeds one identical call through both feeds and asserts bucket-identical cards + identical cost. Known remaining (documented, next change): the same split at the timeline-ENTRY level, and the feed-correlation gap that still serves each session as 1 log card + N per-trace OTEL cards
- **One Claude session no longer serves as 1 log card + up to 336 per-trace OTEL cards** (Phase B of the token-feed fix; measurement in reports/token-discrepancy/20260710_141134+0200-otel-vs-jsonl.md §4bis). OTEL Claude cards were keyed by the interaction spanId (or `synth-<traceId>`) — never the transcript UUID — so the log/OTEL id merge could structurally never collide and every session was served at least twice with different totals. The Claude summarizer now groups interaction spans by their `session.id` attribute (the real transcript UUID, already on the wire) and emits ONE session-scoped card per UUID — buckets summed, timeline concatenated in time order, turns = Σ llm calls, startTime/duration spanning the group; synthesized in-progress roots inherit the UUID from their trace's spans; interactions without the attr keep the per-interaction card (fail-soft, no invented identity). **Merge doctrine revised** and centralized in `src/feedMergePolicy.ts`: for Claude sessions the LOG transcript wins on collision — transcripts are durable and call-complete, while the measurement proved OTEL is a lossy LOWER BOUND (`MAX_SPANS` eviction + collector-downtime loss) whose totals also include sub-agent calls the log parent card intentionally excludes; OTEL-only sessions (no transcript) still serve; every other source keeps OTEL-wins. Applied uniformly in the standalone server merge, the extension's `SessionRepository` merge/dedup, and the `DatabaseWriter` write guard
- **The standalone server never ingested rich Claude Code log events at all** — it has its own OTLP ingest path (separate from the extension's collector class) that lacked the rich-event gate entirely, so `api_request`/`compaction`/`api_error` events were dropped under BOTH naming conventions on the deployment that actually runs. The name resolution (attrs → the OTLP 1.4 `eventName` proto field → string body), prefix normalization, and gate sets now live in one shared module (`src/otlpLogEvents.ts`) used by both paths. Rich events + tool_result are keyed session.id-FIRST (CC 2.1.206 propagates a traceId on log records that groups them away from their session), and rejected log-event names are now counted and surfaced as `otlpDroppedLogEvents` in `/api/server-stats` — a silent-drop bug class made permanently visible
- **Every rich Claude Code log event was silently dropped at ingest** — Claude Code 2.1.206 emits BARE log-event names (`api_request`, `compaction`, `api_error`, …) while the collector's gate only matched the documented `claude_code.`-prefixed forms (which don't exist in that binary), so 0 `api_request` spans ever landed in an 81MB store and `get_cost_by_cause` had nothing to attribute. The gate now normalizes the name (both conventions accepted; stored span names stay prefixed for the summarizer), and `tool_result` events also match the snake-case `tool_name` attribute 2.1.206 uses
- **Async/background Agent launches produced no sub-agent child cards** — an async launch writes only a `status:"async_launched"` acknowledgment to the parent transcript (never `usage`/`totalTokens`; the completion arrives as a task-notification message), so async-heavy sessions reported `childCount: 0` and their fan-out was invisible. Linkage cards are now synthesized from the launch record (agentId + resolved model), with the missing tokens flagged honestly instead of faked: `spawnAsync` on the card (persisted), `outcome: 'unknown'`, `asyncTokensUnknown` on `get_subagent_tree` children, and `asyncUnreportedChildren` on the spawn rollup so its totals never read as complete coverage. A later usage-carrying result upgrades the placeholder in place. Live-verified: an async-heavy session went from 0 to 59 children. `INGEST_VERSION` 3→4 re-ingests history
- **`spawn_subagent_type` was persisted but never read back** — the DB reader dropped it on every round-trip; now loaded with the other spawn fields

## [0.9.0] — 2026-07-10

### Added

- **`check_burn_risk` + `agentlens-cli --guard` — realtime early-warning against token explosions.** The guard half of `investigate_burn` (which explains a drain after the fact): one cheap poll fuses the server's three realtime feeds — lifecycle hook events (`SubagentStart` bursts = a fan-out launching now; `StopFailure` = a rate-limit stall whose end means a cold cache; `PreCompact` = full-prefix rewrite), the raw-bodies dir (≥3 requests >1MB in 90s = fat-context fan-out in flight, stat-only), and the live burn monitor (tokens/min spike) — into 5 risk flags with per-risk advice and an honest `sources` block when a feed is absent. `--guard [seconds]` is the watch loop: one `[burn-guard]` line per risk *transition*, silent while quiet — designed to be armed in a background monitor before spawning agent fan-outs
- **`investigate_burn` — one-command window-burn investigation** (`agentlens-cli investigate_burn`). Answers "my 5h window drained: what burned it and who?" in a single call: exact billed usage from the raw OTEL response bodies (never estimated), workspace/model/agent-kind attribution from the request bodies (deep Environment-block search — it sits *after* the messages in fat transcripts, which is exactly how shallow scans misattribute), and a ranked findings list over a measured cause taxonomy: `FORK_STORM`, `SUBAGENT_BOOT_TAX`, `PREMIUM_MODEL_FANOUT`, `FAT_SESSION_REWRITES`, `IDLE_FLEET_KEEPWARM`, `IMAGE_BLOB_RESIDENT`, `RATE_LIMIT_COLD_RESUME` (correlated with the lifecycle hook-event store when installed). Every finding carries its evidence numbers and confidence; coverage caps are disclosed; the unattributed remainder is stated, never hidden. Born from the 2026-07-10 incident where the manual investigation took ~15 commands and the first attribution was wrong

- **Lifecycle hook-event capture** — `agentlens-cli --install-hooks` registers `scripts/spy-agentlens.sh` on ten Claude Code lifecycle events (SessionStart/SessionEnd, Stop, StopFailure, PreCompact/PostCompact, PermissionRequest, Notification, SubagentStart/SubagentStop). These carry signals the JSONL transcripts and OTEL bodies do not: exact rate-limit turn deaths (`StopFailure`), compaction boundaries with their trigger (`PreCompact`), and true session lifecycle. Events land in `~/.agentlens/hook-events/` as append-only NDJSON daily buckets (31-day retention, `AGENTLENS_HOOK_EVENTS_RETENTION_DAYS`) and are queryable at `GET /api/hook-events?session=&ev=&since=&until=&limit=`. Deliberately *not* registered on `PreToolUse`/`PostToolUse`: that data is already fully captured, and those are the only high-frequency hooks. `--uninstall-hooks` removes exactly these entries. Both go through the `safeConfigEdit` verified transaction and leave other tools' hooks untouched
- **`agentlens-cli --install-skill`** — (re)installs the `agentlens-diagnostics` skill into `~/.claude/skills/` from the in-repo copy, idempotent by content comparison (reports installed / updated / already current), so a deleted user-scope skill is recoverable with one command
- **`scripts/install.sh`** — one-command installer: Node ≥18 check, dependency install, bundle build, global CLI link, skill install, server start. It never touches `~/.claude/settings.json`; telemetry (`--install-otel`) and hook capture (`--install-hooks`) stay explicit opt-ins that the script recommends at the end

### Changed

- **`--status` reports the hook-event store** — event count since boot, bucket count, and bytes on disk, alongside the existing span/bodies accounting

### Fixed

- **Calendar-invalid hook-event bucket names could never be purged** — the bucket-name regex `\d{4}-\d{2}-\d{2}` also matches names like `2026-13-99` (parses to `NaN`) and `2026-02-31` (overflows to Mar 3). `NaN` defeated both the read fast-path (the bucket got scanned instead of skipped) and the string-comparison purge (the file was never deleted while disk-usage kept counting it). A single `bucketDayMs()` helper now parses the day once and round-trips it through `toISOString` to reject overflow; read, purge, and disk-usage all share it, and purge compares day-milliseconds numerically

## [0.8.5] — 2026-06-15

### Fixed

- **First session in standalone Traces tab never loads timeline** — The first session in the Traces tab starts expanded by default, but `loadSessionDetail` was only dispatched inside `toggle()`, which fires on user click. The auto-expanded session would show "Loading timeline…" indefinitely until the user manually collapsed and re-expanded it. Fix: add a `useEffect` that fires on mount (and whenever `collapsed` changes) to dispatch the fetch whenever the session is expanded but its timeline has not yet loaded (#161, #162)

---

## [0.8.4] — 2026-06-14

### Fixed

- **Per-turn token costs wrong for cached Claude turns** — `TimelineEntry` had no `cacheReadTokens` / `cacheCreateTokens` fields, so `calcEntryCost` passed zeros for both cache tiers and billed every token at the full input rate. A turn with 100 K total context where 90 K is cached was priced ~5–10× too high, and costs looked uniform across turns because the inflated formula only grew with the slowly-expanding context window. Fix: add the two optional fields throughout the pipeline (summarizer, DB schema + migration, writer, reader, webview types) and update `calcEntryCost` to apply the correct cache-read (10%) and cache-write (125%) rates. The Traces tab StepRow compact display now shows total tokens and cache-read count on two short lines that fit the 90 px column instead of a single overflowing string (#157, #159)
- **Standalone server locks up Safari on load** — `getHtml()` inlined `window.__INITIAL_SPANS__` (the full raw spans array, never consumed by the Preact app — potentially multiple MB) and full per-session timeline arrays inside `__INITIAL_SESSION_SUMMARY__`, all synchronously in `<script>` tags before `dashboard.js` could evaluate. Safari's JavaScriptCore parses large inline scripts on the main thread with no incremental yield, freezing the page immediately after first paint. The raw spans array was also re-sent in every SSE update payload. Fix: remove `__INITIAL_SPANS__` entirely, strip timeline arrays from the inline summary, add `/api/summary` and `/api/timeline/:sessionId` endpoints for lazy loading, wire `loadSessionDetail` in the `acquireVsCodeApi` shim to fetch timelines on demand, and add an SSE `onerror` → 2-second polling fallback so Safari private mode (where ITP blocks `EventSource`) shows live data instead of a frozen page. Diagnostic `console.log` timestamps are now emitted at key load stages to aid future cross-browser diagnosis (#158, #160)

---

## [0.8.3] — 2026-06-14

### Fixed

- **OOM crash during long Claude Code sessions with enhanced telemetry** — `genAiResponseBuffer` in the OTLP collector leaked one large JSON blob per LLM call when the `claude_code.llm_request` span arrived before its matching `gen_ai.choice` log event (the common ordering with `gen_ai_latest_experimental`). `processTraces` deleted buffer entries when it consumed them, but when the span was already in the store by the time the log arrived, `processLogs` injected immediately and never cleaned up its own entry. Over a long session the buffer accumulated the full accumulated conversation context for every turn, growing the heap to the 4 GB V8 limit and crashing VS Code. Fix: check `injectSpanAttribute`'s return value and delete the buffer key immediately on successful injection. A 500-entry LRU-style cap also guards against orphaned entries when a span is dropped by the agent's OTLP exporter (#155, #156)

---

## [0.8.2] — 2026-06-11

### Fixed

- **Windows: Codex and Copilot CLI sessions not discovered** — `codexSessionsDirs()` and `copilotSessionStateDir()` only checked Unix-style home-directory paths. On Windows, Codex likely stores sessions under `%LOCALAPPDATA%\Codex\sessions` or `%APPDATA%\Codex\sessions`, and Copilot CLI under `%APPDATA%\copilot\session-state`. Both are now checked as primary candidates on `win32` before falling back to the `~/.codex` / `~/.copilot` paths, matching the existing pattern used for Claude Code (#153, #154)

---

## [0.8.1] — 2026-06-11

### Fixed

- **Standalone UI hangs empty on startup** — `startLogIngestion()` awaits sql.js before scanning, so the browser frequently connects to the SSE `/events` endpoint during that async gap and receives an empty payload. After the scan completes and `logSessions` is populated, `fileState` is fully current so the 5-second `runLogScan` poll finds no changed files and never pushes an update — the dashboard stays blank indefinitely. Fix: call `pushUpdate()` at the end of `startLogIngestion()` to flush sessions to any already-connected SSE clients (#151, #152)

---

## [0.8.0] — 2026-06-10

### Added

- **OpenCode support** — AgentLens now reads OpenCode's local SQLite database (`~/.local/share/opencode/opencode.db` on Mac/Linux, `%APPDATA%\opencode\opencode.db` on Windows) directly, with no agent configuration required. Sessions, messages, parts (tool calls, file accesses), and token counts are all parsed; the WAL is merged at read time so sessions appear immediately after each run. Subagent sessions (`parent_id` set) are excluded. Falls back to reading `storage/message/*.json` files when the SQLite driver is not available (Docker). Override the default path with `OPENCODE_DATA_DIR` (comma-separated for multiple directories). Windows path (`%APPDATA%\opencode`) is also checked automatically (#147)
- **Import tab** — New **Import** tab in the dashboard accepts an AgentLens JSON export file (drag-drop or file picker), shows a preview with session count by agent source and date range, then imports with live progress updates. Sessions already present in the local database are skipped automatically. Works in both VS Code extension mode and standalone server mode. The standalone server adds a `/api/import` endpoint for the batched POST path (#148)
- **Pricing: claude-fable-5** — Added `claude-fable-5` to both pricing tables at `$10/$50` per MTok input/output with a 1 M token context window (#150)
- **Pricing: big-pickle** — Added `big-pickle` (OpenCode's stealth model, free during limited evaluation) to both pricing tables (#147)

### Fixed

- **Import hang in VS Code** — Importing sessions previously blocked indefinitely because `drain()` returned the shared `drainPromise`, which could be an in-flight log-reader drain waiting on async blob writes. Import now uses a dedicated `importCards()` synchronous transaction path that bypasses the drain pipeline entirely (#148)
- **Import progress stuck at 0 in standalone** — Standalone HTML injects `window.acquireVsCodeApi` as a shim, making `vscode` truthy even in browser mode. The Import tab now checks `window.__STANDALONE__` to route correctly, and sends sessions in 50-session batches so progress updates are visible during large imports (#148)
- **Context window values for 1 M-context models** — `contextWindowTokens` corrected from `200_000` to `1_000_000` for all Opus 4.x, Sonnet 4.x, and Opus fast-mode entries; these models have supported 1 M context since Opus 4.6 (#150)

## [0.7.3] — 2026-06-09

### Fixed

- **sql.js not resolvable in packaged extension** — `require('sql.js')` failed with `Cannot find module` in installed extensions because `sql.js` was marked external in esbuild but `node_modules` is excluded from the `.vsix`. `sql-wasm.js` is now copied to `dist/` at build time and required by path; covers both the primary window (`openDatabase`) and secondary sync windows (`openReadonlySnapshot`) (#141)
- **Friendly EADDRINUSE errors** — MCP (port 4316) and UI (port 3000) servers now print an actionable message and exit cleanly on port conflict instead of crashing with a raw Node stack trace; all three servers (OTLP, MCP, UI) now use the same pattern (#140)

---

## [0.7.2] — 2026-06-08

### Fixed

- `media/help-mascot.png` removed from `.dockerignore`, `.vscodeignore`, and `.npmignore` — it is served by the VS Code webview, standalone server, and Docker image and must be included in all packages; only `media/demo.gif` is README-only

---

## [0.7.1] — 2026-06-08

### Added

- **Ingestion toggles** — new Settings tab with per-source ingestion toggles (Claude Code logs, Copilot logs, OTEL spans); each source can be disabled independently without clearing data

### Fixed

- **Fast mode cost multiplier** — fast mode sessions now apply the 5× cost multiplier from the `usage.speed` field; was previously ignored, causing fast mode sessions to be underpriced (#124)
- **Tiered pricing for claude-sonnet-4** — input tokens above 200 K now apply the correct surcharge tier; the `calcTokenCostUsd` calling convention was also corrected to pre-subtract cache tokens before tier lookup (#130)
- **Copilot OTEL token convention** — GPT-model Copilot sessions use the OpenAI token convention (`input_tokens` = total context including cached); the summarizer no longer double-counts cached tokens when `cacheRead` is non-zero (#133)
- **Unpriced sessions excluded from cost chart** — sessions with unrecognized model IDs (grey `?` markers) are now filtered out of the ESTIMATED COST bar chart; they contributed $0 to all calculations but consumed slots and created visual noise; a footnote reports how many were excluded (#135)
- **"Clear All Data" visually confirms** — post-clear re-ingestion delay increased from 500 ms to 5 s so the cleared state is visible before sessions reload (#136)
- **Dashboard picks up log scan results** — `DashboardPanel.update()` is now called after every `runLogScan` drain; previously the dashboard could lag up to 40 s behind the sidebar after a log scan (#136)

### Chore

- `media/demo.gif` and `media/help-mascot.png` (README-only assets) excluded from `.vscodeignore`, `.dockerignore`, and `.npmignore`
- Updated demo GIF

---

## [0.7.0] — 2026-06-07

### Added

- **Advisor tab** — new tab (merged into the Patterns tab area) with three sub-panels:
  - *Instruction Advisor* — surfaces per-workspace suggestions derived from session patterns: hot file guidance, loop prevention rules, scope discipline, tool discipline, and discovery prompts; each card shows the suggested text and an "Apply to file" button with a file-picker dropdown targeting detected instruction files (CLAUDE.md, .cursorrules, etc.)
  - *Instruction Effectiveness* — tracks the before/after impact of applied suggestions; compares cost-per-session and turns-per-session in a 20-session window before vs. after each applied suggestion; surface area shows `baselineCostAvg`, `postCostAvg`, delta, and a trend indicator; requires at least 5 post-apply sessions to report
  - *Prompt Analyzer* — pre-session cost prediction and context advice (foundation for issue #119)
- **Hot Files — Written mode** — new toggle on the Patterns tab Hot Files panel; switches from "files read most" to "files fully written by the agent"; files where the agent overwrote the entire content are ranked by session count; tip box adapts to Written mode with guidance on what fully-written files indicate
- **Instruction file apply/remove** — suggestions can be applied directly to a target file (appends a marked block `<!-- AgentLens suggestion applied -->`); remove clears the block; both VS Code extension and standalone server support apply/remove; standalone adds `POST /api/instructions/apply` and `DELETE /api/instructions/applied/:id` endpoints
- **Effectiveness persistence** — `instruction_applied` and `instruction_dismissed` SQLite tables store applied suggestion records, baseline snapshots, and dismissed IDs per workspace; `InstructionRepository` and `InstructionEffectiveness` modules implement the full persistence and computation layer
- **Understanding Cost Estimates** — new Help section explaining how costs are derived, why estimates differ from billing, what "accumulated" means for multi-turn cached sessions, and known gaps per agent

### UX

- **$0.00 row suppression** — cost table hides rows with zero estimated cost by default; "Show $0" toggle reveals them; reduces visual noise for agents that produce no billable activity in the window
- **Cost disclaimer link** — `?` link on the "ESTIMATED COST" heading and in the disclaimer bar jumps to the Understanding Cost Estimates Help section
- **Accumulated token display** — tooltip clarifies that token counts for cached sessions represent accumulated totals across the turn chain, not per-turn usage

### Fixed

- **Strict equality** — replaced all `!= null` / `== null` comparisons with `!== null` / `=== null` (eqeqeq lint rule) across App.tsx, sidebarWebview.ts, reader.ts, and sessionRepository.ts
- **Stale instruction files on workspace switch** — switching the workspace filter to "All" now clears the `instructionFiles` signal, preventing stale file options from a previous workspace appearing in the Apply dropdown
- **Standalone remove endpoint** — VS Code extension had `removeInstructionSuggestion` message handling but standalone had no HTTP endpoint; added `DELETE /api/instructions/applied/:id` that scans all session workspaces

---

## [0.6.1] — 2026-06-06

### Added

- **Workspace filter** — new dropdown in the filter bar surfaces the project path for each session and lets you narrow the view to a single workspace; works across Sessions, Analytics, Patterns, and Export tabs
- **Cross-source workspace resolution** — OTEL-traced sessions (Claude Code, Codex) that lack a workspace attribute are matched to a log-ingested session from the same source that started within the same minute; the resolved workspace propagates to the OTEL session for filter purposes
- **Codex workspace from session_meta** — Codex sessions now read `session_meta.cwd` as the workspace path instead of the date-based directory name

### Fixed

- **Workspace in live sessions** — OTEL span attributes (`process.cwd`, `session.workspace`) are now extracted and surfaced in live (in-memory) sessions, not just persisted ones
- **Workspace filter applied to DB results** — `rangedSessions` was not applying the workspace filter to SQLite query results; fixed to filter in the DB layer

---

## [0.6.0] — 2026-06-05

### Added

- **Patterns tab** — new cross-session behavioral analysis tab with two panels:
  - *Efficiency Map* — scatter plot (cost × LLM calls) colored by cache hit rate; click any dot to navigate to that session; top-10 table is sortable by time, cost, turns, or cache hit; each row shows an agent dot and a time hyperlink that jumps to the expanded session in the Sessions tab
  - *Hot Files* — files the agent accessed most often, ranked by session count; shows read and changed counts per file with a "last seen" date; tip box adapts per mode (Read / Changed / Both) explaining what to do about each pattern
- **MCP server** — Streamable HTTP server (port 4316) that gives Claude Code and other agents direct access to session history via five tools: `get_recent_sessions`, `get_workspace_patterns`, `get_session_detail`, `find_relevant_context`, `get_efficiency_report`; toggle in Settings; auto-starts with the extension; standalone server also runs on port 4316
- **Shared filter bar** — time range, agent, source, text search, and From (initiator) filters now appear on Sessions, Analytics, Patterns, and Export tabs; state retained when switching tabs; Reset available everywhere
- **Export respects filters** — export sends the active filtered session IDs to the backend; both VS Code and standalone export only what is visible, not the full database
- **Chart → session navigation** — clicking a bar in Estimated Cost or Token Usage Per Session, or a line in Context Growth, navigates to the Sessions tab and expands that session
- **Loop signals for log sessions** — `detectLoopSignals` now runs on log-reader sessions (was always empty); exact-tool-repeat and runaway-step signals now appear on log-sourced sessions
- **VS Code-family IDE coverage** — Copilot Chat log ingestion now scans Cursor, Windsurf, VSCodium, Trae, and Kiro workspace storage directories in addition to VS Code and VS Code Insiders
- **Improved ingestion logs** — span ingestion now shows agent name instead of a running total; session load shows per-agent breakdown with source directories
- **Context and Context Window** added to the Help glossary with precise definitions

### UX

- **Analytics section headers** — all-caps with letter-spacing; first section spacing tightened to match filter bar
- **Patterns section headers** — all-caps with letter-spacing, matching Analytics style
- **Context Growth chart** — most recent 25 sessions shown (was oldest 25); session count label; ◀▶ step buttons moved next to speed controls; fixed step buttons not highlighting when an external session focus was set
- **Context Growth bug fix** — chart was missing for log-sourced sessions because tool-using turns were classified as `type:'tool'` instead of `'llm'`; now correctly picks up turns with `inputTokens > 0` regardless of type
- **View Automations button** — automation popup now has a View Automations button to the left of Copy Prompt, matching the alert popup pattern
- **Padding and spacing** — added padding above sessions table, patterns content, and export cards
- **Export tab** — removed total session count header; removed "browser download" label

### Fixed

- **Analytics charts filter** — Estimated Cost bar chart, Token Usage Per Session, and Context Growth were not updating when the text filter or From filter changed; fixed to use `filteredSessions` (sorted by time) instead of `rangedSessions`
- **Refresh button stale range** — time range picker's Refresh button now writes the fresh `TimeRange` to the signal before calling `fireSearch`, fixing stale in-memory session boundaries after refresh
- **MCP workspace filter no-op** — `get_recent_sessions` workspace filter had `|| true` making it always pass; removed
- **logReader sparse array crash** — `Math.max(...turnTimestamps)` on a sparse array (turns with missing timestamps) threw `RangeError: Invalid time value`; now filters undefined entries first
- **Cost sort wrong pricing mode** — session sort by cost was pricing session B with session A's mode; fixed to derive mode per session
- **Session detail request on every render** — `vscode.postMessage({ type: 'loadSessionDetail' })` was called in the render body of `SessionDetail`, firing on every re-render; moved into `useEffect`
- **Export standalone fix** — standalone export was a no-op (re-dispatched message to window with no listener); now triggers a real browser download
- **Redacted export** — now replaces file paths with `[redacted]` in addition to prompt text
- **`scheduleWatchScan` debounce** — was leading-edge (only first event in a burst); converted to trailing-edge so scan fires 300ms after the *last* fs.watch event, preventing partial reads during streaming file writes

### Docs

- **Help — Patterns section** — new section in the TOC and content covering the Efficiency Map and Hot Files panels
- **Help — Export section** — corrected description; export now respects active filters
- **Help — Agent Integration** — CLAUDE.md block tightened to 2 lines; note added that brevity avoids context window bloat; standalone MCP URL corrected to port 4316
- **README** — Patterns feature bullet added; Export bullet updated to reflect filter-aware export
- **CLAUDE.md** — tightened to 2-line instruction block

---

## [0.5.0] — 2026-06-03

### UX

- **Navigation overhauled** — tab bar collapsed from six entries to three data views (`Sessions | Analytics | Export`); three icon buttons sit right-aligned in the header
- **Bell icon — active alert status** — badge shows the number of currently triggered alerts; click to open a compact status card listing each alert with severity, name, and detail text; "Configure alerts →" link jumps to the settings panel
- **Gear icon — settings panel** — slide-in panel (440px, scrollable) with collapsible Alerts and Automation sections, both open by default; close with × or Escape
- **Help icon** — replaces the Help tab; active state shows the same blue underline as tab buttons
- **SVG icons throughout** — bell, gear, help, and refresh buttons are all stroke-based SVGs using `currentColor`; same visual weight at any size, work in dark and light themes with no emoji rendering quirks
- **Severity dots in alert card** — alert card rows use small coloured circles instead of emoji for severity indicators
- **Tab bar alignment** — tabs now sit flush to the top of the view in both VS Code and standalone; standalone sidebar gets 8px top padding for breathing room
- **Agent key legend removed** — the `● Copilot ● Claude ● Codex` row at the top of the sidebar was redundant with the per-session agent indicator already shown in each card

### Fixed

- **Copilot Chat log ingestion** — added `_parseCopilotVSCodeFile` (delta-log JSONL) and `_parseCopilotVSCodeJsonFile` (legacy JSON snapshot) for `workspaceStorage/chatSessions`; handles three `completionTokens` formats (direct kind=1, embedded in kind=2 push, pre-June 2026 result.usage); fixes k.length===1 guard to prevent sub-array inflation of `requestPushCount`; two-phase startup loading (fast group batch=10, slow .json group batch=2 with 50ms gap) to keep extension host responsive
- **Copilot CLI session.shutdown** — reads `modelMetrics[model].usage` instead of `currentTokens` for correct token totals
- **Codex prompt extraction** — extracts user prompt from `event_msg payload.type=user_message`; strips IDE context preamble (`## My request for Codex:`) via `_extractCodexUserText`
- **Clear All Data** — `agentLens.clearSessions` command was registered but the button did nothing; now correctly clears pending queue and generation counter, refreshes UI before re-ingestion, and triggers `setImmediate(runLogScan)` in standalone so log sessions repopulate after clear
- **Standalone alert / automation notifications** — match VS Code UX: automation label format `Automation: <label>`, alert notifications use `showActionNotification` with View Alerts secondary action and 30s dismiss; `\n` escaping fixed in template literals to prevent broken inline JS strings

### Docs

- **Help — Settings section** — replaces separate Alerts and Automation sections in the Help TOC; describes the bell icon (badge, status card, Configure link) and gear icon (settings panel, collapsible sections)

### Chore

- **`.map` files gitignored** — `media/dashboard.js.map`, `media/dashboard.css.map`, `media/sidebar.js.map`, and `standalone/cli.js.map` are no longer tracked; all caused unresolvable conflicts on rebase because git cannot merge the base64 mapping blobs
- **Post-rebase/merge hooks** — `.githooks/post-rewrite` and `.githooks/post-merge` run `node esbuild.js` automatically so `cli.js` and other build artifacts stay in sync after any rebase or merge without manual intervention; `core.hooksPath = .githooks` set in project git config
- **`.claude/settings.json` gitignored** — per-developer Claude Code permissions config; was creating constant noise in `git status`

---

## [0.4.1] — 2026-06-03

### Docs

- **Help tab restructured** — dedicated sections for Sessions, Analytics, Alerts, Automation, and Export now mirror the app's tab layout; Insights and Loop Detection moved from standalone top-level sections into the Sessions section where they live in the app; Sessions section now clearly documents the five sub-tabs (Overview, Trace, Flow, Tools, Files) including that Insights lives inside Overview
- **Log file ingestion mentioned in descriptions** — Help Overview paragraph, VS Code extension description, and walkthrough "Agents Are Ready" step now surface log file ingestion as a zero-config data source alongside OTEL traces

---

## [0.4.0] — 2026-06-02

### Added

- **Source filter** — Sessions and Analytics tabs now have an OTEL / Log toggle to show only OpenTelemetry-traced sessions or only log-ingested sessions (or both)
- **Session initiator badges** — each session row shows a `User`, `Agent`, or `API` badge indicating how the session was started; an Initiator filter in the Sessions tab lets you narrow to a specific origin
- **Real-time log updates** — standalone server uses `fs.watch` to detect JSONL file changes and re-reads the full file immediately, so new turns appear without waiting for the 30-second poll

### Fixed

- **Standalone first-load blank page** — log sessions are now loaded synchronously before the first response so the Sessions tab is never empty on first open
- **Standalone cache hit rate and token counts** — corrected calculation from log-ingested sessions; total tokens and cache hit rate now match VS Code sidebar values
- **VS Code notification prefixes** — alert and automation notifications are now prefixed `Alert:` / `Automation:` instead of the longer `AgentLens Alert:` / `AgentLens Automation [label]:`
- **Reset button placement** — Reset sits adjacent to the Source filter in the Sessions and Analytics toolbars, with a slightly larger hit area

### Docs

- Getting Started reordered: Local (npx) install first, VS Code second, Docker third; "standalone" renamed to "local" throughout README and in-app Help

---

## [0.3.0] — 2026-06-02

### Added

- **Local log file ingestion** — AgentLens now reads JSONL session files from disk for all three agents automatically, with no OTLP setup required. Files are scanned at startup (newest-first, in batches of 10 to avoid blocking) and polled every 30 seconds for new or updated files. Sessions from log files carry an OTEL/Log source badge in the Sessions table.
  - Claude Code: `~/.claude/projects/**/*.jsonl` (env override: `CLAUDE_CONFIG_DIR`)
  - Codex: `~/.codex/sessions/**/*.jsonl` (env override: `CODEX_HOME`)
  - Copilot CLI: `~/.copilot/session-state/<uuid>/events.jsonl` (written automatically — no env setup required)
  - Disable via `agentLens.enableLogIngestion: false` in VS Code settings
- **Standalone server — log ingestion + npx** — the standalone server now ingests local log files, auto-opens the browser on start, and is available as `npx agentlens` / `npx agentlens-dashboard` (pass `--no-open` to suppress browser launch)
- **Cost table — M/K token display** — token counts in the Estimated Cost table now display in compact form (e.g. `1.2M` / `345K`) with a toggle to switch between compact and raw numbers; Model column shortened to show only the model name without the provider prefix

### Fixed

- **Analytics chart label overlap** — date and turn labels on all three charts now thin automatically to prevent collision at any zoom level or session count: `HistoryChart` (SVG bar chart, daily mode) uses a pixel-aware stride snapped to human-readable intervals; `CostBarChart` uses a minimum-gap guard on day boundary labels; `ContextGrowthChart` uses pixel-aware x-axis step calculation (minimum 32 px between label centres)
- **Copilot log path** — Copilot sessions now read from `~/.copilot/session-state/` (the path written by Copilot CLI automatically); was incorrectly reading from `~/.copilot/otel/`
- **In-progress vs. missing prompt** — sessions with a prompt that hasn't arrived yet show `…`; sessions that genuinely have no prompt (e.g. log-only Codex sessions) show `—`
- **Copilot prompt extraction** — startup log scan now skips injected XML preamble blocks (`<current_datetime>`, `<system_reminder>`) when extracting the user request from Copilot `transformedContent` events

### Docs

- README and walkthrough updated for log file ingestion; Docker and native run instructions added; OTEL setup prioritised over log files in getting-started guide
- ARCHITECTURE.md updated: new §4 Local Log Ingestion (file paths, incremental scan mechanics, data parity table), §1 system overview showing `LogReader` as a parallel ingestion path, updated `SessionSummaryCard` class diagram (`dataSource`, `conversationId`), and updated file map

---

## [0.2.1] — 2026-06-01

### Added

- **Analytics cost table — CSV download** — `↓ CSV` button above the Estimated Cost table exports `agentlens-cost.csv` with one row per agent per day (raw numeric token counts and 4-decimal cost) plus a grand total row; works in VS Code and standalone browser

### Fixed

- **Automation notifications** — all three notification sites now consistently read `AgentLens Automation [label]`; was showing `AgentLens [label]` (missing "Automation") or `AgentLens Automation: label` (colon instead of brackets)
- **Sidebar burn rate** — retains last known value after a session ends instead of reverting to "Waiting for data…"; resets when a new session starts
- **Standalone sidebar** — removed Open Dashboard button (the dashboard is the main panel in standalone; VS Code sidebar keeps it)
- **Sessions filter bar** — sort pills (Cost/Duration/Tokens) replaced with a Reset button at the right end; clears text filter, agent filter, time range, session limit, and sort back to defaults; only visible when at least one filter is non-default
- **Analytics** — Token Usage Per Session section moved below Context Growth
- Silent catch blocks in standalone server now log via `console.warn` instead of swallowing errors; unhandled promise on `writer.drain()` now has a `.catch()` handler; DB open failure logs the reason

## [0.2.0] — 2026-06-01

### Added

- **SQLite persistence** — four-phase database layer: schema (phase 1), write path persisting sessions after summarization (phase 2), read path replacing in-memory summarization with DB queries (phase 3), and analytics layer with historical queries, session search, time-range filtering, and storage management (phase 4)
- **Sidebar reworked as real-time live session monitor** — replaces the previous static summary with a live-updating panel: status card (Active/Idle, agent, model, prompt), counters (Turns / Tools / Errors / Cache hit rate), context growth sparkline with play/pause controls, token bars scaling independently against historical average with avg values inline, estimated cost card, and burn rate card; "X sessions stored" footer; Clear All Data fully resets all top-card fields
- **Sessions tab overhaul** — sortable by Cost, Duration, or Tokens via pills in the filter bar; filtered session count shown; Tools and Flow sub-tab labels show counts; expand-in-place row with five sub-tabs: Overview (stat tiles, burn rate, Insights), Trace (LLM and tool call waterfall), Flow (turn-to-tool graph), Tools (donut chart), Files (modified files with diffs)
- **Analytics tab overhaul** — per-agent breakdown cards, Estimated Cost chart with daily total green overlay line and date labels drawn inline at day boundaries, Token Usage Per Session, Context Growth chart with session-cycling animation
- **Standalone server sidebar parity** — token bars, estimated cost, burn rate, counters, sparkline, and all CSS classes now match the VS Code sidebar exactly; fixed crash from undefined `inProgressTraceIds` variables
- **Demo replay: export-format support** — `pnpm run demo -- --file ./export_sessions_<timestamp>.json` now works; converts session summaries into synthetic OTEL spans (root + LLM call + tool call spans per session) with correct attribute keys for the summarizer
- **Estimated cost per LLM span** — shown in Traces and Flow tabs alongside each LLM call
- **Tool call detail in Traces tab** — arguments and results visible in expanded span rows
- **Session ID in clipboard prompts** — Insights copy button includes `Session ID:` so AI can identify the session
- **user_input timeline entry type** — Claude Code permission prompt interactions captured in the session timeline
- **"X sessions stored" footer** — unfiltered session count shown in sidebar footer and Sessions tab footer
- **Date labels inside Estimated Cost chart** — day boundary labels rendered inline matching Token Usage Per Session style

### Fixed

- Standalone sidebar tokens and estimated cost not rendering — `computeSidebarPayload` was missing `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheCreateTokens`, `costUsd`, `avgInputTokens`, `avgOutputTokens`
- Context Growth animation frozen in play mode — `focusedSessionId` was overriding `activeIdx` unconditionally; animation index was resetting to 0 on every SSE update due to new array reference on each render
- Sidebar Clear All Data not resetting top card — agent name, duration, prompt, and model now clear when `currentSession` is null
- Sidebar active indicator firing on background Copilot calls — whitelisted to real agent span names only (`claude_code.*`, `invoke_agent*`, `codex.turn/session`); 45-second window
- Burn rate tied to `isActive` instead of 2-minute `startTime` cutoff
- Sidebar estimated cost: cache tokens subtracted from `inputTokens` before rate calculation (matches Sessions table)
- Help pill nav clipping on wrap — `flex-wrap:nowrap` + horizontal scroll
- Demo replay crash on export files — `BigInt()` cannot parse ISO timestamp strings
- Status bar item now opens both sidebar and dashboard on click

### Changed

- Daily total line on Estimated Cost chart changed from purple to green, matching cost value color used throughout the UI
- Summaries tab renamed to Traces; old waterfall Traces tab removed
- Tab structure simplified to 6 primary tabs: Sessions, Analytics, Alerts, Automation, Export, Help
- Automation popups labelled "AgentLens Automation: \<label\>"; alert popups labelled "AgentLens Alert"
- "Current session" label removed from sidebar status card
- Insight card text size reduced to 11px to match rest of UI
- Product name removed from all clipboard prompts
- Sessions sort moved into filter bar; Errors sort removed

### Docs

- README: updated tagline, corrected Claude Code config (removed stale `OTEL_SEMCONV_STABILITY_OPT_IN` and `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT` env vars now cleaned up by auto-configure), dashboard tab names corrected, Copilot billing table updated
- Walkthrough files: dashboard tab table rewritten for current 6-tab structure; loops walkthrough updated to reflect Insights location and clipboard copy button
- Help tab Setup section: stale env vars removed; Copilot OTEL coverage corrected (cache read tokens are available; only cache write is absent)
- ARCHITECTURE.md: fully rewritten covering the 4-phase SQLite persistence architecture with Mermaid diagrams

## [0.1.5] — 2026-05-28

### Added

- **Claude Code cost estimates** — the Cost tab now includes `claude_code` sessions alongside Copilot and Codex; uses Anthropic API token-based pricing (input, cache write, cache read, output) with per-model rates for all current Opus, Sonnet, and Haiku variants; no billing mode toggle needed (Claude has always been token-based)
- **Codex cost estimates** — Cost tab extended to include Codex CLI sessions using OpenAI token-based pricing (input, cached input, output) with rates for all current and deprecated Codex models
- **Primary tab bar + More ▾ overflow dropdown** — replaces the flat wrapping tab row with a fixed-height single row; six primary tabs always visible (Efficiency, Cost, Summaries, Recommendations, Export, Help); ten secondary tabs (Agents, Alerts, Automation, Errors, Files, Flow, Latency, Tokens, Tools, Traces) in an alphabetically-sorted dropdown; active secondary tab name shown in the button label
- **Help tab — mode-aware Setup section** — configuration steps adapt to VS Code extension vs. standalone server context; Copilot CLI configuration added; Manual Configuration section with per-agent headings
- **Help tab — glossary hyperlinks** — first-mention of each glossary term in body text links to its definition; VS Code webview link styling fixed
- `pricing.ts` — Codex model rate table (all current and deprecated models including `codex-mini-latest`); Claude fast-mode rates corrected (`claude-opus-4-6-fast`, `claude-opus-4-7-fast` at $30/$150 per MTok); deprecated Claude models added for historical sessions
- `PRICING_SOURCES.md` — Claude section fully populated: source URL, OTEL fields, formula, rate table with fast-mode and deprecated entries, known gaps (cache TTL ambiguity, fast-mode underestimation, Opus 4.7 tokenizer change)

### Fixed

- Help tab VIEWS array: replaced stale `Timeline` entry (orphaned component, not a real tab) with `Export`; order corrected to match the actual tab bar sequence

### Changed

- Cost tab: Claude and Codex subtotal rows added to the session table footer; grand total row now appears when sessions from any two agent types are present; Known Gaps section restructured per-agent with a new Claude block
- Cost tab empty state updated to mention Copilot, Claude, and Codex
- Renamed "OpenAI Codex" → "Codex" throughout dashboard UI, Help tab, README, and configuration scripts
- README restructured: Getting Started moved before Features; Standalone Docker split into Running and Configuring subheaders; Cost Estimation section expanded to cover all three agents; Manual Configuration section expanded to mirror Help tab content; `chmod +x` and PowerShell execution policy instructions added for configuration scripts; Additional Features section added at the bottom

## [0.1.4] — 2026-05-27

### Added

- **Cost tab** — estimates Copilot session cost with three billing model toggles: token-based AI Credits (Jun 2026+, default), request-based with multipliers (pre-Jun 2026), and annual-plan request-based (post-Jun 2026 for annual plan holders)
- Per-session cost bar chart; zero-cost sessions shown as a colored tick on the x-axis
- Cross-session cost table with token breakdown, cost, and AI Credits columns; respects active session filter
- Estimates-only disclaimer with last-updated date and anchor-linked Known Gaps section
- `media/src/pricing.ts` — rate table for all Copilot models verified against GitHub pricing docs, including footnotes for included models (GPT-4.1, GPT-5 mini → $0 in token mode) and long-context surcharge notes
- `PRICING_SOURCES.md` — authoritative source URLs and maintainer notes for all three Copilot billing models

### Fixed

- README "Agent Telemetry Formats — Copilot" section incorrectly stated cache token data is unavailable; corrected to note cache read tokens are present via `gen_ai.usage.cache_read.input_tokens` and only cache write is absent

### Changed

- README: added Cost Estimation section, updated feature list, corrected dashboard tab count to 16

## [0.1.3] — 2026-05-24

### Changed

- README overhauled — restructured around a local/transparency theme; Getting Started split into VS Code Extension and Standalone (Docker) subsections with ephemeral and persistent Docker commands; Configuration reorganized with Manual Configuration first followed by Auto-configuration; Replaying Exported Spans promoted to its own top-level section; section headers simplified throughout
- Removed unused setting from VS Code extension settings contributions

## [0.1.2] — 2026-05-22

### Added

- **Export tab** — new dashboard tab (between Errors and Help) with Export Raw and Export Redacted buttons, 3-second confirmation state, and inline replay instructions
- **Export Redacted** — `AgentLens: Export OTEL Data (Redacted)` command; prompt text, tool inputs/results, and PII fields (`user.*`, `enduser.*`, `organization.*`) replaced with `[redacted]`; files named `export_redacted_*`
- **Replay from exported file** — `pnpm run demo -- --file <path>` replays any exported JSON (raw or redacted) directly into the dashboard; instant send by default, `--speed N` for paced replay; works with both plugin and standalone on port 4318
- **Sidebar latest session card** — model, source, turns, tool calls, errors, and cache hit rate for the most recent session
- **Sidebar expand/collapse** — ◄/► toggle to show or hide the AgentLens sidebar panel; dashboard opens automatically on first activation

### Changed

- Recommendations action buttons unified to "Copy for {Agent}" / "Copy to Clipboard" (removed "Ask Claude / Ask Copilot / Ask Codex" labels)
- Standalone export now downloads a ZIP archive; plugin export writes JSON files to workspace root

### Fixed

- Export `message` event listener was registered inside the tooltip `useEffect` without cleanup — moved to its own `useEffect` with proper removal on unmount

## [0.1.1] — 2026-05-22

### Fixed

- Port conflict detection now distinguishes between another AgentLens VS Code window (silent fallback with cross-window sync), the AgentLens standalone server (error with specific message), and an unrelated process (error with instruction to change `agentLens.otlpPort`)
- Plugin and standalone servers now expose fingerprint endpoints (`/agentlens/plugin` and `/agentlens/standalone`) so each can identify the other

## [0.1.0] — 2026-05-21

### Added

- Built-in OTLP/HTTP collector on `127.0.0.1:4318` — JSON-over-HTTP only (protobuf not required)
- Auto-configuration for GitHub Copilot, Claude Code, and Codex on activation
- 15-tab dashboard: Efficiency, Recommendations, Alerts, Automation, Summaries, Traces, Files, Agents, Tokens, Latency, Flow, Tools, Errors, Export, Help
- Loop and malfunction detection — Tool Call Deadlock, State Corruption Spiral, Hallucination Amplification Loop, Escalating Scope, Context Accumulation
- Conversation grouping — Copilot and Codex sessions linked by their conversation thread ID
- Per-session Conversation column in Efficiency tab
- Standalone web server mode (`pnpm run standalone`) and Docker image (`agentlens/agentlens`)
- Write Prompts File automation — writes triggered prompts to `agentlens-prompts-{agent}.md` in workspace or server directory
- Automation recency guard — only sessions active within the last 2 minutes trigger automations
- Per-agent threshold profiles for Alerts and Automation tabs
- Export tab — export raw or redacted span data as JSON directly from the dashboard; includes replay instructions
- Export OTEL Data command — writes raw span data as JSON files (Command Palette: `AgentLens: Export OTEL Data`)
- Export OTEL Data (Redacted) command — same export with prompt text, tool inputs/results, and PII fields replaced with `[redacted]` (Command Palette: `AgentLens: Export OTEL Data (Redacted)`)
- Collector error banner in sidebar when OTLP port is already in use

---
trdd-id: 75TTFD5U
title: relocate_stranded_file unlinks a source after a copy check only with no re-check
column: todo
status: tasked
created: 2026-10-23T00:56:00+0200
updated: 2026-12-17T19:27:37+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-10-23T00:56:00+0200
---

# relocate_stranded_file unlinks a source after a copy check only with no re-check

relocate_stranded_file (pass.rs:332-353) reads the source at pass.rs:334, copy-verifies the destination and unlinks the source at pass.rs:353 with no store rebuild and no re-check of the source bytes; when the destination already holds identical bytes (pass.rs:335-338) it unlinks with no re-check at all, so a re-emission in between loses the new bytes (docs_dev/20261023-verify-gate-and-flush-naming.md §1.3). Reachable only from the alstore CLI (alstore.rs:219), not from the server. Found during TRDD-2HRA270Y.

## Approval log

- 2026-10-23T00:56:00+0200 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- b1dcb17d or its neighbour (pass.rs re-check) leaves three open items, to decide before a release: the race between the re-check and remove_file is still open; three persistently refused files older than the healthy ones use the per-pass failure cap and stop newer relocations; .superseded-* files have no cleanup. Detail: reports_dev/fanout/75TTFD5U-fix-r5.md.
- Starvation by refused files is bounded for different-size destinations only. Open: same-size conflicts with different bytes are read and refused on every pass, the race before remove_file, and cleanup of .superseded-* files.
- Release blocker from the review of the race fix: the fix moves the source to a hidden .name.relocating-* claim file, and nothing finds or restores a claim left behind by a crash or a failed hard_link. Needs recovery of leftover claims with a test before a release.
- Second open item from the review of the race fix: when the source is proven changed and the hard_link that restores it fails, the outcome is classed Failed, so the copy created at the destination keeps its real name and a later file of that name is refused. On a filesystem without hard links the body stays under the hidden claim name. Needs a fix and a test with the leftover-claim recovery.
- Both open items above, leftover claim files and the failed restore after a proven change, are release blockers. The failed-restore defect is confirmed in committed code at pass.rs:575. The race-fix commits 479d1807 and 617e1c8a are not to be pushed until both are fixed and tested.
- Still open after the recovery sweep now being written: a claim whose name is taken by a file with different bytes is kept and logged, but the scanner skips claim names, so that body is never ingested. It needs a restore under a new name the scanner reads, with a test. Also, removing an empty claim can delete a body that a writer with a descriptor opened before the rename is still going to fill, so young empty claims should be kept.
- Decision: the claim-based race fix is reverted on main and kept on local branch keep/75TTFD5U-race. It kept growing and each review round found a new defect. The race itself stays open. It predates 2026-12-16, so it does not block a push; the re-check added by b1dcb17d only narrows it. Unfixed on the branch when parked: prune runs before the claim sweep, two leftover claims for one name can restore the older bytes, lock contention is reported as a pass failure. A new attempt should start from a design that never unlinks by path.
- Supersedes the earlier lines of today that forbid pushing 479d1807 and 617e1c8a and name the two claim-file gaps as release blockers. Those commits are reverted and the claim design is not on main, so main may be pushed. The unlink race itself still blocks a release.
- Design in progress: relocation does no copy and no unlink, only one atomic no-overwrite rename. An existing identical destination leaves the source untouched and is counted, not failed. A different one is refused. Consequences: no cross-filesystem moves, and a spool file whose identical copy exists is not reclaimed. The same race on the default ingest path is TRDD-TCM9V573 and also blocks a release.
- src/store/ingestPass.ts still has the old copy-based relocation. It is not a production path: its function is referenced by its tests, and other src files import only a constant and a type.
- Open before this card closes: an identical source left in place is unparked and can later be deleted by the default ingest path (TRDD-TCM9V573, main agent ordered leave-in-place); relocation across filesystems is refused; the real crate has not been compiled for Linux, so a green Linux CI run is required.
- Fix committed as 70c309da. Main agent re-ran both targets: lib pass:: 25 passed, tests/pass 21 passed, on macOS. Remaining before closure: green Linux CI, and TRDD-TCM9V573 for the identical-destination case. The never-ingested re-emission has its own card.

## Findings 2026-12-17

- Correction: relocation is not reachable only from the alstore CLI. agentlenspro setup calls it across volumes (src/cli/setup.ts:683), and 70c309da broke that by refusing EXDEV. A copy, verify, re-read, unlink path is being restored for cross-volume moves, which keeps the old check-then-unlink window on that path. Release blocker until that window is closed or accepted.
- 70c309da and ceb39aac are reverted, so relocation is the shipped copy, re-check, unlink code again and the race is open. Next attempt: one design for this card and TRDD-TCM9V573, covering both same-volume and cross-volume moves, written down before any worker starts.

## Design draft 2026-12-17 (joint with TCM9V573)

- Main agent decision (owner order 2026-12-17: decide by yourself, verify assumptions): one design for this card and TCM9V573, written before any worker starts. Draft only, no code verified.
- Rule: never unlink a path whose bytes were checked by path. Claim the source with one atomic rename of the same inode to a name in its own directory, then check and copy through the claim name. A re-emission creates a new file under the old name and is not touched.
- Same volume: one atomic no-overwrite rename, source to destination (renameat2 RENAME_NOREPLACE on Linux, renamex_np RENAME_EXCL on macOS). Identical destination: leave the source and count it. Different destination: refuse.
- Cross volume (EXDEV, used by setup.ts): claim the source, copy the claim to a temp file in the destination directory, fsync, no-overwrite rename into place, compare claim size and mtime before and after, then unlink the claim. A change means restore the claim by no-overwrite rename and report; never delete.
- UNVERIFIED assumption to measure first: spool writers emit whole files by create-then-rename and never append after closing. If any writer appends through a long-lived descriptor, a claimed inode can still grow after the check, and the claim must be kept for a grace period. Read the emitting code before any worker starts.
- Required before closure: recovery of leftover claim files with a test; green Linux CI (crate never compiled for Linux); read branch keep/75TTFD5U-race for the defects its review found (prune before claim sweep, two claims for one name, lock contention reported as a pass failure).
- Assumption check 2026-12-17, partly done: agentlens-spool/src/lib.rs writers append to current.ndjson under a lock and seal it by rename (seal_locked, lib.rs:200-208), checking the descriptor still names the path; a sealed ready file is not appended after the rename, by that header and code. Still not traced: which files relocate_stranded_file receives (sealed ready files, or current.ndjson), and whether any other writer appends to them. Read pass.rs callers before a worker starts.
- Callers read 2026-12-17: relocate_stranded_file (pass.rs:410) has one production caller, pass.rs:827, inside the pass loop, on BodyFile entries whose name is in stranded_names and only when opts.relocate_stranded_to is set; the other four references are tests (pass.rs:1687, 1722, 1763). So its inputs are body-store files, not the spool current.ndjson. The spool-writer check above therefore does not settle the assumption. Still to read: where all and stranded_names are built, and which code writes or re-emits those body files.
- Read 2026-12-17 (pass.rs:500-575, 846-860, 950-970): stranded_names is a caller-owned set persisted across passes (a state file in the alstore CLI, memory in the server), and every stranded name was first a skip name, that is a body already ingested whose file was parked instead of deleted. So the relocated files are body files already ingested into the store, not spool files; the spool-writer check above is not the relevant writer. Where names are inserted into stranded_names is still not found (not in the lines read). Correction to the callers note: pass.rs also has a wrapper at 411 and tests calling relocate_stranded_file_with, besides the tests at 1687, 1722 and 1763.
- Search 2026-12-17: tldr search --regex stranded_names over rust-core/crates (rust, -k 1000) shows no insert call on that name, only passes, retain, contains, remove and tests. Names are probably inserted through another binding or a state-file load; not found yet. Next: search for the variable the state file loader fills, and for the park branch near pass.rs:846.
- Finding 2026-12-17 from a regex search of agentlens-store/src: comments at pass.rs (TRDD-6SPXOV0P, and a module doc line saying a benign re-emit is RECLAIMED so nothing parks any more) state that a persisted stranded name is a LEGACY park and that nothing parks any more. That matches the lack of any insert site found for stranded_names. If true, stranded_names only holds names loaded from an old state file (load_pass_state), so relocate_stranded_file runs only on legacy parked body files, which narrows the race to those files. Read from comment text in search snippets, not yet traced in the full code: read the TRDD-6SPXOV0P comment block and load_pass_state before relying on it.

## Release decision 2.38.0 (2026-12-17)

- Evidence: diff of pass.rs v2.37.2..5303bd8e read in full for relocate_stranded_file. v2.37.2 read the source once, copied, verified the copy, then unlinked with no re-check. Current code re-reads the source just before the unlink and keeps it when its bytes changed, sets aside only a copy this call created (retire_created_destination), and keeps the copy when the source vanished. The code comment itself states the known residual window: a write after the re-read and before the unlink is still lost.
- Decision (main agent, owner order 2026-12-17 decide by yourself): 2.38.0 ships the narrower window, not a new one, so it does not worsen this race versus 2.37.2. The race is NOT closed: this card stays open. Not examined: the default ingest path race of TRDD-TCM9V573 against v2.37.2, so that card's release-blocker wording stays and its effect on 2.38.0 is unverified. The race is disclosed in the changelog.

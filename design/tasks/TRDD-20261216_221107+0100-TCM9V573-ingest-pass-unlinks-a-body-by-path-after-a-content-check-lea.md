---
trdd-id: TCM9V573
title: Ingest pass unlinks a body by path after a content check, leaving a check-then-delete race
column: design
status: tasked
created: 2026-12-16T22:11:07+0100
updated: 2026-12-17T19:30:14+0100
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
approval-datetime: 2026-12-16T22:11:07+0100
---

# Ingest pass unlinks a body by path after a content check, leaving a check-then-delete race

Seen 2026-12-16 while fixing TRDD-75TTFD5U. pass.rs:725 calls fs::remove_file(&b.p) after ContentGate::Unchanged, and pass.rs:770 is a second unlink of a body path (line numbers at commit after 0aaca7f8). A re-emission of the same name landing between the check and the unlink is deleted unread. This is the normal ingest path, so fixing relocation alone does not close the race. Done when both sites cannot delete bytes they did not verify, with a test that rewrites the file in the window.

## Approval log

- 2026-12-16T22:11:07+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- This is a release blocker on the same grounds as TRDD-75TTFD5U, and more so: relocation is opt-in, this path is the default.

## Design 2026-12-17

- Scope: this design closes TRDD-TCM9V573 and TRDD-75TTFD5U. One primitive replaces all three check-then-unlink sites (two in the ingest gate, one in relocation).
- Primitive retire(path, verified_hash), under the pass lock: 1. rename path to a claim name in the same directory that body_files does not list. 2. hash the claim. 3. equal to verified_hash: dispose of the claim (ingest unlinks it; relocation publishes it at the destination, copying first when the destination is on another volume). 4. different: give the file back with a no-replace rename to path, or, if path is taken, to a new name body_files does list.
- Recovery: at pass start, before prune and before listing, every leftover claim is given back by rule 4. It is never unlinked by recovery and never matched against another claim, which closes the two-claims-restore-older-bytes defect of branch keep/75TTFD5U-race.
- Destination: publish with a no-replace rename. After publishing, this code never removes or renames the destination path, because another process can have replaced it.
- Open assumption to measure before dev: how Claude Code writes a body file (temp plus rename, or in place). In place means a writer holding a descriptor can write after step 2, and the primitive then also needs a minimum-age gate on the claim.
- Required tests, each red before the fix: rewrite between verify and claim; rewrite between claim and dispose; path recreated while claimed; crash after step 1 then a new pass; cross-volume relocation as setup.ts:683 calls it; destination replaced after publish.
- Amendment from review: the claim name is unique and taken with a no-replace rename, so a leftover claim is never overwritten. Test it.
- Amendment from review: relocation with an existing destination. Identical bytes: give the claim back, report the name. Different bytes: give the claim back, refuse. One test each.
- Also unverified before dev, besides the write mode: how ingest keys a body by file name (decides the recovered name; test must assert the stored row count), no-replace rename support on the spool volume and on Linux, and other readers that look a body up by name while it is claimed.
- Write mode measured 2026-12-17: unknown (no new name in 180 s, sampler cycle 376 ms, directory mtime 2026-10-28). Decision: assume in-place writes. A file is claimed only when its mtime is older than a minimum age, and a claim is disposed of only when its mtime and hash are unchanged across that age. Add a test with a writer that holds the descriptor open.
- Amendment 2: the setup drain (maxAgeMs 0, source volume detached afterwards) is exempt from the minimum age. Test: a just-written body is drained by it.
- Amendment 3: recovery gives back only claims older than twice the minimum age. A younger claim survives a new pass and is disposed of by a later one; the pass lock is never held for the wait. Test: two passes.
- Residual: the minimum age narrows the in-place race and does not close it (a writer pausing longer than the age, or writing between the last hash and the unlink). So this design does not by itself close TRDD-75TTFD5U or this card; the first line saying it closes both is superseded.
- Constraint on the claim name (from the keying scout's review, to verify at dev): it must not end in .json, because list_body_evidence lists every name ending in .json while body_files is narrower.
- Blocking input from the keying scout (by its report, cache_turns_sql.rs:20-23 and 251-252, to verify at dev): responses and pairs are joined to calls on stems derived from the body file name. Giving claimed bytes back under a NEW name can therefore break pairing, so step 4's fallback to a new listed name is not acceptable as written and must be redesigned before dev. Readers that open a body by name exist outside pass.rs and their list is not exhaustive. Report: reports_dev/TCM9V573/20261217-keying.md
- Amendment 4, replaces the new-name fallback in step 4: no new listed name is ever created. The claim name encodes the original name. A claim whose bytes differ from verified_hash goes back with a no-replace rename if the original path is free; if the path is taken, the pass ingests the claim in place under its original name, verifies it, then disposes of it. Test: path recreated while claimed, assert both byte sets are stored and request/response pairing still joins.
- Amendment 5, recovery: claims for one name are processed oldest mtime first and before the listed file of that name, matching the pass's existing oldest-first order. A claim is disposed of only after its own (body_id, src_name) verifies. Test: two claims plus a newer file, one name; assert three body ids stored and the newest ingested last.
- Basis, from the keying report: the body table has no unique key on src_name and dedup and verify are keyed on (body_id, src_name), so different bytes under one name are separate rows. Unverified, test first: the joins at cache_turns_sql.rs:250-252 are on stems and may duplicate or mismatch when one stem has two rows.
- Open: the claim rename in step 1 is still a temporary rename, and several readers outside pass.rs open or list bodies by name (report Q3, not exhaustive). Each must tolerate a momentarily absent name. A claim name must not end in .json.

## Release decision 2.38.0 (2026-12-17)

- Evidence: the pass.rs diff v2.37.2..5303bd8e has hunks only in the relocation function, the relocation call block, two relocation counters, a skipped-relocation note and tests; none touches the ingest gate unlink sites this card names. agentlens-store/src/lib.rs also changed (33 lines) and was not read, and other crates that read or delete bodies were not diffed.
- Decision (main agent, owner order 2026-12-17 decide by yourself): the default-path race in pass.rs is unchanged since v2.37.2, so 2.38.0 does not add to it, by that diff. The card stays open and keeps its release-blocker wording; shipping 2.38.0 does not fix it, and the changelog says so.

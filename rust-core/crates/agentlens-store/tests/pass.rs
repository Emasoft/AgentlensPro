//! Ingest-pass pins (TRDD-DMWOBWFH P3c): the delete gate's ordering, the throttle, skip-name
//! reclaim, and the stranded park + relocate path.

use std::collections::HashSet;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

use agentlens_store::pass::{ingest_pass, prune_pass_names, PassOptions};

fn fixture(tag: &str) -> (PathBuf, PathBuf) {
    let root = std::env::temp_dir().join(format!("al-pass-{}-{}", std::process::id(), tag));
    let _ = fs::remove_dir_all(&root);
    let bodies = root.join("bodies");
    let store = root.join("store");
    fs::create_dir_all(&bodies).expect("mkdir");
    (bodies, store)
}

fn body(tag: &str) -> String {
    let big = "b".repeat(300);
    format!("{{\"model\":\"claude-opus-5\",\"messages\":[{{\"role\":\"user\",\"content\":\"{big}-{tag}\"}}],\"n\":1}}")
}

fn write_body(dir: &std::path::Path, name: &str, raw: &str, age_ms: i64) {
    let p = dir.join(name);
    fs::write(&p, raw).expect("write");
    let t = std::time::SystemTime::now() - std::time::Duration::from_millis(age_ms as u64);
    let f = fs::OpenOptions::new().write(true).open(&p).expect("open");
    f.set_times(fs::FileTimes::new().set_modified(t)).expect("times");
}

/// Ingest, verify, delete; a second pass is a no-op.
#[test]
fn pass_ingests_verifies_then_deletes_and_a_second_pass_is_a_noop() {
    let (bodies, store_dir) = fixture("basic");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    write_body(&bodies, "b.response.json", &body("b"), 50_000);

    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.ingested, 2);
    assert_eq!(r.deleted, 2, "verified bodies delete: {:?}", r.failed);
    assert!(r.failed.is_empty());
    assert!(!bodies.join("a.request.json").exists());

    let r2 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r2.ingested + r2.deleted, 0, "an empty dir is a no-op pass");
}

/// The byte budget stops the pass and the pass says so.
#[test]
fn throttle_stops_the_pass_and_reports_it() {
    let (bodies, store_dir) = fixture("throttle");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    write_body(&bodies, "b.request.json", &body("b"), 50_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    // Budget fits exactly one file (each ~360 bytes) — the second must throttle.
    let opts = PassOptions { bodies_dir: bodies.clone(), max_bytes_per_pass: 400, ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(r.throttled, "the byte budget must stop the pass");
    assert_eq!(r.ingested, 1);
    assert!(bodies.join("b.request.json").exists(), "the un-ingested file stays");
}

/// An unproven body is kept and named, never deleted.
#[test]
fn unverifiable_bodies_are_kept_and_named_never_deleted() {
    let (bodies, store_dir) = fixture("keep");
    // A file whose bytes CHANGE between ingest and the settle's re-read: simulate by ingesting
    // through a normal pass with delete_after, but corrupting the file after ingest via a
    // pre-seeded skip name (durable path) whose store row does not exist.
    write_body(&bodies, "ghost.request.json", &body("ghost"), 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    // Pre-seed skip: the pass goes straight to the gate, the store holds nothing → verify fails.
    let mut skip: HashSet<String> = ["ghost.request.json".to_owned()].into();
    let (mut stranded, mut fsynced) = (HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.deleted, 0, "an unproven body is NEVER deleted");
    assert!(bodies.join("ghost.request.json").exists());
    assert!(r.failed.iter().any(|m| m.contains("ghost.request.json")), "and it is NAMED: {:?}", r.failed);
    assert!(!skip.contains("ghost.request.json"), "a non-ts failure drops the skip name so re-ingest can repair");
}

/// A stranded file moves off the spool with its bytes and mtime kept.
#[test]
fn stranded_names_relocate_off_the_spool_with_mtime_preserved() {
    let (bodies, store_dir) = fixture("stranded");
    let raw = body("s");
    write_body(&bodies, "s.request.json", &raw, 120_000);
    let dest = store_dir.join("legacy");
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions {
        bodies_dir: bodies.clone(),
        relocate_stranded_to: Some(dest.clone()),
        ..Default::default()
    };
    let mut stranded: HashSet<String> = ["s.request.json".to_owned()].into();
    let (mut skip, mut fsynced) = (HashSet::new(), HashSet::new());
    let before = fs::metadata(bodies.join("s.request.json")).unwrap().modified().unwrap();
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.stranded_relocated, 1, "parked file moves to the durable dir: {:?}", r.failed);
    assert!(!bodies.join("s.request.json").exists(), "the spool copy is gone");
    let moved = dest.join("s.request.json");
    assert_eq!(fs::read_to_string(&moved).unwrap(), raw, "bytes survive the move exactly");
    let after = fs::metadata(&moved).unwrap().modified().unwrap();
    let d = after.duration_since(before).unwrap_or_else(|e| e.duration());
    assert!(d.as_millis() < 1500, "the mtime IS the capture record and must survive");
}

/// The row's stored capture ts for a src_name — queried the same way the verify gate does
/// (`all_of(store, "body")`, the durable+staging union), so the assertion checks the same value
/// the pass itself acts on.
fn row_ts_ms(store: &agentlens_store::Store, src_name: &str) -> i64 {
    let sql = format!(
        "SELECT CAST(epoch_ms(ts) AS BIGINT) FROM {} WHERE src_name = '{src_name}'",
        agentlens_store::all_of(store, "body")
    );
    store.con.query_row(&sql, [], |r| r.get::<_, i64>(0)).expect("row must exist")
}

/// A re-emitted file with only a ts mismatch is reclaimed, not parked, and the row is left alone.
#[test]
fn ts_only_mismatch_on_a_reemitted_file_reclaims_not_parks_and_leaves_the_row_alone() {
    // That must RECLAIM (delete + count), never park — parking here is the livelock the card
    // describes (re-ingest can never repair a stranded row, so the file sits forever).
    let (bodies, store_dir) = fixture("reemit");
    let raw = body("reemit");
    write_body(&bodies, "reemit.request.json", &raw, 60_000);

    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());

    // Pass 1: ingest, verify clean, delete. Establishes the row's true capture ts.
    let r1 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r1.ingested, 1);
    assert_eq!(r1.deleted, 1, "first pass: {:?}", r1.failed);
    let original_ts = row_ts_ms(&store, "reemit.request.json");

    // Re-emit: same name, same bytes, mtime +24h (well past TS_TOLERANCE_MS).
    let p = bodies.join("reemit.request.json");
    fs::write(&p, &raw).expect("re-emit write");
    let future = std::time::SystemTime::now() + std::time::Duration::from_secs(24 * 3600);
    let f = fs::OpenOptions::new().write(true).open(&p).expect("open");
    f.set_times(fs::FileTimes::new().set_modified(future)).expect("set future mtime");

    // Pass 2: the re-emit hits the fast (skip_names) path and the ts-only mismatch.
    let r2 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(!p.exists(), "the re-emitted file must be reclaimed, not left on the spool");
    assert!(stranded.is_empty(), "must never park a ts-only mismatch on a durable body");
    assert!(r2.stranded_ts.is_empty());
    assert_eq!(r2.reclaimed_reemitted, 1, "counted as a reclaim, not a failure: {:?}", r2.failed);
    assert_eq!(r2.deleted, 1);
    assert_eq!(row_ts_ms(&store, "reemit.request.json"), original_ts, "the row is the truer value — never overwritten by the impostor mtime");

    // Pass 3: nothing left on the spool — a true no-op.
    let r3 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r3.ingested + r3.deleted + r3.reclaimed_reemitted, 0, "an empty dir is a no-op pass");
}

/// A re-emission landing mid-pass is never deleted against the older store bytes.
#[test]
fn reemission_during_ingest_is_never_deleted_against_the_older_store_bytes() {
    // The corpus is LIVE: a re-emission (same name, NEW bytes) can land between the ingest and
    // the settle's delete. The pass must NEVER delete a file whose current bytes are not the
    // bytes the store ingested and proved it can reproduce.
    //
    // WHERE THE RE-EMISSION IS CAUGHT DEPENDS ON WHEN IT LANDS, and this test deliberately does
    // NOT pin WHICH guard catches it — that is an implementation detail, and a test that pinned
    // it would go stale when the catch point moves. The observer hook fires right after the body
    // is ingested, so a re-emission with different bytes is caught by whichever guard sees it
    // first; the delete gate's own window — the file changing between the verify and the unlink —
    // is not reachable through this hook and is pinned by the unit tests in src/pass.rs
    // (`the_content_gate_sees_a_reemission_that_preserves_the_size_and_the_mtime`).
    //
    // The invariant is what this test asserts, and it holds wherever the catch happens: the file
    // is NOT deleted, and the bytes on disk afterwards are the NEW ones.
    let (bodies, store_dir) = fixture("reemit-midpass");
    let raw = body("midpass");
    write_body(&bodies, "midpass.request.json", &raw, 60_000);

    // The re-emission: DIFFERENT bytes, the SAME length, the SAME mtime. The same-length and
    // same-mtime properties are the whole point — they are what a metadata guard cannot see.
    // `body(tag)` embeds the tag in a fixed-width padding field, so replacing the tag with an
    // equal-length one keeps the byte length identical.
    let replacement = body("midpasS");
    assert_eq!(replacement.len(), raw.len(), "the re-emission must preserve the LENGTH");
    assert_ne!(replacement, raw, "the re-emission must carry DIFFERENT bytes");

    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());

    let p = bodies.join("midpass.request.json");
    // The mtime the file carries NOW — the re-emission must restore it exactly.
    let original_mtime = fs::metadata(&p).expect("stat").modified().expect("mtime");
    let mut observed = {
        let p = p.clone();
        let replacement = replacement.clone();
        move |name: &str, _text: &str| {
            assert_eq!(name, "midpass.request.json");
            // The `cp -p` shape: different bytes, same length, preserved mtime.
            fs::write(&p, &replacement).expect("re-emit write");
            let f = fs::OpenOptions::new().write(true).open(&p).expect("open");
            f.set_times(fs::FileTimes::new().set_modified(original_mtime)).expect("restore mtime");
        }
    };
    let r = agentlens_store::pass::ingest_pass_observed(
        &mut store, &opts, &mut skip, &mut stranded, &mut fsynced, Some(&mut observed),
    );
    assert!(r.ingested == 1, "the original ingest happens: {:?}", r.failed);
    assert!(p.exists(), "a re-emitted file must NOT be deleted: {:?}", r.failed);
    assert_eq!(r.deleted, 0, "nothing was deleted: the gate aborted");
    assert!(
        r.failed.iter().any(|m| m.contains("midpass.request.json")),
        "the failure must name the file: {:?}",
        r.failed
    );
    assert_eq!(
        fs::read_to_string(&p).unwrap(),
        replacement,
        "the NEW bytes survive for the next pass — the older ones were never deleted"
    );
}

/// Unchanged bytes are still deleted, so the content guard does not wedge the drain.
#[test]
fn unchanged_bytes_are_still_deleted_so_the_content_guard_does_not_wedge_the_drain() {
    // The CONVERSE of the guard, and the pin that matters most: a guard that aborted EVERY
    // delete would also pass the re-emission test (the file would survive), while the drain
    // silently stopped reclaiming anything. The corpus must still shrink.
    let (bodies, store_dir) = fixture("unchanged-deletes");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    write_body(&bodies, "b.response.json", &body("b"), 50_000);

    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());

    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.ingested, 2, "both bodies are ingested: {:?}", r.failed);
    assert_eq!(r.deleted, 2, "UNCHANGED bytes are still deleted: {:?}", r.failed);
    assert!(r.failed.is_empty(), "no abort when nothing changed: {:?}", r.failed);
    assert!(!bodies.join("a.request.json").exists());
    assert!(!bodies.join("b.response.json").exists());
}
/// A legacy stranded name drains through the gate until the parked set reaches zero.
#[test]
fn legacy_stranded_name_drains_through_the_gate_and_the_parked_set_reaches_zero() {
    // TRDD-6SPXOV0P box 3: a name parked BEFORE the reclaim fix (persisted in `.pass-state.json`,
    // always also a skip name — 307/307 overlapped on the machine that surfaced this) must not
    // stay parked forever once the reason it was parked for is benign. No repair verb, no
    // server restart: the next ordinary pass drains it.
    let (bodies, store_dir) = fixture("legacy-stranded");
    let raw = body("legacy");
    write_body(&bodies, "legacy.request.json", &raw, 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());

    // Pass 1 establishes the durable row (and the skip name), exactly as the old parks did.
    let r1 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r1.deleted, 1, "first pass: {:?}", r1.failed);
    let original_ts = row_ts_ms(&store, "legacy.request.json");

    // The pre-fix world: the file was re-emitted at a fresh mtime and the old pass PARKED it.
    let p = bodies.join("legacy.request.json");
    fs::write(&p, &raw).expect("re-emit write");
    let future = std::time::SystemTime::now() + std::time::Duration::from_secs(24 * 3600);
    fs::OpenOptions::new().write(true).open(&p).expect("open")
        .set_times(fs::FileTimes::new().set_modified(future)).expect("set future mtime");
    stranded.insert("legacy.request.json".to_owned());
    assert!(skip.contains("legacy.request.json"), "a parked name is always a skip name too");

    // Pass 2: the park is forgotten, the gate reclaims, the row keeps its true capture time.
    let r2 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(!p.exists(), "the legacy-parked file must be reclaimed: {:?}", r2.failed);
    assert!(stranded.is_empty(), "the parked set must reach 0 — this is the whole card");
    assert_eq!(r2.reclaimed_reemitted, 1, "reclaimed as a re-emit, not failed: {:?}", r2.failed);
    assert_eq!(r2.stranded_relocated, 0, "no relocate target ⇒ the gate, not a move");
    assert_eq!(row_ts_ms(&store, "legacy.request.json"), original_ts);

    // And the drained state is what a pass persists: nothing to re-park on the next run.
    let r3 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r3.ingested + r3.deleted + r3.reclaimed_reemitted, 0);
    assert!(stranded.is_empty());
}

/// The pass lock is exclusive and is released when its holder dies.
#[test]
fn pass_lock_is_exclusive_and_dies_with_its_holder() {
    // One pass per store, machine-wide: a second acquire on the SAME store must refuse while the
    // first is held (BSD flock is per-open-file, so two opens conflict even in one process), and
    // releasing the first (what the kernel does on ANY process death, SIGKILL included) must let
    // the next acquire through — no stale-lock state exists to repair.
    let dir = std::env::temp_dir().join(format!("al-passlock-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let held = agentlens_store::pass::acquire_pass_lock(&dir).expect("first acquire owns the store");
    let refused = agentlens_store::pass::acquire_pass_lock(&dir);
    assert!(refused.is_err(), "a concurrent pass must be refused while the lock is held");
    drop(held);
    agentlens_store::pass::acquire_pass_lock(&dir).expect("released lock is immediately reusable");
}

/// Staging settles at the group boundary before the pass budget accumulates.
#[test]
fn staging_settles_at_the_group_boundary_before_the_pass_budget_accumulates() {
    // TRDD-2JOIAH2G R2: the pass transient is bounded, not just the pass total. The batch settles
    // (flush → verify → delete) as soon as its source bytes reach SETTLE_GROUP_BYTES, so a
    // backlog of large bodies can never stage ~max_bytes_per_pass (≈1GB in RAM) before the
    // first flush. DISCRIMINATOR: every flush_detailed writes ONE new part file per table, so a
    // 144MB fixture (2 groups at the 128MB ceiling) must leave 2 part files in the bodies store
    // dir — the old file-count-only cut (batch_size 200 > 96 files) accumulates everything and
    // flushes once at pass end, leaving exactly 1. Each body is ~1.5MB, far under the unchanged
    // 512MB pass budget, so the throttle never fires.
    let (bodies, store_dir) = fixture("group-bound");
    let big = "b".repeat(1_500_000);
    let names: Vec<String> = (0..96).map(|i| format!("g{i:02}.request.json")).collect();
    for (i, n) in names.iter().enumerate() {
        write_body(&bodies, n, &format!("{{\"model\":\"claude-opus-5\",\"messages\":[{{\"role\":\"user\",\"content\":\"{big}-{i}\"}}]}}"), 60_000);
    }
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.ingested, 96);
    assert_eq!(r.deleted, 96, "every verified body deletes: {:?}", r.failed.first());
    assert!(r.failed.is_empty());
    assert!(r.bytes_in >= agentlens_store::pass::SETTLE_GROUP_BYTES, "the fixture must cross the group boundary");
    assert!(!r.throttled, "well under the pass budget: the group boundary is the cut, not the throttle");
    let parts = fs::read_dir(store_dir.join(agentlens_store::BODIES_DIR)).unwrap().count();
    assert!(parts >= 2, "two groups ⇒ two flushes ⇒ two part files (one = accumulate-then-flush-once); got {parts}");
    assert!(names.iter().all(|n| !bodies.join(n).exists()));
}

/// A deleted body leaves no skip name after the next prune.
#[test]
fn a_deleted_body_leaves_no_skip_name_after_the_next_prune() {
    // TRDD-2HRA270Y: the pass does not drop a name when it deletes the file. The once-per-tick prune drops
    // it on the next listing, because the file is no longer on the spool.
    let (bodies, store_dir) = fixture("skip-prune-delete");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    write_body(&bodies, "b.response.json", &body("b"), 50_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.deleted, 2, "both bodies verify and delete: {:?}", r.failed);
    let line = prune_pass_names(std::slice::from_ref(&bodies), &mut skip, &mut stranded);
    assert_eq!(line, None, "a clean listing reports nothing");
    assert!(skip.is_empty(), "the names of the deleted files are dead and the prune drops them: {skip:?}");
}

/// Skip and stranded names for files no longer on the spool are pruned by prune_pass_names.
#[test]
fn skip_and_stranded_names_for_files_no_longer_on_the_spool_are_pruned() {
    // TRDD-2HRA270Y: an empty but complete spool proves both persisted names dead.
    let (bodies, _store_dir) = fixture("skip-prune-absent");
    let mut skip: HashSet<String> = ["gone.request.json".to_owned()].into();
    let mut stranded: HashSet<String> = ["gone.response.json".to_owned()].into();
    let line = prune_pass_names(std::slice::from_ref(&bodies), &mut skip, &mut stranded);
    assert_eq!(line, None, "an empty spool is a complete listing");
    assert!(skip.is_empty(), "no file on disk, so the skip name is dead: {skip:?}");
    assert!(stranded.is_empty(), "no file on disk, so the stranded name is dead: {stranded:?}");
}

/// A skip name for a file still on the spool is kept until that file is deleted.
#[test]
fn a_skip_name_for_a_file_still_on_the_spool_is_kept_until_that_file_is_deleted() {
    // TRDD-2HRA270Y: the prune keeps a name whose file is on the spool, and drops it once the file is gone.
    let (bodies, _store_dir) = fixture("skip-prune-live");
    write_body(&bodies, "live.request.json", &body("live"), 60_000);
    let dirs = std::slice::from_ref(&bodies);
    let mut skip: HashSet<String> = ["live.request.json".to_owned()].into();
    let mut stranded = HashSet::new();
    assert_eq!(prune_pass_names(dirs, &mut skip, &mut stranded), None);
    assert!(skip.contains("live.request.json"), "a file still on the spool keeps its skip name");

    fs::remove_file(bodies.join("live.request.json")).expect("remove");
    assert_eq!(prune_pass_names(dirs, &mut skip, &mut stranded), None);
    assert!(skip.is_empty(), "once the file is gone the prune drops its name: {skip:?}");
}

/// Restores a directory mode when dropped, so a failing assertion cannot leave a test directory
/// unreadable for the next run.
struct RestoreMode(PathBuf, u32);

impl Drop for RestoreMode {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.0, fs::Permissions::from_mode(self.1));
    }
}

/// An unreadable bodies dir fails the pass; the prune is skipped and nothing is pruned.
#[test]
fn an_unreadable_bodies_dir_fails_the_pass_and_the_prune_keeps_both_name_sets() {
    // read_dir itself fails. The pass reports it and the prune refuses to run: an empty listing would make
    // every persisted name look dead. Needs a non-root user, because root ignores the mode bits.
    let (bodies, store_dir) = fixture("unreadable-dir");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let mut skip: HashSet<String> = ["a.request.json".to_owned(), "gone.request.json".to_owned()].into();
    let mut stranded: HashSet<String> = ["gone.response.json".to_owned()].into();
    let mut fsynced = HashSet::new();
    let _restore = RestoreMode(bodies.clone(), 0o755);
    fs::set_permissions(&bodies, fs::Permissions::from_mode(0o000)).expect("chmod 000");
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(r.failed.iter().any(|m| m.contains("bodies dir unreadable")), "the pass reports it: {:?}", r.failed);
    assert_eq!(r.ingested, 0, "nothing is read from an unreadable dir");
    let line = prune_pass_names(std::slice::from_ref(&bodies), &mut skip, &mut stranded);
    assert!(line.as_deref().is_some_and(|l| l.contains("prune skipped")), "the prune is skipped: {line:?}");
    assert!(skip.contains("a.request.json") && skip.contains("gone.request.json"), "no skip name is pruned: {skip:?}");
    assert!(stranded.contains("gone.response.json"), "no stranded name is pruned: {stranded:?}");
}

/// An entry that cannot be statted (ELOOP) counts as present: the prune runs, keeps its name, drops dead names.
#[test]
fn an_unstatable_entry_is_present_so_the_prune_runs_and_drops_only_dead_names() {
    // TRDD-2HRA270Y: a self-referential symlink fails stat with ELOOP, not NotFound. Its name EXISTS, so it
    // stays present: the prune still runs, keeps the name, and drops only the name with no entry at all.
    let (bodies, store_dir) = fixture("unstatable-entry");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    let loop_link = bodies.join("loop.request.json");
    std::os::unix::fs::symlink(&loop_link, &loop_link).expect("self-referential symlink");
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let mut skip: HashSet<String> = ["loop.request.json".to_owned(), "gone.request.json".to_owned()].into();
    let mut stranded: HashSet<String> = ["loop.request.json".to_owned()].into();
    let mut fsynced = HashSet::new();
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.ingested, 1, "the readable file still ingests: {:?}", r.failed);
    assert!(!r.failed.iter().any(|m| m.contains("loop.request.json")), "ingestion stays quiet about it: {:?}", r.failed);
    let line = prune_pass_names(std::slice::from_ref(&bodies), &mut skip, &mut stranded);
    assert!(
        line.as_deref().is_some_and(|l| l.contains("prune ran") && l.contains("loop.request.json")),
        "one summary line names it and says the prune ran: {line:?}"
    );
    assert!(skip.contains("loop.request.json"), "a present but unstatable name keeps its skip name: {skip:?}");
    assert!(!skip.contains("gone.request.json"), "a dead name is dropped: {skip:?}");
    assert!(stranded.contains("loop.request.json"), "a present but unstatable stranded name is kept: {stranded:?}");
}


/// Two dirs: a name live in either is kept; a name absent from both is dropped.
#[test]
fn prune_across_two_dirs_keeps_a_name_live_in_either_and_drops_one_absent_from_both() {
    // TRDD-2HRA270Y: the name sets are shared by every bodies dir of a tick, so one prune over ALL the dirs
    // keeps a name that is live in ANY of them and drops only a name that is absent from all of them.
    let (dir_a, store_dir) = fixture("prune-two-a");
    let dir_b = store_dir.parent().expect("fixture root").join("bodies-b");
    fs::create_dir_all(&dir_b).expect("mkdir");
    write_body(&dir_a, "a.request.json", &body("a"), 60_000);
    write_body(&dir_b, "b.response.json", &body("b"), 60_000);
    let mut skip: HashSet<String> =
        ["a.request.json", "b.response.json", "gone.request.json"].into_iter().map(str::to_owned).collect();
    let mut stranded: HashSet<String> = ["b.response.json".to_owned()].into();
    let line = prune_pass_names(&[dir_a.clone(), dir_b.clone()], &mut skip, &mut stranded);
    assert_eq!(line, None, "both listings are clean");
    assert!(skip.contains("a.request.json") && skip.contains("b.response.json"), "a name live in either dir is kept: {skip:?}");
    assert!(!skip.contains("gone.request.json"), "a name absent from both dirs is dropped: {skip:?}");
    assert!(stranded.contains("b.response.json"), "a stranded name live in the second dir is kept: {stranded:?}");
}

/// A missing bodies dir is an incomplete listing: the prune is skipped and nothing is pruned.
#[test]
fn a_missing_bodies_dir_is_an_incomplete_listing_and_prunes_nothing() {
    // TRDD-2HRA270Y: no dir the caller passes is optional at prune time (the scope builder hands over only the
    // dirs it found). A dir that cannot be read, NotFound included, makes the listing incomplete: nothing is pruned.
    let (bodies, store_dir) = fixture("missing-dir");
    let missing = store_dir.parent().expect("fixture root").join("never-created");
    let mut skip: HashSet<String> = ["gone.request.json".to_owned()].into();
    let mut stranded: HashSet<String> = ["gone.response.json".to_owned()].into();
    let line = prune_pass_names(&[bodies, missing], &mut skip, &mut stranded);
    assert!(line.as_deref().is_some_and(|l| l.contains("prune skipped")), "the prune is skipped: {line:?}");
    assert!(skip.contains("gone.request.json"), "no skip name is pruned: {skip:?}");
    assert!(stranded.contains("gone.response.json"), "no stranded name is pruned: {stranded:?}");
}

/// A re-emitted body whose name was already dropped is reclaimed in the pass that sees it.
#[test]
fn a_reemitted_body_whose_name_was_dropped_is_reclaimed_in_the_pass_that_sees_it() {
    // TRDD-2HRA270Y: the prune drops the name of a deleted file, so the re-emission arrives as a fresh body.
    // Its ts-only mismatch must still reclaim it in that same pass, with no failed entry.
    let (bodies, store_dir) = fixture("reemit-dropped-name");
    let raw = body("dropped");
    write_body(&bodies, "dropped.request.json", &raw, 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r1 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r1.deleted, 1, "first pass: {:?}", r1.failed);
    assert_eq!(prune_pass_names(std::slice::from_ref(&bodies), &mut skip, &mut stranded), None);
    assert!(!skip.contains("dropped.request.json"), "the prune dropped the name of the deleted file");

    let p = bodies.join("dropped.request.json");
    fs::write(&p, &raw).expect("re-emit write");
    let future = std::time::SystemTime::now() + std::time::Duration::from_secs(24 * 3600);
    fs::OpenOptions::new()
        .write(true)
        .open(&p)
        .expect("open")
        .set_times(fs::FileTimes::new().set_modified(future))
        .expect("future mtime");

    let r2 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(!p.exists(), "reclaimed in the pass that sees it: {:?}", r2.failed);
    assert!(r2.failed.is_empty(), "a benign re-emission is not a failure: {:?}", r2.failed);
    assert_eq!(r2.reclaimed_reemitted, 1, "counted as a reclaim: {:?}", r2.failed);
    assert_eq!(r2.deleted, 1);
}

/// TRDD-75TTFD5U: past the refusal cap, a different-size destination is skipped unread, so refusals of different-size conflicts are bounded per pass.
/// More refused files than the bound must not stop a healthy stranded file behind them from relocating.
#[test]
fn different_size_refusals_are_bounded_per_pass_and_do_not_starve_a_healthy_stranded_file() {
    let (bodies, store_dir) = fixture("refusal-bound");
    let dest = store_dir.join("legacy");
    fs::create_dir_all(&dest).expect("mkdir");
    let mut stranded: HashSet<String> = HashSet::new();
    // Five refused files, oldest first (the pass sorts oldest first). Each destination holds other bytes.
    for (i, &age_ms) in [300_000i64, 290_000, 280_000, 270_000, 260_000].iter().enumerate() {
        let name = format!("refused{i}.request.json");
        write_body(&bodies, &name, &body(&format!("refused{i}")), age_ms);
        fs::write(dest.join(&name), "other bytes held at the destination").expect("write destination");
        stranded.insert(name);
    }
    // One healthy stranded file, the newest, with no destination yet.
    let healthy_raw = body("healthy");
    write_body(&bodies, "healthy.request.json", &healthy_raw, 60_000);
    stranded.insert("healthy.request.json".to_owned());
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions {
        bodies_dir: bodies.clone(),
        relocate_stranded_to: Some(dest.clone()),
        ..Default::default()
    };
    let (mut skip, mut fsynced) = (HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    // The bound is 3 refusals per pass: refused0..2 are attempted, refused3 and refused4 are not read.
    let refused = r.failed.iter().filter(|m| m.contains("destination exists with different bytes")).count();
    assert_eq!(refused, 3, "different-size refusals are bounded per pass: {:?}", r.failed);
    assert!(r.failed.iter().any(|m| m.contains("2 stranded relocate(s) skipped this pass")), "the skipped files are reported once: {:?}", r.failed);
    assert_eq!(r.stranded_relocated, 1, "the healthy file relocates past the refusals: {:?}", r.failed);
    assert!(!bodies.join("healthy.request.json").exists(), "the healthy file left the spool");
    assert_eq!(fs::read_to_string(dest.join("healthy.request.json")).unwrap(), healthy_raw);
    for i in 0..5 {
        let name = format!("refused{i}.request.json");
        assert!(bodies.join(&name).exists(), "{name} is kept on the spool");
        assert_eq!(fs::read_to_string(dest.join(&name)).unwrap(), "other bytes held at the destination");
    }
}

/// TRDD-75TTFD5U: past the refusal cap, a destination of the same size is still tried, so an identical copy
/// left by an interrupted relocate is reclaimed when its attempt runs, even while different-size conflicts sort ahead of it.
#[test]
fn an_identical_copy_past_the_refusal_limit_is_still_reclaimed() {
    let (bodies, store_dir) = fixture("identical-past-cap");
    let dest = store_dir.join("legacy");
    fs::create_dir_all(&dest).expect("mkdir");
    let mut stranded: HashSet<String> = HashSet::new();
    // Four conflicts, oldest first. The first three are read and refused, which reaches the cap. The fourth
    // is past the cap with a destination of a different size, so it is skipped unread.
    for (i, &age_ms) in [300_000i64, 290_000, 280_000, 250_000].iter().enumerate() {
        let name = format!("conflict{i}.request.json");
        write_body(&bodies, &name, &body(&format!("conflict{i}")), age_ms);
        fs::write(dest.join(&name), "other bytes held at the destination").expect("write destination");
        stranded.insert(name);
    }
    // An identical copy, newer than the conflicts: its destination holds exactly its bytes.
    let identical_raw = body("identical");
    write_body(&bodies, "identical.request.json", &identical_raw, 200_000);
    fs::write(dest.join("identical.request.json"), &identical_raw).expect("write identical copy");
    stranded.insert("identical.request.json".to_owned());
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions {
        bodies_dir: bodies.clone(),
        relocate_stranded_to: Some(dest.clone()),
        ..Default::default()
    };
    let (mut skip, mut fsynced) = (HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.stranded_relocated, 1, "the identical copy past the cap is reclaimed: {:?}", r.failed);
    assert!(!bodies.join("identical.request.json").exists(), "the identical copy left the spool");
    assert_eq!(fs::read_to_string(dest.join("identical.request.json")).unwrap(), identical_raw);
    assert!(bodies.join("conflict3.request.json").exists(), "the skipped conflict is kept on the spool");
    assert!(
        r.failed.iter().any(|m| m.starts_with("1 stranded relocate")),
        "the skipped conflict is reported in one summary entry: {:?}",
        r.failed
    );
}

/// TRDD-75TTFD5U: past the refusal cap, a same-size destination with different bytes is not skipped, so it is
/// still read and refused. Pins the open residual described in pass.rs.
#[test]
fn a_same_size_conflict_past_the_refusal_limit_is_still_read_and_refused() {
    let (bodies, store_dir) = fixture("same-size-past-cap");
    let dest = store_dir.join("legacy");
    fs::create_dir_all(&dest).expect("mkdir");
    let mut stranded: HashSet<String> = HashSet::new();
    // Three different-size conflicts, oldest first, reach the refusal cap.
    for (i, &age_ms) in [300_000i64, 290_000, 280_000].iter().enumerate() {
        let name = format!("conflict{i}.request.json");
        write_body(&bodies, &name, &body(&format!("conflict{i}")), age_ms);
        fs::write(dest.join(&name), "other bytes held at the destination").expect("write destination");
        stranded.insert(name);
    }
    // A same-size conflict: its destination has the same length as its source and different bytes.
    let raw = body("aaaaaaaa");
    write_body(&bodies, "same-size.request.json", &raw, 250_000);
    fs::write(dest.join("same-size.request.json"), body("bbbbbbbb")).expect("write same-size destination");
    stranded.insert("same-size.request.json".to_owned());
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions {
        bodies_dir: bodies.clone(),
        relocate_stranded_to: Some(dest.clone()),
        ..Default::default()
    };
    let (mut skip, mut fsynced) = (HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.stranded_relocated, 0, "no conflict relocates: {:?}", r.failed);
    let refused = r.failed.iter().filter(|m| m.contains("destination exists with different bytes")).count();
    assert_eq!(refused, 4, "the same-size conflict is read and refused past the cap: {:?}", r.failed);
    assert!(bodies.join("same-size.request.json").exists(), "the same-size source is kept on the spool");
    assert_eq!(fs::read_to_string(dest.join("same-size.request.json")).unwrap(), body("bbbbbbbb"));
}

/// A claim left by a crash whose name is missing is restored by the pass and ingested like any body.
#[test]
fn leftover_claim_with_a_missing_name_is_restored_and_ingested_by_the_pass() {
    let (bodies, store_dir) = fixture("leftover-claim");
    // The crashed pass had moved this body to its claim name; the body name itself is not on the spool.
    write_body(&bodies, ".a.request.json.relocating-1-0", &body("a"), 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(r.failed.is_empty(), "{:?}", r.failed);
    assert_eq!(r.ingested, 1, "the restored name is listed and ingested in the same pass");
    assert_eq!(r.deleted, 1, "the verified body is deleted");
    assert!(!bodies.join(".a.request.json.relocating-1-0").exists(), "the claim is gone");
    assert!(!bodies.join("a.request.json").exists(), "the restored body is deleted once verified");
}

/// A bodies dir that another pass owns is skipped: the pass ingests nothing and the body stays on the spool.
#[test]
fn a_pass_skips_a_bodies_dir_that_another_pass_owns() {
    let (bodies, store_dir) = fixture("spool-busy");
    write_body(&bodies, "a.request.json", &body("a"), 60_000);
    let _owner = agentlens_store::pass::acquire_spool_lock(&bodies).expect("the first owner takes the spool lock");
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r.ingested + r.deleted, 0, "a second owner ingests nothing: {:?}", r.failed);
    assert!(r.failed.iter().any(|f| f.contains("owned by another pass")), "{:?}", r.failed);
    assert!(bodies.join("a.request.json").exists(), "the body stays on the spool");
}

/// A claim whose name later holds a newer body is set aside by the sweep, so after the newer body drains, a later
/// pass cannot restore the older bytes under that name.
#[test]
fn a_superseded_claim_never_returns_under_the_newer_name() {
    let (bodies, store_dir) = fixture("superseded-claim");
    write_body(&bodies, ".a.request.json.relocating-1-0", &body("old"), 60_000);
    write_body(&bodies, "a.request.json", &body("new"), 60_000);
    let mut store = agentlens_store::open_store(&store_dir, "1GB", 4).expect("open");
    let opts = PassOptions { bodies_dir: bodies.clone(), ..Default::default() };
    let (mut skip, mut stranded, mut fsynced) = (HashSet::new(), HashSet::new(), HashSet::new());
    let r1 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert!(r1.failed.is_empty(), "{:?}", r1.failed);
    assert_eq!(r1.deleted, 1, "the newer body drains in the first pass");
    let r2 = ingest_pass(&mut store, &opts, &mut skip, &mut stranded, &mut fsynced);
    assert_eq!(r2.ingested + r2.deleted, 0, "the older bytes are not ingested again: {:?}", r2.failed);
    assert!(!bodies.join("a.request.json").exists(), "no body is restored under the name");
    let set_aside: Vec<PathBuf> = fs::read_dir(&bodies)
        .expect("read")
        .map(|e| e.expect("entry").path())
        .filter(|p| p.file_name().unwrap().to_string_lossy().starts_with("a.request.json.superseded-"))
        .collect();
    assert_eq!(set_aside.len(), 1, "the older bytes are set aside exactly once");
    assert_eq!(fs::read_to_string(&set_aside[0]).expect("read"), body("old"));
}

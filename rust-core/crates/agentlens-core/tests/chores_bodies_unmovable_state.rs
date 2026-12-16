//! TRDD-IAUBGHZQ: an unreadable `.pass-state.json` that cannot be renamed aside makes `bodies_pass` skip the tick,
//! and the skip is counted where `server_stats` reads it (`stateLoadFails` and `lastStateLoadFailAt`).
//!
//! Deterministic, with no clock and no timing window: every path the pass creates or opens before it reads the state
//! already exists, then the store dir is made read-only (0o555). The rename of the state file aside needs write
//! permission on that dir, so it fails with EACCES and the pass counts the skip. Under root the permission is not
//! enforced, the rename succeeds, and this test fails.
//!
//! The state is read only on a tick that has staged bodies, so the setup stages one aged body.
//!
//! This file holds exactly ONE `#[test]`: the skip counters are process-level statics in `chores.rs`, shared by
//! every test in a binary.

#![cfg(unix)]

use std::os::unix::fs::PermissionsExt;
use std::sync::{Arc, Mutex};

use agentlens_core::{chores::{bodies_pass, state_load_failures}, CoreState};

fn body(tag: &str) -> String {
    let big = "b".repeat(300);
    format!("{{\"model\":\"claude-opus-5\",\"messages\":[{{\"role\":\"user\",\"content\":\"{big}-{tag}\"}}],\"n\":1}}")
}

fn write_aged(p: &std::path::Path, raw: &str, age_secs: u64) {
    std::fs::write(p, raw).unwrap();
    let t = std::time::SystemTime::now() - std::time::Duration::from_secs(age_secs);
    std::fs::OpenOptions::new().write(true).open(p).unwrap().set_times(std::fs::FileTimes::new().set_modified(t)).unwrap();
}

/// Restores the store dir mode and removes the temp tree, also when an assertion panics.
struct Cleanup {
    tmp: std::path::PathBuf,
    store_dir: std::path::PathBuf,
}

impl Drop for Cleanup {
    fn drop(&mut self) {
        let _ = std::fs::set_permissions(&self.store_dir, std::fs::Permissions::from_mode(0o755));
        let _ = std::fs::remove_dir_all(&self.tmp);
    }
}

#[test]
fn bodies_pass_skips_and_counts_an_unmovable_state() {
    let tmp = std::env::temp_dir().join(format!("al-bodies-unmovable-state-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let data_dir = tmp.join("data");
    let bodies_dir = data_dir.join("otel-bodies");
    let store_dir = data_dir.join("store");
    std::fs::create_dir_all(&bodies_dir).unwrap();
    // The lock file, the spill dir and the four subdirs open_store makes all exist before the dir turns read-only.
    for sub in ["blobs", "bodies", "parts", "api_calls", "tmp"] {
        std::fs::create_dir_all(store_dir.join(sub)).unwrap();
    }
    std::fs::write(store_dir.join(".pass.lock"), b"").unwrap();
    let _cleanup = Cleanup { tmp: tmp.clone(), store_dir: store_dir.clone() };

    let state_file = store_dir.join(agentlens_store::pass::PASS_STATE_FILE);
    let corrupt: &[u8] = b"{not json";
    std::fs::write(&state_file, corrupt).unwrap();
    write_aged(&bodies_dir.join("aaaaaaaa-3333-3333-3333-333333333333.request.json"), &body("unmovable-state"), 15);

    let state = Arc::new(Mutex::new(CoreState::open(&data_dir)));
    let (fails_before, _) = state_load_failures();
    assert_eq!(fails_before, 0, "precondition: no skip counted yet");
    // Write permission on the store dir is what the rename aside needs, so removing it makes the rename fail.
    std::fs::set_permissions(&store_dir, std::fs::Permissions::from_mode(0o555)).unwrap();
    bodies_pass(&state, agentlens_core::now_ms() as f64);

    assert_eq!(std::fs::read(&state_file).unwrap(), corrupt, "the unmovable state file must stay in place, unchanged");
    let (fails, last_at) = state_load_failures();
    assert!(fails > fails_before, "stateLoadFails must rise, found {fails}");
    assert!(last_at > 0, "lastStateLoadFailAt must be set, found {last_at}");
    {
        let guard = state.lock().unwrap();
        let stats = agentlens_core::server_stats::server_stats(&guard, agentlens_core::now_ms());
        assert_eq!(stats["bodies"]["stateLoadFails"], 1, "server_stats must count the skipped tick");
        assert_eq!(stats["bodies"]["lastStateLoadFailAt"], last_at, "server_stats must report the skip time");
    }
    // A second skipped tick: without it a flag stuck at 1 would pass for a consecutive count.
    bodies_pass(&state, agentlens_core::now_ms() as f64);
    let (_, last_at) = state_load_failures();
    {
        let guard = state.lock().unwrap();
        let stats = agentlens_core::server_stats::server_stats(&guard, agentlens_core::now_ms());
        assert_eq!(stats["bodies"]["stateLoadFails"], 2, "the count must rise on every consecutive skipped tick");
    }
    std::fs::set_permissions(&store_dir, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::fs::remove_file(&state_file).unwrap();
    bodies_pass(&state, agentlens_core::now_ms() as f64);
    assert_eq!(state_load_failures().0, 0, "a readable tick must clear the skip count");
    {
        let guard = state.lock().unwrap();
        let stats = agentlens_core::server_stats::server_stats(&guard, agentlens_core::now_ms());
        assert_eq!(stats["bodies"]["stateLoadFails"], 0, "server_stats must show the cleared count");
        assert_eq!(stats["bodies"]["lastStateLoadFailAt"], last_at, "a readable tick keeps the last failure time");
    }
}

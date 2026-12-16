//! TRDD-TQKK17XZ: causing-tool-call rows with equal timestamps come back ordered by transcript
//! file path. Rust twin of the equal-timestamps test in src/test/causingToolCall.test.ts.

use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use agentlens_core::burn::causing_tool_call::{causing_tool_calls, CausingCallsOptions};

/// 2026-07-23T11:59:00.000Z as ISO text and as epoch milliseconds.
const TS_ISO: &str = "2026-07-23T11:59:00.000Z";
const TS_MS: f64 = 1_784_807_940_000.0;

/// Removes the temp dir when the test ends, pass or fail.
struct TempDirGuard(PathBuf);

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn assistant_line(subagent_type: &str) -> String {
    serde_json::json!({
        "type": "assistant",
        "timestamp": TS_ISO,
        "message": {"content": [{"type": "tool_use", "name": "Agent", "input": {"subagent_type": subagent_type}}]}
    })
    .to_string()
}

#[test]
fn equal_timestamps_in_two_transcripts_come_back_ordered_by_file_path() {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let base = std::env::temp_dir().join(format!("agentlens-causing-tie-{}-{nanos}", std::process::id()));
    let _guard = TempDirGuard(base.clone());
    let z_root = base.join("z-root");
    let a_root = base.join("a-root");
    std::fs::create_dir_all(z_root.join("b-proj")).expect("create z-root project dir");
    std::fs::create_dir_all(a_root.join("a-proj")).expect("create a-root project dir");
    std::fs::write(z_root.join("b-proj").join("tie-session.jsonl"), format!("{}\n", assistant_line("from-b-proj"))).expect("write z-root transcript");
    std::fs::write(a_root.join("a-proj").join("tie-session.jsonl"), format!("{}\n", assistant_line("from-a-proj"))).expect("write a-root transcript");
    // z-root is passed FIRST, yet equal timestamps must come back ascending by file path (a-root sorts first).
    let opts = CausingCallsOptions {
        at_ms: TS_MS + 1000.0,
        session_id: Some("tie-session"),
        workspace: None,
        jsonl_path: None,
        window_ms: Some(10.0 * 60_000.0),
        forward_slack_ms: None,
        tools: None,
        projects_dirs: vec![z_root, a_root],
    };
    let result = causing_tool_calls(&opts);
    let calls = result["calls"].as_array().expect("calls array");
    let order: Vec<&str> = calls.iter().map(|c| c["subagentType"].as_str().expect("subagentType string")).collect();
    assert_eq!(order, vec!["from-a-proj", "from-b-proj"]);
}

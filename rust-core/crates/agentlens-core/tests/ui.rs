//! The frozen UI/API wire contract, exercised over a REAL socket (TRDD-DMWOBWFH P4e; spec =
//! the P4a freeze report §1): the CORS echo rule, the viewer-role gate, the CSRF gate,
//! `GET /api/summary` over spans the OTLP listener ingested, and the 404 fallback.

use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::{Arc, Mutex};

fn start_servers() -> (std::net::SocketAddr, std::net::SocketAddr, Arc<Mutex<agentlens_core::CoreState>>) {
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let dir = std::env::temp_dir().join(format!("al-core-ui-{}-{n}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let state = Arc::new(Mutex::new(agentlens_core::CoreState::open(&dir)));
    let (otx, orx) = std::sync::mpsc::channel();
    let (utx, urx) = std::sync::mpsc::channel();
    let (s1, s2, s3) = (state.clone(), state.clone(), state.clone());
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async move {
            let hub = Arc::new(agentlens_core::ui::SseHub::default());
            tokio::spawn(agentlens_core::ui::run_push_loop(s3, hub.clone()));
            let otlp = agentlens_core::serve_otlp("127.0.0.1:0".parse().unwrap(), s1, move |b| otx.send(b).unwrap());
            let ui = agentlens_core::ui::serve_ui("127.0.0.1:0".parse().unwrap(), s2, hub, move |b| utx.send(b).unwrap());
            let _ = tokio::join!(otlp, ui);
        });
    });
    (orx.recv().unwrap(), urx.recv().unwrap(), state)
}

fn request(addr: std::net::SocketAddr, raw: &str) -> String {
    let mut s = TcpStream::connect(addr).unwrap();
    s.write_all(raw.as_bytes()).unwrap();
    let mut out = String::new();
    let _ = s.read_to_string(&mut out);
    out
}

fn get(addr: std::net::SocketAddr, path: &str, extra_headers: &str) -> String {
    request(addr, &format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:3000\r\n{extra_headers}Connection: close\r\n\r\n"))
}

fn body_of(resp: &str) -> &str {
    resp.split_once("\r\n\r\n").map(|(_, b)| b).unwrap_or("")
}

/// Decode a (possibly partial) chunked transfer-encoded body into the raw byte stream — both
/// engines stream SSE with `Transfer-Encoding: chunked` (Node's res.write without a
/// Content-Length does the same), and the freeze describes the DECODED stream an EventSource
/// sees.
fn dechunk(body: &str) -> String {
    let mut out = String::new();
    let mut rest = body;
    while let Some((size_line, after)) = rest.split_once("\r\n") {
        let Ok(size) = usize::from_str_radix(size_line.trim(), 16) else { break };
        if size == 0 || after.len() < size {
            break;
        }
        out.push_str(&after[..size]);
        rest = after[size..].strip_prefix("\r\n").unwrap_or("");
    }
    out
}

fn trace_payload() -> String {
    serde_json::json!({
        "resourceSpans": [{ "scopeSpans": [{ "spans": [
            {
                "name": "claude_code.interaction",
                "traceId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "spanId": "aaaaaaaaaaaaaaaa",
                "startTimeUnixNano": "1755600000000000000", "endTimeUnixNano": "1755600010000000000",
                "attributes": [
                    { "key": "session.id", "value": { "stringValue": "sess-ui-1" } },
                    { "key": "user_prompt", "value": { "stringValue": "Fix the bug" } }
                ]
            },
            {
                "name": "claude_code.llm_request",
                "traceId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "spanId": "bbbbbbbbbbbbbbbb", "parentSpanId": "aaaaaaaaaaaaaaaa",
                "startTimeUnixNano": "1755600001000000000", "endTimeUnixNano": "1755600002000000000",
                "attributes": [
                    { "key": "gen_ai.request.model", "value": { "stringValue": "claude-opus-5" } },
                    { "key": "input_tokens", "value": { "intValue": "100" } },
                    { "key": "output_tokens", "value": { "intValue": 40 } },
                    { "key": "stop_reason", "value": { "stringValue": "end_turn" } }
                ]
            }
        ] }] }]
    })
    .to_string()
}

#[test]
fn summary_serves_the_stripped_summarizer_output_over_ingested_spans() {
    let (otlp, ui, _state) = start_servers();
    // Empty window first: the frozen shape with no sessions.
    let empty = get(ui, "/api/summary", "");
    assert!(empty.starts_with("HTTP/1.1 200"), "{empty}");
    assert!(empty.contains("content-type: application/json"), "{empty}");
    let v: serde_json::Value = serde_json::from_str(body_of(&empty)).unwrap();
    assert_eq!(v["sessions"], serde_json::json!([]));
    assert_eq!(v["efficiency"]["totalLlmCalls"], 0);

    let body = trace_payload();
    let r = request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");

    let full = get(ui, "/api/summary", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&full)).unwrap();
    let sessions = v["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 1, "one session from the ingested trace: {v}");
    let s = &sessions[0];
    assert_eq!(s["sessionId"], "sess-ui-1");
    assert_eq!(s["source"], "claude_code");
    assert_eq!(s["model"], "claude-opus-5");
    assert_eq!(s["inputTokens"], 100);
    // stripSessionDetail: the timeline is EMPTIED (the session still counted its LLM call) and
    // the heavy optional keys are absent.
    assert_eq!(s["timeline"], serde_json::json!([]));
    assert_eq!(s["totalLlmCalls"], 1);
    assert!(s.get("fileOps").is_none() && s.get("generatedFiles").is_none());
    assert_eq!(v["efficiency"]["totalInputTokens"], 100);
}

#[test]
fn cors_echoes_only_same_origin_or_loopback_and_never_a_wildcard() {
    let (_otlp, ui, _state) = start_servers();
    let same = get(ui, "/api/summary", "Origin: http://127.0.0.1:3000\r\n");
    assert!(same.contains("access-control-allow-origin: http://127.0.0.1:3000"), "{same}");
    assert!(same.contains("vary: Origin"), "{same}");
    let loopback = get(ui, "/api/summary", "Origin: http://localhost:9999\r\n");
    assert!(loopback.contains("access-control-allow-origin: http://localhost:9999"), "{loopback}");
    let v6 = get(ui, "/api/summary", "Origin: http://[::1]:5\r\n");
    assert!(v6.contains("access-control-allow-origin: http://[::1]:5"), "IPv6 loopback (brackets stripped): {v6}");
    let foreign = get(ui, "/api/summary", "Origin: https://evil.example\r\n");
    assert!(foreign.starts_with("HTTP/1.1 200"), "a GET still answers: {foreign}");
    assert!(!foreign.contains("access-control-allow-origin"), "no ACAO for a foreign origin: {foreign}");
    let none = get(ui, "/api/summary", "");
    assert!(!none.contains("access-control-allow-origin"), "no Origin ⇒ no ACAO: {none}");
    assert!(!same.contains("access-control-allow-origin: *"), "never the wildcard");
}

#[test]
fn csrf_gate_refuses_non_get_from_a_foreign_origin_and_viewer_header_is_unverifiable() {
    let (_otlp, ui, _state) = start_servers();
    let csrf = request(ui, "POST /api/import HTTP/1.1\r\nHost: 127.0.0.1:3000\r\nOrigin: https://evil.example\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    assert!(csrf.starts_with("HTTP/1.1 403"), "{csrf}");
    assert!(csrf.contains("content-type: application/json"), "{csrf}");
    assert_eq!(body_of(&csrf), r#"{"error":"cross-origin request refused"}"#);

    // No embed key loaded ⇒ any present viewer assertion is unverifiable ⇒ 403 (embedAuth rule).
    let viewer = get(ui, "/api/summary", "x-agentlens-viewer: v1.deadbeef\r\n");
    assert!(viewer.starts_with("HTTP/1.1 403"), "{viewer}");
    assert_eq!(body_of(&viewer), r#"{"error":"unverifiable viewer assertion — rejected (AgentlensPro#4 §B5)"}"#);
}

#[test]
fn events_streams_the_ping_then_update_frames_on_connect_and_on_the_coalesced_push() {
    let (otlp, ui, _state) = start_servers();
    let mut s = TcpStream::connect(ui).unwrap();
    s.set_read_timeout(Some(std::time::Duration::from_secs(8))).unwrap();
    // POST (no method check) also opens a stream — the frozen quirk.
    s.write_all(b"POST /events HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
    let mut buf = Vec::new();
    let read_until = |s: &mut TcpStream, buf: &mut Vec<u8>, needle: &str| {
        let mut chunk = [0u8; 65536];
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(8);
        while !String::from_utf8_lossy(buf).contains(needle) {
            assert!(std::time::Instant::now() < deadline, "timed out waiting for {needle:?}: {}", String::from_utf8_lossy(buf));
            let n = s.read(&mut chunk).unwrap();
            assert!(n > 0, "stream closed before {needle:?}");
            buf.extend_from_slice(&chunk[..n]);
        }
    };
    read_until(&mut s, &mut buf, "\"type\":\"update\"");
    let text = String::from_utf8_lossy(&buf).into_owned();
    assert!(text.starts_with("HTTP/1.1 200"), "{text}");
    let lower = text.to_lowercase();
    assert!(lower.contains("content-type: text/event-stream"), "{text}");
    assert!(lower.contains("cache-control: no-cache"), "{text}");
    assert!(lower.contains("connection: keep-alive"), "{text}");
    assert!(lower.contains("transfer-encoding: chunked"), "streamed like Node's res.write: {text}");
    let body = dechunk(body_of(&text));
    // First bytes: the ping, then the on-connect update frame — no event: names, no ids.
    assert!(body.starts_with(":\n\ndata: {\"type\":\"update\""), "frame preamble: {body:?}");
    let first = body.split("\n\n").nth(1).unwrap().strip_prefix("data: ").unwrap();
    let v: serde_json::Value = serde_json::from_str(first).unwrap();
    for k in ["buildId", "summary", "sessionSummary", "sidebar", "analyticsData", "collectorGaps",
              "isActive", "lastActivityMs", "sessionCount", "agentSources", "currentSession", "burnRate",
              "avgInputTokens", "avgOutputTokens"] {
        assert!(v.get(k).is_some(), "update frame carries {k}: {first}");
    }
    assert_eq!(v["summary"], serde_json::json!({"toolCalls": {}}));
    assert_eq!(v["sessionCount"], 0);

    // Ingest → the coalesced push (≤ PUSH_COALESCE_MS later) broadcasts a second update frame
    // that now carries the session.
    let payload = trace_payload();
    let r = request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    read_until(&mut s, &mut buf, "sess-ui-1");
    let text = String::from_utf8_lossy(&buf).into_owned();
    let decoded = dechunk(body_of(&text));
    let frames: Vec<&str> = decoded.split("\n\n").filter(|f| f.starts_with("data: ")).collect();
    assert!(frames.len() >= 2, "a pushed update frame followed the connect frame: {}", frames.len());
    let last: serde_json::Value = serde_json::from_str(frames.last().unwrap().strip_prefix("data: ").unwrap()).unwrap();
    assert_eq!(last["sessionCount"], 1);
    assert_eq!(last["sessionSummary"]["sessions"][0]["sessionId"], "sess-ui-1");
    assert_eq!(last["sessionSummary"]["sessions"][0]["timeline"], serde_json::json!([]), "stripped in the frame too");
    assert_eq!(last["currentSession"]["model"], "claude-opus-5");
}

#[test]
fn summary_merges_log_sessions_under_the_feed_doctrine() {
    let (otlp, ui, state) = start_servers();
    let payload = trace_payload();
    let r = request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    // A log transcript card for the SAME Claude session (log wins) + a log-only codex card.
    state.lock().unwrap().put_log_session(serde_json::json!({
        "sessionId": "sess-ui-1", "source": "claude_code", "dataSource": "log", "startTime": "2025-08-19T10:40:00.000Z",
        "inputTokens": 9999, "outputTokens": 1, "cacheReadTokens": 0, "cacheCreateTokens": 0, "timeline": [{"type":"llm"}],
        "model": "claude-opus-5", "userRequest": "from the transcript", "totalLlmCalls": 4, "totalToolCalls": 0, "errors": 0,
        "cacheHitRate": 0, "durationMs": 1, "filesChanged": [], "filesRead": [], "filesSearched": [], "filesWritten": [],
        "toolCounts": {}, "outcome": "unknown", "backgroundSpans": [], "loopSignals": []
    }));
    state.lock().unwrap().put_log_session(serde_json::json!({
        "sessionId": "codex-log-only", "source": "codex", "dataSource": "log", "startTime": "2025-08-19T11:00:00.000Z",
        "inputTokens": 3, "outputTokens": 1, "cacheReadTokens": 0, "cacheCreateTokens": 0, "timeline": []
    }));
    let full = get(ui, "/api/summary", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&full)).unwrap();
    let sessions = v["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 2, "OTEL twin displaced, codex log-only kept: {v}");
    // Newest first.
    assert_eq!(sessions[0]["sessionId"], "codex-log-only");
    assert_eq!(sessions[0]["tokensSource"], "log");
    let claude = &sessions[1];
    assert_eq!(claude["sessionId"], "sess-ui-1");
    assert_eq!(claude["dataSource"], "log", "the LOG card serves for Claude");
    assert_eq!(claude["inputTokens"], 9999);
    assert_eq!(claude["tokensSource"], "log");
    assert!(claude["coverageNote"].as_str().unwrap().contains("displaced"), "{claude}");
    assert_eq!(claude["timeline"], serde_json::json!([]), "still stripped on the wire");
}

/// `GET /` is the dashboard shell (TRDD-VHH7FXGC): the shared `media/index.html` with every token
/// substituted, both contract headers, the restricted meta tag only for a restricted viewer, and
/// the static route serving a bundle while refusing a `..` escape and a sibling-dir lookalike.
#[test]
fn root_serves_the_dashboard_shell_and_static_assets_stay_contained() {
    let (_otlp, ui, state) = start_servers();
    let media = std::env::temp_dir().join(format!("al-core-media-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&media);
    std::fs::create_dir_all(&media).unwrap();
    // The real template, not a stand-in: the substitution contract is what is under test.
    let repo_tmpl = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../media/index.html");
    std::fs::copy(&repo_tmpl, media.join("index.html")).unwrap();
    std::fs::write(media.join("dashboard.js"), b"console.log(1)").unwrap();
    std::fs::write(media.join(".js"), b"dotfile").unwrap(); // path.extname('/.js') === '' → 404
    // A sibling that shares the string prefix `<media>` but not the component (server.ts:4431).
    let sibling = std::path::PathBuf::from(format!("{}-assets", media.display()));
    std::fs::create_dir_all(&sibling).unwrap();
    std::fs::write(sibling.join("x.js"), b"leak").unwrap();
    std::fs::write(std::env::temp_dir().join("al-core-escape.css"), b"leak").unwrap();
    // Canonical, as alcore.rs sets it — /tmp is a symlink on macOS.
    state.lock().unwrap().media_dir = Some(std::fs::canonicalize(&media).unwrap());
    let build_id = state.lock().unwrap().build_id.clone();

    for path in ["/", "/index.html"] {
        let r = request(ui, &format!("GET {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
        assert!(r.starts_with("HTTP/1.1 200"), "{path}: {r}");
        let (head, body) = r.split_once("\r\n\r\n").unwrap();
        let head = head.to_lowercase();
        assert!(head.contains("content-type: text/html"), "{head}");
        assert!(head.contains("vary: x-agentlens-viewer"), "{head}");
        assert!(head.contains("content-security-policy: frame-ancestors 'self' http://localhost:* http://127.0.0.1:* https://localhost:* https://127.0.0.1:*"), "{head}");
        assert!(body.starts_with("<!DOCTYPE html>"), "{}", &body[..40.min(body.len())]);
        assert!(!body.contains("@@"), "an unsubstituted token survived");
        assert!(body.contains(&format!("window.__BUILD_ID__ = \"{build_id}\";")), "the shell must carry the update frames' build id");
        assert!(body.contains("window.__AGENTLENS_BASE__ = \"\";"), "base path OFF by default");
        assert!(body.contains("src=\"/dashboard.js\""), "root-absolute asset urls with no base");
        // summarizeSpans([]) is the frozen empty shape, not null (null is only its exception path).
        assert!(body.contains("window.__INITIAL_SESSION_SUMMARY__ = {") && body.contains("\"sessions\":[]"), "the stripped summary is inlined");
        assert!(body.contains("var __SIDEBAR_INIT__ = {\"isActive\":false,"), "computeSidebarPayload over the empty summary");
        assert!(!body.contains("agentlens-viewer"), "standalone viewer gets no restricted meta tag");
    }
    // The static route.
    let r = request(ui, "GET /dashboard.js HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert!(r.to_lowercase().contains("content-type: application/javascript"), "{r}");
    assert_eq!(body_of(&r), "console.log(1)");
    // Refused: unknown extension, `..` escape, the sibling directory, a missing file.
    for path in ["/index.html.bak", "/../al-core-escape.css", "/../al-core-media-0-assets/x.js", "/nope.js", "/.js"] {
        let r = request(ui, &format!("GET {path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
        assert!(r.starts_with("HTTP/1.1 404"), "{path}: {r}");
        assert_eq!(body_of(&r), "Not found", "{path}");
    }
    let _ = std::fs::remove_dir_all(&sibling);
}

#[test]
fn unknown_routes_and_options_fall_through_to_the_bare_404() {
    let (_otlp, ui, _state) = start_servers();
    for raw in [
        "GET /api/nope HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n",
        "OPTIONS /api/summary HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n",
    ] {
        let r = request(ui, raw);
        assert!(r.starts_with("HTTP/1.1 404"), "{r}");
        assert!(!r.to_lowercase().contains("content-type"), "404 carries NO Content-Type: {r}");
        assert_eq!(body_of(&r), "Not found");
    }
}

fn post(addr: std::net::SocketAddr, path: &str, body: &str) -> String {
    request(addr, &format!("POST {path} HTTP/1.1\r\nHost: 127.0.0.1:3000\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()))
}

/// The viewer-role gate WITH A KEY LOADED — the half `embed_auth_parity.rs` cannot reach. That
/// suite proves the pure verdict function; this proves the HTTP WIRING consumes it, which is
/// where a security mistake would actually live (a correct verifier nobody calls is not a gate).
///
/// The `restricted` matrix is the point: a viewer must be able to READ but must not mutate, and
/// must not open /api/hook-config, which leaks settings (capture paths, gate state) — so a hidden
/// settings panel is genuinely dead rather than merely invisible.
#[test]
fn viewer_gate_with_a_key_admits_maestro_reads_and_blocks_restricted_writes() {
    let (_otlp, ui, state) = start_servers();
    let key = b"0123456789abcdef0123456789abcdef".to_vec();
    state.lock().unwrap().embed_key = Some(key.clone());

    let now = agentlens_core::now_ms() as f64;
    let maestro = agentlens_core::embed_auth::sign_viewer_assertion("maestro", &key, now, 60_000.0, "aaaaaaaaaaaaaaaa");
    let user = agentlens_core::embed_auth::sign_viewer_assertion("user", &key, now, 60_000.0, "bbbb2222bbbb2222");
    let hdr = |h: &str| format!("x-agentlens-viewer: {h}\r\n");

    // maestro: full access, and the probe reports the embedded identity back.
    let r = get(ui, "/api/summary", &hdr(&maestro));
    assert!(r.starts_with("HTTP/1.1 200"), "maestro reads: {r}");
    let r = get(ui, "/api/embed-status", &hdr(&maestro));
    assert_eq!(body_of(&r), r#"{"mode":"embedded","role":"maestro","keyLoaded":true}"#);

    // restricted: reads are allowed...
    let r = get(ui, "/api/summary", &hdr(&user));
    assert!(r.starts_with("HTTP/1.1 200"), "restricted still reads: {r}");
    let r = get(ui, "/api/embed-status", &hdr(&user));
    assert_eq!(body_of(&r), r#"{"mode":"embedded","role":"user","keyLoaded":true}"#);

    // ...but the settings-leaking read is NOT, and neither is any write.
    let r = get(ui, "/api/hook-config", &hdr(&user));
    assert!(r.starts_with("HTTP/1.1 403"), "hook-config leaks settings: {r}");
    assert_eq!(
        body_of(&r),
        r#"{"error":"restricted viewer — this surface requires a maestro assertion (AgentlensPro#4)"}"#
    );
    let r = request(
        ui,
        &format!(
            "POST /api/action HTTP/1.1\r\nHost: 127.0.0.1:3000\r\n{}Content-Length: 2\r\nConnection: close\r\n\r\n{{}}",
            hdr(&user)
        ),
    );
    assert!(r.starts_with("HTTP/1.1 403"), "restricted must not mutate: {r}");

    // maestro may do the same write the restricted viewer was refused — proving the 403 above is
    // the ROLE gate, not the route simply being closed to everyone.
    let r = request(
        ui,
        &format!(
            "POST /api/action HTTP/1.1\r\nHost: 127.0.0.1:3000\r\n{}Content-Length: 2\r\nConnection: close\r\n\r\n{{}}",
            hdr(&maestro)
        ),
    );
    assert!(!r.starts_with("HTTP/1.1 403"), "maestro is not role-blocked: {r}");

    // An EXPIRED assertion is invalid, not a downgrade to standalone: signed correctly, but past
    // exp. This is the case a naive "is the signature good?" gate would wave through.
    let stale = agentlens_core::embed_auth::sign_viewer_assertion("maestro", &key, now - 120_000.0, 60_000.0, "aaaaaaaaaaaaaaaa");
    let r = get(ui, "/api/summary", &hdr(&stale));
    assert!(r.starts_with("HTTP/1.1 403"), "expired assertion: {r}");

    // A DUPLICATED header is present-but-unverifiable. Sending a valid assertion twice must NOT
    // authenticate — otherwise appending a second header would override the first.
    let r = get(ui, "/api/summary", &format!("{}{}", hdr(&maestro), hdr(&maestro)));
    assert!(r.starts_with("HTTP/1.1 403"), "duplicated header: {r}");
}

/// The small frozen routes (freeze §1 rows 1, 10, 11, 16, 22, 25): exact status, headers, bodies.
#[test]
fn small_routes_embed_status_hook_config_clear_action_and_log_scan_stats() {
    let (otlp, ui, state) = start_servers();
    let data_dir = state.lock().unwrap().data_dir.clone();

    // Row 1: the wiring probe, standalone with no key, Vary on the viewer header.
    let r = get(ui, "/api/embed-status", "");
    assert!(r.starts_with("HTTP/1.1 200") && r.contains("vary: X-Agentlens-Viewer"), "{r}");
    assert_eq!(body_of(&r), r#"{"mode":"standalone","role":null,"keyLoaded":false}"#);

    // Row 10: defaults + the file path; row 11: a patch is merged, persisted (2-space JSON +
    // newline, atomic), unknown keys ignored, a junk gateMode keeps the current one.
    let r = get(ui, "/api/hook-config", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["config"], serde_json::json!({ "captureEnabled": true, "gateEnabled": true, "gateMode": "enforce", "advisorEnabled": true, "cacheGuardEnabled": true }));
    assert_eq!(v["file"], data_dir.join("hook-config.json").to_string_lossy().as_ref());
    let r = post(ui, "/api/hook-config", r#"{"gateMode":"warn","advisorEnabled":false,"bogus":1}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["applied"], true);
    assert_eq!(v["config"]["gateMode"], "warn");
    assert_eq!(v["config"]["advisorEnabled"], false);
    assert!(v["config"].get("bogus").is_none());
    let on_disk = std::fs::read_to_string(data_dir.join("hook-config.json")).unwrap();
    assert!(on_disk.starts_with("{\n  \"captureEnabled\": true,\n") && on_disk.ends_with("}\n"), "{on_disk}");
    let r = post(ui, "/api/hook-config", r#"{"gateMode":"loud"}"#);
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["config"]["gateMode"], "warn", "junk gateMode keeps the current");
    let r = post(ui, "/api/hook-config", "not json");
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert!(body_of(&r).starts_with(r#"{"error":"#));

    // Row 25: the reader counters + dataVersion (no sweeper in this harness → zeros) and the
    // derived-cache counters: two /api/summary reads with nothing changed = ONE rebuild + one
    // hit; a data change + a read = a second rebuild (server.ts summaryCache by dataVersion).
    get(ui, "/api/summary", "");
    get(ui, "/api/summary", "");
    let r = get(ui, "/api/debug/log-scan-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["incrementalReads"], 0);
    let (hits_before, misses_before) = (v["derivedCaches"]["summary"]["hits"].as_u64().unwrap(), v["derivedCaches"]["summary"]["misses"].as_u64().unwrap());
    assert_eq!(misses_before, 1, "two reads with no change: one rebuild: {v}");
    assert_eq!(v["derivedCaches"]["sidebar"], serde_json::json!({ "hits": 0, "misses": 0 }));
    assert!(v["dataVersion"].is_u64());
    assert!(v["summaryEngine"]["sharedCopies"].is_u64(), "the shared-copy counter is served: {v}");
    state.lock().unwrap().put_log_session(serde_json::json!({ "sessionId": "bump", "source": "codex", "timeline": [] }));
    get(ui, "/api/summary", "");
    let r = get(ui, "/api/debug/log-scan-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    // A data change + a read is exactly ONE more rebuild (one more miss) plus at least one more hit.
    let (hits_after, misses_after) = (v["derivedCaches"]["summary"]["hits"].as_u64().unwrap(), v["derivedCaches"]["summary"]["misses"].as_u64().unwrap());
    assert_eq!(misses_after, misses_before + 1, "a data change costs exactly one summary rebuild: {v}");
    // hit counts depend on how many warm-up GETs the test makes; misses are the invariant
    assert!(hits_after > hits_before, "the read after the rebuild is a hit: {v}");
    {
        let mut st = state.lock().unwrap();
        st.cards.clear();
        st.data_version += 1;
    }

    // Rows 22 + 16: ingest a span and a log card, then clear. /action clearAll drops the spans
    // (window + the on-disk store) and keeps the cards; /api/clear drops both. Both answer 200
    // with an empty body and no Content-Type.
    let body = trace_payload();
    request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()));
    state.lock().unwrap().put_log_session(serde_json::json!({ "sessionId": "log-1", "source": "codex", "timeline": [] }));
    {
        let mut st = state.lock().unwrap();
        assert_eq!(st.window.spans.len(), 2, "the payload's two spans");
        // The HTTP path buffers; the 5 s chores tick (not run by this harness) flushes. Flush
        // through the same handle so the on-disk assertions below are about clearAll, not timing.
        st.flush_spans();
        assert_eq!(st.writer.stats().1, 2);
        assert!(data_dir.join("spans").join("index.json").exists());
    }
    let r = post(ui, "/action", r#"{"type":"clearAll"}"#);
    assert!(r.starts_with("HTTP/1.1 200") && !r.to_ascii_lowercase().contains("content-type") && body_of(&r).is_empty(), "{r}");
    {
        let st = state.lock().unwrap();
        assert_eq!(st.window.spans.len(), 0);
        assert_eq!(st.writer.stats(), (0, 0, 0));
        assert!(!data_dir.join("spans").join("index.json").exists(), "the store forgot");
        assert_eq!(st.cards.len(), 1, "clearAll keeps the log cards");
    }
    let r = post(ui, "/action", "garbage");
    assert!(r.starts_with("HTTP/1.1 200"), "malformed body is still 200: {r}");
    let r = post(ui, "/api/clear", "");
    assert!(r.starts_with("HTTP/1.1 200") && body_of(&r).is_empty(), "{r}");
    assert!(state.lock().unwrap().cards.is_empty());
}

/// Freeze row 3 — POST /api/import: buildImportCardStandalone's defaults (transcribed from
/// server.ts — the builder is private to that file, so there is no executable oracle), the
/// dropped/skipped/imported accounting, and the two 400 shapes.
#[test]
fn import_builds_log_cards_with_the_ts_defaults_and_counts_exactly() {
    use agentlens_core::import_card::build_import_card;
    let now = 1_785_578_400_000i64;
    // A minimal record: every default visible. startTime = new Date(now).toISOString().
    let raw = serde_json::json!({ "sessionId": "imp-1", "source": "codex" });
    let card = build_import_card(raw.as_object().unwrap(), now);
    assert_eq!(card, serde_json::json!({
        "sessionId": "imp-1", "traceId": "", "source": "codex", "dataSource": "log",
        "workspace": "", "userRequest": "", "model": "",
        "turns": 0, "totalLlmCalls": 0, "totalToolCalls": 0,
        "inputTokens": 0, "outputTokens": 0, "cacheReadTokens": 0, "cacheCreateTokens": 0, "cacheHitRate": 0,
        "durationMs": 0, "startTime": "2026-08-01T10:00:00.000Z",
        "filesRead": [], "filesChanged": [], "filesSearched": [], "filesWritten": [],
        "toolCounts": {}, "errors": 0, "outcome": "unknown", "timeline": [], "backgroundSpans": [], "loopSignals": [],
    }));
    // Key order is the TS literal's (a consumer diffing exports sees the same shape).
    let keys: Vec<&str> = card.as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys[0..4], ["sessionId", "traceId", "source", "dataSource"]);
    assert_eq!(keys[keys.len() - 3..], ["timeline", "backgroundSpans", "loopSignals"]);
    // A full record: numbers/strings pass, wrong types fall to defaults, arrays keep only
    // strings, turns feeds totalLlmCalls, a valid tokensSource/coverageNote is carried,
    // an invalid tokensSource is dropped, a non-null outcome passes through as-is.
    let raw = serde_json::json!({
        "sessionId": "imp-2", "source": "claude_code", "turns": 4, "totalToolCalls": "9", "inputTokens": 1.5,
        "filesRead": ["a", 1, "b"], "toolCounts": { "Read": 2 }, "outcome": "success", "startTime": "2026-01-01T00:00:00.000Z",
        "tokensSource": "merged", "coverageNote": "partial", "loopSignals": [{ "k": 1 }], "workspace": 7,
    });
    let card = build_import_card(raw.as_object().unwrap(), now);
    assert_eq!(card["turns"], 4);
    assert_eq!(card["totalLlmCalls"], 4);
    assert_eq!(card["totalToolCalls"], 0, "a string is not a number");
    assert_eq!(card["inputTokens"], 1.5);
    assert_eq!(card["filesRead"], serde_json::json!(["a", "b"]));
    assert_eq!(card["toolCounts"], serde_json::json!({ "Read": 2 }));
    assert_eq!(card["outcome"], "success");
    assert_eq!(card["startTime"], "2026-01-01T00:00:00.000Z");
    assert_eq!(card["tokensSource"], "merged");
    assert_eq!(card["coverageNote"], "partial");
    assert_eq!(card["loopSignals"], serde_json::json!([{ "k": 1 }]));
    assert_eq!(card["workspace"], "");
    let raw = serde_json::json!({ "sessionId": "imp-3", "source": "opencode", "tokensSource": "guess" });
    assert!(build_import_card(raw.as_object().unwrap(), now).get("tokensSource").is_none());

    // The handler over the socket: 2 valid (one a duplicate of a card already present → skipped),
    // 1 bad source + 1 non-object + 1 missing id dropped (counted in total only).
    let (_otlp, ui, state) = start_servers();
    state.lock().unwrap().put_log_session(serde_json::json!({ "sessionId": "dup", "source": "codex", "timeline": [] }));
    let body = serde_json::json!({ "sessions": [
        { "sessionId": "new-1", "source": "copilot", "turns": 2 },
        { "sessionId": "dup", "source": "codex" },
        { "sessionId": "bad", "source": "gemini" },
        "not an object",
        { "source": "codex" },
    ] })
    .to_string();
    let r = post(ui, "/api/import", &body);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"imported":1,"skipped":1,"failed":0,"total":5}"#);
    {
        let st = state.lock().unwrap();
        assert_eq!(st.cards.len(), 2);
        assert_eq!(st.cards.get("new-1").unwrap()["totalLlmCalls"], 2);
        assert_eq!(st.cards.get("dup").unwrap()["source"], "codex", "the existing card is untouched");
    }
    let r = post(ui, "/api/import", r#"{"sessions":"nope"}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert_eq!(body_of(&r), r#"{"error":"sessions array required"}"#);
    let r = post(ui, "/api/import", "{broken");
    assert!(r.starts_with("HTTP/1.1 400") && body_of(&r).starts_with(r#"{"error":"SyntaxError"#), "{r}");
}

/// Freeze rows 6–8 — the hook-event store: ingest taxonomy, newest-first bounded reads, the
/// lifecycle mapping (STOP/SESSION_END excluded by default, kinds= opt-in), persistence counters.
#[test]
fn hook_events_ingest_read_and_lifecycle_mapping() {
    let (_otlp, ui, state) = start_servers();
    let data_dir = state.lock().unwrap().data_dir.clone();
    let ev = |name: &str, extra: &str| format!(r#"{{"hook_event_name":"{name}","session_id":"sess-hooks"{extra}}}"#);

    // Row 6: the four answer shapes.
    let r = post(ui, "/api/hook-events", &ev("SessionStart", r#","source":"clear""#));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"ok":true}"#);
    let r = post(ui, "/api/hook-events", &ev("StatusLineSample", ""));
    assert_eq!(body_of(&r), r#"{"ok":true,"routed":"statusline"}"#);
    let r = post(ui, "/api/hook-events", r#"{"no_name":1}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert_eq!(body_of(&r), r#"{"error":"payload must be a JSON object with hook_event_name"}"#);
    let r = post(ui, "/api/hook-events", "broken{");
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    post(ui, "/api/hook-events", &ev("Stop", ""));
    post(ui, "/api/hook-events", &ev("StopFailure", r#","error_type":"rate_limit"#).replace("rate_limit", r#"rate_limit""#));
    post(ui, "/api/hook-events", &ev("PreCompact", r#","trigger":"manual""#));
    post(ui, "/api/hook-events", r#"{"hook_event_name":"Notification"}"#);
    // captureEnabled=false: accepted, NOT written to disk, but pushed to the in-memory ring the gate
    // reads and counted as received (TRDD-RBBEX59R ring-only path; a non-2xx would look like an outage).
    post(ui, "/api/hook-config", r#"{"captureEnabled":false}"#);
    let r = post(ui, "/api/hook-events", &ev("SessionEnd", r#","reason":"exit""#));
    assert_eq!(body_of(&r), r#"{"ok":true,"dropped":"captureEnabled=false"}"#);
    {
        let st = state.lock().unwrap();
        let last = st.recent_hook_events.last().expect("the ring holds the capture-off event");
        assert_eq!(last["ev"], "SessionEnd", "capture off still feeds the ring");
    }
    post(ui, "/api/hook-config", r#"{"captureEnabled":true}"#);

    // The persisted records: verbatim payload, `session` lifted, one daily bucket.
    let buckets: Vec<_> = std::fs::read_dir(data_dir.join("hook-events")).unwrap().flatten().collect();
    assert_eq!(buckets.len(), 1, "one UTC day bucket");
    let stats = get(ui, "/api/server-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&stats)).unwrap();
    assert_eq!(v["hookEvents"]["receivedSinceBoot"], 6, "the capture-off event counts as received; the statusline route and the 400s never counted");
    assert_eq!(v["hookEvents"]["files"], 1);
    assert_eq!(v["persistence"]["hookEventWrites"], 5);
    assert!(v["persistence"]["hookEventBytes"].as_u64().unwrap() > 0);

    // Row 7: newest-first, filters, the frozen record shape.
    let r = get(ui, "/api/hook-events", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["count"], 5);
    let events = v["events"].as_array().unwrap();
    assert_eq!(events[0]["ev"], "Notification", "newest first");
    assert_eq!(events[4]["ev"], "SessionStart");
    assert_eq!(events[4]["session"], "sess-hooks");
    assert_eq!(events[4]["payload"], serde_json::json!({ "hook_event_name": "SessionStart", "session_id": "sess-hooks", "source": "clear" }));
    let keys: Vec<&str> = events[4].as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys, ["ts", "ev", "session", "payload"]);
    let r = get(ui, "/api/hook-events?ev=PreCompact", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["count"], 1);
    let r = get(ui, "/api/hook-events?session=nope", "");
    assert_eq!(serde_json::from_str::<serde_json::Value>(body_of(&r)).unwrap()["count"], 0);
    let r = get(ui, "/api/hook-events?limit=2", "");
    assert_eq!(serde_json::from_str::<serde_json::Value>(body_of(&r)).unwrap()["count"], 2);

    // Row 8: STOP excluded by default; Notification never a lifecycle event; kinds= is exact;
    // the event shape is {ts, session?, kind, detail?, ev}.
    let r = get(ui, "/api/lifecycle-events", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["dirExists"], true);
    assert_eq!(v["hookEventsDir"], data_dir.join("hook-events").to_string_lossy().as_ref());
    let kinds: Vec<&str> = v["events"].as_array().unwrap().iter().map(|e| e["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["PRE_COMPACT", "STOP_FAILURE", "CLEAR"], "newest-first; STOP dropped; Notification unmapped");
    let clear_ev = &v["events"][2];
    assert_eq!(clear_ev["detail"], "clear");
    assert_eq!(clear_ev["ev"], "SessionStart");
    let keys: Vec<&str> = clear_ev.as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys, ["ts", "session", "kind", "detail", "ev"]);
    let r = get(ui, "/api/lifecycle-events?kinds=STOP,SESSION_END", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let kinds: Vec<&str> = v["events"].as_array().unwrap().iter().map(|e| e["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["STOP"], "the SessionEnd was dropped at capture-off — kinds= re-admits what exists");
}

/// Freeze rows 17–18 — POST /api/write-prompts-file (always 200 empty; the cwd markdown journal)
/// and POST /api/branch-dump (slug gates, sanitized single-segment names, {dir,paths}).
#[test]
fn write_prompts_file_and_branch_dump() {
    let (_otlp, ui, _state) = start_servers();

    // Removes the file it guards on drop, so an assertion failure cannot leave it behind.
    struct RemoveOnDrop(std::path::PathBuf);
    impl Drop for RemoveOnDrop {
        fn drop(&mut self) {
            // A panic while already unwinding aborts the whole test binary, so only report then.
            match std::fs::remove_file(&self.0) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) if std::thread::panicking() => eprintln!("remove the test's prompts file {}: {e} (not panicking again: already unwinding)", self.0.display()),
                Err(e) => panic!("remove the test's prompts file {}: {e}", self.0.display()),
            }
        }
    }

    // write-prompts-file: first entry creates the header; a second appends; a malformed body is
    // logged and STILL 200 empty. The route writes into the process cwd, which is the crate directory in the
    // repo tree, so this test runs with the cwd set to a fresh, empty temp dir. The old cross-volume rename into
    // temp_dir failed silently, so the file accumulated a pair per run and header creation was never exercised
    // (TRDD-KBPB3UMH). The fresh empty dir keeps every run on the header path; the drop guard covers a failed assertion.
    // RestoreCwd restores the cwd and removes that dir when the test returns or unwinds (not on an abort or SIGKILL).
    let crate_dir = std::env::current_dir().unwrap();
    let prompts_dir = std::env::temp_dir().join(format!("al-prompts-cwd-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&prompts_dir);
    std::fs::create_dir_all(&prompts_dir).unwrap();
    std::env::set_current_dir(&prompts_dir).unwrap();
    // A failed restore is reported and the dir is kept, so no later test runs in a deleted cwd.
    struct RestoreCwd(std::path::PathBuf, std::path::PathBuf);
    impl Drop for RestoreCwd {
        fn drop(&mut self) {
            // A panic while already unwinding aborts the whole test binary, so only report then.
            match std::env::set_current_dir(&self.0) {
                Ok(()) => {
                    let _ = std::fs::remove_dir_all(&self.1);
                }
                Err(e) if std::thread::panicking() => eprintln!("restore the cwd to {}: {e} (not panicking again: already unwinding)", self.0.display()),
                Err(e) => panic!("restore the cwd to {}: {e}", self.0.display()),
            }
        }
    }
    let _cwd_guard = RestoreCwd(crate_dir.clone(), prompts_dir.clone());
    let file = prompts_dir.join("agentlens-prompts-claude.md");
    match std::fs::remove_file(&file) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => panic!("remove the leftover prompts file {}: {e}", file.display()),
    }
    let _guard = RemoveOnDrop(file.clone());
    let r = post(ui, "/api/write-prompts-file", r#"{"agent":"claude_code","label":"test label","prompt":"the prompt body"}"#);
    assert!(r.starts_with("HTTP/1.1 200") && body_of(&r).is_empty(), "{r}");
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(text.starts_with("# AgentLens Prompts — Claude\n\n## "), "{text}");
    // A fresh file holds exactly one entry after the first post; an accumulated file (TRDD-KBPB3UMH) holds more.
    assert_eq!(text.matches("\n## ").count(), 1, "a fresh file holds exactly one entry after the first post: {text}");
    assert!(text.contains(" — test label\n\nthe prompt body\n\n---\n\n"), "{text}");
    let r = post(ui, "/api/write-prompts-file", r#"{"agent":"claude_code","label":"second","prompt":"p2"}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let text2 = std::fs::read_to_string(&file).unwrap();
    assert!(text2.starts_with(&text) && text2.contains(" — second\n\np2\n\n---\n\n"), "appended");
    assert_eq!(text2.matches("# AgentLens Prompts").count(), 1, "header once");
    let r = post(ui, "/api/write-prompts-file", "not json");
    assert!(r.starts_with("HTTP/1.1 200") && body_of(&r).is_empty(), "fire-and-forget: {r}");
    drop(_guard);
    assert!(!file.exists(), "the drop guard removed the prompts file");
    drop(_cwd_guard);

    // branch-dump: a fixture HOME with one project dir; CLAUDE_CONFIG_DIR steers discovery.
    let home = std::env::temp_dir().join(format!("al-branchdump-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    let proj = home.join("projects").join("-Users-someone-proj");
    std::fs::create_dir_all(&proj).unwrap();
    std::env::set_var("CLAUDE_CONFIG_DIR", &home);
    let body = serde_json::json!({ "slug": "-Users-someone-proj", "sessionId": "sess/one:two",
        "dumps": [ { "id": "dump_1", "name": "tool output", "content": "hello" },
                   { "id": "bad/id", "name": "x", "content": "never written" },
                   { "id": "dump_2", "content": "no name" } ] })
    .to_string();
    let r = post(ui, "/api/branch-dump", &body);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let dump_root = proj.join("agentlens-branch-dumps");
    assert_eq!(v["dir"], dump_root.to_string_lossy().as_ref());
    let paths = v["paths"].as_object().unwrap();
    assert_eq!(paths.len(), 2, "the malformed id was skipped: {v}");
    let p1 = std::path::PathBuf::from(paths["dump_1"].as_str().unwrap());
    assert_eq!(std::fs::read_to_string(&p1).unwrap(), "hello");
    let n1 = p1.file_name().unwrap().to_str().unwrap();
    assert!(n1.starts_with("sess-one-two-") && n1.ends_with("-tool-output-dump_1.txt"), "sanitized single segment: {n1}");
    assert!(std::path::PathBuf::from(paths["dump_2"].as_str().unwrap()).file_name().unwrap().to_str().unwrap().ends_with("-output-dump_2.txt"), "name defaults to 'output'");
    // The gates: a traversal-shaped slug is 400 invalid; a well-formed but non-existent one is
    // 400 unknown; a parse failure is the TS's whole-handler 500.
    let r = post(ui, "/api/branch-dump", r#"{"slug":"a/b","sessionId":"s","dumps":[]}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert_eq!(body_of(&r), r#"{"error":"invalid project slug"}"#);
    let r = post(ui, "/api/branch-dump", r#"{"slug":"no-such-project-dir","sessionId":"s","dumps":[]}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert_eq!(body_of(&r), r#"{"error":"unknown project slug (no matching Claude project dir)"}"#);
    let r = post(ui, "/api/branch-dump", "broken{");
    assert!(r.starts_with("HTTP/1.1 500"), "{r}");
    std::env::remove_var("CLAUDE_CONFIG_DIR");
}

/// Freeze row 26 — /api/debug/requests: the ring records every request (itself included on the
/// NEXT read), rows carry the frozen fields, rssMb is real, heap is the honest no-V8 zeros.
#[test]
fn debug_requests_serves_the_ring() {
    let (_otlp, ui, _state) = start_servers();
    get(ui, "/api/summary", "");
    get(ui, "/api/summary?x=1", "");
    get(ui, "/no-such-route", "");
    let r = get(ui, "/api/debug/requests", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["heap"], serde_json::json!({ "heapUsedMb": 0, "limitMb": 0, "hwmMb": 0, "over": false }));
    let rows = v["requests"].as_array().unwrap();
    assert_eq!(rows.len(), 3, "the serving request itself is not yet in its own answer");
    let keys: Vec<&str> = rows[0].as_object().unwrap().keys().map(String::as_str).collect();
    assert_eq!(keys, ["ts", "method", "path", "status", "durationMs", "bytes", "heapUsedMb", "rssMb"]);
    assert_eq!((rows[0]["method"].as_str(), rows[0]["path"].as_str(), rows[0]["status"].as_u64()), (Some("GET"), Some("/api/summary"), Some(200)));
    assert_eq!(rows[1]["path"], "/api/summary", "query-stripped");
    assert_eq!(rows[2]["status"], 404);
    assert!(rows[0]["bytes"].as_u64().unwrap() > 0);
    assert!(rows[0]["rssMb"].as_f64().unwrap() > 0.0);
    assert!(rows[0]["ts"].as_str().unwrap().ends_with('Z'));
}

/// The two debug seams: codex-store-groups (the STORE-level codex grouping) and span-attr (the
/// gen_ai overlay observable over the wire — the whole point of P4l's read-time merge).
#[test]
fn debug_seams_codex_groups_and_span_attr() {
    let (otlp, ui, state) = start_servers();
    let now = agentlens_core::now_ms();
    let nano = |ms: i64| (ms as i128 * 1_000_000).to_string();

    // Two codex spans on one trace + one on another + a claude span (never listed).
    let mk = |name: &str, trace: &str, span: &str| serde_json::json!({
        "name": name, "traceId": trace, "spanId": span,
        "startTimeUnixNano": nano(now), "attributes": [] });
    let payload = serde_json::json!({ "resourceSpans": [{ "scopeSpans": [{ "spans": [
        mk("codex.turn", "codex-b", "0000000000000001"),
        mk("codex.turn", "codex-a", "0000000000000002"),
        mk("codex.tool", "codex-b", "0000000000000003"),
        mk("claude_code.api_request", "not-codex", "0000000000000004"),
    ] }] }] }).to_string();
    request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()));
    let r = get(ui, "/api/debug/codex-store-groups", "");
    assert_eq!(body_of(&r), r#"{"codexTraceIds":["codex-a","codex-b"]}"#, "distinct, sorted, codex.* only");

    // span-attr: the overlay lands via a gen_ai.choice log event; the fresh read shows it.
    let choice = serde_json::json!({ "resourceLogs": [{ "scopeLogs": [{ "logRecords": [{
        "timeUnixNano": nano(now), "traceId": "codex-a", "spanId": "0000000000000002",
        "attributes": [ { "key": "event.name", "value": { "stringValue": "gen_ai.choice" } },
                        { "key": "gen_ai.event.content", "value": { "stringValue": "{\"content\":\"ok\"}" } } ]
    }] }] }] }).to_string();
    request(otlp, &format!("POST /v1/logs HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{choice}", choice.len()));
    let r = get(ui, "/api/debug/span-attr?traceId=codex-a&spanId=0000000000000002", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["found"], true);
    assert_eq!(v["value"], r#"[{"role":"assistant","content":[{"type":"text","text":"ok"}]}]"#);
    // An explicit key, a missing attribute on a found span, and a span outside the window.
    let r = get(ui, "/api/debug/span-attr?traceId=codex-a&spanId=0000000000000002&key=nope", "");
    assert_eq!(body_of(&r), r#"{"found":true,"value":null}"#);
    let r = get(ui, "/api/debug/span-attr?traceId=zzz&spanId=zzz", "");
    assert_eq!(body_of(&r), r#"{"found":false,"value":null}"#);
    let _ = state;
}

#[test]
fn collector_gaps_route_serves_lifecycle_downtime_windows() {
    let (_otlp, ui, state) = start_servers();
    {
        // CoreState::open = recordCollectorStart: the boot run marker exists in memory AND on disk.
        let st = state.lock().unwrap();
        assert_eq!(st.lifecycle.runs.len(), 1, "the boot run marker");
        assert!(st.data_dir.join("collector-lifecycle.json").exists());
    }
    // A single run has no inter-run gap.
    let r = get(ui, "/api/collector-gaps", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"collectorGaps":[]}"#);
    // Crafted history: a clean 30s gap (shutdown), a crash 20s gap, a 5s gap under the floor.
    state.lock().unwrap().lifecycle.runs = vec![
        serde_json::json!({"startedAt":"2026-08-20T10:00:00.000Z","lastHeartbeat":"2026-08-20T10:00:30.000Z","stoppedAt":"2026-08-20T10:00:30.000Z"}),
        serde_json::json!({"startedAt":"2026-08-20T10:01:00.000Z","lastHeartbeat":"2026-08-20T10:02:00.000Z"}),
        serde_json::json!({"startedAt":"2026-08-20T10:02:20.000Z","lastHeartbeat":"2026-08-20T10:02:25.000Z"}),
        serde_json::json!({"startedAt":"2026-08-20T10:02:30.000Z","lastHeartbeat":"2026-08-20T10:02:35.000Z"}),
    ];
    let r = get(ui, "/api/collector-gaps", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(
        v["collectorGaps"],
        serde_json::json!([
            { "startedAt": "2026-08-20T10:00:30.000Z", "endedAt": "2026-08-20T10:01:00.000Z", "durationMs": 30000, "reason": "shutdown" },
            { "startedAt": "2026-08-20T10:02:00.000Z", "endedAt": "2026-08-20T10:02:20.000Z", "durationMs": 20000, "reason": "crash" },
        ]),
        "{v}"
    );
}

#[test]
fn timeline_route_serves_the_lazy_detail_with_the_otel_graft() {
    let (otlp, ui, state) = start_servers();
    // Unknown id → the frozen empty shape, still 200 (freeze row 30).
    let r = get(ui, "/api/timeline/nope", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"timeline":[],"fileOps":[],"generatedFiles":[],"generatedFilesTruncated":false}"#);

    // An OTEL claude trace whose session ALSO carries an api_request span; a log card with the
    // same id then displaces the OTEL twin (feed doctrine) — the drill grafts the attribution
    // back onto the served copy only (TRDD-5GFSFX0Q).
    let payload = serde_json::json!({
        "resourceSpans": [{ "scopeSpans": [{ "spans": [
            {
                "name": "claude_code.interaction",
                "traceId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "spanId": "aaaaaaaaaaaaaaaa",
                "startTimeUnixNano": "1755600000000000000", "endTimeUnixNano": "1755600010000000000",
                "attributes": [ { "key": "session.id", "value": { "stringValue": "sess-ui-1" } },
                                { "key": "user_prompt", "value": { "stringValue": "Fix the bug" } } ]
            },
            {
                "name": "claude_code.api_request",
                "traceId": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "spanId": "cccccccccccccccc", "parentSpanId": "aaaaaaaaaaaaaaaa",
                "startTimeUnixNano": "1755600001000000000", "endTimeUnixNano": "1755600002000000000",
                "attributes": [ { "key": "session.id", "value": { "stringValue": "sess-ui-1" } },
                                { "key": "gen_ai.request.model", "value": { "stringValue": "claude-opus-5" } },
                                { "key": "input_tokens", "value": { "intValue": "70" } } ]
            }
        ] }] }]
    })
    .to_string();
    let r = request(otlp, &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{payload}", payload.len()));
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    state.lock().unwrap().put_log_session(serde_json::json!({
        "sessionId": "sess-ui-1", "source": "claude_code", "dataSource": "log", "startTime": "2025-08-19T10:40:00.000Z",
        "timeline": [{"type":"llm","timestamp":"2025-08-19T10:40:00.500Z"}],
        "fileOps": [{"file":"loader.ts","edits":1}],
        "generatedFiles": [{"path":"/tmp/scratch/report.md"}], "generatedFilesTruncated": true
    }));
    let r = get(ui, "/api/timeline/sess-ui-1", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let tl = v["timeline"].as_array().unwrap();
    assert_eq!(tl.len(), 2, "the transcript entry + the grafted OTEL api_request: {v}");
    assert_eq!(tl[0]["type"], "llm");
    assert_eq!(tl[1]["type"], "api_request");
    assert_eq!(tl[1]["spanId"], "cccccccccccccccc");
    // The lazy payload carries the detail /api/summary strips (TRDD-ZS1GDXVY).
    assert_eq!(v["fileOps"], serde_json::json!([{"file":"loader.ts","edits":1}]));
    assert_eq!(v["generatedFiles"], serde_json::json!([{"path":"/tmp/scratch/report.md"}]));
    assert_eq!(v["generatedFilesTruncated"], true);
    // The STORED card stays pure — the graft lands on the served copy only.
    let st = state.lock().unwrap();
    assert_eq!(st.cards.get("sess-ui-1").unwrap()["timeline"].as_array().unwrap().len(), 1);
}

#[test]
fn burn_status_route_serves_the_enriched_monitor_output() {
    let (_otlp, ui, state) = start_servers();
    let fixtures = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let now = agentlens_core::now_ms();
    let iso = |off_ms: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off_ms) as f64);
    {
        let mut st = state.lock().unwrap();
        // Never read THIS machine's account/config: scrub the env snapshot and point the burn
        // runtime at the committed fixture home (a stripe_subscription account, acct-aaaa).
        st.burn.vars.clear();
        st.burn.set_home_dir(fixtures.join("ttl-home-a"));
        st.put_log_session(serde_json::json!({
            "sessionId": "burn-1", "source": "claude_code", "dataSource": "log",
            "startTime": iso(60_000), "accountId": "acct-aaaa",
            "timeline": [{ "type": "api_request", "timestamp": iso(30_000), "spanId": "b1",
                "costUsd": 0.2, "inputTokens": 100, "outputTokens": 20,
                "cacheReadTokens": 1000, "cacheCreateTokens": 50 }]
        }));
    }
    let r = get(ui, "/api/burn-status", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["activeSessions"], 1, "{v}");
    assert_eq!(v["topSessions"][0]["sessionId"], "burn-1");
    assert!(v["topSessions"][0].get("keepWarm").is_some(), "keepWarm decoration: {v}");
    // No capacity configured on the scrubbed env → honest nulls, source none.
    assert_eq!(v["window"]["capacitySource"], "none");
    assert_eq!(v["window"]["fiveHour"]["pctConsumed"], serde_json::Value::Null);
    // Enrichment: the fixture account labels its own window; residentBlobs is the unported-scan
    // idle value; currentAccount is the fixture identity, token-free.
    assert_eq!(v["accountWindows"][0]["accountUuid"], "acct-aaaa");
    assert_eq!(v["accountWindows"][0]["accountLabel"], "fixture-user@example.com");
    assert_eq!(v["residentBlobs"], serde_json::json!([]));
    assert_eq!(v["currentAccount"]["email"], "fixture-user@example.com");
    assert_eq!(v["currentAccount"]["billingType"], "stripe_subscription");
    assert!(v["currentAccount"].get("accessToken").is_none() && !body_of(&r).contains("Token\":\""), "no secret-shaped fields");
    // Alerts: default thresholds — this tiny session crosses none.
    assert_eq!(v["alerts"], serde_json::json!([]));
}

#[test]
fn timeline_route_reparses_a_stripped_card_from_disk() {
    let (_otlp, ui, state) = start_servers();
    // A fixture home with ONE Claude transcript. Timestamps must be FRESH: the reparse applies
    // the same parse-time hot-age strip as TS, so a cold transcript reparses to a stripped card.
    let home = std::env::temp_dir().join(format!("al-ui-reparse-home-{}", std::process::id()));
    let proj = home.join(".claude").join("projects").join("-x-proj");
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&proj).unwrap();
    let sid = "dddddddd-1111-2222-3333-444444444444";
    let now = agentlens_core::now_ms();
    let iso = |off_ms: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off_ms) as f64);
    let transcript = format!(
        "{}\n{}\n",
        serde_json::json!({"type":"user","timestamp":iso(10_000),"cwd":"/x/proj","message":{"role":"user","content":"drill me"}}),
        serde_json::json!({"type":"assistant","timestamp":iso(9_000),"message":{"id":"msg_1","model":"claude-opus-5",
            "usage":{"input_tokens":10,"output_tokens":2,"cache_read_input_tokens":0,"cache_creation_input_tokens":0},
            "content":[{"type":"text","text":"done"}]}}),
    );
    std::fs::write(proj.join(format!("{sid}.jsonl")), transcript).unwrap();
    {
        let mut st = state.lock().unwrap();
        // Point discovery at the fixture home (no process-env race), and store the card as the
        // durable restore would: STRIPPED — the offset resume never re-read its file.
        st.log_env = agentlens_logscan::discovery::Env {
            home: home.clone(),
            platform: agentlens_logscan::discovery::Platform::Other,
            vars: std::collections::HashMap::new(),
        };
        st.put_log_session(serde_json::json!({
            "sessionId": sid, "source": "claude_code", "dataSource": "log",
            "startTime": iso(10_000), "timeline": []
        }));
    }
    let r = get(ui, &format!("/api/timeline/{sid}"), "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let tl = v["timeline"].as_array().unwrap();
    assert!(!tl.is_empty(), "reparsed from disk: {v}");
    assert!(tl.iter().any(|e| e["type"] == "llm"), "the assistant turn's llm entry: {v}");
    // resolveSessionCard re-stores the reparsed card (putLogSession) — the map now holds the
    // full timeline, not the stripped one.
    let st = state.lock().unwrap();
    assert!(!st.cards.get(sid).unwrap()["timeline"].as_array().unwrap().is_empty());
    drop(st);
    let _ = std::fs::remove_dir_all(&home);
}

/// Freeze row 13 (P4r.5) — POST /api/agent-gate over a real socket: the FAIL-OPEN contract
/// (malformed body → 204; allow → 204 empty), a ring-fed RUNAWAY_FANOUT deny with its exact
/// response shape, the realtime hook-config switches (mode downgrade, gate off, cache-guard
/// off, advisor off), the IMG_RESIDENT + advisory per-session dedupes, and the counters both
/// /api/server-stats sites serve.
#[test]
fn agent_gate_route_fail_open_deny_warn_advisory_and_dedupe() {
    let (_otlp, ui, state) = start_servers();
    {
        let mut st = state.lock().unwrap();
        // Never read THIS machine's account/config: scrub the env snapshot and point the burn
        // runtime at the committed fixture home.
        st.burn.vars.clear();
        st.burn.set_home_dir(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/ttl-home-a"));
    }
    // Pin every runtime switch — the process env (AGENTLENS_GATE_MODE) must not steer the test.
    let r = post(ui, "/api/hook-config", r#"{"gateEnabled":true,"gateMode":"enforce","advisorEnabled":true,"cacheGuardEnabled":true,"captureEnabled":true}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");

    // Malformed JSON → 204 empty (fail-open; the TS catch). Not counted as a check.
    let r = post(ui, "/api/agent-gate", "{not json");
    assert!(r.starts_with("HTTP/1.1 204"), "{r}");
    assert_eq!(body_of(&r), "");

    // A quiet PreToolUse launch → 204 (allow is silent).
    let quiet = serde_json::json!({
        "hook_event_name": "PreToolUse", "tool_name": "Agent", "session_id": "sess-gate-1",
        "cwd": "/tmp/gate-proj", "tool_input": { "subagent_type": "explore", "prompt": "scan" }
    })
    .to_string();
    let r = post(ui, "/api/agent-gate", &quiet);
    assert!(r.starts_with("HTTP/1.1 204"), "{r}");

    // Feed 8 SubagentStarts through the REAL ingest (disk bucket + in-memory ring) — the gate's
    // runaway trigger AND its own-project attribution (same session_id + cwd as the caller).
    for i in 0..8 {
        let ev = serde_json::json!({
            "hook_event_name": "SubagentStart", "session_id": "sess-gate-1", "cwd": "/tmp/gate-proj",
            "agent_id": format!("ag-{i}"), "agent_type": "explore"
        })
        .to_string();
        let r = post(ui, "/api/hook-events", &ev);
        assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    }
    let r = post(ui, "/api/agent-gate", &quiet);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["hookSpecificOutput"]["hookEventName"], "PreToolUse");
    assert_eq!(v["hookSpecificOutput"]["permissionDecision"], "deny");
    let reason = v["hookSpecificOutput"]["permissionDecisionReason"].as_str().unwrap();
    assert!(reason.contains("8 subagent launches in the last 60s"), "{reason}");
    assert!(reason.contains("From this project: explore"), "{reason}");
    assert!(v["systemMessage"].as_str().unwrap().contains("blocked an agent launch (RUNAWAY_FANOUT)"), "{v}");

    // The same wave never denies a FORK (TRDD-3EZ6SJ2Z): it reads the caller's cache entry and
    // writes no new prefix, so it gets a warn that still names the count, and passes.
    let fork_launch = serde_json::json!({
        "hook_event_name": "PreToolUse", "tool_name": "Agent", "session_id": "sess-gate-1",
        "cwd": "/tmp/gate-proj", "tool_input": { "subagent_type": "fork", "prompt": "review the last commit" }
    })
    .to_string();
    let r = post(ui, "/api/agent-gate", &fork_launch);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert!(v.get("hookSpecificOutput").is_none(), "a fork is not denied for the wave: {v}");
    let msg = v["systemMessage"].as_str().unwrap();
    assert!(msg.contains("8 subagent launches in the last 60s"), "{msg}");
    assert!(msg.contains("This fork is allowed"), "{msg}");

    // gateMode=warn downgrades the same deny — applied INSTANTLY via the hook-config route.
    post(ui, "/api/hook-config", r#"{"gateMode":"warn"}"#);
    let r = post(ui, "/api/agent-gate", &quiet);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert!(v.get("hookSpecificOutput").is_none(), "warn carries no permissionDecision: {v}");
    assert!(v["systemMessage"].as_str().unwrap().starts_with("[deny downgraded to warning: AGENTLENS_GATE_MODE=warn]"), "{v}");

    // Gate off → 204 even under the runaway state (the check still counts — the TS increments
    // before the enabled branch).
    post(ui, "/api/hook-config", r#"{"gateEnabled":false}"#);
    let r = post(ui, "/api/agent-gate", &quiet);
    assert!(r.starts_with("HTTP/1.1 204"), "{r}");
    post(ui, "/api/hook-config", r#"{"gateEnabled":true,"gateMode":"enforce"}"#);

    // The image cache-guard: a fat parent (transcript usage 120,100 tokens) + a .png read →
    // the IMG_RESIDENT warning, then the per-session 10-min dedupe → 204, then the guard's own
    // switch → 204.
    let tdir = std::env::temp_dir().join(format!("al-gate-transcripts-{}", std::process::id()));
    std::fs::create_dir_all(&tdir).unwrap();
    let tpath = tdir.join("sess-img.jsonl");
    std::fs::write(
        &tpath,
        "{\"type\":\"assistant\",\"message\":{\"usage\":{\"input_tokens\":100,\"cache_read_input_tokens\":120000,\"cache_creation_input_tokens\":0}}}\n",
    )
    .unwrap();
    let img = serde_json::json!({
        "hook_event_name": "PreToolUse", "tool_name": "Read", "session_id": "sess-img",
        "transcript_path": tpath.to_string_lossy(), "tool_input": { "file_path": "/tmp/shot.png" }
    })
    .to_string();
    let r = post(ui, "/api/agent-gate", &img);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert!(v["systemMessage"].as_str().unwrap().contains("reading shot.png into a ~120k-token session"), "{v}");
    let r = post(ui, "/api/agent-gate", &img);
    assert!(r.starts_with("HTTP/1.1 204"), "IMG_RESIDENT dedupe: {r}");
    post(ui, "/api/hook-config", r#"{"cacheGuardEnabled":false}"#);
    let r = post(ui, "/api/agent-gate", &img);
    assert!(r.starts_with("HTTP/1.1 204"), "cache-guard off: {r}");

    // B8 (TRDD-RBBEX59R): the image cache-guard is governed by its OWN switch, not by Burn gate.
    // Gate OFF + guard OFF → 204 (the guard's switch still wins). Gate OFF + guard ON → the
    // IMG_RESIDENT warn (a fresh session id each time, so the per-session dedupe cannot mask a
    // missing warn). The runaway Agent launch stays 204 with the gate off (asserted above).
    let img_fresh = |sid: &str| {
        serde_json::json!({
            "hook_event_name": "PreToolUse", "tool_name": "Read", "session_id": sid,
            "transcript_path": tpath.to_string_lossy(), "tool_input": { "file_path": "/tmp/shot.png" }
        })
        .to_string()
    };
    post(ui, "/api/hook-config", r#"{"gateEnabled":false,"cacheGuardEnabled":false}"#);
    let r = post(ui, "/api/agent-gate", &img_fresh("sess-img-both-off"));
    assert!(r.starts_with("HTTP/1.1 204"), "gate off + cache-guard off: {r}");
    post(ui, "/api/hook-config", r#"{"cacheGuardEnabled":true}"#);
    let r = post(ui, "/api/agent-gate", &img_fresh("sess-img-gate-off"));
    assert!(r.starts_with("HTTP/1.1 200"), "gate off + cache-guard ON must still warn: {r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert!(v["systemMessage"].as_str().unwrap().contains("reading shot.png into a ~120k-token session"), "{v}");
    let r = post(ui, "/api/agent-gate", &quiet);
    assert!(r.starts_with("HTTP/1.1 204"), "gate off still silences the agent-launch gate: {r}");
    post(ui, "/api/hook-config", r#"{"gateEnabled":true,"cacheGuardEnabled":false}"#);

    // PostToolUse advisory: 8 own launches ≥ fanoutWarn2min → ONE in-band injection, then the
    // session+code dedupe → 204, then the advisor switch → 204.
    let post_ev = serde_json::json!({
        "hook_event_name": "PostToolUse", "tool_name": "Agent", "session_id": "sess-gate-1", "cwd": "/tmp/gate-proj"
    })
    .to_string();
    let r = post(ui, "/api/agent-gate", &post_ev);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["hookSpecificOutput"]["hookEventName"], "PostToolUse");
    let ctx = v["hookSpecificOutput"]["additionalContext"].as_str().unwrap();
    assert!(ctx.contains("8 agent launches from this project in the last 2min (explore)"), "{ctx}");
    let r = post(ui, "/api/agent-gate", &post_ev);
    assert!(r.starts_with("HTTP/1.1 204"), "advisory dedupe: {r}");
    post(ui, "/api/hook-config", r#"{"advisorEnabled":false}"#);
    let r = post(ui, "/api/agent-gate", &post_ev);
    assert!(r.starts_with("HTTP/1.1 204"), "advisor off: {r}");

    // The counters, on BOTH server-stats surfaces: 14 parsed checks (the malformed body never
    // built a state; +3 for the B8 gate-off image block), 1 deny, 4 warns (the fork-in-a-wave warn added by TRDD-3EZ6SJ2Z, the
    // downgraded deny, the image, the B8 gate-off image), 1 advisory. The +1 check / +1 warn over the pre-3EZ6SJ2Z tallies
    // (10/1/2/1) is the fork case above: its own assertions (200, no hookSpecificOutput, the count
    // and "This fork is allowed" in systemMessage) pass BEFORE this tally runs, so the extra counted
    // check is that call and not an uncounted 204 plus a regression elsewhere.
    let r = get(ui, "/api/server-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["gate"]["checks"], 14, "{}", v["gate"]);
    assert_eq!(v["gate"]["denies"], 1);
    assert_eq!(v["gate"]["warns"], 4);
    assert_eq!(v["gate"]["advisories"], 1);
    assert_eq!(v["persistence"]["gateChecks"], 14);
    assert_eq!(v["persistence"]["gateDenies"], 1);
    let _ = std::fs::remove_dir_all(&tdir);
}

/// Freeze rows 14–15 — the bodies admin routes over a real socket: export's combined
/// archive+store shape with skip-existing, its 400 guards, and purge's per-volume
/// verify-before-delete (the proven volume removed, the unproven one KEPT with named
/// failures, `.idx` sidecars always retained).
#[test]
fn bodies_export_and_purge_routes() {
    let (_otlp, ui, state) = start_servers();
    let data_dir = { state.lock().unwrap().data_dir.clone() };
    // Copy the committed TS-written archive fixture into this server's data dir — purge
    // DELETES volumes, so it must never point at the committed tree.
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodyarchive-tree/otel-bodies-archive");
    let arch = data_dir.join("otel-bodies-archive");
    std::fs::create_dir_all(&arch).unwrap();
    for e in std::fs::read_dir(&src).unwrap().flatten() {
        std::fs::copy(e.path(), arch.join(e.file_name())).unwrap();
    }
    // Seed the store with the JULY lumps (exact bytes + capture ts) plus ONE store-only body,
    // then FLUSH — the delete gate trusts only durable parquet. The AUGUST lump is deliberately
    // NOT ingested: its volume must be KEPT by purge with its failure named.
    let entries = agentlens_core::body_archive::list_archive_entries(&arch);
    let mut store = agentlens_store::open_store(&data_dir.join("store"), agentlens_store::DEFAULT_MEMORY_LIMIT, 4).unwrap();
    let mut july_ts = 0i64;
    for e in &entries {
        if !e.volume.to_string_lossy().ends_with("bodies-2026-07.wad") {
            continue;
        }
        let raw = String::from_utf8_lossy(&agentlens_core::body_archive::read_archive_entry(e).unwrap()).into_owned();
        july_ts = e.mtime_ms as i64;
        agentlens_store::ingest_body(&mut store, &e.name, &raw, july_ts).unwrap();
    }
    agentlens_store::ingest_body(&mut store, "dddd4444.request.json", "{\"store\":\"only\",\"note\":\"never archived\"}", july_ts).unwrap();
    agentlens_store::flush_detailed(&mut store).unwrap();
    drop(store);

    // TRDD-2HRA270Y F1: export opens the shared store itself, so an idle server (no bodies pass has run)
    // still exports the store half. Purge is not called before the pass: it would open the store and
    // then delete the July volume, which the rest of this test needs to see.
    // Removed first: a leftover dest from an earlier run would already hold the store file, and the
    // store half would then skip it (fromStore 0) for a reason unrelated to the store being opened.
    let unopened = std::env::temp_dir().join("al-bodies-export-unopened");
    let _ = std::fs::remove_dir_all(&unopened);
    let req0 = serde_json::json!({ "destDir": unopened.to_string_lossy() }).to_string();
    let r = post(ui, "/api/bodies/export", &req0);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert!(body_of(&r).contains("\"fromStore\":1"), "{r}");
    // A bodies pass over a non-empty bodies dir. The file is fresh (under the 10s age cutoff), so the
    // pass ingests nothing; the store is already open (the export opened it), so the pass only syncs it.
    // Retried because the pass skips its tick when another test holds the HEAVY slot.
    let bodies_dir = data_dir.join("otel-bodies");
    std::fs::create_dir_all(&bodies_dir).unwrap();
    std::fs::write(bodies_dir.join("eeee5555.request.json"), "{\"fresh\":true}").unwrap();
    for _ in 0..20 {
        agentlens_core::chores::bodies_pass(&state, agentlens_core::now_ms() as f64);
        if agentlens_core::chores::bodies_store_reader(&data_dir.join("store")).is_some() {
            break;
        }
    }
    assert!(agentlens_core::chores::bodies_store_reader(&data_dir.join("store")).is_some(), "the bodies pass must open the shared store");

    // Export guards: missing / relative destDir, and a destDir inside the archive.
    let r = post(ui, "/api/bodies/export", r#"{"sinceMs":0}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert!(body_of(&r).contains("destDir (absolute path) is required"));
    let r = post(ui, "/api/bodies/export", r#"{"destDir":"relative/x"}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    let inside = serde_json::json!({ "destDir": arch.join("sub").to_string_lossy() }).to_string();
    let r = post(ui, "/api/bodies/export", &inside);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert!(body_of(&r).contains("must not be inside the archive itself"));

    // The full export: 3 archive lumps + the 1 store-only body; the July bodies also live in
    // the store but their files exist by the time the store half runs → skip-existing keeps
    // fromStore at exactly 1.
    let dest = std::env::temp_dir().join(format!("al-bodies-export-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dest);
    let req = serde_json::json!({ "destDir": dest.to_string_lossy() }).to_string();
    let r = post(ui, "/api/bodies/export", &req);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["fromArchive"], 3, "{v}");
    assert_eq!(v["fromStore"], 1, "{v}");
    assert_eq!(v["files"], 4);
    assert_eq!(v["failed"], serde_json::json!([]));
    assert_eq!(v["destDir"].as_str().unwrap(), dest.to_string_lossy());
    let store_only = std::fs::read_to_string(dest.join("dddd4444.request.json")).unwrap();
    assert_eq!(store_only, "{\"store\":\"only\",\"note\":\"never archived\"}");
    let _ = std::fs::remove_dir_all(&dest);

    // Purge: July proven lump-by-lump → removed (bytes freed, .idx retained); August has no
    // store rows → kept, failures named, nothing deleted.
    let r = post(ui, "/api/bodies/purge", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["removed"], serde_json::json!(["bodies-2026-07.wad"]), "{v}");
    assert_eq!(v["kept"][0]["volume"], "bodies-2026-08.wad");
    assert_eq!(v["kept"][0]["entries"], 1);
    assert_eq!(v["kept"][0]["verified"], 0);
    assert_eq!(v["kept"][0]["failedSample"].as_array().unwrap().len(), 1);
    assert!(v["freedBytes"].as_u64().unwrap() > 0);
    assert!(!arch.join("bodies-2026-07.wad").exists(), "verified volume deleted");
    assert!(arch.join("bodies-2026-07.wad.idx").exists(), ".idx sidecar retained");
    assert!(arch.join("bodies-2026-08.wad").exists(), "unproven volume kept");
}

/// Freeze rows 19–21 — the instruction routes over a real socket: the bare-array responses,
/// the shared workspace 400, the advisor consuming BOTH the live summary and the workspace's
/// existing instruction text, and apply's allowlist + append (creating the file).
#[test]
fn instruction_routes_suggestions_files_and_apply() {
    let (_otlp, ui, state) = start_servers();
    let ws = std::env::temp_dir().join(format!("al-insws-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&ws);
    std::fs::create_dir_all(&ws).unwrap();
    let ws_s = ws.to_string_lossy().to_string();
    {
        // Five sessions in this workspace, all reading the same file → a 100% hot-file
        // suggestion once the advisor sees them through the live summary.
        let mut st = state.lock().unwrap();
        for i in 0..5 {
            st.put_log_session(serde_json::json!({
                "sessionId": format!("ins-{i}"), "source": "claude_code", "dataSource": "log",
                "workspace": ws_s, "startTime": "2026-08-20T06:00:00.000Z",
                "model": "claude-opus-5", "inputTokens": 1000, "cacheReadTokens": 0,
                "cacheCreateTokens": 0, "outputTokens": 1000,
                "filesRead": ["src/db/schema.ts"], "filesChanged": [],
                "userRequest": "add feature", "toolCounts": { "Bash": 1, "Read": 5 },
                "timeline": []
            }));
        }
    }
    // The shared 400 (missing / empty workspace), on both GET routes.
    for p in ["/api/instruction-suggestions", "/api/instruction-files?workspace=%20"] {
        let r = get(ui, p, "");
        assert!(r.starts_with("HTTP/1.1 400"), "{p}: {r}");
        assert!(body_of(&r).contains("workspace query param is required"));
    }
    let q = format!("/api/instruction-suggestions?workspace={}", ws_s.replace('/', "%2F"));
    let r = get(ui, &q, "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let arr = v.as_array().expect("bare array");
    assert_eq!(arr[0]["id"], "hot_file:src_db_schema_ts", "{v}");
    assert!(arr[0]["evidence"].as_str().unwrap().contains("5 of 5 sessions (100%)"));

    // Apply: field/allowlist 400s, then a real append that CREATES the file with the marker.
    let r = post(ui, "/api/instructions/apply", r#"{"workspace":"x"}"#);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    let bad = serde_json::json!({ "workspace": ws_s, "targetFile": "../evil.md", "appliedText": "t", "id": "i" }).to_string();
    let r = post(ui, "/api/instructions/apply", &bad);
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert!(body_of(&r).contains("recognized instruction file"));
    let ok = serde_json::json!({ "workspace": ws_s, "targetFile": "CLAUDE.md", "appliedText": "Always read `src/db/schema.ts` first.", "id": "hot_file:src_db_schema_ts" }).to_string();
    let r = post(ui, "/api/instructions/apply", &ok);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"ok":true}"#);
    let written = std::fs::read_to_string(ws.join("CLAUDE.md")).unwrap();
    assert!(written.contains("<!-- AgentLens suggestion applied "), "{written}");
    assert!(written.contains("id:hot_file:src_db_schema_ts -->\nAlways read `src/db/schema.ts` first.\n"), "{written}");

    // The advisor now sees the applied text through readAllInstructionContent → the mention
    // filter absorbs the suggestion (the whole feedback loop, end to end).
    let r = get(ui, &q, "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v, serde_json::json!([]), "applied text absorbs the suggestion");

    // instruction-files: CLAUDE.md now exists with content; the other two report their create
    // affordance (primary path, exists:false).
    let r = get(ui, &format!("/api/instruction-files?workspace={}", ws_s.replace('/', "%2F")), "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    let files = v.as_array().unwrap();
    assert_eq!(files.len(), 3);
    assert_eq!(files[0]["agent"], "claude_code");
    assert_eq!(files[0]["exists"], true);
    assert!(files[0]["content"].as_str().unwrap().contains("Always read"));
    assert_eq!(files[1]["exists"], false);
    assert_eq!(files[2]["relativePath"], "AGENTS.md");
    let _ = std::fs::remove_dir_all(&ws);
}

/// Freeze row 5 — POST /api/statusline-samples over a real socket: the object-only 400s, the
/// stream routing, the legacy hook-events divert landing in the SAME store, and the real
/// counters on both server-stats surfaces.
#[test]
fn statusline_samples_route_and_legacy_divert() {
    let (_otlp, ui, state) = start_servers();
    // Parse failure and non-object payloads → 400 {error}.
    let r = post(ui, "/api/statusline-samples", "{broken");
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    let r = post(ui, "/api/statusline-samples", "[1,2]");
    assert!(r.starts_with("HTTP/1.1 400"), "{r}");
    assert!(body_of(&r).contains("payload must be a JSON object"));
    // Main + subagent samples through the dedicated endpoint.
    let r = post(ui, "/api/statusline-samples", r#"{"session_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","model":{"id":"claude-opus-5"}}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert_eq!(body_of(&r), r#"{"ok":true}"#);
    let r = post(ui, "/api/statusline-samples", r#"{"statusline_stream":"subagent","session_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","tasks":[{"name":"x"}]}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    // The version-skew bridge: an older CLI posting the sample as a hook event must land in the
    // SAME store (routed answer frozen), or a skew would split the history in two.
    let r = post(ui, "/api/hook-events", r#"{"hook_event_name":"StatusLineSample","session_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    assert!(body_of(&r).contains("\"routed\":\"statusline\""), "{r}");
    let r = get(ui, "/api/server-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["persistence"]["statuslineSamples"], 3, "{}", v["persistence"]);
    assert_eq!(v["statusline"]["bufferedRows"], 3, "{}", v["statusline"]);
    assert_eq!(v["statusline"]["receivedSinceBoot"], 3);
    // Flush drains the buffer into the day's WAL — visible as walBytes on the next stats read.
    {
        let mut st = state.lock().unwrap();
        st.statusline.flush(None);
    }
    let r = get(ui, "/api/server-stats", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["statusline"]["bufferedRows"], 0);
    assert!(v["statusline"]["walBytes"].as_u64().unwrap() > 0, "{}", v["statusline"]);
}

/// Freeze rows 9 + 31 — cache-risk commands over a fixture home, and the scratch-file leaf's
/// realpath containment (the raw-string traversal MUST answer the containment refusal, never
/// file bytes — the UI is browser-reachable).
#[test]
fn cache_risk_commands_and_generated_file_routes() {
    let (_otlp, ui, state) = start_servers();
    // A fixture home whose .claude/projects tree holds one fresh command transcript.
    let home = std::env::temp_dir().join(format!("al-crc-home-{}", std::process::id()));
    let proj = home.join(".claude/projects/slug-x");
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(&proj).unwrap();
    let now = agentlens_core::now_ms();
    let iso = agentlens_core::summarize::helpers::iso_from_ms((now - 60_000) as f64);
    std::fs::write(
        proj.join("t.jsonl"),
        format!(
            "{{\"type\":\"user\",\"sessionId\":\"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa\",\"timestamp\":\"{iso}\",\"message\":{{\"role\":\"user\",\"content\":\"<command-name>/reload-plugins</command-name><command-args></command-args>\"}}}}\n"
        ),
    )
    .unwrap();
    {
        let mut st = state.lock().unwrap();
        st.log_env = agentlens_logscan::discovery::Env { home: home.clone(), ..agentlens_logscan::discovery::Env::from_process() };
    }
    let r = get(ui, "/api/cache-risk-commands", "");
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["windowHours"], 168, "{v}");
    assert_eq!(v["total"], 1);
    assert_eq!(v["truncated"], false);
    assert_eq!(v["byKind"], serde_json::json!({ "PLUGINS_RELOADED": 1 }));
    assert_eq!(v["commands"][0]["command"], "/reload-plugins");
    assert_eq!(v["commands"][0]["mutation"], "certain");
    assert!(v["commands"][0].get("args").is_none(), "empty args stays absent: {v}");
    // kinds filter excludes it; window param survives.
    let r = get(ui, "/api/cache-risk-commands?kinds=CLEAR&window=2", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["windowHours"], 2);
    assert_eq!(v["total"], 0);

    // generated-file: a real scratch file under /tmp/claude-<x>/ answers content; the
    // traversal-shaped path and a foreign path answer the containment refusal.
    let scratch = std::path::Path::new("/tmp").join(format!("claude-tst{}", std::process::id())).join("proj/sess");
    std::fs::create_dir_all(&scratch).unwrap();
    std::fs::write(scratch.join("out.txt"), "generated!").unwrap();
    let enc = |s: &str| s.replace('/', "%2F");
    let r = get(ui, &format!("/api/generated-file?path={}", enc(&scratch.join("out.txt").to_string_lossy())), "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["exists"], true, "{v}");
    assert_eq!(v["content"], "generated!");
    assert_eq!(v["truncated"], false);
    let traversal = format!("{}/../../../etc/hosts", scratch.to_string_lossy());
    let r = get(ui, &format!("/api/generated-file?path={}", enc(&traversal)), "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v["exists"], false, "realpath containment: {v}");
    assert!(v.get("content").is_none());
    let r = get(ui, "/api/generated-file?path=%2Fetc%2Fhosts", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&r)).unwrap();
    assert_eq!(v, serde_json::json!({ "exists": false, "error": "path not under a Claude scratch tree" }));
    let _ = std::fs::remove_dir_all(&home);
    let _ = std::fs::remove_dir_all(scratch.parent().unwrap().parent().unwrap());
}

/// Rows 36-37 over a real socket: the composition summary and the block drill.
///
/// The empty-session case is the one that matters most in practice — a session with no captured
/// raw bodies must serve an HONEST empty summary with a coverageNote, never an error and never a
/// spinner, because "lazy" means historical bodies legitimately are not indexed.
#[test]
fn composition_index_and_block_content_routes() {
    let (_otlp, ui, state) = start_servers();
    let bodies = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodies");
    {
        let mut st = state.lock().unwrap();
        st.bodies.record(
            "ui-comp",
            agentlens_core::call_body_registry::CallBodyPointer {
                kind: "request",
                body_ref: Some(bodies.join("comp.request.json").to_string_lossy().into_owned()),
                inline_body: None,
                request_id: None,
                span_id: Some("sp1".into()),
                model: None,
                query_source: None,
                ts: 1000,
                ..Default::default()
            },
        );
    }

    // 36 — a session WITH bodies.
    let body = body_of(&get(ui, "/api/composition-index/ui-comp", "")).to_owned();
    let v: serde_json::Value = serde_json::from_str(&body).expect("composition-index must be JSON");
    let s = &v["summary"];
    assert_eq!(s["sessionId"], "ui-comp");
    assert_eq!(s["callsTotal"], 1, "one recorded request pointer = one ref");
    assert!(s["peakCall"]["contextTokens"].as_f64().unwrap() > 0.0, "peak call must be populated: {s}");
    assert!(s.get("coverageNote").is_none(), "a session WITH bodies must carry no coverageNote: {s}");

    // 36 — an unknown session: honest empty summary, still 200.
    let body = body_of(&get(ui, "/api/composition-index/nobody-here", "")).to_owned();
    let v: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(v["summary"]["callsTotal"], 0);
    assert!(
        v["summary"]["coverageNote"].as_str().is_some_and(|n| n.contains("OTEL_LOG_RAW_API_BODIES")),
        "the empty state must SAY why it is empty and how to fix it: {v}"
    );

    // 37 — drill a real block.
    let body = body_of(&get(ui, "/api/block-content/ui-comp/1/0", "")).to_owned();
    let v: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(v["block"]["sessionId"], "ui-comp");
    assert_eq!(v["block"]["turn"], 1);
    assert_eq!(v["block"]["index"], 0);
    assert!(v["block"]["text"].is_string(), "a text block carries its content: {v}");

    // 37 — the IMAGE block: metadata + ref, and NO text key. Pointer-only is a privacy contract.
    let img = (0..12)
        .map(|i| {
            let b = body_of(&get(ui, &format!("/api/block-content/ui-comp/1/{i}"), "")).to_owned();
            serde_json::from_str::<serde_json::Value>(&b).unwrap()
        })
        .find(|v| v["block"]["isImage"] == serde_json::Value::Bool(true))
        .expect("the fixture body carries an image block");
    assert!(img["block"].get("text").is_none(), "image drill must NEVER carry text: {img}");
    assert!(img["block"]["bodyRef"].is_string(), "image drill still carries its ref: {img}");

    // 37 — the two DISTINCT not-found shapes, both 200 so a caller can tell them apart.
    let resp = get(ui, "/api/block-content/ui-comp/99/0", "");
    assert!(resp.starts_with("HTTP/1.1 200"), "a missing turn is 200, not an error: {resp}");
    let v: serde_json::Value = serde_json::from_str(body_of(&resp)).unwrap();
    assert!(v["block"]["message"].as_str().unwrap().contains("No raw body for call/turn 99"), "{v}");
    assert!(v["block"].get("blockIndex").is_none(), "the no-pointer shape carries NO blockIndex: {v}");

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/block-content/ui-comp/1/999", ""))).unwrap();
    assert_eq!(v["block"]["blockIndex"], 999, "the no-block shape DOES carry blockIndex: {v}");
    assert!(v["block"]["message"].as_str().unwrap().contains("No block 999 at turn 1"), "{v}");

    // 37 — a non-numeric turn is the ONLY 400 here.
    let resp = get(ui, "/api/block-content/ui-comp/abc/0", "");
    assert!(resp.starts_with("HTTP/1.1 400"), "a non-numeric turn must 400: {resp}");
    assert!(body_of(&resp).contains("bad sessionId/turn/blockIndex"));
}

/// Row 32 over a real socket. The `?parent=` fallback is the point: a fork has no log of its own,
/// and `{composition: null}` must stay a legitimate 200 answer rather than an error.
#[test]
fn composition_route_streams_the_transcript_and_honours_the_parent_fallback() {
    let (_otlp, ui, state) = start_servers();
    let home = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/claude-home");
    {
        // Clear the inherited env: this machine's real CLAUDE_CONFIG_DIR would otherwise point the
        // route at the developer's own transcripts.
        let mut st = state.lock().unwrap();
        st.log_env.vars.clear();
        st.log_env.vars.insert("CLAUDE_CONFIG_DIR".into(), home.to_string_lossy().into_owned());
    }

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/composition/comp-own", ""))).unwrap();
    let c = &v["composition"];
    assert_eq!(c["sessionId"], "comp-own");
    assert_eq!(c["estimated"], true);
    assert!(c["turns"].as_array().unwrap().len() >= 3, "the fixture transcript has three turns: {c}");
    assert!(c.get("reconstructedFrom").is_none(), "an own log is NOT tagged: {c}");

    // A fork: no own log, reconstructed from the parent named in ?parent=.
    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/composition/forky?parent=comp-parent", ""))).unwrap();
    assert_eq!(v["composition"]["reconstructedFrom"], "comp-parent");
    assert!(!v["composition"]["turns"].as_array().unwrap().is_empty());

    // No log, no parent → null composition, still 200.
    let resp = get(ui, "/api/composition/nothing-here", "");
    assert!(resp.starts_with("HTTP/1.1 200"), "a null composition is still 200: {resp}");
    let v: serde_json::Value = serde_json::from_str(body_of(&resp)).unwrap();
    assert!(v["composition"].is_null(), "{v}");
}

/// Row 33 over a real socket, including the per-step diff the UI's cache bars read.
#[test]
fn history_route_serves_steps_with_diffs_and_the_parent_fallback() {
    let (_otlp, ui, state) = start_servers();
    let home = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/claude-home");
    {
        let mut st = state.lock().unwrap();
        st.log_env.vars.clear();
        st.log_env.vars.insert("CLAUDE_CONFIG_DIR".into(), home.to_string_lossy().into_owned());
    }

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/history/hist-main", ""))).unwrap();
    let h = &v["history"];
    assert_eq!(h["sessionId"], "hist-main");
    let steps = h["steps"].as_array().unwrap();
    assert_eq!(steps.len(), 3, "a duplicate message.id must NOT open a fourth step: {h}");
    // The FIRST step has no baseline, so every block is "added" and nothing is "changed".
    assert!(steps[0]["diff"]["changed"].as_array().unwrap().is_empty(), "{}", steps[0]["diff"]);
    assert_eq!(
        steps[0]["diff"]["added"].as_array().unwrap().len(),
        steps[0]["blocks"].as_array().unwrap().len(),
        "first step: every block added"
    );
    // A later step must report real churn, or the diff overlay is useless.
    assert!(!steps[1]["diff"]["removed"].as_array().unwrap().is_empty(), "{}", steps[1]["diff"]);

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/history/forked?parent=hist-main", ""))).unwrap();
    assert_eq!(v["history"]["reconstructedFrom"], "hist-main");

    let resp = get(ui, "/api/history/nothing-here", "");
    assert!(resp.starts_with("HTTP/1.1 200"), "a null history is still 200: {resp}");
    assert!(serde_json::from_str::<serde_json::Value>(body_of(&resp)).unwrap()["history"].is_null());
}

/// Row 34 over a real socket: the narrative view, its tier split, and the parent fallback.
#[test]
fn conversation_route_serves_the_narrative_with_the_ttl_tier_split() {
    let (_otlp, ui, state) = start_servers();
    let home = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/claude-home");
    {
        let mut st = state.lock().unwrap();
        st.log_env.vars.clear();
        st.log_env.vars.insert("CLAUDE_CONFIG_DIR".into(), home.to_string_lossy().into_owned());
    }

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/conversation/conv-main", ""))).unwrap();
    let c = &v["conversation"];
    assert_eq!(c["sessionId"], "conv-main");
    assert_eq!(c["title"], "final title", "the LATEST ai-title wins: {c}");
    // The ephemeral 5m/1h split is the signal this parser exists for — 5m and 1h writes bill at
    // different rates, so losing the split makes cost attribution wrong, not just less detailed.
    assert_eq!(c["totals"]["usage"]["tier5m"], 10, "{}", c["totals"]);
    assert_eq!(c["totals"]["usage"]["tier1h"], 30, "{}", c["totals"]);
    assert!(!c["compactions"].as_array().unwrap().is_empty(), "compact_boundary records are harvested: {c}");

    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/conversation/forked?parent=conv-main", ""))).unwrap();
    assert_eq!(v["conversation"]["reconstructedFrom"], "conv-main");

    let resp = get(ui, "/api/conversation/nothing-here", "");
    assert!(resp.starts_with("HTTP/1.1 200"), "a null conversation is still 200: {resp}");
    assert!(serde_json::from_str::<serde_json::Value>(body_of(&resp)).unwrap()["conversation"].is_null());
}

/// Row 35 over a real socket — the LAST HTTP row. Also pins the TRDD-BURNWDGT account backfill,
/// which is the reason this route writes to state at all.
#[test]
fn callcontext_route_resolves_a_body_and_backfills_the_account() {
    let (_otlp, ui, state) = start_servers();
    let bodies = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodies");
    {
        let mut st = state.lock().unwrap();
        st.bodies.record(
            "cc-sess",
            agentlens_core::call_body_registry::CallBodyPointer {
                kind: "request",
                body_ref: Some(bodies.join("cc-model.request.json").to_string_lossy().into_owned()),
                inline_body: None,
                request_id: Some("req-ptr".into()),
                span_id: Some("sp-1".into()),
                model: None,
                query_source: None,
                ts: 1,
                ..Default::default()
            },
        );
        assert!(st.accounts.account_for("cc-sess").is_none(), "account is unknown before the drill");
    }

    // /:sessionId/:requestId — the sel requestId wins over the pointer's.
    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/callcontext/cc-sess/req-sel", ""))).unwrap();
    let c = &v["callContext"];
    assert_eq!(c["sessionId"], "cc-sess", "sessionId is OVERWRITTEN with the requested one: {c}");
    assert_eq!(c["requestId"], "req-sel");
    assert!(!c["blocks"].as_array().unwrap().is_empty(), "{c}");

    // The backfill makes account attribution work for sessions whose OTEL events never carried it.
    {
        let st = state.lock().unwrap();
        assert_eq!(st.accounts.account_for("cc-sess"), Some("cc-acct"), "the drill must backfill the account");
    }

    // ?span= selects the same pointer, and with no sel requestId the POINTER's is used.
    let v: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/callcontext/cc-sess?span=sp-1", ""))).unwrap();
    assert_eq!(v["callContext"]["requestId"], "req-ptr");

    // An unknown session is a null context on a 200 — "not captured" is an answer, not an error.
    let resp = get(ui, "/api/callcontext/no-such-session", "");
    assert!(resp.starts_with("HTTP/1.1 200"), "{resp}");
    assert!(serde_json::from_str::<serde_json::Value>(body_of(&resp)).unwrap()["callContext"].is_null());
}

/// P4x — the MCP endpoint. tools/list must serve all 53 FROZEN schemas byte-identically to the TS
/// (they are generated from it, not transcribed); a tool that does not exist must be a DIFFERENT
/// error from one that is merely unported; and — since P4x.2d completed the surface — no real tool
/// may answer "not yet implemented" any more.
#[test]
fn mcp_endpoint_serves_the_frozen_tool_schemas_and_implements_every_one() {
    let (_otlp, ui, _state) = start_servers();
    let rpc = |method: &str, params: &str| -> serde_json::Value {
        let body = format!(r#"{{"jsonrpc":"2.0","id":1,"method":"{method}","params":{params}}}"#);
        serde_json::from_str(body_of(&post(ui, "/mcp", &body))).expect("mcp must answer JSON")
    };

    let init = rpc("initialize", "{}");
    assert_eq!(init["result"]["protocolVersion"], "2024-11-05", "{init}");

    let listed = rpc("tools/list", "{}");
    let tools = listed["result"]["tools"].as_array().expect("tools array");
    assert_eq!(tools.len(), 53, "the frozen surface is 53 tools");
    // Compare against the generated asset itself: the schemas must cross the wire unchanged.
    let asset: serde_json::Value =
        serde_json::from_str(include_str!("../assets/mcp-tools.json")).unwrap();
    assert_eq!(&listed["result"], &asset, "tools/list must serve the generated asset VERBATIM");
    assert!(
        tools.iter().all(|t| t.get("name").is_some() && t.get("inputSchema").is_some()),
        "every tool carries a name and an inputSchema"
    );

    // THE SWAP-A-NAME ERA IS OVER: all 53 tools are ported, so there is no unported tool left to
    // name here. This assertion used to pick one from the bottom of the remaining list (it named
    // `get_recent_sessions`, then `compare_configs`) and had to be re-pointed on every port. Its
    // successor is the stronger claim the completed surface allows: NO tool answers "not yet
    // implemented" any more.
    //
    // The two named below are the last two ported (TRDD-DMWOBWFH P4x.2d) and are checked
    // individually because their dispatch arms have no other end-to-end coverage — the parity
    // suites exercise the ENGINES, not the tools/call wiring or the argument names it reads.
    // `run_diagnostics_sql` with no arguments is the list-presets path: it touches no database and
    // no disk, so it is a real round-trip that costs nothing.
    let listed_presets = rpc("tools/call", r#"{"name":"run_diagnostics_sql","arguments":{}}"#);
    assert!(listed_presets.get("error").is_none(), "run_diagnostics_sql errored: {listed_presets}");
    let text = listed_presets["result"]["content"][0]["text"].as_str().unwrap_or("");
    assert!(
        text.contains("worst_configs_by_cache_creation") && text.contains("\"mode\":\"list\""),
        "run_diagnostics_sql did not answer with the preset library: {text}"
    );

    // compare_configs runs the indexer first, so it may legitimately answer dbAvailable:false on an
    // empty fixture data dir — what it must NEVER answer is "not yet implemented".
    for name in ["compare_configs", "run_diagnostics_sql"] {
        let called = rpc("tools/call", &format!(r#"{{"name":"{name}","arguments":{{}}}}"#));
        let msg = called["error"]["message"].as_str().unwrap_or("");
        assert!(!msg.contains("not yet implemented"), "{name} is still unported: {called}");
    }

    // A tool that does not exist at all is a DIFFERENT error — the caller must be able to tell
    // "you typo'd" from "we have not ported that yet".
    let bogus = rpc("tools/call", r#"{"name":"no_such_tool","arguments":{}}"#);
    assert!(bogus["error"]["message"].as_str().unwrap_or("").contains("unknown tool"), "{bogus}");

    let bad = rpc("nope/nope", "{}");
    assert_eq!(bad["error"]["code"], -32601, "{bad}");
}

/// P4x.2 — the first real MCP tool end-to-end: schema → dispatch → engine → shaper → envelope.
#[test]
fn mcp_get_call_context_tool_answers_through_the_full_chain() {
    let (_otlp, ui, state) = start_servers();
    let bodies = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodies");
    {
        let mut st = state.lock().unwrap();
        st.bodies.record(
            "mcp-sess",
            agentlens_core::call_body_registry::CallBodyPointer {
                kind: "request",
                body_ref: Some(bodies.join("cc-model.request.json").to_string_lossy().into_owned()),
                inline_body: None,
                request_id: Some("req-ptr".into()),
                span_id: None,
                model: None,
                query_source: None,
                ts: 1,
                ..Default::default()
            },
        );
    }
    let call = |args: &str| -> serde_json::Value {
        let body = format!(r#"{{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{{"name":"get_call_context","arguments":{args}}}}}"#);
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        // The CLI unwraps content[0].text and JSON-parses it — do exactly that.
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("no content text: {env}"));
        serde_json::from_str(text).unwrap()
    };

    let p = call(r#"{"sessionId":"mcp-sess"}"#);
    assert_eq!(p["sessionId"], "mcp-sess");
    assert_eq!(p["requestId"], "req-ptr", "the pointer's requestId is used when none was asked for");
    assert_eq!(p["estimated"], true);
    assert!(p["blockCount"].as_u64().unwrap() > 0, "{p}");
    assert!(p["blocks"][0].get("tokenSource").is_none(), "the tool projection drops tokenSource: {p}");

    // A session with no captured body gets the HONEST message, not an error and not empty blocks.
    let p = call(r#"{"sessionId":"ghost","requestId":"r9"}"#);
    assert_eq!(p["requestId"], "r9", "the caller's own ids come back: {p}");
    assert!(p["message"].as_str().unwrap_or("").contains("not captured"), "{p}");
    assert!(p.get("blocks").is_none(), "the no-body shape carries no blocks at all: {p}");
}

/// `get_burn_status` must serve the LABELLED status, NOT the enriched one — enrich adds
/// `currentAccount` + `residentBlobs`, which belong to the HTTP row-24 payload only. Reusing enrich
/// here because it is "the burn status function" would ship two fields this tool never had, so the
/// difference is asserted directly against the HTTP route's own body.
#[test]
fn mcp_get_burn_status_serves_the_labelled_not_the_enriched_status() {
    let (_otlp, ui, state) = start_servers();
    let fixtures = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.burn.vars.clear();
        st.burn.set_home_dir(fixtures.join("ttl-home-a"));
        st.put_log_session(serde_json::json!({
            "sessionId": "burn-mcp", "source": "claude_code", "dataSource": "log",
            "startTime": iso(60_000), "accountId": "acct-aaaa",
            "timeline": [{ "type": "api_request", "timestamp": iso(30_000), "spanId": "b1",
                "costUsd": 0.2, "inputTokens": 100, "outputTokens": 20,
                "cacheReadTokens": 1000, "cacheCreateTokens": 50 }]
        }));
    }
    let body = r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_burn_status","arguments":{}}}"#;
    let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", body))).unwrap();
    let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
    let tool: serde_json::Value = serde_json::from_str(text).unwrap();

    assert!(tool["accountWindows"].is_array(), "the labelled status keeps its windows: {tool}");
    for w in tool["accountWindows"].as_array().unwrap() {
        assert!(w["accountLabel"].is_string(), "every window is labelled: {w}");
    }
    assert!(tool.get("currentAccount").is_none(), "enrich-only field must NOT appear: {tool}");
    assert!(tool.get("residentBlobs").is_none(), "enrich-only field must NOT appear: {tool}");

    // The HTTP route DOES carry them — proving the two payloads are genuinely different rather
    // than both missing the fields for some unrelated reason.
    let http: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/burn-status", ""))).unwrap();
    assert!(http.get("currentAccount").is_some(), "row 24 carries currentAccount: {http}");
}

/// `get_session_status` resolves ONE session and answers about it. Both selectors are exercised
/// because they take different arms of `resolveSession`, and the no-match arm is asserted to be a
/// `{message, matchedBy:'none'}` OBJECT — not a JSON-RPC error: a caller who mistypes a session id
/// deserves an answer, and turning it into an error would make the tool unusable for probing.
#[test]
fn mcp_get_session_status_resolves_by_id_and_by_workspace() {
    let (_otlp, ui, state) = start_servers();
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.put_log_session(serde_json::json!({
            "sessionId": "sess-status-1", "source": "claude_code", "dataSource": "log",
            "startTime": iso(120_000), "workspace": "/ws/status", "model": "claude-opus-5",
            "timeline": [{ "type": "api_request", "timestamp": iso(30_000), "spanId": "s1",
                "costUsd": 0.3, "inputTokens": 100, "outputTokens": 20,
                "cacheReadTokens": 2000, "cacheCreateTokens": 100 }]
        }));
    }
    let call = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{{"name":"get_session_status","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    // `matchedBy` is asserted alongside the id: the two selectors must reach the session by
    // DIFFERENT arms of resolveSession, and a workspace lookup that silently fell through to
    // "newest session" would still return the right id here while answering the wrong question.
    let by_id = call(r#"{"sessionId":"sess-status-1"}"#);
    assert_eq!(by_id["resolved"]["sessionId"], "sess-status-1", "{by_id}");
    assert_eq!(by_id["resolved"]["matchedBy"], "sessionId", "{by_id}");
    let by_ws = call(r#"{"workspace":"/ws/status"}"#);
    assert_eq!(by_ws["resolved"]["sessionId"], "sess-status-1", "{by_ws}");
    assert_eq!(by_ws["resolved"]["matchedBy"], "workspace-recent", "{by_ws}");

    let miss = call(r#"{"sessionId":"nope"}"#);
    assert_eq!(miss["matchedBy"], "none", "a miss is an ANSWER, not an error: {miss}");
    assert!(miss["message"].as_str().unwrap().contains("nope"), "the message names what was asked for: {miss}");
}

/// `get_window_budget` labels the per-account windows and keeps the POOLED `machineWide` beside
/// them. The pooled view answers "how full is this machine's window", which is the question people
/// actually ask; dropping it because the per-account windows look more precise would silently
/// change what the tool reports.
#[test]
fn mcp_get_window_budget_labels_accounts_and_keeps_the_pooled_window() {
    let (_otlp, ui, state) = start_servers();
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.burn.vars.clear();
        for (sid, acct) in [("wb-a", "acct-aaaa1111"), ("wb-b", "acct-bbbb2222")] {
            st.put_log_session(serde_json::json!({
                "sessionId": sid, "source": "claude_code", "dataSource": "log",
                "startTime": iso(120_000), "accountId": acct,
                "timeline": [{ "type": "api_request", "timestamp": iso(30_000), "spanId": sid,
                    "costUsd": 0.2, "inputTokens": 100, "outputTokens": 20,
                    "cacheReadTokens": 1000, "cacheCreateTokens": 50 }]
            }));
        }
    }
    // Two modes, because the wire has two: `verbosity:"full"` is the untouched payload, and the
    // default is whatever `leanify` makes of it. Asserting structure against the default would be
    // asserting the SHAPER's behaviour by accident.
    let call = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{{"name":"get_window_budget","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };
    let full = |args: &str| -> serde_json::Value {
        let inner = args.trim_start_matches('{').trim_end_matches('}');
        let sep = if inner.trim().is_empty() { "" } else { "," };
        call(&format!(r#"{{"verbosity":"full"{sep}{inner}}}"#))
    };

    let all = full("{}");
    let accounts = all["accounts"].as_array().unwrap();
    assert_eq!(accounts.len(), 2, "{all}");
    for w in accounts {
        assert!(w["accountLabel"].is_string(), "every window is labelled: {w}");
    }
    assert!(all["machineWide"]["fiveHour"].is_object(), "the pooled window survives: {all}");
    assert!(all.get("message").is_none(), "an unfiltered call is not an empty-match: {all}");

    let one = full(r#"{"accountId":"acct-aaaa1111"}"#);
    assert_eq!(one["accounts"].as_array().unwrap().len(), 1, "{one}");
    let ghost = full(r#"{"accountId":"acct-ghost"}"#);
    assert!(ghost["accounts"].as_array().unwrap().is_empty(), "{ghost}");
    assert!(ghost["message"].as_str().unwrap().contains("acct-ghost"), "{ghost}");

    // In the DEFAULT (lean) mode an EMPTY array is dropped entirely — shapeGeneric skips
    // zero-length arrays — so `accounts` vanishes and the message is the caller's only signal that
    // the filter matched nothing. That is not a defect of the shaper; it is why the message exists.
    let ghost_lean = call(r#"{"accountId":"acct-ghost"}"#);
    assert!(ghost_lean.get("accounts").is_none(), "an empty array is dropped by the shaper: {ghost_lean}");
    assert!(ghost_lean["message"].as_str().unwrap().contains("acct-ghost"), "so the message carries it: {ghost_lean}");
}

/// `check_burn_risk` is a pass-through of the six-row risk report, and the two threshold args are
/// the only place they are caller-settable. The FLOOR is what is asserted: `checkBurnRisk` clamps
/// fanout to >=2 and the spike to >=10k, so a caller cannot switch a row off by passing 0 — which
/// is exactly what a "let me quiet this alert" argument would try.
#[test]
fn mcp_check_burn_risk_serves_the_report_and_floors_the_thresholds() {
    let (_otlp, ui, _state) = start_servers();
    let call = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{{"name":"check_burn_risk","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    let dflt = call(r#"{"verbosity":"full"}"#);
    assert!(dflt["risks"].is_array(), "the report IS the payload: {dflt}");
    let fanout = |r: &serde_json::Value| -> f64 {
        r["risks"].as_array().unwrap().iter()
            .find(|x| x["code"] == "FANOUT_BURST")
            .and_then(|x| x["evidence"]["threshold"].as_f64())
            .unwrap_or_else(|| panic!("no FANOUT_BURST row: {r}"))
    };
    assert_eq!(fanout(&dflt), 5.0, "the TS default");
    assert_eq!(fanout(&call(r#"{"verbosity":"full","fanoutThreshold":12}"#)), 12.0, "a caller may RAISE it");
    assert_eq!(fanout(&call(r#"{"verbosity":"full","fanoutThreshold":0}"#)), 2.0, "but 0 floors to 2 — a row cannot be switched off");

    // Every row is present whether or not it fired: an inactive row states the quiet measurement,
    // so "no risk" is never confused with "no feed".
    assert_eq!(dflt["risks"].as_array().unwrap().len(), 6, "{dflt}");

    // And on the DEFAULT wire the token-economy shaper cuts the six rows to five — DISCLOSING it.
    // This is what every MCP caller actually receives, so it is asserted here rather than assumed:
    // the Rust core served these payloads raw until the choke point landed.
    let lean = call("{}");
    assert_eq!(lean["risks"].as_array().unwrap().len(), 5, "{lean}");
    assert!(
        lean["_truncated"].as_array().unwrap().iter().any(|n| n.as_str().is_some_and(|s| s.contains("showing top 5 of 6 risks"))),
        "the cut is never silent: {lean}"
    );
}

/// `get_lifecycle_events` must make "quiet" and "hooks never installed" TELLABLE APART over the
/// wire — a bare empty list reads the same for both, and only one of them means nothing happened.
#[test]
fn mcp_get_lifecycle_events_distinguishes_quiet_from_uninstalled() {
    let (_otlp, ui, state) = start_servers();
    let dir = {
        let st = state.lock().unwrap();
        st.data_dir.join("hook-events")
    };
    let call = || -> serde_json::Value {
        let body = r#"{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"get_lifecycle_events","arguments":{}}}"#;
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    // No store yet: the note names the directory and the command that creates it.
    let missing = call();
    assert_eq!(missing["dirExists"], false, "{missing}");
    let note = missing["note"].as_str().unwrap_or_else(|| panic!("{missing}"));
    assert!(note.contains(&dir.to_string_lossy().to_string()), "the note names the dir: {note}");
    assert!(note.contains("--install-hooks"), "and the command that fixes it: {note}");

    // Store present but empty: same empty list, NO note.
    std::fs::create_dir_all(&dir).unwrap();
    let quiet = call();
    assert_eq!(quiet["dirExists"], true, "{quiet}");
    assert_eq!(quiet["count"], missing["count"], "both empty — the count cannot be the discriminator");
    assert!(quiet.get("note").is_none(), "an installed-but-quiet store explains nothing: {quiet}");
}

/// `get_account_status` over the wire, and — the part worth a socket test — the two places it
/// refuses to guess. `all: true` is a DIFFERENT question (the on-disk roster, which works with the
/// server cold) and is not ported, so it says so by name instead of quietly answering the singular
/// one. And with the statusline reader unported there is no `cc-rate-limits` source available, so
/// `windowSource` must report `calibrated`/`none` rather than claiming an authority it lacks.
#[test]
fn mcp_get_account_status_answers_and_refuses_to_guess() {
    let (_otlp, ui, state) = start_servers();
    let fixtures = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.burn.vars.clear();
        st.burn.set_home_dir(fixtures.join("ttl-home-a"));
        st.put_log_session(serde_json::json!({
            "sessionId": "acct-status-1", "source": "claude_code", "dataSource": "log",
            "startTime": iso(120_000), "accountId": "acct-aaaa",
            "timeline": [{ "type": "api_request", "timestamp": iso(30_000), "spanId": "a1",
                "costUsd": 0.2, "inputTokens": 100, "outputTokens": 20,
                "cacheReadTokens": 1000, "cacheCreateTokens": 50 }]
        }));
    }
    let raw = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":11,"method":"tools/call","params":{{"name":"get_account_status","arguments":{args}}}}}"#
        );
        serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap()
    };
    let call = |args: &str| -> serde_json::Value {
        let env = raw(args);
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    let st = call(r#"{"verbosity":"full"}"#);
    assert!(st["summary"].as_str().is_some_and(|s| s.contains("cache TTL")), "the one-line digest: {st}");
    assert!(st["cacheTtl"]["minutes"].is_number(), "{st}");
    let src = st["usageWindows"]["windowSource"].as_str().unwrap_or_else(|| panic!("{st}"));
    assert!(
        src == "calibrated" || src == "calibrated-exceeded" || src == "none",
        "with the statusline reader unported there is no cc-rate-limits authority to claim, got {src}: {st}"
    );

    // `all: true` is not ported — an ERROR that names it, never the singular answer in disguise.
    let all = raw(r#"{"all":true}"#);
    assert!(all["error"].is_object(), "{all}");
    let msg = all["error"]["message"].as_str().unwrap();
    assert!(msg.contains("all: true"), "the error names WHICH form is missing: {msg}");
}

/// `get_block_content` and `GET /api/block-content/` must be the SAME answer — they share one
/// resolver precisely so they cannot fork. The test compares the two payloads field-for-field
/// rather than asserting the MCP one in isolation, because "both are plausible" is exactly how two
/// copies of a shaper drift apart.
///
/// The IMAGE case is the one with a contract behind it: metadata + a ref, NEVER the base64 bytes.
/// A drill that pasted the blob would put a multi-MB image into the caller's transcript, re-sent on
/// every later turn.
#[test]
fn mcp_get_block_content_matches_the_http_route_and_never_ships_image_bytes() {
    let (_otlp, ui, state) = start_servers();
    let bodies = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodies");
    {
        let mut st = state.lock().unwrap();
        st.bodies.record(
            "blk-mcp",
            agentlens_core::call_body_registry::CallBodyPointer {
                kind: "request",
                body_ref: Some(bodies.join("comp.request.json").to_string_lossy().into_owned()),
                inline_body: None,
                request_id: None,
                span_id: Some("sp1".into()),
                model: None,
                query_source: None,
                ts: 1000,
                ..Default::default()
            },
        );
    }
    let call = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{{"name":"get_block_content","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    let tool = call(r#"{"verbosity":"full","sessionId":"blk-mcp","turn":1,"blockIndex":0}"#);
    let http: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/block-content/blk-mcp/1/0", ""))).unwrap();
    assert_eq!(tool, http["block"], "one resolver, one answer");
    assert!(tool["text"].is_string(), "a text block carries its content: {tool}");

    // The two message branches are DISTINCT facts and must stay tellable apart.
    let no_body = call(r#"{"verbosity":"full","sessionId":"blk-mcp","turn":99,"blockIndex":0}"#);
    assert!(no_body["message"].as_str().unwrap().contains("No raw body"), "{no_body}");
    assert!(no_body.get("blockIndex").is_none(), "a missing TURN cannot name a block index: {no_body}");
    let no_block = call(r#"{"verbosity":"full","sessionId":"blk-mcp","turn":1,"blockIndex":999}"#);
    assert!(no_block["message"].as_str().unwrap().contains("No block 999"), "{no_block}");
    assert_eq!(no_block["blockIndex"], 999, "a bad INDEX names the index: {no_block}");

    // Pointer-only: find an image block and prove no base64 crosses the wire.
    let mut saw_image = false;
    for i in 0..12 {
        let b = call(&format!(r#"{{"verbosity":"full","sessionId":"blk-mcp","turn":1,"blockIndex":{i}}}"#));
        if b["kind"] == "image" {
            saw_image = true;
            assert!(b.get("text").is_none(), "an image never carries its bytes: {b}");
            assert!(b["bodyRef"].is_string() || b["ref"].is_string(), "it carries a REF instead: {b}");
        }
    }
    assert!(saw_image, "the fixture must contain an image block or this proves nothing");
}

/// The three SCOPED composition tools, plus the fix they exposed: the row-36 route was building
/// compositions with NO project hint, so every `project` read "unknown" and every project-scoped
/// query matched nothing while still answering 200. The test asserts the project is the session's
/// real workspace, which is the only thing that makes the scope filter mean anything.
#[test]
fn mcp_scoped_composition_tools_resolve_the_project_and_report_coverage() {
    let (_otlp, ui, state) = start_servers();
    let bodies = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/bodies");
    let now = agentlens_core::now_ms();
    {
        let mut st = state.lock().unwrap();
        st.bodies.record(
            "scope-a",
            agentlens_core::call_body_registry::CallBodyPointer {
                kind: "request",
                body_ref: Some(bodies.join("comp.request.json").to_string_lossy().into_owned()),
                inline_body: None,
                request_id: None,
                span_id: Some("sp1".into()),
                model: None,
                query_source: None,
                ts: 1000,
                ..Default::default()
            },
        );
        // The card is what carries the workspace — without it there is no project to resolve.
        st.put_log_session(serde_json::json!({
            "sessionId": "scope-a", "source": "claude_code", "dataSource": "log",
            "startTime": agentlens_core::summarize::helpers::iso_from_ms((now - 60_000) as f64),
            "workspace": "/ws/scoped",
        }));
    }
    let call = |tool: &str, args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":13,"method":"tools/call","params":{{"name":"{tool}","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    // THE FIX: the composition's project is the session's workspace, not "unknown".
    let http: serde_json::Value = serde_json::from_str(body_of(&get(ui, "/api/composition-index/scope-a", ""))).unwrap();
    assert_eq!(http["summary"]["project"], "/ws/scoped", "row 36 must resolve the project: {http}");

    // …which is what makes a PROJECT-scoped query match at all.
    let q = call("query_context_blocks", r#"{"verbosity":"full","project":"/ws/scoped","groupBy":"project"}"#);
    assert_eq!(q["coverage"]["sessionsMatched"], 1, "the project scope matches by resolved project: {q}");
    assert_eq!(q["groups"][0]["key"], "/ws/scoped", "{q}");
    // The echoed `filter` describes the BLOCK filter — it must not carry the transport args.
    assert!(q["filter"].get("verbosity").is_none(), "verbosity is not part of the filter: {q}");
    assert!(q["filter"].get("groupBy").is_none(), "groupBy has its own field: {q}");
    assert_eq!(q["filter"]["project"], "/ws/scoped");

    // Coverage is present and honest on all three.
    for (tool, args) in [
        ("get_image_report", r#"{"verbosity":"full"}"#),
        ("find_resident_blobs", r#"{"verbosity":"full"}"#),
        ("query_context_blocks", r#"{"verbosity":"full"}"#),
    ] {
        let v = call(tool, args);
        assert_eq!(v["coverage"]["complete"], true, "{tool}: {v}");
        assert_eq!(v["coverage"]["scanCap"], 25, "{tool}: {v}");
    }

    // A scope that matches nothing is an EMPTY answer with honest coverage, never an error.
    let none = call("get_image_report", r#"{"verbosity":"full","scope":"no-such-project"}"#);
    assert_eq!(none["totalImageSessions"], 0, "{none}");
    assert_eq!(none["coverage"]["sessionsMatched"], 0, "{none}");
    assert_eq!(none["scope"], "no-such-project", "the scope is echoed so the caller sees what was asked: {none}");
}

/// `get_recent_sessions` is WRAPPED with the collector's downtime gaps (TRDD-PJC8N1HO). The shape
/// was a bare array before, and the bare form is what made telemetry loss invisible: a gap reads as
/// a quiet period unless the payload says a gap was there. The test asserts the wrapper, because
/// unwrapping it back to an array is the obvious "simplification".
#[test]
fn mcp_get_recent_sessions_wraps_the_list_with_collector_gaps() {
    let (_otlp, ui, state) = start_servers();
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.put_log_session(serde_json::json!({
            "sessionId": "recent-1", "source": "claude_code", "dataSource": "log",
            "startTime": iso(120_000), "workspace": "/ws/recent", "model": "claude-opus-5",
            "totalLlmCalls": 3, "inputTokens": 100, "outputTokens": 20,
            "cacheReadTokens": 2000, "cacheCreateTokens": 100, "cacheHitRate": 0.9,
            "toolCounts": { "Bash": 3, "Read": 1 },
        }));
    }
    let call = |tool: &str, args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":14,"method":"tools/call","params":{{"name":"{tool}","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    let r = call("get_recent_sessions", r#"{"verbosity":"full"}"#);
    assert!(r["sessions"].is_array(), "the list is WRAPPED, not returned bare: {r}");
    assert!(r["collectorGaps"].is_array(), "and the downtime gaps ride with it: {r}");
    assert_eq!(r["sessions"][0]["sessionId"], "recent-1", "{r}");
    assert_eq!(r["sessions"][0]["agent"], "claude_code", "the field is `agent`, not `source`: {r}");

    let p = call("get_workspace_patterns", r#"{"verbosity":"full"}"#);
    assert_eq!(p["sessionCount"], 1, "{p}");
    assert_eq!(p["cacheMeasuredSessions"], 1, "a real session backs the SLI: {p}");
    assert!(p["avgCacheHitRate"].as_str().unwrap().ends_with('%'), "the rate is a STRING with a %: {p}");
    assert_eq!(p["topTools"][0]["tool"], "Bash", "{p}");
}

/// `get_session_detail` over the wire, through the SHARED resolveSessionCard — the same
/// reparse-on-demand + OTEL graft row 30 uses, extracted precisely so the tool and the route cannot
/// serve two different timelines for one session.
#[test]
fn mcp_get_session_detail_serves_the_resolved_card() {
    let (_otlp, ui, state) = start_servers();
    let now = agentlens_core::now_ms();
    let iso = |off: i64| agentlens_core::summarize::helpers::iso_from_ms((now - off) as f64);
    {
        let mut st = state.lock().unwrap();
        st.put_log_session(serde_json::json!({
            "sessionId": "detail-live", "source": "claude_code", "dataSource": "log",
            "startTime": iso(600_000), "workspace": "/ws/detail", "model": "claude-opus-5",
            "totalLlmCalls": 2, "inputTokens": 300, "outputTokens": 60,
            "cacheReadTokens": 12_000, "cacheCreateTokens": 800, "cacheHitRate": 0.94,
            "errors": 0, "outcome": "ok", "userRequest": "live detail",
            "timeline": [
                { "type": "llm", "label": "t1", "durationMs": 500, "turn": 1,
                  "inputTokens": 100, "cacheReadTokens": 6000, "cacheCreateTokens": 400, "outputTokens": 30 },
                { "type": "llm", "label": "t2", "durationMs": 400, "turn": 2,
                  "inputTokens": 200, "cacheReadTokens": 6000, "cacheCreateTokens": 400, "outputTokens": 30 },
            ],
        }));
    }
    let call = |args: &str| -> serde_json::Value {
        let body = format!(
            r#"{{"jsonrpc":"2.0","id":15,"method":"tools/call","params":{{"name":"get_session_detail","arguments":{args}}}}}"#
        );
        let env: serde_json::Value = serde_json::from_str(body_of(&post(ui, "/mcp", &body))).unwrap();
        let text = env["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{env}"));
        serde_json::from_str(text).unwrap()
    };

    let d = call(r#"{"verbosity":"full","sessionId":"detail-live"}"#);
    assert_eq!(d["sessionId"], "detail-live", "{d}");
    assert_eq!(d["perTurnCacheSplit"].as_array().unwrap().len(), 2, "{d}");
    assert_eq!(d["perTurnCacheSplit"][0]["hitPct"], 94, "6000/(6000+400): {d}");
    assert_eq!(d["timeline"].as_array().unwrap().len(), 2, "{d}");
    // No transcript on disk → compositionSummary is NULL (not []) — an OTEL-only session genuinely
    // has nothing to aggregate, and [] would read as "we looked and it was empty".
    assert!(d["compositionSummary"].is_null(), "{d}");
    assert!(d["subAgents"].is_null(), "no children: {d}");

    let miss = call(r#"{"verbosity":"full","sessionId":"ghost"}"#);
    assert!(miss["error"].as_str().unwrap().contains("ghost"), "{miss}");
}

/// A 1h-tagged card's `cost_usd` must bill its cache-write bucket at the 1h rate, not fold it
/// silently into the 5m rate (TRDD-<pending>). `session_cost` (mcp_tools.rs) used to hand
/// `calc_token_cost_usd` a hardcoded `0.0` for the 1h argument regardless of how the card's own
/// `cacheCreate1hTokens` read — this pins that the persisted field is now actually read.
#[test]
fn get_session_detail_bills_the_1h_cache_write_tier() {
    let make = |cache_create_1h: f64| {
        serde_json::json!({
            "sessionId": "tier-1h", "model": "claude-opus-5-5",
            "inputTokens": 500.0, "outputTokens": 200.0,
            "cacheReadTokens": 10_000.0, "cacheCreateTokens": 2_000.0,
            "cacheCreate1hTokens": cache_create_1h,
        })
    };
    let now = agentlens_core::now_ms() as f64;

    // All-1h card (every cache_creation row carried ephemeral_1h_input_tokens == the total —
    // the shape a main-conversation subscription session produces per CLAUDE.md doctrine 3).
    let all_1h = agentlens_core::mcp_tools::get_session_detail(&[make(2_000.0)], &[], None, "tier-1h", now);
    // Same card, but as if the 1h split were unknown (the pre-fix behavior: 0 passed through).
    let unsplit = agentlens_core::mcp_tools::get_session_detail(&[make(0.0)], &[], None, "tier-1h", now);

    let cost_1h = all_1h["cost_usd"].as_f64().unwrap();
    let cost_5m_blind = unsplit["cost_usd"].as_f64().unwrap();

    // The Anthropic 1h write rate (2x input) is always strictly above the 5m write rate (1.25x
    // input) for a model with the Anthropic tier shape — so an all-1h card must cost MORE than
    // the same tokens billed blind at 5m, and by exactly what calc_token_cost_usd computes when
    // handed the real split directly (proves session_cost is actually wired to the field, not
    // just producing a bigger-but-wrong number).
    let expect_1h = agentlens_core::pricing::calc_token_cost_usd(500.0, 10_000.0, 2_000.0, 200.0, "claude-opus-5-5", 2_000.0, None, now);
    assert!(cost_1h > cost_5m_blind, "1h-tier card ({cost_1h}) must cost more than the 5m-blind read ({cost_5m_blind})");
    assert!((cost_1h - expect_1h).abs() < 1e-9, "cost_usd={cost_1h} must equal the direct tier-aware recompute={expect_1h}");
}

/// `/api/debug/capture-activity` — the capture-liveness clock, ported from the TS server
/// (TRDD-1B98LCVR). This endpoint existed ONLY in `standalone/server.ts`, so it was the one real
/// blocker on retiring that server; a port with no test would have re-created the same situation
/// in the other direction.
///
/// Asserts the BUMP, not just the route. A route that always answers `0` would satisfy a
/// shape-only test while telling every caller the capture feed is dead — the precise failure this
/// clock exists to detect, so the test has to observe the value actually move on ingest.
#[test]
fn capture_activity_reports_zero_until_an_ingest_produces_spans() {
    let (otlp, ui, _state) = start_servers();

    // Nothing ingested yet: 0, NOT the process start time. A server that has never received
    // anything must be distinguishable from one that just received something.
    let before = get(ui, "/api/debug/capture-activity", "");
    assert!(before.starts_with("HTTP/1.1 200"), "{before}");
    let v: serde_json::Value = serde_json::from_str(body_of(&before)).unwrap();
    assert_eq!(v["lastIngestActivityAt"], 0, "no ingest yet must read 0: {v}");

    let body = trace_payload();
    let r = request(
        otlp,
        &format!("POST /v1/traces HTTP/1.1\r\nHost: x\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()),
    );
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");

    let after = get(ui, "/api/debug/capture-activity", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&after)).unwrap();
    let at = v["lastIngestActivityAt"].as_i64().expect("a bare number, the TS shape");
    assert!(at > 0, "spans arrived, so the liveness clock must have moved off 0: {v}");
}



/// A statusline sample IS capture activity (TRDD-8ADTIGKT): a statusline-only machine must not
/// read as a dead capture feed. Spans never arrive here, so only the status-line handler can move
/// the clock off 0.
#[test]
fn capture_activity_moves_when_a_statusline_sample_is_posted() {
    let (_otlp, ui, _state) = start_servers();

    let before = get(ui, "/api/debug/capture-activity", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&before)).unwrap();
    assert_eq!(v["lastIngestActivityAt"], 0, "no ingest yet must read 0: {v}");

    let r = post(ui, "/api/statusline-samples", r#"{"session_id":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","model":{"id":"claude-opus-5"}}"#);
    assert!(r.starts_with("HTTP/1.1 200"), "{r}");

    let after = get(ui, "/api/debug/capture-activity", "");
    let v: serde_json::Value = serde_json::from_str(body_of(&after)).unwrap();
    let at = v["lastIngestActivityAt"].as_i64().expect("a bare number, the TS shape");
    assert!(at > 0, "a statusline sample must move the liveness clock off 0: {v}");
}

/// Pins `strip_session_detail`'s exact serialized byte output across a top-level key order with
/// `sessions` in the middle, a fully-populated session, a session missing `timeline` entirely, a
/// non-object array element, a non-array `sessions` value, and a non-object summary — so a rewrite
/// of the function (TRDD-091Z1FU0 / TRDD-MBQ9LXAN: it deep-cloned the whole summary, timelines
/// included, only to overwrite `sessions`) cannot silently reorder or drop a key. Value equality
/// would not catch a reorder under `preserve_order`, so this compares serialized strings.
#[test]
fn strip_session_detail_pins_key_order_and_dropped_fields_byte_for_byte() {
    let input = serde_json::json!({
        "outer1": "a",
        "sessions": [
            {
                "id": "s1",
                "timeline": [{"t": 1}],
                "fileOps": [{"op": "write"}],
                "cost": 1.5,
                "generatedFiles": ["f1"],
                "generatedFilesTruncated": false,
                "model": "opus"
            },
            {
                "id": "s2",
                "fileOps": [{"op": "read"}]
            },
            42
        ],
        "outer2": "b"
    });
    let out = agentlens_core::ui::strip_session_detail(&input);
    assert_eq!(
        serde_json::to_string(&out).unwrap(),
        r#"{"outer1":"a","sessions":[{"id":"s1","timeline":[],"cost":1.5,"model":"opus"},{"id":"s2","timeline":[]},{"timeline":[]}],"outer2":"b"}"#
    );

    let non_array_sessions = serde_json::json!({"a": 1, "sessions": "not-an-array", "b": 2});
    let out2 = agentlens_core::ui::strip_session_detail(&non_array_sessions);
    assert_eq!(serde_json::to_string(&out2).unwrap(), r#"{"a":1,"sessions":"not-an-array","b":2}"#);

    let non_object_summary = serde_json::json!([1, 2]);
    let out3 = agentlens_core::ui::strip_session_detail(&non_object_summary);
    assert_eq!(serde_json::to_string(&out3).unwrap(), r#"[1,2]"#);
}

/// `StrippedView` must serialize to exactly the bytes of `strip_session_detail(..).to_string()` over
/// every shape the stripping branches distinguish: the key position of `timeline`, a missing
/// `timeline`, all three dropped keys, non-object elements, a non-array `sessions`, strings that
/// need escaping or neutralizing, number forms, nested values and empty containers. A drift in any
/// branch would break the byte parity of `/api/summary`.
#[test]
fn stripped_view_matches_strip_session_detail_byte_for_byte() {
    let inputs = [
        serde_json::json!({
            "outer1": "a",
            "sessions": [
                {
                    "id": "s1",
                    "timeline": [{"t": 1}],
                    "fileOps": [{"op": "write"}],
                    "cost": 1.5,
                    "generatedFiles": ["f1"],
                    "generatedFilesTruncated": false,
                    "model": "opus"
                },
                {
                    "id": "s2",
                    "fileOps": [{"op": "read"}]
                },
                42
            ],
            "outer2": "b"
        }),
        serde_json::Value::Null,
        serde_json::json!([1, {"sessions": []}]),
        serde_json::json!({"sessions": 5}),
        serde_json::json!({"sessions": [1, "x", null]}),
        serde_json::json!({"sessions": [{"a": 1, "timeline": [{"t": 1}], "b": 2}]}),
        serde_json::json!({"sessions": [{"a": 1}]}),
        serde_json::json!({"sessions": [{"id": "s", "fileOps": [1], "generatedFiles": ["f"], "generatedFilesTruncated": true, "timeline": [{"t": 2}]}]}),
        serde_json::json!({"sessions": [{"id": "</script><!-- ${x} \u{2028}\u{2029} \u{0001} 🚀 \"q\" \\"}]}),
        serde_json::json!({"sessions": [{"n": [u64::MAX, i64::MIN, -0.0, 1e308, 5e-324, 0.1]}]}),
        serde_json::json!({"sessions": [{"id": "n", "nested": {"a": [{"b": null}], "c": {}}}]}),
        serde_json::json!({"sessions": []}),
        serde_json::json!({}),
    ];
    for input in &inputs {
        assert_eq!(
            serde_json::to_string(&agentlens_core::ui::StrippedView(input)).unwrap(),
            agentlens_core::ui::strip_session_detail(input).to_string(),
            "input {input}"
        );
    }
}

/// TRDD-ER88PXNB C1: the windowed view and the SSE session summary write the same trailing `summaryWindow` key, and with no
/// window the windowed view writes exactly what `StrippedView` writes.
#[test]
fn stripped_view_windowed_matches_the_sse_session_summary_byte_for_byte() {
    let s = serde_json::json!({
        "sessions": [
            { "id": "s1", "timeline": [{"t": 1}], "fileOps": [{"op": "write"}], "cost": 1.5, "model": "opus" },
            { "id": "s2", "fileOps": [{"op": "read"}] }
        ],
        "outer": "a"
    });
    let w = agentlens_core::SummaryWindow { card_days: 14.0, cutoff_ms: 1_763_000_000_000.0, cards_included: 2, cards_resident: 5 };
    assert_eq!(
        serde_json::to_string(&agentlens_core::ui::StrippedViewWindowed(&s, None)).unwrap(),
        serde_json::to_string(&agentlens_core::ui::StrippedView(&s)).unwrap()
    );
    let mut expected = agentlens_core::ui::strip_session_detail(&s);
    expected.as_object_mut().unwrap().insert("summaryWindow".into(), w.to_json());
    let expected = expected.to_string();
    assert_eq!(serde_json::to_string(&agentlens_core::ui::StrippedViewWindowed(&s, Some(&w))).unwrap(), expected);
    let payload = agentlens_core::update_payload::build_update_payload(&s, Some(&w), &[], "b", vec![], 0.0);
    assert_eq!(payload["sessionSummary"].to_string(), expected);
}

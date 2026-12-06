//! Port of src/cacheEventLog.ts — `get_cache_event_log`: the per-call CACHE LEDGER for ONE project
//! (TRDD-DMWOBWFH P4x.2d).
//!
//! PROJECT SCOPING IS A HARD BOUNDARY, NOT A FILTER. This machine runs many concurrent sessions
//! across many projects and their calls interleave in ONE shared bodies directory. Rows are emitted
//! only for sessions this project owns, resolved through the authoritative on-disk fact
//! `~/.claude/projects/<project-slug>/<sessionId>.jsonl`. A call that cannot be PROVEN to belong
//! here is COUNTED in `excluded` and never printed — showing another project's traffic would be a
//! privacy break, not a cosmetic bug, so the default is exclusion and the exclusions are disclosed.
//!
//! SOURCE = the raw OTEL bodies / span store, NEVER the session transcript: a compaction's own
//! summarization request is a real API call the `.jsonl` does not record, so read from there a
//! compaction looks free.
//!
//! ONE TS dependency is deliberately NOT ported, and it changes no answer: `otelCallIndex`'s
//! per-day SIDECAR CACHE. That layer exists to avoid re-walking the whole span store in
//! single-core TS — and the TS itself bypasses it entirely ("no sidecars") the moment the Rust
//! engine is opted in, answering the window with one multi-core scan. Here that scan IS the
//! engine (`agentlens_spanstore::scan_call_events`), so porting the cache would add a second,
//! staler copy of a result the direct scan already produces in about a second.

use std::path::{Path, PathBuf};

use agentlens_store::duckdb::Connection;

use chrono::TimeZone;
use indexmap::IndexMap;
use serde_json::{Map, Value};

use crate::cache_creation_forensics::{
    read_json_bounded, scan_cache_creation_events, CacheCreationEvent, ScanOptions, MAX_RESPONSE_BYTES,
};
use crate::pricing::PricingSnapshot;
use crate::summarize::helpers::{iso_from_ms, js_math_round, js_to_fixed_num, js_to_fixed_str, num, to_locale_en};

pub const WRITE_SCALE_EMOJI: &str = "🔥";

/// Cache-write size → a 1..5 marker. The steps are ~3-4x apart, so the marker tracks ORDERS OF
/// MAGNITUDE rather than linear size: a 400k full-prefix rewrite must not look like a 12k suffix
/// write, and on a linear scale it would.
pub const WRITE_SCALE_THRESHOLDS: [f64; 5] = [1.0, 10_000.0, 50_000.0, 150_000.0, 400_000.0];

pub fn write_scale_of(cache_write_tokens: f64) -> usize {
    WRITE_SCALE_THRESHOLDS.iter().filter(|t| cache_write_tokens >= **t).count()
}

const DEFAULT_CONTEXT_EVENTS: f64 = 3.0;
const MAX_CONTEXT_EVENTS: f64 = 25.0;
const DEFAULT_RECENT_LIMIT: f64 = 12.0;
const MAX_RECENT_LIMIT: f64 = 200.0;

/// How the ledger renders wall-clock time. The TS reads the MACHINE's zone
/// (`toLocaleTimeString` + `Intl.DateTimeFormat().resolvedOptions().timeZone`); the engine takes it
/// as a PARAMETER instead, because a parity fixture generated in one zone and asserted in another
/// is not a fixture — it is a different expected file on every machine.
#[derive(Clone, Debug)]
pub enum DisplayZone {
    /// The machine's own zone, resolved PER TIMESTAMP so a window spanning a DST change renders
    /// each side correctly — what the server uses.
    System { name: String },
    /// A pinned constant offset — what the parity oracle uses.
    Fixed { name: String, offset_secs: i32 },
}

impl DisplayZone {
    pub fn system() -> Self {
        Self::System { name: iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".to_owned()) }
    }

    pub fn name(&self) -> &str {
        match self {
            Self::System { name } | Self::Fixed { name, .. } => name,
        }
    }

    /// `toLocaleTimeString('en-GB', { hour12: false })` — zero-padded 24-hour HH:MM:SS.
    fn local_time(&self, ts_ms: f64) -> String {
        let ms = ts_ms as i64;
        match self {
            Self::System { .. } => {
                chrono::Local.timestamp_millis_opt(ms).single().map(|t| t.format("%H:%M:%S").to_string())
            }
            Self::Fixed { offset_secs, .. } => chrono::FixedOffset::east_opt(*offset_secs)
                .and_then(|o| o.timestamp_millis_opt(ms).single())
                .map(|t| t.format("%H:%M:%S").to_string()),
        }
        // An unrepresentable instant is the JS `new Date(NaN)` case, which cannot arise from a
        // file mtime or an OTEL ts — an empty cell is the honest rendering if it ever does.
        .unwrap_or_default()
    }
}

/// One API call, normalized from EITHER source. The OTEL path is preferred: it carries `session.id`
/// directly (so a session's newest call and a compaction's own summarization call are attributable,
/// which the body path's previous_message_id chain cannot do) and Claude Code's own tier-aware
/// `cost_usd`. The body path fills in what OTEL does not carry — the 5m/1h write split and the
/// cache-miss reason — and serves as the whole source when no span store is readable.
#[derive(Clone, Debug, Default)]
struct NormalizedCall {
    ts: f64,
    session_id: Option<String>,
    model: Option<String>,
    input: f64,
    output: f64,
    cache_read: f64,
    cache_create: f64,
    cache_create_1h: f64,
    /// Non-null ONLY when the harness reported it.
    cost_usd: Option<f64>,
    query_source: Option<String>,
    cache_miss_reason: Option<String>,
    cache_missed_tokens: Option<f64>,
    from_body: bool,
}

#[derive(Clone, Debug, Default)]
pub struct CacheEventLogOptions {
    pub project: Option<String>,
    pub session_id: Option<String>,
    pub mode: Option<String>,
    pub context_events: Option<f64>,
    pub limit: Option<f64>,
    pub window_hours: Option<f64>,
    pub scan_cap: Option<usize>,
}

/// Everything the TS reads from ambient process state — passed in, so the engine has no hidden
/// inputs and a test does not have to mutate the process to pin them.
pub struct LedgerEnv<'a> {
    pub bodies_dir: &'a Path,
    pub spans_dir: &'a Path,
    /// `<dataDir>/store` — QSFYIHUO: the durable api_call facts are read FIRST; the raw body
    /// file is only a FALLBACK for ids the store has no row for. None in tests without a store.
    pub store_dir: Option<&'a Path>,
    /// `claudeProjectsDirs()` — the roots whose directory NAMES are the ownership fact.
    pub projects_dirs: &'a [PathBuf],
    /// `process.env.CLAUDE_PROJECT_DIR?.trim()`.
    pub project_env_dir: Option<&'a str>,
    /// `process.cwd()`.
    pub cwd: &'a str,
    pub zone: &'a DisplayZone,
    pub now_ms: f64,
}

/// sessionId → project slug, from directory NAMES only (readdir, no file is opened). This is the
/// authoritative ownership fact: Claude Code writes a session's transcript into exactly one
/// project directory.
///
/// Sorted, unlike `readdirSync`: Node's order is filesystem-dependent, and `Map.set` overwrites, so
/// the TS's winner for a sessionId present under two slugs is whatever the filesystem happened to
/// list last. A sorted walk is the only reproducible version of that tie.
pub fn build_session_project_index(projects_dirs: &[PathBuf]) -> IndexMap<String, String> {
    let mut index: IndexMap<String, String> = IndexMap::new();
    for root in projects_dirs {
        let Ok(entries) = std::fs::read_dir(root) else { continue };
        let mut slugs: Vec<String> = entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        slugs.sort();
        for slug in slugs {
            let Ok(files) = std::fs::read_dir(root.join(&slug)) else { continue };
            let mut names: Vec<String> = files.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
            names.sort();
            for file in names {
                if let Some(stem) = file.strip_suffix(".jsonl") {
                    index.insert(stem.to_owned(), slug.clone());
                }
            }
        }
    }
    index
}

/// Normalize a raw-body scan event — the fallback source, and the enrichment that adds the 5m/1h
/// write split and the cache-miss reason to an OTEL-sourced call.
fn from_body(e: &CacheCreationEvent) -> NormalizedCall {
    NormalizedCall {
        ts: e.ts,
        session_id: e.session_id.clone(),
        model: e.model.clone(),
        input: e.input_tokens,
        output: e.output_tokens,
        cache_read: e.cache_read_tokens,
        cache_create: e.cache_create_tokens,
        cache_create_1h: e.cache_creation_1h_tokens,
        // The body carries usage, never a cost — we price it ourselves.
        cost_usd: None,
        from_body: true,
        ..NormalizedCall::default()
    }
}

/// QSFYIHUO step 1: enrich from the DURABLE store row first; the raw body file is the FALLBACK
/// for ids the store has no row for (pre-store traffic, capture off). Parity for the control
/// case (bodies on disk + store row: the store row and the body carry the same facts), a FIX
/// for the deleted-bodies case (store row survives the delete).
fn enrich_durable_then_body(
    env: &LedgerEnv,
    store_facts: &std::collections::HashMap<String, (f64, Option<String>, Option<f64>)>,
    request_id: Option<&str>,
    call: &mut NormalizedCall,
) {
    let Some(request_id) = request_id.filter(|s| !s.is_empty()) else { return };
    let mut enriched = false;
    if let Some((t1h, reason, missed)) = store_facts.get(request_id) {
        call.cache_create_1h = *t1h;
        if let Some(t) = reason {
            call.cache_miss_reason = Some(t.clone());
            call.cache_missed_tokens = *missed;
        }
        enriched = true;
    }
    if !enriched {
        enrich_from_body(env.bodies_dir, Some(request_id), call);
    }
}

/// QSFYIHUO step 1 — the DURABLE enrichment: ONE query over the api_call parts, keyed by the
/// response stem (= the OTEL `request_id`, otelCallEvents.ts:11-13), returning the 1h write
/// split and the miss reason the spanstore does not carry. The bodies pass DELETES the bodies
/// after ingest (TRDD-9SYRK6SW) — the store keeps the facts after the files are gone, which is
/// the entire reason this card exists. Response rows only: request rows never carry these.
fn load_store_facts(store_dir: &Path, since_ms: Option<f64>) -> std::collections::HashMap<String, (f64, Option<String>, Option<f64>)> {
    let mut out = std::collections::HashMap::new();
    let Some(parts) = agentlens_store::parquet_scan(store_dir, agentlens_store::API_CALLS_DIR) else {
        return out; // no parts yet — every id falls back to the body file
    };
    let Ok(con) = Connection::open_in_memory() else { return out };
    if con.execute_batch(&format!("SET memory_limit='256MiB'; SET threads={};", crate::cores::duckdb_threads())).is_err() {
        return out;
    }
    // Review round 1 finding: the scan is windowed to the ledger's window — the parts corpus
    // grows for months (IRNHEN4Z's count hazard) and this is an on-demand user-facing query.
    // The enrichment target ids all come from events already inside [since, now].
    let window_filter = since_ms.map_or(String::new(), |s| format!(" AND ts_ms >= {}", s as i64));
    let Ok(mut stmt) = con.prepare(&format!(
        "SELECT stem, COALESCE(tier_1h_tokens, 0), cache_miss_reason, cache_missed_input_tokens \
         FROM {parts} WHERE kind = 'response'{window_filter}"
    )) else { return out };
    let mut rows = match stmt.query([]) {
        Ok(r) => r,
        Err(_) => return out,
    };
    while let Ok(Some(row)) = rows.next() {
        let stem: String = match row.get(0) { Ok(v) => v, Err(_) => continue };
        let t1h: f64 = row.get::<_, i64>(1).unwrap_or(0) as f64;
        let reason: Option<String> = row.get(2).ok();
        let missed: Option<i64> = row.get(3).ok();
        // or_insert = first-scanned wins. Response stems are API-assigned unique req_<id>s, so
        // a same-stem-different-content collision (re-ingest) is theoretical; if it ever fires,
        // the stale row would beat a fresher one — revisit with a ts ordering before relying on
        // multi-row stems.
        out.entry(stem).or_insert((t1h, reason, missed.map(|m| m as f64)));
    }
    out
}

/// Read the two things OTEL does not carry from a call's raw body, when it is still on the spool:
/// the cache-write TTL split (OTEL reports one undifferentiated `cache_creation_tokens`) and the
/// API's own `cache_miss_reason`. Keyed by `request_id`, which IS the body filename stem.
fn enrich_from_body(bodies_dir: &Path, request_id: Option<&str>, call: &mut NormalizedCall) {
    // `if (!requestId) return {}` is TRUTHY — an empty id enriches nothing.
    let Some(request_id) = request_id.filter(|s| !s.is_empty()) else { return };
    let Some(body) = read_json_bounded(&bodies_dir.join(format!("{request_id}.response.json")), MAX_RESPONSE_BYTES)
    else {
        return;
    };
    // `typeof h1 === 'number'` — a numeric STRING does not count.
    if let Some(h1) = body.pointer("/usage/cache_creation/ephemeral_1h_input_tokens").and_then(Value::as_f64) {
        call.cache_create_1h = h1;
    }
    let Some(reason) = body.pointer("/diagnostics/cache_miss_reason").filter(|v| crate::summarize::helpers::truthy(v))
    else {
        return;
    };
    if let Some(t) = reason.get("type").and_then(Value::as_str) {
        call.cache_miss_reason = Some(t.to_owned());
        // NESTED under the type check, exactly as the TS is: a missed-token count with no reason
        // beside it would be a number nothing explains.
        if let Some(n) = reason.get("cache_missed_input_tokens").and_then(Value::as_f64) {
            call.cache_missed_tokens = Some(n);
        }
    }
}

struct Row {
    value: Value,
    input: f64,
    cache_write: f64,
    cache_read: f64,
    output: f64,
    weighted: Option<f64>,
    cost_usd: Option<f64>,
}

#[derive(Clone, Copy)]
struct CallPrice {
    cost_usd: Option<f64>,
    input_rate: Option<f64>,
}

fn price_call(call: &NormalizedCall, pricing: &PricingSnapshot, now_ms: f64) -> CallPrice {
    let rates = call.model.as_deref().and_then(|model| pricing.rates(model, None, now_ms));
    // Harness cost wins: it knows the actual write TTL, not just the available token split.
    let cost_usd = call.cost_usd.or_else(|| {
        rates.as_ref()?.cost([call.input, call.cache_read, call.cache_create, call.output], call.cache_create_1h)
    });
    CallPrice { cost_usd, input_rate: rates.as_ref().map(|rates| rates.input_rate()) }
}

fn row_of(call: &NormalizedCall, role: &str, zone: &DisplayZone, price: CallPrice) -> Row {
    let CallPrice { cost_usd, input_rate } = price;
    let cost_source = if call.cost_usd.is_some() {
        "harness"
    } else if cost_usd.is_some() {
        "computed"
    } else {
        "unpriced"
    };
    let ttl: Option<&str> = if call.cache_create <= 0.0 {
        None
    } else if call.cache_create_1h > 0.0 {
        Some("1-hour")
    } else if call.from_body {
        // OTEL reports one undifferentiated write, so an OTEL row with no 1h portion is UNKNOWN,
        // not 5-minute. Only the body path can assert the 5-minute tier.
        Some("5-minute")
    } else {
        None
    };
    // Divide the real dollar cost by the model's own base input rate. Doing it this way (rather
    // than hardcoding 0.1x/1.25x/5x) keeps the weighting correct for any model whose multipliers
    // differ from the Claude family — the ratios are READ from the rate table, never assumed.
    let weighted = match (cost_usd, input_rate) {
        (Some(c), Some(r)) if r > 0.0 => Some(js_math_round(c / (r / 1_000_000.0))).filter(|n| n.is_finite()),
        _ => None,
    };
    let scale = write_scale_of(call.cache_create);
    let cost_rounded = cost_usd.map(|c| js_to_fixed_num(c, 4));

    let opt_str = |v: &Option<String>| v.clone().map_or(Value::Null, Value::String);
    let opt_num = |v: Option<f64>| v.map_or(Value::Null, num);
    let mut m = Map::new();
    m.insert("role".into(), Value::String(role.to_owned()));
    m.insert("localTime".into(), Value::String(zone.local_time(call.ts)));
    m.insert("iso".into(), Value::String(iso_from_ms(call.ts)));
    // `?? ''` — a call with no session renders an EMPTY id, not null. (It cannot reach a row: an
    // unattributable call is excluded upstream. The literal is mirrored anyway.)
    m.insert("sessionId".into(), Value::String(call.session_id.clone().unwrap_or_default()));
    m.insert("model".into(), opt_str(&call.model));
    m.insert("inputTokens".into(), num(call.input));
    m.insert("cacheWriteTokens".into(), num(call.cache_create));
    m.insert("cacheReadTokens".into(), num(call.cache_read));
    m.insert("outputTokens".into(), num(call.output));
    m.insert("cacheWriteTtl".into(), ttl.map_or(Value::Null, |t| Value::String(t.to_owned())));
    m.insert("querySource".into(), opt_str(&call.query_source));
    m.insert("cacheMissReason".into(), opt_str(&call.cache_miss_reason));
    m.insert("cacheMissedTokens".into(), opt_num(call.cache_missed_tokens));
    m.insert("costSource".into(), Value::String(cost_source.to_owned()));
    m.insert("weightedInputEquivalentTokens".into(), opt_num(weighted));
    m.insert("costUsd".into(), opt_num(cost_rounded));
    m.insert("writeScale".into(), num(scale as f64));
    m.insert("writeMarker".into(), Value::String(WRITE_SCALE_EMOJI.repeat(scale)));

    Row {
        value: Value::Object(m),
        input: call.input,
        cache_write: call.cache_create,
        cache_read: call.cache_read,
        output: call.output,
        weighted,
        cost_usd: cost_rounded,
    }
}

fn select_rows(
    calls: &[NormalizedCall], mode: &str, context: usize, limit: usize,
    zone: &DisplayZone, now_ms: f64, pricing: &PricingSnapshot,
) -> (Vec<Row>, usize) {
    let mut unpriced = 0;
    if mode == "peak" {
        // Rank the unrounded known costs once, then reuse the same facts in context rows.
        let priced: Vec<_> = calls.iter().map(|call| price_call(call, pricing, now_ms)).collect();
        unpriced = priced.iter().filter(|price| price.cost_usd.is_none()).count();
        // max_by returns the last on ties; calls are in ascending timestamp order.
        let peak = priced.iter().enumerate().filter_map(|(i, price)| price.cost_usd.map(|cost| (i, cost)))
            .max_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i);
        if let Some(peak) = peak {
            let from = peak.saturating_sub(context);
            let to = (peak + context + 1).min(calls.len());
            let rows = (from..to).map(|i| {
                let role = if i == peak { "peak" } else if i < peak { "before" } else { "after" };
                row_of(&calls[i], role, zone, priced[i])
            }).collect();
            return (rows, unpriced);
        }
        let start = calls.len().saturating_sub(limit);
        return ((start..calls.len()).map(|i| row_of(&calls[i], "recent", zone, priced[i])).collect(), unpriced);
    }
    let start = calls.len().saturating_sub(limit);
    (calls[start..].iter().map(|call| row_of(call, "recent", zone, price_call(call, pricing, now_ms))).collect(), unpriced)
}

fn row_totals(rows: &[Row]) -> Map<String, Value> {
    let mut totals = Map::new();
    let sum = |f: fn(&Row) -> f64| -> f64 { rows.iter().map(f).sum() };
    totals.insert("events".into(), num(rows.len() as f64));
    totals.insert("inputTokens".into(), num(sum(|r| r.input)));
    totals.insert("cacheWriteTokens".into(), num(sum(|r| r.cache_write)));
    totals.insert("cacheReadTokens".into(), num(sum(|r| r.cache_read)));
    totals.insert("outputTokens".into(), num(sum(|r| r.output)));
    for (field, missing, get, round) in [
        ("weightedInputEquivalentTokens", "unweightedEvents", (|r: &Row| r.weighted) as fn(&Row) -> Option<f64>, false),
        ("costUsd", "unpricedEvents", (|r: &Row| r.cost_usd) as fn(&Row) -> Option<f64>, true),
    ] {
        let (known, subtotal) = rows.iter().filter_map(get).fold((0, 0.0), |(n, sum), cost| (n + 1, sum + cost));
        let subtotal = if round { js_to_fixed_num(subtotal, 4) } else { subtotal };
        totals.insert(field.into(), if known == 0 && !rows.is_empty() { Value::Null } else { num(subtotal) });
        if known < rows.len() {
            // Preserve the wire keys for complete totals; identify any known-only subtotal.
            totals.insert(missing.into(), num((rows.len() - known) as f64));
        }
    }
    totals
}
const LEGEND: [&str; 5] = [
    "Cache write marker: 🔥 1+ tokens · 🔥🔥 10,000+ · 🔥🔥🔥 50,000+ · 🔥🔥🔥🔥 150,000+ · 🔥🔥🔥🔥🔥 400,000+ (order-of-magnitude steps).",
    "Weighted input-equivalents = the call's dollar cost expressed in plain-input tokens. The rate-limit windows are metered by COST, so raw token counts are not comparable across buckets.",
    "Cache write TTL: 1-hour = a main-conversation turn on a subscription; 5-minute = a subagent, or a usage-credits session. A 5-minute write with zero cache read is a fresh subagent paying for a cold copy of its parent's context.",
    "Never sourced from the session transcript: a compaction's own summarization call is a real API call that the .jsonl does not record, so read from there a compaction looks free.",
    "Cost source: `harness` rows carry Claude Code's own cost_usd, which prices the cache-write TTL tiers separately (1-hour writes bill at 2x base input, 5-minute at 1.25x). `computed` rows were priced locally from the rate table.",
];

const OTEL_EXCLUDED_NOTE: &str = "Source is the OTEL span store, whose api_request events carry session.id directly, so attribution is exact and even a compaction's own summarization call (query_source `compact`) is attributed — an unattributable count here means an event with no session.id.";
const BODY_EXCLUDED_NOTE: &str = "Source is the raw-body scan (no OTEL span store readable): a call is attributed through the FOLLOWING request's previous_message_id, so a session's most recent call — and a compaction's own summarization call, which the next request does not chain to — cannot be attributed.";

/// The per-call cache ledger for ONE project.
///
/// mode 'peak'   — the costliest single call in the window (ties broken toward the MOST RECENT),
///                 with the `contextEvents` calls before and after it.
/// mode 'recent' — the last `limit` calls regardless of cost.
///
/// Both modes rank and total by cost-weighted input-equivalents, never by raw token count.
pub fn build_cache_event_log(opts: &CacheEventLogOptions, env: &LedgerEnv) -> Value {
    let mode = if opts.mode.as_deref() == Some("recent") { "recent" } else { "peak" };
    let context_events = opts.context_events.unwrap_or(DEFAULT_CONTEXT_EVENTS).clamp(0.0, MAX_CONTEXT_EVENTS);
    let limit = opts.limit.unwrap_or(DEFAULT_RECENT_LIMIT).clamp(1.0, MAX_RECENT_LIMIT);

    // `opts.project?.trim()` then `explicit || envDir || cwd` — JS TRUTHINESS, so a whitespace-only
    // project argument falls through to the env var rather than resolving to "".
    let explicit = opts.project.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let env_dir = env.project_env_dir.map(str::trim).filter(|s| !s.is_empty());
    let resolved_from = if explicit.is_some() {
        "argument"
    } else if env_dir.is_some() {
        "CLAUDE_PROJECT_DIR"
    } else {
        "working directory"
    };
    // Resolved against directories that ACTUALLY EXIST, not derived and hoped for: `owned_by` below
    // comes from real directory names, so a path long enough for Claude Code to truncate-and-hash
    // its slug would never equal a naive derivation — and EVERY call would be excluded as another
    // project's.
    let projects = crate::burn::causing_tool_call::resolve_project_slugs(
        explicit.or(env_dir).unwrap_or(env.cwd),
        env.projects_dirs,
    );
    let project = projects.first().cloned().unwrap_or_default();

    // include_zero_cache_create: a ledger that hides warm turns cannot show that the call before a
    // cold write was warm — which is the whole comparison separating a TTL expiry from a break.
    let scan_opts = ScanOptions {
        window_hours: opts.window_hours,
        scan_cap: opts.scan_cap,
        include_zero_cache_create: true,
    };
    let (body_events, coverage) = scan_cache_creation_events(env.bodies_dir, &scan_opts, env.now_ms);

    // OTEL FIRST. Its api_request events carry session.id directly, so attribution is exact — no
    // previous_message_id chain, which means a session's newest call and a compaction's own
    // summarization call (query_source `compact`) finally appear instead of falling into the
    // unattributable bucket. Each is then enriched from its raw body via `request_id`.
    let since = opts.window_hours.map_or(0.0, |w| env.now_ms - w * 3_600_000.0);
    let otel = agentlens_spanstore::scan_call_events(env.spans_dir, since as i64, env.now_ms as i64)
        .map(|r| r.events)
        .unwrap_or_default();
    let using_otel = !otel.is_empty();
    // QSFYIHUO step 1: load the durable response facts ONCE (the ids to look up are only known
    // per-event, but the store query is a full-part scan — one scan, not one per call).
    let store_facts = env.store_dir.map(|d| load_store_facts(d, Some(since))).unwrap_or_default();
    let calls: Vec<NormalizedCall> = if using_otel {
        otel.iter()
            .map(|e| {
                let mut c = NormalizedCall {
                    ts: e.ts as f64,
                    // The spanstore's session id is a plain String; an EMPTY one is the TS's
                    // `undefined` — both fail the truthy ownership lookup below.
                    session_id: (!e.session_id.is_empty()).then(|| e.session_id.clone()),
                    model: e.model.clone(),
                    input: e.input_tokens as f64,
                    output: e.output_tokens as f64,
                    cache_read: e.cache_read_tokens as f64,
                    cache_create: e.cache_create_tokens as f64,
                    cache_create_1h: 0.0,
                    cost_usd: e.cost_usd,
                    query_source: e.query_source.clone(),
                    from_body: false,
                    ..NormalizedCall::default()
                };
                enrich_durable_then_body(env, &store_facts, e.request_id.as_deref(), &mut c);
                c
            })
            .collect()
    } else {
        body_events.iter().map(from_body).collect()
    };

    let owner = build_session_project_index(env.projects_dirs);
    let want_session = opts.session_id.as_deref().filter(|s| !s.is_empty());
    let mut mine: Vec<NormalizedCall> = Vec::new();
    let (mut other_project, mut unattributable) = (0.0, 0.0);
    for c in calls {
        let owned_by = c.session_id.as_deref().and_then(|s| owner.get(s));
        let Some(owned_by) = owned_by else {
            unattributable += 1.0;
            continue;
        };
        if !projects.iter().any(|p| p == owned_by) || want_session.is_some_and(|s| c.session_id.as_deref() != Some(s)) {
            other_project += 1.0;
            continue;
        }
        mine.push(c);
    }
    mine.sort_by(|a, b| a.ts.partial_cmp(&b.ts).unwrap_or(std::cmp::Ordering::Equal));

    let pricing = PricingSnapshot::load();
    let (rows, unpriced_calls_in_window) = select_rows(&mine, mode, context_events as usize, limit as usize, env.zone, env.now_ms, &pricing);
    let totals = row_totals(&rows);

    let mut excluded = Map::new();
    excluded.insert("calls".into(), num(other_project + unattributable));
    excluded.insert("otherProject".into(), num(other_project));
    excluded.insert("unattributable".into(), num(unattributable));
    excluded.insert(
        "note".into(),
        Value::String(format!(
            "{} call(s) excluded as belonging to another project (the scoping boundary working as intended) and {} as unattributable to any session. {} They are never guessed into a project by timing.",
            crate::summarize::helpers::fmt_js_num(other_project),
            crate::summarize::helpers::fmt_js_num(unattributable),
            if using_otel { OTEL_EXCLUDED_NOTE } else { BODY_EXCLUDED_NOTE },
        )),
    );

    let mut out = Map::new();
    out.insert("project".into(), Value::String(project));
    out.insert("projectResolvedFrom".into(), Value::String(resolved_from.to_owned()));
    out.insert("mode".into(), Value::String(mode.to_owned()));
    if unpriced_calls_in_window > 0 {
        out.insert("unpricedCallsInWindow".into(), num(unpriced_calls_in_window as f64));
    }
    if let Some(w) = opts.window_hours {
        out.insert("windowHours".into(), num(w));
    }
    out.insert("timezone".into(), Value::String(env.zone.name().to_owned()));
    out.insert("rows".into(), Value::Array(rows.iter().map(|r| r.value.clone()).collect()));
    out.insert("totals".into(), Value::Object(totals));
    out.insert("excluded".into(), Value::Object(excluded));
    out.insert("source".into(), Value::String(if using_otel { "otel".into() } else { "raw-bodies".to_string() }));
    out.insert("legend".into(), Value::Array(LEGEND.iter().map(|s| Value::String((*s).to_owned())).collect()));
    out.insert("coverage".into(), coverage.to_value());
    Value::Object(out)
}

// ── rendering ───────────────────────────────────────────────────────────────

/// Terminal display WIDTH, not code-point count. An emoji is ONE code point but occupies TWO
/// columns, so sizing the marker column by length leaves every row after a wide marker visibly out
/// of line — which in a table of numbers reads as a data error, not a font quirk.
fn display_width(value: &str) -> usize {
    value.chars().map(|c| if c as u32 > 0xFFFF { 2 } else { 1 }).sum()
}

fn pad(value: &str, width: usize, right: bool) -> String {
    let fill = " ".repeat(width.saturating_sub(display_width(value)));
    if right {
        format!("{fill}{value}")
    } else {
        format!("{value}{fill}")
    }
}

const HEADER: [&str; 12] = [
    "", "Time", "Query source", "Input tokens", "Cache write", "", "Cache read", "Output tokens",
    "Cache write TTL", "Cache miss reason", "Weighted", "Cost USD",
];

/// Render the ledger. 'json' returns the object; 'table'/'markdown' return
/// `{ format, text, coverage }` so the MCP result stays JSON-serializable.
pub fn format_cache_event_log(log: &Value, format: &str) -> Value {
    if format == "json" {
        return log.clone();
    }
    let empty: Vec<Value> = Vec::new();
    let rows = log.get("rows").and_then(Value::as_array).unwrap_or(&empty);
    let f = |v: &Value, k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let s = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
    // `?? '—'` is NULLISH on a JSON null; `r.cacheMissedTokens ? …` inside the reason cell is
    // TRUTHY, so a missed-token count of exactly 0 renders no parenthetical.
    let dash = |v: &Value, k: &str| v.get(k).and_then(Value::as_str).unwrap_or("—").to_owned();

    let body: Vec<Vec<String>> = rows
        .iter()
        .map(|r| {
            let reason = match r.get("cacheMissReason").and_then(Value::as_str) {
                Some(reason) => {
                    let n = f(r, "cacheMissedTokens");
                    if n != 0.0 {
                        format!("{reason} ({})", to_locale_en(n))
                    } else {
                        reason.to_owned()
                    }
                }
                None => "—".to_owned(),
            };
            vec![
                if s(r, "role") == "peak" { "▶".to_owned() } else { " ".to_owned() },
                s(r, "localTime"),
                dash(r, "querySource"),
                to_locale_en(f(r, "inputTokens")),
                to_locale_en(f(r, "cacheWriteTokens")),
                s(r, "writeMarker"),
                to_locale_en(f(r, "cacheReadTokens")),
                to_locale_en(f(r, "outputTokens")),
                dash(r, "cacheWriteTtl"),
                reason,
                r.get("weightedInputEquivalentTokens")
                    .and_then(Value::as_f64)
                    .map_or("—".to_owned(), to_locale_en),
                r.get("costUsd")
                    .and_then(Value::as_f64)
                    .map_or("unpriced".to_owned(), |c| format!("${}", js_to_fixed_str(c, 4))),
            ]
        })
        .collect();

    let opt_total = |k: &str| log.pointer(&format!("/totals/{k}")).and_then(Value::as_f64);
    let t = |k: &str| opt_total(k).unwrap_or(0.0);
    let partial = |k: &str| log.pointer(&format!("/totals/{k}")).is_some();
    let total_row: Vec<String> = vec![
        String::new(),
        "TOTAL".to_owned(),
        String::new(),
        to_locale_en(t("inputTokens")),
        to_locale_en(t("cacheWriteTokens")),
        String::new(),
        to_locale_en(t("cacheReadTokens")),
        to_locale_en(t("outputTokens")),
        String::new(),
        String::new(),
        opt_total("weightedInputEquivalentTokens").map_or("—".to_owned(), |value| {
            format!("{}{}", to_locale_en(value), if partial("unweightedEvents") { " (known subtotal)" } else { "" })
        }),
        opt_total("costUsd").map_or("unpriced".to_owned(), |value| {
            format!("${}{}", js_to_fixed_str(value, 4), if partial("unpricedEvents") { " (known subtotal)" } else { "" })
        }),
    ];

    let mode = log.get("mode").and_then(Value::as_str).unwrap_or("");
    let title = if mode == "peak" {
        if rows.iter().any(|r| r["role"] == "peak") {
            let known = if log.get("unpricedCallsInWindow").is_some() { " known" } else { "" };
            format!("Cache event ledger — costliest{known} call in window, with {} calls",
                if (rows.len() as f64 - 1.0) / 2.0 >= 1.0 { "surrounding" } else { "no surrounding" })
        } else {
            "Cache event ledger — no priced calls in window".to_owned()
        }
    } else {
        format!("Cache event ledger — {} most recent call(s)", rows.len())
    };
    let cost_note = if rows.iter().any(|r| r.get("costSource").and_then(Value::as_str) == Some("harness")) {
        "cost reported by Claude Code (tier-aware)"
    } else if rows.iter().any(|r| r.get("costUsd").and_then(Value::as_f64).is_some()) {
        "cost computed locally"
    } else {
        "no reported or computable cost"
    };
    let scope = format!(
        "project {} (from {}) · source {} · {cost_note} · times local ({})",
        log.get("project").and_then(Value::as_str).unwrap_or(""),
        log.get("projectResolvedFrom").and_then(Value::as_str).unwrap_or(""),
        log.get("source").and_then(Value::as_str).unwrap_or(""),
        log.get("timezone").and_then(Value::as_str).unwrap_or(""),
    );

    let mut lines: Vec<String> = Vec::new();
    if format == "markdown" {
        lines.push(format!("# {title}"));
        lines.push(String::new());
        lines.push(scope);
        lines.push(String::new());
        lines.push(format!("| {} |", HEADER.join(" | ")));
        lines.push(format!("|{}|", HEADER.iter().map(|_| "---").collect::<Vec<_>>().join("|")));
        for row in &body {
            lines.push(format!("| {} |", row.join(" | ")));
        }
        lines.push(format!("| {} |", total_row.join(" | ")));
    } else {
        let header: Vec<String> = HEADER.iter().map(|h| (*h).to_owned()).collect();
        let mut table: Vec<&Vec<String>> = vec![&header];
        table.extend(body.iter());
        table.push(&total_row);
        // Width by the widest CELL, not by the header — emoji and grouped digits both break naive
        // sizing.
        let widths: Vec<usize> = (0..HEADER.len())
            .map(|c| table.iter().map(|r| display_width(r.get(c).map(String::as_str).unwrap_or(""))).max().unwrap_or(0))
            .collect();
        // Columns 0 and 1 are LEFT-aligned (`right = c > 1`); everything numeric is right-aligned.
        let render = |r: &Vec<String>| {
            r.iter().enumerate().map(|(c, cell)| pad(cell, widths[c], c > 1)).collect::<Vec<_>>().join("  ")
        };
        lines.push(title);
        lines.push(scope);
        lines.push(String::new());
        lines.push(render(&header));
        for row in &body {
            lines.push(render(row));
        }
        lines.push(render(&total_row));
    }

    lines.push(String::new());
    for l in log.get("legend").and_then(Value::as_array).unwrap_or(&empty) {
        lines.push(format!("· {}", l.as_str().unwrap_or("")));
    }
    if log.pointer("/excluded/calls").and_then(Value::as_f64).unwrap_or(0.0) > 0.0 {
        lines.push(String::new());
        lines.push(format!("· {}", log.pointer("/excluded/note").and_then(Value::as_str).unwrap_or("")));
    }

    let mut m = Map::new();
    m.insert("format".into(), Value::String(format.to_owned()));
    m.insert("text".into(), Value::String(lines.join("\n")));
    m.insert("coverage".into(), log.get("coverage").cloned().unwrap_or(Value::Null));
    Value::Object(m)
}

#[cfg(test)]
mod qs_step1_tests {

#[test]
fn native_pricing_sol_rows_keep_known_zero_separate_from_unpriced() {
    use super::*;

    struct Scratch(PathBuf);
    impl Drop for Scratch {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }
    let dir = std::env::temp_dir().join(format!("native-pricing-ledger-{}", std::process::id()));
    std::fs::create_dir(&dir).unwrap();
    let dir = Scratch(dir);
    std::fs::write(dir.0.join("models.json"), br#"{"models":[
        {"id":"openai/gpt-6.2-sol","official":{"input":2,"output":10,"cacheRead":0.1},"reference":{"input":1,"output":1,"cacheWrite":9}},
        {"id":"other/explicit-free","official":{"input":0,"output":0,"cacheWrite":0}},
        {"id":"one/claude-opus-5-custom","official":{"input":1,"output":2}},
        {"id":"two/claude-opus-5-custom","official":{"input":2,"output":2}}
    ]}"#).unwrap();
    std::fs::write(dir.0.join("pricing-overrides.json"), br#"{"aliases":{"sol-alias":"openai/gpt-6.2-sol","local-alias":"claude-opus-5"}}"#).unwrap();
    let pricing = PricingSnapshot::from_dir(&dir.0);
    let zone = DisplayZone::system();
    let sol = NormalizedCall { model: Some("SOL-ALIAS".into()), input: 1_000.0, output: 100.0, cache_read: 1_000.0, ..Default::default() };
    let missing = NormalizedCall { cache_create: 1.0, ..sol.clone() };
    let free = NormalizedCall { model: Some("explicit-free".into()), cache_create: 2.0, cache_create_1h: 2.0, ..Default::default() };
    let ambiguous = NormalizedCall { model: Some("claude-opus-5-custom".into()), input: 1_000.0, ..Default::default() };
    let (rows, unpriced) = select_rows(&[sol, free, missing.clone(), ambiguous.clone()], "peak", 3, 10, &zone, 0.0, &pricing);
    assert_eq!(unpriced, 2);
    assert_eq!(rows[0].value["role"], "peak");
    assert_eq!(rows[0].value["costUsd"], 0.0031);
    assert_eq!(rows[0].value["weightedInputEquivalentTokens"], 1550.0);
    assert_eq!(rows[1].value["costUsd"], 0.0);
    assert_eq!(rows[2].value["costSource"], "unpriced");
    assert!(rows[2].value["costUsd"].is_null());
    assert!(rows[3].value["costUsd"].is_null());
    let totals = row_totals(&rows);
    assert_eq!(totals["costUsd"], 0.0031);
    assert_eq!(totals["unpricedEvents"], 2.0);

    let (unknown, _) = select_rows(&[missing, ambiguous], "peak", 2, 10, &zone, 0.0, &pricing);
    assert!(unknown.iter().all(|row| row.value["role"] != "peak"));
    assert!(row_totals(&unknown)["costUsd"].is_null());
    assert_eq!(pricing.checked_token_cost_usd([0.0, 0.0, 1_000_000.0, 0.0], "local-alias", 1_000_000.0, None, 0.0), Some(10.0));
}

#[test]
fn enrich_prefers_the_durable_store_row_when_bodies_are_gone() {
    // QSFYIHUO acceptance box 1, deleted-bodies case: a store with the response row and NO
    // body file must still enrich (1h split + miss reason) — the facts survive the delete.
    let data = std::env::temp_dir().join(format!("qs-{}-enrich", std::process::id()));
    let _ = std::fs::remove_dir_all(&data);
    std::fs::create_dir_all(data.join("bodies")).unwrap();
    // Seed the store through the REAL writer: one response body ingested, then the body file
    // removed (the bodies pass's delete gate is what does this in production).
    let mut store = agentlens_store::open_store(&data.join("store"), agentlens_store::DEFAULT_MEMORY_LIMIT, crate::cores::duckdb_threads()).unwrap();
    let raw = r#"{"id":"msg_x","model":"claude-opus-5","stop_reason":"end_turn","usage":{"input_tokens":10,"output_tokens":2,"cache_read_input_tokens":5,"cache_creation_input_tokens":7,"cache_creation":{"ephemeral_5m_input_tokens":3,"ephemeral_1h_input_tokens":4}},"diagnostics":{"cache_miss_reason":{"type":"below_min_cacheable","cache_missed_input_tokens":99}}}"#;
    agentlens_store::ingest_body(&mut store, "req_x.response.json", raw, 1_700_000_000_000).unwrap();
    agentlens_store::flush_detailed(&mut store).unwrap();
    drop(store);
    let bodies_dir = data.join("bodies");
    let store_dir = data.join("store");
    let zone = crate::cache_event_log::DisplayZone::system();
    // Ownership fact: a projects dir NAMED for the project, containing <session>.jsonl.
    let proj = data.join("claude-projects").join("proj-x");
    std::fs::create_dir_all(&proj).unwrap();
    std::fs::write(proj.join("sess-q.jsonl"), "{}\n").unwrap();
    let dirs: Vec<std::path::PathBuf> = vec![data.join("claude-projects")];
    let env = crate::cache_event_log::LedgerEnv {
        bodies_dir: &bodies_dir,
        spans_dir: &data.join("spans"),
        store_dir: Some(store_dir.as_path()),
        projects_dirs: &dirs,
        project_env_dir: Some("proj-x"),
        cwd: "/w",
        zone: &zone,
        now_ms: 1_700_000_100_000.0,
    };
    // Drive the enrichment through the PUBLIC entry: one OTEL event whose request_id names the
    // response row. build_cache_event_log needs a spans store to read; give it the real span
    // format instead of an empty dir so scan_call_events succeeds with zero events... simpler:
    // call the module's enrichment indirectly is not possible (private), so exercise the whole
    // ledger with a real span segment carrying one api_request event with request_id=req_x.
    // The spanstore format is ndjson segments; write one.
    std::fs::create_dir_all(env.spans_dir).unwrap();
    let seg = env.spans_dir.join("2023-11-14.ndjson");
    let attr = |k: &str, v: serde_json::Value| serde_json::json!({"key": k, "value": {"stringValue": v}});
    let attrn = |k: &str, v: i64| serde_json::json!({"key": k, "value": {"intValue": v}});
    let span = serde_json::json!({
        "name": "claude_code.api_request",
        "startTime": 1_700_000_000_000_000_000i64,
        "attributes": [
            attr("session.id", serde_json::json!("sess-q")), attr("request_id", serde_json::json!("req_x")),
            attr("model", serde_json::json!("claude-opus-5")), attrn("input_tokens", 10), attrn("output_tokens", 2),
            attrn("cache_read_tokens", 5), attrn("cache_creation_tokens", 7)
        ]
    });
    std::fs::write(&seg, format!("{span}\n")).unwrap();
    let opts = crate::cache_event_log::CacheEventLogOptions {
        session_id: Some("sess-q".into()),
        window_hours: Some(24.0),
        ..Default::default()
    };
    let log = crate::cache_event_log::build_cache_event_log(&opts, &env);
    let rows = log["rows"].as_array().cloned().unwrap_or_default();
    assert_eq!(rows.len(), 1, "one ledger row: {log}");
    let row = &rows[0];
    assert_eq!(row["cacheMissReason"], serde_json::json!("below_min_cacheable"), "miss reason from the DURABLE row, body file absent: {row}");
    assert_eq!(row["cacheMissedTokens"], serde_json::json!(99));
    // The 1h/5m split rides the durable row too: the ttl derivation is what separates a TTL
    // expiry from a genuine break, and the split (5m=3, 1h=4) is the whole story. The row
    // surfaces it via cacheWriteTtl when the write is 1h-majority (4 > 3).
    assert_eq!(row["cacheWriteTtl"], serde_json::json!("1-hour"), "TTL split from the DURABLE row: {row}");
    let _ = std::fs::remove_dir_all(&data);
}

}

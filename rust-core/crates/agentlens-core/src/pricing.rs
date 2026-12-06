//! Port of src/shared/pricing.ts's LOGIC (TRDD-DMWOBWFH P4f) — lookupRates (normalize, exact,
//! longest-prefix, scheduled change), cacheWrite1hRate, the >200K tiering, calcTokenCostUsd.
//!
//! The RATES TABLE IS NOT PORTED. It is embedded from `pricing.json`, which
//! `scripts/export-pricing.js` derives from pricing.ts — the ONE table — and which
//! `pnpm run check-pricing-export` (wired into compile/package) fails the build on when stale.
//! Rates still change in exactly one place; this crate can only ever read them.

use serde_json::Value;
use std::sync::OnceLock;

use crate::summarize::helpers::parse_iso_ms;

const PRICING_JSON: &str = include_str!("../pricing.json");

fn table() -> &'static Value {
    static T: OnceLock<Value> = OnceLock::new();
    T.get_or_init(|| serde_json::from_str(PRICING_JSON).expect("pricing.json is valid JSON (generated)"))
}

/// The shipped table, plus the user override file merged over it (owner directive 2026-12-03).
///
/// The override file is `<dataDir>/pricing-overrides.json`, the same user-owned file the
/// TypeScript side reads (src/pricingOverrides.ts): a gateway can present models this build has
/// never heard of, and the user must be able to price them without a code change. Merging happens
/// HERE, on read, rather than into the OnceLock: the embedded table stays immutable, a long-lived
/// server sees an edited file, and a test can point `AGENTLENS_DATA_DIR` at a fixture.
///
/// Failure policy matches the TypeScript loader: a missing, unreadable or unparseable file is
/// ignored with one line on stderr and the shipped table stands. Pricing never fails a request.
fn local_pricing(dir: &std::path::Path) -> (serde_json::Map<String, Value>, serde_json::Map<String, Value>) {
    let doc = override_document_from(&dir.join("pricing-overrides.json"));
    let rates = doc.as_ref().and_then(|v| v["rates"].as_object()).cloned();
    let mut map = merge_over(shipped_rates_map().clone(), rates);
    let aliases = doc.as_ref().and_then(|v| v["aliases"].as_object()).into_iter().flatten()
        .map(|(id, target)| (normalize_model_id(id), target.clone())).collect();
    apply_aliases(&mut map, &aliases);
    (map, aliases)
}

fn apply_aliases(map: &mut serde_json::Map<String, Value>, aliases: &serde_json::Map<String, Value>) {
    // Resolve only exact local targets, one hop, and never replace an explicit local row.
    let resolved: Vec<_> = aliases.iter().filter_map(|(id, target)| {
        let id = normalize_model_id(id);
        if id.is_empty() || map.contains_key(&id) { return None; }
        let row = map.get(&normalize_model_id(target.as_str()?))?.clone();
        Some((id, row))
    }).collect();
    map.extend(resolved);
}

/// Merge override rows over a table: a row wins only on the numeric fields it states, and keys
/// normalize exactly like the shipped table. Shared with the test so the rule is tested directly.
fn merge_over(mut map: serde_json::Map<String, Value>, over: Option<serde_json::Map<String, Value>>) -> serde_json::Map<String, Value> {
    let Some(over) = over else { return map };
    for (id, row) in over {
        let key = normalize_model_id(&id);
        let mut merged = map.get(&key).and_then(Value::as_object).cloned().unwrap_or_default();
        if let Some(o) = row.as_object() {
            for (k, v) in o {
                // Only finite numbers pass, as in the TS merge: a string, null or NaN in the file
                // would otherwise price a session at 0 or NaN, and a wrong number is worse than an
                // ignored one.
                if v.is_number() {
                    merged.insert(k.clone(), v.clone());
                }
            }
        }
        map.insert(key, Value::Object(merged));
    }
    map
}

/// The shipped, embedded table alone. `table()` keeps the raw document so `pricing_last_updated`
/// still reports the shipped date, not an override file's.
fn shipped_rates_map() -> &'static serde_json::Map<String, Value> {
    static S: OnceLock<serde_json::Map<String, Value>> = OnceLock::new();
    S.get_or_init(|| table().get("rates").and_then(Value::as_object).cloned().expect("pricing.json carries rates"))
}

static SERVE_DATA_DIR: OnceLock<std::path::PathBuf> = OnceLock::new();

/// Set once by alcore after it claims the actual serve data directory, before pricing any calls.
pub fn configure_data_dir(dir: &std::path::Path) {
    let _ = SERVE_DATA_DIR.set(dir.to_owned());
}

fn pricing_data_dir() -> std::path::PathBuf {
    SERVE_DATA_DIR.get().cloned().unwrap_or_else(|| {
        ["AGENTLENS_DATA_DIR", "DATA_DIR"].into_iter().find_map(|key| {
            let value = std::env::var(key).ok()?;
            let value = value.trim();
            (!value.is_empty()).then(|| value.into())
        }).unwrap_or_else(|| std::path::PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".agentlens"))
    })
}

/// Read the user overrides on demand so their edits take effect without restarting.
fn override_document_from(path: &std::path::Path) -> Option<Value> {
    let text = match std::fs::read_to_string(path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
        Err(e) => { eprintln!("[pricing] {}: {e}, ignored", path.display()); return None; }
    };
    match serde_json::from_str::<Value>(&text) {
        Ok(v) => Some(v),
        Err(e) => { eprintln!("[pricing] {}: {e}, ignored", path.display()); None }
    }
}

#[cfg(test)]
fn override_rates_from(path: &std::path::Path) -> Option<serde_json::Map<String, Value>> {
    override_document_from(path)?.get("rates").and_then(Value::as_object).cloned()
}

pub fn pricing_last_updated() -> &'static str {
    table().get("lastUpdated").and_then(Value::as_str).unwrap_or("")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ModelRates {
    pub input_per_mtok: f64,
    pub cache_read_per_mtok: f64,
    pub cache_write_per_mtok: f64,
    pub cache_write_1h_per_mtok: Option<f64>,
    pub output_per_mtok: f64,
    pub context_window_tokens: f64,
    pub input_above_200k: Option<f64>,
    pub output_above_200k: Option<f64>,
    pub cache_read_above_200k: Option<f64>,
    pub cache_write_above_200k: Option<f64>,
    pub surcharge_threshold_tokens: Option<f64>,
}

fn num(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(Value::as_f64).unwrap_or(0.0)
}

fn opt(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}

fn rates_from(v: &Value) -> ModelRates {
    ModelRates {
        input_per_mtok: num(v, "inputPerMTok"),
        cache_read_per_mtok: num(v, "cacheReadPerMTok"),
        cache_write_per_mtok: num(v, "cacheWritePerMTok"),
        cache_write_1h_per_mtok: opt(v, "cacheWrite1hPerMTok"),
        output_per_mtok: num(v, "outputPerMTok"),
        context_window_tokens: num(v, "contextWindowTokens"),
        input_above_200k: opt(v, "inputAbove200kPerMTok"),
        output_above_200k: opt(v, "outputAbove200kPerMTok"),
        cache_read_above_200k: opt(v, "cacheReadAbove200kPerMTok"),
        cache_write_above_200k: opt(v, "cacheWriteAbove200kPerMTok"),
        surcharge_threshold_tokens: opt(v, "surchargeThresholdTokens"),
    }
}

/// normalizeModelId — lowercase, strip `-YYYY-MM-DD` or `-YYYYMMDD` suffix, trim.
fn normalize_model_id(model_id: &str) -> String {
    let lower = model_id.to_lowercase();
    let b = lower.as_bytes();
    let strip_date = |s: &str| -> Option<usize> {
        // -\d{4}-\d{2}-\d{2}$
        if s.len() >= 11 {
            let t = &s.as_bytes()[s.len() - 11..];
            if t[0] == b'-' && t[1..5].iter().all(u8::is_ascii_digit) && t[5] == b'-'
                && t[6..8].iter().all(u8::is_ascii_digit) && t[8] == b'-' && t[9..11].iter().all(u8::is_ascii_digit)
            {
                return Some(s.len() - 11);
            }
        }
        None
    };
    let mut cut = strip_date(&lower).unwrap_or(b.len());
    // -\d{8}$ (applied after the first strip, as the TS chain does)
    let s2 = &lower[..cut];
    if s2.len() >= 9 {
        let t = &s2.as_bytes()[s2.len() - 9..];
        if t[0] == b'-' && t[1..].iter().all(u8::is_ascii_digit) {
            cut = s2.len() - 9;
        }
    }
    lower[..cut].trim().to_owned()
}

/// applyScheduledChange — the CALL's timestamp decides; unparseable/absent ⇒ now.
fn apply_scheduled_change(entry: &Value, at_iso: Option<&str>, now_ms: f64) -> ModelRates {
    let base = rates_from(entry);
    let Some(change) = entry.get("scheduledChange") else { return base };
    let Some(effective) = change.get("from").and_then(Value::as_str).and_then(parse_iso_ms) else { return base };
    let at = at_iso.and_then(parse_iso_ms).unwrap_or(now_ms);
    if at >= effective {
        if let Some(over) = change.get("rates") {
            let mut merged = entry.as_object().cloned().unwrap_or_default();
            if let Some(o) = over.as_object() {
                for (k, v) in o {
                    merged.insert(k.clone(), v.clone());
                }
            }
            return rates_from(&Value::Object(merged));
        }
    }
    base
}

fn exact_rates(map: &serde_json::Map<String, Value>, normalized: &str, at_iso: Option<&str>, now_ms: f64) -> Option<ModelRates> {
    map.get(normalized).map(|row| apply_scheduled_change(row, at_iso, now_ms))
}

fn prefix_rates(map: &serde_json::Map<String, Value>, normalized: &str, at_iso: Option<&str>, now_ms: f64) -> Option<ModelRates> {
    let key = map.keys().filter(|key| !key.is_empty() && normalized.starts_with(key.as_str())).max_by_key(|key| key.len())?;
    exact_rates(map, key, at_iso, now_ms)
}

/// The numeric legacy API stays local-only: a partial feed row cannot be represented here.
pub fn lookup_rates(model_id: &str, at_iso: Option<&str>, now_ms: f64) -> Option<ModelRates> {
    let normalized = normalize_model_id(model_id);
    if normalized.is_empty() {
        return None;
    }
    let (map, _) = local_pricing(&pricing_data_dir());
    exact_rates(&map, &normalized, at_iso, now_ms).or_else(|| prefix_rates(&map, &normalized, at_iso, now_ms))
}

use crate::pricing_feed::{model_snapshot, FeedLookup, FeedRates, ModelSnapshot};

pub(crate) enum CheckedRates {
    Local(ModelRates),
    Feed(FeedRates),
}

/// Pin the local table and one feed identity for a ledger request or transcript blend.
pub(crate) struct PricingSnapshot {
    local: serde_json::Map<String, Value>,
    aliases: serde_json::Map<String, Value>,
    feed: Option<std::sync::Arc<ModelSnapshot>>,
}

impl PricingSnapshot {
    pub(crate) fn load() -> Self {
        Self::from_dir(&pricing_data_dir())
    }

    pub(crate) fn from_dir(dir: &std::path::Path) -> Self {
        let (local, aliases) = local_pricing(dir);
        Self { local, aliases, feed: model_snapshot(dir) }
    }

    pub(crate) fn rates(&self, model_id: &str, at_iso: Option<&str>, now_ms: f64) -> Option<CheckedRates> {
        let normalized = normalize_model_id(model_id);
        if normalized.is_empty() {
            return None;
        }
        if let Some(local) = exact_rates(&self.local, &normalized, at_iso, now_ms) {
            return Some(CheckedRates::Local(local));
        }
        let feed = |id| self.feed.as_ref().map_or(FeedLookup::Missing, |snapshot| snapshot.lookup(id));
        if let Some(target) = self.aliases.get(&normalized).and_then(Value::as_str) {
            match feed(target) {
                FeedLookup::Exact(rates) => return Some(CheckedRates::Feed(rates)),
                FeedLookup::Ambiguous => return None,
                FeedLookup::Missing => {}
            }
        }
        // Feed ids are exact; a known conflict must not be hidden by a local family guess.
        match feed(model_id) {
            FeedLookup::Exact(rates) => Some(CheckedRates::Feed(rates)),
            FeedLookup::Ambiguous => None,
            FeedLookup::Missing => prefix_rates(&self.local, &normalized, at_iso, now_ms).map(CheckedRates::Local),
        }
    }
}

impl CheckedRates {
    pub(crate) fn input_rate(&self) -> f64 {
        match self {
            Self::Local(r) => r.input_per_mtok,
            Self::Feed(r) => r.input,
        }
    }

    pub(crate) fn cost(&self, tokens: [f64; 4], cache_write_1h: f64) -> Option<f64> {
        if !tokens.iter().all(|n| n.is_finite() && *n >= 0.0) || !cache_write_1h.is_finite() {
            return None;
        }
        let cost = match *self {
            Self::Local(r) => calc_local_cost(tokens, cache_write_1h, r),
            // Feed cacheWrite is a flat, explicit rate. Never infer a different TTL rate.
            Self::Feed(r) => tokens.into_iter().zip([Some(r.input), r.cache_read, r.cache_write, Some(r.output)])
                .try_fold(0.0, |sum, (n, rate)| if n == 0.0 { Some(sum) } else { Some(sum + n / 1_000_000.0 * rate?) })?,
        };
        (cost.is_finite() && cost >= 0.0).then_some(cost)
    }
}

impl PricingSnapshot {
    pub(crate) fn checked_token_cost_usd(
        &self, tokens: [f64; 4], model_id: &str, cache_write_1h: f64, at_iso: Option<&str>, now_ms: f64,
    ) -> Option<f64> {
        self.rates(model_id, at_iso, now_ms)?.cost(tokens, cache_write_1h)
    }
}

/// cacheWrite1hRate — explicit wins; else 2× input ONLY for the Anthropic 1.25× shape.
pub fn cache_write_1h_rate(r: &ModelRates) -> f64 {
    if let Some(x) = r.cache_write_1h_per_mtok {
        return x;
    }
    let anthropic_shape = r.cache_write_per_mtok > 0.0 && (r.cache_write_per_mtok - r.input_per_mtok * 1.25).abs() < 1e-9;
    if anthropic_shape { r.input_per_mtok * 2.0 } else { r.cache_write_per_mtok }
}

/// calcTokenCostUsd — the write-time per-call path with the long-context surcharge: a
/// WHOLE-REQUEST STEP on total input size (input + cacheRead + cacheWrite), never marginal
/// per-bucket tiering — every provider that tiers keys the rate on the request's size
/// (TRDD-R4DHDK7L; sources in pricing.ts's ModelRates comment).
// 8 positional args is over clippy's 7, deliberately: this signature is argument-for-argument
// the TS `calcTokenCostUsd`, and the two are diffed against each other whenever a rate changes.
// Bundling them into a struct here would break that line-by-line comparison for no caller gain.
#[allow(clippy::too_many_arguments)]
pub fn calc_token_cost_usd(
    input_tokens: f64,
    cache_read_tokens: f64,
    cache_write_tokens: f64,
    output_tokens: f64,
    model_id: &str,
    cache_write_1h_tokens: f64,
    at_iso: Option<&str>,
    now_ms: f64,
) -> f64 {
    lookup_rates(model_id, at_iso, now_ms).map_or(0.0, |rates| {
        calc_local_cost([input_tokens, cache_read_tokens, cache_write_tokens, output_tokens], cache_write_1h_tokens, rates)
    })
}

fn calc_local_cost(
    [input_tokens, cache_read_tokens, cache_write_tokens, output_tokens]: [f64; 4],
    cache_write_1h_tokens: f64,
    r: ModelRates,
) -> f64 {
    let w1h = cache_write_1h_tokens.min(cache_write_tokens).max(0.0);
    let w5m = cache_write_tokens - w1h;
    let rate_1h = cache_write_1h_rate(&r);
    let total_input = input_tokens + cache_read_tokens + cache_write_tokens;
    let threshold = r.surcharge_threshold_tokens.unwrap_or(200_000.0);
    if let (Some(input_above), true) = (r.input_above_200k, total_input > threshold) {
        // Whole-request step: every bucket at the premium rate. Premium 1h write derives 2x the
        // premium input only for the Anthropic 1.25x shape — mirrors cache_write_1h_rate and the
        // TS body exactly.
        let w_above = r.cache_write_above_200k.unwrap_or(0.0);
        let anthropic_shape = w_above > 0.0 && (w_above - input_above * 1.25).abs() < 1e-9;
        let w1h_above_rate = if anthropic_shape { input_above * 2.0 } else { w_above };
        return (input_tokens / 1_000_000.0) * input_above
            + (cache_read_tokens / 1_000_000.0) * r.cache_read_above_200k.unwrap_or(0.0)
            + (w5m / 1_000_000.0) * w_above
            + (w1h / 1_000_000.0) * w1h_above_rate
            + (output_tokens / 1_000_000.0) * r.output_above_200k.unwrap_or(0.0);
    }
    (input_tokens / 1_000_000.0) * r.input_per_mtok
        + (cache_read_tokens / 1_000_000.0) * r.cache_read_per_mtok
        + (w5m / 1_000_000.0) * r.cache_write_per_mtok
        + (w1h / 1_000_000.0) * rate_1h
        + (output_tokens / 1_000_000.0) * r.output_per_mtok
}

#[cfg(test)]
mod tests {
    use super::*;

    // The Rust half of the `scheduledChange` contract. It exists because NO entry in pricing.json
    // carries a scheduledChange any more — sonnet-5's was withdrawn upstream (CC 2.1.243) and
    // removed 2026-09-04 — so nothing in the generated table or the parity fixtures exercises this
    // branch, and it would have gone dark on the Rust side while TS kept coverage. Mirrors the
    // `applyScheduledChange` block in src/test/pricing.test.ts; keep the two in step.
    //
    // Pinning it against a SYNTHETIC entry rather than whichever model happens to have a promo is
    // the point: a test aimed at a live promo asserts a vendor's announcement, and this one was
    // asserting a withdrawn one for three days.
    fn promo() -> Value {
        serde_json::json!({
            "inputPerMTok": 2.0, "cacheReadPerMTok": 0.2, "cacheWritePerMTok": 2.5,
            "outputPerMTok": 10.0, "contextWindowTokens": 1_000_000,
            "multiplier": 0, "multiplierAnnualPostJun1": 0,
            "scheduledChange": {
                "from": "2026-09-01T00:00:00Z", "note": "test fixture",
                "rates": { "inputPerMTok": 3.0, "cacheReadPerMTok": 0.3,
                           "cacheWritePerMTok": 3.75, "outputPerMTok": 15.0 }
            }
        })
    }
    const NOW: f64 = 1_788_228_000_000.0; // 2026-09-01T02:00:00Z — after the fixture's change

    #[test]
    fn before_the_change_date_keeps_the_pre_change_rate() {
        let r = apply_scheduled_change(&promo(), Some("2026-08-15T12:00:00Z"), NOW);
        assert_eq!(r.input_per_mtok, 2.0);
        assert_eq!(r.output_per_mtok, 10.0);
    }

    #[test]
    fn on_or_after_the_change_date_gets_the_new_rate() {
        let r = apply_scheduled_change(&promo(), Some("2026-09-01T00:00:00Z"), NOW);
        assert_eq!(r.input_per_mtok, 3.0);
        assert_eq!(r.cache_read_per_mtok, 0.3);
        assert_eq!(r.cache_write_per_mtok, 3.75);
        assert_eq!(r.output_per_mtok, 15.0);
    }

    // A call recorded at the old rate must report the old rate forever. A table that only knows
    // "the current rate" rewrites history on every rate change.
    #[test]
    fn a_historical_call_keeps_its_original_rate() {
        assert_eq!(apply_scheduled_change(&promo(), Some("2026-07-01T00:00:00Z"), NOW).input_per_mtok, 2.0);
    }

    // An unparseable timestamp must resolve like an ABSENT one (fall back to `now`), never pin to
    // the pre-change rate. In TS this guards a NaN comparison that silently returns false forever;
    // Rust's Option makes the same mistake available as `unwrap_or(pre_change)`.
    #[test]
    fn an_unparseable_timestamp_falls_back_to_now_not_to_the_old_rate() {
        let garbage = apply_scheduled_change(&promo(), Some("not-a-date"), NOW);
        let absent = apply_scheduled_change(&promo(), None, NOW);
        assert_eq!(garbage.input_per_mtok, absent.input_per_mtok);
        assert_eq!(garbage.input_per_mtok, 3.0, "NOW is after the change, so both must be post-change");
    }

    #[test]
    fn an_unparseable_change_date_leaves_the_rates_untouched() {
        let mut broken = promo();
        broken["scheduledChange"]["from"] = serde_json::json!("whenever");
        assert_eq!(apply_scheduled_change(&broken, Some("2027-01-01T00:00:00Z"), NOW).input_per_mtok, 2.0);
    }

    #[test]
    fn an_entry_with_no_scheduled_change_is_unaffected_by_a_timestamp() {
        let mut plain = promo();
        plain.as_object_mut().unwrap().remove("scheduledChange");
        let a = apply_scheduled_change(&plain, Some("2026-01-01T00:00:00Z"), NOW);
        let b = apply_scheduled_change(&plain, Some("2027-01-01T00:00:00Z"), NOW);
        assert_eq!(a.input_per_mtok, b.input_per_mtok);
    }

    // TRDD-K4XQ7M2B review follow-up (twin of the pricing.test.ts cases): the 1h argument is a PART of
    // the cache write. Nothing upstream enforces 1h <= cache_creation, so the clamp lives here.
    #[test]
    fn a_1h_count_larger_than_the_cache_write_is_clamped_and_a_negative_one_ignored() {
        let over = calc_token_cost_usd(0.0, 0.0, 1_000_000.0, 0.0, "claude-opus-5", 3_000_000.0, None, NOW);
        let neg = calc_token_cost_usd(0.0, 0.0, 1_000_000.0, 0.0, "claude-opus-5", -500_000.0, None, NOW);
        assert!((over - 10.0).abs() < 1e-9, "over-large 1h must clamp to the write: {over}");
        assert!((neg - 6.25).abs() < 1e-9, "negative 1h must be ignored: {neg}");
    }

    // gemini-2.5-pro has cacheWritePerMTok 0 (not the Anthropic 1.25x shape): 1h tokens price at the
    // entry's own write rate, never a derived 2x input. 50k in + 50k 1h write = $0.0625, not $0.1875.
    // Scope: guards against a derived 2x-of-input rate on a non-1.25x-shaped entry only; it cannot tell 1h-at-own-write-rate from 1h-at-0 because this entry's write rate is 0.
    #[test]
    fn one_hour_tokens_on_a_non_anthropic_shaped_entry_cost_the_same_as_all_5m() {
        let all_5m = calc_token_cost_usd(50_000.0, 0.0, 50_000.0, 0.0, "gemini-2.5-pro", 0.0, None, NOW);
        let with_1h = calc_token_cost_usd(50_000.0, 0.0, 50_000.0, 0.0, "gemini-2.5-pro", 50_000.0, None, NOW);
        assert_eq!(with_1h, all_5m);
        assert!((with_1h - 0.0625).abs() < 1e-12, "expected $0.0625, got {with_1h}");
    }
    // The retraction itself, pinned on the real table: sonnet-5 must be $2/$10 at EVERY timestamp,
    // including dates past the flip that was removed.
    #[test]
    fn sonnet_5_is_two_and_ten_at_every_timestamp() {
        for at in ["2026-07-01T00:00:00Z", "2026-09-01T00:00:00Z", "2027-01-01T00:00:00Z"] {
            let r = lookup_rates("claude-sonnet-5", Some(at), NOW).expect("sonnet-5 is in the table");
            assert_eq!(r.input_per_mtok, 2.0, "input at {at}");
            assert_eq!(r.output_per_mtok, 10.0, "output at {at}");
        }
    }


    // Runtime overrides (owner directive 2026-12-03): the SAME merge rule as the TypeScript side,
    // against a real file, because the two implementations read one user-owned document.
    // Exercises the file half directly (no process-global env), so it cannot disturb other tests.
    #[test]
    fn an_override_file_prices_an_unknown_gateway_model_and_a_bad_value_is_ignored() {
        let dir = std::env::temp_dir().join(format!("alcore-pricing-override-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("pricing-overrides.json");
        std::fs::write(
            &path,
            r#"{"rates": {"subq-savant-1.4": {"inputPerMTok": 0.1, "outputPerMTok": 0.5, "contextWindowTokens": 4000000}, "claude-sonnet-5": {"inputPerMTok": 99, "outputPerMTok": "nope"}}}"#,
        )
        .expect("write override");
        let over = override_rates_from(&path).expect("the file parses");
        let merged = merge_over(shipped_rates_map().clone(), Some(over));
        let savant = merged.get("subq-savant-1.4").expect("the override adds the model");
        let r = rates_from(savant);
        assert_eq!(r.input_per_mtok, 0.1);
        assert_eq!(r.output_per_mtok, 0.5);
        assert_eq!(r.context_window_tokens, 4_000_000.0);
        // A partial row wins only on the fields it states: output survives an input-only override,
        // and a non-numeric value is ignored rather than becoming 0.
        let sonnet = rates_from(merged.get("claude-sonnet-5").expect("shipped entry"));
        assert_eq!(sonnet.input_per_mtok, 99.0);
        assert_eq!(sonnet.output_per_mtok, 10.0, "a string output must be ignored, not zeroed");
        // A missing file is no override, and the shipped table is untouched either way.
        assert!(override_rates_from(&dir.join("absent.json")).is_none());
        assert!(shipped_rates_map().get("subq-savant-1.4").is_none(), "the shipped table is untouched");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

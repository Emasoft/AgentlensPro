//! Collector-owned snapshots of the public llmpricing.dev feeds. Downloaded URLs in the JSON
//! are metadata only; this worker never follows them or writes user pricing overrides.

use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime};

const FRESH_FOR: Duration = Duration::from_secs(24 * 60 * 60);
const FIRST_RETRY: Duration = Duration::from_secs(5 * 60);
const MAX_RETRY: Duration = Duration::from_secs(60 * 60);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_BODY_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Clone, Copy)]
struct Feed {
    rows: &'static str,
    file: &'static str,
    url: &'static str,
    usable: fn(&Value) -> bool,
}

const FEEDS: [Feed; 2] = [
    Feed {
        rows: "models",
        file: "models.json",
        url: "https://llmpricing.dev/api/models.json",
        usable: usable_model,
    },
    Feed {
        rows: "providers",
        file: "providers.json",
        url: "https://llmpricing.dev/api/providers.json",
        usable: usable_provider,
    },
];

fn id_segment(segment: &str) -> bool {
    segment.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && segment.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

fn usable_model(row: &Value) -> bool {
    model_rate(row).is_some()
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct FeedRates {
    pub input: f64,
    pub output: f64,
    pub cache_read: Option<f64>,
    pub cache_write: Option<f64>,
}

fn model_rate(row: &Value) -> Option<(&str, FeedRates)> {
    let id = row["id"].as_str().filter(|id| id.split('/').all(id_segment))?;
    let price = |v: &Value| v.as_f64().filter(|n| n.is_finite() && *n >= 0.0);
    // Select one complete offer; never fill its missing cache rates from another offer.
    let rate = ["official", "reference"].into_iter().find_map(|key| {
        let offer = &row[key];
        Some(FeedRates {
            input: price(&offer["input"])?,
            output: price(&offer["output"])?,
            cache_read: price(&offer["cacheRead"]),
            cache_write: price(&offer["cacheWrite"]),
        })
    })?;
    Some((id, rate))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum FeedLookup {
    Missing,
    Ambiguous,
    Exact(FeedRates),
}

type ModelIndex = std::collections::HashMap<String, FeedLookup>;

fn index_models(body: &[u8]) -> Option<ModelIndex> {
    let doc: Value = serde_json::from_slice(body).ok()?;
    let mut index = ModelIndex::new();
    let mut add = |key: &str, rates| {
        let known = FeedLookup::Exact(rates);
        index.entry(key.to_ascii_lowercase()).and_modify(|previous| {
            if *previous != known {
                *previous = FeedLookup::Ambiguous;
            }
        }).or_insert(known);
    };
    for (id, rates) in doc["models"].as_array()?.iter().filter_map(model_rate) {
        add(id, rates);
        if let Some((_, short)) = id.rsplit_once('/') {
            add(short, rates);
        }
    }
    Some(index)
}

#[derive(PartialEq, Eq)]
struct FileIdentity {
    len: u64,
    modified: Option<SystemTime>,
    #[cfg(unix)]
    inode: (u64, u64, i64, i64),
    #[cfg(not(unix))]
    created: Option<SystemTime>,
}

impl From<&fs::Metadata> for FileIdentity {
    fn from(meta: &fs::Metadata) -> Self {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        Self {
            len: meta.len(),
            modified: meta.modified().ok(),
            #[cfg(unix)]
            inode: (meta.dev(), meta.ino(), meta.ctime(), meta.ctime_nsec()),
            #[cfg(not(unix))]
            created: meta.created().ok(),
        }
    }
}

pub(crate) struct ModelSnapshot(ModelIndex);

impl ModelSnapshot {
    pub(crate) fn lookup(&self, id: &str) -> FeedLookup {
        self.0.get(&id.trim().to_ascii_lowercase()).copied().unwrap_or(FeedLookup::Missing)
    }
}

#[derive(Default)]
struct ModelCache(Option<(PathBuf, FileIdentity, Option<Arc<ModelSnapshot>>)>);

impl ModelCache {
    fn snapshot(&mut self, file: &Path) -> Option<Arc<ModelSnapshot>> {
        let Ok(meta) = fs::metadata(file) else {
            self.0 = None;
            return None;
        };
        if !meta.is_file() || meta.len() > MAX_BODY_BYTES {
            self.0 = None;
            return None;
        }
        let identity = FileIdentity::from(&meta);
        if !self.0.as_ref().is_some_and(|(path, key, _)| path == file && *key == identity) {
            self.0 = None;
            let mut opts = OpenOptions::new();
            opts.read(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                // The path can become a FIFO between stat and open. Never block on it.
                opts.custom_flags(libc::O_NONBLOCK);
            }
            let mut opened = opts.open(file).ok()?;
            let meta = opened.metadata().ok()?;
            if !meta.is_file() || FileIdentity::from(&meta) != identity {
                return None;
            }
            let mut body = Vec::new();
            // A sentinel byte detects concurrent growth without reading an unbounded file.
            if (&mut opened).take(identity.len + 1).read_to_end(&mut body).is_err()
                || body.len() as u64 != identity.len
                || !opened.metadata().is_ok_and(|meta| FileIdentity::from(&meta) == identity)
            {
                return None;
            }
            self.0 = Some((file.to_owned(), identity, index_models(&body).map(ModelSnapshot).map(Arc::new)));
        }
        self.0.as_ref().and_then(|(_, _, snapshot)| snapshot.clone())
    }
}

pub(crate) fn model_snapshot(data_dir: &Path) -> Option<Arc<ModelSnapshot>> {
    static CACHE: Mutex<ModelCache> = Mutex::new(ModelCache(None));
    CACHE.lock().unwrap_or_else(|e| e.into_inner()).snapshot(&data_dir.join(FEEDS[0].file))
}

fn usable_provider(row: &Value) -> bool {
    row["id"].as_str().is_some_and(id_segment)
}

fn validate(feed: Feed, body: &[u8]) -> Result<(), String> {
    if body.len() as u64 > MAX_BODY_BYTES {
        return Err("response exceeds 8 MiB".into());
    }
    let doc: Value = serde_json::from_slice(body).map_err(|e| format!("invalid JSON: {e}"))?;
    if doc[feed.rows].as_array().is_some_and(|rows| rows.iter().any(feed.usable)) {
        Ok(())
    } else {
        Err(format!("no usable rows in {} array", feed.rows))
    }
}

fn https_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .timeout_global(Some(REQUEST_TIMEOUT))
        .build()
        .into()
}
fn download(agent: &ureq::Agent, feed: Feed) -> Result<Vec<u8>, String> {
    let mut res = agent.get(feed.url).header("Accept", "application/json")
        .call().map_err(|e| e.to_string())?;
    if res.status() != ureq::http::StatusCode::OK {
        return Err(format!("unexpected HTTP {}", res.status()));
    }
    // Bound the bytes delivered by the reader, even for compressed or chunked responses. Read
    // one byte past the cap so a valid JSON prefix of an oversized response cannot be published.
    let mut body = Vec::new();
    res.body_mut().as_reader().take(MAX_BODY_BYTES + 1)
        .read_to_end(&mut body).map_err(|e| e.to_string())?;
    validate(feed, &body)?;
    Ok(body)
}

fn fresh_for(modified: Option<SystemTime>, now: SystemTime) -> Duration {
    // A future mtime (e.g. after a clock correction) is not evidence of a recent refresh.
    modified.and_then(|mtime| now.duration_since(mtime).ok())
        .map_or(Duration::ZERO, |age| FRESH_FOR.saturating_sub(age))
}

#[derive(Default)]
struct Retry {
    not_before: Option<Instant>,
    delay: Duration,
}

impl Retry {
    fn remaining(&self, now: Instant) -> Duration {
        self.not_before.map_or(Duration::ZERO, |at| at.saturating_duration_since(now))
    }

    fn failed(&mut self, now: Instant) {
        self.delay = (self.delay * 2).clamp(FIRST_RETRY, MAX_RETRY);
        self.not_before = Some(now + self.delay);
    }
}

const LOCK_RETRY: Duration = Duration::from_secs(30);

struct FeedLock<'a> {
    // Closing this handle releases the OS lock, even on process death. Never unlink the
    // path: another process with the old inode open would then lock a different file.
    _file: fs::File,
    data_dir: &'a Path,
}

impl<'a> FeedLock<'a> {
    fn try_acquire(data_dir: &'a Path) -> io::Result<Self> {
        let lock_path = data_dir.join("pricing-feeds.lock");
        let file = OpenOptions::new().read(true).write(true).create(true).truncate(false)
            .open(&lock_path).map_err(|e| {
                io::Error::new(e.kind(), format!("open pricing feed lock {}: {e}", lock_path.display()))
            })?;
        fs2::FileExt::try_lock_exclusive(&file).map_err(|e| {
            if e.raw_os_error() == fs2::lock_contended_error().raw_os_error() {
                io::Error::new(io::ErrorKind::WouldBlock, format!(
                    "pricing feed lock {} is busy; retry after the current refresh finishes",
                    lock_path.display(),
                ))
            } else {
                io::Error::new(e.kind(), format!("lock {}: {e}", lock_path.display()))
            }
        })?;
        Ok(Self { _file: file, data_dir })
    }
}
const OPEN: u8 = 0;
const REQUEST_IN_FLIGHT: u8 = 1;
const STOPPING: u8 = 2;

#[derive(Default)]
struct RefreshGate {
    admission: AtomicU8,
    writing: Mutex<()>,
}

impl RefreshGate {
    fn is_stopping(&self) -> bool {
        self.admission.load(Ordering::Acquire) == STOPPING
    }

    fn stop(&self) {
        self.admission.swap(STOPPING, Ordering::AcqRel);
    }

    fn request<T>(&self, download: impl FnOnce() -> T) -> Option<T> {
        // Admission and stop are transitions of the same state. A winning admission is
        // in flight even if the blocking HTTP callback has not yet reached the socket.
        self.admission
            .compare_exchange(OPEN, REQUEST_IN_FLIGHT, Ordering::AcqRel, Ordering::Acquire)
            .ok()?;
        let result = download();
        // Completion must never reopen admission if stop won during the request.
        let _ = self.admission.compare_exchange(
            REQUEST_IN_FLIGHT, OPEN, Ordering::AcqRel, Ordering::Acquire,
        );
        Some(result)
    }

    fn can_release_ownership(&self) -> bool {
        self.is_stopping() && self.writing.try_lock().is_ok()
    }

    fn write_guard(&self) -> io::Result<std::sync::MutexGuard<'_, ()>> {
        let guard = self.writing.lock().map_err(|_| io::Error::other("publication gate poisoned"))?;
        self.check_stopping()?;
        Ok(guard)
    }

    fn check_stopping(&self) -> io::Result<()> {
        if self.is_stopping() {
            Err(io::Error::other("pricing feed worker stopping"))
        } else {
            Ok(())
        }
    }

    fn refresh(&self, agent: &ureq::Agent, feed: Feed, lock: Option<&FeedLock<'_>>) -> Option<Result<(), String>> {
        Some(self.request(|| download(agent, feed))?
            .map_err(|e| format!("fetch {}: {e}", feed.url))
            .and_then(|body| {
                // No lock means validation-only: not even a staging file may be created.
                if let Some(lock) = lock {
                    self.publish(lock, feed, &body, || {}).map_err(|e| {
                        format!("publish {}: {e}", lock.data_dir.join(feed.file).display())
                    })?;
                }
                Ok(())
            }))
    }

    fn publish(&self, lock: &FeedLock<'_>, feed: Feed, body: &[u8], before_rename: impl FnOnce()) -> io::Result<()> {
        // Serialize all disk writes (including temp cleanup) against the ownership barrier, not
        // only rename. No network or JSON parsing holds this gate.
        let _guard = self.write_guard()?;
        let dest = lock.data_dir.join(feed.file);
        let tmp = lock.data_dir.join(format!("{}.refresh.tmp", feed.file));
        // The writer lock covers the fixed staging path. Discard a killed writer’s temp file
        // without following symlinks; create_new must not truncate an existing inode.
        match fs::remove_file(&tmp) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
        let mut file = OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        let staged = file.write_all(body).and_then(|()| file.sync_all());
        drop(file);
        // Same-directory rename replaces the last good snapshot in one operation. Any failure
        // before it touches only the staging file. Check stop again with the gate still held.
        let result = staged.and_then(|()| {
            before_rename();
            self.check_stopping()?;
            fs::rename(&tmp, &dest)
        });
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        result
    }
}

struct Schedule {
    data_dir: PathBuf,
    retry: [Retry; FEEDS.len()],
}

impl Schedule {
    fn refresh_due(&mut self, gate: &RefreshGate) -> Option<Duration> {
        // Take the process-wide writer lock before inspecting mtimes: a forced sync may have
        // published since our last wake. Hold it until every due download and rename is done.
        let lock = {
            let _guard = gate.write_guard().ok()?;
            FeedLock::try_acquire(&self.data_dir)
        };
        let lock = match lock {
            Ok(lock) => lock,
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => return Some(LOCK_RETRY),
            Err(e) => {
                eprintln!("{} alcore: pricing feeds: {e}", crate::log_ts());
                return Some(FIRST_RETRY);
            }
        };
        let mut next = Instant::now() + FRESH_FOR;
        let mut agent = None;
        for (feed, retry) in FEEDS.into_iter().zip(&mut self.retry) {
            if gate.is_stopping() {
                return None;
            }
            let mtime = fs::symlink_metadata(self.data_dir.join(feed.file)).ok()
                .filter(|m| m.is_file() && m.len() > 0 && m.len() <= MAX_BODY_BYTES)
                .and_then(|m| m.modified().ok());
            let now = Instant::now();
            let fresh = fresh_for(mtime, SystemTime::now());
            if !fresh.is_zero() {
                *retry = Retry::default();
            }
            let wait = fresh.max(retry.remaining(now));
            if !wait.is_zero() {
                next = next.min(now + wait);
                continue;
            }
            let agent = agent.get_or_insert_with(https_agent);
            let result = gate.refresh(agent, feed, Some(&lock))?;
            if gate.is_stopping() {
                return None;
            }
            let finished = Instant::now();
            match result {
                Ok(()) => *retry = Retry::default(),
                Err(e) => {
                    retry.failed(finished);
                    eprintln!("{} alcore: pricing feed {}: {e}", crate::log_ts(), feed.file);
                }
            }
            next = next.min(finished + retry.not_before.map_or(FRESH_FOR, |at| at - finished));
        }
        Some(next.saturating_duration_since(Instant::now()))
    }
}

/// Fetch and validate both public feeds, bypassing the collector’s freshness and backoff.
/// A dry run performs no filesystem operations; a real run holds the writer lock for both feeds.
pub fn sync_once(data_dir: &Path, dry_run: bool) -> Value {
    sync_with(data_dir, dry_run, &https_agent(), FEEDS)
}

fn sync_with(data_dir: &Path, dry_run: bool, agent: &ureq::Agent, feeds: [Feed; 2]) -> Value {
    fn outcome(result: Result<(), String>) -> Value {
        match result {
            Ok(()) => serde_json::json!({"ok": true}),
            Err(error) => serde_json::json!({"ok": false, "error": error}),
        }
    }

    let lock = if dry_run {
        Ok(None)
    } else {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("create data directory {}: {e}", data_dir.display()))
            .and_then(|()| FeedLock::try_acquire(data_dir).map(Some).map_err(|e| e.to_string()))
    };
    let [models, providers] = match lock {
        Ok(lock) => {
            let gate = RefreshGate::default();
            feeds.map(|feed| outcome(gate.refresh(agent, feed, lock.as_ref())
                .unwrap_or_else(|| Err("pricing feed request was not admitted".into()))))
        }
        Err(error) => [outcome(Err(error.clone())), outcome(Err(error))],
    };
    serde_json::json!({
        "ok": models["ok"] == true && providers["ok"] == true,
        "models": models,
        "providers": providers,
    })
}

/// The collector starts one worker after claiming its data directory. Blocking HTTP and file I/O
/// run serially on the background runtime’s blocking pool; the 24h sleep holds no blocking thread.
pub struct RefreshWorker {
    gate: Arc<RefreshGate>,
    task: tokio::task::JoinHandle<()>,
}

impl RefreshWorker {
    pub fn spawn(runtime: &tokio::runtime::Runtime, data_dir: PathBuf) -> Self {
        let gate = Arc::new(RefreshGate::default());
        let worker_gate = Arc::clone(&gate);
        let task = runtime.spawn(async move {
            let mut schedule = Schedule { data_dir, retry: Default::default() };
            while !worker_gate.is_stopping() {
                let gate = Arc::clone(&worker_gate);
                let Ok((returned, Some(delay))) = tokio::task::spawn_blocking(move || {
                    let delay = schedule.refresh_due(&gate);
                    (schedule, delay)
                }).await else {
                    break;
                };
                schedule = returned;
                tokio::time::sleep(delay).await;
            }
        });
        Self { gate, task }
    }

    pub fn stop(&self) {
        self.gate.stop();
        // Aborting a Tokio task does not stop already running blocking work. The gate is the
        // authority for that work, not the JoinHandle or runtime shutdown timeout.
        self.task.abort();
    }

    pub fn can_release_ownership(&self) -> bool {
        self.gate.can_release_ownership()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_pricing_snapshot_reuses_identity_and_keeps_old_generation_pinned() {
        let dir = Scratch::new("native-reader");
        let file = dir.0.join(FEEDS[0].file);
        fs::write(&file, br#"{"models":[
            {"id":"Lab/Sol","official":{"input":2,"output":10,"cacheRead":0.1,"cacheWrite":2.5}},
            {"id":"Other/Sol","reference":{"input":2,"output":10,"cacheRead":0.1,"cacheWrite":2.5}},
            {"id":"Bad/../Sol","official":{"input":9,"output":9}}
        ]}"#).unwrap();
        let mut cache = ModelCache::default();
        let first = cache.snapshot(&file).unwrap();
        assert!(Arc::ptr_eq(&first, &cache.snapshot(&file).unwrap()));
        let rates = FeedRates { input: 2.0, output: 10.0, cache_read: Some(0.1), cache_write: Some(2.5) };
        assert_eq!(first.lookup(" LAB/SOL "), FeedLookup::Exact(rates));
        assert_eq!(first.lookup("sol"), FeedLookup::Exact(rates));
        assert_eq!(first.lookup("unknown/sol"), FeedLookup::Missing);
        assert_eq!(first.lookup("sol-20261206"), FeedLookup::Missing);

        let next = dir.0.join("staged.json");
        fs::write(&next, br#"{"models":[
            {"id":"lab/sol","official":{"input":2,"output":10}},
            {"id":"other/sol","official":{"input":2,"output":10,"cacheWrite":0}}
        ]}"#).unwrap();
        fs::rename(&next, &file).unwrap();
        assert_eq!(cache.snapshot(&file).unwrap().lookup("sol"), FeedLookup::Ambiguous);
        assert_eq!(first.lookup("sol"), FeedLookup::Exact(rates));
    }

    #[test]
    fn requires_a_usable_row_for_each_feed_shape() {
        let [models, providers] = FEEDS;
        assert!(validate(models, br#"{"models":[null,{"id":"lab/x-1","official":{"input":0,"output":2}}]}"#).is_ok());
        assert!(validate(models, br#"{"models":[{"id":"lab/x","reference":{"input":1,"output":2}}]}"#).is_ok());
        for bad in [
            r#"{"models":[]}"#,
            r#"{"models":{}}"#,
            r#"{"models":[{"id":"lab/../x","official":{"input":1,"output":2}}]}"#,
            r#"{"models":[{"id":"lab/x","official":{"input":-1,"output":2}}]}"#,
            r#"{"models":[{"id":"lab/x","official":{"input":1e999,"output":2}}]}"#,
            r#"{"models":[{"id":"lab/x","official":{"input":"1","output":2}}]}"#,
            r#"{"models":[{"id":"lab/x","official":{"input":1},"reference":{"output":2}}]}"#,
            r#"{"models":["#,
        ] {
            assert!(validate(models, bad.as_bytes()).is_err(), "{bad}");
        }
        assert!(validate(providers, br#"{"providers":[{"id":"some-lab","api":"inert"}]}"#).is_ok());
        assert!(validate(providers, br#"{"providers":[{"id":" "}]}"#).is_err());
        assert!(validate(providers, br#"{"models":[{"id":"some-lab"}]}"#).is_err());
    }

    #[test]
    fn refuses_oversized_valid_json() {
        let mut body = br#"{"providers":[{"id":"some-lab"}]}"#.to_vec();
        body.resize(MAX_BODY_BYTES as usize, b' ');
        assert!(validate(FEEDS[1], &body).is_ok());
        body.push(b' ');
        assert_eq!(validate(FEEDS[1], &body).unwrap_err(), "response exceeds 8 MiB");
    }

    #[test]
    fn mtime_freshness_and_retry_are_per_feed() {
        let now = SystemTime::UNIX_EPOCH + FRESH_FOR;
        assert_eq!(fresh_for(None, now), Duration::ZERO);
        assert_eq!(fresh_for(Some(now), now), FRESH_FOR);
        assert_eq!(fresh_for(Some(SystemTime::UNIX_EPOCH), now), Duration::ZERO);
        assert_eq!(fresh_for(Some(now + Duration::from_secs(1)), now), Duration::ZERO);
        assert_eq!(fresh_for(Some(SystemTime::UNIX_EPOCH + Duration::from_secs(1)), now), Duration::from_secs(1));

        let mut retries = [Retry::default(), Retry::default()];
        let now = Instant::now();
        retries[0].failed(now);
        assert_eq!(retries[0].remaining(now), FIRST_RETRY);
        assert_eq!(retries[0].remaining(now + FIRST_RETRY), Duration::ZERO);
        for _ in 0..10 {
            retries[0].failed(now);
        }
        assert_eq!(retries[0].remaining(now), MAX_RETRY);
        assert_eq!(retries[1].remaining(now), Duration::ZERO);
    }
    #[test]
    fn stop_before_request_admission_skips_the_download() {
        let gate = RefreshGate::default();
        let (ready_tx, ready_rx) = std::sync::mpsc::channel();
        let (resume_tx, resume_rx) = std::sync::mpsc::channel();
        std::thread::scope(|scope| {
            let request_gate = &gate;
            let worker = scope.spawn(move || {
                ready_tx.send(()).unwrap();
                resume_rx.recv().unwrap();
                request_gate.request(|| panic!("download admitted after stop"))
            });
            ready_rx.recv().unwrap();
            gate.stop();
            resume_tx.send(()).unwrap();
            assert_eq!(worker.join().unwrap(), None::<()>);
        });
    }

    #[test]
    fn completing_an_admitted_request_does_not_reopen_admission() {
        let gate = RefreshGate::default();
        assert_eq!(gate.request(|| 1), Some(1));
        assert_eq!(gate.request(|| {
            gate.stop();
            2
        }), Some(2));
        assert_eq!(gate.request(|| panic!("admission reopened after stop")), None::<()>);
    }

    #[test]
    fn stop_before_rename_preserves_last_good_and_defers_ownership_release() {
        let dir = Scratch::new("stop");
        let lock = FeedLock::try_acquire(&dir.0).unwrap();
        let [models, _] = FEEDS;
        let old = br#"{"models":[{"id":"lab/x","official":{"input":1,"output":2}}]}"#;
        let new = br#"{"models":[{"id":"lab/x","official":{"input":3,"output":4}}]}"#;
        let dest = dir.0.join(models.file);
        let gate = RefreshGate::default();
        gate.publish(&lock, models, old, || {}).unwrap();
        let old_mtime = fs::metadata(&dest).unwrap().modified().unwrap();
        assert!(!gate.can_release_ownership());

        let err = gate.publish(&lock, models, new, || {
            gate.stop();
            assert!(!gate.can_release_ownership());
        }).unwrap_err();
        assert_eq!(err.to_string(), "pricing feed worker stopping");
        assert!(gate.can_release_ownership());
        assert_eq!(fs::read(&dest).unwrap(), old);
        assert_eq!(fs::metadata(&dest).unwrap().modified().unwrap(), old_mtime);
        assert!(!dir.0.join("models.json.refresh.tmp").exists());
        assert_eq!(gate.publish(&lock, models, new, || panic!("started after stop"))
            .unwrap_err().to_string(), "pricing feed worker stopping");
    }

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(case: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("pricing-feed-{case}-{}", std::process::id()));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn competing_writers_retry_and_the_next_owner_recovers_staging() {
        let dir = Scratch::new("lock");
        let lock_path = dir.0.join("pricing-feeds.lock");
        fs::write(&lock_path, b"stable lock inode").unwrap();
        let owner = FeedLock::try_acquire(&dir.0).unwrap();
        assert!(matches!(FeedLock::try_acquire(&dir.0), Err(e) if e.kind() == io::ErrorKind::WouldBlock));

        // Neither the scheduled writer nor the forced writer may get as far as the network.
        let gate = RefreshGate::default();
        let mut schedule = Schedule { data_dir: dir.0.clone(), retry: Default::default() };
        assert_eq!(schedule.refresh_due(&gate), Some(LOCK_RETRY));
        let result = sync_once(&dir.0, false);
        assert_eq!(result["ok"], false);
        for feed in FEEDS {
            assert_eq!(result[feed.rows]["ok"], false);
            let error = result[feed.rows]["error"].as_str().unwrap();
            assert!(error.contains("pricing-feeds.lock") && error.contains("retry"), "{error}");
        }
        assert_eq!(fs::read(&lock_path).unwrap(), b"stable lock inode");

        // Simulate the staging file a killed writer leaves, then let its handle close.
        let [models, _] = FEEDS;
        let staging = dir.0.join("models.json.refresh.tmp");
        fs::write(&staging, b"interrupted write").unwrap();
        drop(owner);
        let successor = FeedLock::try_acquire(&dir.0).unwrap();
        let body = br#"{"models":[{"id":"lab/x","official":{"input":1,"output":2}}]}"#;
        gate.publish(&successor, models, body, || {}).unwrap();
        assert_eq!(fs::read(dir.0.join(models.file)).unwrap(), body);
        assert!(!staging.exists());
        drop(successor);
        assert_eq!(fs::read(lock_path).unwrap(), b"stable lock inode");
    }

    // Fixture for the refresh-level tests: one loopback HTTP/1.1 200 response, then the listener
    // thread ends. The Feed carries the real models.json name and validator so publish writes the
    // same file a real run writes. The URL is leaked because Feed.url is a static str.
    fn local_models_feed(body: &'static [u8]) -> Feed {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/models.json", listener.local_addr().unwrap());
        std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut chunk = [0u8; 1024];
            while !request.windows(4).any(|w| w == &b"\r\n\r\n"[..]) {
                let n = stream.read(&mut chunk).unwrap();
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&chunk[..n]);
            }
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len(),
            ).unwrap();
            stream.write_all(body).unwrap();
        });
        Feed { rows: "models", file: "models.json", url: Box::leak(url.into_boxed_str()), usable: usable_model }
    }

    // https_agent() refuses http and reads proxy settings from the environment; the fixture is plain
    // http on loopback, so build the same agent without those two properties.
    fn local_agent() -> ureq::Agent {
        ureq::Agent::config_builder()
            .https_only(false)
            .proxy(None)
            .max_redirects(0)
            .timeout_global(Some(REQUEST_TIMEOUT))
            .build()
            .into()
    }

    #[test]
    fn dry_run_refresh_validates_the_download() {
        // lock = None is what sync_once passes to refresh for a dry run: there is no data dir to write to.
        let gate = RefreshGate::default();
        let good = local_models_feed(br#"{"models":[{"id":"lab/x","official":{"input":1,"output":2}}]}"#);
        assert_eq!(gate.refresh(&local_agent(), good, None), Some(Ok(())));
        let bad = local_models_feed(br#"{"models":[]}"#);
        let err = gate.refresh(&local_agent(), bad, None).unwrap().unwrap_err();
        assert!(err.contains("no usable rows"), "{err}");
    }

    #[test]
    fn forced_refresh_ignores_freshness() {
        let dir = Scratch::new("forced");
        let lock = FeedLock::try_acquire(&dir.0).unwrap();
        let dest = dir.0.join(FEEDS[0].file);
        fs::write(&dest, br#"{"models":[{"id":"lab/x","official":{"input":1,"output":2}}]}"#).unwrap();
        // Precondition: the scheduled worker would leave this file alone for the next 24 hours.
        let mtime = fs::metadata(&dest).unwrap().modified().ok();
        assert!(!fresh_for(mtime, SystemTime::now()).is_zero());

        let new = br#"{"models":[{"id":"lab/x","official":{"input":3,"output":4}}]}"#;
        let result = RefreshGate::default().refresh(&local_agent(), local_models_feed(new), Some(&lock));
        assert_eq!(result, Some(Ok(())));
        assert_eq!(fs::read(&dest).unwrap(), new);
        assert!(!dir.0.join("models.json.refresh.tmp").exists());
    }

    #[test]
    fn dry_run_sync_writes_nothing() {
        let dir = Scratch::new("dry-run");
        let target = dir.0.join("sub");
        let models = local_models_feed(br#"{"models":[{"id":"lab/x","official":{"input":1,"output":2}}]}"#);
        let providers = Feed {
            url: local_models_feed(br#"{"providers":[{"id":"some-lab","api":"inert"}]}"#).url,
            ..FEEDS[1]
        };
        let result = sync_with(&target, true, &local_agent(), [models, providers]);
        assert_eq!(result["ok"], true);
        assert!(!target.exists());
    }
}

---
trdd-id: JD8XGKDL
title: Daily llmpricing.dev feeds - collector downloads models.json and providers.json at least once a day
column: testing
status: tasked
created: 2026-12-06T11:11:22+0100
updated: 2026-12-17T23:30:03+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: feature
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-06T11:11:22+0100
---

# Daily llmpricing.dev feeds - collector downloads models.json and providers.json at least once a day

Owner 2026-12-05 (verbatim): "i'm referring to this: https://llmpricing.dev/en/api/ . how can gpt 6.2 sol not being listed?? Agentlenspro should fetch the 2 json files at least once a day! they should be saved in the ~/.agentlens folder"
Owner 2026-12-05 (verbatim): "you don't need a new branch or a worktree for such small change"
Owner 2026-12-05 (verbatim): "publish and install the updated version then!"

## Problem
The review-mod usage banner printed an unpriced call on gpt-6.2-sol. Release 2.36.0 refreshed prices only on an explicit pricing-sync, and it wrote them into pricing-overrides.json. The live override file held two rates and no row for that model, while the public feed lists openai/gpt-6.2-sol at 2 USD input, 0.10 USD cache read and 10 USD output per million tokens.

## Design
- The collector (alcore) runs one background refresher after it owns the data directory. It downloads https://llmpricing.dev/api/models.json and https://llmpricing.dev/api/providers.json when a file is missing or older than 24 hours, each feed with its own freshness and retry (5 minutes doubling to 1 hour). HTTPS only, no redirects, 10 s timeout, 8 MiB limit.
- A download replaces the saved file only after size, schema and usable-row checks, by staged write and rename. A failed download keeps the last good copy.
- Files are models.json and providers.json in the data directory (AGENTLENS_DATA_DIR, then DATA_DIR, then ~/.agentlens). Readers derive rates from models.json directly; there is no second derived file. pricing-overrides.json stays owner data and is never written by a feed refresh.
- alcore pricing-sync --data-dir DIR [--dry-run] is the one publisher, shared by the collector and by agentlenspro pricing-sync. Both take pricing-feeds.lock in the data directory. A dry run validates both feeds and writes nothing.
- Lookup: exact local or explicit alias, then the exact feed id; a short feed id counts only when every offer for it agrees; a conflicting id is unpriced, never guessed; feed rows never join prefix or -latest inference. A call with a missing rate is shown as unpriced, never as 0 USD.
- Review-mod banner, native per-call ledger and transcript cost blend use the checked lookup. An alias pin must name an exact local or exact feed target.

## Evidence
- reports_dev/pricing-feeds/20261206_105946+0100-standalone-smoke.txt (isolated data directory, real feed: both files written, dry run wrote nothing, 2.36.0 binary refused with an update message).
- reports_dev/pricing-feeds/20261206_033434+0100-alias-namespace-green.txt (banner fixture, 17 pass).
Release 2.37.0 published 2026-12-08: main pushed at b0e43ced with 11 older commits, tag v2.37.0, npm trusted-publisher provenance, 16 executable binaries in the tarball, registry tarball byte-identical to the attested release tarball by sha512. The workflow's own registry-verify step timed out on CDN 404s while the tarball propagated; checked by hand. Not yet done: install and the live banner check on gpt-6.2-sol.
Pre-push 2026-12-08: compile ok, unit suite 3977 passing 31 pending 0 failing, Rust suite 173 of 173 test binaries ok including the watcher test file (8 of 8 runs on a quiet machine; earlier failures came at load 40 to 180, cause unproven).

## Known limits
- Numeric legacy cost paths (burn, forensics, statusline history) still price from the bundled table and manual overrides only.
- A transcript card that does not change is not repriced when the feed changes.
- A binary copied by hand to <dataDir>/bin/alcore still wins over the packaged one (documented developer opt-in); an old one there has no daily refresh, and pricing-sync says to update it.
- src/shared/pricing.ts and the Rust table re-derive the 1-hour cache-write price from an overridden input price; the banner keeps the bundled 1-hour price. Follow-up needed for the shared code.
- Not exercised: two publishers contending for the lock, a publisher dying mid-write, stop-before-rename on a live collector.
- The parity fixture rust-core/crates/agentlens-core/tests/fixtures/ccevent-expected.json expects costSource unpriced and costUsd null for the unknown model, while its TypeScript generator still yields computed 0: a regeneration must re-apply that adjustment and must not restore the zero.
- A feed row may carry no cacheWrite price (openai/gpt-6.2-sol has none): a call that creates cache on such a model is shown as unpriced.
- Banner: a manual-only override row without cache prices no longer gets guessed ones (0.1x and 1.25x input); calls with cache tokens on it are unpriced.
- The refresher logs one line on a failed download and nothing on success.
- Not run: an old binary staged at <dataDir>/bin/alcore. Only the AGENTLENS_ALCORE case was run (the 2.36.0 binary was refused with an update message).
- History: aa4b7290 (CLI) was committed before 1037b4bc (collector) and does not stand alone; 53ad6ae8 is the banner mod, 480af3dd the 2.37.0 bump.
- Banner versus ledger, not aligned: in the banner an explicit alias keyed on a bundled model id replaces the bundled row; the Rust lookup tries the exact local row before any alias, and mergeRateOverrides skips an alias whose key already has a row. The two were compared only for a conflicting and a missing alias target, where they agree.

## Approval log

- 2026-12-06T11:11:22+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- agentlenspro --version on this machine prints 2.37.2, so the install exists. Still missing: the live banner check on gpt-6.2-sol.

## Audit 2026-12-17 (cheap-worker, by its report, unverified by me)

Present 7 of 10 plan items; PARTIAL: item 3 (retry delay capped 5-60 min, attempts not bounded), item 8 (Rust uses feed in PricingSnapshot::rates pricing.rs:250-272; TS cost path uses RATES plus overrides only, feed only for alias eligibility pricingSyncCli.ts:115), item 10 (no test for forced refresh with fresh snapshot or dry-run no-writes in pricing_feed.rs or src/test). Report: reports_dev/cheap-worker/20261217_pricing-feed-audit.md

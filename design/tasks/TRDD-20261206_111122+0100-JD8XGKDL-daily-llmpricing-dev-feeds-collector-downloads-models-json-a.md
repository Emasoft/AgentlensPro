---
trdd-id: JD8XGKDL
title: Daily llmpricing.dev feeds - collector downloads models.json and providers.json at least once a day
column: testing
status: tasked
created: 2026-12-06T11:11:22+0100
updated: 2026-12-06T11:11:22+0100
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

## Known limits
- Numeric legacy cost paths (burn, forensics, statusline history) still price from the bundled table and manual overrides only.
- A transcript card that does not change is not repriced when the feed changes.
- A binary copied by hand to <dataDir>/bin/alcore still wins over the packaged one (documented developer opt-in); an old one there has no daily refresh, and pricing-sync says to update it.
- src/shared/pricing.ts and the Rust table re-derive the 1-hour cache-write price from an overridden input price; the banner keeps the bundled 1-hour price. Follow-up needed for the shared code.
- Not exercised: two publishers contending for the lock, a publisher dying mid-write, stop-before-rename on a live collector.

## Approval log

- 2026-12-06T11:11:22+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

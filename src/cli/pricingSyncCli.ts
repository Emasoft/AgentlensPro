// src/cli/pricingSyncCli.ts -- `agentlenspro pricing-sync [--url URL] [--dry-run] [--json]`.
//
// Refreshes <dataDir>/pricing-overrides.json from the keyless llmpricing.dev feed (a gateway-presented
// model the shipped table has never heard of gets priced from that file). DISK+NETWORK ONLY, no
// server, no init(): it must answer with the server down, like verify-commit and last-compact.
//
// The merge itself is PURE and lives in src/pricingOverrides.ts (syncPricingOverridesFromFeed): a local
// entry always wins, a feed row only adds a missing id, and a null cacheRead is skipped rather than
// written as 0. This file is only the I/O around it.

import { PRICING_FEED_URL, loadPricingOverrides, pricingOverridesPath, syncAliasesFromProviderPage, syncPricingOverridesFromFeed, type PricingFeed } from '../pricingOverrides'
import { safeConfigEdit } from '../safeConfigEdit'
import { normalizeModelId, RATES } from '../shared/pricing'
import { EXIT, UsageError } from './cliErrors'
import { assertKnownFlags, flagValue, strArg } from './argHelpers'

export const PRICING_SYNC_USAGE = `agentlenspro pricing-sync [--url URL] [--provider-page URL ...] [--dry-run] [--json]

Refreshes <dataDir>/pricing-overrides.json from the llmpricing.dev model feed.
A local entry in the file always wins; the feed only adds a model the file does not carry
(official price when present, else the reference price). modelNames merge, a null cacheRead
is skipped (never written as 0), and lastUpdated/source record the feed.

--provider-page additionally reads a provider model page for alias -> canonical pairs the
feed cannot report (it lists canonical ids only): only an explicit pair whose target is
already priced is kept, and a local alias entry wins.

Disk+network only: no server, no init() -- it answers with the server down.

flags:
  --url URL             fetch another feed (default: ${PRICING_FEED_URL})
  --provider-page URL   read a provider model page for aliases (repeatable)
  --dry-run             print what would change and write nothing
  --json                print the summary as one JSON object

exit:
  0 = synced (or a dry run) - 1 = the feed could not be fetched or parsed - 64 = bad flags`

const KNOWN = new Set(['--url', '--provider-page', '--dry-run', '--json', '--help', '-h'])
const VALUED = new Set(['--url', '--provider-page'])
const FEED_TIMEOUT_MS = 30_000

/** Fetch and parse the feed. A network, HTTP or JSON failure is a runtime failure (exit 1), never a
 *  crash: the message says which half failed so a wrong --url is not mistaken for bad JSON. */
async function fetchFeed(url: string): Promise<PricingFeed> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FEED_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`GET ${url} answered ${res.status} ${res.statusText}`)
  const parsed: unknown = await res.json()
  if (!parsed || typeof parsed !== "object") throw new Error(`${url} did not answer a JSON object`)
  return parsed as PricingFeed
}

/** Fetch a provider page as text. Same timeout and the same "say which half failed" rule as fetchFeed:
 *  a provider doc is markdown or HTML, not JSON, so it is read as text and parsed by the pure
 *  syncAliasesFromProviderPage in ../pricingOverrides. */
async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(FEED_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`GET ${url} answered ${res.status} ${res.statusText}`)
  return await res.text()
}

export async function runPricingSyncCli(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(PRICING_SYNC_USAGE)
    return EXIT.OK
  }
  const dryRun = argv.includes("--dry-run")
  const asJson = argv.includes("--json")
  let url = PRICING_FEED_URL
  let pages: string[] = []
  try {
    assertKnownFlags(argv, KNOWN, VALUED, "agentlenspro pricing-sync --help")
    url = flagValue(argv, "--url", "a URL") ?? PRICING_FEED_URL
    // Repeatable, so it is collected rather than read once: every --provider-page URL counts.
    pages = []
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] !== "--provider-page") continue
      pages.push(strArg(argv[i + 1], "--provider-page", "a URL"))
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    console.error(e.message)
    return EXIT.USAGE
  }

  let feed: PricingFeed
  try {
    feed = await fetchFeed(url)
  } catch (e) {
    console.error(`pricing-sync: could not read the feed: ${(e as Error).message}`)
    return EXIT.ABORT
  }
  // The path is resolved from the SAME env the loader read, so a test or an isolated DATA_DIR syncs its own file.
  const file = pricingOverridesPath(process.env)
  const existing = loadPricingOverrides(process.env)
  const before = existing?.rates ?? {}
  const merged = syncPricingOverridesFromFeed(feed, existing)
  const after = merged.rates ?? {}
  const added = Object.keys(after).filter((id) => !(id in before))
  const kept = Object.keys(after).filter((id) => id in before)

  // Provider pages only ADD alias rows, after the rates are merged: a target must already be priced,
  // so the alias table can never point at an id nothing knows.
  let aliases = existing?.aliases ?? {}
  const pageErrors: string[] = []
  // A target may be a shipped id or a file/feed id; every key normalized the way lookupRates keys them.
  const knownIds = new Set([...Object.keys(RATES), ...Object.keys(after)].map(normalizeModelId))
  for (const page of pages) {
    try {
      aliases = syncAliasesFromProviderPage(await fetchText(page), { ...existing, aliases }, knownIds)
    } catch (e) {
      // A page that cannot be read is reported and skipped: the feed half of the sync still lands.
      pageErrors.push(`${page}: ${(e as Error).message}`)
    }
  }
  if (pages.length > 0) merged.aliases = aliases
  for (const err of pageErrors) console.error(`pricing-sync: could not read the provider page: ${err}`)

  if (!dryRun) {
    // WHY safeConfigEdit and not a plain write: it is the one sanctioned writer of a user config file
    // (a verified transaction -- refuse-unparseable, verify-diff, atomic backup + rename, cross-process
    // lock). One `set` per top-level key keeps every op declarative; whole-key values are exactly what a
    // sync writes, and on a concurrent change it cancels rather than re-applies them over the other writer.
    const ops = (["rates", "aliases", "modelNames", "lastUpdated", "source"] as const)
      .filter((k) => merged[k] !== undefined)
      .map((k) => ({ op: "set" as const, path: [k], value: merged[k] }))
    await safeConfigEdit(file, "json", ops, { createIfMissing: true })
  }

  const aliasCount = Object.keys(merged.aliases ?? {}).length
  if (asJson) {
    console.log(JSON.stringify({ file, url, pages, dryRun, added: added.length, kept: kept.length, aliases: aliasCount, pageErrors, lastUpdated: merged.lastUpdated, source: merged.source }))
  } else {
    console.log(`pricing-sync${dryRun ? " (dry run, nothing written)" : ""}: ${file}`)
    console.log(`  feed: ${url} -- ${Object.keys(after).length} model row(s): ${added.length} added, ${kept.length} kept (local entries win)`)
    if (added.length > 0) console.log(`  added: ${added.join(", ")}`)
    if (pages.length > 0) console.log(`  provider page(s): ${pages.join(", ")} -- ${aliasCount} alias row(s)`)
    console.log(`  lastUpdated: ${merged.lastUpdated} · source: ${merged.source}`)
  }
  return EXIT.OK
}

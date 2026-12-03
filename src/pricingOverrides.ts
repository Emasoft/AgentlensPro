// Loads `<dataDir>/pricing-overrides.json` at runtime (owner directive 2026-12-03): a gateway can
// present models this build has never heard of, and the user must be able to price and name them
// without a code change. The shipped table in shared/pricing.ts stays the ONE built-in table; this
// file only merges a user-owned override over it.
//
// Failure policy: a missing file is normal (no overrides); an unreadable or unparseable one is
// ignored with ONE line on stderr and the shipped table stands. Pricing is a display/estimate
// concern, never a reason to fail a request or a status line.
import * as fs from 'fs'
import * as path from 'path'
import { dataDirFrom } from './dataDir'
import { lookupRates, mergeRateOverrides, normalizeModelId, RATES, type ModelRates, type RateOverrides } from './shared/pricing'

export const PRICING_OVERRIDES_FILE = 'pricing-overrides.json'

/** Where the override file lives for a given environment: `<dataDir>/pricing-overrides.json`. */
export function pricingOverridesPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(dataDirFrom(env), PRICING_OVERRIDES_FILE)
}

let cached: { key: string; overrides: RateOverrides | null } | null = null

/** Read and cache the override file.
 *
 *  Cached per PATH, not per process forever: the status line runs this every few seconds as a fresh
 *  process, but a long-lived server must see an edited file, so the cache key is the path and the
 *  content is re-read whenever the caller asks for a different path. Within one process the file is
 *  read once; `reloadPricingOverrides()` drops the cache for a caller that must observe an edit. */
export function loadPricingOverrides(env: NodeJS.ProcessEnv = process.env): RateOverrides | null {
  const file = pricingOverridesPath(env)
  if (cached?.key === file) return cached.overrides
  let overrides: RateOverrides | null = null
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (parsed && typeof parsed === 'object') overrides = parsed as RateOverrides
    else process.stderr.write(`[pricing] ${file}: not a JSON object, ignored\n`)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') process.stderr.write(`[pricing] ${file}: ${(e as Error).message}, ignored\n`)
  }
  cached = { key: file, overrides }
  return overrides
}

/** Drop the cache so the next `loadPricingOverrides` re-reads the file. */
export function reloadPricingOverrides(): void {
  cached = null
}

/** The effective rate table: shipped RATES with the override file merged over it. */
export function effectiveRates(env: NodeJS.ProcessEnv = process.env): Record<string, ModelRates> {
  return mergeRateOverrides(RATES, loadPricingOverrides(env))
}

/** The rates for a raw model id with the override file in play: the ONE call-site shape.
 *
 *  WHY: a caller that wants the price of a gateway-presented id must merge the override file first
 *  (the shipped table has never heard of it) and then resolve a `-latest` alias to its highest
 *  versioned sibling (the override carries rates per version). Doing that in one place keeps every
 *  caller from re-deriving the order.
 */
export function ratesForModel(modelId: string, env: NodeJS.ProcessEnv = process.env): ModelRates | null {
  return lookupRates(modelId, undefined, effectiveRates(env))
}

/** The llmpricing.dev feed shape, as much of it as this module reads. */
export interface PricingFeedModel {
  id?: unknown
  name?: unknown
  official?: unknown
  reference?: unknown
  context?: unknown
}
export interface PricingFeed {
  meta?: { lastUpdated?: unknown } | null
  models?: unknown
}

export const PRICING_FEED_URL = "https://llmpricing.dev/api/models.json"

/** The key a feed id is stored under: the model id after the provider prefix (`lab/model` -> `model`),
 *  because the override table is keyed by the id a gateway presents, never by the provider path. */
function feedModelKey(id: string): string {
  const slash = id.lastIndexOf("/")
  return (slash >= 0 ? id.slice(slash + 1) : id).trim()
}

// A price from the feed, or undefined: the feed carries numbers, but a string or null in the field must
// never become 0 (a wrong number is worse than an ignored one, the rule mergeRateOverrides states).
const feedPrice = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined)

/** Merge the llmpricing.dev feed into an override file. PURE: no network, no disk.
 *
 *  WHY the rules are what they are:
 *   - A LOCAL entry always wins: the override file is the user own correction, and a remote feed that
 *     overwrote it would make the override pointless exactly where it matters.
 *   - A feed row only ADDS an id the file does not carry, from `official` (the provider own list
 *     price) when present, else `reference` (the cheapest observed). `official` is preferred because a
 *     reference price is one reseller price, not the model price.
 *   - `cacheRead: null` is SKIPPED, not written as 0: the feed says unknown, and a 0 would price every
 *     cache read of that model free.
 *   - `modelNames` always merges (a display name is cosmetic and the feed one is authoritative). */
export function syncPricingOverridesFromFeed(feed: PricingFeed, existing: RateOverrides | null): RateOverrides {
  const rates: Record<string, Partial<ModelRates>> = { ...(existing?.rates ?? {}) }
  const modelNames: Record<string, string> = { ...(existing?.modelNames ?? {}) }
  const models = Array.isArray(feed.models) ? (feed.models as PricingFeedModel[]) : []
  for (const m of models) {
    if (!m || typeof m !== "object" || typeof m.id !== "string" || !m.id) continue
    const key = feedModelKey(m.id)
    if (!key) continue
    if (typeof m.name === "string" && m.name) modelNames[key] = m.name
    if (rates[key]) continue
    const src = (m.official && typeof m.official === "object" ? m.official : m.reference) as Record<string, unknown> | null | undefined
    if (!src || typeof src !== "object") continue
    const input = feedPrice(src.input)
    const output = feedPrice(src.output)
    if (input === undefined || output === undefined) continue
    const row: Partial<ModelRates> = { inputPerMTok: input, outputPerMTok: output }
    const cacheRead = feedPrice(src.cacheRead)
    if (cacheRead !== undefined) row.cacheReadPerMTok = cacheRead
    const context = feedPrice(m.context)
    if (context !== undefined) row.contextWindowTokens = context
    rates[key] = row
  }
  const meta = feed.meta && typeof feed.meta === "object" ? feed.meta.lastUpdated : undefined
  const lastUpdated = typeof meta === "string" && meta ? meta : new Date().toISOString().slice(0, 10)
  return { ...(existing ?? {}), rates, modelNames, lastUpdated, source: PRICING_FEED_URL }
}

/** Alias -> canonical pairs stated in a provider's model page. PURE: no network, no disk.
 *
 *  WHY a page parser and not a heuristic: llmpricing.dev lists CANONICAL ids only, so the alias a
 *  gateway advertises (`subq-savant-latest`) is mapped nowhere but the provider's own docs
 *  ("subq-savant-latest -> subq-savant-1.4"). The page is the only source that can express a pin to an
 *  OLDER id, or an alias that does not end `-latest`, which `resolveLatestAlias` cannot.
 *
 *  Rules, each one the same 'never guess' policy as the feed merge:
 *   - only an explicit `a -> b` / `a → b` pair counts, and only when BOTH sides look like model ids;
 *   - a target that is not in `knownIds` is dropped: an alias to an unpriced id would resolve to
 *     nothing and hide the typo;
 *   - a local alias entry WINS, like a local rate row does.
 *  One hop only: an alias whose target is itself an alias is not chained here. */
export function syncAliasesFromProviderPage(text: string, existing: RateOverrides | null, knownIds: ReadonlySet<string>): Record<string, string> {
  const aliases: Record<string, string> = { ...(existing?.aliases ?? {}) }
  // A model id: lowercase letters, digits and separators, at least one letter (so "1.4" alone never matches).
  const idShape = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/
  const add = (rawAlias: string, rawTarget: string) => {
    const alias = normalizeModelId(rawAlias)
    const target = normalizeModelId(rawTarget)
    if (!idShape.test(alias) || !idShape.test(target) || alias === target) return
    if (!knownIds.has(target) || aliases[alias]) return
    aliases[alias] = target
  }
  // The section-list form the provider docs actually use (verified on docs.subq.ai 2026-12-03):
  //   - Model ID: `subq-savant-1.4`
  //   - Alias: `subq-savant-latest`
  // An Alias line maps onto the LAST Model ID seen in the same section; a heading resets it, so an
  // alias can never be paired with the id of the model above it.
  let modelId: string | null = null
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (/^\s*#/.test(line)) { modelId = null; continue }
    const idLine = line.match(/^\s*[-*]\s*Model ID:\s*`?([A-Za-z0-9][\w.\-]*)`?/i)
    if (idLine) { modelId = idLine[1]; continue }
    const aliasLine = line.match(/^\s*[-*]\s*Alias(?:es)?:\s*(.+)$/i)
    if (aliasLine) {
      if (modelId) for (const a of aliasLine[1].matchAll(/`([A-Za-z0-9][\w.\-]*)`/g)) add(a[1], modelId)
      continue
    }
    // An explicit pair, for a page that writes the mapping inline.
    const m = line.match(/([A-Za-z0-9][\w.\-]*)\s*(?:->|→|=>)\s*([A-Za-z0-9][\w.\-]*)/)
    if (m) add(m[1], m[2])
  }
  return aliases
}

/** The display label for a raw model id: `modelNames` from the override file, else the id itself.
 *
 *  Only the override file renames a model. The shipped table has no display names, so an unknown id
 *  stays visible as itself rather than being prettified into something the user cannot match. */
export function modelDisplayName(modelId: string, env: NodeJS.ProcessEnv = process.env): string {
  const names = loadPricingOverrides(env)?.modelNames
  return names?.[modelId] ?? modelId
}

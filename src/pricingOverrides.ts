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

export type PricingFeedRate = Readonly<Pick<ModelRates, "inputPerMTok" | "outputPerMTok"> &
  Partial<Pick<ModelRates, "cacheReadPerMTok" | "cacheWritePerMTok">>>

export interface PricingFeedRates {
  readonly rates: ReadonlyMap<string, PricingFeedRate>
  // Check this set before falling back: a conflict is not the same as a missing id.
  readonly ambiguous: ReadonlySet<string>
}

// Match the native download bound; do not trust a pathname stat to describe an opened file.
const MAX_PRICING_FEED_BYTES = 8 * 1024 * 1024
let cachedFeed: { key: string; snapshot: PricingFeedRates | null; diagnostic?: string } | undefined

function feedFileKey(file: string, stat: fs.BigIntStats): string {
  return `${file}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`
}

function nonnegativeFeedPrice(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined
}

function ratesFromOffer(offer: unknown): PricingFeedRate | undefined {
  if (!offer || typeof offer !== "object") return undefined
  const fields = offer as Record<string, unknown>
  const input = nonnegativeFeedPrice(fields.input)
  const output = nonnegativeFeedPrice(fields.output)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = nonnegativeFeedPrice(fields.cacheRead)
  const cacheWrite = nonnegativeFeedPrice(fields.cacheWrite)
  return Object.freeze({ inputPerMTok: input, outputPerMTok: output,
    ...(cacheRead === undefined ? {} : { cacheReadPerMTok: cacheRead }),
    ...(cacheWrite === undefined ? {} : { cacheWritePerMTok: cacheWrite }) })
}

function indexPricingFeed(models: unknown[]): PricingFeedRates {
  const rates = new Map<string, PricingFeedRate>()
  const ambiguous = new Set<string>()
  function add(id: string, next: PricingFeedRate): void {
    if (ambiguous.has(id)) return
    const previous = rates.get(id)
    if (!previous) rates.set(id, next)
    else if (previous.inputPerMTok !== next.inputPerMTok || previous.outputPerMTok !== next.outputPerMTok ||
      previous.cacheReadPerMTok !== next.cacheReadPerMTok || previous.cacheWritePerMTok !== next.cacheWritePerMTok) {
      rates.delete(id)
      ambiguous.add(id)
    }
  }
  for (const raw of models) {
    if (!raw || typeof raw !== "object") continue
    const model = raw as PricingFeedModel
    // Validate raw ids first: trimming or Unicode case-folding could turn a malformed row into a collision.
    if (typeof model.id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*(?![\s\S])/.test(model.id)) continue
    const id = model.id.toLowerCase()
    // Pick a complete offer, never fill holes from an offer with different provenance.
    const rate = ratesFromOffer(model.official) ?? ratesFromOffer(model.reference)
    if (!rate) continue
    add(id, rate)
    const slash = id.lastIndexOf("/")
    if (slash >= 0) add(id.slice(slash + 1), rate)
  }
  return { rates, ambiguous }
}

/** Read the local feed snapshot. Missing is normal; damaged snapshots fail soft with a diagnostic. */
export function loadPricingFeedRates(
  env: NodeJS.ProcessEnv = process.env,
  onDiagnostic?: (message: string) => void,
): PricingFeedRates | null {
  const file = path.join(dataDirFrom(env), "models.json")
  let fd: number | undefined
  let stableKey: string | undefined
  let diagnostic: string | undefined
  try {
    // O_NONBLOCK lets us reject a FIFO by fstat without first blocking on open.
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK)
    const stat = fs.fstatSync(fd, { bigint: true })
    const key = feedFileKey(file, stat)
    if (cachedFeed?.key === key) {
      diagnostic = cachedFeed.diagnostic
      return cachedFeed.snapshot
    }
    if (!stat.isFile() || stat.size > BigInt(MAX_PRICING_FEED_BYTES)) {
      stableKey = key
      throw new Error("expected a regular models.json no larger than 8 MiB")
    }
    const size = Number(stat.size)
    // One sentinel byte detects concurrent growth without an unbounded readFileSync allocation.
    const buffer = Buffer.allocUnsafe(size + 1)
    let read = 0
    while (read < buffer.length) {
      const count = fs.readSync(fd, buffer, read, buffer.length - read, read)
      if (count === 0) break
      read += count
    }
    if (read !== size || key !== feedFileKey(file, fs.fstatSync(fd, { bigint: true }))) {
      throw new Error("models.json changed during read")
    }
    stableKey = key
    let parsed: PricingFeed | null
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, read)))
    } catch {
      throw new Error("invalid UTF-8 or JSON")
    }
    if (!Array.isArray(parsed?.models)) throw new Error("expected a models array")
    const snapshot = indexPricingFeed(parsed.models)
    if (snapshot.rates.size + snapshot.ambiguous.size === 0) throw new Error("no usable rows in models array")
    cachedFeed = { key, snapshot }
    return snapshot
  } catch (error) {
    if (fd !== undefined || (error as NodeJS.ErrnoException).code !== "ENOENT") {
      diagnostic = `${file}: ${(error as Error).message}`
    }
    cachedFeed = stableKey === undefined ? undefined : { key: stableKey, snapshot: null, diagnostic }
    if (diagnostic && !onDiagnostic) process.stderr.write(`[pricing] ${diagnostic}, ignored\n`)
    return null
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd) } catch { /* Do not fail a request over closing a read-only fd. */ }
    }
    if (diagnostic) onDiagnostic?.(diagnostic)
  }
}

/** Exact feed lookup: qualified ids never fall back to their short name or a family prefix. */
export function lookupPricingFeedRate(modelId: string, feed: PricingFeedRates | null): PricingFeedRate | null {
  return feed?.rates.get(modelId.trim().toLowerCase()) ?? null
}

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
export function syncAliasesFromProviderPage(
  text: string, existing: RateOverrides | null, knownIds: ReadonlySet<string>,
  localIds?: ReadonlySet<string>, ambiguousIds?: ReadonlySet<string>,
): Record<string, string> {
  const aliases: Record<string, string> = { ...(existing?.aliases ?? {}) }
  const aliasShape = /^[A-Za-z][A-Za-z0-9]*(?:[._-][A-Za-z0-9]+)*(?![\s\S])/
  const targetShape = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*(?![\s\S])/
  const unwrap = (token: string) => token.startsWith("`") && token.endsWith("`") ? token.slice(1, -1) : token
  const add = (rawAlias: string, rawTarget: string) => {
    if (!aliasShape.test(rawAlias) || !targetShape.test(rawTarget)) return
    const alias = normalizeModelId(rawAlias)
    // An exact feed target keeps its date and provider. Only local unqualified targets may
    // use legacy date normalization; normalizing feed eligibility would hide short-id conflicts.
    const exact = rawTarget.toLowerCase()
    const local = normalizeModelId(exact)
    const target = knownIds.has(exact) ? exact
      : !ambiguousIds?.has(exact) && !exact.includes("/") && localIds?.has(local) ? local : null
    if (!target || alias === target || Object.prototype.hasOwnProperty.call(aliases, alias)) return
    Object.defineProperty(aliases, alias, { value: target, enumerable: true, writable: true, configurable: true })
  }
  // An Alias line maps onto the last complete Model ID in its section; a new heading or
  // malformed model line clears the association instead of reusing the previous target.
  let modelId: string | null = null
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (/^\s*#/.test(line)) { modelId = null; continue }
    const idLabel = /^\s*[-*]\s*Model ID:/i.exec(line)
    if (idLabel) {
      const target = unwrap(line.slice(idLabel[0].length).replace(/^[\t ]+|[\t ]+$/g, ""))
      modelId = targetShape.test(target) ? target : null
      continue
    }
    const aliasLine = line.match(/^\s*[-*]\s*Alias(?:es)?:\s*(.+)$/i)
    if (aliasLine) {
      if (modelId) for (const a of aliasLine[1].matchAll(/(?:^|[\s,])`([^`]*)`(?=$|[\s,])/g)) add(a[1], modelId)
      continue
    }
    // Pipes delimit cells only in a recognized table row, never in a plain arrow target.
    const trimmed = line.trim()
    const cells = trimmed.startsWith("|") && trimmed.endsWith("|") ? trimmed.slice(1, -1).split("|") : [trimmed]
    for (const cell of cells) {
      const pair = cell.trim().replace(/^[-*]\s+/, "").split(/->|→|=>/)
      if (pair.length === 2) add(unwrap(pair[0].trim()), unwrap(pair[1].trim()))
    }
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

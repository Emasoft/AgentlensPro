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
import { mergeRateOverrides, RATES, type ModelRates, type RateOverrides } from './shared/pricing'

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

/** The display label for a raw model id: `modelNames` from the override file, else the id itself.
 *
 *  Only the override file renames a model. The shipped table has no display names, so an unknown id
 *  stays visible as itself rather than being prettified into something the user cannot match. */
export function modelDisplayName(modelId: string, env: NodeJS.ProcessEnv = process.env): string {
  const names = loadPricingOverrides(env)?.modelNames
  return names?.[modelId] ?? modelId
}

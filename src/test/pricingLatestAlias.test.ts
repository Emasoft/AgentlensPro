import * as assert from 'assert'
import { lookupRates, resolveLatestAlias, type ModelRates } from '../shared/pricing'
import { syncPricingOverridesFromFeed } from '../pricingOverrides'
import type { RateOverrides } from '../shared/pricing'

// A gateway advertises `-latest` so a client never pins a version, while the override file carries rates
// PER VERSION. A prefix match cannot bridge `-latest` to `-1.4`, so without this resolution the newest
// alias prices at $0 (TRDD: gateway-mapped model ids).
const R = (input: number): ModelRates => ({
  inputPerMTok: input, cacheReadPerMTok: input * 0.1, cacheWritePerMTok: input * 1.25, outputPerMTok: input * 5,
  contextWindowTokens: 0, multiplier: 0, multiplierAnnualPostJun1: 0,
})

suite('pricing: -latest alias resolution', () => {
  test('resolveLatestAlias maps a -latest alias onto its versioned sibling', () => {
    const table = { 'subq-savant-1.4': R(0.1) }
    const got = resolveLatestAlias(table, 'subq-savant-latest')
    assert.ok(got !== null)
    assert.strictEqual(got!.inputPerMTok, 0.1)
  })

  test('resolveLatestAlias compares version segments NUMERICALLY (1.10 > 1.4)', () => {
    // A string compare would pick 1.4 ('4' > '1'); the numeric one must pick 1.10.
    const table = { 'subq-savant-1.4': R(0.1), 'subq-savant-1.10': R(0.2) }
    const got = resolveLatestAlias(table, 'subq-savant-latest')
    assert.ok(got !== null)
    assert.strictEqual(got!.inputPerMTok, 0.2)
  })

  test('resolveLatestAlias normalizes first ([1m] and date suffixes)', () => {
    // register.js/lookupRates normalize the id before matching; a `-latest[1m]` must still resolve.
    // pricing.ts normalizeModelId strips a date suffix, so this pins the [1m] case through the
    // shared lookup below and the plain alias here.
    const table = { 'subq-savant-1.4': R(0.1) }
    assert.ok(resolveLatestAlias(table, 'SUBQ-SAVANT-LATEST') !== null)
    assert.ok(resolveLatestAlias(table, 'subq-savant-latest-20260101') !== null)
    // The harness appends a [1m] tag: register.js strips it before matching, and so must this resolver.
    assert.strictEqual(resolveLatestAlias(table, 'subq-savant-latest[1m]')!.inputPerMTok, 0.1)
    assert.ok(lookupRates('subq-savant-latest[1m]', undefined, table) !== null)
  })

  test('resolveLatestAlias returns null for a non-latest id and an unknown family', () => {
    const table = { 'subq-savant-1.4': R(0.1) }
    assert.strictEqual(resolveLatestAlias(table, 'subq-savant-1.4'), null)
    assert.strictEqual(resolveLatestAlias(table, 'subq-unknown-latest'), null)
  })

  test('lookupRates resolves a -latest alias end to end through the table', () => {
    const R2 = R(0.3)
    const got = lookupRates('subq-savant-latest', undefined, { 'subq-savant-1.4': R2 })
    assert.ok(got !== null)
    assert.strictEqual(got!.inputPerMTok, 0.3)
  })
})

suite('pricing: syncPricingOverridesFromFeed (pure)', () => {
  const feedModel = (id: string, name: string, official: unknown, reference: unknown, context = 1000) => ({ id, name, official, reference, context })
  const feed = (...models: unknown[]) => ({ meta: { lastUpdated: '2026-12-03' }, models })

  test('a local entry is kept over the feed', () => {
    const existing: RateOverrides = { rates: { 'subq-savant-1.4': { inputPerMTok: 0.1 } } }
    const out = syncPricingOverridesFromFeed(feed(feedModel('subquadratic/subq-savant-1.4', 'Savant', { input: 9, output: 9 }, null)), existing)
    assert.strictEqual(out.rates!['subq-savant-1.4'].inputPerMTok, 0.1)
  })

  test('a new feed id is added from official, and modelNames merges', () => {
    const out = syncPricingOverridesFromFeed(
      feed(feedModel('lab/new-model', 'New Model', { input: 1, output: 2, cacheRead: 0.1 }, { input: 5, output: 6 })),
      null,
    )
    // The feed id is 'lab/new-model': the last path segment is the model id used as the rates key.
    const row = out.rates!['new-model']
    assert.ok(row, 'the feed id is keyed by its last segment')
    assert.strictEqual(row.inputPerMTok, 1)
    assert.strictEqual(row.outputPerMTok, 2)
    assert.strictEqual(row.cacheReadPerMTok, 0.1)
    assert.strictEqual(out.modelNames!['new-model'], 'New Model')
    assert.strictEqual(out.lastUpdated, '2026-12-03')
  })

  test('official null falls back to reference', () => {
    const out = syncPricingOverridesFromFeed(feed(feedModel('lab/ref-only', 'Ref Only', null, { input: 3, output: 4 })), null)
    assert.strictEqual(out.rates!['ref-only'].inputPerMTok, 3)
    assert.strictEqual(out.rates!['ref-only'].outputPerMTok, 4)
  })

  test('a null cacheRead is skipped, not written as 0', () => {
    const out = syncPricingOverridesFromFeed(feed(feedModel('lab/no-cache', 'No Cache', { input: 1, output: 2, cacheRead: null }, null)), null)
    assert.ok(!('cacheReadPerMTok' in out.rates!['no-cache']))
  })

  test('a model without input or output is skipped', () => {
    const out = syncPricingOverridesFromFeed(feed(feedModel('lab/incomplete', 'Incomplete', { input: null, output: 2 }, null)), null)
    assert.ok(!out.rates!['incomplete'])
  })
})

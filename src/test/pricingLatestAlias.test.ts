import * as assert from 'assert'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { lookupRates, mergeRateOverrides, resolveLatestAlias, type ModelRates } from '../shared/pricing'
import { loadPricingFeedRates, lookupPricingFeedRate, syncAliasesFromProviderPage, syncPricingOverridesFromFeed } from '../pricingOverrides'
import type { RateOverrides } from '../shared/pricing'

suite('pricing: daily pricing feed', () => {
  test('imports exact qualified targets in both grammars and rejects ambiguous or partial matches', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daily-pricing-feed-'))
    try {
      writeFileSync(join(dir, 'models.json'), JSON.stringify({ models: [
        { id: 'Lab-A/shared-20261205', official: { input: 1, output: 2 } },
        { id: 'Lab-B/shared-20261205', official: { input: 3, output: 4 } },
      ] }))
      const feed = loadPricingFeedRates({ AGENTLENS_DATA_DIR: dir })
      assert.ok(feed)
      assert.ok(feed.ambiguous.has('shared-20261205'))
      const known = new Set(feed.rates.keys())
      const page = [
        "- Model ID: `LAB-A/shared-20261205`",
        "- Alias: `listed-alias`",
        "- Model ID: `lab-a/shared broken`",
        "- Alias: `stale-line-separator`",
        "- Model ID: `LAB-A/shared-20261205`",
        "- Model ID: `lab-a/shared broken`",
        "- Alias: `stale-paragraph-separator`",
        "| `arrow-alias` -> `lab-b/shared-20261205` |",
        "- Model ID: `shared-20261205`",
        "- Alias: `listed-ambiguous`",
        "arrow-ambiguous -> shared-20261205",
        "bad-suffix -> !lab-b/shared-20261205",
        "bad-prefix -> lab-b/shared-20261205/",
        "- Model ID: `lab-a/shared-20261205`suffix",
        "- Alias: `listed-malformed`",
        "bad-pipe -> lab-b/shared-20261205|junk",
        "- Model ID: `gateway-20261205`",
        "- Alias: `listed-local`",
        "arrow-local -> gateway-2026-12-05",
      ].join('\n')
      const local = new Set(["gateway", "shared"])
      assert.deepStrictEqual(syncAliasesFromProviderPage(page, null, known, local, feed.ambiguous), {
        'listed-alias': 'lab-a/shared-20261205',
        'arrow-alias': 'lab-b/shared-20261205',
        'listed-local': 'gateway',
        'arrow-local': 'gateway',
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('reports a damaged snapshot again on a cache hit, but not a missing file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daily-pricing-feed-'))
    try {
      const env = { AGENTLENS_DATA_DIR: dir }
      const diagnostics: string[] = []
      const report = (message: string) => diagnostics.push(message)
      assert.strictEqual(loadPricingFeedRates(env, report), null)
      assert.deepStrictEqual(diagnostics, [])
      writeFileSync(join(dir, 'models.json'), '{')
      assert.strictEqual(loadPricingFeedRates(env, report), null)
      assert.strictEqual(loadPricingFeedRates(env, report), null)
      assert.strictEqual(diagnostics.length, 2)
      assert.match(diagnostics[0], /invalid UTF-8 or JSON/)
      assert.strictEqual(diagnostics[0], diagnostics[1])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  test('retains qualified cache-write rates and rejects malformed rows before checking collisions', () => {
    const dir = mkdtempSync(join(tmpdir(), 'daily-pricing-feed-'))
    try {
      const row = (id: string, cacheWrite: number) => ({ id, official: { input: 1, output: 2, cacheRead: 0.1, cacheWrite } })
      writeFileSync(join(dir, 'models.json'), JSON.stringify({ models: [
        row('Lab-A/shared', 3), row('Lab-B/shared', 4),
        row('lab/padded', 5), row(' lab/padded ', 9),
        row('lab/newline', 6), row('lab/newline\n', 9),
        row('lab/kelvin', 7), row('lab/Kelvin', 9),
      ] }))
      const feed = loadPricingFeedRates({ AGENTLENS_DATA_DIR: dir })
      assert.ok(feed)
      assert.strictEqual(lookupPricingFeedRate(' LAB-A/SHARED ', feed)?.cacheWritePerMTok, 3)
      assert.strictEqual(lookupPricingFeedRate('lab-b/shared', feed)?.cacheWritePerMTok, 4)
      assert.strictEqual(lookupPricingFeedRate('shared', feed), null)
      assert.deepStrictEqual([...feed.ambiguous], ['shared'])
      assert.strictEqual(lookupPricingFeedRate('padded', feed)?.cacheWritePerMTok, 5)
      assert.strictEqual(lookupPricingFeedRate('newline', feed)?.cacheWritePerMTok, 6)
      assert.strictEqual(lookupPricingFeedRate('kelvin', feed)?.cacheWritePerMTok, 7)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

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

  test('an explicit alias row resolves before the -latest fallback', () => {
    // The provider pins an alias to an OLDER id than the highest sibling: only a table entry can say that.
    const table = mergeRateOverrides({ 'subq-savant-1.4': R(0.1), 'subq-savant-2.0': R(0.9) }, { aliases: { 'subq-savant-latest': 'subq-savant-1.4' } })
    assert.strictEqual(lookupRates('subq-savant-latest', undefined, table)!.inputPerMTok, 0.1)
  })

  test('an alias whose target is unknown is skipped, never guessed', () => {
    const table = mergeRateOverrides({ 'subq-savant-1.4': R(0.1) }, { aliases: { 'subq-savant-latest': 'subq-savant-9.9' } })
    assert.ok(!('subq-savant-latest' in table))
  })

  test('an explicit rate row for the alias wins over the alias entry', () => {
    const table = mergeRateOverrides({ 'subq-savant-1.4': R(0.1) }, { rates: { 'subq-savant-latest': { inputPerMTok: 0.7 } }, aliases: { 'subq-savant-latest': 'subq-savant-1.4' } })
    assert.strictEqual(table['subq-savant-latest'].inputPerMTok, 0.7)
  })

  test('syncAliasesFromProviderPage keeps only an explicit pair whose target is priced', () => {
    const page = ['| subq-savant-latest -> subq-savant-1.4 |', '| subq-snap-latest -> subq-snap-9.9 |', '| subq-x → subq-savant-1.4 |', 'no pair here'].join('\n')
    const out = syncAliasesFromProviderPage(page, null, new Set(['subq-savant-1.4']))
    assert.deepStrictEqual(out, { 'subq-savant-latest': 'subq-savant-1.4', 'subq-x': 'subq-savant-1.4' })
  })

  test('syncAliasesFromProviderPage reads the Model ID / Alias list form of the real provider page', () => {
    // Shape copied from docs.subq.ai models.md (2026-12-03): the alias follows its model id in one section.
    const page = ['## SubQ Snap 1.2', '- Model ID: `subq-snap-1.2`', '- Alias: `subq-snap-latest`', '',
      '## SubQ Savant 1.4', '- Model ID: `subq-savant-1.4`', '- Alias: `subq-savant-latest`',
      '## Unpriced', '- Model ID: `subq-other-1.0`', '- Alias: `subq-other-latest`',
      '## Heading resets', '- Alias: `orphan-latest`'].join('\n')
    const out = syncAliasesFromProviderPage(page, null, new Set(['subq-snap-1.2', 'subq-savant-1.4']))
    assert.deepStrictEqual(out, { 'subq-snap-latest': 'subq-snap-1.2', 'subq-savant-latest': 'subq-savant-1.4' })
  })
  test('syncAliasesFromProviderPage keeps a local alias entry', () => {
    const out = syncAliasesFromProviderPage('subq-savant-latest -> subq-savant-1.4', { aliases: { 'subq-savant-latest': 'subq-savant-1.2' } }, new Set(['subq-savant-1.4']))
    assert.strictEqual(out['subq-savant-latest'], 'subq-savant-1.2')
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

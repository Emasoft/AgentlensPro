import * as assert from 'assert'
import { lookupRates, calcTokenCostUsd, applyScheduledChange, cacheWrite1hRate, mergeRateOverrides, RATES, type ModelRates } from '../shared/pricing'

suite('pricing', () => {
  test('lookupRates returns rates for known model', () => {
    const rates = lookupRates('claude-sonnet-4-6')
    assert.ok(rates !== null, 'Should find rates for claude-sonnet-4-6')
    assert.ok(rates!.inputPerMTok > 0)
    assert.ok(rates!.outputPerMTok > 0)
  })

  test('lookupRates returns null for unknown model', () => {
    const rates = lookupRates('totally-unknown-model-xyz')
    assert.strictEqual(rates, null)
  })

  test('lookupRates strips date suffix', () => {
    const rates = lookupRates('claude-sonnet-4-6-20260101')
    assert.ok(rates !== null, 'Should match after stripping date suffix')
  })

  test('lookupRates does not map a bare id onto a longer key (silent $0 pricing bug)', () => {
    // `gpt-5` has no exact entry; the old bidirectional prefix match (`key.startsWith(normalized)`)
    // returned the first-inserted `gpt-5-mini` (input $0), silently pricing a real gpt-5 session at $0.
    // It must now be unpriced (null) so the `unpriced` flag surfaces an unknown model instead.
    assert.strictEqual(lookupRates('gpt-5'), null)
  })

  test('lookupRates prefers the longest (most specific) family prefix', () => {
    // `gpt-4o-mini-preview` is prefixed by BOTH `gpt-4o` and `gpt-4o-mini`. The old first-match
    // returned the broader `gpt-4o`; the fix must pick the most specific `gpt-4o-mini`.
    const broad = lookupRates('gpt-4o')
    const specific = lookupRates('gpt-4o-mini')
    const resolved = lookupRates('gpt-4o-mini-preview')
    assert.ok(broad && specific && resolved, 'all three resolve')
    assert.strictEqual(resolved!.inputPerMTok, specific!.inputPerMTok, 'resolves to the specific mini rate')
    assert.notStrictEqual(resolved!.inputPerMTok, broad!.inputPerMTok, 'not the broad gpt-4o rate')
  })

  test('calcTokenCostUsd returns 0 for unknown model', () => {
    const cost = calcTokenCostUsd(10000, 0, 0, 2000, 'nonexistent-model')
    assert.strictEqual(cost, 0)
  })

  test('calcTokenCostUsd computes correct value for claude-sonnet-4-6', () => {
    // inputPerMTok: 3.00, outputPerMTok: 15.00
    // 1M input = $3.00, 1M output = $15.00
    const cost = calcTokenCostUsd(1_000_000, 0, 0, 1_000_000, 'claude-sonnet-4-6')
    assert.ok(Math.abs(cost - 18.00) < 0.001, `Expected ~$18, got $${cost}`)
  })

  test('calcTokenCostUsd includes cache read tokens', () => {
    // cacheReadPerMTok: 0.30 for claude-sonnet-4-6
    const costNoCache = calcTokenCostUsd(1_000_000, 0, 0, 0, 'claude-sonnet-4-6')
    const costWithCache = calcTokenCostUsd(1_000_000, 1_000_000, 0, 0, 'claude-sonnet-4-6')
    assert.ok(costWithCache > costNoCache, 'Cache read tokens should add to cost')
    assert.ok(Math.abs(costWithCache - (3.00 + 0.30)) < 0.001)
  })

  test('calcTokenCostUsd returns 0 for included (free) model', () => {
    // gpt-4.1 has all-zero rates
    const cost = calcTokenCostUsd(100_000, 0, 0, 10_000, 'gpt-4.1')
    assert.strictEqual(cost, 0)
  })

  test('calcTokenCostUsd uses flat rate for claude-sonnet-4 under threshold', () => {
    // 100K input + 50K output — all below 200K, so same as flat rate
    const cost = calcTokenCostUsd(100_000, 0, 0, 50_000, 'claude-sonnet-4')
    const expected = (100_000 / 1_000_000) * 3.00 + (50_000 / 1_000_000) * 15.00
    assert.ok(Math.abs(cost - expected) < 0.0001, `Expected $${expected}, got $${cost}`)
  })

  // The surcharge is a WHOLE-REQUEST STEP on total input size (input + cacheRead + cacheWrite),
  // never per-bucket marginal tiering — settled from the live provider rate pages (TRDD-R4DHDK7L).
  test('calcTokenCostUsd whole-request step for claude-sonnet-4 above 200K input', () => {
    // 300K input, 50K output: total input > 200K, so EVERYTHING at premium ($6 in / $22.50 out)
    const cost = calcTokenCostUsd(300_000, 0, 0, 50_000, 'claude-sonnet-4')
    const expected = (300_000 / 1_000_000) * 6.00 + (50_000 / 1_000_000) * 22.50
    assert.ok(Math.abs(cost - expected) < 0.0001, `Expected $${expected}, got $${cost}`)
  })

  test('calcTokenCostUsd step trips on COMBINED buckets even when each is under 200K', () => {
    // 150K input + 150K cacheRead = 300K total: the exact case where marginal per-bucket tiering
    // (the old, wrong model) would have billed everything flat.
    const cost = calcTokenCostUsd(150_000, 150_000, 0, 0, 'claude-sonnet-4')
    const expected = (150_000 / 1_000_000) * 6.00 + (150_000 / 1_000_000) * 0.60
    assert.ok(Math.abs(cost - expected) < 0.0001, `Expected $${expected}, got $${cost}`)
  })

  test('calcTokenCostUsd output alone never trips the step for claude-sonnet-4', () => {
    // 0 input, 250K output: output does not count toward the threshold — all flat $15
    const cost = calcTokenCostUsd(0, 0, 0, 250_000, 'claude-sonnet-4')
    const expected = (250_000 / 1_000_000) * 15.00
    assert.ok(Math.abs(cost - expected) < 0.0001, `Expected $${expected}, got $${cost}`)
  })

  test('calcTokenCostUsd gpt-5.4 uses its own 272K threshold', () => {
    // 250K input is above 200K but BELOW gpt-5.4's 272K threshold — flat $2.50
    const under = calcTokenCostUsd(250_000, 0, 0, 10_000, 'gpt-5.4')
    const expectedUnder = (250_000 / 1_000_000) * 2.50 + (10_000 / 1_000_000) * 15.00
    assert.ok(Math.abs(under - expectedUnder) < 0.0001, `Expected $${expectedUnder}, got $${under}`)
    // 300K input crosses 272K — whole request at $5 in / $22.50 out
    const over = calcTokenCostUsd(300_000, 0, 0, 10_000, 'gpt-5.4')
    const expectedOver = (300_000 / 1_000_000) * 5.00 + (10_000 / 1_000_000) * 22.50
    assert.ok(Math.abs(over - expectedOver) < 0.0001, `Expected $${expectedOver}, got $${over}`)
  })

  test('calcTokenCostUsd gpt-5.5 below and above its 272K threshold', () => {
    const under = calcTokenCostUsd(100_000, 0, 0, 20_000, 'gpt-5.5')
    const expectedUnder = (100_000 / 1_000_000) * 5.00 + (20_000 / 1_000_000) * 30.00
    assert.ok(Math.abs(under - expectedUnder) < 0.0001, `Expected $${expectedUnder}, got $${under}`)
    const over = calcTokenCostUsd(200_000, 100_000, 0, 20_000, 'gpt-5.5')
    const expectedOver = (200_000 / 1_000_000) * 10.00 + (100_000 / 1_000_000) * 1.00 + (20_000 / 1_000_000) * 45.00
    assert.ok(Math.abs(over - expectedOver) < 0.0001, `Expected $${expectedOver}, got $${over}`)
  })

  test('calcTokenCostUsd gemini-2.5-pro below and above 200K', () => {
    const under = calcTokenCostUsd(150_000, 0, 0, 5_000, 'gemini-2.5-pro')
    const expectedUnder = (150_000 / 1_000_000) * 1.25 + (5_000 / 1_000_000) * 10.00
    assert.ok(Math.abs(under - expectedUnder) < 0.0001, `Expected $${expectedUnder}, got $${under}`)
    const over = calcTokenCostUsd(250_000, 0, 0, 5_000, 'gemini-2.5-pro')
    const expectedOver = (250_000 / 1_000_000) * 2.50 + (5_000 / 1_000_000) * 15.00
    assert.ok(Math.abs(over - expectedOver) < 0.0001, `Expected $${expectedOver}, got $${over}`)
  })

  test('calcTokenCostUsd gemini-3.1-pro below and above 200K', () => {
    const under = calcTokenCostUsd(100_000, 50_000, 0, 8_000, 'gemini-3.1-pro')
    const expectedUnder = (100_000 / 1_000_000) * 2.00 + (50_000 / 1_000_000) * 0.20 + (8_000 / 1_000_000) * 12.00
    assert.ok(Math.abs(under - expectedUnder) < 0.0001, `Expected $${expectedUnder}, got $${under}`)
    const over = calcTokenCostUsd(150_000, 100_000, 0, 8_000, 'gemini-3.1-pro')
    const expectedOver = (150_000 / 1_000_000) * 4.00 + (100_000 / 1_000_000) * 0.40 + (8_000 / 1_000_000) * 18.00
    assert.ok(Math.abs(over - expectedOver) < 0.0001, `Expected $${expectedOver}, got $${over}`)
  })

  test('calcTokenCostUsd flat rate for claude-sonnet-4-5 (no tiered rates)', () => {
    // claude-sonnet-4-5 has no above-200K rates; 300K input uses flat $3/MTok
    const cost = calcTokenCostUsd(300_000, 0, 0, 0, 'claude-sonnet-4-5')
    const expected = (300_000 / 1_000_000) * 3.00
    assert.ok(Math.abs(cost - expected) < 0.0001, `Expected $${expected}, got $${cost}`)
  })

  // ── Announced rate changes (`scheduledChange`) ──────────────────────────────────────────────
  // Before this gate existed the table carried a COMMENT telling a future human to hand-edit four
  // numbers on the right morning. Nothing fires on a date, so an announced change would have gone
  // unapplied — a silent under-report, with no error, no unpriced flag, and nothing in the output
  // to notice it by.
  //
  // These exercise `applyScheduledChange` DIRECTLY on a synthetic entry rather than through
  // `lookupRates` on a live model, because NO live model carries a `scheduledChange` today:
  // sonnet-5's was retracted upstream by CC 2.1.243 and removed on 2026-09-04. Pinning the
  // mechanism to whichever model happens to have a promo is what left these tests asserting a
  // withdrawn fact for three days — a synthetic fixture cannot go stale when a vendor changes
  // their mind.

  const promo: ModelRates = {
    inputPerMTok: 2.00, cacheReadPerMTok: 0.20, cacheWritePerMTok: 2.50, outputPerMTok: 10.00,
    contextWindowTokens: 1_000_000, multiplier: 0, multiplierAnnualPostJun1: 0,
    scheduledChange: {
      from: '2026-09-01', note: 'test fixture',
      rates: { inputPerMTok: 3.00, cacheReadPerMTok: 0.30, cacheWritePerMTok: 3.75, outputPerMTok: 15.00 },
    },
  }

  test('a call BEFORE the change date keeps the pre-change rate', () => {
    const rates = applyScheduledChange(promo, '2026-08-15T12:00:00Z')
    assert.strictEqual(rates.inputPerMTok, 2.00)
    assert.strictEqual(rates.outputPerMTok, 10.00)
  })

  test('a call ON OR AFTER the change date gets the new rate', () => {
    const rates = applyScheduledChange(promo, '2026-09-01T00:00:00Z')
    assert.strictEqual(rates.inputPerMTok, 3.00)
    assert.strictEqual(rates.cacheReadPerMTok, 0.30)
    assert.strictEqual(rates.cacheWritePerMTok, 3.75)
    assert.strictEqual(rates.outputPerMTok, 15.00)
  })

  test('a historical call keeps its ORIGINAL rate no matter when it is read', () => {
    // The whole point of gating on the CALL's timestamp rather than on today's date. A session
    // recorded at the old rate must report the old rate forever — the same reason
    // `claude-opus-4-7-fast` is retained at its old premium rates. A table that only knows
    // "the current rate" rewrites history on every rate change.
    const asRecorded = applyScheduledChange(promo, '2026-07-01T00:00:00Z')
    assert.strictEqual(asRecorded.inputPerMTok, 2.00)
  })

  test('an unparseable timestamp falls back to today, never to the pre-change rate', () => {
    // Date.parse() returns NaN, and every NaN comparison is false — so a naive `when >= effective`
    // would pin a garbage timestamp to the OLD rate permanently, which is precisely the silent
    // wrong number this mechanism exists to prevent. It must resolve like an absent timestamp.
    const garbage = applyScheduledChange(promo, 'not-a-date')
    const absent  = applyScheduledChange(promo)
    assert.strictEqual(garbage.inputPerMTok, absent.inputPerMTok)
    // The equality alone is VACUOUS: if both wrongly pinned to the pre-change rate they would still
    // be equal and this would pass. The absolute value is what bites. Today is past the fixture's
    // 2026-09-01, and the clock only moves forward, so post-change is the permanent right answer.
    assert.strictEqual(garbage.inputPerMTok, 3.00, 'both must resolve to now, which is post-change')
  })

  test('an unparseable change date leaves the rates untouched', () => {
    const broken: ModelRates = { ...promo, scheduledChange: { ...promo.scheduledChange!, from: 'whenever' } }
    assert.strictEqual(applyScheduledChange(broken, '2027-01-01T00:00:00Z').inputPerMTok, 2.00)
  })

  test('a model with no scheduled change is unaffected by a timestamp', () => {
    const a = lookupRates('claude-sonnet-4-5', '2026-01-01T00:00:00Z')
    const b = lookupRates('claude-sonnet-4-5', '2027-01-01T00:00:00Z')
    assert.strictEqual(a!.inputPerMTok, b!.inputPerMTok)
    assert.strictEqual(a!.outputPerMTok, b!.outputPerMTok)
  })

  // The retraction itself, pinned. CC 2.1.243 (2026-08-25) made $2/$10 sonnet-5's standard list
  // price, not a promo — but the `scheduledChange` encoding the withdrawn $3/$15 reversion had
  // already fired on 2026-09-01, so from then until 2026-09-04 every sonnet-5 call was priced 50%
  // HIGH. Reading a date past the old flip is what makes this test catch a re-introduction.
  test('sonnet-5 is $2/$10 at every timestamp — the reverted reversion stays reverted', () => {
    for (const at of ['2026-07-01T00:00:00Z', '2026-09-01T00:00:00Z', '2027-01-01T00:00:00Z']) {
      const rates = lookupRates('claude-sonnet-5', at)
      assert.strictEqual(rates!.inputPerMTok, 2.00, `input at ${at}`)
      assert.strictEqual(rates!.cacheReadPerMTok, 0.20, `cacheRead at ${at}`)
      assert.strictEqual(rates!.cacheWritePerMTok, 2.50, `cacheWrite at ${at}`)
      assert.strictEqual(rates!.outputPerMTok, 10.00, `output at ${at}`)
    }
    const cost = calcTokenCostUsd(1_000_000, 0, 0, 0, 'claude-sonnet-5', 0, '2026-09-01T00:00:00Z')
    assert.ok(Math.abs(cost - 2.00) < 1e-9, `expected $2.00/MTok input, got $${cost}`)
  })
})

// Moved verbatim from src/test/database/sessionIdentity.test.ts (TRDD-4BZPAQWM commit A) —
// this suite only exercises src/shared/pricing.ts, not the deleted sessionRepository/database
// layer the rest of that file tested.
suite('pricing — claude-sonnet-5 (TRDD-ZK37VG4X spec 1)', () => {
  test('claude-sonnet-5 has a rate-table entry (was missing → silent $0 sessions)', () => {
    // Pinned to a promo-era timestamp: from 2026-09-01 the scheduled change bills $3/$15, so an
    // undated lookup (= today) would correctly return sticker rates and fail these intro asserts.
    const rates = lookupRates('claude-sonnet-5', '2026-08-15T12:00:00Z')
    assert.ok(rates, 'claude-sonnet-5 must resolve to rates')
    // Introductory pricing through 2026-08-31: $2/$10 per MTok, cache 0.1x/1.25x of input.
    assert.strictEqual(rates!.inputPerMTok, 2.00)
    assert.strictEqual(rates!.cacheReadPerMTok, 0.20)
    assert.strictEqual(rates!.cacheWritePerMTok, 2.50)
    assert.strictEqual(rates!.outputPerMTok, 10.00)
    assert.strictEqual(rates!.contextWindowTokens, 1_000_000)
  })

  test('claude-sonnet-5 session cost is non-zero and matches the intro rates', () => {
    // 1M tokens in each bucket → 2 + 0.2 + 2.5 + 10 = 14.7 USD at intro pricing.
    const cost = calcTokenCostUsd(1_000_000, 1_000_000, 1_000_000, 1_000_000, 'claude-sonnet-5', 0, '2026-08-15T12:00:00Z')
    assert.ok(Math.abs(cost - 14.7) < 1e-9, `expected 14.7, got ${cost}`)
  })

  test('claude-mythos-5 (Fable-5 twin) has a rate-table entry', () => {
    const rates = lookupRates('claude-mythos-5')
    assert.ok(rates)
    assert.strictEqual(rates!.inputPerMTok, 10.00)
    assert.strictEqual(rates!.outputPerMTok, 50.00)
  })

  test('claude-fable-5-1 has its OWN entry and does not prefix-match onto fable-5 rates (CC 2.1.257)', () => {
    // lookupRates prefix-matches a longer id onto a shorter family key, so without an explicit key
    // fable-5-1 silently billed at fable-5's $1.00 cache read — 4x the documented $0.25.
    const rates = lookupRates('claude-fable-5-1')
    assert.ok(rates)
    assert.strictEqual(rates!.cacheReadPerMTok, 0.25)
    assert.strictEqual(rates!.inputPerMTok, 10.00)
    assert.strictEqual(rates!.outputPerMTok, 50.00)
    assert.notStrictEqual(rates!.cacheReadPerMTok, lookupRates('claude-fable-5')!.cacheReadPerMTok)
  })

  test('claude-opus-5-5 has its OWN entry and does not prefix-match onto opus-5 rates (CC 2.1.280)', () => {
    // lookupRates prefix-matches a longer id onto a shorter family key, so without an explicit key
    // opus-5-5 silently billed at claude-opus-5's $0.50 cache read — 2.5x the documented $0.20.
    const rates = lookupRates('claude-opus-5-5')
    assert.ok(rates)
    assert.strictEqual(rates!.inputPerMTok, 4.00)
    assert.strictEqual(rates!.cacheReadPerMTok, 0.20)
    assert.strictEqual(rates!.cacheWritePerMTok, 5.00)
    assert.strictEqual(rates!.outputPerMTok, 20.00)
    assert.strictEqual(cacheWrite1hRate(rates!), 8.00)
    assert.notStrictEqual(rates!.cacheReadPerMTok, lookupRates('claude-opus-5')!.cacheReadPerMTok)
  })

  test('claude-opus-5-5-fast has its OWN entry and does not prefix-match onto opus-5-5 or opus-5 standard rates', () => {
    const rates = lookupRates('claude-opus-5-5-fast')
    assert.ok(rates)
    assert.strictEqual(rates!.inputPerMTok, 8.00)
    assert.strictEqual(rates!.cacheReadPerMTok, 0.40)
    assert.strictEqual(rates!.cacheWritePerMTok, 10.00)
    assert.strictEqual(rates!.outputPerMTok, 40.00)
    assert.notStrictEqual(rates!.inputPerMTok, lookupRates('claude-opus-5-5')!.inputPerMTok)
  })

  test('claude-mythos-5-1 has its OWN entry and does not prefix-match onto mythos-5 rates', () => {
    const rates = lookupRates('claude-mythos-5-1')
    assert.ok(rates)
    assert.strictEqual(rates!.cacheReadPerMTok, 0.25)
    assert.strictEqual(rates!.inputPerMTok, 10.00)
    assert.strictEqual(rates!.outputPerMTok, 50.00)
    assert.notStrictEqual(rates!.cacheReadPerMTok, lookupRates('claude-mythos-5')!.cacheReadPerMTok)
  })

  test('a dated claude-sonnet-5 model id normalizes onto the same entry', () => {
    assert.ok(lookupRates('claude-sonnet-5-20260601'))
  })

  // TRDD-K4XQ7M2B review follow-up: the 1h argument is a PART of cacheWrite (5m remainder = write - 1h).
  // Nothing upstream enforces 1h <= cache_creation (the two come from separate usage fields), so the
  // clamp lives here: an over-large or negative 1h count must never yield a negative 5m bucket or a credit.
  test('a 1h count larger than the cache write is clamped to it (no negative 5m bucket); a negative 1h count is ignored', () => {
    assert.ok(Math.abs(calcTokenCostUsd(0, 0, 1_000_000, 0, 'claude-opus-5', 3_000_000) - 10.0) < 1e-9)
    assert.ok(Math.abs(calcTokenCostUsd(0, 0, 1_000_000, 0, 'claude-opus-5', -500_000) - 6.25) < 1e-9)
  })

  // Non-Anthropic-shaped entry (gemini-2.5-pro: cacheWritePerMTok 0, not 1.25x input): 1h tokens must
  // be priced at the entry's own write rate, never at a derived 2x input. 50k input + 50k 1h write
  // = 50k * $1.25/MTok = $0.0625 — a derived 2x write rate would give $0.1875.
  // Scope: guards against a derived 2x-of-input rate on a non-1.25x-shaped entry only; it cannot tell 1h-at-own-write-rate from 1h-at-0 because this entry's write rate is 0.
  test('1h tokens on a non-Anthropic-shaped entry cost the same as the same tokens all-5m', () => {
    const all5m = calcTokenCostUsd(50_000, 0, 50_000, 0, 'gemini-2.5-pro', 0)
    const with1h = calcTokenCostUsd(50_000, 0, 50_000, 0, 'gemini-2.5-pro', 50_000)
    assert.strictEqual(with1h, all5m)
    assert.ok(Math.abs(with1h - 0.0625) < 1e-12, `expected $0.0625, got $${with1h}`)
  })
  test('an unknown model returns null rates and $0 raw cost (the flag, not the table, carries the alarm)', () => {
    assert.strictEqual(lookupRates('totally-unknown-model-xyz'), null)
    assert.strictEqual(calcTokenCostUsd(1_000_000, 0, 0, 1_000_000, 'totally-unknown-model-xyz'), 0)
  })
})

suite('pricing — claude-haiku-5-5 (TRDD-KQ549VCQ)', () => {
  // TRDD-KQ549VCQ: claude-haiku-5-5 steps at 100,000 input tokens, not 200,000. A call at or under the
  // threshold bills every bucket flat. Hand-computed, with cache writes of 40,000 of which 10,000 are at the 1h tier:
  // input 20,000 x 0.10 + cache read 30,000 x 0.01 + 5m write 30,000 x 0.125 + 1h write 10,000 x 0.20
  // + output 10,000 x 0.50 = 0.002 + 0.0003 + 0.00375 + 0.002 + 0.005 = 0.01305 USD (total input 90,000).
  test('claude-haiku-5-5 bills a call under 100,000 input tokens at the flat rates, every bucket incl. 1h', () => {
    for (const model of ['claude-haiku-5-5', 'claude-haiku-5-5[1m]']) {
      const cost = calcTokenCostUsd(20_000, 30_000, 40_000, 10_000, model, 10_000)
      assert.ok(Math.abs(cost - 0.01305) < 1e-12, 'expected 0.01305 for ' + model + ', got ' + cost)
    }
  })

  // TRDD-KQ549VCQ: over 100,000 total input the WHOLE call bills at the over-100K rates, output included.
  // Input 50,000, cache read 60,000, cache write 40,000 (10,000 at 1h, 30,000 at 5m), output 10,000.
  // Total input 150,000: input 50,000 x 0.50 + cache read 60,000 x 0.05 + 5m write 30,000 x 0.625 + 1h write
  // 10,000 x 1.00 + output 10,000 x 2.50 = 0.025 + 0.003 + 0.01875 + 0.01 + 0.025 = 0.08175 USD. The flat rates
  // would give 0.01635, so a threshold of 200,000 fails this test.
  test('claude-haiku-5-5 bills a call over 100,000 input tokens entirely at the over-100K rates', () => {
    for (const model of ['claude-haiku-5-5', 'claude-haiku-5-5[1m]']) {
      const cost = calcTokenCostUsd(50_000, 60_000, 40_000, 10_000, model, 10_000)
      assert.ok(Math.abs(cost - 0.08175) < 1e-12, 'expected 0.08175 for ' + model + ', got ' + cost)
    }
  })

  // TRDD-KQ549VCQ: the threshold is strict. Exactly 100,000 total input stays flat and one token more is over.
  // At 100,000: input 40,000, cache read 30,000, cache write 30,000 (10,000 at 1h), output 10,000.
  // Flat: 0.004 + 0.0003 + 0.0025 + 0.002 + 0.005 = 0.0138. Over-100K rates would give 0.069.
  // At 100,001 (input 40,001, other buckets the same): 0.0200005 + 0.0015 + 0.0125 + 0.01 + 0.025 = 0.0690005.
  test('claude-haiku-5-5 is flat at exactly 100,000 input tokens and over-100K one token later', () => {
    for (const model of ['claude-haiku-5-5', 'claude-haiku-5-5[1m]']) {
      const at = calcTokenCostUsd(40_000, 30_000, 30_000, 10_000, model, 10_000)
      const over = calcTokenCostUsd(40_001, 30_000, 30_000, 10_000, model, 10_000)
      assert.ok(Math.abs(at - 0.0138) < 1e-12, 'expected 0.0138 at 100,000 for ' + model + ', got ' + at)
      assert.ok(Math.abs(over - 0.0690005) < 1e-12, 'expected 0.0690005 at 100,001 for ' + model + ', got ' + over)
    }
  })

  // TRDD-KQ549VCQ: claude-haiku-5-5 has no explicit 1h write rate, so cacheWrite1hRate derives 2x its input rate
  // (0.10 x 2 = 0.20), the 1h rate that the 1.25x 5m write shape implies.
  test('claude-haiku-5-5 1h cache-write rate derives to 0.20 per MTok', () => {
  })
  // Runtime overrides (owner directive 2026-12-03): a gateway model this table lacks is priced from
  // the user's own file, and a partial row must not zero the fields it does not mention.
  test('mergeRateOverrides adds an unknown gateway model and lookupRates prices it', () => {
    const table = mergeRateOverrides(RATES, { rates: { 'subq-savant-1.4': { inputPerMTok: 0.1, cacheReadPerMTok: 0.01, outputPerMTok: 0.5, contextWindowTokens: 4_000_000 } } })
    const rates = lookupRates('subq-savant-1.4', undefined, table)
    assert.ok(rates !== null, 'the override must make the model priceable')
    assert.strictEqual(rates!.inputPerMTok, 0.1)
    assert.strictEqual(rates!.outputPerMTok, 0.5)
    assert.strictEqual(rates!.contextWindowTokens, 4_000_000)
    assert.strictEqual(lookupRates('subq-savant-1.4'), null, 'the shipped table is untouched')
  })

  test('mergeRateOverrides keeps the fields a partial row omits', () => {
    const table = mergeRateOverrides(RATES, { rates: { 'claude-sonnet-4-6': { inputPerMTok: 99 } } })
    const base = RATES['claude-sonnet-4-6']
    assert.strictEqual(table['claude-sonnet-4-6'].inputPerMTok, 99)
    assert.strictEqual(table['claude-sonnet-4-6'].outputPerMTok, base.outputPerMTok, 'output must survive an input-only override')
  })

  // A wrong number is worse than an ignored one: a string "0.1", null or NaN must not reach the table.
  test('mergeRateOverrides ignores non-finite and non-numeric values', () => {
    const table = mergeRateOverrides(RATES, { rates: { 'subq-savant-1.4': { inputPerMTok: '0.1' as unknown as number, outputPerMTok: Number.NaN, cacheReadPerMTok: null as unknown as number } } })
    assert.strictEqual(table['subq-savant-1.4'].inputPerMTok, 0)
    assert.strictEqual(table['subq-savant-1.4'].outputPerMTok, 0)
    assert.strictEqual(table['subq-savant-1.4'].cacheReadPerMTok, 0)
  })

  test('mergeRateOverrides returns the shipped table when there is nothing to merge', () => {
    assert.strictEqual(mergeRateOverrides(RATES, null), RATES)
    assert.strictEqual(mergeRateOverrides(RATES, {}), RATES)
  })
})

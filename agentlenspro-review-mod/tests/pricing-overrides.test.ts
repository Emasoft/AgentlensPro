// Test of the pricing-override read of agentlenspro-review-mod (gateway-mapped model ids).
//
// WHY: the mod prices from its own local RATES mirror. Before the override read, a gateway id such as
// subq-savant-latest was unknown to it and the usage box showed '$0.0000 + unpriced call(s)'. The mod reads
// <dataDir>/pricing-overrides.json through the mods API ($.env.get, $.fs.stat, $.fs.read) and, for an id no
// table carries, resolves a -latest alias to its highest versioned sibling.
//
// $.env.get and $.fs are stubbed here (the rig does not stub them), so no real file is read and no real path
// matters. The control serves no file: the same call finds nothing.
import { expect, test } from 'claude-code/testing'
import { ENVELOPE, PASS_REPORT, rig } from './rig'
import type { Rig } from './rig'

const OVERRIDES = '/data/pricing-overrides.json'
const MODELS = '/data/models.json'
const FILE = JSON.stringify({
  rates: { 'subq-savant-1.4': { inputPerMTok: 0.1, cacheReadPerMTok: 0.01, outputPerMTok: 0.5 } },
})
type TestEngine = import("claude-code/testing").Engine

async function pricingBanner($: TestEngine, seen: Rig, model: string): Promise<string> {
  seen.sessionModel = model
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  const before = seen.displays.length
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "done" })
  return (seen.displays[before] ?? "").replace(/\u001b\[[0-9;]*m/g, "")
}

// The rig supplies the files and derives both size and mtime from their content length.
async function stopBox($: TestEngine, on: import("claude-code").On, seen: Rig, file: string | null): Promise<string> {
  on("env.get", ($, e) => ({ value: e.name === "AGENTLENS_DATA_DIR" ? "/data" : undefined }))
  if (file !== null) seen.files[OVERRIDES] = file
  return pricingBanner($, seen, "subq-savant-latest")
}

test('a gateway -latest id is priced from the override file, not shown as unpriced', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const text = await stopBox($, on, seen, FILE)
  // Positive: the box text carries ANSI codes between 'on' and the id, so a negative match on
  // 'unpriced call(s) on <id>' passed even when the model was unpriced.
  expect(text).toContain('$0.0002')
  expect(text).not.toContain('unpriced')
})

test('an explicit alias entry prices the gateway id at its pinned target, not the highest sibling', async ($, on) => {
  // Two versions: without the alias the -latest fallback would pick 2.0 (rig usage in 200, out 200, cache read 4,000
  // => $0.0144). The alias pins 1.4 (0.1 / 0.01 / 0.5) => $0.00016, shown as $0.0002.
  const seen = rig(on, PASS_REPORT)
  const text = await stopBox($, on, seen, JSON.stringify({
    rates: {
      'subq-savant-1.4': { inputPerMTok: 0.1, cacheReadPerMTok: 0.01, outputPerMTok: 0.5 },
      'subq-savant-2.0': { inputPerMTok: 9, cacheReadPerMTok: 0.9, outputPerMTok: 45 },
    },
    aliases: { 'subq-savant-latest': 'subq-savant-1.4' },
  }))
  expect(text).toContain('$0.0002')
  expect(text).not.toContain('$0.0144')
})

test('control: without the alias the same two rows price at the highest sibling', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const text = await stopBox($, on, seen, JSON.stringify({
    rates: {
      'subq-savant-1.4': { inputPerMTok: 0.1, cacheReadPerMTok: 0.01, outputPerMTok: 0.5 },
      'subq-savant-2.0': { inputPerMTok: 9, cacheReadPerMTok: 0.9, outputPerMTok: 45 },
    },
  }))
  expect(text).toContain('$0.0144')
})

test('control: with no override file the same call finds nothing', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const text = await stopBox($, on, seen, null)
  expect(text).toContain("unpriced call(s) on subq-savant-latest")
  expect(text).not.toContain("$0.0000")
})

const sol = "gpt-6.2-sol"
const feedRow = (id: string, input: number, output: number, cacheRead?: number) => ({ id, official: { input, output, cacheRead } })
const feed = (...models: unknown[]) => JSON.stringify({ models })

function dataRig(on: import("claude-code").On) {
  const seen = rig(on, PASS_REPORT)
  on("env.get", ($, e) => ({ value: e.name === "AGENTLENS_DATA_DIR" ? "  " : e.name === "DATA_DIR" ? "  /data/  " : undefined }))
  return seen
}

async function nextTurn($: TestEngine) {
  await $.turn.complete({ turnId: "pricing-test", answer: "done", durationMs: 1, isAborted: false, reason: "answer" })
}

test("DATA_DIR Sol uses the complete offer and refreshes the same file between banners", async ($, on) => {
  const seen = dataRig(on)
  seen.files[MODELS] = feed({
    id: `openai/${sol}`,
    official: { input: 2, output: 10, cacheRead: 0.1 },
    reference: { input: 1, output: 1, cacheRead: 0.1 },
  })
  expect(await pricingBanner($, seen, sol)).toContain("cost of this turn: $0.0028")
  await nextTurn($)
  // Different size also changes the rig stat mtime. A missing official output must not leak its input/cache prices.
  seen.files[MODELS] = feed({ id: `openai/${sol}`, official: { input: 99, cacheRead: 99 }, reference: { input: 10, output: 40, cacheRead: 1 } })
  const updated = await pricingBanner($, seen, sol)
  expect(updated).toContain("cost of this turn: $0.0140")
  expect(updated).not.toContain("$0.0028")
  await nextTurn($)
  seen.files[MODELS] = "{invalid"
  const bad = await pricingBanner($, seen, sol)
  expect(bad).toContain(`cost of this turn: unpriced call(s) on ${sol}`)
  expect(bad).not.toContain("$0.0140")
  expect(bad).not.toContain("$0.0000")
})

test("unknown and zero cache prices stay distinct in both banner rows and the debug line", async ($, on) => {
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "ui.log" && args[0] !== "turn.step") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = dataRig(stubOn)
  const debug: string[] = []
  on("ui.log", ($, e) => { if (e.to === "debug" && e.text.startsWith("[review-mod usage]")) debug.push(e.text); return { value: undefined } })
  on("turn.step", async function* () {
    return { turnId: "pricing-test", index: 0, answer: "done", toolUses: [], stopReason: "end_turn" as const,
      usage: { model: sol, input_tokens: 100, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 } }
  })
  const recordReviewedCall = async () => {
    const stream = $.turn.step({ turnId: "pricing-test", index: 0, model: sol, messageCount: 1 })
    for (let step = await stream.next(); !step.done; step = await stream.next()) { /* drain through the usage result */ }
  }
  seen.files[MODELS] = feed({ ...feedRow(`openai/${sol}`, 0, 0), reference: { input: 0, output: 0, cacheRead: 0 } })
  await recordReviewedCall()
  const unknown = await pricingBanner($, seen, sol)
  expect(unknown.split(`cost of this turn: unpriced call(s) on ${sol}`).length).toBe(3)
  expect(unknown).not.toContain("$0.0000")
  expect(debug[0]).toContain(`turn under review (main): in 100 · cache-read 2,000 · cache-write 0 · out 100 · unpriced call(s) on ${sol}`)
  expect(debug[0]).not.toContain("$0.0000")
  await nextTurn($)
  seen.files[MODELS] = feed(feedRow(`openai/${sol}`, 0, 0, 0))
  await recordReviewedCall()
  const free = await pricingBanner($, seen, sol)
  expect(free.split("cost of this turn: $0.0000").length).toBe(3)
  expect(free).not.toContain("unpriced")
  expect(debug[1]).toContain("turn under review (main): in 100 · cache-read 2,000 · cache-write 0 · out 100 · $0.0000")
})

test("an exact feed rate beats a bundled prefix, but not bundled exact or manual exact rates", async ($, on) => {
  const debug: string[] = []
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "ui.log") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = dataRig(stubOn)
  on("ui.log", ($, e) => { if (e.to === "debug" && e.text.startsWith("[review-mod usage]")) debug.push(e.text); return { value: undefined } })
  const id = "claude-opus-5-special"
  seen.files[MODELS] = feed(feedRow(`lab/${id}`, 10, 40, 1), feedRow("lab/claude-opus-5", 9, 9, 9), feedRow(`bad/../${id}`, 99, 99, 99))
  expect(await pricingBanner($, seen, id)).toContain("cost of this turn: $0.0140")
  await nextTurn($)
  expect(await pricingBanner($, seen, "claude-opus-5")).toContain("cost of this turn: $0.0080")
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: 1, outputPerMTok: 4, cacheReadPerMTok: 0.1 } } })
  expect(await pricingBanner($, seen, id)).toContain("cost of this turn: $0.0014")
  expect(debug[0]).not.toContain("manual pricing shadows official feed")
  expect(debug[2]).toContain(`manual pricing shadows official feed: ${id}`)
})


test("a partial Haiku override preserves both bundled cache prices and the above-100000 tier", async ($, on) => {
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "model.fork") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = dataRig(stubOn)
  const id = "claude-haiku-5-5"
  let input = 56001
  on("model.fork", ($, e) => ({ value: {
    isAnswered: true as const,
    text: String(e.prompt).includes("ROLE: MEASURE") ? "[]" : PASS_REPORT,
    usage: { input_tokens: input, output_tokens: 100, cache_read_input_tokens: 40000, cache_creation_input_tokens: 4000 },
  } }))
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: -1, outputPerMTok: 4 } } })
  // Each fork has 100001 input + cache tokens, so every bucket uses the bundled above-tier price.
  const above = await pricingBanner($, seen, id)
  expect(above).toContain(": $0.0655")
  expect(above).not.toContain("unpriced")
  await nextTurn($)
  input = 55999
  // At 99999 each fork uses the overridden output and the untouched input/cache rates.
  const below = await pricingBanner($, seen, id)
  expect(below).toContain(": $0.0138")
  expect(below).not.toContain("unpriced")
})

test("an input-only override keeps the bundled 1-hour cache-write price", async ($, on) => {
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "model.fork") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = dataRig(stubOn)
  const id = "claude-opus-5"
  // Each call writes 10,000 tokens to the 1-hour cache: bundled hourly price 10 USD/MTok, 5-minute price 6.25.
  on("model.fork", ($, e) => ({ value: {
    isAnswered: true as const,
    text: String(e.prompt).includes("ROLE: MEASURE") ? "[]" : PASS_REPORT,
    usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 10000,
      cache_creation: { ephemeral_1h_input_tokens: 10000, ephemeral_5m_input_tokens: 0 } },
  } }))
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: 1 } } })
  // Two calls: 2 x (1000 x 1 + 100 x 25 + 10000 x 10) / 1e6 = $0.2070; the 5-minute 6.25 gives $0.1320, 2 x input $0.0470.
  const bundled = await pricingBanner($, seen, id)
  expect(bundled).toContain(": $0.2070")
  expect(bundled).not.toContain("$0.1320")
  expect(bundled).not.toContain("$0.0470")
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: 1, cacheWrite1hPerMTok: 7 } } })
  // An explicit hourly price wins: 2 x (1000 + 2500 + 10000 x 7) / 1e6 = $0.1470.
  expect(await pricingBanner($, seen, id)).toContain(": $0.1470")
})

test("exact qualified feed pricing beats a bundled short ID for calls and alias targets", async ($, on) => {
  const seen = dataRig(on)
  const short = "claude-opus-5", full = `lab/${short}`, alias = "lab-opus-alias"
  seen.files[MODELS] = feed(feedRow(full, 10, 40, 1))
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: full } })
  expect(await pricingBanner($, seen, full)).toContain("cost of this turn: $0.0140")
  await nextTurn($)
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0140")
  await nextTurn($)
  expect(await pricingBanner($, seen, short)).toContain("cost of this turn: $0.0080")
  await nextTurn($)
  seen.files[MODELS] = feed(feedRow(full, 10, 40, 1), feedRow(`other/${short}`, 1, 4, 0.1))
  expect(await pricingBanner($, seen, `unknown/${short}`)).toContain(`cost of this turn: unpriced call(s) on unknown/${short}`)
  await nextTurn($)
  expect(await pricingBanner($, seen, full)).toContain("cost of this turn: $0.0140")
})

test("a manual-only rate needs valid input and output", async ($, on) => {
  const seen = dataRig(on)
  const id = "manual-only-model"
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: 2, cacheReadPerMTok: 0.1 } } })
  expect(await pricingBanner($, seen, id)).toContain(`cost of this turn: unpriced call(s) on ${id}`)
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ rates: { [id]: { inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.1 } } })
  expect(await pricingBanner($, seen, id)).toContain("cost of this turn: $0.0028")
})
test("feed rates require the exact qualified key for calls and explicit alias targets", async ($, on) => {
  const seen = dataRig(on)
  const unknown = `unknown/${sol}`, alias = "sol-alias"
  seen.files[MODELS] = feed(feedRow(`openai/${sol}`, 2, 10, 0.1))
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: unknown } })
  expect(await pricingBanner($, seen, unknown)).toContain(`cost of this turn: unpriced call(s) on ${unknown}`)
  await nextTurn($)
  expect(await pricingBanner($, seen, alias)).toContain(`cost of this turn: unpriced call(s) on ${alias}`)
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: `openai/${sol}` } })
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0028")
})

test("an unresolved qualified alias target cannot shadow the alias IDs exact feed row", async ($, on) => {
  const seen = dataRig(on)
  const alias = "lab/pinned-opus"
  seen.files[MODELS] = feed(feedRow(alias, 10, 40, 1))
  // The target namespace is absent: the bundled short name must not validate the pin.
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: "unknown/claude-opus-5" } })
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0140")
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: "claude-opus-5" } })
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0080")
})

test("an unqualified alias does not price an unrelated qualified model ID", async ($, on) => {
  const seen = dataRig(on)
  const alias = "lab-pinned-opus", qualified = `unrelated/${alias}`
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: "claude-opus-5" } })
  expect(await pricingBanner($, seen, qualified)).toContain(`cost of this turn: unpriced call(s) on ${qualified}`)
  await nextTurn($)
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0080")
})

test("an alias to a conflicting feed target is unpriced; to a missing target it uses the alias ID's own exact feed row", async ($, on) => {
  const seen = dataRig(on)
  const alias = "lab/pinned-gw"
  seen.files[MODELS] = feed(feedRow(alias, 10, 40, 1), feedRow("a/conflict-gw", 1, 4, 0.1), feedRow("b/conflict-gw", 2, 8, 0.2))
  // Two feed offers price the short target differently: the pin names an ambiguous rate, so nothing is guessed.
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: "conflict-gw" } })
  expect(await pricingBanner($, seen, alias)).toContain(`cost of this turn: unpriced call(s) on ${alias}`)
  await nextTurn($)
  // A target that exists nowhere is skipped, so the alias ID keeps its own exact feed price.
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: "missing/absent-gw" } })
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0140")
})

test("conflicting short IDs block prefix fallback until resolved by a local exact alias", async ($, on) => {
  const seen = dataRig(on)
  const id = "claude-opus-5-special"
  seen.files[MODELS] = feed(feedRow(`lab/${id}`, 10, 40, 1), feedRow(`other/${id}`, 1, 4, 0.1))
  expect(await pricingBanner($, seen, id)).toContain(`cost of this turn: unpriced call(s) on ${id}`)
  await nextTurn($)
  expect(await pricingBanner($, seen, `other/${id}`)).toContain("cost of this turn: $0.0014")
  await nextTurn($)
  expect(await pricingBanner($, seen, `lab/${id}`)).toContain("cost of this turn: $0.0140")
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [id]: `other/${id}` } })
  expect(await pricingBanner($, seen, id)).toContain("cost of this turn: $0.0014")
})

test("a conflicting feed latest ID blocks an otherwise viable manual sibling", async ($, on) => {
  const seen = dataRig(on)
  const id = "gateway-latest"
  seen.files[OVERRIDES] = JSON.stringify({ rates: { "gateway-1.4": { inputPerMTok: 2, outputPerMTok: 10, cacheReadPerMTok: 0.1 } } })
  expect(await pricingBanner($, seen, id)).toContain("cost of this turn: $0.0028")
  await nextTurn($)
  seen.files[MODELS] = feed(feedRow(`lab/${id}`, 10, 40, 1), feedRow(`other/${id}`, 1, 4, 0.1))
  expect(await pricingBanner($, seen, id)).toContain(`cost of this turn: unpriced call(s) on ${id}`)
})
test("a feed-only sibling cannot price an unlisted latest ID unless an explicit alias pins it", async ($, on) => {
  const seen = dataRig(on)
  const alias = "feed-only-latest", target = "lab/feed-only-1.4"
  seen.files[MODELS] = feed(feedRow(target, 2, 10, 0.1))
  expect(await pricingBanner($, seen, alias)).toContain(`cost of this turn: unpriced call(s) on ${alias}`)
  await nextTurn($)
  seen.files[OVERRIDES] = JSON.stringify({ aliases: { [alias]: target } })
  expect(await pricingBanner($, seen, alias)).toContain("cost of this turn: $0.0028")
})

test("a replacement between bounded reads discards even valid mixed JSON", async ($, on) => {
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "fs.stat" && args[0] !== "fs.read") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = dataRig(stubOn)
  const limit = 4 * 1024 * 1024
  // Equal-length snapshots place a two-byte UTF-8 character across the exact read boundary.
  const snapshot = (input: number) => {
    const prefix = `{"models":[{"id":"openai/${sol}","official":{"input":${input},"output":10,"cacheRead":0.1},"name":"`
    return new TextEncoder().encode(`${prefix}${" ".repeat(limit - prefix.length - 1)}é"}]}`)
  }
  const old = snapshot(9), replacement = snapshot(2)
  let current = old, version = 1
  const offsets: number[] = []
  on("fs.stat", ($, e) => ({ value: e.path === MODELS
    ? { kind: "file" as const, size: current.length, mtimeMs: version, isLink: false }
    : { kind: "other" as const, size: 0, mtimeMs: 0, isLink: false } }))
  on("fs.read", ($, e) => {
    if (e.path !== MODELS || e.as !== "bytes") return { value: "" }
    const offset = e.offset ?? 0
    offsets.push(offset)
    if (offset === limit && version === 1) { current = replacement; version = 2 }
    return { value: { base64: current.subarray(offset, offset + (e.length ?? current.length)).toBase64() } }
  })
  const interruptedRead = await pricingBanner($, seen, sol)
  expect(offsets).toEqual([0, limit])
  expect(interruptedRead).toContain(`cost of this turn: unpriced call(s) on ${sol}`)
  await nextTurn($)
  expect(await pricingBanner($, seen, sol)).toContain("cost of this turn: $0.0028")
  expect(offsets).toEqual([0, limit, 0, limit])
})

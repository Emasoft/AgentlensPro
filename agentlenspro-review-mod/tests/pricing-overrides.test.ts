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
const FILE = JSON.stringify({
  rates: { 'subq-savant-1.4': { inputPerMTok: 0.1, cacheReadPerMTok: 0.01, outputPerMTok: 0.5 } },
})

// One main Stop that does work, with the override file served (file null = absent) and the session model set to
// the gateway id. Resolves the text of the Stop display.
async function stopBox($, on, seen: Rig, file: string | null): Promise<string> {
  on('env.get', ($, e) => ({ value: e.name === 'AGENTLENS_DATA_DIR' ? '/data' : undefined }))
  // The rig serves seen.files to $.fs.stat/$.fs.read (extraFiles is read by nothing). The stat mtime is the
  // text length (rig), so two fixtures of different content never share the mod's mtime-keyed cache.
  if (file !== null) seen.files[OVERRIDES] = file
  seen.sessionModel = 'subq-savant-latest'
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const before = seen.displays.length
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  return seen.displays[before] ?? ''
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
  await stopBox($, on, seen, null)
  // The read ran against the stubbed path and the absent file answered nothing; the box still renders.
  expect(seen.called).toContain('fs.stat')
  expect(seen.displays.length).toBeGreaterThan(0)
})

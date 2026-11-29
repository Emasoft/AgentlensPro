// Tests of the line every prompt carries (0.7.14, TRDD-RGF48XSW increment 3b, stand-down contract v2).
//
// The agentlenspro review-gate and review-supervisor settings hooks stand down for a turn only when the main transcript
// shows, after that turn's prompt, the context the mod's prompt.submit added, known by a string of it that starts with
// "[agentlenspro-review-mod]" (the reader accepts any string of the attachment's content). So every prompt.submit adds
// context: the report when one is waiting, unchanged, else one short line that says only that the mod is loaded, appended
// after any context other mods added, as before 0.7.14. A failed read of the report store adds nothing, so the gate reviews
// too (a double review, the accepted failure). Not tested here and not run live: a prompt typed while a turn runs (its
// prompt.submit fires at queue time, the contract's measured fact 4; the kit runs no turn to queue under, and such a prompt
// takes the same handler path), and a session with another prompt.submit mod loaded. Stubs and helpers: tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import { PASS_REPORT, interruptAndReview, rig, submit } from './rig'

const PREFIX = '[agentlenspro-review-mod]'
const LIVE_LINE = '[agentlenspro-review-mod] active'
const HEAD = '[agentlenspro-review-mod] A harness adversarial review follows (the user sees it too)'

test('a prompt with no report and no debt gets exactly the one line, and its first string starts with the prefix', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const context = await submit($, seen)
  expect(context).toEqual([LIVE_LINE])
  expect(context[0]?.startsWith(`${PREFIX} `)).toBe(true)
  // Every prompt, not only the first: a queued prompt fires prompt.submit at queue time and gets it too.
  expect(await submit($, seen, 'a second prompt')).toEqual([LIVE_LINE])
})

test('a waiting report reaches the model unchanged and alone, then the next prompt gets the line', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await interruptAndReview($, seen)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  const entry = context[0] ?? ''
  expect(entry.startsWith(`${HEAD}:`)).toBe(true)
  // The report itself, after the head and one blank line: its header, then the review text as the fork answered it.
  const body = entry.slice(entry.indexOf('\n\n') + 2)
  expect(body.split('\n')[0]).toBe('[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, interrupted turn)')
  expect(body.includes(PASS_REPORT)).toBe(true)
  expect(entry.includes(LIVE_LINE)).toBe(false)
  expect(await submit($, seen)).toEqual([LIVE_LINE])
})

test('the mod appends its entry after the context another mod added, as before 0.7.14', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' }, context: ['a line from another mod'] })
  expect(seen.contexts[seen.contexts.length - 1]).toEqual(['a line from another mod', LIVE_LINE])
})

test('a prompt whose report store cannot be read gets no line, so the agentlenspro gate reviews that turn too', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  on('state.get', { plugin: 'agentlenspro-review-mod', key: 'pendingReview' }, () => ({ deny: 'refused by the test' }))
  expect(await submit($, seen)).toEqual([])
})

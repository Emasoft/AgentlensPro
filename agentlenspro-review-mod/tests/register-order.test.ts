// Test of the registration guard of the liveness line (0.7.14, TRDD-RGF48XSW increment 3b).
//
// The agentlenspro gate stands down for a turn on the mod's prompt.submit context, so that context must mean "this turn's
// Stop review will run or fail closed". prompt.submit is registered before classic.Stop and classic.SubagentStop, so
// register() sets engineRegistered false as its first statement and true as its last, and prompt.submit adds nothing
// while it is false. Here register() is called directly with an `on` that refuses classic.Stop: the prompt.submit handler
// it registered first is then run with the kit's own `$` (whose $.state the kit answers), and must leave the context as it
// was. Alone in its file: the call leaves the module's flag false.
import { expect, test } from 'claude-code/testing'
// @ts-expect-error -- the hooks module is plain JavaScript, with no declarations for the type-check to read
import { register } from '../hooks/register.js'

type Handler = (engine: unknown, e: unknown, pass: (e: unknown) => unknown) => Promise<unknown>
const registerHooks = register as (onEvent: unknown, options: unknown) => void

test('a register() that throws after prompt.submit was registered leaves that hook adding nothing', async ($) => {
  const hooks = new Map<string, Handler>()
  const refusingOn = (event: string, ...rest: unknown[]) => {
    if (event === 'classic.Stop') throw new Error('classic.Stop refused by the test')
    hooks.set(event, rest[rest.length - 1] as Handler)
  }
  let thrown = ''
  try { registerHooks(refusingOn, {}) } catch (err) { thrown = String(err) }
  expect(thrown).toContain('classic.Stop refused by the test')
  expect(hooks.has('classic.SubagentStop')).toBe(false)
  const submit = hooks.get('prompt.submit')
  expect(submit === undefined).toBe(false)
  if (submit === undefined) return
  const e = { text: 'next', wait: false, origin: { kind: 'composer' }, context: ['a line from another mod'] }
  let passed: unknown = null
  await submit($, e, (x) => { passed = x; return Promise.resolve(x) })
  // Passed on untouched: no line and no report, so the agentlenspro gate reviews this turn itself.
  expect(passed).toBe(e)
  expect(e.context).toEqual(['a line from another mod'])
})

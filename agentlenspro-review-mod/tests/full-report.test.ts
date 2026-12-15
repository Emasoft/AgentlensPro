// Tests that a harness report reaches the model whole (TRDD-14468RRX, owner 2026-11-28: "make sure the report is always read in
// full by the agent").
//
// The model's copies of a review are the block string of a BLOCK Stop and the context the next prompt.submit injects for a PASS.
// A review longer than the 9,000-character display budget of hooks/show.py (BUDGET there) is cut on the user's screen only, and
// show.py saves the whole of it first (tests/test_show.py pins that file); these tests pin that both model copies hold the review
// text whole, character for character. What the engine does with a long block string or context entry after the mod returns it
// is outside the test kit. The measure part: a plan with more assumptions than the harness runs says how many were not run.
// The stubs are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import { BLOCK_REPORT, ENVELOPE, rig, submit } from './rig'

// hooks/show.py BUDGET: the serialized display a Stop hook may print.
const SHOW_BUDGET = 9000
const HEADER = '[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)\n'
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block

// A review answer far over the show.py budget: 120 numbered findings of about 140 characters each. No space or newline at its
// ends, because the mod trims the answer before it reports it.
function longReview(verdict: 'PASS' | 'BLOCK'): string {
  const kind = verdict === 'BLOCK' ? 'BLOCKER' : 'NIT'
  const findings = Array.from({ length: 120 }, (_, i) => `${i + 1}. [${kind}] finding ${i + 1} ${'x'.repeat(100)} — evidence ${i + 1} — fix ${i + 1}`)
  return [`VERDICT: ${verdict}`, ...findings, 'NOT-DO: none', 'WRONG-IF: none', 'WEAKEST LINK: none — SETTLE WITH: none'].join('\n')
}

// The text after the one report header of a model copy: what the model reads as the review.
function afterHeader(copy: string): string {
  const at = copy.indexOf(HEADER)
  expect(at).toBeGreaterThan(-1)
  expect(copy.indexOf(HEADER, at + 1)).toBe(-1)
  return copy.slice(at + HEADER.length)
}

// One plan of n assumptions whose command the allowlist refuses (rm), so the harness runs none of them.
const refusedPlan = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ assumption: `a${i + 1}`, argv: ['rm', `/x${i + 1}`], expect: 'nothing' })))

test('a BLOCK review longer than the show.py budget reaches the model whole in the block string', async ($, on) => {
  const review = longReview('BLOCK')
  expect(review.length).toBeGreaterThan(SHOW_BUDGET)
  const seen = rig(on, review)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  // the report arrives whole and unchanged; the usage lines of TRDD G5ZEU0NL follow it
  const body = afterHeader(String(blockOf(r) ?? ''))
  expect(body.startsWith(review)).toBe(true)
  expect(body.slice(review.length)).toContain('[REVIEW-MOD-USAGE]')
  // The user's copy, the display file the mod writes, holds every line too: only show.py cuts it, after it saved it whole.
  const display = (seen.displays[seen.displays.length - 1] ?? '').split('\n')
  for (const line of review.split('\n')) expect(display).toContain(line)
})

test('a PASS review longer than the show.py budget reaches the model whole in the context of the next prompt', async ($, on) => {
  const review = longReview('PASS')
  expect(review.length).toBeGreaterThan(SHOW_BUDGET)
  const seen = rig(on, review)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  expect(blockOf(r) ?? null).toBe(null)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  // the report arrives whole and unchanged; the usage lines of TRDD G5ZEU0NL follow it
  const body = afterHeader(context[0] ?? '')
  expect(body.startsWith(review)).toBe(true)
  expect(body.slice(review.length)).toContain('[REVIEW-MOD-USAGE]')
})

test('a measure plan longer than the cap says in the report how many assumptions were not run', async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  seen.stopProposal = true
  seen.measureText = refusedPlan(10)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  const block = String(blockOf(r) ?? '')
  expect(block).toContain('[AGENTLENSPRO-MEASURE-REPORT] (run by the harness)\n')
  expect(block).toContain('\n2 more assumptions not run (the harness runs at most 8)')
  // The review fork read the same measure report, line included.
  expect(seen.forkPrompts.some((p) => p.includes('ROLE: REVIEW') && p.includes('2 more assumptions not run'))).toBe(true)
  // The judge was offered the first eight rows only.
  const judge = seen.forkPrompts.find((p) => p.includes('ROLE: MEASURE (step 2 of 2'))
  expect(judge ?? '').toContain('ASSUMPTION: a8\n')
  expect(judge ?? '').not.toContain('ASSUMPTION: a9\n')
})

test('control: a measure plan within the cap carries no not-run line', async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  seen.stopProposal = true
  seen.measureText = refusedPlan(8)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  const block = String(blockOf(r) ?? '')
  expect(block).toContain('[AGENTLENSPRO-MEASURE-REPORT] (run by the harness)\n')
  expect(seen.forkPrompts.find((p) => p.includes('ROLE: MEASURE (step 2 of 2')) ?? '').toContain('ASSUMPTION: a8\n')
  expect(block).not.toContain('not run (the harness runs at most')
})

test('a raw measure plan longer than 2,000 characters says it was cut and how long it was', async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  seen.stopProposal = true
  // No JSON array in it, so the plan has no runnable assumption and the report shows the raw plan instead.
  seen.measureText = `no plan here ${'y'.repeat(3000)}`
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  const block = String(blockOf(r) ?? '')
  expect(block).toContain(`MEASURE planned no runnable assumption. Raw plan:\nno plan here ${'y'.repeat(1987)} [... cut at 2000 of 3013 chars]`)
})

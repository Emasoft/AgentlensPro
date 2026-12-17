// Tests of the cut check on the two $.model.complete reviews (TRDD-14468RRX, coordinator 2026-11-28): the subagent review and
// the interrupted-turn fallback. The host gives a mod's model call no stop reason, so an answer whose usage.output_tokens
// reached the maxTokens its call passed is delivered, to the model and to the user, with one line ahead of the review text
// that says it was cut. No retry; the cap is 10000 (owner order 2026-11-28). A cut answer whose verdict line says PASS is
// still a PASS: only the line is added. The main review is a $.model.fork, whose cap is not known, and is not checked. The
// stubs are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, interruptAndReview, rig, stopDisplay, submit } from './rig'
import type { Rig } from './rig'

// register.js COMPLETION_MAX_TOKENS.
const CAP = 10000
const LINE = `[review answer cut at the output limit of ${CAP} tokens; findings after the cut are missing]`
const INTERRUPTED = '[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, interrupted turn)\n'
const BLOCKED = 'subagent worker agent-7: the subagent was blocked with these findings (verdict BLOCK); its revised stop is reviewed again)\n'
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: 'agent-7', agent_type: 'worker', agent_transcript_path: `${CWD}/agent-7.jsonl`, last_assistant_message: 'done' }

// One typed subagent turn, ended with text, whose review completion answers `text` with `outputTokens` output tokens.
function subagentRig(on: Parameters<typeof rig>[0], text: string, outputTokens: number): Rig {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = [{ role: 'user', text: 'edit src/b.ts', toolUses: [] }, { role: 'assistant', text: 'done', toolUses: [] }]
  seen.completeAnswer = { text, outputTokens }
  return seen
}

test('an interrupted-turn fallback answer that reached the cap reaches the model and the user with the cut line first', async ($, on) => {
  // The review fork answers nothing (reviewText null), so the fallback completion reviews the turn.
  const seen = rig(on, null)
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: CAP }
  await interruptAndReview($, seen)
  // The cap in the line is the one the call passed.
  expect(seen.completeMaxTokens).toEqual([CAP])
  // A cut answer whose verdict line says PASS is still a PASS (no hold, no block): only the line is added.
  expect(seen.rows.some((row) => row.startsWith('review-mod: review of the interrupted turn finished: PASS'))).toBe(true)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0]).toContain(`${INTERRUPTED}${LINE}\n${PASS_REPORT}`)
  // The user's copy: the held box shown at the next Stop carries the line too.
  expect((await stopDisplay($, seen)).split('\n')).toContain(LINE)
})

test('control: an interrupted-turn fallback answer below the cap carries no cut line', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: CAP - 1 }
  await interruptAndReview($, seen)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0]).toContain(`${INTERRUPTED}${PASS_REPORT}`)
  expect(context[0]).not.toContain('review answer cut at the output limit')
})

test('a cut fallback answer with no verdict line is NOT REVIEWED with the cut in its reason', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: '1. [BLOCKER] a finding the answer was cut inside', outputTokens: CAP }
  await interruptAndReview($, seen)
  expect(seen.rows).toContain(`NOT REVIEWED by the harness: interrupted turn: the review answer has no VERDICT line (the answer was cut at the output limit of ${CAP} tokens); no review of it will follow`)
})

test('a subagent review answer that reached the cap holds the agent and reaches the parent and the user with the cut line first', async ($, on) => {
  const seen = subagentRig(on, BLOCK_REPORT, CAP)
  const r = await $.classic.SubagentStop(AGENT_STOP)
  expect(seen.completeMaxTokens).toEqual([CAP])
  expect(String(blockOf(r) ?? '')).toContain(`${BLOCKED}${LINE}\n${BLOCK_REPORT}`)
  // The user's copy: the subagent's display file, which hooks/show.py prints in that subagent's view, has the line too.
  const display = seen.writes.filter((w) => w.path.endsWith('/.claude/tmp/agentlenspro-review-mod/test-session-1__agent-7.txt')).pop()
  expect((display?.text ?? '').split('\n')).toContain(LINE)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  // Issue #38 (orchestrator decision 2026-12-17): the parent copy is the verdict and the findings, with the path of the whole
  // report; the cut line still comes first.
  expect(context[0]).toContain(`${BLOCKED}${LINE}\n${BLOCK_REPORT.split('\n').slice(0, 2).join('\n')}\n`)
  expect(context[0]).toContain('\nfull report: ')
})

test('control: a subagent review answer below the cap carries no cut line', async ($, on) => {
  const seen = subagentRig(on, BLOCK_REPORT, CAP - 1)
  const r = await $.classic.SubagentStop(AGENT_STOP)
  const block = String(blockOf(r) ?? '')
  expect(block).toContain(`${BLOCKED}${BLOCK_REPORT}`)
  expect(block).not.toContain('review answer cut at the output limit')
})

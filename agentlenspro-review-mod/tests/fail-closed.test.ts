// Tests of the fail-closed main Stop path (0.7.14, TRDD-RGF48XSW increment 3b).
//
// The agentlenspro gate stands down for a turn on the mod's prompt.submit context, so the mod's own Stop review must run or
// fail closed: block, or keep the turn as a debt the next stop must clear. A Stop that cannot review (here: no classic.*
// payload has given a transcript path) blocks twice, then is deferred. When that deferral cannot be stored either, the stop
// is blocked ONCE more with a request that the model review its own turn, and the stop after it goes through: up to 0.7.13
// the throw escaped the hook, the engine skipped it, and the stop went through unreviewed; before the self-review block
// every later stop of the turn was blocked again until the engine's own block cap let one through. The refused debt is kept
// in memory for the next main review. The stubs and the helpers are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, SESSION, rig } from './rig'
import type { Rig } from './rig'

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
// A Stop payload with no transcript path: the review cannot find the conversation, so it cannot run.
const NO_PATH = { session_id: SESSION, cwd: CWD, stop_hook_active: false }
// The words of the self-review block (selfReviewBlock in hooks/register.js) after its 0.7.14 prefix.
const SELF_REVIEW = "so this turn's latest work has NO harness review. Review your own turn now, in your reply: (1) the strongest reason NOT to keep what this turn did, (2) the most likely way it is wrong, then fix each point (tool calls and edits are allowed) or state why you reject it. Do not spawn a review fork of your own, with one exception: if an agentlenspro review gate with the veto (TRDD-BFF6P9Z3) is installed, it runs for this turn, and if it asks for a review fork at a later stop of this turn, spawn it as the gate says. This mod lets the next stop of this turn through without a review of its own and keeps this turn as a debt in memory, so its next review, at a later stop, also covers this turn's work and your fixes, unless the mod is reloaded or the conversation is left (/clear, /resume, /branch) first."
const LET_THROUGH = /REVIEW FAILED and NOT DEFERRED, stop let through: this turn got a SELF-REVIEW only, no review by this mod \(.*\); an agentlenspro with the veto \(TRDD-BFF6P9Z3\) runs its gate for this turn;/

async function twoFailedRounds($: Engine): Promise<void> {
  for (const round of [1, 2]) {
    const r = await $.classic.Stop({ ...NO_PATH, last_assistant_message: `reply ${round}` })
    expect(String(blockOf(r) ?? '')).toContain('The review could not run (no transcript path)')
  }
}

// Refuses every write of the stored review record (pendingReview, where defer() keeps a debt) while `refused.on` is true.
function refusePending(on: On): { on: boolean } {
  const refused = { on: true }
  on('state.set', { plugin: 'agentlenspro-review-mod', key: 'pendingReview' }, ($, e, next) => (refused.on ? { deny: 'refused by the test' } : next(e)))
  return refused
}

// One main-thread Stop. It must write the display file exactly once: a null block is also what a skipped or throwing hook
// gives (the 0.7.13 bug), and such a hook writes no display.
async function stopOnce($: Engine, seen: Rig, payload: Parameters<Engine['classic']['Stop']>[0]): Promise<{ block: string | null; display: string }> {
  const before = seen.displays.length
  const r = await $.classic.Stop(payload)
  expect(seen.displays.length).toBe(before + 1)
  return { block: blockOf(r) ?? null, display: seen.displays[before] ?? '' }
}

test('control: past the retries a review that cannot run is deferred as a debt, and the stop goes through', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await twoFailedRounds($)
  const r = await $.classic.Stop({ ...NO_PATH, last_assistant_message: 'reply 3' })
  expect(blockOf(r) ?? null).toBe(null)
  expect(seen.displays[seen.displays.length - 1] ?? '').toMatch(/REVIEW DEFERRED to the next stop \(not dropped\): no transcript path/)
})

test('a deferral that cannot be stored blocks the stop once for a self-review, and the next stop of the turn goes through', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  await twoFailedRounds($)
  const third = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: 'reply 3' })
  expect(third.block ?? '').toContain('[agentlenspro-review-mod] The review could not run (no transcript path) and could not be deferred (')
  expect(third.block ?? '').toContain(SELF_REVIEW)
  // Round 3: only a review fork is forbidden; tool calls and edits that fix the findings are allowed.
  expect(third.block ?? '').not.toContain('no tool calls')
  expect(third.display).toMatch(/REVIEW FAILED and NOT DEFERRED, stop blocked again: no transcript path/)
  expect(third.display).toMatch(/This turn gets a SELF-REVIEW only \(by the same model, weaker than a harness review\), no review by this mod; an agentlenspro with the veto \(TRDD-BFF6P9Z3\) runs its gate for this turn\. This mod lets the next stop of this turn through\./)
  // Round 3: defer() prints its row only after the debt is stored, so the refused write shows no "deferred" row.
  expect(third.display).not.toContain('REVIEW DEFERRED to the next stop')
  // The model's reply to that block: its stop goes through with no model call, and its row says the turn got a self-review only.
  const forks = seen.forkPrompts.length
  const fourth = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: 'self-review of the turn' })
  expect(fourth.block).toBe(null)
  expect(fourth.display).toMatch(LET_THROUGH)
  expect(fourth.display).not.toContain(SELF_REVIEW)
  expect(fourth.display).not.toContain('REVIEW DEFERRED to the next stop')
  expect(seen.forkPrompts.length).toBe(forks)
})

// The veto keys of the agentlenspro reader (REVIEW_MOD_VETO_KEY_1 and REVIEW_MOD_VETO_KEY_2 in src/cli/reviewModLive.ts,
// TRDD-BFF6P9Z3). Its rule (isVeto): KEY_1 at the start of a line of the Stop feedback row text, KEY_2 anywhere after it to
// the end of the text; then the agentlenspro gate does not stand down for the turn. The mod text keeps KEY_1 as its very
// first characters, so it starts a line after "Stop hook feedback:\n" and after the "\n\n" join with other hooks. A rewording
// of either key, or text put in front of KEY_1 on its line, breaks that veto, and the gate then stands down for a turn this
// mod did not review, so both keys are pinned here byte-exact, and KEY_1 as the very first characters (stricter on purpose
// than the reader, which needs only a line start). The retry block holds only the first key: a retried stop is reviewed
// by this mod, no veto.
const VETO_KEY_1 = "[agentlenspro-review-mod] The review could not run ("
const VETO_KEY_2 = "has NO harness review"

test("the self-review block starts with veto key 1 and holds veto key 2 after it, byte-exact, and the retry block holds only key 1", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  for (const round of [1, 2]) {
    const retry = String(blockOf(await $.classic.Stop({ ...NO_PATH, last_assistant_message: `reply ${round}` })) ?? "")
    expect(retry).toContain(VETO_KEY_1)
    expect(retry).not.toContain(VETO_KEY_2)
  }
  const block = (await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 3" })).block ?? ""
  expect(block.startsWith(VETO_KEY_1)).toBe(true)
  expect(block.indexOf(VETO_KEY_2, VETO_KEY_1.length)).toBeGreaterThan(0)
})

test('a turn told apart by its prompt id gets its own self-review block even when no turn.complete came between', async ($, on) => {
  // An interrupted turn that never reached turn.complete: the round count and the key are not reset, so only the new
  // prompt id of the next turn keeps its first failing stop from going straight through.
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  const stop = (prompt_id: string, msg: string) => stopOnce($, seen, { ...NO_PATH, prompt_id, last_assistant_message: msg })
  for (const n of [1, 2]) expect((await stop('prompt-1', `reply ${n}`)).block ?? '').toContain('The review could not run (no transcript path)')
  expect((await stop('prompt-1', 'reply 3')).block ?? '').toContain(SELF_REVIEW)
  expect((await stop('prompt-1', 'self-review of the turn')).block).toBe(null)
  // The next turn, no turn.complete in between: the rounds are still at the cap, so its first failing stop is the
  // self-review block of that turn, not a pass-through.
  expect((await stop('prompt-2', 'reply 4')).block ?? '').toContain(SELF_REVIEW)
  expect((await stop('prompt-2', 'self-review of turn 2')).block).toBe(null)
})

test('a prompt id that changes on every stop gets at most two self-review blocks before turn.complete, never a loop', async ($, on) => {
  // The bound that does not rest on the prompt id: if the real id changed on a block continuation, every stop would be a
  // new key; the count stops the blocks at SELF_REVIEW_MAX (2) until turn.complete resets it.
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  const blocks: string[] = []
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    const s = await stopOnce($, seen, { ...NO_PATH, prompt_id: `prompt-${n}`, last_assistant_message: `reply ${n}` })
    if (s.block !== null) blocks.push(s.block)
  }
  // Two retries, then two self-review blocks, then three stops that go through.
  expect(blocks.length).toBe(4)
  expect(blocks.filter((b) => b.includes(SELF_REVIEW)).length).toBe(2)
  await $.turn.complete({ turnId: 'turn-2', answer: 'ok', durationMs: 900, isAborted: false, reason: 'answer' })
  await twoFailedRounds($)
  expect((await stopOnce($, seen, { ...NO_PATH, prompt_id: 'prompt-8', last_assistant_message: 'reply 8' })).block ?? '').toContain(SELF_REVIEW)
})
test('the self-review block comes once per turn: later stops of the turn go through, and a new turn gets it again', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  const blocks: string[] = []
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const s = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: `reply ${n}` })
    if (s.block !== null) blocks.push(s.block)
  }
  // Two retries and one self-review block, then three stops that go through: no loop to the engine's block cap.
  expect(blocks.length).toBe(3)
  expect(blocks.filter((b) => b.includes(SELF_REVIEW)).length).toBe(1)
  expect(blocks[2] ?? '').toContain(SELF_REVIEW)
  // turn.complete resets the flag with the round count: the next turn retries twice and gets its own self-review block.
  await $.turn.complete({ turnId: 'turn-2', answer: 'ok', durationMs: 900, isAborted: false, reason: 'answer' })
  await twoFailedRounds($)
  const next = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: 'reply 7' })
  expect(next.block ?? '').toContain(SELF_REVIEW)
})

test('two BLOCK rounds whose cap deferral cannot be stored get the self-review block once, then the stop goes through', async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  refusePending(on)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  for (const msg of ['reply 1', 'reply 2']) {
    const s = await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })
    expect(s.block ?? '').toMatch(/The review of this turn found BLOCKERS/)
  }
  const forks = seen.forkPrompts.length
  const third = await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'reply 3' })
  expect(third.block ?? '').toContain(SELF_REVIEW)
  const fourth = await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'reply 4' })
  expect(fourth.block).toBe(null)
  expect(fourth.display).toMatch(LET_THROUGH)
  // Past the cap no review runs: neither stop made a model call.
  expect(seen.forkPrompts.length).toBe(forks)
})

// One turn whose review cannot run and whose deferral the store refuses: two retries, the self-review block, the stop after it.
async function selfReviewedTurn($: Engine, seen: Rig): Promise<void> {
  await twoFailedRounds($)
  expect((await stopOnce($, seen, { ...NO_PATH, last_assistant_message: 'reply 3' })).block ?? '').toContain(SELF_REVIEW)
  expect((await stopOnce($, seen, { ...NO_PATH, last_assistant_message: 'self-review of the turn' })).block).toBe(null)
  await $.turn.complete({ turnId: 'turn-1', answer: 'ok', durationMs: 900, isAborted: false, reason: 'answer' })
}

// A turn that is not reviewed on its own: opened by another agent's message, no work, no proposal. Resolves to the number
// of review forks its stop made.
async function agentMessageTurn($: Engine, seen: Rig, turnId: string): Promise<number> {
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: '<task-notification>done</task-notification>' })
  const forks = seen.forkPrompts.length
  expect((await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'noted' })).block).toBe(null)
  await $.turn.complete({ turnId, answer: 'noted', durationMs: 900, isAborted: false, reason: 'answer' })
  return seen.forkPrompts.length - forks
}

test('the debt the store refused is kept in memory: the next main review covers that turn, and only once', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const refused = refusePending(on)
  await selfReviewedTurn($, seen)
  // The store works again (the next review's PASS is stored for the model); the in-memory debt makes the stop review.
  refused.on = false
  expect(await agentMessageTurn($, seen, 'turn-2')).toBe(1)
  const prompt = seen.forkPrompts[seen.forkPrompts.length - 1] ?? ''
  expect(prompt).toContain('An earlier stop ended WITHOUT a harness review (no transcript path; the deferral could not be stored (')
  expect(prompt).toContain('that turn had no harness review, only a self-review request to the agent)')
  // That review paid the debt: the same kind of turn again is not reviewed.
  expect(await agentMessageTurn($, seen, 'turn-3')).toBe(0)
})

test('a PASS whose report cannot be stored keeps the debt kept in memory for the retry of that stop', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  await selfReviewedTurn($, seen)
  // The store still refuses: the review runs with the debt and passes, but its report cannot be stored for the model, so
  // the stop is blocked for a retry, and the retry reviews with the debt again (it was not paid).
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: '<task-notification>done</task-notification>' })
  const first = await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'noted' })
  expect(first.block ?? '').toContain('[agentlenspro-review-mod] The review could not run (')
  const forks = seen.forkPrompts.length
  await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'noted again' })
  expect(seen.forkPrompts.length).toBe(forks + 1)
  expect(seen.forkPrompts[forks] ?? '').toContain('that turn had no harness review, only a self-review request to the agent)')
})

test('a BLOCK review that carried the debt kept in memory pays it: the next stop of that turn is not reviewed for it', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const refused = refusePending(on)
  await selfReviewedTurn($, seen)
  refused.on = false
  // The next turn's review carries the debt and finds a BLOCKER: the block string gives the report to the model.
  seen.reviewText = BLOCK_REPORT
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: '<task-notification>done</task-notification>' })
  const first = await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'noted' })
  expect(first.block ?? '').toMatch(/The review of this turn found BLOCKERS/)
  expect(seen.forkPrompts[seen.forkPrompts.length - 1] ?? '').toContain('that turn had no harness review, only a self-review request to the agent)')
  // Paid: the reply to that block, in a turn that is not reviewed on its own, makes no review fork.
  const forks = seen.forkPrompts.length
  expect((await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'noted again' })).block).toBe(null)
  expect(seen.forkPrompts.length).toBe(forks)
})

test('control: without a refused debt, a turn opened by an agent message with no work is not reviewed', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  expect(await agentMessageTurn($, seen, 'turn-1')).toBe(0)
})

test('/clear drops the debt kept in memory, as the engine resets the stored one', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const refused = refusePending(on)
  await selfReviewedTurn($, seen)
  refused.on = false
  await $.classic.SessionStart({ ...ENVELOPE, source: 'clear' })
  expect(await agentMessageTurn($, seen, 'turn-2')).toBe(0)
})

test('an interrupted-turn deferral the store refuses does not throw out of the timer: one row, and the debt is kept in memory', async ($, on) => {
  // reviewInterrupted runs from a timer. No classic.* payload has given a transcript path, so the review cannot start and
  // is deferred; the store refuses that write. Up to round 3 the throw left the timer with no row and no debt.
  const seen = rig(on, PASS_REPORT)
  const refused = refusePending(on)
  await $.turn.complete({ turnId: 'turn-1', answer: '', durationMs: 900, isAborted: true, reason: 'aborted' })
  await seen.clock.advance(1500)
  expect(seen.rows.length).toBe(1)
  expect(seen.rows[0] ?? '').toMatch(/^REVIEW FAILED and NOT DEFERRED: interrupted turn: no transcript path seen yet; the deferral could not be stored: .+; the debt is kept in memory for the next main review/)
  expect(seen.rows.some((row) => row.includes('REVIEW DEFERRED to the next stop'))).toBe(false)
  // The store works again: the next main stop, in a turn not reviewed on its own, reviews with that debt, once.
  refused.on = false
  expect(await agentMessageTurn($, seen, 'turn-2')).toBe(1)
  expect(seen.forkPrompts[seen.forkPrompts.length - 1] ?? '').toContain('An earlier stop ended WITHOUT a harness review (interrupted turn: no transcript path seen yet; the deferral could not be stored (')
  expect(await agentMessageTurn($, seen, 'turn-3')).toBe(0)
})

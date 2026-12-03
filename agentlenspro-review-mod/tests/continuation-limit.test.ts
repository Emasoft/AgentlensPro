// Tests of the continuation limit (0.8.0, TRDD-IB3SE3R5 spec 4).
//
// Claude Code ends a run of stop-hook continuations at 8 in a row; every stop hook counts, and a tool call resets the count.
// The mod hands nothing back after 6 consecutive main stops with no tool call between (margin 2): the review still runs, and
// its report is shown to the user and waits for the next prompt with a line that says why. This is the one place a session
// may sit idle, and the user sees it. The stubs and the helpers are in tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import { BLOCK_REPORT, ENVELOPE, PASS_REPORT, rig, submit, toolStep } from "./rig"
import type { Rig } from "./rig"

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
const BLOCKERS = "The review of this turn found BLOCKERS"
const reviewForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW")).length

// Stops of one turn, each with a new final message (so none is skipped as already reviewed); resolves to their blocks.
async function stops($: Engine, n: number, from = 1, extra: Record<string, unknown> = {}): Promise<(string | null)[]> {
  const out: (string | null)[] = []
  for (let i = from; i < from + n; i++) out.push(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: `reply ${i}`, ...extra })) ?? null)
  return out
}

test("six BLOCKs in a row are handed back and the seventh is withheld: the user sees it and the model gets it at the next prompt", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  const blocks = await stops($, 7)
  expect(blocks.slice(0, 6).every((b) => (b ?? "").includes(BLOCKERS))).toBe(true)
  expect(blocks[6]).toBe(null)
  // The seventh stop was still reviewed: only the hand-back is withheld.
  expect(reviewForks(seen)).toBe(7)
  expect(seen.displays[seen.displays.length - 1] ?? "").toContain("review: this revision was BLOCKED and the turn was ended by the continuation limit; the report waits for the next prompt")
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("[agentlenspro-review-mod] this revision was BLOCKED and the turn was ended by the continuation limit.\n\n[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)\nVERDICT: BLOCK")
})

test("a main-loop tool call resets the count: after it the seventh stop is handed back", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  await stops($, 6)
  await toolStep($)
  expect((await stops($, 1, 7))[0] ?? "").toContain(BLOCKERS)
})

test("a Stop with another prompt id is a new turn and starts the count again", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  await stops($, 6, 1, { prompt_id: "prompt-1" })
  expect((await stops($, 1, 7, { prompt_id: "prompt-2" }))[0] ?? "").toContain(BLOCKERS)
})

test("the PASS of a proposal at the limit is not handed back: it waits for the next prompt with the order to resume", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  await stops($, 6)
  seen.reviewText = PASS_REPORT
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "PROPOSAL FOR ACTION - PLEASE REVIEW\nRename the flag." })
  expect(blockOf(r) ?? null).toBe(null)
  expect(seen.displays[seen.displays.length - 1] ?? "").toContain("review: review done (PASS); continuation limit reached; resume to carry out the proposal; the report waits for the next prompt")
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("[agentlenspro-review-mod] review done (PASS); continuation limit reached; resume to carry out the proposal.\n\n")
  expect(context[0] ?? "").toContain("VERDICT: PASS")
})

test("a review that fails at the limit gets no block, not even the no-harness-review one: NOT REVIEWED is shown and told to the model", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  await stops($, 6)
  seen.reviewAnswers = [null, null]
  expect((await stops($, 1, 7))[0]).toBe(null)
  const display = seen.displays[seen.displays.length - 1] ?? ""
  expect(display).toContain("NOT REVIEWED by the harness: the review fork failed (empty-reply)")
  expect(display).toContain("the continuation limit (6 stops in a row with no tool call) is reached, so not even the no-harness-review block can be handed back")
  const context = await submit($, seen)
  expect(context[0] ?? "").toContain("[agentlenspro-review-mod] NOT REVIEWED: the harness could not review your previous turn (the review fork failed (empty-reply);")
  expect(context[0] ?? "").toContain("the turn was ended by the continuation limit). This is final")
})

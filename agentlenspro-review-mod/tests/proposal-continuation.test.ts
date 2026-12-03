// Tests of the continuation on the PASS of a proposal (0.8.0, TRDD-IB3SE3R5 spec 3).
//
// Owner 2026-11-29 ("Continue at once"): the PASS report of a proposal turn is handed to the agent at once, on the warm
// cache, with the order to carry the proposal out, once per proposal. Up to 0.7.15 it waited for the next prompt and the
// session sat idle. The guard is per turn (the prompt id, reset at turn.complete); a hash of the proposal text in the final
// message only tells two proposals of one turn apart. At the stop after the implementation the proposal is in the transcript,
// so the scan still reports it: that stop is not continued again, and it is measured for its claims and actions, not as a
// proposal again (item M: every reviewed main turn is measured). The stubs and the helpers are in
// tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import { BLOCK_REPORT, ENVELOPE, PASS_REPORT, rig, submit } from "./rig"
import type { Rig } from "./rig"

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
const PROPOSAL = "PROPOSAL FOR ACTION - PLEASE REVIEW\nRename the flag in src/b.ts."
const PROPOSAL_B = "PROPOSAL FOR ACTION - PLEASE REVIEW\nAlso rename it in src/c.ts."
const CONTINUE = "[agentlenspro-review-mod] The harness reviewed your proposal (PASS); carry it out now, applying the findings. Do not spawn a review fork: the harness reviews again when you stop."
const measureForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE")).length
const reviewForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW")).length
// A measure of a proposal, told apart from the measure of a turn with no new proposal (item M) by its plan line.
const proposalMeasures = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE") && p.includes("contains a proposal")).length
const lastMeasure = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE")).at(-1) ?? ""
const stop = async ($: Engine, msg: string) => String(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })) ?? "")

test("a text-only proposal that passes is handed back once to be carried out, and the stop after its implementation passes with no second continuation and is measured for its claims, not as a proposal again", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "propose a fix" })
  // The scan sees no proposal (the final message is not in the transcript yet at Stop); the event message carries it.
  const first = await stop($, PROPOSAL)
  expect(first.startsWith(`${CONTINUE}\n\n`)).toBe(true)
  expect(first).toContain("[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)\nVERDICT: PASS")
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
  // Implemented: the proposal is in the transcript now, so the scan reports it, and the work.
  seen.stopHasWork = true
  seen.stopProposal = true
  expect(await stop($, "Implemented: the flag is renamed.")).toBe("")
  // Item M (TRDD-IB3SE3R5): the implementation stop is measured too, for what it claims and did, not as the proposal again.
  expect(measureForks(seen)).toBe(2)
  expect(proposalMeasures(seen)).toBe(1)
  expect(lastMeasure(seen)).toContain("just ended. Measure what it claims and what it did")
  expect(reviewForks(seen)).toBe(2)
  // That PASS waits for the next prompt, as any PASS with no new proposal does.
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("VERDICT: PASS")
  expect(context[0] ?? "").not.toContain("carry it out now")
})

test("a second, different proposal of the same turn is handed back too; the same proposal text again is not", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "propose a fix" })
  expect((await stop($, PROPOSAL)).startsWith(CONTINUE)).toBe(true)
  seen.stopHasWork = true
  seen.stopProposal = true
  expect(await stop($, "Implemented.")).toBe("")
  expect((await stop($, PROPOSAL_B)).startsWith(CONTINUE)).toBe(true)
  expect(proposalMeasures(seen)).toBe(2)
  // The same text again (the agent repeats its proposal, nothing new since): no continuation and no measurement; the same
  // final message with no new work or proposal is not reviewed again at all (reviewedMark), so no fork is made.
  expect(await stop($, PROPOSAL_B)).toBe("")
  expect(proposalMeasures(seen)).toBe(2)
  expect(measureForks(seen)).toBe(3)
})

test("a BLOCKed proposal is not handed back to be carried out; its revision that passes is", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "propose a fix" })
  const blocked = await stop($, PROPOSAL)
  expect(blocked).toContain("The review of this turn found BLOCKERS")
  expect(blocked).not.toContain("carry it out now")
  seen.reviewText = PASS_REPORT
  expect((await stop($, `${PROPOSAL}\nRevised: with a test.`)).startsWith(CONTINUE)).toBe(true)
})

test("the guard is per turn: after turn.complete the same proposal text is handed back again", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "propose a fix" })
  expect((await stop($, PROPOSAL)).startsWith(CONTINUE)).toBe(true)
  await $.turn.complete({ turnId: "turn-1", answer: "ok", durationMs: 900, isAborted: false, reason: "answer" })
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "propose it again" })
  expect((await stop($, PROPOSAL)).startsWith(CONTINUE)).toBe(true)
  expect(seen.forkPrompts.length).toBe(4)
})

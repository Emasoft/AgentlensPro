// Tests that no main-turn review is deferred (0.8.0, TRDD-IB3SE3R5).
//
// Up to 0.7.15 the third blocking round of one turn, or a review that could not run, was deferred as a debt for a later stop
// and told to the model in one line ("REVIEW DEFERRED"), and a session waited for that review (traced 2026-11-29). The owner,
// 2026-11-29: "no deferred adversarial reviews must be allowed. either is done or not done." Now every stop that needs a
// review gets it at once, with no round cap, and a review that cannot run is NOT REVIEWED and never carried forward. The
// failed main review and its block are in tests/fail-closed.test.ts. The stubs and the helpers are in tests/rig.ts.
import { expect, test } from "claude-code/testing"
import { BLOCK_REPORT, ENVELOPE, PASS_REPORT, rig, submit } from "./rig"

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
const LIVE_LINE = "[agentlenspro-review-mod] active"
const BLOCKERS = /The review of this turn found BLOCKERS/
const reviewForks = (prompts: string[]) => prompts.filter((p) => p.includes("ROLE: REVIEW")).length

test("no round cap: every stop of one turn with new output is reviewed at once, past the old cap of 2, and nothing is deferred", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  for (const msg of ["reply 1", "reply 2", "reply 3", "reply 4"]) {
    const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })
    expect(String(blockOf(r) ?? "")).toMatch(BLOCKERS)
  }
  expect(reviewForks(seen.forkPrompts)).toBe(4)
  // The round label counts on with no cap: the fourth review is told it is round 4.
  // Item M (TRDD-IB3SE3R5): each of those stops is measured too, so the review prompts are picked out by role.
  expect(seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE")).length).toBe(4)
  expect(seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW"))[3] ?? "").toContain("(review round 4: ")
  expect(seen.displays.some((d) => d.includes("DEFERRED"))).toBe(false)
  // Each BLOCK report reached the model in its block string: the next prompt carries only the line.
  expect(await submit($, seen)).toEqual([LIVE_LINE])
})

test("a PASS after three BLOCK rounds lets the stop through, and the next prompt gets that report with no deferral line", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  for (const msg of ["reply 1", "reply 2", "reply 3"]) expect(String(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })) ?? "")).toMatch(BLOCKERS)
  seen.reviewText = PASS_REPORT
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "reply 4" })
  expect(blockOf(r) ?? null).toBe(null)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("VERDICT: PASS")
  expect(context.some((entry) => entry.includes("DEFERRED"))).toBe(false)
})

test("the BLOCK review of an interrupted turn is re-checked at a later stop however many rounds the turn used: no cap", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  // A turn the user cuts short; the fork of its review answers 60 s later on the mock clock.
  seen.forkDelays.push(60000)
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "edit src/a.ts" })
  await $.turn.complete({ turnId: "turn-1", answer: "", durationMs: 900, isAborted: true, reason: "aborted" })
  await seen.clock.advance(1500)
  // The next turn uses two blocking rounds (the old cap) while that review is still open.
  seen.stopHasWork = true
  for (const msg of ["reply 1", "reply 2"]) expect(String(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })) ?? "")).toMatch(BLOCKERS)
  await seen.clock.advance(60000)
  expect(seen.rows.some((row) => row.startsWith("review-mod: review of the interrupted turn finished: BLOCK"))).toBe(true)
  // A stop with nothing new: up to 0.7.15 the re-check was deferred here; now it blocks with the interrupted report.
  seen.stopHasWork = false
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false })
  const block = String(blockOf(r) ?? "")
  expect(block).toContain("The review of your INTERRUPTED earlier turn found BLOCKERS this turn did not address")
  expect(block).toContain("[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, interrupted turn)")
  // Re-checked once: the record is spent, so the next stop with nothing new goes through.
  expect(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false })) ?? null).toBe(null)
})

test("an interrupted turn whose review cannot start is NOT REVIEWED: one row, a final note to the model, and no later stop reviews it", async ($, on) => {
  // No classic.* payload has given a transcript path yet, so the review of the interrupted turn cannot start.
  const seen = rig(on, PASS_REPORT)
  await $.turn.complete({ turnId: "turn-1", answer: "", durationMs: 900, isAborted: true, reason: "aborted" })
  await seen.clock.advance(1500)
  expect(seen.rows).toEqual(["NOT REVIEWED by the harness: interrupted turn: no transcript path seen yet; no review of it will follow"])
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("[agentlenspro-review-mod] NOT REVIEWED: the harness could not review your interrupted turn (no transcript path seen yet). This is final: no harness review of it will follow, so do not wait for one, and do not spawn a review fork.")
  expect(context[0] ?? "").not.toContain("DEFERRED")
  // Not carried forward: a later turn that only answers makes no review fork for it.
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "next" })
  expect(blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "an answer" })) ?? null).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

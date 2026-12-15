// Tests of the fail-closed main Stop path (0.8.0, TRDD-IB3SE3R5 spec 1 and 2; TRDD-BFF6P9Z3).
//
// A review that fails is retried ONCE on the same stop when the hook budget leaves room (a fork already retries an API error
// once itself, so that one gets no third fork). A main turn still not reviewed is blocked ONCE with the no-harness-review
// text: an agentlenspro gate with the veto finds that text in the transcript at the next stop, does not stand down for the
// turn, and may ask for the one review fork the text allows. The later failed stops of the turn go through. Nothing is
// deferred and no debt is kept: up to 0.7.15 the mod blocked twice for a retry, then deferred the review as a debt, and asked
// the model for a self-review when the debt could not be stored. The stubs and the helpers are in tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import type { On } from "claude-code"
import { CWD, ENVELOPE, PASS_REPORT, SESSION, rig, submit } from "./rig"
import type { Rig } from "./rig"

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
// TRDD-G5ZEU0NL (0.9.0): a block of a review that made model calls ends with its [REVIEW-MOD-USAGE] lines (tests/usage-line.test.ts
// checks them); the block text compared here is the text before them.
const withoutUsage = (s: string) => s.split("\n").filter((l) => !l.startsWith("[REVIEW-MOD-USAGE]")).join("\n").replace(/\n+$/, "")
// A Stop payload with no transcript path: the review cannot find the conversation, so it cannot run.
const NO_PATH = { session_id: SESSION, cwd: CWD, stop_hook_active: false }
// The words of the no-harness-review block (selfReviewBlock in hooks/register.js) after its failure reason.
const NO_REVIEW_TAIL = "so the latest work of this turn has NO harness review from this mod. The agentlenspro review gate runs for this turn instead: end your turn again, and if the gate then asks for a review fork, spawn that one fork as it says; spawn no other. This mod does not block this turn again for a failed review, and it does not review this turn later: no deferred review follows."
const LET_THROUGH = /NOT REVIEWED by the harness, stop let through: no transcript path \(.*\); this turn already got the no-harness-review block/
const reviewForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW")).length

// One main-thread Stop. It must write the display file exactly once: a null block is also what a skipped or throwing hook
// gives, and such a hook writes no display.
async function stopOnce($: Engine, seen: Rig, payload: Parameters<Engine["classic"]["Stop"]>[0]): Promise<{ block: string | null; display: string }> {
  const before = seen.displays.length
  const r = await $.classic.Stop(payload)
  expect(seen.displays.length).toBe(before + 1)
  return { block: blockOf(r) ?? null, display: seen.displays[before] ?? "" }
}

// Refuses every write of the stored review record (pendingReview) while `refused.on` is true.
function refusePending(on: On): { on: boolean } {
  const refused = { on: true }
  on("state.set", { plugin: "agentlenspro-review-mod", key: "pendingReview" }, ($, e, next) => (refused.on ? { deny: "refused by the test" } : next(e)))
  return refused
}

// A turn with work whose Stop reviews it; resolves to that Stop.
async function workStop($: Engine, seen: Rig, msg = "done"): Promise<{ block: string | null; display: string }> {
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  return stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })
}

test("a review that cannot run blocks the stop ONCE with the no-harness-review text, and the next stop of the turn goes through", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const first = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 1" })
  // No retry for a missing transcript path: a retry would read the same payload.
  expect(first.block).toBe(`[agentlenspro-review-mod] The review could not run (no transcript path; not retried: a retry reads the same Stop payload), ${NO_REVIEW_TAIL}`)
  expect(first.display).toMatch(/NOT REVIEWED by the harness, stop blocked once: no transcript path/)
  // The self-review request of 0.7.14 is gone.
  expect(first.block ?? "").not.toContain("Review your own turn")
  const second = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 2" })
  expect(second.block).toBe(null)
  expect(second.display).toMatch(LET_THROUGH)
  expect(seen.forkPrompts.length).toBe(0)
  expect(seen.displays.some((d) => d.includes("DEFERRED"))).toBe(false)
})

// The veto keys of the agentlenspro reader (REVIEW_MOD_VETO_KEY_1 and REVIEW_MOD_VETO_KEY_2 in src/cli/reviewModLive.ts,
// TRDD-BFF6P9Z3). Its rule (isVeto): KEY_1 at the start of a line of the Stop feedback row text, KEY_2 anywhere after it;
// then the agentlenspro gate does not stand down for the turn. The mod text keeps KEY_1 as its very first characters (stricter
// on purpose than the reader, which needs only a line start), so both keys are pinned here byte-exact.
const VETO_KEY_1 = "[agentlenspro-review-mod] The review could not run ("
const VETO_KEY_2 = "has NO harness review"

test("the no-harness-review block starts with veto key 1 and holds veto key 2 after it, byte-exact", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const block = (await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 1" })).block ?? ""
  expect(block.startsWith(VETO_KEY_1)).toBe(true)
  expect(block.indexOf(VETO_KEY_2, VETO_KEY_1.length)).toBeGreaterThan(0)
})

test("a turn told apart by its prompt id gets its own block even when no turn.complete came between", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const stop = (prompt_id: string, msg: string) => stopOnce($, seen, { ...NO_PATH, prompt_id, last_assistant_message: msg })
  expect((await stop("prompt-1", "reply 1")).block ?? "").toContain(NO_REVIEW_TAIL)
  expect((await stop("prompt-1", "reply 2")).block).toBe(null)
  expect((await stop("prompt-2", "reply 3")).block ?? "").toContain(NO_REVIEW_TAIL)
  expect((await stop("prompt-2", "reply 4")).block).toBe(null)
})

test("a prompt id that changes on every stop gets at most two such blocks before turn.complete, never a loop", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const blocks: string[] = []
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    const s = await stopOnce($, seen, { ...NO_PATH, prompt_id: `prompt-${n}`, last_assistant_message: `reply ${n}` })
    if (s.block !== null) blocks.push(s.block)
  }
  expect(blocks.length).toBe(2)
  await $.turn.complete({ turnId: "turn-2", answer: "ok", durationMs: 900, isAborted: false, reason: "answer" })
  expect((await stopOnce($, seen, { ...NO_PATH, prompt_id: "prompt-8", last_assistant_message: "reply 8" })).block ?? "").toContain(NO_REVIEW_TAIL)
})

test("the block comes once per turn: later stops of the turn go through, and the next turn gets it again", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const blocks: string[] = []
  for (const n of [1, 2, 3, 4]) {
    const s = await stopOnce($, seen, { ...NO_PATH, last_assistant_message: `reply ${n}` })
    if (s.block !== null) blocks.push(s.block)
  }
  expect(blocks.length).toBe(1)
  await $.turn.complete({ turnId: "turn-2", answer: "ok", durationMs: 900, isAborted: false, reason: "answer" })
  expect((await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 5" })).block ?? "").toContain(NO_REVIEW_TAIL)
})

test("a review fork that fails is retried once on the same stop, and the PASS of the retry lets the stop through", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.reviewAnswers = [null]
  const s = await workStop($, seen)
  expect(s.block).toBe(null)
  expect(reviewForks(seen)).toBe(2)
  expect(s.display).not.toContain("NOT REVIEWED")
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  expect(context[0] ?? "").toContain("VERDICT: PASS")
})

test("a review fork that fails again on its retry gets the block, which names both failures", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.reviewAnswers = [null, null]
  const s = await workStop($, seen)
  expect(withoutUsage(s.block ?? "")).toBe(`[agentlenspro-review-mod] The review could not run (the review fork failed (empty-reply); retried once on this stop and failed again (first: empty-reply)), ${NO_REVIEW_TAIL}`)
  expect(reviewForks(seen)).toBe(2)
})

test("an API error is not retried a third time: the fork retried it once itself", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.reviewAnswers = ["api-error", "api-error"]
  const s = await workStop($, seen)
  expect(withoutUsage(s.block ?? "")).toBe(`[agentlenspro-review-mod] The review could not run (the review fork failed (api-error); not retried: the fork already retried its API error once), ${NO_REVIEW_TAIL}`)
  expect(reviewForks(seen)).toBe(2)
})

test("a scan that fails is retried once on the same stop, and the turn is then reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.scanFailures = 1
  const s = await workStop($, seen)
  expect(s.block).toBe(null)
  expect(seen.called.filter((c) => c === "process.run agentlenspro review-gate").length).toBe(2)
  expect(reviewForks(seen)).toBe(1)
})

test("a PASS whose report cannot be stored lets the stop through and says so: the turn was reviewed, so no block and no NOT REVIEWED", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  refusePending(on)
  const s = await workStop($, seen)
  expect(s.block).toBe(null)
  expect(s.display).toContain("review: PASS, but the report could not be stored for the next prompt of the agent (")
  expect(s.display).not.toContain("NOT REVIEWED")
})

test("no debt survives a failed turn: a later turn opened by an agent message with no work makes no review fork", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  expect((await stopOnce($, seen, { ...NO_PATH, last_assistant_message: "reply 1" })).block ?? "").toContain(NO_REVIEW_TAIL)
  await $.turn.complete({ turnId: "turn-1", answer: "ok", durationMs: 900, isAborted: false, reason: "answer" })
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "<task-notification>done</task-notification>" })
  expect((await stopOnce($, seen, { ...ENVELOPE, stop_hook_active: false, last_assistant_message: "noted" })).block).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

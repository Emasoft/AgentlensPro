// Tests of issue #35 (TRDD-BK16S9QA): a main turn opened by a janitor prompt is never reviewed or measured, whatever is
// delivered INTO it while it runs (a background-task notification, a subagent report, a peer message), and an ordinary turn
// is not exempted by janitor text delivered into it. classic.UserPromptSubmit fires for each of those deliveries too, so the
// latest prompt (turnPrompt) is not the turn's opener.
//
// The scanner's `janitor` origin exempts a turn (tests/significance.test.ts), and since the issue #35 compaction fix so does a
// janitor opener the mod recorded, whatever origin the scanner reports (tests below). These tests also cover what decides when it
// gives none: an agentlenspro without `origin` (stopOrigin and interruptOrigin left unset), a scan that fails, and a Stop hook
// that fails (its .catch). That is the opener the mod records in session state at the opening prompt, so a reload of the
// module between the opening prompt and the Stop keeps it. The stubs are in tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import type { On } from "claude-code"
// @ts-expect-error -- the hooks module is plain JavaScript, with no declarations for the type-check to read
import { register } from "../hooks/register.js"
import { CWD, ENVELOPE, PASS_REPORT, SESSION, rig } from "./rig"
import type { Rig } from "./rig"

const HEARTBEAT = "[janitor-heartbeat]\n/x/dispatcher-stub.py\nHandle this fire."
const USER = "edit src/b.ts"
const NOTIFICATION = "<task-notification><task-id>bxyz12345</task-id><status>completed</status><summary>worker handback</summary></task-notification>"
// Delivered into a running turn, each fires classic.UserPromptSubmit (source "system") and no turn.start of its own.
const DELIVERIES: [string, string][] = [
  ["a background-task notification", NOTIFICATION],
  ["a subagent report", "<task-notification><task-id>a1b2c3d4</task-id><status>completed</status><summary>Agent \"fix src/b.ts\" completed</summary><result>[DONE] edited src/b.ts</result></task-notification>"],
  ["a peer message", "<cross-session-message from=\"worker\">the build is green</cross-session-message>"],
]

const blockOf = (r: unknown) => (r as { block?: string } | null | undefined)?.block ?? null
const reviewForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW")).length
const measureForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE")).length

// The bottom of turn.start, which the rig does not answer: core echoes the turn id.
function withTurnStart(on: On): void {
  on("turn.start", ($, e) => ({ turnId: e.turnId }))
}

// The opening of a main turn: its classic.UserPromptSubmit, then turn.start with the same text.
async function open($: Engine, text: string, turnId: string): Promise<void> {
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: text })
  await $.turn.start({ text, turnId })
}
// A prompt delivered into the running turn: classic.UserPromptSubmit only.
async function deliver($: Engine, text: string): Promise<void> {
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: text, source: "system" })
}
async function stop($: Engine): Promise<string | null> {
  return blockOf(await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "done" }))
}
async function complete($: Engine, turnId: string, isAborted = false): Promise<void> {
  await $.turn.complete({ turnId, answer: "", durationMs: 900, isAborted, reason: isAborted ? "aborted" : "answer" })
}

for (const [kind, text] of DELIVERIES) {
  test(`old CLI: a janitor turn with ${kind} delivered into it is neither reviewed nor measured`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    withTurnStart(on)
    seen.stopHasWork = true
    await open($, HEARTBEAT, "turn-1")
    await deliver($, text)
    expect(await stop($)).toBe(null)
    expect(seen.forkPrompts.length).toBe(0)
  })
}

test("old CLI, control: an ordinary turn with a background-task notification delivered into it is measured and reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, USER, "turn-1")
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
})

test("old CLI: an ordinary turn with a janitor fire delivered into it is still measured and reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, USER, "turn-1")
  await deliver($, HEARTBEAT)
  expect(await stop($)).toBe(null)
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
})

test("old CLI: each turn's own opening prompt decides, across three turns with deliveries", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, USER, "turn-1")
  await deliver($, HEARTBEAT)
  await stop($)
  await complete($, "turn-1")
  expect(reviewForks(seen)).toBe(1)
  await open($, HEARTBEAT, "turn-2")
  await deliver($, NOTIFICATION)
  await stop($)
  await complete($, "turn-2")
  expect(reviewForks(seen)).toBe(1)
  await open($, USER, "turn-3")
  await deliver($, NOTIFICATION)
  await stop($)
  expect(reviewForks(seen)).toBe(2)
  expect(measureForks(seen)).toBe(2)
})

test("old CLI: a janitor fire typed over a running turn opens the next turn by its turn.start, and stays exempt after a delivery", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, USER, "turn-1")
  // The fire is submitted while turn 1 runs: its classic.UserPromptSubmit fires then, and the turn it opens has none.
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: HEARTBEAT })
  await stop($)
  await complete($, "turn-1")
  expect(reviewForks(seen)).toBe(1)
  await $.turn.start({ text: HEARTBEAT, turnId: "turn-2" })
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(reviewForks(seen)).toBe(1)
  expect(measureForks(seen)).toBe(1)
})

test("old CLI: a start with no text inside a running janitor turn keeps its opener", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  await stop($)
  // A continuation with no turn.complete before it: the turn is still open.
  await $.turn.start({ text: "", turnId: "turn-2" })
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

test("old CLI: after a janitor turn completed, a start with no text opens nothing, so that turn is reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  await stop($)
  await complete($, "turn-1")
  // A turn that starts with no text and no classic.UserPromptSubmit: it must not inherit the closed janitor opener.
  await $.turn.start({ text: "", turnId: "turn-2" })
  await stop($)
  expect(reviewForks(seen)).toBe(1)
})

test("old CLI: an interrupted janitor turn with a notification delivered into it is not reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  await open($, HEARTBEAT, "turn-1")
  await deliver($, NOTIFICATION)
  await complete($, "turn-1", true)
  await seen.clock.advance(1500)
  expect(seen.scanArgv.length).toBe(1)
  expect(seen.forkPrompts.length).toBe(0)
})

test("old CLI: an interrupted ordinary turn with a janitor fire delivered into it is still reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  await open($, USER, "turn-1")
  await deliver($, HEARTBEAT)
  await complete($, "turn-1", true)
  await seen.clock.advance(1500)
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
})

test("a janitor turn whose scan fails is let through with no block, after a delivery", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.scanFailures = 2
  await open($, HEARTBEAT, "turn-1")
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

test("control: an ordinary turn whose scan fails still gets the no-harness-review block, janitor text delivered into it or not", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.scanFailures = 2
  await open($, USER, "turn-1")
  await deliver($, HEARTBEAT)
  expect(await stop($) ?? "").toContain("has NO harness review from this mod")
  expect(seen.forkPrompts.length).toBe(0)
})

// The session-state value of the opener, kept here by the test as the host keeps it (get, and set with compare-and-set),
// seeded with what a module loaded after the opening prompt finds: a reload keeps $.state and empties the module's memory.
type Opener = { text: string; closed: boolean } | null
const OPENER = { plugin: "agentlenspro-review-mod", key: "turnOpener" } as const
// `refuse` set by a test makes the writes fail, as a refused $.state.set does.
function openerState(on: On, seed: Opener): { value: Opener; writes: Opener[]; refuse: boolean } {
  const box = { value: seed, version: seed === null ? 0 : 1, writes: [] as Opener[], refuse: false }
  on("state.get", OPENER, () => ({ value: { value: box.value ?? undefined, version: box.version } }))
  on("state.set", OPENER, ($, e) => {
    if (box.refuse) return { deny: "refused by the test" }
    if (e.ifVersion !== undefined && e.ifVersion !== box.version) return { value: { isSet: false as const, version: box.version } }
    box.value = e.value
    box.version++
    box.writes.push(box.value)
    return { value: { isSet: true as const, version: box.version } }
  })
  return box
}

test("old CLI, reload: a module loaded after the janitor opening prompt reads it from session state, so a delivery does not lift the exemption", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  const opener = openerState(on, { text: HEARTBEAT, closed: false })
  seen.stopHasWork = true
  // No opening prompt reaches this module: it was loaded after it.
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
  expect(opener.value).toEqual({ text: HEARTBEAT, closed: false })
})

test("old CLI, reload: an interrupted janitor turn reads its opener from session state too", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  openerState(on, { text: HEARTBEAT, closed: false })
  await deliver($, NOTIFICATION)
  await complete($, "turn-1", true)
  await seen.clock.advance(1500)
  expect(seen.forkPrompts.length).toBe(0)
})

test("old CLI, reload: with no prompt event after the reload, the Stop itself reads the opener from session state", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  openerState(on, { text: HEARTBEAT, closed: false })
  seen.stopHasWork = true
  // Nothing reaches this module before the Stop: its own memory of the opener is empty.
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

test("the opener is written to session state at the opening prompt, kept across a delivery, closed by turn.complete and replaced by the next opening prompt", async ($, on) => {
  rig(on, PASS_REPORT)
  withTurnStart(on)
  const opener = openerState(on, null)
  await open($, HEARTBEAT, "turn-1")
  expect(opener.value).toEqual({ text: HEARTBEAT, closed: false })
  await deliver($, NOTIFICATION)
  expect(opener.value).toEqual({ text: HEARTBEAT, closed: false })
  await complete($, "turn-1")
  expect(opener.value).toEqual({ text: HEARTBEAT, closed: true })
  await open($, USER, "turn-2")
  expect(opener.value).toEqual({ text: USER, closed: false })
})

// The .catch of classic.Stop (caughtStop, TRDD-3NSOOE3F), called directly as tests/gate-catch.test.ts does: register() with an
// `on` that keeps each hook and its .catch handler. The Stop hook is held before it decides (every call of its `$` stays
// pending), then the .catch is called with a failure, as the engine calls it. The `$` keeps $.state in memory.
type Failure = { kind: "throw" | "timeout"; message?: string; budget: number }
type Next = ((e: unknown) => Promise<unknown>) & { error?: Failure; called?: boolean }
type Hook = ($: unknown, e: unknown, next: Next) => Promise<unknown>
const registerHooks = register as (onEvent: unknown, options: unknown) => void
function hooksOf(): { hook: (event: string) => Hook; caught: (event: string) => Hook } {
  const hooks = new Map<string, Hook>()
  const catches = new Map<string, Hook>()
  const capture = (event: string, ...rest: unknown[]) => {
    hooks.set(event, rest[rest.length - 1] as Hook)
    return { catch: (handler: Hook) => { catches.set(event, handler) } }
  }
  registerHooks(capture, {})
  const get = (map: Map<string, Hook>, event: string): Hook => {
    const found = map.get(event)
    if (found === undefined) throw new Error(`no handler for ${event}`)
    return found
  }
  return { hook: (event) => get(hooks, event), caught: (event) => get(catches, event) }
}
function nextOf(failure?: Failure): Next {
  const fn = (e: unknown) => Promise.resolve({ passedOn: e })
  return Object.assign(fn, failure === undefined ? {} : { error: failure, called: false })
}
function stateApi(): unknown {
  const values = new Map<string, { value: unknown; version: number }>()
  return {
    ui: { log: () => {}, status: () => {} },
    fs: { exists: async () => true, write: async () => {} },
    state: {
      get: async (ref: { key: string }) => values.get(ref.key) ?? { value: undefined, version: 0 },
      set: async (ref: { key: string }, value: unknown, opts?: { ifVersion?: number }) => {
        const cur = values.get(ref.key) ?? { value: undefined, version: 0 }
        if (opts?.ifVersion !== undefined && opts.ifVersion !== cur.version) return { isSet: false, version: cur.version }
        values.set(ref.key, { value, version: cur.version + 1 })
        return { isSet: true, version: cur.version + 1 }
      },
    },
  }
}
const pending = (): unknown => new Proxy(function () {}, { get: () => pending(), apply: () => new Promise(() => {}) })
const hanging = pending()
const promptEvent = (prompt: string) => ({ session_id: SESSION, cwd: CWD, transcript_path: `${CWD}/transcript.jsonl`, prompt })
const stopEvent = (promptId: string) => ({ session_id: SESSION, cwd: CWD, prompt_id: promptId, stop_hook_active: false, last_assistant_message: "done" })

test("a Stop hook that fails before deciding lets a janitor turn through, a delivery into it notwithstanding", async () => {
  const { hook, caught } = hooksOf()
  const api = stateApi()
  await hook("turn.complete")(api, { turnId: "t0", answer: "", durationMs: 1, isAborted: false, reason: "answer" }, nextOf())
  await hook("classic.UserPromptSubmit")(api, promptEvent(HEARTBEAT), nextOf())
  await hook("classic.UserPromptSubmit")(api, { ...promptEvent(NOTIFICATION), source: "system" }, nextOf())
  const e = stopEvent("p-janitor-catch")
  void hook("classic.Stop")(hanging, e, nextOf())
  expect(blockOf(await caught("classic.Stop")(api, e, nextOf({ kind: "throw", message: "boom (test)", budget: 1000 })))).toBe(null)
})

test("a Stop hook that fails before deciding still blocks an ordinary turn once, janitor text delivered into it notwithstanding", async () => {
  const { hook, caught } = hooksOf()
  const api = stateApi()
  await hook("turn.complete")(api, { turnId: "t0", answer: "", durationMs: 1, isAborted: false, reason: "answer" }, nextOf())
  await hook("classic.UserPromptSubmit")(api, promptEvent(USER), nextOf())
  await hook("classic.UserPromptSubmit")(api, { ...promptEvent(HEARTBEAT), source: "system" }, nextOf())
  const e = stopEvent("p-ordinary-catch")
  void hook("classic.Stop")(hanging, e, nextOf())
  expect(blockOf(await caught("classic.Stop")(api, e, nextOf({ kind: "throw", message: "boom (test)", budget: 1000 }))) ?? "").toContain("has NO harness review from this mod")
})

// The review of an interrupted turn that cannot run at all: a janitor turn gets no NOT REVIEWED note (it is never reviewed),
// an ordinary one does. Two ways in: no transcript path seen yet (prompts with no transcript_path remember no session), and a
// read of the session state that throws (its catch).
const NOT_REVIEWED = "NOT REVIEWED by the harness: interrupted turn"
for (const [who, opener, noted] of [["a janitor", HEARTBEAT, false], ["an ordinary", USER, true]] as const) {
  test(`old CLI, no transcript path: ${who} interrupted turn with a delivery into it ${noted ? "gets" : "gets no"} NOT REVIEWED note`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    withTurnStart(on)
    await $.classic.UserPromptSubmit({ prompt: opener })
    await $.turn.start({ text: opener, turnId: "turn-1" })
    await $.classic.UserPromptSubmit({ prompt: NOTIFICATION, source: "system" })
    await complete($, "turn-1", true)
    await seen.clock.advance(1500)
    expect(seen.scanArgv.length).toBe(0)
    expect(seen.rows.some((row) => row.includes(NOT_REVIEWED))).toBe(noted)
  })

  test(`old CLI, session state refused: ${who} interrupted turn with a delivery into it ${noted ? "gets" : "gets no"} NOT REVIEWED note`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    withTurnStart(on)
    on("state.get", { plugin: "agentlenspro-review-mod", key: "lastSession" }, () => ({ deny: "refused by the test" }))
    await open($, opener, "turn-1")
    await deliver($, NOTIFICATION)
    await complete($, "turn-1", true)
    await seen.clock.advance(1500)
    expect(seen.scanArgv.length).toBe(0)
    expect(seen.rows.some((row) => row.includes(NOT_REVIEWED))).toBe(noted)
  })
}

// Up to 0.9.0 the scanner's origin decided once it answered, so this turn got the no-harness-review block (pinned here as
// "an ordinary verdict with a janitor opener still gets the no-harness-review block"). Issue #35 (compaction case): the
// recorded janitor opener exempts the turn whatever the scanner reports, so no review fork runs and no block comes.
test("issue #35: an ordinary verdict with a janitor opener is exempt even where its review would fail: no fork, no no-harness-review block", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopOrigin = "ordinary"
  seen.stopHasWork = true
  seen.reviewAnswers = ["api-error", "api-error"]
  await open($, HEARTBEAT, "turn-1")
  expect(await stop($)).toBe(null)
  expect(reviewForks(seen)).toBe(0)
})

// Issue #35, the case commit 8590c0cb left open: after a mid-turn auto-compaction the scanner takes the compaction summary as
// the turn's opener and reports `ordinary` for a turn a janitor prompt opened. Global rule (owner 2026-11-14): "janitor turn
// must never be reviewed no matter what it says". The opener this module recorded at the turn's opening prompt is positive
// evidence of a janitor turn, so it exempts the turn whatever origin the scanner reports. The first two tests fail on the
// code before the fix (the scanner's `ordinary` decided and the turn was measured and reviewed); the control passes on both.
test("issue #35, compaction: a janitor-opened turn whose scanner reports ordinary is neither measured nor reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopOrigin = "ordinary"
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

test("issue #35, compaction: an interrupted janitor-opened turn whose scanner reports ordinary is not reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.interruptOrigin = "ordinary"
  await open($, HEARTBEAT, "turn-1")
  await complete($, "turn-1", true)
  await seen.clock.advance(1500)
  expect(seen.forkPrompts.length).toBe(0)
  expect(seen.rows.some((row) => row.includes(NOT_REVIEWED))).toBe(false)
})

test("control #35: after a janitor turn completed, a user-opened turn whose scanner reports ordinary is measured and reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopOrigin = "janitor"
  await open($, HEARTBEAT, "turn-1")
  expect(await stop($)).toBe(null)
  await complete($, "turn-1")
  seen.stopOrigin = "ordinary"
  seen.stopHasWork = true
  await open($, USER, "turn-2")
  expect(await stop($)).toBe(null)
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
})

test("a turn.start heard while a review of this mod calls the model does not open a turn", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  // The review of the interrupted turn 1: its first fork (the measure) answers 30 s later on the mock clock.
  seen.forkDelays.push(30000)
  await open($, USER, "turn-1")
  await complete($, "turn-1", true)
  await seen.clock.advance(1500)
  // A start with no agent id while that fork is open, as one of the review's own forks could raise.
  await $.turn.start({ text: "ROLE: MEASURE (a fork of the review)", turnId: "fork-1" })
  await seen.clock.advance(30000)
  const before = seen.forkPrompts.length
  expect(before).toBeGreaterThan(0)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-2")
  await deliver($, NOTIFICATION)
  expect(await stop($)).toBe(null)
  expect(seen.forkPrompts.length).toBe(before)
})

test("after a reload, session.start fills the opener the .catch of a failed Stop hook reads, from session state", async () => {
  const { hook, caught } = hooksOf()
  // Another session state first leaves an ordinary opener in this module's memory.
  const before = stateApi()
  await hook("turn.complete")(before, { turnId: "t0", answer: "", durationMs: 1, isAborted: false, reason: "answer" }, nextOf())
  await hook("classic.UserPromptSubmit")(before, promptEvent(USER), nextOf())
  // The state of this session holds a janitor opener, as a module loaded after its opening prompt finds it.
  const api = stateApi()
  const s = (api as { state: { set: (ref: { key: string }, value: unknown) => Promise<unknown> } }).state
  await s.set({ key: "turnOpener" }, { text: HEARTBEAT, closed: false })
  await hook("session.start")(api, { cwd: CWD, surface: null, isInteractive: false }, nextOf())
  const e = stopEvent("p-reload-catch")
  void hook("classic.Stop")(hanging, e, nextOf())
  expect(blockOf(await caught("classic.Stop")(api, e, nextOf({ kind: "throw", message: "boom (test)", budget: 1000 })))).toBe(null)
})

// A closed opener (its turn completed) is no proof for the next turn: a turn whose opening event this module missed has no
// opener, and is reviewed or blocked like any turn the scanner gives no answer for.
test("old CLI: after a janitor turn completed, a Stop with no opening event of its own is not exempt", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  expect(await stop($)).toBe(null)
  await complete($, "turn-1")
  expect(seen.forkPrompts.length).toBe(0)
  // No classic.UserPromptSubmit and no turn.start reach the module for the next turn: its opener is missing.
  await stop($)
  expect(reviewForks(seen)).toBe(1)
})

test("after a janitor turn completed, a failed scan of a Stop with no opening event still gets the no-harness-review block", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  await open($, HEARTBEAT, "turn-1")
  await stop($)
  await complete($, "turn-1")
  seen.scanFailures = 2
  expect(await stop($) ?? "").toContain("has NO harness review from this mod")
})

test("after a janitor turn completed, a Stop hook that fails before deciding on a turn with no opening event blocks once", async () => {
  const { hook, caught } = hooksOf()
  const api = stateApi()
  await hook("turn.complete")(api, { turnId: "t0", answer: "", durationMs: 1, isAborted: false, reason: "answer" }, nextOf())
  await hook("classic.UserPromptSubmit")(api, promptEvent(HEARTBEAT), nextOf())
  await hook("turn.complete")(api, { turnId: "t1", answer: "", durationMs: 1, isAborted: false, reason: "answer" }, nextOf())
  const e = stopEvent("p-closed-catch")
  void hook("classic.Stop")(hanging, e, nextOf())
  expect(blockOf(await caught("classic.Stop")(api, e, nextOf({ kind: "throw", message: "boom (test)", budget: 1000 }))) ?? "").toContain("has NO harness review from this mod")
})

// A close that failed at turn.complete leaves the state open: it must count as closed, or that turn's opener would decide
// every later turn until /clear.
test("old CLI: when the close of a janitor turn fails, a Stop with no opening event is not exempt", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  const opener = openerState(on, null)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  expect(await stop($)).toBe(null)
  opener.refuse = true
  await complete($, "turn-1")
  opener.refuse = false
  expect(opener.value).toEqual({ text: HEARTBEAT, closed: false })
  await stop($)
  expect(reviewForks(seen)).toBe(1)
})

test("old CLI: when the close of a janitor turn fails, the next opening prompt still replaces it", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withTurnStart(on)
  const opener = openerState(on, null)
  seen.stopHasWork = true
  await open($, HEARTBEAT, "turn-1")
  await stop($)
  opener.refuse = true
  await complete($, "turn-1")
  opener.refuse = false
  await open($, USER, "turn-2")
  expect(opener.value).toEqual({ text: USER, closed: false })
  await deliver($, HEARTBEAT)
  await stop($)
  expect(reviewForks(seen)).toBe(1)
})

// The interrupted review's scan fails (the rig's interruptScanFailures): a janitor turn gets no NOT REVIEWED note, an ordinary
// one gets it, naming the failed scan.
for (const [who, opener, noted] of [["a janitor", HEARTBEAT, false], ["an ordinary", USER, true]] as const) {
  test(`old CLI, interrupted scan fails: ${who} interrupted turn with a delivery into it ${noted ? "gets" : "gets no"} NOT REVIEWED note`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    withTurnStart(on)
    seen.interruptScanFailures = 1
    await open($, opener, "turn-1")
    await deliver($, NOTIFICATION)
    await complete($, "turn-1", true)
    await seen.clock.advance(1500)
    expect(seen.scanArgv.length).toBe(1)
    expect(seen.rows.some((row) => row.includes(NOT_REVIEWED) && row.includes("scanner exited 1"))).toBe(noted)
    expect(seen.rows.some((row) => row.includes(NOT_REVIEWED))).toBe(noted)
  })
}

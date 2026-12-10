// Tests of the .catch handlers of the three gates (TRDD-3NSOOE3F): classic.Stop, classic.SubagentStop and tool.call
// SubagentHandback. Without a .catch, a gate hook that throws or overruns is skipped by Claude Code and the stop or the
// handback goes through unreviewed (types of 2.1.333, ClassicEventOf / EngineEventOf).
//
// Two kinds of test.
// - Through the engine (last test): the mod as the kit loads it, with no answer beneath classic.Stop, so the hook's next
//   rejects AFTER the hook decided, and the engine itself calls the .catch. It fails when the .catch is not chained.
// - Direct: register() is called with an `on` that keeps each hook and its .catch handler (as tests/register-order.test.ts
//   does). The real hook is made to fail first, then the handler is called with the same event and a `next` carrying
//   `error` and `called`, as the engine calls it. No way was found to make a hook fail BEFORE it decides through the kit: every
//   awaited $ call of the three hooks is inside a try, and the void $.ui calls that skipSubagent makes outside one are
//   dropped by the engine, not thrown (measured 2026-12-10: "$.ui.log dropped: HooksError"). A 10 s overrun was not
//   attempted. The `$` of these
//   tests is a plain object (fakeApi): the kit `$` of a test body fires events and has no $.ui or $.agent, and a test
//   hook's own `$` refuses calls its module never makes (host rule, measured 2026-12-10).
//   - throwing: every property read throws, as an engine gone under the hook;
//   - fakeApi({ uiThrows }): $.ui throws (skipSubagent calls it outside any try), so the subagent hooks throw before deciding;
//   - hanging: every call stays pending, so the hook is held before deciding, as a hook that overran its budget is.
// Module state (the veto bound, the per-agent state) is shared by the direct tests: each uses its own prompt or agent id.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
// @ts-expect-error -- the hooks module is plain JavaScript, with no declarations for the type-check to read
import { register } from "../hooks/register.js"
import { CWD, SESSION } from "./rig"

type Failure = { kind: "throw" | "timeout"; message?: string; budget: number }
type Next = ((e: unknown) => Promise<unknown>) & { error?: Failure; called?: boolean }
type Hook = ($: unknown, e: unknown, next: Next) => Promise<unknown>
const registerHooks = register as (onEvent: unknown, options: unknown) => void

const KEY_1 = "[agentlenspro-review-mod] The review could not run ("
const KEY_2 = "has NO harness review"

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

// A next that answers {} with no block; `rejects` makes it reject, as a failing chain beneath does.
function nextOf(failure?: Failure, called?: boolean, rejects = false): Next {
  const fn = (e: unknown) => (rejects ? Promise.reject(new Error("beneath failed (test)")) : Promise.resolve({ passedOn: e }))
  return Object.assign(fn, failure === undefined ? {} : { error: failure, called: called === true })
}
const failed = (message: string, kind: "throw" | "timeout" = "throw"): Failure => ({ kind, message, budget: 1000 })

type Api = { api: unknown; writes: string[]; statuses: string[] }
function fakeApi(opts: { uiThrows?: boolean; agents?: string[] } = {}): Api {
  const writes: string[] = []
  const statuses: string[] = []
  const ui = {
    log: () => { if (opts.uiThrows) throw new Error("ui gone (test)") },
    status: (text: string) => { if (opts.uiThrows) throw new Error("ui gone (test)"); statuses.push(text) },
  }
  const api = {
    ui,
    fs: { exists: async () => true, write: async (p: string) => { writes.push(p) } },
    agent: { list: async () => (opts.agents ?? []).map((id) => ({ id, description: "a worker", type: "general-purpose", status: "running" })) },
    session: { messages: async () => [], cwd: async () => CWD, id: async () => SESSION },
  }
  return { api, writes, statuses }
}
const throwing = new Proxy({}, { get: () => { throw new Error("engine gone (test)") } })
const pending = (): unknown => new Proxy(function () {}, { get: () => pending(), apply: () => new Promise(() => {}) })
const hanging = pending()

async function failureOf(run: Promise<unknown>): Promise<string> {
  try { await run } catch (err) { return err instanceof Error ? err.message : String(err) }
  throw new Error("the hook did not fail")
}
const blockOf = (r: unknown) => (r as { block?: string } | null | undefined)?.block ?? null
const denyOf = (r: unknown) => (r as { deny?: string } | null | undefined)?.deny ?? null

// Ends the previous main turn, so the veto bound of the module starts again.
async function newTurn(hook: (event: string) => Hook): Promise<void> {
  await hook("turn.complete")(fakeApi().api, { turnId: "t", answer: "", durationMs: 1, isAborted: false, reason: "completed" }, nextOf())
}
const stopEvent = (promptId: string) => ({ session_id: SESSION, cwd: CWD, prompt_id: promptId, stop_hook_active: false, last_assistant_message: "done" })
const subagentStopEvent = (agentId: string) => ({ session_id: SESSION, cwd: CWD, agent_id: agentId, agent_type: "general-purpose", stop_hook_active: false, last_assistant_message: "done" })
const handbackEvent = (agentId: string) => ({ tool: "SubagentHandback", agentId, message: "my report", input: { message: "my report" } })

test("Stop, failure before the hook decided: blocked once with the no-harness-review text naming the error, then let through", async () => {
  const { hook, caught } = hooksOf()
  await newTurn(hook)
  const e = stopEvent("p-before")
  const ok = fakeApi()
  void hook("classic.Stop")(hanging, e, nextOf())
  const block = blockOf(await caught("classic.Stop")(ok.api, e, nextOf(failed("boom (test)"), false))) ?? ""
  expect(block.startsWith(KEY_1)).toBe(true)
  expect(block).toContain(KEY_2)
  expect(block).toContain("the Stop hook of this mod failed (throw: boom (test))")
  // The display row is written before next, so hooks/show.py prints it.
  expect(ok.writes.some((p) => p.endsWith(`${SESSION}.txt`))).toBe(true)
  void hook("classic.Stop")(hanging, e, nextOf())
  expect(blockOf(await caught("classic.Stop")(ok.api, e, nextOf(failed("boom again (test)"), false)))).toBe(null)
  // An overrun (timeout) is refused the same way, on a new turn.
  await newTurn(hook)
  const t = stopEvent("p-timeout")
  void hook("classic.Stop")(hanging, t, nextOf())
  expect(blockOf(await caught("classic.Stop")(ok.api, t, nextOf(failed("", "timeout"), false))) ?? "").toContain("the Stop hook of this mod failed (timeout)")
})

test("Stop, failure after the hook decided: its decision is handed back with the error named, and only once per turn", async () => {
  const { hook, caught } = hooksOf()
  await newTurn(hook)
  const e = stopEvent("p-after")
  const ok = fakeApi()
  const message = await failureOf(hook("classic.Stop")(throwing, e, nextOf()))
  expect(message).toBe("engine gone (test)")
  const block = blockOf(await caught("classic.Stop")(ok.api, e, nextOf(failed(message), false))) ?? ""
  expect(block.startsWith(KEY_1)).toBe(true)
  expect(block).toContain("the Stop hook of this mod failed (throw: engine gone (test)) after it had decided this stop")
  for (let i = 0; i < 2; i++) {
    const again = await failureOf(hook("classic.Stop")(throwing, e, nextOf()))
    expect(blockOf(await caught("classic.Stop")(ok.api, e, nextOf(failed(again), false)))).toBe(null)
  }
})

test("Stop, another failure kind or a subagent stop is passed on untouched", async () => {
  const { hook, caught } = hooksOf()
  await newTurn(hook)
  const ok = fakeApi()
  const other = Object.assign(nextOf(), { error: { kind: "re-entry", budget: 1000 }, called: false }) as unknown as Next
  expect(blockOf(await caught("classic.Stop")(ok.api, stopEvent("p-other"), other))).toBe(null)
  expect(blockOf(await caught("classic.Stop")(ok.api, { ...stopEvent("p-sub"), agent_id: "a1" }, nextOf(failed("x"), false)))).toBe(null)
})

test("SubagentStop, failure before the hook decided: blocked once naming the error, then let through", async () => {
  const { hook, caught } = hooksOf()
  const e = subagentStopEvent("agent-before")
  const ok = fakeApi()
  const message = await failureOf(hook("classic.SubagentStop")(fakeApi({ uiThrows: true }).api, e, nextOf()))
  expect(message).toBe("ui gone (test)")
  const block = blockOf(await caught("classic.SubagentStop")(ok.api, e, nextOf(failed(message), false))) ?? ""
  expect(block).toContain("The harness review of your turn could not run: the SubagentStop hook of this mod failed (throw: ui gone (test))")
  expect(ok.writes.some((p) => p.endsWith(`${SESSION}__agent-before.txt`))).toBe(true)
  for (let i = 0; i < 2; i++) {
    const again = await failureOf(hook("classic.SubagentStop")(fakeApi({ uiThrows: true }).api, e, nextOf()))
    expect(blockOf(await caught("classic.SubagentStop")(ok.api, e, nextOf(failed(again), false)))).toBe(null)
  }
  // An overrun of another agent: refused the same way.
  const t = subagentStopEvent("agent-timeout")
  void hook("classic.SubagentStop")(hanging, t, nextOf())
  expect(blockOf(await caught("classic.SubagentStop")(ok.api, t, nextOf(failed("", "timeout"), false))) ?? "").toContain("the SubagentStop hook of this mod failed (timeout)")
})

test("SubagentStop, failure after the hook decided to let the stop through: the stop goes through", async () => {
  const { hook, caught } = hooksOf()
  const e = subagentStopEvent("agent-after")
  const ok = fakeApi()
  // No messages: the hook decides "not reviewed, not blocked"; then its next rejects.
  expect(await failureOf(hook("classic.SubagentStop")(ok.api, e, nextOf(undefined, undefined, true)))).toBe("beneath failed (test)")
  expect(blockOf(await caught("classic.SubagentStop")(ok.api, e, nextOf(failed("beneath failed (test)"), true)))).toBe(null)
})

test("SubagentStop, an untyped agent (a review fork) or a report is never blocked by the catch", async () => {
  const { caught } = hooksOf()
  const ok = fakeApi()
  expect(blockOf(await caught("classic.SubagentStop")(ok.api, { ...subagentStopEvent("fork-1"), agent_type: "" }, nextOf(failed("x"), false)))).toBe(null)
  expect(blockOf(await caught("classic.SubagentStop")(ok.api, { ...subagentStopEvent("rep-1"), last_assistant_message: "VERDICT: PASS" }, nextOf(failed("x"), false)))).toBe(null)
})

test("SubagentHandback, failure before the hook decided: refused once naming the error, then accepted", async () => {
  const { hook, caught } = hooksOf()
  const e = handbackEvent("agent-hb")
  const ok = fakeApi({ agents: ["agent-hb", "agent-hb-t"] })
  const message = await failureOf(hook("tool.call")(fakeApi({ uiThrows: true, agents: ["agent-hb"] }).api, e, nextOf()))
  expect(message).toBe("ui gone (test)")
  const deny = denyOf(await caught("tool.call")(ok.api, e, nextOf(failed(message), false))) ?? ""
  expect(deny).toContain("could not run (the SubagentHandback hook of this mod failed (throw: ui gone (test)))")
  expect(denyOf(await caught("tool.call")(ok.api, e, nextOf(failed("again (test)"), false)))).toBe(null)
  // The retried handback passes the hook before anything that can fail.
  expect(denyOf(await hook("tool.call")(fakeApi({ uiThrows: true, agents: ["agent-hb"] }).api, e, nextOf()))).toBe(null)
  // An overrun of another agent: refused the same way. An agent $.agent.list() does not name is never refused.
  const t = handbackEvent("agent-hb-t")
  void hook("tool.call")(hanging, t, nextOf())
  expect(denyOf(await caught("tool.call")(ok.api, t, nextOf(failed("", "timeout"), false))) ?? "").toContain("the SubagentHandback hook of this mod failed (timeout)")
  expect(denyOf(await caught("tool.call")(ok.api, handbackEvent("not-listed"), nextOf(failed("x"), false)))).toBe(null)
})

test("SubagentHandback, failure after the hook called next: the tool result stands", async () => {
  const { hook, caught } = hooksOf()
  const e = handbackEvent("agent-hb-after")
  const ok = fakeApi({ agents: ["agent-hb-after"] })
  expect(await failureOf(hook("tool.call")(ok.api, e, nextOf(undefined, undefined, true)))).toBe("beneath failed (test)")
  expect(denyOf(await caught("tool.call")(ok.api, e, nextOf(failed("beneath failed (test)"), true)))).toBe(null)
})

// Through the engine: nothing answers classic.Stop beneath the mod, so the hook's next rejects after it decided the
// no-harness-review block (the payload has no transcript path). Without the .catch the hook is skipped and no block comes.
test("engine: a Stop hook that fails after deciding still blocks, through its .catch", async ($: Engine, on) => {
  on("fs.exists", () => ({ value: true }))
  on("fs.write", () => ({ value: undefined }))
  on("ui.log", () => ({ value: undefined }))
  on("ui.status", () => ({ value: undefined }))
  const payload = { session_id: SESSION, cwd: CWD, prompt_id: "p-engine", stop_hook_active: false, last_assistant_message: "done" } as unknown as Parameters<Engine["classic"]["Stop"]>[0]
  let first: unknown = null
  try { first = await $.classic.Stop(payload) } catch (err) { first = { rejected: String(err) } }
  const block = blockOf(first) ?? ""
  expect(block.startsWith(KEY_1)).toBe(true)
  expect(block).toContain("the Stop hook of this mod failed (throw")
  // The same turn again: no second block (the dispatch may reject, as nothing answers beneath).
  let second: unknown = null
  try { second = await $.classic.Stop(payload) } catch (err) { second = { rejected: String(err) } }
  expect(blockOf(second)).toBe(null)
})

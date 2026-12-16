// TRDD-KZCSO0R2 defect (a): reviewDepth is global, so the model requests a REAL subagent made while a review of this mod was
// calling the model were dropped from that subagent's "turn under review". The turn.step hook now keeps such a step when
// $.agent.list() names the subagent's loop (guard (b)'s test), and still drops a step of a loop the list does not name (a
// $.model.fork of the review itself, probe-061). Stubs: tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { AgentInfo, SessionMessage } from "claude-code"
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, rig } from "./rig"

const WORKER = { id: "agent-7", description: "a worker", type: "worker", status: "running", kind: "local_agent" } as unknown as AgentInfo
// Distinct counts per loop, so a step recorded under the wrong agent cannot pass for the right one.
const LISTED = { model: "claude-sonnet-5-5", input_tokens: 300, output_tokens: 40, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 }
const UNLISTED = { model: "claude-sonnet-5-5", input_tokens: 7, output_tokens: 3, cache_read_input_tokens: 11, cache_creation_input_tokens: 0 }
const FIRST: SessionMessage = { role: "user", text: "edit src/b.ts", toolUses: [] }
const DONE: SessionMessage = { role: "assistant", text: "done", toolUses: [] }

test("a listed subagent's step made while a main review calls the model counts in its turn under review; an unlisted loop's step does not", async ($, on) => {
  // The rig's turn.step answers with no usage and its ui.log keeps no debug row: both are replaced here.
  const stubOn = ((...args: unknown[]) => {
    if (args[0] !== "turn.step" && args[0] !== "ui.log") Reflect.apply(on, undefined, args)
  }) as typeof on
  const seen = rig(stubOn, PASS_REPORT)
  const debug: string[] = []
  on("ui.log", ($, e) => {
    if (e.to === "debug") debug.push(e.text)
    else seen.rows.push(e.text)
    return { value: undefined }
  })
  on("turn.step", async function* ($, e) {
    return { turnId: e.turnId, index: e.index, answer: "", toolUses: [], stopReason: "end_turn" as const, usage: e.agentId === WORKER.id ? LISTED : UNLISTED }
  })
  let listCalls = 0
  on("agent.list", () => {
    listCalls++
    return { value: [WORKER] }
  })
  const step = async (agentId: string) => {
    const stream = $.turn.step({ turnId: `turn-${agentId}`, index: 0, model: "claude-sonnet-5-5", messageCount: 1, agentId })
    for (let s = await stream.next(); s.done !== true; s = await stream.next()) { /* read to the end, as the kit wants */ }
  }
  // A main Stop with work: its measure fork answers at once and its review fork 60 s later on the mock clock, so a review
  // call is open (reviewDepth > 0) while the two steps below arrive.
  seen.stopHasWork = true
  seen.forkDelays.push(0, 60000)
  const stopping = $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: "done" })
  await seen.clock.settle()
  expect(seen.forkPrompts.length).toBe(2)
  const listBefore = listCalls
  await step(WORKER.id)
  await step("fork-x")
  // Both steps took the review-open branch: one list read each (the old gate dropped them before any read).
  expect(listCalls - listBefore).toBe(2)
  await seen.clock.advance(60000)
  await stopping
  // Each subagent's own Stop, once no review call is open: its review prints one usage line, with its turn under review.
  seen.stopHasWork = false
  seen.agentRows = [FIRST, DONE]
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const usageOf = async (agentId: string): Promise<string> => {
    const before = debug.length
    await $.classic.SubagentStop({ ...ENVELOPE, stop_hook_active: false, agent_id: agentId, agent_type: "worker", agent_transcript_path: `${CWD}/${agentId}.jsonl`, last_assistant_message: "done" })
    const lines = debug.slice(before).filter((l) => l.startsWith("[review-mod usage]"))
    expect(lines.length).toBe(1)
    return lines[0] ?? ""
  }
  expect(await usageOf(WORKER.id)).toMatch(/turn under review \([^)]*\): in 300 · cache-read 5,000 · cache-write 0 · out 40\b/)
  // The step of the loop $.agent.list() does not name (a review's own fork) was not recorded: no turn under review at all.
  const unlisted = await usageOf("fork-x")
  expect(unlisted).toContain("[review-mod usage]")
  expect(unlisted).not.toContain("turn under review")
})

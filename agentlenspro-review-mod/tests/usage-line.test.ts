// Tests of TRDD-G5ZEU0NL (0.9.0, owner 2026-12-15: "make the reviews and measurements report their token usage! ... write it
// somewhere in the context so it will be recorded in the jsonl transcript for duckdb to parse!"). Every review or measurement
// text the mod hands to the model ends with its [REVIEW-MOD-USAGE] lines, and their sums are the numbers of the usage box.
// Each path is asserted positively, because an unstubbed $ call skips the hook without failing a test. Stubs: tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import type { AgentInfo, SessionMessage } from "claude-code"
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, interruptAndReview, rig, submit } from "./rig"

const TAG = "[REVIEW-MOD-USAGE] "
// The fixed keys of a line, in order (README, "Usage lines in the context"); no_reply and unpriced follow only when they apply.
const KEYS = ["kind", "target", "model", "input", "output", "cache_read", "cache_create", "cache_ttl", "usd", "calls", "status", "id", "ts"]
type Usage = Record<string, string>
// The usage lines at the END of a text, parsed: a blank line before them, only usage lines after the first one, the keys in
// the fixed order, and no space inside a value (each pair is one space-free token).
function endLines(text: string): Usage[] {
  const lines = text.split("\n")
  const first = lines.findIndex((l) => l.startsWith(TAG))
  expect(first).toBeGreaterThan(0)
  expect(lines[first - 1]).toBe("")
  const tail = lines.slice(first)
  expect(tail.every((l) => l.startsWith(TAG))).toBe(true)
  return tail.map((l) => {
    const pairs = l.slice(TAG.length).split(" ").map((p): [string, string] => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)])
    expect(pairs.slice(0, KEYS.length).map(([k]) => k)).toEqual(KEYS)
    return Object.fromEntries(pairs)
  })
}
const pick = (r: Usage | undefined, keys: string[]) => keys.map((k) => r?.[k])
const total = (rows: Usage[], key: string) => rows.reduce((n, r) => n + Number(r[key]), 0)
const fmt = (n: number) => n.toLocaleString("en-US")
// The box carries the sums of the lines: its REVIEW TURN heading (with the billed call count when above 1), every token
// count and the cost at 4 decimals, read from the display text with its colours stripped (register.js usageTable).
function expectBoxMatches(display: string, rows: Usage[]): void {
  const plain = display.replace(/\u001b\[[0-9;]*m/g, "")
  const at = plain.indexOf("REVIEW TURN")
  expect(at).toBeGreaterThan(-1)
  const box = plain.slice(at)
  const calls = total(rows, "calls")
  expect(box.startsWith(`REVIEW TURN${calls > 1 ? ` · ${calls} calls` : ""}:`)).toBe(true)
  expect(box).toMatch(new RegExp(`in\\s+${fmt(total(rows, "input"))}\\D+out\\s+${fmt(total(rows, "output"))}\\D+cache read\\s+${fmt(total(rows, "cache_read"))}\\D+cache create\\s+${fmt(total(rows, "cache_create"))}\\b`))
  expect(box).toContain(`$${total(rows, "usd").toFixed(4)}`)
}
const stopBlock = async ($: Engine) => ((await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false })) as { block?: string } | undefined)?.block ?? ""
const lastDisplay = (displays: string[]) => displays[displays.length - 1] ?? ""
const FIRST: SessionMessage = { role: "user", text: "edit src/b.ts", toolUses: [] }
const DONE: SessionMessage = { role: "assistant", text: "done", toolUses: [] }
// One USAGE call of rig.ts on claude-opus-5 (5 / 0.5 / 25 USD per MTok): in 100, out 100, cache read 2,000 = $0.004.
const OPUS_CALL = ["main", "claude-opus-5", "100", "100", "2000", "0", "none", "0.004000", "1", "ok"]
const FIELDS = ["target", "model", "input", "output", "cache_read", "cache_create", "cache_ttl", "usd", "calls", "status"]

test("a main Stop BLOCK ends with one measure and one review line, and their sums are the REVIEW TURN row of the box", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.stopHasWork = true
  const block = await stopBlock($)
  expect(block).toContain("The review of this turn found BLOCKERS")
  const rows = endLines(block)
  expect(rows.map((r) => r.kind)).toEqual(["measure", "review"])
  for (const r of rows) expect(pick(r, FIELDS)).toEqual(OPUS_CALL)
  expect(rows[0]?.id).toBe(rows[1]?.id)
  expectBoxMatches(lastDisplay(seen.displays), rows)
})

test("a main Stop PASS reaches the next prompt with its usage lines at the end", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  expect(await stopBlock($)).toBe("")
  const display = lastDisplay(seen.displays)
  const context = await submit($, seen)
  expect(context.length).toBe(1)
  const rows = endLines(context[0] ?? "")
  expect(rows.map((r) => r.kind)).toEqual(["measure", "review"])
  for (const r of rows) expect(pick(r, FIELDS)).toEqual(OPUS_CALL)
  expectBoxMatches(display, rows)
})

test("a main review that fails ends its no-harness-review block with what it consumed, status failed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  seen.reviewAnswers = [null, null]
  const block = await stopBlock($)
  // The veto key of the block stays its very first characters (selfReviewBlock): the lines only follow it.
  expect(block.startsWith("[agentlenspro-review-mod] The review could not run (")).toBe(true)
  const rows = endLines(block)
  expect(rows.map((r) => `${r.kind}:${r.status}`)).toEqual(["measure:failed", "review:failed"])
  expect(pick(rows[0], ["input", "output", "cache_read", "calls", "usd"])).toEqual(["100", "100", "2000", "1", "0.004000"])
  expect(pick(rows[1], ["input", "output", "cache_read", "calls", "usd", "no_reply"])).toEqual(["0", "0", "0", "0", "0.000000", "2"])
  expectBoxMatches(lastDisplay(seen.displays), rows)
})

test("an interrupted-turn review stores its report with its usage lines, whose sums are the numbers of its row", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await interruptAndReview($, seen)
  const row = seen.rows.find((r) => r.startsWith("review-mod: review of the interrupted turn finished: PASS")) ?? ""
  const m = /cost \$([\d.]+) · in ([\d,]+) · out ([\d,]+) · cache r ([\d,]+) \/ w ([\d,]+)/.exec(row)
  expect(m).not.toBe(null)
  const rows = endLines((await submit($, seen))[0] ?? "")
  expect(rows.map((r) => `${r.kind}:${r.status}:${r.target}`)).toEqual(["measure:ok:main", "review:ok:main"])
  const n = (s: string | undefined) => Number(String(s).replace(/,/g, ""))
  expect([total(rows, "usd").toFixed(4), total(rows, "input"), total(rows, "output"), total(rows, "cache_read"), total(rows, "cache_create")]).toEqual([m?.[1], n(m?.[2]), n(m?.[3]), n(m?.[4]), n(m?.[5])])
})

test("a subagent block and its parent copy end with the same usage line, whose numbers are the box of the subagent display", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = [FIRST, DONE]
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const r = await $.classic.SubagentStop({ ...ENVELOPE, stop_hook_active: false, agent_id: "agent-7", agent_type: "worker", agent_transcript_path: `${CWD}/agent-7.jsonl`, last_assistant_message: "done" })
  const block = (r as { block?: string } | undefined)?.block ?? ""
  expect(block).toContain("BLOCKERS among them")
  const rows = endLines(block)
  // claude-sonnet-5-5 (2 / 0.1 / 10 USD per MTok): in 100, cache read 2,000, out 100 = $0.0014.
  expect(rows.map((x) => [x.kind, ...pick(x, FIELDS)])).toEqual([["review", "subagent:worker:agent-7", "claude-sonnet-5-5", "100", "100", "2000", "0", "none", "0.001400", "1", "ok"]])
  const parentRows = endLines((await submit($, seen))[0] ?? "")
  expect(parentRows).toEqual(rows)
  // Two copies of one line (the agent block and the parent copy) parse to ONE id and one ts: a DuckDB sum counts it once.
  expect(new Set([...rows, ...parentRows].map((x) => x.id)).size).toBe(1)
  expect(new Set([...rows, ...parentRows].map((x) => x.ts)).size).toBe(1)
  expect(rows[0]?.ts ?? "").toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  const display = seen.writes.filter((w) => w.path.endsWith("__agent-7.txt") && w.text.includes("REVIEW TURN")).pop()?.text ?? ""
  expectBoxMatches(display, rows)
})

test("a refused SubagentHandback ends its deny text with the usage line of its review", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const worker = { id: "agent-9", description: "a worker", type: "worker", status: "running", kind: "local_agent" } as unknown as AgentInfo
  on("agent.list", () => ({ value: [worker] }))
  on("tool.call", () => ({ result: "handed back" }))
  seen.agentRows = [FIRST]
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const r = await $.tool.call({ tool: "SubagentHandback", message: "report 1", agentId: "agent-9" } as unknown as Parameters<Engine["tool"]["call"]>[0])
  const deny = (r as { deny?: string } | undefined)?.deny ?? ""
  expect(deny).toContain("then call SubagentHandback again")
  const rows = endLines(deny)
  expect(rows.map((x) => [x.kind, ...pick(x, ["target", "model", "usd", "calls", "status"])])).toEqual([["review", "subagent:worker:agent-9", "claude-sonnet-5-5", "0.001400", "1", "ok"]])
})

test("a stored BLOCK of an interrupted turn that a later Stop block sends again carries no usage line: its first delivery had them", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  await interruptAndReview($, seen)
  const block = await stopBlock($)
  expect(block).toContain("The review of your INTERRUPTED earlier turn found BLOCKERS")
  expect(block).toContain("VERDICT: BLOCK")
  expect(block).not.toContain("[REVIEW-MOD-USAGE]")
})

test("a PASS of a proposal is handed back at once and ends with the usage lines", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  seen.stopProposal = true
  const block = await stopBlock($)
  expect(block).toContain("carry it out now")
  const rows = endLines(block)
  expect(rows.map((r) => `${r.kind}:${r.status}`)).toEqual(["measure:ok", "review:ok"])
  expectBoxMatches(lastDisplay(seen.displays), rows)
})

test("an interrupted-turn review that fails tells the model NOT REVIEWED and ends the note with what it consumed", async ($, on) => {
  const seen = rig(on, null)
  await interruptAndReview($, seen)
  const context = (await submit($, seen))[0] ?? ""
  expect(context).toContain("NOT REVIEWED")
  const rows = endLines(context)
  expect(rows.map((r) => `${r.kind}:${r.status}`)).toEqual(["measure:failed", "review:failed"])
  expect(pick(rows[1], ["calls", "no_reply"])).toEqual(["0", "2"])
})

test("a subagent review that fails tells the parent it was NOT reviewed and ends the note with what it consumed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = [FIRST, DONE]
  const r = await $.classic.SubagentStop({ ...ENVELOPE, stop_hook_active: false, agent_id: "agent-5", agent_type: "worker", agent_transcript_path: `${CWD}/agent-5.jsonl`, last_assistant_message: "done" })
  expect((r as { block?: string } | undefined)?.block ?? null).toBe(null)
  const context = (await submit($, seen))[0] ?? ""
  expect(context).toContain("was NOT reviewed by the harness")
  const rows = endLines(context)
  expect(rows.map((x) => [x.kind, x.target, x.status, x.calls, x.no_reply])).toEqual([["review", "subagent:worker:agent-5", "failed", "0", "1"]])
})

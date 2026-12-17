// TRDD-RGF48XSW (card section «Stand-down contract (increment 3b)»): runReviewGate and runReviewSupervisor stand down (exit 0, nothing on stdout, nothing
// written) when the transcript records the review mod prompt.submit attachment after the prompt entry of the turn they judge, and run exactly as before for
// anything else. Real files in a temp dir, the real runners with a replaced stdin; HOME and the data dir point at empty temp dirs so the owner real settings
// cannot decide anything. All transcript text is synthetic.
import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { Readable } from "stream"
import { runReviewGate } from "../cli/reviewGate"
import { runReviewSupervisor } from "../cli/reviewSupervisor"
import { REVIEW_MOD_PREFIX } from "../cli/reviewModLive"

const P1 = "aaaaaaaa-1111-4111-8111-000000000001"
const P2 = "bbbbbbbb-2222-4222-8222-000000000002"

/** A real turn start (the gate reads the current turn from it) carrying the promptId of its turn. */
const turnStart = (promptId: string): string => JSON.stringify({
  type: "user", isSidechain: false, promptId, message: { role: "user", content: "make the change" },
  turnOrigin: "human", turnPosition: { promptIndex: 1, turnIndex: 1 }, userType: "external",
})
const editTurn = (promptId: string): string => JSON.stringify({ type: "assistant", isSidechain: false, promptId, message: { content: [{ type: "tool_use", name: "Edit", input: {} }] } })
const attachment = (over: Record<string, unknown> = {}): string => JSON.stringify({
  type: "attachment",
  attachment: { type: "hook_additional_context", hookName: "prompt.submit", hookEvent: "UserPromptSubmit", content: [`${REVIEW_MOD_PREFIX} review engine live; no report for the previous turn.`], ...over },
})

interface Fx { root: string; project: string; home: string; dataDir: string; transcript: string; write: (lines: string[]) => void; cleanup: () => void }

function makeFx(): Fx {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "al-standdown-"))
  const project = path.join(root, "project")
  const home = path.join(root, "home")
  const dataDir = path.join(root, "data")
  for (const d of [project, home, dataDir]) fs.mkdirSync(d, { recursive: true })
  const transcript = path.join(root, "transcript.jsonl")
  return { root, project, home, dataDir, transcript, write: lines => fs.writeFileSync(transcript, lines.join("\n") + "\n"), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

const treeOf = (dir: string): string[] => fs.readdirSync(dir, { recursive: true }).map(String).sort()

/** Runs `runner` with `payload` on a replaced stdin; restores everything. */
async function hook(f: Fx, payload: unknown, runner: () => Promise<number>): Promise<{ code: number; stdout: string }> {
  const keys = ["HOME", "AGENTLENS_DATA_DIR", "AGENTLENS_DISABLED"] as const
  const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]))
  const realStdin = Object.getOwnPropertyDescriptor(process, "stdin")
  const realStdout = process.stdout.write
  const realStderr = process.stderr.write
  const stdout: string[] = []
  try {
    process.env.HOME = f.home
    process.env.AGENTLENS_DATA_DIR = f.dataDir
    delete process.env.AGENTLENS_DISABLED
    Object.defineProperty(process, "stdin", { configurable: true, value: Readable.from([Buffer.from(JSON.stringify(payload))]) })
    process.stdout.write = ((chunk: unknown): boolean => { stdout.push(String(chunk)); return true }) as typeof process.stdout.write
    process.stderr.write = ((): boolean => true) as typeof process.stderr.write
    const code = await runner()
    return { code, stdout: stdout.join("") }
  } finally {
    process.stdout.write = realStdout
    process.stderr.write = realStderr
    if (realStdin !== undefined) Object.defineProperty(process, "stdin", realStdin)
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  }
}

suite("review-gate stands down at run time when the transcript shows the review mod ran in the judged turn", () => {
  let f: Fx
  setup(() => { f = makeFx() })
  teardown(() => { f.cleanup() })

  const stop = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ hook_event_name: "Stop", prompt_id: P1, transcript_path: f.transcript, cwd: f.project, ...over })
  const gate = (): Promise<number> => runReviewGate([])
  const blocks = (r: { stdout: string }): boolean => r.stdout.includes("\"decision\":\"block\"")

  test("control: no attachment in the transcript: the Stop of an unreviewed edit BLOCKS", async () => {
    f.write([turnStart(P1), editTurn(P1)])
    const r = await hook(f, stop(), gate)
    assert.strictEqual(r.code, 0)
    assert.ok(blocks(r), r.stdout)
  })

  test("the mod attachment after the turn prompt: Stop exits 0, prints nothing and writes nothing", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1)])
    const before = [treeOf(f.home), treeOf(f.dataDir), treeOf(f.project)]
    assert.deepStrictEqual(await hook(f, stop(), gate), { code: 0, stdout: "" })
    assert.deepStrictEqual([treeOf(f.home), treeOf(f.dataDir), treeOf(f.project)], before, "no gate state may be written while the mod runs the review")
  })

  // gh#54/gh#48: the stand-down read only a 4 MiB tail, so in a turn longer than that the attachment after the turn prompt fell out of the
  // window and the gate demanded a fork while the mod reviewed the turn (replayed on local transcripts: 12 of 22,563 mod turns).
  test("gh#54: a turn longer than the 4 MiB tail: the attachment after its prompt still stands the gate down", async () => {
    const filler = JSON.stringify({ type: "assistant", isSidechain: false, promptId: P1, message: { content: [{ type: "text", text: "x".repeat(64 * 1024) }] } })
    const long = Array.from({ length: 80 }, () => filler)
    f.write([turnStart(P1), editTurn(P1), ...long, editTurn(P1)])
    assert.ok(blocks(await hook(f, stop(), gate)), "control: no attachment, the long turn blocks")
    f.write([turnStart(P1), attachment(), editTurn(P1), ...long, editTurn(P1)])
    assert.deepStrictEqual(await hook(f, stop(), gate), { code: 0, stdout: "" })
  })

  // Review of the gh#54 fix: a long turn that also holds a compaction summary (isCompactSummary, with a turnPosition) after the attachment.
  // The summary is not a turn start, so the turn read must run past it back to the prompt and still find the attachment.
  test("gh#54: a long turn with a compaction summary after the attachment still stands the gate down", async () => {
    const filler = JSON.stringify({ type: "assistant", isSidechain: false, promptId: P1, message: { content: [{ type: "text", text: "x".repeat(64 * 1024) }] } })
    const summary = JSON.stringify({ type: "user", isSidechain: false, isCompactSummary: true, promptId: P1, message: { role: "user", content: "summary" }, turnOrigin: "human", turnPosition: { promptIndex: 1, turnIndex: 2 } })
    const long = Array.from({ length: 80 }, () => filler)
    f.write([turnStart(P1), editTurn(P1), ...long, summary, ...long, editTurn(P1)])
    assert.ok(blocks(await hook(f, stop(), gate)), "control: no attachment, the long compacted turn blocks")
    f.write([turnStart(P1), attachment(), editTurn(P1), ...long, summary, ...long, editTurn(P1)])
    assert.deepStrictEqual(await hook(f, stop(), gate), { code: 0, stdout: "" })
  })

  test("SubagentStop reads the MAIN transcript_path: the attachment there stands it down, one in the agent transcript does not", async () => {
    const agent = path.join(f.root, "agent.jsonl")
    fs.writeFileSync(agent, [editTurn(P1)].join("\n") + "\n")
    const subagent = (): Record<string, unknown> => ({ hook_event_name: "SubagentStop", prompt_id: P1, agent_type: "general-purpose", transcript_path: f.transcript, agent_transcript_path: agent, cwd: f.project })
    f.write([turnStart(P1)])
    assert.ok(blocks(await hook(f, subagent(), gate)), "control: no attachment in the main transcript")
    fs.writeFileSync(agent, [editTurn(P1), attachment()].join("\n") + "\n")
    assert.ok(blocks(await hook(f, subagent(), gate)), "an attachment in the agent transcript counts for nothing")
    f.write([turnStart(P1), attachment()])
    assert.deepStrictEqual(await hook(f, subagent(), gate), { code: 0, stdout: "" })
  })

  test("an attachment of ANOTHER turn, a command hook attachment, or the JSON inside a tool_result: the gate runs and blocks", async () => {
    const asToolResult = JSON.stringify({ type: "user", isSidechain: false, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: attachment() }] } })
    const cases: Array<[string, string[]]> = [
      ["attachment of the previous turn", [turnStart(P2), attachment(), turnStart(P1), editTurn(P1)]],
      ["command hook attachment", [turnStart(P1), attachment({ hookName: "UserPromptSubmit" }), editTurn(P1)]],
      ["inside a tool_result", [turnStart(P1), editTurn(P1), asToolResult]],
      ["before the prompt entry", [attachment(), turnStart(P1), editTurn(P1)]],
    ]
    for (const [label, lines] of cases) {
      f.write(lines)
      assert.ok(blocks(await hook(f, stop(), gate)), label)
    }
  })

  test("no prompt_id in the hook stdin: the gate runs and blocks, whatever the transcript holds", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1)])
    const payload = stop()
    delete payload.prompt_id
    assert.ok(blocks(await hook(f, payload, gate)))
  })

  test("the --json-verdict mode of the mod own scanner call never stands down", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1)])
    const r = await hook(f, stop(), () => runReviewGate(["--json-verdict"]))
    assert.strictEqual(r.code, 0)
    assert.strictEqual((JSON.parse(r.stdout.split("\n").find(l => l.startsWith("{")) ?? "{}") as { demands?: boolean }).demands, true)
  })
})

suite("review-supervisor stands down at run time when the transcript shows the review mod ran in the judged turn", () => {
  let f: Fx
  setup(() => { f = makeFx() })
  teardown(() => { f.cleanup() })

  // An EMPTY HOME with no gate registered: these tests RELY on that, the supervisor then always warns ("gate not registered" alarm), so any stdout is its own
  // and an empty stdout can only be the stand-down. They match /review supervisor/i on purpose: the exact warning depends on the settings cascade.
  const event = (name: string, promptId: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ hook_event_name: name, prompt_id: promptId, transcript_path: f.transcript, cwd: f.project, ...over })
  const supervisor = (): Promise<number> => runReviewSupervisor()
  const warns = (r: { stdout: string }): boolean => /review supervisor/i.test((JSON.parse(r.stdout || "{}") as { systemMessage?: string }).systemMessage ?? "")

  test("control: no attachment: it warns", async () => {
    f.write([turnStart(P1), editTurn(P1)])
    const r = await hook(f, event("Stop", P1), supervisor)
    assert.strictEqual(r.code, 0)
    assert.ok(warns(r), r.stdout)
  })

  test("Stop: the attachment after the prompt of the stdin prompt_id: exit 0 and nothing on stdout", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1)])
    assert.deepStrictEqual(await hook(f, event("Stop", P1), supervisor), { code: 0, stdout: "" })
  })

  test("UserPromptSubmit judges the turn that just ended: its attachment stands it down, the new prompt own attachment does not", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1), turnStart(P2)])
    assert.deepStrictEqual(await hook(f, event("UserPromptSubmit", P2), supervisor), { code: 0, stdout: "" })
    f.write([turnStart(P1), editTurn(P1), turnStart(P2), attachment()])
    assert.ok(warns(await hook(f, event("UserPromptSubmit", P2), supervisor)), "the previous turn had no attachment: judging it, the new turn one is not its own")
  })

  test("a different prompt_id, no prompt_id, or no attachment: it runs and warns", async () => {
    f.write([turnStart(P1), attachment(), editTurn(P1)])
    assert.ok(warns(await hook(f, event("Stop", P2), supervisor)), "anchor absent")
    const noId = event("Stop", P1)
    delete noId.prompt_id
    assert.ok(warns(await hook(f, noId, supervisor)), "no prompt_id")
    f.write([turnStart(P1), attachment({ hookName: "UserPromptSubmit" }), editTurn(P1)])
    assert.ok(warns(await hook(f, event("Stop", P1), supervisor)), "a command hook attachment")
    const upsNoId = event("UserPromptSubmit", P2)
    delete upsNoId.prompt_id
    f.write([turnStart(P1), attachment(), editTurn(P1), turnStart(P2)])
    assert.ok(warns(await hook(f, upsNoId, supervisor)), "UserPromptSubmit with no prompt_id")
  })

  // A compaction inside a turn writes a summary entry that reads as a new turn start with the SAME promptId; the mod attachment stays before it.
  const compactSummary = (promptId: string): string => JSON.stringify({
    type: "user", isSidechain: false, isCompactSummary: true, promptId, message: { role: "user", content: "summary of the work so far" },
    turnOrigin: "human", turnPosition: { promptIndex: 1, turnIndex: 2 },
  })

  test("after a compaction inside the turn: the attachment before the summary stands it down, on Stop and on UserPromptSubmit", async () => {
    const turn = [turnStart(P1), attachment(), editTurn(P1), compactSummary(P1), editTurn(P1)]
    f.write(turn)
    assert.deepStrictEqual(await hook(f, event("Stop", P1), supervisor), { code: 0, stdout: "" })
    f.write([...turn, turnStart(P2)])
    assert.deepStrictEqual(await hook(f, event("UserPromptSubmit", P2), supervisor), { code: 0, stdout: "" })
  })

  test("after a compaction inside a turn the mod did not run in: it warns", async () => {
    const turn = [turnStart(P1), editTurn(P1), compactSummary(P1), editTurn(P1)]
    f.write(turn)
    assert.ok(warns(await hook(f, event("Stop", P1), supervisor)), "no attachment anywhere")
    f.write([turnStart(P2), attachment(), editTurn(P2), ...turn])
    assert.ok(warns(await hook(f, event("Stop", P1), supervisor)), "only an earlier turn has the attachment")
  })
})

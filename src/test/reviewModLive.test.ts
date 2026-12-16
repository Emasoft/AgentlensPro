// TRDD-RGF48XSW, card section «Stand-down contract (increment 3b)», Reader bullet; the veto suite: TRDD-BFF6P9Z3. The hooks stand down only on a prompt.submit attachment of the mod, as a
// transcript entry that FOLLOWS the anchor entry of the judged turn. Real transcript files in a temp dir read through the gate own bounded tail reader; all text
// is synthetic (no real paths, names or session content).
import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { readTranscriptTail } from "../cli/reviewGate"
import { REVIEW_MOD_PREFIX, REVIEW_MOD_VETO_KEY_1, REVIEW_MOD_VETO_KEY_2, reviewModLive } from "../cli/reviewModLive"

const P1 = "11111111-aaaa-4aaa-8aaa-000000000001"
const P2 = "22222222-bbbb-4bbb-8bbb-000000000002"

const prompt = (promptId: string): string => JSON.stringify({ type: "user", promptId, message: { role: "user", content: "synthetic prompt" }, uuid: "u-" + promptId })
const reply = (promptId: string): string => JSON.stringify({ type: "assistant", promptId, message: { role: "assistant", content: [{ type: "text", text: "synthetic answer" }] } })
const noId = (text: string): string => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text }] } })
/** The mod prompt.submit output as Claude Code records it (contract, measured fact 1): no promptId on an attachment. */
const modAttachmentObject = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: "attachment",
  attachment: {
    type: "hook_additional_context", hookName: "prompt.submit", hookEvent: "UserPromptSubmit",
    content: [`${REVIEW_MOD_PREFIX} review engine live; no report for the previous turn.`, "second synthetic string"], toolUseID: "t-1",
    ...over,
  },
  uuid: "a-1",
})
const attachment = (attOver: Record<string, unknown> = {}): string => JSON.stringify(modAttachmentObject(attOver))

let dir: string
let transcript: string
/** Registers the fixture of the suite it is called in (never at file level: a root hook would run for every test file of a suite run). */
function useFixture(): void {
  setup(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "al-modlive-")); transcript = path.join(dir, "main.jsonl") })
  teardown(() => { fs.rmSync(dir, { recursive: true, force: true }) })
}

const write = (lines: string[]): void => { fs.writeFileSync(transcript, lines.join("\n") + "\n") }
const stop = (promptId: unknown = P1, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ hook_event_name: "Stop", prompt_id: promptId, transcript_path: transcript, ...extra })
const live = (input: unknown): boolean => reviewModLive(input, readTranscriptTail)

suite("reviewModLive — the mod attachment recorded after the prompt of the judged turn", () => {
  useFixture()
  test("a mod attachment after the turn prompt entry: Stop stands down", () => {
    write([prompt(P1), attachment(), reply(P1)])
    assert.strictEqual(live(stop()), true)
  })

  test("the content may also be the string itself", () => {
    write([prompt(P1), attachment({ content: `${REVIEW_MOD_PREFIX} one line` })])
    assert.strictEqual(live(stop()), true)
  })

  test("the prefix on ANY string element counts (another mod may add context to the same attachment ahead of ours); a non-string element is skipped", () => {
    write([prompt(P1), attachment({ content: ["[other-mod] some context", 7, null, `${REVIEW_MOD_PREFIX} one line`] })])
    assert.strictEqual(live(stop()), true)
    write([prompt(P1), attachment({ content: ["[other-mod] some context", `see ${REVIEW_MOD_PREFIX} in the middle`] })])
    assert.strictEqual(live(stop()), false, "the prefix must START a string")
  })
  test("SubagentStop reads the MAIN transcript_path, never agent_transcript_path", () => {
    const agent = path.join(dir, "agent.jsonl")
    fs.writeFileSync(agent, [prompt(P1), reply(P1)].join("\n") + "\n")
    write([prompt(P1), attachment(), reply(P1)])
    assert.strictEqual(live({ hook_event_name: "SubagentStop", prompt_id: P1, transcript_path: transcript, agent_transcript_path: agent }), true)
    write([prompt(P1), reply(P1)])
    fs.writeFileSync(agent, [prompt(P1), attachment()].join("\n") + "\n")
    assert.strictEqual(live({ hook_event_name: "SubagentStop", prompt_id: P1, transcript_path: transcript, agent_transcript_path: agent }), false, "an attachment in the agent transcript counts for nothing")
  })

  test("NEGATIVE: the exact attachment JSON inside a tool_result content is not an attachment", () => {
    const text = attachment()
    write([prompt(P1), JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: text }] } }), reply(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("NEGATIVE: the exact attachment JSON inside assistant text is not an attachment", () => {
    write([prompt(P1), noId(attachment()), reply(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("NEGATIVE: a command hook attachment (hookName UserPromptSubmit) carrying the prefix", () => {
    write([prompt(P1), attachment({ hookName: "UserPromptSubmit" }), reply(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("NEGATIVE: any other field off (attachment type, hookEvent, prefix, first element, top-level type)", () => {
    for (const over of [{ type: "hook_success" }, { hookEvent: "Stop" }, { content: ["[other-mod] x"] }, { content: [`x ${REVIEW_MOD_PREFIX}`] }, { content: [] }, { content: [42] }, { content: undefined }]) {
      write([prompt(P1), attachment(over)])
      assert.strictEqual(live(stop()), false, JSON.stringify(over))
    }
    write([prompt(P1), JSON.stringify({ ...modAttachmentObject(), type: "user" })])
    assert.strictEqual(live(stop()), false, "top-level type")
  })

  test("NEGATIVE: the attachment comes BEFORE the anchor", () => {
    write([attachment(), prompt(P1), reply(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("NEGATIVE: the anchor is absent (the prompt_id is in no entry)", () => {
    write([prompt(P1), attachment(), reply(P1)])
    assert.strictEqual(live(stop(P2)), false)
  })

  test("NEGATIVE: a different promptId: the attachment of the previous turn is not the judged turn", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2), reply(P2)])
    assert.strictEqual(live(stop(P2)), false)
    assert.strictEqual(live(stop(P1)), true, "control: the turn that has it")
  })

  test("NEGATIVE: no prompt_id (missing, empty, not a string) or no transcript_path", () => {
    write([prompt(P1), attachment()])
    // not stop(id): an undefined argument would take the default of stop()
    for (const id of [undefined, "", null, 7, { a: 1 }]) assert.strictEqual(live({ ...stop(), prompt_id: id }), false, `prompt_id ${String(JSON.stringify(id))}`)
    assert.strictEqual(live({ hook_event_name: "Stop", prompt_id: P1 }), false)
    assert.strictEqual(live({ hook_event_name: "Stop", prompt_id: P1, transcript_path: path.join(dir, "missing.jsonl") }), false, "unreadable transcript")
    for (const input of [null, undefined, "x", 3, []]) assert.strictEqual(live(input), false)
  })

  test("a malformed line beside a valid one: the valid attachment still counts, a torn attachment does not", () => {
    write([prompt(P1), "{ not json", attachment(), "[1,2", "null", "42"])
    assert.strictEqual(live(stop()), true)
    write([prompt(P1), attachment().slice(0, 60), reply(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("the anchor is the FIRST entry of the window with the promptId: an attachment between two entries of the same turn counts", () => {
    write([prompt(P1), reply(P1), attachment(), reply(P1)])
    assert.strictEqual(live(stop()), true)
  })

  test("an entry of ANOTHER turn ends the judged turn: an attachment after it belongs to that other turn", () => {
    write([prompt(P1), reply(P1), prompt(P2), attachment()])
    assert.strictEqual(live(stop(P1)), false)
    assert.strictEqual(live(stop(P2)), true)
  })

  test("a turn whose prompt lies beyond the tail window is not judged (the gate runs: a double review at worst)", () => {
    write([prompt(P1), attachment(), noId("x".repeat(5000)), reply(P2)])
    const small = (p: string): string[] | null => readTranscriptTail(p, 2000)
    assert.strictEqual(reviewModLive(stop(P1), small), false)
    assert.strictEqual(reviewModLive(stop(P1), readTranscriptTail), true)
  })

  test("a tail reader that throws or returns null never throws out of the predicate", () => {
    write([prompt(P1), attachment()])
    assert.strictEqual(reviewModLive(stop(), () => null), false)
    assert.strictEqual(reviewModLive(stop(), () => { throw new Error("boom") }), false)
  })
})

suite("reviewModLive — the supervisor on UserPromptSubmit judges the turn that just ended", () => {
  useFixture()
  const submit = (promptId: unknown): Record<string, unknown> => ({ hook_event_name: "UserPromptSubmit", prompt_id: promptId, transcript_path: transcript })

  test("the previous turn had the attachment, the new prompt entry is already written: stands down", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2)])
    assert.strictEqual(live(submit(P2)), true)
  })

  test("the new prompt is not yet in the transcript: the latest turn is the one judged", () => {
    write([prompt(P1), attachment(), reply(P1)])
    assert.strictEqual(live(submit(P2)), true)
  })

  test("NEGATIVE: the previous turn had none and only the NEW prompt has one: the new turn is not the one judged", () => {
    write([prompt(P1), reply(P1), prompt(P2), attachment()])
    assert.strictEqual(live(submit(P2)), false)
  })

  test("NEGATIVE: no earlier turn at all (a first prompt) or no prompt_id", () => {
    write([prompt(P2)])
    assert.strictEqual(live(submit(P2)), false)
    write([prompt(P1), attachment()])
    assert.strictEqual(live(submit(undefined)), false)
  })

  test("the hookEventName spelling is read too", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2)])
    assert.strictEqual(live({ hookEventName: "UserPromptSubmit", prompt_id: P2, transcript_path: transcript }), true)
  })

  test("the supervisor on Stop judges its own stdin prompt_id", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2), reply(P2)])
    assert.strictEqual(live(stop(P2)), false)
    assert.strictEqual(live(stop(P1)), true)
  })
})

suite("reviewModLive — the veto: a mod Stop block with the self-review text (TRDD-BFF6P9Z3)", () => {
  useFixture()
  // The two block texts, as the probe measured their placement (the TRDD-BFF6P9Z3 stop-block probe, Fact 1).
  const SELF_REVIEW = "[agentlenspro-review-mod] The review could not run (synthetic reason). This turn has NO harness review. Review it yourself."
  const RETRY = "[agentlenspro-review-mod] The review could not run (synthetic reason); end your turn again."
  /** Shape A: the user row, isMeta, content a string "Stop hook feedback:\n" + text, carrying the turn promptId. */
  const rowA = (promptId: string, text: string = SELF_REVIEW): string => JSON.stringify({ type: "user", promptId, isMeta: true, rowSource: "hook", hookText: true, message: { role: "user", content: "Stop hook feedback:\n" + text } })
  /** Shape B: the system row stop_hook_summary, the text in hookErrors, no promptId. */
  const rowB = (text: string = SELF_REVIEW): string => JSON.stringify({ type: "system", subtype: "stop_hook_summary", hookCount: 1, hookErrors: [text], preventedContinuation: false })

  test("the veto keys are the byte-exact texts of the mod self-review block", () => {
    assert.strictEqual(REVIEW_MOD_VETO_KEY_1, "[agentlenspro-review-mod] The review could not run (")
    assert.strictEqual(REVIEW_MOD_VETO_KEY_2, "has NO harness review")
  })

  test("control: the attachment alone stands down", () => {
    write([prompt(P1), attachment(), reply(P1)])
    assert.strictEqual(live(stop()), true)
  })

  test("a veto row of shape A after the attachment: no stand down", () => {
    write([prompt(P1), attachment(), reply(P1), rowA(P1)])
    assert.strictEqual(live(stop()), false)
  })

  test("a veto row of shape A whose content is an array of text blocks: no stand down", () => {
    const row = JSON.stringify({ type: "user", promptId: P1, isMeta: true, message: { role: "user", content: [{ type: "text", text: "Stop hook feedback:\n" + SELF_REVIEW }] } })
    write([prompt(P1), attachment(), reply(P1), row])
    assert.strictEqual(live(stop()), false)
  })

  test("a veto row of shape B after the attachment: no stand down", () => {
    write([prompt(P1), attachment(), reply(P1), rowB()])
    assert.strictEqual(live(stop()), false)
  })

  test("the veto text may follow the text of another hook, after a blank line (line-start rule, not startsWith)", () => {
    write([prompt(P1), attachment(), rowB("[other-hook] blocked.\n\n" + SELF_REVIEW)])
    assert.strictEqual(live(stop()), false)
  })

  test("the retry text (first key only) does not veto: stands down", () => {
    write([prompt(P1), attachment(), reply(P1), rowA(P1, RETRY), rowB(RETRY)])
    assert.strictEqual(live(stop()), true)
  })

  test("a veto row only in a LATER turn does not veto the judged turn", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2), attachment(), rowA(P2)])
    assert.strictEqual(live(stop(P1)), true)
    assert.strictEqual(live(stop(P2)), false, "control: the turn that holds it")
  })

  test("a veto row in a RESUMED run of the judged turn (rows of another turn between) vetoes: no stand down", () => {
    write([prompt(P1), attachment(), reply(P1), prompt(P2), reply(P2), reply(P1), rowA(P1)])
    assert.strictEqual(live(stop(P1)), false, "shape A")
    write([prompt(P1), attachment(), reply(P1), prompt(P2), reply(P2), reply(P1), rowB()])
    assert.strictEqual(live(stop(P1)), false, "shape B, which has no promptId and belongs to the run it follows")
    write([prompt(P1), attachment(), reply(P1), prompt(P2), rowB(), reply(P1)])
    assert.strictEqual(live(stop(P1)), false, "a shape B row has no promptId, so one that lands before the id resumes may be ours: veto (a false veto is only a double review)")
    write([prompt(P1), attachment(), reply(P1), prompt(P2), reply(P2), rowB()])
    assert.strictEqual(live(stop(P1)), true, "control: a shape B row after the last row of the judged id belongs to the later turn")
    write([prompt(P1), reply(P1), prompt(P2), reply(P2), reply(P1), attachment()])
    assert.strictEqual(live(stop(P1)), false, "control: an attachment only in a resumed run does not count")
  })
  test("the supervisor on UserPromptSubmit with the veto row in the turn that just ended: no stand down", () => {
    write([prompt(P1), attachment(), reply(P1), rowA(P1), rowB(), prompt(P2)])
    assert.strictEqual(live({ hook_event_name: "UserPromptSubmit", prompt_id: P2, transcript_path: transcript }), false)
  })

  test("NEGATIVE: both keys inside an assistant message or a tool_result row do not veto", () => {
    write([prompt(P1), attachment(), noId(SELF_REVIEW), reply(P1)])
    assert.strictEqual(live(stop()), true)
    const toolResult = JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: SELF_REVIEW }] } })
    write([prompt(P1), attachment(), toolResult, reply(P1)])
    assert.strictEqual(live(stop()), true)
    const metaToolResult = JSON.stringify({ type: "user", isMeta: true, promptId: P1, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: SELF_REVIEW }] } })
    write([prompt(P1), attachment(), metaToolResult, reply(P1)])
    assert.strictEqual(live(stop()), true)
  })

  test("NEGATIVE: one key alone does not veto, from either side", () => {
    write([prompt(P1), attachment(), rowA(P1, "[other-mod] has NO harness review of its own"), rowB("[other-mod] has NO harness review of its own"), reply(P1)])
    assert.strictEqual(live(stop()), true, "second key alone")
    write([prompt(P1), attachment(), rowB(RETRY), reply(P1)])
    assert.strictEqual(live(stop()), true, "first key alone")
  })

  test("NEGATIVE: the right text in the wrong structure does not veto (user row without isMeta, assistant row with isMeta, system row of another subtype or type)", () => {
    const wrong = [
      JSON.stringify({ type: "user", promptId: P1, message: { role: "user", content: SELF_REVIEW } }),
      JSON.stringify({ type: "assistant", promptId: P1, isMeta: true, message: { role: "assistant", content: SELF_REVIEW } }),
      JSON.stringify({ type: "system", subtype: "turn_duration", hookErrors: [SELF_REVIEW] }),
      JSON.stringify({ type: "user", subtype: "stop_hook_summary", hookErrors: [SELF_REVIEW] }),
    ]
    for (const row of wrong) {
      write([prompt(P1), attachment(), row, reply(P1)])
      assert.strictEqual(live(stop()), true, row)
    }
  })

  // A mod BLOCK report quoting the self-review text inline (TRDD-BFF6P9Z3 round 3): the keys are mid-line, so no KEY_1 sits at a line start.
  const BLOCK_REPORT = `[agentlenspro-review-mod] The review of this turn found BLOCKERS; fix each.\n\n[AGENTLENSPRO-REVIEW-REPORT] synthetic\n1. [SHOULD-FIX] quotes "${REVIEW_MOD_VETO_KEY_1}x) ... ${REVIEW_MOD_VETO_KEY_2}" inline`
  const MERGED = "[other-hook] synthetic block text.\n\n" + SELF_REVIEW

  test("NEGATIVE: a mod BLOCK report that quotes both keys inline does not veto (row A and row B)", () => {
    write([prompt(P1), attachment(), rowA(P1, BLOCK_REPORT), reply(P1)])
    assert.strictEqual(live(stop()), true, "row A")
    write([prompt(P1), attachment(), rowB(BLOCK_REPORT), reply(P1)])
    assert.strictEqual(live(stop()), true, "row B")
  })

  test("a merged block (another hook text, a blank line, the self-review text) vetoes (row A and row B)", () => {
    write([prompt(P1), attachment(), rowA(P1, MERGED), reply(P1)])
    assert.strictEqual(live(stop()), false, "row A")
    write([prompt(P1), attachment(), rowB(MERGED), reply(P1)])
    assert.strictEqual(live(stop()), false, "row B")
  })

  /** The raw template literal of selfReviewBlock in the mod register.js, read from the file. Fails loudly (never skips) when it cannot be extracted, so a reword or move breaks the test. */
  function selfReviewTemplate(): string {
    const src = fs.readFileSync(path.resolve(__dirname, "..", "..", "..", "agentlenspro-review-mod", "hooks", "register.js"), "utf8")
    const fn = src.indexOf("function selfReviewBlock(")
    assert.ok(fn >= 0, "selfReviewBlock not found in register.js")
    const open = src.indexOf("`", fn)
    const close = src.indexOf("`", open + 1)
    assert.ok(open > fn && close > open, "template literal of selfReviewBlock not found")
    const template = src.slice(open + 1, close)
    assert.ok(!template.includes("\\"), "the template holds a backslash: an escape the extraction would not evaluate")
    return template
  }
  /** The text the mod really emits: the extracted template with its two placeholders filled. */
  function realBlock(why: string, storeErr: string): string {
    const template = selfReviewTemplate()
    assert.ok(template.includes("${why}") && template.includes("${storeErr}"), "the template must hold the placeholders why and storeErr")
    const text = template.split("${why}").join(why).split("${storeErr}").join(storeErr)
    assert.ok(!text.includes("${"), "the template holds a placeholder this test does not fill")
    return text
  }

  test("cross-file: the selfReviewBlock template of the mod register.js starts with key 1 and holds key 2 (a reword on either side fails here)", () => {
    const template = selfReviewTemplate()
    assert.ok(template.startsWith(REVIEW_MOD_VETO_KEY_1), "the template must start with key 1")
    assert.ok(template.includes(REVIEW_MOD_VETO_KEY_2), "the template must hold key 2")
  })

  test("end to end: the REAL selfReviewBlock text, plain or with a blank line in why and storeErr, vetoes as row A, row B and row A after another hook text; without the row the gate stands down", () => {
    for (const [why, storeErr] of [["scan failed", "disk full"], ["scan failed\n\nsecond paragraph", "EACCES\n\ndetail"]]) {
      const text = realBlock(why, storeErr)
      const label = JSON.stringify([why, storeErr])
      write([prompt(P1), attachment(), reply(P1)])
      assert.strictEqual(live(stop()), true, "control, no block row " + label)
      write([prompt(P1), attachment(), reply(P1), rowA(P1, text)])
      assert.strictEqual(live(stop()), false, "row A " + label)
      write([prompt(P1), attachment(), reply(P1), rowB(text)])
      assert.strictEqual(live(stop()), false, "row B " + label)
      write([prompt(P1), attachment(), reply(P1), rowA(P1, "other hook text\n\n" + text)])
      assert.strictEqual(live(stop()), false, "row A after another hook " + label)
    }
  })

  // The shape of the real selfReviewBlock text (register.js): free-form `why` and `storeErr` sit BETWEEN the two keys and can hold blank lines.
  const real = (why: string, storeErr: string): string => `${REVIEW_MOD_VETO_KEY_1}${why}) and could not be deferred (${storeErr}), so this turn's latest work ${REVIEW_MOD_VETO_KEY_2}. Review your own turn now.`

  test("a blank line inside the failure reason or inside the store error between the two keys still vetoes (row A, row B, merged)", () => {
    for (const text of [real("scan failed\n\nsecond paragraph", "disk full"), real("scan failed", "EACCES\n\ndetail"), real("a\n\nb", "c\n\nd")]) {
      write([prompt(P1), attachment(), rowA(P1, text), reply(P1)])
      assert.strictEqual(live(stop()), false, "row A")
      write([prompt(P1), attachment(), rowB(text), reply(P1)])
      assert.strictEqual(live(stop()), false, "row B")
      write([prompt(P1), attachment(), rowB("[other-hook] synthetic.\n\n" + text), reply(P1)])
      assert.strictEqual(live(stop()), false, "merged")
    }
  })

  test("a single newline join before the mod text vetoes too; the keys mid-line (a quote) do not", () => {
    write([prompt(P1), attachment(), rowB("[other-hook] synthetic.\n" + SELF_REVIEW), reply(P1)])
    assert.strictEqual(live(stop()), false, "line start after a single newline")
    write([prompt(P1), attachment(), rowB("quoted: " + SELF_REVIEW), reply(P1)])
    assert.strictEqual(live(stop()), true, "mid-line")
  })

  test("KEY_2 only BEFORE the line-start KEY_1 does not veto; a mid-line quote ahead of a line-start self-review text still vetoes (every KEY_1 occurrence is tried)", () => {
    write([prompt(P1), attachment(), rowB(`${REVIEW_MOD_VETO_KEY_2} was said first.\n${RETRY}`), reply(P1)])
    assert.strictEqual(live(stop()), true, "KEY_2 before KEY_1")
    write([prompt(P1), attachment(), rowB(`quoted: ${SELF_REVIEW}\n${SELF_REVIEW}`), reply(P1)])
    assert.strictEqual(live(stop()), false, "mid-line quote then a line-start self-review text")
    write([prompt(P1), attachment(), rowB(`see "${REVIEW_MOD_VETO_KEY_1}" in the docs\n${SELF_REVIEW}`), reply(P1)])
    assert.strictEqual(live(stop()), false, "mid-line KEY_1 alone, then the real text")
  })
})

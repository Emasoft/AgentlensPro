// Issue #45: the review must not send the text of unrelated untracked files to the review model. gitContext in
// hooks/register.js sends the text of an untracked file only when a write-class action of the reviewed turn targets it by an
// ABSOLUTE path under cwd (writtenPaths); every other untracked file is listed by name with "text not shown", and the context
// says those were NOT reviewed. A relative target selects nothing: it is resolved against the directory its command ran in,
// which may not be cwd. Synthetic files only: the rig serves them from seen.files, and its git stub lists the ?? lines of
// seen.gitStatus as untracked.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import { CWD, ENVELOPE, PASS_REPORT, rig } from "./rig"
import type { Rig } from "./rig"

const UNRELATED = "notes/private-record.md"
const UNRELATED_TEXT = "SYNTHETIC-UNRELATED-RECORD-7f3a: a local note of another task"
const TASK = "src/new-task.ts"
const TASK_TEXT = "export const synthetic = 42 // SYNTHETIC-TASK-FILE-91c2"
let turnNo = 0

// One main turn with work and these actions; resolves to the review prompt (empty when no review ran).
async function reviewedTurn($: Engine, seen: Rig, actions: unknown, extra: { status?: string; files?: Record<string, string>; message?: string } = {}): Promise<string> {
  turnNo++
  seen.stopHasWork = true
  seen.stopActions = actions as Rig["stopActions"]
  seen.gitStatus = `?? ${UNRELATED}\n?? ${TASK}\n${extra.status ?? ""}`
  seen.files = { [`${CWD}/${UNRELATED}`]: UNRELATED_TEXT, [`${CWD}/${TASK}`]: TASK_TEXT, ...(extra.files ?? {}) }
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "do it" })
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: extra.message ?? "done" })
  await $.turn.complete({ turnId: `turn-${turnNo}`, answer: "done", durationMs: 900, isAborted: false, reason: "answer" })
  return seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
}
// Whether any model prompt of the turn (measure, review, fallback completion) carries this text.
const sent = (seen: Rig, text: string) => [...seen.forkPrompts, ...seen.completePrompts.map((c) => c.system + c.prompt)].some((p) => p.includes(text))

test("a task file the turn wrote (Write, absolute path, { path } target) is reviewable; an unrelated untracked file is not sent", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const review = await reviewedTurn($, seen, [{ tool: "Write", argv: [`${CWD}/${TASK}`], target: { path: `${CWD}/${TASK}` }, class: "work" }])
  expect(review).toContain(`--- new file ${TASK}\n${TASK_TEXT}`)
  expect(review).toContain(`--- untracked ${UNRELATED}: text not shown`)
  expect(review).toContain("they are NOT reviewed")
  expect(sent(seen, UNRELATED_TEXT)).toBe(false)
})

test("an absolute target given as a plain string selects the file as well", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const review = await reviewedTurn($, seen, [{ tool: "Write", argv: null, target: `${CWD}/${TASK}`, class: "work" }])
  expect(review).toContain(`--- new file ${TASK}\n${TASK_TEXT}`)
  expect(sent(seen, UNRELATED_TEXT)).toBe(false)
})

test("a RELATIVE target (fastedit create src/new-task.ts) selects nothing: the file is listed as not shown", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const review = await reviewedTurn($, seen, [{ tool: "Bash", argv: ["fastedit", "create", TASK, "--content", "x"], target: { path: TASK }, class: "work" }])
  expect(review).toContain(`--- untracked ${TASK}: text not shown`)
  expect(review).toContain("not identified as written by this turn")
  expect(sent(seen, TASK_TEXT)).toBe(false)
})

test("cd sub && echo x > notes/private-record.md: a relative redirect target never selects the cwd file of that name", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // The command wrote sub/notes/private-record.md; resolving its relative target against cwd would pick the unrelated file.
  const review = await reviewedTurn($, seen, [
    { tool: "Bash", argv: [">", UNRELATED], target: { path: UNRELATED }, class: "work" },
    // An absolute path with a `..` segment. NOT coverage of the segment check: `src/../notes/...` would not string-match an
    // ls-files entry anyway; the check is defence in depth.
    { tool: "Write", argv: null, target: { path: `${CWD}/src/../${UNRELATED}` }, class: "work" },
  ])
  expect(review).toContain(`--- untracked ${UNRELATED}: text not shown`)
  expect(sent(seen, UNRELATED_TEXT)).toBe(false)
})

test("an action that only names the unrelated file (a cp source, git add, a decision) does not select it", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const review = await reviewedTurn($, seen, [
    { tool: "Bash", argv: ["cp", UNRELATED, "out/copy.md"], target: null, class: "work" },
    { tool: "Bash", argv: ["git", "add", UNRELATED], target: null, class: "work" },
    { tool: "SendMessage", argv: [`message=${CWD}/${UNRELATED}`], target: { path: `${CWD}/${UNRELATED}` }, class: "decision" },
    { tool: "Bash", argv: ["touch", TASK], target: null, class: "work" },
  ])
  expect(review).toContain(`--- untracked ${UNRELATED}: text not shown`)
  // touch has no target, so the task file is not identified either: listed as not shown, never sent unasked.
  expect(review).toContain(`--- untracked ${TASK}: text not shown`)
  expect(sent(seen, UNRELATED_TEXT)).toBe(false)
})

test("a reply that names an untracked design_dev draft the turn did not write: the draft is neither sent nor read in the draft section", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const DRAFT = "design_dev/other-task.css"
  const DRAFT_TEXT = ".synthetic-draft-5e1d { color: red; }"
  // Named in the reply as a choice (item D), but no draft action of the turn targets it: draftCandidates and draftsNamed read
  // only drafts the turn wrote, so the draft section never runs for it.
  const review = await reviewedTurn($, seen, [{ tool: "Write", argv: null, target: `${CWD}/${TASK}`, class: "work" }], { status: `?? ${DRAFT}\n`, files: { [`${CWD}/${DRAFT}`]: DRAFT_TEXT }, message: `Here are two styles, pick one: ${DRAFT} or the current one.` })
  expect(review).toContain(`--- untracked ${DRAFT}: text not shown`)
  expect(review).not.toContain(`--- draft ${DRAFT}`)
  expect(sent(seen, DRAFT_TEXT)).toBe(false)
})

test("a draft the turn wrote by an ABSOLUTE path is shown once, by git, and the draft section says so instead of repeating it", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const DRAFT = "design_dev/button-v3.css"
  const DRAFT_TEXT = ".synthetic-button-v3 { border-radius: 4px; }"
  const review = await reviewedTurn($, seen, [{ tool: "Write", argv: null, target: `${CWD}/${DRAFT}`, class: "draft" }], { status: `?? ${DRAFT}\n`, files: { [`${CWD}/${DRAFT}`]: DRAFT_TEXT }, message: `Here are two button styles, pick one: ${DRAFT} or the current style.` })
  expect(review).toContain(`--- new file ${DRAFT}\n${DRAFT_TEXT}`)
  expect(review).toContain(`--- draft ${DRAFT}: shown by git in the working tree above, not repeated`)
  expect(review.split(DRAFT_TEXT).length - 1).toBe(1)
})

test("a proposal naming an unrelated design_dev draft gets the text of the draft the turn wrote ({ path } target) only; the other is listed, never read", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // design_dev is gitignored as a rule, so neither draft is in git status and only the draft section could carry their text.
  // The draft the turn wrote is selected by its write action (absolute { path }, the target shape of the CLI); the reply
  // also names a draft of another task, which no write of the turn targets: listed with "text not sent", never read. A
  // named draft that is tracked and whose diff git already shows is said to be shown by git, not called unsent.
  const MINE = "design_dev/task-draft.css"
  const MINE_TEXT = ".synthetic-task-draft-2b7e { margin: 0; }"
  const OTHER = "design_dev/other-task.md"
  const OTHER_TEXT = "SYNTHETIC-OTHER-DRAFT-a41c: a draft of another task"
  const TRACKED = "design_dev/tracked.css"
  seen.gitDiff = `diff --git a/${TRACKED} b/${TRACKED}\n--- a/${TRACKED}\n+++ b/${TRACKED}\n@@ -1 +1 @@\n-.t { color: red; }\n+.t { color: blue; }\n`
  const review = await reviewedTurn($, seen, [{ tool: "Write", argv: [`${CWD}/${MINE}`], target: { path: `${CWD}/${MINE}` }, class: "draft" }], { status: ` M ${TRACKED}\n`, files: { [`${CWD}/${MINE}`]: MINE_TEXT, [`${CWD}/${OTHER}`]: OTHER_TEXT }, message: `PROPOSAL FOR ACTION - PLEASE REVIEW\nAdopt ${MINE} and ${TRACKED}; ${OTHER} stays as it is.` })
  expect(review).toContain(`--- draft ${MINE} (css, ${MINE_TEXT.length} bytes)\n${MINE_TEXT}`)
  expect(review).toContain(`--- draft ${OTHER}: named by the reply, not identified as written by this turn: text not sent, NOT reviewed`)
  expect(review).toContain(`--- draft ${TRACKED}: shown by git in the working tree above, not repeated`)
  expect(sent(seen, OTHER_TEXT)).toBe(false)
})

test("with no actions in the scan (an older agentlenspro) no untracked text is sent, and the context says why", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const review = await reviewedTurn($, seen, null)
  expect(review.length > 0).toBe(true)
  expect(sent(seen, TASK_TEXT)).toBe(false)
  expect(review).toContain("the installed agentlenspro reports no actions")
  expect(review).toContain(`--- untracked ${TASK}: text not shown`)
  expect(sent(seen, UNRELATED_TEXT)).toBe(false)
})

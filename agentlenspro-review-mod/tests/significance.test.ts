// Tests of what makes a main turn reviewable and measured (0.8.0, TRDD-IB3SE3R5: the significance rule, amendment A, R2,
// R3, and items M, D and J).
//
// Owner 2026-11-29: "if the turn only contains answers to user questions, and not actual decisions or proposals or changes to
// the codebase, it should not trigger the review"; "any new decision, either planned, proposed, or actually implemented, must
// trigger the fork"; "If no new decision is made, but they are the old decisions repeating themselves, no fork is needed."
// A turn is reviewed when the scanner reports work or a decision, when it has a proposal, when its final reply states a
// decision in words (R3), or when its final reply names a design_dev draft it wrote (item D), unless every consequential
// action only repeats one a PASSed review covered (R2: identical memgrep writes only; card commit 0edb825a). Every reviewed
// main turn is measured first (item M); janitor turns are neither (item J). The scanner verdict comes from the rig
// (stopHasWork, stopDecision, stopActions); a verdict with no decision or actions field is that of an older agentlenspro.
// The stubs and the helpers are in tests/rig.ts.
import { expect, test } from "claude-code/testing"
import type { Engine } from "claude-code/testing"
import { BLOCK_REPORT, ENVELOPE, PASS_REPORT, PHRASE_CHECK_ON, interruptAndReview, rig } from "./rig"
import type { Rig } from "./rig"

const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block
const reviewForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: REVIEW")).length
type Action = { tool: string; argv: string[] | null; target: string | null; class: string }
let turnNo = 0

function expectOriginScan(seen: Rig, interrupted = false): void {
  expect(seen.scanArgv.length).toBe(1)
  const argv = seen.scanArgv[0] ?? []
  expect(argv).toContain("--turn-opener-origin")
  expect(argv.includes("--ignore-interrupt-floor")).toBe(interrupted)
}

// One whole main turn: its prompt, its Stop with this final message, its turn.complete. Resolves to the Stop block, or null.
async function turn($: Engine, msg: string, prompt = "do it"): Promise<string | null> {
  turnNo++
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt })
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: msg })
  await $.turn.complete({ turnId: `turn-${turnNo}`, answer: msg, durationMs: 900, isAborted: false, reason: "answer" })
  return blockOf(r) ?? null
}

// A turn with work whose only consequential actions are these.
function withActions(seen: Rig, actions: Action[]): void {
  seen.stopHasWork = true
  seen.stopActions = actions
}

const memgrepWrite: Action = { tool: "Bash", argv: ["memgrep", "update-mem-atom", "ATOM1", "--lesson", "keep the lock"], target: null, class: "work" }

test("an answer-only turn is neither reviewed nor measured: a non-empty reply alone no longer triggers a review", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  expect(await turn($, "The flag is read in src/b.ts at line 12.")).toBe(null)
  expect(seen.forkPrompts.length).toBe(0)
})

test("a turn whose verdict reports a decision is reviewed, and the review prompt says so", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopDecision = true
  await turn($, "Sent the worker its task.")
  expect(reviewForks(seen)).toBe(1)
  expect(seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? "").toContain("; decision = true.")
  // Item M (TRDD-IB3SE3R5): the reviewed turn is measured first, for its claims and actions (it has no proposal).
  expect(seen.forkPrompts[0] ?? "").toContain("just ended. Measure what it claims and what it did")
})

// The phrase check ships off (DECISION_PHRASE_CHECK false until card item R4): the R3 tests run it through the plugin option
// decision_phrase_check (PHRASE_CHECK_ON).
test("R3: a decision phrase only in the final reply makes the turn reviewed", PHRASE_CHECK_ON, async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await turn($, "From now on I run the linter before each commit.")
  expect(reviewForks(seen)).toBe(1)
})

test("R3: a Plan heading in the final reply makes the turn reviewed", PHRASE_CHECK_ON, async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await turn($, "## Plan\n1. Move the cache into session state.")
  expect(reviewForks(seen)).toBe(1)
})

// With the check on, so that a pass shows the stripping and not only the shipped switch.
test("R3: the same phrase in a code block, in inline code, in a quoted line or quoting the user is not a decision", PHRASE_CHECK_ON, async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await turn($, "The docs say:\n```\nfrom now on the cache is warm\n```")
  await turn($, "The option is named `instead of` in the file.")
  await turn($, "> I decided to keep the flag\nThat line is from the old README.")
  await turn($, "You wrote \"from now on we squash every merge\", and the repo does that already.", "Is \"from now on we squash every merge\" what the repo does?")
  expect(seen.forkPrompts.length).toBe(0)
})

test("R3 as shipped: with DECISION_PHRASE_CHECK off, a reply whose only trigger is a decision phrase is neither reviewed nor measured", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await turn($, "From now on I run the linter before each commit.")
  await turn($, "## Plan\n1. Move the cache into session state.")
  await turn($, "The standing rule says to use `fastedit create` instead of Write.")
  expect(seen.forkPrompts.length).toBe(0)
})

test("R2: an identical memgrep write repeated after a PASS is not reviewed again", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [memgrepWrite])
  await turn($, "Recorded the lesson.")
  await turn($, "Recorded the lesson.")
  expect(reviewForks(seen)).toBe(1)
})

test("R2: with no actions field (an older agentlenspro) no turn is skipped as repeated", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  await turn($, "Recorded the lesson.")
  await turn($, "Recorded the lesson.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: an identical trddgrep move repeated is reviewed, and so is a move to another column (class design, card commit 0edb825a)", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const move = (column: string): Action => ({ tool: "Bash", argv: ["trddgrep", "move", "IB3SE3R5", column], target: `IB3SE3R5 column ${column}`, class: "design" })
  withActions(seen, [move("dev")])
  await turn($, "Moved the card.")
  await turn($, "Moved the card.")
  withActions(seen, [move("testing")])
  await turn($, "Moved the card.")
  expect(reviewForks(seen)).toBe(3)
})

test("R2: two different SendMessages to one session are both reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopDecision = true
  seen.stopActions = [{ tool: "SendMessage", argv: null, target: "worker", class: "decision" }]
  await turn($, "Told the worker to start.")
  seen.stopActions = [{ tool: "SendMessage", argv: null, target: "worker", class: "decision" }]
  await turn($, "Told the worker to stop.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: a second delete of a different path is reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [{ tool: "Bash", argv: ["rm", "/tmp/x/a.log"], target: "/tmp/x/a.log", class: "destructive" }])
  await turn($, "Removed the log.")
  withActions(seen, [{ tool: "Bash", argv: ["rm", "/tmp/x/b.log"], target: "/tmp/x/b.log", class: "destructive" }])
  await turn($, "Removed the log.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: an action blocked once and then repeated is reviewed (a BLOCK writes no fingerprint)", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  withActions(seen, [memgrepWrite])
  expect(await turn($, "Recorded the lesson.")).toContain("The review of this turn found BLOCKERS")
  seen.reviewText = PASS_REPORT
  await turn($, "Recorded the lesson.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: a push repeated after a PASS is reviewed again (outward)", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [{ tool: "Bash", argv: ["git", "push", "origin", "main"], target: null, class: "outward" }])
  await turn($, "Pushed.")
  await turn($, "Pushed.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: two commits of different content with the same message are both reviewed (card commit 30bd6ed9)", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [{ tool: "Bash", argv: ["git", "commit", "-m", "fix: guard"], target: null, class: "work" }])
  await turn($, "Committed.")
  await turn($, "Committed.")
  expect(reviewForks(seen)).toBe(2)
})

test("R2: /clear empties the cache, so the same memgrep write is reviewed again", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [memgrepWrite])
  await turn($, "Recorded the lesson.")
  await $.classic.SessionStart({ ...ENVELOPE, source: "clear" })
  await turn($, "Recorded the lesson.")
  expect(reviewForks(seen)).toBe(2)
})

// The phrase check ships off (DECISION_PHRASE_CHECK false until card item R4): this test runs it through the plugin option.
test("R2: a repeated memgrep write with a decision phrase or a proposal is reviewed", PHRASE_CHECK_ON, async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [memgrepWrite])
  await turn($, "Recorded the lesson.")
  await turn($, "Recorded the lesson. From now on every lesson gets a keyword.")
  await turn($, "Recorded the lesson.\nPROPOSAL FOR ACTION - PLEASE REVIEW\nAdd keywords to the old lessons.")
  expect(reviewForks(seen)).toBe(3)
})

// TRDD-IB3SE3R5, design_dev rule (card commit a4b21ff8): a write under design_dev/ is class draft, no reason to review by
// itself; a proposal that names it is reviewed, and the review prompt carries the draft (design_dev is gitignored, so the
// git context never shows it).
const CSS_PATH = "/nonexistent/agentlenspro-review-mod-test/design_dev/button-v2.css"
const CSS = ".button { border-radius: 6px; color: #0a5; }"
// The target is absolute, as the file_path of a real Write is: since issue #45 only an absolute target under cwd selects a draft.
const draftWrite: Action = { tool: "Write", argv: null, target: CSS_PATH, class: "draft" }

test("design_dev: a turn that only writes design_dev/button-v2.css is not reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  await turn($, "Wrote the button draft.")
  expect(seen.forkPrompts.length).toBe(0)
})

test("design_dev: the same turn plus a proposal naming the file is reviewed, and the review prompt holds the css text", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  await turn($, "Wrote the button draft.\nPROPOSAL FOR ACTION - PLEASE REVIEW\nAdopt design_dev/button-v2.css as the button style.")
  const review = seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
  expect(review).toContain("Draft artifacts under design_dev/ (gitignored as a rule, so the working tree above does not show them), read by the harness:")
  expect(review).toContain(`--- draft design_dev/button-v2.css (css, ${CSS.length} bytes)\n${CSS}`)
})

test("design_dev: a draft path outside the working directory, or a binary, is listed but its content is not read", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [{ tool: "Write", argv: null, target: "/nonexistent/agentlenspro-review-mod-test/design_dev/logo.png", class: "draft" }]
  seen.files = { "/nonexistent/agentlenspro-review-mod-test/design_dev/logo.png": "PNGDATA", "/elsewhere/design_dev/secret.md": "SECRET" }
  await turn($, "PROPOSAL FOR ACTION - PLEASE REVIEW\nUse design_dev/logo.png and /elsewhere/design_dev/secret.md.")
  const review = seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
  expect(review).toContain("--- draft design_dev/logo.png (binary, type png, 7 bytes): content not shown")
  // Issue #45: a path the reply only names, which no write of the turn targets, is listed and never read.
  expect(review).toContain("--- draft /elsewhere/design_dev/secret.md: named by the reply, not identified as written by this turn: text not sent, NOT reviewed")
  expect(review).not.toContain("SECRET")
  expect(review).not.toContain("PNGDATA")
})

test("design_dev: a write to .claude/local/design/ (class design) is reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [{ tool: "Write", argv: null, target: ".claude/local/design/tasks/TRDD-x.md", class: "design" }])
  await turn($, "Updated the local card.")
  expect(reviewForks(seen)).toBe(1)
})

// TRDD-IB3SE3R5 item D (card commit 04f15615): a turn that wrote design_dev drafts and whose final reply names one of them, by
// the path or by the file name, shows the user a choice: it is reviewed, with the draft in the review prompt. Item M: every
// reviewed main turn is measured first, and a turn with nothing checkable gets no MEASURE row. Item J: janitor turns stay out.
const measureForks = (seen: Rig) => seen.forkPrompts.filter((p) => p.includes("ROLE: MEASURE")).length
const PICK = "Here are two button styles, pick one: design_dev/button-v2.css or the current style."

test("item D: an unmarked \"here are two button styles, pick one\" reply naming design_dev/button-v2.css is reviewed and measured", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  expect(await turn($, PICK)).toBe(null)
  expect(reviewForks(seen)).toBe(1)
  expect(measureForks(seen)).toBe(1)
  expect(seen.forkPrompts[0] ?? "").toContain("just ended. Measure what it claims and what it did")
  const review = seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
  expect(review).toContain(`--- draft design_dev/button-v2.css (css, ${CSS.length} bytes)\n${CSS}`)
})

test("item D: a draft named by its file name in inline code is reviewed too", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  await turn($, "Here are two button styles, pick one: `button-v2.css` or the current style.")
  expect(reviewForks(seen)).toBe(1)
})

test("item D: a draft named only in a fenced block, in a quoted line, or as the start of another file name is not reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  await turn($, "Wrote the drafts.\n```\nls design_dev/button-v2.css\n```")
  await turn($, "Wrote the drafts.\n> design_dev/button-v2.css")
  await turn($, "Wrote the drafts and kept design_dev/button-v2.css.bak as a backup.")
  expect(seen.forkPrompts.length).toBe(0)
})

test("item D: an untracked draft whose write target is relative is sent neither as a new file nor in the draft section (issue #45)", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [{ ...draftWrite, target: "design_dev/button-v2.css" }]
  seen.files = { [CSS_PATH]: CSS }
  // An untracked draft (a repository that does not ignore design_dev). Since issue #45 only a write target that is an
  // ABSOLUTE path under cwd selects a file, in gitContext and in the draft section: a relative target is resolved against
  // the directory its command ran in, which may not be cwd. The git section lists the file as not shown, and the draft
  // section lists the path the reply names, unread.
  seen.gitStatus = "?? design_dev/button-v2.css\n"
  await turn($, PICK)
  const review = seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
  expect(review).toContain("--- untracked design_dev/button-v2.css: text not shown")
  expect(review).toContain("--- draft design_dev/button-v2.css: named by the reply, not identified as written by this turn: text not sent, NOT reviewed")
  expect(review).not.toContain(CSS)
})

test("item D: a draft git lists with no content (a status line only) is read in the draft section", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopActions = [draftWrite]
  seen.files = { [CSS_PATH]: CSS }
  // A tracked draft whose diff is not in the git context (empty here, as when it falls past DIFF_MAX).
  seen.gitStatus = " M design_dev/button-v2.css\n"
  await turn($, PICK)
  const review = seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? ""
  expect(review).toContain(`--- draft design_dev/button-v2.css (css, ${CSS.length} bytes)\n${CSS}`)
})

test("item M: a reviewed turn with nothing checkable gets no MEASURE row, and the review runs alone", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  // The measure plan answers "[]" (the rig default): the reply claims nothing checkable.
  expect(await turn($, "Done.")).toBe(null)
  expect(measureForks(seen)).toBe(1)
  expect(reviewForks(seen)).toBe(1)
  expect(seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? "").not.toMatch(/MEASURE[: ]/)
  expect(seen.displays.join("\n")).not.toMatch(/MEASURE[: ]/)
})

test("control: a proposal whose plan is empty still gets its MEASURE row", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  await turn($, "PROPOSAL FOR ACTION - PLEASE REVIEW\nRename the flag.")
  expect(seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? "").toContain("MEASURE planned no runnable assumption")
})

test("item M: a turn with no proposal whose reply makes a checkable claim gets the measured rows ahead of the review", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  seen.measureText = "[{\"assumption\": \"src/b.ts was edited\", \"argv\": [\"ls\", \"/nonexistent/agentlenspro-review-mod-test/src/b.ts\"], \"expect\": \"listed\"}]"
  await turn($, "Edited src/b.ts.")
  // Plan, then verdicts: two measure forks before the one review fork.
  expect(measureForks(seen)).toBe(2)
  expect(seen.forkPrompts[1] ?? "").toContain("for the claims and actions in the most recent turn")
  expect(seen.forkPrompts[1] ?? "").toContain("ASSUMPTION: src/b.ts was edited")
  expect(seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? "").toContain("src/b.ts was edited")
})

test("item D with R2: a repeated memgrep write whose reply names a draft it wrote is reviewed", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  withActions(seen, [memgrepWrite, draftWrite])
  seen.files = { [CSS_PATH]: CSS }
  await turn($, "Recorded the lesson.")
  await turn($, `Recorded the lesson. ${PICK}`)
  expect(reviewForks(seen)).toBe(2)
})

const JANITOR_PROMPT = "[janitor-heartbeat]\nrun the stub"
const FINAL_PROPOSAL = "PROPOSAL FOR ACTION - PLEASE REVIEW\nUpdate src/b.ts."

test("a janitor opener stays exempt after an ordinary handback, work, and a final proposal", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopOrigin = "janitor"
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: JANITOR_PROMPT })
  expect(await turn($, FINAL_PROPOSAL, "worker handback: edited src/b.ts")).toBe(null)
  expectOriginScan(seen)
  expect(seen.forkPrompts.length).toBe(0)
})

test("a janitor opener stays exempt with no captured prompt", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopOrigin = "janitor"
  seen.stopHasWork = true
  const r = await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: FINAL_PROPOSAL })
  expect(blockOf(r) ?? null).toBe(null)
  expectOriginScan(seen)
  expect(seen.forkPrompts.length).toBe(0)
})

for (const origin of ["ordinary", "unknown", ""]) {
  test(`Stop origin ${JSON.stringify(origin)} does not take the latest janitor prompt as a veto`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    seen.stopOrigin = origin
    seen.stopHasWork = true
    await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: "edit src/b.ts" })
    expect(await turn($, "Edited src/b.ts.", JANITOR_PROMPT)).toBe(null)
    expectOriginScan(seen)
    expect(measureForks(seen)).toBe(1)
    expect(reviewForks(seen)).toBe(1)
  })
}

// Issue #35 (compaction case): either side's janitor evidence exempts an interrupted turn. The scanner's `janitor` origin
// exempts a turn whose captured opener is ordinary, and a captured janitor opener exempts a turn the scanner calls `ordinary`
// (after a mid-turn compaction it takes the summary as the opener). Up to 0.9.0 the second case was reviewed.
for (const origin of ["janitor", "ordinary"] as const) {
  test(`interrupt: ${origin === "janitor" ? "the janitor scanner origin exempts despite an ordinary captured opener" : "a janitor captured opener exempts despite the ordinary scanner origin"}`, async ($, on) => {
    const seen = rig(on, PASS_REPORT)
    seen.interruptOrigin = origin
    await interruptAndReview($, seen, "turn-1", origin === "janitor" ? "ordinary worker handback" : JANITOR_PROMPT)
    expectOriginScan(seen, true)
    expect(measureForks(seen)).toBe(0)
    expect(reviewForks(seen)).toBe(0)
  })
}

test("an interrupted BLOCK survives an exempt janitor Stop and is rechecked on an ordinary Stop", async ($, on) => {
  const seen = rig(on, BLOCK_REPORT)
  seen.interruptOrigin = "ordinary"
  await interruptAndReview($, seen)
  expectOriginScan(seen, true)
  expect(reviewForks(seen)).toBe(1)

  seen.stopOrigin = "janitor"
  expect(await turn($, FINAL_PROPOSAL, "ordinary worker handback")).toBe(null)
  expect(seen.displays[0] ?? "").toContain("the edit was not checked")
  expect(reviewForks(seen)).toBe(1)
  expect(measureForks(seen)).toBe(1)

  seen.stopOrigin = "ordinary"
  const block = await turn($, "Acknowledged.")
  expect(block ?? "").toContain("INTERRUPTED earlier turn found BLOCKERS")
  expect(block ?? "").toContain("the edit was not checked")
  expect(reviewForks(seen)).toBe(1)
  expect(measureForks(seen)).toBe(1)
  expect(seen.scanArgv.length).toBe(3)
  for (const argv of seen.scanArgv) expect(argv).toContain("--turn-opener-origin")
})

// Item J (owner 2026-11-29: "no true new decision is made by the janitor, ever, by design"): janitor turns stay out.
test("item J: a janitor turn with work is neither reviewed nor measured", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  await turn($, "Heartbeat handled.", "[janitor-heartbeat]\nrun the stub")
  expect(seen.forkPrompts.length).toBe(0)
})

test("item M: a measure fork that throws does not stop the review of a Stop: one MEASURE row, then the review runs", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  seen.measureFailures = 1
  expect(await turn($, "Edited src/b.ts.")).toBe(null)
  expect(reviewForks(seen)).toBe(1)
  expect(seen.forkPrompts.find((p) => p.includes("ROLE: REVIEW")) ?? "").toContain("MEASURE did not run: ")
  expect(seen.displays.join("\n")).not.toContain("NOT REVIEWED")
})

test("item M: a measure fork that throws does not stop the review of an interrupted turn", async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.measureFailures = 1
  await interruptAndReview($, seen)
  expect(reviewForks(seen)).toBe(1)
  expect(seen.rows.some((row) => row.startsWith("review-mod: review of the interrupted turn finished: PASS"))).toBe(true)
  expect(seen.rows.some((row) => row.includes("NOT REVIEWED"))).toBe(false)
})

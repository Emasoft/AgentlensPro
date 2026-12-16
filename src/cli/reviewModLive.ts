// src/cli/reviewModLive.ts — the RUN-TIME test of the review mod for the review-gate and review-supervisor command hooks (TRDD-RGF48XSW,
// card section «Stand-down contract (increment 3b)», Reader bullet). The two hooks stand down (exit 0, nothing on stdout, no gate state written) only when
// the review mod ran in the turn they judge: Claude Code records the mod output of every prompt.submit in the transcript, as a hook_additional_context
// attachment whose hookName is "prompt.submit" and whose first string starts with the mod prefix.
//
// WHY run time and not install time: Claude Code reloads the hooks of settings.json live, but (inferred, not measured) loads a mod only at session start. An
// install-time test (is the mod entry in settings.json?) removed the hooks from sessions that were already running and had no mod, and every one of them lost
// its review until a restart. A double review is the accepted failure (anything unclear: the hooks run exactly as before); a missing review is not (owner
// order 2026-09-03: the review gate is never stopped or bypassed).
//
// WHY the transcript and not a file or an env var (the v1 marker design was dropped): a marker file in the project folder keyed on an env var could be written by
// the agent under review with one command, and the gate removed its own env bypass for that reason (reviewGate.ts). The attachment is written by Claude Code
// itself, in the transcript the gate already trusts to credit reviews (same trust root as the gate own scan): forging it needs a write into the transcript or
// another installed mod, which already defeats the gate. It is not unforgeable; no bypass is left below that floor.
//
// Every line is parsed as JSON and judged by its structure, never matched as raw text: the transcript holds the exact attachment JSON inside tool results and
// assistant text (a session that read or discussed this very contract), and those lines are not attachments. Nothing here may throw, print or write.
//
// WHY the veto (TRDD-BFF6P9Z3): the attachment is written at prompt.submit, BEFORE the Stop. When the mod can neither review nor store its deferral it blocks one
// Stop with a self-review text, and that turn must NOT stand the gate down (owner order 2026-09-03: "it must NEVER BE STOPPED OR BYPASSED, no matter what").
// Measured on Claude Code 2.1.332, n=3 blocked turns, with a stand-in block text (the TRDD-BFF6P9Z3 stop-block probe, Fact 1): the block lands inside the judged
// window, after the attachment, as (A) a user row with isMeta true whose message.content is the
// string "Stop hook feedback:\n" + block text, carrying the turn promptId, and (B) a system row, subtype stop_hook_summary, with the text in hookErrors and no
// promptId. The loop therefore runs to the window end and a veto row (A or B, matched by isVeto) returns false. NOT measured live: the real selfReviewBlock
// path (a store that refuses writes); only a stand-in text with the same placement was probed.

/** The prefix of a string of the mod additional context on every prompt.submit (the mod writer requirement of the contract). */
export const REVIEW_MOD_PREFIX = "[agentlenspro-review-mod]"

/** The two keys of the mod self-review Stop block, byte-exact (agentlenspro-review-mod/hooks/register.js selfReviewBlock): a veto row holds BOTH. The retry text
 *  ("The review could not run (why); end your turn again") holds only the first and must not veto. */
export const REVIEW_MOD_VETO_KEY_1 = "[agentlenspro-review-mod] The review could not run ("
export const REVIEW_MOD_VETO_KEY_2 = "has NO harness review"

/** The reader of a bounded tail window of a transcript, one string per line, or null when it cannot be read (reviewGate.ts readTranscriptTail). */
export type TailReader = (transcriptPath: string) => string[] | null

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v !== ""

function parse(line: string): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(line)
    return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null
  } catch {
    return null // a torn or foreign line: skipped, never a reason to stand down
  }
}

/** True for the transcript entry the mod prompt.submit output is recorded as (contract, measured fact 1). */
function isModAttachment(entry: Record<string, unknown>): boolean {
  if (entry.type !== "attachment") return false
  const a = entry.attachment
  if (a === null || typeof a !== "object") return false
  const att = a as Record<string, unknown>
  if (att.type !== "hook_additional_context" || att.hookName !== "prompt.submit" || att.hookEvent !== "UserPromptSubmit") return false
  // ANY string element of the content: another mod may add its own context to the same attachment, ahead of ours.
  const strings = Array.isArray(att.content) ? att.content : [att.content]
  return strings.some(s => typeof s === "string" && s.startsWith(REVIEW_MOD_PREFIX))
}

/** The mod Stop block text of a turn it could neither review nor defer (selfReviewBlock) holds BOTH keys; its retry text holds only the first. */
const textOfBlock = (e: Record<string, unknown>): string[] => {
  if (e.type === "user" && e.isMeta === true) { // shape A: message.content is a string, or an array of blocks
    const m = e.message
    if (m === null || typeof m !== "object") return []
    const c = (m as Record<string, unknown>).content
    if (typeof c === "string") return [c]
    if (!Array.isArray(c)) return []
    return c.flatMap(b => b !== null && typeof b === "object" && (b as Record<string, unknown>).type === "text" && typeof (b as Record<string, unknown>).text === "string" ? [(b as Record<string, unknown>).text as string] : [])
  }
  if (e.type === "system" && e.subtype === "stop_hook_summary" && Array.isArray(e.hookErrors)) return e.hookErrors.filter((s): s is string => typeof s === "string") // shape B
  return []
}

/** True for a transcript entry that records a mod Stop block with the self-review text: some occurrence of KEY_1 sits at the START OF A LINE of one of its texts
 *  (the start of the text, or right after "\n": Claude Code puts "Stop hook feedback:\n" in front; the mod's own join with other texts is "\n\n" in register.js, and the
 *  engine join of SEVERAL blocking hooks is NOT measured) and
 *  KEY_2 appears anywhere from that occurrence to the END of the text.
 *  WHY the line start and not includes on the whole text: a mod BLOCK report lands in the same row shape and a review of this project quotes the self-review text
 *  inline, so includes of both keys anywhere vetoed falsely and the gate then demanded a fork that the report said not to spawn. WHY KEY_2 up to the END and not in
 *  the same line or paragraph: selfReviewBlock puts free-form text (the failure reason and the store error, which can hold a blank line) between the two keys; a
 *  same-segment test would let such a text through, and a missed veto is a bypass, while a false veto is only a double review (the accepted failure). Known
 *  remainders: a report line that itself STARTS with KEY_1 and is followed by KEY_2 still vetoes (a double review); a label added in front of the mod text on its
 *  own line, by a Claude Code version not measured, would defeat the line start (a missed veto). Judged by structure only: the keys inside assistant text or a
 *  tool_result row do not veto. */
function isVeto(entry: Record<string, unknown>): boolean {
  return textOfBlock(entry).some(t => {
    for (let i = t.indexOf(REVIEW_MOD_VETO_KEY_1); i >= 0; i = t.indexOf(REVIEW_MOD_VETO_KEY_1, i + 1)) {
      if ((i === 0 || t[i - 1] === "\n") && t.indexOf(REVIEW_MOD_VETO_KEY_2, i) >= 0) return true
    }
    return false
  })
}

/** True only when the review mod ran in the turn this hook judges and did not block that turn Stop for lack of a review. `input` is the parsed hook stdin
 *  (hook_event_name, prompt_id, transcript_path); `tail` reads the bounded tail of the MAIN transcript (Stop and SubagentStop: transcript_path, never
 *  agent_transcript_path).
 *  1. Anchor: the FIRST entry of the window whose promptId is the judged prompt id. Stop and SubagentStop (and the supervisor on Stop) judge the stdin
 *     prompt_id; the supervisor on UserPromptSubmit judges the turn that just ended: the promptId of the latest entry whose promptId differs from the stdin one.
 *  2. The window runs from the anchor to the first entry of another turn (a different promptId) or the end of the tail. Stand down iff the window holds a
 *     mod attachment (isModAttachment) and no veto row (isVeto: the mod blocked a stop with its self-review text) exists in the window or in any LATER run of
 *     the same promptId (an id can resume after rows of another turn).
 *  3. No prompt_id, anchor outside the window, unreadable transcript, anything else: false. */
export function reviewModLive(input: unknown, tail: TailReader): boolean {
  try {
    if (input === null || typeof input !== "object") return false
    const stdin = input as Record<string, unknown>
    const promptId = stdin.prompt_id
    const transcript = stdin.transcript_path
    if (!nonEmpty(promptId) || !nonEmpty(transcript)) return false
    const lines = tail(transcript)
    if (lines === null) return false
    const entries = lines.map(parse)
    const idOf = (e: Record<string, unknown> | null): string | null => (e !== null && nonEmpty(e.promptId) ? e.promptId : null)
    let judged: string | null = promptId
    if ((stdin.hook_event_name ?? stdin.hookEventName) === "UserPromptSubmit") {
      judged = null
      for (let i = entries.length - 1; i >= 0; i--) {
        const id = idOf(entries[i])
        if (id !== null && id !== promptId) { judged = id; break }
      }
      if (judged === null) return false
    }
    const anchor = entries.findIndex(e => idOf(e) === judged)
    if (anchor < 0) return false
    let sawMod = false
    // A promptId can RESUME after rows of another turn. The attachment counts only in the first run (the supervisor on UserPromptSubmit judges the turn that
    // just ended and must not count the attachment of the NEW prompt; anything later is a double review, the accepted failure), but a veto counts in EVERY run:
    // stopping the scan at the first foreign row hid a self-review block in a later run and stood the gate down on a turn nobody reviewed.
    let inJudged = true
    let firstRun = true
    let lastJudged = anchor
    for (let i = anchor + 1; i < entries.length; i++) if (idOf(entries[i]) === judged) lastJudged = i
    for (let i = anchor + 1; i < entries.length; i++) {
      const e = entries[i]
      // A row with no promptId (the attachment, a stop_hook_summary) belongs to the run it follows.
      const id = idOf(e)
      if (id !== null) {
        inJudged = id === judged
        if (!inJudged) firstRun = false
      }
      // A veto row of shape B carries no promptId, so between the anchor and the last row of the judged id it may be ours whichever run it landed in.
      if (e !== null && id === null && i < lastJudged && isVeto(e)) return false
      if (e === null || !inJudged) continue
      // No early return on the attachment: the mod block of a Stop it could not review lands AFTER it.
      if (isVeto(e)) return false
      if (firstRun && isModAttachment(e)) sawMod = true
    }
    return sawMod
  } catch {
    return false
  }
}

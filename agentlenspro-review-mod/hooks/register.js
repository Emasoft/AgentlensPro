// agentlenspro-review-mod — the HARNESS runs the adversarial review and the measurement (TRDD-KZCSO0R2).
//
// Owner requirement (2026-11-14): "make the adversarial review hook a mod so it runs automatically each
// turn without having to force the model to run it. it must be part of the harness cycle, unskippable.
// the same for the measurement."
//
// HOW. At every main-thread Stop the mod asks the shared scanner (`agentlenspro review-gate
// --json-verdict`) what the turn did. The REVIEW runs for a main turn that did work, made a decision, carries a
// proposal, states a decision in its final reply (R3, shipped off until card item R4) or names in it a design_dev draft
// it wrote (0.8.0, TRDD-IB3SE3R5 significance rule and item D; up to 0.7.15 every
// turn with a reply was reviewed), unless it only repeats actions a PASSed review already covered (R2). A
// janitor-originated turn is NEVER reviewed (owner 2026-11-14: "janitor heartbeat or chores are absolutely excluded
// from the adversarial review"). The MEASUREMENT runs immediately before every main review (0.8.0, TRDD-IB3SE3R5 item
// M, owner 2026-11-29 "Every reviewed turn"; up to 0.7.15 only on a new proposal), and never on a janitor turn. The mod
// itself runs:
//   - MEASURE: a `$.model.fork` lists the load-bearing assumptions of a new proposal, or with no proposal the
//     load-bearing claims of the final reply and of the actions of the turn (no row when there is none to check), each with
//     one read-only command; the mod runs those commands itself through `$.process.run` (argv, no shell,
//     an allowlist of read-only programs) and a second fork turns the observed output into verdicts;
//   - REVIEW: a `$.model.fork` over the whole conversation (served from the prompt cache) plus the final
//     message of the turn, the measure report and the working-tree diff the mod reads with git.
// A REVIEW verdict of BLOCK blocks the stop (`{ block }`): the model must address the findings in the
// same turn. A PASS of a new proposal blocks the stop once too, with the order to carry the proposal out (0.8.0). The
// model spawns nothing; the review cannot be skipped by the model, because the scanner fields are read WHATEVER
// review credits the turn carries.
//
// INTERRUPTED TURNS. An Esc fires no Stop (probe E1), so `turn.complete` with `isAborted` schedules the
// same review from a timer (outside the aborted event). When that review ends the user gets ONE plain row
// ($.ui.log): "review of the interrupted turn finished: PASS|BLOCK", or NOT REVIEWED when it did not finish.
// Its report and usage box are held in session state and shown in the next main-thread Stop display (heldAtom;
// a compaction in between does not drop them, 0.7.12). The findings are injected as context into the next
// prompt, and re-checked by the next Stop: an unaddressed BLOCK blocks there.
// (`$.prompt.submit` is not used: after an abort with no user input it is dropped, probe E6.)
//
// LIMITS (0.8.0, TRDD-IB3SE3R5; issue #49). No round cap on a main turn or a subagent turn, and NO deferral: a turn is reviewed at its own stop or
// marked NOT REVIEWED. A review that fails is retried once on the same stop when the hook budget leaves room (a fork
// already retries an API error once); a turn still not reviewed is blocked ONCE with the no-harness-review text, which
// lets an agentlenspro gate with the veto (TRDD-BFF6P9Z3) run for it. After CONTINUATION_LIMIT stops in a row with no
// tool call nothing is handed back. The fork has no tools: it reviews what the conversation and the diff show it.
// USAGE. The token usage and the deduced cost of every model call the mod makes are shown to the user in the usage box; since
// 0.9.0 (TRDD-G5ZEU0NL, owner 2026-12-15) every text the mod hands to the model also ends with its [REVIEW-MOD-USAGE] lines
// (usageLines), so the session transcript records them; the box itself is never handed to the model.
// USAGE BOX (0.7.6, owner 2026-11-15): two sections of three rows each (cache bar, token breakdown, cost), every cost for ONE turn, no session total:
// "turn under review" (the previous main or subagent turn, summed from the turn.step requests it made; option show_reviewed_turn) and
// "review turn" (the sum of every model call this Stop made). The price of a cache write the API did not split by TTL follows the hook
// event: Stop and an interrupted main turn = main = 1h; SubagentStop and every call the mod makes = subagent = 5m (callCostUsd).
// DISPLAY (0.5.0). At a Stop the user-only rows (every report, PASS and BLOCK, the usage table, failures) are written in
// ANSI colour to a per-session temp file under <cwd>/.claude/tmp/ (0.5.1) that the plugin's Stop command hook
// (hooks/show.py) prints as a systemMessage, which the model never receives (see USER DISPLAY); the review therefore
// runs before next(e). An interrupted turn fires no Stop: it prints ONE plain $.ui.log row (a log row is dim and turns ESC
// into U+FFFD; see REPORT LAYOUT), and its report and usage box wait in session state for the next Stop display (heldAtom).
// DELIVERY TO THE MODEL (0.5.2, owner 2026-11-14: "only the token counts must be restricted to the user view with
// systemMessage! the adversarial review instead must be injected in the context and visible by both the agent and the
// user!"). The coloured display is the user's copy only. The model gets every report RAW: a BLOCK through the block
// string at once; a PASS, and an interrupted turn's review, through the one store (pendingAtom) that the next
// prompt.submit injects as context, once; a NOT REVIEWED note likewise (0.8.0, TRDD-IB3SE3R5: the deferral line of 0.7.13
// is gone); the PASS of a new proposal and the no-harness-review text, through the block string. The usage table never
// reaches the model.
// SUBAGENTS (0.6.0, owner 2026-11-14: "subagents must have their fork adversarial review and measure report too at the end
// of each turn, so they too must print the systemMessage"; "only the token counts must be restricted to the user view
// with systemMessage!!! the adversarial review instead must be injected in the context and visible by both the agent and
// the user!!"; "you don't want the subagent stop adversarial review to be triggered on the very adversarial review
// subagent turn stop. that would become an infinite recursion of reviews. be careful."; "once it is been printed on
// screen, it can be deleted."). A typed subagent's turn (Agent-tool forks included) is reviewed with $.model.complete on
// the pinned COMPLETION_MODEL over that agent's own messages, measuring when its last message carries the proposal line.
// An agent that ends with text is reviewed at classic.SubagentStop: a report with a BLOCKER or SHOULD-FIX holds it (it continues
// and reads "Stop hook feedback"). An agent that reports with SubagentHandback is reviewed at that tool call (tool.call):
// a report with a BLOCKER or SHOULD-FIX refuses the call, the agent reads it as the tool's error and can fix or reject each finding,
// and its revised handback is reviewed again (the engine discards a SubagentStop block after a turn that ended on a tool
// result, measured live, so the stop is too late for it). Every new state of the turn is reviewed and held or refused while
// such a finding remains: no round cap (issue #49); a state with nothing new since its last review is not reviewed again.
// Issue #36: a stop to wait for background work the agent started itself (ownLiveWork) is reviewed but not held, because the
// harness resumes the agent when that work ends; its findings go to the parent and its next stop is reviewed as usual. Each
// such task exempts ONE stop (one-shot): a later stop while only work it already waited on still runs is held as usual.
// A clean PASS or a NIT-only PASS does not hold it (TRDD-U38HC114). A review that cannot run (a failed model call, messages
// that cannot be read, no review slot) never holds it: the parent is told the turn was NOT reviewed. A failure of the gate
// hook itself (a throw or an overrun, TRDD-3NSOOE3F) blocks the stop once or refuses the handback once per agent turn, and
// the handback called again after that refusal is reviewed as usual.
// Every report, and a note for every turn it did not review, also goes to the parent's next prompt.submit. The coloured
// copy goes to <cwd>/.claude/tmp/agentlenspro-review-mod/<session_id>__<agent_id>.txt, which show.py, registered on
// SubagentStop too, prints in that subagent's view and deletes. Reviews are completions, which fire no SubagentStop, so a
// review cannot start another. Four recursion guards keep a main review's own fork from being reviewed (measured each
// alone, test061/alone.mjs: (a) and (c) alone stop it; (b) alone stops it while the fork call is open, which is when its
// SubagentStop fires; (d), a per-agent round cap until issue #49 removed it, alone bounded it to 2 reviews): (a) no agent
// id, agent_type "" (every $.model.fork), a loop $.agent.list() does not name (at a handback) or a janitor agent;
// (b) reentrancy: a stop of an unlisted loop while any review calls the model; (c) a report-shaped last message or
// a ROLE: REVIEW/MEASURE prompt; (d) MAX_CONCURRENT_SUBAGENT_REVIEWS review slots
// (a FIFO wait, handed to the parent after SLOT_WAIT_MS). See SUBAGENT REVIEW.

import { atom, read, update } from "claude-code"

// TRDD-IB3SE3R5 (owner 2026-11-29: "Review again, no cap"): a MAIN turn has no round cap; every stop that needs a review gets
// its own immediate fork review, because a review deferred to a later stop loses the warm cache the fork reads ("either is
// done or not done"). Issue #49 (owner: "none of such limits should exist") removed the subagent cap too (SUBAGENT_MAX_ROUNDS
// = 2 up to 0.8.1): every new state of a subagent's turn is reviewed (gateSubagentTurn).
// TRDD-IB3SE3R5 spec (4): Claude Code ends a run of stop-hook continuations at 8 in a row (every stop hook counts; a tool
// call resets the count). After 6 consecutive main stops with no tool call between (margin 2) this mod hands nothing back:
// the report waits for the next prompt and the user is told (quietStops, classic.Stop, turn.step). Measured live 2026-11-29 on
// 2.1.332 with a hook that always blocks: 9 Stop hook runs, 8 continuations, the 9th block overridden ("blocked the turn from
// ending 9 consecutive times"; CLAUDE_CODE_STOP_HOOK_BLOCK_CAP raises it), so a block on that stop would be lost.
const CONTINUATION_LIMIT = 6
// TRDD-IB3SE3R5 spec (1): a failed main review is retried ONCE on the same stop, never deferred. Read before choosing: the own
// time limit of a mod hook is 10 s and excludes time inside a mods API call (mods reference, Limits; NextBudget.remainingMs
// "stands still while a next or $ call is in flight"); $.model.fork takes no timeout (ModelForkRequest has prompt and
// effort only); no whole-dispatch bound of classic.Stop is documented. So a retry costs the hook almost none of its budget.
// It runs only while next.budget.remainingMs is at least this much, the stop is not abandoned (next.signal), and the
// budget can be read at all (reviewAtStop, noRetry).
const RETRY_MIN_MS = 2000
// The model of every $.model.complete this mod makes (a subagent review or measurement, an interrupted-turn fallback):
// the full id, never the alias "sonnet". WHY: a completion result does not name the model an alias resolved to, so the
// usage table could only print "rate unknown for sonnet"; with the full id lookupRates prices it. claude-sonnet-5-5 has its
// own RATES row (read $0.10/MTok; it used to prefix-fall to the claude-sonnet-5 row, whose $0.20 read is 2x high for it).
const COMPLETION_MODEL = "claude-sonnet-5-5"
// The output cap (maxTokens) of every $.model.complete this mod makes: the subagent review and measurement (complete) and the
// interrupted-turn fallback. ONE constant, because the cut check (verdictOf) compares the answer with the cap its call passed.
// 10000 by owner order 2026-11-28 ("put it at 10000", TRDD-14468RRX), replacing 4000. Left out, the host default would be 1024,
// which cuts a review short. The host allows up to 64000 or the model's output limit (claude-sonnet-5-5: 128K), whichever is
// lower. The reply is not streamed: the subagent call's 300 s timeoutMs bounds how long a long answer may take; the
// interrupted-turn fallback passes none, so only the provider's own limit (10 min, mods docs) bounds it.
const COMPLETION_MAX_TOKENS = 10000
const DIFF_MAX = 40000
const OBS_MAX = 4000
const MAX_ASSUMPTIONS = 8

// The ONE store of what the model has not been shown yet (0.5.2): `{ text, block, injected, at }`. It holds a Stop review
// that PASSED, an interrupted turn review and the NOT REVIEWED notes (RAW, never the usage table); prompt.submit is its one
// injection point. Session state, so a module reload does not lose it. 0.8.0 (TRDD-IB3SE3R5): no debt fields, nothing is
// deferred to a later stop.
const pendingAtom = atom({ plugin: "agentlenspro-review-mod", key: "pendingReview" }, null)
// The head of that injection: the agent must know it is the harness review of its own previous turn, and what to do.
// 0.6.0: the same store also carries the reviews of SUBAGENT turns, each tagged "subagent <type> <id>" in its report header.
const REVIEW_HEAD = "[agentlenspro-review-mod] A harness adversarial review follows (the user sees it too): untagged reviews your PREVIOUS turn (\"interrupted turn\" = the user cut it short), \"subagent <type> <id>\" reviews that subagent's turn (its header says whether the subagent was blocked or held, or its handback refused, with those findings; a subagent is reviewed again at each revised stop or handback), and a note says when a turn was not reviewed. Address every BLOCKER first, apply each finding or state why you reject it, and do not spawn a review fork."
// TRDD-RGF48XSW, increment 3b: the agentlenspro review-gate and review-supervisor settings hooks stand down for a turn only
// when the main transcript shows, after that turn's prompt entry, the context this mod's prompt.submit added, known by a
// string of it that starts with "[agentlenspro-review-mod]". So EVERY prompt.submit adds context (queued prompts too: they
// fire at queue time): the report when there is one, else this line. It is written by this hooks module
// only, never by a command hook (hooks/show.py): a command hook still runs when this module failed to register, and a line
// written then would stand the gate down in a session whose review never runs. Every prompt carries it, so it is short. It
// says only that the mod is loaded, never that a turn was reviewed or passed: it also follows exempt, not reviewed and still
// running reviews. One word follows the prefix because a bare tag tells the model nothing.
const LIVE_LINE = "[agentlenspro-review-mod] active"
// False from the first statement of register() until its last one (TRDD-RGF48XSW): prompt.submit adds nothing while it is
// false, so neither the line nor a report (which carries the same prefix) tells the agentlenspro gate that a review runs
// when the Stop or SubagentStop review was never registered.
let engineRegistered = false
// The main conversation's transcript path and cwd, from classic.* payloads (turn.complete carries neither).
const sessionAtom = atom({ plugin: "agentlenspro-review-mod", key: "lastSession" }, null)

// Review rounds in the current main turn: a label for the review prompt and the status line only, NO cap (TRDD-IB3SE3R5,
// owner: "Review again, no cap"). Reset at turn.complete.
let roundsThisTurn = 0
// The main turn that already got its no-harness-review block (selfReviewBlock; TRDD-BFF6P9Z3 veto path, TRDD-IB3SE3R5
// spec 2), by its prompt id, or NO_PROMPT_ID when its Stop carried none; null when none did since the last turn.complete.
// A turn this mod could not review is blocked ONCE with that text, and its later failed stops go through. A Stop with
// another prompt id is another turn and gets its own block, even when no turn.complete came between. Reset at
// turn.complete, never at UserPromptSubmit (a key never reset would let every later turn through when no id is given).
const NO_PROMPT_ID = "(no prompt_id)"
let vetoBlockFor = null
// Such blocks since the last turn.complete: the bound that does not rest on the prompt id. At VETO_BLOCK_MAX every such
// stop goes through until turn.complete resets the count, so a prompt id that changed on every stop cannot loop.
const VETO_BLOCK_MAX = 2
let vetoBlocks = 0
// TRDD-3NSOOE3F: the main Stop in flight, for the .catch of classic.Stop (caughtStop): { turnKey, quiet, decided, mine }. Set
// synchronously at the start of the hook, `decided` and `mine` once reviewAtStop returned the block text of this stop (or
// null), cleared when the hook returns. A hook that fails after deciding lost an answer it had: the catch hands it back.
let stopInFlight = null
// Consecutive main stops of this turn with no main-loop tool call between them (TRDD-IB3SE3R5 spec 4): set to 0 by a
// main turn.step whose response asks for a tool, by turn.complete and by a Stop of another prompt id; raised by every
// main classic.Stop, janitor turns too (Claude Code counts every stop-hook continuation). A stop that finds it at
// CONTINUATION_LIMIT hands nothing back. lastStopTurnKey is the prompt id of the last main Stop.
let quietStops = 0
let lastStopTurnKey = null
// The proposal this turn was already told to carry out (TRDD-IB3SE3R5 spec 3): { turnKey, hash } or null; hash is
// proposalHash of the final message that carried it, or null when the proposal was only in the scan. turnKey makes it a
// per-turn flag that a new prompt id ends ("reset at the next prompt"); it is also reset at turn.complete, never at
// classic.UserPromptSubmit, which may fire on a Stop-block continuation and would let the same proposal continue again.
let continuedFor = null
// The LATEST main-thread prompt (classic.UserPromptSubmit). R3 reads it to tell a line that quotes the user from a decision of
// the agent (stripNonProse). It is not always the turn's opener: the event fires too for a background-task notification, a
// subagent report or a peer message delivered into a running turn, so the janitor exemption reads turnOpener (issue #35).
let turnPrompt = null
// The proposal marker line, mirrored from src/cli/reviewGateTriggers.ts PROPOSAL_LINE (bold or heading prefix, any dash).
const PROPOSAL_LINE = /^[ \t]*(?:\*\*|#{1,6}[ \t]*)?PROPOSAL FOR ACTION [-–—] PLEASE REVIEW\b/m
// Owner 2026-11-14: "janitor turn must never be reviewved no matter what it says" and "janitor heartbeat or
// chores are absolutely excluded from the adversarial review". A turn opened by a janitor bracket tag
// ([janitor-heartbeat], [janitor-resume], ...) or a janitor slash command/skill is NEVER reviewed, whatever it
// wrote or proposed; classic.Stop returns before measuring or reviewing and leaves a pending BLOCK in place. Janitor
// subagents (memory/repair/security chores) are already excluded because classic.Stop returns on e.agent_id.
const JANITOR_PROMPT = /^\s*(?:\[janitor-[a-z-]+\]|\/janitor-|\/ai-maestro-janitor:janitor-)|<command-name>\/(?:ai-maestro-janitor:)?janitor-|<command-message>(?:ai-maestro-janitor:)?janitor-/
function isJanitorPrompt(prompt) {
  return typeof prompt === "string" && JANITOR_PROMPT.test(prompt)
}
// Issue #35 (TRDD-BK16S9QA): a turn is a janitor turn when the scanner's origin, read from the turn's own start entry in the
// transcript, says so, OR when the opener this module recorded (turnOpener below) is a janitor prompt; never the latest
// prompt: up to 0.8.3 that was turnPrompt, so a heartbeat turn that got a notification delivered into it read as an ordinary
// turn and was reviewed. Up to 0.9.0 the opener decided only where the scanner reported no origin; but after a mid-turn
// auto-compaction the scanner takes the compaction summary as the opener and reports `ordinary` for a heartbeat turn (issue #35,
// comment of 2026-12-13), and the global rule says a janitor turn is never reviewed, "no matter what it says" (owner 2026-11-14).
// The recorded opener is the prompt that opened THIS turn: a delivery into a running turn never replaces it, turn.complete
// closes it, and a closed or failed-to-close opener reads as none (recordOpener, closeOpener, readOpener). A missing opener is
// never proof of a janitor turn. What remains (not measured live): a module that misses a turn.complete keeps a janitor
// opener open, and the next turn it does not see open would be exempt too.
function isJanitorTurn(scan, opener) {
  return scan.origin === "janitor" || isJanitorPrompt(opener)
}
// The prompt that OPENED the current main turn, in session state: { text, closed }, or null before the first prompt. A reload
// of this module between the opening prompt and the Stop keeps it; $.state resets on /clear, /resume and /branch. Written by
// recordOpener and closeOpener only. turnOpener mirrors its text for the synchronous .catch of classic.Stop (caughtStop); it is
// filled from the state at every main Stop and turn.complete (readOpener) and at session.start, which fires after a reload.
const openerAtom = atom({ plugin: "agentlenspro-review-mod", key: "turnOpener" }, null)
let turnOpener = null
// classic.UserPromptSubmit of the main thread (fromTurnStart false) and turn.start of the main loop (true). Decided inside
// update, on the state, never on the mirror, so a reload followed by a delivery cannot lift the exemption.
// - Nothing replaces an OPEN opener: a prompt delivered into a running turn or typed over it fires classic.UserPromptSubmit
//   (and no turn.start: "a delivery reaches the model inside a running turn"), and leaves the opener as it is.
// - A prompt opens the turn when none is open: none recorded yet, or turn.complete closed the last one (closeOpener).
// - turn.start does the same, for the turn opened by a prompt typed over the last one, whose classic.UserPromptSubmit fired
//   while that turn ran. With text "" ("a turn started without a typed prompt, e.g. a continuation") it opens nothing: a
//   closed opener stays closed, so a turn that starts with no text and no classic.UserPromptSubmit after a janitor turn has
//   no opener and is never exempted by that janitor turn (review of the fix: reopening it would exempt that turn unseen).
// - An opener whose close failed (closeFailed) counts as closed, so the next prompt replaces it and it decides nothing.
async function recordOpener($, text, fromTurnStart) {
  let now = null
  await update($, openerAtom, (prev) => {
    const open = prev && !prev.closed && !closeFailed
    if (open) now = prev
    else if (fromTurnStart && text === "") now = prev ? { text: prev.text, closed: true } : null
    else now = { text, closed: false }
    return now
  })
  closeFailed = false
  turnOpener = now && !now.closed ? now.text : null
}
// True from a main turn.complete until its close is written: a close that failed leaves the state open, and without this
// every later prompt would be ignored and that turn's opener would decide them all until /clear (review of the fix). In
// module memory: a reload in that window loses it, and the state then stands as written.
let closeFailed = false
// turn.complete of the main loop: the turn is over, so the next opening prompt may replace the opener. A closed opener is no
// opener for anything: the mirror is cleared and readOpener hands out null for it, so a turn whose opening event this module
// missed has no opener, and a missing opener is never proof of a janitor turn (the review of an interrupted turn read the
// text before this, at turn.complete).
async function closeOpener($) {
  closeFailed = true
  // The mirror is cleared even when the write fails: a later read takes the state as it stands, closeFailed included.
  try {
    await update($, openerAtom, (prev) => (prev && !prev.closed ? { text: prev.text, closed: true } : prev))
    closeFailed = false
  } finally { turnOpener = null }
}
// The text of the OPEN opener from the state, into the mirror (null when none is open, or its close failed); the mirror when
// the state cannot be read (a `$` with no $.state). Never throws.
async function readOpener($) {
  try {
    const v = await read($, openerAtom)
    turnOpener = v && !v.closed && !closeFailed ? v.text : null
  } catch { /* the mirror stands */ }
  return turnOpener
}
// TRDD-IB3SE3R5 significance rule (owner 2026-11-29: "if the turn only contains answers to user questions, and not actual
// decisions or proposals or changes to the codebase, it should not trigger the review"; "any new decision, either planned,
// proposed, or actually implemented, must trigger the fork"): token-free. A turn is reviewed when the scanner reports work
// or a decision, when it has a proposal, or when its final reply states a decision in words (R3, `phrase`). A non-empty
// reply alone no longer triggers a review (up to 0.7.15 it did, so every answer turn cost a fork). Janitor turns never get
// here (classic.Stop returns first); a turn opened by another agent message with none of the four is therefore not
// reviewed, as before, and one with any of them is.
// TRDD-IB3SE3R5 item D (card commit 04f15615): `draft` is true when the turn wrote design_dev drafts and its final reply names
// one of them (draftsNamed): the agent shows the user a choice, which is a decision point, so the turn is reviewed.
function shouldReview({ work, proposal, decision, phrase = null, draft = false }) {
  return !!(work || proposal || decision || phrase || draft)
}

// ── R3: a decision stated in the final reply (TRDD-IB3SE3R5) ──────────────────────────────────────────
// A new decision may live only in the words of the reply ("from now on I ..."): a phrase list over the PROSE of the final
// message. DECISION_PHRASE_CHECK switches the check: the main agent measures the list on a hand-labelled sample of
// past replies (card item R4) before release and may drop it. The list is the card text, unchanged: a variant added here
// would ship unmeasured.
// OFF until card item R4 is measured (TRDD-IB3SE3R5, main agent 2026-11-29): a live probe reviewed an answer-only reply
// only because it said "`fastedit create` instead of Write" (scanner: no work, no proposal), which the significance rule
// forbids. With the check off a phrase never makes a turn reviewable.
const DECISION_PHRASE_CHECK = false
// The plugin option decision_phrase_check (plugin.json userConfig, default false) turns the check on, read in register().
// It is how the tests of R3 run the check (test options), and lets the owner switch it on for the R4 measurement without a
// code change. Of the two other channels tried, neither a global nor an exported setter set in a test file reached the copy of this module the test kit
// runs (measured 2026-11-29 with a throwaway mod: both read false), so the tests use test options.
let phraseCheckOption = false
function phraseCheckOn() {
  return DECISION_PHRASE_CHECK || phraseCheckOption
}
const DECISION_PHRASES = [/\bfrom now on\b/i, /\binstead of\b/i, /\bnew procedure\b/i, /\bI decided\b/i, /\bI will change\b/i, /\bchange of plan\b/i]
// A Plan or Decision heading: a markdown heading, or a line opening with a bold label, whose text starts with that word.
const DECISION_HEADING = /^[ \t]{0,3}(?:#{1,6}[ \t]+|\*\*[ \t]*)(?:plan|decision)s?\b/im
// The prose of a final reply, for R3: fenced code blocks, inline code spans, quoted lines (starting with ">") and lines that
// quote the user (a double-quoted span of 8 or more characters found in the prompt of the turn) are removed, so a phrase
// the reply only shows, cites or quotes is not read as a decision of the agent.
// keepInlineCode (TRDD-IB3SE3R5 item D): the draft-naming check keeps inline code spans, since a reply names a file path in
// backticks as a rule; a fenced block, a quoted line or a line quoting the user still names nothing.
function stripNonProse(text, prompt, keepInlineCode = false) {
  if (typeof text !== "string") return ""
  const asked = typeof prompt === "string" ? prompt : ""
  const kept = []
  let fence = null
  for (const line of text.split(/\r?\n/)) {
    const f = /^[ \t]*(`{3,}|~{3,})/.exec(line)
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null
      continue
    }
    if (f) { fence = f[1]; continue }
    if (/^[ \t]*>/.test(line)) continue
    if (quotesUser(line, asked)) continue
    kept.push(keepInlineCode ? line : line.replace(/(`+)[^`]*?\1/g, ""))
  }
  return kept.join("\n")
}
function quotesUser(line, asked) {
  if (asked === "") return false
  for (const m of line.matchAll(/["“]([^"“”]{8,})["”]/g)) if (asked.includes(m[1].trim())) return true
  return false
}
// The decision phrase or heading the prose of `text` carries, or null. Exported, with stripNonProse, for the R4 measurement.
export function decisionPhrase(text, prompt) {
  const prose = stripNonProse(text, prompt)
  if (prose.trim() === "") return null
  for (const re of DECISION_PHRASES) { const m = re.exec(prose); if (m) return m[0] }
  const h = DECISION_HEADING.exec(prose)
  return h ? h[0].trim() : null
}

// ── R2: a turn that only repeats reviewed actions (TRDD-IB3SE3R5) ─────────────────────────────────────
// Owner 2026-11-29: "If no new decision is made, but they are the old decisions repeating themselves, no fork is needed."
// The fingerprints (tool + argv + target, as the scanner gives them in its `actions` array) of the consequential actions of
// every main turn whose review PASSED. Never written from a BLOCK round, a NOT REVIEWED turn or a report held at the
// continuation limit. Kept in this module, so a reload empties it (that only costs reviews); emptied when /clear, /resume
// or /branch leave the conversation (classic.SessionStart, LEAVING_COMMAND). An installed agentlenspro with no `actions`
// never lets a turn be skipped as repeated.
const actionCache = new Set()
const ACTION_CACHE_MAX = 500
// A fingerprint longer than this is not kept, so that action is reviewed every time (no hash, so no collision can skip one).
const FINGERPRINT_MAX = 4000
// What may repeat (card, design-folder rule of 2026-11-29: R2 "covers only identical memgrep writes and identical chores"): a
// memgrep write, class work, and nothing else. A chore never makes a turn reviewable, so it is not counted at all
// (consequentialActions). So every other action is never a repeat, whatever the cache holds: file edits and new files,
// free-text tools (SendMessage, Agent, AskUserQuestion, CronCreate, Artifact), outward and destructive actions, git add and
// git commit (card commit 30bd6ed9: a commit argv holds its message, not the content it records), every write to a design/
// tree (class design: trddgrep, prrdgrep and specgrep writes included, card commit 0edb825a), decisions, and any class this
// mod does not know. An allowlist, not a list of exclusions: a new kind of action is reviewed by default.
const REPEATABLE_PROGRAMS = new Set(["memgrep"])
// The consequential actions of a verdict: every entry but the chores and the drafts; null when the verdict has no actions array.
function consequentialActions(scan) {
  if (!Array.isArray(scan.actions)) return null
  // A draft (a write under design_dev/, class draft) is no reason to review either (design_dev rule item 2), so it is left out
  // with the chores: it neither blocks a repeat skip nor joins the cache.
  return scan.actions.filter((a) => a !== null && typeof a === "object" && a.class !== "chore" && a.class !== "draft")
}
function mayRepeat(a) {
  if (a.class !== "work" || !Array.isArray(a.argv) || a.argv.length === 0) return false
  return REPEATABLE_PROGRAMS.has(String(a.argv[0]).split("/").pop())
}
const fingerprint = (a) => JSON.stringify([a.tool ?? null, a.argv ?? null, a.target ?? null])
// True when the turn only repeats reviewed actions: at least one consequential action, every one of a kind that may repeat
// and already in the cache, and no proposal, no decision phrase and no named draft.
function repeatsReviewedActions(scan, phrase, draft = false) {
  // A turn whose reply names its drafts (item D) shows the user a choice: never a repeat (TRDD-IB3SE3R5).
  if (scan.proposal || phrase || draft) return false
  const acts = consequentialActions(scan)
  if (acts === null || acts.length === 0) return false
  return acts.every((a) => mayRepeat(a) && actionCache.has(fingerprint(a)))
}
// After a review that PASSED: the repeatable consequential actions of the turn join the cache, the oldest dropped past
// ACTION_CACHE_MAX.
function rememberActions(scan) {
  const acts = consequentialActions(scan)
  if (acts === null) return
  for (const a of acts) {
    if (!mayRepeat(a)) continue
    const fp = fingerprint(a)
    if (fp.length > FINGERPRINT_MAX) continue
    actionCache.delete(fp)
    actionCache.add(fp)
    if (actionCache.size > ACTION_CACHE_MAX) actionCache.delete(actionCache.values().next().value)
  }
}

// The turn-relative line indexes of the work and proposal the last review covered. A Stop that another hook
// blocked fires again with the SAME work; re-reviewing it would bill a whole-context fork per block (up to
// the continuation limit of Claude Code). Reset at turn.complete.
let reviewedMark = { work: -1, proposal: -1, msg: null }

const errText = (err) => (err && err.message ? err.message : String(err))

// ── USAGE / COST (pure part; shown to the user only, through $.ui.log) ───────────────────────────
// The terminal draws ONE $.ui.log call as ONE row and renders a newline inside it as a garbage character, so every
// log text that can hold a newline goes through logLines: one call per line, an empty line as a single space.
// `options` is $.ui.log own (`{ to: "debug" }` keeps the text off screen).
function logLines($, text, options) {
  for (const line of String(text).split(/\r?\n/)) $.ui.log(line === "" ? " " : line, options)
}

// RATES mirrored from src/shared/pricing.ts (PRICING_LAST_UPDATED 2026-11-15); update together. USD per MTok:
// i input, r cache read, w cache write at the 5-minute TTL, o output. The 1-hour write rate is derived as
// pricing.ts cacheWrite1hRate does (2x input when the 5m write has the 1.25x shape; an explicit cacheWrite1hPerMTok
// wins), EXCEPT that a manual override which leaves the cache-write price alone keeps the bundled 1-hour price
// (pricing.ts re-derives it from the overridden input; that shared-code gap is a known limit recorded on TRDD-JD8XGKDL). `above` is
// pricing.ts own whole-request surcharge step: once input + cache read + cache write exceeds `over`, EVERY bucket bills at it.
const RATES = {
  "claude-opus-4-8": { i: 5, r: 0.5, w: 6.25, o: 25 },
  "claude-opus-4-8-fast": { i: 10, r: 1, w: 12.5, o: 50 },
  "claude-opus-5": { i: 5, r: 0.5, w: 6.25, o: 25 },
  "claude-opus-5-fast": { i: 10, r: 1, w: 12.5, o: 50 },
  "claude-opus-5-5": { i: 4, r: 0.2, w: 5, o: 20 },
  "claude-opus-5-5-fast": { i: 8, r: 0.4, w: 10, o: 40 },
  "claude-sonnet-5": { i: 2, r: 0.2, w: 2.5, o: 10 },
  "claude-sonnet-5-5": { i: 2, r: 0.1, w: 2.5, o: 10 },
  "claude-haiku-5-5": { i: 0.1, r: 0.01, w: 0.125, o: 0.5, above: { over: 100000, i: 0.5, r: 0.05, w: 0.625, o: 2.5 } },
  "claude-fable-5": { i: 10, r: 1, w: 12.5, o: 50 },
  "claude-fable-5-1": { i: 10, r: 0.25, w: 12.5, o: 50 },
  "claude-mythos-5": { i: 10, r: 1, w: 12.5, o: 50 },
  "claude-mythos-5-1": { i: 10, r: 0.25, w: 12.5, o: 50 },
}

// pricing.ts lookupRates: exact key, else the LONGEST key the id starts with; no match = null (never a guess).
// A trailing [1m] and a date suffix are stripped first (normalizeRateId).
// The id a rate table is keyed by: lowercase, with a trailing [1m] and a date suffix stripped (the same
// normalization src/shared/pricing.ts normalizeModelId does, plus the [1m] tag the harness appends).
function normalizeRateId(modelId) {
  return String(modelId).toLowerCase().replace(/\[[^\]]*\]$/, "").replace(/-\d{4}-\d{2}-\d{2}$/, "").replace(/-\d{8}$/, "").trim()
}

// pricing.ts lookupRates exact-then-longest-prefix match over ONE table; no match = null (never a guess).
function lookupIn(table, id) {
  if (!table || !id) return null
  if (table[id]) return table[id]
  let best = null
  for (const key of Object.keys(table)) if (id.startsWith(key) && (best === null || key.length > best.length)) best = key
  return best ? table[best] : null
}

// The highest versioned sibling of a `-latest` alias in a table (src/shared/pricing.ts resolveLatestAlias).
// WHY: a gateway advertises `subq-savant-latest` so a client never pins a version, while rates are stored
// per version (`subq-savant-1.4`); a prefix match cannot bridge the two, so the newest alias would price at
// $0. Segments split on "." and "-" compare NUMERICALLY when both parse (1.10 > 1.4), else as strings.
function resolveLatest(table, id) {
  if (!id || !id.endsWith("-latest")) return null
  const prefix = `${id.slice(0, -"-latest".length)}-`
  const segs = (s) => s.split(/[.-]/)
  const cmp = (a, b) => {
    for (let k = 0; k < Math.max(a.length, b.length); k++) {
      const x = a[k] ?? "", y = b[k] ?? ""
      const nx = Number(x), ny = Number(y)
      if (x !== "" && y !== "" && Number.isFinite(nx) && Number.isFinite(ny)) { if (nx !== ny) return nx - ny }
      else if (x !== y) return x < y ? -1 : 1
    }
    return 0
  }
  let best = null, bestSegs = null
  for (const key of Object.keys(table)) {
    if (!key.startsWith(prefix) || key.length === prefix.length) continue
    const s = segs(key.slice(prefix.length))
    if (bestSegs === null || cmp(s, bestSegs) > 0) { best = key; bestSegs = s }
  }
  return best ? table[best] : null
}

const validPrice = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0
const price = (v) => validPrice(v) ? v : undefined
const shortRateId = (id) => id.slice(id.lastIndexOf("/") + 1)
const emptyRates = () => Object.create(null)

// Match the collector ID grammar before normalization; no empty or non-ASCII segments.
const validFeedId = (id) => typeof id === "string" && id.split("/").every((s) => /^[A-Za-z0-9]/.test(s) && !/[^A-Za-z0-9._-]/.test(s))
const hasOffer = (offer) => validPrice(offer?.input) && validPrice(offer?.output)
function modelRates(doc) {
  const qualified = emptyRates(), short = emptyRates(), officialIds = new Set()
  const add = (rows, key, rate) => {
    const prev = rows[key]
    if (prev === undefined) rows[key] = rate
    else if (prev && (prev.i !== rate.i || prev.o !== rate.o || prev.r !== rate.r || prev.w !== rate.w)) rows[key] = null
  }
  for (const row of Array.isArray(doc?.models) ? doc.models : []) {
    if (!validFeedId(row?.id)) continue
    const official = hasOffer(row.official)
    const offer = official ? row.official : row.reference
    if (!hasOffer(offer)) continue
    const key = normalizeRateId(row.id), shortKey = shortRateId(key)
    const rate = { i: offer.input, o: offer.output, r: price(offer.cacheRead), w: price(offer.cacheWrite), feed: true }
    if (key.includes("/")) add(qualified, key, rate)
    // Shared short IDs are usable only when every valid offer agrees, independent of feed order.
    add(short, shortKey, rate)
    if (official) { officialIds.add(key); officialIds.add(shortKey) }
  }
  return { rates: Object.assign(qualified, short), officialIds }
}

function manualPricing(doc) {
  const rates = emptyRates()
  const fields = { i: "inputPerMTok", o: "outputPerMTok", r: "cacheReadPerMTok", w: "cacheWritePerMTok", w1h: "cacheWrite1hPerMTok" }
  for (const [id, row] of Object.entries(doc?.rates ?? {})) {
    const key = normalizeRateId(id)
    if (!key) continue
    const base = Object.hasOwn(RATES, key) ? RATES[key] : undefined
    const patch = {}
    for (const [bucket, field] of Object.entries(fields)) {
      const value = row?.[field]
      if (validPrice(value)) patch[bucket] = value
    }
    if (!Object.keys(patch).length || (!base && (patch.i === undefined || patch.o === undefined))) continue
    // Only supplied rates override bundled fields; omitted cache prices and the above tier survive.
    // Named merged, not row: a block-scoped row here would put the loop variable read above in its dead zone.
    const merged = { ...base, ...patch }
    // An override that leaves the cache-write price alone keeps the bundled 1-hour price too:
    // write1hRate would otherwise re-derive it from the overridden input and lose the 2x tier.
    if (base && patch.w === undefined && patch.w1h === undefined) merged.w1h = write1hRate(base)
    rates[key] = merged
  }
  return { rates, aliases: doc?.aliases }
}

const MAX_READ_BYTES = 4 * 1024 * 1024 // Mods API per-read limit.
const MAX_PRICE_BYTES = 2 * MAX_READ_BYTES // Collector MAX_BODY_BYTES (pricing_feed.rs).
const modelsCache = { identity: null, value: null }, manualCache = { identity: null, value: null }
async function readPricingSnapshot($, dir, name, cache, parse) {
  try {
    if (dir !== null) {
      const file = `${dir}/${name}`
      const statIdentity = (st) => st?.kind === "file" && st.size > 0 && st.size <= MAX_PRICE_BYTES
        ? JSON.stringify([file, st.size, st.mtimeMs, st.version]) : null
      const st = await $.fs.stat(file, { resolve: false })
      const identity = statIdentity(st)
      if (identity !== null) {
        if (cache.identity === identity) return cache.value
        // Decode once: a byte range may cut a UTF-8 character, and the mod decoder need not stream.
        let text
        if (st.size < MAX_READ_BYTES) text = await $.fs.read(file, { length: st.size + 1 })
        else {
          const bytes = async (offset) => Uint8Array.fromBase64((await $.fs.read(file, { as: "bytes", offset, length: MAX_READ_BYTES })).base64)
          const first = await bytes(0), last = await bytes(MAX_READ_BYTES)
          if (first.length !== MAX_READ_BYTES || first.length + last.length !== st.size) throw new Error("incomplete pricing snapshot")
          const data = new Uint8Array(st.size)
          data.set(first); data.set(last, first.length)
          text = new TextDecoder("utf-8", { fatal: true }).decode(data)
        }
        // Atomic replacement can otherwise make bounded reads span two different snapshots.
        if (identity === statIdentity(await $.fs.stat(file, { resolve: false }))) {
          const value = parse(JSON.parse(text))
          Object.assign(cache, { identity, value })
          return value
        }
      }
    }
  } catch { /* Optional local pricing must never stop review. */ }
  Object.assign(cache, { identity: null, value: null })
  return null
}

async function pricingDataDir($) {
  try {
    const dir = (await $.env.get("AGENTLENS_DATA_DIR"))?.trim() || (await $.env.get("DATA_DIR"))?.trim()
    if (dir) return dir.replace(/\/+$/, "")
    const home = (await $.env.get("HOME"))?.trim()
    return home ? `${home.replace(/\/+$/, "")}/.agentlens` : null
  } catch { return null }
}

async function usageFormatter($) {
  const dir = await pricingDataDir($)
  const feed = await readPricingSnapshot($, dir, "models.json", modelsCache, modelRates)
  const manual = await readPricingSnapshot($, dir, "pricing-overrides.json", manualCache, manualPricing)
  const local = Object.assign(emptyRates(), RATES, manual?.rates)
  const lookupBeforePrefix = (table, full, short) => {
    // Exact IDs outrank inferred namespace matches. A conflicting feed key is a hard stop, not a miss.
    const own = table[full]
    // null is an alias pinned to a conflicting feed target: a hard stop, never a miss.
    if (own !== undefined) return own
    const rate = feed?.rates[full]
    if (rate !== undefined) return rate
    // A short-ID fallback may use rates, not an alias configured for a different ID.
    return feed?.rates[short] === null ? null : local[short]
  }
  const aliases = emptyRates()
  for (const [id, target] of Object.entries(manual?.aliases ?? {})) {
    const key = normalizeRateId(id)
    if (!key || manual.rates[key] || typeof target !== "string") continue
    const targetKey = normalizeRateId(target)
    // A pin requires an exact target. A missing target is skipped (the ID keeps its own rates); a conflicting
    // feed target is kept as null, so the alias stays unpriced instead of guessed.
    const rate = local[targetKey] ?? feed?.rates[targetKey]
    if (rate !== undefined) aliases[key] = rate
  }
  const exact = Object.assign(emptyRates(), local, aliases)
  const lookup = (modelId) => {
    if (!modelId) return null
    const full = normalizeRateId(modelId), id = shortRateId(full)
    const rate = lookupBeforePrefix(exact, full, id)
    if (rate !== undefined) return rate
    return lookupIn(local, id) ?? resolveLatest(local, id)
  }
  const shadowed = [...new Set([...Object.keys(manual?.rates ?? {}), ...Object.keys(aliases)])].filter((id) => feed?.officialIds.has(id))
  return (calls, sessionModel, reviewed) => {
    const result = formatUsageLine(lookup, calls, sessionModel, reviewed)
    if (shadowed.length) result.line += ` | manual pricing shadows official feed: ${shadowed.join(", ")}`
    return result
  }
}
function write1hRate(rt) {
  if (validPrice(rt.w1h)) return rt.w1h
  return rt.w > 0 && Math.abs(rt.w - rt.i * 1.25) < 1e-9 ? rt.i * 2 : rt.w
}


// The cache-write split of one usage record: the API's own 1h/5m parts (exact) and the remainder it did not split. callCostUsd prices from
// this and costBasis names it, so the label and the price cannot disagree.
function cacheWriteSplit(usage) {
  const cw = usage.cache_creation_input_tokens || 0
  const split = usage.cache_creation
  const w1h = split && typeof split.ephemeral_1h_input_tokens === "number" ? split.ephemeral_1h_input_tokens : 0
  const w5m = split && typeof split.ephemeral_5m_input_tokens === "number" ? split.ephemeral_5m_input_tokens : 0
  return { w1h, w5m, unsplit: Math.max(0, cw - w1h - w5m) }
}
// Writes the usage does not split bill at the harness-reported TTL when known, else at the kind's default (main 1h, subagent 5m).
const unsplitTtlOf = (kind, ttl) => ttl || (kind === "main" ? "1h" : "5m")
// What the price of the cache writes of these usage records rests on, for the cost row label; null when they wrote nothing. Every cost in this mod is computed
// from the usage by callCostUsd (the mod reads no harness-reported cost_usd), so the label names which part of that computation priced the writes: the API's own
// TTL split (exact), or the rule for writes it did not split, driven by the harness-reported TTL when known, else by the kind (main 1h, subagent 5m).
function costBasis(usages, kind, ttl = null) {
  let hasSplit = false
  let hasUnsplit = false
  for (const u of usages) {
    const s = cacheWriteSplit(u)
    if (s.w1h + s.w5m > 0) hasSplit = true
    if (s.unsplit > 0) hasUnsplit = true
  }
  const rate = `the ${unsplitTtlOf(kind, ttl)} rate, ${ttl ? "harness TTL" : `${kind} rule`}`
  if (hasSplit && hasUnsplit) return `API TTL split, the rest at ${rate}`
  if (hasSplit) return "exact, API TTL split"
  return hasUnsplit ? `cache writes at ${rate}` : null
}

// One exact cost per call, in USD. `kind` is who made the call and is given by the hook event that triggered the review: "main"
// (classic.Stop, an interrupted main turn) or "subagent" (classic.SubagentStop, the handback gate, and EVERY call the mod
// itself makes, since those are forks and completions, i.e. subagents). `ttl` ("1h"/"5m") is the harness-reported cache TTL of the main
// conversation when known (the price follows the harness-reported ttl); it replaces the kind's default for writes the usage does not split.
function callCostUsd(usage, rt, kind, ttl = null) {
  const inp = usage.input_tokens || 0
  const cr = usage.cache_read_input_tokens || 0
  const cw = usage.cache_creation_input_tokens || 0
  const out = usage.output_tokens || 0
  const b = rt?.above && inp + cr + cw > rt.above.over ? rt.above : rt
  const { w1h, w5m, unsplit } = cacheWriteSplit(usage)
  // Feed offers state a cache-write price, not a Claude TTL multiplier. Bundled rows keep
  // their existing surcharge and TTL rules, including the fallback for unsplit usage.
  const hour = b && (b.feed ? b.w : write1hRate(b))
  const buckets = [[inp, b?.i], [cr, b?.r], [out, b?.o], [w5m, b?.w], [w1h, hour], [unsplit, unsplitTtlOf(kind, ttl) === "1h" ? hour : b?.w]]
  let usd = 0
  for (const [tokens, rate] of buckets) {
    if (!tokens) continue
    if (!validPrice(rate)) return null
    usd += (tokens / 1e6) * rate
  }
  return Number.isFinite(usd) ? usd : null
}

const fmtInt = (n) => Math.round(n).toLocaleString("en-US")
const fmtUsd = (usd) => `$${usd.toFixed(4)}`
// Null is unpriced, not a measured zero. Mixed rows still show the subtotal of fully priced calls.
const costText = ({ usd, unpriced }) => `${usd === null ? "" : fmtUsd(usd)}${unpriced.length ? `${usd === null ? "" : " + "}unpriced call(s) on ${unpriced.join(", ")}` : ""}`

// ── USAGE LINES IN THE CONTEXT (0.9.0, TRDD-G5ZEU0NL) ─────────────────────────────────────────────────────
// Owner order 2026-12-15: "make the reviews and measurements report their token usage! they print them on the terminal, they
// can also write it somewhere in the context so it will be recorded in the jsonl transcript for duckdb to parse!" It
// supersedes the 2026-11-14 rule that kept usage out of the model context, for these lines only: the box stays on the screen.
// Every text a review cycle hands to the model (a Stop block, a stored report or note, a SubagentStop block, a handback
// refusal) ends with one line per kind of call the cycle made: kind=measure (labels measure-*), kind=review (every other
// call). The lines of a cycle partition its calls, so their sums are the REVIEW TURN row of the usage box, priced from the
// same pinned rate snapshot (pin.fmt, which logUsage reuses). Fixed key order up to status, one space between pairs, no space
// inside a value; then id (one per cycle: both copies of a subagent review carry it, so a query dedupes them), and no_reply
// and unpriced only when they apply. The format is documented in README.md, "Usage lines in the context".
const USAGE_TAG = "[REVIEW-MOD-USAGE]"
let usageSeq = 0
const usageValue = (s) => String(s ?? "").replace(/[\s=]+/g, "_") || "unknown"
const usageKindOf = (label) => (/^measure/.test(String(label)) ? "measure" : "review")
const newUsagePin = () => ({ fmt: null, id: null, ts: null, key: null, lines: null })
// Pure: the line of one kind. table: the formatUsageLine result for the calls of that kind; usages: their usage records, read
// only for cache_ttl, the TTL their cache writes were priced at (a write the API did not split is priced at 5m, as in the box).
function usageContextLine(meta, table, usages) {
  const rv = table.review
  const t = rv.tokens
  let w1h = 0
  let w5m = 0
  for (const u of usages) { const s = cacheWriteSplit(u); w1h += s.w1h; w5m += s.w5m + s.unsplit }
  const ttl = w1h > 0 && w5m > 0 ? "mixed" : w1h > 0 ? "1h" : w5m > 0 ? "5m" : "none"
  const usd = rv.usd === null ? "unpriced" : rv.usd.toFixed(6)
  const extra = [`id=${usageValue(meta.id)}`, `ts=${usageValue(meta.ts)}`, ...(rv.noReply > 0 ? [`no_reply=${rv.noReply}`] : []), ...(rv.unpriced.length > 0 ? [`unpriced=${usageValue(rv.unpriced.join(","))}`] : [])]
  return [USAGE_TAG, `kind=${meta.kind}`, `target=${usageValue(meta.target)}`, `model=${usageValue(table.model.split(", ").join(","))}`, `input=${t.inp}`, `output=${t.out}`, `cache_read=${t.cr}`, `cache_create=${t.cw}`, `cache_ttl=${ttl}`, `usd=${usd}`, `calls=${rv.billed}`, `status=${meta.status}`, ...extra].join(" ")
}
// The usage lines of one cycle, joined by a newline, or null when it made no model call or they could not be computed: a
// pricing error never turns a finished review into a failed one, the text then goes out without them. Never throws. Kept in
// pin by call count and status, so every copy of one result carries the identical lines.
async function usageLines($, calls, pin, target, status) {
  if (calls.length === 0) return null
  const key = `${calls.length}|${status}`
  if (pin.key === key) return pin.lines
  try {
    if (!pin.fmt) pin.fmt = await usageFormatter($)
    // One id and one time per cycle (coordinator order 2026-12-15): the same lines reach several transcript entries (the agent
    // and its parent, a note read again), so a DuckDB sum counts each id once. A uuid where the runtime has one, else time + count.
    if (!pin.id) pin.id = globalThis.crypto && typeof globalThis.crypto.randomUUID === "function" ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${(++usageSeq).toString(36)}`
    if (!pin.ts) pin.ts = new Date().toISOString()
    const model = await $.session.model()
    const lines = []
    for (const kind of ["measure", "review"]) {
      const part = calls.filter((c) => usageKindOf(c.label) === kind)
      if (part.length === 0) continue
      lines.push(usageContextLine({ kind, target, status, id: pin.id, ts: pin.ts }, pin.fmt(part, model, null).table, part.filter((c) => c.usage).map((c) => c.usage)))
    }
    pin.key = key
    pin.lines = lines.join("\n")
    return pin.lines
  } catch {
    return null
  }
}
const appendUsage = (text, lines) => (lines ? `${text}\n\n${lines}` : text)
// A stored text delivered a second time (the BLOCK of an interrupted turn re-sent in a Stop block) loses its usage lines: the
// first delivery recorded them, and a second copy would count the same calls twice.
const stripUsage = (text) => String(text).split("\n").filter((l) => !l.startsWith(USAGE_TAG)).join("\n").replace(/\n+$/, "")
// The target of a subagent cycle: subagent:<type>:<id>, the type from the tag (subagentTag), the id from the event. A type may
// hold colons (plugin:agent), so a reader splits target at its first and its last colon.
function subagentUsageTarget(tag, agentId) {
  const tail = ` ${agentId}`
  const type = tag.startsWith("subagent ") && tag.endsWith(tail) ? tag.slice("subagent ".length, tag.length - tail.length) : "unknown"
  return `subagent:${type}:${agentId}`
}

// The prompt-cache state of THIS project's main conversation as the harness reports it, read from the agentlenspro CLI (not reimplemented
// here): `agentlenspro cache-state --json`, exit 0 = warm, 1 = cold, 2 = cannot answer (stdout EMPTY). Only a main-conversation turn
// asks (Stop, an interrupted main turn); a subagent's never does. An answer is accepted only for this session (session_id equal to the
// Stop payload's) and the snapshot is not older than the reviewed turn's first request (captured_at, ms); an exit 2, any other exit, an
// unreadable, another session's or a stale answer is null = unknown, never guessed cold.
// cwd/sessionId null = read them from the session (the interrupted-turn timer has no Stop payload).
async function mainCacheState($, cwd, sessionId, notBeforeMs) {
  try {
    const sid = sessionId ?? (await $.session.id())
    const dir = cwd ?? (await $.session.cwd())
    const r = await $.process.run(["agentlenspro", "cache-state", "--json"], { cwd: dir || undefined, timeoutMs: 20000 })
    if (r.exitCode !== 0 && r.exitCode !== 1) return null
    const v = JSON.parse(r.stdout)
    if (!v || v.session_id !== sid || (v.state !== "warm" && v.state !== "cold")) return null
    // Freshness: a snapshot captured before the reviewed turn's first request describes an earlier turn (captured_at is in ms).
    if (typeof v.captured_at !== "number" || v.captured_at < notBeforeMs) return null
    return {
      warm: v.state === "warm",
      ttl: v.prompt_cache_ttl === "1h" || v.prompt_cache_ttl === "5m" ? v.prompt_cache_ttl : null,
      lastMissAt: typeof v.prompt_cache_last_miss_at === "number" ? v.prompt_cache_last_miss_at : null,
      lastMissCause: Array.isArray(v.prompt_cache_last_miss_cause_causes) && v.prompt_cache_last_miss_cause_causes.length > 0 ? v.prompt_cache_last_miss_cause_causes.join(", ") : null,
    }
  } catch {
    return null
  }
}

const agoText = (sec) => (sec < 3600 ? `${Math.max(1, Math.round(sec / 60))}m` : sec < 172800 ? `${Math.round(sec / 3600)}h` : `${Math.round(sec / 86400)}d`)
// The first row of the turn-under-review section: `cache warm · ttl 1h · last miss messages_rewritten 2h ago` (the miss part only when there was one).
function cacheNote(cache) {
  if (!cache) return "cache state unknown"
  const miss = cache.lastMissAt === null ? "" : ` · last miss ${cache.lastMissCause || "cause unknown"} ${agoText(Date.now() / 1000 - cache.lastMissAt)} ago`
  return `cache ${cache.warm ? "warm" : "cold"}${cache.ttl ? ` · ttl ${cache.ttl}` : ""}${miss}`
}

// The turn under review as a usageTable row: its requests summed (not part of the review's totals), priced with its own kind. The harness-reported
// cache TTL (main turns only) decides the price of its unsplit cache writes when known; the kind's rule is the fallback.
function reviewedRow(lookupRates, reviewed, sessionModel) {
  const tokens = { inp: 0, cr: 0, cw: 0, out: 0 }
  let usd = null
  const unpriced = []
  const ttl = reviewed.cache ? reviewed.cache.ttl : null
  for (const c of reviewed.calls) {
    const u = c.usage
    tokens.inp += u.input_tokens || 0; tokens.cr += u.cache_read_input_tokens || 0; tokens.cw += u.cache_creation_input_tokens || 0; tokens.out += u.output_tokens || 0
    const id = c.model || sessionModel
    const cost = callCostUsd(u, lookupRates(id), reviewed.kind, ttl)
    if (cost === null) unpriced.push(id); else usd = (usd ?? 0) + cost
  }
  const unpricedIds = [...new Set(unpriced)]
  return { who: reviewed.who, usd: usd ?? (unpricedIds.length ? null : 0), unpriced: unpricedIds, costBasis: unpricedIds.length ? null : costBasis(reviewed.calls.map((c) => c.usage), reviewed.kind, ttl), tokens, calls: reviewed.calls.length, cacheNote: reviewed.kind === "main" ? cacheNote(reviewed.cache || null) : null }
}

// calls: [{ label, model (null = the session model), usage | reason }]; reviewed: the turn under review or null (reviewedTurn).
// Returns the one plain line (the debug log and any host that reads text) and the two sums usageTable lays out.
function formatUsageLine(lookupRates, calls, sessionModel, reviewed) {
  const parts = []
  const tot = { inp: 0, cr: 0, cw: 0, out: 0, billed: 0 }
  let subtotal = null
  const models = []
  const unpriced = []
  const usages = []
  for (const c of calls) {
    if (!c.usage) { parts.push(`${c.label}: no reply (${c.reason}), not billed`); continue }
    const id = c.model || sessionModel
    const u = c.usage
    const inp = u.input_tokens || 0
    const cr = u.cache_read_input_tokens || 0
    const cw = u.cache_creation_input_tokens || 0
    const out = u.output_tokens || 0
    tot.inp += inp; tot.cr += cr; tot.cw += cw; tot.out += out; tot.billed++; usages.push(u)
    if (!models.includes(id)) models.push(id)
    const usd = callCostUsd(u, lookupRates(id), "subagent")
    if (usd === null) unpriced.push(id); else subtotal = (subtotal ?? 0) + usd
    const cost = usd === null ? `rate unknown for ${id}` : fmtUsd(usd)
    parts.push(`${c.label}: in ${fmtInt(inp)} · cache-read ${fmtInt(cr)} · cache-write ${fmtInt(cw)} · out ${fmtInt(out)} · ${cost}`)
  }
  const unpricedIds = [...new Set(unpriced)]
  const model = models.join(", ") || sessionModel
  const reviewCost = { usd: subtotal ?? (unpricedIds.length ? null : 0), unpriced: unpricedIds }
  parts.push(`total this turn: in ${fmtInt(tot.inp)} · cache-read ${fmtInt(tot.cr)} · cache-write ${fmtInt(tot.cw)} · out ${fmtInt(tot.out)} · ${costText(reviewCost)} · model ${model}`)
  const row = reviewed ? reviewedRow(lookupRates, reviewed, sessionModel) : null
  const reviewedPart = row ? ` | turn under review (${row.who}): in ${fmtInt(row.tokens.inp)} · cache-read ${fmtInt(row.tokens.cr)} · cache-write ${fmtInt(row.tokens.cw)} · out ${fmtInt(row.tokens.out)} · ${costText(row)} · ${row.calls} call(s)` : ""
  const noReply = calls.filter((c) => !c.usage)
  // Owner layout 2026-11-15: the box shows two sums (the turn under review, the review turn); the per-call breakdown stays in `line`.
  const table = { model, reviewed: row, review: { ...reviewCost, costBasis: unpricedIds.length ? null : costBasis(usages, "subagent"), tokens: tot, billed: tot.billed, noReply: noReply.length, noReplyWhy: [...new Set(noReply.map((c) => c.reason))].join("; ") } }
  return { line: `[review-mod usage] ${parts.join(" | ")}${reviewedPart}`, table }
}
// The user-only layout of one usage cycle, in the closed-box layout of the token-reporter plugin (owner asked for it, 2026-11-15): a
// header (title | model), then two sections, "turn under review" (when there is one) and "review turn" (the sum of every model call this
// Stop made), all inside one ╭╮╰╯ frame whose right border aligns. A section is its heading, a cache-state row (turn under review of a main
// turn only), the cache bar, the token breakdown and the cost. Every cost is for one turn: no session total. Always painted with
// token-reporter's palette: it only ever goes to the Stop display file. Width is counted in code points, which holds for every character
// this box draws. Token counts stay exact.
// Layout (owner order 2026-11-15, "the box formatting is broken. there is no double column or indenting to distinguish the things relative to one or another turn"): every row under a turn heading is indented 2 cells so it reads as belonging to that turn, headings stay flush, and a ├…┤ rule separates the turn under review from the review turn when both are shown.
function usageTable(table) {
  const BLUE = "94" // static: border, labels, all unchanging text
  const YELLOW = "93" // every variable number (tokens, percentages, counts, ages, ttl digits): owner order 2026-11-15, so a number never reads as a fixed label
  const GREEN = "92" // dollar amounts
  const WHITE = "97" // model
  const RED = "91" // cache misses (cache bar). CONTRACT with hooks/show.py: the bar's miss run is exactly one `\u001b[91m` span of U+2588 closed by `\u001b[0m` (see barSegs); show.py rewrites that shape to U+2591 when colour is off, so do not change the colour code or the glyph here without changing MONO_MISS there
  const clean = (s) => String(s).replace(CONTROL, "")
  const seg = (code, text) => ({ code, text: clean(text) })
  const ind = seg(null, "  ") // owner order 2026-11-15: every row under a section heading starts with this 2-space indent; headings stay flush
  const width = (segs) => segs.reduce((n, s) => n + [...s.text].length, 0)
  // Free text that may carry numbers (a heading with its call count, the cache-state note, a failure reason, the agent name): each digit run is a variable
  // number and gets YELLOW, the rest keeps `code`. Units stay in `code` ("2h" is a yellow 2 and a blue h). Fixed labels never go through this.
  const vars = (text, code = BLUE) => String(text).split(/(\d+(?:[.,]\d+)*)/).filter((p) => p !== "").map((p) => seg(/^\d/.test(p) ? YELLOW : code, p))
  // Every span is closed on its own row, so show.py may cut between any two lines.
  const render = (segs) => segs.map((s) => (s.code && s.text !== "" ? `\u001b[${s.code}m${s.text}\u001b[0m` : s.text)).join("")
  const bar = render([seg(BLUE, "│")])
  const tokenRow = (t) => [seg(BLUE, "in "), seg(YELLOW, fmtInt(t.inp)), seg(BLUE, " · out "), seg(YELLOW, fmtInt(t.out)), seg(BLUE, " · cache read "), seg(YELLOW, fmtInt(t.cr)), seg(BLUE, " · cache create "), seg(YELLOW, fmtInt(t.cw))]
  // A null subtotal means no calls could be priced; a numeric zero means a real zero-dollar subtotal.
  const cost = (c, basis) => [seg(BLUE, `cost of this turn${basis ? ` (${basis})` : ""}: `), ...(c.usd === null ? [] : [seg(GREEN, fmtUsd(c.usd))]), ...(c.unpriced.length ? [seg(BLUE, c.usd === null ? "unpriced call(s) on " : " + unpriced call(s) on "), seg(WHITE, c.unpriced.join(", "))] : [])]
  // The cache bar (owner orders 2026-11-15: a bi-colored bar = 100% of the tokens, green = cache hits, red = cache misses;
  // one bar for each of the two sections). It measures the cache-read vs cache-write share of the
  // CACHED-PREFIX tokens (cr + cw); uncached input and output are not in it. A call with no tokens, or cr + cw = 0, gets
  // no bar. cacheShare is the ONE place that picks what the bar measures (owner confirmed 2026-11-15: 100% = cache read + cache write).
  const cacheShare = (t) => ({ hit: t.cr, miss: t.cw })
  const barSuffix = (t) => {
    const s = cacheShare(t)
    const pct = (n) => ((100 * n) / (s.hit + s.miss)).toFixed(1)
    return [seg(GREEN, "hit "), seg(YELLOW, pct(s.hit)), seg(BLUE, "% · "), seg(RED, "miss "), seg(YELLOW, pct(s.miss)), seg(BLUE, "%")]
  }
  const hasBar = (t) => t !== null && cacheShare(t).hit + cacheShare(t).miss > 0 // tokens is null or an object by construction (formatUsageLine); undefined throws on purpose
  // Layout (owner order 2026-11-15): the body is exactly two sections, the turn under review then the review turn (the sum of every
  // model call this Stop made). A section is its heading, then the cache bar, its percentages row, the token breakdown and the cost row. Rows use the
  // FULL inner width. Entries: { full } = full-width row, { bar } = bar row (laid out once `cells` is known).
  const body = []
  const calls = (n) => (n > 1 ? ` · ${n} calls` : "")
  const section = (heading, t, c, basis, note = null) => {
    body.push({ full: vars(heading) })
    if (note !== null) body.push({ full: [ind, ...vars(note)] })
    if (t === null) return
    if (hasBar(t)) body.push({ bar: t }, { full: [ind, ...barSuffix(t)] }) // the bar alone on one row, its percentages on their own row right under it (owner order 2026-11-15)
    body.push({ full: [ind, ...tokenRow(t)] }, { full: [ind, ...cost(c, basis)] })
  }
  if (table.reviewed) section(`TURN UNDER REVIEW (${table.reviewed.who})${calls(table.reviewed.calls)}:`, table.reviewed.tokens, table.reviewed, table.reviewed.costBasis, table.reviewed.cacheNote)
  if (table.reviewed) body.push({ sep: true }) // a ├…┤ rule between the two turns, only when both are present (the review turn is always present)
  const rv = table.review
  section(`REVIEW TURN${calls(rv.billed)}:`, rv.billed > 0 ? rv.tokens : null, rv, rv.costBasis)
  if (rv.noReply > 0) body.push({ full: [ind, seg(YELLOW, String(rv.noReply)), seg(BLUE, ` call${rv.noReply > 1 ? "s" : ""} no reply (`), ...vars(rv.noReplyWhy), seg(BLUE, "), not billed")] })
  const header = [seg(BLUE, "REVIEW-MOD USAGE"), seg(BLUE, " | "), seg(WHITE, table.model)]
  // A breakdown line wider than 76 cells widens the box rather than truncating a number.
  const innerBase = Math.max(width(header), ...body.filter((e) => e.full).map((e) => width(e.full)))
  // ONE cell count for every bar of the box so they line up and compare: the 76-cell inner (80-cell
  // box) less the indent, or of a wider inner when a breakdown line forced the box wider (the percentages sit on their own row, so the bar takes the whole width). Each colour
  // is one closed SGR span of U+2588 (one code point, one cell, so width() holds); a non-zero share always gets at least one
  // cell, so a 1.3% miss stays visible.
  const cells = Math.max(20, Math.max(innerBase, 76) - width([ind]))
  const barSegs = (t) => {
    const s = cacheShare(t)
    let green = Math.round((cells * s.hit) / (s.hit + s.miss))
    if (s.hit > 0) green = Math.max(green, 1)
    if (s.miss > 0) green = Math.min(green, cells - 1)
    return [ind, seg(GREEN, "█".repeat(green)), seg(RED, "█".repeat(cells - green))]
  }
  for (const e of body) if (e.bar) e.full = barSegs(e.bar)
  const inner = Math.max(innerBase, ...body.filter((e) => e.full).map((e) => width(e.full)))
  const row = (segs) => `${bar} ${render([...segs, seg(null, " ".repeat(inner - width(segs)))])} ${bar}`
  const rule = (l, r) => render([seg(BLUE, `${l}${"─".repeat(inner + 2)}${r}`)])
  const lines = [rule("╭", "╮"), row(header), rule("├", "┤")]
  for (const e of body) lines.push(e.sep ? rule("├", "┤") : row(e.full))
  lines.push(rule("╰", "╯"))
  return lines
}
// ── END USAGE / COST (pure part) ──────────────────────────────────────────────────────────────────

// ── REPORT LAYOUT (pure part; the user-only copy of a report) ─────────────────────────────────────
// A plugin Stop COMMAND hook's systemMessage is drawn with real ANSI SGR colour and real newlines, and the model never
// receives it (probe 2026-11-14 on 2.1.325); a $.ui.log row is one plain dim line where ESC is drawn as U+FFFD and no
// render hook can restyle it. So boxes and reports go to the display file hooks/show.py prints at Stop, never to $.ui.log.
// Line-safe: every coloured span is closed on its own line, and control characters in the report text (model output,
// diffs, stderr) are stripped first, so show.py may cut between any two lines. The user copy only: the block string, the
// pending-review injection and the review prompt keep the raw text, because they reach the model.
const SGR = { yellow: "33" }
// paint("yellow", s) wraps s in one SGR span closed by a reset.
const paint = (style, s) => (s !== "" ? `\u001b[${SGR[style]}m${s}\u001b[0m` : s)
// C0 controls except TAB and LF, DEL, and the C1 range (0x9b is a one-byte CSI).
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g
// The user copy of a Stop report (owner, 2026-11-15): the report text exactly as the reviewer wrote it, one row per line,
// no gutter and no colour; only control characters (model output, diffs, stderr) are stripped so a row can never carry an
// escape that show.py's line cut or the terminal would misread.
function plainReport(text) {
  return String(text).split(/\r?\n/).map((l) => l.replace(CONTROL, "").trimEnd())
}

// ── END REPORT LAYOUT (pure part) ─────────────────────────────────────────────────────────────────

// The model requests of the turn under review, per agent: "main" for the main conversation, else the agent id; each a Map of
// "turnId:index" -> { model, usage }, filled by the turn.step hook in register(). Dropped at that turn's turn.complete.
const stepUsage = new Map()
// Set from the show_reviewed_turn option in register().
let showReviewedTurn = true
function recordStep(key, result) {
  let steps = stepUsage.get(key)
  if (!steps) stepUsage.set(key, (steps = new Map()))
  // The model id is in the step result's usage (`usage.model`, the model that answered; read live 2026-11-15, probe-step). `at` = when the request
  // finished: the earliest one is the turn's start for the cache-state freshness check (mainCacheState).
  steps.set(`${result.turnId}:${result.index}`, { model: result.usage.model || null, usage: result.usage, at: Date.now() })
}
// The turn under review as formatUsageLine takes it, or null (option off, or no request seen). `kind` comes from the hook
// event that triggered the review ("main": classic.Stop and an interrupted main turn; "subagent": classic.SubagentStop and
// the handback gate); `who` is the box label. A copy: the review's own calls must not change what was read.
function reviewedTurn(key, kind, who = kind) {
  const steps = stepUsage.get(key)
  return showReviewedTurn && steps && steps.size > 0 ? { kind, who, calls: [...steps.values()], startedAt: Math.min(...[...steps.values()].map((s) => s.at)) } : null
}
// Interrupted-turn boxes waiting for the next main-thread Stop display: [{ at: "HH:MM", lines }], `lines` being the rows that
// Stop prints (the heading "interrupted turn HH:MM", the plain report when the review produced one, the coloured usage box when
// it could be computed). An interrupted turn fires no Stop, and a $.ui.log row is one plain host-prefixed line, so its box
// cannot be drawn at the time (owner complaint 2026-11-15); classic.Stop puts these ahead of its own rows.
// SESSION STATE, not a module variable (0.7.12, TRDD-ISEF8YO7). Up to 0.7.11 this was a module-level array that
// classic.SessionStart emptied on EVERY source. That event also fires after a compaction (source "compact"), so a box held
// before a compaction was dropped and the Stop after it showed none (tests/held-interrupted.test.ts, red on 0.7.11). The live
// case of 2026-11-17 is consistent with this (row at 23:07:27, compaction at 23:11:10, no box in the four Stop displays that
// followed), but its cause is not established: a reload of this module at the compaction would have emptied the array too
// and is not excluded. The state value covers both BY THE MODS DOCUMENTATION: $.state outlasts a compaction and a reload of
// this module, and the engine resets it at /clear, /resume and /branch, which leave the conversation a box belongs to
// (dropHeld). None of the three was observed in a live session; the test kit does not reset $.state at all, so
// tests/held-interrupted.test.ts shows what this module does with the value, not what the engine does to it.
const heldAtom = atom({ plugin: "agentlenspro-review-mod", key: "heldInterrupted" }, [])
// How many boxes this module put into heldAtom since a Stop last took them. It exists for dropHeld alone: by the mods
// documentation $.state is already reset when classic.SessionStart fires after /clear, /resume or /branch, so the atom cannot
// say how many boxes went. A module variable outlives those commands (they do not reload the module). A reload of the module
// restarts it at 0 while the boxes stay in $.state, so session.start, which fires again after such a reload, re-reads it from
// the atom (0.7.13, TRDD-0IFG1B11 case a: up to 0.7.12 a reload then a /clear dropped the boxes with no row).
let heldCount = 0
// /clear, /resume and /branch leave the conversation a held box belongs to (for a new one, another one, a copy of it):
// classic.SessionStart then carries the source "clear", "resume" or "fork". The box is dropped and ONE row says how many went
// and why, so a row that promised a box is not left unanswered. The atom is emptied here too (the engine has reset it already,
// by the mods documentation; not measured here), so the drop does not rest on the order of the reset and this event. Every
// other source ("startup", "compact") drops nothing.
// LIMITS: after a reload of this module whose session.start could not read the atom, no row is printed (heldCount is 0); a
// session that ends before its next Stop shows nothing; a review still running when the command is given holds its box in
// the conversation that follows.
const LEAVING_COMMAND = new Map([["clear", "/clear"], ["resume", "/resume"], ["fork", "/branch"]])
async function dropHeld($, source) {
  const command = LEAVING_COMMAND.get(source)
  if (!command) return
  let left = 0
  try {
    left = (await read($, heldAtom)).length
    if (left > 0) await update($, heldAtom, () => [])
  } catch (err) {
    // Not cleared = not known to be dropped, so the row says "may". Case c of TRDD-0IFG1B11 (0.7.13): up to 0.7.12 only a
    // status line said so, which an unattended session loses. The count goes with the row: a box still held is shown by the
    // next Stop, and a later such event that can read the atom counts it from there, so no box is reported twice.
    const n = heldCount > 0 ? String(heldCount) : "any"
    heldCount = 0
    $.ui.log(`review-mod: ${n} held interrupted-turn report(s) may be dropped, not shown: ${command} left the conversation they belonged to and the held reports could not be read or cleared (${errText(err)}); any still held is shown at the next Stop`)
    return
  }
  const dropped = Math.max(heldCount, left)
  heldCount = 0
  if (dropped > 0) $.ui.log(`review-mod: ${dropped} held interrupted-turn report(s) dropped, not shown: ${command} left the conversation they belonged to (verdict and cost are in the row printed when each review ended)`)
}

// ── USER DISPLAY (the coloured user-only rows of one Stop, printed by hooks/show.py) ──────────────────
// The rows of one main-thread Stop (reports, usage, failures) are collected in a sink and written ONCE, before
// classic.Stop calls next(e): the plugin's own Stop command hook (hooks/show.py) runs INSIDE that next(e) (measured
// 2026-11-14 on 2.1.325, `claude -p`: "cmd display_exists=False" logged between "mod before-next" and "mod after-next"),
// prints the file as a systemMessage and deletes it. The path is computed on both sides from the Stop payload, which
// both receive (the mod's classic.Stop `e` is the JSON the command hook reads on stdin): <cwd>/DISPLAY_DIR/<session_id>.txt.
// Owner decision 0.5.1: no HOME, no USERPROFILE, no CLAUDE_PLUGIN_DATA (this process cannot read it). The folder is a
// temp folder: the mod writes a `*` .gitignore in it so nothing shows in git status, and show.py deletes every file there
// older than 120 s (STALE_SECONDS); it never enters its reports/ subfolder, where it keeps the whole copy of a display over the
// hook output cap (TRDD-14468RRX). The file is written on EVERY main-thread Stop, empty when there is nothing to show, so a file an
// earlier Stop left behind is overwritten before show.py reads it (show.py also drops a file older than 120 s).
const DISPLAY_DIR = ".claude/tmp/agentlenspro-review-mod"
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/
const ANSI_SGR = /\u001b\[[0-9;]*m/g
// The line that ends the held interrupted-turn boxes at the top of a main Stop display; the rows after it are that Stop's own
// turn (0.7.13, TRDD-IT5KUORN). CONTRACT with hooks/show.py (HELD_END there): show.py never prints it, and over the hook output cap
// it cuts the held part before any row of the Stop's own turn. U+001E alone on its line: a CONTROL character, which plainReport,
// note and usageTable strip from every text they put in a display, so no row of a report or a box can equal it.
const HELD_END = "\u001e"

function displaySink() {
  const lines = []
  return { lines, add: (rows) => { lines.push(...rows) } }
}

// Pure: the display file of a Stop, or null when the payload gives no absolute cwd or no plain session id. With an agent
// id (a SubagentStop, 0.6.0) the file is <session_id>__<agent_id>.txt: show.py on SubagentStop reads exactly that name and
// never the main <session_id>.txt, which every main-review fork's own SubagentStop (same session id) would otherwise take.
function displayPath(cwd, sessionId, agentId = null) {
  if (typeof cwd !== "string" || !/^(?:\/|[A-Za-z]:[\\/])/.test(cwd)) return null
  if (typeof sessionId !== "string" || !SESSION_ID.test(sessionId)) return null
  if (agentId !== null && (typeof agentId !== "string" || !SESSION_ID.test(agentId))) return null
  const base = agentId === null ? sessionId : `${sessionId}__${agentId}`
  return { dir: `${cwd.replace(/[\\/]+$/, "")}/${DISPLAY_DIR}`, base, file: `${base}.txt` }
}

// $.fs.write creates the folder; the .gitignore keeps the temp files out of git status from the first write on.
async function ensureDisplayDir($, dir) {
  if (!(await $.fs.exists(`${dir}/.gitignore`))) await $.fs.write(`${dir}/.gitignore`, "*\n")
}

async function writeDisplay($, cwd, sessionId, lines, agentId = null) {
  const at = displayPath(cwd, sessionId, agentId)
  if (!at) throw new Error(`no display path (cwd ${JSON.stringify(cwd)}, session_id ${JSON.stringify(sessionId)}${agentId === null ? "" : `, agent_id ${JSON.stringify(agentId)}`})`)
  await ensureDisplayDir($, at.dir)
  // Claude Code 2.1.325 cuts a systemMessage line at its first U+2502 "│" and drops the rest of the line (probed
  // 2026-11-15: a "x │ …" line showed only "x"; U+254E and nine other bars render). Every box row starts with "│", so
  // the 0.7 token box showed only its rules. Mapped here, the one point every display line passes, so a reviewer
  // report that quotes a box keeps its lines too. U+254E is a light bar centred in its cell, one code point wide.
  const text = lines.join("\n").replaceAll("│", "╎")
  await $.fs.write(`${at.dir}/${at.file}`, lines.length > 0 ? `${text}\n` : "")
}

// One user-only message: into the Stop display (coloured, plus a plain copy in the debug log) when a sink is given,
// else to the transcript as plain dim rows.
function note($, sink, style, text) {
  const clean = String(text).replace(CONTROL, "")
  if (!sink) { logLines($, clean); return }
  sink.add(clean.split("\n").map((l) => paint(style, l)))
  logLines($, clean, { to: "debug" })
}

// One user-only usage table for the model calls of one review cycle: into the Stop display when a sink is given. With no
// sink (the interrupted-turn timer, which fires no Stop) nothing is shown here: the caller prints ONE plain row
// (interruptedRow) and holds the box for the next Stop display. Owner complaint 2026-11-15: the interrupted turn used to print
// the whole box as many $.ui.log rows, each prefixed by the host, with no colour. Returns the table, or null when it could not
// be computed. A failure here is reported, never thrown: it must not turn a finished review into a failed one.
async function logUsage($, calls, sink = null, reviewed = null, formatter = null) {
  try {
    // Pin both rate snapshots to this display; another hook may refresh the cache while we await the model.
    // TRDD-G5ZEU0NL: the rate snapshot the usage lines of this cycle were priced with, when they were computed (usageLines).
    const formatUsageLine = formatter || (await usageFormatter($))
    const { line, table } = formatUsageLine(calls, await $.session.model(), reviewed)
    if (sink) sink.add(usageTable(table))
    // The one-line form goes to the debug log too, where one grep finds a whole cycle.
    logLines($, line, { to: "debug" })
    return table
  } catch (err) {
    note($, sink, "yellow", `[review-mod usage] could not be computed: ${errText(err)}`)
    return null
  }
}

// The ONE plain row of an interrupted turn's review, printed when the review ends (0.7.12, TRDD-M62ZBT7E). "Interrupted" names
// the TURN the user cut short, never the review: the 0.7.11 row "review-mod: interrupted review $… · box after next reply" was
// read as a review that failed, and it was printed in the same words when no report came out. So the row leads with what the
// review did, and the verdict comes before the cost:
//   verdict "PASS" or "BLOCK" = the review finished and its report is stored for the model;
//   verdict null = it made model calls and did not finish: NOT REVIEWED (0.8.0, TRDD-IB3SE3R5: no longer "REVIEW DEFERRED",
//   since nothing is deferred), the wording of notReviewedInterrupted, whose row above has the reason.
// `table` null = the usage could not be computed. `notHeld` = why the box could not be held for the next Stop display, or null;
// the row promises the box only when it is held. Pure: the caller logs it.
function interruptedRow(verdict, table, notHeld) {
  const head = verdict === null
    ? "NOT REVIEWED, the review of the interrupted turn did not finish (reason in the row above)"
    : `review of the interrupted turn finished: ${verdict}${verdict === "BLOCK" ? " (the agent gets the findings with the next prompt)" : ""}`
  const t = table ? table.review.tokens : null
  const usage = t ? `cost ${costText(table.review)} · in ${fmtInt(t.inp)} · out ${fmtInt(t.out)} · cache r ${fmtInt(t.cr)} / w ${fmtInt(t.cw)}` : "cost not computed"
  const what = verdict === null ? "usage box" : "report and usage box"
  return `review-mod: ${head} · ${usage} · ${what} ${notHeld === null ? "after the next completed reply" : `NOT held for the next reply (${notHeld})`}`
}

async function rememberSession($, e) {
  if (!e || e.agent_id || typeof e.transcript_path !== "string" || e.transcript_path === "") return
  const seen = { transcriptPath: e.transcript_path, cwd: typeof e.cwd === "string" ? e.cwd : null }
  const prev = await read($, sessionAtom)
  if (prev && prev.transcriptPath === seen.transcriptPath && prev.cwd === seen.cwd) return
  await update($, sessionAtom, () => seen)
}

// The scanner returns a verdict (including opener origin when supported), or { ok: false, why }.
async function scanTurn($, session, ignoreInterruptFloor) {
  const argv = ["agentlenspro", "review-gate", "--json-verdict", "--transcript", session.transcriptPath, "--turn-opener-origin"]
  if (session.cwd) argv.push("--cwd", session.cwd)
  if (ignoreInterruptFloor) argv.push("--ignore-interrupt-floor")
  let r
  try { r = await $.process.run(argv, { timeoutMs: 90000 }) } catch (err) { return { ok: false, why: `scanner did not run: ${errText(err)}` } }
  if (r.exitCode !== 0) return { ok: false, why: `scanner exited ${r.exitCode}: ${String(r.stderr || "").trim().slice(0, 200)}` }
  let v
  try { v = JSON.parse(r.stdout) } catch { return { ok: false, why: "scanner printed unparseable output" } }
  if (!v || !v.scan || v.scan.readable !== true) return { ok: false, why: "the transcript could not be read" }
  // An older CLI does not report `work`/`proposal`; without them the harness would fall back to `demands`,
  // which a model-spawned fork can clear. Refuse that build loudly instead of reviewing less.
  if (!("work" in v) || !("proposal" in v)) return { ok: false, why: "the installed agentlenspro is too old (no work/proposal in the verdict)" }
  if (ignoreInterruptFloor && !(v.options && v.options.ignoreInterruptFloor === true)) return { ok: false, why: "the installed agentlenspro ignores --ignore-interrupt-floor" }
  if (v.work && typeof v.work.index !== "number" || typeof v.proposalIndex !== "number") return { ok: false, why: "the installed agentlenspro is too old (no work.index/proposalIndex in the verdict)" }
  // decision (TRDD-IB3SE3R5 amendment A): a newer agentlenspro reports whether the turn made a decision (a tool call off its
  // read-only allowlist). An older one has no such field: it reads as false and the build is NOT refused, so work and
  // proposals are still reviewed (only decision-only turns go unreviewed until the CLI is updated).
  // actions (TRDD-IB3SE3R5 R2): the consequential actions of the turn, for the repeated-turn check; null from an agentlenspro
  // that does not report them, and then no turn is ever skipped as repeated.
  // Only a missing property is the legacy CLI contract; malformed metadata must not trigger the prompt fallback.
  const rawOrigin = v.scan.origin
  const origin = !Object.prototype.hasOwnProperty.call(v.scan, "origin") ? undefined
    : rawOrigin === "janitor" || rawOrigin === "ordinary" ? rawOrigin : "unknown"
  return { ok: true, origin, work: v.work, proposal: v.proposal === true, proposalIndex: v.proposalIndex, decision: v.decision === true, actions: Array.isArray(v.actions) ? v.actions : null, reasons: Array.isArray(v.reasons) ? v.reasons : [] }
}

// The working tree as git sees it, read by the harness so the review sees worker writes too.
// Issue #45: the paths, relative to cwd, of the files the reviewed turn wrote, from the actions of its scan (the target of an
// Edit, Write, NotebookEdit, fastedit write or redirect, of a write-class action; argv words are never used); null when the
// scan carries no actions array. A target may come as a string or as { path } (the GateAction of the CLI).
function writtenPaths(scan, cwd) {
  if (!scan || !Array.isArray(scan.actions)) return null
  const root = typeof cwd === "string" ? cwd.replace(/[\\/]+$/, "") : ""
  // ABSOLUTE targets under cwd only (coordinator decision 2026-12-10, review of the #45 fix): a relative target is resolved
  // against the directory the command ran in, which may not be cwd (`cd sub && echo x > config.json` writes sub/config.json),
  // so resolving it against cwd could select an unrelated untracked file and send its text. A relative target, or one with
  // a `..` or `.` segment left, selects nothing: its file is listed as not shown.
  const rel = (p) => {
    if (typeof p !== "string" || root === "") return null
    const s = p.trim()
    if (!s.startsWith(`${root}/`)) return null
    const r = s.slice(root.length + 1)
    if (r === "" || r.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null
    return r
  }
  const out = new Set()
  const add = (p) => { const r = rel(p); if (r !== null) out.add(r) }
  for (const a of scan.actions) {
    // Only the write classes carry a target the turn wrote to; a decision or a destructive action may only name a file.
    if (!a || typeof a !== "object" || (a.class !== "work" && a.class !== "design" && a.class !== "draft")) continue
    if (typeof a.target === "string") add(a.target)
    else if (a.target && typeof a.target === "object") add(a.target.path)
    // Argv words are NOT used: a cp source, a `git add` or any command that merely names a file would select it (review of the
    // fix, 2026-12-10). A write with no target (touch, cp, mv) is therefore not identified, and its file is listed as not shown.
  }
  return out
}

async function gitContext($, cwd, written = null) {
  if (!cwd) return "(no cwd known: no git context)"
  const run = async (args) => {
    try {
      const r = await $.process.run(["git", "-C", cwd, ...args], { timeoutMs: 20000 })
      return r.exitCode === 0 ? String(r.stdout) : null
    } catch { return null }
  }
  if ((await run(["rev-parse", "--is-inside-work-tree"])) === null) return "(not a git work tree)"
  // A repository with no commit yet has no HEAD, and `git diff HEAD` fails there: the probe of 2026-11-14
  // reported a fresh `git init` repo as "not a git work tree". Diff against the empty tree in that case.
  const hasHead = (await run(["rev-parse", "--verify", "-q", "HEAD"])) !== null
  const emptyTree = hasHead ? null : ((await run(["hash-object", "-t", "tree", "/dev/null"])) || "").trim()
  const base = hasHead ? "HEAD" : emptyTree
  const stat = base ? ((await run(["diff", base, "--stat"])) || "") : ""
  const status = (await run(["status", "--short"])) || ""
  const diff = base ? ((await run(["diff", base])) || "") : ""
  const log = (await run(["log", "-3", "--stat", "--format=commit %h %s"])) || ""
  // `git diff HEAD` never shows an UNTRACKED file, so a new file (the commonest write) would be invisible to the review.
  // Issue #45: only the text of the untracked files the reviewed turn WROTE is sent to the review model (`written`, from the
  // actions of its scan); any other untracked file (a local note, a record of another task) is listed by name only, and the
  // context says its text was not reviewed. `written` null = the scan reports no actions (an older agentlenspro): then no
  // untracked text is sent at all.
  const untracked = ((await run(["ls-files", "--others", "--exclude-standard"])) || "").split("\n").filter(Boolean)
  let newFiles = ""
  let shown = 0
  const omitted = []
  let omittedNote = ""
  for (const f of untracked) {
    if (!(written instanceof Set) || !written.has(f.replace(/^(?:\.\/)+/, ""))) { omitted.push(f); continue }
    if (shown >= 20) { omitted.push(f); continue }
    shown++
    let body
    try { body = String(await $.fs.read(`${cwd}/${f}`)) } catch (err) { body = `(unreadable: ${errText(err)})` }
    newFiles += `\n--- new file ${f}\n${body.length > 4000 ? body.slice(0, 4000) + `\n[... cut at 4000 of ${body.length} chars]` : body}\n`
  }
  if (omitted.length > 0) {
    const why = !(written instanceof Set) ? "the installed agentlenspro reports no actions, so the files this turn wrote are not known" : "untracked, and not identified as written by this turn (or past the 20 files shown)"
    // Kept apart from the diff, so the DIFF_MAX cut below can never drop the line that says these were not reviewed.
    omittedNote = `\n\n[untracked files whose text was NOT sent to the review (${why}); they are NOT reviewed:]\n${omitted.slice(0, 20).map((f) => `--- untracked ${f}: text not shown`).join("\n")}${omitted.length > 20 ? `\n[... ${omitted.length - 20} more]` : ""}`
  }
  const all = diff + newFiles
  const cut = all.length > DIFF_MAX ? all.slice(0, DIFF_MAX) + `\n[... diff cut at ${DIFF_MAX} of ${all.length} chars]` : all
  return `git status --short:\n${status || "(clean)"}\n\ngit diff ${hasHead ? "HEAD" : "(no commit yet: against the empty tree)"} --stat:\n${stat || "(no tracked changes)"}\n\nlast 3 commits:\n${log}\n\ngit diff ${hasHead ? "HEAD" : "(no commit yet)"} + new files:\n${cut || "(empty)"}${omittedNote}`
}


// ── DRAFT ARTIFACTS (0.8.0, TRDD-IB3SE3R5, design_dev rule item 3 and item D) ──────────────────────────
// A proposal turn (marker or decision phrase) that wrote or names files under a design_dev/ folder, or a turn whose final
// reply names a draft it wrote (item D, draftsNamed): those drafts are what the turn is about, and design_dev is
// gitignored, so gitContext (git ls-files --others --exclude-standard) does not show them as a rule. The review prompt gets
// them in a section of their own: every design_dev file this turn wrote (draftCandidates: a write-class action whose
// target is an ABSOLUTE path under cwd, the rule of writtenPaths), the text of each text file (cut at 4000 chars, like a
// new file in gitContext) and only the path, size and type of each other file (an image included). Issue #45: a
// design_dev path the final message only names, which no write of this turn targets (a draft or record of another task,
// a path in a fenced listing or a quote), is listed with "text not sent" and never read. A path git already shows (a
// repository that does not ignore design_dev) is named, not repeated. Only regular files inside the working directory are
// read (their realPath under the realPath of cwd), so a written path that is a symlink cannot pull a file from outside the
// working directory into the prompt (a symlink inside it is followed: a write through it changed its target).
const DRAFT_TEXT = new Set(["svg", "css", "html", "md", "json"])
const DRAFT_MAX_FILES = 20
const DRAFT_PATH = /(?:[A-Za-z0-9_.~\/-]*\/)?design_dev\/[A-Za-z0-9_.\/-]*[A-Za-z0-9_-]/g
// Issue #45: { read, named }. read: the design_dev files this turn WROTE, relative to cwd (writtenPaths: a write-class action
// whose target is an ABSOLUTE path under cwd, as a string or as the { path } GateAction target of the CLI). named: the
// design_dev paths the final message names, as written there, that no write of this turn targets; their text is never read.
function draftCandidates(scan, lastMessage, cwd) {
  const isDraft = (p) => /(?:^|\/)design_dev\//.test(p)
  const written = writtenPaths(scan, cwd)
  const read = written instanceof Set ? [...written].filter(isDraft) : []
  const root = typeof cwd === "string" ? cwd.replace(/[\\/]+$/, "") : ""
  const named = []
  if (typeof lastMessage === "string") {
    for (const m of lastMessage.matchAll(DRAFT_PATH)) {
      const p = m[0]
      const rel = (root !== "" && p.startsWith(`${root}/`) ? p.slice(root.length + 1) : p).replace(/^(?:\.\/)+/, "")
      if (isDraft(p) && !read.includes(rel) && !named.includes(p)) named.push(p)
    }
  }
  return { read, named }
}
// Item D (TRDD-IB3SE3R5, card commit 04f15615): the design_dev drafts this turn wrote (class draft actions of the verdict)
// that the prose of the final reply names, by the path from design_dev/ on or by the file name. An unmarked "here are two
// button styles, pick one" reply is a decision point for the user, so such a turn is reviewed (shouldReview `draft`). The
// prose is stripNonProse with inline code kept: a fenced block, a quoted line or a line quoting the user names nothing.
function draftsNamed(scan, lastMessage, prompt) {
  const prose = stripNonProse(lastMessage, prompt, true)
  if (prose.trim() === "") return []
  const out = []
  for (const a of Array.isArray(scan.actions) ? scan.actions : []) {
    if (!a || a.class !== "draft" || typeof a.target !== "string") continue
    const at = a.target.search(/(?:^|\/)design_dev\//)
    if (at === -1) continue
    const rel = a.target.slice(at).replace(/^\//, "")
    if (namesFile(prose, rel) || namesFile(prose, rel.split("/").pop())) out.push(a.target)
  }
  return out
}
// `name` stands in `prose` as a whole name: no name character right before it or right after it, and no further extension
// after it ("button-v2.css" is not named by "button-v2.css.bak").
function namesFile(prose, name) {
  if (!name) return false
  for (let i = prose.indexOf(name); i !== -1; i = prose.indexOf(name, i + 1)) {
    const before = i === 0 ? "" : prose[i - 1]
    const after = prose.slice(i + name.length, i + name.length + 2)
    if (/[A-Za-z0-9_-]/.test(before) || /^[A-Za-z0-9_-]/.test(after) || /^\.[A-Za-z0-9]/.test(after)) continue
    return true
  }
  return false
}
// True when the git context already shows the CONTENT of `rel` (a path relative to the working directory): its text as a
// new file, or its own section of the diff. A bare `git status --short` line is not enough: a tracked draft whose diff fell
// past DIFF_MAX, or an untracked one past the 20-file cap of gitContext, has a status line and no content, and is then read
// in the draft section. The draft section names a shown path and does not repeat it (item D, TRDD-IB3SE3R5).
function gitShows(git, rel) {
  if (typeof git !== "string" || !rel) return false
  return git.includes(`\n--- new file ${rel}\n`) || git.includes(`diff --git a/${rel} b/${rel}\n`)
}
// The section text, or null when the turn wrote and names no draft. Never throws: a draft that cannot be read is listed with why.
async function draftArtifacts($, cwd, scan, lastMessage, git = null) {
  const { read, named } = draftCandidates(scan, lastMessage, cwd)
  if (read.length === 0 && named.length === 0) return null
  try {
    if (!cwd) return "(drafts not read: no working directory known)"
    const root = (await $.fs.stat(cwd, { resolve: true })).realPath
    if (!root) return "(drafts not read: the working directory did not resolve)"
    const parts = []
    for (const p of read.slice(0, DRAFT_MAX_FILES)) {
      const abs = `${cwd.replace(/\/+$/, "")}/${p}`
      let st = null
      try { st = await $.fs.stat(abs, { resolve: true }) } catch (err) { parts.push(`--- draft ${p}\n(unreadable: ${errText(err)})`); continue }
      if (!st || !st.realPath || !st.realPath.startsWith(`${root}/`)) { parts.push(`--- draft ${p}\n(not read: not found, or outside the working directory)`); continue }
      if (st.kind !== "file") { parts.push(`--- draft ${p}\n(not read: not a file)`); continue }
      // Item D (TRDD-IB3SE3R5): a draft git already shows is in the working-tree section of the prompt; not repeated here.
      if (gitShows(git, st.realPath.slice(root.length + 1))) { parts.push(`--- draft ${p}: shown by git in the working tree above, not repeated`); continue }
      const ext = (p.split(".").pop() || "").toLowerCase()
      if (!DRAFT_TEXT.has(ext)) { parts.push(`--- draft ${p} (binary, type ${ext || "unknown"}, ${st.size} bytes): content not shown`); continue }
      let body
      try { body = String(await $.fs.read(st.realPath)) } catch (err) { body = `(unreadable: ${errText(err)})` }
      parts.push(`--- draft ${p} (${ext}, ${st.size} bytes)\n${body.length > 4000 ? body.slice(0, 4000) + `\n[... cut at 4000 of ${body.length} chars]` : body}`)
    }
    if (read.length > DRAFT_MAX_FILES) parts.push(`[... ${read.length - DRAFT_MAX_FILES} more draft paths not shown]`)
    // Issue #45: a draft the reply only names is listed, never read: naming a file does not make its text part of this turn.
    for (const p of named.slice(0, DRAFT_MAX_FILES)) {
      // A named path whose own diff git already put in the prompt (a tracked draft, whoever changed it) is not called unsent.
      const base = cwd.replace(/\/+$/, "")
      const rel = (p.startsWith(`${base}/`) ? p.slice(base.length + 1) : p).replace(/^(?:\.\/)+/, "")
      parts.push(gitShows(git, rel) ? `--- draft ${p}: shown by git in the working tree above, not repeated` : `--- draft ${p}: named by the reply, not identified as written by this turn: text not sent, NOT reviewed`)
    }
    if (named.length > DRAFT_MAX_FILES) parts.push(`[... ${named.length - DRAFT_MAX_FILES} more named draft paths not listed]`)
    return parts.join("\n")
  } catch (err) {
    return `(drafts not read: ${errText(err)})`
  }
}

// ── MEASURE ────────────────────────────────────────────────────────────────────────────────────
// Read-only programs the mod will run for a measurement. argv only, no shell, so no pipe, redirect or
// expansion can turn a read into a write; the per-program checks close the write flags those have.
const READ_ONLY = new Set(["grep", "rg", "ls", "cat", "head", "tail", "wc", "stat", "file", "du", "diff", "jq", "tldr", "which", "pwd", "date", "find", "git", "sort", "uniq", "cut", "test", "agentlenspro"])
const GIT_READ = new Set(["log", "show", "diff", "status", "grep", "ls-files", "rev-parse", "blame", "describe", "cat-file", "ls-tree", "merge-base", "shortlog"])
const AGENTLENS_READ = new Set(["review-gate", "list", "help", "statusline-history", "last-compact", "cache-expired", "cache-state"])

// Issue #46: the host runs git with repo hooks off (the generated types of $.process.run: "Git runs with repo hooks off").
// A hook-path lookup run here answered fatal: Invalid path "/dev/null/pre-commit" while the same lookup in a normal shell
// named the configured hook, and nothing told the judge that the two contexts differ, so a runner fact could stand as proof
// about the normal commit context. Now a git row whose arguments name a hook carries RUNNER_CONTEXT, the plan step is told
// that git runs with repo hooks off (RUNNER_PLAN_RULE), and the judge gets RUNNER_JUDGE_RULE whenever such a row is in its
// prompt. No restriction is loosened: GIT_READ is unchanged, so git config stays refused (refuseArgv).
const RUNNER_CONTEXT = "CONTEXT: measurement runner. The host runs git here with repo hooks off, so this output shows that runner, not the hooks a normal commit runs"
const RUNNER_JUDGE_RULE = "A row with a CONTEXT: measurement runner line shows the runner only: never judge from it a claim about the normal commit context (which hook or hook path a normal git commit runs); rate such a claim unmeasurable and give the runner as the reason."
const RUNNER_PLAN_RULE = "The harness runs git with repo hooks off, so what git answers here about hooks (a hook path, which hook runs) shows this runner, not a normal commit: it cannot settle a claim about the hooks a normal commit runs."

// True for a git argv with a hook named in any argument but the value of -C (a folder name there is not a hook).
function namesGitHook(argv) {
  if (argv[0] !== "git") return false
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === "-C") { i++; continue }
    if (/hook/i.test(argv[i])) return true
  }
  return false
}

function refuseArgv(argv) {
  if (!Array.isArray(argv) || argv.length === 0 || argv.some((a) => typeof a !== "string")) return "argv is not a list of strings"
  const prog = argv[0]
  if (!READ_ONLY.has(prog)) return `${prog} is not on the read-only list`
  const args = argv.slice(1)
  if (prog === "find" && args.some((a) => /^-(delete|exec|execdir|ok|okdir|fprint|fprint0|fprintf|fls)$/.test(a))) return "find with a write/exec action"
  if (prog === "git") {
    // `git -C <dir> <sub>`: -C takes a separate value, which must not be read as the subcommand
    // (probe 2026-11-14: every `git -C <dir> grep|ls-files|status` was refused as "git <dir>").
    let sub
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-C") { i++; continue }
      if (args[i].startsWith("-")) continue
      sub = args[i]
      break
    }
    if (!GIT_READ.has(sub)) return `git ${sub} is not a read-only subcommand`
    if (args.some((a) => a.startsWith("--output") || a === "-o")) return "git with an output file"
    // -c / --config-env can set core.pager, diff.external or core.fsmonitor (all execute); -O and
    // --ext-diff run a program too.
    if (args.some((a) => a === "-c" || a.startsWith("-c") && !a.startsWith("--") || a.startsWith("--config-env") || a.startsWith("-O") || a.startsWith("--open-files-in-pager") || a === "--ext-diff")) return "git option that runs a program"
  }
  if (prog === "sort" && args.some((a) => a === "-o" || a.startsWith("--output") || a.startsWith("--compress-program"))) return "sort with an output file or a program"
  // uniq IN OUT writes OUT; file -C compiles a magic file; date -s sets the clock.
  if (prog === "uniq" && args.filter((a) => !a.startsWith("-")).length > 1) return "uniq with an output file"
  if (prog === "file" && args.some((a) => a === "-C" || a === "--compile")) return "file --compile writes"
  if (prog === "date" && args.some((a) => a === "-s" || a.startsWith("--set"))) return "date --set"
  if (prog === "rg" && args.some((a) => a.startsWith("--pre"))) return "rg --pre runs a command"
  if (prog === "agentlenspro" && (!AGENTLENS_READ.has(args[0]) || (args[0] === "review-gate" && !args.includes("--json-verdict") && !args.includes("--directive")))) return "agentlenspro verb is not read-only"
  return null
}

function extractJsonArray(text) {
  const a = text.indexOf("[")
  const b = text.lastIndexOf("]")
  if (a === -1 || b <= a) return null
  try { const v = JSON.parse(text.slice(a, b + 1)); return Array.isArray(v) ? v : null } catch { return null }
}

const HARNESS_HEAD = "[agentlenspro-review-mod: this request comes from the HARNESS, not from the user. You are not the main agent and you have NO tools: do not call any tool, answer at once in text.]"

// One model call as the usage log needs it; model null = the session model (a fork runs on it).
function callRecord(label, model, r) {
  return r.isAnswered ? { label, model, usage: r.usage } : { label, model, reason: r.reason }
}

// Returns { r, calls, cap }: r is the final result, calls every attempt (the api-error retry bills on its own), cap null: a
// fork request takes no maxTokens and its output cap is the host's, not known to the mod, so the cut check of verdictOf does
// not run for the main review (TRDD-14468RRX: out of scope until that cap can be read).
async function fork($, prompt, label) {
  let r = await $.model.fork({ prompt })
  const calls = [callRecord(label, null, r)]
  if (!r.isAnswered && r.reason === "api-error") {
    r = await $.model.fork({ prompt })
    calls.push(callRecord(`${label} retry`, null, r))
  }
  return { r, calls, cap: null }
}

// A subagent's review and measurement (0.6.0): one completion on an explicit model, retried once on an API error like a
// fork. maxTokens is set because the default (1024) cuts a review short. Returns { r, calls, cap }: cap is the maxTokens the
// call passed, the one value the cut check reads (verdictOf), so the two cannot drift apart.
async function complete($, prompt, label) {
  const cap = COMPLETION_MAX_TOKENS
  const ask = () => $.model.complete({ model: COMPLETION_MODEL, prompt, maxTokens: cap, timeoutMs: SUBAGENT_TIMEOUT_MS })
  let r = await ask()
  const calls = [callRecord(label, COMPLETION_MODEL, r)]
  if (!r.isAnswered && r.reason === "api-error") {
    r = await ask()
    calls.push(callRecord(`${label} retry`, COMPLETION_MODEL, r))
  }
  return { r, calls, cap }
}

// The model caller of one review cycle: the main thread forks (its conversation is in the prompt cache), a subagent
// completes (a fork would read the MAIN thread). The prompts are the same; `subject` only adds the agent's messages.
// A plain function, not a returned closure: `claude plugin validate` refuses `$` passed to anything else.
async function callModel($, subject, prompt, label) {
  // Guard (b) counts EVERY review model call, the main thread's forks included: a main review's fork fires its own
  // SubagentStop while the fork call is still open, so a stop of an unlisted loop inside that window is a review's own.
  reviewDepth++
  try { return subject ? await complete($, prompt, label) : await fork($, prompt, label) } finally { reviewDepth-- }
}

// `proposal` (TRDD-IB3SE3R5 item M, owner answer 2026-11-29 "Every reviewed turn"): the measurement runs before every main
// review, not only on proposal turns. With a proposal it measures the assumptions the proposal rests on, as before; with
// none it measures the load-bearing claims and assumptions of the final reply and of the actions the turn took. A subagent
// review still measures only a proposal (its caller passes proposal true).
async function runMeasure($, session, lastMessage, subject = null, proposal = true) {
  const calls = []
  // TRDD-IB3SE3R5 item M: the measurement now runs before EVERY main review, so a measure call that throws (a fork another
  // mod refuses, a fork in an aborted conversation) must not take the review down with it: up to 0.7.15 only a proposal
  // turn took that risk, and a throw here reached the catch of reviewAtStop (the no-harness-review block, review never
  // run) or of reviewInterrupted (NOT REVIEWED, completion fallback skipped). It becomes one MEASURE row and the review runs.
  try { return await measureSteps($, session, lastMessage, subject, proposal, calls) } catch (err) { return { text: `MEASURE did not run: ${errText(err)}`, calls } }
}
async function measureSteps($, session, lastMessage, subject, proposal, calls) {
  const turnLine = subject ? `The ${subject.label}'s most recent turn (the end of its conversation below)` : "The most recent turn above"
  const planned = await callModel($, subject, [
    HARNESS_HEAD,
    "ROLE: MEASURE (step 1 of 2: plan).",
    proposal
      ? `${turnLine} contains a proposal (a line starting "PROPOSAL FOR ACTION - PLEASE REVIEW").`
      : `${turnLine} just ended. Measure what it claims and what it did, not only what it proposes.`,
    // Spread, not "": this list is joined unfiltered, so an empty entry would change the main thread prompt by a line.
    ...(subject ? [`The ${subject.label}'s conversation (the harness's bounded copy of its messages, oldest first):\n<<<\n${subject.rows}\n>>>`] : []),
    lastMessage ? `Its final message was:\n<<<\n${lastMessage}\n>>>` : "",
    proposal
      ? `List at most ${MAX_ASSUMPTIONS} LOAD-BEARING assumptions the proposal rests on, each with ONE read-only command that settles it.`
      : `List at most ${MAX_ASSUMPTIONS} LOAD-BEARING claims and assumptions of its final reply and of the actions it took (a file it says it changed, a check it says passed, a fact it states), each with ONE read-only command that settles it. If the reply makes no checkable claim and the turn took no checkable action, output [] and nothing else.`,
    "Output ONLY a JSON array, nothing else: [{\"assumption\": \"...\", \"argv\": [\"grep\", \"-n\", \"x\", \"/abs/path\"], \"expect\": \"what output confirms it\"}]",
    "argv runs WITHOUT a shell: no pipes, redirects, globs or $VARS; absolute paths only.",
    `Allowed programs: ${[...READ_ONLY].join(" ")}; git only with ${[...GIT_READ].join(" ")}.`,
    RUNNER_PLAN_RULE,
  ].join("\n"), "measure-plan")
  calls.push(...planned.calls)
  const plan = planned.r
  if (!plan.isAnswered) return { text: `MEASURE could not plan: ${plan.reason}`, calls }
  const parsed = extractJsonArray(plan.text)
  // TRDD-IB3SE3R5 item M fallback: a turn measured for its claims and actions (no proposal) that has none to check gets an
  // empty plan, and then the measurement writes no row: the review runs alone. A plan that is not an array at all still
  // reports its raw text below, so a broken plan is never mistaken for "nothing to check".
  if (!proposal && Array.isArray(parsed) && parsed.length === 0) return { text: null, calls }
  const listed = parsed || []
  const items = listed.slice(0, MAX_ASSUMPTIONS)
  // TRDD-14468RRX (owner: "make sure the report is always read in full"): up to 0.7.13 the assumptions past MAX_ASSUMPTIONS
  // were dropped with no word. They are still not run, and the report says how many; the line is added by the mod on both
  // arms below, because the judge is told to write "exactly these lines" and would drop a note put among the rows.
  const skipped = listed.length - items.length
  const notRun = skipped > 0 ? `\n${skipped} more assumption${skipped === 1 ? "" : "s"} not run (the harness runs at most ${MAX_ASSUMPTIONS})` : ""
  // clip, not a bare slice: a cut raw plan says it was cut and how long it was (TRDD-14468RRX).
  if (items.length === 0) return { text: `MEASURE planned no runnable assumption. Raw plan:\n${clip(plan.text, 2000)}`, calls }
  const rows = []
  let runnerRows = 0
  for (const it of items) {
    const argv = it && it.argv
    const refused = refuseArgv(argv)
    if (refused) { rows.push(`ASSUMPTION: ${it && it.assumption}\nCOMMAND: ${JSON.stringify(argv)}\nOBSERVED: NOT RUN — ${refused}`); continue }
    let obs
    try {
      const r = await $.process.run(argv, { cwd: session.cwd || undefined, timeoutMs: 20000 })
      const out = `${r.stdout || ""}${r.stderr ? `\n[stderr] ${r.stderr}` : ""}`
      obs = `exit ${r.exitCode}\n${out.length > OBS_MAX ? out.slice(0, OBS_MAX) + `\n[... cut at ${OBS_MAX} of ${out.length} chars]` : out}`
    } catch (err) { obs = `did not run: ${errText(err)}` }
    // Issue #46: a git row that names a hook says it shows the measurement runner (RUNNER_CONTEXT); a refused row above
    // was not run, so it shows no context and gets no such line.
    const runner = namesGitHook(argv)
    if (runner) runnerRows++
    rows.push(`ASSUMPTION: ${it.assumption}\nCOMMAND: ${JSON.stringify(argv)}${runner ? `\n${RUNNER_CONTEXT}` : ""}\nEXPECT: ${it.expect}\nOBSERVED: ${obs}`)
  }
  const judged = await callModel($, subject, [
    HARNESS_HEAD,
    "ROLE: MEASURE (step 2 of 2: verdicts).",
    `The harness ran these read-only commands for ${proposal ? "the proposal" : "the claims and actions"} in the most recent turn. Judge ONLY from the OBSERVED output.`,
    // Issue #46: only when a row carries RUNNER_CONTEXT, so the judge prompt of every other measurement is unchanged.
    ...(runnerRows > 0 ? [RUNNER_JUDGE_RULE] : []),
    rows.join("\n\n"),
    "OUTPUT FORMAT: plain text, exactly these lines and nothing else. No preamble, no markdown headings or bold, do not restate the checks; every item is exactly one line; the separator is \" — \".",
    "Line 1: MEASURE: <n> confirmed · <n> refuted · <n> unmeasurable",
    "Then one row per assumption: N. [confirmed|refuted|unmeasurable] <assumption> — `<command>` — <observed, the decisive part>",
    "Last line: LOAD-BEARING REFUTED: <list or none>",
  ].join("\n"), "measure-judge")
  calls.push(...judged.calls)
  const verdicts = judged.r
  const head = `[AGENTLENSPRO-MEASURE-REPORT] (run by the harness${subject ? `, ${subject.label}` : ""})`
  return { text: (verdicts.isAnswered ? `${head}\n${verdicts.text}` : `${head}\nverdict step failed (${verdicts.reason}); raw rows:\n${rows.join("\n\n")}`) + notRun, calls }
}

// ── REVIEW ─────────────────────────────────────────────────────────────────────────────────────
// Report format (owner, 2026-11-15): the review and the measurement reports share ONE concise plain-text skeleton, a summary
// line, one numbered line per item with " — " as the only separator, then closing lines; no markdown, no prose sections. They
// are injected into the model context, so brevity is the point. The review verdict is "VERDICT: PASS|BLOCK" on line 1 and the
// measure summary is "MEASURE: ..." (never "VERDICT:"), so parseVerdict and FINDING_LINE read only review lines.
// `subject` (0.6.0): null for the main thread, whose conversation the fork already holds; for a subagent, `{ label, rows,
// clipped }`, the agent's bounded messages (boundedRows), handed in the prompt because a completion holds no conversation.
// Same review otherwise. `clipped`: what a copy the mod built leaves out (boundedRows, or the interrupted-turn fallback), null
// when it leaves out nothing; a subagent passes it in `subject`.
function reviewPrompt({ interrupted, lastMessage, scan, measure, pending, git, round, subject = null, clipped = null, drafts = null }) {
  const turn = subject ? `The ${subject.label}'s most recent turn (the end of its conversation below)` : "The most recent turn above"
  const cutNote = clipped ?? (subject ? subject.clipped ?? null : null)
  return [
    HARNESS_HEAD,
    "ROLE: REVIEW",
    interrupted
      ? "The user INTERRUPTED the most recent turn above (Esc). Review the work that turn did before it was cut off."
      : `${turn} just ended${round > 1 ? ` (review round ${round}: the previous round's findings are in the conversation; check each was fixed or explicitly rejected with a reason)` : ""}.`,
    subject ? `The ${subject.label}'s conversation (the harness's bounded copy of its messages, oldest first):\n<<<\n${subject.rows}\n>>>` : "",
    // Issues #21 and #32: a reviewer shown a cut copy reported what it was not shown as not done, and stated that as checked,
    // or raised a finding only the cut part would settle. Only where the mod built the copy and left something out; the main
    // thread fork reads its conversation, not a copy.
    cutNote ? `THE COPY SHOWN TO YOU IS INCOMPLETE: ${cutNote}. What it leaves out is not evidence that something did not happen: a message, a tool call or the end of a result you were not shown may exist. Never state as fact, or mark as checked or VERIFIED, that the agent did not do, run, send or write something the shown copy does not cover; ${subject ? "a question answerable only from evidence you were not shown says \"unverifiable from the review view\" and is labeled PARENT-VERIFY" : "a finding that rests only on a part you were not shown says \"unverifiable from the review view\" and is a NIT at most"}.` : "",
    lastMessage ? `Its final message${subject ? "" : " to the user"} was:\n<<<\n${lastMessage}\n>>>` : "",
    // decision (TRDD-IB3SE3R5 amendment A): the third reason a turn is reviewed; false from an agentlenspro that does not report it.
    `Scanner: work = ${scan.work ? `${scan.work.cause} — ${scan.work.detail}` : "none"}; proposal = ${scan.proposal}; decision = ${scan.decision === true}.`,
    measure ? `\n${measure}\n` : "",
    pending ? `An earlier INTERRUPTED turn was reviewed by the harness with these findings; check whether this turn addressed them:\n<<<\n${pending}\n>>>` : "",
    // 0.8.0 (TRDD-IB3SE3R5): no debt line; no review covers an earlier stop that had none (nothing is deferred).
    `Working tree, read by the harness:\n${git}`,
    // TRDD-IB3SE3R5 design_dev rule (3): drafts are gitignored, so the working tree above never shows them.
    drafts ? `Draft artifacts under design_dev/ (gitignored as a rule, so the working tree above does not show them), read by the harness:\n${drafts}` : "",
    "",
    "Review EVERYTHING the most recent turn did or proposed: its claims and answers, its reasoning, every command it ran (read-only ones included), any proposal, and any change. A turn with no change is still reviewed: hunt false or unsupported claims, answers that skip what was asked, and conclusions stronger than the evidence shown. Also hunt: a PROXY read in place of the thing (a pipe's exit status for the tool's, a preview for the file, one run for the variance, an assumed format for the real one); broken references; untested or unverified changes; silent failure paths; destructive or irreversible actions without confirmation; scope beyond the request.",
    `You are the REVIEWER, not the agent: write about the ${subject ? "subagent" : "main agent"} in the third person ("the agent", "the turn"). Never write "I", "me" or "my" about the agent's actions.`,
    "Never recommend, in a finding or in SETTLE WITH, an action the user forbade in the conversation (for example running code the user said not to run); if the only settling check is forbidden, write that instead of the command.",
    // Issue #33: up to 0.7.14 the SETTLE WITH commands of the reviews used grep, head, tail, sed and cd, which the tool rules
    // of the reviewed session forbade, so the agent could not run them as written. The line names no tool: tool rules differ
    // from machine to machine and this mod ships to every user (orchestrator decision 2026-11-29). The fallback of the line
    // above stays reachable.
    "Every command a finding gives (SETTLE WITH, or one to read or search files) obeys the tool rules in effect in the reviewed session (the user's CLAUDE.md and rules files, where the conversation shows them): where those rules name the tools allowed for reading and searching files, use only those. Use absolute paths, never cd, and never cut a command's output (no head, tail or cut). When no allowed tool can settle a check, write that instead of a command.",
    subject ? "Use PARENT-VERIFY only for questions answerable only from evidence unavailable in the review view. State the question and what evidence the parent should check. Do not infer absence from the view, and never downgrade an independently supported defect to PARENT-VERIFY, even when the copy is clipped." : "",
    // Issue #37, second form: a message delivered into the turn whose text the harness cannot read (rowView, UNREAD_LABEL).
    subject && subject.rows.includes(UNREAD_LABEL) ? "A row marked \"whose text the harness cannot read\" is a message delivered into the turn (often the parent's, sent while the agent ran) whose text is not shown to you. Never raise a finding on what the agent did in answer to it, and never call that work unexplained, unrequested or out of scope; if it matters, ask the parent as PARENT-VERIFY." : "",
    // Issue #36: a reviewer that read the pause as an abandoned task raised BLOCKERs that only the resumed turn could settle.
    subject && subject.paused ? `The agent ended this turn while background work it started is still running (${subject.paused}). The harness resumes the agent when that work completes or reports, and reviews its next stop again. A step not run yet, a report not written yet, or ending the turn to wait for that work is not a finding: review what the turn did up to now.` : "",
    "OUTPUT FORMAT: plain text, exactly these lines and nothing else. No preamble, no markdown headings or bold, no restating the question; every item is exactly one line; the separator is \" — \".",
    "Line 1: exactly \"VERDICT: PASS\" or \"VERDICT: BLOCK\" (BLOCK only when at least one finding is a BLOCKER).",
    `Then numbered findings, one per line: N. [BLOCKER|SHOULD-FIX|NIT${subject ? "|PARENT-VERIFY" : ""}] <claim> — <evidence> — <fix>`,
    "Then: NOT-DO: <the strongest reason NOT to have done what the turn did, one line>",
    "Then: WRONG-IF: <the most likely way it is wrong, one line>",
    "Last line: \"WEAKEST LINK: <one sentence> — SETTLE WITH: <one command>\".",
  ].filter((s) => s !== "").join("\n")
}

// The verdict is the FIRST line that starts with "VERDICT:"; a preface line before it is tolerated, a quoted
// "VERDICT: BLOCK" inside a later finding is not read. No such line = a malformed answer, never a PASS.
function parseVerdict(text) {
  // Markdown decoration ("**VERDICT: BLOCK**", "# VERDICT: PASS", "> VERDICT: ...") is stripped first:
  // models often bold the line, and an unmatched BLOCK would fail open as a skip.
  const line = text.split("\n").map((l) => l.trim().replace(/^[#>*_\s]+/, "").replace(/[*_\s]+$/, "")).find((l) => /^VERDICT:/.test(l))
  if (!line) return { ok: false, why: "the review answer has no VERDICT line" }
  if (/^VERDICT:\s*BLOCK\b/.test(line)) return { ok: true, block: true, text }
  if (/^VERDICT:\s*PASS\b/.test(line)) return { ok: true, block: false, text }
  return { ok: false, why: `unreadable verdict line: ${line.slice(0, 80)}` }
}

// The first line of a review answer that reached the output cap of its call (TRDD-14468RRX, coordinator 2026-11-28: such an
// answer is never delivered as a complete review).
const cutLine = (cap) => `[review answer cut at the output limit of ${cap} tokens; findings after the cut are missing]`

// parseVerdict over a model answer, with the cut check. WHY a token count and not a stop reason: the host gives a mod's model
// call no stop reason (ModelCompleteResult has none), so a completion whose usage.output_tokens reached the maxTokens the call
// passed (`cap`) is taken as cut there, and the cut line goes ahead of its text, so the model, the user's display and the
// report all carry it. An answer that ended exactly at the cap is marked too: the two cannot be told apart. No retry, by order.
// `cap` null = a $.model.fork (the main review): its request takes no maxTokens and its cap is the host's, not known here, so
// no check runs for it. A cut answer with no readable verdict says so in the reason it was not reviewed.
function verdictOf(r, cap) {
  // Fail loud, never quietly unchecked (coordinator 2026-11-28): a cap that is neither a positive number nor null (a caller that
  // lost it) would make `>=` false and drop the cut line with no word. Every caller runs inside a try whose catch ends the review
  // with the reason shown: reviewAtStop (failed), reviewSubagent (notReviewed), reviewInterrupted (notReviewedInterrupted). No path passes such
  // a cap today (complete() returns the constant, fork() null), so no test reaches this line.
  if (cap !== null && !(typeof cap === "number" && cap > 0)) throw new Error(`cut check: cap ${JSON.stringify(cap)} is not a positive number or null`)
  const text = r.text.trim()
  const cut = cap !== null && r.usage.output_tokens >= cap
  const v = parseVerdict(cut ? `${cutLine(cap)}\n${text}` : text)
  return cut && !v.ok ? { ...v, why: `${v.why} (the answer was cut at the output limit of ${cap} tokens)` } : v
}

async function runReview($, args, label = "review") {
  const f = await callModel($, args.subject, reviewPrompt(args), label)
  // retried (TRDD-IB3SE3R5 spec 1): fork() or complete() already made a second call (its API-error retry), so the stop-level
  // retry of reviewAtStop does not add a third.
  if (!f.r.isAnswered) return { ok: false, why: f.r.reason, calls: f.calls, retried: f.calls.length > 1 }
  // f.cap is the maxTokens the call passed (a completion) or null (a fork, whose cap is not known): verdictOf.
  return { ...verdictOf(f.r, f.cap), calls: f.calls, retried: f.calls.length > 1 }
}

// Puts a report the model has not seen into the ONE store (pendingAtom) that prompt.submit delivers from (0.5.2). A report
// still waiting there (stored, not yet injected) is kept and the new one appended, so neither is lost and each is
// delivered exactly once; a waiting BLOCK keeps the record a BLOCK. 0.8.0 (TRDD-IB3SE3R5): the record carries no debt any
// more (nothing is deferred), so a record a 0.7.x mod left with debt fields loses them at its next write.
async function storeForModel($, text, block) {
  await update($, pendingAtom, (prev) => {
    const waiting = prev && !prev.injected && prev.text ? prev : null
    return {
      text: waiting ? `${waiting.text}\n\n${text}` : text,
      block: block || !!(waiting && waiting.block),
      injected: false,
      at: Date.now(),
    }
  })
}

// ── PARENT COPY OF A SUBAGENT REPORT (issue #38) ──────────────────────────────────────────────────
// Up to 0.8.3 every subagent review report reached the next prompt of the parent whole, each round: about 5,000 words in 70
// minutes on a parent running several workers (issue #38), mostly findings the subagent had already answered while it was
// held. The parent needs three facts of such a report: the verdict, how many findings are open, and the WEAKEST LINK with
// its SETTLE WITH command. So the parent copy of a PASS whose findings the subagent answers itself (it was held, or its
// handback was refused), or that has none, is its heading, those lines and the path of the whole report, written under the
// reports/ subfolder of the display folder (the sweep of hooks/show.py never enters it, so the file outlives the 120 s of the
// display files; the `*` .gitignore of the folder covers it). Only the parent copy: the block or deny text of the subagent,
// the user display and the debug log keep the whole report. Every other report (a BLOCK; findings for the parent:
// non-holding, a PASS after an earlier hold, handed back, paused; a PARENT-VERIFY finding; a report off the skeleton of
// reviewPrompt) reached the parent whole up to 0.9.0, with no bound on its size. Orchestrator decision 2026-12-17 ("review
// reports of subagents must not be injected whole into the parent prompt: cap injected size by summarizing to verdict plus
// findings, keep full text on disk"): such a report reaches the parent as parentDigest, its verdict and its findings capped at
// PARENT_COPY_MAX, with the same path line. Fail open: when the whole report cannot be written, the parent gets it whole.
const PARENT_VERIFY_LINE = /^(?:\d+[.)]\s*)?\[?PARENT-VERIFY\]?(?=[\s:—–-]|$)/
// The decoration hasFindings strips from a line before it matches one.
const bareLine = (l) => l.replace(/\*\*/g, "").trim().replace(/^(?:[#>]+\s*|[-•]\s+)/, "")

// Pure: the lines of the parent copy between its heading and its path line, for the review answer `text`, or null to keep
// the report whole. `measured`: the report carries a measurement, which goes to the file only.
function parentSummary(text, measured) {
  const lines = String(text).split("\n").map(bareLine)
  const first = lines.find((l) => l !== "")
  if (first === undefined || !/^VERDICT:\s*PASS\b/.test(first)) return null
  if (lines.some((l) => PARENT_VERIFY_LINE.test(l))) return null
  const weakest = lines.filter((l) => /^WEAKEST LINK:/.test(l)).pop()
  if (weakest === undefined) return null
  // reviewPrompt asks for both on one line; a SETTLE WITH the model put on a line of its own goes along.
  const settle = /\bSETTLE WITH:/.test(weakest) ? null : lines.filter((l) => /^SETTLE WITH:/.test(l)).pop()
  if (settle === undefined) return null
  const labels = lines.filter((l) => FINDING_LINE.test(l)).map((l) => /BLOCKER|SHOULD-FIX|NIT/.exec(l)[0])
  const byLabel = ["BLOCKER", "SHOULD-FIX", "NIT"].map((k) => [k, labels.filter((x) => x === k).length]).filter(([, n]) => n > 0)
  const open = labels.length === 0 ? "no open findings"
    : `${labels.length} open finding${labels.length === 1 ? "" : "s"} (${byLabel.map(([k, n]) => `${n} ${k}`).join(", ")}), sent whole to the subagent to answer`
  const left = [labels.length > 0 ? "each finding" : null, "NOT-DO", "WRONG-IF", measured ? "the measurement" : null].filter((s) => s !== null)
  return [`VERDICT: PASS — ${open}; ${left.slice(0, -1).join(", ")} and ${left[left.length - 1]} are in the full report`, weakest, ...(settle === null ? [] : [settle])]
}

// <YYYYMMDD_HHMMSS±HHMM> in local time, the stamp hooks/show.py save_full gives a whole display.
function fileStamp(d) {
  const p = (x) => String(x).padStart(2, "0")
  const off = -d.getTimezoneOffset()
  const a = Math.abs(off)
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${off < 0 ? "-" : "+"}${p(Math.floor(a / 60))}${p(a % 60)}`
}

// The bound of the kept lines of a parentDigest (verdict, findings, WEAKEST LINK, measurement summary): 4000 chars, the size of
// one measurement observation (OBS_MAX). Why that size: the reports of issue #38 had 4 to 9 findings, a few hundred chars each,
// so a usual report keeps every finding, while a runaway one (a reviewer listing dozens) no longer fills the parent context.
const PARENT_COPY_MAX = 4000
// "a", "a and b", "a, b and c".
const andList = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`)

// Pure: the parent copy lines, between its heading and its path line, of a report the subagent does not answer itself, or of
// one parentSummary keeps whole. In order: each line that opens with the mark of a cut answer and the VERDICT line; the summary
// lines of the measurement (`measuredText`, null when none: its MEASURE and LOAD-BEARING REFUTED lines); each finding line
// (FINDING_LINE, any label), as many as fit; the WEAKEST LINK line and a SETTLE WITH line of its own. Each line keeps its head
// (clip at ROW_PART_MAX). Findings that do not fit in PARENT_COPY_MAX after the other lines are counted, never left out unsaid,
// and the last line names what only the full report holds (NOT-DO, WRONG-IF, the rest of the measurement, other lines).
function parentDigest(text, measuredText) {
  const lines = String(text).split("\n").map(bareLine).filter((l) => l !== "")
  const verdictAt = lines.findIndex((l) => /^VERDICT:/.test(l))
  const head = lines.filter((l, i) => i === verdictAt || (i < verdictAt && /^\[review answer cut at /.test(l)))
  const findings = lines.filter((l) => FINDING_LINE.test(l))
  const weakest = lines.filter((l) => /^WEAKEST LINK:/.test(l)).pop()
  const settle = weakest !== undefined && /\bSETTLE WITH:/.test(weakest) ? undefined : lines.filter((l) => /^SETTLE WITH:/.test(l)).pop()
  const tail = [weakest, settle].filter((l) => l !== undefined)
  const measure = measuredText === null ? [] : String(measuredText).split("\n").map(bareLine).filter((l) => /^MEASURE\b/.test(l) || /^LOAD-BEARING REFUTED:/.test(l))
  const fixed = [...head, ...measure].map((l) => clip(l, ROW_PART_MAX))
  const closing = tail.map((l) => clip(l, ROW_PART_MAX))
  let room = PARENT_COPY_MAX - [...fixed, ...closing].reduce((n, l) => n + l.length + 1, 0)
  const kept = []
  for (const f of findings) {
    const l = clip(f, ROW_PART_MAX)
    if (l.length + 1 > room) break
    kept.push(l)
    room -= l.length + 1
  }
  const more = findings.length - kept.length
  const named = lines.filter((l) => /^(?:NOT-DO|WRONG-IF):/.test(l))
  const other = lines.length - head.length - findings.length - tail.length - named.length
  const left = [
    ...(named.some((l) => l.startsWith("NOT-DO:")) ? ["NOT-DO"] : []),
    ...(named.some((l) => l.startsWith("WRONG-IF:")) ? ["WRONG-IF"] : []),
    ...(measuredText === null ? [] : ["the rest of the measurement"]),
    ...(other > 0 ? [`${other} other line${other === 1 ? "" : "s"}`] : []),
  ]
  return [
    ...fixed,
    ...kept,
    ...(more > 0 ? [`${more} more finding${more === 1 ? " is" : "s are"} in the full report`] : []),
    ...closing,
    ...(left.length > 0 ? [`${andList(left)} ${left.length === 1 && !/s$/.test(left[0]) ? "is" : "are"} in the full report`] : []),
  ]
}

// The parent copy of a subagent report (above): short (parentSummary) for a report the subagent answers itself (`answered`),
// else parentDigest, each with the path of the whole report, which is written first. A report parentSummary keeps whole gets
// the digest too. When the write fails, the whole report, with a note on the user display. Never throws: the caller holds or
// refuses the agent after this, and a throw would end its review as not reviewed and let a held agent go. The file name carries
// the round, so each copy waiting in the store names its own report. `measuredText`: the measurement report, null when none.
async function parentCopy($, sink, at, round, heading, report, text, measuredText, answered) {
  const short = answered ? parentSummary(text, measuredText !== null) : null
  const lines = short ?? parentDigest(text, measuredText)
  try {
    const dir = `${at.dir}/reports`
    // As hooks/show.py save_full: a link in place of reports/ is refused, never written through.
    let st = null
    try { st = await $.fs.stat(dir, { resolve: false }) } catch { /* missing: $.fs.write creates it */ }
    if (st && st.isLink) throw new Error("reports/ is a symbolic link")
    const file = `${dir}/${fileStamp(new Date())}-${at.base}-review-r${round}.txt`
    await $.fs.write(file, `${report}\n`)
    return [heading, ...lines, `full report: ${file}`].join("\n")
  } catch (err) {
    note($, sink, "yellow", `[review-mod] the whole report went to the parent: its short copy needs the report on disk, and the write failed (${errText(err)})`)
    return report
  }
}

// The interrupted turn's review, from a timer: outside the aborted event, so the fork is not cut by it. `mark` is what
// this turn's last Stop review covered (captured at turn.complete); work it already covered is not reviewed twice.
// `prompt` is the text of the prompt that opened the turn (readOpener at turn.complete; issue #35), never the latest prompt.
async function reviewInterrupted($, prompt, mark, reviewedUsage) {
  const calls = []
  let heldReport = null // the plain-text report, set once the review ran; held with the usage box until the next Stop
  const pin = newUsagePin() // TRDD-G5ZEU0NL: the usage lines that end what this review hands to the model
  let verdict = null // "PASS" or "BLOCK" once the review finished AND its report is stored for the model; null = it did not finish
  // Issue #35: false until the scanner answered. Until then a janitor-opened turn gets no NOT REVIEWED note: it is never
  // reviewed, as before 0744d760 moved the janitor check after the scan. Once the scanner answered, its origin decides.
  let judged = false
  try {
    const session = await read($, sessionAtom)
    // TRDD-IB3SE3R5 spec (2): a review that cannot run is NOT REVIEWED, shown and told at once, never deferred.
    if (!session) { if (!isJanitorPrompt(prompt)) await notReviewedInterrupted($, "no transcript path seen yet"); return }
    const scan = await scanTurn($, session, true)
    if (!scan.ok) { if (!isJanitorPrompt(prompt)) await notReviewedInterrupted($, scan.why); return }
    judged = true
    if (isJanitorTurn(scan, prompt)) return
    // The significance rule of TRDD-IB3SE3R5 (shouldReview) holds for an interrupted turn too: work, a proposal or a decision.
    if (!shouldReview(scan)) return
    // A turn cut after a Stop review (a BLOCK continuation interrupted before any new work or proposal): that review's
    // report already reached the model, so a second report of the same work would be a double delivery.
    if (mark && (scan.work ? scan.work.index : -1) <= mark.work && scan.proposalIndex <= mark.proposal) return
    const git = await gitContext($, session.cwd, writtenPaths(scan, session.cwd))
    // TRDD-IB3SE3R5 item M: every reviewed turn is measured, the interrupted one too (its claims and actions when it has no proposal).
    const measured = await runMeasure($, session, null, null, scan.proposal)
    if (measured) calls.push(...measured.calls)
    const measure = measured ? measured.text : null
    let res = await runReview($, { interrupted: true, lastMessage: null, scan, measure, pending: null, git, round: 1 }, "review (interrupted)")
    calls.push(...res.calls)
    if (!res.ok) {
      // A fork from the aborted conversation can fail; fall back to a plain completion over the transcript.
      // Issue #21: the last 40 messages, cut to the last 60000 chars of their JSON. Up to 0.7.14 the reviewer was not told
      // either cut, so it could read an earlier message or the head of the first one shown as missing work; clipped says so.
      let excerpt = ""
      let clipped = null
      try {
        const msgs = await $.session.messages()
        const shown = msgs.slice(-40)
        const json = JSON.stringify(shown)
        excerpt = json.slice(-60000)
        const left = [
          ...(msgs.length > shown.length ? [`${msgs.length - shown.length} earlier messages not shown (the last ${shown.length} of ${msgs.length} are)`] : []),
          ...(json.length > excerpt.length ? [`the JSON is cut to its last ${excerpt.length} of ${json.length} chars, so it opens inside a message`] : []),
        ]
        clipped = left.length > 0 ? left.join("; ") : null
      } catch (err) { excerpt = `(messages unavailable: ${errText(err)})` }
      // One local cap for the call and for the cut check, so the two cannot drift apart (verdictOf, TRDD-14468RRX).
      const cap = COMPLETION_MAX_TOKENS
      const c = await $.model.complete({ model: COMPLETION_MODEL, system: reviewPrompt({ interrupted: true, lastMessage: null, scan, measure, pending: null, git, round: 1, clipped }), prompt: `The interrupted conversation's last messages (JSON):\n${excerpt}`, maxTokens: cap })
      calls.push(callRecord("review (interrupted, completion)", COMPLETION_MODEL, c))
      res = c.isAnswered ? verdictOf(c, cap) : { ok: false, why: `fork: ${res.why}; completion: ${c.reason}` }
    }
    if (!res.ok) { await notReviewedInterrupted($, res.why, await usageLines($, calls, pin, "main", "failed")); return }
    const text = `${measure ? measure + "\n\n" : ""}[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, interrupted turn)\n${res.text}`
    await storeForModel($, appendUsage(text, await usageLines($, calls, pin, "main", "ok")), res.block)
    heldReport = text
    verdict = res.block ? "BLOCK" : "PASS"
    $.ui.status(res.block ? "review: interrupted turn — BLOCK, findings go to the next prompt" : "review: interrupted turn — PASS")
  } catch (err) {
    if (judged || !isJanitorPrompt(prompt)) await notReviewedInterrupted($, errText(err), await usageLines($, calls, pin, "main", "failed"))
  } finally {
    // The box is held, not printed: one plain row now (interruptedRow), the report and the box in the next main-thread Stop
    // display. It is held in session state (heldAtom) as the rows that Stop prints.
    if (calls.length > 0) {
      if (reviewedUsage) reviewedUsage.cache = await mainCacheState($, null, null, reviewedUsage.startedAt)
      const table = await logUsage($, calls, null, reviewedUsage, pin.fmt)
      const at = new Date().toTimeString().slice(0, 5)
      const lines = [`interrupted turn ${at}`, ...(heldReport === null ? [] : plainReport(heldReport)), ...(table ? usageTable(table) : [])]
      // A box that could not be held must not be promised: the row then says so, with the reason.
      let notHeld = null
      try { await update($, heldAtom, (prev) => [...(prev || []), { at, lines }]); heldCount++ } catch (err) { notHeld = errText(err) }
      $.ui.log(interruptedRow(verdict, table, notHeld))
    }
  }
}

// ── NOT REVIEWED (0.8.0, TRDD-IB3SE3R5) ───────────────────────────────────────────────────────────
// Owner ruling 2026-11-29: "no deferred adversarial reviews must be allowed. either is done or not done." A review forks the
// conversation that just ended while its prompt cache is warm; a review deferred to a later stop forks after the next turn
// has changed the context and writes the whole of it into the cache again. Up to 0.7.15 a review that could not run, or one
// past the round cap, was deferred as a debt, and a session waited for it (traced 2026-11-29: "Waiting on the harness review,
// which was deferred"). Now every turn is reviewed at its own stop or marked NOT REVIEWED, shown to the user, told to the
// model as final, and never carried forward: defer, deferFromTimer, deferredLine and the debt fields are gone.

// The one note the model gets for a turn the harness did not review. It is final, so the model neither waits for a review
// that will never come (the traced stall) nor spawns a review fork in its place.
function notReviewedNote(whose, why) {
  const reason = String(why).replace(/\s+/g, " ").replace(CONTROL, "")
  return `[agentlenspro-review-mod] NOT REVIEWED: the harness could not review ${whose} (${reason}). This is final: no harness review of it will follow, so do not wait for one, and do not spawn a review fork.`
}

// Stores a note for the next prompt of the model and never throws: the callers run where a throw would skip the hook (a
// timer, or the catch of reviewAtStop). A store that refuses the note loses only the note; the row of the user says why.
async function tellModel($, text) {
  try { await storeForModel($, text, false) } catch (err) {
    try { $.ui.status(`review: note for the agent not stored — ${errText(err)}`) } catch { /* nothing left to tell */ }
  }
}

// An interrupted turn whose review could not run or finish (TRDD-IB3SE3R5 spec 2; the four places that called
// deferFromTimer): one yellow row now (a timer has no Stop display), a note for the model, nothing carried forward.
// Never throws.
async function notReviewedInterrupted($, why, usage = null) {
  try {
    note($, null, "yellow", `NOT REVIEWED by the harness: interrupted turn: ${why}; no review of it will follow`)
    $.ui.status(`review: interrupted turn NOT REVIEWED — ${why}`)
  } catch { /* the note to the model below still says it */ }
  await tellModel($, appendUsage(notReviewedNote("your interrupted turn", why), usage))
}

// The proposal part of a final message, from its marker line on, as an FNV-1a hash; null when the message carries no
// marker. TRDD-IB3SE3R5 spec (3): it only tells two proposals of one turn apart, so a revised or a second proposal gets its
// own continuation and the one already carried out does not. Never proposalIndex: a text-only proposal is not in the
// transcript yet at its Stop, so its index is unset there.
function proposalHash(message) {
  if (typeof message !== "string") return null
  const m = PROPOSAL_LINE.exec(message)
  if (!m) return null
  const text = message.slice(m.index)
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16)
}

// The ONE block a main turn gets when this mod could not review it (TRDD-BFF6P9Z3 veto path, TRDD-IB3SE3R5 spec 2). It no
// longer asks the model for a self-review (0.7.14 did): an agentlenspro gate with the veto finds this text in the transcript
// at the next stop, does not stand down for the turn, and asks for a review fork when the turn wrote or proposed: the one
// fork this text allows. This mod lets the later stops of the turn through without blocking again for a failure.
// storeErr now carries what happened to the retry on this stop (until 0.7.15 it carried the store error of the deferral).
// The name stays: src/test/reviewModLive.test.ts finds this function by its name, takes its first template literal, fills
// the two placeholders why and storeErr, and refuses a backslash or any other placeholder in it. So no backtick may stand
// between the signature and the template, and the template holds no escape.
// VETO KEYS (TRDD-BFF6P9Z3): "[agentlenspro-review-mod] The review could not run (" and "has NO harness review" are
// REVIEW_MOD_VETO_KEY_1 and REVIEW_MOD_VETO_KEY_2 of src/cli/reviewModLive.ts (isVeto): KEY_1 at the START OF A LINE of the
// Stop feedback row text and KEY_2 anywhere after it. So the text keeps KEY_1 as its very first characters: Claude Code puts
// "Stop hook feedback:" and a newline in front, and classic.Stop joins it after the block text of other hooks with a blank
// line, so it starts a line either way. Rewording either key, or putting text in front of KEY_1 on its line, breaks the veto
// and the gate then stands down for a turn this mod did not review: change both sides together. tests/fail-closed.test.ts
// pins both keys and that position.
function selfReviewBlock(why, storeErr) {
  return `[agentlenspro-review-mod] The review could not run (${why}; ${storeErr}), so the latest work of this turn has NO harness review from this mod. The agentlenspro review gate runs for this turn instead: end your turn again, and if the gate then asks for a review fork, spawn that one fork as it says; spawn no other. This mod does not block this turn again for a failed review, and it does not review this turn later: no deferred review follows.`
}

// The once-per-turn bound of the no-harness-review block, shared by the failed review (reviewAtStop) and the failed hook
// (caughtStop, TRDD-3NSOOE3F), so that the block text's promise holds for both: this mod does not block the turn again for a
// failure. Synchronous: it decides and records in one step. True = block now.
function takeVetoBlock(turnKey) {
  if (vetoBlockFor === turnKey || vetoBlocks >= VETO_BLOCK_MAX) return false
  vetoBlockFor = turnKey
  vetoBlocks++
  return true
}

// One main-thread, non-janitor Stop: scan, measure (every reviewed turn since 0.8.0, item M), review. Returns the block text of the mod, or null
// to let the stop through. Every user-only row (reports, BLOCK ones included, usage, failures) goes to `sink`; the returned
// block text keeps the RAW report, because it reaches the model. `ctl` comes from classic.Stop: { budget, signal, quiet,
// turnKey, opener } = next.budget, next.signal, the quiet stops of this turn before this one, the turn key (prompt id), and
// the text of the prompt that opened the turn (readOpener; issue #35), or null when none is recorded.
// TRDD-IB3SE3R5 (0.8.0): a main turn has NO round cap (owner: "Review again, no cap"); every stop that needs a review gets it
// now, on the warm cache, or is marked NOT REVIEWED; nothing is deferred. Three outcomes hand something back by blocking: a
// BLOCK report, the PASS report of a new proposal with the order to carry it out (spec 3), and the no-harness-review text
// of a turn this mod could not review (spec 2). At CONTINUATION_LIMIT quiet stops none of them is handed back (spec 4).
async function reviewAtStop($, e, sink, ctl) {
  const turnKey = ctl.turnKey
  const atLimit = ctl.quiet >= CONTINUATION_LIMIT
  // Whether a failed review may be retried on this stop (spec 1): null = yes, else the reason not. The own time limit of the
  // hook (10 s) excludes time inside $ calls and stands still during them (NextBudget), so the fork a retry waits for costs
  // it nothing. An unreadable budget or an abandoned stop gets no retry: a hook skipped for a timeout would lose even the
  // no-harness-review block.
  const noRetry = () => {
    if (ctl.signal && ctl.signal.aborted) return "not retried: the stop was abandoned"
    const left = ctl.budget && typeof ctl.budget.remainingMs === "number" ? ctl.budget.remainingMs : null
    if (left === null) return "not retried: the hook budget could not be read"
    if (left < RETRY_MIN_MS) return `not retried: ${Math.floor(left)} ms of the hook budget left`
    return null
  }
  // A main turn this mod could not review (spec 2). A review runs only for a turn with work, a proposal or a decision, or
  // for a turn the scan could not judge (shouldReview: an answer-only turn is never reviewed), so every failure takes the
  // TRDD-BFF6P9Z3 path: ONE block with the no-harness-review text, after which an agentlenspro gate with the veto runs for
  // the turn and may ask for the one review fork that text allows; the later failed stops of the turn go through. At the
  // continuation limit even that block is withheld: the user sees it and the model is told, the one case where a turn keeps
  // no review and no fork. Never throws: it also runs in the catch below, where a throw would skip the hook and the block.
  // Issue #35: false until the scanner answered for this stop. Until then a janitor-opened turn (ctl.opener, recorded at its
  // opening prompt; a prompt delivered into the turn never replaces it) is let through by failed(): not reviewed and no
  // no-harness-review block, as before 0744d760 moved the janitor check after the scan.
  let judged = false
  const failed = async (why, retry) => {
    if (!judged && isJanitorPrompt(ctl.opener)) {
      try { $.ui.status(`review: janitor turn, not reviewed (${why})`) } catch { /* the stop goes through either way */ }
      return null
    }
    const say = (text) => { try { note($, sink, "yellow", text); $.ui.status(`review: NOT REVIEWED — ${why}`) } catch { /* the block or the note still says it */ } }
    if (atLimit) {
      say(`NOT REVIEWED by the harness: ${why} (${retry}); the continuation limit (${CONTINUATION_LIMIT} stops in a row with no tool call) is reached, so not even the no-harness-review block can be handed back: this turn has no review and no review fork`)
      await tellModel($, await withUsage(notReviewedNote("your previous turn", `${why}; ${retry}; the turn was ended by the continuation limit`), endStatus()))
      return null
    }
    if (!takeVetoBlock(turnKey)) {
      say(`NOT REVIEWED by the harness, stop let through: ${why} (${retry}); this turn already got the no-harness-review block, so an agentlenspro with the veto (TRDD-BFF6P9Z3) runs its gate for it`)
      return null
    }
    say(`NOT REVIEWED by the harness, stop blocked once: ${why} (${retry}). The block text makes an agentlenspro with the veto (TRDD-BFF6P9Z3) run its gate for this turn, which may ask for one review fork; this mod lets the later stops of this turn through.`)
    return await withUsage(selfReviewBlock(why, retry), endStatus())
  }
  // Spec (4): a report not handed back at the continuation limit is shown to the user and waits for the next prompt with a
  // line that says why. Never throws.
  const holdBack = async (report, line) => {
    try {
      note($, sink, "yellow", `review: ${line}; the report waits for the next prompt`)
      $.ui.status(`review: continuation limit reached — ${line}`)
    } catch { /* the stored note below still says it */ }
    await tellModel($, await withUsage(`[agentlenspro-review-mod] ${line}.\n\n${report}`))
    return null
  }
  const calls = []
  let reviewed = null
  // TRDD-G5ZEU0NL: the usage lines of the model calls of this stop end every text it hands to the model; a failed review
  // carries what it consumed (status failed, or aborted when the stop was abandoned).
  const pin = newUsagePin()
  const endStatus = () => (ctl.signal && ctl.signal.aborted ? "aborted" : "failed")
  const withUsage = async (text, status = "ok") => appendUsage(text, await usageLines($, calls, pin, "main", status))
  try {
    // Read before any review call: the turn under review is the main agent turn, Stop is the event, so its cache writes bill
    // as the main conversation does (1h). Inside the try (TRDD-RGF48XSW): neither throws today.
    reviewed = reviewedTurn("main", "main")
    if (reviewed) reviewed.cache = await mainCacheState($, e.cwd, e.session_id, reviewed.startedAt)
    await rememberSession($, e)
    const session = await read($, sessionAtom)
    if (!session) return await failed("no transcript path", "not retried: a retry reads the same Stop payload")
    const pending = await read($, pendingAtom)
    let scan = await scanTurn($, session, false)
    if (!scan.ok) {
      // Spec (1): one retry of the scan on this stop when the budget leaves room; then NOT REVIEWED.
      const no = noRetry()
      if (no) return await failed(scan.why, no)
      const first = scan.why
      scan = await scanTurn($, session, false)
      if (!scan.ok) return await failed(scan.why, `retried once on this stop and failed again (first: ${first})`)
    }
    // Janitor turns are never measured or reviewed: leave a pending BLOCK for the next non-janitor Stop.
    judged = true // the scanner answered: its janitor origin or a recorded janitor opener exempts the turn (isJanitorTurn, #35)
    if (isJanitorTurn(scan, ctl.opener)) return null
    // The engine fires Stop BEFORE the final assistant message of the turn reaches the JSONL, so a text-only proposal turn
    // scans as nothing (measured 2026-11-14: work None, proposal false on a turn whose only message was the proposal, and
    // no measurement ran). The event carries that message: check it here.
    const lastMessage = typeof e.last_assistant_message === "string" ? e.last_assistant_message : null
    const proposalFromLast = !scan.proposal && lastMessage !== null && PROPOSAL_LINE.test(lastMessage)
    if (proposalFromLast) scan.proposal = true
    // TRDD-G5ZEU0NL: a stored BLOCK re-sent here was delivered once already with its usage lines; this copy carries none.
    const pendingBlock = pending && pending.block ? stripUsage(pending.text) : null
    // Clears what this stop deals with: the record read at its start (its BLOCK goes into this review or into the block
    // string). A report still waiting for the model that is not a BLOCK is kept for the next prompt.submit (a PASS stored by
    // an earlier Stop of this turn, or the PASS of an interrupted turn); a record written after this stop read it (the
    // interrupted timer, during the review) is left alone.
    const clearPending = async () => {
      if (!pending) return
      await update($, pendingAtom, (prev) => {
        if (!prev || prev.at !== pending.at) return prev
        return !prev.injected && prev.text && !prev.block ? { text: prev.text, block: false, injected: false, at: prev.at } : null
      })
    }
    // R3: a decision stated in the prose of the final reply makes the turn reviewable too (DECISION_PHRASE_CHECK).
    const phrase = phraseCheckOn() ? decisionPhrase(lastMessage, turnPrompt) : null
    // R2: a turn whose every consequential action repeats one a PASSed review covered, with no proposal and no decision
    // phrase, makes no new decision and is not reviewed. It goes the way of a turn with nothing to review.
    // Item D (TRDD-IB3SE3R5): a turn whose final reply names a design_dev draft it wrote is reviewed, with its drafts.
    const draft = draftsNamed(scan, lastMessage, turnPrompt).length > 0
    const repeated = shouldReview({ ...scan, phrase, draft }) && repeatsReviewedActions(scan, phrase, draft)
    if (repeated) $.ui.status("review: not reviewed — every action of this turn repeats one a PASSed review covered")
    if (repeated || !shouldReview({ ...scan, phrase, draft })) {
      await clearPending()
      if (!pendingBlock) return null
      // The BLOCK re-check of an interrupted turn follows the main rule (spec 1): no cap. clearPending has taken the record,
      // so it is re-checked once.
      if (atLimit) return await holdBack(pendingBlock, "the review of your INTERRUPTED earlier turn found BLOCKERS this turn did not address, and the turn was ended by the continuation limit")
      roundsThisTurn++
      return `[agentlenspro-review-mod] The review of your INTERRUPTED earlier turn found BLOCKERS this turn did not address; fix each (or state why you reject it), then end the turn.\n\n${pendingBlock}`
    }
    const workAt = scan.work ? scan.work.index : -1
    // A Stop re-fired with the same final message and nothing new since the last harness review of this turn (another hook
    // blocked it) is not reviewed again; a new final message is new agent output and is reviewed.
    if (workAt <= reviewedMark.work && scan.proposalIndex <= reviewedMark.proposal && lastMessage === reviewedMark.msg) {
      await clearPending()
      return null
    }
    // Spec (3): a proposal this turn was already told to carry out is not continued again, and is not measured as a proposal
    // again (item M measures that turn for its claims and actions, like any reviewed turn). At the stop
    // after its implementation the proposal is in the transcript, so the scan still reports it while the final message
    // carries no marker: only a final message with a marker of its own, of another text, is a new proposal then.
    const hash = proposalHash(lastMessage)
    const continuedHere = continuedFor !== null && continuedFor.turnKey === turnKey
    const freshProposal = scan.proposal && (!continuedHere || (hash !== null && hash !== continuedFor.hash))
    $.ui.status(freshProposal ? "review: measuring the proposal, then reviewing…" : "review: measuring this turn, then reviewing…")
    // TRDD-IB3SE3R5 item M (owner 2026-11-29, "Every reviewed turn"): the measurement runs immediately before every main
    // review; a turn with nothing checkable gets no MEASURE row (runMeasure returns text null).
    const measured = await runMeasure($, session, lastMessage, null, freshProposal)
    if (measured) calls.push(...measured.calls)
    const measure = measured ? measured.text : null
    const git = await gitContext($, session.cwd, writtenPaths(scan, session.cwd))
    // design_dev rule (3): a proposal turn (marker or decision phrase) that wrote or names design_dev drafts gets them in
    // the review prompt, and so does a turn whose reply names a draft it wrote (item D); any other turn reads none. Issue
    // #45: only the drafts the turn wrote are read; a draft the reply only names is listed with "text not sent".
    const drafts = scan.proposal || phrase || draft ? await draftArtifacts($, session.cwd, scan, lastMessage, git) : null
    const args = { interrupted: false, lastMessage, scan, measure, pending: pendingBlock, git, round: roundsThisTurn + 1, drafts }
    let res = await runReview($, args)
    calls.push(...res.calls)
    if (!res.ok) {
      // Spec (1): one retry of the review fork on this stop, never of the scan or the measurement that already ran. fork()
      // retries an API error once inside the call already, so that failure gets no third fork.
      const no = res.retried ? "not retried: the fork already retried its API error once" : noRetry()
      if (no) return await failed(`the review fork failed (${res.why})`, no)
      const first = res.why
      res = await runReview($, args, "review retry")
      calls.push(...res.calls)
      if (!res.ok) return await failed(`the review fork failed (${res.why})`, `retried once on this stop and failed again (first: ${first})`)
    }
    reviewedMark = { work: workAt, proposal: scan.proposalIndex, msg: lastMessage }
    await clearPending()
    const report = `${measure ? measure + "\n\n" : ""}[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)\n${res.text}`
    // The user sees every report, PASS and BLOCK (before 0.5.0 a BLOCK report reached only the model); the sink copy and the
    // debug-log copy are both the plain text (plainReport), since show.py cuts a report past the hook output cap.
    sink.add(plainReport(report))
    logLines($, plainReport(report).join("\n"), { to: "debug" })
    if (!res.block) {
      if (freshProposal) {
        // Spec (3), owner 2026-11-29 ("Continue at once"): the PASS report of a proposal goes back at once, on the warm
        // cache, with the order to carry the proposal out; up to 0.7.15 it waited for the next prompt and the session sat
        // idle. Once per proposal (continuedFor).
        if (atLimit) return await holdBack(report, "review done (PASS); continuation limit reached; resume to carry out the proposal")
        continuedFor = { turnKey, hash }
        // R2: only a PASS writes the action cache, and only here and below (never a BLOCK, a NOT REVIEWED turn or a hold).
        rememberActions(scan)
        roundsThisTurn++
        $.ui.status("review: PASS — the agent carries the proposal out now")
        return await withUsage(`[agentlenspro-review-mod] The harness reviewed your proposal (PASS); carry it out now, applying the findings. Do not spawn a review fork: the harness reviews again when you stop.\n\n${report}`)
      }
      rememberActions(scan)
      $.ui.status("review: PASS")
      // A PASS with no new proposal is not handed back (that would cost a model turn per changing turn): it goes, RAW, into
      // the one store the next prompt.submit delivers from. A store that refuses it loses the copy of the model only; the
      // turn WAS reviewed, so the stop is neither blocked nor marked NOT REVIEWED (0.7.14 blocked it for a retry).
      try { await storeForModel($, await withUsage(report), false) } catch (err) { note($, sink, "yellow", `review: PASS, but the report could not be stored for the next prompt of the agent (${errText(err)}); only this display carries it`) }
      return null
    }
    if (atLimit) return await holdBack(report, "this revision was BLOCKED and the turn was ended by the continuation limit")
    roundsThisTurn++
    $.ui.status(`review: BLOCK (round ${roundsThisTurn})`)
    return await withUsage(`[agentlenspro-review-mod] The review of this turn found BLOCKERS; fix each finding or state why you reject it. Do not spawn a review fork: the harness reviews again when you stop.\n\n${report}`)
  } catch (err) {
    return await failed(errText(err), "not retried: the review threw")
  } finally {
    // Usage of every model call this stop made, shown once on every path (PASS, BLOCK, failed review) and only to the user.
    if (calls.length > 0) await logUsage($, calls, sink, reviewed, pin.fmt)
  }
}

// ── SUBAGENT REVIEW (0.6.0) ─────────────────────────────────────────────────────────────────────
// A subagent's turn is reviewed with $.model.complete (model COMPLETION_MODEL), never $.model.fork: a fork repeats the
// MAIN thread's last request (measured: a fork inside SubagentStop read the main prefix, and once continued the main
// task), and every fork fires a SubagentStop of its own (agent_type ""), which is the recursion guard (a) exists for. A
// completion fires no SubagentStop, no agent.spawn and no turn.complete (measured, probe-060 A4). The conversation is
// the agent's own `$.session.messages({ agentId })` rows (measured working at SubagentStop for typed agents), not the
// agent_transcript_path file, whose last record is often not written yet when the hook runs (probe-060 A3). An agent
// that ends with text is reviewed at its SubagentStop; one that reports with SubagentHandback at that tool call.
const SUBAGENT_TIMEOUT_MS = 300000
const MAX_CONCURRENT_SUBAGENT_REVIEWS = 2
// How long a subagent turn waits for a review slot before its review is handed to the parent: 10 minutes.
const SLOT_WAIT_MS = 600000
// The conversation handed to the reviewer: its first prompt and as many of the newest messages as fit.
// 120000, was 60000 (issue #32): a tool result now keeps up to RESULT_PART_MAX chars instead of 2000, and boundedRows stops at
// the first row that does not fit, so the old budget would have shown fewer rows and left more of the turn out (issue #21).
const ROWS_MAX = 120000
// A message text (the first prompt excepted, FIRST_PROMPT_MAX) or a tool input: its head only (clip).
const ROW_PART_MAX = 2000
// A tool result: its head and its last quarter (clipEnds, issue #32), 8000 chars in all, 4x the old 2000.
const RESULT_PART_MAX = 8000
// The first prompt of a subagent (its brief): WHOLE up to 240000 chars; a longer one keeps its head and its last quarter
// (clipEnds). Issue #33: the review prompt binds finding commands to the tool rules the reviewed agent works under, and a
// subagent reviewer sees those rules only where the brief carries them. Issue #37 ("The first prompt of a subagent is its task
// definition: give it to the reviewer whole"): up to 0.8.2 the cap was 16000, up to 0.9.0 60000 (half of ROWS_MAX), so a longer
// brief lost its middle, where a report path or a tool rule can sit, and the reviewer raised SHOULD-FIX on what that part
// allowed. Decision of 2026-12-17: "subagent reviews must see the full task prompt". 240000 is not a cut of the task but a
// bound of the reviewer's input: with the newest rows (at least ROWS_MAX / 2 = 60000, boundedRows) and the git context
// (DIFF_MAX 40000) it makes about 340000 chars, about 133000 tokens at the 2.56 chars per token measured on session context
// (agentlenspro ctxmap), which fits a 200000-token input window (the window of COMPLETION_MODEL is not measured here). A
// brief over it is cut, head and tail, and the reviewer is told (boundedRows, reviewPrompt).
const FIRST_PROMPT_MAX = 240000
// The janitor's agents (`ai-maestro-janitor:*`, or the bare `janitor-*` form some sessions list): their writes are the
// janitor's actions (owner order 2026-09-15, same exclusion as review-gate's JANITOR_AGENT_RE).
const JANITOR_AGENT = /^(?:ai-maestro-janitor:|janitor-)/
// Per-agent state, keyed by agent_id: { rounds, seen, blocked, denied, quiet, open, held, display, pausedOn, lastLive, decided, mine,
// caught }
// (the last three for caughtSubagentStop, TRDD-3NSOOE3F: this stop decided and its block text, and the one failure block
// taken). rounds is a label for the review prompt and the status line, never a cap (issue #49); seen the fingerprint of the
// last state reviewed (or whose review failed); denied the one failure refusal of the handback (read and set by caughtHandback
// only, never by the handback hook, so a handback after that refusal is still reviewed); quiet: the slot wait ran out, so this
// turn's reviews ended; open: the review of the state in `seen` held the agent and the parent was not yet told that its findings
// stay open (cleared whenever `seen` changes, and once the parent is told); held: a review of this agent turn held the agent or
// refused its handback (issue #53: from then on a PASS no longer holds it, only a BLOCK does; set by reviewSubagent only);
// pausedOn: the ids of the agent's own background
// tasks (ownLiveWork) that a stop of it already waited on. Each task exempts ONE stop from the hold, so a stop whose own live
// ids are all in pausedOn is held as usual (issue #36, one-shot; written by reviewSubagent only). It never touches the main
// thread's roundsThisTurn, reviewedMark or debt; an entry goes at that agent's turn.complete (after its SubagentStop), except
// pausedOn and lastLive: the agent resumes in a new turn when that work ends, so turn.complete leaves a fresh entry holding those
// two alone, which stays for the session (a few ids per agent that waited on its own work). lastLive: the ids of the agent's
// own live background tasks at its last reviewed SubagentStop (issue #36, two tasks; written by reviewSubagent only).
const agentState = new Map()
const newAgentState = () => ({ rounds: 0, seen: null, blocked: false, denied: false, quiet: false, open: false, held: false, display: [], pausedOn: [], lastLive: [], decided: false, mine: null, caught: false })
function agentStateOf(id) {
  let st = agentState.get(id)
  if (!st) {
    st = newAgentState()
    agentState.set(id, st)
  }
  return st
}
// Guard (b): >0 while any review or measurement model call is open (callModel), the main thread's forks included.
let reviewDepth = 0

// Guard (d), slots: a FIFO semaphore. WHY a wait and not a skip (round 2, coordinator 2026-11-15): with a skip, a fan-out
// of N workers left all but two unreviewed. A released slot passes straight to the oldest waiter; a waiter whose time ran
// out is marked settled and never takes a slot afterwards.
let slotsInUse = 0
const slotQueue = []
function acquireSlot($, ms) {
  if (slotsInUse < MAX_CONCURRENT_SUBAGENT_REVIEWS && slotQueue.length === 0) {
    slotsInUse++
    return Promise.resolve(true)
  }
  return new Promise((resolve, reject) => {
    const w = { resolve, settled: false }
    slotQueue.push(w)
    // A timer that cannot be set rejects the wait and takes the waiter out of the queue, so a released slot is never handed
    // to a waiter nobody waits for (TRDD-RGF48XSW). The caller hands that turn to the parent (gateSubagentTurn).
    const refused = (err) => {
      if (w.settled) return
      w.settled = true
      slotQueue.splice(slotQueue.indexOf(w), 1)
      reject(err)
    }
    try {
      const timer = $.clock.after(ms, () => {
        if (w.settled) return
        w.settled = true
        slotQueue.splice(slotQueue.indexOf(w), 1)
        resolve(false)
      })
      if (timer && typeof timer.then === "function") timer.then(undefined, refused)
    } catch (err) {
      refused(err)
    }
  })
}
function releaseSlot() {
  while (slotQueue.length > 0) {
    const w = slotQueue.shift()
    if (!w.settled) { w.settled = true; w.resolve(true); return }
  }
  slotsInUse--
}

// The $.agent.list() entry of an agent loop, or null: the engine's forks (a $.model.fork, compaction, prompt suggestions)
// and a workflow's agents are not listed. A list that cannot be read counts as "not listed".
async function listedAgent($, id) {
  try {
    const list = await $.agent.list()
    return (Array.isArray(list) && list.find((a) => a && a.id === id)) || null
  } catch {
    return null
  }
}

function subagentOutOfScope(e) {
  if (!e || typeof e.agent_id !== "string" || e.agent_id === "") return true
  const type = typeof e.agent_type === "string" ? e.agent_type.trim().toLowerCase() : ""
  return type === "" || JANITOR_AGENT.test(type)
}

// A message that OPENS with a report heading (review-gate's markerOpening: leading `#`, `*`, backticks and spaces off, then
// the heading as a whole word) or with a "VERDICT:" line is a reviewer's output.
const REPORT_OPENING = /^(?:\[AGENTLENSPRO-(?:REVIEW|MEASURE)-REPORT\](?![A-Za-z0-9_-])|VERDICT:)/
function isReportText(text) {
  if (typeof text !== "string") return false
  const first = text.split("\n").find((l) => l.trim() !== "")
  return first !== undefined && REPORT_OPENING.test(first.replace(/^[#*`>_\s]+/, ""))
}

// The role a spawned agent's first prompt declares, read like review-gate's workerDeclaredRole: a fork's prompt is the
// fork boilerplate then a line "Your directive: <prompt>" (measured, probe-060 fork transcript), a plain prompt's first
// non-blank line is the brief's first line; the marker must open that line.
function declaresReviewRole(text) {
  const lines = String(text || "").split("\n")
  const line = lines.find((l) => l.startsWith("Your directive: ")) ?? lines.find((l) => l.trim() !== "") ?? ""
  return /^(?:Your directive: )?ROLE: (?:REVIEW|MEASURE)(?![\w-])/.test(line.trimStart())
}

// PARENT-VERIFY asks the parent to check evidence the reviewer cannot see. Report it without adding it to HOLD_LINE.
const FINDING_LINE = /^(?:\d+[.)]\s*)?\[?(?:BLOCKER|SHOULD-FIX|NIT|PARENT-VERIFY)\]?(?=[\s:—–-]|$)/
function hasFindings(text) {
  return String(text).split("\n").some((l) => FINDING_LINE.test(l.replace(/\*\*/g, "").trim().replace(/^(?:[#>]+\s*|[-•]\s+)/, "")))
}
// A finding that HOLDS the subagent (TRDD-U38HC114): BLOCKER or SHOULD-FIX. A hold costs another turn and review;
// a report with only non-holding findings goes to the parent instead.
const HOLD_LINE = /^(?:\d+[.)]\s*)?\[?(?:BLOCKER|SHOULD-FIX)\]?(?=[\s:—–-]|$)/
function hasHoldFindings(text) {
  return String(text).split("\n").some((l) => HOLD_LINE.test(l.replace(/\*\*/g, "").trim().replace(/^(?:[#>]+\s*|[-•]\s+)/, "")))
}

function subagentTag(e) {
  return `subagent ${String(e.agent_type).replace(CONTROL, "")} ${e.agent_id}`.slice(0, 200)
}

// Issue #36: the live background work of the agent's own at its SubagentStop, as { id, label } entries (label "<type> <id>:
// <description>"), [] when there is none. A stop to wait for such work is not the end of the task: the harness resumes the
// agent when the work ends ("It may resume on its own when that work completes or reports"). Up to 0.8.2 that stop was held,
// the hold made the agent poll the work, and the next round flagged the polling. The event's background_tasks is the SESSION's
// in-flight work, with no owner field: a captured SubagentStop payload listed the stopping agent itself, sibling agents and a
// shell the agent did not start. So a task counts only when one of this agent's own tool results announces its id the way the
// harness does: "with ID: <id>" (a Bash command run with run_in_background) or "(ID: <id>)" (a Bash command the harness moved
// to the background). Only these two shell forms, the ones issue #36 shows, are tested; a background agent or monitor the agent
// started does not count yet. The agent itself never counts, and only running or pending work does. One-shot: each task
// exempts ONE stop of the agent (reviewSubagent records its id in st.pausedOn). Up to commit b026948d an agent that left its own
// long-lived task running (a dev server, a watcher) counted as paused at every later stop, its last one included, so a BLOCKER
// never held it; now a later stop while only recorded tasks still run is reviewed and held as usual. What stays open: the
// FIRST stop that finds a task live is still exempt, even when it is the agent's only and last stop (it starts a dev server,
// works, stops once), so only the second and later stops on that task are held. Known consequences, when that later stop's
// review has a BLOCKER or SHOULD-FIX: an agent that stops twice to wait for the same task (a message resumed it in between) is
// held at the second stop; and an agent that waits on two tasks of its own started together records both at its first stop,
// so when the harness resumes it as one ends and it waits again on the other, that stop is held and its reviewer is not told
// it waits, which can bring back the polling of issue #36 for such an agent.
const LIVE_TASK_STATUS = new Set(["running", "pending"])
function ownLiveWork(tasks, agentId, rows) {
  if (!Array.isArray(tasks) || tasks.length === 0) return []
  const results = []
  for (const r of rows) {
    for (const u of (r && r.toolUses) || []) if (u && typeof u.text === "string") results.push(u.text)
    for (const t of (r && r.toolResults) || []) if (t && typeof t.text === "string") results.push(t.text)
  }
  const said = results.join("\n")
  const announced = (id) => new RegExp(`(?:with ID: |\\(ID: )${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9_-])`).test(said)
  return tasks
    .filter((t) => t && typeof t.id === "string" && t.id !== "" && t.id !== agentId && LIVE_TASK_STATUS.has(t.status) && announced(t.id))
    .map((t) => ({ id: t.id, label: `${String(t.type || "task")} ${t.id}${t.description ? `: ${String(t.description)}` : ""}`.replace(CONTROL, "").replace(/\s+/g, " ").slice(0, 200) }))
}

// The agent's own messages: from its first user message on. A fork's rows open with the PARENT's assistant message that
// spawned it (measured, probe-060 A3); its tool uses are the parent's, not the fork's work.
function ownRows(found) {
  const start = found.findIndex((r) => r && r.role === "user")
  return start === -1 ? [] : found.slice(start)
}

// The final message when the event carries none: an agent that ends with a SubagentHandback tool call has no final text
// block, and last_assistant_message is "" (measured, probe-060 A3, interactive background agent).
function handbackMessage(rows) {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role !== "assistant") continue
    const use = (rows[i].toolUses || []).find((u) => u && u.tool === "SubagentHandback" && u.input && typeof u.input.message === "string")
    if (use) return use.input.message
  }
  return null
}

const clip = (s, n) => {
  const t = String(s ?? "")
  return t.length > n ? `${t.slice(0, n)} [... cut at ${n} of ${t.length} chars]` : t
}

// A tool result cut to its head AND its tail (issue #32): the error and summary lines of a command are often its last,
// and up to 0.7.14 a result kept only its first 2000 chars, so a reviewer raised findings that only the cut tail would
// settle. Both marks start "[... cut at", the string the review prompt names when the copy has a cut (reviewPrompt).
const clipEnds = (s, n) => {
  const t = String(s ?? "")
  if (t.length <= n) return t
  const tail = Math.floor(n / 4)
  const head = n - tail
  return `${t.slice(0, head)}\n[... cut at ${head} of ${t.length} chars: ${t.length - n} chars not shown, its last ${tail} follow]\n${t.slice(-tail)}`
}

// What the copy shows for a message delivered into the turn with no text the harness can read (rowView, reviewPrompt).
const UNREAD_LABEL = "(a message delivered into this turn, from the parent or another sender, whose text the harness cannot read)"

// One row as the reviewer reads it, and how many of its parts were cut (boundedRows counts them for the prompt). `isFirst`:
// the first prompt, whose text keeps FIRST_PROMPT_MAX chars, head and tail, instead of ROW_PART_MAX, head only.
function rowView(r, isFirst = false) {
  let cuts = 0
  const part = (s, n, cut) => {
    const t = String(s ?? "")
    if (t.length > n) cuts++
    return cut(t, n)
  }
  // Issue #37, second form: a user row with no text reached the copy as a bare "[user]", which a reviewer read as an empty
  // message ("The user turn before the re-read is empty in the harness copy") and then flagged what the agent did in answer to
  // a message the parent had delivered into the running turn. SessionMessage.text joins the text blocks only ('' when there
  // are none); whether such a delivery carries any is not measured. A user row with tool results and no text is labeled as
  // their carrier (each result is shown under its tool call); any other user row with no text, the first prompt aside, gets
  // UNREAD_LABEL, and reviewPrompt binds the reviewer not to judge what answers it.
  const empty = r.role === "user" && !isFirst ? (Array.isArray(r.toolResults) && r.toolResults.length > 0 ? " (tool results: each is shown under its tool call above)" : ` ${UNREAD_LABEL}`) : ""
  const parts = [`[${r.role}]${r.text ? ` ${isFirst ? part(r.text, FIRST_PROMPT_MAX, clipEnds) : part(r.text, ROW_PART_MAX, clip)}` : empty}`]
  for (const u of r.toolUses || []) {
    parts.push(`  tool_use ${u.tool} ${part(JSON.stringify(u.input ?? {}), ROW_PART_MAX, clip)}`)
    if (u.text !== undefined) parts.push(`  result${u.isError ? " (error)" : ""}: ${part(u.text, RESULT_PART_MAX, clipEnds)}`)
  }
  return { text: parts.join("\n"), cuts }
}

// Bounded: the first prompt, then the newest messages that fit in ROWS_MAX, oldest first. Returns { text, clipped }: clipped
// says what the copy leaves out (messages not shown, parts cut), null when it leaves out nothing. Issue #21: the reviewer is
// told (reviewPrompt), so it does not report a message or a result tail it was not shown as one that does not exist.
function boundedRows(rows) {
  const sep = "\n\n"
  const gap = (n) => n > 0 ? `${n} earlier messages not shown` : null
  const gapCost = (n) => n > 0 ? `[... ${gap(n)}]`.length + sep.length : 0
  const rowCuts = []
  const fitRow = (text, limit, label) => {
    if (text.length <= limit) return text
    const mark = `\n[... cut at row level: ${label}]\n`
    const keep = limit - mark.length
    const tail = Math.floor(keep / 4)
    let headEnd = keep - tail
    let tailStart = text.length - tail
    // Move the cuts inward so they keep valid surrogate pairs intact without using extra room.
    const splitsPair = (at) => {
      const high = text.charCodeAt(at - 1)
      const low = text.charCodeAt(at)
      return high >= 0xd800 && high <= 0xdbff && low >= 0xdc00 && low <= 0xdfff
    }
    if (splitsPair(headEnd)) headEnd--
    if (splitsPair(tailStart)) tailStart++
    rowCuts.push(label)
    return text.slice(0, headEnd) + mark + text.slice(tailStart)
  }
  // The first prompt is the brief, where the tool rules the agent works under are often pasted: issue #33 binds the
  // reviewer to them, so it keeps up to FIRST_PROMPT_MAX chars, head and tail (rowView).
  const first = rowView(rows[0], true)
  const last = rows.length - 1
  let firstText = first.text
  let cuts = first.cuts
  // Issue #37: the bound of the whole copy. A brief up to ROWS_MAX / 2 leaves it at ROWS_MAX, as before; a longer brief is
  // shown whole (up to FIRST_PROMPT_MAX) and the rows after it still get ROWS_MAX / 2, so a long brief neither loses its middle
  // nor pushes the newest evidence of the turn out of the copy.
  const budget = Math.max(ROWS_MAX, firstText.length + ROWS_MAX / 2)
  const kept = [] // newest first until rendering
  if (last === 0) {
    firstText = fitRow(firstText, budget, "first/only row")
  } else {
    const newest = rowView(rows[last])
    let size = firstText.length
    // Keep a contiguous recent suffix; count every separator inside the cap.
    for (let i = last; i >= 1; i--) {
      const v = i === last ? newest : rowView(rows[i])
      if (size + sep.length + v.text.length > budget) break
      kept.push(v)
      size += sep.length + v.text.length
      cuts += v.cuts
    }
    while (kept.length && size + gapCost(last - kept.length) > budget) {
      const v = kept.pop()
      size -= sep.length + v.text.length
      cuts -= v.cuts
    }
    if (!kept.length) {
      // Preserve visible newest evidence even when its rendered row cannot fit whole.
      const room = budget - sep.length - gapCost(last - 1)
      firstText = fitRow(firstText, room - Math.min(newest.text.length, ROW_PART_MAX), "first row")
      kept.push({ text: fitRow(newest.text, room - firstText.length, "newest row"), cuts: newest.cuts })
      cuts += newest.cuts
    }
  }
  const skipped = gap(last - kept.length)
  const left = [
    ...(skipped ? [skipped] : []),
    ...(rowCuts.length ? [`${rowCuts.join(" and ")} cut at row level; these rows keep their head and last chars`] : []),
    ...(cuts > 0 ? [rowCuts.length
      ? `${cuts} long part${cuts === 1 ? " was" : "s were"} cut before fitting rows; row-level cuts may hide some part-cut markers`
      : `${cuts} long part${cuts === 1 ? "" : "s"} cut where marked "[... cut at" (a tool result and the first prompt keep their head and their last chars, any other message text or tool input its head only)`] : []),
  ]
  return {
    text: [firstText, ...(skipped ? [`[... ${skipped}]`] : []), ...kept.reverse().map((v) => v.text)].join(sep),
    clipped: left.length ? left.join("; ") : null,
  }
}

// The rows as a transcript the shared scanner reads: one `user`/`assistant` entry per row, the tool uses as tool_use
// blocks and the tool results as tool_result blocks, no isSidechain. WHY a copy and not the agent's own file: the CLI's
// `--event SubagentStop --transcript` path passes no agent_type, so review-gate's subagentExempt("") answers "no demand"
// before scanning, and the default event skips every entry of the agent's file (each is isSidechain); a non-sidechain copy
// read with the default event goes through the SAME rules (toolUseWork, commandWriteReason, textArms) the main scan uses.
function syntheticTranscript(rows) {
  return rows.map((r) => {
    const content = r.text ? [{ type: "text", text: r.text }] : []
    if (r.role === "assistant") for (const u of r.toolUses || []) content.push({ type: "tool_use", id: u.tool_use_id, name: u.tool, input: u.input ?? {} })
    else for (const t of r.toolResults || []) content.push({ type: "tool_result", tool_use_id: t.tool_use_id, is_error: t.isError === true, content: t.text ?? "" })
    return JSON.stringify({ type: r.role, message: { role: r.role, content } })
  }).join("\n") + "\n"
}

// A subagent stop the harness does not review: shown to the user, and the parent is told with its next prompt. Never a
// block: a review that could not run, or a skip, is not something the subagent can act on. (A failure of the gate hook
// itself is caughtSubagentStop's and caughtHandback's, which block or refuse once per agent turn.)
async function skipSubagent($, sink, tag, why, usage = null) {
  note($, sink, "yellow", `[${tag}] NOT REVIEWED by the harness (the subagent was not blocked; the parent is told): ${why}`)
  $.ui.status(`review: ${tag} not reviewed — ${why}`)
  // Caught here: the guard branches of classic.SubagentStop call this outside any try, and a throw there must not fail
  // the hook (the subagent would be stopped by a hook error instead of passing untouched).
  try {
    await storeForModel($, appendUsage(`[agentlenspro-review-mod] The turn of your ${tag} was NOT reviewed by the harness (${why}). Check its handback yourself.`, usage), false)
  } catch (err) {
    note($, sink, "yellow", `[${tag}] the note for the parent could not be stored: ${errText(err)}`)
  }
}

// What the gate needs of one subagent turn, or null for a reviewer's or a measurer's turn (guard (c)), or { why } when it
// cannot be read. The final message is the handback's own at a SubagentHandback call; at a SubagentStop it is the event's,
// or the last SubagentHandback message when the event carries none.
async function readSubagentTurn($, ctx) {
  const found = await $.session.messages({ agentId: ctx.agentId })
  if (!Array.isArray(found)) return { why: `its messages could not be read (${found && found.deny ? found.deny : "no reason given"})` }
  const rows = ownRows(found)
  if (rows.length === 0) return { why: "it has no messages" }
  // Guard (c), prompt half: an agent spawned as a reviewer or a measurer is never reviewed.
  if (declaresReviewRole(rows[0].text)) return null
  const lastMessage = ctx.handback !== null ? ctx.handback : ctx.eventMessage !== null ? ctx.eventMessage : handbackMessage(rows)
  if (isReportText(lastMessage)) return null // guard (c) again, for a report handed back with SubagentHandback
  return { rows, lastMessage, seen: turnFingerprint(rows, lastMessage) }
}

// What makes a turn "new" for the gate: its tool uses (SubagentHandback calls aside, a refused one included) and its final
// message. A stop re-fired by another hook, or the SubagentStop after a handback this gate already reviewed, has the same
// fingerprint and is not reviewed twice. Cheap on purpose: it is compared before the scanner runs.
function turnFingerprint(rows, lastMessage) {
  let tools = 0
  for (const r of rows) if (r.role === "assistant") for (const u of r.toolUses || []) if (u && u.tool !== "SubagentHandback") tools++
  return JSON.stringify([tools, lastMessage])
}

const nonEmptyText = (s) => (typeof s === "string" && s.trim() !== "" ? s : null)

// One subagent turn through the gate, at its SubagentStop or at its SubagentHandback call: read it, let through what needs
// no review, wait for a review slot, review. Returns the block (or deny) text, or null to let the agent go on. Every stop
// it does not review, short of guard (c) and "nothing new", is noted for the user and for the parent (skipSubagent).
async function gateSubagentTurn($, ctx, sink, st, tag) {
  let turn
  try { turn = await readSubagentTurn($, ctx) } catch (err) { turn = { why: errText(err) } }
  if (turn === null) return null
  if (turn.why) { await skipSubagent($, sink, tag, turn.why); return null }
  // `seen` is null until this agent's turn was reviewed once: an agent with no work and no final message is still reviewed.
  // Nothing new since the last review: not reviewed again (no spinning on unchanged input, issue #49). When that review held
  // the agent (st.open), its BLOCKER or SHOULD-FIX findings were neither fixed nor answered, so the parent is told once that
  // the turn went on with them open, never silently (issue #49 review finding).
  if (st.seen !== null && turn.seen === st.seen) {
    if (st.open) {
      st.open = false
      await skipSubagent($, sink, tag, "it went on with nothing new after its last review held it, so the BLOCKER or SHOULD-FIX findings of that report are still open")
    }
    return null
  }
  // No round cap (issue #49, owner: "none of such limits should exist"; up to 0.8.1 SUBAGENT_MAX_ROUNDS = 2 ended the reviews
  // of one agent turn and told the parent "cap of 2 review rounds reached"): every new state of the turn is reviewed. What
  // ends the cycle: a report with no BLOCKER or SHOULD-FIX, a turn with nothing new since its last review (above), a review
  // whose model call failed (reviewSubagent marks that state seen and tells the parent), the slot wait below (st.quiet), or
  // a stop of the agent.
  // A turn whose slot wait ran out or could not be set up: its reviews ended there and the parent was told once; its later
  // stops pass untouched, so an unreachable reviewer is not waited on at every stop.
  if (st.quiet) return null
  // Guard (d), slots: at most MAX_CONCURRENT_SUBAGENT_REVIEWS reviews in flight; the others wait in arrival order. A wait
  // past SLOT_WAIT_MS hands this turn to the parent instead (never a silent drop), and ends this turn's reviews.
  // A wait that cannot be set up (its timer refused) is handed to the parent the same way (TRDD-RGF48XSW): up to 0.7.13 that
  // throw escaped the hook, which the engine then skipped, so the agent went on unreviewed and the parent was not told.
  let slot
  try { slot = await acquireSlot($, SLOT_WAIT_MS) } catch (err) {
    // The same state as a wait that ran out: this turn's reviews end here, and the parent is told once, not at every stop.
    st.quiet = true
    await skipSubagent($, sink, tag, `its wait for a review slot could not be set up (${errText(err)}), so its review is queued to you: review its handback yourself`)
    return null
  }
  if (!slot) {
    st.quiet = true
    await skipSubagent($, sink, tag, `no review slot freed within ${SLOT_WAIT_MS / 60000} min (${MAX_CONCURRENT_SUBAGENT_REVIEWS} subagent reviews run at a time), so its review is queued to you: review its handback yourself`)
    return null
  }
  try { return await reviewSubagent($, ctx, turn, sink, st, tag) } finally { releaseSlot() }
}

// One subagent turn's review: scan its messages, measure (proposal only), review. Returns the block or deny text, or null.
// Every report also goes to the parent's next prompt.submit (storeForModel, never as a BLOCK record: a stored BLOCK is
// read by the next MAIN Stop as an interrupted main turn's). The usage table goes to the display only.
// A PASS whose findings the subagent answers itself, or that has none, goes to the parent as a short copy (parentCopy, #38).
async function reviewSubagent($, ctx, turn, sink, st, tag) {
  const calls = []
  let reviewed = null
  // TRDD-G5ZEU0NL: the usage lines of this cycle end every text it delivers; the block or deny text of the agent and the
  // parent copy carry the SAME lines (one id), so a query over both transcripts dedupes them by id.
  const pin = newUsagePin()
  const target = subagentUsageTarget(tag, ctx.agentId)
  const withUsage = async (text) => appendUsage(text, await usageLines($, calls, pin, target, "ok"))
  const notReviewed = async (why) => { await skipSubagent($, sink, tag, why, await usageLines($, calls, pin, target, "failed")); return null }
  const { rows, lastMessage } = turn
  const atHandback = ctx.handback !== null
  try {
    // Read before any review call: the turn under review is the agent's own, SubagentStop is the event, so its cache writes
    // bill as a subagent's (5m). Inside the try (TRDD-RGF48XSW): a throw here goes to notReviewed, which tells the parent.
    reviewed = reviewedTurn(ctx.agentId, "subagent", tag.slice(0, tag.lastIndexOf(" "))) // no cache-state call: that is the main conversation's, and a subagent's writes are 5m
    const at = displayPath(ctx.cwd, ctx.sessionId, ctx.agentId)
    if (!at) return await notReviewed(`no scan path (cwd ${JSON.stringify(ctx.cwd)}, session_id ${JSON.stringify(ctx.sessionId)})`)
    // $.fs has no remove: the copy is emptied once read, and show.py deletes it (this stop's) or sweeps it (after 120 s).
    const scanFile = `${at.dir}/${at.base}.scan.jsonl`
    await ensureDisplayDir($, at.dir)
    await $.fs.write(scanFile, syntheticTranscript(rows))
    let scan
    try { scan = await scanTurn($, { transcriptPath: scanFile, cwd: ctx.cwd }, false) } finally {
      try { await $.fs.write(scanFile, "") } catch { /* show.py deletes it */ }
    }
    if (!scan.ok) return await notReviewed(scan.why)
    // The measurement runs only when the agent's LAST message carries the proposal line (owner spec 0.6.0).
    const proposal = lastMessage !== null && PROPOSAL_LINE.test(lastMessage)
    if (proposal) scan.proposal = true
    st.rounds++
    $.ui.status(proposal ? `review: measuring and reviewing ${tag}…` : `review: reviewing ${tag}…`)
    // rows stays a string (runMeasure puts it in its plan prompt as is); clipped says what this copy leaves out, for the
    // review prompt (issue #21: a reviewer that is not told reads a message it was not shown as one that does not exist).
    const bounded = boundedRows(rows)
    // Issue #36: at a SubagentStop, live background work the agent started itself: the harness resumes the agent when that
    // work ends, so the reviewer is told (reviewPrompt) and this stop is not held (below). Never at a handback, which ends the
    // run. One-shot: each task id exempts ONE stop. The stop is paused only while at least one of its own live ids is not yet
    // in st.pausedOn, and it records every live id there before its review runs, whatever that review finds (a waiting stop
    // that passed spends its ids too) and even when the review then fails (that stop was not held either). So a later stop
    // while only recorded ids still run (a dev server, a watcher) is reviewed and held as usual. The reviewer of a paused stop
    // is told of all the live work, the ids recorded earlier included.
    // Two own tasks started together (the known limit of commit c9113ca8, fixed here): the first stop spends both ids, the
    // harness resumes the agent when ONE ends, and the agent stops again to wait for the other; up to 0.9.0 that stop was held,
    // which brought back the polling of issue #36. A stop is also paused when one of its own ids that was live at the agent's
    // previous reviewed SubagentStop (st.lastLive) has ended since, the event the harness resumes the agent on, while another
    // still runs. A dev server or a watcher never ends, so it grants no second pause; each ended task grants at most one, so
    // the pauses of an agent are bounded by the tasks it started, never by a count.
    const live = atHandback ? [] : ownLiveWork(ctx.backgroundTasks, ctx.agentId, rows)
    const liveIds = live.map((w) => w.id)
    const unspent = live.filter((w) => !st.pausedOn.includes(w.id))
    const ended = live.length > 0 && st.lastLive.some((id) => !liveIds.includes(id))
    const paused = unspent.length > 0 || ended ? live.map((w) => w.label).join("; ") : ""
    for (const w of unspent) if (!st.pausedOn.includes(w.id)) st.pausedOn.push(w.id)
    if (!atHandback) st.lastLive = liveIds
    const subject = { label: tag, rows: bounded.text, clipped: bounded.clipped, paused }
    const git = await gitContext($, ctx.cwd, writtenPaths(scan, ctx.cwd))
    const measured = proposal ? await runMeasure($, { cwd: ctx.cwd }, lastMessage, subject) : null
    if (measured) calls.push(...measured.calls)
    const res = await runReview($, { interrupted: false, lastMessage, scan, measure: measured ? measured.text : null, pending: null, git, round: st.rounds, subject }, "review (subagent)")
    calls.push(...res.calls)
    // Issue #49: st.seen and st.open describe ONE state, the last one this gate took up, so they change together, before the
    // verdict is read. Until this fix a failed review advanced st.seen and left st.open as the review BEFORE it had set it,
    // so the re-fired stop of the failed state read as "nothing new since a review that held it" and the parent was told
    // the agent went on with nothing new, about a state that was new and that no review had seen.
    const wasOpen = st.open
    st.seen = turn.seen
    st.open = false
    if (!res.ok) {
      // Issue #49: with no round cap, nothing else would stop a stop re-fired on an unchanged turn from calling a reviewer that
      // just failed, again and again (each call may wait SUBAGENT_TIMEOUT_MS). The failed state counts as seen: it is reviewed
      // again only once the agent's turn changes, and the parent is told now, once. When the review before it had held the
      // agent, the note also says that the findings of that review were not checked again.
      return await notReviewed(`the review failed (${res.why}); it is not retried until this agent's turn changes${wasOpen ? "; the BLOCKER or SHOULD-FIX findings of the review before it were not checked again" : ""}`)
    }
    const findings = res.block || hasFindings(res.text)
    // Issue #53: a PASS holds the agent (or refuses its handback) only while this agent turn was not held yet. Once it was held
    // and could answer, a later PASS ends the cycle whatever SHOULD-FIX it raises (issue #49: "Stop on a passing verdict"), and
    // its findings go to the parent. Up to 0.9.0 every PASS with a SHOULD-FIX held, and with no round cap a reviewer that raised
    // a new SHOULD-FIX each round looped one agent 13 to over 30 rounds. A BLOCK still holds at every revision that has one:
    // the bound is the verdict, never a count, and every new state of the turn is still reviewed.
    const passAgain = !res.block && st.held && hasHoldFindings(res.text)
    const hold = res.block || (hasHoldFindings(res.text) && !st.held)
    // Issue #49: st.open, cleared above, is set again below only when this review holds the agent (at the deny or the
    // block); gateSubagentTurn reads it when the agent goes on with nothing new, to tell the parent the findings stay open.
    // At a SubagentStop, an agent that ended with a SubagentHandback call has no final text (the event's message is ""),
    // and the engine DISCARDS a SubagentStop block after a turn that ended on a tool result: measured live 2026-11-14 on
    // 2.1.325, debug log "[end-turn] Stop hook block discarded (turn ended by tool result, no model re-invoke)", no "Stop
    // hook feedback" in the agent's transcript. Such a stop is not blocked; its findings go to the parent. The handback
    // gate (tool.call) reviews that agent BEFORE the call instead, where a refusal does reach it.
    const handedBack = !atHandback && ctx.eventMessage === null && lastMessage !== null
    const outcome = !findings ? "it passed with no findings"
      : passAgain ? "it passed again after this agent turn was already held once, so its SHOULD-FIX findings do not hold it again (issue #53): these findings are for its parent"
      : !hold ? "it passed with non-holding findings: these findings are for its parent"
      : atHandback ? "its SubagentHandback was refused with these findings; it can fix each one or state why it rejects it, then hand back again, and the revised handback is reviewed again"
      : handedBack ? "it ended with SubagentHandback, which ends its run, so it was not blocked: these findings are for its parent"
      // Issue #36: a stop to wait for background work of its own is not the end of its task; holding it made it poll that work.
      : paused ? "it ended its turn while background work it started still runs, and the harness resumes it when that work ends, so it was not held: these findings are for its parent; its next stop is reviewed again"
      // Issue #49: no "once" here: with no round cap a report holds the agent each time a revised stop still has a BLOCKER or
      // SHOULD-FIX, and a stop with nothing new is not reviewed again (the parent is told its findings stay open).
      : res.block ? "the subagent was blocked with these findings (verdict BLOCK); its revised stop is reviewed again"
      : "the subagent was held to answer these findings (verdict PASS); its revised stop is reviewed again"
    const heading = `[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, ${tag}: ${outcome})`
    const report = `${measured ? measured.text + "\n\n" : ""}${heading}\n${res.text}`
    sink.add(plainReport(report))
    logLines($, plainReport(report).join("\n"), { to: "debug" })
    // Issue #38: the parent copy is short for a PASS whose findings the subagent answers itself, or that has none; every other
    // report reaches the parent as its verdict and its findings, capped, with the path of the whole report (parentCopy,
    // parentDigest). The block or deny text of the subagent below, the user display and the debug log keep the whole report.
    const subagentAnswers = !res.block && (!findings || (hold && !handedBack && !paused))
    await storeForModel($, await withUsage(await parentCopy($, sink, at, st.rounds, heading, report, res.text, measured ? measured.text : null, subagentAnswers)), false)
    if (!findings) { $.ui.status(`review: ${tag} PASS`); return null }
    if (!hold) { $.ui.status(`review: ${tag} PASS with ${passAgain ? "SHOULD-FIX findings after an earlier hold" : "non-holding findings"}; they go to the parent`); return null }
    if (handedBack) { $.ui.status(`review: ${tag} has findings; it handed back, so they go to the parent`); return null }
    if (paused) { $.ui.status(`review: ${tag} has findings; it waits on its own background work, so they go to the parent`); return null }
    // Issue #53: from this hold on, a PASS of this agent turn no longer holds it (passAgain above). The texts say so, say that a
    // one-line answer per finding is enough, and say which instruction wins when the task tells the agent how to answer a
    // refusal: the task, because a handback or a stop with nothing new goes through (gateSubagentTurn) and the parent is told
    // that these findings stay open.
    st.held = true
    st.open = true
    const answer = "One line per finding is enough (fixed, or rejected with its reason); nothing else needs rewording."
    if (atHandback) {
      $.ui.status(`review: ${tag} handback refused (round ${st.rounds})`)
      return await withUsage(`[agentlenspro-review-mod] The review of your turn has findings${res.block ? ", BLOCKERS among them" : ""}; fix each or state in your report why you reject it, then call SubagentHandback again: the harness reviews the revised handback. ${answer} After this, a PASS verdict does not refuse your handback again; only a BLOCKER does. Where your task says how to answer a refused handback (for example, not to reword), your task wins: a handback with nothing new goes through, and your parent is told these findings stay open. Do not spawn a review fork.\n\n${report}`)
    }
    st.blocked = true
    $.ui.status(`review: ${tag} ${res.block ? "blocked" : "held"} (round ${st.rounds})`)
    return await withUsage(`[agentlenspro-review-mod] The review of your turn has findings${res.block ? ", BLOCKERS among them" : ""}; fix each or state why you reject it, then finish. ${answer} After this, a PASS verdict does not hold you again; only a BLOCKER does. Where your task says how to answer these findings, your task wins: a stop with nothing new goes through, and your parent is told these findings stay open. Do not spawn a review fork: the harness reviews again when you stop.\n\n${report}`)
  } catch (err) {
    return await notReviewed(errText(err))
  } finally {
    if (calls.length > 0) await logUsage($, calls, sink, reviewed, pin.fmt)
  }
}

// ── FAIL CLOSED WHEN A GATE HOOK FAILS (TRDD-3NSOOE3F) ───────────────────────────────────────────
// The types of Claude Code 2.1.333 (ClassicEventOf, EngineEventOf): "A hook that blocks and fails is skipped and the hooks
// beneath decide, unless its `.catch` (CatchHandler) answers in its place." Up to 0.8.1 none of the three gates chained a
// catch, so a throw or an overrun of the 10 s hook budget let the stop, or the handback, through unreviewed (CPV rule
// MOD-CAP-GATE-FAILS-OPEN). These handlers answer in their place. Their rules:
// - Only a failure (next.error.kind "throw" or "timeout") is refused; any other kind is passed on untouched.
// - The cheap synchronous scope guards of the hook run again first, so a failure never refuses what the hook itself lets
//   through (review forks, internal and janitor agents, reports handed back).
// - A decision the hook had already made for this stop (stopInFlight, st.decided) is handed back as it was: the hook failed
//   after deciding, and a guess here could block a stop the review passed, or drop a BLOCK report.
// - Otherwise the stop is refused ONCE per turn, and the bound is recorded synchronously before any await: a handler that
//   throws or outlasts its 1 s grace leaves the hook absent again, which is fail-open, so every $ call and the next(e) a
//   block is merged with are wrapped.
function failureWhy(hook, failure) {
  const message = failure && typeof failure.message === "string" && failure.message.trim() !== "" ? `: ${failure.message}` : ""
  return `the ${hook} hook of this mod failed (${failure.kind}${message})`.replace(CONTROL, "").replace(/\s+/g, " ").slice(0, 400)
}
const isFailure = (failure) => !!failure && (failure.kind === "throw" || failure.kind === "timeout")

// classic.Stop. The no-harness-review block of a failed review (selfReviewBlock, its veto keys and its once-per-turn bound
// takeVetoBlock): the turn has no review from this mod, so an agentlenspro gate with the veto runs for it.
async function caughtStop($, e, next) {
  const failure = next.error
  if (!isFailure(failure) || !e || e.agent_id) return next(e)
  const turnKey = typeof e.prompt_id === "string" && e.prompt_id !== "" ? e.prompt_id : NO_PROMPT_ID
  const flight = stopInFlight && stopInFlight.turnKey === turnKey ? stopInFlight : null
  stopInFlight = null
  const why = failureWhy("Stop", failure)
  let block = null
  let line
  let tell = null
  if (flight && flight.decided) {
    block = flight.mine ? `${flight.mine}\n\n[agentlenspro-review-mod] ${why} after it had decided this stop; the text above is that decision.` : null
    line = `${why} after it had decided this stop; ${block ? "its block stands" : "the stop goes through as it decided"}`
  } else if (isJanitorPrompt(turnOpener)) { // issue #35: the turn's recorded opener (the mirror), never the latest prompt
    line = `${why}; a janitor turn is never reviewed, so the stop goes through`
  } else if ((flight ? flight.quiet : 0) >= CONTINUATION_LIMIT) {
    line = `NOT REVIEWED by the harness: ${why}; the continuation limit (${CONTINUATION_LIMIT} stops in a row with no tool call) is reached, so the stop goes through with no block`
    tell = notReviewedNote("your previous turn", `${why}; the turn was ended by the continuation limit`)
  } else if (takeVetoBlock(turnKey)) {
    block = selfReviewBlock(why, "its .catch handler blocked this stop once")
    line = `NOT REVIEWED by the harness, stop blocked once: ${why}; this mod lets the later stops of this turn through`
  } else {
    line = `NOT REVIEWED by the harness, stop let through: ${why}; this turn already got the no-harness-review block`
  }
  try { $.ui.status(`review: ${line}`) } catch { /* the display or the block still says it */ }
  if (tell) await tellModel($, tell)
  // Before next(e), so hooks/show.py prints this row and not a display an earlier Stop left behind. Not when the hook had
  // called next: show.py has run then.
  if (!next.called) {
    try { await writeDisplay($, e.cwd, e.session_id, [paint("yellow", `[review-mod] ${line}`)]) } catch { /* show.py prints nothing new */ }
  }
  if (!block) return next(e)
  let r = null
  try { r = await next(e) } catch { r = null }
  return { ...(r || {}), block: [r && r.block, block].filter(Boolean).join("\n\n") }
}

// classic.SubagentStop. Blocks the agent ONCE per turn of that agent (st.caught; st.blocked keeps the entry across a
// turn.complete that might come before the continuation, as for any block of this gate): a harness failure is nothing the
// agent can fix, so the text says to stop again, and the stop after it goes through with a note to the parent
// (skipSubagent). Until 0.8.1 a failure of this gate was never a block; now one block names it, so it cannot pass unseen.
async function caughtSubagentStop($, e, next) {
  const failure = next.error
  if (!isFailure(failure) || subagentOutOfScope(e) || isReportText(e.last_assistant_message)) return next(e)
  const st = agentStateOf(e.agent_id)
  const decided = st.decided
  const mine = st.mine
  st.decided = false
  st.mine = null
  const tag = subagentTag(e)
  const why = failureWhy("SubagentStop", failure)
  let block = null
  let line
  let skip = false
  if (decided) {
    block = mine ? `${mine}\n\n[agentlenspro-review-mod] ${why} after it had decided this stop; the text above is that decision.` : null
    line = `${why} after it had decided this stop; ${block ? "its block stands" : "the stop goes through as it decided"}`
  } else if (!st.caught) {
    st.caught = true
    st.blocked = true
    block = `[agentlenspro-review-mod] The harness review of your turn could not run: ${why}. Nothing in your work needs fixing for this: stop again; this mod does not block that stop for a failure again. Do not spawn a review fork.`
    line = `NOT REVIEWED by the harness, ${tag} blocked once: ${why}`
  } else {
    skip = true
    line = `NOT REVIEWED by the harness, ${tag} let through: ${why}; it was already blocked once for this`
  }
  // Guard (b) of the hook, for a stop the hook had not decided: while a review calls the model, a loop $.agent.list() does not
  // name passes untouched (listedAgent never throws). The bound taken above is given back.
  if (!decided && reviewDepth > 0 && !(await listedAgent($, e.agent_id))) {
    if (block) { st.caught = false; st.blocked = false }
    return next(e)
  }
  const sink = displaySink()
  sink.add(st.display.splice(0))
  if (skip) {
    try { await skipSubagent($, sink, tag, why) } catch { /* the display row below may still say it */ }
  }
  else {
    try { note($, sink, "yellow", `[review-mod] ${line}`); $.ui.status(`review: ${line}`) } catch { /* the block still says it */ }
  }
  if (!next.called) {
    try { await writeDisplay($, e.cwd, e.session_id, sink.lines, e.agent_id) } catch { /* show.py prints nothing new */ }
  }
  if (!block) return next(e)
  let r = null
  try { r = await next(e) } catch { r = null }
  return { ...(r || {}), block: [r && r.block, block].filter(Boolean).join("\n\n") }
}

// tool.call SubagentHandback. Refuses the call ONCE per agent turn for a failure: the bound is st.denied, which only this
// handler reads and sets. The hook does not read it (issue #49 review finding): up to that fix the hook let every handback
// after a failure refusal through unreviewed for the rest of the turn, whatever it carried. Now the retried handback is
// reviewed by the hook as usual (and refused while a BLOCKER or SHOULD-FIX remains, issue #49, no round cap); only a second
// FAILURE of the gate in the same turn is let through here, so a gate that always fails refuses at most once. After a review
// slot wait ran out (st.quiet) the call goes through as in the hook. When the hook had called next the tool has run: that
// result stands. The SubagentStop that follows reviews the turn or tells the parent.
async function caughtHandback($, e, next) {
  const failure = next.error
  if (next.called || !isFailure(failure) || !e || typeof e.agentId !== "string" || e.agentId === "" || isReportText(e.message)) return next(e)
  const info = await listedAgent($, e.agentId)
  if (!info || subagentOutOfScope({ agent_id: e.agentId, agent_type: info.type })) return next(e)
  const st = agentStateOf(e.agentId)
  if (st.denied || st.quiet) return next(e)
  st.denied = true
  // Issue #49 review finding: the hook may have failed AFTER its review recorded this state as seen (reviewSubagent sets
  // st.seen before it delivers the verdict), and the retry with the same message would then match st.seen and go through
  // with no review, against the deny text below. Forgetting the seen state makes the handback called again reviewed: at
  // most one review call more, and only after a failure of the gate.
  st.seen = null
  const tag = subagentTag({ agent_type: info.type, agent_id: e.agentId })
  const why = failureWhy("SubagentHandback", failure)
  try {
    // Shown in the display of this agent's SubagentStop, as a review run here would be.
    st.display.push(paint("yellow", `[review-mod] NOT REVIEWED by the harness, ${tag}: SubagentHandback refused once: ${why}`.replace(CONTROL, "")))
    $.ui.status(`review: ${tag} handback refused once — ${why}`)
  } catch { /* the deny text still says it */ }
  return { deny: `[agentlenspro-review-mod] The harness review of your turn could not run (${why}), so this SubagentHandback was refused once. Nothing in your work needs fixing for this: call SubagentHandback again. The harness reviews that call as usual, and does not refuse it again for a failure of its own. Do not spawn a review fork.` }
}

export const register = (on, options) => {
  // The FIRST statement (TRDD-RGF48XSW): false until the last one, so a register() that throws part way leaves no line.
  engineRegistered = false
  // The user's plugin option (plugin.json userConfig show_reviewed_turn, default true): off leaves the "turn under review" rows out of the box.
  showReviewedTurn = options?.show_reviewed_turn !== false
  // TRDD-IB3SE3R5 R3: the phrase check runs only when this option is on (default false) or DECISION_PHRASE_CHECK is true.
  phraseCheckOption = options?.decision_phrase_check === true
  // One record per model request, in-process: the transcript file lags (Stop fires before the final reply is written) and repeats a message's usage on every
  // content-block row, whereas turn.step fires once per request. A request is keyed by turnId:index, so a repeated event could only overwrite, never add.
  // The step result carries the four token counts and the model, but no 5m/1h split of the cache writes: those bill by the kind of agent (callCostUsd).
  on("turn.step", async function* ($, e, next) {
    const result = yield* next(e)
    // TRDD-KZCSO0R2 defect (a): reviewDepth is global, so gating every step on it alone dropped the steps a REAL subagent
    // made while any review of this mod was calling the model (a main review, or a sibling's review), and that subagent's
    // turn under review came out short. While a review call is open, a subagent's step is kept when $.agent.list() names
    // its loop: guard (b)'s own test (classic.SubagentStop). Measured (probe-061): an engine fork (a prompt suggestion) was
    // absent from the list; that a $.model.fork is absent too is INFERRED, not measured, and is what keeps the review's own
    // forks out. A workflow's agents are not listed (types), so their steps are still dropped during a review. A main step
    // stays dropped then: whether a review's fork or completion raises a step with no agent id is not measured. A list that
    // cannot be read keeps nothing, as before.
    if (result && result.usage && (reviewDepth === 0 || (e.agentId && (await listedAgent($, e.agentId))))) recordStep(e.agentId || "main", result)
    // TRDD-IB3SE3R5 spec (4): Claude Code resets its count of stop-hook continuations on every tool call, so a main-loop
    // response that asks for a tool resets quietStops. Not gated on usage (a response may carry none), and not while a
    // review of this mod calls the model (reviewDepth): its forks have no tools to call. Server tools (the advisor) are not
    // counted: whether they reset the count is not known, and leaving them out can only stop the hand-backs earlier.
    if (reviewDepth === 0 && !e.agentId && result && Array.isArray(result.toolUses) && result.toolUses.length > 0) quietStops = 0
    return result
  })
  // Case a of TRDD-0IFG1B11 (0.7.13): a reload of this module restarts heldCount at 0 while the held boxes stay in $.state, so
  // a /clear, /resume or /branch before the next Stop dropped them with no row. session.start fires again after a reload of
  // the module (type documentation: "once per fresh load of one (never /clear)"; "a reload (changed modules only)"), so the
  // count is re-read from the atom there. At process start the atom is empty and nothing changes. A failed read leaves the
  // LIMITS case of dropHeld, said on the status line.
  on("session.start", async ($, e, next) => {
    try { heldCount = Math.max(heldCount, (await read($, heldAtom)).length) } catch (err) { $.ui.status(`review: held interrupted-turn reports not counted — ${errText(err)}`) }
    // Issue #35: after a reload the module's mirror of the turn opener is empty; it is filled from the state (never throws).
    await readOpener($)
    return next(e)
  })
  on("classic.SessionStart", async ($, e, next) => {
    stepUsage.clear()
    // A held interrupted-turn box is NOT dropped at every SessionStart any more (0.7.12, TRDD-ISEF8YO7): this event also fires
    // at startup and after a compaction (source "compact"), and a compaction does not leave the conversation and, by the mods
    // documentation, does not reset $.state.
    // Only the sources that leave the conversation (/clear, /resume, /branch) drop a held box, and one row says so (dropHeld).
    await dropHeld($, e && e.source)
    // R2 (TRDD-IB3SE3R5): the action cache belongs to the conversation; /clear, /resume and /branch leave it.
    if (LEAVING_COMMAND.has(e && e.source)) actionCache.clear()
    try { await rememberSession($, e) } catch (err) { $.ui.status(`review: session not remembered — ${errText(err)}`) }
    return next(e)
  })

  on("classic.UserPromptSubmit", async ($, e, next) => {
    // The round count (a label, no cap) and the once-per-turn bounds are NOT reset here: UserPromptSubmit also fires for
    // hand-backs (probe M5) and maybe for a Stop-block continuation, which would reset the no-harness-review bound and loop.
    // They reset at turn.complete only.
    // Main-thread prompts only: a subagent prompt must not overwrite the turn's prompt.
    if (e && !e.agent_id) turnPrompt = typeof e.prompt === "string" ? e.prompt : null
    // Issue #35: the turn's opener, recorded only when no turn is open (recordOpener). A prompt delivered into a running turn
    // (a background-task notification, a subagent report, a peer message) fires this event too and leaves it as it is.
    if (e && !e.agent_id && typeof e.prompt === "string") {
      try { await recordOpener($, e.prompt, false) } catch (err) { $.ui.status(`review: turn opener not recorded — ${errText(err)}`) }
    }
    try { await rememberSession($, e) } catch (err) { $.ui.status(`review: session not remembered — ${errText(err)}`) }
    return next(e)
  })

  // Deliver to the model, with whatever prompt starts the next turn (0.5.2, owner 2026-11-14: "the adversarial review
  // instead must be injected in the context and visible by both the agent and the user! otherwise how the agent is
  // supposed to use the review to correct itself?"). ONE store (pendingAtom) and this ONE injection point carry every
  // report the model has not seen yet: a Stop review that PASSED and an interrupted-turn review (a BLOCK report reached
  // the model through the block string and is never stored). The record is TAKEN in one update (marked injected), so
  // it is delivered once, on the first prompt.submit only: typed, mod-submitted and hand-back prompts all fire this
  // event (probes M9/M11). A janitor prompt receives it too: the agent must see it, and a janitor turn's own Stop
  // stores nothing. The usage table (the box) is never stored or injected: it stays on the screen of the user; only the
  // [REVIEW-MOD-USAGE] lines that end a stored text (0.9.0, TRDD-G5ZEU0NL) reach the model.
  // 0.7.14 (TRDD-RGF48XSW, increment 3b): EVERY prompt.submit adds context, LIVE_LINE when there is no report, appended
  // after the context of the mods above it as before (the agentlenspro reader looks for the prefix on any string of the
  // attachment). Nothing at all is added until register() has registered every hook, the Stop and SubagentStop reviews
  // included (engineRegistered), nor when the store cannot be read: the gate then reviews that turn too (a double review,
  // the accepted failure). A report not delivered then stays in the store for a later prompt.
  // 0.8.0 (TRDD-IB3SE3R5): no deferral line any more. Nothing is deferred: a turn is reviewed at its own stop or marked NOT
  // REVIEWED (that note is an ordinary report in the store). A record a 0.7.x mod left with debt fields is read for its text
  // only; its debt is never told and never reviewed later (a later fork would read a cold cache).
  on("prompt.submit", async ($, e, next) => {
    if (!engineRegistered) return next(e)
    try {
      let pending = null
      await update($, pendingAtom, (prev) => {
        pending = prev && !prev.injected && prev.text ? prev : null
        return pending ? { ...prev, injected: true } : prev
      })
      const added = pending ? [`${REVIEW_HEAD}\n\n${pending.text}`] : [LIVE_LINE]
      return next({ ...e, context: [...((e && e.context) || []), ...added] })
    } catch (err) {
      $.ui.status(`review: review not injected — ${errText(err)}`)
      return next(e)
    }
  })
  // Issue #35: turn.start of the main loop. It records the opener only when no turn is open (recordOpener): for the turn
  // opened by a prompt typed over the last one, whose classic.UserPromptSubmit fired while that turn ran. A start with no text
  // opens nothing. Not while a review of this mod calls the model (reviewDepth): a start of one of its forks must not open a
  // turn.
  on("turn.start", async ($, e, next) => {
    if (!e || e.agentId !== undefined || reviewDepth > 0) return next(e)
    try { await recordOpener($, typeof e.text === "string" ? e.text : "", true) } catch (err) { $.ui.status(`review: turn opener not recorded — ${errText(err)}`) }
    return next(e)
  })
  on("turn.complete", async ($, e, next) => {
    // The Stop review's mark is captured before the reset: an interrupted turn whose work that review already covered
    // (a BLOCK continuation cut with nothing new) is not reviewed again, so the same work never yields two reports.
    const mark = reviewedMark
    // TRDD-IB3SE3R5: the turn is over, so its round count, its no-harness-review block, its continuation count and the
    // proposal it was told to carry out all start again for the next turn.
    if (e && !e.agentId) { roundsThisTurn = 0; vetoBlockFor = null; vetoBlocks = 0; quietStops = 0; lastStopTurnKey = null; continuedFor = null; reviewedMark = { work: -1, proposal: -1, msg: null } }
    // The aborted turn's usage is snapshotted now (an interrupted turn fires no Stop), before the bucket is dropped. The aborted request may have
    // reported no usage, so it is then a lower bound. The usage of a finished turn or agent is dropped here; Stop and SubagentStop have already read it.
    const reviewedUsage = e && !e.agentId ? reviewedTurn("main", "main") : null
    stepUsage.delete(e && e.agentId ? e.agentId : "main")
    // The opener is captured now, before closeOpener below (issue #35); a new prompt may replace it before the timer fires.
    // Up to 0.8.3 this was turnPrompt, the latest prompt, so a prompt delivered into the aborted turn decided its exemption.
    const opener = e && !e.agentId ? await readOpener($) : null
    if (e && e.isAborted && !e.agentId) { const prompt = opener; $.clock.after(1500, () => reviewInterrupted($, prompt, mark, reviewedUsage)) }
    // A subagent's turn is over: its per-agent state goes, unless a block of ours is still waiting for its continuation
    // (whether turn.complete fires between a SubagentStop block and the continuation is not measured, so this cannot drop
    // the agent's last reviewed state or its failure bound mid-loop either way). Issue #36, one-shot: the ids its stops were
    // already exempted for (pausedOn) and the own ids live at its last reviewed stop (lastLive) outlive the turn, because the
    // agent resumes in a NEW turn of its loop when that work ends or a message comes; every other field is per turn, so a fresh
    // entry carries those two alone.
    if (e && e.agentId) {
      const st = agentState.get(e.agentId)
      if (st && !st.blocked) {
        if (st.pausedOn.length > 0 || st.lastLive.length > 0) agentState.set(e.agentId, { ...newAgentState(), pausedOn: st.pausedOn, lastLive: st.lastLive })
        else agentState.delete(e.agentId)
      }
    }
    // Issue #35: the main turn is over, so the next opening prompt may replace its opener (closeOpener).
    if (e && !e.agentId) { try { await closeOpener($) } catch (err) { $.ui.status(`review: turn opener not closed — ${errText(err)}`) } }
    return next(e)
  })

  // THE GATE. Runs the measurement and the review itself and blocks the stop on a BLOCK verdict.
  // The review runs BEFORE next(e) (TRDD-KZCSO0R2, 0.5.0): the plugin's own Stop command hook (hooks/show.py), which
  // prints the coloured user-only report, runs inside next(e) (measured, see USER DISPLAY), so the display file must
  // be complete before next is called. Cost of this order: every other Stop hook waits for the review. The mod's block
  // text is merged with whatever the other Stop hooks decided, exactly as before.
  on("classic.Stop", async ($, e, next) => {
    if (!e || e.agent_id) return next(e) // janitor subagents (memory/repair/security chores) are subagents: excluded here
    const sink = displaySink()
    // TRDD-IB3SE3R5 spec (4): EVERY main stop counts toward the continuation limit, janitor turns too (Claude Code counts every
    // stop hook continuation): the count read here is the stops of this turn before this one with no tool call since. A Stop
    // with another prompt id than the last one is a new turn even when no turn.complete came between.
    const turnKey = typeof e.prompt_id === "string" && e.prompt_id !== "" ? e.prompt_id : NO_PROMPT_ID
    if (turnKey !== lastStopTurnKey) { quietStops = 0; lastStopTurnKey = turnKey }
    const quiet = quietStops
    quietStops++
    // TRDD-3NSOOE3F: set before the first await, so caughtStop always finds this stop's turn key and quiet count.
    const flight = { turnKey, quiet, decided: false, mine: null }
    stopInFlight = flight
    // Issue #35: the opener of this turn, read from the session state (a reloaded module's mirror is empty), after
    // stopInFlight so caughtStop finds this stop even if the read is held. It decides where the scanner gives no answer.
    const opener = await readOpener($)
    // next.budget and next.signal decide whether a failed review may be retried on this stop (spec 1, RETRY_MIN_MS).
    const mine = await reviewAtStop($, e, sink, { budget: next.budget, signal: next.signal, quiet, turnKey, opener })
    // TRDD-3NSOOE3F: this stop is decided (a report, the no-harness-review block, or null); a failure from here on leaves that
    // decision to caughtStop, which hands it back instead of guessing.
    flight.decided = true
    flight.mine = mine
    // Interrupted turns reviewed since the last main-thread Stop (heldAtom; owner complaint 2026-11-15: their boxes printed as
    // many $.ui.log rows with the host prefix, no colour). Put here, oldest first and ahead of this turn's own rows, on the next
    // Stop of ANY kind (a janitor turn writes the display too), and taken from the session state in ONE update, so each box is
    // shown once. A failure here must not fail the hook: the engine would skip it, and `mine`, this stop's block, with it. The
    // boxes then stay held and one row says why.
    // HELD_END follows the held lines (0.7.13, TRDD-IT5KUORN). Up to 0.7.12 show.py could not tell them from this turn's rows:
    // fit() kept only the LAST usage box and cut the lines before it from their end, which is where THIS turn's report sits,
    // so a held box cut the current report (probe of 2026-11-18: the user saw the old report and not the current one; on a
    // BLOCK turn the blocking findings would go). With the line, show.py cuts the held boxes before any row of this turn.
    try {
      let held = []
      if ((await read($, heldAtom)).length > 0) await update($, heldAtom, (prev) => { held = prev || []; return [] })
      // Only what this Stop took leaves the count: by the type documentation every read of one dispatch sees one moment, so a
      // box held while this Stop was reviewing may not be in `held` and is then still held (not measured on a live engine).
      heldCount = Math.max(0, heldCount - held.length)
      if (held.length > 0) sink.lines.unshift(...held.flatMap((item) => item.lines), HELD_END)
    } catch (err) {
      const why = `[review-mod] held interrupted-turn report(s) could not be read (${errText(err)}); they stay held for the next Stop`.replace(CONTROL, "")
      sink.lines.unshift(paint("yellow", why))
      logLines($, why, { to: "debug" })
    }
    // Written on every main-thread Stop, empty when the sink is: a leftover from an earlier Stop is never shown.
    // When it cannot be written (no usable cwd in the payload, a refused write) the rows must not be lost: they fall
    // back to plain dim transcript rows. A Stop with nothing to show logs nothing then. HELD_END is for show.py only.
    try { await writeDisplay($, e.cwd, e.session_id, sink.lines) } catch (err) {
      if (sink.lines.length > 0) logLines($, [`[review-mod] display file not written (${errText(err)}); plain copy follows`, ...sink.lines.filter((l) => l !== HELD_END).map((l) => l.replace(ANSI_SGR, ""))].join("\n"))
    }
    const r = await next(e)
    if (stopInFlight === flight) stopInFlight = null
    return mine ? { ...r, block: [r.block, mine].filter(Boolean).join("\n\n") } : r
  }).catch(caughtStop) // TRDD-3NSOOE3F: a Stop gate that fails blocks the stop once instead of letting it through

  // THE SUBAGENT GATE (0.6.0, owner 2026-11-14: "subagents must have their fork adversarial review and measure report too
  // at the end of each turn, so they too must print the systemMessage"). Reviews the subagent's own turn with
  // $.model.complete over that agent's messages and blocks it ONCE per report that has findings. Runs before next(e) for
  // the reason classic.Stop does: the plugin's SubagentStop command hook (hooks/show.py) runs inside next(e) (measured on
  // 2.1.325, probe-060 A2) and prints this agent's display file in the subagent's own view.
  // RECURSION (owner: "you don't want the subagent stop adversarial review to be triggered on the very adversarial review
  // subagent turn stop. that would become an infinite recursion of reviews. be careful."): reviews are completions (no
  // SubagentStop of their own), and four guards keep a review's fork out: (a) out of scope, (b) reentrancy for agents
  // $.agent.list() does not name, (c) report-shaped or roled agent, (d) the review slots (at most two in flight; a third
  // waits its turn). (a), (b) and (c) each alone stop a main review's fork. Until issue #49, (d) also held a per-agent
  // round cap that alone bounded it; that cap is gone (owner: "none of such limits should exist"), so (a)-(c) keep it out.
  on("classic.SubagentStop", async ($, e, next) => {
    // Guard (a), before anything is read or written: no agent id; agent_type "" (EVERY $.model.fork, the main review's own
    // forks included, plus internal agents such as prompt suggestions and /btw; measured, probe-060 A1/A4); a janitor agent.
    if (subagentOutOfScope(e)) return next(e)
    // Guard (c), message half: a reviewer's own report is never reviewed. The prompt half runs once the messages are read.
    if (isReportText(e.last_assistant_message)) return next(e)
    const st = agentStateOf(e.agent_id)
    // A stop of this agent means the continuation a block asked for has run (or this is its first stop): that block is spent.
    st.blocked = false
    // TRDD-3NSOOE3F: nothing is decided for this stop yet (caughtSubagentStop reads these two).
    st.decided = false
    st.mine = null
    const sink = displaySink()
    // A review run at this agent's SubagentHandback call left its coloured copy in st.display: it is shown in this stop's file.
    sink.add(st.display.splice(0))
    const tag = subagentTag(e)
    let mine = null
    if (reviewDepth > 0 && !(await listedAgent($, e.agent_id))) {
      // Guard (b): while any review or measurement is calling the model (the main thread's forks included), a stop of a loop $.agent.list() does not
      // name passes untouched. Real agents, siblings of a fan-out included, are listed and reviewed (they wait for a slot);
      // a $.model.fork, an engine fork and a workflow's agents are not listed (measured 2026-11-15, probe-061: a prompt
      // suggestion's SubagentStop, agent_type "", was absent from the list while the typed agent was present).
      await skipSubagent($, sink, tag, "it stopped while a review was calling the model and $.agent.list() does not name it (reentrancy guard)")
    } else {
      // Issue #36: background_tasks lets reviewSubagent tell a pause for the agent's own background work from the end of its turn.
      mine = await gateSubagentTurn($, { agentId: e.agent_id, cwd: e.cwd, sessionId: e.session_id, eventMessage: nonEmptyText(e.last_assistant_message), handback: null, backgroundTasks: e.background_tasks }, sink, st, tag)
    }
    // TRDD-3NSOOE3F: this stop is decided; a failure from here on (the display fallback, a rejected next) leaves the decision to
    // caughtSubagentStop, which hands it back instead of guessing.
    st.decided = true
    st.mine = mine
    // Written for every typed agent's stop, empty when the sink is, so a leftover is overwritten before show.py reads it.
    try { await writeDisplay($, e.cwd, e.session_id, sink.lines, e.agent_id) } catch (err) {
      if (sink.lines.length > 0) logLines($, [`[review-mod] display file not written (${errText(err)}); plain copy follows`, ...sink.lines.map((l) => l.replace(ANSI_SGR, ""))].join("\n"))
    }
    const r = await next(e)
    st.decided = false
    st.mine = null
    return mine ? { ...r, block: [r && r.block, mine].filter(Boolean).join("\n\n") } : r
  }).catch(caughtSubagentStop) // TRDD-3NSOOE3F: a SubagentStop gate that fails blocks the agent once instead of letting it through

  // THE HANDBACK GATE (0.6.0 round 2). An agent that reports with SubagentHandback ends its run on a tool result, and the
  // engine discards a SubagentStop block after such a turn (measured live, run 1: "[end-turn] Stop hook block discarded
  // (turn ended by tool result, no model re-invoke)"). Its turn is reviewed HERE instead, before the handback runs: a
  // report with a BLOCKER or SHOULD-FIX refuses the call ({ deny }: the agent reads it as the tool's error), so the agent can
  // fix or reject each finding and hand back again. Every revised handback is reviewed again and refused while such a
  // finding remains, with no round cap (issue #49, owner: "none of such limits should exist"); a handback with nothing new
  // since the last review (no new tool use, same message) goes through unreviewed, and the SubagentStop that follows
  // reviews again only if the agent did something new. Measured
  // 2026-11-15 (probe-061, 2.1.325): tool.call fires for SubagentHandback with agentId and the input's `message`; a deny
  // reached the agent as a tool_use_error, the agent answered it ("...conflicts with your instruction..., so I'm ignoring
  // it") and called SubagentHandback again 3 s later; classic.PreToolUse carries no agentId, so it cannot be used here.
  on("tool.call", { tool: "SubagentHandback" }, async ($, e, next) => {
    // Guard (a): no agent id, or a loop $.agent.list() does not name (forks of the engine, a workflow's agents), or an
    // untyped or janitor agent.
    if (!e || typeof e.agentId !== "string" || e.agentId === "") return next(e)
    const info = await listedAgent($, e.agentId)
    if (!info || subagentOutOfScope({ agent_id: e.agentId, agent_type: info.type })) return next(e)
    // Guard (c), message half: a report handed back is a reviewer's or a measurer's.
    if (isReportText(e.message)) return next(e)
    const st = agentStateOf(e.agentId)
    // st.quiet: this turn's review got no slot, so its reviews ended and the parent was told (gateSubagentTurn). Not st.denied,
    // the one failure refusal of caughtHandback (TRDD-3NSOOE3F): up to the issue #49 review fix this check read it too, so every
    // handback after a failure refusal went through unreviewed for the rest of the turn. The retried handback is reviewed
    // here as usual; a review refusal sets no bound either (issue #49, no round cap).
    if (st.quiet) return next(e)
    let cwd
    let sessionId
    try { cwd = await $.session.cwd(); sessionId = await $.session.id() } catch (err) {
      $.ui.status(`review: handback of ${e.agentId} not reviewed here (${errText(err)}); its SubagentStop reviews it`)
      return next(e)
    }
    const tag = subagentTag({ agent_type: info.type, agent_id: e.agentId })
    // This review's coloured copy waits in st.display for the agent's SubagentStop, whose file show.py prints.
    const sink = { lines: st.display, add: (rows) => { st.display.push(...rows) } }
    const denial = await gateSubagentTurn($, { agentId: e.agentId, cwd, sessionId, eventMessage: null, handback: typeof e.message === "string" ? e.message : "" }, sink, st, tag)
    // Issue #49: a review refusal sets no bound. The revised handback is reviewed again and refused while a BLOCKER or
    // SHOULD-FIX remains; one with nothing new since the last review goes through (gateSubagentTurn, st.seen).
    return denial ? { deny: denial } : next(e)
  }).catch(caughtHandback) // TRDD-3NSOOE3F: a handback gate that fails refuses the call once instead of letting it through

  // The LAST statement (TRDD-RGF48XSW): every hook above is registered, so prompt.submit may now tell the gate a review runs.
  engineRegistered = true
}

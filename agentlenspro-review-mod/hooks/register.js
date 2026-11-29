// agentlenspro-review-mod — the HARNESS runs the adversarial review and the measurement (TRDD-KZCSO0R2).
//
// Owner requirement (2026-11-14): "make the adversarial review hook a mod so it runs automatically each
// turn without having to force the model to run it. it must be part of the harness cycle, unskippable.
// the same for the measurement."
//
// HOW. At every main-thread Stop the mod asks the shared scanner (`agentlenspro review-gate
// --json-verdict`) what the turn did. The REVIEW runs at every main turn (answers, claims and read-only commands
// included), except (owner 2026-11-14): a janitor-originated turn is NEVER reviewed ("janitor heartbeat or
// chores are absolutely excluded from the adversarial review"; a pending debt waits for the next non-janitor
// stop), and an agent-message turn is exempt only when it wrote and proposed nothing. The MEASUREMENT runs
// only when the turn carries the proposal line. The mod itself runs:
//   - MEASURE (proposal only): a `$.model.fork` lists the proposal's load-bearing assumptions, each with
//     one read-only command; the mod runs those commands itself through `$.process.run` (argv, no shell,
//     an allowlist of read-only programs) and a second fork turns the observed output into verdicts;
//   - REVIEW: a `$.model.fork` over the whole conversation (served from the prompt cache) plus the turn's
//     final message, the measure report and the working-tree diff the mod reads with git.
// A REVIEW verdict of BLOCK blocks the stop (`{ block }`): the model must address the findings in the
// same turn. The model spawns nothing; the review cannot be skipped by the model, because the scanner's
// `work`/`proposal` fields are read WHATEVER review credits the turn carries.
//
// INTERRUPTED TURNS. An Esc fires no Stop (probe E1), so `turn.complete` with `isAborted` schedules the
// same review from a timer (outside the aborted event). When that review ends the user gets ONE plain row
// ($.ui.log): "review of the interrupted turn finished: PASS|BLOCK", or REVIEW DEFERRED when it did not finish.
// Its report and usage box are held in session state and shown in the next main-thread Stop display (heldAtom;
// a compaction in between does not drop them, 0.7.12). The findings are injected as context into the next
// prompt, and re-checked by the next Stop: an unaddressed BLOCK blocks there.
// (`$.prompt.submit` is not used: after an abort with no user input it is dropped, probe E6.)
//
// LIMITS. At most MAX_ROUNDS blocking reviews per turn (a turn could otherwise loop on review → fix →
// review). A fork that fails (API error) is retried once, then reported on the status line; it does not
// block, because the model could not act on it. The fork has no tools: it reviews what the conversation
// and the diff show it.
// USAGE. The token usage and the deduced cost of every model call the mod makes are shown to the user only; they are
// never put in a block string or a context injection.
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
// prompt.submit injects as context, once; a DEFERRED review, as one line at that prompt that says so and why (0.7.13,
// TRDD-ASXUW08U, deferredLine). The usage table never reaches the model.
// SUBAGENTS (0.6.0, owner 2026-11-14: "subagents must have their fork adversarial review and measure report too at the end
// of each turn, so they too must print the systemMessage"; "only the token counts must be restricted to the user view
// with systemMessage!!! the adversarial review instead must be injected in the context and visible by both the agent and
// the user!!"; "you don't want the subagent stop adversarial review to be triggered on the very adversarial review
// subagent turn stop. that would become an infinite recursion of reviews. be careful."; "once it is been printed on
// screen, it can be deleted."). A typed subagent's turn (Agent-tool forks included) is reviewed with $.model.complete on
// the pinned COMPLETION_MODEL over that agent's own messages, measuring when its last message carries the proposal line.
// An agent that ends with text is reviewed at classic.SubagentStop: a report with a BLOCKER or SHOULD-FIX holds it once (it continues
// and reads "Stop hook feedback"). An agent that reports with SubagentHandback is reviewed at that tool call (tool.call):
// a report with a BLOCKER or SHOULD-FIX refuses the call once, the agent reads it as the tool's error and can fix or reject each finding,
// and its retried handback goes through (the engine discards a SubagentStop block after a turn that ended on a tool
// result, measured live, so the stop is too late for it). A clean PASS or a NIT-only PASS does not hold it (TRDD-U38HC114); a harness failure never blocks.
// Every report, and a note for every turn it did not review, also goes to the parent's next prompt.submit. The coloured
// copy goes to <cwd>/.claude/tmp/agentlenspro-review-mod/<session_id>__<agent_id>.txt, which show.py, registered on
// SubagentStop too, prints in that subagent's view and deletes. Reviews are completions, which fire no SubagentStop, so a
// review cannot start another. Four recursion guards keep a main review's own fork from being reviewed (measured each
// alone, test061/alone.mjs: (a) and (c) alone stop it; (b) alone stops it while the fork call is open, which is when its
// SubagentStop fires; (d) alone bounds it to MAX_ROUNDS reviews): (a) no agent
// id, agent_type "" (every $.model.fork), a loop $.agent.list() does not name (at a handback) or a janitor agent;
// (b) reentrancy: a stop of an unlisted loop while any review calls the model; (c) a report-shaped last message or
// a ROLE: REVIEW/MEASURE prompt; (d) MAX_ROUNDS reviews per agent turn, and MAX_CONCURRENT_SUBAGENT_REVIEWS review slots
// (a FIFO wait, handed to the parent after SLOT_WAIT_MS). See SUBAGENT REVIEW.

import { atom, read, update } from "claude-code"

const MAX_ROUNDS = 2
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

// The ONE store of what the model has not been shown yet (0.5.2): `{ text, block, injected, at, debt?, debtWhy?, debtTold?,
// debtProposal? }` (the last two since 0.7.13, defer). It holds a Stop review that PASSED and an interrupted turn's review
// (RAW, never the usage table), plus a DEBT left by a review that could not run; prompt.submit is its one injection point.
// Session state, so a module reload does not lose it.
const pendingAtom = atom({ plugin: "agentlenspro-review-mod", key: "pendingReview" }, null)
// The head of that injection: the agent must know it is the harness review of its own previous turn, and what to do.
// 0.6.0: the same store also carries the reviews of SUBAGENT turns, each tagged "subagent <type> <id>" in its report header.
const REVIEW_HEAD = "[agentlenspro-review-mod] A harness adversarial review follows (the user sees it too): untagged reviews your PREVIOUS turn (\"interrupted turn\" = the user cut it short), \"subagent <type> <id>\" reviews that subagent's turn (its header says if it was blocked or held once, or its handback refused once), and a note says when a turn was not reviewed. Address every BLOCKER first, apply each finding or state why you reject it, and do not spawn a review fork."
// TRDD-RGF48XSW, increment 3b: the agentlenspro review-gate and review-supervisor settings hooks stand down for a turn only
// when the main transcript shows, after that turn's prompt entry, the context this mod's prompt.submit added, known by a
// string of it that starts with "[agentlenspro-review-mod]". So EVERY prompt.submit adds context (queued prompts too: they
// fire at queue time): the report or the debt line when there is one, else this line. It is written by this hooks module
// only, never by a command hook (hooks/show.py): a command hook still runs when this module failed to register, and a line
// written then would stand the gate down in a session whose review never runs. Every prompt carries it, so it is short. It
// says only that the mod is loaded, never that a turn was reviewed or passed: it also follows exempt, deferred and still
// running reviews. One word follows the prefix because a bare tag tells the model nothing.
const LIVE_LINE = "[agentlenspro-review-mod] active"
// False from the first statement of register() until its last one (TRDD-RGF48XSW): prompt.submit adds nothing while it is
// false, so neither the line nor a report (which carries the same prefix) tells the agentlenspro gate that a review runs
// when the Stop or SubagentStop review was never registered.
let engineRegistered = false
// The main conversation's transcript path and cwd, from classic.* payloads (turn.complete carries neither).
const sessionAtom = atom({ plugin: "agentlenspro-review-mod", key: "lastSession" }, null)

// Blocking rounds in the current turn; reset when a new prompt starts a turn.
let roundsThisTurn = 0
// The main turn that already got its self-review block (failClosed, TRDD-RGF48XSW), by its prompt id, or NO_PROMPT_ID when
// its Stop carried none; null when none did since the last reset. A review that could not run and a deferral that could not
// be stored block ONE stop of that turn, and its next such stop goes through. A Stop with another prompt id is another turn
// and gets its own block, even when no turn.complete came between (round 3). Also reset at turn.complete, never at
// UserPromptSubmit (a key never reset would let every later turn through when no prompt id is given).
const NO_PROMPT_ID = "(no prompt_id)"
let selfReviewFor = null
// Self-review blocks since the last turn.complete: the bound that does not rest on the prompt id (failClosed). At
// SELF_REVIEW_MAX every such stop goes through until turn.complete resets the count.
const SELF_REVIEW_MAX = 2
let selfReviewBlocks = 0
// The debt of a main turn whose deferral the session state refused (failClosed, deferFromTimer): the reason, or null. The
// next main review (reviewAtStop) takes it as a debt and clears it once that review's report reached the model
// (paidMemDebt). It lives in this module only, so a reload of the module loses it; /clear, /resume and /branch drop it
// (classic.SessionStart), as the engine resets the stored debt then.
let unstoredDebt = null
// The prompt that opened the current turn (classic.UserPromptSubmit); decides the janitor / agent-message exemptions.
let turnPrompt = null
// The proposal marker line, mirrored from src/cli/reviewGateTriggers.ts PROPOSAL_LINE (bold or heading prefix, any dash).
const PROPOSAL_LINE = /^[ \t]*(?:\*\*|#{1,6}[ \t]*)?PROPOSAL FOR ACTION [-–—] PLEASE REVIEW\b/m
// Owner 2026-11-14: "janitor turn must never be reviewved no matter what it says" and "janitor heartbeat or
// chores are absolutely excluded from the adversarial review". A turn opened by a janitor bracket tag
// ([janitor-heartbeat], [janitor-resume], ...) or a janitor slash command/skill is NEVER reviewed, whatever it
// wrote or proposed; classic.Stop returns before measuring or reviewing and leaves any debt pending. Janitor
// subagents (memory/repair/security chores) are already excluded because classic.Stop returns on e.agent_id.
const JANITOR_PROMPT = /^\s*(?:\[janitor-[a-z-]+\]|\/janitor-|\/ai-maestro-janitor:janitor-)|<command-name>\/(?:ai-maestro-janitor:)?janitor-|<command-message>(?:ai-maestro-janitor:)?janitor-/
function isJanitorPrompt(prompt) {
  return typeof prompt === "string" && JANITOR_PROMPT.test(prompt)
}
// Other agents' messages/reports (notification, cross-session, teammate) are exempt ONLY when the turn wrote
// nothing, proposed nothing and carries no debt, so work done in such a turn is still reviewed.
const AGENT_MSG_PROMPT = /^\s*(?:<task-notification>|<cross-session-message\b|<teammate-message\b)/
function shouldReview({ work, proposal, debt, lastMessage, prompt }) {
  if (work || proposal || debt) return true
  if (lastMessage === null || lastMessage.trim() === "") return false
  if (typeof prompt === "string" && AGENT_MSG_PROMPT.test(prompt)) return false
  return true
}
// The turn-relative line indexes of the work and proposal the last review covered. A Stop that another hook
// blocked fires again with the SAME work; re-reviewing it would bill a whole-context fork per block (up to
// the 9-block cap). Reset at turn.complete.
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
// i input, r cache read, w cache write at the 5-minute TTL, o output. The 1-hour write rate is derived exactly as
// pricing.ts cacheWrite1hRate does (2x input when the 5m write has the 1.25x shape). `above` is pricing.ts own
// whole-request surcharge step: once input + cache read + cache write exceeds `over`, EVERY bucket bills at it.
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
// A trailing [1m] and a date suffix are stripped first.
function lookupRates(modelId) {
  if (!modelId) return null
  const id = String(modelId).toLowerCase().replace(/\[[^\]]*\]$/, "").replace(/-\d{4}-\d{2}-\d{2}$/, "").replace(/-\d{8}$/, "").trim()
  if (RATES[id]) return RATES[id]
  let best = null
  for (const key of Object.keys(RATES)) if (id.startsWith(key) && (best === null || key.length > best.length)) best = key
  return best ? RATES[best] : null
}

function write1hRate(rt) {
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
  const b = rt.above && inp + cr + cw > rt.above.over ? rt.above : rt
  // Rule: the API's own split of the cache writes by TTL is exact, so each part is priced at its own rate. Writes the usage does
  // not split bill at the TTL of the kind: a main conversation on a subscription writes at 1h, a subagent at 5m. Measured in
  // this project on 2026-11-15: the 53 review-fork transcripts carrying the mod's harness markers wrote 24,962,065 cache tokens,
  // all at the 5-minute rate (0 at 1h). Hit or miss needs no input here: a hit is the cache-read bucket (read rate), a
  // miss the cache-write bucket (write rate), and each bucket is priced on its own below.
  const { w1h, w5m, unsplit } = cacheWriteSplit(usage)
  const unsplitTtl = unsplitTtlOf(kind, ttl)
  return (inp * b.i + cr * b.r + out * b.o + w5m * b.w + w1h * write1hRate(b) + unsplit * (unsplitTtl === "1h" ? write1hRate(b) : b.w)) / 1e6
}

const fmtInt = (n) => Math.round(n).toLocaleString("en-US")
const fmtUsd = (usd) => `$${usd.toFixed(4)}`
// A cost as the plain text of the debug line: `{ usd, unpriced }` is the one representation (usageTable draws the same two fields).
const unpricedText = (ids) => (ids.length ? ` + unpriced call(s) on ${ids.join(", ")}` : "")
const costText = (c) => `${fmtUsd(c.usd)}${unpricedText(c.unpriced)}`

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
function reviewedRow(reviewed, sessionModel) {
  const tokens = { inp: 0, cr: 0, cw: 0, out: 0 }
  let usd = 0
  const unpriced = []
  const ttl = reviewed.cache ? reviewed.cache.ttl : null
  for (const c of reviewed.calls) {
    const u = c.usage
    tokens.inp += u.input_tokens || 0; tokens.cr += u.cache_read_input_tokens || 0; tokens.cw += u.cache_creation_input_tokens || 0; tokens.out += u.output_tokens || 0
    const id = c.model || sessionModel
    const rt = lookupRates(id)
    if (rt) usd += callCostUsd(u, rt, reviewed.kind, ttl); else unpriced.push(id)
  }
  const unpricedIds = [...new Set(unpriced)]
  return { who: reviewed.who, usd, unpriced: unpricedIds, costBasis: unpricedIds.length ? null : costBasis(reviewed.calls.map((c) => c.usage), reviewed.kind, ttl), tokens, calls: reviewed.calls.length, cacheNote: reviewed.kind === "main" ? cacheNote(reviewed.cache || null) : null }
}

// calls: [{ label, model (null = the session model), usage | reason }]; reviewed: the turn under review or null (reviewedTurn).
// Returns the one plain line (the debug log and any host that reads text) and the two sums usageTable lays out.
function formatUsageLine(calls, sessionModel, reviewed) {
  const parts = []
  const tot = { inp: 0, cr: 0, cw: 0, out: 0, usd: 0, billed: 0 }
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
    const rt = lookupRates(id)
    let cost
    if (rt) { const usd = callCostUsd(u, rt, "subagent"); tot.usd += usd; cost = fmtUsd(usd) } else { unpriced.push(id); cost = `rate unknown for ${id}` }
    parts.push(`${c.label}: in ${fmtInt(inp)} · cache-read ${fmtInt(cr)} · cache-write ${fmtInt(cw)} · out ${fmtInt(out)} · ${cost}`)
  }
  const unpricedIds = [...new Set(unpriced)]
  const model = models.join(", ") || sessionModel
  parts.push(`total this turn: in ${fmtInt(tot.inp)} · cache-read ${fmtInt(tot.cr)} · cache-write ${fmtInt(tot.cw)} · out ${fmtInt(tot.out)} · ${costText({ usd: tot.usd, unpriced: unpricedIds })} · model ${model}`)
  const row = reviewed ? reviewedRow(reviewed, sessionModel) : null
  const reviewedPart = row ? ` | turn under review (${row.who}): in ${fmtInt(row.tokens.inp)} · cache-read ${fmtInt(row.tokens.cr)} · cache-write ${fmtInt(row.tokens.cw)} · out ${fmtInt(row.tokens.out)} · ${costText(row)} · ${row.calls} call(s)` : ""
  const noReply = calls.filter((c) => !c.usage)
  // Owner layout 2026-11-15: the box shows two sums (the turn under review, the review turn); the per-call breakdown stays in `line`.
  const table = { model, reviewed: row, review: { usd: tot.usd, unpriced: unpricedIds, costBasis: unpricedIds.length ? null : costBasis(usages, "subagent"), tokens: tot, billed: tot.billed, noReply: noReply.length, noReplyWhy: [...new Set(noReply.map((c) => c.reason))].join("; ") } }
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
  // The cost row: a blue label saying what the number is (owner order 2026-11-15), then the value in GREEN. `basis` names what the cache-write price rests on (costBasis); null = no detail in the label (unpriced model, or no cache writes). An unpriced model keeps its text after the value, the model id in WHITE.
  const cost = (c, basis) => [seg(BLUE, `cost of this turn${basis ? ` (${basis})` : ""}: `), seg(GREEN, fmtUsd(c.usd)), ...(c.unpriced.length ? [seg(BLUE, " + unpriced call(s) on "), seg(WHITE, c.unpriced.join(", "))] : [])]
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
async function logUsage($, calls, sink = null, reviewed = null) {
  try {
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
//   verdict null = it made model calls and did not finish: REVIEW DEFERRED, the wording of defer(), whose row above has the reason.
// `table` null = the usage could not be computed. `notHeld` = why the box could not be held for the next Stop display, or null;
// the row promises the box only when it is held. Pure: the caller logs it.
function interruptedRow(verdict, table, notHeld) {
  const head = verdict === null
    ? "REVIEW DEFERRED, the review of the interrupted turn did not finish (reason in the row above)"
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

// The scanner's verdict for the turn. Returns { ok, work, proposal, reasons } or { ok: false, why }.
async function scanTurn($, session, ignoreInterruptFloor) {
  const argv = ["agentlenspro", "review-gate", "--json-verdict", "--transcript", session.transcriptPath]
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
  return { ok: true, work: v.work, proposal: v.proposal === true, proposalIndex: v.proposalIndex, reasons: Array.isArray(v.reasons) ? v.reasons : [] }
}

// The working tree as git sees it, read by the harness so the review sees worker writes too.
async function gitContext($, cwd) {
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
  // `git diff HEAD` never shows an UNTRACKED file, so a new file (the commonest write) would be invisible to
  // the review: list them and include their text, capped.
  const untracked = ((await run(["ls-files", "--others", "--exclude-standard"])) || "").split("\n").filter(Boolean)
  let newFiles = ""
  for (const f of untracked.slice(0, 20)) {
    let body
    try { body = String(await $.fs.read(`${cwd}/${f}`)) } catch (err) { body = `(unreadable: ${errText(err)})` }
    newFiles += `\n--- new file ${f}\n${body.length > 4000 ? body.slice(0, 4000) + `\n[... cut at 4000 of ${body.length} chars]` : body}\n`
  }
  if (untracked.length > 20) newFiles += `\n[... ${untracked.length - 20} more untracked files not shown]\n`
  const all = diff + newFiles
  const cut = all.length > DIFF_MAX ? all.slice(0, DIFF_MAX) + `\n[... diff cut at ${DIFF_MAX} of ${all.length} chars]` : all
  return `git status --short:\n${status || "(clean)"}\n\ngit diff ${hasHead ? "HEAD" : "(no commit yet: against the empty tree)"} --stat:\n${stat || "(no tracked changes)"}\n\nlast 3 commits:\n${log}\n\ngit diff ${hasHead ? "HEAD" : "(no commit yet)"} + new files:\n${cut || "(empty)"}`
}

// ── MEASURE ────────────────────────────────────────────────────────────────────────────────────
// Read-only programs the mod will run for a measurement. argv only, no shell, so no pipe, redirect or
// expansion can turn a read into a write; the per-program checks close the write flags those have.
const READ_ONLY = new Set(["grep", "rg", "ls", "cat", "head", "tail", "wc", "stat", "file", "du", "diff", "jq", "tldr", "which", "pwd", "date", "find", "git", "sort", "uniq", "cut", "test", "agentlenspro"])
const GIT_READ = new Set(["log", "show", "diff", "status", "grep", "ls-files", "rev-parse", "blame", "describe", "cat-file", "ls-tree", "merge-base", "shortlog"])
const AGENTLENS_READ = new Set(["review-gate", "list", "help", "statusline-history", "last-compact", "cache-expired", "cache-state"])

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

async function runMeasure($, session, lastMessage, subject = null) {
  const calls = []
  const planned = await callModel($, subject, [
    HARNESS_HEAD,
    "ROLE: MEASURE (step 1 of 2: plan).",
    subject
      ? `The ${subject.label}'s most recent turn (the end of its conversation below) contains a proposal (a line starting "PROPOSAL FOR ACTION - PLEASE REVIEW").`
      : "The most recent turn above contains a proposal (a line starting \"PROPOSAL FOR ACTION - PLEASE REVIEW\").",
    // Spread, not "": this list is joined unfiltered, so an empty entry would change the main thread's prompt by a line.
    ...(subject ? [`The ${subject.label}'s conversation (the harness's bounded copy of its messages, oldest first):\n<<<\n${subject.rows}\n>>>`] : []),
    lastMessage ? `Its final message was:\n<<<\n${lastMessage}\n>>>` : "",
    `List at most ${MAX_ASSUMPTIONS} LOAD-BEARING assumptions the proposal rests on, each with ONE read-only command that settles it.`,
    "Output ONLY a JSON array, nothing else: [{\"assumption\": \"...\", \"argv\": [\"grep\", \"-n\", \"x\", \"/abs/path\"], \"expect\": \"what output confirms it\"}]",
    "argv runs WITHOUT a shell: no pipes, redirects, globs or $VARS; absolute paths only.",
    `Allowed programs: ${[...READ_ONLY].join(" ")}; git only with ${[...GIT_READ].join(" ")}.`,
  ].join("\n"), "measure-plan")
  calls.push(...planned.calls)
  const plan = planned.r
  if (!plan.isAnswered) return { text: `MEASURE could not plan: ${plan.reason}`, calls }
  const listed = extractJsonArray(plan.text) || []
  const items = listed.slice(0, MAX_ASSUMPTIONS)
  // TRDD-14468RRX (owner: "make sure the report is always read in full"): up to 0.7.13 the assumptions past MAX_ASSUMPTIONS
  // were dropped with no word. They are still not run, and the report says how many; the line is added by the mod on both
  // arms below, because the judge is told to write "exactly these lines" and would drop a note put among the rows.
  const skipped = listed.length - items.length
  const notRun = skipped > 0 ? `\n${skipped} more assumption${skipped === 1 ? "" : "s"} not run (the harness runs at most ${MAX_ASSUMPTIONS})` : ""
  // clip, not a bare slice: a cut raw plan says it was cut and how long it was (TRDD-14468RRX).
  if (items.length === 0) return { text: `MEASURE planned no runnable assumption. Raw plan:\n${clip(plan.text, 2000)}`, calls }
  const rows = []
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
    rows.push(`ASSUMPTION: ${it.assumption}\nCOMMAND: ${JSON.stringify(argv)}\nEXPECT: ${it.expect}\nOBSERVED: ${obs}`)
  }
  const judged = await callModel($, subject, [
    HARNESS_HEAD,
    "ROLE: MEASURE (step 2 of 2: verdicts).",
    "The harness ran these read-only commands for the proposal in the most recent turn. Judge ONLY from the OBSERVED output.",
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
function reviewPrompt({ interrupted, lastMessage, scan, measure, pending, debt, git, round, subject = null, clipped = null }) {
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
    cutNote ? `THE COPY SHOWN TO YOU IS INCOMPLETE: ${cutNote}. What it leaves out is not evidence that something did not happen: a message, a tool call or the end of a result you were not shown may exist. Never state as fact, or mark as checked or VERIFIED, that the agent did not do, run, send or write something the shown copy does not cover; a finding that rests only on a part you were not shown says "unverifiable from the review view" and is a NIT at most.` : "",
    lastMessage ? `Its final message${subject ? "" : " to the user"} was:\n<<<\n${lastMessage}\n>>>` : "",
    `Scanner: work = ${scan.work ? `${scan.work.cause} — ${scan.work.detail}` : "none"}; proposal = ${scan.proposal}.`,
    measure ? `\n${measure}\n` : "",
    pending ? `An earlier INTERRUPTED turn was reviewed by the harness with these findings; check whether this turn addressed them:\n<<<\n${pending}\n>>>` : "",
    debt ? `An earlier stop ended WITHOUT a harness review (${debt}). Review that earlier work too: it is in the conversation above.` : "",
    `Working tree, read by the harness:\n${git}`,
    "",
    "Review EVERYTHING the most recent turn did or proposed: its claims and answers, its reasoning, every command it ran (read-only ones included), any proposal, and any change. A turn with no change is still reviewed: hunt false or unsupported claims, answers that skip what was asked, and conclusions stronger than the evidence shown. Also hunt: a PROXY read in place of the thing (a pipe's exit status for the tool's, a preview for the file, one run for the variance, an assumed format for the real one); broken references; untested or unverified changes; silent failure paths; destructive or irreversible actions without confirmation; scope beyond the request.",
    `You are the REVIEWER, not the agent: write about the ${subject ? "subagent" : "main agent"} in the third person ("the agent", "the turn"). Never write "I", "me" or "my" about the agent's actions.`,
    "Never recommend, in a finding or in SETTLE WITH, an action the user forbade in the conversation (for example running code the user said not to run); if the only settling check is forbidden, write that instead of the command.",
    // Issue #33: up to 0.7.14 the SETTLE WITH commands of the reviews used grep, head, tail, sed and cd, which the tool rules
    // of the reviewed session forbade, so the agent could not run them as written. The line names no tool: tool rules differ
    // from machine to machine and this mod ships to every user (orchestrator decision 2026-11-29). The fallback of the line
    // above stays reachable.
    "Every command a finding gives (SETTLE WITH, or one to read or search files) obeys the tool rules in effect in the reviewed session (the user's CLAUDE.md and rules files, where the conversation shows them): where those rules name the tools allowed for reading and searching files, use only those. Use absolute paths, never cd, and never cut a command's output (no head, tail or cut). When no allowed tool can settle a check, write that instead of a command.",
    "OUTPUT FORMAT: plain text, exactly these lines and nothing else. No preamble, no markdown headings or bold, no restating the question; every item is exactly one line; the separator is \" — \".",
    "Line 1: exactly \"VERDICT: PASS\" or \"VERDICT: BLOCK\" (BLOCK only when at least one finding is a BLOCKER).",
    "Then numbered findings, one per line: N. [BLOCKER|SHOULD-FIX|NIT] <claim> — <evidence> — <fix>",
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
  // with the reason shown: reviewAtStop (failClosed), reviewSubagent (notReviewed), reviewInterrupted (defer). No path passes such
  // a cap today (complete() returns the constant, fork() null), so no test reaches this line.
  if (cap !== null && !(typeof cap === "number" && cap > 0)) throw new Error(`cut check: cap ${JSON.stringify(cap)} is not a positive number or null`)
  const text = r.text.trim()
  const cut = cap !== null && r.usage.output_tokens >= cap
  const v = parseVerdict(cut ? `${cutLine(cap)}\n${text}` : text)
  return cut && !v.ok ? { ...v, why: `${v.why} (the answer was cut at the output limit of ${cap} tokens)` } : v
}

async function runReview($, args, label = "review") {
  const f = await callModel($, args.subject, reviewPrompt(args), label)
  if (!f.r.isAnswered) return { ok: false, why: f.r.reason, calls: f.calls }
  // f.cap is the maxTokens the call passed (a completion) or null (a fork, whose cap is not known): verdictOf.
  return { ...verdictOf(f.r, f.cap), calls: f.calls }
}

// Puts a report the model has not seen into the ONE store (pendingAtom) that prompt.submit delivers from (0.5.2). A report
// still waiting there (stored, not yet injected) is kept and the new one appended, so neither is lost and each is
// delivered exactly once; a waiting BLOCK keeps the record a BLOCK, and a debt survives (only a review that runs clears it).
async function storeForModel($, text, block) {
  await update($, pendingAtom, (prev) => {
    const waiting = prev && !prev.injected && prev.text ? prev : null
    return {
      // Every debt field (debtTold and debtProposal since 0.7.13): a stored report neither drops a debt nor repeats its line.
      ...(prev && prev.debt ? { debt: true, debtWhy: prev.debtWhy, debtTold: prev.debtTold, debtProposal: prev.debtProposal } : {}),
      text: waiting ? `${waiting.text}\n\n${text}` : text,
      block: block || !!(waiting && waiting.block),
      injected: false,
      at: Date.now(),
    }
  })
}

// The interrupted turn's review, from a timer: outside the aborted event, so the fork is not cut by it. `mark` is what
// this turn's last Stop review covered (captured at turn.complete); work it already covered is not reviewed twice.
async function reviewInterrupted($, prompt, mark, reviewedUsage) {
  if (isJanitorPrompt(prompt)) return // owner: janitor turns are never reviewed (the scheduler checks too)
  const calls = []
  let heldReport = null // the plain-text report, set once the review ran; held with the usage box until the next Stop
  let verdict = null // "PASS" or "BLOCK" once the review finished AND its report is stored for the model; null = it did not finish
  try {
    const session = await read($, sessionAtom)
    if (!session) { await deferFromTimer($, "interrupted turn: no transcript path seen yet"); return }
    const scan = await scanTurn($, session, true)
    if (!scan.ok) { await deferFromTimer($, `interrupted turn: ${scan.why}`); return }
    if (!scan.work && !scan.proposal) return
    // A turn cut after a Stop review (a BLOCK continuation interrupted before any new work or proposal): that review's
    // report already reached the model, so a second report of the same work would be a double delivery.
    if (mark && (scan.work ? scan.work.index : -1) <= mark.work && scan.proposalIndex <= mark.proposal) return
    const git = await gitContext($, session.cwd)
    const measured = scan.proposal ? await runMeasure($, session, null) : null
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
    if (!res.ok) { await deferFromTimer($, `interrupted turn: ${res.why}`, scan.proposal); return }
    const text = `${measure ? measure + "\n\n" : ""}[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, interrupted turn)\n${res.text}`
    await storeForModel($, text, res.block)
    heldReport = text
    verdict = res.block ? "BLOCK" : "PASS"
    $.ui.status(res.block ? "review: interrupted turn — BLOCK, findings go to the next prompt" : "review: interrupted turn — PASS")
  } catch (err) {
    await deferFromTimer($, `interrupted turn: ${errText(err)}`)
  } finally {
    // The box is held, not printed: one plain row now (interruptedRow), the report and the box in the next main-thread Stop
    // display. It is held in session state (heldAtom) as the rows that Stop prints.
    if (calls.length > 0) {
      if (reviewedUsage) reviewedUsage.cache = await mainCacheState($, null, null, reviewedUsage.startedAt)
      const table = await logUsage($, calls, null, reviewedUsage)
      const at = new Date().toTimeString().slice(0, 5)
      const lines = [`interrupted turn ${at}`, ...(heldReport === null ? [] : plainReport(heldReport)), ...(table ? usageTable(table) : [])]
      // A box that could not be held must not be promised: the row then says so, with the reason.
      let notHeld = null
      try { await update($, heldAtom, (prev) => [...(prev || []), { at, lines }]); heldCount++ } catch (err) { notHeld = errText(err) }
      $.ui.log(interruptedRow(verdict, table, notHeld))
    }
  }
}

// A review that could not run is NOT a pass. The status line alone is lost in an unattended session, so
// every deferral is also shown to the user (the Stop display, or the transcript log from a timer) and counted in the
// plugin store (key "deferred"). Nothing is ever dropped: a stop the harness could not review leaves a DEBT in session
// state, and the next stop must review that work (it is in the conversation the fork reads), even when that turn
// changed nothing. `proposal` is whether the deferred turn had a proposal: true, false, or null when the scan did not run.
// 0.7.13 (TRDD-ASXUW08U): the model is told too, in ONE line at the next prompt (debtTold false until prompt.submit has
// told it; deferredLine). Up to 0.7.12 it got nothing: on 2026-11-17 a proposer waited for a review and a measurement
// that did not come. The row, the status line and the count come AFTER the debt is stored (TRDD-RGF48XSW, round 3): a
// write that throws must not leave a "deferred (not dropped)" row on screen, and the caller says what happened instead
// (failClosed for a Stop, deferFromTimer for the interrupted-turn timer).
async function defer($, why, sink = null, proposal = null) {
  // The debt is merged into the record as it is at write time (update's own prev, not an earlier read): the record may
  // hold a report still waiting for the model (0.5.2), and a stale copy would drop it.
  await update($, pendingAtom, (prev) => ({
    ...(prev || { text: "", block: false, injected: true, at: Date.now() }),
    debt: true,
    debtWhy: why,
    debtTold: false,
    debtProposal: mergeProposal(prev && prev.debt ? (prev.debtProposal ?? null) : undefined, proposal),
  }))
  // After the write, nothing may throw: failClosed would read a throw as a refused store and block for a self-review
  // although the debt was stored.
  try {
    note($, sink, "yellow", `REVIEW DEFERRED to the next stop (not dropped): ${why}`)
    $.ui.status(`review: deferred — ${why}`)
  } catch { /* the debt is stored; the row is all that is lost */ }
  try { const n = (await $.store.get("deferred")) || 0; await $.store.set("deferred", n + 1) } catch { /* the message above records it */ }
}

// A debt the session state refused, kept in this module (unstoredDebt) for the next main review. A new reason is added to
// one not paid yet, never put in its place: the interrupted-turn timer and a Stop can each leave one, and the reviewer
// should hear both. `key` (the failure, without the store error, whose text can differ on every stop) decides whether the
// reason is already there, and DEBT_MAX bounds the text: past it, new reasons are left out.
const DEBT_MAX = 4000
function keepDebt(reason, key = reason) {
  if (!unstoredDebt) { unstoredDebt = reason; return }
  if (unstoredDebt.includes(key) || unstoredDebt.length >= DEBT_MAX) return
  unstoredDebt = `${unstoredDebt}; ${reason}`
}

// The interrupted-turn review runs from a timer ($.clock.after), where a throw ends the review with no row and no debt. A
// deferral the session state refuses is therefore kept in memory (keepDebt), as failClosed does for a Stop, and one yellow
// row says so. It does not rethrow the store error (TRDD-RGF48XSW, round 3: up to then reviewInterrupted called defer() bare).
async function deferFromTimer($, why, proposal = null) {
  try {
    await defer($, why, null, proposal)
  } catch (err) {
    keepDebt(`${why}; the deferral could not be stored (${errText(err)})`, `${why}; the deferral could not be stored`)
    note($, null, "yellow", `REVIEW FAILED and NOT DEFERRED: ${why}; the deferral could not be stored: ${errText(err)}; the debt is kept in memory for the next main review (lost on a reload of the mod, /clear, /resume or /branch)`)
  }
}

// What the debt knows of the deferred turns' proposals, after one more deferral: a seen proposal makes it true, two known
// "none" keep it false, anything not known makes it null. `before` is undefined when there was no debt yet.
function mergeProposal(before, now) {
  if (before === undefined) return now
  if (before === true || now === true) return true
  return before === false && now === false ? false : null
}

// The ONE line prompt.submit gives the model for a debt it was not told of (0.7.13, TRDD-ASXUW08U). A deferred review never
// measures a proposal later (the measurement runs only for a proposal in the turn its own Stop reviews), so the line says
// so and how to get one: repeat the proposal. The marker itself is not written here, so this context never reads as one.
function deferredLine(why, proposal) {
  const reason = String(why).replace(/\s+/g, " ").replace(CONTROL, "")
  const measure = " got no measurement, and a deferred proposal is not measured later: if it still stands, repeat the proposal with its marker line in your next reply and the harness measures it at that stop."
  const tail = proposal === true ? ` That turn's proposal${measure}` : proposal === false ? "" : ` If that turn made a proposal, it${measure}`
  // "deferred its review", not "did not review": on the pendingBlock path the turn WAS reviewed (BLOCK) and only the
  // re-check is deferred (harness review of 0.7.13); the reason in brackets says which.
  return `[agentlenspro-review-mod] REVIEW DEFERRED: the harness deferred its review of your earlier turn (${reason}); it reviews that work at your next stop that is not a janitor turn. Do not spawn a review fork.${tail}`
}

// The ONE block a main turn gets when its review could not run and its deferral could not be stored either (TRDD-RGF48XSW).
// This mod does not review that turn: the model is asked to review its own turn in its reply. An agentlenspro without the
// veto stands its gate down for the turn (the prompt.submit line is in the transcript), so no harness review covers it; one
// with the veto (TRDD-BFF6P9Z3) finds this text in the transcript at the next stop and runs its gate for the turn, which may
// ask for a review fork: the one fork this text allows. Tool calls and edits that fix what the self-review finds are allowed
// (main agent, round 3). This mod lets the next stop of the turn through, but failClosed keeps the turn as a debt in memory
// (unstoredDebt), so the next review of this mod also covers that work, the fixes included, unless the module is reloaded or
// the conversation is left first. "Latest work": on two of the three paths that reach this block the earlier stops of the
// turn were blocked by harness reviews or re-checks (the BLOCK rounds) and only what followed them is unreviewed. The prefix
// up to "could not be deferred (" is the 0.7.14 text, which tests/fail-closed.test.ts pins.
// VETO KEYS (TRDD-BFF6P9Z3): "[agentlenspro-review-mod] The review could not run (" and "has NO harness review" are
// REVIEW_MOD_VETO_KEY_1 and REVIEW_MOD_VETO_KEY_2 of src/cli/reviewModLive.ts (isVeto). Its rule, on the Stop feedback rows
// of the transcript: KEY_1 at the START OF A LINE of the row text (the text start, or right after "\n"), and KEY_2 anywhere
// after it to the end of the text. So this text must keep KEY_1 as its very first characters: Claude Code puts
// "Stop hook feedback:\n" in front of it, and the classic.Stop hook joins it after the other hooks block text with "\n\n",
// so it starts a line either way. Rewording either key, or putting text in front of KEY_1 on its line, breaks the veto (the
// mod test is stricter on purpose: KEY_1 must be the very first characters), and the gate then stands down for a turn this
// mod did not review: change both sides together. tests/fail-closed.test.ts pins both keys and that position;
// src/test/reviewModLive.test.ts checks this template against the reader keys.
function selfReviewBlock(why, storeErr) {
  return `[agentlenspro-review-mod] The review could not run (${why}) and could not be deferred (${storeErr}), so this turn's latest work has NO harness review. Review your own turn now, in your reply: (1) the strongest reason NOT to keep what this turn did, (2) the most likely way it is wrong, then fix each point (tool calls and edits are allowed) or state why you reject it. Do not spawn a review fork of your own, with one exception: if an agentlenspro review gate with the veto (TRDD-BFF6P9Z3) is installed, it runs for this turn, and if it asks for a review fork at a later stop of this turn, spawn it as the gate says. This mod lets the next stop of this turn through without a review of its own and keeps this turn as a debt in memory, so its next review, at a later stop, also covers this turn's work and your fixes, unless the mod is reloaded or the conversation is left (/clear, /resume, /branch) first.`
}

// One main-thread, non-janitor Stop: scan, measure (proposal only), review. Returns the mod's block text, or null to let
// the stop through. Every user-only row (reports, BLOCK ones included, usage, failures) goes to `sink`; the returned
// block text keeps the RAW report, because it reaches the model.
async function reviewAtStop($, e, sink) {
  // A review that could not run must not let the stop through (owner: "unskippable"). It blocks and the next
  // stop retries, up to MAX_ROUNDS per turn; past that it is deferred (the engine's own 9-block cap
  // would end the turn anyway, and an endless block would wedge the session). A deferral that cannot be stored gets ONE
  // self-review block per turn instead (selfReviewBlock), and the stop after it goes through.
  // Whether this turn has a proposal, once the scan ran (null before): a deferral hands it to the debt (TRDD-ASXUW08U).
  let proposalSeen = null
  const failClosed = async (why) => {
    if (roundsThisTurn < MAX_ROUNDS) {
      roundsThisTurn++
      note($, sink, "yellow", `REVIEW FAILED, stop blocked for a retry (round ${roundsThisTurn}/${MAX_ROUNDS}): ${why}`)
      return `[agentlenspro-review-mod] The review could not run (${why}); end your turn again and the harness retries it at the next stop. Do not spawn a review fork.`
    }
    // Past the cap the review becomes a debt the next stop must clear. A debt that cannot be stored would drop the review
    // (TRDD-RGF48XSW: up to 0.7.13 that throw escaped the hook, and a hook that throws is skipped, so the stop went through
    // unreviewed). This catch is the only block source once the rounds reach the cap, and three paths reach it: the review
    // never ran, or two BLOCK rounds and then the cap deferral threw, or the cap deferral of a waiting interrupted BLOCK threw;
    // on the last two `why` is the store error. Up to this fix every later stop of the turn was blocked again until the
    // engine's block cap let one through, and since the agentlenspro gate stands down for a turn that carries this mod's
    // prompt.submit line, nobody reviewed it. Now the stop is blocked ONCE with a request that the model review its own turn
    // (owner 2026-09-03: "it must NEVER BE STOPPED OR BYPASSED, no matter what"), the next stop of the turn goes through
    // (selfReviewFor, the turn's prompt id), and the debt is kept in memory (unstoredDebt) for the next main review. Every
    // stop still tries defer() first, so a store that recovered gets a real debt.
    try {
      await defer($, `${why}; ${MAX_ROUNDS} retries this turn failed`, sink, proposalSeen)
      return null
    } catch (err) {
      const storeErr = errText(err)
      keepDebt(`${why}; the deferral could not be stored (${storeErr}); that turn had no harness review, only a self-review request to the agent`, `${why}; the deferral could not be stored`)
      // The turn is told apart by its prompt id (BaseHookInput.prompt_id: one id from a user prompt until the next), so a
      // turn that never reached turn.complete cannot let the next turn's first such stop through. A Stop with no id falls
      // back to NO_PROMPT_ID, which only the turn.complete reset clears. That the id stays the same across a block
      // continuation is measured 3/3 on Claude Code 2.1.332 only (same prompt_id at the blocked Stop and the next one, no
      // turn.complete between: the TRDD-BFF6P9Z3 stop-block probe, Fact 2), so
      // a second bound does not rest on it: past SELF_REVIEW_MAX self-review blocks since the last turn.complete every such
      // stop goes through, so a changing id on another version cannot loop to the engine's block cap.
      // `e &&` first: this runs inside a catch, so a throw here would escape the hook, which is then skipped and the stop goes through unreviewed.
      const turnKey = e && typeof e.prompt_id === "string" && e.prompt_id !== "" ? e.prompt_id : NO_PROMPT_ID
      if (selfReviewFor === turnKey || selfReviewBlocks >= SELF_REVIEW_MAX) {
        note($, sink, "yellow", `REVIEW FAILED and NOT DEFERRED, stop let through: this turn got a SELF-REVIEW only, no review by this mod (${why}; the deferral could not be stored: ${storeErr}); an agentlenspro with the veto (TRDD-BFF6P9Z3) runs its gate for this turn; the next main review covers its work if the mod is not reloaded and the conversation is not left first`)
        return null
      }
      selfReviewFor = turnKey
      selfReviewBlocks++
      note($, sink, "yellow", `REVIEW FAILED and NOT DEFERRED, stop blocked again: ${why}; the deferral could not be stored: ${storeErr}. This turn gets a SELF-REVIEW only (by the same model, weaker than a harness review), no review by this mod; an agentlenspro with the veto (TRDD-BFF6P9Z3) runs its gate for this turn. This mod lets the next stop of this turn through.`)
      return selfReviewBlock(why, storeErr)
    }
  }
  const calls = []
  let reviewed = null
  try {
    // Read before any review call: the turn under review is the main agent's, Stop is the event, so its cache writes bill as
    // the main conversation's (1h). Inside the try (TRDD-RGF48XSW): up to 0.7.13 these two ran before it, where a throw would
    // escape failClosed (neither throws today: mainCacheState catches its own errors and reviewedTurn only reads a Map).
    reviewed = reviewedTurn("main", "main")
    if (reviewed) reviewed.cache = await mainCacheState($, e.cwd, e.session_id, reviewed.startedAt)
    await rememberSession($, e)
    const session = await read($, sessionAtom)
    if (!session) return await failClosed("no transcript path")
    const pending = await read($, pendingAtom)
    const scan = await scanTurn($, session, false)
    if (!scan.ok) return await failClosed(scan.why)
    // The engine fires Stop BEFORE the turn's final assistant message reaches the JSONL, so a text-only
    // proposal turn scans as nothing (measured 2026-11-14: work None, proposal false on a turn whose only
    // message was the proposal, and no measurement ran). The event carries that message: check it here.
    const lastMessage = typeof e.last_assistant_message === "string" ? e.last_assistant_message : null
    const proposalFromLast = !scan.proposal && lastMessage !== null && PROPOSAL_LINE.test(lastMessage)
    if (proposalFromLast) scan.proposal = true
    proposalSeen = scan.proposal
    const pendingBlock = pending && pending.block ? pending.text : null
    // A debt kept in memory because the session state refused it (unstoredDebt, set by failClosed) is a debt too.
    const memDebt = unstoredDebt
    const debt = [pending && pending.debt ? pending.debtWhy : null, memDebt].filter(Boolean).join("; ") || null
    // Clears what this stop deals with: the record read at its start (its BLOCK goes into this review or into the block
    // string, its debt into this review). A report still waiting for the model that is not a BLOCK is kept for the next
    // prompt.submit (a PASS stored by an earlier Stop of this turn, or an interrupted turn's PASS); a record written after
    // this stop read it (the interrupted timer, during the review) is left alone.
    const clearPending = async () => {
      if (!pending) return
      await update($, pendingAtom, (prev) => {
        if (!prev || prev.at !== pending.at) return prev
        return !prev.injected && prev.text && !prev.block ? { text: prev.text, block: false, injected: false, at: prev.at } : null
      })
    }
    if (!shouldReview({ work: scan.work, proposal: scan.proposal, debt, lastMessage, prompt: turnPrompt })) {
      await clearPending()
      if (pendingBlock && roundsThisTurn < MAX_ROUNDS) {
        roundsThisTurn++
        return `[agentlenspro-review-mod] The review of your INTERRUPTED earlier turn found BLOCKERS this turn did not address; fix each (or state why you reject it), then end the turn.\n\n${pendingBlock}`
      }
      // scan.proposal is false here by construction (shouldReview returns true for any proposal); passed anyway, so the
      // debt never claims "no proposal" on reasoning a later change to shouldReview could break (review of 0.7.13).
      if (pendingBlock) await defer($, `cap of ${MAX_ROUNDS} blocking rounds reached; the interrupted turn's BLOCK review was not re-checked`, sink, scan.proposal)
      return null
    }
    const workAt = scan.work ? scan.work.index : -1
    // A Stop re-fired with the same final message is skipped; a new final message is new agent output and is reviewed.
    if (!debt && workAt <= reviewedMark.work && scan.proposalIndex <= reviewedMark.proposal && lastMessage === reviewedMark.msg) {
      // Nothing new since the last harness review of this turn (a Stop re-fired after another hook blocked).
      await clearPending()
      return null
    }
    if (roundsThisTurn >= MAX_ROUNDS) {
      await defer($, `cap of ${MAX_ROUNDS} blocking rounds reached this turn`, sink, scan.proposal)
      return null
    }
    $.ui.status(scan.proposal ? "review: measuring the proposal, then reviewing…" : "review: reviewing this turn…")
    const measured = scan.proposal ? await runMeasure($, session, lastMessage) : null
    if (measured) calls.push(...measured.calls)
    const measure = measured ? measured.text : null
    const git = await gitContext($, session.cwd)
    const res = await runReview($, { interrupted: false, lastMessage, scan, measure, pending: pendingBlock, debt, git, round: roundsThisTurn + 1 })
    calls.push(...res.calls)
    if (!res.ok) return await failClosed(`the review fork failed (${res.why})`)
    reviewedMark = { work: workAt, proposal: scan.proposalIndex, msg: lastMessage }
    // The debt kept in memory (the one read at this stop's start) was in this review's prompt. It is paid once the report
    // reached the model: stored for the next prompt (PASS) or in the block string (BLOCK). A store that throws first keeps
    // it for the retry, which a stored debt would not survive (clearPending has cleared it by then).
    const paidMemDebt = () => { if (unstoredDebt === memDebt) unstoredDebt = null }
    await clearPending()
    const report = `${measure ? measure + "\n\n" : ""}[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)\n${res.text}`
    // The user sees every report, PASS and BLOCK (before 0.5.0 a BLOCK report reached only the model); the sink copy and
    // the debug-log copy are both the plain text (plainReport), since show.py cuts a report past the hook output cap.
    sink.add(plainReport(report))
    logLines($, plainReport(report).join("\n"), { to: "debug" })
    if (!res.block) {
      $.ui.status("review: PASS")
      // A PASS report is not put in Stop additionalContext (that may start a continuation turn, unmeasured, costing a
      // model turn per changing turn). It goes, RAW (no colour, no usage), into the one store the next prompt.submit
      // delivers from; a BLOCK report is never stored, since the block string below already gives it to the model.
      await storeForModel($, report, false)
      paidMemDebt()
      return null
    }
    roundsThisTurn++
    paidMemDebt()
    $.ui.status(`review: BLOCK (round ${roundsThisTurn}/${MAX_ROUNDS})`)
    return `[agentlenspro-review-mod] The review of this turn found BLOCKERS; fix each finding or state why you reject it. Do not spawn a review fork: the harness reviews again when you stop.\n\n${report}`
  } catch (err) {
    return await failClosed(errText(err))
  } finally {
    // Usage of every model call this stop made, shown once on every path (PASS, BLOCK, failed review) and only to the user.
    if (calls.length > 0) await logUsage($, calls, sink, reviewed)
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
// The first prompt of a subagent (its brief): its head and its last quarter (clipEnds), 16000 chars in all. Issue #33: the
// review prompt binds finding commands to the tool rules the reviewed agent works under, and a subagent reviewer sees those
// rules only where the brief carries them; a brief of this machine carries its tool contract about 3000 chars in, past the
// old 2000-char head.
const FIRST_PROMPT_MAX = 16000
// The janitor's agents (`ai-maestro-janitor:*`, or the bare `janitor-*` form some sessions list): their writes are the
// janitor's actions (owner order 2026-09-15, same exclusion as review-gate's JANITOR_AGENT_RE).
const JANITOR_AGENT = /^(?:ai-maestro-janitor:|janitor-)/
// Per-agent state, keyed by agent_id: { rounds, seen, blocked, denied, quiet, display }. It never touches the main
// thread's roundsThisTurn, reviewedMark or debt; an entry goes at that agent's turn.complete (after its SubagentStop).
const agentState = new Map()
function agentStateOf(id) {
  let st = agentState.get(id)
  if (!st) {
    st = { rounds: 0, seen: null, blocked: false, denied: false, quiet: false, display: [] }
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

// A finding line of a report (BLOCKER, SHOULD-FIX or NIT). Every finding is reported; only a BLOCKER or SHOULD-FIX holds the subagent (hasHoldFindings below).
const FINDING_LINE = /^(?:\d+[.)]\s*)?\[?(?:BLOCKER|SHOULD-FIX|NIT)\]?(?=[\s:—–-]|$)/
function hasFindings(text) {
  return String(text).split("\n").some((l) => FINDING_LINE.test(l.replace(/\*\*/g, "").trim().replace(/^(?:[#>]+\s*|[-•]\s+)/, "")))
}
// A finding that HOLDS the subagent (TRDD-U38HC114): BLOCKER or SHOULD-FIX. A NIT alone does not hold it: a hold costs the
// subagent one more turn and one more review, and a NIT-only report goes to the parent instead.
const HOLD_LINE = /^(?:\d+[.)]\s*)?\[?(?:BLOCKER|SHOULD-FIX)\]?(?=[\s:—–-]|$)/
function hasHoldFindings(text) {
  return String(text).split("\n").some((l) => HOLD_LINE.test(l.replace(/\*\*/g, "").trim().replace(/^(?:[#>]+\s*|[-•]\s+)/, "")))
}

function subagentTag(e) {
  return `subagent ${String(e.agent_type).replace(CONTROL, "")} ${e.agent_id}`.slice(0, 200)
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

// One row as the reviewer reads it, and how many of its parts were cut (boundedRows counts them for the prompt). `isFirst`:
// the first prompt, whose text keeps FIRST_PROMPT_MAX chars, head and tail, instead of ROW_PART_MAX, head only.
function rowView(r, isFirst = false) {
  let cuts = 0
  const part = (s, n, cut) => {
    const t = String(s ?? "")
    if (t.length > n) cuts++
    return cut(t, n)
  }
  const parts = [`[${r.role}]${r.text ? ` ${isFirst ? part(r.text, FIRST_PROMPT_MAX, clipEnds) : part(r.text, ROW_PART_MAX, clip)}` : ""}`]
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
  // The first prompt is the brief, where the tool rules the agent works under are often pasted: issue #33 binds the
  // reviewer to them, so it keeps up to FIRST_PROMPT_MAX chars, head and tail (rowView).
  const first = rowView(rows[0], true)
  const tail = []
  let size = first.text.length
  let cuts = first.cuts
  for (let i = rows.length - 1; i >= 1; i--) {
    const v = rowView(rows[i])
    if (size + v.text.length > ROWS_MAX) break
    tail.unshift(v.text)
    size += v.text.length
    cuts += v.cuts
  }
  const skipped = rows.length - 1 - tail.length
  // A newest row that does not fit beside the first prompt leaves the tail empty: the messages not shown are then the newest, the turn
  // under review among them, and the line must not call them "earlier".
  const gap = skipped === 0 ? null
    : tail.length > 0 ? `${skipped} earlier messages not shown`
    : `${skipped === 1 ? "the one message" : `the ${skipped} messages`} after the first prompt not shown, the newest included: the newest does not fit in this ${ROWS_MAX}-char copy`
  const left = [
    ...(gap ? [gap] : []),
    ...(cuts > 0 ? [`${cuts} long part${cuts === 1 ? "" : "s"} cut where marked "[... cut at" (a tool result and the first prompt keep their head and their last chars, any other message text or tool input its head only)`] : []),
  ]
  return {
    text: [first.text, ...(gap ? [`[... ${gap}]`] : []), ...tail].join("\n\n"),
    clipped: left.length > 0 ? left.join("; ") : null,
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
// block: a harness failure, a cap or a skip is not something the subagent can act on.
async function skipSubagent($, sink, tag, why) {
  note($, sink, "yellow", `[${tag}] NOT REVIEWED by the harness (the subagent was not blocked; the parent is told): ${why}`)
  $.ui.status(`review: ${tag} not reviewed — ${why}`)
  // Caught here: the guard branches of classic.SubagentStop call this outside any try, and a throw there must not fail
  // the hook (the subagent would be stopped by a hook error instead of passing untouched).
  try {
    await storeForModel($, `[agentlenspro-review-mod] The turn of your ${tag} was NOT reviewed by the harness (${why}). Check its handback yourself.`, false)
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
  if (st.seen !== null && turn.seen === st.seen) return null
  if (st.rounds >= MAX_ROUNDS) {
    // Guard (d), per-agent half: at most MAX_ROUNDS reviews of one agent's turn. Noted once per new state of the turn.
    st.seen = turn.seen
    if (!st.quiet) await skipSubagent($, sink, tag, `cap of ${MAX_ROUNDS} review rounds reached for this agent's turn`)
    return null
  }
  // Guard (d), slots: at most MAX_CONCURRENT_SUBAGENT_REVIEWS reviews in flight; the others wait in arrival order. A wait
  // past SLOT_WAIT_MS hands this turn to the parent instead (never a silent drop), and ends this turn's reviews.
  // A wait that cannot be set up (its timer refused) is handed to the parent the same way (TRDD-RGF48XSW): up to 0.7.13 that
  // throw escaped the hook, which the engine then skipped, so the agent went on unreviewed and the parent was not told.
  let slot
  try { slot = await acquireSlot($, SLOT_WAIT_MS) } catch (err) {
    // The same state as a wait that ran out: this turn's reviews end here, and the parent is told once, not at every stop.
    st.rounds = MAX_ROUNDS
    st.quiet = true
    await skipSubagent($, sink, tag, `its wait for a review slot could not be set up (${errText(err)}), so its review is queued to you: review its handback yourself`)
    return null
  }
  if (!slot) {
    st.rounds = MAX_ROUNDS
    st.quiet = true
    await skipSubagent($, sink, tag, `no review slot freed within ${SLOT_WAIT_MS / 60000} min (${MAX_CONCURRENT_SUBAGENT_REVIEWS} subagent reviews run at a time), so its review is queued to you: review its handback yourself`)
    return null
  }
  try { return await reviewSubagent($, ctx, turn, sink, st, tag) } finally { releaseSlot() }
}

// One subagent turn's review: scan its messages, measure (proposal only), review. Returns the block or deny text, or null.
// Every report also goes to the parent's next prompt.submit (storeForModel, never as a BLOCK record: a stored BLOCK is
// read by the next MAIN Stop as an interrupted main turn's). The usage table goes to the display only.
async function reviewSubagent($, ctx, turn, sink, st, tag) {
  const calls = []
  let reviewed = null
  const notReviewed = async (why) => { await skipSubagent($, sink, tag, why); return null }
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
    const subject = { label: tag, rows: bounded.text, clipped: bounded.clipped }
    const git = await gitContext($, ctx.cwd)
    const measured = proposal ? await runMeasure($, { cwd: ctx.cwd }, lastMessage, subject) : null
    if (measured) calls.push(...measured.calls)
    const res = await runReview($, { interrupted: false, lastMessage, scan, measure: measured ? measured.text : null, pending: null, debt: null, git, round: st.rounds, subject }, "review (subagent)")
    calls.push(...res.calls)
    if (!res.ok) return await notReviewed(`the review failed (${res.why})`)
    st.seen = turn.seen
    const findings = res.block || hasFindings(res.text)
    const hold = res.block || hasHoldFindings(res.text)
    // At a SubagentStop, an agent that ended with a SubagentHandback call has no final text (the event's message is ""),
    // and the engine DISCARDS a SubagentStop block after a turn that ended on a tool result: measured live 2026-11-14 on
    // 2.1.325, debug log "[end-turn] Stop hook block discarded (turn ended by tool result, no model re-invoke)", no "Stop
    // hook feedback" in the agent's transcript. Such a stop is not blocked; its findings go to the parent. The handback
    // gate (tool.call) reviews that agent BEFORE the call instead, where a refusal does reach it.
    const handedBack = !atHandback && ctx.eventMessage === null && lastMessage !== null
    const outcome = !findings ? "it passed with no findings"
      : !hold ? "its only findings are NITs, so it was not held: these findings are for its parent"
      : atHandback ? "its SubagentHandback was refused once with these findings; it can fix each one or state why it rejects it, then hand back again"
      : handedBack ? "it ended with SubagentHandback, which ends its run, so it was not blocked: these findings are for its parent"
      : res.block ? "the subagent was blocked once with these findings (verdict BLOCK)"
      : "the subagent was held once to answer these findings (verdict PASS)"
    const report = `${measured ? measured.text + "\n\n" : ""}[AGENTLENSPRO-REVIEW-REPORT] (run by the harness, ${tag}: ${outcome})\n${res.text}`
    sink.add(plainReport(report))
    logLines($, plainReport(report).join("\n"), { to: "debug" })
    await storeForModel($, report, false)
    if (!findings) { $.ui.status(`review: ${tag} PASS`); return null }
    if (!hold) { $.ui.status(`review: ${tag} PASS with NITs only; not held, they go to the parent`); return null }
    if (handedBack) { $.ui.status(`review: ${tag} has findings; it handed back, so they go to the parent`); return null }
    if (atHandback) {
      $.ui.status(`review: ${tag} handback refused once (round ${st.rounds}/${MAX_ROUNDS})`)
      return `[agentlenspro-review-mod] The review of your turn has findings${res.block ? ", BLOCKERS among them" : ""}; fix each or state in your report why you reject it, then call SubagentHandback again (that call is accepted). Do not spawn a review fork.\n\n${report}`
    }
    st.blocked = true
    $.ui.status(`review: ${tag} ${res.block ? "blocked" : "held"} once (round ${st.rounds}/${MAX_ROUNDS})`)
    return `[agentlenspro-review-mod] The review of your turn has findings${res.block ? ", BLOCKERS among them" : ""}; fix each or state why you reject it, then finish. Do not spawn a review fork: the harness reviews again when you stop.\n\n${report}`
  } catch (err) {
    return await notReviewed(errText(err))
  } finally {
    if (calls.length > 0) await logUsage($, calls, sink, reviewed)
  }
}

export const register = (on, options) => {
  // The FIRST statement (TRDD-RGF48XSW): false until the last one, so a register() that throws part way leaves no line.
  engineRegistered = false
  // The user's plugin option (plugin.json userConfig show_reviewed_turn, default true): off leaves the "turn under review" rows out of the box.
  showReviewedTurn = options?.show_reviewed_turn !== false
  // One record per model request, in-process: the transcript file lags (Stop fires before the final reply is written) and repeats a message's usage on every
  // content-block row, whereas turn.step fires once per request. A request is keyed by turnId:index, so a repeated event could only overwrite, never add.
  // The step result carries the four token counts and the model, but no 5m/1h split of the cache writes: those bill by the kind of agent (callCostUsd).
  on("turn.step", async function* ($, e, next) {
    const result = yield* next(e)
    if (reviewDepth === 0 && result && result.usage) recordStep(e.agentId || "main", result)
    return result
  })
  // Case a of TRDD-0IFG1B11 (0.7.13): a reload of this module restarts heldCount at 0 while the held boxes stay in $.state, so
  // a /clear, /resume or /branch before the next Stop dropped them with no row. session.start fires again after a reload of
  // the module (type documentation: "once per fresh load of one (never /clear)"; "a reload (changed modules only)"), so the
  // count is re-read from the atom there. At process start the atom is empty and nothing changes. A failed read leaves the
  // LIMITS case of dropHeld, said on the status line.
  on("session.start", async ($, e, next) => {
    try { heldCount = Math.max(heldCount, (await read($, heldAtom)).length) } catch (err) { $.ui.status(`review: held interrupted-turn reports not counted — ${errText(err)}`) }
    return next(e)
  })
  on("classic.SessionStart", async ($, e, next) => {
    stepUsage.clear()
    // A held interrupted-turn box is NOT dropped at every SessionStart any more (0.7.12, TRDD-ISEF8YO7): this event also fires
    // at startup and after a compaction (source "compact"), and a compaction does not leave the conversation and, by the mods
    // documentation, does not reset $.state.
    // Only the sources that leave the conversation (/clear, /resume, /branch) drop a held box, and one row says so (dropHeld).
    await dropHeld($, e && e.source)
    // The debt kept in memory (unstoredDebt) goes with the conversation it belongs to, as the stored one does: by the mods
    // documentation $.state is reset for /clear, /resume and /branch, and a module variable outlives them.
    if (LEAVING_COMMAND.has(e && e.source)) unstoredDebt = null
    try { await rememberSession($, e) } catch (err) { $.ui.status(`review: session not remembered — ${errText(err)}`) }
    return next(e)
  })

  on("classic.UserPromptSubmit", async ($, e, next) => {
    // The round cap is NOT reset here: UserPromptSubmit also fires for hand-backs (probe M5) and maybe for a
    // Stop-block continuation, which would reset the cap and loop. It resets at turn.complete only.
    // Main-thread prompts only: a subagent prompt must not overwrite the turn's prompt.
    if (e && !e.agent_id) turnPrompt = typeof e.prompt === "string" ? e.prompt : null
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
  // stores nothing. The usage table is never stored or injected: it stays on the user's screen only.
  // 0.7.14 (TRDD-RGF48XSW, increment 3b): EVERY prompt.submit adds context, LIVE_LINE when there is no report and no
  // debt line, appended after the context of the mods above it as before (the agentlenspro reader looks for the prefix on
  // any string of the attachment). Nothing at all is added until register() has registered every hook, the Stop and
  // SubagentStop reviews included (engineRegistered), nor when the store cannot be read: the gate then reviews that turn
  // too (a double review, the accepted failure). A report not delivered then stays in the store for a later prompt.
  on("prompt.submit", async ($, e, next) => {
    if (!engineRegistered) return next(e)
    try {
      let pending = null
      let debtLine = null
      await update($, pendingAtom, (prev) => {
        pending = prev && !prev.injected && prev.text ? prev : null
        // 0.7.13 (TRDD-ASXUW08U): a debt the model was not told of yet is told now, once, in one line (deferredLine). A
        // record from 0.7.12 has no debtTold and is told once too.
        debtLine = prev && prev.debt && !prev.debtTold ? deferredLine(prev.debtWhy, prev.debtProposal) : null
        if (!pending && !debtLine) return prev
        return { ...prev, ...(pending ? { injected: true } : {}), ...(debtLine ? { debtTold: true } : {}) }
      })
      const added = !pending && !debtLine ? [LIVE_LINE] : [...(debtLine ? [debtLine] : []), ...(pending ? [`${REVIEW_HEAD}\n\n${pending.text}`] : [])]
      return next({ ...e, context: [...((e && e.context) || []), ...added] })
    } catch (err) {
      $.ui.status(`review: review not injected — ${errText(err)}`)
      return next(e)
    }
  })

  on("turn.complete", async ($, e, next) => {
    // The Stop review's mark is captured before the reset: an interrupted turn whose work that review already covered
    // (a BLOCK continuation cut with nothing new) is not reviewed again, so the same work never yields two reports.
    const mark = reviewedMark
    if (e && !e.agentId) { roundsThisTurn = 0; selfReviewFor = null; selfReviewBlocks = 0; reviewedMark = { work: -1, proposal: -1, msg: null } }
    // The prompt is captured now: a new prompt may overwrite turnPrompt before the timer fires.
    // The aborted turn's usage is snapshotted now too (an interrupted turn fires no Stop), before the bucket is dropped. The aborted request may have
    // reported no usage, so it is then a lower bound. The usage of a finished turn or agent is dropped here; Stop and SubagentStop have already read it.
    const reviewedUsage = e && !e.agentId ? reviewedTurn("main", "main") : null
    stepUsage.delete(e && e.agentId ? e.agentId : "main")
    if (e && e.isAborted && !e.agentId && !isJanitorPrompt(turnPrompt)) { const prompt = turnPrompt; $.clock.after(1500, () => reviewInterrupted($, prompt, mark, reviewedUsage)) }
    // A subagent's turn is over: its per-agent state goes, unless a block of ours is still waiting for its continuation
    // (whether turn.complete fires between a SubagentStop block and the continuation is not measured, so this cannot reset
    // the round cap mid-loop either way).
    if (e && e.agentId) { const st = agentState.get(e.agentId); if (st && !st.blocked) agentState.delete(e.agentId) }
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
    // Owner: janitor-originated turns (heartbeat, chores) are NEVER reviewed or measured, whatever they wrote or
    // proposed; no clearPending there, so a debt or a pending BLOCK stays for the next non-janitor stop.
    const mine = isJanitorPrompt(turnPrompt) ? null : await reviewAtStop($, e, sink)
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
    return mine ? { ...r, block: [r.block, mine].filter(Boolean).join("\n\n") } : r
  })

  // THE SUBAGENT GATE (0.6.0, owner 2026-11-14: "subagents must have their fork adversarial review and measure report too
  // at the end of each turn, so they too must print the systemMessage"). Reviews the subagent's own turn with
  // $.model.complete over that agent's messages and blocks it ONCE per report that has findings. Runs before next(e) for
  // the reason classic.Stop does: the plugin's SubagentStop command hook (hooks/show.py) runs inside next(e) (measured on
  // 2.1.325, probe-060 A2) and prints this agent's display file in the subagent's own view.
  // RECURSION (owner: "you don't want the subagent stop adversarial review to be triggered on the very adversarial review
  // subagent turn stop. that would become an infinite recursion of reviews. be careful."): reviews are completions (no
  // SubagentStop of their own), and four guards keep a review's fork out: (a) out of scope, (b) reentrancy for agents
  // $.agent.list() does not name, (c) report-shaped or roled agent, (d) the per-agent round cap and the review slots (at
  // most two in flight; a third waits its turn). (a), (b) and (c) each alone stop a main review's fork; (d) alone bounds it.
  on("classic.SubagentStop", async ($, e, next) => {
    // Guard (a), before anything is read or written: no agent id; agent_type "" (EVERY $.model.fork, the main review's own
    // forks included, plus internal agents such as prompt suggestions and /btw; measured, probe-060 A1/A4); a janitor agent.
    if (subagentOutOfScope(e)) return next(e)
    // Guard (c), message half: a reviewer's own report is never reviewed. The prompt half runs once the messages are read.
    if (isReportText(e.last_assistant_message)) return next(e)
    const st = agentStateOf(e.agent_id)
    // A stop of this agent means the continuation a block asked for has run (or this is its first stop): that block is spent.
    st.blocked = false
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
      mine = await gateSubagentTurn($, { agentId: e.agent_id, cwd: e.cwd, sessionId: e.session_id, eventMessage: nonEmptyText(e.last_assistant_message), handback: null }, sink, st, tag)
    }
    // Written for every typed agent's stop, empty when the sink is, so a leftover is overwritten before show.py reads it.
    try { await writeDisplay($, e.cwd, e.session_id, sink.lines, e.agent_id) } catch (err) {
      if (sink.lines.length > 0) logLines($, [`[review-mod] display file not written (${errText(err)}); plain copy follows`, ...sink.lines.map((l) => l.replace(ANSI_SGR, ""))].join("\n"))
    }
    const r = await next(e)
    return mine ? { ...r, block: [r && r.block, mine].filter(Boolean).join("\n\n") } : r
  })

  // THE HANDBACK GATE (0.6.0 round 2). An agent that reports with SubagentHandback ends its run on a tool result, and the
  // engine discards a SubagentStop block after such a turn (measured live, run 1: "[end-turn] Stop hook block discarded
  // (turn ended by tool result, no model re-invoke)"). Its turn is reviewed HERE instead, before the handback runs: a
  // report with findings refuses the call ONCE ({ deny }: the agent reads it as the tool's error), so the agent can fix or
  // reject each finding and hand back again; the retried handback goes through unreviewed, and the SubagentStop that
  // follows reviews again only if the agent did something new (no new tool use, same message: nothing new). Measured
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
    // One refusal per agent turn: the retried handback goes through. Past the round cap it goes through too; the
    // SubagentStop that follows tells the parent.
    if (st.denied || st.rounds >= MAX_ROUNDS) return next(e)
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
    if (!denial) return next(e)
    st.denied = true
    return { deny: denial }
  })

  // The LAST statement (TRDD-RGF48XSW): every hook above is registered, so prompt.submit may now tell the gate a review runs.
  engineRegistered = true
}

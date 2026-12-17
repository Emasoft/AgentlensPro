// src/cli/reviewSupervisor.ts — `agentlenspro review-supervisor`: the METAHOOK over the review gate.
//
// The review gate (src/cli/reviewGate.ts) enforces the adversarial per-turn review. This watches
// whether that enforcement is ACTUALLY HAPPENING, and warns the user AND the agent when it is not.
//
// WHY IT EXISTS. On 2026-09-03 the gate's own circuit breaker tripped after two ignored demands and
// it stopped asking for the rest of the session. Everything after that point shipped unreviewed and
// NOTHING SAID SO — the failure was silent, and it was only found because the owner asked "what
// happened to the adversarial turn review?". A safety gate that can go quiet needs a supervisor that
// cannot: this runs on UserPromptSubmit, a different event from the gate's Stop, so a gate that
// never fires is exactly the condition this still detects.
//
// It runs on UserPromptSubmit AND Stop. The Stop registration is the load-bearing one: a warning the
// USER reads is worthless while the user is away, and on 2026-09-03 the agent finished turn after
// turn without ever being told. It NEVER BLOCKS — it injects the warning into the agent's context
// and shows it to the user. Blocking was tried and removed the same day: a blocking supervisor can
// deadlock a session on a condition no action of the agent's can clear, which is worse than the
// unreviewed turn it guards against. Enforcement is the gate's job; this one only has to be
// impossible to silence.
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { readCurrentTurn, readTranscriptTail, hookCwd, isNoReviewSentinel, toolUseWork, declaredRole, isCreditedFork, isFloorPrompt, deniedToolUseIds, isDeniedEdit, decideGate, scanTranscriptLines, hookAgentCannotSpawn } from './reviewGate'
import type { AssistantContentBlock } from './reviewGate'
import { textArms, recordWrite } from './reviewGateTriggers'
import { reviewModLive } from './reviewModLive'

export interface SupervisorScan {
  /** Consequential actions (edits, write-shaped commands, marked proposals) seen in this turn. */
  work: number
  /** Adversarial review forks spawned (a spawn whose prompt's FIRST line is `ROLE: REVIEW` —
   *  `declaredRole`, TRDD-BA0DCW98, and passing `isCreditedFork`), or a no-review sentinel emitted —
   *  either counts as this turn's review, so a legitimate "I cannot review" declaration does not nag forever. */
  forks: number
  /** Work items that appear AFTER the last review — the unreviewed backlog. */
  unreviewed: number
  /** gh#27: spawns whose prompt's first line starts `ROLE: REVIEW` that earned no credit (the marker not alone on that line, not a
   *  fork with no isolation parameter, or refused before it ran). Absent when 0. */
  uncredited?: number
}

/** Count work and reviews over the lines of the CURRENT turn (readCurrentTurn). Pure, so the thresholds are testable.
 *
 *  USES THE GATE'S OWN PREDICATES (`toolUseWork`/`textArms`/`declaredRole`/`isFloorPrompt`)
 *  instead of re-deriving them: this used to keep its own `EDITORS` set plus a bare
 *  `/\bgit\s+commit\b/` regex, so it was silent on `sed -i`, `git push`, every other write-shaped
 *  Bash command the gate already recognizes, and on a marked proposal — the exact drift a
 *  supervisor whose job is to catch the gate going quiet must not itself have. The same FLOORS the
 *  gate honours (a janitor heartbeat turn, a user interrupt) clear the backlog here too, so the
 *  supervisor never nags for work the gate itself no longer demands (owner order 2026-09-15).
 *  Advisory, so it keeps the simpler "review seen since the last work" model rather than the
 *  gate's per-role positional decision — an under-warning here costs a missed nag, not a skipped
 *  enforcement. `cwd` is the hook's, never `process.cwd()`: `toolUseWork`'s Bash branch resolves
 *  relative write targets against it. */
export function scanSupervision(lines: string[], cwd: string): SupervisorScan {
  let work = 0
  let uncredited = 0
  let forks = 0
  let unreviewed = 0
  const denied = deniedToolUseIds(lines)
  for (const line of lines) {
    let e: { type?: string; isSidechain?: boolean; message?: { content?: unknown } }
    try { e = JSON.parse(line) as typeof e } catch { continue }
    if (e?.isSidechain === true) continue
    const content = e?.message?.content
    if (e?.type === 'user') {
      // RESET ALL THREE COUNTERS AT THE FLOOR, not just `unreviewed`: with only `unreviewed` reset,
      // `judge()`'s warn branch (`work > 0 && forks === 0`) still nagged on every later Stop after an
      // interrupted turn, carrying `work`/`forks` counts from before the floor forward forever — the
      // exact token-waste nag the owner ordered removed (2026-09-15). The window restarts at the floor.
      if (isFloorPrompt(content)) { work = 0; forks = 0; unreviewed = 0; uncredited = 0 }
      continue
    }
    if (e?.type !== 'assistant') continue
    if (!Array.isArray(content)) continue
    for (const b of content as AssistantContentBlock[]) {
      if (b?.type === 'text') {
        const text = String(b.text ?? '')
        // A no-review sentinel is a legitimate exit, not a proposal — treat it like a review
        // landing (clears the backlog) so the supervisor does not nag an agent that correctly
        // declared it could not spawn a reviewer.
        if (isNoReviewSentinel(text)) { forks++; unreviewed = 0; continue }
        if (textArms(text)) { work++; unreviewed++ }
        continue
      }
      if (b?.type !== 'tool_use') continue
      if (b.name === 'Agent') {
        // REVIEW CREDIT uses the gate's own predicate (isCreditedFork): a fork with no isolation parameter.
        // WHY the same test: a spawn the gate refuses to credit must not clear this backlog, or the
        // supervisor would report a change reviewed while the gate still demands a review. A worker
        // brief that merely describes the protocol must not clear it either.
        // gh#39: a REVIEW spawn refused before it ran (a PreToolUse deny) spawned no reviewer, so it credits nothing, as in the gate
        // (scanTranscriptLines). gh#27: a spawn that looks like a review but is not credited (the marker not alone on the first
        // line, not a plain fork, or refused) is counted, so the warning can say why instead of a bare "0 review fork(s)".
        const prompt = String(b.input?.prompt ?? '')
        // A credited review after an uncredited one answers the question the note would answer, so the count restarts there.
        if (declaredRole(prompt) === 'review' && isCreditedFork(b.input ?? {}) && !isDeniedEdit(b, denied)) { forks++; unreviewed = 0; uncredited = 0 }
        else if ((prompt.split('\n').find((l) => l.trim() !== '') ?? '').trim().startsWith('ROLE: REVIEW')) uncredited++
        continue
      }
      // A record write (card append or card commit) after a review, with nothing landed since, is not work.
      // Deliberately cruder than the gate's own rule (no one-per-review cap, no id match): it errs toward under-warning, which this advisory hook accepts. Do not copy the full rule here; two copies drift.
      if (b.name === 'Bash' && forks > 0 && unreviewed === 0 && recordWrite(String(b.input?.command ?? ''), cwd) !== null) continue
      if (isDeniedEdit(b, denied)) continue // delegate-gate deny never ran (TRDD-PNB9FNJ0)
      if (toolUseWork(b, cwd) !== null) { work++; unreviewed++ }
    }
  }
  // Present only when non-zero, so the scan of a turn with no such spawn keeps its three-field shape.
  return { work, forks, unreviewed, ...(uncredited > 0 ? { uncredited } : {}) }
}

/** Is the gate still wired into the settings cascade? A hook can be removed by an edit, an upgrade,
 *  or a bad merge, and nothing else would notice. */
export function gateIsRegistered(settingsPaths: string[], readFile: (p: string) => string): boolean {
  for (const p of settingsPaths) {
    let raw: string
    try { raw = readFile(p) } catch { continue }
    let parsed: { hooks?: Record<string, Array<{ hooks?: Array<{ command?: unknown }> }>> }
    try { parsed = JSON.parse(raw) as typeof parsed } catch { continue }
    for (const ev of ['Stop', 'SubagentStop']) {
      for (const m of parsed?.hooks?.[ev] ?? []) {
        for (const h of m?.hooks ?? []) {
          if (/\bagentlenspro\s+review-gate\b/.test(String(h?.command ?? ''))) return true
        }
      }
    }
  }
  return false
}

/** How many unreviewed changes before the supervisor shouts. One is normal mid-turn; a pile is not. */
export const UNREVIEWED_ALARM = 3

export interface Verdict {
  level: 'ok' | 'warn' | 'alarm'
  message: string
}

/** gh#27: why a review-looking spawn earned nothing, appended to a warning that counts 0 reviews; '' when there is none. */
function uncreditedNote(scan: SupervisorScan): string {
  const n = scan.uncredited ?? 0
  return n === 0 ? '' : ` ${n} REVIEW spawn(s) in this turn were not credited: a review counts only as a fork with NO isolation parameter `
    + 'whose prompt has "ROLE: REVIEW" alone on its first line (nothing after it on that line), and a spawn refused before it ran counts for nothing.'
}
/**
 * The judgement. Deliberately loud in the two cases that were previously silent: the gate missing
 * from the settings, and work accumulating with no review behind it.
 */
export function judge(scan: SupervisorScan, registered: boolean, transcriptReadable: boolean): Verdict {
  if (!registered) {
    return {
      level: 'alarm',
      message: 'THE REVIEW GATE IS NOT REGISTERED. No Stop/SubagentStop hook runs `agentlenspro review-gate`, '
        + 'so no turn is being reviewed. Run `agentlenspro --install-hooks` NOW — spawning a review fork will NOT '
        + 'fix this, because the condition is in the settings file, not the transcript.',
    }
  }
  if (!transcriptReadable) {
    // Say so rather than report a reassuring zero — an unreadable transcript is exactly how a
    // supervisor lies by omission.
    return { level: 'warn', message: 'Review supervisor could not read the transcript, so it cannot confirm any review ran. Treat the review as UNVERIFIED.' }
  }
  if (scan.unreviewed >= UNREVIEWED_ALARM) {
    return {
      level: 'alarm',
      // 'in this turn', never 'this session': the scan reads only the current turn (readCurrentTurn), so an
      // earlier turn's changes and reviews are not in view, and a session-wide claim would be false.
      message: `${scan.unreviewed} change(s) have landed with no adversarial review after them `
        + `(in this turn: ${scan.forks} review fork(s), ${scan.work} consequential action(s)). `
        + 'Spawn the review fork now — the per-turn review is the check that catches what tests and types cannot.' + uncreditedNote(scan),
    }
  }
  if (scan.work > 0 && scan.forks === 0) {
    return {
      level: 'warn',
      message: `${scan.work} change(s) in this turn with NO adversarial review fork after them. `
        + 'The gate should have demanded one — if it has not, it is not working.' + uncreditedNote(scan),
    }
  }
  return { level: 'ok', message: `review supervisor: ${scan.forks} review(s) for ${scan.work} change(s) in this turn, ${scan.unreviewed} unreviewed.` }
}

interface SupervisorInput {
  transcript_path?: unknown
  session_id?: unknown
  /** The agent type, when the hook fires inside a subagent: the gate's cannot-spawn test reads it. */
  agent_type?: unknown
  hook_event_name?: unknown
  hookEventName?: unknown
  /** The session's working directory — read via `hookCwd` (reviewGate.ts), never `process.cwd()`,
   *  so relative write targets in `scanSupervision` resolve against the SESSION's cwd. */
  cwd?: unknown
  /** The prompt id of the turn the hook fires in; reviewModLiveInTurn requires it before standing down. */
  prompt_id?: unknown
}

function settingsCascade(cwd: string): string[] {
  return [
    path.join(os.homedir(), '.claude', 'settings.json'),
    path.join(cwd, '.claude', 'settings.json'),
    path.join(cwd, '.claude', 'settings.local.json'),
  ]
}

/**
 * The events whose schema accepts `additionalContext` — the MODEL-facing channel. Verified against
 * the harness binary's own hook schemas: Stop, SubagentStop and UserPromptSubmit each pin
 * `hookEventName` to their own literal, so echoing an unexpected value makes the whole
 * `hookSpecificOutput` fail its schema and the injection is dropped SILENTLY.
 *
 * Registering the supervisor on a fourth event would therefore make it look installed and deliver
 * nothing — the exact silent failure this component exists to catch. Falling back keeps the warning
 * flowing on a channel that is known to work, instead of guessing with the caller's value.
 */
const CONTEXT_EVENTS = new Set(['Stop', 'SubagentStop', 'UserPromptSubmit'])
export function contextEvent(event: string): string {
  return CONTEXT_EVENTS.has(event) ? event : 'UserPromptSubmit'
}

async function readStdin(stream: NodeJS.ReadStream): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)))
  return Buffer.concat(chunks)
}

/** Did the review mod run in the turn this supervisor judges? Then it stays silent (gh#34: it said "Spawn the review fork now" while the mod said not to).
 *  SIGNAL: a hook_additional_context attachment of hook prompt.submit whose first string starts "[agentlenspro-review-mod]". Claude Code itself writes that entry
 *  into the transcript for every prompt the mod handled, so a quotation of the tag in a prompt, a tool result or assistant text (other entry types) cannot produce
 *  it; reviewModLive judges by entry structure and lets the mod's own veto row (a Stop it blocked for lack of a review) keep the supervisor talking.
 *  PRESENCE-BASED BY DESIGN (commit 8625a039): the entry says the mod is loaded, not that this turn was reviewed. The mod delivers the review of a turn, or a note
 *  that it did not review it, at the NEXT prompt.submit, after this hook has run, so no per-turn result exists to credit here; that next report covers a turn the
 *  mod missed.
 *  WHY the window is the lines of THIS scan and not reviewModLive(stdin): reviewModLive anchors on the stdin prompt_id and, on UserPromptSubmit, judges "the latest
 *  entry whose promptId differs". A UserPromptSubmit fired MID-turn (a task notification absorbed into the running turn) carries the running turn's own promptId, so
 *  that rule judged the turn BEFORE it while scanSupervision judged the running one: replayed on a real transcript cut at such a prompt, the same file stayed silent
 *  with a fresh prompt_id and raised "12 change(s)... Spawn the review fork now" with the running turn's. A mid-turn user entry with its OWN promptId makes that
 *  window a stub with no attachment. Anchoring on the first promptId of the lines the scan already judged removes the disagreement by construction.
 *  WHAT IT MISSES: (1) a session whose mod loaded after it started has no attachment, so the supervisor warns as before (a double review is the accepted failure);
 *  (2) a later entry with a foreign promptId ends reviewModLive's window, so a veto row after it is not seen (silent where the mod blocked; the gate runs its own
 *  check, the supervisor is advisory); (3) that a mid-turn UserPromptSubmit carries the running turn's id is inferred from a replay, not measured; the stdin check below therefore only asks it for a non-empty prompt_id. */
export function reviewModLiveInTurn(lines: string[], stdin?: { event: string; promptId: unknown; transcript?: string }): boolean {
  let promptId = ''
  let compacted = false
  for (const line of lines) {
    let e: { promptId?: unknown; isSidechain?: unknown; isCompactSummary?: unknown } | null
    try { e = JSON.parse(line) as typeof e } catch { continue }
    if (e?.isSidechain === true) continue
    if (typeof e?.promptId === 'string' && e.promptId !== '') { promptId = e.promptId; compacted = e.isCompactSummary === true; break }
  }
  if (promptId === '') return false
  // WHY the stdin check (anything unclear keeps the supervisor running; a double review is the accepted failure, a missing one is not): a hook with no
  // prompt_id cannot say which turn it fires in, and a Stop or SubagentStop whose prompt_id is not the judged turn's is about some other turn, so neither
  // stands down. UserPromptSubmit only needs a prompt_id: fired mid-turn it carries the running turn's id, fired on a new prompt it carries the new id,
  // and in both cases the scan judges the lines it read (see the WHY above).
  if (stdin !== undefined) {
    if (typeof stdin.promptId !== 'string' || stdin.promptId === '') return false
    if (stdin.event !== 'UserPromptSubmit' && stdin.promptId !== promptId) return false
  }
  // WHY the gate's tail reader after a compaction (gh#52, gh#48): the summary entry carries a turnPosition, so the judged lines start at it, while the mod
  // attachment was written before it under the same promptId. All 28 warnings replayed from one session after 2026-12-09 had this shape, and reviewModLive over
  // the tail found the attachment for each. An attachment further back than the tail is not seen, so the supervisor warns.
  const transcript = compacted ? stdin?.transcript : undefined
  // 'Stop' makes reviewModLive judge exactly this promptId; when the reader returns the lines already read, transcript_path only has to be non-empty.
  return reviewModLive({ hook_event_name: 'Stop', prompt_id: promptId, transcript_path: transcript ?? 'judged-turn-lines' }, transcript === undefined ? () => lines : readTranscriptTail)
}

/**
 * Entry point. Registered on BOTH `UserPromptSubmit` and `Stop`, and it NEVER blocks on either.
 *
 * Both channels are emitted every time the verdict is not `ok`:
 *   - `systemMessage` — the USER sees it.
 *   - `hookSpecificOutput.additionalContext` — the MODEL sees it. Verified against the harness's own
 *     hook schemas: Stop, SubagentStop and UserPromptSubmit each accept `additionalContext` from a
 *     NON-blocking hook, so injecting reaches the agent without holding the turn.
 *
 * Blocking was tried and removed the same day. It could deadlock a session on a condition no action
 * of the agent's could clear, which is worse than the unreviewed turn it guards. Enforcement is the
 * gate's job; this one only has to be impossible to silence. */
export async function runReviewSupervisor(): Promise<number> {
  let input: SupervisorInput = {}
  try { input = JSON.parse((await readStdin(process.stdin)).toString('utf8')) as SupervisorInput } catch { /* keep defaults */ }
  const transcript = typeof input?.transcript_path === 'string' ? input.transcript_path : ''
  const event = String(input?.hook_event_name ?? input?.hookEventName ?? '')
  const transcriptExists = transcript !== '' && fs.existsSync(transcript)
  // The last COMPLETED turn, the same window the gate judges (owner ruling 2026-10-14). UserPromptSubmit can run
  // after the new prompt is already written, so an unanswered newest turn is skipped in favour of the turn before it.
  // WHY a missing transcript on UserPromptSubmit means no completed turn, not unreadable (TRDD-FWJXL72Z): a
  // session's first prompt can run this hook BEFORE Claude Code creates the transcript file (measured on 24 first
  // prompts: the file was born 0.5-6.4 s after the warning fired), so there is no completed turn to judge yet, and
  // treating it as unreadable raised a false warning. Stop keeps the warning: by then the turn should have been
  // written, so a missing file there is a real fault (expected, not measured). An empty transcript_path stays
  // unreadable on every event. No early return on a missing transcript: judge() must still run, so the gate-not-registered alarm fires on
  // a first prompt too.
  let lines: string[] | null = null
  if (transcriptExists) lines = readCurrentTurn(transcript, { skipUnstartedTurn: true, warnNoTurnStart: true })
  else if (transcript !== '' && event === 'UserPromptSubmit') lines = []
  // gh#34: stand down when the review mod ran in the turn THIS scan judges. Decided on the SAME `lines` the scan below reads (see reviewModLiveInTurn), never on a
  // window of reviewModLive's own: the two windows differed on a UserPromptSubmit fired mid-turn.
  if (lines !== null && reviewModLiveInTurn(lines, { event, promptId: input?.prompt_id, transcript })) return 0
  const scan = lines ? scanSupervision(lines, hookCwd(input)) : { work: 0, forks: 0, unreviewed: 0 }
  const registered = gateIsRegistered(settingsCascade(process.cwd()), p => fs.readFileSync(p, 'utf8'))
  const verdict = judge(scan, registered, lines !== null)
  if (verdict.level === 'ok') return 0
  // Silent ONLY where the gate will speak (its own Stop block repeats this warning). The gate lets a cannot-spawn
  // agent stop silently, so that case stays warned; a throw here answers false, so it never silences.
  const gateSpeaks = (ls: string[]): boolean => {
    try {
      return decideGate(scanTranscriptLines(ls, hookCwd(input))) !== null && !hookAgentCannotSpawn(input)
    } catch {
      return false
    }
  }
  if (verdict.level === 'warn' && event === 'Stop' && lines !== null && gateSpeaks(lines)) return 0
  const tag = verdict.level === 'alarm' ? '🚨 REVIEW SUPERVISOR' : '⚠ Review supervisor'

  // NEVER BLOCKS (owner, 2026-09-03: "the supervisor does not need to be blocking. it just need to
  // inject the warning in the context for the agent to read"). Injecting is enough and it removes an
  // entire failure class: a blocking supervisor could deadlock a session on a condition no action of
  // the agent's could clear, which is a worse outcome than the unreviewed turn it was guarding
  // against. Enforcement stays the gate's job; this one only has to be impossible to silence.
  process.stdout.write(JSON.stringify({
    systemMessage: `${tag}: ${verdict.message}`,
    hookSpecificOutput: { hookEventName: contextEvent(event), additionalContext: `[review-supervisor] ${verdict.message}` },
  }))
  return 0
}

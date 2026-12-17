// The test rig of agentlenspro-review-mod, shared by the test files (tests/*.test.ts). Moved here from
// tests/held-interrupted.test.ts in 0.7.13, when tests/deferred-review.test.ts needed the same stubs.
//
// Nothing real runs: no model, no process (the agentlenspro CLI and git are stubbed), and no file is written. An
// unstubbed mods API call skips the calling hook WITHOUT failing the test, so every `$.` call the mod can make on the
// tested paths has a stub in rig(), and each stub records its name in `called`, which the tests compare with ON_PATH.
// `$.state` (atom, read, update) is answered by the kit itself. The kit does not empty `$.state` when a test fires
// classic.SessionStart, whatever its source; a real /clear, /resume or /branch does.
import { expect, mock } from 'claude-code/testing'
import type { Engine, MockClock, TestOptions } from 'claude-code/testing'
import type { On, SessionMessage } from 'claude-code'

export const CWD = '/nonexistent/agentlenspro-review-mod-test'
export const SESSION = 'test-session-1'
export const ENVELOPE = { session_id: SESSION, transcript_path: `${CWD}/transcript.jsonl`, cwd: CWD }
const DISPLAY_NAME = `/.claude/tmp/agentlenspro-review-mod/${SESSION}.txt`
const HELD = { plugin: 'agentlenspro-review-mod', key: 'heldInterrupted' } as const
// The heading of a held box in the Stop display. The time is the real clock's, not the mock clock's.
export const HEADING = /^interrupted turn \d{2}:\d{2}$/m
// The line register.js writes after the held boxes of a Stop display (HELD_END there and in hooks/show.py).
export const HELD_END = '\u001e'
// On claude-opus-5 (5 / 0.5 / 25 USD per MTok for input / cache read / output) this usage costs exactly $0.0040.
const USAGE = { input_tokens: 100, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }
const NO_USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
export const USAGE_TEXT = 'cost $0.0040 · in 100 · out 100 · cache r 2,000 / w 0'
// TRDD-IB3SE3R5 item M (0.8.0): every reviewed main turn, an interrupted one included, is measured too, so the row of a
// review that got its report sums two calls of USAGE: the measure plan (answered "[]", so no second measure call) and the review.
export const USAGE_TEXT_MEASURED = 'cost $0.0080 · in 200 · out 200 · cache r 4,000 / w 0'
export const PASS_REPORT = 'VERDICT: PASS\nNOT-DO: none\nWRONG-IF: none\nWEAKEST LINK: none — SETTLE WITH: none'
export const BLOCK_REPORT = `VERDICT: BLOCK\n1. [BLOCKER] the edit was not checked — no run shown — run it\n${PASS_REPORT.split('\n').slice(1).join('\n')}`
// The stubbed calls a review that ends with a report makes between the aborted turn and the end of the next Stop.
export const ON_PATH = ['process.run agentlenspro review-gate', 'process.run git', 'model.fork', 'session.model', 'fs.exists', 'fs.write']
// What a review of an interrupted turn that gets no report adds: the fallback completion. Since 0.8.0 (TRDD-IB3SE3R5) the
// mod no longer counts deferrals in $.store, so store.get and store.set are off this path.
export const NOT_REVIEWED_PATH = [...ON_PATH, 'session.messages', 'model.complete']

export type Rig = {
  clock: MockClock
  // Every stubbed mods API call the mod made, by name, in order.
  called: string[]
  // The $.ui.log rows the user sees (to: transcript), in order.
  rows: string[]
  // Every text written to the Stop display file, in order: one per main-thread Stop.
  displays: string[]
  forkPrompts: string[]
  // What a review fork answers; null = the fork and the fallback completion both answer with no text (a review that makes
  // its model calls and gets no report). A test may change it between events.
  reviewText: string | null
  // What a measure fork (its prompt says "ROLE: MEASURE") answers. "[]" plans no assumption, so the measure ends there.
  measureText: string
  // Set by a test to make the reads or the writes of the held-box state value fail.
  refuse: { get: boolean; set: boolean }
  // Set by a test to answer the reads of the held-box state value with its initial value, as after the reset of $.state
  // that the mods documentation gives for /clear, /resume and /branch (the kit itself does not reset it).
  isReset: boolean
  // Set by a test to answer the reads of the held-box state value with these boxes, as a fresh module (after a reload) finds
  // them in $.state. Below isReset and refuse.
  heldSeed: { at: string; lines: string[] }[] | null
  // Set by a test to make the scan of a Stop find work, so that the Stop measures and reviews its own turn (a measure fork,
  // then the review fork; TRDD-IB3SE3R5 item M measures every reviewed main turn).
  stopHasWork: boolean
  // Set by a test to make the scan of a Stop find a proposal (index 6), so that the Stop measures the proposal (not only
  // the claims of the turn) before it reviews.
  stopProposal: boolean
  // Unset origins simulate the older CLI; strings can also exercise malformed metadata.
  stopOrigin?: string
  interruptOrigin?: string
  scanArgv: string[][]
  // Milliseconds on the mock clock before the next forks answer, one entry per fork, first in first out; none = at once.
  forkDelays: number[]
  // Every value the mod wrote under the held-box state key, in order. The element type is spelled out here, so the
  // type-check fails if types/index.d.ts declares another shape for that key.
  heldWrites: { at: string; lines: string[] }[][]
  // The context entries each prompt.submit carried when it reached the bottom of the hook chain (what the model reads).
  contexts: string[][]
  // What every $.model.complete answers (TRDD-14468RRX): its text and usage.output_tokens; null = no text (empty-reply).
  completeAnswer: { text: string; outputTokens: number } | null
  // The maxTokens each $.model.complete call passed, in order.
  completeMaxTokens: (number | undefined)[]
  // The system prompt ('' when none) and the prompt of each $.model.complete call, in order (issues #21, #32).
  completePrompts: { system: string; prompt: string }[]
  // The rows $.session.messages({ agentId }) answers for a subagent (any agent id).
  agentRows: SessionMessage[]
  // The rows $.session.messages() answers for the main conversation (issue #21: the interrupted-turn fallback reads them).
  mainRows: SessionMessage[]
  // Every file write the mod made, path and text, in order: the display file of a subagent is among them (TRDD-14468RRX).
  writes: { path: string; text: string }[]
  // TRDD-IB3SE3R5 (0.8.0). Set by a test: the scan of a Stop reports decision true (the field is left out otherwise, as an
  // agentlenspro without it gives no such field).
  stopDecision: boolean
  // Set by a test: the scan of a Stop reports this actions array (R2); null = the field is left out (an older agentlenspro).
  stopActions: { tool: string; argv: string[] | null; target: string | null; class: string }[] | null
  // Set by a test: the next scans of a Stop exit 1 (a scanner that failed), one per count, so a retry can be seen.
  scanFailures: number
  // Set by a test: the next scans of an interrupted turn exit 1, one per count (issue #35).
  interruptScanFailures: number
  // What the next review forks answer, first in first out, ahead of reviewText: a text, null (no text: empty-reply), or
  // 'api-error' (no text, reason api-error, which fork() retries once itself). Measure forks never take from it.
  reviewAnswers: (string | null | 'api-error')[]
  // Files the mod may stat and read, by absolute path (the design_dev drafts of TRDD-IB3SE3R5): $.fs.stat answers a regular
  // file inside CWD for these and for CWD itself a folder; any other path leads nowhere. $.fs.read answers their text.
  files: Record<string, string>
  // Files served by absolute path regardless of CWD (the pricing-overrides read), with their text.
  extraFiles: Record<string, string>
  // Set by a test: the model $.session.model answers (a gateway id, for the pricing-overrides read); unset = claude-opus-5.
  sessionModel: string | null
  // Set by a test (TRDD-IB3SE3R5 item D): the cwd is a git work tree with a commit, whose `git status --short` is this text
  // and whose ls-files --others lists its ?? paths; the other git reads answer nothing; null = not a git work tree (every
  // git call exits 1).
  gitStatus: string | null
  // Set by a test (issue #45): the text git diff (not --stat) answers; unset = no diff.
  gitDiff?: string
  // Set by a test (TRDD-IB3SE3R5 item M): the next measure forks throw, one per count, as a fork another mod refuses does.
  measureFailures: number
}

// TRDD-IB3SE3R5 R3: DECISION_PHRASE_CHECK in hooks/register.js ships false until card item R4 is measured; the plugin option
// decision_phrase_check turns the check on. A test of R3 passes these test options (the kit hands them to register() as the
// stored userConfig values). Of the two other channels tried, neither a global nor an exported setter set in a test file reached the copy of the mod the kit
// runs (measured with a throwaway mod: both read false).
export const PHRASE_CHECK_ON: TestOptions = { options: { decision_phrase_check: true } }
export function rig(on: On, reviewText: string | null): Rig {
  const seen: Rig = { clock: mock.clock(on), called: [], rows: [], displays: [], forkPrompts: [], reviewText, measureText: '[]', refuse: { get: false, set: false }, isReset: false, heldSeed: null, stopHasWork: false, stopProposal: false, scanArgv: [], forkDelays: [], heldWrites: [], contexts: [], completeAnswer: null, completeMaxTokens: [], completePrompts: [], agentRows: [], mainRows: [], writes: [], stopDecision: false, stopActions: null, scanFailures: 0, interruptScanFailures: 0, reviewAnswers: [], files: {}, extraFiles: {}, sessionModel: null, gitStatus: null, measureFailures: 0 }
  // Events the mod passes on with next(e).
  on('turn.complete', () => ({ text: '' }))
  // turn.step reaches the bottom here (TRDD-IB3SE3R5): a response that asks for one Bash call, so a main-loop tool call can be
  // fired between two Stops (toolStep below), which resets the continuation count of the mod.
  on('turn.step', async function* ($, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [{ name: 'Bash', input: { command: 'true' } }], stopReason: 'tool_use' as const, usage: null }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.SessionStart', () => ({}))
  on('classic.Stop', () => ({}))
  on('classic.SubagentStop', () => ({}))
  on('session.start', () => ({ cwd: CWD }))
  on('prompt.submit', ($, e) => {
    seen.contexts.push([...(e.context ?? [])])
    return { text: e.text, context: e.context }
  })
  on('process.run', ($, e) => {
    const ran = (exitCode: number, stdout: string) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
    if (e.argv[0] === 'agentlenspro' && e.argv[1] === 'review-gate') {
      seen.called.push('process.run agentlenspro review-gate')
      seen.scanArgv.push([...e.argv])
      // The scan of the interrupted turn passes --ignore-interrupt-floor and finds work; the scan of a Stop finds none,
      // unless the test set stopHasWork, and a proposal only when it set stopProposal.
      const isInterruptedScan = e.argv.includes('--ignore-interrupt-floor')
      // A Stop scan the test made fail (scanFailures): exit 1, as a scanner that broke.
      if (!isInterruptedScan && seen.scanFailures > 0) {
        seen.scanFailures--
        return { value: { exitCode: 1, stdout: '', stderr: 'scanner broke (test)', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      // The same for the scan of an interrupted turn (interruptScanFailures; issue #35).
      if (isInterruptedScan && seen.interruptScanFailures > 0) {
        seen.interruptScanFailures--
        return { value: { exitCode: 1, stdout: '', stderr: 'scanner broke (test)', isStdoutTruncated: false, isStderrTruncated: false } }
      }
      const proposal = !isInterruptedScan && seen.stopProposal
      const origin = isInterruptedScan ? seen.interruptOrigin : seen.stopOrigin
      return ran(0, JSON.stringify({
        scan: { readable: true, ...(origin !== undefined ? { origin } : {}) },
        work: isInterruptedScan ? { index: 3, cause: 'edit', detail: 'Edit src/a.ts' } : seen.stopHasWork ? { index: 7, cause: 'edit', detail: 'Edit src/b.ts' } : null,
        proposal,
        proposalIndex: proposal ? 6 : -1,
        // decision and actions (TRDD-IB3SE3R5) only when a test sets them: left out, the verdict is that of an older CLI.
        ...(!isInterruptedScan && seen.stopDecision ? { decision: true } : {}),
        ...(!isInterruptedScan && seen.stopActions !== null ? { actions: seen.stopActions } : {}),
        reasons: [],
        options: { ignoreInterruptFloor: isInterruptedScan },
      }))
    }
    if (e.argv[0] === 'git') {
      seen.called.push('process.run git')
      if (seen.gitStatus === null) return ran(1, '')
      // argv is git -C <cwd> <verb> ...: rev-parse answers for a work tree with a HEAD, status with the test's text, and
      // ls-files --others with the untracked paths of that text (its ?? lines), as git does; git diff (not --stat) answers
      // gitDiff when a test sets it; every other read is empty, so a tracked path in the status has a status line and no content.
      const verb = e.argv[3]
      const untracked = seen.gitStatus.split('\n').filter((l) => l.startsWith('?? ')).map((l) => l.slice(3)).join('\n')
      return ran(0, verb === 'status' ? seen.gitStatus : verb === 'rev-parse' ? 'true\n' : verb === 'ls-files' ? untracked : verb === 'diff' && !e.argv.includes('--stat') ? seen.gitDiff ?? '' : '')
    }
    // Any other program is off the path; the name it leaves in `called` fails the ON_PATH check.
    seen.called.push(`process.run ${e.argv.join(' ')}`)
    return ran(127, '')
  })
  on('model.fork', async ($, e) => {
    seen.called.push('model.fork')
    seen.forkPrompts.push(String(e.prompt))
    // A test makes a fork answer late by queueing its delay: the answer comes when the mock clock has moved that far.
    const delay = seen.forkDelays.shift() ?? 0
    if (delay > 0) await seen.clock.sleep(delay)
    // A review fork takes its answer from reviewAnswers first (TRDD-IB3SE3R5: a failed review, then a retry), else reviewText.
    const isMeasure = String(e.prompt).includes('ROLE: MEASURE')
    if (isMeasure && seen.measureFailures > 0) {
      seen.measureFailures--
      throw new Error('measure fork refused (test)')
    }
    const queued = !isMeasure && seen.reviewAnswers.length > 0 ? seen.reviewAnswers.shift() : undefined
    if (queued === 'api-error') return { value: { isAnswered: false as const, reason: 'api-error' as const, status: 529, error: 'overloaded' as const, usage: NO_USAGE } }
    const text = isMeasure ? seen.measureText : queued !== undefined ? queued : seen.reviewText
    return text === null
      ? { value: { isAnswered: false as const, reason: 'empty-reply' as const, usage: NO_USAGE } }
      : { value: { isAnswered: true as const, text, usage: USAGE } }
  })
  on('model.complete', ($, e) => {
    seen.called.push('model.complete')
    seen.completeMaxTokens.push(e.maxTokens)
    seen.completePrompts.push({ system: e.system === undefined ? '' : String(e.system), prompt: String(e.prompt) })
    // completeAnswer null: the completion answers with no text (empty-reply), as every completion did before 14468RRX.
    const answer = seen.completeAnswer
    return answer === null
      ? { value: { isAnswered: false as const, reason: 'empty-reply' as const, usage: NO_USAGE } }
      : { value: { isAnswered: true as const, text: answer.text, usage: { ...USAGE, output_tokens: answer.outputTokens } } }
  })
  on('session.messages', ($, e) => {
    seen.called.push('session.messages')
    // A subagent's own rows when the call names an agent; the main conversation reads as mainRows (empty by default).
    return { value: e.agentId ? seen.agentRows : seen.mainRows }
  })
  on('session.model', () => {
    seen.called.push('session.model')
    return { value: seen.sessionModel ?? 'claude-opus-5' }
  })
  on('session.id', () => {
    seen.called.push('session.id')
    return { value: SESSION }
  })
  on('session.cwd', () => {
    seen.called.push('session.cwd')
    return { value: CWD }
  })
  on('ui.log', ($, e) => {
    if (e.to !== 'debug') seen.rows.push(e.text)
    return { value: undefined }
  })
  on('ui.status', () => ({ value: undefined }))
  on('fs.exists', () => {
    seen.called.push('fs.exists')
    return { value: true }
  })
  on('fs.write', ($, e) => {
    seen.called.push('fs.write')
    seen.writes.push({ path: e.path, text: e.text })
    if (e.path.endsWith(DISPLAY_NAME)) seen.displays.push(e.text)
    return { value: undefined }
  })
  on('fs.read', ($, e) => {
    seen.called.push('fs.read')
    return { value: seen.files[e.path] ?? '' }
  })
  // TRDD-IB3SE3R5 drafts: CWD is a folder, a path in files a regular file (realPath itself), any other path leads nowhere.
  on('fs.stat', ($, e) => {
    seen.called.push('fs.stat')
    if (e.path === CWD) return { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false, realPath: CWD } }
    const text = seen.files[e.path]
    return text === undefined
      ? { value: { kind: 'other' as const, size: 0, mtimeMs: 0, isLink: false } }
      // mtimeMs follows the content (its length), so a cache keyed on (path, mtime) sees a different fixture as changed.
      : { value: { kind: 'file' as const, size: text.length, mtimeMs: text.length, isLink: false, realPath: e.path } }
  })
  on('store.get', () => {
    seen.called.push('store.get')
    return { value: undefined }
  })
  on('store.set', () => {
    seen.called.push('store.set')
    return { value: undefined }
  })
  // The kit answers $.state beneath these two. While a test asks for it, the first refuses the read of the held-box value or
  // answers it with the initial value (isReset) or with seeded boxes (heldSeed), and the second refuses its write.
  on('state.get', HELD, ($, e, next) => (seen.refuse.get ? { deny: 'refused by the test' } : seen.isReset ? { value: { value: [], version: 0 } } : seen.heldSeed ? { value: { value: seen.heldSeed, version: 1 } } : next(e)))
  on('state.set', HELD, ($, e, next) => {
    if (seen.refuse.set) return { deny: 'refused by the test' }
    seen.heldWrites.push(e.value)
    return next(e)
  })
  return seen
}

// One main turn the user cut short, then the timer that reviews it. Resolves once the review has run to its end.
export async function interruptAndReview($: Engine, seen: Rig, turnId = 'turn-1', prompt = 'edit src/a.ts'): Promise<void> {
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt })
  await $.turn.complete({ turnId, answer: '', durationMs: 900, isAborted: true, reason: 'aborted' })
  await seen.clock.advance(1500)
}

// One main-thread Stop; resolves to the text the mod wrote to the display file for it (what hooks/show.py prints).
export async function stopDisplay($: Engine, seen: Rig): Promise<string> {
  const before = seen.displays.length
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false })
  // Exactly one display write per Stop: none means the mod's classic.Stop hook was skipped or threw.
  expect(seen.displays.length).toBe(before + 1)
  return seen.displays[before] ?? ''
}

// One prompt the user typed; resolves to the context entries the model reads beside it.
export async function submit($: Engine, seen: Rig, text = 'next'): Promise<string[]> {
  const before = seen.contexts.length
  await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
  // Exactly one prompt reached the bottom: none means the mod's prompt.submit hook was skipped or dropped it.
  expect(seen.contexts.length).toBe(before + 1)
  return seen.contexts[before] ?? []
}

export const offPath = (seen: Rig, allowed: readonly string[]) => seen.called.filter((name) => !allowed.includes(name))

// One main-loop model request whose response asks for a tool (TRDD-IB3SE3R5: Claude Code resets its count of stop-hook
// continuations on a tool call, and so does the mod). The stream is read to its end, as the kit wants.
export async function toolStep($: Engine, index = 0): Promise<void> {
  const stream = $.turn.step({ turnId: 'turn-tool', index, model: 'claude-test', messageCount: 1 })
  let step = await stream.next()
  while (step.done !== true) step = await stream.next()
}
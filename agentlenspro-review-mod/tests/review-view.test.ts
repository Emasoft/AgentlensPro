// Tests of what the reviewer is shown and told (issues #21, #32, #33). A subagent review completion reads the bounded copy
// of the agent messages that the harness builds (register.js boundedRows); the interrupted-turn fallback completion reads the
// last messages of the main conversation as JSON. #32: a long tool result keeps its head AND its tail, and the prompt says a
// part was cut. #21: when a copy leaves something out, the prompt says what, and forbids stating as fact what the copy does
// not show; the main review fork reads its own conversation, not a copy, and gets no such line. #33: every review prompt
// carries one portable rule for the commands a finding gives, and names no tool of one machine. Each test that is not a
// control asserts a string the 0.7.14 prompt did not carry, so it fails on that code. The stubs are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { CWD, ENVELOPE, PASS_REPORT, interruptAndReview, rig } from './rig'
import type { Rig } from './rig'

const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: 'agent-7', agent_type: 'worker', agent_transcript_path: `${CWD}/agent-7.jsonl`, last_assistant_message: 'done' }
// register.js reviewPrompt: the line an incomplete copy opens with, and the two rules it carries (issue #21).
const INCOMPLETE = 'THE COPY SHOWN TO YOU IS INCOMPLETE: '
const NOT_FACT = 'Never state as fact, or mark as checked or VERIFIED, that the agent did not do, run, send or write something the shown copy does not cover'
const AT_MOST_NIT = 'a finding that rests only on a part you were not shown says "unverifiable from the review view" and is a NIT at most'
// register.js reviewPrompt: the portable SETTLE WITH rule (issue #33), which names no tool, and the names no review prompt may
// carry: the tools and the skill path of one machine (orchestrator decision 2026-11-29: the mod ships to every user).
const SETTLE_RULE = 'Every command a finding gives (SETTLE WITH, or one to read or search files) obeys the tool rules in effect in the reviewed session'
const SETTLE_LIMITS = `Use absolute paths, never cd, and never cut a command's output (no head, tail or cut). When no allowed tool can settle a check, write that instead of a command.`
const MACHINE_SPECIFIC = ['tldr', 'jgrep', 'quicksilver', 'qs.mjs', '.claude/skills']

const FIRST: SessionMessage = { role: 'user', text: 'edit src/b.ts', toolUses: [] }
const DONE: SessionMessage = { role: 'assistant', text: 'done', toolUses: [] }
// A subagent turn: its first prompt, these messages, then its final message.
const turnRows = (middle: SessionMessage[]): SessionMessage[] => [FIRST, ...middle, DONE]
// One assistant message with one Bash call whose result the agent read as `result`.
const toolRow = (id: string, result: string): SessionMessage => ({ role: 'assistant', text: '', toolUses: [{ tool_use_id: id, tool: 'Bash', input: { command: `run ${id}` }, text: result }] })
// One message of a main conversation, user and assistant in turn.
const mainRow = (i: number): SessionMessage => ({ role: i % 2 === 0 ? 'user' : 'assistant', text: `message ${i}`, toolUses: [] })

// One subagent stop over these rows; resolves to the prompt of its one review completion (a turn with no proposal makes no
// measure call).
async function subagentPrompt($: Engine, seen: Rig, rows: SessionMessage[]): Promise<string> {
  seen.agentRows = rows
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  await $.classic.SubagentStop(AGENT_STOP)
  expect(seen.completePrompts.length).toBe(1)
  return seen.completePrompts[0]?.prompt ?? ''
}

test('#32: a long tool result reaches the subagent reviewer with its head and its tail, and the prompt says it was cut', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // 20,000 chars between a head and a tail sentinel: the 0.7.14 copy kept the first 2,000 chars only, so the tail was lost.
  const result = `HEAD-OF-RESULT ${'x'.repeat(20000)} TAIL-ERROR: exit 1`
  const prompt = await subagentPrompt($, seen, turnRows([toolRow('t1', result)]))
  expect(prompt).toContain('  result: HEAD-OF-RESULT ')
  expect(prompt).toContain(' TAIL-ERROR: exit 1')
  // register.js RESULT_PART_MAX 8000: 6000 chars of head, then the mark, then the last 2000 chars.
  expect(prompt).toContain(`\n[... cut at 6000 of ${result.length} chars: ${result.length - 8000} chars not shown, its last 2000 follow]\n`)
  expect(prompt).toContain(`${INCOMPLETE}1 long part cut where marked "[... cut at" (a tool result and the first prompt keep their head and their last chars, any other message text or tool input its head only). `)
  expect(prompt).toContain(NOT_FACT)
  expect(prompt).toContain(AT_MOST_NIT)
})

test('#33: the first prompt of a subagent, its brief, reaches the reviewer up to 16000 chars, so the tool rules it carries are seen', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // A brief of about 6,000 chars whose tool rules start about 3,000 chars in: the 0.7.14 copy kept its first 2,000 only.
  const brief = `do the task ${'b'.repeat(3000)} BRIEF-TOOL-RULES: read files with the allowed tools only ${'c'.repeat(3000)} BRIEF-TAIL`
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, DONE])
  expect(prompt).toContain('BRIEF-TOOL-RULES: read files with the allowed tools only')
  expect(prompt).toContain(' BRIEF-TAIL')
  // Under FIRST_PROMPT_MAX, so nothing is cut and the copy is whole.
  expect(prompt).not.toContain('[... cut at')
  expect(prompt).not.toContain(INCOMPLETE)
})

test('control: a short subagent turn reaches the reviewer whole, with no cut mark, no incomplete-copy line, and the portable SETTLE WITH rule (#33)', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const prompt = await subagentPrompt($, seen, turnRows([toolRow('t1', 'ok: 3 files')]))
  expect(prompt).toContain('  result: ok: 3 files')
  expect(prompt).not.toContain('[... cut at')
  expect(prompt).not.toContain(INCOMPLETE)
  expect(prompt).toContain(SETTLE_RULE)
  expect(prompt).toContain(SETTLE_LIMITS)
  for (const name of MACHINE_SPECIFIC) expect(prompt).not.toContain(name)
})

test('#21: a subagent turn longer than the copy says how many messages were left out and forbids stating them as not done', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // 20 results of 7,000 chars (under RESULT_PART_MAX, so none is cut): about 141,000 chars, over ROWS_MAX 120000.
  const middle = Array.from({ length: 20 }, (_, i) => toolRow(`t${i + 1}`, `RESULT-${String(i + 1).padStart(2, '0')} ${'y'.repeat(7000)}`))
  const prompt = await subagentPrompt($, seen, turnRows(middle))
  // The newest messages are shown, the oldest are not.
  expect(prompt).toContain('RESULT-20 ')
  expect(prompt).not.toContain('RESULT-01 ')
  expect(prompt).toMatch(/\n\[\.\.\. \d+ earlier messages not shown\]\n/)
  expect(prompt).toMatch(/THE COPY SHOWN TO YOU IS INCOMPLETE: \d+ earlier messages not shown\. What it leaves out is not evidence that something did not happen/)
  expect(prompt).toContain(NOT_FACT)
  expect(prompt).toContain(AT_MOST_NIT)
  expect(prompt).not.toContain('[... cut at')
})

test('#21: a newest message that does not fit in the copy is named as left out, never as an earlier one', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // One assistant message with 16 results of about 7,900 chars: about 127,000 chars, more than ROWS_MAX 120000 on its own.
  const uses = Array.from({ length: 16 }, (_, i) => ({ tool_use_id: `u${i + 1}`, tool: 'Bash', input: { command: `run u${i + 1}` }, text: `BIG-${i + 1} ${'z'.repeat(7900)}` }))
  const prompt = await subagentPrompt($, seen, [FIRST, { role: 'assistant', text: '', toolUses: uses }])
  const gap = 'the one message after the first prompt not shown, the newest included: the newest does not fit in this 120000-char copy'
  expect(prompt).toContain(`\n[... ${gap}]`)
  expect(prompt).toContain(`${INCOMPLETE}${gap}. What it leaves out`)
  expect(prompt).not.toContain('earlier messages not shown')
  expect(prompt).not.toContain('BIG-1 ')
})

test('#21: the interrupted-turn fallback says which messages its JSON leaves out', async ($, on) => {
  // The review fork answers nothing (reviewText null), so the fallback completion reviews the last 40 of the 50 messages.
  const seen = rig(on, null)
  seen.mainRows = Array.from({ length: 50 }, (_, i) => mainRow(i))
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  await interruptAndReview($, seen)
  expect(seen.completePrompts.length).toBe(1)
  const call = seen.completePrompts[0] ?? { system: '', prompt: '' }
  expect(call.prompt).toContain('"text":"message 10"')
  expect(call.prompt).not.toContain('"text":"message 9"')
  expect(call.system).toContain(`${INCOMPLETE}10 earlier messages not shown (the last 40 of 50 are). What it leaves out is not evidence`)
  expect(call.system).toContain(NOT_FACT)
})

test('control: an interrupted-turn fallback over a few short messages carries no incomplete-copy line', async ($, on) => {
  const seen = rig(on, null)
  seen.mainRows = Array.from({ length: 3 }, (_, i) => mainRow(i))
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  await interruptAndReview($, seen)
  expect(seen.completePrompts.length).toBe(1)
  expect(seen.completePrompts[0]?.system ?? '').not.toContain(INCOMPLETE)
})

test('#33: the main review fork prompt carries the portable SETTLE WITH rule and names no machine-specific tool, and no incomplete-copy line (#21)', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'do it' })
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'done' })
  const prompt = seen.forkPrompts.find((p) => p.includes('ROLE: REVIEW')) ?? ''
  expect(prompt).toContain(SETTLE_RULE)
  expect(prompt).toContain(SETTLE_LIMITS)
  for (const name of MACHINE_SPECIFIC) expect(prompt).not.toContain(name)
  // The main review fork reads its own conversation, not a copy the mod built.
  expect(prompt).not.toContain(INCOMPLETE)
})

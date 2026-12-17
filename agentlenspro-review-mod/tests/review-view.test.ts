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
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, interruptAndReview, rig, submit } from './rig'
import type { Rig } from './rig'

const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: 'agent-7', agent_type: 'worker', agent_transcript_path: `${CWD}/agent-7.jsonl`, last_assistant_message: 'done' }
// register.js reviewPrompt: the line an incomplete copy opens with, and the two rules it carries (issue #21).
const INCOMPLETE = 'THE COPY SHOWN TO YOU IS INCOMPLETE: '
const NOT_FACT = 'Never state as fact, or mark as checked or VERIFIED, that the agent did not do, run, send or write something the shown copy does not cover'
const AT_MOST_NIT = 'a finding that rests only on a part you were not shown says "unverifiable from the review view" and is a NIT at most'
const ASK_PARENT = 'a question answerable only from evidence you were not shown says "unverifiable from the review view" and is labeled PARENT-VERIFY'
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
  expect(prompt).toContain(ASK_PARENT)
  expect(prompt).not.toContain(AT_MOST_NIT)
})

test('#33: the first prompt of a subagent, its brief, reaches the reviewer whole, so the tool rules it carries are seen', async ($, on) => {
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
  expect(prompt).toContain('Then numbered findings, one per line: N. [BLOCKER|SHOULD-FIX|NIT|PARENT-VERIFY] <claim> — <evidence> — <fix>')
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
  expect(prompt).toContain(ASK_PARENT)
  expect(prompt).not.toContain(AT_MOST_NIT)
  expect(prompt).not.toContain('[... cut at')
})

const PARENT_VERIFY_REPORT = PASS_REPORT.replace('\n', '\n1. [PARENT-VERIFY] Did the parent authorize the scope? — unverifiable from the review view — check the parent transcript\n')

// Exercise the real hooks with model answers from the rig; this is not a live handback delivery probe.
// Issue #38 (orchestrator decision 2026-12-17): a report for the parent reaches it as its verdict and its findings (the
// PARENT-VERIFY question among them), with the path of the whole report; NOT-DO and WRONG-IF stay on disk.
test('#37: a PARENT-VERIFY finding alone does not hold and the parent receives the verdict and the finding once', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = turnRows([])
  seen.completeAnswer = { text: PARENT_VERIFY_REPORT, outputTokens: 100 }
  const r = await $.classic.SubagentStop(AGENT_STOP)
  expect((r as { block?: string } | undefined)?.block).toBeUndefined()
  const context = (await submit($, seen)).join('\n')
  expect(context).toContain(`subagent worker agent-7: it passed with non-holding findings: these findings are for its parent)\n${PARENT_VERIFY_REPORT.split('\n').slice(0, 2).join('\n')}\nWEAKEST LINK: none — SETTLE WITH: none\nNOT-DO and WRONG-IF are in the full report\nfull report: `)
  expect((await submit($, seen)).join('\n')).not.toContain('[AGENTLENSPRO-REVIEW-REPORT]')
})

test('#37: a PASS with PARENT-VERIFY and SHOULD-FIX holds with both findings', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const report = PARENT_VERIFY_REPORT.replace('\nNOT-DO:', '\n2. [SHOULD-FIX] The answer gives the wrong path — the visible tool result names the right path — correct the answer\nNOT-DO:')
  seen.agentRows = turnRows([])
  seen.completeAnswer = { text: report, outputTokens: 100 }
  const r = await $.classic.SubagentStop(AGENT_STOP)
  const block = (r as { block?: string } | undefined)?.block ?? ''
  expect(block).toContain('the subagent was held to answer these findings (verdict PASS); its revised stop is reviewed again')
  expect(block).toContain(report)
})

test('#37: a BLOCK verdict holds even without a holding finding', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const report = PARENT_VERIFY_REPORT.replace('VERDICT: PASS', 'VERDICT: BLOCK')
  seen.agentRows = turnRows([])
  seen.completeAnswer = { text: report, outputTokens: 100 }
  const r = await $.classic.SubagentStop(AGENT_STOP)
  const block = (r as { block?: string } | undefined)?.block ?? ''
  expect(block).toContain('the subagent was blocked with these findings (verdict BLOCK); its revised stop is reviewed again')
  expect(block).toContain(report)
})

test('#37: after SubagentHandback, BLOCK reaches the parent with its verdict and findings, without returning a block', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const report = PARENT_VERIFY_REPORT.replace('VERDICT: PASS', 'VERDICT: BLOCK')
  seen.agentRows = [FIRST, {
    role: 'assistant', text: '',
    toolUses: [{ tool_use_id: 'handback-1', tool: 'SubagentHandback', input: { message: 'done' }, text: 'handed back' }],
  }]
  seen.completeAnswer = { text: report, outputTokens: 100 }
  const r = await $.classic.SubagentStop({ ...AGENT_STOP, last_assistant_message: '' })
  expect((r as { block?: string } | undefined)?.block).toBeUndefined()
  const context = (await submit($, seen)).join('\n')
  // Issue #38 (orchestrator decision 2026-12-17): the verdict and the findings, with the path of the whole report.
  expect(context).toContain(`it ended with SubagentHandback, which ends its run, so it was not blocked: these findings are for its parent)\n${report.split('\n').slice(0, 2).join('\n')}\n`)
  expect(context).toContain('\nfull report: ')
})

// Assert on the bounded conversation, not on the final message echoed separately in the prompt.
function reviewCopy(prompt: string): string {
  const copy = prompt.match(/conversation \(the harness's bounded copy of its messages, oldest first\):\n<<<\n([\s\S]*?)\n>>>/)
  expect(Boolean(copy)).toBe(true)
  return copy?.[1] ?? ''
}

const textRow = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })

test('#37: oversized newest message keeps both edges of its visible evidence inside the cap', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // One assistant message with 16 results of about 7,900 chars: more than ROWS_MAX 120000 on its own.
  const uses = Array.from({ length: 16 }, (_, i) => ({
    tool_use_id: `u${i + 1}`, tool: 'Bash', input: { command: `run u${i + 1}` },
    // The per-result marker at row offset ~93K lands inside the aggregate cut.
    text: `${i === 0 ? 'BIG-HEAD ' : ''}${'z'.repeat(i === 11 ? 8200 : 7900)}${i === 15 ? ' BIG-TAIL' : ''}`,
  }))
  const prompt = await subagentPrompt($, seen, [FIRST, { role: 'assistant', text: '', toolUses: uses }])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('BIG-HEAD ')
  expect(copy).toContain(' BIG-TAIL')
  expect(copy).toContain('[... cut at row level: newest row]')
  expect(copy).not.toContain('[... cut at 6000 of 8200 chars')
  expect(copy).not.toContain('earlier messages not shown')
  expect(copy.length).toBe(120000)
  expect(prompt).toContain(`${INCOMPLETE}newest row cut at row level`)
  expect(prompt).toContain('row-level cuts may hide some part-cut markers')
  expect(prompt).toContain(NOT_FACT)
})

test('#37: exact fit counts every row separator without cutting a row', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // 20-unit first row + 59 * (14 + 2000) + (14 + 1140) = 120000.
  const full = Array.from({ length: 59 }, () => textRow('x'.repeat(2000)))
  const prompt = await subagentPrompt($, seen, [FIRST, ...full, textRow(`FIT-END ${'y'.repeat(1132)}`)])
  const copy = reviewCopy(prompt)
  expect(copy.length).toBe(120000)
  expect(copy).toContain('FIT-END ')
  expect(prompt).not.toContain(INCOMPLETE)
})

test('#37: an omission count growing from nine to ten charges the longer marker', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const old = Array.from({ length: 9 }, () => textRow('a'.repeat(2000)))
  const evictAtTen = textRow(`EVICT-AT-TEN ${'b'.repeat(1987)}`)
  const full = Array.from({ length: 58 }, () => textRow('c'.repeat(2000)))
  // After evicting the short row, 119964 units remain: gap 9 costs 36, but gap 10 costs 37.
  const newest = textRow(`GAP-END ${'d'.repeat(1096)}`)
  const prompt = await subagentPrompt($, seen, [FIRST, ...old, textRow('SHORT-ROW'), evictAtTen, ...full, newest])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('[... 11 earlier messages not shown]')
  expect(copy).not.toContain('SHORT-ROW')
  expect(copy).not.toContain('EVICT-AT-TEN ')
  expect(copy).toContain('GAP-END ')
  expect(copy.length <= 120000).toBe(true)
})

test('#37: row-level cuts keep Unicode surrogate pairs intact at both edges', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // Each original result is below the part cap; both aggregate cut points bisect a valid pair.
  const pairs = '\u{1F9EA}'.repeat(3950)
  const uses = Array.from({ length: 16 }, (_, i) => ({
    tool_use_id: `u${i + 1}`, tool: 'Bash', input: { command: 'run' },
    text: pairs + (i === 0 || i === 15 ? 'x' : ''),
  }))
  const prompt = await subagentPrompt($, seen, [FIRST, { role: 'assistant', text: '', toolUses: uses }])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('[... cut at row level: newest row]')
  expect(copy.length).toBe(119998)
  expect(/[\uD800-\uDFFF]/u.test(copy)).toBe(false)
})

// Issue #37: "The first prompt of a subagent is its task definition: give it to the reviewer whole". Up to 0.8.2 a brief over
// 16000 chars lost its middle (12000 head, 4000 tail), where a brief's report path or tool rules can sit. FIRST_PROMPT_MAX is
// now 60000, half of ROWS_MAX: the other half stays for the newest evidence. The first test fails on the 0.8.2 code.
test('#37: a 30000-char brief reaches the subagent reviewer whole, its middle included', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // The marker sits about 14,000 chars in: inside the part the 16000-char copy left out.
  const brief = `do the task ${'b'.repeat(14000)} BRIEF-MIDDLE-REPORT-PATH ${'c'.repeat(16000)} BRIEF-TAIL`
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('BRIEF-MIDDLE-REPORT-PATH')
  expect(copy).toContain(' BRIEF-TAIL')
  expect(copy).not.toContain('[... cut at')
  expect(prompt).not.toContain(INCOMPLETE)
})

// Issue #37, decision of 2026-12-17 ("subagent reviews must see the full task prompt"): up to 0.9.0 a brief over 60000 chars
// lost its middle. FIRST_PROMPT_MAX is now 240000, a bound of the reviewer model's input window only, and the brief no longer
// takes the room of the newest evidence: those rows keep at least half of ROWS_MAX. The first two tests fail on 0.9.0.
test('#37: a 70000-char brief, over the 0.9.0 cap of 60000, reaches the subagent reviewer whole', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const brief = `BRIEF-HEAD ${'b'.repeat(35000)} BRIEF-MIDDLE-70K ${'c'.repeat(35000)} BRIEF-TAIL`
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain(` BRIEF-MIDDLE-70K `)
  expect(copy).toContain(' BRIEF-TAIL')
  expect(copy).not.toContain('[... cut at')
  expect(prompt).not.toContain(INCOMPLETE)
})

test('#37: a 100000-char brief reaches the reviewer whole, and the newest evidence still gets half of ROWS_MAX', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const brief = `BRIEF-HEAD ${'b'.repeat(50000)} BRIEF-MIDDLE-100K ${'c'.repeat(50000)} BRIEF-END`
  const middle = Array.from({ length: 10 }, (_, i) => toolRow(`t${i + 1}`, `RESULT-${String(i + 1).padStart(2, '0')} ${'y'.repeat(7000)}`))
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, ...middle, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain(' BRIEF-MIDDLE-100K ')
  expect(copy).toContain(' BRIEF-END')
  expect(copy).toContain('RESULT-10 ')
  expect(copy).toContain('[assistant] done')
  // The rows after the brief keep at least 60000 chars (half of ROWS_MAX), so at least seven 7000-char results are shown.
  expect(copy).toContain('RESULT-04 ')
  expect(copy).not.toContain('[... cut at')
  expect(copy.length - brief.length <= 60000 + 200).toBe(true)
})

test('#37: a brief over FIRST_PROMPT_MAX (240000) keeps its head and its tail, and the prompt says it was cut', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const brief = `BRIEF-HEAD ${'b'.repeat(250000)} BRIEF-TAIL`
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('BRIEF-HEAD ')
  expect(copy).toContain(' BRIEF-TAIL')
  // clipEnds at 240000: 180000 chars of head, the mark, the last 60000.
  expect(copy).toContain(`\n[... cut at 180000 of ${brief.length} chars: ${brief.length - 240000} chars not shown, its last 60000 follow]\n`)
  expect(prompt).toContain(`${INCOMPLETE}1 long part cut where marked`)
})

// Issue #37, second form: a message the parent sends a running subagent was absent from the reviewer's copy, and the reviewer
// raised SHOULD-FIX on what the agent did in answer to it ("The user turn before the re-read is empty in the harness copy").
// A user row with no text reaches the copy as a bare "[user]" up to 0.9.0. Whether the session API gives the text of such a
// delivery is not measured; the copy now labels the row and the prompt binds the reviewer not to judge what answers it. A
// user row that only carries tool results is labeled too, so it is never read as an empty message. Both fail on 0.9.0.
test('#37: a user message with no readable text is labeled in the copy, and the reviewer may not raise a finding on what answers it', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const delivered: SessionMessage = { role: 'user', text: '', toolUses: [] }
  const prompt = await subagentPrompt($, seen, [FIRST, toolRow('t1', 'read 40 lines'), delivered, { role: 'assistant', text: 'The correction is noted; I read lines 40 to 47 again.', toolUses: [] }, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('[user] (a message delivered into this turn, from the parent or another sender, whose text the harness cannot read)')
  expect(prompt).toContain('A row marked "whose text the harness cannot read" is a message delivered into the turn')
})

test('#37: a user row that only carries tool results is labeled as such, never as an empty message', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const results = { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 't1', text: 'read 40 lines', isError: false }] } as unknown as SessionMessage
  const prompt = await subagentPrompt($, seen, [FIRST, toolRow('t1', 'read 40 lines'), results, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain('[user] (tool results: each is shown under its tool call above)')
  expect(copy).not.toContain('whose text the harness cannot read')
  expect(prompt).not.toContain('A row marked "whose text the harness cannot read"')
})

test('#37: a brief at the cap still leaves the newest evidence of the turn visible inside ROWS_MAX', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const brief = `BRIEF-HEAD ${'b'.repeat(59000)} BRIEF-END`
  const middle = Array.from({ length: 10 }, (_, i) => toolRow(`t${i + 1}`, `RESULT-${String(i + 1).padStart(2, '0')} ${'y'.repeat(7000)}`))
  const prompt = await subagentPrompt($, seen, [{ role: 'user', text: brief, toolUses: [] }, ...middle, DONE])
  const copy = reviewCopy(prompt)
  expect(copy).toContain(' BRIEF-END')
  expect(copy).toContain('RESULT-10 ')
  expect(copy).toContain('[assistant] done')
  expect(copy).not.toContain('RESULT-01 ')
  expect(copy.length <= 120000).toBe(true)
  expect(prompt).toMatch(/THE COPY SHOWN TO YOU IS INCOMPLETE: \d+ earlier messages not shown\./)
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
  expect(call.system).toContain(AT_MOST_NIT)
  expect(call.system).toContain('Then numbered findings, one per line: N. [BLOCKER|SHOULD-FIX|NIT] <claim> — <evidence> — <fix>')
  expect(call.system).not.toContain('PARENT-VERIFY')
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

// Issue #38: a subagent report with verdict PASS whose findings the subagent answers itself reaches the parent as a short copy
// (register.js parentCopy): its heading, the VERDICT line with the count of open findings, the WEAKEST LINK line with its
// SETTLE WITH command, and the path of the whole report, written under the reports/ subfolder of the display folder. The
// subagent is held with the whole report. Fails on the 0.8.3 code (the parent got every line of the PASS report, and no report
// file was written). A BLOCK report and a PASS whose findings are for the parent reach it as their verdict and findings with
// the path (parent-digest.test.ts). Lines are counted from the report heading: the injected context entry adds REVIEW_HEAD
// and a blank line before it, so the 4 lines of the short copy make an entry of 6.
test('#38: a held PASS reaches the parent in fewer than 5 lines with the path of its whole report; a BLOCK and findings for the parent reach it with verdict, findings and path', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = turnRows([])
  const weakest = 'WEAKEST LINK: the edit rests on one run — SETTLE WITH: npm test -- b.test.ts'
  const pass = ['VERDICT: PASS', '1. [SHOULD-FIX] the edit was not run — EVIDENCE-38-A no run shown — run it', '2. [SHOULD-FIX] a case is missing — EVIDENCE-38-B no test — add one', 'NOT-DO: NOTDO-38', 'WRONG-IF: WRONGIF-38', weakest].join('\n')
  seen.completeAnswer = { text: pass, outputTokens: 100 }
  const held = (await $.classic.SubagentStop(AGENT_STOP)) as unknown as { block?: string } | undefined
  expect(held?.block ?? '').toContain(pass)
  const context = (await submit($, seen)).join('\n')
  // TRDD-G5ZEU0NL (0.9.0): the copy ends with the usage line of its review after a blank line (tests/usage-line.test.ts); the
  // short copy of issue #38 is the text before them.
  expect(context).toContain('\n\n[REVIEW-MOD-USAGE] kind=review target=subagent:worker:agent-7 ')
  const copy = context.slice(context.indexOf('[AGENTLENSPRO-REVIEW-REPORT] (run by the harness')).split('\n').filter((l) => !l.startsWith('[REVIEW-MOD-USAGE]')).join('\n').replace(/\n+$/, '')
  const lines = copy.split('\n')
  expect(lines.length).toBeLessThan(5)
  expect(lines[0] ?? '').toContain('the subagent was held to answer these findings (verdict PASS)')
  expect(copy).toContain('VERDICT: PASS — 2 open findings (2 SHOULD-FIX)')
  expect(copy).toContain(weakest)
  for (const left of ['EVIDENCE-38', 'NOTDO-38', 'WRONGIF-38']) expect(copy).not.toContain(left)
  const last = lines[lines.length - 1] ?? ''
  expect(last.startsWith(`full report: ${CWD}/.claude/tmp/agentlenspro-review-mod/reports/`)).toBe(true)
  expect(last.endsWith('-test-session-1__agent-7-review-r1.txt')).toBe(true)
  const path = last.slice('full report: '.length)
  expect(seen.writes.find((w) => w.path === path)?.text ?? '').toContain(pass)
  // Control: a BLOCK report of another agent reaches the parent as its verdict and its findings with the path of the whole
  // report (issue #38, orchestrator decision 2026-12-17; up to 0.9.0 it reached the parent whole and named no file).
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  await $.classic.SubagentStop({ ...AGENT_STOP, agent_id: 'agent-8', agent_transcript_path: `${CWD}/agent-8.jsonl` })
  const blocked = (await submit($, seen)).join('\n')
  expect(blocked).toContain(BLOCK_REPORT.split('\n').slice(0, 2).join('\n'))
  expect(blocked).toContain('\nfull report: ')
  // Control: a PASS whose findings are for the parent (a NIT does not hold the agent) reaches it the same way.
  const nit = ['VERDICT: PASS', '1. [NIT] a name is unclear — EVIDENCE-38-C one use — rename it', 'NOT-DO: none', 'WRONG-IF: none', weakest].join('\n')
  seen.completeAnswer = { text: nit, outputTokens: 100 }
  await $.classic.SubagentStop({ ...AGENT_STOP, agent_id: 'agent-9', agent_transcript_path: `${CWD}/agent-9.jsonl` })
  const forParent = (await submit($, seen)).join('\n')
  expect(forParent).toContain(`these findings are for its parent)\n${nit.split('\n').slice(0, 2).join('\n')}\n${weakest}\nNOT-DO and WRONG-IF are in the full report\nfull report: `)
})

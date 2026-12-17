// Tests of issue #38 for the reports a subagent does NOT answer itself: a BLOCK, findings for the parent (a NIT, a
// PARENT-VERIFY, a PASS after an earlier hold, a stop that waits on the agent's own work, a handback) and a measured report.
// Up to 0.9.0 these reached the parent's next prompt whole, the measurement rows, NOT-DO and WRONG-IF included, with no bound
// on their size (issue #38: about 5,000 words in 70 minutes). Orchestrator decision 2026-12-17: no subagent report is injected
// whole; the parent copy is the verdict and the findings, capped, and the whole report stays on disk. These copies keep every
// finding line (they are for the parent) up to PARENT_COPY_MAX chars, the WEAKEST LINK with its SETTLE WITH, the summary
// lines of a measurement, and the path of the whole report. The subagent's own block or deny text, the user display and the
// debug log still carry the whole report. Each test fails on the 0.9.0 code (the parent got the whole report, no path).
import { expect, test } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { CWD, ENVELOPE, PASS_REPORT, rig, submit } from './rig'

const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: 'agent-38', agent_type: 'worker', agent_transcript_path: `${CWD}/agent-38.jsonl`, last_assistant_message: 'done' }
const ROWS: SessionMessage[] = [{ role: 'user', text: 'edit src/b.ts', toolUses: [] }, { role: 'assistant', text: 'done', toolUses: [] }]
const WEAKEST = 'WEAKEST LINK: the edit rests on one run — SETTLE WITH: npm test -- b.test.ts'
const REPORTS_DIR = `${CWD}/.claude/tmp/agentlenspro-review-mod/reports/`
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block ?? ''

// The parent copy of the one report in the context: from its heading to the end, usage lines left out.
function copyOf(context: string): string {
  const at = context.indexOf('[AGENTLENSPRO-REVIEW-REPORT] (run by the harness')
  expect(at).toBeGreaterThan(-1)
  return context.slice(at).split('\n').filter((l) => !l.startsWith('[REVIEW-MOD-USAGE]')).join('\n').replace(/\n+$/, '')
}
function pathOf(copy: string): string {
  const last = copy.split('\n').pop() ?? ''
  expect(last.startsWith(`full report: ${REPORTS_DIR}`)).toBe(true)
  return last.slice('full report: '.length)
}

test('#38: a BLOCK report reaches the parent as its verdict, its findings and the path of the whole report; NOT-DO and WRONG-IF stay on disk', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = ROWS
  const block = ['VERDICT: BLOCK', '1. [BLOCKER] the edit was not checked — EVIDENCE-38-B1 no run shown — run it', '2. [NIT] a name — EVIDENCE-38-N1 — rename', 'NOT-DO: NOTDO-38-B', 'WRONG-IF: WRONGIF-38-B', WEAKEST].join('\n')
  seen.completeAnswer = { text: block, outputTokens: 100 }
  // The subagent itself is blocked with the whole report.
  expect(blockOf(await $.classic.SubagentStop(AGENT_STOP))).toContain(block)
  const copy = copyOf((await submit($, seen)).join('\n'))
  expect(copy).toContain('VERDICT: BLOCK')
  expect(copy).toContain('1. [BLOCKER] the edit was not checked — EVIDENCE-38-B1 no run shown — run it')
  expect(copy).toContain('2. [NIT] a name — EVIDENCE-38-N1 — rename')
  expect(copy).toContain(WEAKEST)
  expect(copy).toContain('NOT-DO and WRONG-IF are in the full report')
  for (const left of ['NOTDO-38-B', 'WRONGIF-38-B']) expect(copy).not.toContain(left)
  expect(seen.writes.find((w) => w.path === pathOf(copy))?.text ?? '').toContain(block)
})

test('#38: findings for the parent (a NIT, a PARENT-VERIFY) reach it as verdict, findings and path, not whole', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = ROWS
  const pass = ['VERDICT: PASS', '1. [NIT] a name is unclear — EVIDENCE-38-C — rename it', '2. [PARENT-VERIFY] did the parent ask for b.ts? — unverifiable from the review view — check the brief', 'NOT-DO: NOTDO-38-P', 'WRONG-IF: WRONGIF-38-P', WEAKEST].join('\n')
  seen.completeAnswer = { text: pass, outputTokens: 100 }
  expect(blockOf(await $.classic.SubagentStop(AGENT_STOP))).toBe('')
  const copy = copyOf((await submit($, seen)).join('\n'))
  expect(copy).toContain('these findings are for its parent)')
  expect(copy).toContain('1. [NIT] a name is unclear — EVIDENCE-38-C — rename it')
  expect(copy).toContain('2. [PARENT-VERIFY] did the parent ask for b.ts? — unverifiable from the review view — check the brief')
  for (const left of ['NOTDO-38-P', 'WRONGIF-38-P']) expect(copy).not.toContain(left)
  expect(seen.writes.find((w) => w.path === pathOf(copy))?.text ?? '').toContain(pass)
})

test('#38: a report with many findings is capped: the parent copy stays bounded and says how many findings it leaves to the full report', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.agentRows = ROWS
  const findings = Array.from({ length: 40 }, (_, i) => `${i + 1}. [BLOCKER] finding ${String(i + 1).padStart(2, '0')} ${'x'.repeat(250)} — evidence — fix`)
  const block = ['VERDICT: BLOCK', ...findings, 'NOT-DO: none', 'WRONG-IF: none', WEAKEST].join('\n')
  expect(block.length).toBeGreaterThan(10000)
  seen.completeAnswer = { text: block, outputTokens: 100 }
  await $.classic.SubagentStop(AGENT_STOP)
  const copy = copyOf((await submit($, seen)).join('\n'))
  // register.js PARENT_COPY_MAX 4000 for the kept lines, plus the heading, the left-out line and the path line.
  expect(copy.length).toBeLessThan(5000)
  expect(copy).toContain('finding 01 ')
  expect(copy).not.toContain('finding 40 ')
  expect(copy).toMatch(/\d+ more findings? (?:is|are) in the full report/)
  expect(copy).toContain(WEAKEST)
  expect(seen.writes.find((w) => w.path === pathOf(copy))?.text ?? '').toContain('finding 40 ')
})

test('#38: a measured subagent report sends the parent the measurement summary line only; its rows stay on disk', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const proposal = 'PROPOSAL FOR ACTION - PLEASE REVIEW\nEdit src/b.ts.'
  seen.agentRows = [ROWS[0] as SessionMessage, { role: 'assistant', text: proposal, toolUses: [] }]
  const block = ['VERDICT: BLOCK', '1. [BLOCKER] the edit was not checked — EVIDENCE-38-M — run it', 'NOT-DO: none', 'WRONG-IF: none', WEAKEST].join('\n')
  // Every completion answers this text: the measure plan reads no JSON array in it, so the measurement says it planned none.
  seen.completeAnswer = { text: block, outputTokens: 100 }
  await $.classic.SubagentStop({ ...AGENT_STOP, last_assistant_message: proposal })
  const copy = copyOf((await submit($, seen)).join('\n'))
  expect(copy).toContain('MEASURE planned no runnable assumption')
  // The raw plan of the measurement (here the review text again) stays on disk: the copy carries one VERDICT line, the review's.
  expect(copy.split('VERDICT: BLOCK').length - 1).toBe(1)
  expect(copy).toContain('1. [BLOCKER] the edit was not checked — EVIDENCE-38-M — run it')
  expect(copy).toContain('the rest of the measurement')
  expect(seen.writes.find((w) => w.path === pathOf(copy))?.text ?? '').toContain('MEASURE planned no runnable assumption. Raw plan:\nVERDICT: BLOCK')
})

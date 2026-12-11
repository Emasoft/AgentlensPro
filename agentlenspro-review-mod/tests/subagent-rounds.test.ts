// Tests of issue #49 (owner: "none of such limits should exist"): no fixed round cap on the review of a subagent turn.
// Up to 0.8.1 SUBAGENT_MAX_ROUNDS = 2 ended the reviews of one agent turn ("cap of 2 review rounds reached": the third
// revision got no verdict and the agent went on), and a refused SubagentHandback let the next handback through unreviewed,
// whatever it still carried. Now every new state of the turn is reviewed, and held or refused while a BLOCKER or SHOULD-FIX
// remains; a report with neither ends the cycle; a stop or a handback with nothing new since its last review is not reviewed
// again, and when that review held the agent the parent is told once that its findings stay open; a review that failed is
// not retried until the turn changes, and the parent is told once. Each test fails on the 0.8.1 code: its third
// stop, its second handback or its re-fired failed stop got another outcome. The stubs are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { AgentInfo, SessionMessage } from 'claude-code'
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, rig, submit } from './rig'
import type { Rig } from './rig'

const AGENT = 'agent-49'
const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: AGENT, agent_type: 'worker', agent_transcript_path: `${CWD}/${AGENT}.jsonl` }
const FIRST: SessionMessage = { role: 'user', text: 'fix src/b.ts', toolUses: [] }
// The handback gate names the agent through $.agent.list() (guard (a)); the rig does not answer it, so these tests do.
const WORKER = { id: AGENT, description: 'a worker', type: 'worker', status: 'running', kind: 'local_agent' } as unknown as AgentInfo
const HELD = 'The review of your turn has findings, BLOCKERS among them'
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block ?? null
const denyOf = (r: unknown) => (r as { deny?: string } | undefined)?.deny ?? null

// One SubagentStop of the agent, ending with this text; resolves to its block text, or null.
async function agentStop($: Engine, seen: Rig, message: string): Promise<string | null> {
  seen.agentRows = [FIRST, { role: 'assistant', text: message, toolUses: [] }]
  return blockOf(await $.classic.SubagentStop({ ...AGENT_STOP, last_assistant_message: message }))
}

// One SubagentHandback call of the agent with this report; resolves to what the call resolved to ({ deny } or { result }).
async function handback($: Engine, message: string): Promise<unknown> {
  return $.tool.call({ tool: 'SubagentHandback', message, agentId: AGENT } as unknown as Parameters<Engine['tool']['call']>[0])
}

test('#49: a subagent that ends with text is held at every new revision while BLOCKERs remain, past the old cap of 2, and a PASS ends the cycle', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  // Each revision, by whether it was held: 0.8.1 held the first two only ([true, true, false, false]: "cap of 2 review rounds").
  const held: boolean[] = []
  for (let i = 1; i <= 4; i++) held.push(((await agentStop($, seen, `revision ${i}`)) ?? '').includes(HELD))
  expect(held).toEqual([true, true, true, true])
  expect(seen.completePrompts.length).toBe(4)
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  expect(await agentStop($, seen, 'revision 5')).toBe(null)
  expect(seen.completePrompts.length).toBe(5)
  // The same stop fired again (another hook blocked it): nothing new, so no review and no block.
  expect(await agentStop($, seen, 'revision 5')).toBe(null)
  expect(seen.completePrompts.length).toBe(5)
  const context = (await submit($, seen)).join('\n')
  expect(context).not.toContain('review rounds reached')
  expect(context).not.toContain('NOT reviewed')
})

test('#49: every revised SubagentHandback is reviewed and refused while BLOCKERs remain; a PASS lets it through, and a retry with nothing new is not reviewed again', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  on('agent.list', () => ({ value: [WORKER] }))
  on('tool.call', () => ({ result: 'handed back' }))
  seen.agentRows = [FIRST]
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  // Each revision, by whether it was refused: 0.8.1 refused the first only ([true, false, false]) and reviewed none after it.
  const refused: boolean[] = []
  let last = ''
  for (let i = 1; i <= 3; i++) {
    last = denyOf(await handback($, `report ${i}`)) ?? ''
    refused.push(last !== '')
  }
  expect(refused).toEqual([true, true, true])
  expect(seen.completePrompts.length).toBe(3)
  expect(last).toContain('then call SubagentHandback again: the harness reviews the revised handback')
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  const passed = await handback($, 'report 4')
  expect(denyOf(passed)).toBe(null)
  expect((passed as { result?: unknown }).result).toBe('handed back')
  expect(seen.completePrompts.length).toBe(4)
  const again = await handback($, 'report 4')
  expect(denyOf(again)).toBe(null)
  expect(seen.completePrompts.length).toBe(4)
  // A refused handback retried with nothing new (same report, no new tool use) is not reviewed again and goes through: no
  // spinning on unchanged input (issue #49). Not silently: the parent is told once that the findings stay open.
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  expect(denyOf(await handback($, 'report 5'))).not.toBe(null)
  // The transcript now carries the refused call and its error result, as a live one does; neither makes the retry new.
  seen.agentRows = [FIRST, { role: 'assistant', text: '', toolUses: [{ tool_use_id: 'hb-5', tool: 'SubagentHandback', input: { message: 'report 5' }, text: 'refused (test)', isError: true }] }]
  expect(denyOf(await handback($, 'report 5'))).toBe(null)
  expect(seen.completePrompts.length).toBe(5)
  const context = (await submit($, seen)).join('\n')
  expect(context.split('findings of that report are still open').length - 1).toBe(1)
})

test('#49: a subagent review that fails is not retried while the turn is unchanged; the parent is told once, and a changed turn is reviewed again', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  // null: the completion answers with no text (empty-reply), so the review fails.
  seen.completeAnswer = null
  expect(await agentStop($, seen, 'revision 1')).toBe(null)
  const tried = seen.completePrompts.length
  expect(tried > 0).toBe(true)
  expect(await agentStop($, seen, 'revision 1')).toBe(null)
  expect(seen.completePrompts.length).toBe(tried)
  const context = (await submit($, seen)).join('\n')
  expect(context.split('was NOT reviewed by the harness').length - 1).toBe(1)
  expect(context).toContain("it is not retried until this agent's turn changes")
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  expect((await agentStop($, seen, 'revision 2')) ?? '').toContain(HELD)
  expect(seen.completePrompts.length).toBe(tried + 1)
})

// Issue #49 review finding: a review that fails after a review that HELD the agent left that hold set (st.open), and the
// re-fired stop of the failed, new state then told the parent that the agent "went on with nothing new" with the held
// findings open: false, the state was new. Fails on the code before the fix: two NOT REVIEWED notes, the second one that.
test('#49: a failed review after a held one clears the hold: its re-fired stop tells the parent nothing false, and its note says the earlier findings were not checked again', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  expect((await agentStop($, seen, 'revision 1')) ?? '').toContain(HELD)
  // A new revision whose review fails (the completion answers with no text): not held, the parent is told.
  seen.completeAnswer = null
  expect(await agentStop($, seen, 'revision 2')).toBe(null)
  const tried = seen.completePrompts.length
  // The same stop fired again: nothing new since that failed review, so no review and no note.
  expect(await agentStop($, seen, 'revision 2')).toBe(null)
  expect(seen.completePrompts.length).toBe(tried)
  const context = (await submit($, seen)).join('\n')
  expect(context.split('was NOT reviewed by the harness').length - 1).toBe(1)
  expect(context).toContain('the BLOCKER or SHOULD-FIX findings of the review before it were not checked again')
  expect(context).not.toContain('went on with nothing new')
})

// Tests of issue #53: a subagent whose handback the review gate refused looped 13 to over 30 rounds, the verdict PASS in
// nearly every round, each round raising new SHOULD-FIX or NIT findings. Issue #49 (owner: "none of such limits should
// exist") forbids a round cap, so the cause is fixed instead: a PASS holds the agent (or refuses its handback) only while
// this agent turn has not been held yet. Once the agent was held and answered, a later PASS ends the cycle, whatever
// SHOULD-FIX findings it raises: they go to the parent (issue #49: "Stop on a passing verdict"). A BLOCK still holds the
// agent at every revision that still has one, so blocker enforcement is unchanged. The bound is the verdict, not a count:
// every new state of the turn is still reviewed. The first three tests fail on the code before the fix (it held or refused
// every PASS with a SHOULD-FIX). The stubs are in tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { AgentInfo, SessionMessage } from 'claude-code'
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, rig, submit } from './rig'
import type { Rig } from './rig'

const AGENT = 'agent-53'
const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: AGENT, agent_type: 'worker', agent_transcript_path: `${CWD}/${AGENT}.jsonl` }
const FIRST: SessionMessage = { role: 'user', text: 'fix src/b.ts', toolUses: [] }
const WORKER = { id: AGENT, description: 'a worker', type: 'worker', status: 'running', kind: 'local_agent' } as unknown as AgentInfo
const HELD = 'The review of your turn has findings'
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block ?? null
const denyOf = (r: unknown) => (r as { deny?: string } | undefined)?.deny ?? null
// A PASS with one SHOULD-FIX finding that names round n, as the looping reviews of issue #53 raised a new one each round.
const passWithShouldFix = (n: number) => `VERDICT: PASS\n1. [SHOULD-FIX] wording of round ${n} — EVIDENCE-53-${n} — reword it\nNOT-DO: none\nWRONG-IF: none\nWEAKEST LINK: none — SETTLE WITH: none`
const PASS_AGAIN = 'it passed again after this agent turn was already held once, so its SHOULD-FIX findings do not hold it again (issue #53): these findings are for its parent'

async function agentStop($: Engine, seen: Rig, message: string): Promise<string | null> {
  seen.agentRows = [FIRST, { role: 'assistant', text: message, toolUses: [] }]
  return blockOf(await $.classic.SubagentStop({ ...AGENT_STOP, last_assistant_message: message }))
}
async function handback($: Engine, message: string): Promise<unknown> {
  return $.tool.call({ tool: 'SubagentHandback', message, agentId: AGENT } as unknown as Parameters<Engine['tool']['call']>[0])
}

test('#53: a PASS with new SHOULD-FIX findings every round holds the agent once only; every later revision is reviewed and goes on, its findings to the parent', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const held: boolean[] = []
  for (let i = 1; i <= 5; i++) {
    seen.completeAnswer = { text: passWithShouldFix(i), outputTokens: 100 }
    held.push(((await agentStop($, seen, `revision ${i}`)) ?? '').includes(HELD))
  }
  // Before the fix: [true, true, true, true, true], the loop of issue #53.
  expect(held).toEqual([true, false, false, false, false])
  // Every revision is still reviewed: no round cap (issue #49).
  expect(seen.completePrompts.length).toBe(5)
  const context = (await submit($, seen)).join('\n')
  expect(context.split(PASS_AGAIN).length - 1).toBe(4)
  expect(context).toContain('wording of round 5')
})

test('#53: a refused SubagentHandback whose revision gets a PASS with a new SHOULD-FIX goes through; the parent gets the finding', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  on('agent.list', () => ({ value: [WORKER] }))
  on('tool.call', () => ({ result: 'handed back' }))
  seen.agentRows = [FIRST]
  seen.completeAnswer = { text: passWithShouldFix(1), outputTokens: 100 }
  expect(denyOf(await handback($, 'report 1'))).not.toBe(null)
  seen.completeAnswer = { text: passWithShouldFix(2), outputTokens: 100 }
  const second = await handback($, 'report 2')
  // Before the fix the second handback was refused too, and so on for every round of issue #53.
  expect(denyOf(second)).toBe(null)
  expect((second as { result?: unknown }).result).toBe('handed back')
  expect(seen.completePrompts.length).toBe(2)
  const context = (await submit($, seen)).join('\n')
  expect(context).toContain(PASS_AGAIN)
  expect(context).toContain('wording of round 2')
})

test('#53: the refusal says one line per finding is enough, that a later PASS does not refuse again, and that the task wins on how to answer', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  on('agent.list', () => ({ value: [WORKER] }))
  on('tool.call', () => ({ result: 'handed back' }))
  seen.agentRows = [FIRST]
  seen.completeAnswer = { text: passWithShouldFix(1), outputTokens: 100 }
  const deny = denyOf(await handback($, 'report 1')) ?? ''
  expect(deny).toContain('One line per finding is enough (fixed, or rejected with its reason); nothing else needs rewording.')
  expect(deny).toContain('After this, a PASS verdict does not refuse your handback again; only a BLOCKER does.')
  expect(deny).toContain('Where your task says how to answer a refused handback (for example, not to reword), your task wins: a handback with nothing new goes through, and your parent is told these findings stay open.')
})

test('#53 control: blockers still hold at every revision after a PASS hold, and a PASS after them ends the cycle', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.completeAnswer = { text: passWithShouldFix(1), outputTokens: 100 }
  expect((await agentStop($, seen, 'revision 1')) ?? '').toContain(HELD)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  expect((await agentStop($, seen, 'revision 2')) ?? '').toContain('BLOCKERS among them')
  expect((await agentStop($, seen, 'revision 3')) ?? '').toContain('BLOCKERS among them')
  seen.completeAnswer = { text: passWithShouldFix(4), outputTokens: 100 }
  expect(await agentStop($, seen, 'revision 4')).toBe(null)
  expect(seen.completePrompts.length).toBe(4)
})

test('#53 control: the first PASS with a SHOULD-FIX of a turn still holds it, and a new turn of the agent can be held again', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.completeAnswer = { text: passWithShouldFix(1), outputTokens: 100 }
  expect((await agentStop($, seen, 'revision 1')) ?? '').toContain(HELD)
  seen.completeAnswer = { text: passWithShouldFix(2), outputTokens: 100 }
  expect(await agentStop($, seen, 'revision 2')).toBe(null)
  // The agent's turn ends; resumed later in a new turn, its first PASS with a SHOULD-FIX holds it again.
  await $.turn.complete({ turnId: `${AGENT}-run-1`, answer: '', durationMs: 1, isAborted: false, reason: 'answer', agentId: AGENT })
  seen.completeAnswer = { text: passWithShouldFix(3), outputTokens: 100 }
  expect((await agentStop($, seen, 'new turn revision 1')) ?? '').toContain(HELD)
})

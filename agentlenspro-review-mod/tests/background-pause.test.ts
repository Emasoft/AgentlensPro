// Tests of issue #36: a subagent that ends its turn to wait for background work it started itself (a Bash command the harness
// moved to the background, or one run with run_in_background) is resumed by the harness when that work ends. Up to 0.8.2 the
// review held it at that stop, the BLOCKER "the turn ended with steps not run" made it poll for the work, and the next round
// flagged the polling. Now that stop is still reviewed (nothing is deferred), but it is not held: the report goes to the
// parent, the reviewer is told the agent waits on its own work, and the stop after the agent resumes is reviewed and held as
// usual. Ownership is read from the agent's own tool results, because the event's background_tasks list is the SESSION's:
// measured in a captured SubagentStop payload, it lists the stopping agent itself, its siblings and a shell it did not
// start. The first two tests fail on the 0.8.2 code (it held the agent); the controls pass on both. Each own task exempts ONE
// stop (one-shot, the tests after the first two): a later stop while only spent ids still run is held as usual. Stubs: tests/rig.ts.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { SessionMessage } from 'claude-code'
import { BLOCK_REPORT, CWD, ENVELOPE, PASS_REPORT, rig, submit } from './rig'
import type { Rig } from './rig'

const AGENT = 'agent-36'
const AGENT_STOP = { ...ENVELOPE, stop_hook_active: false, agent_id: AGENT, agent_type: 'cheap-worker', agent_transcript_path: `${CWD}/${AGENT}.jsonl` }
const FIRST: SessionMessage = { role: 'user', text: 'run the gate steps in order and write the report', toolUses: [] }
// The two tool result phrases the harness writes when a Bash command runs on in the background (copied from transcripts).
const MOVED = 'Command was moved to the background (ID: bbs8fwodu) after running for 180s. Output is being written to: /tmp/tasks/bbs8fwodu.output. You will be notified when it completes.'
const RUN_IN_BG = 'Command running in background with ID: baqpb9mzy. Output is being written to: /tmp/tasks/baqpb9mzy.output. You will be notified when it completes.'
const WAITING = 'Step 1 is still running in the background; I end this turn and continue when its completion notice arrives.'
const bashRow = (id: string, result: string): SessionMessage => ({ role: 'assistant', text: '', toolUses: [{ tool_use_id: id, tool: 'Bash', input: { command: 'npm test' }, text: result }] })
const SELF = { id: AGENT, type: 'subagent', status: 'running', description: 'landing gate', agent_type: 'cheap-worker' }
const shell = (id: string, status = 'running') => ({ id, type: 'shell', status, description: 'npm test', command: 'npm test' })
const HELD = 'The review of your turn has findings, BLOCKERS among them'
const PAUSED_LINE = 'ended this turn while background work it started is still running'
const NOT_HELD = 'so it was not held: these findings are for its parent'
const blockOf = (r: unknown) => (r as { block?: string } | undefined)?.block ?? null

// One SubagentStop over these rows with this background list (undefined = the event carries none); resolves to its block.
async function stopWith($: Engine, seen: Rig, rows: SessionMessage[], tasks: unknown[] | undefined, message = WAITING): Promise<string | null> {
  seen.agentRows = rows
  const e = { ...AGENT_STOP, last_assistant_message: message, ...(tasks === undefined ? {} : { background_tasks: tasks }) }
  return blockOf(await $.classic.SubagentStop(e as Parameters<Engine['classic']['SubagentStop']>[0]))
}

test('#36: a stop while its own moved-to-background command runs is reviewed but not held; the parent gets the report; the stop after it resumes is held as usual', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const paused = [FIRST, bashRow('t1', MOVED), { role: 'assistant' as const, text: WAITING, toolUses: [] }]
  expect(await stopWith($, seen, paused, [SELF, shell('bbs8fwodu')])).toBe(null)
  expect(seen.completePrompts.length).toBe(1)
  const prompt = seen.completePrompts[0]?.prompt ?? ''
  expect(prompt).toContain(`The agent ${PAUSED_LINE} (shell bbs8fwodu: npm test).`)
  expect(prompt).toContain('ending the turn to wait for that work is not a finding')
  const context = (await submit($, seen)).join('\n')
  expect(context).toContain(NOT_HELD)
  // Issue #38 (orchestrator decision 2026-12-17): the parent gets the verdict and the findings, with the path of the whole report.
  expect(context).toContain(BLOCK_REPORT.split('\n').slice(0, 2).join('\n'))
  expect(context).toContain('\nfull report: ')
  // The work ended and the agent resumed: its new stop is reviewed again and, with no live work of its own, held.
  const resumed = [...paused, { role: 'user' as const, text: 'task bbs8fwodu completed', toolUses: [] }, bashRow('t2', 'exit 0'), { role: 'assistant' as const, text: 'report written', toolUses: [] }]
  expect(await stopWith($, seen, resumed, [SELF], 'report written') ?? '').toContain(HELD)
  expect(seen.completePrompts.length).toBe(2)
  expect(seen.completePrompts[1]?.prompt ?? '').not.toContain(PAUSED_LINE)
})

test('#36: a command started with run_in_background counts as the agent own work too', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  expect(await stopWith($, seen, [FIRST, bashRow('t1', RUN_IN_BG)], [SELF, shell('baqpb9mzy', 'pending')])).toBe(null)
  expect(seen.completePrompts[0]?.prompt ?? '').toContain(`The agent ${PAUSED_LINE} (shell baqpb9mzy: npm test).`)
})

// Issue #36, one-shot: each background task of the agent's own exempts ONE stop. Up to commit b026948d an agent that left its
// own long-lived task running (a dev server, a watcher) was exempted at every later stop, its last one included, so a BLOCKER
// never held it. The agent's turn.complete is fired between two stops, as live: each resumed run of an agent is a new turn of
// its loop, and the recorded ids must outlive it. These three tests fail on the b026948d code (it exempted the later stop).
const DEV = 'Command running in background with ID: bdevsrv01. Output is being written to: /tmp/tasks/bdevsrv01.output. You will be notified when it completes.'
const WATCH = 'Command running in background with ID: bwatch002. Output is being written to: /tmp/tasks/bwatch002.output. You will be notified when it completes.'
const said = (text: string): SessionMessage => ({ role: 'assistant', text, toolUses: [] })
const resumedBy = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const runEnds = ($: Engine, n: number) => $.turn.complete({ turnId: `${AGENT}-run-${n}`, answer: '', durationMs: 1, isAborted: false, reason: 'answer', agentId: AGENT })

test('#36 one-shot: a later stop while only the same own task still runs is reviewed and held as usual', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const first = [FIRST, bashRow('t1', DEV), said(WAITING)]
  expect(await stopWith($, seen, first, [SELF, shell('bdevsrv01')])).toBe(null)
  expect(seen.completePrompts[0]?.prompt ?? '').toContain(`The agent ${PAUSED_LINE} (shell bdevsrv01: npm test).`)
  await runEnds($, 1)
  // A message resumed it; the dev server still runs and the agent stops again with a BLOCKER: its exemption is spent.
  const second = [...first, resumedBy('go on'), bashRow('t2', 'exit 0'), said('done')]
  expect(await stopWith($, seen, second, [SELF, shell('bdevsrv01')], 'done') ?? '').toContain(HELD)
  expect(seen.completePrompts.length).toBe(2)
  expect(seen.completePrompts[1]?.prompt ?? '').not.toContain(PAUSED_LINE)
})

test('#36 one-shot: a waiting stop that passed spends the exemption too, so a later BLOCKER on the same work is held', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: PASS_REPORT, outputTokens: 100 }
  const first = [FIRST, bashRow('t1', DEV), said(WAITING)]
  expect(await stopWith($, seen, first, [SELF, shell('bdevsrv01')])).toBe(null)
  expect(seen.completePrompts[0]?.prompt ?? '').toContain(PAUSED_LINE)
  await runEnds($, 1)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const second = [...first, resumedBy('go on'), bashRow('t2', 'exit 0'), said('done')]
  expect(await stopWith($, seen, second, [SELF, shell('bdevsrv01')], 'done') ?? '').toContain(HELD)
})

test('#36 one-shot: a stop with a new own task still running is exempted again, then held once every live id is spent', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const first = [FIRST, bashRow('t1', DEV), said(WAITING)]
  expect(await stopWith($, seen, first, [SELF, shell('bdevsrv01')])).toBe(null)
  await submit($, seen)
  await runEnds($, 1)
  // Resumed, it starts a watcher and waits on it: bwatch002 is new, so this stop is exempted and the reviewer is told of both.
  const second = [...first, resumedBy('go on'), bashRow('t2', WATCH), said('the watcher runs; I wait for it')]
  expect(await stopWith($, seen, second, [SELF, shell('bdevsrv01'), shell('bwatch002')], 'the watcher runs; I wait for it')).toBe(null)
  expect(seen.completePrompts.length).toBe(2)
  expect(seen.completePrompts[1]?.prompt ?? '').toContain(`The agent ${PAUSED_LINE} (shell bdevsrv01: npm test; shell bwatch002: npm test).`)
  expect((await submit($, seen)).join('\n')).toContain(NOT_HELD)
  await runEnds($, 2)
  // Resumed again with both still running: every live id is spent, so the BLOCKER holds it.
  const third = [...second, resumedBy('go on'), bashRow('t3', 'exit 0'), said('done')]
  expect(await stopWith($, seen, third, [SELF, shell('bdevsrv01'), shell('bwatch002')], 'done') ?? '').toContain(HELD)
  expect(seen.completePrompts.length).toBe(3)
  expect(seen.completePrompts[2]?.prompt ?? '').not.toContain(PAUSED_LINE)
})

// Issue #36, two own tasks started together (the known limit of commit c9113ca8): the first stop records both ids, the
// harness resumes the agent when ONE ends, and the agent stops again to wait for the other. Up to 0.9.0 that stop was held,
// because both ids were spent, which brought back the polling of issue #36. Now a stop is paused again when one of the
// agent's own tasks that was live at its previous reviewed stop has ended since (the harness resumed it for that) and
// another still runs. The first test fails on the 0.9.0 code; the control passes on both. A dev server alone never ends, so
// it grants no second pause (tests above).
const TASK_A = 'Command running in background with ID: btaskaaa1. Output is being written to: /tmp/tasks/btaskaaa1.output. You will be notified when it completes.'
const TASK_B = 'Command running in background with ID: btaskbbb2. Output is being written to: /tmp/tasks/btaskbbb2.output. You will be notified when it completes.'

test('#36 two tasks: when one of two own tasks ends and the agent waits again on the other, that stop is not held either', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const first = [FIRST, bashRow('t1', TASK_A), bashRow('t2', TASK_B), said(WAITING)]
  expect(await stopWith($, seen, first, [SELF, shell('btaskaaa1'), shell('btaskbbb2')])).toBe(null)
  await runEnds($, 1)
  // The harness resumed the agent because btaskaaa1 ended; it reads that output and waits again on btaskbbb2.
  const second = [...first, resumedBy('task btaskaaa1 completed'), bashRow('t3', 'read A: exit 0'), said('A is done; I wait for B')]
  expect(await stopWith($, seen, second, [SELF, shell('btaskaaa1', 'completed'), shell('btaskbbb2')], 'A is done; I wait for B')).toBe(null)
  expect(seen.completePrompts[1]?.prompt ?? '').toContain(`The agent ${PAUSED_LINE} (shell btaskbbb2: npm test).`)
  await runEnds($, 2)
  // B ended too: no own work is live, so this stop is held as usual.
  const third = [...second, resumedBy('task btaskbbb2 completed'), bashRow('t4', 'read B: exit 0'), said('done')]
  expect(await stopWith($, seen, third, [SELF], 'done') ?? '').toContain(HELD)
  expect(seen.completePrompts.length).toBe(3)
})

test('control #36 two tasks: a message that resumes the agent while both own tasks still run gives no second pause', async ($, on) => {
  const seen = rig(on, null)
  seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
  const first = [FIRST, bashRow('t1', TASK_A), bashRow('t2', TASK_B), said(WAITING)]
  expect(await stopWith($, seen, first, [SELF, shell('btaskaaa1'), shell('btaskbbb2')])).toBe(null)
  await runEnds($, 1)
  const second = [...first, resumedBy('go on'), bashRow('t3', 'exit 0'), said('done')]
  expect(await stopWith($, seen, second, [SELF, shell('btaskaaa1'), shell('btaskbbb2')], 'done') ?? '').toContain(HELD)
})

// Controls: the agent is held exactly as before when no live background work of ITS OWN is in the event's list.
const CONTROLS: [string, unknown[] | undefined][] = [
  ['no background_tasks field', undefined],
  ['an empty list', []],
  ['only the stopping agent itself (always listed while it runs)', [SELF]],
  ['a live shell the agent never started (a sibling or the main thread)', [SELF, shell('bzzzzzzzz')]],
  ['its own shell, already completed', [SELF, shell('bbs8fwodu', 'completed')]],
]
for (const [name, tasks] of CONTROLS) {
  test(`control #36: ${name}: the stop is held as before`, async ($, on) => {
    const seen = rig(on, null)
    seen.completeAnswer = { text: BLOCK_REPORT, outputTokens: 100 }
    // The second result announces the agent's own id the way a launch does: the agent itself still never counts as its own work.
    expect(await stopWith($, seen, [FIRST, bashRow('t1', MOVED), bashRow('t0', `Command running in background with ID: ${AGENT}.`)], tasks) ?? '').toContain(HELD)
    expect(seen.completePrompts[0]?.prompt ?? '').not.toContain(PAUSED_LINE)
  })
}

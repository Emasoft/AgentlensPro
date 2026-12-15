import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { scanTranscriptLines, decideGate, workerWriteDetail } from '../cli/reviewGate'

// gh#39: a worker write already returned AND reviewed must not re-arm the gate at every later
// notification of the same worker. Covered only when an earlier return of THAT worker is followed by a
// credited REVIEW fork in the same main-transcript turn, and the write's timestamp is at or before that
// return. Every unknown (no timestamp, no main transcript) still demands the review.
suite('reviewGate — a reviewed worker write does not re-arm at a later notification (gh#39)', () => {
  const CWD = '/repo'
  const T1 = '2026-12-01T10:00:00.000Z'
  const T2 = '2026-12-01T10:01:00.000Z'
  const TR = '2026-12-01T10:02:00.000Z'
  const T3 = '2026-12-01T10:03:00.000Z'
  const T4 = '2026-12-01T10:04:00.000Z'
  const ms = (t: string): number => Date.parse(t)
  const notification = (toolUseId: string, taskId = 'task1'): string =>
    `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>completed</status>\n</task-notification>`
  const enqueue = (toolUseId: string, timestamp: string, taskId?: string): string =>
    JSON.stringify({ type: 'queue-operation', operation: 'enqueue', timestamp, content: notification(toolUseId, taskId) })
  const turnStart = (timestamp: string): string =>
    JSON.stringify({ type: 'user', turnPosition: {}, timestamp, message: { content: 'a turn starts' } })
  const reviewSpawn = (timestamp: string): string =>
    JSON.stringify({ type: 'assistant', timestamp, message: { content: [{ type: 'tool_use', name: 'Agent', input: { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nreview it' } }] } })
  const workerEdit = (file: string, timestamp?: string): string =>
    JSON.stringify({ type: 'assistant', isSidechain: true, ...(timestamp === undefined ? {} : { timestamp }), message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: `/repo/src/${file}` } }] } })

  // `<dir>/main.jsonl` plus `<dir>/main/subagents/agent-w.{meta.json,jsonl}`, as the harness lays them out.
  const withSession = (main: string[], worker: string[], run: (transcript: string) => void): void => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-gh39-'))
    try {
      const subagents = path.join(dir, 'main', 'subagents')
      fs.mkdirSync(subagents, { recursive: true })
      fs.writeFileSync(path.join(subagents, 'agent-w.meta.json'), JSON.stringify({ toolUseId: 'toolu_W', agentType: 'fast-worker' }))
      fs.writeFileSync(path.join(subagents, 'agent-w.jsonl'), worker.join('\n') + '\n')
      const transcript = path.join(dir, 'main.jsonl')
      fs.writeFileSync(transcript, main.join('\n') + '\n')
      run(transcript)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  const editA = 'transcript fast-worker (w), writer unknown: Edit a.ts'

  test('a write returned and reviewed in an earlier turn does not arm the later notification', () => {
    const main = [enqueue('toolu_W', T2), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), null)
      // The same, through the scan of the current turn, as the main gate runs it.
      const scan = scanTranscriptLines(main.slice(3), CWD, undefined, (id, task, at) => workerWriteDetail(t, id, CWD, task, at))
      assert.strictEqual(scan.work, null)
      assert.strictEqual(decideGate(scan), null)
    })
  })

  test('a write made after the reviewed return is still reported, and only that one', () => {
    const main = [enqueue('toolu_W', T2), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1), workerEdit('b.ts', T3)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), 'transcript fast-worker (w), writer unknown: Edit b.ts')
    })
  })

  test('an earlier return with no REVIEW after it covers nothing', () => {
    const main = [enqueue('toolu_W', T2), turnStart(T2), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('a REVIEW before the earlier return covers nothing', () => {
    const main = [turnStart(T1), reviewSpawn(T1), enqueue('toolu_W', T2), turnStart(T2), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('another worker\'s reviewed return covers nothing', () => {
    const main = [enqueue('toolu_OTHER', T2), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('a write without a timestamp, or a return without one, is still reported', () => {
    const main = [enqueue('toolu_W', T2), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts')], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD), editA)
    })
  })

  test('a floor between the earlier return and the REVIEW covers nothing', () => {
    const interrupt = JSON.stringify({ type: 'user', timestamp: TR, message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
    const main = [enqueue('toolu_W', T2), turnStart(T2), interrupt, reviewSpawn(TR), enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('a REVIEW spawn the gate does not credit (isolated) covers nothing', () => {
    const isolated = JSON.stringify({ type: 'assistant', timestamp: TR, message: { content: [{ type: 'tool_use', name: 'Agent', input: { subagent_type: 'fork', isolation: 'worktree', prompt: 'ROLE: REVIEW\nreview it' } }] } })
    const main = [enqueue('toolu_W', T2), turnStart(T2), isolated, enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })
  test('the current return itself never counts as the earlier, reviewed one', () => {
    const main = [enqueue('toolu_W', T4), turnStart(T4), reviewSpawn(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('a reviewed return with the same spawn id but another task id covers nothing', () => {
    // Two sidecars share the spawn tool_use id: the reviewed earlier return is task v, the current one task w.
    const main = [enqueue('toolu_W', T2, 'v'), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4, 'w'), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      const subagents = path.join(path.dirname(t), 'main', 'subagents')
      fs.writeFileSync(path.join(subagents, 'agent-v.meta.json'), JSON.stringify({ toolUseId: 'toolu_W', agentType: 'fast-worker' }))
      fs.writeFileSync(path.join(subagents, 'agent-v.jsonl'), '')
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, 'w', ms(T4)), editA)
    })
    // Control: the same task id on both returns still covers the write.
    const same = [enqueue('toolu_W', T2, 'w'), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4, 'w'), turnStart(T4)]
    withSession(same, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, 'w', ms(T4)), null)
    })
  })

  test('a REVIEW spawn refused before it ran covers nothing', () => {
    const refusedSpawn = JSON.stringify({ type: 'assistant', timestamp: TR, message: { content: [{ type: 'tool_use', id: 'toolu_R', name: 'Agent', input: { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nreview it' } }] } })
    const refusal = JSON.stringify({ type: 'user', timestamp: TR, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_R', is_error: true, content: 'PreToolUse:Agent hook error: denied' }] } })
    const main = [enqueue('toolu_W', T2), turnStart(T2), refusedSpawn, refusal, enqueue('toolu_W', T4), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, undefined, ms(T4)), editA)
    })
  })

  test('a REVIEW spawn refused by a PreToolUse hook credits no review role (issue 39)', () => {
    const refusedSpawn = JSON.stringify({ type: 'assistant', timestamp: TR, message: { content: [{ type: 'tool_use', id: 'toolu_R', name: 'Agent', input: { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nx' } }] } })
    const refusal = JSON.stringify({ type: 'user', timestamp: TR, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_R', is_error: true, content: 'PreToolUse:Agent hook error: denied' }] } })
    const result = scanTranscriptLines([refusedSpawn, refusal])
    assert.strictEqual(result.roles.review, -1)
    assert.strictEqual(scanTranscriptLines([refusedSpawn]).roles.review, 0)
  })

  test('a reviewed return covers nothing when the sidecars are only candidates by spawn id', () => {
    // Task x has no sidecar, so sidecars w and v (both spawn toolu_W) are candidates and both wrote.
    const main = [enqueue('toolu_W', T2, 'x'), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4, 'x'), turnStart(T4)]
    withSession(main, [workerEdit('a.ts', T1)], (t) => {
      const subagents = path.join(path.dirname(t), 'main', 'subagents')
      fs.writeFileSync(path.join(subagents, 'agent-v.meta.json'), JSON.stringify({ toolUseId: 'toolu_W', agentType: 'fast-worker' }))
      fs.writeFileSync(path.join(subagents, 'agent-v.jsonl'), workerEdit('b.ts', T1) + '\n')
      const detail = workerWriteDetail(t, 'toolu_W', CWD, 'x', ms(T4))
      assert.ok(detail !== null && detail.includes('Edit a.ts') && detail.includes('Edit b.ts'), String(detail))
    })
  })

  // Task w's sidecar exists but is not confirmed (its spawn id differs), so w and v (spawn toolu_W) are both selected.
  const unconfirmedW = (t: string, vLines: string): void => {
    const subagents = path.join(path.dirname(t), 'main', 'subagents')
    fs.writeFileSync(path.join(subagents, 'agent-w.meta.json'), JSON.stringify({ toolUseId: 'toolu_X', agentType: 'fast-worker' }))
    fs.writeFileSync(path.join(subagents, 'agent-v.meta.json'), JSON.stringify({ toolUseId: 'toolu_W', agentType: 'fast-worker' }))
    fs.writeFileSync(path.join(subagents, 'agent-v.jsonl'), vLines)
  }
  const reviewedW = [enqueue('toolu_W', T2, 'w'), turnStart(T2), reviewSpawn(TR), enqueue('toolu_W', T4, 'w'), turnStart(T4)]

  test('a clean candidate sidecar does not void the coverage of the returning task\'s sidecar', () => {
    withSession(reviewedW, [workerEdit('a.ts', T1)], (t) => {
      unconfirmedW(t, '')
      assert.strictEqual(workerWriteDetail(t, 'toolu_W', CWD, 'w', ms(T4)), null)
    })
  })

  test('a reviewed return never hides the writes of another sidecar sharing its spawn id', () => {
    // v's transcript may have been unreadable at the reviewed return T2, so its T1 write was never reported.
    withSession(reviewedW, [], (t) => {
      unconfirmedW(t, workerEdit('b.ts', T1) + '\n')
      const detail = workerWriteDetail(t, 'toolu_W', CWD, 'w', ms(T4))
      assert.ok(detail !== null && detail.includes('Edit b.ts'), String(detail))
    })
  })
})

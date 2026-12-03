import * as assert from 'assert'
import { commandWriteReason, commandActions, toolUseActions, isDesignPath, isNeverGatedTarget, reviewNeverGatedTarget, reviewWriteReason } from '../cli/reviewGateTriggers'
import { scanTranscriptLines, decideGate } from '../cli/reviewGate'

// TRDD-IB3SE3R5 (design-folder rule, owner 2026-11-29): a write into a design/ tree is work, class 'design', and never a chore.
// The three trees: PROJECT design/, LOCAL .claude/local/design/, the janitor's USER design/. Paths use /proj (no real username).
const CWD = '/proj'
const JANITOR_DESIGN = '/Users/name/.claude/plugins/data/ai-maestro-janitor-ai-maestro-plugins/design/tasks/TRDD-x.md'

suite('TRDD-IB3SE3R5 draft class: writes under a design_dev/ folder are never work', () => {
  const turnOf = (...blocks: unknown[]): string[] => [
    JSON.stringify({ type: 'user', message: { role: 'user', content: 'draft it' } }),
    ...blocks.map((b) => JSON.stringify({ type: 'assistant', message: { content: [b] } })),
  ]
  const write = (file_path: string) => ({ type: 'tool_use', id: 'w' + Math.random().toString(36).slice(2), name: 'Write', input: { file_path, content: 'x' } })
  const bash = (command: string) => ({ type: 'tool_use', id: 'b' + Math.random().toString(36).slice(2), name: 'Bash', input: { command } })

  test('a turn whose only write is design_dev/button-v2.css reports work null, class draft, no demand', () => {
    const scan = scanTranscriptLines(turnOf(write('/proj/design_dev/button-v2.css')), CWD)
    assert.strictEqual(scan.work, null)
    assert.strictEqual(scan.decision, null)
    assert.strictEqual(decideGate(scan), null)
    assert.deepStrictEqual(scan.actions, [{ tool: 'Write', argv: ['/proj/design_dev/button-v2.css'], target: { path: '/proj/design_dev/button-v2.css' }, class: 'draft' }])
  })

  test('a design_dev folder at any depth, and the Bash write shapes, are drafts too', () => {
    assert.deepStrictEqual(toolUseActions({ name: 'Edit', input: { file_path: '/proj/src/ui/design_dev/x.css' } }, CWD).map((a) => a.class), ['draft'])
    for (const cmd of ['fastedit create design_dev/button-v2.css --content x', 'echo x > design_dev/a.css', 'echo x >> src/ui/design_dev/a.css', 'cp a.css design_dev/b.css', 'tee design_dev/c.css']) {
      assert.strictEqual(reviewWriteReason(cmd, CWD), null, cmd) // the scanner's view (a nested design_dev is scratch only here)
      assert.deepStrictEqual(commandActions(cmd, CWD).map((a) => a.class), ['draft'], cmd)
    }
    const scan = scanTranscriptLines(turnOf(bash('fastedit create design_dev/button-v2.css --content x'), bash('echo y > design_dev/a.css')), CWD)
    assert.strictEqual(scan.work, null)
    assert.strictEqual(decideGate(scan), null)
  })

  test('a nested design_dev/ is scratch ONLY for the review scanner; the delegate and review-loop gates keep gating it', () => {
    assert.strictEqual(isNeverGatedTarget('/proj/src/ui/design_dev/x.css', CWD), false)
    assert.strictEqual(reviewNeverGatedTarget('/proj/src/ui/design_dev/x.css', CWD), true)
    assert.strictEqual(commandWriteReason('echo x > src/ui/design_dev/x.css', CWD), 'redirect into src/ui/design_dev/x.css')
    assert.strictEqual(reviewWriteReason('echo x > src/ui/design_dev/x.css', CWD), null)
    assert.strictEqual(isNeverGatedTarget('/proj/design_dev/x.css', CWD), true) // the top-level one was always scratch ([a-z]+_dev)
  })

  test('design_dev is not the design tree, and the LOCAL design folder stays class design (work)', () => {
    assert.strictEqual(isDesignPath('design_dev/button-v2.css', CWD), false)
    assert.strictEqual(isDesignPath('.claude/local/design/tasks/x.md', CWD), true)
    assert.deepStrictEqual(toolUseActions({ name: 'Write', input: { file_path: '/proj/.claude/local/design/x.md' } }, CWD).map((a) => a.class), ['design'])
    const scan = scanTranscriptLines(turnOf(write('/proj/.claude/local/design/x.md')), CWD)
    assert.notStrictEqual(scan.work, null)
    assert.strictEqual(decideGate(scan), 'review')
    assert.deepStrictEqual(scan.actions.map((a) => a.class), ['design'])
  })
})

suite('TRDD-IB3SE3R5 design class: writes into a design tree', () => {
  const DESIGN_WRITES: [string, string][] = [
    ['trddgrep move ABCD1234 complete', 'trddgrep move'],                                   // an archival move
    ['trddgrep move ABCD1234 completed', 'trddgrep move'],
    ['trddgrep new --title X --task-type feature', 'trddgrep new'],
    ['trddgrep set ABCD1234 status done', 'trddgrep set'],
    ['trddgrep append ABCD1234 H l', 'trddgrep append'],
    ['trddgrep check-box ABCD1234 2', 'trddgrep check-box'],
    ['trddgrep edit ABCD1234 --expect a --replace b', 'trddgrep edit'],
    ['trddgrep fix ABCD1234', 'trddgrep fix'],
    ['trddgrep index-verify --repair', 'trddgrep index-verify --repair'],
    ['prrdgrep edit 12 --expect a --replace b', 'prrdgrep edit'],
    ['specgrep edit 3 --expect a --replace b', 'specgrep edit'],
    ['prrdgrep init --scope project', 'prrdgrep init'],
    ['specgrep init', 'specgrep init'],
    ['uv run /x/scripts/prrd-edit.py --user G1.1 text', 'prrd-edit.py'],
    ['fastedit edit design/tasks/x.md --replace H --snippet y', 'fastedit edit'],
    ['fastedit edit /proj/design/specs/s.md --replace H --snippet y', 'fastedit edit'],
    ['fastedit create .claude/local/design/tasks/y.md --content z', 'fastedit create'],
    ['fastedit edit ' + JANITOR_DESIGN + ' --replace H --snippet y', 'fastedit edit'],
    ['git mv design/proposals/a.md design/tasks/a.md', 'git mv'],
    ['git rm design/tasks/a.md', 'git rm'],
    ['mv design/a.md design/b.md', 'mv design/b.md'],
    ['echo x > design/tasks/a.md', 'redirect into design/tasks/a.md'],
  ]
  test('each is work (a reason), class design, never a chore', () => {
    for (const [cmd, reason] of DESIGN_WRITES) {
      assert.strictEqual(commandWriteReason(cmd, CWD), reason, cmd)
      const actions = commandActions(cmd, CWD)
      assert.ok(actions.length >= 1, cmd)
      assert.ok(actions.every((a) => a.class === 'design'), cmd + ' -> ' + actions.map((a) => a.class).join(','))
      assert.ok(actions.every((a) => a.class !== 'chore'), cmd)
    }
  })

  test('the read verbs of the design tools are not actions; a path merely named design elsewhere is not a design tree', () => {
    for (const cmd of ['trddgrep', 'trddgrep show ABCD1234', 'trddgrep next', 'trddgrep index-verify', 'prrdgrep show 1', 'prrdgrep lint', 'specgrep show 1']) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
      assert.deepStrictEqual(commandActions(cmd, CWD), [], cmd)
    }
    assert.deepStrictEqual(commandActions('fastedit edit src/design/x.ts --replace f --snippet y', CWD).map((a) => a.class), ['work'])
    assert.deepStrictEqual(commandActions('git mv src/a.ts src/b.ts', CWD).map((a) => a.class), ['work'])
    assert.strictEqual(isDesignPath('src/design/x.ts', CWD), false)
    assert.strictEqual(isDesignPath('./design/tasks/x.md', CWD), true)
    assert.strictEqual(isDesignPath('/other/design/x.md', CWD), false)
  })

  test('targets: the card, field and value of a trddgrep move; the record of a prrdgrep edit', () => {
    assert.deepStrictEqual(commandActions('trddgrep move TRDD-abcd1234 complete', CWD)[0].target, { card: 'ABCD1234', field: 'column', value: 'complete' })
    assert.deepStrictEqual(commandActions('prrdgrep edit 12 --expect a --replace b', CWD)[0].target, { card: '12', field: 'edit', value: 'b' })
    assert.deepStrictEqual(commandActions('prrdgrep init --scope project', CWD)[0].target, { field: 'init', value: '' })
  })

  test('the Edit / Write tools on a design path are class design; on source they stay work', () => {
    assert.deepStrictEqual(toolUseActions({ name: 'Edit', input: { file_path: '/proj/design/tasks/x.md' } }, CWD).map((a) => a.class), ['design'])
    assert.deepStrictEqual(toolUseActions({ name: 'Write', input: { file_path: JANITOR_DESIGN } }, CWD).map((a) => a.class), ['design'])
    assert.deepStrictEqual(toolUseActions({ name: 'Edit', input: { file_path: '/proj/src/a.ts' } }, CWD).map((a) => a.class), ['work'])
  })

  test('a turn whose only action is a design write is reviewed', () => {
    const lines = [
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'archive it' } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'trddgrep move ABCD1234 complete' } }] } }),
    ]
    const scan = scanTranscriptLines(lines, CWD)
    assert.strictEqual(decideGate(scan), 'review')
    assert.deepStrictEqual(scan.actions.map((a) => a.class), ['design'])
  })
})

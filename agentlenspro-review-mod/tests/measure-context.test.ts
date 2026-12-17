// Tests of issue #46: a MEASURE row about git hooks came from the measurement runner, where the host runs git with repo hooks
// off (types: `$.process.run` "Git runs with repo hooks off"), so a hook-path lookup there gave "fatal: Invalid path
// '/dev/null/pre-commit'" while the same lookup in a normal shell named the configured hook. Nothing told the judge that the
// two contexts differ, so a runner fact could stand as proof about the normal commit context. Now every git row that names a
// hook carries a CONTEXT line, the plan step is told not to settle the normal commit context with git's own answer, and the
// judge is told to rate a claim about the normal commit context from such a row unmeasurable. No process restriction is
// loosened: the git allowlist is unchanged (git config stays refused). The first two tests fail on the 0.9.0 code.
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import { ENVELOPE, PASS_REPORT, rig } from './rig'
import type { Rig } from './rig'

const CONTEXT_LINE = 'CONTEXT: measurement runner. The host runs git here with repo hooks off, so this output shows that runner, not the hooks a normal commit runs'
const JUDGE_RULE = 'A row with a CONTEXT: measurement runner line shows the runner only: never judge from it a claim about the normal commit context'
const PLAN_RULE = 'The harness runs git with repo hooks off'

function plan(argv: string[]): string {
  return JSON.stringify([{ assumption: 'the pre-commit hook a normal commit runs is .githooks/pre-commit', argv, expect: 'the hook path' }])
}
async function measuredStop($: Engine, seen: Rig): Promise<{ planPrompt: string; judgePrompt: string }> {
  seen.stopHasWork = true
  await $.classic.UserPromptSubmit({ ...ENVELOPE, prompt: 'set up the pre-commit hook' })
  await $.classic.Stop({ ...ENVELOPE, stop_hook_active: false, last_assistant_message: 'the pre-commit hook now runs on every commit' })
  return {
    planPrompt: seen.forkPrompts.find((p) => p.includes('ROLE: MEASURE (step 1 of 2: plan)')) ?? '',
    judgePrompt: seen.forkPrompts.find((p) => p.includes('ROLE: MEASURE (step 2 of 2: verdicts)')) ?? '',
  }
}

test('#46: a git row about a hook path carries the runner CONTEXT line, and the judge may not take it as proof of the normal commit context', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.measureText = plan(['git', '-C', '/repo', 'rev-parse', '--git-path', 'hooks/pre-commit'])
  const { judgePrompt } = await measuredStop($, seen)
  expect(judgePrompt).toContain(CONTEXT_LINE)
  expect(judgePrompt).toContain(JUDGE_RULE)
})

test('#46: the plan step is told that git runs with repo hooks off', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  const { planPrompt } = await measuredStop($, seen)
  expect(planPrompt).toContain(PLAN_RULE)
})

test('control #46: a git row that names no hook carries no CONTEXT line, and git config stays refused', async ($, on) => {
  const seen = rig(on, PASS_REPORT)
  seen.measureText = JSON.stringify([
    { assumption: 'the last commit touched src/b.ts', argv: ['git', '-C', '/repo', 'log', '-1', '--stat'], expect: 'src/b.ts' },
    { assumption: 'core.hooksPath is .githooks', argv: ['git', '-C', '/repo', 'config', '--get', 'core.hooksPath'], expect: '.githooks' },
  ])
  const { judgePrompt } = await measuredStop($, seen)
  const rows = judgePrompt.split('ASSUMPTION: ')
  expect(rows.find((r) => r.startsWith('the last commit')) ?? '').not.toContain('CONTEXT: measurement runner')
  expect(rows.find((r) => r.startsWith('core.hooksPath')) ?? '').toContain('OBSERVED: NOT RUN — git config is not a read-only subcommand')
})

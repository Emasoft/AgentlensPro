// verifyCommit.test.ts — the classifyStage formula of `agentlenspro verify-commit` (TRDD-SVCUAPES).
//
// The verb's whole point is telling HARNESS failures from COMMIT failures, so the formula is tested
// directly: no worktree, no spawn, no package manager. The CLI shell around it only records what
// this function decides.
import * as assert from 'assert'
import { classifyStage } from '../cli/verifyCommitCli'

suite('verify-commit: classifyStage', () => {
  const facts = (buildOutputPresent: boolean, toolPresent: boolean) => ({ buildOutputPresent, toolPresent })

  test('a tests failure with NO build output is HARNESS — nothing was built to test', () => {
    assert.strictEqual(classifyStage('tests', 1, facts(false, true)), 'HARNESS')
  })

  test('a tests failure WITH build output is COMMIT', () => {
    assert.strictEqual(classifyStage('tests', 1, facts(true, true)), 'COMMIT')
  })

  test('a tsc failure with NO tsc binary is HARNESS', () => {
    assert.strictEqual(classifyStage('tsc', 1, facts(true, false)), 'HARNESS')
  })

  test('a tsc failure with the tsc binary present is COMMIT', () => {
    assert.strictEqual(classifyStage('tsc', 1, facts(true, true)), 'COMMIT')
  })

  test('an install failure is HARNESS', () => {
    assert.strictEqual(classifyStage('install', 1, facts(false, false)), 'HARNESS')
  })

  test('any stage exiting 0 is PASS', () => {
    for (const stage of ['worktree', 'install', 'build', 'tsc', 'tests']) {
      assert.strictEqual(classifyStage(stage, 0, facts(false, false)), 'PASS', stage)
    }
  })
})

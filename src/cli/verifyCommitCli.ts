// src/cli/verifyCommitCli.ts — `agentlenspro verify-commit <ref>`: does this commit stand alone?
//
// One ref is checked out into an ISOLATED git worktree and the REAL pipeline runs there: install,
// build, tsc, tests. The point of the verb is not the run, it is the CLASSIFICATION of each failing
// stage: HARNESS (the environment could not do its job) vs COMMIT (the environment worked and the
// commit failed). Without that split a red run says nothing about whose fault it is, and a machine
// with no tsc binary looks exactly like a commit with a type error.
//
// DISK-ONLY, like last-compact: it runs git, a package manager, node, tsc and mocha, and calls no
// init() and no server — it must answer with the server down, which is exactly when a broken commit
// is worth checking out.
//
// THE WORKTREE GETS ITS OWN INSTALL, NEVER A SYMLINK to the main repo's node_modules: a pnpm
// dependency check walks the link and PURGES through it, deleting the developer's real install.

import { spawnSync } from 'child_process'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { EXIT, UsageError } from './cliErrors'
import { assertKnownFlags, flagValue } from './argHelpers'

export const VERIFY_COMMIT_USAGE = `agentlenspro verify-commit <ref> [flags]

Does this commit stand alone? Checks out <ref> in an ISOLATED git worktree and runs the real
pipeline there (install, build, tsc, tests), then classifies every failing stage as HARNESS (the
environment could not do its job) or COMMIT (the environment worked and the commit failed).
A test failure with no build output is not a broken commit: nothing was built to test, so the
fault is upstream of the commit.

Disk-only: no server, no init() -- it answers with the server down.

flags:
  --tests GREP         only run tests whose title matches GREP (mocha --grep)
  --project DIR        the repository to check out (default: the current directory)
  --keep               keep the worktree and its log even on a PASS

exit:
  0 = PASS (every stage green) - 2 = HARNESS (the environment failed) - 1 = COMMIT (the commit failed) - 64 = bad flags`

export type StageVerdict = 'PASS' | 'HARNESS' | 'COMMIT'

/** The one decision this verb exists for: whose fault is a failing stage?
 *
 *  exit 0 is PASS whatever the stage. install/build/worktree failures are the ENVIRONMENT's: a
 *  missing compiler, an unreachable registry or a repo that cannot be checked out says nothing
 *  about the commit. A tsc failure is the commit's ONLY when the binary was there to run; a test
 *  failure is the commit's ONLY when the build actually produced output to test. A missing binary
 *  is HARNESS, never COMMIT: `spawn ENOENT` and a real type error must not share a verdict.
 *
 *  Pure and exported so the unit test pins the formula itself, not the CLI shell around it. */
export function classifyStage(stage: string, code: number, facts: { buildOutputPresent: boolean; toolPresent: boolean }): StageVerdict {
  if (code === 0) return 'PASS'
  switch (stage) {
    case 'install':
    case 'build':
    case 'worktree':
      return 'HARNESS'
    case 'tsc':
      return facts.toolPresent ? 'COMMIT' : 'HARNESS'
    case 'tests':
      if (!facts.toolPresent || !facts.buildOutputPresent) return 'HARNESS'
      return 'COMMIT'
    default:
      return 'HARNESS'
  }
}

const KNOWN = new Set(['--tests', '--project', '--keep', '--help', '-h'])
const VALUED = new Set(['--tests', '--project'])

/** The first positional token, skipping flag values: `--project DIR` must never be read as the ref. */
function firstPositional(argv: string[]): string | undefined {
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (VALUED.has(a)) { i++; continue }
    if (a.startsWith('-')) continue
    return a
  }
  return undefined
}

function out(r: { stdout?: string | null; stderr?: string | null }): string {
  return `${r.stdout ?? ''}${r.stderr ?? ''}`
}

interface StageRun { stage: string; code: number; verdict: StageVerdict }

/** Print the final verdict line, decide the exit code, and clean up ONLY on PASS: a kept worktree is
 *  what lets a HARNESS/COMMIT verdict be investigated, so it is removed only when there is nothing
 *  to investigate (or --keep asked to keep it anyway).
 *  stdout stays the stage/verdict table alone; WHERE the kept worktree and log live is a diagnostic,
 *  so it goes to stderr (the same split as last-compact). */
function finish(runs: StageRun[], project: string, wt: string, tmp: string, logFile: string, keep: boolean): number {
  const failed = runs.find(r => r.verdict !== 'PASS')
  const verdict: StageVerdict = failed ? failed.verdict : 'PASS'
  console.log(`VERDICT: ${verdict}`)
  const code = verdict === 'PASS' ? EXIT.OK : verdict === 'HARNESS' ? EXIT.UNKNOWN : EXIT.ABORT
  if (verdict === 'PASS' && !keep) {
    // --force: the checkout is dirty by construction (install and build wrote into it).
    if (fs.existsSync(wt)) spawnSync('git', ['-C', project, 'worktree', 'remove', '--force', wt], { encoding: 'utf8' })
    fs.rmSync(tmp, { recursive: true, force: true })
  } else {
    if (fs.existsSync(wt)) console.error(`worktree kept: ${wt}`)
    console.error(`log kept: ${logFile}`)
  }
  return code
}

export async function runVerifyCommitCli(argv: string[]): Promise<number> {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(VERIFY_COMMIT_USAGE)
    return EXIT.OK
  }
  let project = process.cwd()
  let testsGrep: string | undefined
  let ref: string | undefined
  try {
    assertKnownFlags(argv, KNOWN, VALUED, 'agentlenspro verify-commit --help')
    project = path.resolve(flagValue(argv, '--project', 'a directory') ?? process.cwd())
    testsGrep = flagValue(argv, '--tests', 'a grep pattern')
    ref = firstPositional(argv)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    console.error(e.message)
    return EXIT.USAGE
  }
  const keep = argv.includes('--keep')
  if (!ref) {
    // A missing ref is a caller mistake, not a harness failure: exit 64, never a VERDICT line.
    console.error('verify-commit expects a ref: agentlenspro verify-commit <ref> [--tests GREP] [--project DIR] [--keep]')
    return EXIT.USAGE
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-commit-'))
  const wt = path.join(tmp, 'wt')
  const logFile = path.join(tmp, 'verify-commit.log')
  const runs: StageRun[] = []

  const record = (stage: string, code: number, facts: { buildOutputPresent: boolean; toolPresent: boolean }, output = ''): StageVerdict => {
    const verdict = classifyStage(stage, code, facts)
    const line = `stage=${stage} exit=${code} verdict=${verdict}`
    console.log(line)
    fs.appendFileSync(logFile, `${line}\n${output ? `${output}\n` : ''}`)
    runs.push({ stage, code, verdict })
    return verdict
  }

  // Resolve the ref to a COMMIT first: `worktree add` on a branch name or a tree would succeed and
  // then verify something that is not the commit the caller named.
  const rev = spawnSync('git', ['-C', project, 'rev-parse', '--verify', `${ref}^{commit}`], { encoding: 'utf8' })
  const sha = rev.status === 0 ? (rev.stdout ?? '').trim() : ''
  if (!sha) {
    record('worktree', rev.status ?? 1, { buildOutputPresent: false, toolPresent: false }, out(rev))
    return finish(runs, project, wt, tmp, logFile, keep)
  }

  const add = spawnSync('git', ['-C', project, 'worktree', 'add', '--detach', wt, sha], { encoding: 'utf8' })
  if (record('worktree', add.status ?? 1, { buildOutputPresent: false, toolPresent: false }, out(add)) !== 'PASS') {
    return finish(runs, project, wt, tmp, logFile, keep)
  }

  // WHY a real install and NEVER a symlink of the main repo's node_modules: pnpm's dependency check
  // walks the link and PURGES through it, wiping the developer's real install.
  const install = fs.existsSync(path.join(wt, 'pnpm-lock.yaml'))
    ? spawnSync('pnpm', ['install', '--frozen-lockfile'], { cwd: wt, encoding: 'utf8' })
    : spawnSync('npm', ['ci'], { cwd: wt, encoding: 'utf8' })
  if (record('install', install.status ?? 1, { buildOutputPresent: false, toolPresent: true }, out(install)) !== 'PASS') {
    return finish(runs, project, wt, tmp, logFile, keep)
  }

  const build = spawnSync('node', ['esbuild.js'], { cwd: wt, encoding: 'utf8' })
  const buildOutputPresent = fs.existsSync(path.join(wt, 'standalone', 'cli.js'))
  if (record('build', build.status ?? 1, { buildOutputPresent, toolPresent: true }, out(build)) !== 'PASS') {
    return finish(runs, project, wt, tmp, logFile, keep)
  }

  const tscBin = path.join(wt, 'node_modules', '.bin', 'tsc')
  const tscPresent = fs.existsSync(tscBin)
  const tsc = tscPresent
    ? spawnSync(tscBin, ['--noEmit'], { cwd: wt, encoding: 'utf8' })
    : { status: 127, stdout: '', stderr: `missing ${tscBin}` }
  if (record('tsc', tsc.status ?? 1, { buildOutputPresent, toolPresent: tscPresent }, out(tsc)) !== 'PASS') {
    return finish(runs, project, wt, tmp, logFile, keep)
  }

  const mochaBin = path.join(wt, 'node_modules', '.bin', 'mocha')
  const mochaPresent = fs.existsSync(mochaBin)
  const tests = mochaPresent
    ? spawnSync(mochaBin, testsGrep ? ['--grep', testsGrep] : [], { cwd: wt, encoding: 'utf8' })
    : { status: 127, stdout: '', stderr: `missing ${mochaBin}` }
  record('tests', tests.status ?? 1, { buildOutputPresent, toolPresent: mochaPresent }, out(tests))
  return finish(runs, project, wt, tmp, logFile, keep)
}

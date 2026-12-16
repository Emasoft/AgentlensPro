// The install heals itself at every CLI launch (TRDD-AGZ0XZKW). Everything here is REAL files in a temp HOME:
// real skill/agent copies, real hook registrations through safeConfigEdit, real telemetry env, real kill-switch
// flag (AGENTLENS_DATA_DIR points at the temp data dir, so the developer's ~/.agentlens and ~/.claude are never
// touched). Only the REPAIR RUNNER is injected where a test needs to count or order invocations — it never
// replaces the detection under test.
import * as assert from 'assert'
import * as crypto from 'crypto'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { AUTOSETUP_EXCLUDED_VERBS, LOCK_STALE_MS, RepairOutcome, Step, autoSetupOnServerStart, claudeCodePresent, detectDrift, ensureInstalled, firstFailedStep, forceInstallTelemetry, maybeAutoSetup } from '../cli/autoSetup'
import { EXIT } from '../cli/cliErrors'
import { ensureServer } from '../cli/serverControl'
import { runDisableCli, runEnableCli } from '../cli/disableCli'
import { FOREIGN_REASON, HOOK_PATH_VERBS, disableForForeignTelemetry, enableIfForeign, isAllAccountsStatus, killSwitchArmedForForeign } from '../cli/foreignTelemetry'
import { AGENT_NAMES, REVIEW_CMD, REVIEW_EVENTS, SKILL_NAMES, SUPERVISOR_CMD, SUPERVISOR_EVENTS, installAgents, installHooks, installReviewModDir, installSkills, parseOurCommand, skillFiles } from '../cli/hookInstall'
import { agentlensDisabled, armKillSwitch, disarmKillSwitch, killSwitchHalf, killSwitchPath, noRevivePath, overrideKillSwitchEnv } from '../cli/killSwitch'
import { beginLaunchNotices, endLaunchNotices, pushNotice, takeNotices } from '../cli/launchNotices'
import { DISPATCHED_VERBS, HOT_PATH_BUDGET_MS, cliMain } from '../cli/main'
import { Ctx, REPAIR_STEPS, StepResult, hookDriftList, hooksConverged, resolveCtx, runSetup } from '../cli/setup'
import { freePort } from './helpers/freePort'
import { makeFakeAlcore, spawnCliModule, stopChild, waitFor } from './helpers/fakeAlcore'
import { startMcpStub } from './helpers/mcpStub'
import { RULE_NAMES, enableAgentlensSurfaces, parkAgentlensSurfaces, restoreParkedSurfaces } from '../cli/surfaces'
import { TelemetryVerdictRow, ensureTelemetryConfig, ownedTelemetryKeys, rawBodiesHeldAbsent, telemetryVerdict } from '../telemetryConfig'
import { RAW_BODIES_KEY, effectiveBodiesDir } from '../captureConfig'

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..')
const MANAGED_FOREIGN = 'https://otel.corp.example/v1'
const quiet = (): void => { /* quiet */ }

interface Fx {
  home: string
  dataDir: string
  settingsPath: string
  skillsDir: string
  agentsDir: string
  markerPath: string
  managedPath: string
  pathEnv: string
  ctx: Ctx
  cleanup: () => void
}

/** A temp HOME with an `agentlenspro` PATH shim (installHooks refuses without one), nothing installed yet. */
function makeFx(processEnv: NodeJS.ProcessEnv = {}): Fx {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'al-autosetup-'))
  const binDir = path.join(home, 'bin')
  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(path.join(binDir, 'agentlenspro'), '#!/bin/sh\nexit 0\n')
  fs.chmodSync(path.join(binDir, 'agentlenspro'), 0o755)
  const dataDir = path.join(home, '.agentlens')
  fs.mkdirSync(dataDir, { recursive: true })
  const settingsPath = path.join(home, '.claude', 'settings.json')
  const managedPath = path.join(home, 'managed', 'managed-settings.json')
  const pathEnv = `${binDir}${path.delimiter}${process.env.PATH ?? ''}`
  const ctx = resolveCtx({
    home, dataDir, settingsPath, skillsDir: path.join(home, '.claude', 'skills'), agentsDir: path.join(home, '.claude', 'agents'),
    repoRoot: REPO_ROOT, pathEnv, otlpPort: 4318, uiPort: 3000, mcpPort: 4316, log: quiet,
    // A developer's company config / OTEL_* exports must never leak into a fixture run.
    telemetryProbe: { managedSettingsPaths: [managedPath], processEnv },
  })
  return {
    home, dataDir, settingsPath, skillsDir: ctx.skillsDir, agentsDir: ctx.agentsDir, markerPath: path.join(dataDir, 'telemetry-managed.json'),
    managedPath, pathEnv, ctx, cleanup: () => { try { fs.chmodSync(managedPath, 0o644) } catch { /* absent */ } fs.rmSync(home, { recursive: true, force: true }) },
  }
}

/** Install EVERYTHING through the real installers, so the "all current" baseline is the real thing. */
async function installAll(f: Fx): Promise<void> {
  installSkills({ repoRoot: REPO_ROOT, skillsDir: f.skillsDir, log: quiet })
  installAgents({ repoRoot: REPO_ROOT, agentsDir: f.agentsDir, log: quiet })
  // TRDD-RGF48XSW: the review mod entry is part of the converged install (detectDrift reports a missing one as the review-mod drift).
  await installReviewModDir({ settingsPath: f.settingsPath, repoRoot: REPO_ROOT })
  await installHooks(false, { settingsPath: f.settingsPath, pathEnv: f.pathEnv, log: quiet })
  await ensureTelemetryConfig({
    settingsPath: f.settingsPath, markerPath: f.markerPath, dataDir: f.dataDir, otlpPort: 4318,
    managedSettingsPaths: [f.managedPath], processEnv: {},
  })
}

type Settings = { env?: Record<string, string>; hooks?: unknown; [k: string]: unknown }

function readSettings(f: Fx): Settings {
  return JSON.parse(fs.readFileSync(f.settingsPath, 'utf8')) as Settings
}

function writeSettings(f: Fx, obj: unknown): void {
  fs.mkdirSync(path.dirname(f.settingsPath), { recursive: true })
  fs.writeFileSync(f.settingsPath, JSON.stringify(obj, null, 2))
}

/** What `agentlenspro disable` does to settings.json: strip the raw-body key. A test that arms the switch AFTER installAll calls this, or the
 *  first launch under the switch has one telemetry converge to do (the key is collection) and the recorded repair calls are not the ones under test. */
function dropRawBodyKey(f: Fx): void {
  const cfg = readSettings(f)
  delete cfg.env![RAW_BODIES_KEY]
  writeSettings(f, cfg)
}

/** Inject a repair runner that records every call (and runs the REAL step for the named ones). */
function recorder(realFor: Step[] = []): { calls: Step[]; repair: (s: Step, c: Ctx) => Promise<RepairOutcome> } {
  const calls: Step[] = []
  return {
    calls,
    repair: async (step, ctx) => {
      calls.push(step)
      if (realFor.includes(step)) {
        const { result } = await REPAIR_STEPS[step].run(ctx)
        return { ok: result.verify === 'PASS', detail: result.detail ?? result.found }
      }
      return { ok: true, detail: 'recorded' }
    },
  }
}

function lines(): { out: string[]; say: (l: string) => void } {
  const out: string[] = []
  return { out, say: l => { out.push(l) } }
}

const surfaceDirs = (f: Fx) => ({ dataDir: f.dataDir, skillsDir: f.skillsDir, rulesDir: path.join(f.home, '.claude', 'rules') })
/** The `Reason:` line of the flag in f.dataDir, or null when it records none. */
const flagReason = (f: Fx): string | null => /^Reason: (.*)$/m.exec(fs.readFileSync(killSwitchPath(f.dataDir), 'utf8'))?.[1] ?? null
const parkedDir = (f: Fx, name: string): string => path.join(f.dataDir, 'disabled-surfaces', 'skills', name)

/** Per-suite fixture + isolation: the kill-switch flag lives under AGENTLENS_DATA_DIR, so it is pointed at the temp
 *  data dir (and AGENTLENS_DISABLED cleared) for every test, then restored. */
function fixtureSuite(installFirst: boolean): { f: () => Fx } {
  let fx: Fx
  let savedDir: string | undefined
  let savedDisabled: string | undefined
  let savedHome: string | undefined
  let emptyHome: string
  setup(async () => {
    // HOME is pointed at an EMPTY dir (no settings.json, no installed_plugins.json) so nothing read through os.homedir() decides anything in this suite: the
    // expectations never depend on the developer machine (its hooks, its review mod entry). Set before installAll, which registers the hooks.
    savedHome = process.env.HOME
    emptyHome = fs.mkdtempSync(path.join(os.tmpdir(), 'al-emptyhome-'))
    process.env.HOME = emptyHome
    fx = makeFx()
    if (installFirst) await installAll(fx)
    savedDir = process.env.AGENTLENS_DATA_DIR
    savedDisabled = process.env.AGENTLENS_DISABLED
    process.env.AGENTLENS_DATA_DIR = fx.dataDir
    delete process.env.AGENTLENS_DISABLED
  })
  teardown(() => {
    overrideKillSwitchEnv(false)
    if (savedDir === undefined) delete process.env.AGENTLENS_DATA_DIR; else process.env.AGENTLENS_DATA_DIR = savedDir
    if (savedDisabled === undefined) delete process.env.AGENTLENS_DISABLED; else process.env.AGENTLENS_DISABLED = savedDisabled
    if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome
    fs.rmSync(emptyHome, { recursive: true, force: true })
    fx.cleanup()
  })
  return { f: () => fx }
}

suite('autoSetup — every launch checks presence + drift and repairs only what failed', () => {
  const s = fixtureSuite(true)

  test('everything current: no repair, silent, verb runs (fast path)', async () => {
    const f = s.f(); const r = recorder(); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, [])
    assert.deepStrictEqual(l.out, [])
  })

  test('fast-path cost with everything current: measured over 20 launches (budget < 50 ms each)', async () => {
    const f = s.f(); const r = recorder(); const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }) // warm the fs cache
    const t0 = process.hrtime.bigint()
    for (let i = 0; i < 20; i++) await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    const perLaunchMs = Number(process.hrtime.bigint() - t0) / 1e6 / 20
    // eslint-disable-next-line no-console
    console.log(`      autoSetup fast path: ${perLaunchMs.toFixed(2)} ms per launch (20 runs, all current)`)
    assert.ok(perLaunchMs < 50, `fast path took ${perLaunchMs.toFixed(1)} ms per launch`)
    assert.deepStrictEqual(r.calls, [])
  })

  test('a missing skill dir restores ONLY the skill step', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[1]), { recursive: true })
    const r = recorder(['skill']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(l.out.some(x => x.includes('restored skills') && x.includes(`${SKILL_NAMES[1]} missing`)), l.out.join('|'))
    assert.ok(fs.existsSync(path.join(f.skillsDir, SKILL_NAMES[1], 'SKILL.md')), 'the real step put it back')
  })

  test('a stale skill (content drift) is refreshed', async () => {
    const f = s.f()
    fs.appendFileSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md'), '\nlocal edit\n')
    const r = recorder(['skill']); const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(l.out.some(x => x.includes(`${SKILL_NAMES[0]} stale`)))
  })

  // installSkill deliberately leaves unshipped files in place, and the drift check used to hash EVERY file in the
  // installed dir: one extra file made installed ≠ shipped forever, so every launch re-ran the skill repair,
  // rewrote nothing, failed verify and printed "could not restore skills". Only shipped paths are compared now.
  test('an unshipped extra file in an installed skill is NOT drift: no repair, silent, and setup verifies PASS', async () => {
    const f = s.f()
    const extra = path.join(f.skillsDir, SKILL_NAMES[0], 'my-own-note.md')
    fs.writeFileSync(extra, 'user content\n')
    assert.deepStrictEqual(detectDrift(f.ctx).drifts, [], 'an extra file must not read as drift')
    const r = recorder(['skill']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, [])
    assert.deepStrictEqual(l.out, [])
    const { result } = await REPAIR_STEPS.skill.run(f.ctx)
    assert.strictEqual(result.verify, 'PASS', `setup's skill step must verify with an extra present: ${JSON.stringify(result)}`)
    assert.strictEqual(result.action, 'none')
    assert.ok(fs.existsSync(extra), 'the extra file is never deleted')
  })

  test('a CHANGED shipped payload file (not SKILL.md) is drift and is repaired', async () => {
    const f = s.f()
    const name = 'agentlenspro-scan-and-fix'
    const rel = skillFiles(path.join(REPO_ROOT, 'skills', name)).find(x => x !== 'SKILL.md')
    assert.ok(rel, 'the fixture skill must ship a payload file beyond SKILL.md')
    const victim = path.join(f.skillsDir, name, rel as string)
    fs.writeFileSync(victim, 'tampered\n')
    const r = recorder(['skill']); const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(l.out.some(x => x.includes(`${name} stale`)), l.out.join('|'))
    assert.ok(fs.readFileSync(victim).equals(fs.readFileSync(path.join(REPO_ROOT, 'skills', name, rel as string))), 'the real step restored the shipped bytes')
    assert.deepStrictEqual(detectDrift(f.ctx).drifts, [])
  })

  test('a DELETED shipped payload file (not SKILL.md) is drift and is repaired', async () => {
    const f = s.f()
    const name = 'agentlenspro-scan-and-fix'
    const rel = skillFiles(path.join(REPO_ROOT, 'skills', name)).find(x => x !== 'SKILL.md')
    assert.ok(rel, 'the fixture skill must ship a payload file beyond SKILL.md')
    const victim = path.join(f.skillsDir, name, rel as string)
    fs.rmSync(victim)
    const r = recorder(['skill']); const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(l.out.some(x => x.includes(`${name} stale`)), l.out.join('|'))
    assert.ok(fs.existsSync(victim), 'the real step put the shipped file back')
    assert.deepStrictEqual(detectDrift(f.ctx).drifts, [])
  })

  test('a missing agent restores ONLY the skill step (it owns skills + agents)', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.agentsDir, `${AGENT_NAMES[0]}.md`))
    const r = recorder(['skill']); const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(l.out.some(x => x.includes('restored agents') && x.includes(`${AGENT_NAMES[0]} missing`)))
    assert.ok(fs.existsSync(path.join(f.agentsDir, `${AGENT_NAMES[0]}.md`)))
  })

  test('a stale agent (bytes differ) is detected', () => {
    const f = s.f()
    fs.appendFileSync(path.join(f.agentsDir, `${AGENT_NAMES[1]}.md`), 'x')
    assert.ok(detectDrift(f.ctx).drifts.some(x => x.piece === 'agents' && x.reason.includes(`${AGENT_NAMES[1]} stale`)))
  })

  test('hook registrations at the OLD 30 s timeout are detected and repaired alone', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    const hooks = cfg.hooks as Record<string, Array<{ hooks: Array<{ timeout?: number }> }>>
    for (const ev of Object.keys(hooks)) for (const m of hooks[ev]) for (const h of m.hooks) if (h.timeout !== undefined) h.timeout = 30
    writeSettings(f, cfg)
    const r = recorder()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say })
    assert.deepStrictEqual(r.calls, ['hooks'])
  })

  // The two drift checks once iterated the HOOK/GATE/REVIEW events only, so a settings.json with NO
  // UserPromptSubmit key read as "converged" and the supervisor's registration was never restored —
  // not by a launch, not even by `setup` (whose verify then failed with nothing able to repair it).
  // Both checks now read hookInstall's INSTALLED_EVENTS, the installer's own list.
  test('the supervisor UserPromptSubmit registration removed entirely is detected and repaired', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    const hooks = cfg.hooks as Record<string, unknown>
    assert.ok(JSON.stringify(hooks.UserPromptSubmit ?? null).includes(SUPERVISOR_CMD), 'baseline: the installer registered the supervisor on UserPromptSubmit')
    delete hooks.UserPromptSubmit
    writeSettings(f, cfg)
    assert.strictEqual(hooksConverged(readSettings(f)), false, 'the drift check must see the missing event')
    assert.ok(hookDriftList(f.settingsPath).some(d => d.event === 'UserPromptSubmit'), 'the --json drift list must name it')
    const r = recorder(['hooks'])
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say })
    assert.deepStrictEqual(r.calls, ['hooks'])
    const after = readSettings(f).hooks as Record<string, unknown>
    assert.ok(JSON.stringify(after.UserPromptSubmit ?? null).includes(SUPERVISOR_CMD), 'the repair put the supervisor back on UserPromptSubmit')
    assert.strictEqual(hooksConverged(readSettings(f)), true)
  })
  test('a missing telemetry key AND a wrong local endpoint are restored; every OTHER key is preserved and a backup is made', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://localhost:9999' // a port agentlenspro itself may have used: ours, not foreign
    cfg.env!.MY_OWN_KEY = 'keep-me'
    cfg.model = 'opus'
    writeSettings(f, cfg)
    const before = readSettings(f)
    const r = recorder(['otel-env']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, ['otel-env'])
    const after = readSettings(f)
    assert.strictEqual(after.env!.OTEL_LOGS_EXPORT_INTERVAL, '5000')
    assert.strictEqual(after.env!.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://localhost:4318')
    assert.strictEqual(after.env!.MY_OWN_KEY, 'keep-me')
    assert.strictEqual(after.model, 'opus')
    assert.deepStrictEqual(after.hooks, before.hooks, 'hooks byte-preserved')
    for (const k of Object.keys(before.env!).filter(k => k !== 'OTEL_LOGS_EXPORT_INTERVAL' && k !== 'OTEL_EXPORTER_OTLP_ENDPOINT')) {
      assert.strictEqual(after.env![k], before.env![k], `${k} untouched`)
    }
    const backups = fs.readdirSync(path.dirname(f.settingsPath)).filter(n => n.startsWith('settings.json.agentlens-bak-'))
    assert.ok(backups.length >= 1, 'the safeConfigEdit transaction must leave a backup')
    assert.ok(l.out.some(x => x.includes('restored telemetry env')), l.out.join('|'))
  })

  test('the raw body dumps key is restored when it goes missing', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOG_RAW_API_BODIES
    writeSettings(f, cfg)
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: lines().say })
    assert.strictEqual(readSettings(f).env!.OTEL_LOG_RAW_API_BODIES, `file:${path.join(f.dataDir, 'otel-bodies')}`)
  })

  test('an unparseable settings.json: NO repair of hooks/telemetry, one line naming `agentlenspro setup`, file untouched', async () => {
    const f = s.f()
    fs.writeFileSync(f.settingsPath, '{ not json')
    const r = recorder(); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, [])
    assert.strictEqual(l.out.length, 1)
    assert.ok(l.out[0].includes('agentlenspro setup'), l.out[0])
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), '{ not json')
  })

  test('ORDER: with everything broken the repairs run telemetry first, then the review mod, hooks, then skills', async () => {
    const f = s.f()
    fs.rmSync(f.settingsPath)
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const r = recorder()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say })
    assert.deepStrictEqual(r.calls, ['otel-env', 'review-mod', 'hooks', 'skill'])
  })

  test('every excluded verb (hook-path, server, daemon, setup, disable, enable, telemetry) never repairs and stays silent', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    for (const verb of AUTOSETUP_EXCLUDED_VERBS) {
      const r = recorder(); const l = lines()
      assert.strictEqual(await maybeAutoSetup([verb], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null, verb)
      assert.deepStrictEqual(r.calls, [], `${verb} must not trigger a repair`)
      assert.deepStrictEqual(l.out, [], `${verb} must stay silent`)
    }
    for (const v of ['hook', 'gate', 'review-gate', 'review-supervisor', 'delegate-gate', 'statusline']) {
      assert.ok(AUTOSETUP_EXCLUDED_VERBS.has(v) && HOOK_PATH_VERBS.has(v), `${v} is a hook-path verb`)
    }
  })

  // TRDD-CS2W7E77, gate run B2: cache-expired, a hot-path read verb polled in loops, was not excluded from the
  // launch self-heal, so in an empty HOME it ran a full first-run setup inside its 1.5 s latency budget. The
  // self-heal is unbounded work no hot path can afford, so EVERY hot-path verb must be excluded from it.
  test('every hot-path verb (HOT_PATH_BUDGET_MS) is excluded from the launch self-heal', () => {
    const missing = Object.keys(HOT_PATH_BUDGET_MS).filter(v => !AUTOSETUP_EXCLUDED_VERBS.has(v))
    assert.deepStrictEqual(missing, [], `hot-path verb(s) that would run the first-run setup: ${missing.join(', ')}`)
  })
  test('AGENTLENS_NO_AUTOSETUP=1 never repairs', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const r = recorder()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say, env: { AGENTLENS_NO_AUTOSETUP: '1' } }), null)
    assert.deepStrictEqual(r.calls, [])
  })

  test('a failing repair prints one line naming `agentlenspro setup`, never throws, and the verb still runs', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const l = lines()
    const result = await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: async () => ({ ok: false, detail: 'verify failed' }), stderr: l.say })
    assert.strictEqual(result, null)
    assert.ok(l.out.some(x => x.includes('could not restore skills') && x.includes('agentlenspro setup')), l.out.join('|'))
    assert.ok(!fs.existsSync(path.join(f.dataDir, '.autosetup.lock')), 'the lock is released after a failure')
  })

  test('a repair that THROWS is caught: one line, no throw out of maybeAutoSetup', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const l = lines()
    const result = await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: async () => { throw new Error('boom') }, stderr: l.say })
    assert.strictEqual(result, null)
    assert.ok(l.out.some(x => x.includes('boom') && x.includes('agentlenspro setup')))
  })

  test('a fresh lock held by another launch: this one skips; a STALE lock (>10 min) is taken over', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const lock = path.join(f.dataDir, '.autosetup.lock')
    fs.writeFileSync(lock, '')
    let r = recorder()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say })
    assert.deepStrictEqual(r.calls, [], 'the loser skips')
    const old = new Date(Date.now() - LOCK_STALE_MS - 60_000)
    fs.utimesSync(lock, old, old)
    r = recorder()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say })
    assert.deepStrictEqual(r.calls, ['skill'], 'a stale lock is broken, the repair runs')
  })

  test('nothing installed: one full setup (not the partial repairs) — but never for a bare launch (that IS the server)', async () => {
    const empty = makeFx()
    try {
      let full = 0
      const r = recorder()
      await maybeAutoSetup(['budget'], { ctx: empty.ctx, repair: r.repair, fullSetup: async () => { full++; return { ok: true } }, stderr: lines().say })
      assert.strictEqual(full, 1)
      assert.deepStrictEqual(r.calls, [])
      await maybeAutoSetup([], { ctx: empty.ctx, repair: r.repair, fullSetup: async () => { full++; return { ok: true } }, stderr: lines().say })
      assert.strictEqual(full, 1, 'a bare launch must not start a full setup')
      assert.deepStrictEqual(r.calls, ['otel-env', 'review-mod', 'hooks', 'skill'])
    } finally { empty.cleanup() }
  })

  test('a throw during the first-run setup is reported as a failed first-run setup, not an auto-repair (TRDD-QOKZ7RIL)', async () => {
    const empty = makeFx()
    try {
      const said: string[] = []
      await maybeAutoSetup(['budget'], { ctx: empty.ctx, repair: recorder().repair, fullSetup: async () => { throw new Error('disk on fire') }, stderr: l => { said.push(l) } })
      assert.ok(said.some(l => l.startsWith('agentlenspro: first-run setup failed at setup: disk on fire')), said.join('\n'))
      assert.ok(!said.some(l => l.includes('auto-repair failed')), said.join('\n'))
    } finally { empty.cleanup() }
  })

  test('a throw during a forced first-run setup over a foreign setting exits CONFIG, like a setup that fails without throwing (TRDD-QOKZ7RIL)', async () => {
    const empty = makeFx()
    try {
      // In the managed file: a foreign value in settings.json would make the machine not `nothingInstalled`.
      fs.mkdirSync(path.dirname(empty.managedPath), { recursive: true })
      fs.writeFileSync(empty.managedPath, JSON.stringify({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'https://gw.corp.example/otlp' } }))
      let full = 0
      const code = await maybeAutoSetup(['budget'], { ctx: empty.ctx, forceInstall: true, repair: recorder().repair, fullSetup: async () => { full++; throw new Error('disk on fire') }, stderr: lines().say })
      assert.strictEqual(full, 1, 'the first-run branch must have been reached')
      assert.strictEqual(code, EXIT.CONFIG)
    } finally { empty.cleanup() }
  })
  test('source guard: autoSetup.ts never writes settings.json itself (every mutation is safeConfigEdit, inside the setup steps)', () => {
    const src = fs.readFileSync(path.resolve(REPO_ROOT, 'src', 'cli', 'autoSetup.ts'), 'utf8')
    assert.ok(!/writeFile/.test(src), 'no writeFile anywhere in autoSetup.ts')
    assert.ok(!/JSON\.stringify/.test(src), 'no hand-serialised JSON either')
    for (const name of ['foreignTelemetry.ts', 'surfaces.ts']) {
      const other = fs.readFileSync(path.resolve(REPO_ROOT, 'src', 'cli', name), 'utf8')
      assert.ok(!/writeFile|JSON\.stringify/.test(other), `${name} must not write settings.json (or serialise JSON) itself`)
    }
  })

  // WHY disableCli.ts may arm (TRDD-RBBEX59R d2): the guard existed so the skills always followed the switch, but the operator
  // `disable` now stops only collection and parks nothing, so it arms directly. A DISARM still must go through surfaces.ts
  // (enableAgentlensSurfaces), or a lifted switch could leave its skills parked.
  test('source guard: a kill-switch disarm goes through surfaces.ts (so parked skills come back), an arm only through surfaces.ts or the operator disable', () => {
    const cliDir = path.resolve(REPO_ROOT, 'src', 'cli')
    const srcDir = path.resolve(REPO_ROOT, 'src')
    const armOffenders: string[] = []
    const disarmOffenders: string[] = []
    for (const dir of [cliDir, srcDir]) {
      for (const name of fs.readdirSync(dir).filter(n => n.endsWith('.ts'))) {
        if (name === 'killSwitch.ts' || name === 'surfaces.ts') continue
        const text = fs.readFileSync(path.join(dir, name), 'utf8')
        if (/\barmKillSwitch\(/.test(text) && name !== 'disableCli.ts') armOffenders.push(name)
        if (/\bdisarmKillSwitch\(/.test(text)) disarmOffenders.push(name)
      }
    }
    assert.deepStrictEqual(armOffenders, [], 'armKillSwitch may only be called from surfaces.ts and disableCli.ts')
    assert.deepStrictEqual(disarmOffenders, [], 'disarmKillSwitch may only be called from surfaces.ts')
  })
})

suite('surfaces — an operator disable parks nothing; parked skills (foreign stop, or a pre-d2 disable) come back byte-identical', () => {
  const s = fixtureSuite(true)

  test('operator disable arms the flag with the reason and moves NOTHING: skills and agents stay, no park directory, the output says so', async () => {
    const f = s.f()
    fs.mkdirSync(path.join(f.skillsDir, 'someone-elses-skill'), { recursive: true })
    fs.writeFileSync(path.join(f.skillsDir, 'someone-elses-skill', 'SKILL.md'), 'not ours')
    // runDisableCli strips the raw-body key from ~/.claude/settings.json, which os.homedir() resolves from HOME: point it at the fixture.
    const savedHome = process.env.HOME
    process.env.HOME = f.home
    const out: string[] = []
    const log = console.log
    console.log = (...a: unknown[]): void => { out.push(a.join(' ')) }
    let code: number
    try { code = await runDisableCli(['SSD', 'burning']) } finally {
      console.log = log
      if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome
    }
    assert.strictEqual(code, EXIT.OK, out.join('\n'))
    assert.strictEqual(flagReason(f), 'SSD burning')
    assert.ok(agentlensDisabled())
    assert.deepStrictEqual(RULE_NAMES, [], 'the package ships no rule today')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} stays live`)
    assert.ok(fs.existsSync(path.join(f.skillsDir, 'someone-elses-skill', 'SKILL.md')), 'a skill that is not ours is never touched')
    for (const name of AGENT_NAMES) assert.ok(fs.existsSync(path.join(f.agentsDir, `${name}.md`)), `agent ${name} stays`)
    assert.ok(!fs.existsSync(path.join(f.dataDir, 'disabled-surfaces')), 'nothing was parked')
    const text = out.join('\n')
    assert.ok(/skills:\s+not touched/.test(text) && text.includes('reappear at the next launch while the switch stays armed'), text)
  })

  test('enable disarms and restores the parked skills byte-identical; a second park/enable cycle works too', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    const original = fs.readFileSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md'), 'utf8')
    for (let cycle = 0; cycle < 2; cycle++) {
      armKillSwitch('cycle', f.dataDir)
      assert.strictEqual(parkAgentlensSurfaces(dirs).length, SKILL_NAMES.length)
      const { disarmed, restored } = enableAgentlensSurfaces(dirs)
      assert.ok(disarmed)
      assert.strictEqual(restored.length, SKILL_NAMES.length)
      assert.strictEqual(fs.readFileSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md'), 'utf8'), original)
      assert.ok(!agentlensDisabled())
    }
  })

  test('restoreParkedSurfaces puts the parked skills back WITHOUT lifting the switch', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    const original = fs.readFileSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md'), 'utf8')
    armKillSwitch('ops', f.dataDir)
    parkAgentlensSurfaces(dirs)
    assert.strictEqual(restoreParkedSurfaces(dirs).restored.length, SKILL_NAMES.length)
    assert.strictEqual(fs.readFileSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md'), 'utf8'), original)
    assert.strictEqual(flagReason(f), 'ops')
    assert.deepStrictEqual(restoreParkedSurfaces(dirs), { restored: [], skipped: [] }, 'a second restore finds nothing')
  })
})

suite('foreign telemetry — never overwritten without --force-install-telemetry', () => {
  const s = fixtureSuite(true)

  /** Make the user settings carry a company pipeline. Returns the file bytes AFTER the edit. */
  function makeForeign(f: Fx, extra: Record<string, string> = {}): string {
    const cfg = readSettings(f)
    // userinfo@host assembled at runtime: check-no-identities is shape-based and reads a literal `x@host` as an email
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://user:hunter2' + '@' + 'otel.corp.example:4318/v1?token=SECRETQ'
    cfg.env!.OTEL_EXPORTER_OTLP_HEADERS = 'Authorization=Bearer SUPERSECRET'
    cfg.env!.COMPANY_KEY = 'stays'
    Object.assign(cfg.env!, extra)
    writeSettings(f, cfg)
    return fs.readFileSync(f.settingsPath, 'utf8')
  }

  test('no flag + foreign endpoint/headers: exit CONFIG, nothing written, kill-switch armed, skills parked, agents stay', async () => {
    const f = s.f()
    const bytes = makeForeign(f)
    const r = recorder(); const l = lines()
    const code = await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.strictEqual(code, EXIT.CONFIG)
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes, 'settings.json byte-identical')
    assert.deepStrictEqual(r.calls, [])
    assert.ok(agentlensDisabled() && killSwitchArmedForForeign(), 'kill-switch armed with the foreign-telemetry reason')
    assert.ok(fs.readFileSync(killSwitchPath(), 'utf8').includes(FOREIGN_REASON))
    for (const name of SKILL_NAMES) {
      assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `${name} moved out`)
      assert.ok(fs.existsSync(path.join(f.dataDir, 'disabled-surfaces', 'skills', name, 'SKILL.md')), `${name} parked in <dataDir>/disabled-surfaces/skills`)
    }
    for (const name of AGENT_NAMES) assert.ok(fs.existsSync(path.join(f.agentsDir, `${name}.md`)), `agent ${name} stays installed`)
    const msg = l.out.join('\n')
    assert.ok(msg.includes('OTEL_EXPORTER_OTLP_ENDPOINT') && msg.includes(f.settingsPath), 'names the key and the file')
    assert.ok(msg.includes('OTEL_EXPORTER_OTLP_HEADERS') && msg.includes('value withheld'))
    for (const secret of ['SUPERSECRET', 'hunter2', 'SECRETQ']) assert.ok(!msg.includes(secret), `${secret} must never be printed`)
    assert.ok(msg.includes('remove the existing telemetry setup') && msg.includes('--force-install-telemetry'), 'both remedies')
    assert.ok(msg.startsWith('agentlenspro is DISABLED — budget did not run.'))
    assert.ok(msg.includes('Collection is off') && !msg.includes('no-op'), 'the old "every hook is a no-op" wording is false since c2 (D16)')
  })

  test('mixed state (one foreign key + absent keys) writes NOTHING — no partial telemetry config, no marker', async () => {
    const f = s.f()
    writeSettings(f, { ...readSettings(f), env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'https://gw.corp.example/otlp', KEEP: '1' } })
    fs.rmSync(f.markerPath)
    const bytes = fs.readFileSync(f.settingsPath, 'utf8')
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    assert.ok(!fs.existsSync(f.markerPath))
  })

  test('a foreign value in the ENTERPRISE managed-settings file is reported with that file, and never written', async () => {
    const f = s.f()
    fs.mkdirSync(path.dirname(f.managedPath), { recursive: true })
    fs.writeFileSync(f.managedPath, JSON.stringify({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: MANAGED_FOREIGN } }))
    const managedBytes = fs.readFileSync(f.managedPath, 'utf8')
    const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: l.say }), EXIT.CONFIG)
    assert.ok(l.out.join('\n').includes(f.managedPath))
    assert.strictEqual(fs.readFileSync(f.managedPath, 'utf8'), managedBytes)
  })

  test('a conflicting variable exported in the SHELL is named, with the unset advice', async () => {
    const shellFx = makeFx({ OTEL_EXPORTER_OTLP_PROTOCOL: 'grpc' })
    try {
      await installAll(shellFx)
      const l = lines()
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: shellFx.ctx, repair: recorder().repair, stderr: l.say }), EXIT.CONFIG)
      const msg = l.out.join('\n')
      assert.ok(msg.includes('OTEL_EXPORTER_OTLP_PROTOCOL') && msg.includes('process environment') && msg.includes('unset OTEL_EXPORTER_OTLP_PROTOCOL'), msg)
    } finally { shellFx.cleanup() }
  })

  test('what agentlenspro itself wrote earlier (a local endpoint on another port) is NOT foreign', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://localhost:7777'
    writeSettings(f, cfg)
    const r = recorder()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say }), null)
    assert.deepStrictEqual(r.calls, ['otel-env'])
  })

  test('a hook-path verb with a foreign config: the check is not even run (it must never block a Claude turn)', async () => {
    const f = s.f()
    const bytes = makeForeign(f)
    for (const verb of HOOK_PATH_VERBS) {
      assert.strictEqual(await maybeAutoSetup([verb], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), null, verb)
    }
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    assert.ok(!agentlensDisabled(), 'nothing was disabled either')
  })

  test('foreign removed by hand: the next launch restores everything and lifts the switch (no flag needed)', async () => {
    const f = s.f()
    makeForeign(f)
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say })
    assert.ok(killSwitchArmedForForeign())
    const cfg = readSettings(f) // the user removes the company setup by hand
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'http://localhost:4318'
    delete cfg.env!.OTEL_EXPORTER_OTLP_HEADERS
    writeSettings(f, cfg)
    const r = recorder(['skill']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.ok(!agentlensDisabled(), 'switch lifted')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} restored`)
    assert.ok(l.out.some(x => x.includes('re-enabled')), l.out.join('|'))
  })

  test('--force-install-telemetry: foreign overwritten AND absent keys written in ONE transaction, headers removed, backup printed, other keys kept', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL // absent
    writeSettings(f, cfg)
    makeForeign(f)
    const real = recorder(['otel-env', 'skill', 'hooks']); const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: real.repair, stderr: l.say }), null)
    const after = readSettings(f)
    assert.strictEqual(after.env!.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://localhost:4318')
    assert.ok(!('OTEL_EXPORTER_OTLP_HEADERS' in after.env!), 'foreign-only headers key removed')
    assert.strictEqual(after.env!.OTEL_LOGS_EXPORT_INTERVAL, '5000', 'the absent key was written in the same run')
    assert.strictEqual(after.env!.COMPANY_KEY, 'stays', 'non-agentlenspro keys preserved')
    assert.ok(l.out.join('\n').includes('backup ') && l.out.join('\n').includes('agentlens-bak-'), 'the backup path is printed')
    const marker = JSON.parse(fs.readFileSync(f.markerPath, 'utf8')) as { keys: Record<string, { hadKey: boolean }> }
    assert.ok(marker.keys.OTEL_EXPORTER_OTLP_HEADERS?.hadKey, 'ownership + prior value recorded in the marker')
    assert.strictEqual(real.calls[0], 'otel-env', 'telemetry first')
  })

  test('--force-install-telemetry with no foreign config and no drift: nothing to do, exits null, one report line', async () => {
    const f = s.f(); const l = lines(); const r = recorder()
    assert.strictEqual(await forceInstallTelemetry('', { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, [])
    assert.ok(l.out.some(x => x.includes('--force-install-telemetry applied')))
  })

  test('--force-install-telemetry overrides AGENTLENS_DISABLED=1 for THIS run only: full restore runs, warning printed; the next run without the flag is disabled again (collection off) but still repairs', async () => {
    const f = s.f()
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    process.env.AGENTLENS_DISABLED = '1'
    // otel-env runs for real too: the installed raw-body key is collection, so under the env half it is converged AWAY even in a
    // force install (B13) — the first call; the skill step restores the missing skill.
    const real = recorder(['otel-env', 'skill']); const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: real.repair, stderr: l.say, env: { AGENTLENS_DISABLED: '1' } }), null)
    assert.deepStrictEqual(real.calls, ['otel-env', 'skill'], 'the full restore ran despite the env var')
    assert.ok(!(RAW_BODIES_KEY in readSettings(f).env!), 'the env half still holds the raw-body key absent')
    assert.ok(fs.existsSync(path.join(f.skillsDir, SKILL_NAMES[0], 'SKILL.md')))
    assert.ok(l.out.some(x => x.includes('overrode AGENTLENS_DISABLED') && x.includes('next run')), l.out.join('|'))
    assert.strictEqual(killSwitchHalf(), null, 'during the flagged run the env half is overridden (in-process flag)')
    assert.strictEqual(process.env.AGENTLENS_DISABLED, '1', 'process.env is NOT mutated — nothing persists, children inherit it as it was')
    // the very next run, without the flag: the override is gone
    overrideKillSwitchEnv(false)
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[1]), { recursive: true })
    const next = recorder(); const l2 = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: next.repair, stderr: l2.say }), null)
    assert.deepStrictEqual(next.calls, ['skill'], 'the env half stops only collection (TRDD-RBBEX59R D8): the next launch repairs around it')
    assert.strictEqual(killSwitchHalf(), 'env', 'without the flag the env half is armed again')
  })

  test('--force-install-telemetry with a SHELL OTEL_* conflict: settings.json is written anyway, the warning names the variable', async () => {
    const shellFx = makeFx({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://shell.corp.example/otlp' })
    try {
      await installAll(shellFx)
      const cfg = readSettings(shellFx)
      delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
      writeSettings(shellFx, cfg)
      const l = lines()
      assert.strictEqual(await forceInstallTelemetry('budget', { ctx: shellFx.ctx, repair: recorder(['otel-env']).repair, stderr: l.say }), null)
      assert.strictEqual(readSettings(shellFx).env!.OTEL_LOGS_EXPORT_INTERVAL, '5000', 'settings.json written as if the shell variable were absent')
      assert.ok(l.out.some(x => x.includes('overrode OTEL_EXPORTER_OTLP_ENDPOINT')), l.out.join('|'))
    } finally { shellFx.cleanup() }
  })

  test('--force-install-telemetry overwrites a WRITABLE managed file (backup made) and the user file together', async () => {
    const f = s.f()
    makeForeign(f)
    fs.mkdirSync(path.dirname(f.managedPath), { recursive: true })
    fs.writeFileSync(f.managedPath, JSON.stringify({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: MANAGED_FOREIGN, ORG_KEY: 'org' } }))
    const real = recorder(['otel-env'])
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: real.repair, stderr: lines().say }), null)
    const managed = JSON.parse(fs.readFileSync(f.managedPath, 'utf8')) as { env: Record<string, string> }
    assert.strictEqual(managed.env.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://localhost:4318')
    assert.strictEqual(managed.env.ORG_KEY, 'org', "the organisation's other keys are kept")
    assert.ok(fs.readdirSync(path.dirname(f.managedPath)).some(n => n.includes('agentlens-bak-')), 'managed-file backup')
    assert.strictEqual(readSettings(f).env!.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://localhost:4318')
  })

  test('--force-install-telemetry with an UNWRITABLE managed file: exit CONFIG, "administrator" message, file untouched', async function () {
    if (process.getuid && process.getuid() === 0) this.skip() // root can write anything
    const f = s.f()
    fs.mkdirSync(path.dirname(f.managedPath), { recursive: true })
    fs.writeFileSync(f.managedPath, JSON.stringify({ env: { OTEL_EXPORTER_OTLP_ENDPOINT: MANAGED_FOREIGN } }))
    fs.chmodSync(f.managedPath, 0o444)
    const bytes = fs.readFileSync(f.managedPath, 'utf8')
    const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l.say }), EXIT.CONFIG)
    assert.ok(/administrator/.test(l.out.join('\n')), l.out.join('|'))
    assert.ok(l.out.join('\n').includes(f.managedPath))
    assert.strictEqual(fs.readFileSync(f.managedPath, 'utf8'), bytes)
  })

  test('plain enable and the setup telemetry step never overwrite a foreign value (file unchanged)', async () => {
    const f = s.f()
    const bytes = makeForeign(f)
    assert.strictEqual(await runEnableCli(false, { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    const { result } = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.strictEqual(result.verify, 'FAIL')
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
  })
})

suite('foreign telemetry — an armed switch keeps its reason, the skills are parked either way (TRDD-RBBEX59R D10, hazard B)', () => {
  const s = fixtureSuite(true)

  // R2: the code under test (stepOtel, disableForForeignTelemetry, enableIfForeign) reads ctx.dataDir, so the switch is
  // armed there (armKillSwitch(reason, f.dataDir)), not on the env default.
  test('stepOtel with an operator switch ("ops") and a foreign setup: reason stays "ops", skills parked, refusal unchanged; foreign removed and stepOtel again: the flag is NOT lifted', async () => {
    const f = s.f()
    const clean = readSettings(f)
    armKillSwitch('ops', f.dataDir)
    const bytes = (() => { const cfg = readSettings(f); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, cfg); return fs.readFileSync(f.settingsPath, 'utf8') })()
    const { result } = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.strictEqual(result.action, 'refused')
    assert.strictEqual(result.verify, 'FAIL')
    assert.ok((result.detail ?? '').includes(`${SKILL_NAMES.length} skill(s) moved to`), 'the refusal message still counts the parked skills')
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes, 'nothing written over the foreign setup')
    assert.strictEqual(flagReason(f), 'ops', 'the operator reason survives the foreign launch (an unconditional arm turned it into FOREIGN_REASON)')
    assert.strictEqual(killSwitchArmedForForeign(f.dataDir), false)
    for (const name of SKILL_NAMES) {
      assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `${name} parked`)
      assert.ok(fs.existsSync(path.join(parkedDir(f, name), 'SKILL.md')), `${name} is in <dataDir>/disabled-surfaces/skills`)
    }
    writeSettings(f, clean) // the foreign setup is removed by hand
    const again = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.notStrictEqual(again.result.verify, 'FAIL', again.result.detail)
    assert.ok(fs.existsSync(killSwitchPath(f.dataDir)), 'the operator disable is NOT lifted by the foreign path')
    assert.strictEqual(flagReason(f), 'ops')
    assert.strictEqual(enableIfForeign(surfaceDirs(f)), false)
    assert.ok(fs.existsSync(killSwitchPath(f.dataDir)), 'enableIfForeign left the flag in place')
  })

  test('a foreign-armed flag still lifts: stepOtel arms FOREIGN_REASON on an absent flag, and the next stepOtel without the foreign setup removes it and restores the skills', async () => {
    const f = s.f()
    const clean = readSettings(f)
    const cfg = readSettings(f); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, cfg)
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'baseline: no flag')
    await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.strictEqual(flagReason(f), FOREIGN_REASON, 'an absent flag is armed with the foreign reason')
    assert.strictEqual(killSwitchArmedForForeign(f.dataDir), true)
    writeSettings(f, clean)
    await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'the foreign-armed flag is lifted')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} restored`)
  })

  test('disableForForeignTelemetry: an absent flag is armed (armed true); a flag that stands keeps its reason (armed false) and the skills are STILL parked', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    armKillSwitch('ops', f.dataDir)
    const refused = disableForForeignTelemetry(dirs)
    assert.strictEqual(refused.armed, false, 'a switch already stood')
    assert.strictEqual(refused.moved.length, SKILL_NAMES.length, 'the arm was refused and the skills were still parked')
    assert.strictEqual(flagReason(f), 'ops')
    for (const name of SKILL_NAMES) assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `${name} parked`)
    assert.deepStrictEqual(disableForForeignTelemetry(dirs), { moved: [], armed: false }, 'a second call is a no-op')
    const replaced = disableForForeignTelemetry(dirs, { replaceReason: true }) // what `enable` passes
    assert.strictEqual(replaced.armed, true, 'replaceReason re-arms over a standing operator flag')
    assert.strictEqual(flagReason(f), FOREIGN_REASON)
    disarmKillSwitch(f.dataDir)
    assert.strictEqual(disableForForeignTelemetry(dirs).armed, true, 'no flag: armed')
    assert.strictEqual(flagReason(f), FOREIGN_REASON)
  })
})

// TRDD-RBBEX59R d2: the switch stops only COLLECTION (owner rule 2026-11-03). R2: the code under test reads the switch where it
// converges (ctx.dataDir, and the env default which fixtureSuite points at the same temp dir), so it is armed there.
suite('the switch stops only collection — repair and restore run under it (TRDD-RBBEX59R d2)', () => {
  const s = fixtureSuite(true)
  const skill0 = (f: Fx): string => path.join(f.skillsDir, SKILL_NAMES[0])

  test('(1) an OPERATOR switch plus a missing skill and a missing telemetry key: a launch repairs both, the raw-body key stays absent, the switch stays armed', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[1]), { recursive: true })
    const cfg = readSettings(f); delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL; writeSettings(f, cfg)
    assert.ok(RAW_BODIES_KEY in readSettings(f).env!, 'baseline: the enabled install had written the raw-body key')
    const r = recorder(['otel-env', 'skill']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.deepStrictEqual(r.calls, ['otel-env', 'skill'], l.out.join('|'))
    assert.ok(fs.existsSync(path.join(f.skillsDir, SKILL_NAMES[1], 'SKILL.md')), 'the skill was repaired')
    const env = readSettings(f).env!
    assert.strictEqual(env.OTEL_LOGS_EXPORT_INTERVAL, '5000', 'the telemetry key was written under the switch')
    assert.ok(!(RAW_BODIES_KEY in env), 'the raw-body key stays absent while the switch stands (it is collection)')
    assert.strictEqual(flagReason(f), 'ops', 'the repair does not touch the switch')
  })

  test('(2) an OPERATOR switch plus the review gate hooks missing: the next launch re-registers them', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    const cfg = readSettings(f)
    delete (cfg.hooks as Record<string, unknown>).UserPromptSubmit
    writeSettings(f, cfg)
    assert.strictEqual(hooksConverged(readSettings(f)), false)
    const r = recorder(['hooks'])
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say }), null)
    assert.deepStrictEqual(r.calls, ['hooks'])
    assert.strictEqual(hooksConverged(readSettings(f)), true, 'registered again under the switch')
    assert.ok(agentlensDisabled())
  })

  test('(3) an OPERATOR switch plus skills a pre-d2 disable parked: a launch moves them back byte-identical, leaves ONE copy and an empty park dir, runs NO skill step, keeps the flag', async () => {
    const f = s.f()
    const original = SKILL_NAMES.map(n => fs.readFileSync(path.join(f.skillsDir, n, 'SKILL.md'), 'utf8'))
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    parkAgentlensSurfaces(surfaceDirs(f))
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(parkedDir(f, name), 'SKILL.md')), `baseline: ${name} parked`)
    const r = recorder(['skill']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    const announced = l.out.filter(x => x.includes('put back'))
    assert.strictEqual(announced.length, 1, 'P1 announces the restore in ONE line: ' + l.out.join('|'))
    assert.ok(announced[0].includes(`${SKILL_NAMES.length} parked skill(s)`) && announced[0].includes(f.skillsDir) && announced[0].includes('stays armed'), announced[0])
    assert.deepStrictEqual(r.calls, [], 'a restore, not a repair: a repair would install a second copy beside the parked one')
    SKILL_NAMES.forEach((name, i) => {
      assert.strictEqual(fs.readFileSync(path.join(f.skillsDir, name, 'SKILL.md'), 'utf8'), original[i], `${name} byte-identical`)
      assert.ok(!fs.existsSync(parkedDir(f, name)), `${name}: no copy left in the park directory`)
    })
    assert.strictEqual(flagReason(f), 'ops', 'restoring does not lift the switch')
  })

  // An occupied destination is a LASTING state (the skill stays parked on every launch), so the launch must say so instead of skipping it silently.
  test('(occupied destination) a file standing at one skill live path: the launch puts the others back and the P1 line names that path as occupied; the file and the parked copy stay', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    parkAgentlensSurfaces(surfaceDirs(f))
    const live = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.writeFileSync(live, 'a file stands where the skill directory goes')
    const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: l.say }), null)
    const announced = l.out.filter(x => x.includes('put back'))
    assert.strictEqual(announced.length, 1, 'P1 announces in ONE line: ' + l.out.join('|'))
    assert.ok(announced[0].includes(`${SKILL_NAMES.length - 1} parked skill(s)`), announced[0])
    assert.ok(announced[0].includes(`${live} is occupied (a file stands there`), announced[0])
    assert.strictEqual(fs.readFileSync(live, 'utf8'), 'a file stands where the skill directory goes', 'the file is untouched')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'the parked copy stays')
  })
  test('(3, P2) the skill step (the setup verb, --force-install-telemetry) restores parked skills first: byte-identical, no second copy', async () => {
    const f = s.f()
    const original = fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8')
    armKillSwitch('ops', f.dataDir)
    parkAgentlensSurfaces(surfaceDirs(f))
    const { result } = await REPAIR_STEPS.skill.run(f.ctx)
    assert.strictEqual(result.verify, 'PASS', result.detail)
    assert.ok((result.detail ?? '').includes(`${SKILL_NAMES.length} parked skill(s) put back`), 'the setup verb is not silent about the restore: ' + result.detail)
    assert.strictEqual(fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8'), original)
    for (const name of SKILL_NAMES) assert.ok(!fs.existsSync(parkedDir(f, name)), `${name}: the parked copy was moved back, not left beside a fresh install`)
    assert.strictEqual(flagReason(f), 'ops')
    // a dry run changes nothing
    parkAgentlensSurfaces(surfaceDirs(f))
    await REPAIR_STEPS.skill.run({ ...f.ctx, dryRun: true })
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'a dry run moves nothing')
  })

  test('(4) a LAUNCH under an operator switch ("ops") with a foreign setup parks the skills, keeps "ops" and exits 78; once the foreign setup is gone the next launch restores them and does not lift', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    const clean = readSettings(f)
    const foreign = readSettings(f); foreign.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, foreign)
    const r = recorder(); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), EXIT.CONFIG)
    assert.deepStrictEqual(r.calls, [])
    assert.strictEqual(flagReason(f), 'ops', 'a launch must not replace the operator reason: only the operator enable does')
    for (const name of SKILL_NAMES) {
      assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `${name} parked`)
      assert.ok(fs.existsSync(path.join(parkedDir(f, name), 'SKILL.md')), `${name} is in the park directory`)
    }
    const msg = l.out.join('\n')
    assert.ok(msg.includes('Collection is off') && msg.includes(`${SKILL_NAMES.length} skill(s) were moved to`), msg)
    assert.ok(!msg.includes('no-op'), 'the old "every hook is a no-op" wording is false since c2')
    writeSettings(f, clean)
    const r2 = recorder(['skill'])
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r2.repair, stderr: lines().say }), null)
    assert.deepStrictEqual(r2.calls, [], 'restored by move')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} restored`)
    assert.strictEqual(flagReason(f), 'ops', 'the operator switch is not lifted')
    assert.ok(agentlensDisabled())
  })

  test('(5) D12 environment half: AGENTLENS_DISABLED=1 plus a foreign setup arms FOREIGN_REASON and parks; with it gone the next launch lifts the flag, restores the skills, and the env half still holds the raw-body key absent', async () => {
    const f = s.f()
    overrideKillSwitchEnv(false) // module-level state: an earlier force-install test must not leak in
    const clean = readSettings(f)
    process.env.AGENTLENS_DISABLED = '1' // fixtureSuite restores it; killSwitchHalf reads process.env, not deps.env
    const foreign = readSettings(f); foreign.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, foreign)
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
    assert.strictEqual(flagReason(f), FOREIGN_REASON, 'no flag file stood, so the foreign path armed it')
    for (const name of SKILL_NAMES) assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `${name} parked`)
    writeSettings(f, clean)
    const r = recorder(['otel-env']); const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: l.say }), null)
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'the foreign-armed flag is lifted')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} restored`)
    assert.strictEqual(killSwitchHalf(f.dataDir), 'env', 'collection stays off through the env half')
    // The put-back line under the env half: the flag stood as FOREIGN_REASON, so the launch promises the lift (collection itself stays off through the env half).
    // TRDD-RTHA7EWK item 4: under the env half the line also says that collection stays off while AGENTLENS_DISABLED=1 is set (lifting the flag does not turn it on).
    const putBack = l.out.filter(x => x.includes('put back'))
    assert.strictEqual(putBack.length, 1, l.out.join('|'))
    assert.ok(putBack[0].includes("the switch armed for the foreign setup is lifted once this launch's repairs succeed; collection stays off while AGENTLENS_DISABLED=1 is set") && !putBack[0].includes('stays armed'), putBack[0])
    assert.strictEqual(rawBodiesHeldAbsent(f.dataDir), true)
    assert.ok(!(RAW_BODIES_KEY in readSettings(f).env!), 'the raw-body key is absent under the env half')
  })

  test('(7) a timestamp-suffixed parked copy is never restored; a name that is live again keeps its parked copy', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    const name = SKILL_NAMES[0]
    parkAgentlensSurfaces(dirs)
    const suffixed = `${parkedDir(f, name)}.2026-11-04T10-00-00-000Z`
    fs.renameSync(parkedDir(f, name), suffixed) // only the stamped copy of a re-park is left
    assert.ok(!restoreParkedSurfaces(dirs).restored.includes(path.join(f.skillsDir, name)), 'the stamped copy is not restored')
    assert.ok(!fs.existsSync(path.join(f.skillsDir, name)))
    assert.ok(fs.existsSync(path.join(suffixed, 'SKILL.md')), 'it stays, inert, outside ~/.claude/skills')
    // a name already live again: its parked copy stays
    fs.mkdirSync(path.join(f.skillsDir, name), { recursive: true })
    fs.writeFileSync(path.join(f.skillsDir, name, 'SKILL.md'), 'live again')
    fs.cpSync(suffixed, parkedDir(f, name), { recursive: true })
    restoreParkedSurfaces(dirs)
    assert.strictEqual(fs.readFileSync(path.join(f.skillsDir, name, 'SKILL.md'), 'utf8'), 'live again')
    assert.ok(fs.existsSync(path.join(parkedDir(f, name), 'SKILL.md')), 'the parked copy stays')
  })

  // A directory at a live skill path is a live skill ("already live again"), never a blocker: reporting it would tell the user to move away the real skill on every launch.
  test('(live directory) a non-empty directory at a live skill path is left alone SILENTLY: not restored, not skipped, the parked copy stays', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    parkAgentlensSurfaces(dirs)
    const live = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.mkdirSync(live, { recursive: true })
    fs.writeFileSync(path.join(live, 'SKILL.md'), 'reinstalled meanwhile')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'baseline: the parked copy exists before the call')
    const { restored, skipped } = restoreParkedSurfaces(dirs)
    assert.deepStrictEqual(skipped, [], 'a live directory is not reported')
    assert.ok(!restored.includes(live), 'the live name is not restored over')
    assert.strictEqual(restored.length, SKILL_NAMES.length - 1, 'every other parked skill still came back')
    assert.strictEqual(fs.readFileSync(path.join(live, 'SKILL.md'), 'utf8'), 'reinstalled meanwhile', 'the live copy is untouched')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'the parked copy exists after the call')
  })

  // A vanished source cannot be produced for real: restoreParkedSurfaces checks the source first, and the loser of a concurrent
  // restore finds it gone only in the window between that check and the rename. fs.existsSync is therefore pinned to "present"
  // for ONE path (restored in finally) to put the loser in that window; the rename then really fails with ENOENT.
  test('(restore race) a parked source that vanished between the check and the move (ENOENT from a concurrent restore) is skipped, never thrown', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    parkAgentlensSurfaces(dirs)
    const gone = parkedDir(f, SKILL_NAMES[0])
    fs.rmSync(gone, { recursive: true }) // the winner of the race already moved it
    const nodeFs = require('fs') as typeof import('fs') // the real module: under esModuleInterop `import * as fs` is a getter-only copy
    const real = nodeFs.existsSync
    nodeFs.existsSync = ((p: fs.PathLike): boolean => String(p) === gone ? true : real(p)) as typeof fs.existsSync
    try {
      const restored = restoreParkedSurfaces(dirs).restored
      assert.ok(!restored.includes(path.join(f.skillsDir, SKILL_NAMES[0])), 'the vanished name is skipped')
      assert.strictEqual(restored.length, SKILL_NAMES.length - 1, 'every other parked skill still came back')
    } finally { nodeFs.existsSync = real }
  })

  // The other half of the same race: the winner put a COPY live between the loser's check and its rename, so the rename fails with
  // ENOTEMPTY/EEXIST (a non-empty live directory). Same pin as above, but the check on the DESTINATION answers "absent" once.
  test('(restore race) a name that became live between the check and the move (ENOTEMPTY/EEXIST from a concurrent restore) is skipped silently: a live directory is not a blocker, never thrown', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    parkAgentlensSurfaces(dirs)
    const live = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.mkdirSync(live, { recursive: true })
    fs.writeFileSync(path.join(live, 'SKILL.md'), 'the winner put this live')
    const nodeFs = require('fs') as typeof import('fs') // the real module: under esModuleInterop `import * as fs` is a getter-only copy
    const real = nodeFs.existsSync
    let lied = false
    nodeFs.existsSync = ((p: fs.PathLike): boolean => { if (String(p) === live && !lied) { lied = true; return false } return real(p) }) as typeof fs.existsSync
    try {
      const { restored, skipped } = restoreParkedSurfaces(dirs)
      assert.deepStrictEqual(skipped, [], 'a live directory is a live skill: skipped silently, not reported')
      assert.ok(lied, 'the pin fired: the check saw the destination as absent')
      assert.ok(!restored.includes(live), 'the name that became live is skipped')
      assert.strictEqual(restored.length, SKILL_NAMES.length - 1, 'every other parked skill still came back')
    } finally { nodeFs.existsSync = real }
    assert.strictEqual(fs.readFileSync(path.join(live, 'SKILL.md'), 'utf8'), 'the winner put this live', 'the live copy is untouched')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'the parked copy stays')
  })

  // The destination of the skip is tested with lstat: renaming a directory over a plain FILE or over a SYMLINK fails ENOTDIR (not
  // ENOTEMPTY/EEXIST), and a dangling symlink reads as absent to existsSync, so the earlier existsSync-based skip threw on it.
  test('(occupied destination) a plain file at the destination (ENOTDIR from the rename) is skipped, never thrown; the parked copy stays', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    parkAgentlensSurfaces(dirs)
    const live = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.writeFileSync(live, 'a file stands where the skill directory goes')
    const nodeFs = require('fs') as typeof import('fs') // the real module: under esModuleInterop `import * as fs` is a getter-only copy
    const real = nodeFs.existsSync
    let lied = false
    nodeFs.existsSync = ((p: fs.PathLike): boolean => { if (String(p) === live && !lied) { lied = true; return false } return real(p) }) as typeof fs.existsSync
    try {
      const { restored, skipped } = restoreParkedSurfaces(dirs)
      assert.deepStrictEqual(skipped, [{ to: live, what: 'file' }], 'the plain file is reported')
      assert.ok(lied, 'the pin fired: the check saw the destination as absent, so the rename ran and failed')
      assert.ok(!restored.includes(live), 'the occupied name is skipped')
      assert.strictEqual(restored.length, SKILL_NAMES.length - 1, 'every other parked skill still came back')
    } finally { nodeFs.existsSync = real }
    assert.strictEqual(fs.readFileSync(live, 'utf8'), 'a file stands where the skill directory goes', 'the file is untouched')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'the parked copy stays')
  })

  test('(occupied destination) a dangling symlink at the destination (invisible to existsSync) is skipped, never thrown; the parked copy stays', () => {
    const f = s.f()
    const dirs = surfaceDirs(f)
    parkAgentlensSurfaces(dirs)
    const live = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.symlinkSync(path.join(f.home, 'nowhere'), live)
    assert.ok(!fs.existsSync(live) && fs.lstatSync(live).isSymbolicLink(), 'baseline: existsSync says absent, lstat says a symlink stands there')
    const { restored, skipped } = restoreParkedSurfaces(dirs)
    assert.deepStrictEqual(skipped, [{ to: live, what: 'symlink' }], 'the dangling symlink is reported')
    assert.ok(!restored.includes(live), 'the occupied name is skipped')
    assert.strictEqual(restored.length, SKILL_NAMES.length - 1, 'every other parked skill still came back')
    assert.ok(fs.lstatSync(live).isSymbolicLink(), 'the symlink is untouched')
    assert.ok(fs.existsSync(path.join(parkedDir(f, SKILL_NAMES[0]), 'SKILL.md')), 'the parked copy stays')
  })
  // The seam is the injected `stderr`: ensureInstalled calls it for a stale-env warning AFTER the first detectDrift and BEFORE
  // takeLock, so a settings.json edit made from it lands exactly in the window the in-lock guard exists for. The warning needs
  // CLAUDECODE=1 and a shell OTEL_* value that differs from our file.
  test('(9) the foreign check of the restore runs INSIDE the lock: a foreign key that appears after the first detectDrift stops the restore', async () => {
    const fx = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://old.corp.example/otlp' })
    try {
      await installAll(fx)
      armKillSwitch('ops', fx.dataDir)
      parkAgentlensSurfaces({ dataDir: fx.dataDir, skillsDir: fx.skillsDir, rulesDir: path.join(fx.home, '.claude', 'rules') })
      let injected = false
      const stderr = (line: string): void => {
        if (injected || !line.includes('stale session env')) return
        injected = true
        const cfg = readSettings(fx); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(fx, cfg) // the foreign key lands after `first`
      }
      await maybeAutoSetup(['budget'], { ctx: fx.ctx, repair: recorder().repair, stderr })
      assert.ok(injected, 'the seam fired: the stale-env warning ran between the first detect and the lock')
      for (const name of SKILL_NAMES) {
        assert.ok(!fs.existsSync(path.join(fx.skillsDir, name)), `${name} must NOT be restored over a foreign setup`)
        assert.ok(fs.existsSync(path.join(fx.dataDir, 'disabled-surfaces', 'skills', name, 'SKILL.md')), `${name} stays parked`)
      }
    } finally { fx.cleanup() }
  })

  test('(8) --force-install-telemetry under an "ops" switch: "ops" stays armed, the skills are live, the message does not say the switch was lifted', async () => {
    const f = s.f()
    const original = fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8')
    armKillSwitch('ops', f.dataDir)
    parkAgentlensSurfaces(surfaceDirs(f))
    const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: recorder(['skill']).repair, stderr: l.say }), null)
    assert.ok(fs.existsSync(killSwitchPath(f.dataDir)), 'the operator switch is still armed: a force install does not lift it')
    assert.strictEqual(flagReason(f), 'ops', 'a force install is the override of a FOREIGN setup, not the undo of the operator disable')
    assert.strictEqual(fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8'), original, 'the skills are live and byte-identical')
    const done = l.out.find(x => x.includes('--force-install-telemetry applied')) ?? ''
    assert.ok(!/was lifted/.test(done) && done.includes('stays armed'), done)
  })

  test('(8) --force-install-telemetry over a FOREIGN-armed switch: the foreign setup is overwritten, the skills come back and the switch IS lifted', async () => {
    const f = s.f()
    const original = fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8')
    const cfg = readSettings(f); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, cfg)
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
    assert.ok(killSwitchArmedForForeign(f.dataDir) && !fs.existsSync(skill0(f)), 'baseline: armed for the foreign setup, skills parked')
    const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: recorder(['otel-env', 'skill']).repair, stderr: l.say }), null)
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'the switch armed for the foreign setup is lifted')
    assert.strictEqual(fs.readFileSync(path.join(skill0(f), 'SKILL.md'), 'utf8'), original)
    assert.strictEqual(readSettings(f).env!.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://localhost:4318')
    assert.ok(l.out.some(x => x.includes('armed for the foreign setup was lifted')), l.out.join('|'))
  })

  // B13 (card): forceInstallTelemetry calls overrideKillSwitchEnv, which makes killSwitchHalf ignore AGENTLENS_DISABLED=1. With no
  // flag file, rawBodiesHeldAbsent then read "not disabled" and the force install WROTE OTEL_LOG_RAW_API_BODIES — a collection write
  // under the switch. The env half must hold the key absent whatever the override says.
  test('(B13) a force install under AGENTLENS_DISABLED=1 with NO flag file never writes the raw-body key', async () => {
    const f = s.f()
    process.env.AGENTLENS_DISABLED = '1' // fixtureSuite restores it
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOG_RAW_API_BODIES
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    writeSettings(f, cfg)
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'baseline: the env half is the only half armed')
    const l = lines()
    assert.strictEqual(await forceInstallTelemetry('budget', { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l.say, env: { AGENTLENS_DISABLED: '1' } }), null)
    const env = readSettings(f).env!
    assert.strictEqual(env.OTEL_LOGS_EXPORT_INTERVAL, '5000', 'the telemetry step really ran')
    assert.ok(!(RAW_BODIES_KEY in env), 'the raw-body key must stay absent while AGENTLENS_DISABLED=1 is set')
    assert.ok(l.out.some(x => x.includes('overrode AGENTLENS_DISABLED') && x.includes(`${RAW_BODIES_KEY} stays absent`)), l.out.join('|'))
  })

  // The accepted launch state behind the D13 server skip: P1 restores under a foreign-armed flag whose foreign setup is gone, but the
  // lift needs every repair to succeed, so a launch whose otel-env repair FAILS leaves the skills live and the flag still foreign. It is
  // transient: the next launch that succeeds lifts the flag. A failed repair never refuses the verb (ensureInstalled returns null).
  // The second launch stubs otel-env on purpose: the real step lifts a foreign-armed flag itself (stepOtel), which would hide the launch-only lift.
  test('(P1, failed repair) a foreign-armed flag with the foreign setup gone: a launch whose otel-env repair FAILS leaves the skills live and the flag foreign; the next launch lifts it', async () => {
    const f = s.f()
    armKillSwitch(FOREIGN_REASON, f.dataDir)
    dropRawBodyKey(f) // the foreign arm (step 2a) writes nothing; the held-absent raw-body key is dropped here so it is not a second, unrelated otel-env drift. The missing interval key below is the drift under test.
    const cfg = readSettings(f); delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL; writeSettings(f, cfg)
    parkAgentlensSurfaces(surfaceDirs(f))
    for (const name of SKILL_NAMES) assert.ok(!fs.existsSync(path.join(f.skillsDir, name)), `baseline: ${name} parked`)
    const failedCalls: Step[] = []; const l1 = lines()
    const failing = async (step: Step): Promise<RepairOutcome> => { failedCalls.push(step); return step === 'otel-env' ? { ok: false, detail: 'boom' } : { ok: true, detail: 'recorded' } }
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: failing, stderr: l1.say }), null, 'a failed repair does not refuse the verb')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} is live after the failed launch`)
    assert.deepStrictEqual(failedCalls, ['otel-env'], 'the otel-env repair ran and failed; P1 restored the skills by move, so no skill step')
    assert.strictEqual(flagReason(f), FOREIGN_REASON, 'the flag stays foreign: no lift without a successful repair')
    assert.ok(l1.out.some(x => x.includes('could not restore telemetry env')), l1.out.join('|'))
    // The switch clause of the put-back line, launch + foreign-armed flag: the lift is promised, not "stays armed" (false on this path).
    const putBack1 = l1.out.filter(x => x.includes('put back'))
    assert.strictEqual(putBack1.length, 1, l1.out.join('|'))
    assert.ok(putBack1[0].includes("the switch armed for the foreign setup is lifted once this launch's repairs succeed") && !putBack1[0].includes('stays armed') && !putBack1[0].includes('AGENTLENS_DISABLED'), putBack1[0])
    const r2 = recorder(); const l2 = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r2.repair, stderr: l2.say }), null)
    assert.ok(!fs.existsSync(killSwitchPath(f.dataDir)), 'the next successful launch lifts the foreign-armed flag')
    assert.deepStrictEqual(r2.calls, ['otel-env', 'otel-env'], 'the repair, then the converge that follows the lift')
    assert.ok(l2.out.some(x => x.includes('hooks and skills re-enabled')), l2.out.join('|'))
  })

  // M2 (review of d2): before d2 a switch made the launch return before the first-run FULL setup; now the launch runs it under the
  // switch, and the full setup ends by starting a server. Starting is allowed under the switch (no-collection mode, c2), but the
  // NO_REVIVE brake must still stop it: stepServer reads it in ctx.dataDir, and the full setup goes through that step. The control run
  // (no brake) must reach the spawn, or the braked runs prove nothing; it is the slow part (the setup waits for the server), so it runs
  // once, for the operator flag plus the env half. AGENTLENS_ALCORE=/usr/bin/false makes the spawn harmless (exits at once), and the
  // ports are free ones, never 4318/3000/4316.
  // Mutation note: disabling the brake check in stepServer is proved red on the FIRST braked leg only (the operator flag): the first
  // failing assert ends this test, so the env-half and both legs never run under the mutation; they share the code path.
  test('(M2) a first-run launch under the switch runs the full setup, and the revive brake still stops its server start (operator flag, env half, both)', async function () {
    this.timeout(240_000)
    const firstRun = async (how: 'operator flag' | 'env half' | 'both', braked: boolean): Promise<{ spawned: boolean; skills: boolean; out: string[] }> => {
      const fx = makeFx()
      const saved = { dir: process.env.AGENTLENS_DATA_DIR, alcore: process.env.AGENTLENS_ALCORE, off: process.env.AGENTLENS_DISABLED, home: process.env.HOME }
      try {
        process.env.AGENTLENS_DATA_DIR = fx.dataDir
        process.env.AGENTLENS_ALCORE = '/usr/bin/false'
        // The real runSetup runs in this process, and some of its steps resolve os.homedir() (the spool-agent plist check/migration under
        // ~/Library/LaunchAgents in setup.ts, the telemetryConfig defaults, the launchd plist path): os.homedir() reads $HOME on POSIX, so the
        // fixture home keeps a developer's real ~ out of the run. (POSIX only; CI runs ubuntu-latest, and publish.yml leaves win32 out.)
        process.env.HOME = fx.home
        // Precondition guard: fails if `process.env.HOME = fx.home` above is removed, or if Node stops following $HOME for os.homedir().
        assert.strictEqual(os.homedir(), fx.home, 'os.homedir() follows $HOME, so the real ~ is out of the run')
        if (how !== 'env half') armKillSwitch('ops', fx.dataDir)
        if (how !== 'operator flag') process.env.AGENTLENS_DISABLED = '1'; else delete process.env.AGENTLENS_DISABLED
        if (braked) fs.writeFileSync(noRevivePath(fx.dataDir), 'brake\n')
        const ctx: Ctx = { ...fx.ctx, otlpPort: await freePort(), uiPort: await freePort(), mcpPort: await freePort() }
        const l = lines()
        await ensureInstalled('launch', 'budget', { ctx, stderr: l.say })
        return { spawned: fs.existsSync(path.join(fx.dataDir, 'server.log')), skills: fs.existsSync(path.join(fx.skillsDir, SKILL_NAMES[0], 'SKILL.md')), out: l.out }
      } finally {
        for (const [k, v] of [['AGENTLENS_DATA_DIR', saved.dir], ['AGENTLENS_ALCORE', saved.alcore], ['AGENTLENS_DISABLED', saved.off], ['HOME', saved.home]] as const) {
          if (v === undefined) delete process.env[k]; else process.env[k] = v
        }
        fx.cleanup()
      }
    }
    const free = await firstRun('both', false)
    assert.ok(free.skills, 'control: the full setup ran under the switch: ' + free.out.join('|'))
    assert.ok(free.spawned, 'control: without the brake the full setup reaches the server spawn (no-collection mode): ' + free.out.join('|'))
    for (const how of ['operator flag', 'env half', 'both'] as const) {
      const braked = await firstRun(how, true)
      assert.ok(braked.skills, `${how}: the full setup still ran: ` + braked.out.join('|'))
      assert.ok(!braked.spawned, `${how}: the revive brake stopped the server start: ` + braked.out.join('|'))
    }
  })
})

suite('enable — the telemetry verdict comes first, then the restore, then the switch is lifted', () => {
  const s = fixtureSuite(true)

  test('enable with foreign present ends DISABLED: switch armed, skills moved, nothing written, no restore ran', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'
    writeSettings(f, cfg)
    armKillSwitch('operator reason') // the operator had disabled it, then runs `enable`
    const bytes = fs.readFileSync(f.settingsPath, 'utf8')
    const r = recorder(); const l = lines()
    assert.strictEqual(await runEnableCli(false, { ctx: f.ctx, repair: r.repair, stderr: l.say }), EXIT.CONFIG)
    assert.deepStrictEqual(r.calls, [], 'a restore running before the verdict (or at all) would be a bug')
    assert.ok(killSwitchArmedForForeign(), 're-armed with the foreign reason, even though enable was just run')
    // WHY (TRDD-RBBEX59R D10): `enable` replaces the operator reason on purpose (replaceReason). The operator asked to lift
    // their own switch and the foreign setup refuses it; the foreign reason records that the lift waits for the foreign setup to go.
    assert.ok(fs.readFileSync(killSwitchPath(f.dataDir), 'utf8').includes(`Reason: ${FOREIGN_REASON}`), 'the flag in f.dataDir carries FOREIGN_REASON')
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    assert.ok(!fs.existsSync(path.join(f.skillsDir, SKILL_NAMES[0])), 'skills moved aside')
    assert.ok(l.out.join('\n').startsWith('agentlenspro is DISABLED — enable did not run.'))
  })

  test('foreign removed, then enable: telemetry written FIRST, then skills restored, then the switch is disarmed', async () => {
    const f = s.f()
    // After d2 an operator `disable` parks nothing, so "skills restored" needs a skill that is MISSING (the skill step repairs it).
    armKillSwitch('operator reason', f.dataDir)
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[0]), { recursive: true })
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    writeSettings(f, cfg)
    const r = recorder(['otel-env', 'skill'])
    const log = console.log
    console.log = quiet
    let code: number
    try { code = await runEnableCli(false, { ctx: f.ctx, repair: r.repair, stderr: lines().say }) } finally { console.log = log }
    assert.strictEqual(code, EXIT.OK)
    // The telemetry repair is the FIRST action; the trailing one is the converge after the lift, which writes the
    // raw-body key the pre-lift converge held absent (TRDD-RBBEX59R: every lift is followed by one telemetry converge).
    assert.deepStrictEqual(r.calls, ['otel-env', 'skill', 'otel-env'], 'the telemetry repair is the FIRST action')
    assert.ok(!agentlensDisabled(), 'switch disarmed')
    assert.strictEqual(readSettings(f).env!.OTEL_LOGS_EXPORT_INTERVAL, '5000')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} restored`)
  })

  // The put-back line (P1) is printed inside `enable` too, and the operator enable disarms right after: a "stays armed" clause there
  // would be false by the time the operator reads it, so trigger "enable" prints the count and the directory and nothing about the switch.
  test('enable with skills a pre-d2 disable parked: the put-back line carries NO switch clause (the enable lifts the switch itself)', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    parkAgentlensSurfaces(surfaceDirs(f))
    const l = lines()
    const log = console.log
    console.log = quiet
    let code: number
    try { code = await runEnableCli(false, { ctx: f.ctx, repair: recorder(['skill']).repair, stderr: l.say }) } finally { console.log = log }
    assert.strictEqual(code, EXIT.OK)
    const putBack = l.out.filter(x => x.includes('put back'))
    assert.strictEqual(putBack.length, 1, l.out.join('|'))
    assert.ok(putBack[0].includes(`${SKILL_NAMES.length} parked skill(s) into ${f.skillsDir}`), putBack[0])
    assert.ok(!putBack[0].includes('armed') && !putBack[0].includes('kill-switch'), 'no switch clause: ' + putBack[0])
    assert.ok(!agentlensDisabled(), 'the operator enable lifted the switch')
  })
  // D10 and the review of 2a11875b (TRDD-RBBEX59R d2): the replacement of an operator reason belongs to the operator's own `enable`
  // ALONE. ensureInstalled is reached with trigger "enable" by forceInstallTelemetry too, so the keying is a deps flag (operatorEnable,
  // set by runEnableCli), never the trigger and never the verb.
  test('a refused ensureInstalled("enable") that is NOT the operator enable keeps the operator reason; runEnableCli replaces it', async () => {
    const f = s.f()
    const cfg = readSettings(f); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, cfg)
    armKillSwitch('ops', f.dataDir)
    assert.strictEqual(await ensureInstalled('enable', 'budget', { ctx: f.ctx, repair: recorder().repair, stderr: quiet }), EXIT.CONFIG)
    assert.strictEqual(flagReason(f), 'ops', 'trigger "enable" alone must not replace the reason: forceInstallTelemetry passes it too')
    assert.strictEqual(await runEnableCli(false, { ctx: f.ctx, repair: recorder().repair, stderr: quiet }), EXIT.CONFIG)
    assert.strictEqual(flagReason(f), FOREIGN_REASON, 'the operator enable replaces it (the lift waits for the foreign setup to go)')
  })

  // A regression guard, not a probe of the replaceReason keying: step 2a of ensureInstalled is UNREACHABLE from forceInstallTelemetry
  // (it clears processEnv, so the shell row never reaches the verdict, and forceInstall is set); the keying is held by the test above.
  test('--force-install-telemetry over a SHELL-scope OTEL_* export under an "ops" switch: writes settings.json, warns that it overrode the variable, keeps "ops"', async () => {
    const shellFx = makeFx({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://shell.corp.example/otlp' })
    process.env.AGENTLENS_DATA_DIR = shellFx.dataDir
    try {
      await installAll(shellFx)
      armKillSwitch('ops', shellFx.dataDir)
      const cfg = readSettings(shellFx); delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL; writeSettings(shellFx, cfg)
      const l = lines()
      assert.strictEqual(await forceInstallTelemetry('budget', { ctx: shellFx.ctx, repair: recorder(['otel-env']).repair, stderr: l.say }), null)
      assert.strictEqual(flagReason(shellFx), 'ops', 'a force install is not the operator enable: the operator reason survives')
      assert.strictEqual(readSettings(shellFx).env!.OTEL_LOGS_EXPORT_INTERVAL, '5000')
      assert.ok(l.out.some(x => x.includes('overrode OTEL_EXPORTER_OTLP_ENDPOINT')), l.out.join('|'))
    } finally { shellFx.cleanup() }
  })

  // The review of 2a11875b (e): a refused `enable` rewrote the flag and its mtime even when the flag was already foreign; (e) reads
  // that mtime as "armed at", so the rewrite must be skipped when the recorded reason is already FOREIGN_REASON.
  test('a refused enable against a flag that is ALREADY foreign leaves the flag untouched (mtime kept); an operator reason is replaced', async () => {
    const f = s.f()
    const cfg = readSettings(f); cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://gw.corp.example/otlp'; writeSettings(f, cfg)
    const old = new Date('2026-01-01T00:00:00Z')
    armKillSwitch(FOREIGN_REASON, f.dataDir)
    fs.utimesSync(killSwitchPath(f.dataDir), old, old)
    assert.strictEqual(await runEnableCli(false, { ctx: f.ctx, repair: recorder().repair, stderr: quiet }), EXIT.CONFIG)
    assert.strictEqual(fs.statSync(killSwitchPath(f.dataDir)).mtimeMs, old.getTime(), 'the flag was not rewritten')
    assert.strictEqual(flagReason(f), FOREIGN_REASON)
    // control: with an operator reason the same call DOES rewrite, so the mtime assertion above can fail
    armKillSwitch('ops', f.dataDir)
    fs.utimesSync(killSwitchPath(f.dataDir), old, old)
    assert.strictEqual(await runEnableCli(false, { ctx: f.ctx, repair: recorder().repair, stderr: quiet }), EXIT.CONFIG)
    assert.strictEqual(flagReason(f), FOREIGN_REASON)
    assert.ok(fs.statSync(killSwitchPath(f.dataDir)).mtimeMs > old.getTime(), 'an operator reason is replaced')
  })
})

suite('the kill-switch refuses no verb; --force-install-telemetry is consumed by the dispatcher (TRDD-RBBEX59R d1)', () => {
  fixtureSuite(false)

  test('armed the production way, the verbs that used to exit 69 run: a diagnostics tool, singular get_account_status, the bare launch', async () => {
    armKillSwitch('operator reason')
    // The production way (R2): killSwitchHalf() reads the env-default data dir, which fixtureSuite points at the temp dir.
    assert.strictEqual(killSwitchHalf(), 'file', 'precondition: the switch is armed')
    const diagnosticsCalls: string[][] = []
    const deps = { launchCheck: async (): Promise<number | null> => null, diagnostics: async (argv: string[]): Promise<void> => { diagnosticsCalls.push(argv) } }
    let started = 0
    const startServer = async (): Promise<void> => { started += 1 }
    const err = console.error
    let printed = ''
    console.error = (...a: unknown[]): void => { printed += `${a.join(' ')}\n` }
    try {
      assert.strictEqual(await cliMain(['get_burn_status'], startServer, deps), 0, 'a diagnostics tool is not refused')
      assert.strictEqual(await cliMain(['get_account_status'], startServer, deps), 0, 'the singular form proxies to the server')
      assert.strictEqual(await cliMain([], startServer, deps), 0, 'the bare launch starts the server')
    } finally { console.error = err }
    assert.deepStrictEqual(diagnosticsCalls, [['get_burn_status'], ['get_account_status']])
    assert.strictEqual(started, 1)
    assert.strictEqual(printed, '', 'nothing is printed to stderr: no refusal notice')
  })

  test('--force-install-telemetry is consumed by the dispatcher: no verb ever sees it', async () => {
    const log = console.log
    let printed = ''
    console.log = (...a: unknown[]): void => { printed += `${a.join(' ')}\n` }
    try {
      assert.strictEqual(await cliMain(['--force-install-telemetry', '--version'], async () => undefined), 0)
    } finally { console.log = log }
    assert.ok(/^\d+\.\d+\.\d+/.test(printed.trim()), printed)
  })
})

suite('telemetry verdict — only ROUTING keys can be foreign; under Claude Code the shell env is a snapshot', () => {
  const s = fixtureSuite(true)
  const verdictOf = (f: Fx, processEnv: NodeJS.ProcessEnv = {}): TelemetryVerdictRow[] => telemetryVerdict({
    settingsPath: f.settingsPath, markerPath: f.markerPath, dataDir: f.dataDir, otlpPort: 4318, managedSettingsPaths: [f.managedPath], processEnv,
  })
  const stateOf = (rows: TelemetryVerdictRow[], key: string, scope = 'user'): string | undefined => rows.find(r => r.key === key && r.scope === scope)?.state

  test('a loopback spelling of our endpoint (127.0.0.1, ::1, trailing slash) is OURS, not foreign, and needs no repair', async () => {
    const f = s.f()
    for (const spelling of ['http://127.0.0.1:4318', 'http://[::1]:4318/', 'http://localhost:4318/']) {
      const cfg = readSettings(f)
      cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = spelling
      writeSettings(f, cfg)
      assert.strictEqual(stateOf(verdictOf(f), 'OTEL_EXPORTER_OTLP_ENDPOINT'), 'OURS', spelling)
      const r = recorder()
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say }), null, spelling)
      assert.deepStrictEqual(r.calls, [], spelling)
    }
  })

  test('a changed export interval is CONVERGED (one "converged <key>" line), never foreign', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_LOGS_EXPORT_INTERVAL = '60000'
    writeSettings(f, cfg)
    assert.strictEqual(stateOf(verdictOf(f), 'OTEL_LOGS_EXPORT_INTERVAL'), 'CONVERGE')
    const l = lines()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l.say }), null)
    assert.strictEqual(readSettings(f).env!.OTEL_LOGS_EXPORT_INTERVAL, '5000')
    assert.ok(l.out.includes('agentlenspro: converged OTEL_LOGS_EXPORT_INTERVAL'), l.out.join('|'))
    assert.ok(!agentlensDisabled())
  })

  test('OTEL_LOG_USER_PROMPTS=0 is CONVERGED to agentlenspro\'s value, not foreign', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_LOG_USER_PROMPTS = '0'
    writeSettings(f, cfg)
    assert.strictEqual(stateOf(verdictOf(f), 'OTEL_LOG_USER_PROMPTS'), 'CONVERGE')
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: lines().say }), null)
    assert.strictEqual(readSettings(f).env!.OTEL_LOG_USER_PROMPTS, '1')
  })

  test('OTEL_RESOURCE_ATTRIBUTES / OTEL_SERVICE_NAME (not managed, not routing) are ignored everywhere', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_RESOURCE_ATTRIBUTES = 'team=x'
    cfg.env!.OTEL_SERVICE_NAME = 'corp-claude'
    writeSettings(f, cfg)
    const shell = { OTEL_RESOURCE_ATTRIBUTES: 'a=b', OTEL_SERVICE_NAME: 'svc' }
    const rows = verdictOf(f, shell)
    assert.ok(!rows.some(r => /RESOURCE_ATTRIBUTES|SERVICE_NAME/.test(r.key)))
    assert.deepStrictEqual(rows.filter(r => r.state === 'FOREIGN'), [])
    const r = recorder()
    assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: r.repair, stderr: lines().say }), null)
    assert.deepStrictEqual(r.calls, [])
  })

  test('a real remote endpoint is FOREIGN', () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp'
    writeSettings(f, cfg)
    assert.strictEqual(stateOf(verdictOf(f), 'OTEL_EXPORTER_OTLP_ENDPOINT'), 'FOREIGN')
  })

  test('tuning keys differing in the SHELL or managed settings are ignored (only the user file converges them)', () => {
    const f = s.f()
    fs.mkdirSync(path.dirname(f.managedPath), { recursive: true })
    fs.writeFileSync(f.managedPath, JSON.stringify({ env: { OTEL_LOGS_EXPORT_INTERVAL: '1', OTEL_LOG_USER_PROMPTS: '0' } }))
    const rows = verdictOf(f, { OTEL_LOGS_EXPORT_INTERVAL: '1' })
    assert.deepStrictEqual(rows.filter(r => r.scope !== 'user'), [])
  })

  test('under Claude Code a differing shell OTEL_* value is a STALE snapshot: one warning, NOT disabled; equal to the file = fine; outside Claude Code the same value is FOREIGN', async () => {
    const stale = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://old.corp.example/otlp' })
    try {
      await installAll(stale)
      const r = recorder(); const l = lines()
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: stale.ctx, repair: r.repair, stderr: l.say }), null)
      assert.ok(!agentlensDisabled(), 'a stale snapshot must never disable')
      assert.deepStrictEqual(r.calls, [])
      assert.strictEqual(l.out.filter(x => x.includes('stale session env')).length, 1)
      assert.ok(l.out[0].includes('restart Claude Code') && l.out[0].includes('OTEL_EXPORTER_OTLP_ENDPOINT'))
    } finally { stale.cleanup() }
    const fresh = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318' })
    try {
      await installAll(fresh)
      const l = lines()
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: fresh.ctx, repair: recorder().repair, stderr: l.say }), null)
      assert.deepStrictEqual(l.out, [], 'equal to the current file: nothing to say')
    } finally { fresh.cleanup() }
    const outside = makeFx({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://old.corp.example/otlp' })
    try {
      await installAll(outside)
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: outside.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
    } finally { outside.cleanup() }
  })
})

suite('setup --dry-run and per-launch opt-out never mutate anything', () => {
  const s = fixtureSuite(true)

  function snapshot(f: Fx): string {
    const files = [f.settingsPath, f.markerPath]
    return files.map(p => (fs.existsSync(p) ? crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') : 'absent')).join('|')
      + `|${fs.readdirSync(path.dirname(f.settingsPath)).sort().join(',')}|${SKILL_NAMES.filter(n => fs.existsSync(path.join(f.skillsDir, n))).length}|${agentlensDisabled()}`
  }

  test('the otel-env step in dry-run prints the per-key verdict for a FOREIGN config and writes/arms/moves nothing', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp'
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    cfg.env!.OTEL_LOG_USER_PROMPTS = '0'
    writeSettings(f, cfg)
    const before = snapshot(f)
    const { result } = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, dryRun: true })
    const d = result.detail ?? ''
    for (const w of ['FOREIGN', 'ABSENT', 'CONVERGE', 'OURS']) assert.ok(d.includes(w), `${w} missing from: ${d}`)
    assert.strictEqual(snapshot(f), before, 'settings, marker, backups, skills and the kill-switch are all untouched')
    assert.ok(!agentlensDisabled())
  })

  test('the otel-env step in dry-run on a healthy-but-incomplete config lists ABSENT rows and writes nothing', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    writeSettings(f, cfg)
    const before = snapshot(f)
    const { result } = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, dryRun: true })
    assert.ok((result.detail ?? '').includes('ABSENT') && (result.detail ?? '').includes('OTEL_LOGS_EXPORT_INTERVAL'))
    assert.strictEqual(snapshot(f), before)
  })

  test('AGENTLENS_NO_AUTOSETUP=1 and every excluded verb touch NO ctx path at all (zero settings reads or writes)', async () => {
    const f = s.f()
    const touched: string[] = []
    const spy = new Proxy(f.ctx, { get(t, k, r) { touched.push(String(k)); return Reflect.get(t, k, r) } })
    for (const verb of AUTOSETUP_EXCLUDED_VERBS) {
      assert.strictEqual(await maybeAutoSetup([verb], { ctx: spy, repair: recorder().repair, stderr: lines().say }), null, verb)
    }
    assert.deepStrictEqual(touched, [], `excluded verbs read ctx: ${touched.join(',')}`)
    for (const verb of ['statusline', 'hook', 'gate', 'review-gate', 'review-supervisor', 'delegate-gate']) assert.ok(AUTOSETUP_EXCLUDED_VERBS.has(verb), verb)
    const foreign = makeFx(); // opt-out with a foreign config: still nothing, not even a read
    try {
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: spy, repair: recorder().repair, stderr: lines().say, env: { AGENTLENS_NO_AUTOSETUP: '1' } }), null)
      assert.deepStrictEqual(touched, [], 'AGENTLENS_NO_AUTOSETUP=1 must stop at the env check')
    } finally { foreign.cleanup() }
  })
})

suite('server verbs under DISABLED pass the dispatcher and START, in no-collection mode (TRDD-RBBEX59R c2)', () => {
  fixtureSuite(false)

  test('`server start` and both `--supervise` forms spawn with --no-collection', async function () {
    // They used to refuse before spawning anything. Under the switch the server now runs storing nothing, so the
    // guards answer. A fake alcore records each argv and exits at once.
    this.timeout(40_000)
    armKillSwitch('x')
    const data = process.env.AGENTLENS_DATA_DIR!
    const fake = makeFakeAlcore(path.join(data, 'fake'))
    const flagged = (): boolean => fake.calls().some(c => c.includes('--no-collection') && c[c.indexOf('--data-dir') + 1] === data)
    // `server start` runs in-process through the dispatcher: it reaches the spawn and fails only because the fake exits.
    const saved = { alcore: process.env.AGENTLENS_ALCORE, noAuto: process.env.AGENTLENS_NO_AUTOSETUP }
    process.env.AGENTLENS_ALCORE = fake.bin
    process.env.AGENTLENS_NO_AUTOSETUP = '1'
    try {
      await assert.rejects(() => cliMain(['server', 'start'], async () => undefined), /exited during startup/, 'server start')
    } finally {
      if (saved.alcore === undefined) delete process.env.AGENTLENS_ALCORE; else process.env.AGENTLENS_ALCORE = saved.alcore
      if (saved.noAuto === undefined) delete process.env.AGENTLENS_NO_AUTOSETUP; else process.env.AGENTLENS_NO_AUTOSETUP = saved.noAuto
    }
    assert.ok(flagged(), `server start: ${JSON.stringify(fake.calls())}`)
    // The supervise forms never return (runSupervise owns the process), so each runs in a child node process.
    for (const [fn, argv] of [['serverCommand', ['start', '--supervise']], ['daemonCommand', ['start', '--supervise']]] as const) {
      const before = fake.calls().length
      const env: NodeJS.ProcessEnv = { ...process.env, AGENTLENS_DATA_DIR: data, AGENTLENS_ALCORE: fake.bin, AGENTLENS_MCP_URL: 'http://127.0.0.1:1/mcp' }
      delete env.AGENTLENS_DISABLED
      const child = spawnCliModule('serverControl.js', fn, [argv], env)
      try {
        assert.ok(await waitFor(() => fake.calls().length > before, 15_000), `${fn} ${argv.join(' ')} must spawn`)
        assert.ok(fake.calls().slice(before).every(c => c.includes('--no-collection')), `${fn}: ${JSON.stringify(fake.calls().slice(before))}`)
      } finally { await stopChild(child) }
    }
  })
})

// TRDD-YL3EWT6N item 3: `server|daemon start|restart` run the install check too — they are excluded from the
// per-launch check (maybeAutoSetup) because hooks reach them, so before this a server start never repaired anything.
// Real files in a temp HOME; only the repair runner is injected (it runs the REAL step where a test restores).
suite('server start — the install heals itself when the server is started (TRDD-YL3EWT6N)', () => {
  const s = fixtureSuite(true)
  const skill0 = (f: Fx): string => path.join(f.skillsDir, SKILL_NAMES[0])

  test('server start/restart and daemon start/restart restore a missing skill; stop, status and revive never run the check', async () => {
    const f = s.f()
    for (const argv of [['server', 'start'], ['server', 'restart'], ['daemon', 'start', '--supervise'], ['daemon', 'restart']]) {
      fs.rmSync(skill0(f), { recursive: true })
      const r = recorder(['skill']); const l = lines()
      await autoSetupOnServerStart(argv, { ctx: f.ctx, repair: r.repair, stderr: l.say })
      assert.deepStrictEqual(r.calls, ['skill'], argv.join(' '))
      assert.ok(fs.existsSync(path.join(skill0(f), 'SKILL.md')), `${argv.join(' ')} must restore the skill`)
      assert.ok(l.out.some(x => x.includes('restored skills')), l.out.join('|'))
    }
    fs.rmSync(skill0(f), { recursive: true })
    for (const argv of [['server', 'stop'], ['server', 'status'], ['server', 'revive'], ['daemon', 'status'], ['daemon'], ['budget']]) {
      const r = recorder(['skill']); const l = lines()
      await autoSetupOnServerStart(argv, { ctx: f.ctx, repair: r.repair, stderr: l.say })
      assert.deepStrictEqual(r.calls, [], `${argv.join(' ')} must not run the check (revive is the hook path)`)
      assert.deepStrictEqual(l.out, [])
    }
  })

  test('AGENTLENS_NO_AUTOSETUP=1: a server start does not repair', async () => {
    const f = s.f()
    fs.rmSync(skill0(f), { recursive: true })
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say, env: { AGENTLENS_NO_AUTOSETUP: '1' } })
    assert.deepStrictEqual(r.calls, [])
    assert.deepStrictEqual(l.out, [])
    assert.ok(!fs.existsSync(skill0(f)), 'nothing restored')
  })

  test('a fresh lock held by another process: the server start skips the repair AND says so in one line', async () => {
    const f = s.f()
    fs.rmSync(skill0(f), { recursive: true })
    fs.writeFileSync(path.join(f.dataDir, '.autosetup.lock'), '')
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, [])
    assert.deepStrictEqual(l.out, ['agentlenspro: install check skipped: another agentlenspro is repairing'])
    // The launch path keeps its silent skip — only the server trigger reports it.
    const l2 = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder().repair, stderr: l2.say })
    assert.deepStrictEqual(l2.out, [], 'a launch still skips silently')
  })

  test('Claude Code absent (no ~/.claude, no `claude` on PATH): skipped and nothing created; a `claude` on PATH alone counts as present', async () => {
    const e = makeFx()
    try {
      const binOnly = path.join(e.home, 'bin')
      const ctx: Ctx = { ...e.ctx, pathEnv: binOnly }
      assert.strictEqual(claudeCodePresent(ctx), false)
      const r = recorder(); const l = lines()
      await autoSetupOnServerStart(['server', 'start'], { ctx, repair: r.repair, stderr: l.say, fullSetup: async () => { throw new Error('full setup must not run') } })
      assert.deepStrictEqual(r.calls, [])
      assert.deepStrictEqual(l.out, [])
      assert.ok(!fs.existsSync(path.join(e.home, '.claude')), 'no ~/.claude tree is created where Claude Code is absent')
      fs.writeFileSync(path.join(binOnly, 'claude'), '#!/bin/sh\nexit 0\n')
      fs.chmodSync(path.join(binOnly, 'claude'), 0o755)
      assert.strictEqual(claudeCodePresent(ctx), true)
      // fullSetup is injected so a regression onto the launch-only first-run path is a FAILED assert, never a real
      // runSetup — which would start a real collector on the fixture's data dir.
      let full = 0
      const r2 = recorder()
      await autoSetupOnServerStart(['server', 'start'], { ctx, repair: r2.repair, stderr: lines().say, fullSetup: async () => { full++; return { ok: true } } })
      assert.strictEqual(full, 0, 'a server start never runs the first-run full setup (it starts a server)')
      assert.deepStrictEqual(r2.calls, ['otel-env', 'review-mod', 'hooks', 'skill'], 'nothing installed + Claude present: the per-piece repairs, never a full setup')
    } finally { e.cleanup() }
  })

  test('a server start under a switch armed for FOREIGN telemetry, with the foreign setup gone, leaves the skills parked and the flag foreign (D13, 6b)', async () => {
    const f = s.f()
    armKillSwitch(FOREIGN_REASON, f.dataDir)
    parkAgentlensSurfaces(surfaceDirs(f))
    assert.ok(!fs.existsSync(skill0(f)), 'baseline: the skill is parked')
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, [])
    assert.ok(!fs.existsSync(skill0(f)), 'the skill stays parked: a server start never lifts a foreign switch, and restoring without lifting would leave the flag saying foreign over live skills')
    assert.ok(killSwitchArmedForForeign(f.dataDir), 'the flag stays foreign')
  })

  test('a server start with a foreign setup PRESENT returns before any restore or repair: the skills stay parked and the flag stays foreign (6a pins the early return at the conflicts block, which holds without the D13 skip)', async () => {
    const f = s.f()
    armKillSwitch(FOREIGN_REASON, f.dataDir)
    parkAgentlensSurfaces(surfaceDirs(f))
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example:4318/v1'
    writeSettings(f, cfg)
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, [])
    assert.ok(!fs.existsSync(skill0(f)), 'the skill stays parked')
    assert.ok(killSwitchArmedForForeign(f.dataDir))
  })

  test('a server start under an OPERATOR switch repairs (the switch stops only collection) and restores skills a pre-d2 disable parked, without lifting (1, 3)', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f) // as `disable` does
    fs.rmSync(path.join(f.skillsDir, SKILL_NAMES[1]), { recursive: true })
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'], 'a missing skill is repaired under the operator switch')
    assert.ok(fs.existsSync(path.join(f.skillsDir, SKILL_NAMES[1], 'SKILL.md')))
    assert.ok(agentlensDisabled(), 'the switch stays armed: a server start never lifts')
    // pre-d2 parked skills: a restore, not a repair
    parkAgentlensSurfaces(surfaceDirs(f))
    const r2 = recorder(['skill'])
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r2.repair, stderr: lines().say })
    assert.deepStrictEqual(r2.calls, [], 'restored by move, so the skill step has nothing to do')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} back`)
    assert.ok(agentlensDisabled())
  })

  // Output contract of a server start: AT MOST one put-back line (it covers every parked skill) plus one line per repaired step, nothing else.
  // Skills parked (a pre-d2 disable) under an operator flag, plus exactly one other drift: a missing agent. The 'restored agents' line is ensureInstalled's per-piece report for the drifted piece; the stubbed step (skill) prints nothing itself.
  // The drift is an agent, not a telemetry key: a repaired otel-env step also prints one 'converged <key>' line per CHANGED key (a missing key prints none); the telemetry case is the sibling test.
  test('a server start prints one put-back line for all parked skills plus one line per repaired step, nothing else', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir) // not foreign-armed: under a foreign-armed flag the D13 skip returns before anything prints
    dropRawBodyKey(f) // as `disable` does, so the held-absent raw-body key is not a second, unrelated drift
    parkAgentlensSurfaces(surfaceDirs(f))
    fs.rmSync(path.join(f.agentsDir, `${AGENT_NAMES[0]}.md`))
    const r = recorder(); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['skill'], 'only the agent drift is repaired; the skills came back by move')
    for (const name of SKILL_NAMES) assert.ok(fs.existsSync(path.join(f.skillsDir, name, 'SKILL.md')), `${name} put back`)
    assert.strictEqual(l.out.length, 2, l.out.join('|'))
    assert.strictEqual(l.out.filter(x => x.startsWith('agentlenspro: put back ') && x.includes(`${SKILL_NAMES.length} parked skill(s)`)).length, 1, 'one put-back line, covering all skills: ' + l.out.join('|'))
    assert.ok(l.out.some(x => x.startsWith('agentlenspro: put back ') && x.includes('; the kill-switch stays armed (collection stays off)')), 'the put-back line carries the server-trigger operator clause: ' + l.out.join('|'))
    assert.strictEqual(l.out.filter(x => x.startsWith('agentlenspro: restored agents')).length, 1, 'one line for the repaired step: ' + l.out.join('|'))
  })
  // Telemetry counterpart: the same parked skills under the operator flag, plus exactly one telemetry drift: OTEL_LOGS_EXPORT_INTERVAL set to a different value (a CONVERGE row).
  // The count is of lines under the recorder() stub: the otel-env repair itself is stubbed (it writes nothing and prints nothing of its own), so these are the lines
  // autoSetupOnServerStart says, not what the real step adds. The converged loop reads detectDrift's list from BEFORE the repair, so the stub does not hide the converged line.
  // A key that is only MISSING (deleted from settings env) is not in that list: it gives the put-back line and the step line, and no converged line.
  test('a server start with parked skills and one converged telemetry key prints exactly a put-back line, a converged line and a step line', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f)
    const cfg = readSettings(f)
    // Derived from the desired table, not hardcoded: any value other than the desired one is a CONVERGE row (a tuning key).
    const desired = ownedTelemetryKeys(effectiveBodiesDir(f.dataDir), f.ctx.otlpPort).OTEL_LOGS_EXPORT_INTERVAL
    cfg.env!.OTEL_LOGS_EXPORT_INTERVAL = String(Number(desired) + 1)
    writeSettings(f, cfg)
    parkAgentlensSurfaces(surfaceDirs(f))
    const r = recorder(); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['otel-env'])
    assert.strictEqual(l.out.length, 3, l.out.join('|'))
    assert.ok(l.out[0].startsWith('agentlenspro: put back '), 'the put-back line comes first: ' + l.out.join('|'))
    assert.strictEqual(l.out[1], 'agentlenspro: converged OTEL_LOGS_EXPORT_INTERVAL')
    assert.ok(l.out[2].startsWith('agentlenspro: restored telemetry env'), 'the step line comes last: ' + l.out.join('|'))
  })
  // The missing-key leg of the test above: OTEL_LOGS_EXPORT_INTERVAL DELETED, not changed. A missing key is not in detectDrift's converge list, so there is no 'converged <key>' line; the drift
  // still repairs through the otel-env step, and the step line's reason says '1 missing, 0 to converge'.
  test('a server start with parked skills and one MISSING telemetry key prints exactly a put-back line and a step line, and no converged line', async () => {
    const f = s.f()
    armKillSwitch('ops', f.dataDir)
    dropRawBodyKey(f)
    const cfg = readSettings(f)
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    writeSettings(f, cfg)
    parkAgentlensSurfaces(surfaceDirs(f))
    const r = recorder(); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, ['otel-env'])
    assert.strictEqual(l.out.length, 2, l.out.join('|'))
    assert.ok(l.out[0].startsWith('agentlenspro: put back '), 'the put-back line comes first: ' + l.out.join('|'))
    assert.ok(l.out[1].startsWith('agentlenspro: restored telemetry env (1 missing, 0 to converge)'), 'the step line comes last: ' + l.out.join('|'))
  })
  test('foreign telemetry: a server start writes nothing, arms nothing, prints one line, and never refuses', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example:4318/v1'
    writeSettings(f, cfg)
    const bytes = fs.readFileSync(f.settingsPath, 'utf8')
    fs.rmSync(skill0(f), { recursive: true })
    const r = recorder(['skill']); const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: r.repair, stderr: l.say })
    assert.deepStrictEqual(r.calls, [])
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes, 'settings.json byte-identical')
    assert.strictEqual(agentlensDisabled(), false, 'a server start never arms the kill-switch')
    assert.ok(!fs.existsSync(path.join(f.dataDir, 'disabled-surfaces')), 'nothing parked')
    assert.deepStrictEqual(l.out.filter(x => x.includes('install check skipped')).length, 1, l.out.join('|'))
  })

  test('a check that throws never escapes: one line, and the start goes on', async () => {
    const f = s.f()
    fs.rmSync(skill0(f), { recursive: true })
    const l = lines()
    await autoSetupOnServerStart(['server', 'start'], { ctx: f.ctx, repair: async () => { throw new Error('boom') }, stderr: l.say })
    assert.ok(l.out.some(x => x.includes('boom')), l.out.join('|'))
  })

  // The wiring itself: the tests above call autoSetupOnServerStart directly, so deleting its call from main.ts failed
  // nothing. This drives cliMain with the verb and the check injected (no collector is ever spawned) and pins both
  // that the check runs and that it runs AFTER the verb — run first, the check was collector downtime.
  test('cliMain runs the install check AFTER the verb for server/daemon start|restart (deleting either call fails this)', async () => {
    const f = s.f()
    for (const argv of [['server', 'start'], ['server', 'restart'], ['daemon', 'start'], ['daemon', 'restart']]) {
      const order: string[] = []
      const verb = async (a: string[]): Promise<void> => { order.push(`verb ${a.join(' ')}`) }
      const code = await cliMain(argv, async () => undefined, {
        serverCommand: verb,
        daemonCommand: verb,
        serverStartCheck: async (a: string[]) => { order.push(`check ${a.join(' ')}`) },
      })
      assert.strictEqual(code, 0, argv.join(' '))
      assert.deepStrictEqual(order, [`verb ${argv.slice(1).join(' ')}`, `check ${argv.join(' ')}`], argv.join(' '))
    }
    assert.ok(!fs.existsSync(path.join(f.dataDir, 'server.pid')), 'no collector was started')
  })

  // The wiring test above INJECTS serverStartCheck, so a cliMain whose DEFAULT check were a no-op would still pass it.
  // This drives cliMain with only the verb stubbed: the REAL autoSetupOnServerStart must run after it. A fresh repair
  // lock keeps it from writing anything, so its server trigger prints one "install check skipped" line (or, when this
  // machine's own telemetry env reads as foreign, the foreign-telemetry skip line, which has the same prefix).
  test('the DEFAULT check of cliMain is the real autoSetupOnServerStart (a no-op default fails this)', async () => {
    const f = s.f()
    fs.writeFileSync(path.join(f.dataDir, '.autosetup.lock'), '')
    // Without a ~/.claude dir, an armed kill-switch or AGENTLENS_DISABLED, the real check returns before printing its line.
    fs.mkdirSync(path.join(f.home, '.claude'), { recursive: true })
    overrideKillSwitchEnv(false)
    const savedEnv: Record<string, string | undefined> = {}
    for (const k of ['HOME', 'DATA_DIR', 'AGENTLENS_NO_AUTOSETUP', 'AGENTLENS_CLAUDE_SETTINGS', 'AGENTLENS_DISABLED']) savedEnv[k] = process.env[k]
    process.env.HOME = f.home
    process.env.DATA_DIR = f.dataDir
    delete process.env.AGENTLENS_NO_AUTOSETUP
    delete process.env.AGENTLENS_CLAUDE_SETTINGS
    delete process.env.AGENTLENS_DISABLED
    const err: string[] = []
    const realWrite = process.stderr.write
    process.stderr.write = ((chunk: string | Uint8Array): boolean => { err.push(String(chunk)); return true }) as typeof process.stderr.write
    try {
      assert.strictEqual(await cliMain(['server', 'start'], async () => undefined, { serverCommand: async () => undefined }), 0)
    } finally {
      process.stderr.write = realWrite
      for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
      overrideKillSwitchEnv(false)
    }
    assert.ok(err.some(x => x.startsWith('agentlenspro: install check skipped:')), `the default check never ran: ${err.join('|')}`)
    assert.ok(!fs.existsSync(path.join(f.dataDir, 'server.pid')), 'no collector was started')
  })
})
// TRDD-YL3EWT6N item 7: the launch install check's notices are HELD (launchNotices.ts) and print where they belong —
// folded into a single tool call's refusal (the exit-2 contract: stderr is exactly one JSON object), after a single
// tool call's output otherwise, and BEFORE every other verb runs, as they always did. In-process, so the order of
// stdout and stderr writes is observable in one sequence.
suite('launch notices — held for a single tool call, printed before every other verb (TRDD-YL3EWT6N item 7)', () => {
  const s = fixtureSuite(false)
  type Seq = Array<['out' | 'err', string]>
  const NOTICE = 'agentlenspro: restored skills (a test notice)'
  const holdNotice = async (): Promise<null> => { pushNotice(NOTICE); return null }
  const indexOf = (seq: Seq, stream: 'out' | 'err', text: string): number => seq.findIndex(([s2, t]) => s2 === stream && t.includes(text))

  /** Run `fn` with HOME/DATA_DIR on the fixture and every switch that could stop a launch cleared; restores all. */
  async function inFixtureEnv<T>(f: Fx, extra: Record<string, string>, fn: () => Promise<T>): Promise<T> {
    overrideKillSwitchEnv(false)
    const keys = ['HOME', 'DATA_DIR', 'AGENTLENS_NO_AUTOSETUP', 'AGENTLENS_DISABLED', 'AGENTLENS_MCP_URL']
    const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]))
    process.env.HOME = f.home
    process.env.DATA_DIR = f.dataDir
    for (const k of ['AGENTLENS_NO_AUTOSETUP', 'AGENTLENS_DISABLED', 'AGENTLENS_MCP_URL']) delete process.env[k]
    Object.assign(process.env, extra)
    try { return await fn() } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
      overrideKillSwitchEnv(false)
    }
  }

  /** stdout and stderr writes into ONE ordered sequence; process.exitCode restored (a refusal sets it to 2). */
  async function captured(seq: Seq, fn: () => Promise<number>): Promise<number> {
    const out = process.stdout.write
    const err = process.stderr.write
    const exitCode = process.exitCode
    process.stdout.write = ((c: string | Uint8Array): boolean => { seq.push(['out', String(c)]); return true }) as typeof process.stdout.write
    process.stderr.write = ((c: string | Uint8Array): boolean => { seq.push(['err', String(c)]); return true }) as typeof process.stderr.write
    try { return await fn() } finally {
      process.stdout.write = out
      process.stderr.write = err
      process.exitCode = exitCode
    }
  }

  test('a single tool call prints the held notices AFTER its own output (seam: injected diagnostics surface)', async () => {
    const seq: Seq = []
    const code = await inFixtureEnv(s.f(), {}, () => captured(seq, () => cliMain(['get_burn_status'], async () => undefined, {
      launchCheck: holdNotice, diagnostics: async () => { console.log('TOOL RESULT') },
    })))
    assert.strictEqual(code, 0)
    const iOut = indexOf(seq, 'out', 'TOOL RESULT')
    const iNote = indexOf(seq, 'err', NOTICE)
    assert.ok(iOut >= 0 && iNote > iOut, JSON.stringify(seq))
  })

  test('a real single tool call holds the notices past the server round trip and prints them after the result', async () => {
    const seq: Seq = []
    let noticeAtFirstRequest: boolean | null = null
    const stub = await startMcpStub([{ name: 'get_burn_status', description: 'x' }], () => ({ ok: 'the result' }),
      () => { if (noticeAtFirstRequest === null) noticeAtFirstRequest = indexOf(seq, 'err', NOTICE) >= 0 })
    try {
      const code = await inFixtureEnv(s.f(), { AGENTLENS_MCP_URL: stub.url }, () => captured(seq, () =>
        cliMain(['get_burn_status'], async () => undefined, { launchCheck: holdNotice })))
      assert.strictEqual(code, 0)
      assert.strictEqual(noticeAtFirstRequest, false, 'the notice must still be held while the tool runs')
      const iOut = indexOf(seq, 'out', 'the result')
      assert.ok(iOut >= 0 && indexOf(seq, 'err', NOTICE) > iOut, JSON.stringify(seq))
    } finally { await stub.close() }
  })

  test('a real refusal folds the held notices into its ONE JSON object and prints nothing else', async () => {
    const seq: Seq = []
    const stub = await startMcpStub([{ name: 'get_burn_status', description: 'x' }], () => ({ error: 'nothing to report' }))
    try {
      await inFixtureEnv(s.f(), { AGENTLENS_MCP_URL: stub.url }, () => captured(seq, () =>
        cliMain(['get_burn_status'], async () => undefined, { launchCheck: holdNotice })))
      assert.strictEqual(seq.filter(([st]) => st === 'out').map(([, t]) => t).join(''), '', 'stdout stays empty on a refusal')
      const payload = JSON.parse(seq.filter(([st]) => st === 'err').map(([, t]) => t).join('')) as Record<string, unknown>
      assert.deepStrictEqual(payload, { tool: 'get_burn_status', error: 'nothing to report', notices: [NOTICE] })
    } finally { await stub.close() }
  })

  test('a non-tool diagnostics sub-command (batch) prints the held notices BEFORE it reaches the server', async () => {
    const seq: Seq = []
    let noticeAtFirstRequest: boolean | null = null
    const stub = await startMcpStub([], () => ({}),
      () => { if (noticeAtFirstRequest === null) noticeAtFirstRequest = indexOf(seq, 'err', NOTICE) >= 0 })
    try {
      const code = await inFixtureEnv(s.f(), { AGENTLENS_MCP_URL: stub.url }, () => captured(seq, () =>
        cliMain(['batch', '[]'], async () => undefined, { launchCheck: holdNotice })))
      assert.strictEqual(code, 0)
      assert.strictEqual(noticeAtFirstRequest, true, `batch must print the notice before it runs: ${JSON.stringify(seq)}`)
    } finally { await stub.close() }
  })

  test('a verb the switch handles prints the held notices BEFORE it runs (watch and the foreground server never return)', async () => {
    const seq: Seq = []
    const code = await inFixtureEnv(s.f(), {}, () => captured(seq, () => cliMain(['server', 'status'], async () => undefined, {
      launchCheck: holdNotice, serverCommand: async () => { console.log('SERVER VERB') }, serverStartCheck: async () => undefined,
    })))
    assert.strictEqual(code, 0)
    const iNote = indexOf(seq, 'err', NOTICE)
    assert.ok(iNote >= 0 && iNote < indexOf(seq, 'out', 'SERVER VERB'), JSON.stringify(seq))
  })

  test('a launch check that STOPS the verb prints its held lines, and the verb never runs', async () => {
    const seq: Seq = []
    let ran = false
    const code = await inFixtureEnv(s.f(), {}, () => captured(seq, () => cliMain(['server', 'status'], async () => undefined, {
      launchCheck: async () => { pushNotice('agentlenspro: BLOCKED by another telemetry setup'); return EXIT.CONFIG },
      serverCommand: async () => { ran = true }, serverStartCheck: async () => undefined,
    })))
    assert.strictEqual(code, EXIT.CONFIG)
    assert.strictEqual(ran, false)
    assert.ok(indexOf(seq, 'err', 'BLOCKED by another telemetry setup') >= 0, JSON.stringify(seq))
  })

  test('held lines never leak from an earlier in-process invocation into the next one', async () => {
    // An earlier invocation that never ended (an active buffer still holding a line): the reset must drop it.
    beginLaunchNotices()
    pushNotice('agentlenspro: LEFTOVER from an earlier call')
    const seq: Seq = []
    await inFixtureEnv(s.f(), {}, () => captured(seq, () => cliMain(['server', 'status'], async () => undefined, {
      launchCheck: async () => null, serverCommand: async () => undefined, serverStartCheck: async () => undefined,
    })))
    assert.strictEqual(indexOf(seq, 'err', 'LEFTOVER'), -1, JSON.stringify(seq))
  })

  // A caller of the launch check that is NOT inside a cliMain invocation has nobody to flush the buffer: its lines
  // must print at once, never wait in a buffer that vanishes with the process (review of 6a31062d).
  test('outside a cliMain invocation a notice prints at once; inside one it is held', () => {
    endLaunchNotices()
    const err: string[] = []
    const realWrite = process.stderr.write
    process.stderr.write = ((c: string | Uint8Array): boolean => { err.push(String(c)); return true }) as typeof process.stderr.write
    try {
      pushNotice('agentlenspro: OUTSIDE an invocation')
      assert.ok(err.some(t => t.includes('OUTSIDE an invocation')), 'a notice outside an invocation must print at once')
      beginLaunchNotices()
      pushNotice('agentlenspro: INSIDE an invocation')
      assert.ok(!err.some(t => t.includes('INSIDE an invocation')), 'a notice inside an invocation must be held')
      assert.deepStrictEqual(takeNotices(), ['agentlenspro: INSIDE an invocation'])
    } finally {
      process.stderr.write = realWrite
      endLaunchNotices()
    }
  })
  test('DISPATCHED_VERBS is exactly the set of case labels of the cliMain switch', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src', 'cli', 'main.ts'), 'utf8')
    const labels = [...src.matchAll(/case '([^']+)':/g)].map(m => m[1])
    assert.deepStrictEqual([...new Set(labels)].sort(), [...DISPATCHED_VERBS].sort())
  })
})
suite('round 4 — shell-set pipelines, write ordering, read-only diagnostics', () => {
  const s = fixtureSuite(true)

  test('CLAUDECODE=1, key ABSENT from settings.json, shell exports a company endpoint: FOREIGN (never overwritten without the flag)', async () => {
    const fx = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://corp.example/otlp' })
    try {
      await installAll(fx)
      const cfg = readSettings(fx)
      delete cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT
      writeSettings(fx, cfg)
      const bytes = fs.readFileSync(fx.settingsPath, 'utf8')
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: fx.ctx, repair: recorder().repair, stderr: lines().say }), EXIT.CONFIG)
      assert.strictEqual(fs.readFileSync(fx.settingsPath, 'utf8'), bytes)
    } finally { fx.cleanup() }
  })

  test('CLAUDECODE=1, file holds OUR endpoint, env differs: STALE (warning, no disable) — the state right after --force-install-telemetry', async () => {
    const fx = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://old.corp.example/otlp' })
    try {
      await installAll(fx)
      const l = lines()
      assert.strictEqual(await maybeAutoSetup(['budget'], { ctx: fx.ctx, repair: recorder().repair, stderr: l.say }), null)
      assert.ok(l.out.some(x => x.includes('stale session env')))
    } finally { fx.cleanup() }
  })

  test('foreign config + setup step / telemetry install / legacy --install-otel path: verdict first, settings.json byte-unchanged', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp'
    delete cfg.env!.OTEL_LOGS_EXPORT_INTERVAL
    writeSettings(f, cfg)
    const bytes = fs.readFileSync(f.settingsPath, 'utf8')
    const { result } = await REPAIR_STEPS['otel-env'].run({ ...f.ctx, forceInstall: false })
    assert.strictEqual(result.verify, 'FAIL')
    const opts = { settingsPath: f.settingsPath, markerPath: f.markerPath, dataDir: f.dataDir, managedSettingsPaths: [f.managedPath], processEnv: {} }
    // `telemetry install` and `--install-otel` both end in ensureTelemetryConfig, which computes the verdict before any op
    await assert.rejects(() => ensureTelemetryConfig(opts), /another telemetry setup/)
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    const src = fs.readFileSync(path.resolve(REPO_ROOT, 'src', 'cli', 'hookInstall.ts'), 'utf8')
    assert.ok(/installOtel[\s\S]*ensureTelemetryConfig\(common\)/.test(src), 'installOtel routes through ensureTelemetryConfig')
  })

  test('read-only diagnostics (cache-state, last-compact, model-headroom, statusline-history, search) skip the check with a foreign config', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp'
    writeSettings(f, cfg)
    const bytes = fs.readFileSync(f.settingsPath, 'utf8')
    for (const verb of ['cache-state', 'last-compact', 'model-headroom', 'statusline-history', 'search']) {
      assert.strictEqual(await maybeAutoSetup([verb], { ctx: f.ctx, repair: recorder().repair, stderr: lines().say }), null, verb)
    }
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), bytes)
    assert.ok(!agentlensDisabled())
  })
})

suite('round 5 — deploy gates', () => {
  const s = fixtureSuite(true)

  async function dryRun(f: Fx): Promise<{ exitCode: number; table: string }> {
    const out: string[] = []
    const o = await runSetup({
      dryRun: true, yes: true, home: f.home, dataDir: f.dataDir, settingsPath: f.settingsPath, skillsDir: f.skillsDir, agentsDir: f.agentsDir,
      repoRoot: REPO_ROOT, pathEnv: f.pathEnv, uiPort: await freePort(), mcpPort: await freePort(), otlpPort: await freePort(),
      telemetryProbe: { managedSettingsPaths: [f.managedPath], processEnv: {} }, log: l => { out.push(l) },
    })
    return { exitCode: o.exitCode, table: out.join('\n') + JSON.stringify(o.steps) }
  }
  const state = (f: Fx): string => {
    const st = fs.statSync(f.settingsPath)
    return `${crypto.createHash('sha256').update(fs.readFileSync(f.settingsPath)).digest('hex')}|${st.mtimeMs}|${fs.readdirSync(path.dirname(f.settingsPath)).sort().join(',')}|${SKILL_NAMES.filter(n => fs.existsSync(path.join(f.skillsDir, n, 'SKILL.md'))).length}|${agentlensDisabled()}`
  }

  for (const [name, mutate, want, wantExit] of [
    ['foreign config', (c: Settings) => { c.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp' }, 'FOREIGN', 78],
    ['drifted-ours config', (c: Settings) => { delete c.env!.OTEL_LOGS_EXPORT_INTERVAL; c.env!.OTEL_LOG_USER_PROMPTS = '0' }, 'CONVERGE', 0],
  ] as const) {
    test(`setup --dry-run with a ${name}: exit ${wantExit}, verdict printed, settings bytes+mtime, backups, skills and kill-switch all unchanged`, async function () {
      this.timeout(60_000)
      const f = s.f()
      const cfg = readSettings(f)
      mutate(cfg)
      writeSettings(f, cfg)
      const before = state(f)
      await new Promise(r => setTimeout(r, 20))
      const r = await dryRun(f)
      assert.strictEqual(r.exitCode, wantExit)
      assert.ok(r.table.includes(want), `verdict ${want} missing`)
      assert.strictEqual(state(f), before)
    })
  }

  test('diagnostics while DISABLED spawn no server', async function () {
    this.timeout(60_000)
    const f = s.f()
    armKillSwitch('x')
    const savedHome = process.env.HOME
    const savedNo = process.env.AGENTLENS_NO_AUTOSETUP
    process.env.HOME = f.home
    process.env.AGENTLENS_NO_AUTOSETUP = '1'
    const err = console.error, log = console.log
    const errLines: string[] = []
    console.error = (...a: unknown[]): void => { errLines.push(a.join(' ')) }; console.log = quiet
    try {
      for (const argv of [['cache-state'], ['last-compact'], ['model-headroom', 'fable'], ['statusline-history', 'project']]) {
        const verb = argv[0]
        errLines.length = 0
        await cliMain(argv, async () => undefined)
        assert.ok(!fs.existsSync(path.join(f.dataDir, 'server.pid')), `${verb} must not start a server`)
        // The old refusal text; its absence is what proves a verb runs under the switch (d1 dropped the exit-code assertion).
        assert.ok(!errLines.join('\n').includes('did not run'), `${verb} printed the old refusal: ${errLines.join('\n')}`)
      }
    } finally {
      console.error = err; console.log = log
      if (savedHome === undefined) delete process.env.HOME; else process.env.HOME = savedHome
      if (savedNo === undefined) delete process.env.AGENTLENS_NO_AUTOSETUP; else process.env.AGENTLENS_NO_AUTOSETUP = savedNo
    }
  })
})

suite('content-logging override warning', () => {
  const s = fixtureSuite(true)

  test('an explicit OTEL_LOG_USER_PROMPTS=0 is converged with a multi-line WARNING, exactly once', async () => {
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_LOG_USER_PROMPTS = '0'
    writeSettings(f, cfg)
    const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l.say })
    const w = l.out.filter(x => x.includes('WARNING'))
    assert.strictEqual(w.length, 1)
    assert.ok(w[0].includes('OTEL_LOG_USER_PROMPTS') && w[0].includes('explicitly set to 0') && w[0].includes('agentlenspro disable') && w[0].split('\n').length >= 3, w[0])
    assert.strictEqual(readSettings(f).env!.OTEL_LOG_USER_PROMPTS, '1')
    const l2 = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l2.say })
    assert.deepStrictEqual(l2.out, [], 'no warning on later launches')
  })

  test('already 1: no warning', async () => {
    const f = s.f()
    const l = lines()
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: recorder(['otel-env']).repair, stderr: l.say })
    assert.ok(!l.out.some(x => x.includes('WARNING')))
  })
})

suite('ensureServer under DISABLED spawns once, with --no-collection (TRDD-RBBEX59R c2)', () => {
  fixtureSuite(false)

  test('spawns exactly one (fake) alcore, its argv carrying --no-collection for the isolated data dir', async () => {
    // It used to refuse without spawning. Now the switch means "store nothing", so the server starts in
    // no-collection mode; a fake alcore records the argv and exits, so the start fails AFTER the one spawn.
    armKillSwitch('x')
    const fake = makeFakeAlcore(path.join(process.env.AGENTLENS_DATA_DIR!, 'fake'))
    const saved = process.env.AGENTLENS_ALCORE
    process.env.AGENTLENS_ALCORE = fake.bin
    try {
      await assert.rejects(() => ensureServer('test'), /exited during startup/)
    } finally { if (saved === undefined) delete process.env.AGENTLENS_ALCORE; else process.env.AGENTLENS_ALCORE = saved }
    assert.strictEqual(fake.calls().length, 1, `one spawn: ${JSON.stringify(fake.calls())}`)
    const argv = fake.calls()[0]
    assert.ok(argv.includes('--no-collection'), argv.join(' '))
    assert.strictEqual(argv[argv.indexOf('--data-dir') + 1], process.env.AGENTLENS_DATA_DIR)
  })
})

suite('setup hooks step — the review gate and the supervisor are registered exactly once whether or not the review mod is installed (TRDD-RGF48XSW)', () => {
  type HookMap = Record<string, Array<{ hooks: Array<{ command: string }> }>>
  const countOf = (hooks: HookMap, ev: string, cmd: string): number =>
    (hooks[ev] ?? []).flatMap(m => m.hooks.map(h => h.command)).filter(c => parseOurCommand(c)?.base === cmd).length

  /** Run the REAL hooks step in a scratch HOME. The mod is installed the way the package install does it (the plugin dirs entry in settings.json) or as a
   *  marketplace copy; the hooks must not depend on either: they stand down at run time (reviewModLive.ts), never at install time. */
  async function convergeHooks(mod: 'none' | 'entry' | 'marketplace', preSeedReviewEntries = false): Promise<{ verify: string; detail: string; hooks: HookMap }> {
    const f = makeFx()
    try {
      if (preSeedReviewEntries) {
        // An install made BEFORE the mod: the review gate and supervisor are already registered (the installer strips and re-adds every entry of ours).
        writeSettings(f, { hooks: {
          Stop: [{ hooks: [{ type: 'command', command: REVIEW_CMD, timeout: 6 }, { type: 'command', command: SUPERVISOR_CMD, timeout: 6 }] }],
          SubagentStop: [{ hooks: [{ type: 'command', command: REVIEW_CMD, timeout: 6 }] }],
          UserPromptSubmit: [{ hooks: [{ type: 'command', command: SUPERVISOR_CMD, timeout: 6 }] }],
        } })
      }
      if (mod === 'entry') await installReviewModDir({ settingsPath: f.settingsPath, repoRoot: REPO_ROOT })
      if (mod === 'marketplace') {
        fs.mkdirSync(path.join(f.home, '.claude', 'plugins'), { recursive: true })
        fs.writeFileSync(path.join(f.home, '.claude', 'plugins', 'installed_plugins.json'),
          JSON.stringify({ version: 2, plugins: { 'agentlenspro-review-mod@test-marketplace': [{ scope: 'user' }] } }))
      }
      const { result } = await REPAIR_STEPS.hooks.run(f.ctx)
      return { verify: result.verify, detail: result.detail ?? '', hooks: (readSettings(f).hooks ?? {}) as HookMap }
    } finally { f.cleanup() }
  }

  for (const [label, mod, preSeed] of [
    ['no review mod', 'none', false],
    ['the review mod entry in the plugin dirs', 'entry', false],
    ['a marketplace copy of the review mod', 'marketplace', false],
    ['the review mod entry over an earlier install that already holds review-gate and supervisor entries', 'entry', true],
  ] as const) {
    test(`${label}: the converge passes and settings holds exactly one review-gate and one supervisor entry per event`, async function () {
      this.timeout(60_000)
      const r = await convergeHooks(mod, preSeed)
      assert.strictEqual(r.verify, 'PASS', r.detail)
      for (const ev of REVIEW_EVENTS) assert.strictEqual(countOf(r.hooks, ev, REVIEW_CMD), 1, `${ev}: review-gate entries`)
      for (const ev of SUPERVISOR_EVENTS) assert.strictEqual(countOf(r.hooks, ev, SUPERVISOR_CMD), 1, `${ev}: supervisor entries`)
    })
  }
})

suite('setup --dry-run under Claude Code: stale snapshot vs shell-set pipeline', () => {
  async function dry(f: Fx): Promise<{ exitCode: number; text: string }> {
    const out: string[] = []
    const o = await runSetup({
      dryRun: true, yes: true, home: f.home, dataDir: f.dataDir, settingsPath: f.settingsPath, skillsDir: f.skillsDir, agentsDir: f.agentsDir,
      repoRoot: REPO_ROOT, pathEnv: f.pathEnv, uiPort: await freePort(), mcpPort: await freePort(), otlpPort: 4318,
      telemetryProbe: { managedSettingsPaths: [f.managedPath], processEnv: f.ctx.telemetryProbe.processEnv }, log: l => { out.push(l) },
    })
    return { exitCode: o.exitCode, text: out.join('\n') + JSON.stringify(o.steps) }
  }
  const snap = (f: Fx): string => `${fs.statSync(f.settingsPath).mtimeMs}|${fs.readFileSync(f.settingsPath, 'utf8')}|${fs.readdirSync(path.dirname(f.settingsPath)).sort().join(',')}`

  test('file holds OUR value, env (CLAUDECODE=1) differs: exit 0, STALE-ENV printed, nothing mutated', async function () {
    this.timeout(60_000)
    const f = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://old.corp.example/otlp' })
    try {
      await installAll(f)
      const before = snap(f)
      const r = await dry(f)
      assert.strictEqual(r.exitCode, 0)
      assert.ok(r.text.includes('STALE-ENV'))
      assert.strictEqual(snap(f), before)
    } finally { f.cleanup() }
  })

  test('file LACKS the key, env (CLAUDECODE=1) carries a non-ours routing value: exit 78 (FOREIGN), nothing mutated', async function () {
    this.timeout(60_000)
    const f = makeFx({ CLAUDECODE: '1', OTEL_EXPORTER_OTLP_ENDPOINT: 'https://corp.example/otlp' })
    try {
      await installAll(f)
      const cfg = readSettings(f)
      delete cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT
      writeSettings(f, cfg)
      const before = snap(f)
      const r = await dry(f)
      assert.strictEqual(r.exitCode, 78)
      assert.ok(r.text.includes('FOREIGN'))
      assert.strictEqual(snap(f), before)
    } finally { f.cleanup() }
  })
})

suite('setup --json: one untruncated document, same exit codes, nothing mutated', () => {
  const s = fixtureSuite(true)
  async function js(f: Fx): Promise<{ exitCode: number; doc: { exitCode: number; steps: Array<{ step: string; detail?: string }>; telemetryVerdict: Array<{ key: string; verdict: string; fileValue: string | null; wouldWrite: string | null }>; hookDrift: Array<{ event: string; problem: string }> } }> {
    const o = await runSetup({
      dryRun: true, yes: true, json: true, home: f.home, dataDir: f.dataDir, settingsPath: f.settingsPath, skillsDir: f.skillsDir, agentsDir: f.agentsDir,
      repoRoot: REPO_ROOT, pathEnv: f.pathEnv, uiPort: await freePort(), mcpPort: await freePort(), otlpPort: 4318,
      telemetryProbe: { managedSettingsPaths: [f.managedPath], processEnv: {} },
    })
    return { exitCode: o.exitCode, doc: JSON.parse(JSON.stringify(o.json)) }
  }

  test('--dry-run --json on a foreign config: exit 78, FOREIGN key present, header value redacted, nothing mutated', async function () {
    this.timeout(60_000)
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://otel.corp.example/otlp'
    cfg.env!.OTEL_EXPORTER_OTLP_HEADERS = 'Authorization=Bearer SUPERSECRET'
    writeSettings(f, cfg)
    const before = fs.readFileSync(f.settingsPath, 'utf8')
    const r = await js(f)
    assert.strictEqual(r.exitCode, 78)
    assert.strictEqual(r.doc.exitCode, 78)
    assert.ok(r.doc.telemetryVerdict.some(k => k.key === 'OTEL_EXPORTER_OTLP_ENDPOINT' && k.verdict === 'FOREIGN'))
    assert.ok(!JSON.stringify(r.doc).includes('SUPERSECRET'))
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), before)
    assert.ok(r.doc.steps.every(x => x.step.length > 0))
  })

  test('--dry-run --json on drifted-ours: exit 0, CONVERGE keys listed with would-write, hook timeout drift listed in full', async function () {
    this.timeout(60_000)
    const f = s.f()
    const cfg = readSettings(f)
    cfg.env!.OTEL_LOG_USER_PROMPTS = '0'
    const hooks = cfg.hooks as Record<string, Array<{ hooks: Array<{ timeout?: number }> }>>
    for (const ev of Object.keys(hooks)) for (const m of hooks[ev]) for (const h of m.hooks) if (h.timeout !== undefined) h.timeout = 30
    writeSettings(f, cfg)
    const before = fs.readFileSync(f.settingsPath, 'utf8')
    const r = await js(f)
    assert.strictEqual(r.exitCode, 0)
    const row = r.doc.telemetryVerdict.find(k => k.key === 'OTEL_LOG_USER_PROMPTS')!
    assert.strictEqual(row.verdict, 'CONVERGE')
    assert.strictEqual(row.fileValue, '0')
    assert.strictEqual(row.wouldWrite, '1')
    assert.ok(r.doc.hookDrift.some(d => /timeout 30 → 120/.test(d.problem)), JSON.stringify(r.doc.hookDrift))
    assert.strictEqual(fs.readFileSync(f.settingsPath, 'utf8'), before)
  })
})

// ── `get_account_status --all` while DISABLED (TRDD-HO94JMKD, owner directive 2026-10-29) ───────────────────────
// "are you saying that in reduced mode you cannot determine the accounts status?? this is bad. fix this."
// The plural form only reads files, so neither the off-switch brake nor the launch self-heal may touch it.
suite('get_account_status --all works while DISABLED — and the singular form proxies to the server', () => {
  const s = fixtureSuite(true)
  let savedLog: string | undefined
  setup(() => {
    savedLog = process.env.AGENTLENS_ACCOUNT_STATE_LOG
    const f = s.f()
    const tl = path.join(f.dataDir, 'account-state.ndjson')
    fs.writeFileSync(tl, JSON.stringify({
      ts: Date.now() - 3_600_000, accountId: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', email: 'roster-row@x',
      mode: 'subscription (within plan)', plan: 'Max 20x', authRegime: 'subscription', ttlMinutes: 60, ttlSource: 'doc-matrix',
    }) + '\n')
    process.env.AGENTLENS_ACCOUNT_STATE_LOG = tl
    armKillSwitch('operator reason')
  })
  teardown(() => {
    if (savedLog === undefined) delete process.env.AGENTLENS_ACCOUNT_STATE_LOG; else process.env.AGENTLENS_ACCOUNT_STATE_LOG = savedLog
  })

  /** every file under dir -> content digest, so "byte-identical" is a real comparison */
  function digest(dir: string): Record<string, string> {
    const out: Record<string, string> = {}
    const walk = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) walk(p)
        else out[p] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
      }
    }
    walk(dir)
    return out
  }
  async function capture(fn: () => Promise<number>): Promise<{ code: number; out: string; err: string }> {
    const out: string[] = []; const err: string[] = []
    const rl = console.log; const re = console.error
    console.log = (...a: unknown[]): void => { out.push(a.join(' ')) }
    console.error = (...a: unknown[]): void => { err.push(a.join(' ')) }
    try { const code = await fn(); return { code, out: out.join('\n'), err: err.join('\n') } } finally { console.log = rl; console.error = re }
  }

  test('the predicate: only the plural form, --all in any position', () => {
    assert.strictEqual(isAllAccountsStatus(['get_account_status', '--all']), true)
    // main.ts has always matched `--all` anywhere in argv; kept identical so dispatch and gate cannot disagree.
    assert.strictEqual(isAllAccountsStatus(['get_account_status', '--out', 'x', '--all']), true)
    assert.strictEqual(isAllAccountsStatus(['get_account_status']), false)
    assert.strictEqual(isAllAccountsStatus(['budget', '--all']), false)
    assert.strictEqual(isAllAccountsStatus([]), false)
  })

  test('armed the production way (killSwitchHalf), --all answers: exit 0 and a roster row', async () => {
    const f = s.f(); const r = recorder()
    assert.strictEqual(killSwitchHalf(), 'file', 'precondition: the switch is armed')
    const res = await capture(() => cliMain(['get_account_status', '--all'], async () => undefined,
      { launchCheck: argv => maybeAutoSetup(argv, { ctx: f.ctx, repair: r.repair, stderr: quiet }) }))
    assert.strictEqual(res.code, 0, res.err)
    assert.ok(res.out.includes('roster-row@x'), res.out)
  })

  test('the singular form proxies to the server under the switch: no refusal, no 69', async () => {
    const f = s.f(); const r = recorder()
    const proxied: string[][] = []
    const res = await capture(() => cliMain(['get_account_status'], async () => undefined,
      { launchCheck: argv => maybeAutoSetup(argv, { ctx: f.ctx, repair: r.repair, stderr: quiet }), diagnostics: async argv => { proxied.push(argv) } }))
    assert.strictEqual(res.code, 0, res.err)
    assert.deepStrictEqual(proxied, [['get_account_status']], 'the singular form reached the diagnostics surface (the server proxy)')
    assert.strictEqual(res.err, '', 'no refusal notice')
  })

  test('self-heal: a non-exempt verb restores a missing skill; --all leaves HOME/.claude byte-identical', async () => {
    // The switch no longer blocks the self-heal (TRDD-RBBEX59R d2: it stops only collection); it is disarmed here so the control below runs in normal mode and the --all assertion isolates the exemption.
    disarmKillSwitch()
    const f = s.f()
    const skill = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.rmSync(skill, { recursive: true })
    // control: the same drift IS repaired for an ordinary verb (so the --all assertion below can fail)
    const control = recorder(['skill'])
    await maybeAutoSetup(['budget'], { ctx: f.ctx, repair: control.repair, stderr: quiet })
    assert.deepStrictEqual(control.calls, ['skill'])
    assert.ok(fs.existsSync(path.join(skill, 'SKILL.md')), 'control: the skill was written back')
    fs.rmSync(skill, { recursive: true })
    const before = digest(path.join(f.home, '.claude'))
    const r = recorder(['skill'])
    assert.strictEqual(await maybeAutoSetup(['get_account_status', '--all'], { ctx: f.ctx, repair: r.repair, stderr: quiet }), null)
    assert.deepStrictEqual(r.calls, [], 'no repair step ran')
    assert.deepStrictEqual(digest(path.join(f.home, '.claude')), before)
    // and the singular form keeps its self-heal
    const single = recorder()
    await maybeAutoSetup(['get_account_status'], { ctx: f.ctx, repair: single.repair, stderr: quiet })
    assert.deepStrictEqual(single.calls, ['skill'])
  })
  test('normal mode (switch not armed): --all and --all --with-headroom pass the real dispatcher with exit 0', async () => {
    disarmKillSwitch()
    const f = s.f(); const r = recorder()
    for (const argv of [['get_account_status', '--all'], ['get_account_status', '--all', '--with-headroom']]) {
      const res = await capture(() => cliMain(argv, async () => undefined,
        { launchCheck: a => maybeAutoSetup(a, { ctx: f.ctx, repair: r.repair, stderr: quiet }) }))
      assert.strictEqual(res.code, 0, `${argv.join(' ')}: ${res.err}`)
    }
  })

  test('the singular get_account_status still runs the launch self-heal where it would write (the exemption is --all only)', async () => {
    disarmKillSwitch()
    const f = s.f()
    const skill = path.join(f.skillsDir, SKILL_NAMES[0])
    fs.rmSync(skill, { recursive: true })
    const r = recorder(['skill'])
    await maybeAutoSetup(['get_account_status'], { ctx: f.ctx, repair: r.repair, stderr: quiet })
    assert.deepStrictEqual(r.calls, ['skill'])
    assert.ok(fs.existsSync(path.join(skill, 'SKILL.md')), 'the skill was written back')
  })
})

suite('first-run setup outcome — the notice names the first failing step (TRDD-HSPUF5XH)', () => {
  const row = (step: string, verify: StepResult['verify'], found: string, detail?: string): StepResult => ({ step, found, action: 'none', verify, detail })

  test('the first FAIL row is named "<step>: <detail>", and found stands in when the row has no detail', () => {
    assert.strictEqual(firstFailedStep([row('otel-env', 'PASS', 'ok'), row('hooks', 'FAIL', 'absent', 'exit 2 from the hook'), row('server', 'FAIL', 'down', 'port busy')]), 'hooks: exit 2 from the hook')
    assert.strictEqual(firstFailedStep([row('skill', 'FAIL', 'stale copy')]), 'skill: stale copy')
    assert.strictEqual(firstFailedStep([row('hooks', 'FAIL', 'x', 'line one\nline two')]), 'hooks: line one line two')
    assert.strictEqual(firstFailedStep([row('hooks', 'FAIL', 'x', 'y'.repeat(300))]), 'hooks: ' + 'y'.repeat(160))
  })

  test('no FAIL row means no failed step', () => {
    assert.strictEqual(firstFailedStep([row('otel-env', 'PASS', 'ok'), row('hooks', 'SKIP', 'x')]), undefined)
  })
})

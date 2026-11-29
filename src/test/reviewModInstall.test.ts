// TRDD-RGF48XSW: the review mod ships inside the installed npm package and is loaded through env.CLAUDE_CODE_PLUGIN_DIRS of the user settings.json.
// Everything here is REAL files in a temp HOME (real safeConfigEdit transactions, real skill and hook installers); the real home and the real
// ~/.claude are never touched: every run points HOME at the fixture or passes the fixture paths.
import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { Ctx, REPAIR_STEPS, resolveCtx, runSetup } from "../cli/setup"
import { Step, detectDrift, ensureInstalled } from "../cli/autoSetup"
import {
  PLUGIN_DIRS_KEY, REVIEW_CMD, REVIEW_MOD_DIR, SUPERVISOR_CMD, desiredPluginDirs, installAgents, installHooks, installReviewModDir, installSkills, reviewModDirDrift,
} from "../cli/hookInstall"
import { EXIT } from "../cli/cliErrors"
import { agentlensDisabled, armKillSwitch } from "../cli/killSwitch"
import { FOREIGN_REASON, killSwitchArmedForForeign } from "../cli/foreignTelemetry"
import { ensureTelemetryConfig } from "../telemetryConfig"
import { freePort } from "./helpers/freePort"

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..")
const MOD = path.join(REPO_ROOT, REVIEW_MOD_DIR)
const quiet = (): void => { /* quiet */ }
const sep = path.delimiter

interface Fx {
  home: string
  dataDir: string
  settingsPath: string
  managedPath: string
  pathEnv: string
  ctx: Ctx
  cleanup: () => void
}

function makeFx(repoRoot: string = REPO_ROOT): Fx {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "al-reviewmod-"))
  const binDir = path.join(home, "bin")
  fs.mkdirSync(binDir, { recursive: true })
  fs.writeFileSync(path.join(binDir, "agentlenspro"), "#!/bin/sh\nexit 0\n")
  fs.chmodSync(path.join(binDir, "agentlenspro"), 0o755)
  const dataDir = path.join(home, ".agentlens")
  fs.mkdirSync(dataDir, { recursive: true })
  const settingsPath = path.join(home, ".claude", "settings.json")
  const managedPath = path.join(home, "managed", "managed-settings.json")
  const pathEnv = `${binDir}${sep}${process.env.PATH ?? ""}`
  const ctx = resolveCtx({
    home, dataDir, settingsPath, skillsDir: path.join(home, ".claude", "skills"), agentsDir: path.join(home, ".claude", "agents"),
    repoRoot, pathEnv, otlpPort: 4318, uiPort: 3000, mcpPort: 4316, log: quiet,
    telemetryProbe: { managedSettingsPaths: [managedPath], processEnv: {} },
  })
  return { home, dataDir, settingsPath, managedPath, pathEnv, ctx, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) }
}

type Settings = { env?: Record<string, string>; hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>>; [k: string]: unknown }
const readSettings = (f: Fx): Settings => JSON.parse(fs.readFileSync(f.settingsPath, "utf8")) as Settings
const writeSettings = (f: Fx, obj: unknown): void => {
  fs.mkdirSync(path.dirname(f.settingsPath), { recursive: true })
  fs.writeFileSync(f.settingsPath, JSON.stringify(obj, null, 2))
}
const entry = (f: Fx): string | undefined => readSettings(f).env?.[PLUGIN_DIRS_KEY]
const runStep = async (f: Fx): Promise<{ result: { verify: string; action: string; detail?: string; found: string }; acted: boolean }> => REPAIR_STEPS["review-mod"].run(f.ctx)

/** Run `body` with HOME pointed at the fixture and the kill-switch dir pointed at it too. */
async function withEnv(f: Fx, body: () => Promise<void>): Promise<void> {
  const saved = { HOME: process.env.HOME, DIR: process.env.AGENTLENS_DATA_DIR, DIS: process.env.AGENTLENS_DISABLED }
  process.env.HOME = f.home
  process.env.AGENTLENS_DATA_DIR = f.dataDir
  delete process.env.AGENTLENS_DISABLED
  try { await body() } finally {
    for (const [k, v] of [["HOME", saved.HOME], ["AGENTLENS_DATA_DIR", saved.DIR], ["AGENTLENS_DISABLED", saved.DIS]] as const) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v
    }
  }
}

/** Skills, agents, telemetry and hooks installed through the real installers, with NO review mod entry. */
async function installBaseline(f: Fx): Promise<void> {
  installSkills({ repoRoot: REPO_ROOT, skillsDir: f.ctx.skillsDir, log: quiet })
  installAgents({ repoRoot: REPO_ROOT, agentsDir: f.ctx.agentsDir, log: quiet })
  await installHooks(false, { settingsPath: f.settingsPath, pathEnv: f.pathEnv, log: quiet })
  await ensureTelemetryConfig({
    settingsPath: f.settingsPath, markerPath: path.join(f.dataDir, "telemetry-managed.json"), dataDir: f.dataDir, otlpPort: 4318,
    managedSettingsPaths: [f.managedPath], processEnv: {},
  })
}

const reviewEntries = (s: Settings): number =>
  Object.values(s.hooks ?? {}).flat().flatMap(m => m.hooks ?? []).filter(h => (h.command ?? "").startsWith(REVIEW_CMD)).length

suite("review mod in the package — the first-run step writes env.CLAUDE_CODE_PLUGIN_DIRS (TRDD-RGF48XSW)", () => {
  test("a first install writes the entry of the installed package, creating settings.json", async () => {
    const f = makeFx()
    try {
      assert.ok(!fs.existsSync(f.settingsPath))
      const r = await runStep(f)
      assert.strictEqual(r.result.verify, "PASS", r.result.detail)
      assert.strictEqual(r.result.action, "installed")
      assert.strictEqual(r.acted, true)
      assert.strictEqual(entry(f), MOD)
    } finally { f.cleanup() }
  })

  test("a second run changes nothing: no action and a byte-identical settings.json", async () => {
    const f = makeFx()
    try {
      await runStep(f)
      const before = fs.readFileSync(f.settingsPath)
      const r = await runStep(f)
      assert.strictEqual(r.acted, false)
      assert.strictEqual(r.result.action, "none")
      assert.strictEqual(r.result.verify, "PASS")
      assert.ok(fs.readFileSync(f.settingsPath).equals(before), "settings.json bytes changed on a converged run")
      assert.deepStrictEqual(await installReviewModDir({ settingsPath: f.settingsPath, repoRoot: REPO_ROOT }), { changed: false })
    } finally { f.cleanup() }
  })

  test("a foreign entry and every other key survive, in order, and the mod is appended once", async () => {
    const f = makeFx()
    try {
      writeSettings(f, { model: "x", env: { OTHER: "1", [PLUGIN_DIRS_KEY]: "/opt/foreign-plugin" } })
      await runStep(f)
      const s = readSettings(f)
      assert.strictEqual(s.env?.[PLUGIN_DIRS_KEY], `/opt/foreign-plugin${sep}${MOD}`)
      assert.strictEqual(s.env?.OTHER, "1")
      assert.strictEqual(s.model, "x")
    } finally { f.cleanup() }
  })

  test("a stale agentlenspro-review-mod path (an old clone, an old install) is replaced in place, never kept beside the current one", async () => {
    const f = makeFx()
    try {
      const old1 = path.join(os.tmpdir(), "old-clone", REVIEW_MOD_DIR)
      const old2 = path.join(os.tmpdir(), "old-install", REVIEW_MOD_DIR) + path.sep
      writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: [old1, "/opt/foreign-plugin", old2].join(sep) } })
      const r = await runStep(f)
      assert.strictEqual(r.result.verify, "PASS", r.result.detail)
      assert.strictEqual(entry(f), `${MOD}${sep}/opt/foreign-plugin`)
    } finally { f.cleanup() }
  })

  test("a trailing slash or an empty segment on the right entry is no drift: the step does not re-fire", async () => {
    const f = makeFx()
    try {
      const value = `${sep}/opt/foreign-plugin${sep}${sep}${MOD}${path.sep}`
      writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: value } })
      assert.strictEqual(reviewModDirDrift(readSettings(f), REPO_ROOT), null)
      assert.strictEqual(desiredPluginDirs(value, MOD), value)
      const r = await runStep(f)
      assert.strictEqual(r.acted, false)
      assert.strictEqual(entry(f), value)
    } finally { f.cleanup() }
  })

  test("a non-string env.CLAUDE_CODE_PLUGIN_DIRS and an unparseable settings.json are refused, and nothing is written", async () => {
    const f = makeFx()
    try {
      writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: ["/a"] } })
      const before = fs.readFileSync(f.settingsPath)
      await assert.rejects(installReviewModDir({ settingsPath: f.settingsPath, repoRoot: REPO_ROOT }), /is not a string/)
      assert.ok(fs.readFileSync(f.settingsPath).equals(before))
      fs.writeFileSync(f.settingsPath, "{ not json")
      const r = await runStep(f)
      assert.strictEqual(r.result.verify, "FAIL")
      assert.strictEqual(r.result.action, "refused")
      assert.strictEqual(fs.readFileSync(f.settingsPath, "utf8"), "{ not json")
    } finally { f.cleanup() }
  })

  test("a package that ships no mod: no drift, and the setup step reports FAIL package is incomplete", async () => {
    const f = makeFx(path.join(os.tmpdir(), "al-no-mod-pkg"))
    try {
      assert.strictEqual(reviewModDirDrift({}, f.ctx.repoRoot), null)
      const r = await runStep(f)
      assert.strictEqual(r.result.verify, "FAIL")
      assert.strictEqual(r.result.detail, "package is incomplete")
      assert.ok(!fs.existsSync(f.settingsPath))
    } finally { f.cleanup() }
  })
})

suite("review mod in the package — drift detection (missing, stale, broken)", () => {
  test("reviewModDirDrift names a missing, a stale and a broken entry, and nothing for a current one", () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "al-broken-mod-"))
    const broken = path.join(empty, REVIEW_MOD_DIR)
    fs.mkdirSync(broken)
    try {
      assert.match(reviewModDirDrift({}, REPO_ROOT) ?? "", /does not name the review mod/)
      assert.match(reviewModDirDrift({ env: { [PLUGIN_DIRS_KEY]: "/opt/foreign-plugin" } }, REPO_ROOT) ?? "", /does not name the review mod/)
      assert.match(reviewModDirDrift({ env: { [PLUGIN_DIRS_KEY]: `/gone/${REVIEW_MOD_DIR}` } }, REPO_ROOT) ?? "", /instead of .*no \.claude-plugin\/plugin\.json in \/gone\//)
      assert.match(reviewModDirDrift({ env: { [PLUGIN_DIRS_KEY]: broken } }, REPO_ROOT) ?? "", /no \.claude-plugin\/plugin\.json in/)
      assert.match(reviewModDirDrift({ env: { [PLUGIN_DIRS_KEY]: `${MOD}${sep}/gone/${REVIEW_MOD_DIR}` } }, REPO_ROOT) ?? "", /instead of/, "a second entry of ours is drift")
      assert.strictEqual(reviewModDirDrift({ env: { [PLUGIN_DIRS_KEY]: MOD } }, REPO_ROOT), null)
    } finally { fs.rmSync(empty, { recursive: true, force: true }) }
  })

  test("detectDrift lists the review mod BEFORE the hooks and clears once the step has run", async () => {
    const f = makeFx()
    try {
      const before = detectDrift(f.ctx).drifts.filter(d => d.step === "review-mod" || d.step === "hooks").map(d => d.step)
      assert.deepStrictEqual(before, ["review-mod", "hooks"])
      await runStep(f)
      assert.ok(!detectDrift(f.ctx).drifts.some(d => d.step === "review-mod"))
      writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: `/old/${REVIEW_MOD_DIR}` } })
      const stale = detectDrift(f.ctx).drifts.find(d => d.step === "review-mod")
      assert.ok(stale && /instead of/.test(stale.reason), JSON.stringify(stale))
    } finally { f.cleanup() }
  })

  test("setup --dry-run lists the review mod step and writes nothing", async () => {
    const f = makeFx()
    try {
      const o = await runSetup({
        dryRun: true, home: f.home, dataDir: f.dataDir, settingsPath: f.settingsPath, skillsDir: f.ctx.skillsDir, agentsDir: f.ctx.agentsDir,
        repoRoot: REPO_ROOT, pathEnv: f.pathEnv, uiPort: await freePort(), mcpPort: await freePort(), otlpPort: await freePort(), log: quiet,
        telemetryProbe: { managedSettingsPaths: [f.managedPath], processEnv: {} },
      })
      const names = o.steps.map(s => s.step)
      assert.ok(names.includes("review-mod") && names.includes("hooks"), names.join(","))
      assert.ok(!fs.existsSync(f.settingsPath), "a dry-run wrote settings.json")
    } finally { f.cleanup() }
  })
})

suite("review mod in the package — the hooks do not depend on the mod, and a foreign telemetry setup does not stop it", () => {
  test("a marketplace copy in installed_plugins.json: the step reports the double load with the exact remove command and never edits the registry", async () => {
    const f = makeFx()
    try {
      const reg = path.join(f.home, ".claude", "plugins", "installed_plugins.json")
      fs.mkdirSync(path.dirname(reg), { recursive: true })
      fs.writeFileSync(reg, JSON.stringify({ plugins: { [`${REVIEW_MOD_DIR}@some-market`]: [] } }))
      const before = fs.readFileSync(reg)
      const r = await runStep(f)
      assert.strictEqual(r.result.verify, "PASS")
      assert.ok(r.result.detail?.includes(`claude plugin uninstall ${REVIEW_MOD_DIR}@some-market`), r.result.detail)
      assert.ok(/load twice/.test(r.result.detail ?? ""))
      assert.ok(fs.readFileSync(reg).equals(before), "the marketplace registry is only reported on, never edited")
    } finally { f.cleanup() }
  })

  test("the hooks register the review gate and the supervisor with the mod entry present: a launch that writes the entry keeps them (no session loses its review)", async () => {
    const f = makeFx()
    try {
      await installBaseline(f)
      const registered = reviewEntries(readSettings(f))
      assert.ok(registered > 0, "the baseline registers the review gate")
      const lines: string[] = []
      assert.strictEqual(await ensureInstalled("launch", "budget", { ctx: f.ctx, stderr: l => { lines.push(l) } }), null)
      assert.ok(lines.some(l => l.includes("restored review mod")), lines.join("|"))
      assert.ok(!lines.some(l => l.includes("restored hooks")), "writing the entry makes no hook drift: " + lines.join("|"))
      assert.strictEqual(entry(f), MOD)
      assert.strictEqual(reviewEntries(readSettings(f)), registered, "the review gate and supervisor entries are untouched by the mod entry")
      assert.deepStrictEqual(detectDrift(f.ctx).drifts, [], "a second launch has nothing left to repair")
    } finally { f.cleanup() }
  })

  test("installHooks registers the review gate and the supervisor on every review event when the mod entry already stands", async () => {
    const f = makeFx()
    try {
      await installReviewModDir({ settingsPath: f.settingsPath, repoRoot: REPO_ROOT })
      await installHooks(false, { settingsPath: f.settingsPath, pathEnv: f.pathEnv, log: quiet })
      const s = readSettings(f)
      assert.strictEqual(entry(f), MOD)
      for (const ev of ["Stop", "SubagentStop", "UserPromptSubmit"]) {
        const cmds = (s.hooks?.[ev] ?? []).flatMap(m => m.hooks ?? []).map(h => h.command ?? "")
        assert.ok(cmds.some(c => c.startsWith(REVIEW_CMD) || c.startsWith(SUPERVISOR_CMD)), `${ev}: ${cmds.join(" | ")}`)
      }
    } finally { f.cleanup() }
  })

  test("a FOREIGN telemetry setup (owner orders 2026-09-03 and 2026-10-02): the launch writes the mod entry, still exits CONFIG, parks the skills and installs nothing else", async () => {
    const f = makeFx()
    try {
      await withEnv(f, async () => {
        await installBaseline(f)
        const cfg = readSettings(f)
        cfg.env = { ...cfg.env, OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.corp.example/v1" }
        writeSettings(f, cfg)
        assert.strictEqual(entry(f), undefined)
        const lines: string[] = []
        assert.strictEqual(await ensureInstalled("launch", "budget", { ctx: f.ctx, stderr: l => { lines.push(l) } }), EXIT.CONFIG, lines.join("|"))
        assert.ok(lines.some(l => l.startsWith("agentlenspro: restored review mod (")), lines.join("|"))
        assert.strictEqual(entry(f), MOD, "the review mod entry is written under the foreign setup")
        assert.strictEqual(readSettings(f).env?.OTEL_EXPORTER_OTLP_ENDPOINT, "https://otel.corp.example/v1", "the foreign value is never overwritten")
        assert.ok(fs.existsSync(path.join(f.dataDir, "disabled-surfaces")), "everything else of the foreign stop still happens: the skills are parked")
      })
    } finally { f.cleanup() }
  })

  test("a FOREIGN telemetry setup whose review mod repair THROWS: one could-not-restore line, and the skills are still parked and the launch still exits CONFIG", async () => {
    const f = makeFx()
    try {
      await withEnv(f, async () => {
        await installBaseline(f)
        const cfg = readSettings(f)
        cfg.env = { ...cfg.env, OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.corp.example/v1" }
        writeSettings(f, cfg)
        const lines: string[] = []
        const code = await ensureInstalled("launch", "budget", {
          ctx: f.ctx, stderr: l => { lines.push(l) },
          repair: async () => { throw new Error("settings write failed") },
        })
        assert.strictEqual(code, EXIT.CONFIG, lines.join("|"))
        assert.ok(lines.some(l => l.startsWith("agentlenspro: could not restore review mod (settings write failed)")), lines.join("|"))
        assert.ok(fs.existsSync(path.join(f.dataDir, "disabled-surfaces")), "the foreign stop still parks the skills")
      })
    } finally { f.cleanup() }
  })

  test("a FOREIGN telemetry setup on a SERVER start: the mod entry is written, the skip line still prints, and nothing is parked", async () => {
    const f = makeFx()
    try {
      await withEnv(f, async () => {
        await installBaseline(f)
        const cfg = readSettings(f)
        cfg.env = { ...cfg.env, OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.corp.example/v1" }
        writeSettings(f, cfg)
        assert.strictEqual(entry(f), undefined)
        const lines: string[] = []
        assert.strictEqual(await ensureInstalled("server", "server start", { ctx: f.ctx, stderr: l => { lines.push(l) } }), null, lines.join("|"))
        assert.ok(lines.some(l => l.startsWith("agentlenspro: restored review mod (")), lines.join("|"))
        assert.ok(lines.some(l => l.startsWith("agentlenspro: install check skipped except for the review mod entry: another telemetry setup is in place")), lines.join("|"))
        assert.strictEqual(entry(f), MOD, "the review mod entry is written on a server start under the foreign setup")
        assert.strictEqual(readSettings(f).env?.OTEL_EXPORTER_OTLP_ENDPOINT, "https://otel.corp.example/v1", "the foreign value is never overwritten")
        assert.ok(!fs.existsSync(path.join(f.dataDir, "disabled-surfaces")), "a server start parks nothing")
      })
    } finally { f.cleanup() }
  })

  test("a SERVER start under a switch armed for a FOREIGN setup: only the review mod entry is repaired, and the switch stays armed", async () => {
    const f = makeFx()
    try {
      await withEnv(f, async () => {
        await installBaseline(f)
        armKillSwitch(FOREIGN_REASON, f.dataDir)
        const lines: string[] = []
        const calls: Step[] = []
        const code = await ensureInstalled("server", "server start", {
          ctx: f.ctx, stderr: l => { lines.push(l) },
          repair: async step => { calls.push(step); return { ok: true, detail: "spy" } },
        })
        assert.strictEqual(code, null, lines.join("|"))
        assert.deepStrictEqual(calls, ["review-mod"], lines.join("|"))
        assert.ok(lines.some(l => l.startsWith("agentlenspro: restored review mod (")), lines.join("|"))
        assert.strictEqual(killSwitchArmedForForeign(f.dataDir), true, "a server start lifts no switch")
      })
    } finally { f.cleanup() }
  })
  test("setup runs the review mod step BEFORE the telemetry step (the one exception to telemetry-first), so a foreign setup cannot keep it out", async () => {
    const f = makeFx()
    try {
      const o = await runSetup({
        dryRun: true, home: f.home, dataDir: f.dataDir, settingsPath: f.settingsPath, skillsDir: f.ctx.skillsDir, agentsDir: f.ctx.agentsDir,
        repoRoot: REPO_ROOT, pathEnv: f.pathEnv, uiPort: await freePort(), mcpPort: await freePort(), otlpPort: await freePort(), log: quiet,
        telemetryProbe: { managedSettingsPaths: [f.managedPath], processEnv: {} },
      })
      const names = o.steps.map(s => s.step)
      assert.ok(names.indexOf("review-mod") >= 0 && names.indexOf("review-mod") < names.indexOf("otel-env"), names.join(","))
      assert.ok(names.indexOf("otel-env") < names.indexOf("hooks"), names.join(","))
    } finally { f.cleanup() }
  })
})

suite("review mod in the package — the kill switch never disables it, and --uninstall-hooks removes only its entry", () => {
  test("under an armed kill switch the step still installs the entry, and a launch repairs it", async () => {
    const f = makeFx()
    try {
      await withEnv(f, async () => {
        installSkills({ repoRoot: REPO_ROOT, skillsDir: f.ctx.skillsDir, log: quiet })
        armKillSwitch("ops", f.dataDir)
        assert.ok(agentlensDisabled(f.dataDir))
        const r = await runStep(f)
        assert.strictEqual(r.result.verify, "PASS", r.result.detail)
        assert.strictEqual(entry(f), MOD)
        writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: `/old/${REVIEW_MOD_DIR}` } })
        const calls: Step[] = []
        await ensureInstalled("launch", "budget", {
          ctx: f.ctx, stderr: quiet,
          repair: async (step, ctx) => {
            calls.push(step)
            if (step !== "review-mod") return { ok: true, detail: "recorded" }
            const { result } = await REPAIR_STEPS[step].run(ctx)
            return { ok: result.verify === "PASS", detail: result.detail ?? result.found }
          },
        })
        assert.ok(calls.includes("review-mod"), calls.join(","))
        assert.strictEqual(entry(f), MOD)
        assert.ok(agentlensDisabled(f.dataDir), "the switch stays armed: it stops only collection")
      })
    } finally { f.cleanup() }
  })

  test("--uninstall-hooks removes the review mod entry and only it; the key goes when the list is empty", async () => {
    const f = makeFx()
    try {
      const foreignHook = { hooks: [{ type: "command", command: "some-other-tool --watch" }] }
      writeSettings(f, { env: { KEEP: "1", [PLUGIN_DIRS_KEY]: `/opt/foreign-plugin${sep}${MOD}` }, hooks: { Stop: [foreignHook] } })
      await installHooks(true, { settingsPath: f.settingsPath, log: quiet })
      let s = readSettings(f)
      assert.strictEqual(s.env?.[PLUGIN_DIRS_KEY], "/opt/foreign-plugin")
      assert.strictEqual(s.env?.KEEP, "1")
      assert.deepStrictEqual(s.hooks?.Stop, [foreignHook])
      writeSettings(f, { env: { KEEP: "1", [PLUGIN_DIRS_KEY]: MOD } })
      await installHooks(true, { settingsPath: f.settingsPath, log: quiet })
      s = readSettings(f)
      assert.ok(!(PLUGIN_DIRS_KEY in (s.env ?? {})), "the emptied key is dropped")
      assert.strictEqual(s.env?.KEEP, "1")
      writeSettings(f, { env: { [PLUGIN_DIRS_KEY]: "/opt/foreign-plugin" } })
      const before = fs.readFileSync(f.settingsPath)
      await installHooks(true, { settingsPath: f.settingsPath, log: quiet })
      assert.ok(fs.readFileSync(f.settingsPath).equals(before), "a list with no entry of ours is untouched")
    } finally { f.cleanup() }
  })
})

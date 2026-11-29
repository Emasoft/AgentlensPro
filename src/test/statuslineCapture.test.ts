// Status-line capture (src/cli/statuslineCapture.ts + the installer half in src/cli/hookInstall.ts).
//
// WHAT THESE GUARD. The status line is the ONE surface where a telemetry bug is visible to the user
// as a broken product: Claude Code blanks it when its command exits non-zero or prints nothing, and
// there is no second `statusLine` entry to fall back on — the capture can only exist by WRAPPING
// the command already there. So the invariants under test are not "does the sample arrive" but
// "can the wrapper ever damage the thing it wraps":
//   * the inner command's stdout is passed through byte-for-byte, and its exit code is ours;
//   * a capture failure (bad JSON, dead server, kill-switch armed) changes neither;
//   * the payload is stored VERBATIM — no allowlist that would silently drop whatever field the
//     next Claude Code version adds;
//   * install/uninstall round-trips a command containing spaces and quotes exactly.

import * as assert from 'assert'
import * as fs from 'fs'
import * as http from 'http'
import * as os from 'os'
import * as path from 'path'
import { spawn, spawnSync } from 'child_process'
import { agentlensDisabled, armKillSwitch } from '../cli/killSwitch'
import { REVIVE_LOCK_TTL_MS } from '../cli/hookHandlers'
import {
  parseStatuslineArgs, toStatuslineRecord, captureStatusline, STATUSLINE_EV, SUBAGENT_STATUSLINE_EV, STATUSLINE_ENDPOINT,
} from '../cli/statuslineCapture'
import { freePort } from './helpers/freePort'
import {
  shSingleQuote, parseSingleQuoted, isOurStatuslineCommand, unwrapStatuslineCommand,
  planStatuslineSurface, installStatusline, STATUSLINE_CMD, SUBAGENT_STATUSLINE_CMD, STATUSLINE_SURFACES,
} from '../cli/hookInstall'
import { packageVersion } from '../packageVersion'

/** A payload shaped like the real thing, including the fields that only appear conditionally. */
const SAMPLE = {
  session_id: 'abc123',
  prompt_id: '550e8400-e29b-41d4-a716-446655440000',
  transcript_path: '/tmp/t.jsonl',
  version: '2.1.216',
  model: { id: 'claude-opus-5', display_name: 'Opus' },
  workspace: { current_dir: '/w', project_dir: '/w', added_dirs: [] },
  cost: { total_cost_usd: 1.5, total_duration_ms: 45000, total_api_duration_ms: 2300 },
  context_window: {
    total_input_tokens: 15500, total_output_tokens: 1200, context_window_size: 1000000,
    used_percentage: 8, remaining_percentage: 92,
    current_usage: { input_tokens: 8500, output_tokens: 1200, cache_creation_input_tokens: 5000, cache_read_input_tokens: 2000 },
  },
  rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1738425600 }, seven_day: { used_percentage: 41.2, resets_at: 1738857600 } },
  effort: { level: 'high' },
  exceeds_200k_tokens: false,
  fast_mode: false,
}

suite('statusline capture — the wrapper must never damage the status line it wraps', () => {
  test('the payload is forwarded VERBATIM, with only hook_event_name added', () => {
    const rec = toStatuslineRecord(Buffer.from(JSON.stringify(SAMPLE)))
    assert.ok(rec)
    const out = JSON.parse(rec.toString('utf-8')) as Record<string, unknown>
    // An allowlist here would silently drop whatever field the next Claude Code version adds, and
    // the whole value of this store is answering questions nobody had thought of when it was built.
    // Exactly two keys are added: the stream the sample came from, and the legacy event name that
    // keeps a NEW cli ingestible by an OLD server.
    const { hook_event_name, statusline_stream, ...rest } = out
    assert.strictEqual(hook_event_name, STATUSLINE_EV)
    assert.strictEqual(statusline_stream, 'main')
    assert.deepStrictEqual(rest, SAMPLE, 'every field must survive unmodified')
  })

  test('the rate-limit windows survive intact — they are the reason this exists', () => {
    const out = JSON.parse(toStatuslineRecord(Buffer.from(JSON.stringify(SAMPLE)))!.toString()) as typeof SAMPLE
    assert.strictEqual(out.rate_limits.five_hour.used_percentage, 23.5)
    assert.strictEqual(out.rate_limits.seven_day.resets_at, 1738857600)
    // prompt_id is the documented join key to the OTEL `prompt.id` attribute; losing it would make
    // a sample impossible to line up against the span store.
    assert.strictEqual(out.prompt_id, SAMPLE.prompt_id)
  })

  test('a payload that carries its own hook_event_name cannot override ours', () => {
    const rec = toStatuslineRecord(Buffer.from(JSON.stringify({ ...SAMPLE, hook_event_name: 'Stop' })))
    assert.strictEqual((JSON.parse(rec!.toString()) as Record<string, unknown>).hook_event_name, STATUSLINE_EV,
      'a status-line sample landing in the store as a genuine Stop event would corrupt every consumer of it')
  })

  test('unreadable payloads yield null rather than a malformed record', () => {
    assert.strictEqual(toStatuslineRecord(Buffer.from('not json')), null)
    assert.strictEqual(toStatuslineRecord(Buffer.from('[1,2]')), null, 'an array is not a payload object')
    assert.strictEqual(toStatuslineRecord(Buffer.from('null')), null)
    assert.strictEqual(toStatuslineRecord(Buffer.from('')), null)
  })

  test('--subagent selects the per-subagent event name', () => {
    assert.deepStrictEqual(parseStatuslineArgs([]), { inner: null, subagent: false })
    assert.deepStrictEqual(parseStatuslineArgs(['--subagent']), { inner: null, subagent: true })
    assert.deepStrictEqual(parseStatuslineArgs(['--inner', 'x.sh', '--subagent']), { inner: 'x.sh', subagent: true })
    const rec = JSON.parse(toStatuslineRecord(Buffer.from('{"tasks":[]}'), SUBAGENT_STATUSLINE_EV)!.toString()) as Record<string, unknown>
    assert.strictEqual(rec.hook_event_name, SUBAGENT_STATUSLINE_EV)
    assert.strictEqual(rec.statusline_stream, 'subagent', 'the server routes on this — a wrong value files subagent rows in the main stream')
  })

  test('a subagent payload keeps every per-task field, including the worktree cwd', () => {
    // These are the only published per-subagent context figures: tokenCount against
    // contextWindowSize is a live agent's context fill, and cwd is what distinguishes a
    // worktree-isolated agent from one sharing the parent's tree.
    const payload = {
      columns: 80,
      tasks: [{
        id: 't1', name: 'Explore', type: 'Explore', status: 'running', description: 'd', label: 'l',
        startTime: 1738425600, model: 'claude-sonnet-5', effort: 'medium',
        contextWindowSize: 1000000, tokenCount: 42_000, tokenSamples: [1, 2, 3],
        cwd: '/repo/.claude/worktrees/feat-x',
      }],
    }
    const out = JSON.parse(toStatuslineRecord(Buffer.from(JSON.stringify(payload)), SUBAGENT_STATUSLINE_EV)!.toString()) as typeof payload
    assert.deepStrictEqual(out.tasks, payload.tasks)
  })
})

suite('statusline capture — pass-through is sacred (end-to-end through the built CLI)', () => {
  // These drive the ACTUAL command the way Claude Code does: JSON on stdin, output captured. A unit
  // test of the helpers cannot catch the failure that matters (stdout mangled, exit code replaced).
  const cliJs = path.join(__dirname, '..', '..', '..', 'standalone', 'cli.js')
  const available = fs.existsSync(cliJs)

  function runWrapper(args: string[], stdin: string, env: NodeJS.ProcessEnv = {}) {
    return spawnSync(process.execPath, [cliJs, 'statusline', ...args], {
      input: stdin,
      encoding: 'utf-8',
      // Point the capture at a dead port so the test never depends on a running server, and
      // never touches the real data dir.
      env: { ...process.env, AGENTLENS_UI_URL: 'http://127.0.0.1:1', AGENTLENS_STATUSLINE_TIMEOUT_MS: '150', ...env },
    })
  }

  test('the inner command\'s stdout reaches stdout untouched, server or no server', function () {
    if (!available) return this.skip()
    const r = runWrapper(['--inner', 'printf "[Opus] 8%% ctx"'], JSON.stringify(SAMPLE))
    assert.strictEqual(r.stdout, '[Opus] 8% ctx', 'anything added, trimmed or re-encoded here is visible to the user')
    assert.strictEqual(r.status, 0)
  })

  test('the inner command receives the payload on ITS stdin', function () {
    if (!available) return this.skip()
    // The wrapper consumes stdin to forward it; if it failed to re-feed the child, every existing
    // status line would render as if it had been given nothing.
    const r = runWrapper(['--inner', `${JSON.stringify(process.execPath)} -e "let s='';process.stdin.on('data',c=>s+=c).on('end',()=>process.stdout.write(JSON.parse(s).model.display_name))"`], JSON.stringify(SAMPLE))
    assert.strictEqual(r.stdout, 'Opus')
  })

  test('the inner command\'s exit code is passed through', function () {
    if (!available) return this.skip()
    assert.strictEqual(runWrapper(['--inner', 'exit 3'], JSON.stringify(SAMPLE)).status, 3)
  })

  test('a capture failure never blanks the status line or fails the exit code', function () {
    if (!available) return this.skip()
    // Unparseable input AND an unreachable server, together — the worst realistic case.
    const r = runWrapper(['--inner', 'printf ok'], 'not json at all')
    assert.strictEqual(r.stdout, 'ok')
    assert.strictEqual(r.status, 0)
    assert.strictEqual(r.stderr, '', 'stderr noise on the render path would spam the user every 3 seconds')
  })

  test('with no inner command the wrapper prints NOTHING and exits 0', function () {
    if (!available) return this.skip()
    // This is the subagentStatusLine shape: printing nothing keeps every row's default rendering.
    const r = runWrapper(['--subagent'], JSON.stringify({ columns: 80, tasks: [] }))
    assert.strictEqual(r.stdout, '')
    assert.strictEqual(r.status, 0)
  })

  test('a server that HANGS (not refuses) must not freeze the render path', function () {
    if (!available) return this.skip()
    this.timeout(20_000)
    // MEASURED at 10.6 SECONDS before the fix — on a surface Claude Code re-runs every render.
    // A dead PORT refuses instantly and hides this; the failure needs an address that DROPS, which
    // is what a firewall rule, a suspended container or a VPN flap actually looks like.
    //
    // The abort was never the problem: AbortSignal.timeout fires correctly (the fetch rejects in
    // ~704 ms). Aborting a fetch does not destroy the underlying TCP socket, the socket holds the
    // event loop open until the OS connect timeout, and the CLI finished by setting `process.exitCode`
    // — i.e. by waiting for that loop to drain. The timeout bounded the REQUEST; nothing bounded the
    // PROCESS. Assert the process, therefore, not the request.
    const t0 = Date.now()
    const r = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', 'printf ok'], {
      input: JSON.stringify(SAMPLE), encoding: 'utf-8',
      env: { ...process.env, AGENTLENS_UI_URL: 'http://10.255.255.1:3000', AGENTLENS_STATUSLINE_TIMEOUT_MS: '700' },
    })
    const ms = Date.now() - t0
    assert.strictEqual(r.stdout, 'ok', 'the status line must still render while the server is unreachable')
    assert.strictEqual(r.status, 0)
    assert.ok(ms < 5_000, `the render path took ${ms}ms — a hung socket is holding the process open`)
  })
})

suite('statusline install — wrapping and unwrapping must round-trip exactly', () => {
  test('shell quoting survives spaces, quotes and metacharacters', () => {
    for (const original of [
      '/usr/bin/python3 /Users/me/.claude/statusline.py',
      "/opt/my dir/py3 '/Users/me/x y.py' --flag",
      'sh -c "echo $(date)" | tr -d "\\n"',
      "it's a path/with'quotes'.sh",
    ]) {
      assert.strictEqual(parseSingleQuoted(shSingleQuote(original)), original, `round-trip failed for: ${original}`)
    }
  })

  test('a malformed quoted word parses to null instead of a truncated command', () => {
    // Restoring a truncated command would leave the user with a broken status line and no way to
    // know why — refusing is the only safe direction.
    assert.strictEqual(parseSingleQuoted("'unterminated"), null)
    assert.strictEqual(parseSingleQuoted("'a' trailing"), null)
    assert.strictEqual(parseSingleQuoted('no quotes'), null)
  })

  test('wrap then unwrap returns the original command byte-for-byte', () => {
    const original = "/opt/my dir/python3 '/Users/me/status line.py' --x"
    const wrapped = `${STATUSLINE_CMD} --inner ${shSingleQuote(original)}`
    assert.ok(isOurStatuslineCommand(wrapped))
    assert.strictEqual(unwrapStatuslineCommand(wrapped), original)
  })

  test('a capture-only wrapper unwraps to the empty string, not null', () => {
    // '' means "there was nothing to wrap" (remove the key on uninstall); null means "not ours" or
    // "unparseable" (refuse). Collapsing the two would delete a status line we should have restored.
    assert.strictEqual(unwrapStatuslineCommand(STATUSLINE_CMD), '')
    assert.strictEqual(unwrapStatuslineCommand(SUBAGENT_STATUSLINE_CMD), '')
    assert.strictEqual(unwrapStatuslineCommand('/usr/bin/foo.sh'), null, "a foreign command is not ours")
  })

  test('installing over an existing wrapper is a no-op, never a double wrap', () => {
    const wrapped = `${STATUSLINE_CMD} --stamp ${packageVersion()} --inner ${shSingleQuote('x.sh')}`
    const p = planStatuslineSurface(STATUSLINE_SURFACES[0], wrapped, false, '/settings.json')
    assert.deepStrictEqual(p.ops, [], 'a second wrap would make uninstall unable to reach the real command')
    assert.strictEqual(p.result.action, 'unchanged')
  })

  test('uninstall refuses rather than restore a command it cannot parse', () => {
    assert.throws(
      () => planStatuslineSurface(STATUSLINE_SURFACES[0], `${STATUSLINE_CMD} --inner 'unterminated`, true, '/s.json'),
      /not parseable/,
    )
  })

  test('a full install/uninstall cycle restores settings.json exactly', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-install-'))
    const file = path.join(dir, 'settings.json')
    const before = {
      statusLine: { type: 'command', command: "/opt/py3 '/Users/me/status line.py'", refreshInterval: 3, padding: 2 },
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'agentlenspro hook' }] }] },
    }
    fs.writeFileSync(file, JSON.stringify(before, null, 2))
    // Same shim-bin fixture the hook-install tests use: install refuses unless `agentlenspro`
    // actually resolves on the PATH it is given.
    const binDir = path.join(dir, 'bin')
    fs.mkdirSync(binDir, { recursive: true })
    fs.writeFileSync(path.join(binDir, 'agentlenspro'), '#!/bin/sh\nexit 0\n')
    fs.chmodSync(path.join(binDir, 'agentlenspro'), 0o755)
    const log = () => { /* silence */ }
    try {
      const ins = await installStatusline(false, { settingsPath: file, pathEnv: binDir, log })
      const mid = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, Record<string, unknown>>
      assert.ok(ins.changed)
      assert.ok(isOurStatuslineCommand(mid.statusLine.command))
      assert.strictEqual(unwrapStatuslineCommand(mid.statusLine.command as string), before.statusLine.command)
      // Siblings of `command` are the user's display preferences — a transaction that dropped them
      // would silently change how the status line renders.
      assert.strictEqual(mid.statusLine.refreshInterval, 3)
      assert.strictEqual(mid.statusLine.padding, 2)
      // The second surface is wired in the SAME transaction, capture-only (nothing to wrap).
      assert.strictEqual(mid.subagentStatusLine.command, `${SUBAGENT_STATUSLINE_CMD} --stamp ${packageVersion()}`)
      assert.strictEqual(mid.subagentStatusLine.type, 'command')
      // Unrelated settings are never touched.
      assert.deepStrictEqual(mid.hooks, before.hooks)

      await installStatusline(true, { settingsPath: file, log })
      const after = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
      assert.deepStrictEqual(after.statusLine, before.statusLine, 'uninstall must restore the original exactly')
      assert.strictEqual(after.subagentStatusLine, undefined,
        'a capture-only surface had no original, so uninstall removes the key rather than leaving a stub')
      assert.deepStrictEqual(after.hooks, before.hooks)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('install refuses when the CLI is not on PATH', async () => {
    // A registration pointing at a missing binary produces NO output, and Claude Code blanks the
    // status line on empty output — the user would simply lose it with no explanation.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-nopath-'))
    try {
      await assert.rejects(
        () => installStatusline(false, { settingsPath: path.join(dir, 'settings.json'), pathEnv: path.join(dir, 'empty'), log: () => {} }),
        /not on PATH/,
      )
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

// TRDD-RBBEX59R d3 (B11, D5, D6): the kill switch stops only the COLLECTION of telemetry and raw bodies, so the status
// line always POSTs and the no-collection server stores the sample. When no server takes it, the hook appends
// it to the store's write-ahead file (TRDD-VS1FCUMU; statuslineDiskFallback.test.ts pins that path).
suite('statusline capture — POSTs under an armed kill switch', () => {
  let dir: string
  let server: http.Server | undefined
  const received: Array<{ url: string; body: string }> = []
  const saved: Record<string, string | undefined> = {}
  const setEnv = (k: string, v: string): void => { saved[k] = process.env[k]; process.env[k] = v }

  setup(() => {
    // Isolation: HOME and the data dir are a fixture; the switch is armed IN that dir because captureStatusline reads
    // the ENV-default data dir (rule R2). setup.js already pins AGENTLENS_NO_REVIVE=1, so a failed POST spawns nothing.
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-post-'))
    received.length = 0
    setEnv('HOME', dir)
    setEnv('AGENTLENS_DATA_DIR', dir)
    setEnv('AGENTLENS_STATUSLINE_TIMEOUT_MS', '500')
    armKillSwitch('statusline capture test')
  })
  teardown(async () => {
    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server!.close(() => resolve()))
      server = undefined
    }
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    fs.rmSync(dir, { recursive: true, force: true })
  })

  test('(a) the switch is armed and a server answers: the record is POSTed to the status-line endpoint', async () => {
    assert.strictEqual(agentlensDisabled(), true, 'precondition: the switch is armed where captureStatusline reads it')
    const port = await freePort()
    server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c: Buffer) => { body += c.toString() })
      req.on('end', () => { received.push({ url: req.url ?? '', body }); res.writeHead(200); res.end('{}') })
    })
    await new Promise<void>(resolve => server!.listen(port, '127.0.0.1', resolve))
    setEnv('AGENTLENS_UI_URL', `http://127.0.0.1:${port}`)
    await captureStatusline(Buffer.from(JSON.stringify(SAMPLE)))
    assert.strictEqual(received.length, 1, 'exactly one POST')
    assert.strictEqual(received[0].url, STATUSLINE_ENDPOINT)
    const sent = JSON.parse(received[0].body) as Record<string, unknown>
    assert.strictEqual(sent.session_id, SAMPLE.session_id)
    assert.strictEqual(sent.hook_event_name, STATUSLINE_EV)
    assert.strictEqual(sent.statusline_stream, 'main')
  })

  test('(b) the switch is armed and the server is down: the sample goes to the local write-ahead file and nothing is spooled', async () => {
    assert.strictEqual(agentlensDisabled(), true, 'precondition: the switch is armed')
    // A port that was free a moment ago and has no listener: the POST is refused at once.
    setEnv('AGENTLENS_UI_URL', `http://127.0.0.1:${await freePort()}`)
    await captureStatusline(Buffer.from(JSON.stringify(SAMPLE)))
    assert.ok(fs.existsSync(path.join(dir, 'statusline')), 'the sample is stored locally when no server answers (statuslineDiskFallback.test.ts pins the row)')
    // 'hook-spool' is the directory name hookSpoolDirPath() builds in src/cli/serverControl.ts (not exported, so the name is repeated here).
    assert.ok(!fs.existsSync(path.join(dir, 'hook-spool')), 'spool false: a status-line sample never enters the hook spool')
  })
})

// A12 (TRDD-RBBEX59R d3, D5): after d3 every status-line refresh POSTs even while the switch is armed, and with the server
// down each failed POST reaches forwardHookEvent's revive. The revive must stay BOUNDED: N failed POSTs start ONE revive
// (the lock REVIVE_LOCK_TTL_MS collapses a burst, reviveBackoffGate bounds a crash loop), and none under NO_REVIVE.
// The spawn is observed at its seam: hookHandlers calls child_process.spawn through the module object, so the test replaces
// that one property with a counter. No real child is ever started (a real revive is `node cli.js server revive`, which would
// start a server), and everything before the spawn is real: the lock file, the pidfile check, alcoreBin, the backoff state
// file, the failed fetch. AGENTLENS_ALCORE=/usr/bin/false makes alcoreBin resolve without touching any installed binary.
suite('statusline capture — N failed POSTs under the armed switch start exactly ONE revive (A12)', () => {
  const cp = require('child_process') as { spawn: unknown }
  const realSpawn = cp.spawn
  let dir: string
  let spawns: string[][] = []
  const saved: Record<string, string | undefined> = {}
  const setEnv = (k: string, v: string): void => { saved[k] = process.env[k]; process.env[k] = v }

  setup(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sl-revive-'))
    spawns = []
    setEnv('HOME', dir)
    setEnv('AGENTLENS_DATA_DIR', dir)
    setEnv('AGENTLENS_STATUSLINE_TIMEOUT_MS', '100')
    setEnv('AGENTLENS_ALCORE', '/usr/bin/false')
    // A port that was free a moment ago and has no listener: every POST is refused at once.
    setEnv('AGENTLENS_UI_URL', `http://127.0.0.1:${await freePort()}`)
    // setup.js pins NO_REVIVE=1 for the whole run and fails a test that leaves it unset: it is restored in teardown.
    saved.AGENTLENS_NO_REVIVE = process.env.AGENTLENS_NO_REVIVE
    delete process.env.AGENTLENS_NO_REVIVE
    cp.spawn = (file: string, args: string[]): { unref(): void } => { spawns.push([file, ...args]); return { unref() { /* stub child */ } } }
    armKillSwitch('revive bound test')
  })
  teardown(() => {
    cp.spawn = realSpawn
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
    fs.rmSync(dir, { recursive: true, force: true })
  })

  test('20 failed POSTs with the switch armed produce exactly one revive spawn', async () => {
    assert.strictEqual(agentlensDisabled(), true, 'precondition: the switch is armed where captureStatusline reads it')
    const t0 = Date.now()
    for (let i = 0; i < 20; i++) await captureStatusline(Buffer.from(JSON.stringify(SAMPLE)))
    // The revive lock lasts REVIVE_LOCK_TTL_MS (hookHandlers.ts:31; 15 s unless AGENTLENS_REVIVE_LOCK_TTL_MS overrides it): a loop
    // slower than that lets the lock expire mid-burst and a second revive is legitimate, so a slow machine must fail as slow,
    // not as a wrong spawn count.
    const elapsedMs = Date.now() - t0
    assert.ok(elapsedMs <= REVIVE_LOCK_TTL_MS - 1_000, `environment too slow for the lock window (${REVIVE_LOCK_TTL_MS} ms TTL): ${elapsedMs} ms`)
    const revives = spawns.filter(s => s.slice(-2).join(' ') === 'server revive')
    assert.strictEqual(revives.length, 1, `exactly one revive, got ${JSON.stringify(spawns)}`)
    // TRDD-VS1FCUMU: the first failed POST also creates today's write-ahead file, which starts the sealer once.
    assert.strictEqual(spawns.length - revives.length, 1, `exactly one sealer start beside the revive, got ${JSON.stringify(spawns)}`)
  })

  test('with AGENTLENS_NO_REVIVE=1 the same 20 failed POSTs spawn nothing', async () => {
    process.env.AGENTLENS_NO_REVIVE = '1'
    assert.strictEqual(agentlensDisabled(), true, 'precondition: the switch is armed')
    for (let i = 0; i < 20; i++) await captureStatusline(Buffer.from(JSON.stringify(SAMPLE)))
    assert.strictEqual(spawns.length, 0, `no revive under NO_REVIVE, got ${JSON.stringify(spawns)}`)
  })
})

suite('statusline capture — inner command always runs through $SHELL -c (gh#26, TRDD-41SD57RL)', () => {
  const cliJs = path.join(__dirname, '..', '..', '..', 'standalone', 'cli.js')
  const available = fs.existsSync(cliJs)
  const env = { ...process.env, AGENTLENS_UI_URL: 'http://127.0.0.1:1', AGENTLENS_STATUSLINE_TIMEOUT_MS: '150' }

  // CONTROL: does `<shell> -c "<lone simple command>"` replace itself with the command? The inner
  // /bin/sh prints its parent pid, which is the spawning process's own pid only when the outer
  // shell ran it in place. Measured 2026-11-29: macOS sh/zsh/bash do; on GitHub Actions ubuntu
  // `/bin/sh` forked (the shell stayed between), so the wrapper's behaviour is asserted RELATIVE
  // to this control, never to an absolute "in place".
  const runsInPlace = (shell: string): boolean => {
    const c = spawnSync(shell, ['-c', "/bin/sh -c 'echo $PPID'"], { encoding: 'utf-8' })
    return c.stdout.trim() === String(process.pid)
  }

  test('the wrapper runs the inner command exactly as the shell itself would (in place or forked, per shell)', function () {
    if (!available) return this.skip()
    const lines: string[] = []
    for (const shell of ['/bin/sh', '/bin/zsh', '/bin/bash', '/bin/dash', '/usr/bin/dash', '/opt/homebrew/bin/dash'].filter(s => fs.existsSync(s))) {
      const controlInPlace = runsInPlace(shell)
      const r = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', "/bin/sh -c 'echo $PPID'"], {
        input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, SHELL: shell },
      })
      const wrapperInPlace = r.stdout.trim() === String(r.pid)
      lines.push(`${shell}: ${controlInPlace ? 'in place' : 'forks'}`)
      assert.strictEqual(wrapperInPlace, controlInPlace, `${shell}: the shell run directly is ${controlInPlace ? 'in place' : 'forking'} but under the wrapper it is ${wrapperInPlace ? 'in place' : 'forking'}`)
    }
    console.log(`gh#26 shell measurement: ${lines.join('; ')}`)
  })

  test('a cancel sent to the wrapper alone ends the inner program', async function () {
    if (!available) return this.skip()
    this.timeout(30_000)
    const inPlace = runsInPlace('/bin/sh')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-sl-exec-'))
    const snapFile = path.join(dir, 'ps.txt')
    const child = spawn(process.execPath, [cliJs, 'statusline', '--inner', 'sleep 30'], {
      stdio: ['pipe', 'ignore', 'ignore'], env: { ...env, SHELL: '/bin/sh' },
    })
    let sleepPid = 0
    try {
      child.stdin.end(JSON.stringify(SAMPLE))
      const exited = new Promise<{ code: number | null; signal: string | null }>(r => child.on('exit', (code, signal) => r({ code, signal })))
      let seen = ''
      // Poll up to 10 s: on a loaded host node, the shell and sleep can take seconds to start.
      for (let i = 0; i < 200 && !sleepPid; i++) {
        await new Promise(r => setTimeout(r, 50))
        // Snapshot the process table to a file, then parse the file (never pgrep / ps | grep).
        fs.writeFileSync(snapFile, spawnSync('ps', ['-ww', '-eo', 'pid,ppid,command'], { encoding: 'utf-8' }).stdout)
        const rows = fs.readFileSync(snapFile, 'utf-8').split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(m => m !== null)
        const isSleep = (cmd: string): boolean => /^(\S*\/)?sleep(\s|$)/.test(cmd)
        const kids = rows.filter(m => Number(m![2]) === child.pid)
        seen = kids.map(m => m![3]).join(' | ')
        if (inPlace) {
          const hit = kids.find(m => isSleep(m![3]))
          if (hit) sleepPid = Number(hit[1])
        } else {
          // The shell forked: the wrapper's child is `/bin/sh -c sleep 30`, and the sleep is the shell's child.
          const sh = kids.find(m => /\s-c sleep 30$/.test(m![3]))
          const hit = sh && rows.find(m => Number(m![2]) === Number(sh[1]) && isSleep(m![3]))
          if (hit) sleepPid = Number(hit[1])
        }
      }
      if (inPlace) {
        assert.ok(sleepPid > 1, `the wrapper's child must be the program itself (the shell ran the lone command in place); saw: ${seen || '(none)'}`)
        child.kill('SIGTERM')
        const res = await exited
        assert.strictEqual(res.code, 128 + 15, `exit code is 128+SIGTERM, got ${JSON.stringify(res)}`)
        let alive = true
        for (let i = 0; i < 40 && alive; i++) {
          try { process.kill(sleepPid, 0); await new Promise(r => setTimeout(r, 50)) } catch { alive = false }
        }
        assert.strictEqual(alive, false, 'the forwarded SIGTERM must end the sleep within 2s of the cancel')
      } else {
        // KNOWN GAP (documented under "NOT covered" in runInner): on a shell that forks, a pid-only cancel
        // reaches the shell, not the program, so the sleep may outlive the wrapper. Tracked by TRDD-I108BQOD; the
        // card's fix should restore the sleep-ends assertion here. Asserted now is only what IS promised: the child is the shell, and the exit
        // code is still 128+SIGTERM. Nothing is asserted about the sleep, which `finally` kills.
        assert.ok(sleepPid > 1, `on a forking shell the wrapper's child is the shell and the sleep is its child; saw: ${seen || '(none)'}`)
        child.kill('SIGTERM')
        const res = await exited
        assert.strictEqual(res.code, 128 + 15, `exit code is 128+SIGTERM, got ${JSON.stringify(res)}`)
      }
    } finally {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      if (sleepPid > 1) { try { process.kill(sleepPid, 'SIGKILL') } catch { /* already gone */ } }
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a word-start ~/ in a plain command is expanded by the shell', function () {
    if (!available) return this.skip()
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'al-sl-home-'))
    try {
      const r = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', '/bin/echo ~/x'], {
        input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, HOME: home, SHELL: '/bin/sh' },
      })
      assert.strictEqual(r.stdout, `${home}/x\n`)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })

  test('a command with a pipe still runs through the shell', function () {
    if (!available) return this.skip()
    const piped = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', 'echo hi | tr a-z A-Z'], {
      input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, SHELL: '/bin/sh' },
    })
    assert.strictEqual(piped.stdout, 'HI\n')
    // And the shell really is what ran it: with a dead SHELL the same command prints nothing.
    const dead = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', 'echo hi | tr a-z A-Z'], {
      input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, SHELL: '/nonexistent/sh' },
    })
    assert.strictEqual(dead.stdout, '')
  })

  test('an inner command killed by a signal is reported as 128+n, as a shell reports it', function () {
    if (!available) return this.skip()
    // The shell kills itself, so the wrapper sees a signal and no exit code; the old handler reported 0.
    const r = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', 'kill -9 $$'], {
      input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, SHELL: '/bin/sh' },
    })
    assert.strictEqual(r.status, 128 + 9)
  })

  test('a command that is not a binary exits 127, as the shell reports it', function () {
    if (!available) return this.skip()
    const missing = spawnSync(process.execPath, [cliJs, 'statusline', '--inner', 'agentlens-no-such-command-xyz'], {
      input: JSON.stringify(SAMPLE), encoding: 'utf-8', env: { ...env, SHELL: '/bin/sh' },
    })
    assert.strictEqual(missing.status, 127, 'the shell reports command-not-found as 127')
  })
})

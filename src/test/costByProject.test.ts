// src/test/costByProject.test.ts — `agentlenspro cost-by-project` (TRDD-F1M77C5O, stage 1): one message counted once from its
// streamed rows, the percent column adds up, the HTML file is one self-contained page, the usage errors exit 2, the physical line
// numbers count blank and torn lines, skippedLines counts the torn lines, and --account keeps only the messages made while the
// named account was active (also across a switch time). Real DuckDB, real files, no mocks.

import * as assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { runCostByProjectCli } from '../cli/costByProjectCli'
import { loadMessageCallsWithStats } from '../cli/messageCalls'

const NOW = Date.now()
const SINCE = new Date(NOW - 24 * 60 * 60 * 1000).toISOString()
const UNTIL = new Date(NOW + 24 * 60 * 60 * 1000).toISOString()
const AT = new Date(NOW).toISOString()
const USAGE = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

interface Doc {
  rows: Array<Record<string, number | string>>
  totals: Record<string, number | string>
  files: number
  skippedLines: number
}

function callAt(at: string, id: string, requestId: string, usage: Record<string, number>): Record<string, unknown> {
  return {
    type: 'assistant', timestamp: at, requestId,
    message: { id, model: 'claude-sonnet-5-5', role: 'assistant', usage, content: [{ type: 'text', text: 'ok' }] },
  }
}

function call(id: string, requestId: string, usage: Record<string, number>): Record<string, unknown> {
  return callAt(AT, id, requestId, usage)
}

function accountRecord(ts: number, accountId: string, email: string): string {
  return JSON.stringify({ ts, accountId, email, mode: 'subscription', plan: 'Max 5x', authRegime: 'subscription', ttlMinutes: 60, ttlSource: 'doc-matrix' })
}

/** Writes one transcript per project under <tmp>/claude/projects/<slug>/s1.jsonl, points CLAUDE_CONFIG_DIR there, cleans up in finally. */
async function withFixture(projects: Record<string, Array<Record<string, unknown>>>, run: (tmp: string) => Promise<void>): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-'))
  const prev = process.env['CLAUDE_CONFIG_DIR']
  try {
    for (const [slug, lines] of Object.entries(projects)) {
      const folder = path.join(tmp, 'claude', 'projects', slug)
      fs.mkdirSync(folder, { recursive: true })
      fs.writeFileSync(path.join(folder, 's1.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
    }
    process.env['CLAUDE_CONFIG_DIR'] = path.join(tmp, 'claude')
    await run(tmp)
  } finally {
    if (prev === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = prev
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function readDoc(file: string): Doc {
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Doc
}

/** Restores an environment variable to its previous value (or removes it). */
function restoreEnv(name: string, prev: string | undefined): void {
  if (prev === undefined) delete process.env[name]
  else process.env[name] = prev
}

const ALPHA = 'cost-fixture-alpha'
const BETA = 'cost-fixture-beta'
const GAMMA = 'cost-fixture-gamma'

/** msg_split is streamed as three rows: partial output, the full row, then a zero-usage row. Only the max per column counts. */
const FIXTURE: Record<string, Array<Record<string, unknown>>> = {
  [ALPHA]: [
    call('msg_split', 'req_split', { input_tokens: 1000, output_tokens: 10, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }),
    call('msg_split', 'req_split', { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }),
    call('msg_split', 'req_split', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }),
  ],
  [BETA]: [
    call('msg_beta', 'req_beta', { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }),
  ],
  [GAMMA]: [
    call('msg_gamma_1', 'req_gamma_1', { input_tokens: 1000, output_tokens: 3000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }),
    call('msg_gamma_2', 'req_gamma_2', { input_tokens: 500, output_tokens: 700, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }),
  ],
}

suite('cost-by-project — one message counted once, percent, HTML, usage errors, physical lines, skippedLines, --account', () => {
  test('a message streamed over three rows counts once, with the max of each token column (sonnet: 0.0072 USD)', async function () {
    this.timeout(60_000)
    await withFixture(FIXTURE, async tmp => {
      const outFile = path.join(tmp, 'o.json')
      const code = await runCostByProjectCli(['--since', SINCE, '--until', UNTIL, '--json', '--out', outFile])
      assert.strictEqual(code, 0)
      const doc = readDoc(outFile)
      const alpha = doc.rows.find(r => r['project'] === ALPHA)
      assert.ok(alpha !== undefined, 'the alpha project has a row')
      assert.strictEqual(Number(alpha['calls']), 1, 'the three streamed rows are one message call')
      const expected = (1000 * 2 + 2000 * 0.1 + 500 * 10) / 1e6
      assert.ok(Math.abs(Number(alpha['usd']) - expected) < 1e-6, `usd ${alpha['usd']} must equal ${expected}`)
    })
  })

  test('the percent column of the JSON adds up to 100.0 within 0.05, and the TOTAL row says 100', async function () {
    this.timeout(60_000)
    await withFixture(FIXTURE, async tmp => {
      const outFile = path.join(tmp, 'o.json')
      assert.strictEqual(await runCostByProjectCli(['--since', SINCE, '--until', UNTIL, '--json', '--out', outFile]), 0)
      const doc = readDoc(outFile)
      assert.strictEqual(doc.rows.length, 3, 'one row per project')
      const sum = doc.rows.reduce((s, r) => s + Number(r['percent']), 0)
      assert.ok(Math.abs(sum - 100) <= 0.05, `percent sum ${sum} must be 100.0 within 0.05`)
      assert.strictEqual(Number(doc.totals['percent']), 100)
    })
  })

  test('--html writes one self-contained page with an svg and no inner scroller', async function () {
    this.timeout(60_000)
    await withFixture(FIXTURE, async tmp => {
      const htmlFile = path.join(tmp, 'report.html')
      const outFile = path.join(tmp, 'o.txt')
      assert.strictEqual(await runCostByProjectCli(['--since', SINCE, '--until', UNTIL, '--html', htmlFile, '--out', outFile]), 0)
      const html = fs.readFileSync(htmlFile, 'utf8')
      assert.ok(html.includes('<svg'), 'the page holds an inline svg pie')
      assert.ok(!html.includes('overflow:auto') && !html.includes('overflow: auto'), 'no overflow:auto anywhere')
      assert.ok(!html.includes('overflow:scroll') && !html.includes('max-height'), 'no overflow:scroll and no max-height')
      assert.ok(!html.includes('<script'), 'no script')
    })
  })

  test('a usage error exits 2: unknown flag, calendar-invalid --since, --until before --since, other --group-by, missing account timeline', async function () {
    this.timeout(60_000)
    await withFixture(FIXTURE, async tmp => {
      assert.strictEqual(await runCostByProjectCli(['--no-such-flag']), 2)
      assert.strictEqual(await runCostByProjectCli(['--since', '2026-02-30']), 2)
      assert.strictEqual(await runCostByProjectCli(['--since', UNTIL, '--until', SINCE]), 2)
      assert.strictEqual(await runCostByProjectCli(['--since', SINCE, '--group-by', 'model']), 2)
      const prevLog = process.env['AGENTLENS_ACCOUNT_STATE_LOG']
      process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = path.join(tmp, 'absent', 'account-state.ndjson')
      try {
        assert.strictEqual(await runCostByProjectCli(['--since', SINCE, '--until', UNTIL, '--account', 'nobody']), 2)
      } finally {
        restoreEnv('AGENTLENS_ACCOUNT_STATE_LOG', prevLog)
      }
    })
  })

  test('physical line numbers count blank, torn, whitespace-only and CRLF lines: blank only = line 3, torn only = line 3, blank and torn = line 4, whitespace-only = line 3, CRLF = line 3', async function () {
    this.timeout(60_000)
    const user = JSON.stringify({ type: 'user', timestamp: AT, message: { role: 'user', content: 'hi' } })
    const msg = JSON.stringify(call('msg_lines', 'req_lines', USAGE))
    const torn = '{"type":"assistant","timest'
    const cases: Array<[string, string[], number]> = [
      ['blank only', [user, '', msg, ''], 3],
      ['torn only', [user, torn, msg, ''], 3],
      ['blank and torn', [user, '', torn, msg, ''], 4],
      ['whitespace-only', [user, '   ', msg, ''], 3],
      ['CRLF', [user + '\r', '\r', msg + '\r', ''], 3],
    ]
    for (const [name, lines, physical] of cases) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-lines-'))
      try {
        const file = path.join(dir, 's1.jsonl')
        fs.writeFileSync(file, lines.join('\n'))
        const load = await loadMessageCallsWithStats({ files: [file], sinceIso: SINCE, untilIso: UNTIL })
        assert.strictEqual(load.calls.length, 1, `${name}: one message call`)
        assert.strictEqual(load.calls[0].firstLine, physical, `${name}: firstLine is the physical line`)
        assert.strictEqual(load.calls[0].lastLine, physical, `${name}: lastLine is the physical line`)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  test('skippedLines counts the torn line (one) and not the blank line, in the loader and in the verb output', async function () {
    this.timeout(60_000)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-skipped-'))
    const prevCfg = process.env['CLAUDE_CONFIG_DIR']
    try {
      const user = JSON.stringify({ type: 'user', timestamp: AT, message: { role: 'user', content: 'hi' } })
      const msg = JSON.stringify(call('msg_skipped', 'req_skipped', USAGE))
      const torn = '{"type":"assistant","timest'
      const folder = path.join(dir, 'claude', 'projects', 'cost-fixture-skipped')
      fs.mkdirSync(folder, { recursive: true })
      const file = path.join(folder, 's1.jsonl')
      fs.writeFileSync(file, [user, '', torn, msg, ''].join('\n'))
      const load = await loadMessageCallsWithStats({ files: [file], sinceIso: SINCE, untilIso: UNTIL })
      assert.strictEqual(load.tornLines, 1, 'the loader counts one torn line')
      assert.strictEqual(load.blankLines, 1, 'the loader counts one blank line')
      process.env['CLAUDE_CONFIG_DIR'] = path.join(dir, 'claude')
      const out = path.join(dir, 'o.json')
      assert.strictEqual(await runCostByProjectCli(['--since', SINCE, '--until', UNTIL, '--json', '--out', out]), 0)
      const doc = readDoc(out)
      assert.strictEqual(doc.skippedLines, 1, 'the verb reports the torn-line count of the same scan')
      assert.strictEqual(Number(doc.totals['calls']), 1)
    } finally {
      restoreEnv('CLAUDE_CONFIG_DIR', prevCfg)
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('--account keeps only the messages of the named account: alice and bob in two projects, the timeline switch between them', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-accounts-'))
    const prevLog = process.env['AGENTLENS_ACCOUNT_STATE_LOG']
    const prevCfg = process.env['CLAUDE_CONFIG_DIR']
    try {
      const now = Date.now()
      const logFile = path.join(tmp, 'account-state.ndjson')
      fs.writeFileSync(logFile, accountRecord(now - 3 * 3600e3, 'acc-alice', 'alice@example.com') + '\n' + accountRecord(now - 3600e3, 'acc-bob', 'bob@example.com') + '\n')
      const usage = USAGE
      for (const [slug, at, id] of [[ALPHA, now - 2 * 3600e3, 'msg_alice'], [BETA, now - 30 * 60e3, 'msg_bob']] as Array<[string, number, string]>) {
        const folder = path.join(tmp, 'claude', 'projects', slug)
        fs.mkdirSync(folder, { recursive: true })
        fs.writeFileSync(path.join(folder, 's1.jsonl'), JSON.stringify(callAt(new Date(at).toISOString(), id, 'req_' + id, usage)) + '\n')
      }
      process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = logFile
      process.env['CLAUDE_CONFIG_DIR'] = path.join(tmp, 'claude')
      const since = new Date(now - 4 * 3600e3).toISOString()
      const until = new Date(now + 3600e3).toISOString()
      const run = async (extra: string[], name: string): Promise<Doc> => {
        const out = path.join(tmp, `${name}.json`)
        assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, ...extra, '--json', '--out', out]), 0)
        return readDoc(out)
      }
      const all = await run([], 'all')
      assert.deepStrictEqual(all.rows.map(r => r['project']).sort(), [ALPHA, BETA].sort(), 'both projects without --account')
      const alice = await run(['--account', 'alice'], 'alice')
      assert.deepStrictEqual(alice.rows.map(r => r['project']), [ALPHA], '--account alice keeps only the alice message')
      assert.strictEqual(Number(alice.rows[0]['calls']), 1)
      const bob = await run(['--account', 'bob'], 'bob')
      assert.deepStrictEqual(bob.rows.map(r => r['project']), [BETA], '--account bob keeps only the bob message')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'nobody']), 2, 'an unknown name exits 2')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'alice@example.com']), 0, 'the full email selects the account')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'acc-alice']), 0, 'the uuid selects the account')
    } finally {
      restoreEnv('AGENTLENS_ACCOUNT_STATE_LOG', prevLog)
      restoreEnv('CLAUDE_CONFIG_DIR', prevCfg)
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('--account splits one project at a switch time: the message 1 minute before the switch is alice, the one 1 minute after is bob', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-straddle-'))
    const prevLog = process.env['AGENTLENS_ACCOUNT_STATE_LOG']
    const prevCfg = process.env['CLAUDE_CONFIG_DIR']
    try {
      const now = Date.now()
      const switchAt = now - 3600e3
      const logFile = path.join(tmp, 'account-state.ndjson')
      fs.writeFileSync(logFile, accountRecord(now - 3 * 3600e3, 'acc-alice', 'alice@example.com') + '\n' + accountRecord(switchAt, 'acc-bob', 'bob@example.com') + '\n')
      const folder = path.join(tmp, 'claude', 'projects', ALPHA)
      fs.mkdirSync(folder, { recursive: true })
      const before = callAt(new Date(switchAt - 60e3).toISOString(), 'msg_before', 'req_before', USAGE)
      const after = callAt(new Date(switchAt + 60e3).toISOString(), 'msg_after', 'req_after', USAGE)
      fs.writeFileSync(path.join(folder, 's1.jsonl'), [JSON.stringify(before), JSON.stringify(after)].join('\n') + '\n')
      process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = logFile
      process.env['CLAUDE_CONFIG_DIR'] = path.join(tmp, 'claude')
      const since = new Date(now - 4 * 3600e3).toISOString()
      const until = new Date(now + 3600e3).toISOString()
      const run = async (extra: string[], name: string): Promise<Doc> => {
        const out = path.join(tmp, `${name}.json`)
        assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, ...extra, '--json', '--out', out]), 0)
        return readDoc(out)
      }
      const all = await run([], 'all')
      assert.strictEqual(Number(all.rows[0]['calls']), 2, 'both messages without --account')
      const alice = await run(['--account', 'alice'], 'alice')
      const bob = await run(['--account', 'bob'], 'bob')
      assert.strictEqual(Number(alice.rows[0]['calls']), 1, 'alice has the message before the switch')
      assert.strictEqual(Number(bob.rows[0]['calls']), 1, 'bob has the message after the switch')
      const sum = Number(alice.rows[0]['usd']) + Number(bob.rows[0]['usd'])
      assert.ok(Math.abs(sum - Number(all.rows[0]['usd'])) < 1e-6, 'the two accounts add up to the total')
    } finally {
      restoreEnv('AGENTLENS_ACCOUNT_STATE_LOG', prevLog)
      restoreEnv('CLAUDE_CONFIG_DIR', prevCfg)
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
  test('--account resolves by label, full email, email local part or uuid (exact), else by the start of one account name; two candidates or an unknown name exit 2', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-resolve-'))
    const prevLog = process.env['AGENTLENS_ACCOUNT_STATE_LOG']
    const prevCfg = process.env['CLAUDE_CONFIG_DIR']
    try {
      const now = Date.now()
      const logFile = path.join(tmp, 'account-state.ndjson')
      const labelled = JSON.stringify({ ts: now - 3 * 3600e3, accountId: 'acc-alice', email: 'alice@example.com', label: 'work', mode: 'subscription', plan: 'Max 5x', authRegime: 'subscription', ttlMinutes: 60, ttlSource: 'doc-matrix' })
      fs.writeFileSync(logFile, [labelled, accountRecord(now - 3600e3, 'acc-bobby', 'bobby@example.com'), accountRecord(now - 20 * 60e3, 'acc-alfred', 'alfred@example.com')].join('\\n') + '\\n')
      for (const [slug, at, id] of [[ALPHA, now - 2 * 3600e3, 'msg_alice'], [BETA, now - 30 * 60e3, 'msg_bobby']] as Array<[string, number, string]>) {
        const folder = path.join(tmp, 'claude', 'projects', slug)
        fs.mkdirSync(folder, { recursive: true })
        fs.writeFileSync(path.join(folder, 's1.jsonl'), JSON.stringify(callAt(new Date(at).toISOString(), id, 'req_' + id, USAGE)) + '\\n')
      }
      process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = logFile
      process.env['CLAUDE_CONFIG_DIR'] = path.join(tmp, 'claude')
      const since = new Date(now - 4 * 3600e3).toISOString()
      const until = new Date(now + 3600e3).toISOString()
      const projectsFor = async (name: string): Promise<string[]> => {
        const out = path.join(tmp, `${name.replace(/[^a-z0-9]/gi, '_')}.json`)
        assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', name, '--json', '--out', out]), 0, `--account ${name} resolves`)
        return readDoc(out).rows.map(r => String(r['project'])).sort()
      }
      for (const name of ['work', 'alice@example.com', 'alice', 'acc-alice', 'ALICE', 'ali']) assert.deepStrictEqual(await projectsFor(name), [ALPHA], `${name} selects alice`)
      for (const name of ['bobby', 'bobby@example.com', 'acc-bobby', 'bob']) assert.deepStrictEqual(await projectsFor(name), [BETA], `${name} selects bobby`)
      assert.deepStrictEqual(await projectsFor('alf'), [], 'alf is the start of one name (alfred); that account has no message in the window')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'al']), 2, 'al starts two names (alice, alfred): exit 2')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'nobody']), 2, 'an unknown name exits 2')
    } finally {
      restoreEnv('AGENTLENS_ACCOUNT_STATE_LOG', prevLog)
      restoreEnv('CLAUDE_CONFIG_DIR', prevCfg)
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('a line longer than the read cap is counted as oversize, not dropped: the message after it keeps its physical line number', async function () {
    this.timeout(60_000)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-oversize-'))
    try {
      const user = JSON.stringify({ type: 'user', timestamp: AT, message: { role: 'user', content: 'x'.repeat(3000) } })
      const msg = JSON.stringify(call('msg_long', 'req_long', USAGE))
      const file = path.join(dir, 's1.jsonl')
      fs.writeFileSync(file, [user, msg, ''].join('\\n'))
      const load = await loadMessageCallsWithStats({ files: [file], sinceIso: SINCE, untilIso: UNTIL, maxLineBytes: 1024 })
      assert.strictEqual(load.oversizeLines, 1, 'the line over the cap is counted')
      assert.strictEqual(load.tornLines, 0, 'it is not a torn line')
      assert.strictEqual(load.calls.length, 1, 'the message after it is still read')
      assert.strictEqual(load.calls[0].firstLine, 2, 'its physical line is 2')
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

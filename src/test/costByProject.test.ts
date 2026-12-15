// src/test/costByProject.test.ts — `agentlenspro cost-by-project` (TRDD-F1M77C5O, stage 1): one message counted once from its
// streamed rows, the percent column adds up, the HTML file is one self-contained page, the usage errors exit 2, the physical
// line numbers: a torn line is counted, a blank line is not (KNOWN GAP test), and --account keeps only the messages of the active account. Real DuckDB, real files.

import * as assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { runCostByProjectCli } from '../cli/costByProjectCli'
import { loadMessageCalls } from '../cli/messageCalls'

const NOW = Date.now()
const SINCE = new Date(NOW - 24 * 60 * 60 * 1000).toISOString()
const UNTIL = new Date(NOW + 24 * 60 * 60 * 1000).toISOString()
const AT = new Date(NOW).toISOString()

interface Doc {
  rows: Array<Record<string, number | string>>
  totals: Record<string, number | string>
  files: number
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

suite('cost-by-project — one message counted once, percent, HTML, usage errors, physical lines, --account', () => {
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
        if (prevLog === undefined) delete process.env['AGENTLENS_ACCOUNT_STATE_LOG']
        else process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = prevLog
      }
    })
  })

  test('KNOWN GAP 3.2: a blank line is not counted, so the message after it is reported as line 3 (physical line 4); torn-line case is in the next test', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-lines-'))
    try {
      const folder = path.join(tmp, 'proj')
      fs.mkdirSync(folder, { recursive: true })
      const file = path.join(folder, 's1.jsonl')
      const user = JSON.stringify({ type: 'user', timestamp: AT, message: { role: 'user', content: 'hi' } })
      const torn = '{"type":"assistant","timest'
      const msg = JSON.stringify(call('msg_lines', 'req_lines', { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }))
      // physical lines: 1 user, 2 blank, 3 torn, 4 assistant
      fs.writeFileSync(file, [user, '', torn, msg, ''].join('\n'))
      const calls = await loadMessageCalls({ files: [file], sinceIso: SINCE, untilIso: UNTIL })
      assert.strictEqual(calls.length, 1, 'one message call')
      assert.strictEqual(calls[0].firstLine, 3, 'KNOWN GAP 3.2: current value; the physical line is 4 (blank line not counted)')
      assert.strictEqual(calls[0].lastLine, 3, 'KNOWN GAP 3.2: current value; the physical line is 4 (blank line not counted)')
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('a torn line is counted: firstLine is the physical line (3) of the message after a torn line', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-torn-'))
    try {
      const file = path.join(tmp, 's1.jsonl')
      const user = JSON.stringify({ type: 'user', timestamp: AT, message: { role: 'user', content: 'hi' } })
      const msg = JSON.stringify(call('msg_torn', 'req_torn', { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }))
      fs.writeFileSync(file, [user, '{"type":"assistant","timest', msg, ''].join('\n'))
      const calls = await loadMessageCalls({ files: [file], sinceIso: SINCE, untilIso: UNTIL })
      assert.strictEqual(calls.length, 1, 'one message call')
      assert.strictEqual(calls[0].firstLine, 3, 'the torn line is line 2 and counted, so the message is line 3')
      assert.strictEqual(calls[0].lastLine, 3)
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  test('--account keeps only the messages made while that account was active (the switch time comes from the timeline)', async function () {
    this.timeout(60_000)
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costbyproject-accounts-'))
    const prevLog = process.env['AGENTLENS_ACCOUNT_STATE_LOG']
    const prevCfg = process.env['CLAUDE_CONFIG_DIR']
    try {
      const now = Date.now()
      const t0 = new Date(now - 3 * 3600e3).toISOString()
      const t1 = new Date(now - 3600e3).toISOString()
      const logFile = path.join(tmp, 'account-state.ndjson')
      const rec = (ts: string, accountId: string, email: string): string => JSON.stringify({
        ts: Date.parse(ts), accountId, email, mode: 'subscription', plan: 'Max 5x', authRegime: 'subscription', ttlMinutes: 60, ttlSource: 'doc-matrix',
      })
      fs.writeFileSync(logFile, rec(t0, 'acc-alice', 'alice@example.com') + '\n' + rec(t1, 'acc-bob', 'bob@example.com') + '\n')
      const usage = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
      const alphaFolder = path.join(tmp, 'claude', 'projects', ALPHA)
      const betaFolder = path.join(tmp, 'claude', 'projects', BETA)
      fs.mkdirSync(alphaFolder, { recursive: true })
      fs.mkdirSync(betaFolder, { recursive: true })
      // ALPHA message at now-2h (alice was active), BETA message at now-30min (bob was active)
      fs.writeFileSync(path.join(alphaFolder, 's1.jsonl'), JSON.stringify(callAt(new Date(now - 2 * 3600e3).toISOString(), 'msg_alice', 'req_alice', usage)) + '\n')
      fs.writeFileSync(path.join(betaFolder, 's1.jsonl'), JSON.stringify(callAt(new Date(now - 30 * 60e3).toISOString(), 'msg_bob', 'req_bob', usage)) + '\n')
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
      const bob = await run(['--account', 'bob@example.com'], 'bob')
      assert.deepStrictEqual(bob.rows.map(r => r['project']), [BETA], '--account with the full email keeps only the bob message')
      assert.strictEqual(await runCostByProjectCli(['--since', since, '--until', until, '--account', 'nobody']), 2, 'an unknown name exits 2')
    } finally {
      if (prevLog === undefined) delete process.env['AGENTLENS_ACCOUNT_STATE_LOG']
      else process.env['AGENTLENS_ACCOUNT_STATE_LOG'] = prevLog
      if (prevCfg === undefined) delete process.env['CLAUDE_CONFIG_DIR']
      else process.env['CLAUDE_CONFIG_DIR'] = prevCfg
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })
})

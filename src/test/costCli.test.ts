// src/test/costCli.test.ts — `agentlenspro cost-by-day` and `agentlenspro advisor-cost` (TRDD-F1M77C5O): the verb's
// usage contract and the priced totals over a real DuckDB scan of one fixture transcript. Real DuckDB, real files — no mocks.

import * as assert from 'node:assert/strict'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { runCostByDayCli, runAdvisorCostCli } from '../cli/costCli'

const SLUG = 'cost-fixture-proj'
const NOW = new Date()
const SINCE = NOW.toISOString().slice(0, 10)
const UNTIL = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth(), NOW.getUTCDate() + 1)).toISOString().slice(0, 10)

interface Doc {
  rows: Array<Record<string, number | string>>
  totals: Record<string, number | string>
  files: number
}

/** Writes the transcript lines to <tmp>/claude/projects/<slug>/s1.jsonl, points CLAUDE_CONFIG_DIR at <tmp>/claude, and
 *  removes everything (and restores the variable) in a finally block. */
async function withFixture(lines: Array<Record<string, unknown>>, run: (outFile: string) => Promise<void>): Promise<void> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'al-costcli-'))
  const prev = process.env['CLAUDE_CONFIG_DIR']
  try {
    const folder = path.join(tmp, 'claude', 'projects', SLUG)
    fs.mkdirSync(folder, { recursive: true })
    fs.writeFileSync(path.join(folder, 's1.jsonl'), lines.map(l => JSON.stringify(l)).join('\n') + '\n')
    process.env['CLAUDE_CONFIG_DIR'] = path.join(tmp, 'claude')
    await run(path.join(tmp, 'o.json'))
  } finally {
    if (prev === undefined) delete process.env['CLAUDE_CONFIG_DIR']
    else process.env['CLAUDE_CONFIG_DIR'] = prev
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function readDoc(outFile: string): Doc {
  return JSON.parse(fs.readFileSync(outFile, 'utf8')) as Doc
}

suite('cost verbs — cost-by-day and advisor-cost CLI', () => {
  test('--help prints usage and exits 0 for both verbs', async function () {
    this.timeout(20_000)
    assert.strictEqual(await runCostByDayCli(['--help']), 0)
    assert.strictEqual(await runAdvisorCostCli(['--help']), 0)
  })

  test('an unknown flag is a usage error (exit 2) for both verbs', async function () {
    this.timeout(20_000)
    assert.strictEqual(await runCostByDayCli(['--no-such-flag']), 2)
    assert.strictEqual(await runAdvisorCostCli(['--no-such-flag']), 2)
  })

  test('a calendar-invalid --since date (2026-02-30) is a usage error (exit 2) for both verbs', async function () {
    this.timeout(20_000)
    assert.strictEqual(await runCostByDayCli(['--since', '2026-02-30']), 2)
    assert.strictEqual(await runAdvisorCostCli(['--since', '2026-02-30']), 2)
  })

  test('cost-by-day prices one sonnet call from its token columns (0.0072 USD)', async function () {
    this.timeout(30_000)
    const at = NOW.toISOString()
    const line = {
      type: 'assistant', timestamp: at, requestId: 'req_cost_1',
      message: {
        id: 'msg_cost_1', model: 'claude-sonnet-5-5', role: 'assistant',
        usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 },
      },
    }
    await withFixture([line], async outFile => {
      const scope = ['--project', SLUG, '--since', SINCE, '--until', UNTIL, '--group-by', 'total']
      const code = await runCostByDayCli([...scope, '--json', '--out', outFile])
      assert.strictEqual(code, 0)
      const doc = readDoc(outFile)
      assert.strictEqual(doc.rows.length, 1, 'one total row')
      assert.strictEqual(Number(doc.rows[0].calls), 1, 'one message call')
      const expected = (1000 * 2 + 2000 * 0.1 + 500 * 10) / 1e6
      assert.ok(Math.abs(Number(doc.rows[0].usd) - expected) < 1e-9, `usd ${doc.rows[0].usd} must equal ${expected}`)
      const textOut = path.join(path.dirname(outFile), 'o.txt')
      assert.strictEqual(await runCostByDayCli([...scope, '--out', textOut]), 0)
      const totalLine = fs.readFileSync(textOut, 'utf8').split('\n').find(l => l.startsWith('TOTAL'))
      assert.ok(totalLine !== undefined && totalLine.includes('0.01'), `text TOTAL row must show usd 0.01, got: ${totalLine}`)
    })
  })

  test('advisor-cost prices one advisor_message iteration of fable-5-2 (10.5 USD)', async function () {
    this.timeout(30_000)
    const at = NOW.toISOString()
    const line = {
      type: 'assistant', timestamp: at, requestId: 'req_adv_1',
      message: {
        id: 'msg_adv_1', model: 'claude-sonnet-5-5', role: 'assistant',
        usage: {
          input_tokens: 1000, output_tokens: 500,
          iterations: [{ type: 'advisor_message', model: 'claude-fable-5-2', input_tokens: 1000000, output_tokens: 10000 }],
        },
      },
    }
    await withFixture([line], async outFile => {
      const code = await runAdvisorCostCli([
        '--project', SLUG, '--since', SINCE, '--until', UNTIL, '--group-by', 'total', '--json', '--out', outFile,
      ])
      assert.strictEqual(code, 0)
      const doc = readDoc(outFile)
      assert.strictEqual(doc.rows.length, 1, 'one total row')
      assert.strictEqual(Number(doc.rows[0].calls), 1, 'one advisor call')
      assert.ok(Math.abs(Number(doc.rows[0].usd) - 10.5) < 1e-9, `usd ${doc.rows[0].usd} must equal 10.5`)
    })
  })
})

// TRDD-YJQXLHPA — run_transcript_sql over REAL DuckDB and real tmp-dir transcripts (no mocks).
// The engine's promises under test: bounded file selection (window/sessionId, never the whole
// corpus), honest coverage on every result, the reused read-only gate, the row cap that reports
// itself, and presets that survive the sparse union_by_name schema.
import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { runTranscriptSql, TRANSCRIPT_PRESETS } from '../transcriptSql'

function tmpProjects(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'al-tsql-'))
}

function assistantRec(sessionId: string, model: string, out: number, cacheCreate: number): string {
  return JSON.stringify({
    type: 'assistant', uuid: `a-${Math.random().toString(36).slice(2)}`, sessionId,
    timestamp: '2026-07-16T10:00:01.000Z', cwd: '/w',
    message: {
      id: 'msg-1', model,
      usage: {
        input_tokens: 10, output_tokens: out,
        cache_read_input_tokens: 1_000, cache_creation_input_tokens: cacheCreate,
      },
      content: [{ type: 'text', text: 'hi' }],
    },
  })
}

function userRec(sessionId: string): string {
  return JSON.stringify({
    type: 'user', uuid: `u-${Math.random().toString(36).slice(2)}`, sessionId,
    timestamp: '2026-07-16T10:00:00.000Z', cwd: '/w', message: { content: 'hello' },
  })
}

/** A projects tree with two session transcripts (one old by mtime) + one subagent transcript. */
function seedTree(root: string): { fresh: string; stale: string; sub: string } {
  const proj = path.join(root, '-Users-x-proj')
  fs.mkdirSync(path.join(proj, 'parent-1', 'subagents'), { recursive: true })
  const fresh = path.join(proj, 'sess-fresh.jsonl')
  fs.writeFileSync(fresh, [userRec('sess-fresh'), assistantRec('sess-fresh', 'claude-opus-4-8', 500, 90_000)].join('\n') + '\n')
  const stale = path.join(proj, 'sess-stale.jsonl')
  fs.writeFileSync(stale, [userRec('sess-stale'), assistantRec('sess-stale', 'claude-sonnet-5', 30, 1_000)].join('\n') + '\n')
  const old = (Date.now() - 72 * 3_600_000) / 1000
  fs.utimesSync(stale, old, old)
  const sub = path.join(proj, 'parent-1', 'subagents', 'agent-abc.jsonl')
  fs.writeFileSync(sub, assistantRec('agent-abc', 'claude-sonnet-5', 70, 2_000) + '\n')
  return { fresh, stale, sub }
}

suite('run_transcript_sql CLI verb error result (issue 56)', () => {
  test('an error result (unknown preset) prints the error in the JSON and exits 1', async () => {
    const cfg = tmpProjects()
    seedTree(path.join(cfg, 'projects'))
    const { cliMain } = await import('../cli/main.js')
    const savedCfg = process.env.CLAUDE_CONFIG_DIR
    const origLog = console.log
    const printed: string[] = []
    process.env.CLAUDE_CONFIG_DIR = cfg
    console.log = (...a: unknown[]) => { printed.push(a.map(String).join(' ')) }
    let code = -1
    try {
      code = await cliMain(['run_transcript_sql', '--preset', 'nope'], async () => undefined, {
        launchCheck: async () => null,
        diagnostics: async () => { throw new Error('fell through to the server proxy') },
      })
    } finally {
      console.log = origLog
      if (savedCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR
      else process.env.CLAUDE_CONFIG_DIR = savedCfg
      fs.rmSync(cfg, { recursive: true, force: true })
    }
    assert.strictEqual(code, 1)
    const result = JSON.parse(printed.join('\n')) as { error?: string }
    assert.ok(result.error && result.error.includes('Unknown preset'))
  })
})

// issue 56: the usage-error exit (64, EXIT.USAGE) of run_transcript_sql, reached without a server.
suite('run_transcript_sql CLI verb usage (issue 56)', () => {
  async function runVerb(args: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
    const { cliMain } = await import('../cli/main.js')
    const out: string[] = []
    const err: string[] = []
    const origLog = console.log
    const origErr = console.error
    let started = false
    let code = -1
    console.log = (...a: unknown[]) => { out.push(a.map(String).join(' ')) }
    console.error = (...a: unknown[]) => { err.push(a.map(String).join(' ')) }
    try {
      code = await cliMain(['run_transcript_sql', ...args], async () => { started = true }, {
        launchCheck: async () => null,
        diagnostics: async () => { throw new Error('fell through to the server proxy') },
      })
    } finally {
      console.log = origLog
      console.error = origErr
    }
    assert.strictEqual(started, false, 'the usage path must not start or reach the server')
    return { code, out, err }
  }
  test('an unknown flag is a usage error: exit 64, the message names the flags on stderr, nothing on stdout', async () => {
    const r = await runVerb(['--bogus'])
    assert.strictEqual(r.code, 64)
    assert.ok(r.err.join('\n').includes('--bogus'))
    assert.ok(r.err.join('\n').includes('run_transcript_sql --help'), 'the message points at the verb help')
    assert.deepStrictEqual(r.out, [])
  })
  test('a non-numeric --window is a usage error: exit 64, the reason on stderr, nothing on stdout', async () => {
    const r = await runVerb(['--window', 'soon'])
    assert.strictEqual(r.code, 64)
    assert.ok(r.err.join('\n').includes('--window needs a positive number'))
    assert.deepStrictEqual(r.out, [])
  })
  test('--help and -h print the verb text (every flag) and exit 0, without a server', async () => {
    for (const argv of [['--help'], ['-h']]) {
      const r = await runVerb(argv)
      assert.strictEqual(r.code, 0)
      const text = r.out.join('\n')
      assert.ok(text.includes('agentlenspro run_transcript_sql [flags]'), 'the verb text, not the global USAGE')
      for (const flag of ['--preset', '--sql', '--sessionId', '--window', '--limit']) assert.ok(text.includes(flag), flag)
      assert.deepStrictEqual(r.err, [])
    }
  })
})

// issue 56: the verb answers with the collector unreachable. It is an in-process cliMain call, so it needs no bundle build.
suite('run_transcript_sql CLI verb is disk-only (issue 56)', () => {
  test('exit 0 and the fixture rows; the server path is never taken (launch and diagnostics stubbed to fail, started stays false)', async () => {
    const cfg = tmpProjects()
    seedTree(path.join(cfg, 'projects'))
    const { cliMain } = await import('../cli/main.js')
    const savedCfg = process.env.CLAUDE_CONFIG_DIR
    const savedUrl = process.env.AGENTLENS_MCP_URL
    const origLog = console.log
    const printed: string[] = []
    let started = false
    let code = -1
    process.env.CLAUDE_CONFIG_DIR = cfg
    process.env.AGENTLENS_MCP_URL = 'http://127.0.0.1:1/mcp'
    console.log = (...args: unknown[]) => { printed.push(args.map(String).join(' ')) }
    try {
      code = await cliMain(
        ['run_transcript_sql', '--sql', 'SELECT type FROM transcripts', '--sessionId', 'sess-fresh'],
        async () => { started = true },
        { launchCheck: async () => null, diagnostics: async () => { throw new Error('fell through to the server proxy') } },
      )
    } finally {
      console.log = origLog
      if (savedCfg === undefined) delete process.env.CLAUDE_CONFIG_DIR
      else process.env.CLAUDE_CONFIG_DIR = savedCfg
      if (savedUrl === undefined) delete process.env.AGENTLENS_MCP_URL
      else process.env.AGENTLENS_MCP_URL = savedUrl
      fs.rmSync(cfg, { recursive: true, force: true })
    }
    assert.strictEqual(code, 0)
    assert.strictEqual(started, false, 'the verb must not start or reach the server')
    const result = JSON.parse(printed.join('\n')) as { rowCount?: number; error?: string }
    assert.strictEqual(result.error, undefined)
    assert.strictEqual(result.rowCount, 2, 'one session transcript = one user record and one assistant record')
  })
})

suite('runTranscriptSql — bounded DuckDB SQL over the transcripts (TRDD-YJQXLHPA)', () => {
  test('no preset/sql lists the frozen presets with honest coverage', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root] })
    assert.strictEqual(r.mode, 'list')
    assert.ok(r.presets && r.presets.length === Object.keys(TRANSCRIPT_PRESETS).length)
    assert.strictEqual(r.coverage.filesTotal, 3, 'the walk must find both sessions AND the subagent transcript')
  })

  test('the default 24h window EXCLUDES stale files — and says so in coverage', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], sql: "SELECT DISTINCT \"sessionId\" AS s FROM transcripts ORDER BY 1" })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(r.coverage.filesQueried, 2, 'fresh session + subagent; the 72h-old file is out of window')
    assert.strictEqual(r.coverage.windowHours, 24)
    const sessions = (r.rows ?? []).map((x) => x.s)
    assert.ok(!sessions.includes('sess-stale'), 'the stale transcript must not be queried')
  })

  test('windowHours widens the file set', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], windowHours: 100, sql: 'SELECT count(*) AS n FROM transcripts' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(r.coverage.filesQueried, 3)
  })

  test('sessionId is the one-file fast path (no window applies)', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], sessionId: 'sess-stale', sql: 'SELECT count(*) AS n FROM transcripts' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(r.coverage.filesQueried, 1, 'even an out-of-window file is queryable by sessionId')
    assert.strictEqual(Number((r.rows ?? [])[0]?.n), 2)
  })

  test('the read-only gate REJECTS DDL/PRAGMA/second statements (reused from forensicsSql)', async () => {
    const root = tmpProjects()
    seedTree(root)
    for (const bad of ['DROP TABLE transcripts', 'PRAGMA database_size', 'SELECT 1; SELECT 2']) {
      const r = await runTranscriptSql({ projectsDirs: [root], sql: bad })
      assert.ok(r.error, `'${bad}' must be rejected`)
    }
  })

  test('preset usage_by_model aggregates the token buckets per model', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], windowHours: 100, preset: 'usage_by_model' })
    assert.strictEqual(r.error, undefined, r.error)
    const rows = r.rows ?? []
    const opus = rows.find((x) => x.model === 'claude-opus-4-8')
    assert.ok(opus, 'the opus fixture row must aggregate')
    assert.strictEqual(Number(opus!.output_tokens), 500)
    assert.strictEqual(Number(opus!.cache_create_tokens), 90_000)
    const sonnet = rows.find((x) => x.model === 'claude-sonnet-5')
    assert.strictEqual(Number(sonnet!.assistant_records), 2, 'stale session + subagent are both sonnet')
  })

  test('preset cache_heavy_turns ranks by cache_creation descending', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], windowHours: 100, preset: 'cache_heavy_turns' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(Number((r.rows ?? [])[0]?.cache_create_tokens), 90_000, 'the 90k write must rank first')
  })

  test('the row cap is REPORTED, never silent', async () => {
    const root = tmpProjects()
    const proj = path.join(root, '-Users-x-proj')
    fs.mkdirSync(proj, { recursive: true })
    const lines = Array.from({ length: 12 }, () => userRec('big'))
    fs.writeFileSync(path.join(proj, 'big.jsonl'), lines.join('\n') + '\n')
    const r = await runTranscriptSql({ projectsDirs: [root], sql: 'SELECT uuid FROM transcripts', limit: 5 })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(r.rowCount, 5)
    assert.ok(/capped at 5/.test(r.coverage.note), `coverage must name the cap: ${r.coverage.note}`)
  })

  test('an empty window is an honest error naming the widening levers, not a crash or a bare glob error', async () => {
    const root = tmpProjects()
    const { fresh, stale, sub } = seedTree(root)
    // Backdate EVERYTHING past the default 24h window → a non-empty corpus, zero files selected.
    const old = (Date.now() - 72 * 3_600_000) / 1000
    for (const f of [fresh, stale, sub]) fs.utimesSync(f, old, old)
    const r = await runTranscriptSql({ projectsDirs: [root], sql: 'SELECT 1' })
    assert.ok(r.error && /windowHours|sessionId/.test(r.error), r.error)
    assert.strictEqual(r.coverage.filesTotal, 3, 'the corpus is still visible in coverage')
    assert.strictEqual(r.coverage.filesQueried, 0)
  })

  test('a live still-growing file (truncated last line) does not fail the scan (ignore_errors)', async () => {
    const root = tmpProjects()
    const { fresh } = seedTree(root)
    fs.appendFileSync(fresh, '{"type":"assistant","truncated-mid-wri')
    const r = await runTranscriptSql({ projectsDirs: [root], sql: "SELECT count(*) AS n FROM transcripts WHERE type='user'" })
    assert.strictEqual(r.error, undefined, r.error)
    assert.ok(Number((r.rows ?? [])[0]?.n) >= 1)
  })

  test('rows are JSON-safe (BIGINT sums must not leak BigInt into the MCP payload)', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], windowHours: 100, preset: 'sessions_by_output' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.doesNotThrow(() => JSON.stringify(r), 'the whole result must JSON.stringify cleanly')
  })

  test('unknown preset error names the valid ones', async () => {
    const root = tmpProjects()
    seedTree(root)
    const r = await runTranscriptSql({ projectsDirs: [root], preset: 'nope' })
    assert.ok(r.error && r.error.includes('usage_by_model'), r.error)
  })

  // TRDD-5F1AUV0B: DuckDB read the root as a MAP, the view kept one json column, so 'type' did not exist and every
  // query over real transcripts failed. These 300 keys reproduce it; whether the key count or the low average key
  // appearance (next test) triggers the collapse for this fixture was not isolated.
  test('many distinct root keys (300) still give one column per key, and the torn-line probe sees the type column', async () => {
    const root = tmpProjects()
    const proj = path.join(root, '-Users-x-wide')
    fs.mkdirSync(proj, { recursive: true })
    const lines = Array.from({ length: 300 }, (_, i) => JSON.stringify({ type: 'user', uuid: 'u' + i, ['key_' + i]: i }))
    fs.writeFileSync(path.join(proj, 'wide.jsonl'), lines.join('\n') + '\n')
    const r = await runTranscriptSql({ projectsDirs: [root], sql: 'SELECT count(type) AS n FROM transcripts' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(Number((r.rows ?? [])[0]?.n), 300)
    assert.ok(!/Torn-line check skipped/.test(r.coverage.note), r.coverage.note)
  })

  // TRDD-2AM0Y9TA: the real break. DuckDB also reads an object as a MAP when the average share of records that
  // carry each key is below 0.1, at any key count. 42 root keys here (far under 200), average about 0.07.
  test('sparse root keys (average appearance below 0.1) still give one column per key', async () => {
    const root = tmpProjects()
    const proj = path.join(root, '-Users-x-sparse')
    fs.mkdirSync(proj, { recursive: true })
    const lines = Array.from({ length: 200 }, (_, i) => JSON.stringify({ type: 'user', uuid: 'u' + i, ['key_' + (i % 40)]: i }))
    fs.writeFileSync(path.join(proj, 'sparse.jsonl'), lines.join('\n') + '\n')
    const r = await runTranscriptSql({ projectsDirs: [root], sql: 'SELECT count(type) AS n FROM transcripts' })
    assert.strictEqual(r.error, undefined, r.error)
    assert.strictEqual(Number((r.rows ?? [])[0]?.n), 200)
    assert.ok(!/Torn-line check skipped/.test(r.coverage.note), r.coverage.note)
  })
})

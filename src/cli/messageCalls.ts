// src/cli/messageCalls.ts — one record per API message of the Claude transcripts, priced (TRDD-F1M77C5O, spec A).
//
// WHY one record per message key (filename, message.id, requestId): Claude Code writes one API message as several
// assistant rows that share these ids, each row carrying the usage known so far. The usage of the message is the MAX of
// each token column over its rows, so the message is counted once. No row is picked by ordering.
//
// WHY the line numbers: read_csv with one raw column returns one row per physical line. A blank line is a NULL row and a
// torn line is a row without JSON; both are counted, so row_number() over one file is the physical line number.
// Measured on fixtures: reports_dev/stage1/readers-out.txt and linecase-out2.txt. read_ndjson_objects and read_json drop a
// blank line, so they are not used for numbering.
//
// WHY the torn and blank counts come from the same scan: skippedLines and the numbering cannot disagree.
//
// WHY no advisor calls here: an advisor_message is an iteration inside usage.iterations of its message and is priced in
// transcriptUsage.ts (source advisor). The filters below are the same as transcriptUsage.ts, so the message usd agree.

import * as path from 'path'
import { openDuck } from './searchCli'
import { sq, sqPath } from '../duckPath'
import * as fs from 'fs'
import { calcTokenCostUsd, lookupRates } from '../shared/pricing'

export interface MessageCall {
  file: string
  project: string
  model: string
  messageId: string
  requestId: string
  /** ms epoch of the latest row of the message. */
  tsMs: number
  /** 1-based physical line numbers, in `file`, of the first and the last row of the message. */
  firstLine: number
  lastLine: number
  input: number
  cacheRead: number
  cacheWrite5m: number
  cacheWrite1h: number
  output: number
  /** names of the tool_use blocks of the message, in file order (server_tool_use blocks are not included). */
  tools: string[]
  usd: number
  /** false when the model has no rate in the shared table: usd is 0 and the call is counted as unpriced. */
  priced: boolean
}

export interface MessageOpts {
  files: string[]
  /** ISO instant, inclusive. */
  sinceIso?: string
  /** ISO instant, exclusive. */
  untilIso?: string
  /** The read cap of one csv line in bytes (default MAX_LINE_BYTES). Only the tests lower it, to exercise the oversize path. */
  maxLineBytes?: number
}

/** Per-file totals of one load: the messages; the torn and blank physical lines counted in the same scan as the numbering; and the
 *  lines longer than the read cap (oversizeLines), counted, not dropped. */
export interface MessageLoad {
  calls: MessageCall[]
  tornLines: number
  blankLines: number
  oversizeLines: number
}

/** The project slug of a transcript: `<slug>/<file>.jsonl`, or `<slug>/<session>/subagents/<file>.jsonl`. Must agree with SLUG_SQL. */
export function slugOf(file: string): string {
  const dir = path.dirname(file)
  const base = path.basename(dir) === 'subagents' ? path.dirname(path.dirname(dir)) : dir
  return path.basename(base)
}

/** The project name: the slug without the git worktree suffix (a worktree is not a project of its own). */
export function projectName(slug: string): string {
  return slug.replace(/(-{1,2}claude-worktrees-|-{2}worktrees-).*$/, '') || '(unknown)'
}

/** The same slug in SQL, over the `filename` column of a scan. Must agree with slugOf. */
export const SLUG_SQL = `CASE WHEN filename LIKE '%/subagents/%'
    THEN regexp_extract(filename, '([^/]+)/[^/]+/subagents/[^/]+$', 1)
    ELSE regexp_extract(filename, '([^/]+)/[^/]+$', 1) END`

/** The read cap of one csv line: 64 MB. 256 MB is not usable: read_csv allocates a block of the whole cap per scan, and a 256 MB cap
 *  ran out of memory at the 1.8 GiB limit (reports_dev/stage1/linecap-probe-out2.txt). read_csv drops a longer line without an error. */
export const MAX_LINE_BYTES = 67108864

/** The raw scan of one file: one row per physical line (see the header), except a line longer than maxLineBytes. Each line is
 *  parsed once into a struct (json_transform). */
function scanSql(file: string, maxLineBytes: number): string {
  const struct = '{"type":"VARCHAR","timestamp":"VARCHAR","requestId":"VARCHAR","message":{"id":"VARCHAR","model":"VARCHAR","content":[{"type":"VARCHAR","name":"VARCHAR"}],"usage":{"input_tokens":"BIGINT","output_tokens":"BIGINT","cache_read_input_tokens":"BIGINT","cache_creation_input_tokens":"BIGINT","cache_creation":{"ephemeral_1h_input_tokens":"BIGINT"}}}}'
  return `WITH raw AS (
  SELECT filename, line, TRY_CAST(line AS JSON) AS j
  FROM read_csv(${sqPath(file)}, header=false, columns={'line':'VARCHAR'}, delim=chr(31), quote='', escape='', auto_detect=false, ignore_errors=true, filename=true, maximum_line_size=${maxLineBytes})
),
scal AS (
  SELECT filename,
    json_transform(j, '${struct}') AS m,
    (j IS NULL AND (line IS NULL OR trim(line) = '')) AS isBlank,
    (j IS NULL AND NOT (line IS NULL OR trim(line) = '')) AS isTorn
  FROM raw
)`
}

/** Torn (non-blank, no JSON), blank and row counts of one file, from the same scan as the numbering. */
function statsSql(file: string, maxLineBytes: number): string {
  return `${scanSql(file, maxLineBytes)}
SELECT sum(CASE WHEN isTorn THEN 1 ELSE 0 END)::BIGINT AS tornN, sum(CASE WHEN isBlank THEN 1 ELSE 0 END)::BIGINT AS blankN, count(*)::BIGINT AS rowsN FROM scal`
}

/** The physical lines of one file, counted in bytes by this process (DuckDB has the cap, so it cannot count the lines it drops):
 *  their number, and the 1-based numbers of the lines longer than maxBytes (the newline is not counted). */
async function scanLines(file: string, maxBytes: number): Promise<{ physical: number; overlong: number[] }> {
  const overlong: number[] = []
  let physical = 0
  let len = 0
  for await (const chunk of fs.createReadStream(file)) {
    const b = chunk as Buffer
    let start = 0
    for (;;) {
      const nl = b.indexOf(10, start)
      len += (nl === -1 ? b.length : nl) - start
      if (nl === -1) break
      physical += 1
      if (len > maxBytes) overlong.push(physical)
      len = 0
      start = nl + 1
    }
  }
  if (len > 0) {
    physical += 1
    if (len > maxBytes) overlong.push(physical)
  }
  return { physical, overlong }
}

/** The physical line of row `row` of the scan. The scan has no row for an overlong line, so each overlong line before the row adds one. */
function physicalLine(row: number, overlong: number[]): number {
  let n = row
  for (const p of overlong) if (p <= n) n += 1
  return n
}

/** The message rows of one file. The physical line number is row_number() over the raw scan; scalars are projected before the window. */
function messageSql(file: string, opts: MessageOpts): string {
  const window = [
    opts.sinceIso !== undefined ? `AND CAST(tsRaw AS TIMESTAMPTZ) >= CAST(${sq(opts.sinceIso)} AS TIMESTAMPTZ)` : '',
    opts.untilIso !== undefined ? `AND CAST(tsRaw AS TIMESTAMPTZ) < CAST(${sq(opts.untilIso)} AS TIMESTAMPTZ)` : '',
  ].filter(s => s !== '').join('\n    ')
  return `${scanSql(file, opts.maxLineBytes ?? MAX_LINE_BYTES)},
numbered AS (
  SELECT row_number() OVER () AS lineNo, * FROM scal
),
flat AS (
  SELECT filename, lineNo,
    m."type" AS typ,
    m."timestamp" AS tsRaw,
    coalesce(m.requestId, '') AS rid,
    coalesce(m.message.id, '') AS mid,
    m.message.model AS model,
    m.message.usage.output_tokens AS outRaw,
    coalesce(m.message.usage.output_tokens, 0) AS outTok,
    coalesce(m.message.usage.input_tokens, 0) AS inTok,
    coalesce(m.message.usage.cache_read_input_tokens, 0) AS crTok,
    coalesce(m.message.usage.cache_creation.ephemeral_1h_input_tokens, 0) AS cw1Tok,
    coalesce(m.message.usage.cache_creation_input_tokens, 0) AS cwAllTok,
    list_transform(list_filter(m.message.content, x -> x."type" = 'tool_use'), x -> x.name) AS tools
  FROM numbered
)
SELECT filename, mid, rid,
  max(model) AS model,
  epoch_ms(max(CAST(tsRaw AS TIMESTAMPTZ))) AS tsMs,
  min(lineNo) AS firstLine,
  max(lineNo) AS lastLine,
  max(inTok) AS inTok,
  max(crTok) AS crTok,
  max(cw1Tok) AS cw1Tok,
  max(cwAllTok) AS cwAllTok,
  max(outTok) AS outTok,
  to_json(list(tools ORDER BY lineNo)) AS toolLists
FROM flat
WHERE typ = 'assistant'
  AND outRaw IS NOT NULL
  AND model LIKE 'claude-%'
    ${window}
GROUP BY filename, mid, rid`
}

function toCall(r: Record<string, unknown>): MessageCall {
  const file = String(r.filename)
  const model = String(r.model ?? '')
  const input = Number(r.inTok)
  const cacheRead = Number(r.crTok)
  const cw1 = Number(r.cw1Tok)
  const cw5 = Math.max(Number(r.cwAllTok) - cw1, 0)
  const output = Number(r.outTok)
  const priced = lookupRates(model) !== null
  // Same call as transcriptUsage.ts: the 5m and 1h write split, no atIso (today's rate).
  const usd = priced ? calcTokenCostUsd(input, cacheRead, cw5 + cw1, output, model, cw1) : 0
  const tools = (JSON.parse(String(r.toolLists)) as unknown[]).flat().filter((x): x is string => typeof x === 'string')
  return {
    file,
    project: projectName(slugOf(file)),
    model,
    messageId: String(r.mid),
    requestId: String(r.rid),
    tsMs: Number(r.tsMs),
    firstLine: Number(r.firstLine),
    lastLine: Number(r.lastLine),
    input,
    cacheRead,
    cacheWrite5m: cw5,
    cacheWrite1h: cw1,
    output,
    tools,
    usd,
    priced,
  }
}

/** Loads one record per API message of the given transcripts, priced, plus the torn, blank and oversize line counts of the same
 *  files. No server: DuckDB in-process, one fresh instance and one thread per file (one instance for all files ran out of memory).
 *  A line longer than the read cap is not a row of the scan: it is counted in oversizeLines, and the line numbers of the rows after
 *  it are corrected (physicalLine), so no message moves and no line is dropped silently. */
export async function loadMessageCallsWithStats(opts: MessageOpts): Promise<MessageLoad> {
  const cap = opts.maxLineBytes ?? MAX_LINE_BYTES
  const out: MessageLoad = { calls: [], tornLines: 0, blankLines: 0, oversizeLines: 0 }
  for (const file of opts.files) {
    const lines = await scanLines(file, cap)
    const { inst, con } = await openDuck()
    try {
      await con.run('SET threads = 1')
      const stats = (await con.runAndReadAll(statsSql(file, cap))).getRowObjects()[0] as Record<string, unknown>
      const rows = Number(stats.rowsN ?? 0)
      if (rows + lines.overlong.length !== lines.physical) {
        throw new Error(`${file}: ${lines.physical} physical lines, but the scan has ${rows} rows and ${lines.overlong.length} overlong lines`)
      }
      out.tornLines += Number(stats.tornN ?? 0)
      out.blankLines += Number(stats.blankN ?? 0)
      out.oversizeLines += lines.overlong.length
      for (const r of (await con.runAndReadAll(messageSql(file, { ...opts, maxLineBytes: cap }))).getRowObjects()) {
        const call = toCall(r as Record<string, unknown>)
        call.firstLine = physicalLine(call.firstLine, lines.overlong)
        call.lastLine = physicalLine(call.lastLine, lines.overlong)
        out.calls.push(call)
      }
    } finally {
      con.closeSync()
      inst.closeSync()
    }
  }
  return out
}

/** The message records only (see loadMessageCallsWithStats). */
export async function loadMessageCalls(opts: MessageOpts): Promise<MessageCall[]> {
  return (await loadMessageCallsWithStats(opts)).calls
}

// src/cli/messageCalls.ts — one record per API message of the Claude transcripts, priced (TRDD-F1M77C5O, spec A).
//
// WHY one record per message key (filename, message.id, requestId): Claude Code writes one API message as several
// assistant rows that share these ids, each row carrying the usage known so far. The usage of the message is the MAX of
// each token column over its rows, so the message is counted once. No row is picked by ordering: a later row can
// carry zeros, and a partial row can carry the first output count only.
//
// WHY the line numbers: a row_number over one file (see messageSql). KNOWN DEFECT (report 3.1): read_json drops unparseable lines, so
// firstLine/lastLine can drift after such a line; they are not yet reliable.
//
// WHY no advisor calls here: an advisor_message is an iteration inside usage.iterations of its message and is priced in
// transcriptUsage.ts (source advisor). The filters below are the same as transcriptUsage.ts, so the message usd agree.

import * as path from 'path'
import { openDuck } from './searchCli'
import { sq, sqPath } from '../duckPath'
import { MAX_OBJECT_SIZE } from '../ndjsonDuck'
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
  /** tool_use block names of the message, in file order. */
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
}

/** The project slug of a transcript: `<slug>/<file>.jsonl`, or `<slug>/<session>/subagents/<file>.jsonl`. Must agree with SLUG_SQL. */
export function slugOf(file: string): string {
  const dir = path.dirname(file)
  const base = path.basename(dir) === 'subagents' ? path.dirname(path.dirname(dir)) : dir
  return path.basename(base)
}

/** The same slug in SQL, over the `filename` column of a read_ndjson_objects scan. Must agree with slugOf. */
export const SLUG_SQL = `CASE WHEN filename LIKE '%/subagents/%'
    THEN regexp_extract(filename, '([^/]+)/[^/]+/subagents/[^/]+$', 1)
    ELSE regexp_extract(filename, '([^/]+)/[^/]+$', 1) END`

/** The project name: the slug without the git worktree suffix (a worktree is not a project of its own). */
export function projectName(slug: string): string {
  return slug.replace(/(-{1,2}claude-worktrees-|-{2}worktrees-).*$/, '') || '(unknown)'
}

/** One file per query, read with the same typed read_json as transcriptUsage.ts. Known defect (report 3.1): read_json drops unparseable lines, so the
 *  physical line number). The scalars of each line are projected before the window; the physical line number is a row_number
 *  over that one file. */
function messageSql(file: string, opts: MessageOpts): string {
  const window = [
    opts.sinceIso !== undefined ? `AND CAST(tsRaw AS TIMESTAMPTZ) >= CAST(${sq(opts.sinceIso)} AS TIMESTAMPTZ)` : '',
    opts.untilIso !== undefined ? `AND CAST(tsRaw AS TIMESTAMPTZ) < CAST(${sq(opts.untilIso)} AS TIMESTAMPTZ)` : '',
  ].filter(s => s !== '').join('\n    ')
  return `WITH scal AS (
  SELECT filename,
    type AS typ,
    "timestamp" AS tsRaw,
    coalesce(requestId, '') AS rid,
    coalesce(json_extract_string(message, '$.id'), '') AS mid,
    json_extract_string(message, '$.model') AS model,
    json_extract_string(message, '$.usage.output_tokens') AS outRaw,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.output_tokens') AS BIGINT), 0) AS outTok,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.input_tokens') AS BIGINT), 0) AS inTok,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.cache_read_input_tokens') AS BIGINT), 0) AS crTok,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.cache_creation.ephemeral_1h_input_tokens') AS BIGINT), 0) AS cw1Tok,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.cache_creation_input_tokens') AS BIGINT), 0) AS cwAllTok,
    CASE WHEN type = 'assistant' AND json_type(message, '$.content') = 'ARRAY'
      THEN to_json(list_transform(
        list_filter(CAST(json_extract(message, '$.content') AS JSON[]), x -> json_extract_string(x, '$.type') = 'tool_use'),
        x -> json_extract_string(x, '$.name')))
      ELSE CAST('[]' AS JSON) END AS tools
  FROM read_json(${sqPath(file)}, format='newline_delimited',
      columns={type:'VARCHAR', timestamp:'VARCHAR', requestId:'VARCHAR', message:'JSON'},
      maximum_object_size=${MAX_OBJECT_SIZE}, ignore_errors=true, filename=true)
),
numbered AS (
  SELECT row_number() OVER () AS lineNo, * FROM scal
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
FROM numbered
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
  const tools = (JSON.parse(String(r.toolLists)) as string[][]).flat()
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

/** Loads one record per API message of the given transcripts, priced. No server: DuckDB in-process.
 *  One fresh DuckDB instance per file, one thread: the physical line numbers need a window over a whole file, and the memory of
 *  a scan is not given back between queries of one instance (one instance for all files ran out of memory on a week of
 *  transcripts, 5.5 GB of JSONL). One thread keeps the file read in order, so the row_number is the physical line. */
export async function loadMessageCalls(opts: MessageOpts): Promise<MessageCall[]> {
  const calls: MessageCall[] = []
  for (const file of opts.files) {
    const { inst, con } = await openDuck()
    try {
      await con.run('SET threads = 1')
      // insertion order is kept (DuckDB default): the row_number in messageSql must follow the file order
      const rows = (await con.runAndReadAll(messageSql(file, opts))).getRowObjects()
      for (const r of rows) calls.push(toCall(r as Record<string, unknown>))
    } finally {
      con.closeSync()
      inst.closeSync()
    }
  }
  return calls
}

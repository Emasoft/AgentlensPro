// src/cli/transcriptUsage.ts — token usage per API call, loaded from the Claude transcript .jsonl files with DuckDB
// (no server) and priced with the shared rate table (TRDD-F1M77C5O).
//
// WHY the advisor rows come from message.usage.iterations: an advisor_message iteration is NOT in the top-level usage
// of its assistant record (measured 2026-12-15, reports_dev/burn-investigation/q11-iter-vs-toplevel.sql). So the
// `message` rows read the top-level usage and the `advisor` rows read the advisor_message elements of
// usage.iterations, as two separate sources; neither is summed into the other.
//
// WHY the rows are kept per distinct token tuple and not summed per day: calcTokenCostUsd can apply a per-request
// input-size step only for rate rows that define one (claude-haiku-5-5 at 100K, see pricing.ts); keeping tuples per
// call keeps that step right. Summing tokens first would price the day's total as one request and get the step wrong.
//
// Priced at TODAY's rate: calcTokenCostUsd is called without atIso (as the spec of this module says), so a past call
// is not priced at the rate in force on its own day (see scheduledChange in shared/pricing.ts).

import { discoverTranscripts, openDuck } from './searchCli'
import { sq, sqPath } from '../duckPath'
import { MAX_OBJECT_SIZE, tornLineSql, transcriptReadSpec } from '../ndjsonDuck'
import { calcTokenCostUsd, lookupRates } from '../shared/pricing'
import { projectName, SLUG_SQL } from './messageCalls'

export interface UsageOpts {
  project?: string
  sinceIso?: string
  untilIso?: string
  files?: string[]
}

export interface UsageRow {
  day: string
  model: string
  kind: 'main' | 'sub'
  source: 'message' | 'advisor'
  project: string
  calls: number
  input: number
  cacheRead: number
  cacheWrite5m: number
  cacheWrite1h: number
  output: number
  usd: number
  priced: boolean
}

/** The transcript reader: only the columns this module needs, one read over every file, the shared object cap. */
function usageReadSpec(paths: string[]): string {
  const fileList = paths.map(sqPath).join(', ')
  return `read_json([${fileList}], format='newline_delimited',
      columns={type:'VARCHAR', timestamp:'VARCHAR', isSidechain:'BOOLEAN', requestId:'VARCHAR', message:'JSON'},
      maximum_object_size=${MAX_OBJECT_SIZE}, ignore_errors=true, filename=true)`
}

/** Token columns of one usage object at `base` inside `src` (the message column, or one iteration element). Missing or NULL = 0. */
function tokenCols(src: string, base: string): string {
  const n = (key: string): string =>
    `coalesce(TRY_CAST(json_extract_string(${src}, ${sq(`${base}.${key}`)}) AS BIGINT), 0)`
  return [
    `${n('input_tokens')} AS inTok`,
    `${n('cache_read_input_tokens')} AS crTok`,
    `${n('cache_creation.ephemeral_1h_input_tokens')} AS cw1Tok`,
    `${n('cache_creation_input_tokens')} AS cwAllTok`,
    `${n('output_tokens')} AS outTok`,
  ].join(', ')
}

/** Half-open time window on the record timestamp: since inclusive, until exclusive. */
function timeFilterSql(opts: UsageOpts): string {
  const parts: string[] = []
  if (opts.sinceIso !== undefined) parts.push(`AND CAST("timestamp" AS TIMESTAMPTZ) >= CAST(${sq(opts.sinceIso)} AS TIMESTAMPTZ)`)
  if (opts.untilIso !== undefined) parts.push(`AND CAST("timestamp" AS TIMESTAMPTZ) < CAST(${sq(opts.untilIso)} AS TIMESTAMPTZ)`)
  return parts.join('\n    ')
}

/** One row per distinct (day, kind, source, model, project, five token values), with the number of calls that had those values. */
function usageSql(readSpec: string, timeFilter: string): string {
  return `WITH scanned AS (
  SELECT filename, requestId, message,
    substr("timestamp", 1, 10) AS day,
    CASE WHEN filename LIKE '%/subagents/%' OR coalesce(isSidechain, false) THEN 'sub' ELSE 'main' END AS kind,
    ${SLUG_SQL} AS slug,
    coalesce(json_extract_string(message, '$.id'), '') AS mid,
    coalesce(requestId, '') AS rid,
    coalesce(TRY_CAST(json_extract_string(message, '$.usage.output_tokens') AS BIGINT), 0) AS ordTok
  FROM ${readSpec}
  WHERE type = 'assistant'
    AND json_extract_string(message, '$.usage.output_tokens') IS NOT NULL
    AND json_extract_string(message, '$.model') LIKE 'claude-%'
    ${timeFilter}
),
calls AS (
  SELECT * FROM scanned
  QUALIFY row_number() OVER (PARTITION BY filename, mid, rid ORDER BY ordTok DESC) = 1
),
parts AS (
  SELECT day, kind, slug, 'message' AS source, json_extract_string(message, '$.model') AS model, ${tokenCols('message', '$.usage')}
  FROM calls
  UNION ALL
  SELECT day, kind, slug, 'advisor' AS source, json_extract_string(it, '$.model') AS model, ${tokenCols('it', '$')}
  FROM (
    SELECT day, kind, slug, unnest(CAST(json_extract(message, '$.usage.iterations') AS JSON[])) AS it
    FROM calls
    WHERE json_type(message, '$.usage.iterations') = 'ARRAY'
  )
  WHERE json_extract_string(it, '$.type') = 'advisor_message'
)
SELECT day, kind, slug, source, model, inTok, crTok, cw1Tok, cw5Tok, outTok, count(*) AS n
FROM (
  SELECT day, kind, slug, source, model, inTok, crTok, cw1Tok, greatest(cwAllTok - cw1Tok, 0) AS cw5Tok, outTok FROM parts
)
GROUP BY day, kind, slug, source, model, inTok, crTok, cw1Tok, cw5Tok, outTok
ORDER BY day, kind, slug, source, model`
}

/** Loads the usage of the given transcripts (or of the project's transcripts) and prices it. No server: DuckDB in-process. */
export async function loadUsageRows(opts: UsageOpts): Promise<{ rows: UsageRow[]; files: number; skippedLines: number; unpricedCalls: number }> {
  // Same default as the search CLI's --project: the working directory.
  const paths = opts.files ?? discoverTranscripts(opts.project ?? process.cwd()).map(f => f.path)
  if (paths.length === 0) return { rows: [], files: 0, skippedLines: 0, unpricedCalls: 0 }
  const { inst, con } = await openDuck()
  try {
    // Unparseable lines land as all-NULL rows, so count(*) - count(type) is the number skipped. This is a second scan
    // of the same files, not a by-product of the usage query.
    const [tornRow] = (await con.runAndReadAll(tornLineSql(transcriptReadSpec(paths), 'type'))).getRowObjects()
    const skippedLines = Number(tornRow.total) - Number(tornRow.withCol)
    const tuples = (await con.runAndReadAll(usageSql(usageReadSpec(paths), timeFilterSql(opts)))).getRowObjects()

    const byKey = new Map<string, UsageRow>()
    let unpricedCalls = 0
    for (const t of tuples) {
      const day = String(t.day)
      const kind = String(t.kind) as UsageRow['kind']
      const source = String(t.source) as UsageRow['source']
      const model = String(t.model ?? '')
      const n = Number(t.n)
      const inTok = Number(t.inTok)
      const crTok = Number(t.crTok)
      const cw1Tok = Number(t.cw1Tok)
      const cw5Tok = Number(t.cw5Tok)
      const outTok = Number(t.outTok)
      const project = projectName(String(t.slug))
      const key = JSON.stringify([day, kind, source, model, project])
      let row = byKey.get(key)
      if (!row) {
        row = { day, model, kind, source, project, calls: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, usd: 0, priced: lookupRates(model) !== null }
        byKey.set(key, row)
      }
      row.calls += n
      row.input += inTok * n
      row.cacheRead += crTok * n
      row.cacheWrite5m += cw5Tok * n
      row.cacheWrite1h += cw1Tok * n
      row.output += outTok * n
      if (row.priced) row.usd += calcTokenCostUsd(inTok, crTok, cw5Tok + cw1Tok, outTok, model, cw1Tok) * n
      else unpricedCalls += n
    }
    return { rows: [...byKey.values()], files: paths.length, skippedLines, unpricedCalls }
  } finally {
    con.closeSync()
    inst.closeSync()
  }
}

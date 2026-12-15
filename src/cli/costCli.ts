// src/cli/costCli.ts — `agentlenspro cost-by-day` and `agentlenspro advisor-cost`: the token use of the Claude transcripts,
// priced by loadUsageRows (transcriptUsage.ts) and grouped by day, model, kind, source or total (TRDD-F1M77C5O).
//
// WHY no rate in this file: every price comes from loadUsageRows, which prices each row with calcTokenCostUsd
// (shared/pricing.ts). A second rate table here would drift from the one the product bills with.
//
// WHY the token columns are message-only: an advisor_message is a separate call, not part of the top-level usage of its
// assistant record (see transcriptUsage.ts). cost-by-day adds the advisor USD into total_usd, but its token columns stay
// message-only, so each token column matches the usd beside it.

import * as fs from 'fs'
import * as path from 'path'
import { claudeProjectsDirs } from '../logReader'
import { discoverTranscripts } from './searchCli'
import { loadUsageRows } from './transcriptUsage'
import type { UsageRow } from './transcriptUsage'
import { UsageError } from './cliErrors'
import { assertKnownFlags, flagValue } from './argHelpers'

type Verb = 'cost-by-day' | 'advisor-cost'
type GroupBy = 'day' | 'model' | 'kind' | 'source' | 'total'

const GROUPS: readonly string[] = ['day', 'model', 'kind', 'source', 'total']
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
// YYYY-MM-DD, or a datetime with an optional zone (Z or +hh:mm / -hhmm). A bare date is 00:00:00Z; no zone means UTC.
const ISO_ARG = /^(\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/
const VALUED = new Set(['--since', '--until', '--project', '--group-by', '--out'])
const KNOWN = new Set([...VALUED, '--all-projects', '--json', '--help', '-h'])

export const COST_BY_DAY_USAGE = `agentlenspro cost-by-day [flags]

Token use and cost of the Claude transcripts, priced at today's rates (DuckDB in-process, no server).
One row per group: calls, tokens and usd of the MESSAGE calls, advisor_usd of the ADVISOR calls of the same
group, and total_usd = usd + advisor_usd. Token columns count message calls only; advisor tokens are in advisor-cost.

scope:
  --since T            ISO date (YYYY-MM-DD = 00:00:00Z) or datetime (no zone = UTC). Default: 7 days ago, UTC
  --until T            same forms; the window is half-open, so --until itself is NOT included. Default: none
  --project DIR        a project path or a Claude project slug. Default: the current directory
  --all-projects       every project under the Claude projects folders (not with --project)
output:
  --group-by G         day (default) | model | kind | source | total
  --json               {rows, totals, files, skippedLines, unpricedCalls}
  --out FILE           write the output to FILE instead of stdout
  --help, -h           print this text
exit:
  0 = ok (also when no transcript is found: prints "no transcripts found") · 1 = runtime error · 2 = usage error (stderr)

example:
  agentlenspro cost-by-day --since 2026-12-10 --until 2026-12-11 --all-projects --group-by day`

export const ADVISOR_COST_USAGE = `agentlenspro advisor-cost [flags]

Cost of the advisor calls alone (usage.iterations entries of type advisor_message), priced at today's rates.
One row per group: calls, input, output and usd of those calls. Message calls are not counted here.

scope:
  --since T            ISO date (YYYY-MM-DD = 00:00:00Z) or datetime (no zone = UTC). Default: 7 days ago, UTC
  --until T            same forms; the window is half-open, so --until itself is NOT included. Default: none
  --project DIR        a project path or a Claude project slug. Default: the current directory
  --all-projects       every project under the Claude projects folders (not with --project)
output:
  --group-by G         day (default) | model | kind | source | total
  --json               {rows, totals, files, skippedLines, unpricedCalls}
  --out FILE           write the output to FILE instead of stdout
  --help, -h           print this text
exit:
  0 = ok (also when no transcript is found: prints "no transcripts found") · 1 = runtime error · 2 = usage error (stderr)

example:
  agentlenspro advisor-cost --since 2026-12-10 --until 2026-12-11 --all-projects --group-by day`

interface Agg {
  group: string
  calls: number
  input: number
  cacheRead: number
  cacheWrite5m: number
  cacheWrite1h: number
  output: number
  /** usd of the verb's own source: message rows for cost-by-day, advisor rows for advisor-cost. */
  usd: number
  /** usd of the advisor rows of the same group (cost-by-day only). */
  advisorUsd: number
}

const KEY_OF: Record<GroupBy, (r: UsageRow) => string> = {
  day: r => r.day,
  model: r => r.model,
  kind: r => r.kind,
  source: r => r.source,
  total: () => 'total',
}

/** Parses an ISO date or datetime into a UTC ISO string. A bare date is midnight UTC; a datetime without a zone is UTC. */
export function isoArg(v: string, flag: string): string {
  const m = ISO_ARG.exec(v)
  if (m === null) throw new UsageError(`${flag} expects an ISO date or datetime (YYYY-MM-DD), got "${v}"`)
  // Date.UTC rolls an out-of-range day or month over into the next one, so the parts it produced must match the typed ones.
  const [y, mo, d] = m[1].split('-').map(Number)
  const cal = new Date(Date.UTC(y, mo - 1, d))
  if (cal.getUTCFullYear() !== y || cal.getUTCMonth() !== mo - 1 || cal.getUTCDate() !== d) {
    throw new UsageError(`${flag} is not a valid calendar date, got "${v}"`)
  }
  const text = m[2] === undefined ? `${m[1]}T00:00:00Z` : m[3] === undefined ? `${v}Z` : v
  const ms = Date.parse(text)
  if (!Number.isFinite(ms)) throw new UsageError(`${flag} is not a valid date, got "${v}"`)
  return new Date(ms).toISOString()
}

/** A path (resolved against the cwd) or a Claude project slug, the same reading the search CLI gives --project. */
function projectArg(v: string | undefined): string {
  if (v === undefined) return process.cwd()
  return v.includes('/') || v.includes('\\') || v === '.' || v === '..' ? path.resolve(v) : v
}

/** Directory entries, or none when the folder does not exist; any other read error is the caller's. */
function dirents(dir: string): fs.Dirent[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }) } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
}

/** Every transcript of every project: `<root>/<slug>/*.jsonl` and `<root>/<slug>/<sid>/subagents/agent-*.jsonl`, the
 *  layout discoverTranscripts reads for one project. A file last modified before sinceMs cannot hold an entry at or
 *  after it, so it is skipped (the search CLI's --since rule). */
export function allTranscriptFiles(sinceMs: number): string[] {
  const found: string[] = []
  const keep = (file: string): void => {
    let st: fs.Stats
    try { st = fs.statSync(file) } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return // raced a deletion
      throw e
    }
    if (st.mtimeMs >= sinceMs) found.push(file)
  }
  for (const root of claudeProjectsDirs()) {
    for (const slug of dirents(root)) {
      if (!slug.isDirectory()) continue
      const folder = path.join(root, slug.name)
      for (const e of dirents(folder)) {
        if (e.isFile() && e.name.endsWith('.jsonl')) keep(path.join(folder, e.name))
        else if (e.isDirectory()) {
          const subDir = path.join(folder, e.name, 'subagents')
          for (const s of dirents(subDir)) {
            if (s.isFile() && s.name.startsWith('agent-') && s.name.endsWith('.jsonl')) keep(path.join(subDir, s.name))
          }
        }
      }
    }
  }
  return [...new Set(found)]
}

function projectFiles(project: string | undefined, sinceMs: number): string[] {
  return discoverTranscripts(projectArg(project), { sinceMs }).map(f => f.path)
}

function byText(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0
}

function aggregate(rows: UsageRow[], verb: Verb, group: GroupBy): Agg[] {
  const primary = verb === 'cost-by-day' ? 'message' : 'advisor'
  const byKey = new Map<string, Agg>()
  for (const r of rows) {
    const key = KEY_OF[group](r)
    let a = byKey.get(key)
    if (a === undefined) {
      a = { group: key, calls: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, usd: 0, advisorUsd: 0 }
      byKey.set(key, a)
    }
    if (r.source === primary) {
      a.calls += r.calls
      a.input += r.input
      a.cacheRead += r.cacheRead
      a.cacheWrite5m += r.cacheWrite5m
      a.cacheWrite1h += r.cacheWrite1h
      a.output += r.output
      a.usd += r.usd
    } else {
      a.advisorUsd += r.usd
    }
  }
  return [...byKey.values()]
}

/** day: ascending by group. Every other grouping: descending by money (total_usd for cost-by-day, usd for advisor-cost). */
function sortGroups(aggs: Agg[], verb: Verb, group: GroupBy): void {
  if (group === 'day') {
    aggs.sort((a, b) => byText(a.group, b.group))
    return
  }
  const money = (a: Agg): number => (verb === 'cost-by-day' ? a.usd + a.advisorUsd : a.usd)
  aggs.sort((a, b) => money(b) - money(a) || byText(a.group, b.group))
}

function sumAll(aggs: Agg[]): Agg {
  const t: Agg = { group: 'TOTAL', calls: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, usd: 0, advisorUsd: 0 }
  for (const a of aggs) {
    t.calls += a.calls
    t.input += a.input
    t.cacheRead += a.cacheRead
    t.cacheWrite5m += a.cacheWrite5m
    t.cacheWrite1h += a.cacheWrite1h
    t.output += a.output
    t.usd += a.usd
    t.advisorUsd += a.advisorUsd
  }
  return t
}

const int = (n: number): string => String(Math.round(n))
const usd = (n: number): string => n.toFixed(2)

function renderText(verb: Verb, aggs: Agg[], totals: Agg, files: number, skipped: number, unpriced: number): string {
  const head = verb === 'cost-by-day'
    ? ['group', 'calls', 'input', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h', 'output', 'usd', 'advisor_usd', 'total_usd']
    : ['group', 'calls', 'input', 'output', 'usd']
  const line = (a: Agg, label: string): string[] => verb === 'cost-by-day'
    ? [label, int(a.calls), int(a.input), int(a.cacheRead), int(a.cacheWrite5m), int(a.cacheWrite1h), int(a.output),
      usd(a.usd), usd(a.advisorUsd), usd(a.usd + a.advisorUsd)]
    : [label, int(a.calls), int(a.input), int(a.output), usd(a.usd)]
  const body = [head, ...aggs.map(a => line(a, a.group)), line(totals, 'TOTAL')]
  const widths = head.map((_, c) => Math.max(...body.map(r => r[c].length)))
  const table = body.map(r => r.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('  '))
  return `${table.join('\n')}\nfiles ${files}, skippedLines ${skipped}, unpricedCalls ${unpriced}\n`
}

function renderJson(verb: Verb, aggs: Agg[], totals: Agg, files: number, skipped: number, unpriced: number): string {
  const micro = (n: number): number => Number(n.toFixed(6))
  const row = (a: Agg): Record<string, string | number> => verb === 'cost-by-day'
    ? { group: a.group, calls: a.calls, input: a.input, cacheRead: a.cacheRead, cacheWrite5m: a.cacheWrite5m,
      cacheWrite1h: a.cacheWrite1h, output: a.output, usd: micro(a.usd), advisor_usd: micro(a.advisorUsd), total_usd: micro(a.usd + a.advisorUsd) }
    : { group: a.group, calls: a.calls, input: a.input, output: a.output, usd: micro(a.usd) }
  const doc = { rows: aggs.map(row), totals: row(totals), files, skippedLines: skipped, unpricedCalls: unpriced }
  return `${JSON.stringify(doc, null, 2)}\n`
}

function emit(text: string, out: string | undefined): void {
  if (out === undefined) process.stdout.write(text)
  else fs.writeFileSync(path.resolve(out), text)
}

async function runUsageVerb(argv: string[], verb: Verb): Promise<number> {
  try {
    assertKnownFlags(argv, KNOWN, VALUED, `agentlenspro ${verb} --help`)
    if (argv.includes('--help') || argv.includes('-h')) {
      console.log(`${verb === 'cost-by-day' ? COST_BY_DAY_USAGE : ADVISOR_COST_USAGE}`)
      return 0
    }
    for (let i = 0; i < argv.length; i++) {
      if (VALUED.has(argv[i])) { i++; continue }
      if (!argv[i].startsWith('-')) throw new UsageError(`unexpected argument "${argv[i]}" — see: agentlenspro ${verb} --help`)
    }
    const allProjects = argv.includes('--all-projects')
    const projectRaw = flagValue(argv, '--project', 'a project path or slug')
    if (allProjects && projectRaw !== undefined) throw new UsageError('--all-projects and --project are mutually exclusive')
    const groupRaw = flagValue(argv, '--group-by', `one of ${GROUPS.join(', ')}`) ?? 'day'
    if (!GROUPS.includes(groupRaw)) throw new UsageError(`--group-by expects one of ${GROUPS.join(', ')}, got "${groupRaw}"`)
    const group = groupRaw as GroupBy
    const sinceRaw = flagValue(argv, '--since', 'an ISO date or datetime')
    const untilRaw = flagValue(argv, '--until', 'an ISO date or datetime')
    const sinceIso = sinceRaw !== undefined ? isoArg(sinceRaw, '--since') : new Date(Date.now() - SEVEN_DAYS_MS).toISOString()
    const untilIso = untilRaw !== undefined ? isoArg(untilRaw, '--until') : undefined
    if (untilIso !== undefined && Date.parse(sinceIso) >= Date.parse(untilIso)) {
      throw new UsageError(`--since (${sinceIso}) must be before --until (${untilIso})`)
    }
    const out = flagValue(argv, '--out', 'a file path')
    const json = argv.includes('--json')

    const sinceMs = Date.parse(sinceIso)
    const files = allProjects ? allTranscriptFiles(sinceMs) : projectFiles(projectRaw, sinceMs)
    if (files.length === 0) {
      emit('no transcripts found\n', out)
      return 0
    }
    const { rows, skippedLines } = await loadUsageRows({ files, sinceIso, untilIso })
    const scoped = verb === 'advisor-cost' ? rows.filter(r => r.source === 'advisor') : rows
    const aggs = aggregate(scoped, verb, group)
    sortGroups(aggs, verb, group)
    const totals = sumAll(aggs)
    const unpricedCalls = scoped.reduce((s, r) => (r.priced ? s : s + r.calls), 0)
    const text = json
      ? renderJson(verb, aggs, totals, files.length, skippedLines, unpricedCalls)
      : renderText(verb, aggs, totals, files.length, skippedLines, unpricedCalls)
    emit(text, out)
    return 0
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`${e.message}\n`)
      return 2
    }
    process.stderr.write(`${verb}: ${e instanceof Error ? e.message : String(e)}\n`)
    return 1
  }
}

export async function runCostByDayCli(argv: string[]): Promise<number> {
  return runUsageVerb(argv, 'cost-by-day')
}

export async function runAdvisorCostCli(argv: string[]): Promise<number> {
  return runUsageVerb(argv, 'advisor-cost')
}

// src/cli/costByProjectCli.ts — `agentlenspro cost-by-project` (TRDD-F1M77C5O, spec B and C): the cost of the Claude
// transcripts per project over a window, as a text or JSON table, and optionally one self-contained HTML file with a pie.
//
// WHY message usd come from messageCalls.ts and advisor usd from transcriptUsage.ts: a message is one merged record;
// an advisor call is an iteration inside its message and is priced by loadUsageRows (source advisor).
//
// WHY --account works on time spans: the account-state timeline records the state from a moment on, so a span runs from
// one record to the next. A message belongs to the account of the latest record at or before its ts. The advisor rows
// carry no per-message time (they are per day and model), so the advisor usd of the account comes from one
// loadUsageRows call per span of that account, each span being a time window of its own.
//
// WHY the timeline is read once: resolveStateAt re-reads the whole file on every call, and this asks once per message.

import * as fs from 'fs'
import * as path from 'path'
import { allTranscriptFiles, isoArg } from './costCli'
import { loadMessageCallsWithStats } from './messageCalls'
import type { MessageCall } from './messageCalls'
import { loadUsageRows } from './transcriptUsage'
import type { UsageRow } from './transcriptUsage'
import { UsageError } from './cliErrors'
import { assertKnownFlags, flagValue } from './argHelpers'
import { accountStateTimelinePath, readTimeline } from '../accountStateTimeline'
import type { AccountStateRecord } from '../accountStateTimeline'

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const TOP_SLICES = 12
const PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#17becf', '#1f77b4', '#d62728']
const OTHER_COLOR = '#8c8c8c'
const VALUED = new Set(['--since', '--until', '--account', '--group-by', '--html', '--out'])
const KNOWN = new Set([...VALUED, '--all-projects', '--json', '--help', '-h'])

export const COST_BY_PROJECT_USAGE = `agentlenspro cost-by-project [flags]

Cost of the Claude transcripts per project over a window, priced at today's rates (DuckDB in-process, no server).
One row per project: calls and usd of its MESSAGE calls (one per API message: streamed rows merged, each token column
the maximum over the rows), advisor_usd of its ADVISOR calls, total_usd = usd + advisor_usd, and percent = the share
of the grand total. Sorted by total_usd, largest first; TOTAL is the last row.

scope:
  --since T            ISO date (YYYY-MM-DD = 00:00:00Z) or datetime (no zone = UTC). Default: 7 days ago, UTC
  --until T            same forms; the window is half-open, so --until itself is NOT included. Default: none
  --all-projects       every project under the Claude projects folders (the default; accepted so the scope is explicit)
  --account NAME       keep only the messages made while NAME was the account in the account-state timeline
                       (read only, ~/.agentlens/account-state.ndjson). NAME equals the account label, the full email,
                       the part of the email before @, or the account uuid (case-insensitive). When none does, NAME may
                       be the start of exactly one account's name before @. Exit 2 when the timeline is missing, when NAME
                       matches no account, or when it matches two or more. The table then gets an account column.
output:
  --group-by project   the only grouping (default)
  --json               {rows, totals, files, skippedLines, unpricedCalls}; usd and percent with 6 decimals
  --html FILE          also write one self-contained HTML file: the table and an SVG pie of the top 12 projects + Other
  --out FILE           write the text or JSON output to FILE instead of stdout
  --help, -h           print this text
skippedLines (text footer and JSON): the torn lines plus the lines longer than the read cap (MAX_LINE_BYTES, 64 MB);
  both are counted, neither is dropped silently.
exit:
  0 = ok (also when no transcript is found: prints "no transcripts found") · 1 = runtime error · 2 = usage error (stderr)

example:
  agentlenspro cost-by-project --since 2026-12-09 --until 2026-12-16 --html reports_dev/week-by-project.html`

interface ProjectRow {
  project: string
  calls: number
  usd: number
  advisorUsd: number
  totalUsd: number
  percent: number
}

/** A time span [fromMs, toMs) of one account in the timeline. toMs is Infinity when the span is open. */
interface Span {
  fromMs: number
  toMs: number
}

const iso = (ms: number): string => new Date(ms).toISOString()

/** The identity of an account in the timeline: its uuid, else its email. */
function accountKey(r: AccountStateRecord): string {
  return r.accountId ?? r.email ?? ''
}

/** The identifiers NAME may equal, in lower case: the account label (when the timeline has one), the full email, the part of the email
 *  before @, and the uuid. */
function identifiersOf(r: AccountStateRecord): string[] {
  const label = (r as AccountStateRecord & { label?: string }).label
  const email = (r.email ?? '').toLowerCase()
  return [typeof label === 'string' ? label.toLowerCase() : '', email, email.split('@')[0], (r.accountId ?? '').toLowerCase()].filter(s => s !== '')
}

/** The one account key NAME selects. NAME equals one identifier of exactly one account (identifiersOf), case-insensitively.
 *  When no account has such an identifier, NAME selects the one account whose email local part starts with NAME. No match,
 *  or two matches, is a usage error. The messages list uuids, never an address. */
function resolveAccount(timeline: AccountStateRecord[], name: string): string {
  const n = name.toLowerCase()
  const exact = new Set(timeline.filter(r => identifiersOf(r).includes(n)).map(accountKey))
  if (exact.size === 1) return [...exact][0]
  if (exact.size > 1) throw new UsageError(`--account "${name}" matches ${exact.size} accounts; give the account uuid`)
  const prefixed = new Set(timeline.filter(r => n !== '' && (r.email ?? '').toLowerCase().split('@')[0].startsWith(n)).map(accountKey))
  if (prefixed.size === 1) return [...prefixed][0]
  if (prefixed.size > 1) throw new UsageError(`--account "${name}" is the start of ${prefixed.size} account names (uuids: ${[...prefixed].join(', ')}); give more of the name or a uuid`)
  throw new UsageError(`--account "${name}" matches no account in the account-state timeline`)
}

/** Index of the last record with ts <= ms in the time-sorted timeline, or -1 when none precedes ms. */
function activeIndex(sorted: AccountStateRecord[], ms: number): number {
  let lo = 0
  let hi = sorted.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid].ts <= ms) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans
}

/** The spans, inside [fromMs, toMs), during which account `key` was the active one: a record opens a span, the next record closes it. */
function spansOf(sorted: AccountStateRecord[], key: string, fromMs: number, toMs: number): Span[] {
  const spans: Span[] = []
  sorted.forEach((r, i) => {
    if (accountKey(r) !== key) return
    const start = Math.max(r.ts, fromMs)
    const end = Math.min(i + 1 < sorted.length ? sorted[i + 1].ts : Infinity, toMs)
    if (start >= end) return
    const last = spans[spans.length - 1]
    if (last !== undefined && last.toMs === start) last.toMs = end
    else spans.push({ fromMs: start, toMs: end })
  })
  return spans
}

/** Percent per row with one decimal. Largest-remainder rounding, so the shown values sum to exactly 100.0 when there is cost. */
function displayPercents(rows: ProjectRow[], grand: number): string[] {
  if (grand <= 0) return rows.map(() => '0.0')
  const tenths = rows.map(r => (r.totalUsd / grand) * 1000)
  const floors = tenths.map(t => Math.floor(t))
  let left = 1000 - floors.reduce((s, v) => s + v, 0)
  const order = tenths.map((t, i): [number, number] => [t - floors[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (left <= 0) break
    floors[i] += 1
    left -= 1
  }
  return floors.map(v => (v / 10).toFixed(1))
}

function renderText(rows: ProjectRow[], totals: ProjectRow, account: string | undefined, files: number, skipped: number, unpriced: number): string {
  const head = ['project', ...(account !== undefined ? ['account'] : []), 'calls', 'usd', 'advisor_usd', 'total_usd', 'percent']
  const pct = displayPercents(rows, totals.totalUsd)
  const line = (r: ProjectRow, label: string, pctText: string): string[] => [
    label,
    ...(account !== undefined ? [account] : []),
    String(r.calls), r.usd.toFixed(2), r.advisorUsd.toFixed(2), r.totalUsd.toFixed(2), pctText,
  ]
  const body = [head, ...rows.map((r, i) => line(r, r.project, pct[i])), line(totals, 'TOTAL', totals.totalUsd > 0 ? '100.0' : '0.0')]
  const widths = head.map((_, c) => Math.max(...body.map(r => r[c].length)))
  const table = body.map(r => r.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('  '))
  return `${table.join('\n')}\nfiles ${files}, skippedLines ${skipped}, unpricedCalls ${unpriced}\n`
}

function renderJson(rows: ProjectRow[], totals: ProjectRow, account: string | undefined, files: number, skipped: number, unpriced: number): string {
  const micro = (n: number): number => Number(n.toFixed(6))
  const row = (r: ProjectRow): Record<string, string | number> => ({
    project: r.project,
    ...(account !== undefined ? { account } : {}),
    calls: r.calls,
    usd: micro(r.usd),
    advisor_usd: micro(r.advisorUsd),
    total_usd: micro(r.totalUsd),
    percent: micro(r.percent),
  })
  const doc = { rows: rows.map(row), totals: row(totals), files, skippedLines: skipped, unpricedCalls: unpriced }
  return `${JSON.stringify(doc, null, 2)}\n`
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ESC[c])
}

/** Colour of the row or slice at index i: the palette for the top slices, grey for Other. */
function colorOf(i: number): string {
  return i < TOP_SLICES ? PALETTE[i] : OTHER_COLOR
}

/** One SVG pie. Angles run clockwise from 12 o'clock. A slice that is the whole pie is a circle (an arc cannot span 360 degrees). */
function pieSvg(slices: Array<{ label: string; usd: number }>, total: number): string {
  const size = 320
  const c = size / 2
  const r = 150
  if (total <= 0) {
    return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="no cost"><text x="${c}" y="${c}" text-anchor="middle">no cost in this window</text></svg>`
  }
  let angle = -Math.PI / 2
  const parts: string[] = []
  slices.forEach((s, i) => {
    if (s.usd <= 0) return
    const frac = s.usd / total
    const title = `<title>${esc(s.label)}: ${(frac * 100).toFixed(1)}%</title>`
    if (frac >= 0.99999) {
      parts.push(`<circle cx="${c}" cy="${c}" r="${r}" fill="${colorOf(i)}">${title}</circle>`)
      return
    }
    const next = angle + frac * 2 * Math.PI
    const x0 = c + r * Math.cos(angle)
    const y0 = c + r * Math.sin(angle)
    const x1 = c + r * Math.cos(next)
    const y1 = c + r * Math.sin(next)
    const large = frac > 0.5 ? 1 : 0
    parts.push(`<path d="M${c} ${c} L${x0.toFixed(3)} ${y0.toFixed(3)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(3)} ${y1.toFixed(3)} Z" fill="${colorOf(i)}">${title}</path>`)
    angle = next
  })
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="cost share by project">${parts.join('')}</svg>`
}

/** One self-contained HTML file: no script, no inner scroller (only the page's own horizontal scroll), light and dark by the OS setting. */
function writeHtml(file: string, rows: ProjectRow[], totals: ProjectRow, meta: { window: string; account?: string; files: number }): void {
  const top = rows.slice(0, TOP_SLICES)
  const restUsd = rows.slice(TOP_SLICES).reduce((s, r) => s + r.totalUsd, 0)
  const slices = top.map(r => ({ label: r.project, usd: r.totalUsd }))
  if (restUsd > 0) slices.push({ label: 'Other', usd: restUsd })
  const pct = displayPercents(rows, totals.totalUsd)
  const cell = (v: string): string => `<td>${v}</td>`
  const trs = rows.map((r, i) => `<tr><td><span class="sw" style="background:${colorOf(i)}"></span>${esc(r.project)}</td>${cell(String(r.calls))}${cell(r.usd.toFixed(2))}${cell(r.advisorUsd.toFixed(2))}${cell(r.totalUsd.toFixed(2))}${cell(`${pct[i]}%`)}</tr>`)
  const totalRow = `<tr><td>TOTAL</td>${cell(String(totals.calls))}${cell(totals.usd.toFixed(2))}${cell(totals.advisorUsd.toFixed(2))}${cell(totals.totalUsd.toFixed(2))}${cell(totals.totalUsd > 0 ? '100.0%' : '0.0%')}</tr>`
  const accountNote = meta.account !== undefined ? ` · account ${esc(meta.account)}` : ''
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cost by project</title>
<style>
html, body { overflow-x: auto; }
body { font-family: system-ui, sans-serif; margin: 1.5rem; background: #ffffff; color: #1d1d1f; }
table { border-collapse: collapse; margin-top: 1rem; }
th, td { border: 1px solid #c8c8c8; padding: 0.3rem 0.6rem; white-space: nowrap; text-align: right; }
th:first-child, td:first-child { text-align: left; }
.sw { display: inline-block; width: 0.8em; height: 0.8em; margin-right: 0.4em; border-radius: 2px; }
@media (prefers-color-scheme: dark) {
  body { background: #1c1c1e; color: #f2f2f7; }
  th, td { border-color: #5a5a5e; }
}
</style>
</head>
<body>
<h1>Cost by project</h1>
<p>${esc(meta.window)}${accountNote} · ${meta.files} transcript files · priced at today's rates</p>
${pieSvg(slices, totals.totalUsd)}
<table>
<thead><tr><th>project</th><th>calls</th><th>usd</th><th>advisor_usd</th><th>total_usd</th><th>percent</th></tr></thead>
<tbody>
${trs.join('\n')}
${totalRow}
</tbody>
</table>
</body>
</html>
`
  fs.writeFileSync(path.resolve(file), html)
}

function emit(text: string, out: string | undefined): void {
  if (out === undefined) process.stdout.write(text)
  else fs.writeFileSync(path.resolve(out), text)
}

export async function runCostByProjectCli(argv: string[]): Promise<number> {
  try {
    assertKnownFlags(argv, KNOWN, VALUED, 'agentlenspro cost-by-project --help')
    if (argv.includes('--help') || argv.includes('-h')) {
      console.log(COST_BY_PROJECT_USAGE)
      return 0
    }
    for (let i = 0; i < argv.length; i++) {
      if (VALUED.has(argv[i])) { i++; continue }
      if (!argv[i].startsWith('-')) throw new UsageError(`unexpected argument "${argv[i]}" — see: agentlenspro cost-by-project --help`)
    }
    const groupRaw = flagValue(argv, '--group-by', 'project') ?? 'project'
    if (groupRaw !== 'project') throw new UsageError(`--group-by expects project, got "${groupRaw}"`)
    const sinceRaw = flagValue(argv, '--since', 'an ISO date or datetime')
    const untilRaw = flagValue(argv, '--until', 'an ISO date or datetime')
    const sinceIso = sinceRaw !== undefined ? isoArg(sinceRaw, '--since') : iso(Date.now() - SEVEN_DAYS_MS)
    const untilIso = untilRaw !== undefined ? isoArg(untilRaw, '--until') : undefined
    if (untilIso !== undefined && Date.parse(sinceIso) >= Date.parse(untilIso)) {
      throw new UsageError(`--since (${sinceIso}) must be before --until (${untilIso})`)
    }
    const accountName = flagValue(argv, '--account', 'an account email, the part before @, or account uuid')
    const htmlFile = flagValue(argv, '--html', 'a file path')
    const out = flagValue(argv, '--out', 'a file path')
    const json = argv.includes('--json')

    const sinceMs = Date.parse(sinceIso)
    const untilMs = untilIso !== undefined ? Date.parse(untilIso) : Infinity
    let timeline: AccountStateRecord[] = []
    let accountKeyWanted: string | undefined
    if (accountName !== undefined) {
      const timelineFile = accountStateTimelinePath()
      if (!fs.existsSync(timelineFile)) {
        throw new UsageError(`--account needs the account-state timeline, which is missing at ${timelineFile}`)
      }
      timeline = readTimeline(timelineFile).sort((a, b) => a.ts - b.ts)
      accountKeyWanted = resolveAccount(timeline, accountName)
    }

    const files = allTranscriptFiles(sinceMs)
    if (files.length === 0) {
      emit('no transcripts found\n', out)
      return 0
    }
    const load = await loadMessageCallsWithStats({ files, sinceIso, untilIso })
    const calls = load.calls
    let kept: MessageCall[] = calls
    let windows: Span[] = [{ fromMs: sinceMs, toMs: untilMs }]
    if (accountKeyWanted !== undefined) {
      const key = accountKeyWanted
      kept = calls.filter(c => {
        const idx = activeIndex(timeline, c.tsMs)
        return idx >= 0 && accountKey(timeline[idx]) === key
      })
      windows = spansOf(timeline, key, sinceMs, untilMs)
    }
    // No span of the account in the window: one empty window still gives skippedLines (it counts whole files), with no advisor rows.
    const usageWindows = windows.length > 0 ? windows : [{ fromMs: sinceMs, toMs: sinceMs }]
    const advisorRows: UsageRow[] = []
    // torn lines plus lines over the read cap: both come from the same scan as the numbering (counted, not dropped)
    const skippedLines = load.tornLines + load.oversizeLines
    let unpricedCalls = 0
    for (const w of usageWindows) {
      const usage = await loadUsageRows({
        files,
        sinceIso: iso(w.fromMs),
        untilIso: Number.isFinite(w.toMs) ? iso(w.toMs) : undefined,
      })
      // the advisor usd of each window is summed below; skippedLines is set above, from the message pass
      unpricedCalls += usage.unpricedCalls
      advisorRows.push(...usage.rows.filter(r => r.source === 'advisor'))
    }

    const byProject = new Map<string, ProjectRow>()
    const slot = (project: string): ProjectRow => {
      let r = byProject.get(project)
      if (r === undefined) {
        r = { project, calls: 0, usd: 0, advisorUsd: 0, totalUsd: 0, percent: 0 }
        byProject.set(project, r)
      }
      return r
    }
    for (const c of kept) {
      const r = slot(c.project)
      r.calls += 1
      r.usd += c.usd
    }
    for (const a of advisorRows) slot(a.project).advisorUsd += a.usd
    const rows = [...byProject.values()]
    for (const r of rows) r.totalUsd = r.usd + r.advisorUsd
    rows.sort((a, b) => b.totalUsd - a.totalUsd || (a.project < b.project ? -1 : a.project > b.project ? 1 : 0))
    const grand = rows.reduce((s, r) => s + r.totalUsd, 0)
    for (const r of rows) r.percent = grand > 0 ? (r.totalUsd / grand) * 100 : 0
    const totals: ProjectRow = {
      project: 'TOTAL',
      calls: rows.reduce((s, r) => s + r.calls, 0),
      usd: rows.reduce((s, r) => s + r.usd, 0),
      advisorUsd: rows.reduce((s, r) => s + r.advisorUsd, 0),
      totalUsd: grand,
      percent: grand > 0 ? 100 : 0,
    }

    const text = json
      ? renderJson(rows, totals, accountName, files.length, skippedLines, unpricedCalls)
      : renderText(rows, totals, accountName, files.length, skippedLines, unpricedCalls)
    emit(text, out)
    if (htmlFile !== undefined) {
      writeHtml(htmlFile, rows, totals, {
        window: `${iso(sinceMs)} to ${untilIso ?? 'now'}`,
        account: accountName,
        files: files.length,
      })
    }
    return 0
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`${e.message}\n`)
      return 2
    }
    process.stderr.write(`cost-by-project: ${e instanceof Error ? e.message : String(e)}\n`)
    return 1
  }
}

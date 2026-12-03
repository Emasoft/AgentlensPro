#!/usr/bin/env node
// Parquet type-drift guard: fails when ONE column carries MORE THAN ONE physical type across files.
//
// WHY THIS EXISTS: per-column compression is chosen from the column type. A column that silently
// drifts from INT32 to BYTE_ARRAY stops compressing the way it was planned to, and nothing errors:
// the files stay readable, the queries still answer, and the only symptom is disk that grows faster
// than the data does. That surfaces months later as unexplained disk growth, long after the writer
// that caused it is a commit nobody remembers.
//
// WHICH RULE ACTUALLY FIRES: rule 3 of schema evolution -- an unknown API field lands in an existing
// typed column. A new upstream field that reuses a name already written as a different type is the
// one that produces this drift in practice; a wholly new column or a dropped one does not. That is
// why the check is per COLUMN NAME, not per file schema hash: a hash flags every legitimate additive
// change and buries the real one.
//
// THE PROBE IS CAPPED ON PURPOSE. The live store holds tens of thousands of parquet files per
// directory; reading metadata for all of them on every compile is not worth it. A deterministic
// sample (sorted names, first N) still catches a drift that affects any meaningful share of files.
//
// Exit codes: 0 clean, 1 drift found, 2 usage or environment error. "No parquet found" is 2, never
// 0: an empty scan proves nothing, and a check that passes on empty input is a check that lies.
"use strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DuckDBInstance } from "@duckdb/node-api"

const USAGE = "usage: node scripts/check-parquet-type-drift.mjs [--dir <parquet dir>] [--limit N] [--json]"
const DEFAULT_LIMIT = 200

const die = (msg) => {
  console.error("check-parquet-type-drift: " + msg)
  console.error(USAGE)
  process.exit(2)
}

const parseArgs = (argv) => {
  const opts = { dir: null, limit: DEFAULT_LIMIT, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === "--json") opts.json = true
    else if (a === "--dir") {
      opts.dir = argv[++i]
      if (!opts.dir) die("--dir needs a value")
    } else if (a === "--limit") {
      const raw = argv[++i]
      if (raw === undefined || !/^[0-9]+$/.test(raw) || Number(raw) < 1) die("--limit needs a positive integer, got " + String(raw))
      opts.limit = Number(raw)
    } else if (a === "--help" || a === "-h") {
      console.log(USAGE)
      process.exit(0)
    } else die("unknown argument " + String(a))
  }
  return opts
}

// The store root: <dataDir>/store, where dataDir is $AGENTLENS_DATA_DIR, else $DATA_DIR, else
// ~/.agentlens -- the same precedence src/dataDir.ts documents. Kept as a few lines here rather
// than imported: this is a plain-node script with no build step.
const storeRoot = () => {
  const env = process.env
  const configured = (env.AGENTLENS_DATA_DIR || "").trim() || (env.DATA_DIR || "").trim()
  const dataDir = configured || path.join((env.HOME || "").trim() || os.homedir(), ".agentlens")
  return path.join(dataDir, "store")
}

// Deterministic and capped: sorted per directory level, first `limit` files. A filesystem-order
// sample would make two runs disagree about a store that did not change.
const collectParquet = (dir, limit) => {
  const out = []
  const walk = (d) => {
    if (out.length >= limit) return
    let entries
    try { entries = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
    entries.sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))
    for (const e of entries) {
      if (out.length >= limit) return
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile() && e.name.endsWith(".parquet")) out.push(p)
    }
  }
  walk(dir)
  return out
}

// One unit per directory that holds parquet files. With --dir the given directory is the only unit
// (the offline mode the test uses); otherwise every subdirectory of the store root is a unit, so a
// drift in parts or blobs is reported as loudly as one in bodies.
const unitsOf = (opts) => {
  if (opts.dir) {
    const dir = path.resolve(opts.dir)
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) die("not a directory: " + dir)
    return [{ label: dir, files: collectParquet(dir, opts.limit) }]
  }
  const root = storeRoot()
  if (!fs.existsSync(root)) die("store root does not exist: " + root + " (set AGENTLENS_DATA_DIR or pass --dir)")
  const units = []
  const entries = fs.readdirSync(root, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))
  const rootFiles = entries.filter((e) => e.isFile() && e.name.endsWith(".parquet")).map((e) => path.join(root, e.name)).slice(0, opts.limit)
  if (rootFiles.length) units.push({ label: root, files: rootFiles })
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const sub = path.join(root, e.name)
    const files = collectParquet(sub, opts.limit)
    if (files.length) units.push({ label: sub, files })
  }
  return units
}

const QUOTE = String.fromCharCode(39)
const sqlText = (v) => QUOTE + String(v).split(QUOTE).join(QUOTE + QUOTE) + QUOTE

// The proven drift query, per unit: the physical type of every column across the file set, grouped
// by name and type. "type" is null for the parquet-level pseudo rows (duckdb_schema), so they go.
const driftOf = async (con, files) => {
  const list = files.map(sqlText).join(", ")
  const sql = "select \"name\", \"type\", count(*) as n from parquet_schema([" + list + "]) where \"type\" is not null group by 1, 2"
  const rows = (await con.runAndReadAll(sql)).getRowObjects()
  const byName = new Map()
  for (const r of rows) {
    const name = String(r.name)
    const type = String(r.type)
    if (!byName.has(name)) byName.set(name, new Set())
    byName.get(name).add(type)
  }
  const drift = []
  for (const [column, types] of byName) if (types.size > 1) drift.push({ column, types: [...types].sort() })
  return { columns: byName.size, drift }
}

const opts = parseArgs(process.argv.slice(2))
const units = unitsOf(opts)
const total = units.reduce((n, u) => n + u.files.length, 0)
if (total === 0) die("no .parquet files found under " + (opts.dir ? path.resolve(opts.dir) : storeRoot()) + " -- an empty scan proves nothing")

const con = await (await DuckDBInstance.create(":memory:")).connect()
const report = []
let driftCount = 0
for (const unit of units) {
  let res
  try {
    res = await driftOf(con, unit.files)
  } catch (err) {
    con.closeSync()
    die("could not read parquet metadata under " + unit.label + ": " + (err && err.message ? err.message : String(err)))
  }
  report.push({ dir: unit.label, files: unit.files.length, columns: res.columns, drift: res.drift })
  driftCount += res.drift.length
}
con.closeSync()

if (opts.json) {
  const flat = report.flatMap((d) => d.drift.map((x) => ({ dir: d.dir, column: x.column, types: x.types })))
  console.log(JSON.stringify({ limit: opts.limit, scanned: total, dirs: report, drift: flat }, null, 2))
} else {
  for (const d of report) {
    if (!d.drift.length) {
      console.log("dir=" + d.dir + " files=" + d.files + " columns=" + d.columns + " clean")
      continue
    }
    for (const x of d.drift) console.log("dir=" + d.dir + " column=" + x.column + " types=" + x.types.join(","))
  }
  if (driftCount) console.error("FAIL -- " + driftCount + " drifted column(s) across " + total + " parquet file(s): one column carries more than one physical type")
  else console.log("OK -- no parquet column carries more than one physical type (" + total + " files scanned in " + report.length + " directory/ies)")
}
process.exit(driftCount ? 1 : 0)

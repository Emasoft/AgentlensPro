import * as assert from "assert"
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { spawnSync } from "child_process"

// TRDD-HCK5162J: scripts/check-parquet-type-drift.mjs must fail when ONE column carries more than
// one physical type across parquet files, and pass when every file agrees. Per-column compression
// is chosen from the column type, so a silent drift stops compressing and shows up months later as
// unexplained disk growth -- this is the executable half of that rule.
//
// Real parquet through real DuckDB, no server, no store: the script's offline --dir mode is the
// same code path the live probe uses, so the test pins the actual query, not a copy of it.
// Temp files go under os.tmpdir() (redirected into the 4 GB cap dir by src/test/setup.js), never a literal /tmp.

const SCRIPT = path.resolve(__dirname, "..", "..", "..", "scripts", "check-parquet-type-drift.mjs")

async function writeParquet(file: string, selectSql: string): Promise<void> {
  const { DuckDBInstance } = await import("@duckdb/node-api")
  const inst = await DuckDBInstance.create(":memory:")
  const con = await inst.connect()
  try {
    // COPY TO takes its path literally, so plain quote-doubling is right for the target.
    const target = String.fromCharCode(39) + file.split(String.fromCharCode(39)).join(String.fromCharCode(39, 39)) + String.fromCharCode(39)
    await con.run(`COPY (${selectSql}) TO ${target} (FORMAT parquet)`)
  } finally {
    con.closeSync()
    inst.closeSync()
  }
}

const runScript = (dir: string) => spawnSync(process.execPath, [SCRIPT, "--dir", dir], { encoding: "utf8", timeout: 60000 })

suite("parquet type drift guard (TRDD-HCK5162J)", () => {
  let tmp = ""
  suiteSetup(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "parquet-drift-"))
  })
  suiteTeardown(() => {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
  })

  test("fails when one column carries two different physical types", async () => {
    const dir = path.join(tmp, "drifted")
    fs.mkdirSync(dir, { recursive: true })
    await writeParquet(path.join(dir, "a.parquet"), "SELECT 1::INTEGER AS id, " + String.fromCharCode(39) + "a" + String.fromCharCode(39) + " AS s")
    await writeParquet(path.join(dir, "b.parquet"), "SELECT " + String.fromCharCode(39) + "x" + String.fromCharCode(39) + "::VARCHAR AS id, " + String.fromCharCode(39) + "b" + String.fromCharCode(39) + " AS s")
    const run = runScript(dir)
    assert.strictEqual(run.status, 1, "exit " + run.status + ", stderr: " + run.stderr)
    assert.match(run.stdout, /column=id types=/)
  })

  test("passes when every file agrees on the type of each column", async () => {
    const dir = path.join(tmp, "clean")
    fs.mkdirSync(dir, { recursive: true })
    await writeParquet(path.join(dir, "x.parquet"), "SELECT 1::INTEGER AS id, " + String.fromCharCode(39) + "a" + String.fromCharCode(39) + " AS s")
    await writeParquet(path.join(dir, "y.parquet"), "SELECT 2::INTEGER AS id, " + String.fromCharCode(39) + "b" + String.fromCharCode(39) + " AS s")
    const run = runScript(dir)
    assert.strictEqual(run.status, 0, "exit " + run.status + ", stdout: " + run.stdout + ", stderr: " + run.stderr)
  })

  test("an empty directory is an environment error, never a pass", () => {
    const dir = path.join(tmp, "empty")
    fs.mkdirSync(dir, { recursive: true })
    const run = runScript(dir)
    assert.strictEqual(run.status, 2, "exit " + run.status + ", stdout: " + run.stdout)
  })
})

// Official pricing snapshots are owned by alcore; the CLI only writes explicit provider aliases.
import { execFile } from "child_process"
import { dataDirFrom } from "../dataDir"
import { loadPricingFeedRates, loadPricingOverrides, pricingOverridesPath, reloadPricingOverrides, syncAliasesFromProviderPage, syncPricingOverridesFromFeed, type PricingFeed } from "../pricingOverrides"
import { safeConfigEdit } from "../safeConfigEdit"
import { normalizeModelId, RATES } from "../shared/pricing"
import { strArg } from "./argHelpers"
import { EXIT, UsageError } from "./cliErrors"
import { alcoreBin } from "./serverControl"

export const PRICING_SYNC_USAGE = `agentlenspro pricing-sync [--url URL] [--provider-page URL ...] [--dry-run] [--json]

By default, refresh the official models.json and providers.json snapshots in the data directory
through alcore. Does not require a running server or change pricing-overrides.json.

flags:
  --url URL             preview a custom model feed; never publish it or import its prices
  --provider-page URL   import explicit aliases from a provider page (repeatable); only targets
                        already priced by manual rates, bundled rates or official models.json
                        qualify. This is a separate manual override transaction.
  --dry-run             validate and preview; write nothing. Alias eligibility uses only the
                        saved official snapshot, not prices from the proposed refresh.
  --json                print one JSON summary

exit:
  0 = success - 1 = refresh, download or I/O failure - 64 = usage error`

const TIMEOUT_MS = 30_000
const NATIVE_OUTPUT_LIMIT = 256 * 1024

type FeedOutcome = { ok: boolean; error?: string }
type NativeResult = { ok: boolean; models: FeedOutcome; providers: FeedOutcome }
type RefreshOutcome = { code: number; result?: NativeResult; error?: string }

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined
}

function feedOutcome(value: unknown): FeedOutcome | undefined {
  const row = object(value)
  if (!row || typeof row.ok !== "boolean") return undefined
  if (row.error === undefined) return { ok: row.ok }
  if (typeof row.error === "string") return { ok: row.ok, error: row.error }
  return undefined
}

async function refreshOfficial(dir: string, dryRun: boolean): Promise<RefreshOutcome> {
  let bin: string | null
  try {
    bin = alcoreBin()
  } catch (e) {
    return { code: EXIT.ABORT, error: `could not resolve alcore: ${(e as Error).message}` }
  }
  if (!bin) return { code: EXIT.ABORT, error: "alcore binary not found; install a current AgentlensPro package" }

  const args = ["pricing-sync", "--data-dir", dir]
  if (dryRun) args.push("--dry-run")
  // No TS fallback: only alcore shares the collector lock when publishing official snapshots.
  return new Promise((resolve) => {
    execFile(bin, args, { shell: false, timeout: TIMEOUT_MS, killSignal: "SIGKILL", maxBuffer: NATIVE_OUTPUT_LIMIT }, (err, stdout, stderr) => {
      let reply: Record<string, unknown> | undefined
      try { reply = object(JSON.parse(stdout)) } catch { /* legacy or failed native process */ }
      if (err?.code === EXIT.USAGE) {
        if (reply?.ok === false && typeof reply.error === "string") {
          resolve({ code: EXIT.USAGE, error: `alcore rejected pricing-sync arguments: ${reply.error}` })
        } else {
          resolve({ code: EXIT.ABORT, error: "installed alcore rejected the pricing-sync command; update the binary (including any AGENTLENS_ALCORE override)" })
        }
        return
      }
      const models = feedOutcome(reply?.models)
      const providers = feedOutcome(reply?.providers)
      if (models && providers && reply?.ok === (models.ok && providers.ok)
        && (reply.ok ? !err : err?.code === EXIT.ABORT)) {
        resolve({ code: reply.ok ? EXIT.OK : EXIT.ABORT, result: { ok: reply.ok, models, providers } })
        return
      }
      const error = err?.code === "ENOENT" ? `alcore binary not found: ${bin}`
        : err?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "alcore pricing-sync exceeded its output limit"
        : err?.killed ? `alcore pricing-sync exceeded the ${TIMEOUT_MS / 1000}s time limit or was killed`
        : err ? `alcore pricing-sync failed: ${stderr.trim() || err.message}`
        : "alcore pricing-sync returned an invalid refresh summary"
      resolve({ code: EXIT.ABORT, error })
    })
  })
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`GET ${url} answered ${res.status} ${res.statusText}`)
  return await res.text()
}

function parseModels(text: string): PricingFeed {
  const parsed = object(JSON.parse(text))
  if (!Array.isArray(parsed?.models)) throw new Error("expected a JSON object with a models array")
  return parsed as PricingFeed
}

function isPrice(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
}

async function syncProviderPages(dir: string, pages: string[], dryRun: boolean) {
  const env = { ...process.env, AGENTLENS_DATA_DIR: dir }
  const file = pricingOverridesPath(env)
  const pageErrors: string[] = []
  const texts: string[] = []
  for (const page of pages) {
    try { texts.push(await fetchText(page)) }
    catch (e) { pageErrors.push(`${page}: ${(e as Error).message}`) }
  }
  // Use only exact eligible ids from the same official snapshot as the runtime loader.
  const official = loadPricingFeedRates(env, (detail) => pageErrors.push(`could not read official pricing snapshot: ${detail}`))

  // Read manual data after network I/O; never use custom preview rows as alias targets.
  reloadPricingOverrides()
  const existing = loadPricingOverrides(env)
  const manualIds = Object.entries(existing?.rates ?? {})
    .filter(([, row]) => isPrice(row?.inputPerMTok) && isPrice(row?.outputPerMTok))
    .map(([id]) => normalizeModelId(id))
  const localIds = new Set([...Object.keys(RATES).map(normalizeModelId), ...manualIds])
  const knownIds = new Set([...localIds, ...(official?.rates.keys() ?? [])])
  const before = existing?.aliases ?? {}
  let aliases = before
  for (const text of texts) aliases = syncAliasesFromProviderPage(text, { aliases }, knownIds, localIds, official?.ambiguous)
  // Eligibility is read before locking, but the absence check must run against the locked tree.
  const existingKeys = new Set(Object.keys(before).map(normalizeModelId))
  const ops = Object.entries(aliases)
    .filter(([alias]) => !existingKeys.has(normalizeModelId(alias)))
    .map(([alias, target]) => ({
      op: "set_if_absent" as const, path: ["aliases", alias], value: target, key_normalization: "pricing_alias" as const,
    }))
  let added = 0
  if (!dryRun && ops.length > 0) {
    try {
      const { inserted } = await safeConfigEdit(file, "json", ops, { createIfMissing: true })
      if (inserted === undefined || !Number.isSafeInteger(inserted) || inserted < 0 || inserted > ops.length) {
        throw new Error("conditional write returned no valid inserted count")
      }
      added = inserted
    } catch (e) {
      pageErrors.push(`could not save manual aliases: ${(e as Error).message}`)
    }
  }
  return { file, added, ...(dryRun ? { proposed: ops.length, officialEligibility: "saved-snapshot-only" } : {}), errors: pageErrors }
}

export async function runPricingSyncCli(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(PRICING_SYNC_USAGE)
    return EXIT.OK
  }
  const dryRun = argv.includes("--dry-run")
  const asJson = argv.includes("--json")
  const pages: string[] = []
  let url: string | undefined
  try {
    for (let i = 0; i < argv.length; i++) {
      switch (argv[i]) {
        case "--dry-run": case "--json": break
        case "--url":
          if (url !== undefined) throw new UsageError("--url may only be supplied once")
          url = strArg(argv[++i], "--url", "a URL")
          break
        case "--provider-page": pages.push(strArg(argv[++i], "--provider-page", "a URL")); break
        default: throw new UsageError(`unexpected argument "${argv[i]}" — see: agentlenspro pricing-sync --help`)
      }
    }
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    if (asJson) console.log(JSON.stringify({ ok: false, error: e.message }))
    else console.error(e.message)
    return EXIT.USAGE
  }

  const dir = dataDirFrom(process.env)
  let code: number = EXIT.OK
  let result: NativeResult | undefined
  let error: string | undefined
  let custom: { url: string; models: number; lastUpdated?: string } | undefined
  if (url === undefined) {
    ({ code, result, error } = await refreshOfficial(dir, dryRun))
  } else {
    try {
      const preview = syncPricingOverridesFromFeed(parseModels(await fetchText(url)), null)
      custom = { url, models: Object.keys(preview.rates ?? {}).length, lastUpdated: preview.lastUpdated }
    } catch (e) {
      code = EXIT.ABORT
      error = `could not preview custom feed ${url}: ${(e as Error).message}`
    }
  }
  const manual = pages.length > 0 && code !== EXIT.USAGE ? await syncProviderPages(dir, pages, dryRun) : undefined
  if (manual?.errors.length && code === EXIT.OK) code = EXIT.ABORT

  if (asJson) {
    console.log(JSON.stringify({ dataDir: dir, dryRun, models: result?.models, providers: result?.providers,
      custom, manual, error, ok: code === EXIT.OK }))
  } else {
    console.log(`pricing-sync${dryRun ? " (dry run, nothing written)" : ""}: ${dir}`)
    if (result) {
      for (const name of ["models", "providers"] as const) {
        const outcome = result[name]
        if (outcome.ok) console.log(`  ${name}.json: ${dryRun ? "validated" : "refreshed"}`)
        else console.error(`  ${name}.json: ${outcome.error ?? "refresh failed"}`)
      }
    }
    if (custom) console.log(`  custom preview: ${custom.url} — ${custom.models} priced model(s); no feed data written`)
    if (error) console.error(`  ${error}`)
    if (manual) {
      console.log(`  manual aliases: ${dryRun ? `${manual.proposed} proposed (saved official snapshot only)` : `${manual.added} added`} → ${manual.file}`)
      for (const detail of manual.errors) console.error(`  ${detail}`)
    }
  }
  return code
}

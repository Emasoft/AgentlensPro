// src/cli/diagnosticsCli.ts — every AgentlensPro diagnostic tool as a CLI subcommand, over
// the running server's Streamable-HTTP JSON-RPC endpoint (TRDD-7284WCW7; ported from
// scripts/agentlens-cli.js). Subcommands, flags, and help are generated from the SERVER's
// own live schemas (tools/list), so the CLI can never go stale and needs no local registry.
//
// WHY THIS EXISTS (token economy): registering the MCP server in an agent harness injects
// every tool schema into EVERY turn's context (~8k tokens/turn for ~30 tools), and any
// change to that toolset breaks the prompt-cache prefix. Calling the same tools through
// this CLI in a shell command costs zero resident schema tokens, and N calls batch into
// ONE turn. Full payloads belong on disk (--out), not in context.
//
// Exits non-zero on transport/tool error (fail-fast; no silent fallback).

import * as fs from 'fs'
import * as path from 'path'
import {
  apiRequest, callTool, dashboardUrl, dataDir, digest, fetchTools, firstSentence, fmtGb,
  fmtMb, init, mcpEndpoint, parseWhen, resolveTool, sleep, ToolInfo, ToolSchema,
} from './cliCore'
import { EXIT, UsageError } from './cliErrors'
import { strArg, assertKnownFlags } from './argHelpers'
import { flushNoticesToStderr, takeNotices } from './launchNotices'
import { installAgents, installHooks, installOtel, installSkills, installStatusline } from './hookInstall'
import { ensureServer, openDashboard, showStatus, stopServer } from './serverControl'

export const USAGE = `agentlenspro — AI-agent observability: server, dashboard, diagnostics, hooks, setup

usage:
  agentlenspro                                start the server in the foreground (serves the dashboard)
  agentlenspro --force-install-telemetry <verb>
                                              (global, per invocation) overwrite an EXISTING telemetry
                                              setup (company gateway, managed settings) with agentlenspro's.
                                              Without it agentlenspro refuses to run beside one: it exits
                                              78, arms the kill-switch if none stands (collection off), parks its
                                              skills, and leaves that setup untouched.
                                              Every launch also restores missing/stale skills, agents,
                                              hooks and telemetry env by itself (AGENTLENS_NO_AUTOSETUP=1 off).
                                              The kill-switch (agentlenspro disable) stops only collection; it refuses no command.
  agentlenspro setup [--dry-run] [--yes] [--json]  detect → converge → verify: install or repair everything
                                              (server, DB, hooks, skill, telemetry env), then self-test.
                                              Starts with a read-only environment probe (platform,
                                              Node floor, native deps, port squatters, disk) that
                                              fails fast on real incompatibilities. Platforms:
                                              macOS + Linux; Windows via WSL2 ONLY (native win32 refused)
  agentlenspro server start|stop|restart|status [--supervise]
                                              manage the background server; --supervise runs the
                                              crash-restart supervisor in the foreground
  agentlenspro daemon start|stop|restart|status [--supervise]
                                              the always-on ingestion daemon (same process as the
                                              server); status also shows the hook-spool depth. hooks
                                              auto-revive it, so no log is lost while it is down
  agentlenspro daemon install|uninstall       install/remove a launchd agent (macOS) that keeps the
                                              daemon up 24/7 across logout+reboot (opt-in)
  agentlenspro dashboard                      ensure the server is up, then open the dashboard
  agentlenspro telemetry install|uninstall|status
                                              manage the Claude Code full-telemetry env (verified transaction)
  agentlenspro hook                           lifecycle hook handler (stdin → server; registered by setup)
  agentlenspro gate                           agent-launch burn gate (stdin → server; registered by setup)
  agentlenspro heartbeat-cost [--oneline]     exact token + $ cost of the last settled heartbeat fire
  agentlenspro cache-expired [-q] [--project DIR] [--session ID] [--threshold-minutes N]
                                              has THIS project's main conversation outlived its
                                              prompt-cache TTL? Prints one word, 'true' or 'false'
                                              (-q prints nothing: exit 0 = EXPIRED, 1 = fresh).
                                              Cannot-answer is exit 2 with stdout EMPTY — it never
                                              prints 'false' for a question it could not resolve
  agentlenspro cache-state [--project DIR] [--session ID] [--json]
                                              is THIS project's main conversation's prompt cache
                                              warm or cold RIGHT NOW? Prints one word, 'warm' or
                                              'cold', and exits 0 = warm, 1 = cold, 2 = cannot
                                              answer (stdout EMPTY — never 'cold' for a question
                                              it could not resolve). Same harness-reported row as
                                              cache-expired, off disk, no server
  agentlenspro last-compact [--seconds] [--project DIR] [--trigger manual|auto] [--json]
  agentlenspro hook-context-cost [--hours N] [--json]   what hooks inject per event/name (CC ≥2.1.280)
                                              how long ago did THIS project compact? Prints the age
                                              of the newest compaction — manual /compact OR auto —
                                              from the PreCompact hook, off disk (server may be
                                              down). No compaction on record = exit 2, stdout EMPTY
                                              (never "0s ago", which is the opposite claim)
  agentlenspro verify-commit <ref> [--tests GREP] [--project DIR] [--keep]
                                              does this commit stand alone? Isolated worktree, real install,
                                              build + tsc + tests, each stage classified HARNESS vs COMMIT
  agentlenspro pricing-sync [--url URL] [--dry-run] [--json]
                                              refresh <dataDir>/pricing-overrides.json from the llmpricing.dev
                                              feed: a local entry wins, the feed only adds missing models
                                              (official, else reference). Disk+network, no server
  agentlenspro disk now|history|changes|top-change|trees|sql [--volume V] [--since 6h] [--json]
                                              the disk-space history the monitor records every 5 minutes: used/free/avail
                                              per volume, with and without the trash, and the exact sample time and size
                                              of every change; 'disk sql "<SELECT>"' queries the tables directly.
                                              Read-only, off disk, works with the server down and while DISABLED.
                                              'agentlenspro disk' with no argument lists the views, flags and tables
  agentlenspro disk-sample [--volumes-only [--resident] | --walks-only] [--quiet]
                                              one run into disk.duckdb: volume rows and/or due folder walks (no flag = both;
                                              --resident, with --volumes-only, never exits: one volume row per wall-clock 5-minute boundary;
                                              the two jobs below each run one half; runs even while DISABLED)
  agentlenspro disk-watch add <path> [--kind folder|trash] | remove <path> | list
                                              the folders whose size (apparent/allocated, with/without symlinks) is measured
  agentlenspro disk-monitor install|uninstall|status
                                              two launchd jobs (macOS): a resident disk-sample --volumes-only --resident (kept alive) and --walks-only
                                              every 300 s, even with no Claude session. Opt-in: setup prints the command, never installs it
  agentlenspro search <pattern> [--project DIR] [--session ID] [--kind K] [--since T] [--regex|--mask|--word|--fuzzy] [--count] [--limit N] [--json]
                                              search every transcript of this project (main and sub-agent,
                                              every session) with DuckDB, off disk, with the server down.
                                              --project DIR searches another project; --session narrows to
                                              one session; --show SESSION:LINE prints one entry. Matches on
                                              stdout, coverage on stderr. All flags: agentlenspro search --help
  agentlenspro cost-by-day [--since T] [--until T] [--project DIR|--all-projects] [--group-by G] [--json] [--out FILE]
                                              token use and cost of the Claude transcripts at today's rates, grouped by
                                              day (default), model, kind, source or total; default window: the last 7 days.
                                              Off disk, works with the server down. All flags: agentlenspro cost-by-day --help
  agentlenspro advisor-cost [--since T] [--until T] [--project DIR|--all-projects] [--group-by G] [--json] [--out FILE]
                                              cost of the advisor calls alone (usage.iterations advisor_message entries), same
                                              scope and flags as cost-by-day. Off disk, works with the server down.
                                              All flags: agentlenspro advisor-cost --help
  agentlenspro cost-by-project [--since T] [--until T] [--project DIR|--all-projects] [--account NAME] [--group-by project] [--html FILE] [--json] [--out FILE]
                                              per-project token use and cost at today's rates, one row per project with its share of the total, optional HTML pie
                                              (--html). Off disk, works with the server down. All flags: agentlenspro cost-by-project --help
  agentlenspro budget --minutes N [--watch [SEC]] [--with-risks] [--window 5h|7d|binding]
                                              will the rate-limit window OUTLAST a timed run? Preflight
                                              once, or --watch the whole batch: the minutes still to go
                                              derive from t0, so the check sharpens by itself. Exit code
                                              IS the interface — 0 go / 1 ABORT / 2 cannot project — so a
                                              harness wires it straight to its kill path. --with-risks
                                              folds the burn guard into the same stream (one Monitor)
  agentlenspro watch --metric <name> [--mode total|rate|since] [--threshold N] [--log F]
                                              watch ANY usage metric (session tokens/cost/turns,
                                              account 5h-7d percent + $, machine-wide burn) and
                                              report every PEAK above the threshold WITHOUT ever
                                              stopping — each excursion's max and duration. Log
                                              writes are coalesced (--flush-ms, default 1s) to
                                              spare the SSD; run "agentlenspro watch" with no args
                                              for the metric list
  agentlenspro disable [reason]               GLOBAL SWITCH — store NOTHING (telemetry, raw API bodies,
                                              hook events) in EVERY running Claude session, from its next
                                              hook fire; the server runs in no-collection mode, so the
                                              burn-gate and the image cache-guard keep working. Works
                                              WITHOUT restarting any session. To keep the server down too:
                                              agentlenspro server stop --stay-down
  agentlenspro enable                         undo disable — hooks resume on their next fire; also
                                              restarts a server for this data dir that still reports
                                              no-collection mode (re-run it to retry that restart)
  agentlenspro config [list]                  show data-retention knobs: effective value + source
  agentlenspro config get <key>               one retention knob's effective value + where it came from
  agentlenspro config set <key> <value>       persist a retention knob to ~/.agentlens/config.json
                                              (survives uninstall/upgrade; restart to apply; env still wins)
  agentlenspro env [facet] [--json] [--out F]  detect the runtime environment: terminal kind, OS,
                                              Claude/ai-maestro/CI/container context, filesystem/worktree,
                                              user, network/VPN/proxy, cloud (AWS/Azure/GCP), tooling,
                                              MCP servers. No facet = whole report; --out writes full
                                              JSON to a file (digest to stdout). env list shows facets

context (purely local — reads the captured request bodies, never the server):
  agentlenspro ctxmap <request.json>          what is actually INSIDE a captured request: every system
                                              block, tool schema, message and named context section,
                                              measured with count_tokens. --diff A B, --find, --list
  agentlenspro ctxvis --measured <a>=<nonce>  what an agent's SECOND turn changed, and whether that
                                              broke the prompt-cache prefix (what it costs to KEEP
                                              running, not just to start). Driven by the skill
                                              /agentlenspro-visualize-context
  agentlenspro statusline-history [view]      the per-turn series Claude Code renders but never keeps.
                                              views: sessions | subagents | windows | peaks | raw.
                                              'subagents' is the ONLY source of a live agent's
                                              tokenCount vs contextWindowSize (+ effort, model, and
                                              the cwd that marks a worktree agent); 'windows' is the
                                              only un-quantized 5h/7d reading. Reads disk, so it
                                              answers with the server down. Needs --install-statusline

diagnostics (schemas come live from the server):
  agentlenspro list [--desc]                  all tools (names; --desc adds one-line descriptions)
  agentlenspro help <tool>                    a tool's description + flags (from the live schema)
  agentlenspro <tool> [--param value ...]     call a tool (kebab-case or camelCase flags; JSON string for object/array params)
  agentlenspro call <tool> [json-args]        call with a raw JSON args object
  agentlenspro batch <json-array>             N calls in one invocation: [{"tool":"...","args":{...}}]

operations:
  --version, -v         print the package version (no side effects)
  --status              server health: pid, uptime, memory, span store, EXACT bytes written,
                        bodies archive — or "not running"
  --start-server        start the standalone server if not already running
                        (alone, or before any tool call: agentlenspro --start-server get_burn_status)
  --stop-server         graceful SIGTERM to the running server (flushes all stores first)
  --dashboard           ensure the server is up, then open the dashboard
  --purge-db            clear the span store + session cards (server re-ingests from logs)
  --export-bodies DIR   extract OTEL bodies into DIR as plain files, from BOTH the content-
                        addressed store and the legacy .wad archive (optionally --since <ISO|hours>
                        / --until <ISO>)
  --purge-bodies        delete archived body volumes PROVEN durable in the store; a volume that
                        fails verification is kept and named (the live 72h window is untouched)
  --risk                one-shot realtime culprit check (~50ms, REST fast path): prints ONLY the
                        active burn risks — each names the culprit session/workspace/model and
                        the magnitude — or "no active burn risks"
  --hooks [k=v ...]     show or flip the hook switches IN REALTIME for every running session
                        (server-side decision point — no restarts): gate=off|warn|enforce|on,
                        cacheguard=on|off (image-read resident-cost warnings; independent of gate=),
                        capture=on|off (lifecycle event storage), advisor=on|off (in-band
                        PostToolUse warnings). No args = show current config + file path
  --guard [seconds]     realtime burn guard: polls the risk report (default 15s, REST fast path)
                        and prints one [burn-guard] line per risk transition — silent while
                        quiet, culprits named in each line. Arm it in a background monitor
                        BEFORE agent fan-outs.
  --install-skill       (re)install the agentlenspro-diagnostics skill into ~/.claude/skills/
                        from the packaged copy — idempotent (installed / updated / already current)
  --install-hooks       register 'agentlenspro hook' on the LIFECYCLE hook events AND the
                        burn-gate 'agentlenspro gate' (PreToolUse/PostToolUse matched to
                        ^(Task|Agent|Workflow|SendMessage|Read)$) — denies the four measured
                        disaster launches with the reason fed back to the agent; fail-open
                        when the server is down; AGENTLENS_GATE=off disables,
                        AGENTLENS_GATE_MODE=warn downgrades denies to warnings. Read is
                        matched only for the image cache-guard, which WARNS (never denies)
                        when reading an image would add a resident block to an already-fat
                        session; a non-image Read is answered locally with no network call.
                        AGENTLENS_CACHE_GUARD=off silences just that guard. Verified
                        transaction; migrates every previous-generation registration
                        (spy-agentlens*.sh paths, agentlenspro-hook/-gate PATH bins) and
                        removes dead claude-spyglass entries + env.SPYGLASS_DIR. Other tools'
                        hooks on the same events are never touched. Idempotent. Each
                        command is registered as '<command> --stamp <version>'; setup and
                        the launch repair keep a newer stamp in place, this verb overwrites it.
  --uninstall-hooks     remove exactly those agentlens hook entries — every generation
                        (nothing else)
  --install-otel        add the Claude Code telemetry env vars to ~/.claude/settings.json via a
                        verified transaction (atomic write, backup, post-verify, refuses an
                        unparseable file, pre-existing content untouched)
  --uninstall-otel      remove exactly those env vars, restoring any pre-existing values
                        (same transaction guarantees)
  --install-statusline  capture the status-line JSON Claude Code pipes to statusLine AND
                        subagentStatusLine. statusLine is NOT a hook event -- it is a single
                        command string and settings scopes OVERRIDE rather than merge, so
                        capture WRAPS the command already there (verified transaction, backup)
                        and passes its stdout + exit code through byte-for-byte. The payload is
                        stored VERBATIM as ev=StatusLineSample / SubagentStatusLineSample: the
                        rate_limits 5h/7d windows -- full float precision, attributed by
                        construction to the account that session bills to), the context window
                        split by cache_creation/cache_read, the harness's own tier-aware
                        cost.total_cost_usd, prompt_id (= the OTEL prompt.id attribute), and —
                        from subagentStatusLine — per-subagent tokenCount, contextWindowSize,
                        effort, model and cwd, which nothing else publishes. Takes effect on
                        the next refresh; no session restart.
  --uninstall-statusline
                        restore the original status-line command exactly (a capture-only
                        surface, which wrapped nothing, is removed rather than left as a stub)

examples:  (discover the rest with 'list --desc' then 'help <tool>')
  agentlenspro investigate_burn --windowHours 5      "my 5h window drained — what burned it, WHO?" START HERE
  agentlenspro burn_seismic --windowHours 8          PROVEN statistical (seismology-style) burn analysis: FDR events, thrash vs marathon
  agentlenspro --risk                                fastest realtime culprit check (~50ms); only ACTIVE risks
  agentlenspro --guard 15                            arm in a bg monitor BEFORE a fan-out; 1 line/risk transition
  agentlenspro get_burn_status                       is anything burning RIGHT NOW across all live sessions?
  agentlenspro get_account_status                    which account/plan/cache-TTL + how much 5h/7d window is left
  agentlenspro get_account_status --all              where EVERY account stands, not just the live one — no server needed: works with the server DOWN and while DISABLED (rows = what the server last captured, except accounts with a CLAUDE_CODE_LONG_OAUTH_KEY_* key, which one billed probe refreshes)
  agentlenspro get_agent_tokens --agentId abc123     EXACT tokens + $ for ONE sub-agent
  agentlenspro get_cost_rollup --groupBy project --windowHours 5    cost per project over the last 5h
  agentlenspro predict_session_cost --task "xhigh review of auth"   estimate the $ BEFORE you launch
  agentlenspro check_cache_expiry                    has the newest main session's prompt cache gone cold?
  agentlenspro get_conversation --sessionId <id> --turn 7          read one turn of a session verbatim
  agentlenspro batch '[{"tool":"get_burn_status"},{"tool":"get_account_status"}]'   N answers, ONE re-read
  agentlenspro get_cache_break_causes --out breaks.json            full JSON to disk, one-line digest to stdout
  agentlenspro reload-cost                           recent cache-breaking commands (/reload-plugins, /reload-skills, /plugin, /login, /mcp, /model) + the cache-write tokens + $ each cost
  agentlenspro reload-cost --kinds '["ACCOUNT_SWITCHED"]'   just one kind (see byKind in the output for the full per-command totals)
  agentlenspro skill-cost --topN 10             which SKILL / PLUGIN is spending your money (tokens + $ per skill, most expensive first)
  agentlenspro get_lifecycle_events --kinds '["CLEAR"]'            when did /clear (and other session boundaries) fire
  agentlenspro env --json --out env.json             full environment report to a file (attach to a bug report)
  agentlenspro setup --dry-run                       read-only preview of what install/repair would change
  agentlenspro server status       agentlenspro daemon status      agentlenspro dashboard

globals: --full (unshaped payload)   --json (always JSON, never a rendered table)   --out PATH (full JSON to disk, digest to stdout)
exit:    0 = stdout is a result · 2 = the tool refused (JSON reason on STDERR, stdout empty) · 64 = bad command line
server:  $AGENTLENS_MCP_URL (default http://localhost:4316/mcp); logs -> ~/.agentlens/server.log
memory:  alcore exits when mimalloc commit is above AGENTLENS_RSS_HARD_CAP_MB MB (default 2048), or when footprint is above AGENTLENS_FOOTPRINT_BACKSTOP_MB MB (default 3x the cap, or half of host RAM when that is smaller but still above the cap; macOS only); culprit log -> <data dir>/rss-hard-cap.log`

// Short CLI aliases → the full tool name (TRDD-EYA3X5MQ). `reload-cost` is the user-requested
// shortcut for "how much did each /reload-plugins cost me?"; it now answers the same question for
// every prefix-breaking command (/reload-skills, a mutating /plugin, /login, /mcp, /model), so the
// tool behind it is named for the whole family. The alias keeps the name the user asked for, and
// the full tool stays callable too.
const CMD_ALIASES: Record<string, string> = {
  'reload-cost': 'get_cache_risk_costs',
  'cache-risk-cost': 'get_cache_risk_costs',
  'skill-cost': 'get_skill_attribution',
  'plugin-versions': 'get_loaded_plugin_versions',
  'stale-plugins': 'get_loaded_plugin_versions',
}

// ── Realtime risk / guard / hook-switch ops ─────────────────────────────────────────────────

// Realtime risk fetch — the REST fast path (TRDD-9CNHP8CN): one plain GET, no MCP session
// handshake (~10ms vs ~700ms), FULL unshaped risk list. Falls back to the MCP tool once for
// servers predating /api/burn-risk, then stays on whichever path worked.
let riskViaRest = true
export interface BurnRiskReport {
  risks?: Array<{ code: string; detail: string; active: boolean }>
  advice?: string
  sources?: { hookEvents?: unknown; bodies?: unknown; burnStatus?: unknown }
  bodiesScan?: { seeded: boolean; inProgress: boolean; lastMergeAgeMs: number | null }
}
// Exported so `budget --with-risks` can fold guard transitions into its own stream (one Monitor
// instead of two) without duplicating the REST-then-MCP fallback logic.
export async function fetchBurnRisk(): Promise<BurnRiskReport> {
  if (riskViaRest) {
    try {
      return await apiRequest('GET', '/api/burn-risk') as BurnRiskReport
    } catch (e) {
      if (!String((e as Error).message).includes('404')) throw e
      riskViaRest = false // older server build — use the MCP tool from now on
    }
  }
  const r = await callTool('check_burn_risk', {}, true)
  if (typeof r !== 'string') return r as BurnRiskReport
  // WHY a parse with context: a non-JSON reply is named as a server fault, not left as a bare SyntaxError.
  try { return JSON.parse(r) as BurnRiskReport } catch (e) { throw new Error(`the server's burn-risk reply is not JSON: ${(e as Error).message}`, { cause: e }) }
}

// One-shot realtime culprit check: prints ONLY the active risks (each detail names the
// culprit session/workspace/model + magnitude) — the fastest "who is burning right now".
async function runRisk(): Promise<void> {
  const t0 = Date.now()
  let rep: BurnRiskReport
  try {
    rep = await fetchBurnRisk()
  } catch (e) {
    // "Start the server" is only useful advice when there ISN'T one. A busy/overloaded server
    // fails here too (seen live at rss 5.4GB under backpressure), and telling the operator to
    // start an already-running server sends them down the wrong path during the exact incident
    // this command exists to diagnose. So the hint is chosen from the failure shape.
    const msg = (e as Error).message
    const refused = /ECONNREFUSED|ENOENT|not running|connect/i.test(msg)
    const hint = refused
      ? 'start it: agentlenspro server start'
      : 'the server answered but not usefully — check `agentlenspro server status` and ~/.agentlens/server.log; if it is wedged, `agentlenspro server restart`'
    throw new Error(`${msg} — ${hint}`)
  }
  const active = (rep.risks || []).filter(r => r.active)
  const bs = rep.bodiesScan
  if (bs && (!bs.seeded || bs.inProgress)) {
    console.log(`bodies feed: ${!bs.seeded ? "not scanned yet" : `last merge ${bs.lastMergeAgeMs === null ? "?" : Math.round(bs.lastMergeAgeMs / 1000)}s ago`}${bs.inProgress ? " (scan in progress)" : ""}`)
  }
  if (active.length === 0) {
    const s = rep.sources || {}
    console.log(`no active burn risks (${Date.now() - t0}ms; feeds: hooks=${!!s.hookEvents} bodies=${!!s.bodies} monitor=${!!s.burnStatus})`)
    return
  }
  for (const r of active) console.log(`[risk] ${r.code}: ${r.detail}`)
  if (rep.advice) console.log(`[advice] ${rep.advice}`)
}

// Realtime hook switches: no args = show; k=v args = set. Applies INSTANTLY to every running
// session machine-wide (the server is the decision point; registrations never change).
async function runHooksConfig(kvs: string[]): Promise<void> {
  interface HookConfig {
    gateEnabled: boolean; gateMode: string; captureEnabled: boolean; advisorEnabled: boolean
    cacheGuardEnabled: boolean
  }
  if (kvs.length === 0) {
    const r = await apiRequest('GET', '/api/hook-config') as unknown as { config: HookConfig; file: string }
    const c = r.config
    // Column-aligned on the longest switch name so the values read as a column, not a ragged edge.
    console.log(`gate:       ${c.gateEnabled ? c.gateMode : 'off'}   (gate=off|warn|enforce)`)
    console.log(`capture:    ${c.captureEnabled ? 'on' : 'off'}       (capture=on|off — lifecycle event storage)`)
    console.log(`advisor:    ${c.advisorEnabled ? 'on' : 'off'}       (advisor=on|off — PostToolUse in-band warnings)`)
    console.log(`cacheguard: ${c.cacheGuardEnabled ? 'on' : 'off'}       (cacheguard=on|off — warn on image reads into a fat session)`)
    console.log(`config file: ${r.file} (changes apply in realtime to ALL sessions)`)
    return
  }
  const patch: Record<string, unknown> = {}
  for (const kv of kvs) {
    const [k, v] = kv.split('=')
    if (k === 'gate') {
      if (v === 'off') patch.gateEnabled = false
      else if (v === 'warn' || v === 'enforce') { patch.gateEnabled = true; patch.gateMode = v }
      else if (v === 'on') patch.gateEnabled = true
      else throw new Error(`gate expects off|warn|enforce|on, got "${v}"`)
    } else if (k === 'capture') {
      if (v !== 'on' && v !== 'off') throw new Error(`capture expects on|off, got "${v}"`)
      patch.captureEnabled = v === 'on'
    } else if (k === 'advisor') {
      if (v !== 'on' && v !== 'off') throw new Error(`advisor expects on|off, got "${v}"`)
      patch.advisorEnabled = v === 'on'
    } else if (k === 'cacheguard') {
      if (v !== 'on' && v !== 'off') throw new Error(`cacheguard expects on|off, got "${v}"`)
      patch.cacheGuardEnabled = v === 'on'
    } else throw new Error(`unknown hook switch "${k}" (gate|capture|advisor|cacheguard)`)
  }
  const r = await apiRequest('POST', '/api/hook-config', patch) as unknown as { config: HookConfig }
  const c = r.config
  console.log(`applied realtime (all sessions): gate=${c.gateEnabled ? c.gateMode : 'off'} capture=${c.captureEnabled ? 'on' : 'off'} advisor=${c.advisorEnabled ? 'on' : 'off'} cacheguard=${c.cacheGuardEnabled ? 'on' : 'off'}`)
}

/** What the guard remembers between polls. The two control flags are their OWN fields and are
 *  deliberately NOT members of `active`: they used to be sentinel keys (`__down`, `__advised`) in the
 *  same set, and that is precisely what broke the advice line — `active.size > 0` was then also true
 *  when nothing was burning and only a sentinel remained, so the "episode over" branch never ran and
 *  `__advised` was never cleared. The guard printed advice for its FIRST episode and silently never
 *  again, for the lifetime of a process that is meant to run for days. */
export interface GuardState { active: Set<string>; advised: boolean; down: boolean }
export const newGuardState = (): GuardState => ({ active: new Set(), advised: false, down: false })

/** One poll, as the lines it should print. Pure and exported so the transitions can be tested
 *  without a server and without runGuard's infinite loop — the loop is why this logic went
 *  unverified. `rep === null` means the fetch failed; `error` then carries why. Mutates `st`, which
 *  the caller keeps across polls. */
export function guardStep(st: GuardState, rep: BurnRiskReport | null, error?: string): string[] {
  const out: string[] = []
  if (rep === null) {
    // Server restart mid-watch must not kill the guard — report once per outage, not once per poll.
    if (!st.down) { out.push(`[burn-guard] server unreachable: ${error ?? 'unknown error'}`); st.down = true }
    return out
  }
  // A successful fetch IS the proof the server is back — announce recovery BEFORE any risk line, not
  // after processing them (which reads as "resuming" while the guard is already resumed).
  if (st.down) { out.push('[burn-guard] server back — resuming'); st.down = false }
  for (const risk of rep.risks || []) {
    if (risk.active && !st.active.has(risk.code)) {
      out.push(`[burn-guard] ${risk.code}: ${risk.detail}`)
      st.active.add(risk.code)
    } else if (!risk.active && st.active.has(risk.code)) {
      out.push(`[burn-guard] ${risk.code} cleared`)
      st.active.delete(risk.code)
    }
  }
  // Advice rides the FIRST line of an episode and is suppressed for the rest of it. An episode ends
  // when no risk is active — which is now a question about RISK CODES alone, so it can actually be
  // answered, and the next episode gets its advice.
  if (st.active.size === 0) st.advised = false
  else if (rep.advice && !st.advised) { out.push(`[burn-guard] advice: ${rep.advice}`); st.advised = true }
  return out
}

// Realtime burn guard: poll the risk report and print one line per risk TRANSITION —
// fired→'[burn-guard] CODE: detail', cleared→'[burn-guard] CODE cleared'. Silent while
// quiet, so the stdout stream is Monitor-friendly (each line = one notification; no noise).
async function runGuard(intervalSec: number | undefined): Promise<void> {
  const interval = Math.max(5, Math.min(300, intervalSec || 15)) * 1000
  await init()
  console.log(`[burn-guard] armed — polling burn risk every ${interval / 1000}s (silent while quiet)`)
  const st = newGuardState()
  for (;;) {
    let lines: string[]
    try {
      // While recovering from an outage, re-do the handshake BEFORE the fetch: harmless on the REST
      // fast path, and it re-establishes the MCP session for an older server on the fallback path.
      if (st.down) await init()
      lines = guardStep(st, await fetchBurnRisk())
    } catch (e) {
      lines = guardStep(st, null, (e as Error).message)
    }
    for (const l of lines) console.log(l)
    await sleep(interval)
  }
}

// ── Tool flag parsing ────────────────────────────────────────────────────────────────────────

// Dispatch-level globals the server's leanify layer reads on EVERY tool, even when the
// tool's own schema doesn't declare them.
const GLOBAL_PARAMS: Record<string, string> = { verbosity: 'string', maxTokens: 'number' }

function coerce(flag: string, val: string, type: string | undefined): unknown {
  if (type === 'number') {
    const n = Number(val)
    if (Number.isNaN(n)) throw new Error(`--${flag} expects a number, got "${val}"`)
    return n
  }
  if (type === 'boolean') {
    if (val === 'true') return true
    if (val === 'false') return false
    throw new Error(`--${flag} expects true|false`)
  }
  if (type === 'object' || type === 'array') {
    // WHY UsageError: a bad flag value is a bad command line (exit 64), like the other flag checks above.
    try { return JSON.parse(val) } catch { throw new UsageError(`--${flag} expects a JSON ${type}, got "${val}"`) }
  }
  if (type === 'string') return String(val)
  // Untyped in the schema: best-effort JSON so numbers/objects pass through, else string.
  try { return JSON.parse(val) } catch { return String(val) }
}

function camel(flag: string): string {
  return flag.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())
}

// Map --flags onto the tool's schema properties, coercing each value by its declared type.
// Unknown flags fail fast with the valid list — a typo must never become a silently-ignored
// argument that changes what the diagnostic measures.
export function parseToolFlags(rest: string[], schema: ToolSchema | undefined): Record<string, unknown> {
  const props = (schema && schema.properties) || {}
  const known = new Map(Object.keys(props).map(k => [k.toLowerCase(), k]))
  const args: Record<string, unknown> = {}
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i]
    if (!tok.startsWith('--')) throw new UsageError(`unexpected argument "${tok}" — params are flags: --name value`)
    const rawName = tok.slice(2)
    const cand = camel(rawName)
    let key = known.get(cand.toLowerCase())
    let type: string | undefined
    if (key) {
      type = props[key] && props[key].type
    } else if (GLOBAL_PARAMS[cand]) {
      key = cand
      type = GLOBAL_PARAMS[cand]
    } else {
      const valid = [...Object.keys(props), ...Object.keys(GLOBAL_PARAMS)].map(k => `--${k}`).join(' ')
      throw new UsageError(`unknown flag --${rawName}. Valid: ${valid}`)
    }
    const next = rest[i + 1]
    if (next === undefined || next.startsWith('--')) {
      // Bare flag: only meaningful for booleans (--flag ≡ --flag true).
      if (type === 'boolean') { args[key] = true; continue }
      throw new UsageError(`--${rawName} needs a value`)
    }
    args[key] = coerce(rawName, next, type)
    i++
  }
  return args
}

function renderHelp(t: ToolInfo): string {
  const props = (t.inputSchema && t.inputSchema.properties) || {}
  const required = new Set((t.inputSchema && t.inputSchema.required) || [])
  const lines = [t.name, '', String(t.description || '').trim(), '']
  const keys = Object.keys(props)
  if (keys.length === 0) {
    lines.push('params: none')
  } else {
    lines.push('params:  (* = required; object/array params take a JSON string)')
    const w = Math.max(...keys.map(k => k.length))
    for (const k of keys) {
      const p = props[k] || {}
      const req = required.has(k) ? '*' : ' '
      lines.push(`  --${k.padEnd(w)}  ${String(p.type || 'any').padEnd(7)}${req} ${firstSentence(p.description)}`)
    }
  }
  lines.push('', 'globals: --full (unshaped payload)   --json (always JSON, never a rendered table)   --out PATH (full JSON to disk, digest to stdout)')
  lines.push('exit:    0 = stdout is a result · 2 = the tool refused (JSON reason on STDERR, stdout empty) · 64 = bad command line')
  return lines.join('\n')
}

/**
 * A tool-level error payload. Every one of the server's ~27 refusal sites returns
 * `{ error: '<why>' }`, and no successful payload carries a top-level string `error` — checked
 * against the live surface, and a rich result that adopted that key would be a naming bug.
 * Transport failures never reach here: `callTool` rejects and the top level maps a throw to exit 1.
 */
function toolError(result: unknown): string | null {
  if (typeof result !== 'object' || result === null) return null
  const e = (result as { error?: unknown }).error
  return typeof e === 'string' ? e : null
}

/**
 * Print a tool's answer, and make a REFUSAL look like one to a program (issue #9 §1).
 *
 * Until now an error payload was printed on stdout with exit 0, so `if rc != 0: don't parse` —
 * the near-universal habit, and the one the janitor's rotator was about to rely on — read a
 * refusal as a result. The contract now: **exit 0 ⇒ stdout is a result; non-zero ⇒ it is not.**
 * The refusal goes to stderr so stdout stays parse-safe, and `--out` is NOT written: a file
 * containing `{error: …}` is worse than no file, because the next reader finds it and trusts it.
 * EX_UNKNOWN (2) rather than 1 — 1 is the watcher's "abort the guarded run", and a not-found must
 * never be mistaken for that.
 */
function emit(tool: string, result: unknown, globals: { out: string | null; json?: boolean }): void {
  const err = toolError(result)
  if (err !== null) {
    // The launch check's held notices travel INSIDE the refusal (TRDD-YL3EWT6N item 7): stderr stays exactly one
    // parseable JSON value — the exit-2 contract — and no notice is lost. The key is omitted when there are none.
    process.exitCode = EXIT.UNKNOWN
    const notices = takeNotices()
    console.error(JSON.stringify(notices.length > 0 ? { tool, error: err, notices } : { tool, error: err }, null, 2))
    return
  }
  // `--json` overrides the human rendering: a caller who asked for JSON gets JSON even from a tool
  // that renders itself as a table. Without this the only way to get a parseable answer out of a
  // self-rendering tool was --out to a file, which a pipeline should not have to do.
  if (globals.json && !globals.out) {
    console.log(JSON.stringify(result, null, 2))
    return
  }
  if (globals.out) {
    writeOut(globals.out, result)
    console.log(`${tool}: ${digest(result)}`)
    console.log(`full -> ${globals.out}`)
  } else if (typeof result === 'string') {
    console.log(result)
  } else if (isRenderedText(result)) {
    // A tool that already rendered itself (format: table | markdown | timeline) returns
    // { format, text, … }. Printing that as JSON escapes every newline, so a carefully aligned
    // table arrives as one unreadable "\n"-riddled line — the exact opposite of asking for a table.
    // Print the rendering, then whatever else the tool attached (coverage, notes) as JSON beside it.
    const { text, format: _f, ...rest } = result
    console.log(text)
    if (Object.keys(rest).length > 0) console.log(JSON.stringify(rest, null, 2))
  } else {
    console.log(JSON.stringify(result, null, 2))
  }
}

/** Write a `--out` payload, creating the parent directory first.
 *
 *  Without the mkdir the tool call SUCCEEDS, the server does the (sometimes expensive) work, and the
 *  answer is then thrown away by an ENOENT from the very last statement — measured:
 *  `--out ./nope/deep/a.json` exits 1 with the payload gone and nothing to retry from except the
 *  whole call. ctxmap's own emit has always created the dir; this is the same guarantee for the
 *  diagnostics path, where the discarded work costs the most. */
export function writeOut(file: string, result: unknown): void {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(result, null, 2))
}

/** A pre-rendered, human-facing payload: `{ format: <non-json>, text: string }`. `format: 'json'`
 *  never takes this path — a caller who asked for JSON gets JSON. */
function isRenderedText(v: unknown): v is { format: string; text: string } & Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  return typeof o.text === 'string' && typeof o.format === 'string' && o.format !== 'json'
}

// ── Main dispatcher ──────────────────────────────────────────────────────────────────────────

export async function runDiagnosticsCli(argv: string[]): Promise<void> {
  // Strip the output globals and ops flags first so every command sees only its own tokens.
  // `json` is a GLOBAL, not a per-tool flag (issue #9 §2). It was accepted by the hand-written
  // subcommands and rejected as "unknown flag --json" by every schema-driven tool, so a consuming
  // program had to know which kind of command it was calling before it could ask for JSON.
  const globals = { full: false, json: false, out: null as string | null, startServer: false, dashboard: false }
  interface Ops {
    status: boolean; stop: boolean; purgeDb: boolean; purgeBodies: boolean
    exportBodies: string | null; since?: string; until?: string; installSkill: boolean
    guard?: boolean; guardInterval?: number; risk?: boolean; hooksConfig?: string[]
  }
  const ops: Ops = { status: false, stop: false, purgeDb: false, purgeBodies: false, exportBodies: null, installSkill: false }
  let otelOp: 'install' | 'uninstall' | null = null
  let hooksOp: 'install' | 'uninstall' | null = null
  let statuslineOp: 'install' | 'uninstall' | null = null
  const rest: string[] = []
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--full') globals.full = true
    else if (argv[i] === '--json') globals.json = true
    else if (argv[i] === '--start-server') globals.startServer = true
    else if (argv[i] === '--dashboard') globals.dashboard = true
    else if (argv[i] === '--status') ops.status = true
    else if (argv[i] === '--stop-server') ops.stop = true
    else if (argv[i] === '--purge-db') ops.purgeDb = true
    else if (argv[i] === '--purge-bodies') ops.purgeBodies = true
    // strArg, not a local copy: it already refuses a flag-shaped value, and argHelpers' own header
    // records that a second copy of a validator is how one of them quietly stops rejecting.
    else if (argv[i] === '--export-bodies') ops.exportBodies = strArg(argv[++i], '--export-bodies', 'a destination directory')
    else if (argv[i] === '--since') ops.since = strArg(argv[++i], '--since', 'an ISO timestamp or a number of hours')
    else if (argv[i] === '--until') ops.until = strArg(argv[++i], '--until', 'an ISO timestamp')
    else if (argv[i] === '--install-skill') ops.installSkill = true
    else if (argv[i] === '--guard') {
      ops.guard = true
      const next = argv[i + 1]
      if (next && /^\d+$/.test(next)) { ops.guardInterval = Number(next); i++ }
    }
    else if (argv[i] === '--risk') ops.risk = true
    else if (argv[i] === '--hooks') {
      ops.hooksConfig = []
      while (argv[i + 1] && /^[a-z]+=/.test(argv[i + 1])) ops.hooksConfig.push(argv[++i])
    }
    else if (argv[i] === '--install-hooks') hooksOp = 'install'
    else if (argv[i] === '--uninstall-hooks') hooksOp = 'uninstall'
    else if (argv[i] === '--install-otel') otelOp = 'install'
    else if (argv[i] === '--uninstall-otel') otelOp = 'uninstall'
    else if (argv[i] === '--install-statusline') statuslineOp = 'install'
    else if (argv[i] === '--uninstall-statusline') statuslineOp = 'uninstall'
    else if (argv[i] === '--out') globals.out = strArg(argv[++i], '--out', 'a path')
    else rest.push(argv[i])
  }

  // The launch install check's held notices (launchNotices.ts, TRDD-YL3EWT6N item 7) wait ONLY for a single tool
  // call — `call <tool>` or `<tool> …`, the two paths that end in emit(), where a refusal folds them into its JSON
  // so stderr stays one parseable object. Every other path here — any ops flag (`--guard` never returns), usage,
  // `list`, `help`, `batch` — prints them now, before it runs, exactly as it always did. A new ops flag is covered
  // without touching this line: any field set on `ops` counts.
  // A new KEYWORD sub-command (one more entry like 'list' or 'batch' below) is NOT covered automatically: add it to
  // the list, or it is treated as a tool call and its notices wait until it returns — forever, if it never does.
  const anyOp = otelOp !== null || statuslineOp !== null || hooksOp !== null
    || Object.values(ops).some(v => v !== false && v !== null && v !== undefined)
  const singleToolCall = !anyOp && rest[0] !== undefined && !['-h', '--help', 'list', 'help', 'batch'].includes(rest[0])
  if (!singleToolCall) flushNoticesToStderr()
  // Settings mutation is standalone — no server needed, exits after the transaction.
  if (otelOp) {
    await installOtel(otelOp === 'uninstall')
    return
  }

  // Status-line capture is another standalone settings transaction.
  if (statuslineOp) {
    await installStatusline(statuslineOp === 'uninstall')
    return
  }

  // Skill install is standalone too — pure file copy, no server, no settings mutation. The AGENT
  // definitions install with them: a skill that dispatches `agentlens-tldr-worker` is broken on a
  // machine where that agent file is absent, so shipping one without the other is a half install.
  // The backup folder is under the data dir (item 4): a skill or agent this run replaces is copied there first, so an
  // overwrite of an edited or newer copy never loses the old bytes; installSkill/installAgents throw without a backupRoot.
  if (ops.installSkill) {
    const backupRoot = path.join(dataDir(), 'surface-backups')
    installSkills({ backupRoot })
    installAgents({ backupRoot })
    return
  }

  // One-shot realtime culprit check — REST fast path, ~50ms end-to-end incl. node boot.
  if (ops.risk) { await runRisk(); return }

  // Hook switches — realtime, machine-wide, no session restarts.
  if (ops.hooksConfig) { await runHooksConfig(ops.hooksConfig); return }

  // Guard mode never returns — it is the long-lived watch loop (arm via a background monitor).
  if (ops.guard) { await runGuard(ops.guardInterval); return }

  // Hook install/uninstall is another settings transaction — no server needed.
  if (hooksOp) {
    await installHooks(hooksOp === 'uninstall')
    return
  }

  if (ops.status) { await showStatus(); return }
  if (ops.stop) { await stopServer(); return }

  if (ops.purgeDb) {
    await apiRequest('POST', '/api/clear')
    console.log('span store + session cards cleared — the server re-ingests from the agent logs')
    return
  }

  if (ops.exportBodies) {
    const destDir = path.resolve(ops.exportBodies)
    const r = await apiRequest('POST', '/api/bodies/export', {
      destDir,
      sinceMs: parseWhen(ops.since, 'since'),
      untilMs: parseWhen(ops.until, 'until'),
    })
    console.log(`exported ${r.files} body file(s), ${fmtMb(Number(r.bytes))} → ${r.destDir}`)
    return
  }

  if (ops.purgeBodies) {
    // Response shape changed with the verify-before-delete gate (TRDD-K3WDPR7M): removed/kept are
    // now per-volume arrays — a volume the store cannot prove is KEPT with its failures named.
    const r = await apiRequest('POST', '/api/bodies/purge')
    const removed = Array.isArray(r.removed) ? r.removed as string[] : []
    const kept = Array.isArray(r.kept) ? r.kept as Array<{ volume: string; verified: number; entries: number }> : []
    console.log(`bodies archive purge: removed ${removed.length} verified volume(s) (${fmtGb(Number(r.freedBytes))} freed), kept ${kept.length} unproven; .idx sidecars + live 72h window untouched`)
    for (const k of kept) console.log(`  KEPT ${k.volume}: only ${k.verified}/${k.entries} lump(s) proven in the store`)
    return
  }

  if (globals.startServer || globals.dashboard) {
    // Name the FLAG, not just the file: these are globals any diagnostics command can carry, which
    // is the path that revived a braked server unnoticed for 1h53m (TRDD-8VGQK9L9).
    await ensureServer(globals.dashboard ? 'diagnostics --dashboard' : 'diagnostics --start-server')
    if (globals.dashboard) openDashboard()
    if (rest.length === 0) return // ops-only invocation
  }

  const cmd = rest[0]
  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(USAGE)
    return
  }

  // WHY validate call/batch before init(): a malformed argument is a bad command line (exit 64), so it must fail
  // before any server contact. A down server would otherwise answer first with a connection error, and the usage
  // mistake would never be reported. The parsed values are kept here and used by the branches below (parsed once).
  let rawArgs: Record<string, unknown> = {}
  let spec: Array<{ tool: string; args?: Record<string, unknown>; full?: boolean }> = []
  if (cmd === 'call') {
    if (!rest[1]) throw new UsageError('call requires a tool name')
    // A present-but-non-JSON second arg is a mistake (usually flag syntax on the wrong verb) — fail
    // fast rather than silently call the tool with {} and measure the wrong thing.
    if (rest[2] !== undefined) {
      if (!rest[2].startsWith('{')) {
        throw new UsageError('call expects a JSON object as the second argument — for flag syntax use: agentlenspro <tool> --flag value')
      }
      // WHY UsageError: malformed JSON is a bad command line (exit 64, as the help says), not a crash (exit 1).
      try { rawArgs = JSON.parse(rest[2]) as Record<string, unknown> } catch (e) { throw new UsageError(`call: the argument is not valid JSON: ${(e as Error).message}`) }
    }
  }
  if (cmd === 'batch') {
    if (!rest[1]) throw new UsageError('batch requires a JSON array: [{"tool":"...","args":{...}}]')
    // WHY UsageError: as for call, malformed JSON is a bad command line (exit 64), not a crash.
    try { spec = JSON.parse(rest[1]) } catch (e) { throw new UsageError(`batch: the argument is not valid JSON: ${(e as Error).message}`) }
    if (!Array.isArray(spec)) throw new UsageError('batch requires a JSON array')
    // WHY checked here: a member without a string tool would otherwise fail after server contact, so a usage mistake would not be reported as one.
    const badMember = (spec as unknown[]).findIndex(m => typeof m !== 'object' || m === null || typeof (m as { tool?: unknown }).tool !== 'string')
    if (badMember !== -1) throw new UsageError(`batch: member ${badMember} needs a "tool" name`)
  }

  await init()

  if (cmd === 'list') {
    // `list` takes exactly one flag. A typo (`--definitely-not-a-real-flag`) used to be silently
    // ignored and exit 0 — TRDD-PIB6T4RU: every unrecognized rest[1..] token must be refused, not
    // dropped, or a caller cannot tell "no tools matched" apart from "you misspelled --desc".
    assertKnownFlags(rest.slice(1), new Set(['--desc']), new Set(), 'agentlenspro list --desc')
    const tools = await fetchTools()
    const withDesc = rest.includes('--desc')
    for (const t of tools) console.log(withDesc ? `${t.name} — ${firstSentence(t.description)}` : t.name)
    return
  }

  if (cmd === 'help') {
    if (!rest[1]) throw new Error('help requires a tool name (agentlenspro list)')
    const tools = await fetchTools()
    const t = resolveTool(tools, CMD_ALIASES[rest[1]] ?? rest[1])
    if (!t) throw new Error(`unknown tool "${rest[1]}" (agentlenspro list)`)
    console.log(renderHelp(t))
    return
  }

  if (cmd === 'call') {
    const tool = rest[1]
    emit(tool, await callTool(tool, rawArgs, globals.full), globals)
    return
  }

  if (cmd === 'batch') {
    // Sequential on purpose: the endpoint is stateless per request and the server does bounded
    // disk scans; firing them concurrently would multiply the scan cost for no wall-clock win.
    for (let i = 0; i < spec.length; i++) {
      const s = spec[i]
      const result = await callTool(s.tool, s.args, globals.full || !!s.full)
      // One refused member makes the whole batch non-zero (same contract as a single call), while
      // the remaining members still run — a batch is a convenience, not a transaction, and hiding
      // a refusal because its siblings succeeded is exactly the failure §1 is about.
      const itemErr = toolError(result)
      if (itemErr !== null) {
        process.exitCode = EXIT.UNKNOWN
        console.error(JSON.stringify({ tool: s.tool, index: i + 1, error: itemErr }, null, 2))
        continue
      }
      if (globals.out) {
        // Position-prefixed so the SAME tool called twice (e.g. two run_diagnostics_sql presets)
        // cannot silently overwrite the earlier result — that exact collision happened in the field.
        const p = `${globals.out}-${i + 1}-${s.tool}.json`
        writeOut(p, result)
        console.log(`${s.tool}: ${digest(result)}\n  full -> ${p}`)
      } else {
        console.log(`=== ${s.tool} ===\n${typeof result === 'string' ? result : JSON.stringify(result)}`)
      }
    }
    return
  }

  // Anything else is a tool subcommand (or a short alias like `reload-cost`).
  const tools = await fetchTools()
  const t = resolveTool(tools, CMD_ALIASES[cmd] ?? cmd)
  if (!t) {
    throw new UsageError(`unknown command or tool "${cmd}". Tools:\n  ${tools.map(x => x.name).join('\n  ')}`)
  }
  if (rest.slice(1).includes('--help') || rest.slice(1).includes('-h')) {
    console.log(renderHelp(t))
    return
  }
  const args = parseToolFlags(rest.slice(1), t.inputSchema)
  // A tool that takes a `project` scopes its output to ONE project. The server runs as a detached
  // background process, so ITS cwd is meaningless — only the CLI knows which project the human is
  // standing in. Forward that cwd whenever the caller did not name a project, so the default is
  // "the project I am in" and never "every project on this machine" (these tools read a shared
  // bodies directory that interleaves ~20 concurrent sessions across unrelated repositories).
  if (t.inputSchema?.properties?.['project'] && args['project'] === undefined) {
    args['project'] = process.cwd()
  }
  emit(t.name, await callTool(t.name, args, globals.full), globals)
}

// Re-exported so the top-level dispatcher can serve --status quickly and dataDir stays one import away.
export { dataDir, mcpEndpoint, dashboardUrl }

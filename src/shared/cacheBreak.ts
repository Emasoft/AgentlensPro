import type {
  ContextSource, ContextComposition, TimelineEntry,
  CacheBreakCause, CacheBreakTurn, CacheBreakOffender, CacheBreakReport, TurnSourceDiff,
} from './summarizerTypes'
import { lookupRates, RATES, type ModelRates } from './pricing'

// ── Cache-break classifier (P4, TRDD-TKN5VALS) ────────────────────────────────
//
// The prompt cache is a PREFIX cache: turn N reuses turn N-1's cached prefix only up to the FIRST
// byte that differs; from that break point on everything is re-billed as `cache_creation` (full
// write rate) instead of `cache_read` (~10% of the input rate). A single volatile block early in
// the context therefore invalidates ALL cached content after it — the dominant, invisible token
// sink. This module reconstructs each turn's context blocks, diffs them vs the previous turn, finds
// the first divergence, classifies the CAUSE (taxonomy D of the plan), and sizes the wasted
// cache_creation. It is a PURE function (no I/O, no globals) so it is trivially unit-testable.
// Shared by the host (MCP diagnostic tools) and the webview (Cache tab / trace markers / Alerts) —
// this file replaced the hand-synced media/src/cacheBreak.ts mirror, whose copy had silently
// drifted (it was missing the FAST_MODE detection below). Keep it runtime-neutral: no Node
// imports, no DOM APIs.
//
// LIMITATION worth stating plainly: the composition parser emits each turn's injected blocks
// heaviest-first, not in true prompt position. So the diff below is a SET diff (add / remove /
// size-change by stable identity), and turn order is used only to pick a deterministic "first"
// offender to name. This localises the CAUSE reliably; the SIZE is the turn's real
// `cache_creation` from usage attributed to that cause (an estimate, an upper bound for a partial
// break).

// One turn's cache-relevant footprint. `sources` are the injected context blocks (from
// buildContextComposition); the token buckets are the EXACT usage figures for the turn.
export interface CacheTurnInput {
  turn: number
  sources: ContextSource[]
  cacheReadTokens: number
  cacheCreateTokens: number
  // The 1h-tier slice of cacheCreateTokens (usage.cache_creation.ephemeral_1h_input_tokens).
  // `undefined` = no tier sub-object observed on this turn's write (older CC, or the turn wrote
  // nothing) — distinct from `0`, an OBSERVED all-5m write. TRDD-ZQQYRYBO I6c2: classifyTurn's
  // idle-TTL step reads this to price a gap against the MEASURED tier of the last real write.
  cacheCreateTokens1h?: number
  inputTokens: number
  model?: string
  hasFastMode?: boolean
  timestampMs?: number   // wall-clock of the turn (for IDLE_TTL_EXPIRY detection); optional
}

export interface AnalyzeCacheBreaksOpts {
  // Rates to price the wasted re-write. cost ≈ wastedTokens × (writeRate − cacheReadRate).
  // When the rates are absent, wastedCostUsd stays 0 (the token figure is still populated).
  writeRateUsdPerMTok?: number
  inputRateUsdPerMTok?: number
  // The model's ACTUAL cache-read rate. Most mainstream Claude/OpenAI models read at 0.1× input, but
  // some do not (e.g. codex-mini at 0.25×), and hardcoding 0.1× overstates the "wasted re-write" for
  // those. When omitted, falls back to 0.1 × inputRate (the previous behavior, correct for 0.1× models).
  cacheReadRateUsdPerMTok?: number
}

const DEFAULT_IDLE_TTL_MS = 5 * 60_000
// The 1h cache-write tier's TTL (TRDD-ZQQYRYBO I6c2's per-gap measured-tier judgment — see
// classifyTurn step 4). Not read from classifyTtlRegime: this module's historical attribution
// must stay independent of the forward-looking "regime right now" answer.
const TTL_1H_MS = 60 * 60_000

// Kinds the composition parser emits that live in the STABLE prefix (their turn-to-turn mutation is
// an avoidable break). All of them qualify — the parser never emits the conversation-message layer.
const CATALOG_KINDS = new Set(['toolCatalog', 'agentCatalog'])

// Catalog kinds a `/reload-plugins` re-registers together (tool + skill + agent + mcp). When ≥2 of
// these diverge in ONE turn it is the reload signature — no organic single change (one MCP toggle, a
// lazy tool-search load) touches more than one at once. (TRDD-EYA3X5MQ)
const RELOAD_CATALOG_KINDS = new Set(['toolCatalog', 'agentCatalog', 'skill', 'mcp'])

const REMEDIATION: Record<CacheBreakCause, string> = {
  TOOLS_CHANGED:          'Never remove tools mid-session; use defer-loading stubs + tool-search so the catalog stays byte-identical.',
  TOOLS_REORDERED:        'Emit tools in a stable sorted order so the catalog bytes do not shuffle turn-to-turn.',
  SYSTEM_PROMPT_TIMESTAMP:'Move the moving clock/time out of the system prompt into a <system-reminder> in the next user message.',
  MODEL_SWITCHED:         'Do not switch models mid-conversation — hand off to a sub-agent instead (caches are model-specific).',
  EFFORT_CHANGED:         'Keep the reasoning-effort level fixed within a conversation; changing it invalidates the prefix.',
  FAST_MODE:              'Toggling fast mode invalidates the cache — decide it once at session start.',
  MCP_SERVER_TOGGLE:      'Keep MCP servers with non-deferred tools connected for the whole session, or make their tools deferred.',
  PLUGINS_RELOADED:       'A /reload-plugins churned 2+ catalogs in one turn. It resets the prefix ONLY when a reloaded plugin supplies an MCP server whose tools load into the prefix — per the docs, "skills, commands, agents, hooks, LSP servers, monitors, and themes never invalidate the cache". Since v2.1.163 the command warns and skips such a reload unless --force, so check whether --force was passed before blaming the reload.',
  SKILLS_RELOADED:        'A /reload-skills re-registered the skill catalog. This is NOT documented as a cache event anywhere, and skills sit in the docs\' never-invalidates list — treat this attribution as INFERRED and look for a co-occurring cause before acting on it.',
  PLUGIN_CHANGED:         'Installing/removing/enabling/updating a plugin mid-session rewrites the tool+skill+agent catalogs. Do plugin surgery in a scratch session, then restart.',
  ACCOUNT_SWITCHED:       'A /login or /logout swapped the credential mid-session; the previous account\'s cache entry is unreachable. Finish the session on one account, or rotate at a natural boundary.',
  TOOL_DENY:              'Avoid denying an entire tool mid-session; scope the deny narrower or set it before the session starts.',
  INJECTED_BLOCK_CHANGED: 'Move this volatile injected block (hook/file/rule/memory) into the message suffix, after the last cache breakpoint.',
  COMPACTION:             'Compaction rebuilds the conversation layer — expected once; avoid compacting more than necessary.',
  UPGRADE:                'A Claude Code upgrade invalidates the cache once — unavoidable, but do not resume large sessions right after upgrading.',
  RESUME_AFTER_UPGRADE:   'Resuming after an upgrade forces a full re-read (the most expensive turn) — avoid resuming huge sessions post-upgrade.',
  IDLE_TTL_EXPIRY:        'A >5-min idle gap let the cache expire; keep turns within the TTL or accept the one-time re-warm.',
  IDLE_TTL_PARTIAL_EXPIRY: 'The gap outlived the 5-min slice of a split write but stayed within its 1h slice; only the 5-min portion needed a one-time re-warm.',
  UNATTRIBUTABLE:         'A real cold write (more written than read) with nothing in the block diff to blame. Do NOT guess a culprit from timing or plausibility — run get_cache_break_timeline, which diffs the raw request bodies against their actual cache_control breakpoints.',
  UNKNOWN:                'Cause could not be localised from the block diff; inspect the raw prefix around this turn.',
}

// Stable identity of an injected block across turns.
function sourceKey(s: ContextSource): string { return `${s.kind}::${s.label}` }

// Classify the kind of a divergent block into a break cause.
function causeForKind(kind: string): CacheBreakCause {
  if (CATALOG_KINDS.has(kind)) return 'TOOLS_CHANGED'
  if (kind === 'mcp') return 'MCP_SERVER_TOGGLE'
  return 'INJECTED_BLOCK_CHANGED'
}

/**
 * Full turn-to-turn block set-diff (add / remove / resize / unchanged), with the FIRST divergence
 * flagged — the earliest byte the prefix cache trips on. This is the single source of truth for the
 * diff: `firstDivergentBlock` (the analyzer) and the cache-break popup (#92, TRDD-CB9POPUP) both
 * consume it, so the popup's highlighted offender is always identical to the analyzer's verdict.
 *
 * Ordering & "first divergence" are the SET-diff semantics the classifier has always used (the
 * composition parser emits blocks heaviest-first, not in true prompt position — see the module
 * header): the first added/resized block in `cur` order, else the first block dropped from `prev`.
 * Entries are returned in `cur` order first, then dropped-from-`prev` blocks.
 */
export function diffTurnSources(prev: ContextSource[], cur: ContextSource[]): TurnSourceDiff[] {
  const prevByKey = new Map<string, ContextSource>()
  for (const s of prev) prevByKey.set(sourceKey(s), s)
  const curKeys = new Set(cur.map(sourceKey))

  // Locate the first divergence's key exactly as the classifier did (cur order, then prev-dropped).
  let firstKey: string | null = null
  for (const s of cur) {
    const p = prevByKey.get(sourceKey(s))
    if (!p || p.tokens !== s.tokens) { firstKey = sourceKey(s); break }
  }
  if (firstKey === null) {
    for (const s of prev) if (!curKeys.has(sourceKey(s))) { firstKey = sourceKey(s); break }
  }
  // Flag only the FIRST entry carrying that key (a duplicate kind::label in one turn must not
  // double-flag) — mirrors the classifier returning a single ContextSource.
  let firstMarked = false
  const markFirst = (key: string): boolean => {
    if (!firstMarked && key === firstKey) { firstMarked = true; return true }
    return false
  }

  const out: TurnSourceDiff[] = []
  for (const s of cur) {
    const key = sourceKey(s)
    const p = prevByKey.get(key)
    const status = !p ? 'added' : (p.tokens !== s.tokens ? 'resized' : 'unchanged')
    out.push({
      key, label: s.label, kind: s.kind, status,
      prevTokens: p?.tokens ?? 0, curTokens: s.tokens,
      prevExcerpt: p?.excerpt, curExcerpt: s.excerpt,
      isFirstDivergence: markFirst(key),
    })
  }
  // A block present in prev but dropped in cur is also a divergence (the prefix shortened/shifted).
  for (const s of prev) {
    const key = sourceKey(s)
    if (curKeys.has(key)) continue
    out.push({
      key, label: s.label, kind: s.kind, status: 'removed',
      prevTokens: s.tokens, curTokens: 0,
      prevExcerpt: s.excerpt, curExcerpt: undefined,
      isFirstDivergence: markFirst(key),
    })
  }
  return out
}

// Find the first block that broke the prefix (the earliest divergence). Reuses diffTurnSources so
// the classifier and the popup can never disagree. Returns the cur block (added/resized) or, for a
// dropped block, the prev block — the classifier reads only its `.kind`/`.label`.
function firstDivergentBlock(prev: ContextSource[], cur: ContextSource[]): ContextSource | null {
  const d = diffTurnSources(prev, cur).find(e => e.isFirstDivergence)
  if (!d) return null
  return cur.find(s => sourceKey(s) === d.key) ?? prev.find(s => sourceKey(s) === d.key) ?? null
}

// Price a wasted re-write. Only cache_creation above the cheap cache_read floor is "wasted": the
// break forces write-rate billing where a cache_read would have cost ~10% of the input rate.
function priceWaste(tokens: number, opts: AnalyzeCacheBreaksOpts): number {
  const write = opts.writeRateUsdPerMTok
  if (write === undefined) return 0
  const input = opts.inputRateUsdPerMTok ?? 0
  // Credit back the cache-read the break avoided: the model's real cache-read rate when provided,
  // else the 0.1×-input default (correct for mainstream models, overstates waste for the rest).
  const cacheRead = opts.cacheReadRateUsdPerMTok ?? 0.1 * input
  const perTok = (write - cacheRead) / 1_000_000
  return Math.max(0, tokens * perTok)
}

// Classify ONE transition (prev → cur) into a per-turn break verdict.
// `history` is every turn up to and including `prev` (turns.slice(0, i) in analyzeCacheBreaks),
// so step 4 below can walk BACKWARD past pure-read turns to find the last turn that actually
// wrote the cache — a read only refreshes the TTL of the entry it read, it does not change its
// tier.
function classifyTurn(history: CacheTurnInput[], cur: CacheTurnInput, opts: AnalyzeCacheBreaksOpts): CacheBreakTurn {
  const prev = history[history.length - 1]
  const idleGapMs = (cur.timestampMs !== undefined && prev.timestampMs !== undefined)
    ? cur.timestampMs - prev.timestampMs : undefined
  const wasted = cur.cacheCreateTokens

  const emit = (
    cause: CacheBreakCause, label?: string, kind?: string, gap?: number,
    confidence?: 'high' | 'medium' | 'low', attribution?: CacheBreakTurn['attribution'],
    // 'measured' when the idle-TTL verdict came from an observed write-tier split on the last
    // writing turn; 'assumed' when no split was observed and the old 5-min floor was used
    // instead (TRDD-ZQQYRYBO I6c2). Only ever set by the idle-gap branch (step 4).
    ttlGapSource?: 'measured' | 'assumed',
  ): CacheBreakTurn => ({
    turn: cur.turn, broke: true, cause,
    breakSourceLabel: label, breakSourceKind: kind,
    wastedTokens: wasted, wastedCostUsd: priceWaste(wasted, opts),
    idleGapMs: gap, remediation: REMEDIATION[cause], confidence, attribution, tsMs: cur.timestampMs,
    ttlGapSource,
  })

  // 1. Model switch — a full, model-specific invalidation, dominates any block diff.
  if (cur.model && prev.model && cur.model !== prev.model) return emit('MODEL_SWITCHED')
  // 2. Fast mode turned on this turn.
  if (cur.hasFastMode && !prev.hasFastMode) return emit('FAST_MODE')
  // 2.5 Plugin reload — /reload-plugins re-registers ≥2 catalogs at once. Detect BEFORE the
  // single-first-divergence pick (step 3), else it collapses to whichever catalog sorted first
  // (INJECTED_BLOCK_CHANGED / TOOLS_CHANGED) and the reload is never named. Confidence = high for
  // 3+ catalogs, medium for exactly 2. (TRDD-EYA3X5MQ)
  //
  // SCOPE, corrected 2026-08-04 against the docs: this classifier only ever runs on a turn that
  // ALREADY paid a real cache_creation, so naming the reload as the culprit of an OBSERVED break is
  // sound. What is NOT sound — and what the remediation text used to say — is that a reload always
  // rewrites the prefix. It does not: "Skills, commands, agents, hooks, LSP servers, monitors, and
  // themes never invalidate the cache", and only a plugin supplying an MCP server whose tools LOAD
  // INTO THE PREFIX can. Deferred MCP tools (the default) merely append. So a ≥2-catalog churn is
  // evidence of a reload having happened, not proof that the reload is what cost the tokens; the
  // remediation now says so rather than sending the reader to stop reloading plugins.
  const prevKinds = new Set(prev.sources.map(s => s.kind))
  const churnedCatalogs = new Set<string>()
  for (const d of diffTurnSources(prev.sources, cur.sources)) {
    // Require the catalog kind to have EXISTED in prev: a /reload-plugins RE-registers ALREADY-present
    // catalogs, so a kind appearing for the FIRST time is session warmup (initial injection), not a
    // reload — this is what keeps turn-2 cold-start churn from being mislabeled a reload.
    if (d.status !== 'unchanged' && RELOAD_CATALOG_KINDS.has(d.kind) && prevKinds.has(d.kind)) churnedCatalogs.add(d.kind)
  }
  if (churnedCatalogs.size >= 2) {
    const kinds = [...churnedCatalogs].sort()
    return emit('PLUGINS_RELOADED', `${kinds.length} catalogs churned (${kinds.join(', ')})`, 'catalog',
      undefined, churnedCatalogs.size >= 3 ? 'high' : 'medium')
  }
  // 3. A localizable stable-block divergence (the common structural break).
  //
  // MARKED `block-diff-only` / confidence `low`, and that is not hedging — it is the honest
  // provenance. This is a SET DIFF with no breakpoint model, while the API caches the prefix ending
  // at a `cache_control` breakpoint and looks back at most 20 blocks. So a block changing AFTER the
  // governing breakpoint cannot have caused the miss, and a break can occur with NO block changed.
  // Measured 2026-08-04: `system[0]` changes on every single request while those turns bill 0.3-0.7%
  // write — proof that "the first block that changed" is not what decides a hit. This path cannot
  // do better (ContextSource carries no positions and no cache_control), so it must not present its
  // guess as a verdict. For a breakpoint-verified answer use get_cache_break_timeline, which reads
  // the raw bodies. (TRDD-V8YOWHVT)
  const diverged = firstDivergentBlock(prev.sources, cur.sources)
  if (diverged) return emit(causeForKind(diverged.kind), diverged.label, diverged.kind, undefined, 'low', 'block-diff-only')
  // 4. No block diff but a long idle gap with a real re-write → judge the gap by the MEASURED
  //    write tier of the last turn that actually wrote the cache, walking `history` backward
  //    (including `prev`) PAST any pure-read turns — a read only refreshes the TTL of the entry
  //    it read, it never changes that entry's tier. Scoped to THIS historical attribution only:
  //    classifyTtlRegime (the forward-looking "what TTL applies right now", used by
  //    cache-expired/cache-state/keep-warm/burn-monitor) is untouched (TRDD-ZQQYRYBO I6c2 —
  //    judging every past gap by the CURRENT regime wrongly excused gaps taken while the account
  //    was still on usage credits, i.e. still 5m, from an account that has since moved to plan
  //    usage and 1h).
  if (idleGapMs !== undefined && idleGapMs > DEFAULT_IDLE_TTL_MS && cur.cacheCreateTokens > 0) {
    const lastWrite = [...history].reverse().find(t => t.cacheCreateTokens > 0)
    const oneH = lastWrite?.cacheCreateTokens1h
    if (lastWrite && oneH !== undefined) {
      const fiveM = Math.max(lastWrite.cacheCreateTokens - oneH, 0)
      const has5m = fiveM > 0
      const has1h = oneH > 0
      if (idleGapMs > TTL_1H_MS) {
        // Every tier the last write carried has now expired.
        return emit('IDLE_TTL_EXPIRY', undefined, undefined, idleGapMs, undefined, undefined, 'measured')
      }
      if (has5m && has1h) {
        // A split write: the 5m slice is gone, the 1h slice (if genuinely still resident
        // server-side) is not — report the partial verdict instead of collapsing both slices
        // into one cause.
        return emit('IDLE_TTL_PARTIAL_EXPIRY', undefined, undefined, idleGapMs, undefined, undefined, 'measured')
      }
      if (has5m) {
        // All-5m write: any gap past the 5-min floor is a full expiry — that verdict stands.
        // But the LABEL needs one more check: the prefix can hold multiple coexisting tiers, and
        // a cache HIT refreshes whichever entry it matched (which may be this later 5m write, not
        // an earlier 1h one) — so an earlier 1h slice in the same prefix segment is not provably
        // gone. Walk `history` backward from (but not including) `lastWrite`, bounded to the
        // CURRENT prefix segment: a turn with cacheReadTokens === 0 alongside a real write is a
        // cold full rewrite (also covers compaction) that starts a brand-new prefix, so scanning
        // stops there (inclusive — that turn's own tier still counts, nothing before it does,
        // since it can never match again). Within that segment, ANY earlier write whose tier was
        // a nonzero 1h slice, OR was never observed at all (undefined — can't rule out 1h either),
        // means we cannot prove no 1h slice survives → 'assumed'. The mirror direction (earlier
        // 5m, later all-1h) is NOT checked: the later all-1h write covers the whole prefix, so
        // I6c2's verdict there is already correct. Over-labelling 'assumed' costs nothing; the bug
        // is claiming 'measured' on a prefix that may still carry a mixed tier.
        // NOTE: the segment boundary can also be tripped by an interleaved subagent turn sharing
        // the same timeline — open as TRDD-WBT2WW96, not resolved by this change.
        let mixedTierInSegment = false
        let reachedLastWrite = false
        let foundSegmentStart = false
        // If lastWrite ITSELF was a cold full rewrite, the segment is just {lastWrite} — nothing
        // before it can matter (that's exactly what a cold rewrite means), so don't even scan.
        if (lastWrite.cacheReadTokens !== 0) {
          for (let i = history.length - 1; i >= 0; i--) {
            const t = history[i]
            if (!reachedLastWrite) { if (t === lastWrite) reachedLastWrite = true; continue }
            if (t.cacheCreateTokens <= 0) continue // pure read: doesn't affect or end the segment
            if (t.cacheCreateTokens1h === undefined || t.cacheCreateTokens1h > 0) mixedTierInSegment = true
            if (t.cacheReadTokens === 0) { foundSegmentStart = true; break } // cold rewrite: segment boundary, inclusive
          }
          // Ran off the front of the VISIBLE history without ever finding where this prefix
          // segment began: lastWrite read from a cache written off-screen (a resumed/truncated
          // timeline — mirrors the sibling `else` branch below for lastWrite's OWN tier). The
          // segment may extend further back than we can see, so an earlier mismatched tier can't
          // be ruled out either — same "never guess from silence" reasoning as everywhere else
          // in this function.
          if (!foundSegmentStart) mixedTierInSegment = true
        }
        return emit('IDLE_TTL_EXPIRY', undefined, undefined, idleGapMs, undefined, undefined,
          mixedTierInSegment ? 'assumed' : 'measured')
      }
      // All-1h (has1h only, idleGapMs <= TTL_1H_MS already checked above): still resident —
      // falls through to step 5, not a break.
    } else {
      // The writing turn carried no cache_creation tier sub-object — an OTEL-only session, or a
      // pre-tier-split CC build — OR no write is visible in this timeline at all (a
      // resumed/truncated session whose first visible turn read a cache written off-screen;
      // without this branch that gap fell through to UNATTRIBUTABLE, a regression the I6c2 review
      // caught). Never guess 1h from silence: an unearned "not expired" verdict here is a
      // permanent false negative, worse than the one-time false positive the old flat 5-min
      // floor risked (TRDD-ZQQYRYBO I6c report, finding 1).
      return emit('IDLE_TTL_EXPIRY', undefined, undefined, idleGapMs, undefined, undefined, 'assumed')
    }
  }
  // 5. Nothing localisable — but "nothing to point at" covers two situations that must not be
  //    conflated, because doing so hides the costliest event this analyzer exists to surface:
  //    - a MODEST write with no divergence is expected suffix writing. Not a break. Stays silent.
  //    - a write that DOMINATES the turn (more written than read) with nothing to blame is a real
  //      cold rewrite we cannot name. Reporting that as "no break" makes it invisible; inventing a
  //      culprit for it is worse. Report it, unnamed. (TRDD-V8YOWHVT)
  if (wasted > 0 && wasted > cur.cacheReadTokens) {
    return emit('UNATTRIBUTABLE', undefined, undefined, idleGapMs, 'low', 'block-diff-only')
  }
  return {
    turn: cur.turn, broke: false, cause: 'UNKNOWN',
    wastedTokens: 0, wastedCostUsd: 0, idleGapMs,
  }
}

// Rank the avoidable breaks by cumulative wasted cost (tokens as tie-breaker), grouped by the
// offending source + cause — the "which block cost me the most cache re-writes" leaderboard.
function rankOffenders(turns: CacheBreakTurn[]): CacheBreakOffender[] {
  const byKey = new Map<string, CacheBreakOffender>()
  for (const t of turns) {
    if (!t.broke) continue
    const label = t.breakSourceLabel ?? `(${t.cause})`
    const kind = t.breakSourceKind ?? '-'
    const key = `${t.cause}::${kind}::${label}`
    const cur = byKey.get(key) ?? { label, kind, cause: t.cause, occurrences: 0, wastedTokens: 0, wastedCostUsd: 0 }
    cur.occurrences += 1
    cur.wastedTokens += t.wastedTokens
    cur.wastedCostUsd += t.wastedCostUsd
    byKey.set(key, cur)
  }
  return [...byKey.values()].sort((a, b) =>
    (b.wastedCostUsd - a.wastedCostUsd) || (b.wastedTokens - a.wastedTokens))
}

/**
 * Analyze a session's per-turn cache breaks. Pure: same input → same output, no side effects.
 * `turns` must be in chronological order; turn 1 (the first) never "breaks" (nothing precedes it).
 */
export function analyzeCacheBreaks(
  sessionId: string,
  turns: CacheTurnInput[],
  opts: AnalyzeCacheBreaksOpts = {},
): CacheBreakReport {
  const results: CacheBreakTurn[] = []
  let totalRead = 0
  let totalCreate = 0

  for (let i = 0; i < turns.length; i++) {
    const cur = turns[i]
    totalRead += cur.cacheReadTokens
    totalCreate += cur.cacheCreateTokens
    if (i === 0) {
      // The first turn warms the cache from cold — not an avoidable break.
      results.push({ turn: cur.turn, broke: false, cause: 'UNKNOWN', wastedTokens: 0, wastedCostUsd: 0 })
      continue
    }
    results.push(classifyTurn(turns.slice(0, i), cur, opts))
  }

  const offenders = rankOffenders(results)
  const totalWastedTokens = offenders.reduce((n, o) => n + o.wastedTokens, 0)
  const totalWastedCostUsd = offenders.reduce((n, o) => n + o.wastedCostUsd, 0)
  const denom = totalRead + totalCreate
  const cacheHitRate = denom > 0 ? totalRead / denom : 0

  return { sessionId, turns: results, offenders, totalWastedTokens, totalWastedCostUsd, cacheHitRate }
}

// ── Convenience: assemble the report from a session's timeline + composition ───────────────────
// Folds the timeline into per-turn token buckets, overlays the composition's injected blocks,
// prices the waste from the session model's rates. Returns null when there isn't enough to diff
// (no composition, or a single turn — turn 1 can never break). The MCP diagnostic tools AND the
// webview tabs reuse this so the turn-bucketing logic lives in ONE place, not re-implemented per
// caller.
export function buildCacheBreakReport(
  sessionId: string,
  timeline: TimelineEntry[],
  composition: ContextComposition | null | undefined,
  sessionModel: string,
  ratesTable: Record<string, ModelRates> = RATES,
): CacheBreakReport | null {
  if (!composition) return null
  const sourcesByTurn = new Map<number, ContextSource[]>()
  for (const t of composition.turns) sourcesByTurn.set(t.turn, t.sources)

  interface Acc {
    cacheRead: number; cacheCreate: number
    // Sum of this turn's cacheCreateTokens1h entries; only meaningful when `cacheCreate1hSeen`
    // is true (mirrors the TimelineEntry-level `undefined` vs `0` distinction one level up — a
    // turn can fold multiple timeline rows, so "seen" must survive the fold too).
    cacheCreate1h: number; cacheCreate1hSeen: boolean
    input: number; model?: string; ts?: number
  }
  const byTurn = new Map<number, Acc>()
  for (const e of timeline) {
    if (e.type === 'background' || e.turn === undefined) continue
    let a = byTurn.get(e.turn)
    if (!a) { a = { cacheRead: 0, cacheCreate: 0, cacheCreate1h: 0, cacheCreate1hSeen: false, input: 0 }; byTurn.set(e.turn, a) }
    a.cacheRead += e.cacheReadTokens ?? 0
    a.cacheCreate += e.cacheCreateTokens ?? 0
    if (e.cacheCreateTokens1h !== undefined) { a.cacheCreate1h += e.cacheCreateTokens1h; a.cacheCreate1hSeen = true }
    a.input += e.inputTokens ?? 0
    if (!a.model && e.type === 'llm' && e.model) a.model = e.model
    if (a.ts === undefined && e.timestamp) { const ms = Date.parse(e.timestamp); if (!Number.isNaN(ms)) a.ts = ms }
  }
  if (byTurn.size < 2) return null

  const rates = lookupRates(sessionModel, undefined, ratesTable)
  const opts: AnalyzeCacheBreaksOpts = rates
    ? {
        writeRateUsdPerMTok: rates.cacheWritePerMTok,
        inputRateUsdPerMTok: rates.inputPerMTok,
        // Use the model's ACTUAL cache-read rate, not a hardcoded 0.1× input (wrong for e.g.
        // codex-mini at 0.25×), so the priced "wasted re-write" credits back the real avoided read.
        cacheReadRateUsdPerMTok: rates.cacheReadPerMTok,
      }
    : {}

  const inputs: CacheTurnInput[] = [...byTurn.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([turn, a]) => ({
      turn,
      sources: sourcesByTurn.get(turn) ?? [],
      cacheReadTokens: a.cacheRead,
      cacheCreateTokens: a.cacheCreate,
      cacheCreateTokens1h: a.cacheCreate1hSeen ? a.cacheCreate1h : undefined,
      inputTokens: a.input,
      model: a.model ?? sessionModel,
      timestampMs: a.ts,
    }))

  return analyzeCacheBreaks(sessionId, inputs, opts)
}

// Per-turn lookup of a report's verdicts — the shape the trace tree renders break markers from.
export function cacheBreaksByTurn(report: CacheBreakReport | null): Map<number, CacheBreakTurn> {
  const m = new Map<number, CacheBreakTurn>()
  if (report) for (const t of report.turns) m.set(t.turn, t)
  return m
}

// Short human label for a break cause, used by the trace marker + the Cache tab.
export const CAUSE_LABEL: Record<CacheBreakCause, string> = {
  TOOLS_CHANGED: 'Tools changed', TOOLS_REORDERED: 'Tools reordered',
  SYSTEM_PROMPT_TIMESTAMP: 'System-prompt timestamp', MODEL_SWITCHED: 'Model switched',
  EFFORT_CHANGED: 'Effort changed', FAST_MODE: 'Fast mode toggled',
  MCP_SERVER_TOGGLE: 'MCP server toggled', PLUGINS_RELOADED: 'Plugins reloaded',
  SKILLS_RELOADED: 'Skills reloaded', PLUGIN_CHANGED: 'Plugin changed',
  ACCOUNT_SWITCHED: 'Account switched',
  TOOL_DENY: 'Tool denied', INJECTED_BLOCK_CHANGED: 'Injected block changed',
  COMPACTION: 'Compaction', UPGRADE: 'Upgrade', RESUME_AFTER_UPGRADE: 'Resume after upgrade',
  IDLE_TTL_EXPIRY: 'Idle TTL expiry', IDLE_TTL_PARTIAL_EXPIRY: 'Idle TTL partial expiry',
  UNATTRIBUTABLE: 'Unattributable cold write', UNKNOWN: 'Unknown',
}

// src/cli/reviewGateTriggers.ts — WHAT ARMS the review gate (TRDD-0E3W5C45).
//
// Owner directive 2026-09-08: arm only on (a) a code/architecture/.md proposal or (b) a true write
// or commit. The previous predicate — every assistant text block is work — livelocked idle turns:
// a heartbeat's mandated `janitor heartbeat` line armed it, every reply to the block re-armed it,
// and one session spent ~40 blocked turns and 5 review forks over zero edits and zero commits.
//
// FAIL CLOSED ON TARGETS. A command STRING cannot prove what a command writes (`> "$REPORT_FILE"`,
// `cd x && > y`). The question asked here is the decidable one — is every write target a LITERAL
// path under an ephemeral root? — and anything undecidable ARMS. A false arm costs one fork; a
// false release is an unreviewed write.
//
// FAIL OPEN ON COMMANDS THE TOKENIZER DOES NOT MODEL, and say so: a script's own writes
// (`uv run x.py`, `./deploy.sh`) are invisible, and an unspaced `cmd>file` is one word. The
// separator set below is the weakest link — a shape it does not split (review 2026-09-08 found
// newlines and `$(…)` missing, then `do`/`then`/`{` as segment heads, each of which silently
// released a `git commit` inside it) is a skipped review that announces nothing.
// ponytail: string classification, not effects. Upgrade path if script writes ever matter:
// fingerprint `git status --porcelain` + HEAD between consecutive Stops.

import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'

export type ArmCause = 'edit' | 'write-shaped command' | 'proposal text' | 'worker write' | 'decision'

/** THE PROPOSAL MARKER (owner order 2026-09-15). A text block is a proposal iff a line STARTS with
 *  `PROPOSAL FOR ACTION - PLEASE REVIEW` (bold or heading prefix allowed; any dash). Case-sensitive,
 *  exact words, so prose about the protocol never counts. A proposal that lacks this line is NOT a
 *  proposal to the gate and triggers nothing on Stop or SubagentStop — the marker is a self-report,
 *  the owner's chosen trade over an LLM classifier on every Stop. Fenced code does NOT arm: the
 *  harness style puts every command and every error dump in a fence, so a fence rule re-creates
 *  the idle-turn livelock one notch down. */
export const PROPOSAL_MARKER = 'PROPOSAL FOR ACTION - PLEASE REVIEW'
export const PROPOSAL_LINE = /^[ \t]*(?:\*\*|#{1,6}[ \t]*)?PROPOSAL FOR ACTION [-–—] PLEASE REVIEW\b/m
export const textArms = (text: string): boolean => PROPOSAL_LINE.test(text)

export interface Word { word: string; quoted: boolean }

/** Shell words, quotes honoured, nothing expanded. Command-position boundaries — `|` `||` `&&`
 *  `;` a lone `&`, a NEWLINE, `(` `)` and a backtick — become a `;` word so `a|b`, a multi-line
 *  command and `X=$(git commit)` all put their commands in command position. `>&` and `>|` stay
 *  glued so `2>&1` is one fd-dup word and a clobber redirect is not read as a pipe into its target
 *  (it was: `>| src/a` reported `redirect into |`). An escaped character is marked quoted: `\;`
 *  must not split, `\>` must not redirect. */
export function shellWords(cmd: string): Word[] {
  const out: Word[] = []
  let cur = ''
  let quoted = false
  let q: string | null = null
  const flush = (): void => { if (cur !== '' || quoted) out.push({ word: cur, quoted }); cur = ''; quoted = false }
  const sep = (w: string): void => { flush(); out.push({ word: w, quoted: false }) }
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]
    if (q !== null) { if (c === q) q = null; else cur += c; continue }
    if (c === '"' || c === "'") { q = c; quoted = true; continue }
    if (c === '\\' && i + 1 < cmd.length) { cur += cmd[++i]; quoted = true; continue }
    // `!quoted`: a `>` that arrived quoted or escaped (`echo "a>"| tee x`) ends the word too, and
    // gluing the pipe onto it would swallow `tee` out of command position (review 2026-09-08).
    if ((c === '&' || c === '|') && cur.endsWith('>') && !quoted) { cur += c; continue }
    if (c === '|' || c === '&') {
      if (cmd[i + 1] === c) { sep(c + c); i++ } else sep(c)
      continue
    }
    if (c === ';' || c === '\n' || c === '\r' || c === '(' || c === ')' || c === '`') { sep(';'); continue }
    if (/\s/.test(c)) { flush(); continue }
    cur += c
  }
  flush()
  return out
}


/** A heredoc BODY (`<<EOF` … terminator line) is data the shell writes to stdin, not shell
 *  words — a body line reading `git commit -m x` must not arm, and `>=` inside prose must not
 *  read as a redirect (`redirect into =` — the false positive this exists to fix). Everything
 *  from the end of the operator line up to (and including) the terminator line is dropped;
 *  the operator line itself is kept untouched so a same-line redirect (`cat <<EOF > /abs/f`)
 *  still classifies normally. `<<-` strips leading tabs off the terminator line per shell rules.
 *  Multiple heredocs in one command are each consumed in the order their operators appear; an
 *  unterminated heredoc treats everything after it as body (fail toward dropping data, since
 *  unexecuted body text cannot itself be a write). */
const HEREDOC_OP_RE = /<<(-)?\s*(?:'([^']*)'|"([^"]*)"|([^\s'"<>;|&]+))/g
/** A heredoc BODY (`<<EOF` … terminator line) is data the shell writes to stdin, not shell
 *  words — a body line reading `git commit -m x` must not arm, and `>=` inside prose must not
 *  read as a redirect (`redirect into =` — the false positive this exists to fix). Everything
 *  from the end of the operator line up to (and including) the terminator line is dropped;
 *  the operator line itself is kept untouched so a same-line redirect (`cat <<EOF > /abs/f`)
 *  still classifies normally. `<<-` strips leading tabs off the terminator line per shell rules.
 *  The terminator match trims trailing whitespace and a trailing `\r` before comparing, so
 *  `<<'EOF'`, a padded terminator line (`EOF `), and a CRLF-terminated one all still terminate —
 *  a byte-exact-only match hides everything after it as unparsed body (review 2026-09-13: 4 of 5
 *  heredoc shapes broke exactly this way and released a later `git commit` as body data).
 *  A `<<` sitting inside an already-open quote (`bash -c 'cat <<EOF...'`) is not a real operator
 *  in THIS pass — it belongs to the quoted argument the outer shell just carries verbatim — so
 *  it is skipped here; `segmentWriteReason` re-enters this same classifier on that argument's
 *  own text and sees the heredoc for real.
 *  Multiple heredocs in one command are each consumed in the order their operators appear.
 *  FAIL OPEN vs FAIL CLOSED is a per-CALLER choice (`failOpen`), because an unterminated heredoc
 *  is evidence we failed to PARSE it, not evidence the rest of the line is safe to drop: the
 *  classification pass needs `failOpen=true` — a `git commit` sitting past an unparsed heredoc
 *  must still arm — while the noisy redirect scan needs `failOpen=false`, dropping the unparsed
 *  region so leftover `>=`/`->` inside genuinely-unclosed document text can't false-positive a
 *  redirect (commit 74b24905's fix). */
export function stripHeredocBodies(cmd: string, failOpen: boolean): string {
  const quoted = new Uint8Array(cmd.length)
  {
    let q: string | null = null
    for (let i = 0; i < cmd.length; i++) {
      const c = cmd[i]
      if (q !== null) { quoted[i] = 1; if (c === q) q = null; continue }
      if (c === '"' || c === "'") { q = c; quoted[i] = 1; continue }
      if (c === '\\' && i + 1 < cmd.length) { quoted[i] = 1; quoted[i + 1] = 1; i++; continue }
    }
  }
  const lines = cmd.split('\n')
  const lineStart: number[] = []
  { let off = 0; for (const l of lines) { lineStart.push(off); off += l.length + 1 } }
  const kept: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const base = lineStart[i]
    kept.push(line)
    i++
    HEREDOC_OP_RE.lastIndex = 0
    let m: RegExpExecArray | null
    const delimiters: { delim: string; strip: boolean }[] = []
    while ((m = HEREDOC_OP_RE.exec(line)) !== null) {
      if (quoted[base + m.index]) continue // `<<` inside a quote — not a real operator here
      const delim = m[2] ?? m[3] ?? m[4]
      if (delim !== undefined) delimiters.push({ delim, strip: m[1] === '-' })
    }
    for (const { delim, strip } of delimiters) {
      let terminated = false
      let j = i
      while (j < lines.length) {
        const raw = lines[j]
        const bodyLine = (strip ? raw.replace(/^\t+/, '') : raw).replace(/\r$/, '').replace(/[ \t]+$/, '')
        j++
        if (bodyLine === delim) { terminated = true; break }
      }
      // On failure to terminate, `kept` already holds every EARLIER heredoc's body correctly
      // stripped (that stripping happened incrementally, before we ever reached this one) plus
      // this operator line itself. failOpen must extend that same prefix with the raw undecidable
      // tail (`lines.slice(i)`), never discard `kept` and fall back to the original untouched
      // `cmd` — doing so re-exposed an EARLIER, already-terminated heredoc's body as live shell
      // text to the classification pass, inflating its segment count relative to the redirect
      // pass (which still strips that earlier heredoc via `kept`) and desyncing the two passes'
      // segIdx counters enough to resolve a `$VAR` redirect against a STALE assignment — a real
      // write silently released (found by adversarial review of TRDD segidx-desync, 2026-09-13:
      // `S=/tmp/fake\ncat <<A\nx ; y ; z\nA\nS=/repo/real\ncat <<EOF > $S\nbody` resolved `$S` to
      // the stale `/tmp/fake` and returned null instead of arming).
      if (!terminated) return failOpen ? kept.concat(lines.slice(i)).join('\n') : kept.join('\n')
      i = j
    }
  }
  return kept.join('\n')
}

/** A LITERAL path under /dev/null, /tmp, /private/tmp, the macOS TMPDIR (/var/folders/xx/hash/T), or the project's gitignored `reports/`
 *  and `*_dev/` dirs (INSIDE them — the dir itself is not exempt, so `rm -rf reports_dev` arms).
 *  Anything the shell would expand fails closed. Relative paths resolve against the hook's cwd —
 *  the SESSION cwd, so `cd elsewhere && > x` resolves wrong and arms (by design), and a session
 *  opened inside a subdirectory exempts that subdirectory's own `reports/` (accepted). */
export function isEphemeralTarget(target: string, cwd: string): boolean {
  if (target === '' || /[$`~*?{}[\]]/.test(target)) {
    // `$$`/`$RANDOM` under a literal /tmp prefix are still decidable: both expand to DIGITS,
    // which cannot contain `/`, so they cannot escape the prefix — strip them and re-check the
    // remainder for any other shell metachar before resolving.
    if (/^\/(?:private\/)?tmp\//.test(target)) {
      const stripped = target.replace(/\$\$|\$RANDOM/g, '')
      if (!/[$`~*?{}[\]]/.test(stripped)) {
        const abs = path.resolve(cwd, stripped)
        if (abs.startsWith('/tmp/') || abs.startsWith('/private/tmp/')) return true
      }
    }
    return false
  }
  if (target === '/dev/null') return true
  const abs = path.resolve(cwd, target)
  if (abs.startsWith('/tmp/') || abs.startsWith('/private/tmp/')) return true
  // macOS TMPDIR (`/var/folders/<xx>/<hash>/T/`, also under /private): the same scratch as /tmp, and where `mktemp` and
  // `$TMPDIR` writes land on this platform (gh#22 decision (a)).
  if (/^\/(?:private\/)?var\/folders\/[^/]+\/[^/]+\/T\//.test(abs)) return true
  // TRDD-IB3SE3R5 (design_dev rule): a design_dev/ folder at ANY depth is gitignored scratch for drafts (`src/ui/design_dev/button-v2.css`), not only the top-level ones (which the [a-z]+_dev rule already covers).
  const rel = path.relative(cwd, abs)
  // Nested depth only for the review scanner (REVIEW_SCAN): the delegate gate and the review-loop gate keep their old answer there.
  return /^(reports|[a-z]+_dev)\//.test(rel) || (REVIEW_SCAN && /(^|\/)design_dev\//.test(rel))
}

/** A write target the classifier cannot resolve whose STATIC directory is nevertheless a literal ephemeral one, and
 *  whose dynamic part sits in the LAST path component only — a loop variable (`/tmp/x-$id.txt`), a `$(date +%s)` stamp
 *  (`reports_dev/x/$(date +%s).md`), a `$D/x-$i.txt` whose `$D` `resolve` already replaced by a same-command literal.
 *  gh#22; first written for declared-role workers (TRDD-QQ2XIIZ6, round-2 review amendment A), then opened to every
 *  caller because the same read-only diagnostic loops armed the gate for the main session: owner decision 2026-11-29
 *  (a) a literal exempt directory (isEphemeralTarget) exempts a name holding `$var`, `${var}` or `$(…)`; (b) a variable
 *  in a DIRECTORY component still arms; (c) a resolvable write outside the exempt roots (`src/a.ts`, `~/.claude` config
 *  and rules, any non-temp path outside the repository) still arms for every caller: it is reviewable work.
 *  Unresolvable = still holds `$` or a backtick after the same-command literal assignments were applied. Exempt only
 *  when (1) the text before the first `$` or backtick, cut at its last `/`, is a non-empty directory that is itself
 *  ephemeral (judged by isEphemeralTarget on a probe file inside it, after normalising `..`), and (2) the DYNAMIC
 *  remainder from that `$` or backtick holds no `/`, no `..` and no backslash.
 *  WHY a CONTENT rule (review of 668fc421): the danger is what the dynamic part can expand to, not its syntax. A
 *  `/` lets it climb or descend (the round-1 review's `$(printf ../src)/a.ts`); `..` as a whole name is the parent
 *  directory itself (`cp x "reports/$(printf ..)"` and `mv` write into the project root; `rm` itself refuses a
 *  trailing `..`); a backslash escape spells either without
 *  writing it (`'..\57src\57a.ts'`, `'\56\56'`). One rule covers `$(…)` and backtick spans alike, so a backtick
 *  stamp (`docs_dev/`date +%s`-r.md`) passes like `$(date +%s)` does. Only a QUOTED backtick span reaches here
 *  whole: shellWords treats an unquoted backtick as a command separator, so the target word ends AT the backtick
 *  and the span's text becomes its own segment — a gap for every caller (recorded on TRDD-QQ2XIIZ6).
 *  Accepted residual: a dynamic part whose OUTPUT is computed rather than spelled — an unassigned or runtime
 *  variable, a computed `X=$(…)`, a `for X in …` loop over a glob or `$(…)` (a literal loop is judged value by value, expandLoopVars), `$(cat f)`, `$(printf %s%s . .)` — can still
 *  expand to `..` or `../`. That is accepted on purpose: the review gate is a cost control, not a security boundary, and an
 *  exempt literal directory does NOT prove where the write lands. Never rely on this function to confine a write. */
export function isDynamicNameInEphemeralDir(target: string, cwd: string): boolean {
  const cut = target.search(/[$`]/)
  if (cut < 0) return false
  if (/[/\\]|\.\./.test(target.slice(cut))) return false
  const dir = target.slice(0, target.lastIndexOf('/', cut) + 1)
  if (dir === '' || /[~*?{}[\]]/.test(dir)) return false
  return isEphemeralTarget(path.join(dir, '_'), cwd)
}

/** gh#22: the targets a write target names when it holds `$v` / `${v}` of a `for v in <literal words>` loop recorded
 *  in `loops` (the map as of the target's segment): every combination of the loop values substituted, or null when no
 *  loop variable is named. An EMPTY array means too many combinations to judge (over 64), which the caller treats as
 *  armed, never as exempt. The substituted values are plain literals (the loop recorded no `$`, backtick or glob), so
 *  isEphemeralTarget resolves `..` and `/` in them instead of guessing: `for v in a ../../etc; do … > /tmp/x/$v` yields
 *  `/tmp/x/a` and `/tmp/x/../../etc`, and the second one escapes /tmp. */
function expandLoopVars(target: string, loops: Map<string, string[]> | undefined): string[] | null {
  if (loops === undefined || loops.size === 0) return null
  const names = new Set<string>()
  for (const m of target.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g)) {
    const name = m[1] ?? m[2]
    if (loops.has(name)) names.add(name)
  }
  if (names.size === 0) return null
  let results = [target]
  for (const name of names) {
    const ref = new RegExp(String.raw`\$\{${name}\}|\$${name}(?![A-Za-z0-9_])`, 'g')
    results = results.flatMap((t) => (loops.get(name) as string[]).map((v) => t.replace(ref, () => v)))
    if (results.length > 64) return []
  }
  return results
}

/** WHY: `(` is a shellWords separator, so an UNQUOTED `docs_dev/$(date +%s)-r.md` reaches the target checks as
 *  `docs_dev/$` — the substitution and everything after its `)` are out of sight, and that is exactly where the
 *  round-1 review's `$(printf ../src)/a.ts` puts its `/`, so isDynamicNameInEphemeralDir's no-`/` rule alone would pass
 *  it (TRDD-QQ2XIIZ6). For a target the tokenizer cut there (it ends in `$`), the RAW command must show EVERY
 *  `<target>(` as a flat substitution — no nested paren, quote, backslash or backtick — holding no `/`, then a word
 *  tail holding none, then the word's end; and neither may hold `..`, the content rule isDynamicNameInEphemeralDir cannot
 *  apply to text it never sees (`cp x reports/$(printf ..)` and `mv` write into the project root; `rm` itself
 *  refuses a trailing `..`). Anything else fails closed. */
export function isFlatCutSubstitution(cmd: string, target: string): boolean {
  const opens = cmd.split(`${target}(`).length - 1
  if (opens === 0) return false
  const esc = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const flat = new RegExp(`${esc}\\([^()'"\\\\\`/]*\\)[^\\s;&|<>()'"\\\\\`/]*(?=$|[\\s;&|<>()])`, 'g')
  const found = cmd.match(flat) ?? []
  return found.length === opens && found.every((m) => !m.includes('..', target.length))
}

/** The value a same-command `D=$(mktemp …)` records in commandWriteReasons' assignment map: not a path (mktemp's
 *  output is unknowable here, and on macOS it is under /var/folders, not /tmp), only a mark isMktempTarget reads. */
const MKTEMP: unique symbol = Symbol('mktemp')
const MKTEMP_FLAGS = String.raw`(?:[ \t]+(?:-[dq]{1,2}|-t[ \t]+[A-Za-z0-9._-]+))*`
/** `NAME=$(mktemp …)` where the shell certainly runs it in THIS shell: it STARTS a command (the command's start, a
 *  new line or a `;` before it) and ENDS one (the end, a new line, `;`, `&&` or `||` after it).
 *  WHY (round-2 review of d476914a): wherever the assignment may not take effect, D keeps the value it had before —
 *  empty, or one inherited from the environment — and `$D/<name>` then writes there. A prefix assignment
 *  (`D=$(mktemp -d) true` sets D for `true` only), a pipeline stage (`D=… | cat`, `x | D=…`), a backgrounded one
 *  (`D=… &`), a conditional branch (`x && D=…`, `x || D=…`) and a subshell opener (`( D=…`) therefore do not
 *  match; a subshell the assignment sits deeper inside is atTopLevel's job. */
const certainMktempAssignment = (name: string): RegExp =>
  new RegExp(String.raw`(?<=(?:^|[\n;])[ \t]*)${name}=("?)\$\(mktemp${MKTEMP_FLAGS}[ \t]*\)\1(?=[ \t]*(?:$|[\n;]|&&|\|\|))`, 'g')

/** Whether offset `at` of `text` is outside every subshell: no `(`, `$(` or backtick opened before it and not yet
 *  closed. An assignment inside one (`( a; D=$(mktemp -d); b ); cat > "$D/x"`) dies with it. Single quotes hide
 *  parens from the shell; whatever this count gets wrong (a `)` ending a `case` arm, a paren in double-quoted prose)
 *  leaves the depth non-zero, which fails closed. */
function atTopLevel(text: string, at: number): boolean {
  let depth = 0
  let tick = false
  let q: string | null = null
  for (let i = 0; i < at; i++) {
    const c = text[i]
    if (q === "'") { if (c === "'") q = null; continue }
    if (c === '\\') { i++; continue }
    if (c === "'" && q === null) q = c
    else if (c === '"') q = q === null ? '"' : null
    else if (c === '`') tick = !tick
    else if (c === '(') depth++
    else if (c === ')') depth--
  }
  return depth === 0 && !tick
}

/** Whether the assignment word `name=value` of a pure-assignment segment stores a fresh mktemp path.
 *  WHY (review of 668fc421): role forks write scratch as `D=$(mktemp -d); cat > "$D/x"`, which armed the gate
 *  because `$D` is unresolvable and has no static directory. Unquoted `D=$(mktemp -d)` reaches here cut as `D=$`
 *  (the `(` is a separator) with `mktemp` heading the NEXT segment; quoted `D="$(mktemp -d)"` arrives whole. Either
 *  way the command TEXT decides (heredoc bodies stripped: they are data, not shell), and it fails closed unless:
 *  - every mention of `name` is a certain top-level assignment (certainMktempAssignment, atTopLevel). A second
 *    assignment, `for D in`, `read D`, `D+=`, `export D`, or any `${D…}` other than a plain `${D}` (`${D:=/src}` and
 *    `${D=/src}` rebind an empty D; round-2 review of d476914a) disqualifies it;
 *  - every `mktemp` in the command is such an assignment, so a function or alias named mktemp defined in the command
 *    (`mktemp() { echo /x; }`), or a call this check does not model, disqualifies it;
 *  - only `-d`, `-q` and `-t <prefix>` are passed — never a template argument (one with no `/` is created in the
 *    cwd), `-p` or `--tmpdir`;
 *  - nothing in the command names TMPDIR, PATH, or zsh's `path` array (tied to PATH), which would move mktemp's
 *    directory or replace the command itself.
 *  Accepted residual, usable by a declared-role worker only: `eval` of an obfuscated name (`eval "$(printf
 *  '\104=…')"`); `source` or `.` of a file; an alias or function named mktemp, or a TMPDIR, set OUTSIDE the command
 *  (the shell profile, the agent's environment); and a failed `mktemp -q`, which leaves D empty — bounded by
 *  isMktempTarget's one-component rule to a name at the filesystem root. */
function isMktempAssignment(cmd: string, name: string, value: string, quoted: boolean, nextSeg: Word[] | undefined): boolean {
  const cutShape = value === '$' && !quoted && nextSeg?.[0]?.word === 'mktemp'
  const wholeShape = quoted && value.startsWith('$(mktemp')
  if (!cutShape && !wholeShape) return false
  if (/TMPDIR|(?<![A-Za-z0-9_])PATH(?![A-Za-z0-9_])|(?<![\w$/.-])path(?:\[[^\]]*\])?\+?=/.test(cmd)) return false
  const text = stripHeredocBodies(cmd, true)
  const certain = (re: RegExp): number => {
    let n = 0
    for (let m = re.exec(text); m !== null; m = re.exec(text)) if (atTopLevel(text, m.index)) n++
    return n
  }
  const assignments = certain(certainMktempAssignment(name))
  if (assignments === 0) return false
  if ((text.match(/(?<![\w-])mktemp(?![\w-])/g) ?? []).length !== certain(certainMktempAssignment('[A-Za-z_][A-Za-z0-9_]*'))) return false
  const bare = text.match(new RegExp(String.raw`(?<![\w$-])(?<!\$\{)${name}(?!\w)`, 'g')) ?? []
  const braced = text.match(new RegExp(String.raw`\$\{${name}(?![\w}])`, 'g')) ?? []
  return bare.length + braced.length === assignments
}

/** A write target `$D`, `${D}`, `$D/<name>` or `${D}/<name>` whose D holds MKTEMP at this segment, `<name>` ONE path
 *  component holding no `..`, backslash, `$`, backtick, glob or whitespace. One component is what keeps an EMPTY D
 *  harmless (round-2 review of d476914a): a failed mktemp turns `$D/<name>` into `/<name>` at the filesystem root,
 *  where `$D/Volumes/<proj>/src/a.ts` would have become a write into the project. A glob is refused for the same
 *  reason: `"$D"/*` would become `/*`. */
function isMktempTarget(target: string, assigned: Map<string, string | typeof MKTEMP> | undefined): boolean {
  const m = /^(?:\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*))(?:\/([^/]+))?$/.exec(target)
  if (m === null || assigned?.get(m[1] ?? m[2]) !== MKTEMP) return false
  return m[3] === undefined || !/\.\.|[\\$`*?[\]{}~\s]/.test(m[3])
}
// Exported as arrays so the tests can LOOP them: a hand-picked sample left most members untested
// (review 2026-09-08), and an untested alternation is one a refactor can drop unnoticed.
export const GIT_WRITE_SUBCOMMANDS = ['commit', 'push', 'pull', 'mv', 'rm', 'am', 'apply', 'checkout',
  'switch', 'restore', 'reset', 'rebase', 'merge', 'cherry-pick', 'revert', 'stash', 'clean', 'worktree']
export const GH_MUTATING_VERBS = ['create', 'comment', 'edit', 'review', 'merge', 'close', 'reopen', 'delete',
  'ready', 'lock', 'unlock', 'fork', 'checkout', 'upload', 'set', 'remove', 'run', 'rerun', 'cancel', 'sync',
  'transfer', 'rename', 'archive']
export const PKG_WRITE_VERBS = ['add', 'remove', 'uninstall', 'rm', 'un', 'link', 'unlink', 'publish', 'version']
const GIT_WRITE = new Set(GIT_WRITE_SUBCOMMANDS)
const GH_MUTATING = new Set(GH_MUTATING_VERBS)
const PKG_WRITE = new Set(PKG_WRITE_VERBS)

// ── TRDD-IB3SE3R5 (significance rule B2): the CHORE class — what the turn did is routine upkeep, not reviewable work ──
// WHY: the owner ruled (2026-11-29) that installing a tool, running a check without acting on its result, and the
// janitor's own scripts are not worth a full-context review fork. Only the commands this classifier used to ARM on
// need code here: a global install (`npm i -g x`, `pnpm add -g x`, `cargo install x`) fell into the `install <pkg>`
// branch and armed. Everything else listed as a chore (brew/uv tool/pipx install, `claude plugin install|update`, a
// check binary, the named janitor scripts) was already null, and the tests pin that it stays so.
// A fix flag turns a check into a write (`eslint --fix`, `ruff --fix`, `cargo clippy --fix`): matched as EXACT
// tokens, never a substring and never a bare `-w` for every command (`grep -w`, `wc -w` are reads; `--fix-dry-run`
// writes nothing). Package-script runners (`pnpm lint`, `npm run lint`) are NOT chores: only a direct check binary is.
const CHECK_BINARIES = new Set(['ubs', 'eslint', 'ruff', 'tsc', 'shellcheck', 'trufflehog', 'gitleaks', 'secrets-shield'])
const FIX_FLAG = /^(--fix(=.*)?|--fix-only|--unsafe-fixes|--write|-w)$/
const GLOBAL_FLAG = /^(-g|--global|--location=global)$/

/** The first argument that is not an option (`-x`, `--x`) or a cargo `+toolchain`, skipping the value of the few options that
 *  precede the verb (`--location global`, `--prefix dir`, `--dir dir`, `-C dir`). */
function firstVerb(args: string[]): string {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (/^(--location|--prefix|--dir|-C)$/.test(a)) { i++; continue }
    if (a.startsWith('-') || a.startsWith('+')) continue
    return a
  }
  return ''
}

/** The fix flag among the arguments before a bare `--` (after it they belong to the wrapped tool), or null. */
function fixFlag(args: string[]): string | null {
  for (const a of args) {
    if (a === '--') return null
    if (FIX_FLAG.test(a)) return a
  }
  return null
}

/** A global tool install: `npm|pnpm|bun install|i|add -g`, `yarn global add`, `cargo install`. A PROJECT dependency change stays work. */
function isGlobalToolInstall(base: string, args: string[]): boolean {
  if (base === 'cargo') return firstVerb(args) === 'install'
  if (!/^(npm|pnpm|yarn|bun)$/.test(base)) return false
  const verb = firstVerb(args)
  if (base === 'yarn' && verb === 'global') return /^(add|install)$/.test(args[args.indexOf('global') + 1] ?? '')
  const global = args.some((a, n) => GLOBAL_FLAG.test(a) || (a === '--location' && args[n + 1] === 'global'))
  return global && /^(install|i|add)$/.test(verb)
}

/** `'chore'` (never work), a work reason (a check run with a fix flag), or null (not a chore or a check at all). */
function choreOrFixReason(base: string, args: string[]): 'chore' | string | null {
  if (isGlobalToolInstall(base, args)) return 'chore'
  if (base === 'tsc') return args.includes('--noEmit') ? 'chore' : null // a plain `tsc` emits files (not a check); `-w` there is watch mode, not a fix
  const flag = fixFlag(args)
  if (CHECK_BINARIES.has(base)) return flag === null ? 'chore' : `${base} ${flag}`
  if (base === 'cargo' && firstVerb(args) === 'clippy') return flag === null ? 'chore' : `cargo clippy ${flag}`
  return null
}

// TRDD-IB3SE3R5 amendment (2): a script under an installed plugin's cache or data folder is NOT exempt from the publish test. The
// named janitor scripts (dispatcher-stub.py, arm_prepare.py, arm_record.py, reload_trigger.py, resume_trigger.py,
// safe_delete.py) stay chores because nothing classifies them as work; any OTHER plugin script is classified as before
// (not work) UNLESS it is named publish or carries push/publish in its argv: then it is work. The match is on the TEXT
// (a `$CLAUDE_PLUGIN_ROOT` or `~/.claude/plugins/{cache,data}/` word), so an unresolvable path fails toward review.
const PLUGIN_SCRIPT_RE = /(?:^|\/)\.claude\/plugins\/(?:cache|data)\/|\$\{?CLAUDE_PLUGIN_(?:ROOT|DATA)\}?/
const PUBLISH_WORD_RE = /(?:^|[^A-Za-z])(?:push|publish)(?:[^A-Za-z]|$)/i
function pluginScriptPublishReason(base: string, args: string[]): string | null {
  const words = [base, ...args]
  const at = words.findIndex((w) => PLUGIN_SCRIPT_RE.test(w))
  if (at < 0) return null
  const name = path.basename(words[at])
  if (/publish/i.test(name) || words.some((w, n) => n !== at && PUBLISH_WORD_RE.test(w))) return `plugin script ${name} (publish)`
  return null
}

/** memgrep verbs still accepted under their pre-rename names (`memgrep --help`: "was: new-page / add-atom / edit / migrate — still works this release"); each writes a page. */
const MEMGREP_LEGACY_WRITE = new Set(['new-page', 'add-atom', 'edit', 'migrate'])

// Flags of `gh api` that take a separate value: the token after one is that value, never the endpoint.
// Checked against `gh api --help` on 2026-11-29; its boolean flags (--include, --paginate, --silent, --slurp,
// --verbose, --allow-escape-sequences) are left out on purpose, so the endpoint after one is still found.
const GH_API_VALUE_FLAGS = new Set(['-X', '--method', '-f', '-F', '--field', '--raw-field', '-H', '--header', '--input', '-q', '--jq', '-t', '--template', '--hostname', '--cache', '-p', '--preview'])
// gh api picks its METHOD from the flags when none is given. `gh api --help` (read 2026-11-29):
// "The default HTTP request method is GET normally and POST if any parameters were added". So an
// explicit method decides (`-X GET` / `--method=GET` is a read, any other method a write), and with
// no method a parameter flag (-f, -F, --field, --raw-field, attached or spaced) or a body from
// --input makes the call a POST, i.e. a write. The rule this replaces classed every call without a
// method as a read, which let `gh api repos/o/r/issues -f title=x` (an issue create) pass as a read
// (TRDD-1ZVRZGF1). gh#23 itself had asked for that half ("no method with only -f/-F" as a read),
// which contradicts the documented gh default. GraphQL is a POST for every query, so for the
// `graphql` endpoint only a `mutation` in the arguments, or a body the gate cannot read (--input,
// or a field read from a file with `=@`), or a query field with a substitution, a backtick, or a dollar sign that does not start a name or that follows a name character, anywhere in its value, or a value made only of shell variables and spaces, counts as a write. This also writes a GraphQL string that holds such characters.
function ghApiIsMutating(args: string[]): boolean {
  let hasParams = false
  let hasInput = false
  let method: string | undefined
  let endpoint: string | undefined
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    // The LAST method flag wins, as in gh's flag parser: `-X GET ... -X DELETE` is a DELETE.
    // A trailing `-X` with no value keeps the method seen before it (gh itself rejects that call).
    // A single-dash token is read one letter at a time: the first letter other than i takes the rest of the token as its value, or else the next argument, so -tXGET is -t with the value XGET and not a method.
    const sf = shortFlagOf(a)
    if (sf !== undefined) {
      const value = sf.rest !== '' ? sf.rest.replace(/^=/, '') : args[i + 1]
      if (sf.letter === 'X' && value !== undefined) method = value
      if (sf.letter === 'f' || sf.letter === 'F') hasParams = true
      if (sf.rest === '') i++
      continue
    }
    if (a === '--method') { if (args[i + 1] !== undefined) method = args[i + 1] }
    else if (a.startsWith('--method=')) method = a.slice('--method='.length)
    if (a === '--input' || a.startsWith('--input=')) hasInput = true
    else if (a === '--field' || a === '--raw-field' || /^--(field|raw-field)=/.test(a)) hasParams = true
    if (GH_API_VALUE_FLAGS.has(a)) i++
    else if (endpoint === undefined && !a.startsWith('-')) endpoint = a
  }
  if (method !== undefined) return !/^get$/i.test(method)
  if (!hasParams && !hasInput) return false
  // THE ENDPOINT decides graphql, not any argument: `args.includes('graphql')` sent a REST write whose flag
  // value was the word graphql (`-f title=x --jq graphql`) down the graphql branch, where it passed as a read.
  // A query the gate cannot read counts as a write, as --input and =@ do: a shell substitution, a backtick, a dollar sign not followed by a name or preceded by one, or a query made only of shell variables and spaces. A backtick cut by the word splitter is not seen here.
  if (endpoint === 'graphql' && args.some((a) => /^(-i*[fF]=?|--(raw-field|field)=)?query=/.test(a) && /[$](?![A-Za-z_])|[A-Za-z0-9_][$]|`|query=(?:[ ]|[$][A-Za-z_][A-Za-z0-9_]*)*$/.test(a))) return true
  if (endpoint === 'graphql') return hasInput || args.some((a) => /\bmutation\b/.test(a) || /=@/.test(a))
  return true
}

// The short flag a single-dash token names, and the rest of that token: -if x is f with an empty rest (its value is the next argument), -tXGET is t with the rest XGET.
// -i is the only boolean short flag of gh api, so the first other letter after it is the flag.
function shortFlagOf(a: string): { letter: string; rest: string } | undefined {
  if (!a.startsWith('-') || a.startsWith('--')) return undefined
  for (let k = 1; k < a.length; k++) {
    if (a[k] === 'i') continue
    return /[A-Za-z]/.test(a[k]) ? { letter: a[k], rest: a.slice(k + 1) } : undefined
  }
  return undefined
}
// Prefix words that are not the command: wrappers, and the shell keywords that head a compound
// body or condition (`for …; do git commit; done` put `do` in command position and released the
// commit; `if git commit; then` and `while ! git push` did the same one review later).
const WRAPPERS = /^(sudo|env|time|nohup|nice|caffeinate|exec|command|xargs|if|while|until|!|do|then|else|elif|\{|\})$/
const SHELLS = /^(bash|sh|zsh|dash|ksh)$/
export const ALL_ARGS_ARE_TARGETS = ['tee', 'rm', 'touch', 'unlink']
export const LAST_ARG_IS_TARGET = ['cp', 'mv', 'rsync', 'ln', 'install']
// A redirect operator, attached or bare (`>file`/`>`), fd dups included (`2>&1`) — used to strip
// redirect words out of a segment's ARGUMENTS before classification. `cargo install --list
// 2>/dev/null` must not count `2>/dev/null` as a second package name (review 2026-09-09).
const REDIRECT_WORD_RE = /^\d*(?:>\||>>?|<{1,3})/
// Only a segment where EVERY word is `NAME=value` is a real shell assignment prefix — `export
// S=x`, `local S=x`, `declare S=x` are each a two-word segment whose first word (`export`/
// `local`/`declare`) fails this test, so they are deliberately NOT collected (fail closed:
// their effective value is unmodelled, so a use of `$S` after them must stay undecidable).
const ASSIGNMENT_RE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/
/** Resolves a word that is `$NAME`/`${NAME}`, optionally followed by `/suffix`, to a same-command
 *  literal assignment recorded STRICTLY BEFORE `segIdx` (shell semantics: `$S` expands before a
 *  same-segment prefix assignment applies — `S=/tmp/b tee "$S"` reads the OLD value of S, and an
 *  assignment only takes effect for LATER segments). Any other shape (`$(mktemp)`, `${NAME:-x}`,
 *  a name with no recorded literal) is returned unchanged and arms. */
type Resolve = (word: string, segIdx: number) => string
/** Whether a write target is exempt: `isEphemeralTarget` after `resolve`, or a dynamic LAST path component under a literal
 *  ephemeral directory (isDynamicNameInEphemeralDir, gh#22), or — for a declared-role worker only — a same-command
 *  `$(mktemp …)` directory (isMktempTarget). Built once per command in commandWriteReasons and threaded to every target check, so
 *  the redirect pass, the tee/rm/cp targets and the fastedit file-first target all judge alike (TRDD-QQ2XIIZ6). */
type Scratch = (target: string, segIdx: number, removal?: boolean) => boolean

// TRDD-J2K6IM4R: `fastedit multi-edit --help` armed the gate — argparse prints help and exits
// before ANY subcommand handler runs, so nothing is written, yet the classifier only looked at
// the write-verb SET and never at whether that verb's own argv asked for help. A STANDALONE
// -h/--help token (its preceding token not itself an option — an option's value could
// legitimately be the literal string "--help", e.g. `--snippet '--help'`, so that shape must
// still arm, conservatively) cancels ONLY the CLI-verb arm for that segment; a redirect/tee in
// the same segment still arms via the separate, unconditional redirect pass in
// `commandWriteReason`, and scanning stops at a bare `--` (end-of-options) because after it
// --help is positional DATA and the handler still runs. Exempt ONLY the two CLIs verified clean
// of any write-verb hyphen-swallowing positional or non-help -h remap (card evidence,
// 2026-09-23 second review): fastedit (argparse, src/fastedit/cli.py) and memgrep (clap,
// Cargo.toml). tldr has no write verb to exempt. trddgrep's hand-rolled parser (no
// argparse/clap) lets `--help` land as a literal field VALUE on `set <id> <field> --help` — a
// real write — so it is deliberately EXCLUDED from this rule, not merely unlisted.
function hasStandaloneHelp(args: string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--') return false
    if ((args[i] === '-h' || args[i] === '--help') && !(args[i - 1] ?? '').startsWith('-')) return true
  }
  return false
}

/** Ends the reason of every armed removal (rm, unlink, rmdir): the owner decision of 2026-11-29 to delete through the janitor safe-delete. */
const SAFE_DELETE_HINT = ' (use the janitor safe-delete: recoverable)'
/** `via` names the launcher (`xargs`, `find -exec`) when the targets are not in this segment's text. */
function segmentWriteReason(base: string, args: string[], via: string | null, cwd: string, scratch: Scratch, segIdx: number): string | null {
  const flagless = args.filter((a) => !a.startsWith('-'))
  const deployOrDesign = deployOrDesignVerbWriteReason(base, args, scratch, segIdx)
  if (deployOrDesign !== null) return deployOrDesign
  // TRDD-IB3SE3R5: a plugin script named publish (or carrying push/publish) is work; a global install or a check run
  // without a fix flag is a chore and never work; a check run WITH a fix flag is work. See the CHORE class above.
  const pluginPublish = pluginScriptPublishReason(base, args)
  if (pluginPublish !== null) return pluginPublish
  // prrd-edit.py is the PRRD's own write script: work, and (in commandActions) class design.
  if ([base, ...args].some((w) => path.basename(w) === 'prrd-edit.py')) return 'prrd-edit.py'
  const chore = choreOrFixReason(base, args)
  // A global install is a chore ONLY for the review scanner (REVIEW_SCAN): the delegate gate and the review-loop gate keep their old answer (an install is a write there).
  if (chore !== null && (chore !== 'chore' || REVIEW_SCAN)) return chore === 'chore' ? null : chore
  if (base === 'git') {
    let j = 0 // skip global options; `-C dir` / `-c k=v` / `--git-dir x` take a value
    while (j < args.length && args[j].startsWith('-')) j += /^(-C|-c|--git-dir|--work-tree)$/.test(args[j]) ? 2 : 1
    const sub = args[j] ?? ''
    if (!GIT_WRITE.has(sub)) return null
    if ((sub === 'stash' || sub === 'worktree') && /^(list|show)$/.test(args[j + 1] ?? '')) return null
    return `git ${sub}`
  }
  if (base === 'gh') {
    if (args[0] === 'api') return ghApiIsMutating(args) ? 'gh api (mutating)' : null
    return GH_MUTATING.has(args[1] ?? '') ? `gh ${args[0]} ${args[1]}` : null
  }
  // A shell given a command STRING runs it; classify the string, not the shell. Quoting hid
  // `bash -c 'git commit'` from the segmenter (review 2026-09-08).
  if (SHELLS.test(base)) {
    const c = args.indexOf('-c')
    return c >= 0 && args[c + 1] !== undefined ? commandWriteReason(args[c + 1], cwd) : null
  }
  if (base === 'eval') return commandWriteReason(args.join(' '), cwd)
  if (base === 'sed' && args.some((a) => /^(-[a-zA-Z]*i|--in-place)/.test(a))) return 'sed -i'
  // Any switch cluster that reaches `i`: `-lpi` / `-0777pi` / `-wpi` edit in place just like `-pi`.
  // `w` (warnings) is a no-argument cluster letter too, so `-wpi -e ...` was missed. Only the
  // no-argument cluster letters may precede it, so `-Ilib` / `-Mbigint` stay reads.
  if (base === 'perl' && args.some((a) => /^-[lnpaw0-9]*i/.test(a))) return 'perl -i'
  if (/^(npm|pnpm|yarn|bun|cargo|uv)$/.test(base)) {
    const sub = args[0] ?? ''
    if (PKG_WRITE.has(sub)) return `${base} ${sub}`
    return /^(install|i)$/.test(sub) && flagless.length > 1 ? `${base} install <pkg>` : null
  }
  if (base === 'agentlenspro' && !args.includes('--dry-run') && args.some((a) => a === 'setup' || /^--(un)?install-/.test(a))) return 'agentlenspro config write'
  // TRDD-IB3SE3R5: every `*-mem-*` verb writes a page EXCEPT the read aliases `recall-mem-topic` / `recall-mem-atom` (`memgrep --help` lists them under READ), which the old `-mem-` test armed on; the pre-rename names (new-page, add-atom, edit, migrate) still write.
  // `memgrep lint` in EVERY form (even --apply-fixes) is a CHORE, not work (owner, 2026-11-29: 'maintainance chores and formatting fixes'): the memory rules require it after every memory edit and its autofixes are formatting. It falls through to null here and is a chore in commandActions (isChoreSegment). The other memgrep write verbs stay work.
  if (base === 'memgrep' && ((/-mem-/.test(args[0] ?? '') && !/^recall-mem-/.test(args[0])) || MEMGREP_LEGACY_WRITE.has(args[0] ?? ''))) return hasStandaloneHelp(args) ? null : `memgrep ${args[0]}`
  // `find -exec <cmd>` runs <cmd> once per hit and `-delete` unlinks the hits: both are writes
  // the command word `find` hides (review 2026-09-08 — `find . -exec rm {} \;` released).
  // EVERY `-exec`, each through the wrapper walk: `-exec ls {} \; -exec rm {} \;` and
  // `-exec sudo rm` both released when only the first one's next word was classified.
  if (base === 'find') {
    if (args.includes('-delete')) return 'find -delete'
    for (let e = 0; e < args.length; e++) {
      if (!/^-(exec|execdir|ok|okdir)$/.test(args[e])) continue
      const r = classifyCommand(args.slice(e + 1).map((word) => ({ word, quoted: false })), 'find -exec', cwd, scratch, segIdx)
      if (r !== null) return r
    }
    return null
  }
  // Owner decision 2026-11-29 (see `judge`): rm, unlink and rmdir are all removals, judged by the one rule there (a literal
  // path strictly inside an exempt directory, else armed). The reason names the janitor's safe-delete, which moves the
  // files into `.trashcan/` and is recoverable. `rmdir` joined the rm path: a literal `rmdir src/x` now arms like `rm`.
  const removal = base === 'rm' || base === 'unlink' || base === 'rmdir'
  if (removal || ALL_ARGS_ARE_TARGETS.includes(base) || LAST_ARG_IS_TARGET.includes(base)) {
    if (via !== null) return `${base} via ${via} (targets unknown)` + (removal ? SAFE_DELETE_HINT : '')
    const targets = removal || ALL_ARGS_ARE_TARGETS.includes(base) ? flagless : flagless.slice(-1)
    // `scratch` resolves a same-command literal `$VAR` target to its recorded value before the
    // ephemeral check; the reported message still names the original text (`t`), not the value.
    const bad = targets.find((t) => !scratch(t, segIdx, removal))
    if (bad === undefined) return null
    return removal ? `${base} ${bad}${SAFE_DELETE_HINT}` : `${base} ${bad}`
  }
  return null
}

/** The command word of one segment (after wrappers, env assignments and a wrapper's own
 *  options), classified. A quoted word in command position is not a command. */
function classifyCommand(words: Word[], via: string | null, cwd: string, scratch: Scratch, segIdx: number): string | null {
  let i = 0
  let inWrapper = false
  while (i < words.length && !words[i].quoted) {
    const w = words[i].word
    if (WRAPPERS.test(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      inWrapper = WRAPPERS.test(w)
      if (w === 'xargs') via = 'xargs'
    } else if (inWrapper && (w.startsWith('-') || w === '{}')) {
      // a wrapper's own option (`xargs -0 rm`, `xargs -I {} rm {}`) — `-0` was taken as the
      // command and released the rm. Only xargs's short value-taking options skip their SEPARATE
      // value (`xargs -n 1 rm`); never generically — `sudo -n` takes none, and a generic skip
      // would eat the command. Long forms (`--max-args 1`) and other wrappers' values
      // (`sudo -u x cmd`, `nice -n 10 cmd`) are still taken as the command: unmodelled, fail-open.
      if (via === 'xargs' && /^-[nPLIEdsa]$/.test(w)) i++
    } else break
    i++
  }
  if (i >= words.length || words[i].quoted) return null
  return segmentWriteReason(path.basename(words[i].word), words.slice(i + 1).map((w) => w.word), via, cwd, scratch, segIdx)
}

/** Why a shell command is a write, or null when its text shows only reads. Each segment's
 *  command word (after wrappers and env assignments) FIRST, then redirects anywhere (`>`, `>>`,
 *  `>|`, attached or spaced; `2>&1`/`>&2` are fd dups, not files) — in that order so a heredoc
 *  commit whose body holds a bare `>` is reported as the commit it is, not as a redirect. */
export function commandWriteReason(cmd: string, cwd: string): string | null {
  return commandWriteReasons(cmd, cwd)[0] ?? null
}


// ── TRDD-IB3SE3R5: the review scanner's own view of a command ──
// WHY: `commandWriteReason` also feeds the delegate gate (a Fable/Opus main may not run write-shaped commands) and the review-loop gate. The owner's
// ruling that a global install, a build and a test run are CHORES is about whether a turn deserves a REVIEW, not about who may run them, so those two
// answers stay as they were for every other caller. The scanner (toolUseWork, commandActions) calls this variant, which sets REVIEW_SCAN around the
// classification (synchronous, so a nested bash -c / eval / find -exec string sees it too). Everything else new in this card (fix flags, plugin publish
// scripts, memgrep legacy verbs, init, prrd-edit.py, the recall-mem-* read aliases) is a plain classification change and applies to every caller.
let REVIEW_SCAN = false
function inReviewScan<T>(run: () => T): T {
  const prev = REVIEW_SCAN
  REVIEW_SCAN = true
  try { return run() } finally { REVIEW_SCAN = prev }
}
export function reviewWriteReason(cmd: string, cwd: string): string | null {
  return inReviewScan(() => commandWriteReason(cmd, cwd))
}
export function reviewWriteReasons(cmd: string, cwd: string, opts: { roleScratch?: boolean } = {}): string[] {
  return inReviewScan(() => commandWriteReasons(cmd, cwd, opts))
}

/** Every reason a shell command is a write, in the order the segment pass then the redirect pass
 *  finds them ([] when its text shows only reads). The worker path needs every segment's reason:
 *  a card record chained before a real write must not hide that write.
 *  `opts.roleScratch`: the caller verified the writer declared a ROLE (reviewGate's workerDeclaredRole), so an
 *  UNRESOLVABLE target holding only a `$mktemp` directory variable is that role's scratch (isMktempTarget); every other dynamic-name rule applies to all callers (isDynamicNameInEphemeralDir, gh#22). */
export function commandWriteReasons(cmd: string, cwd: string, opts: { roleScratch?: boolean } = {}): string[] {
  // shortcut: a bash -c / eval string contributes only its first reason, upgrade if workers start chaining inside one
  const reasons: string[] = []
  // `words` drives CLASSIFICATION (does this contain a `git commit`-shaped write?) and must
  // fail OPEN on a heredoc we can't parse — losing the command text would hide a real write.
  const words = shellWords(stripHeredocBodies(cmd, true))
  // Segments used for CLASSIFICATION only: separator words split them, and every unquoted
  // redirect word is dropped (its attached operand with it; a BARE operator's separate spaced
  // operand is dropped too) so a redirect never counts as a command argument. `words` itself is
  // left untouched — the redirect pass below still walks it to find real write targets.
  const segments: Word[][] = [[]]
  for (let idx = 0; idx < words.length; idx++) {
    const w = words[idx]
    if (!w.quoted && /^(\||\|\||&&|;|&)$/.test(w.word)) { segments.push([]); continue }
    if (!w.quoted) {
      const m = REDIRECT_WORD_RE.exec(w.word)
      if (m !== null) {
        if (w.word.slice(m[0].length) === '') idx++ // bare operator: its spaced operand isn't an argument either
        continue
      }
    }
    segments[segments.length - 1].push(w)
  }

  // Same-command literal `VAR=value` assignments resolve a later `$VAR`/`${VAR}` write target —
  // but only POSITIONALLY: the shell expands `$VAR` at the point of use BEFORE a same-segment
  // prefix assignment applies (`S=/tmp/b tee "$S"` reads the OLD value), and an assignment takes
  // effect only for segments AFTER the one that defines it. A segment counts as a real
  // assignment prefix only when EVERY one of its words is `NAME=value` (a pure-assignment
  // segment like `S=/tmp/a;` or `S=/tmp/a &&`) — one with a command after the assignment words
  // (`S=/tmp/b tee …`) records nothing, because that VAR is not yet set for anything in THIS
  // segment. `cumulative[i]` is the literal map as of the START of segment `i` (segments
  // 0..i-1 applied); a later reassignment whose value is not itself a plain literal deletes the
  // entry rather than keeping the stale value, so it still fails closed. The one non-literal value
  // recorded is MKTEMP, for a `D=$(mktemp …)` (isMktempAssignment): it never resolves to a path, and
  // only a declared-role worker's `$D` / `$D/<name>` target may use it (isMktempTarget).
  const cumulative: Map<string, string | typeof MKTEMP>[] = [new Map()]
  // gh#22: `for NAME in <literal words>` records its values, positionally like `cumulative`, so a write target naming
  // the loop variable can be judged value by value (expandLoopVars) instead of guessed. Only a word list with no
  // `$`, backtick, `~`, glob or brace is literal; anything else records nothing. The loop variable also drops its
  // `cumulative` literal: inside the loop `$NAME` is the loop's value, not an earlier `NAME=/tmp/x` (before gh#22
  // `D=/tmp/x; for D in src; do > $D/f; done` resolved `$D` to the stale /tmp/x and released a write into src).
  const loopValues: Map<string, string[]>[] = [new Map()]
  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k]
    const next = new Map(cumulative[cumulative.length - 1])
    const nextLoops = new Map(loopValues[loopValues.length - 1])
    if (seg.every((w) => ASSIGNMENT_RE.test(w.word))) {
      seg.forEach((w, j) => {
        const m = ASSIGNMENT_RE.exec(w.word) as RegExpExecArray
        nextLoops.delete(m[1])
        if (!/[$`~*?{}[\]]/.test(m[2])) next.set(m[1], m[2])
        else if (isMktempAssignment(cmd, m[1], m[2], w.quoted, j === seg.length - 1 ? segments[k + 1] : undefined)) next.set(m[1], MKTEMP)
        else next.delete(m[1])
      })
    } else if (!seg[0].quoted && seg[0].word === 'for' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(seg[1]?.word ?? '') && seg[2]?.word === 'in') {
      const name = seg[1].word
      const values = seg.slice(3)
      next.delete(name)
      if (values.length > 0 && values.every((w) => !/[$`~*?{}[\]]/.test(w.word))) nextLoops.set(name, values.map((w) => w.word))
      else nextLoops.delete(name)
    }
    cumulative.push(next)
    loopValues.push(nextLoops)
  }
  // WHY: `$SP/file` (a scratchpad redirect) blocked a session three times on 2026-10-09, so the suffix
  // must resolve too; isEphemeralTarget still judges the joined path, so `$SP/../..` still arms.
  const resolve: Resolve = (word, segIdx) => {
    const m = /^(?:\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*))(\/.*)?$/.exec(word)
    if (m === null) return word
    const value = cumulative[segIdx]?.get(m[1] ?? m[2])
    return typeof value === 'string' ? value + (m[3] ?? '') : word
  }

  // WHY (gh#22, TRDD-QQ2XIIZ6): every write target is judged here, after `resolve`, for EVERY caller and every verb that
  // takes a target (redirect, tee, cp, mv, touch, `fastedit create|edit`). The review gate is a COST CONTROL, not a
  // security boundary: a false arm costs one full-context review fork over read-only diagnostics, and a false release
  // skips one review. So a target passes when it is a literal ephemeral path (isEphemeralTarget), or when only its LAST
  // path component is dynamic and the directory before it is a literal ephemeral one (isDynamicNameInEphemeralDir; when
  // the tokenizer cut a `$(`, isFlatCutSubstitution too). That lets `D=/tmp/o; … > $D/x-$i.txt` and
  // `> reports_dev/x/$(date +%s).md` through: before gh#22 the `$` made every such target undecidable and armed the gate.
  // That exemption does NOT prove where the write lands: a file-name variable can expand to `../x` and leave the
  // directory. It is kept on purpose; nobody should read it as a boundary.
  // Where the variable is a `for v in a b c` loop variable whose values are all literal in the same command, nothing
  // is guessed: each value is substituted and EVERY resulting target is judged (loopValues, expandLoopVars), so
  // `for v in a ../../etc; do … > /tmp/x/$v; done` arms. A loop over `$(…)`, a glob or a brace list records no values and
  // falls back to the file-name rule above.
  // A variable in a DIRECTORY component still arms unless `resolve` or a literal loop substituted it. Everything else
  // outside the repository (`~/.claude` config and rules, any non-temp path) arms too, because those writes are
  // reviewable work, not scratch. Only a declared-role worker (opts.roleScratch, reviewGate's workerDeclaredRole)
  // additionally passes a `$D` / `$D/<name>` target whose D holds a same-command `$(mktemp …)` (isMktempTarget).
  // WHY (owner decision 2026-11-29, gh#22): "just use janitor safe delete". A delete through the janitor's safe-delete
  // (`uv run .../safe_delete.py <paths>` or `/janitor-safe-delete`) moves the files into `.trashcan/` and is recoverable, so
  // agents use it and the gate stops pattern-matching the shell shapes of `rm`. Three review rounds each found another
  // bypass of the pattern approach (an expansion that collapses onto its directory, an exempt root spelled four ways, a
  // glob after an expansion), because the danger of a removal is what the target expands to, which text cannot prove.
  // RULE for a REMOVAL (rm, unlink, rmdir; `removal` is set by segmentWriteReason): after `resolve` and the literal-loop
  // expansion, it is released ONLY when the target is a literal path (no `$` except `$$`, backtick, `*`, `?` or `[`) strictly INSIDE an
  // exempt directory (isEphemeralTarget; the exempt root itself is not inside, so `rm -rf reports_dev` and `rm -rf /tmp/`
  // arm). Every other spelling arms, for every caller, with a reason that points at the safe-delete. The one release kept
  // is a declared-role worker's own same-command `$(mktemp -d)` directory (isMktempTarget): a throwaway it created itself.
  // The dynamic-name release above (isDynamicNameInEphemeralDir) stays for every NON-removal verb, where a bare-directory
  // target fails or does nothing.
  const judge = (r: string, raw: string, segIdx: number, removal: boolean): boolean => {
    if (removal) {
      // `$$` always expands to the shell's pid (digits, never empty), so `rm -f /tmp/x.$$` cannot collapse onto /tmp. `$RANDOM`
      // is NOT exempt: dash and POSIX sh leave it empty, and `rm -rf /tmp/$RANDOM` would then delete all of /tmp.
      if (r !== '/dev/null' && !/[$`*?[]/.test(r.replace(/\$\$/g, '0')) && isEphemeralTarget(r, cwd)) return true
      return opts.roleScratch === true && isMktempTarget(raw, cumulative[segIdx])
    }
    if (isEphemeralTarget(r, cwd)) return true
    if (isDynamicNameInEphemeralDir(r, cwd) && (!r.endsWith('$') || isFlatCutSubstitution(cmd, raw))) return true
    if (opts.roleScratch !== true) return false
    return isMktempTarget(raw, cumulative[segIdx])
  }
  const scratch: Scratch = (target, segIdx, removal = false) => {
    const r = resolve(target, segIdx)
    const expanded = expandLoopVars(r, loopValues[segIdx])
    if (expanded === null) return judge(r, target, segIdx, removal)
    return expanded.length > 0 && expanded.every((t) => judge(t, target, segIdx, removal))
  }
  for (let idx = 0; idx < segments.length; idx++) {
    const reason = classifyCommand(segments[idx], null, cwd, scratch, idx)
    if (reason !== null) reasons.push(reason)
  }
  // The redirect scan is the noisy pass (any bare `>` anywhere counts), so it takes the FAIL
  // CLOSED strip instead: an unterminated heredoc has its unparsed region dropped rather than
  // scanned, so leftover `>=`/`->` inside genuinely-unclosed document text can't false-positive
  // a redirect (the false positive commit 74b24905 fixed). `segIdx` counts the same separator
  // words the segment builder split on, so it names the same segment as the classification pass
  // in the common (terminated-heredoc) case where `redirectWords` and `words` agree; they can
  // diverge only on a genuinely unterminated heredoc, where `resolve` falls back to the raw word
  // via its own out-of-range guard. Sole other divergence: a bare operator whose operand is
  // itself a separator (`> ; foo`) — the builder swallows it as the operand. Harmless: this pass
  // takes `;` as the redirect TARGET first and arms before it can count the `;` as a separator —
  // unless cwd is under /tmp, where the count diverges unobservably (nothing later reads the
  // snapshot) on a command the shell rejects as a syntax error anyway.
  const redirectWords = shellWords(stripHeredocBodies(cmd, false))
  let segIdx = 0
  for (let i = 0; i < redirectWords.length; i++) {
    if (!redirectWords[i].quoted && /^(\||\|\||&&|;|&)$/.test(redirectWords[i].word)) { segIdx++; continue }
    if (redirectWords[i].quoted) continue
    const m = /^\d*(?:>\||>>?)(.*)$/.exec(redirectWords[i].word)
    if (!m || m[1].startsWith('&')) continue
    const target = m[1] !== '' ? m[1] : (redirectWords[i + 1]?.word ?? '')
    if (!scratch(target, segIdx)) reasons.push(`redirect into ${target || '(no target)'}`)
  }
  return reasons
}


// ── D7 (STAGE 1): additional write-shaped verbs + script-runner classification ─────────────────
// fastedit/trddgrep/prrdgrep/specgrep write verbs and the deploy commands this project actually
// runs were missing from commandWriteReason; folded here as its own predicate so
// `commandWriteReason`'s existing per-segment loop can call it alongside the existing verbs
// without widening `segmentWriteReason`'s own branch list.
const FASTEDIT_WRITE_VERBS = new Set([
  'edit', 'multi-edit', 'batch-edit', 'create', 'duplicate', 'split', 'join',
  'delete', 'move', 'rename', 'rename-all', 'move-to-file', 'undo',
])

// WHY: only these verbs write the file named by their first positional, so only they may exempt an
// ephemeral target. A duplicate/join/split source or a move/rename symbol in /tmp says nothing about the write.
const FASTEDIT_FILE_FIRST_VERBS = new Set(['create', 'edit', 'batch-edit', 'delete', 'undo'])
const TRDDGREP_WRITE_VERBS = new Set(['new', 'set', 'append', 'check-box', 'move', 'edit', 'fix'])

/** D7: fastedit / trddgrep / prrdgrep / specgrep write verbs, and the deploy commands
 *  (`node esbuild.js`, `pnpm|npm run package|compile|watch|local`, `agentlenspro server start|stop|restart`). Builds (`node esbuild.js`, `pnpm|npm run
 *  package|compile`) are chores for the REVIEW SCANNER only (reviewWriteReason, TRDD-IB3SE3R5); every other caller still sees them as writes. */
function deployOrDesignVerbWriteReason(base: string, args: string[], scratch: Scratch, segIdx: number): string | null {
  if (base === 'fastedit') {
    const sub = args[0] ?? ''
    if (!FASTEDIT_WRITE_VERBS.has(sub)) return null
    if (hasStandaloneHelp(args)) return null
    // WHY: a file-first write into reports/, *_dev/ or /tmp is scratch, not work. Only the first positional
    // counts, and one after a flag arms (`--content-file /tmp/c src/new.ts`: /tmp/c is that flag's value).
    // The target is judged by `scratch` (TRDD-QQ2XIIZ6), like every redirect and tee target: a same-command literal
    // `$VAR` resolves first, and a dynamic LAST path component under a literal ephemeral dir passes (gh#22).
    const k = args.findIndex((a, n) => n > 0 && !a.startsWith('-'))
    if (FASTEDIT_FILE_FIRST_VERBS.has(sub) && k > 0 && !args[k - 1].startsWith('-') && scratch(args[k], segIdx)) return null
    return `fastedit ${sub}`
  }
  if (base === 'trddgrep') {
    let j = 0
    while (args[j] === '--design-dir') j += 2
    const sub = args[j] ?? ''
    if (sub === 'index-verify') return args.includes('--repair') ? 'trddgrep index-verify --repair' : null
    return TRDDGREP_WRITE_VERBS.has(sub) ? `trddgrep ${sub}` : null
  }
  if (base === 'prrdgrep' || base === 'specgrep') {
    let j = 0
    while (args[j] === '--design-dir') j += 2
    // TRDD-IB3SE3R5 (design-folder rule): `init` creates the corpus, which is a write like `edit`.
    return /^(edit|init)$/.test(args[j] ?? '') ? `${base} ${args[j]}` : null
  }
  // TRDD-IB3SE3R5: `node esbuild.js` is a build, a chore (owner examples, 2026-11-29): it writes build outputs only, which are not a reviewable diff.
  if (base === 'node' && path.basename(args[0] ?? '') === 'esbuild.js') return REVIEW_SCAN ? null : 'node esbuild.js'
  if (/^(pnpm|npm)$/.test(base)) {
    let j = 0
    // (c): `--dir <path>` / `--prefix <path>` precede the verb (`pnpm --dir x run y`, `npm --prefix x run y`).
    if (args[j] === '--dir' || args[j] === '--prefix') j += 2
    if (args[j] !== 'run') return null
    // TRDD-IB3SE3R5 (owner examples, 2026-11-29): a build is a chore, never work by itself, so `package` and `compile` (and
    // `check-types`, `compile-tests`, `test*`, which were never listed) no longer arm. `watch` and `local` stay work: they start a long-running process, not a build.
    const script = args[j + 1] ?? ''
    return (REVIEW_SCAN ? /^(watch|local)$/ : /^(package|compile|watch|local)$/).test(script) ? `${base} run ${script}` : null
  }
  if (base === 'agentlenspro' && args[0] === 'server' && /^(start|stop|restart)$/.test(args[1] ?? '')) {
    return `agentlenspro server ${args[1]}`
  }
  return null
}

/** Script-file paths under an INSTALLED plugin's own cache/data dirs (e.g. the janitor's
 *  dispatcher stub) are exempt from the runner check — writing INTO those directories is itself
 *  gated, so running a file the plugin shipped there is not a fresh write surface. */
function isPluginCacheOrDataScript(word: string, cwd: string): boolean {
  if (word === '' || /[$`~*?{}[\]]/.test(word)) return false
  const abs = path.resolve(cwd, word)
  // A3: resolve symlinks and `..` before comparing — an escaping symlink or a `../` traversal
  // out of the plugin dirs must NOT be exempt. `realpathSync` throws on a nonexistent path,
  // which fails CLOSED (not exempt).
  let real: string
  try { real = fs.realpathSync(abs) } catch { return false }
  const cache = path.join(os.homedir(), '.claude', 'plugins', 'cache')
  const data = path.join(os.homedir(), '.claude', 'plugins', 'data')
  const realCache = (() => { try { return fs.realpathSync(cache) } catch { return cache } })()
  const realData = (() => { try { return fs.realpathSync(data) } catch { return data } })()
  return [realCache, realData].some((d) => real === d || real.startsWith(d + path.sep))
}

const RUNNER_SINGLE_WORD = new Set(['deno', 'bun', 'ruby', 'php', 'make', 'tsx', 'ts-node', 'npx', 'uvx', 'node'])
const PY_RUNNER_RE = /^python[0-9.]*$/
const SHELL_RUNNER = new Set(['sh', 'bash', 'zsh'])
const PKG_RUNNER_BASE = new Set(['pnpm', 'npm', 'yarn'])
const PKG_RUNNER_VERBS = new Set(['run', 'exec', 'dlx'])
const INLINE_CODE_FLAG_RE = /^(-c|--command|-e|--eval)$/

/** D7 (script runners). Write-shaped like the verbs above — a runner can execute arbitrary
 *  written code — but roled forks MAY run them (measuring needs tests). Fails CLOSED on inline
 *  code (`-c`/`-e`/stdin/heredoc): a plugin-cache exemption is for a known SCRIPT FILE the
 *  plugin shipped, never for code text the caller supplies inline. */
export function scriptRunnerReason(cmd: string, cwd: string): string | null {
  const words = shellWords(stripHeredocBodies(cmd, true))
  let i = 0
  while (i < words.length && !words[i].quoted
    && (WRAPPERS.test(words[i].word) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i].word))) i++
  if (i >= words.length || words[i].quoted) return null
  const rawBase = words[i].word
  const base = path.basename(rawBase)
  const args = words.slice(i + 1)
  // Flagless candidates: a QUOTED word can still be a real script path (`uv run "/a b/x.py"`), so
  // quoting alone must not exclude it — only a literal `-` prefix does (checked on the unquoted
  // text, which is fine: a quoted argument's first character was never a real `-` flag anyway).
  const flaglessOf = (ws: typeof args): string[] => ws.filter((a) => !a.word.startsWith('-')).map((a) => a.word)
  const flagless = flaglessOf(args)
  const hasInline = args.some((a) => !a.quoted && INLINE_CODE_FLAG_RE.test(a.word))

  let isRunner = false
  let scriptArg: string | undefined
  if (PY_RUNNER_RE.test(base) || RUNNER_SINGLE_WORD.has(base)) { isRunner = true; scriptArg = flagless[0] }
  else if (base === 'uv' && args[0]?.word === 'run') { isRunner = true; scriptArg = flaglessOf(args.slice(1))[0] }
  else if (PKG_RUNNER_BASE.has(base) && PKG_RUNNER_VERBS.has(args[0]?.word ?? '')) { isRunner = true }
  else if (base === 'cargo' && /^(run|test|build)$/.test(args[0]?.word ?? '')) { isRunner = true }
  else if (base === 'go' && args[0]?.word === 'run') { isRunner = true; scriptArg = flaglessOf(args.slice(1))[0] }
  else if (SHELL_RUNNER.has(base) && flagless.length > 0) { isRunner = true; scriptArg = flagless[0] }
  else if (rawBase.startsWith('./') || path.isAbsolute(rawBase)) { isRunner = true; scriptArg = rawBase }

  if (!isRunner) return null
  if (hasInline) return `${base} (inline code)`
  if (scriptArg !== undefined && isPluginCacheOrDataScript(scriptArg, cwd)) return null
  return `${base} (script runner)`
}

/** A write target never gated, whatever tool asks for it: the existing ephemeral roots
 *  (`isEphemeralTarget`) plus `~/.claude/plans/` — MOVED here from `delegateGate.ts`
 *  (`isPlanningArtefact`, D3) so both the delegate gate and the review-loop gate share one
 *  definition; behaviour is unchanged. */
export function isNeverGatedTarget(file: string, cwd: string): boolean {
  if (isEphemeralTarget(file, cwd)) return true
  if (file === '' || /[$`~*?{}[\]]/.test(file)) return false
  const abs = path.resolve(cwd, file)
  const plansDir = path.join(os.homedir(), '.claude', 'plans')
  return abs === plansDir || abs.startsWith(plansDir + path.sep)
}


/** The scanner's view of isNeverGatedTarget (REVIEW_SCAN set: nested design_dev/ is scratch). TRDD-IB3SE3R5. */
export function reviewNeverGatedTarget(file: string, cwd: string): boolean {
  return inReviewScan(() => isNeverGatedTarget(file, cwd))
}


// ── Moved from the Stop/SubagentStop gate module (coordinator directive, stage 1) so the new
// pure review-loop module can import the sentinel without creating an import cycle once stage 2
// wires it in. The Stop/SubagentStop gate now imports these three names from here instead.

/** The sentinel an agent emits when it CANNOT spawn a reviewer — the only exit from either gate
 *  that does not require spawning one. ONE definition serves both gates deliberately: two copies
 *  would drift, and an agent that learned the phrase from one gate's message would be wedged by
 *  the other. Must be the FIRST thing in a text block (anchor rationale at each read site), and
 *  must carry a reason — so "I can't" is a statement someone can act on, not a magic word. The
 *  reason is never parsed; requiring it is what stops the phrase becoming a reflex. */
export const NO_REVIEW_SENTINEL = 'REVIEW-GATE: NO REVIEW POSSIBLE'

/** Canonical example reasons, shared between the block-message prose and the sentinel-floor test
 *  (`isNoReviewSentinel`) so the two can never drift apart — a message that offers an example the
 *  predicate itself would reject wedges the very agent it is telling how to exit. */
export const NO_REVIEW_SENTINEL_EXAMPLES = ['rate-limited', 'at a depth limit', 'tool denied'] as const

/** Does this text block open with the sentinel AND carry a reason? Written as a predicate rather
 *  than one regex because the regex form was WRONG in a way that read fine: with an optional
 *  separator class, `^\s*SENTINEL\s*[—:-]?\s*\S.{2,}` backtracks — it declines to consume the
 *  em-dash as the separator and counts it as the reason's first character instead, so a bare
 *  `SENTINEL — ab` satisfied the "≥3 characters of reason" rule with a dash and two letters.
 *  Caught by the test that asserts a reasonless sentinel does NOT release; a stricter-looking
 *  pattern that silently accepts the empty case is exactly the shape this gate cannot afford.
 *
 *  ANCHORED at the start of the trimmed block: a fork REVIEWING this gate quotes the sentinel in
 *  its findings, and a substring test would let that quotation release the agent under review.
 *  Nothing is stripped first, so `> SENTINEL` and `# SENTINEL` correctly fail — stripping the
 *  marker would be the very smuggling the anchor exists to stop. */
export function isNoReviewSentinel(text: string): boolean {
  const t = text.replace(/^\s+/, '')
  if (!t.startsWith(NO_REVIEW_SENTINEL)) return false
  const [firstLine, ...tail] = t.slice(NO_REVIEW_SENTINEL.length).split('\n')
  // NOTHING may follow the reason line: prose in a SEPARATE block re-arms the gate positionally
  // (its own index sets `lastWork`), but prose on a LATER LINE OF THE SAME block carries no index
  // of its own and cannot re-arm anything — constraining only `split('\n')[0]` therefore released
  // sentinel-then-entire-essay.
  if (tail.some((line) => line.trim() !== '')) return false
  // Any of — : - is accepted as the separator (an agent told to write an em-dash types a hyphen
  // often enough that keying the escape on punctuation would re-wedge an agent that obeyed in
  // substance). The reason itself must survive stripping them and be at least 8 characters — a
  // bound picked so every example NO_REVIEW_SENTINEL_EXAMPLES offers passes it, while a token
  // like "foo" does not.
  const reason = firstLine.replace(/^[\s—:-]+/, '').trim()
  return reason.length >= 8
}

// ── Record writes after a review (TRDD-9YWTNFU8) ─────────────────────────────────────────────────
// 17 of 38 audited review forks reviewed nothing but the note recording the previous review, in chains
// of 6 to 9. Writing down what a review found, on the card that review was about, is not new work, so
// it does not arm. This RELAXES coverage, so exactly two shapes qualify and any doubt returns null.

const SEGMENT_SEPARATOR_RE = /^(\||\|\||&&|;|&)$/
/** The folders a record write may touch: the TRDD lifecycle folders and the project memory. */
const CARD_DIRS = ['design/tasks/', 'design/proposals/', 'design/archived/', '.claude/project/memory/']
const isWord = (w: Word | undefined, s: string): boolean => w !== undefined && !w.quoted && w.word === s

/** A literal path a record write may touch: no shell metacharacter, no `..` segment, inside CARD_DIRS. */
function isCardPath(p: string, cwd: string): boolean {
  if (p === '' || /[$`~*?{}[\]]/.test(p) || p.split('/').includes('..')) return false
  const rel = path.relative(cwd, path.resolve(cwd, p))
  return CARD_DIRS.some((d) => rel.startsWith(d))
}

/** The paths of a git commit argument list, or null. Before --, the ONLY words accepted are -m <value>, -F <value>, -q and --quiet: an ALLOWLIST, because a denylist grows one flag at a time and every option it misses either widens the commit (-a, --fixup, --amend, --include) or skips the repo's hooks (--no-verify skips the pre-commit identity check). Paths must follow --, and each must be a card path. */
function commitPaths(args: string[], cwd: string): string[] | null {
  const dd = args.indexOf('--')
  if (dd < 0 || dd === args.length - 1) return null
  const flags = args.slice(0, dd)
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === '-m' || flags[i] === '-F') {
      i++
      if (i >= flags.length) return null
    } else if (flags[i] !== '-q' && flags[i] !== '--quiet') return null
  }
  const paths = args.slice(dd + 1)
  return paths.every((p) => isCardPath(p, cwd)) ? paths : null
}

/** [NAME=value …] trddgrep [--design-dir <dir>]… append <card-id> …, as one segment; or null. Every --design-dir must name THIS project's design/ folder, because an append into another corpus is a write the gate would release unreviewed. A --design-dir after the id is refused whether quoted or not: the shell strips quotes before trddgrep reads its argv. */
function trddAppend(words: Word[], cwd: string): { kind: 'append'; id: string } | null {
  const ownDesign = path.resolve(cwd, 'design')
  let k = 0
  while (k < words.length && !words[k].quoted && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[k].word)) k++
  if (!isWord(words[k], 'trddgrep')) return null
  for (k++; isWord(words[k], '--design-dir'); k += 2) {
    const dir = words[k + 1]
    if (dir === undefined || path.resolve(cwd, dir.word) !== ownDesign) return null
  }
  if (!isWord(words[k], 'append')) return null
  const m = /^(?:TRDD-)?([A-Za-z0-9]{8})$/.exec(words[k + 1]?.word ?? '')
  if (m === null) return null
  if (words.slice(k + 2).some((w) => w.word === '--design-dir' || w.word.startsWith('--design-dir='))) return null
  return { kind: 'append', id: m[1].toUpperCase() }
}

/** The record a command makes, or null. Exactly two shapes qualify:
 *  (append) one `trddgrep append <card-id> …` segment;
 *  (commit) `git commit … -- <card paths>`, or `git add <card paths> && git commit … -- <the same paths>`.
 *  Anything else, or any doubt, returns null: the command arms the gate as it always did. */
export function recordWrite(cmd: string, cwd: string): { kind: 'append'; id: string } | { kind: 'commit' } | null {
  const words = shellWords(stripHeredocBodies(cmd, true))
  // A redirect writes wherever its target says, so an unquoted `<` or `>` is a doubt even when glued to a
  // word (`line>src/x` stays one word to shellWords). A `$` or backtick expands at run time, and
  // `"$(rm -rf src)"` stays one quoted word to shellWords, so either is a doubt too.
  if (words.some((w) => (!w.quoted && /[<>]/.test(w.word)) || /[$`]/.test(w.word))) return null
  const seps: number[] = []
  words.forEach((w, i) => { if (!w.quoted && SEGMENT_SEPARATOR_RE.test(w.word)) seps.push(i) })
  if (seps.length === 0) {
    const append = trddAppend(words, cwd)
    if (append !== null) return append
    const isCommit = isWord(words[0], 'git') && isWord(words[1], 'commit') && commitPaths(words.slice(2).map((w) => w.word), cwd) !== null
    return isCommit ? { kind: 'commit' } : null
  }
  // `git add <paths> && git commit …`: exactly one `&&`, and nothing else in the command.
  if (seps.length !== 1 || !isWord(words[seps[0]], '&&')) return null
  const before = words.slice(0, seps[0])
  const after = words.slice(seps[0] + 1)
  if (!isWord(before[0], 'git') || !isWord(before[1], 'add') || !isWord(after[0], 'git') || !isWord(after[1], 'commit')) return null
  const adds = before.slice(2).map((w) => w.word)
  const paths = commitPaths(after.slice(2).map((w) => w.word), cwd)
  // Each add must be a path the commit names: `git add x && git commit` would commit the whole index, so
  // files staged earlier would ride along, while `git commit -- <paths>` commits only those paths.
  return adds.length > 0 && paths !== null && adds.every((a) => paths.includes(a)) ? { kind: 'commit' } : null
}


// ── TRDD-IB3SE3R5 (significance rule B3): the DECISION class — a tool_use that changes the world outside the file/command classifier ──
// WHY: a turn that only answers, reads, or runs a chore needs no adversarial review, but a turn whose action is a
// choice — spawning an agent, messaging another agent (a SendMessage that grants a permission), scheduling, publishing,
// or calling any MCP tool that is not plainly a read — does. The class is INVERTED on purpose (owner ruling, amendment
// 1): every tool_use is a decision unless it is on the short read-only list below, so a NEW tool is reviewed by default
// and nobody has to remember to add it. Bash and the file editors are NOT judged here: `commandWriteReason` /
// `toolUseWork` already decide whether they are work, and a decision flag on top would turn every scratch write or
// `git status` into a review. A refused or denied call never ran and is skipped by the caller before this is asked.
// `Skill` is read-only on purpose (B4): it only loads instructions, and whatever the skill then does arrives as its own
// tool_use blocks, judged one by one; counting the load itself would make every predefined-procedure turn a decision.
// AskUserQuestion is NOT listed: its answer steers what follows, so it counts as a decision.
// TodoWrite, TaskCreate, TaskUpdate and TaskList are session bookkeeping (owner follow-up, card deliverable 3): they change no file and decide nothing. ExitPlanMode and Monitor stay decisions.
const READ_ONLY_TOOLS = new Set(['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'LSP', 'ListAgents', 'CronList', 'Skill', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList'])
const FILE_OR_COMMAND_TOOLS = new Set(['Bash', 'Edit', 'Write', 'NotebookEdit'])
const READ_ONLY_AGENT_TYPES = new Set(['explore', 'plan'])
const READ_NAME_TOKENS = new Set(['search', 'get', 'list', 'read', 'find', 'browse'])
// A name that says both (`get_and_delete`) is a write: whole tokens, so `forget`, `target` or `thread_post` never read as `get`/`post`.
const WRITE_NAME_TOKENS = new Set(['create', 'update', 'delete', 'remove', 'write', 'set', 'post', 'send', 'publish', 'edit', 'add', 'put', 'reply', 'resolve', 'merge', 'close', 'run', 'exec', 'execute', 'commit', 'push', 'reset', 'clear', 'drop', 'save', 'upload', 'apply', 'install', 'start', 'stop', 'kill', 'trigger', 'schedule', 'cancel', 'move', 'rename', 'approve', 'reject', 'grant'])
const nameTokens = (s: string): string[] => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
const saysReadOnly = (s: string): boolean => { const t = nameTokens(s); return t.some((x) => READ_NAME_TOKENS.has(x)) && !t.some((x) => WRITE_NAME_TOKENS.has(x)) }

/** Why a tool_use is a DECISION (a short label for the verdict's `decisionReasons`), or null when it is not one. */
export function decisionReason(b: { name?: unknown; input?: object }): string | null {
  const name = typeof b.name === 'string' ? b.name : ''
  // TaskCreate / TaskUpdate are bookkeeping UNLESS the call sets an owner or assignee: that hands work to another agent, a delegation, so a decision.
  if (name === 'TaskCreate' || name === 'TaskUpdate') {
    const input = (b.input ?? {}) as Record<string, unknown>
    const who = [input.owner, input.assignee, input.assigned_to].find((v) => typeof v === 'string' && v.trim() !== '')
    return who === undefined ? null : `${name} owner=${String(who).trim()}`
  }
  if (name === '' || FILE_OR_COMMAND_TOOLS.has(name) || READ_ONLY_TOOLS.has(name)) return null
  const input = (b.input ?? {}) as Record<string, unknown>
  if (name === 'Agent' || name === 'Task') {
    const type = String(input.subagent_type ?? '').trim()
    return READ_ONLY_AGENT_TYPES.has(type.toLowerCase()) ? null : `${name} ${type || 'general-purpose'}`
  }
  // The input schema of these two is not known here, so an action that is not plainly a read (or a missing one) is a decision.
  if (name === 'ArtifactData' || name === 'ArtifactComments') {
    const action = String(input.action ?? '')
    return saysReadOnly(action) ? null : `${name} ${action || '(no action)'}`
  }
  if (name.startsWith('mcp__')) return saysReadOnly(name.slice(name.lastIndexOf('__') + 2)) ? null : name
  return name
}


// ── TRDD-IB3SE3R5 R1: the ACTIONS of a turn — one entry per consequential action, for the mod's repeat check ──
// WHY: the mod skips a turn as a repeat only when EVERY consequential action matches one it already saw PASS a review, and that needs
// the actions as data: the tool, the argv with its real paths/refs/ids/values (a different card, column or path is a different
// action, so nothing but timestamps and temp-file names is normalized away), the target, and a class. Read-only commands are not actions.
// The classes (precedence destructive > design > outward > work > chore): destructive = rm, git reset --hard, git branch -D, git clean,
// git checkout -- <path>, safe-delete, any --force/-f flag on git push or on a delete command; design = a write into a design/ tree (never a chore);
// outward = leaves the machine (git push, publish/release, a mutating gh call); work = the existing write classifier; chore = routine upkeep
// (installs, checks, builds, test runs, plugin load/update, the named janitor scripts); decision = any other non-read-only tool_use (decisionReason).
// draft = a write under a design_dev/ folder (gitignored drafts): never work, never a decision.
export type ActionClass = 'work' | 'decision' | 'chore' | 'outward' | 'destructive' | 'design' | 'draft'
export interface GateActionTarget { path?: string; card?: string; field?: string; value?: string }
export interface GateAction { tool: string; argv: string[]; target: GateActionTarget | null; class: ActionClass }

const TIMESTAMP_RES = [/\d{8}_\d{6}[+-]\d{4}/g, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, /\b1\d{9,12}\b/g]
const TEMP_PATH_RE = /(?:\/private)?\/(?:tmp|var\/folders)\/[^\s'"]*|\$\{?TMPDIR\}?\/[^\s'"]*/g
const ARGV_VALUE_MAX = 300
/** The ONLY normalization of an argv word: timestamps -> `<ts>`, temp-file paths -> `<tmp>`, and a length cap (a free-text value stays comparable, not unbounded). */
function normalizeArg(s: string): string {
  let out = s.replace(TEMP_PATH_RE, '<tmp>')
  for (const re of TIMESTAMP_RES) out = out.replace(re, '<ts>')
  return out.length > ARGV_VALUE_MAX ? out.slice(0, ARGV_VALUE_MAX) + '…' : out
}

/** The segments of a command (separators split, redirect words dropped), as `commandWriteReasons` builds them for classification. */
function commandSegments(cmd: string): Word[][] {
  const words = shellWords(stripHeredocBodies(cmd, true))
  const segments: Word[][] = [[]]
  for (let idx = 0; idx < words.length; idx++) {
    const w = words[idx]
    if (!w.quoted && /^(\||\|\||&&|;|&)$/.test(w.word)) { segments.push([]); continue }
    if (!w.quoted) {
      const m = REDIRECT_WORD_RE.exec(w.word)
      if (m !== null) { if (w.word.slice(m[0].length) === '') idx++; continue }
    }
    segments[segments.length - 1].push(w)
  }
  return segments.filter((s) => s.length > 0)
}

/** The command word and its arguments, after wrappers, env assignments and a wrapper's own options. */
function segmentHead(words: Word[]): { base: string; args: string[] } | null {
  let i = 0
  let inWrapper = false
  while (i < words.length && !words[i].quoted) {
    const w = words[i].word
    if (WRAPPERS.test(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) inWrapper = WRAPPERS.test(w)
    else if (inWrapper && (w.startsWith('-') || w === '{}')) { /* a wrapper option */ } else break
    i++
  }
  if (i >= words.length || words[i].quoted) return null
  return { base: path.basename(words[i].word), args: words.slice(i + 1).map((w) => w.word) }
}

const FORCE_FLAG = /^(--force(-with-lease(=.*)?)?|-f)$/
const JANITOR_CHORE_SCRIPTS = new Set(['dispatcher-stub.py', 'arm_prepare.py', 'arm_record.py', 'reload_trigger.py', 'resume_trigger.py', 'safe_delete.py'])

/** Why a segment is DESTRUCTIVE, or null. A removal whose targets are all ephemeral (/tmp, reports_dev, ...) is not consequential. */
function destructiveReason(base: string, args: string[], cwd: string): string | null {
  const flagless = args.filter((a) => !a.startsWith('-'))
  if (base === 'rm' || base === 'unlink' || base === 'rmdir') return flagless.some((t) => !isEphemeralTarget(t, cwd)) ? base : null
  if (base === 'safe-delete' || args.some((a) => JANITOR_SAFE_DELETE_RE.test(a)) || JANITOR_SAFE_DELETE_RE.test(base)) return 'safe-delete'
  if (base === 'git') {
    let j = 0
    while (j < args.length && args[j].startsWith('-')) j += /^(-C|-c|--git-dir|--work-tree)$/.test(args[j]) ? 2 : 1
    const sub = args[j] ?? ''
    const rest = args.slice(j + 1)
    if (sub === 'reset' && rest.includes('--hard')) return 'git reset --hard'
    if (sub === 'clean') return 'git clean'
    if (sub === 'checkout' && rest.includes('--')) return 'git checkout -- <path>'
    if (sub === 'branch' && rest.some((a) => a === '-D' || (/^(-d|--delete)$/.test(a) && rest.some((f) => FORCE_FLAG.test(f))))) return 'git branch -D'
    if (sub === 'push' && rest.some((a) => FORCE_FLAG.test(a) || a === '--delete' || /^\+?:/.test(a) || a.startsWith('+'))) return 'git push --force'
  }
  if (base === 'find' && args.includes('-delete')) return 'find -delete'
  if (base === 'gh' && ((args[0] === 'api' && args.some((a, n) => /^(-X|--method)$/.test(a) && /^delete$/i.test(args[n + 1] ?? ''))) || args[1] === 'delete')) return `gh ${args[0]} delete`
  // any other delete command carrying a force flag (`foo delete --force`, `foo rm -f x`)
  if (args.some((a) => FORCE_FLAG.test(a)) && args.some((a) => /^(delete|del|rm|remove)$/.test(a))) return `${base} delete --force`
  return null
}
const JANITOR_SAFE_DELETE_RE = /(^|\/)safe[_-]delete(\.py)?$/

const BUILD_OR_TEST_SCRIPT_RE = /^(test|compile|package|check-types|compile-tests)(:|$)/
/** Routine upkeep (the CHORE class): global installs, checks without a fix flag, builds, test runs, plugin load/update, the named janitor scripts. */
function isChoreSegment(words: string[], base: string, args: string[]): boolean {
  if (choreOrFixReason(base, args) === 'chore') return true
  if (words.some((w) => JANITOR_CHORE_SCRIPTS.has(path.basename(w)))) return true
  const verb = firstVerb(args)
  if (base === 'claude') return args[0] === 'plugin' || args[0] === 'plugins'
  // TRDD-IB3SE3R5: memgrep lint (any form) is a chore; owner 2026-11-29 lists formatting fixes as chores.
  if (base === 'memgrep') return args[0] === 'lint'
  if (base === 'brew') return /^(install|upgrade|update|reinstall)$/.test(verb)
  if (base === 'pipx') return verb === 'install'
  if (base === 'uv') return verb === 'tool' && args.includes('install')
  if (/^(npm|pnpm|yarn|bun)$/.test(base)) return verb === 'test' || (verb === 'run' && BUILD_OR_TEST_SCRIPT_RE.test(args[args.indexOf('run') + 1] ?? ''))
  if (base === 'npx') return args[0] === 'mocha'
  if (base === 'cargo') return verb === 'test' || verb === 'build'
  if (base === 'go') return verb === 'test'
  if (base === 'node') return path.basename(args[0] ?? '') === 'esbuild.js'
  return base === 'pytest' || base === 'mocha' || base === 'tsc'
}

/** `trddgrep` write verbs name a card: its id (TRDD- prefix dropped, upper-cased), the field and the new value. */
function trddgrepTarget(args: string[]): GateActionTarget | null {
  let j = 0
  while (args[j] === '--design-dir') j += 2
  const sub = args[j] ?? ''
  if (!TRDDGREP_WRITE_VERBS.has(sub)) return null
  const rest = args.slice(j + 1)
  const pos = rest.filter((a, n) => !a.startsWith('-') && !(n > 0 && /^--(expect|replace|at-line|title|task-type)$/.test(rest[n - 1])))
  const card = (pos[0] ?? '').replace(/^TRDD-/i, '').toUpperCase()
  if (sub === 'new') return { field: 'new', value: normalizeArg(rest[rest.indexOf('--title') + 1] ?? '') }
  if (sub === 'set') return { card, field: pos[1] ?? '', value: normalizeArg(pos.slice(2).join(' ')) }
  if (sub === 'move') return { card, field: 'column', value: pos[1] ?? '' }
  if (sub === 'append') return { card, field: pos[1] ?? '', value: normalizeArg(pos.slice(2).join(' ')) }
  if (sub === 'check-box') return { card, field: 'check-box', value: pos[1] ?? '' }
  if (sub === 'edit') return { card, field: 'edit', value: normalizeArg(rest[rest.indexOf('--replace') + 1] ?? '') }
  return { card, field: sub, value: '' }
}

function positionalAfterVerb(rest: string[]): string | undefined {
  const withValue = new Set(['--content-file', '--content', '--snippet', '--lines', '--replace', '--after', '--before'])
  for (let k = 0; k < rest.length; k++) {
    const tok = rest[k]
    if (withValue.has(tok)) { k++; continue }
    if (tok.startsWith('-')) continue
    return tok
  }
  return undefined
}

/** The actions of one Bash command: one entry per consequential segment, plus one per redirect into a non-scratch file. */
export function commandActions(cmd: string, cwd: string): GateAction[] {
  return inReviewScan(() => {
    const out: GateAction[] = []
    const scratch: Scratch = (t) => isEphemeralTarget(t, cwd)
    // The authoritative answer (variables resolved, loops expanded): a segment reason that is not in it came from the literal-only check above and
    // must not become an action, or `actions` would list a write that `work` calls scratch (`S=/tmp/a; cp src/x "$S"`).
    const authoritative = commandWriteReasons(cmd, cwd)
    const unmatched = [...authoritative]
    for (const t of redirectTargets(cmd)) if (isDraftPath(t)) out.push({ tool: 'Bash', argv: ['>', normalizeArg(t)], target: { path: t }, class: 'draft' })
    const OUTWARD_RE = /^(gh |git push|(npm|pnpm|yarn|bun|cargo|uv) publish|plugin script .*\(publish\))/
    for (const seg of commandSegments(cmd)) {
      const head = segmentHead(seg)
      if (head === null) continue
      const { base, args } = head
      const argv = [base, ...args].map(normalizeArg)
      const segReason = segmentWriteReason(base, args, null, cwd, scratch, 0)
      const at = segReason === null ? -1 : unmatched.indexOf(segReason)
      const reason = at >= 0 ? segReason : null
      if (at >= 0) unmatched.splice(at, 1)
      let destructive = destructiveReason(base, args, cwd)
      if ((base === 'rm' || base === 'unlink' || base === 'rmdir') && !authoritative.some((r) => r.startsWith(base + ' '))) destructive = null
      let cls: ActionClass | null = null
      if (destructive !== null) cls = 'destructive'
      // design/ writes are their own class and never a chore (design-folder rule, owner 2026-11-29): the card is the plan, so a change to it is reviewed.
      else if (reason !== null && touchesDesign(base, args, cwd)) cls = 'design'
      else if (reason !== null) cls = OUTWARD_RE.test(reason) ? 'outward' : 'work'
      else if (touchesDraft(base, args)) cls = 'draft' // a write under design_dev/ (the classifier already calls it scratch, so reason is null)
      else if (isChoreSegment(seg.map((w) => w.word), base, args)) cls = 'chore'
      if (cls === null) continue
      let target: GateActionTarget | null = null
      if (base === 'trddgrep') target = trddgrepTarget(args)
      else if (base === 'prrdgrep' || base === 'specgrep') target = designToolTarget(args)
      else if (base === 'fastedit' && FASTEDIT_WRITE_VERBS.has(args[0] ?? '')) { const f = positionalAfterVerb(args.slice(1)); target = f === undefined ? null : { path: f } }
      out.push({ tool: 'Bash', argv, target, class: cls })
    }
    // What the segment pass did not account for: redirects, and writes whose command word the segmenter does not see (`find . | xargs rm`, `find -exec rm`).
    for (const reason of unmatched) {
      const m = /^redirect into (.+)$/.exec(reason)
      if (m !== null) out.push({ tool: 'Bash', argv: ['>', normalizeArg(m[1])], target: { path: m[1] }, class: isDesignPath(m[1], cwd) ? 'design' : 'work' })
      else out.push({ tool: 'Bash', argv: [normalizeArg(reason)], target: null, class: /^(rm|unlink|rmdir) /.test(reason) ? 'destructive' : OUTWARD_RE.test(reason) ? 'outward' : 'work' })
    }
    return out
  })
}

/** The actions of one tool_use block: a Bash command's segments, a landed file edit, or a decision-class call (its input as `key=value` argv). */
export function toolUseActions(b: { name?: unknown; input?: object }, cwd: string): GateAction[] {
  const name = typeof b.name === 'string' ? b.name : ''
  const input = (b.input ?? {}) as Record<string, unknown>
  if (name === 'Bash') return commandActions(String(input.command ?? ''), cwd)
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') {
    const file = String(input.file_path ?? input.notebook_path ?? '')
    if (isDraftPath(file)) return [{ tool: name, argv: [file], target: { path: file }, class: 'draft' }]
    return reviewNeverGatedTarget(file, cwd) ? [] : [{ tool: name, argv: [file], target: { path: file }, class: isDesignPath(file, cwd) ? 'design' : 'work' }]
  }
  if (decisionReason(b) === null) return []
  const argv = Object.entries(input).map(([k, v]) => `${k}=${normalizeArg(typeof v === 'string' ? v : JSON.stringify(v) ?? '')}`)
  return [{ tool: name, argv, target: null, class: 'decision' }]
}


// ── TRDD-IB3SE3R5 (design-folder rule, owner 2026-11-29): a write into a design/ tree is class 'design', counts as work, and is never a chore ──
// The three trees: PROJECT design/, LOCAL .claude/local/design/, and the janitor's USER design/. The plan and the cards live there, so a change to
// one is a change to the plan: an archival `trddgrep move` and a `prrdgrep edit` are reviewed like a code edit.
const JANITOR_DESIGN_RE = /\/\.claude\/plugins\/data\/ai-maestro-janitor-ai-maestro-plugins\/design\//
export function isDesignPath(p: string, cwd: string): boolean {
  const s = p.replace(/^\.\//, '')
  if (/^design\//.test(s) || /(^|\/)\.claude\/local\/design\//.test(s) || JANITOR_DESIGN_RE.test(s) || /^\$\{?CLAUDE_PROJECT_DIR\}?\/design\//.test(s)) return true
  return path.isAbsolute(s) && s.startsWith(path.join(cwd, 'design') + path.sep)
}

/** A segment that ALREADY counts as work and writes into a design tree: a trddgrep/prrdgrep/specgrep write verb, prrd-edit.py, or a file-writing command naming a design path. */
function touchesDesign(base: string, args: string[], cwd: string): boolean {
  if (base === 'trddgrep' || base === 'prrdgrep' || base === 'specgrep' || base === 'prrd-edit.py') return true
  if (args.some((a) => path.basename(a) === 'prrd-edit.py')) return true
  if (base === 'git') { const j = args.findIndex((a) => !a.startsWith('-')); return /^(mv|rm)$/.test(args[j] ?? '') && args.slice(j + 1).some((a) => isDesignPath(a, cwd)) }
  if (base === 'fastedit') return args.slice(1).some((a) => !a.startsWith('-') && isDesignPath(a, cwd))
  return /^(mv|cp|rm|touch|tee|ln|rsync|install)$/.test(base) && args.some((a) => isDesignPath(a, cwd))
}

/** `prrdgrep|specgrep edit <id> --expect X --replace Y` names a record and its new text; `init` creates the corpus. */
function designToolTarget(args: string[]): GateActionTarget | null {
  let j = 0
  while (args[j] === '--design-dir') j += 2
  const sub = args[j] ?? ''
  if (sub === 'init') return { field: 'init', value: '' }
  if (sub !== 'edit') return null
  const rest = args.slice(j + 1)
  const id = rest.find((a, n) => !a.startsWith('-') && !(n > 0 && /^--(expect|replace|at-line)$/.test(rest[n - 1])))
  return { card: id, field: 'edit', value: normalizeArg(rest[rest.indexOf('--replace') + 1] ?? '') }
}


// ── TRDD-IB3SE3R5 (design_dev rule, owner 2026-11-29): a write under any design_dev/ folder is a DRAFT: class 'draft', never work, never a decision ──
// The gitignored twin of design/: a draft is not the plan, so it is listed in `actions` (the mod may want it) but a turn whose only writes are drafts
// reports work null. (The LOCAL design folder .claude/local/design/ is NOT a draft folder: it stays class 'design', see isDesignPath.)
export const isDraftPath = (p: string): boolean => /(^|\/)design_dev\//.test(p.replace(/^\.\//, ''))

/** Targets of the unquoted redirect operators of a command (`> x`, `>>x`, `>| x`); fd dups (`2>&1`) have no file. */
function redirectTargets(cmd: string): string[] {
  const words = shellWords(stripHeredocBodies(cmd, true))
  const out: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    if (w.quoted) continue
    const m = REDIRECT_WORD_RE.exec(w.word)
    if (m === null || m[0].includes('<')) continue
    const rest = w.word.slice(m[0].length)
    const target = rest !== '' ? rest : (words[i + 1]?.word ?? '')
    if (target !== '' && !target.startsWith('&')) out.push(target)
  }
  return out
}

/** A segment that writes into a design_dev/ folder: a fastedit write verb, or a file-writing command, naming a draft path. */
function touchesDraft(base: string, args: string[]): boolean {
  if (base === 'fastedit') return FASTEDIT_WRITE_VERBS.has(args[0] ?? '') && args.slice(1).some((a) => !a.startsWith('-') && isDraftPath(a))
  return /^(mv|cp|touch|tee|ln|rsync|install)$/.test(base) && args.some((a) => !a.startsWith('-') && isDraftPath(a))
}

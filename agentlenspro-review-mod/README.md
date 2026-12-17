# agentlenspro-review-mod

A Claude Code mod that makes the adversarial review part of the harness cycle. The model is never asked to
spawn a reviewer: the mod runs the measurement and then the review itself at the end of every turn that did work,
made a decision or a proposal, or names in its reply a design_dev draft it wrote (a decision stated only in words
counts too once the phrase check is on: off by default, option `decision_phrase_check`), and
blocks the stop when the review finds blockers. A turn is reviewed at its own stop, on the warm prompt cache, or
marked NOT REVIEWED: since 0.8.0 nothing is deferred to a later stop (TRDD-IB3SE3R5).

## What it does

At every main-thread **Stop**:

1. Asks the shared scanner what the turn did:
   `agentlenspro review-gate --json-verdict --transcript <t> --cwd <c>`. It reads the verdict fields `work`
   and `proposal`, which are reported whatever review credits the turn carries, so a fork the model
   spawned on its own cannot skip the harness review; since 0.8.0 also `decision` and `actions` when the
   installed agentlenspro reports them (an older one is read as no decision and no actions, never refused).
2. If the turn will be reviewed (step 3), first runs the **MEASUREMENT** (since 0.8.0 on every reviewed main turn,
   TRDD-IB3SE3R5 item M; up to 0.7.15 only on a new proposal): a `$.model.fork` lists the load-bearing assumptions of
   a **new proposal** (a line starting `PROPOSAL FOR ACTION - PLEASE REVIEW`), or, with no new proposal, the
   load-bearing claims of the final reply and of the actions the turn took, each with one read-only command; the mod
   runs those commands itself with `$.process.run` (argument list, no shell, a read-only program allowlist with write
   flags refused); a second fork turns the observed output into confirmed / refuted / unmeasurable verdicts. When
   the reply makes no checkable claim and the turn took no checkable action, the plan is empty and the measurement
   writes no row: the review runs alone. A proposal the turn was already told to carry out is not measured as a
   proposal again. A janitor turn is neither measured nor reviewed. A turn is a janitor turn by the prompt that
   OPENED it, never by a background-task notification, subagent report or peer message delivered into it while it
   runs (issue #35): the scanner reads the opener from the turn's start entry in the transcript
   (`--turn-opener-origin`), and where it gives no answer (an agentlenspro without that field, a scan that failed, a
   Stop hook that failed) the mod's own record of the opening prompt decides, kept in session state so a reload of
   the mod keeps it. A janitor turn whose scan fails is let through with no block.
3. If the turn did **work**, made a **decision** or a **proposal**, its final reply states a decision in words
   (a phrase such as `from now on` or a Plan/Decision heading, outside code, quotes and quoted user text; this check
   ships off until card item R4, see Limits), or its
   final reply names, by path or file name, a `design_dev/` draft the turn wrote (an unmarked "here are two button
   styles, pick one" reply is a choice for the user; item D, outside fenced blocks, quoted lines and quoted user
   text, inline code counted), runs the **REVIEW**: a `$.model.fork` over the whole conversation (served from the
   prompt cache), plus the final message of the turn, the measure report, the `git diff HEAD` the mod reads (so a
   worker writes are reviewed too) and, for a proposal turn or a turn that names its drafts, the `design_dev/`
   drafts it wrote (gitignored, so git does not show them as a rule; a draft git already shows is named, not
   repeated; a draft the reply only names is listed, its text not sent, issue #45). An
   answer-only turn is neither reviewed nor measured (0.8.0; up to 0.7.15 every turn with a reply was reviewed),
   nor is a turn whose every consequential action repeats a memgrep write that a PASSed review already covered. A
   review fork that fails is retried once on the same stop when the hook budget leaves room (a fork already retries
   an API error once itself).
4. **VERDICT: BLOCK** → the stop is blocked with the report; the model must address each finding in the same
   turn. There is no round cap: every stop with new output is reviewed again. **VERDICT: PASS** of a new
   proposal → the stop is blocked once with the report and the order to carry the proposal out, at once, on the
   warm cache. **VERDICT: PASS** otherwise → the stop goes through, and the report is injected into the model
   context with the next prompt (typed, sent by a mod, or a hand-back; janitor prompts included), raw and once,
   with a head asking the model to apply each finding or say why it rejects it. Since 0.7.14 every prompt carries
   the mod context, appended after any other mod context: that report when one is waiting, otherwise the one line
   `[agentlenspro-review-mod] active`.
5. The user sees every report too (PASS and BLOCK), plus the token usage and cost of the review calls and any
   review failure. The **usage table is shown to the user only** and never reaches the model. The report is plain
   text; the token usage is one closed box in the token-reporter plugin's frame and colours, printed last. The mod
   writes the user's copy to a temp file,
   `<cwd>/.claude/tmp/agentlenspro-review-mod/<session_id>.txt` (cwd and session id from the Stop payload),
   before the other Stop hooks run, and the plugin's Stop command hook `hooks/show.py` prints that file as a
   `systemMessage` (drawn as `Stop says: ...`, never sent to the model) and deletes it. The folder holds temp
   files only, apart from its `reports/` subfolder (below): a `*` `.gitignore` keeps it out of git status, and every run
   deletes any file there older than 120 seconds (a leftover of a crashed session). A message past the 10,000-character
   hook limit is first saved whole, colour off, as
   `<cwd>/.claude/tmp/agentlenspro-review-mod/reports/<YYYYMMDD_HHMMSS±HHMM>-<session_id>.txt` (`<session_id>__<agent_id>`
   for a subagent; the 120-second sweep never enters `reports/`, and nothing deletes a saved report); then whole report lines are dropped from
   its end and replaced by one line that names that file, `… report cut to fit the hook output limit; the whole report:
   <path>`. The usage box is never cut. When the copy cannot be written, the line reads `… report truncated; the whole
   report could not be saved (<reason>)` and names no file. The model never gets the cut copy: the block string and the
   injected context, as the mod returns them, carry the review whole (TRDD-14468RRX); whether the engine shortens a long
   one after that is not tested.
   When the message opens with held interrupted-turn boxes (below), those are cut first, whole usage boxes before
   report lines, so this turn's verdict, findings and usage box come first (0.7.13). This Stop's own file, when it
   is older than 120 seconds as the hook runs, is not shown: one line says it was dropped and why. If the file cannot be written (no cwd in the payload, a
   refused write), the rows go to the transcript log, plain.
   The usage box has a header (title | model) and two sections, `turn under review:` (the turn being reviewed, with `(main)` or `(subagent <type>)` and `· N calls` when it made several) and `review turn:` (the sum of every model call this Stop made: measure-plan, measure-judge, review and retries). A section is its heading, a `cache r/w` bar (full inner width; green = cache read, red = cache create, 100% = cache read + cache create; uncached input and output are not in it), `in <n> · out <n> · cache read <n> · cache create <n>`, and the cost of that one turn; there is no session total, and a call with no reply is one line (`1 call no reply (aborted), not billed`) with no bar. The per-call breakdown goes to the plain debug log line. The turn-under-review section is on by default; set the plugin option `show_reviewed_turn` to false (`/config`) to leave it out. Its usage is summed from the `turn.step` requests the turn made (one record per request). The usage has no 5m/1h split of the cache writes, so a write the API did not split is priced by inference: for a main turn (Stop, or an interrupted turn) at the cache TTL that `agentlenspro cache-state --json` reports for the main conversation (`1h` or `5m`) when it answers for this session with a snapshot no older than the turn's first request, else at the 1-hour rate; for a subagent turn (SubagentStop, which never asks) and every call the mod itself makes at the 5-minute rate (measured in this project on 2026-11-15: the 53 review-fork transcripts carrying the mod's harness markers wrote 24,962,065 cache tokens, all at the 5-minute rate, 0 at 1h). A main turn's section starts with a row such as `cache warm · ttl 1h · last miss messages_rewritten 2h ago`, or `cache state unknown` when the command exits 2, fails, or answers stale or for another session (never a guessed `cold`). The box is about 80 columns wide on ordinary totals and widens with larger totals rather than truncating a number. When colour is off, the bar stays readable: hit cells keep `█` and miss cells become `░` (for example `██░░░░░░ 28% hit`), and no escape code is printed; `░` (U+2591) has East Asian Width N (narrow), where `…` (U+2026) has A (ambiguous). Colour is judged off by `NO_COLOR` set non-empty, `FORCE_COLOR=0` or `false`, `TERM=dumb`, or `CLAUDE_CODE_ENTRYPOINT=claude-vscode` (that value is unverified: it has not been read from a real VS Code session); any other `FORCE_COLOR` value forces colour on, and with no signal at all colour stays on.

An **interrupted turn** (Esc) fires no Stop. `turn.complete` with `isAborted` schedules the same review from
a timer. When that review ends the user sees ONE row. It is the turn that was interrupted, not the review, and the
row says what the review did, with the verdict before the cost:

- `review-mod: review of the interrupted turn finished: PASS · cost … · report and usage box after the next completed reply`:
  the review ran to its end and found no blocker.
- `review-mod: review of the interrupted turn finished: BLOCK (the agent gets the findings with the next prompt) · cost … · …`:
  the review ran to its end and found blockers.
- `review-mod: NOT REVIEWED, the review of the interrupted turn did not finish (reason in the row above) · cost … · usage box after the next completed reply`:
  the review made model calls and produced no report. Since 0.8.0 that turn is NOT REVIEWED and stays so: the row above
  says why, the model gets a final note with its next prompt (no review will follow, do not wait, do not fork), and no
  later stop reviews it (up to 0.7.15 it was deferred as a debt). A review that cannot start (no transcript path, a
  failed scan) gives the same row and note without the usage row.

The report and its usage box are held in session state (`$.state`, key `heldInterrupted`) and shown, oldest first,
each under the heading `interrupted turn HH:MM`, ahead of the next main-thread Stop's own display (janitor turns
included; a subagent's Stop never flushes them). The mod no longer drops them at a compaction between the review
and that Stop (0.7.12), and by the mods documentation the session state outlasts a compaction and a reload of the
mod. `/clear`, `/resume` and `/branch` do drop them: they leave the conversation the box belongs to and, by the
mods documentation, the engine resets the session state there. One row then says how many
went: `review-mod: N held interrupted-turn report(s) dropped, not shown: /clear left the conversation they belonged to …`.
When a box could not be held, the row says `NOT held for the next reply (<reason>)` instead of promising it. The
report is injected into the next prompt, and the next Stop blocks if a BLOCK was not addressed.

## Usage lines in the context (0.9.0)

Owner order 2026-12-15 (TRDD-G5ZEU0NL): every text the mod hands to the model ends with its usage lines, so the session
transcript records what each review and measurement spent, and a DuckDB query over the transcripts can sum it by the substring
`REVIEW-MOD-USAGE`. The terminal usage box is unchanged and is never handed to the model. One line per kind of call that the
review cycle made, after a blank line:

    [REVIEW-MOD-USAGE] kind=measure target=main model=claude-opus-5 input=100 output=100 cache_read=2000 cache_create=0 cache_ttl=none usd=0.004000 calls=1 status=ok id=0b6f3c1e-5d2a-4c39-9a51-7e2f8c0d4b11 ts=2026-12-15T17:33:00.123Z
    [REVIEW-MOD-USAGE] kind=review target=main model=claude-opus-5 input=100 output=100 cache_read=2000 cache_create=0 cache_ttl=none usd=0.004000 calls=1 status=ok id=0b6f3c1e-5d2a-4c39-9a51-7e2f8c0d4b11 ts=2026-12-15T17:33:00.123Z

- Keys in this order, one space between pairs, no space inside a value: `kind` (`measure` = the measure-plan and
  measure-judge calls, `review` = every other call), `target` (`main`, or `subagent:<type>:<id>`; a type may hold colons,
  so split it at the first and the last colon), `model` (comma-separated when the calls used several), `input` (uncached
  input tokens), `output`, `cache_read`, `cache_create`, `cache_ttl` (the TTL the cache writes were priced at: `5m`, `1h`,
  `mixed`, or `none` when nothing was written), `usd` (six decimals, or `unpriced` when no rate is known), `calls` (the
  billed calls), `status` (`ok`; `failed` when the review did not finish; `aborted` when the main Stop was abandoned while
  it ran), `id` (one per review cycle: a uuid, the same on every line and copy of the cycle) and `ts` (the ISO UTC time of
  the cycle). Then, only when they apply, `no_reply=N` (calls with no reply, not billed) and
  `unpriced=<models>` (calls with no known rate: `usd` is then the sum of the priced ones).
- The lines of one cycle partition its calls: their sums are the REVIEW TURN row of the box, priced from the same rate
  snapshot. The turn under review is not in them: it is in the transcript already.
- Where they go: a main Stop block (BLOCK, the PASS of a proposal, the no-harness-review block of a failed review), a
  report or note stored for the next prompt (a PASS, the continuation limit, NOT REVIEWED after model calls, an
  interrupted-turn review), a subagent block or handback refusal, and the parent copy of a subagent report. A subagent
  review reaches two transcripts (the agent and its parent) with the same lines, and one line can appear in several transcript
  entries: a DuckDB sum must dedupe by `id` (count each `id` and `kind` once). A stored
  BLOCK that a later Stop block sends again goes without its lines (its first delivery recorded them).
- Where they do not go: a cycle with no model call; a failed main review whose stop is let through with no text for the
  model (the no-harness-review block was already given in that turn); and the texts of the catch handlers of a gate hook
  that threw or ran out of time, which cannot see the calls the hook made. The box still shows them on the screen.
- Untested path: the note stored at the continuation limit (holdBack, after 6 stops in a row with no tool call) ends with
  the lines in the code, but no test checks it.

## Subagents (0.6.0)

Every turn of a typed subagent (`general-purpose`, a plugin agent, an Agent-tool `fork`) is reviewed once it is
done: at its **SubagentStop** when it ends with text, or at its **SubagentHandback** call when it reports with
that tool (the usual end of an interactive background agent).

1. The mod reads that agent's own messages (`$.session.messages({ agentId })`; the final message from the event,
   from the `SubagentHandback` call being made, or from the agent's last `SubagentHandback` call) and asks the
   same scanner what the turn did, on a non-sidechain copy of those messages written next to the display file
   (and deleted by `hooks/show.py`).
2. It runs the same REVIEW (and, when the agent's last message carries the proposal line, the MEASUREMENT) with
   `$.model.complete` on `claude-sonnet-5-5`, over those messages (the first prompt plus the newest, about 120,000
   characters; a long tool result keeps its head and its tail) and the git context. Not `$.model.fork`: a fork repeats
   the main thread's request. When that copy leaves messages out or cuts a part, the review prompt says what, and
   forbids stating as fact what the copy does not show (issue #21).
3. A report with a BLOCKER or SHOULD-FIX holds the agent so it can correct itself; a report with NITs only goes to the parent and does not hold it. An agent that ends with text is
   held and reads the report as `Stop hook feedback`. An agent that reports with `SubagentHandback` has
   that call refused: it reads the report as the tool's error, fixes or rejects each finding, and calls
   `SubagentHandback` again (a SubagentStop block would come too late for it: Claude Code discards a block after a
   turn that ended on a tool result, measured on 2.1.325). Every revised stop or handback is reviewed again and held
   or refused while such a finding remains, with no round cap (issue #49, see Limits); one with nothing new since its
   last review goes through unreviewed, and the parent is told once when that review had held it. The SubagentStop after a handback is reviewed again only if the agent did
   something new, and that review is not blocking. A clean PASS does not block. A review that cannot run (a failed
   model call, messages that cannot be read, no review slot) never blocks the subagent: the parent is told the turn
   was NOT reviewed. A failure of the gate hook itself (a throw or an overrun of its time budget, TRDD-3NSOOE3F) blocks
   the stop once, or refuses the `SubagentHandback` once, per agent turn; the handback called again after that refusal
   is reviewed as usual, and only a second failure of the gate in that turn lets it through.
4. Every report, and a note for every subagent turn the harness did not review, is injected into the parent's
   next prompt, tagged `subagent <type> <id>`. The usage table is shown to the user only.
   A PASS whose findings the subagent answers itself (it was held, or its handback refused), or that has none, reaches the
   parent short: the heading, the VERDICT line with the count of open findings, the WEAKEST LINK line with its SETTLE WITH
   command, and `full report: <path>`, the whole report kept under `<cwd>/.claude/tmp/agentlenspro-review-mod/reports/`
   (issue #38). A BLOCK, findings for the parent, a PARENT-VERIFY finding or a report off the review format reach it whole.
5. The coloured copy is written to `<cwd>/.claude/tmp/agentlenspro-review-mod/<session_id>__<agent_id>.txt`, and
   `hooks/show.py`, registered on SubagentStop too, prints it in that subagent's view (`/tasks`, then the agent)
   and deletes it. A review made at the handback is printed at the agent's SubagentStop.

No review of a review: four guards. (a) A stop with no agent id, with `agent_type` `""` (every `$.model.fork`, the
mod's own main-review forks included, and internal agents) or of a janitor agent, and a handback of a loop that
`$.agent.list()` does not name, pass untouched. (b) While any review is calling the model, a SubagentStop of a loop
that `$.agent.list()` does not name passes untouched; real agents, siblings of a fan-out included, are listed and
reviewed. (c) A last message that opens with a review or measure report heading or with `VERDICT:`, or an agent
whose first prompt is `ROLE: REVIEW` or `ROLE: MEASURE`, is not reviewed. (d) At most 2 subagent reviews in flight:
the others wait their turn in arrival order, and a turn that waits more than 10 minutes is handed to the parent to
review. Reviews themselves are completions, which fire no SubagentStop, so a review cannot start another; guards (a),
(b) and (c) each alone keep a main review's own fork from being reviewed. Up to 0.8.1, (d) also capped a subagent
turn at 2 reviews, which alone bounded that case too; issue #49 removed the cap.
## Limits

- No round cap on a main turn (0.8.0, owner 2026-11-29: "Review again, no cap"): every stop with new output gets its
  own immediate review, however many rounds. No round cap on a subagent turn either (issue #49, owner: "none of such
  limits should exist"; up to 0.8.1 a subagent turn got 2 reviews and then "cap of 2 review rounds reached"): every
  new state of its turn is reviewed, and held or refused while a BLOCKER or SHOULD-FIX remains. The cycle ends on a
  report with neither (a PASS with only NITs or PARENT-VERIFY items included); on a stop or handback with nothing new
  since its last review (no new tool use, the same final message or report), which goes through, and when that review
  held the agent the parent is told once that its findings stay open; on a review that cannot run (a review whose
  model call failed is not retried until the turn changes, and a turn whose review slot wait ran out gets no more reviews), which the
  parent is told as NOT reviewed; or when the user or the parent stops the agent. Rounds that call tools are bounded
  by nothing: each is a paid review (owner, "Keep no cap"), so a subagent and its reviewer that keep disagreeing loop
  until one of those happens; an unattended background agent has only the first three.
- Nothing is deferred (0.8.0, owner 2026-11-29: "no deferred adversarial reviews must be allowed. either is done or not
  done"): a review deferred to a later stop forks after the next turn changed the context and writes the whole of it
  into the cache again. A review that cannot run (no transcript path, a failed scan, a failed fork, an exception) is
  retried once on the same stop when the hook budget leaves room. The hook has 10 s of its own time, which time inside
  mods API calls does not use (mods reference, Limits), a fork takes no timeout, and no whole-dispatch bound of a mod
  Stop hook is documented, so the retry runs while `next.budget.remainingMs` is at least 2,000 and the stop is not
  abandoned. A turn still not reviewed is blocked ONCE with the no-harness-review text: it starts with
  `[agentlenspro-review-mod] The review could not run (` and says `has NO harness review`, the two keys the
  agentlenspro reader looks for (TRDD-BFF6P9Z3). An agentlenspro with that veto then runs its review gate for the turn,
  which may ask for one review fork, the one the text allows. The later failed stops of that turn go through (at most
  2 such blocks before `turn.complete`, a bound that does not rest on the prompt id). The self-review request of
  0.7.14 is gone, and so are the debt, the deferral line and the deferral count in `$.store`.
- The continuation limit (0.8.0): Claude Code ends a run of stop-hook continuations at 8 in a row (every stop hook
  counts; a tool call resets the count). After 6 main stops in a row with no main-loop tool call between them, the mod
  hands nothing back. The review still runs; a BLOCK is shown to the user and delivered with the next prompt under
  `this revision was BLOCKED and the turn was ended by the continuation limit`, the PASS of a proposal waits for the
  next prompt under `review done (PASS); continuation limit reached; resume to carry out the proposal`, and a review
  that failed gets no block at all, not even the no-harness-review one (the one case where a turn keeps no review
  and no fork; the user sees it and the model is told). This is the one place a session may sit idle. A main-loop
  tool call is read from the `turn.step` responses that ask for a tool; server tools (the advisor) are not counted.
- The PASS of a new proposal is handed back at once with the order to carry it out (0.8.0, owner "Continue at once"),
  once per proposal: per turn (the prompt id, reset at `turn.complete`), and a hash of the proposal text in the final
  message tells two proposals of one turn apart. At the stop after the implementation the proposal is still in the
  transcript, so the scan reports it; that stop is not continued again, and it is measured for its claims and actions,
  not as a proposal again.
- What a turn must hold to be reviewed (0.8.0): work, a decision or a proposal from the scanner, a named draft (below),
  or a decision phrase in the prose of the final reply. The phrase list is `from now on`, `instead of`, `new procedure`,
  `I decided`, `I will change`, `change of plan`, and Plan or Decision headings; fenced code, inline code, lines
  starting with `>` and lines quoting the prompt of the turn (a double-quoted span of 8 or more characters) are not
  read. The check ships OFF (`DECISION_PHRASE_CHECK` false in `hooks/register.js`) until card item R4 has measured the
  list on a sample; the plugin option `decision_phrase_check` (default false) turns it on, and the matcher is
  exported as `decisionPhrase` for that measurement. A turn whose every consequential
  action repeats a memgrep write that a PASSed review covered, with
  no proposal and no phrase, is not reviewed either; every other action is never a repeat (file edits, free-text
  tools, outward, destructive and design-folder actions, git add and git commit). The cache of reviewed actions lives
  in the module (a reload empties it) and `/clear`, `/resume` and `/branch` empty it. An agentlenspro that reports no
  `actions` never lets a turn be skipped as repeated.
- Drafts under `design_dev/` (0.8.0, card commits a4b21ff8 and 04f15615): a write there (class `draft` in the
  verdict) is no reason to review by itself. A turn whose final reply names, by path or file name, a draft it wrote is
  reviewed and measured (item D: an unmarked "here are two button styles, pick one" reply asks the user to choose);
  fenced blocks, lines starting with `>` and lines quoting the prompt are not read, inline code is. Such a turn, and a
  turn with a proposal or a decision phrase that wrote or names `design_dev/` files, gets a "Draft artifacts" section
  in its review prompt, because `design_dev/` is gitignored and the git context does not show it as a rule: the text
  of each svg, css, html, md or json file (cut at 4,000 characters) and only the path, size and type of any other file
  (an image included). Since issue #45 only a draft the turn wrote (a write whose target is an absolute path under the
  cwd) is read; a `design_dev/` path the reply only names is listed with "text not sent" and never read. A draft whose
  content git already shows (its text as a new file, or its own section of the diff) is named, not repeated. Only
  regular files inside the working directory are read (their real path under the
  real path of the cwd), at most 20 per review.
- The held report and usage box of an interrupted turn are shown only by a later main-thread Stop of the same
  conversation. `/clear`, `/resume` and `/branch` drop them: by the mods documentation the engine resets the session
  state there (the copy for the model, `pendingReview`, goes with the same reset), and the mod empties the value
  itself. The row that says so is counted in a module variable; after a reload of the mod, `session.start` counts
  the held boxes again from the session state (0.7.13), so the row is missing only when that read fails (the status
  line then says so). When the held boxes cannot be read or cleared at the command, a row says they may be dropped.
  A session that ends before its next Stop never shows the box. A review still running when one of those commands
  is given holds its box in the conversation that follows. As of 0.7.13 all of this rests on the tests of the mod
  and on the mods documentation: no live session has yet run an Esc, a compaction and a Stop, or a `/clear` with a
  box held.
- The review fork has no tools: it judges what the conversation and the diff show it.
- A command a finding gives (SETTLE WITH, or one to read or search files) is asked to follow the tool rules in effect in
  the reviewed session (the user's CLAUDE.md and rules files, where the conversation shows them), with absolute paths, no
  `cd` and no cut of its output (issue #33). The mod names no tool. A subagent review sees only the bounded copy of the
  agent's messages (its brief up to 16,000 characters, head and tail), not its CLAUDE.md, so there the rules bind only as
  far as those messages show them.
- Cost: two forks per reviewed main turn and stop since 0.8.0, the measure plan and the review (item M: up to 0.7.15
  the measurement ran only on a new proposal), and three when the plan lists checks, whose observed output a third
  fork judges; the read-only commands of a measurement run locally and cost no tokens. There is no round cap since
  0.8.0: each BLOCK round adds its measure and review forks again, a failed review that is retried adds one review
  fork (the measurement is not run again), and the PASS of a proposal adds
  one model turn, its continuation. Each fork re-reads the whole conversation from the prompt cache (at a 400k
  context, about 40k input-equivalent tokens per fork) plus its answer, so the measurement on every reviewed turn
  roughly doubles the fork cost of a turn that is not a proposal. Answer-only and janitor turns cost nothing.
- Subagent cost: one uncached `claude-sonnet-5-5` completion per reviewed subagent turn (three with a proposal),
  each about the agent's messages (up to ~120,000 characters, a tool result up to 8,000 of them: its head and its last
  quarter, issue #32) plus the git context (up to 40,000 characters) plus
  its answer (up to 10,000 tokens), times the fan-out, plus one extra subagent turn per block or refused handback.
  The usage table prices it with the `claude-sonnet-5` rates (pricing.ts has no `claude-sonnet-5-5` row; the
  longest-prefix rule picks `claude-sonnet-5`).
- The fork repeats the main thread's last request, which does not contain the final answer; the final
  answer reaches the review only through the Stop payload's optional `last_assistant_message`.

## Requirements

- The `agentlenspro` CLI on PATH, with `work` and `proposal` in `review-gate --json-verdict`
  (AgentlensPro TRDD-KZCSO0R2). An older CLI is refused on the status line rather than reviewing less. The fields
  `decision` and `actions` (TRDD-IB3SE3R5) are read when present; without them a decision-only turn is not reviewed
  and no turn is skipped as repeated.
- `python3` on PATH for the Stop command hook `hooks/show.py` (standard library only).
- The settings hooks `agentlenspro review-gate` (Stop, SubagentStop) and `agentlenspro review-supervisor` (UserPromptSubmit,
  Stop) stay registered. An agentlenspro with the matching reader (TRDD-RGF48XSW) stands them down for a turn whose main
  transcript shows the prompt context of this mod after the prompt of the turn, and runs them otherwise. A turn this mod
  leaves unreviewed while they stand down is reviewed by neither, except a turn it blocked with the no-harness-review text:
  an agentlenspro with the veto (TRDD-BFF6P9Z3, commit 8625a039) runs its gate for that turn. The one turn left with
  neither is a failed review at the continuation limit (see Limits). With an older
  agentlenspro, remove them by hand: they ask the model to spawn review forks, which this mod replaces.

## Install

The mod is to ship inside the agentlenspro npm package and load through `CLAUDE_CODE_PLUGIN_DIRS`, which the agentlenspro
setup is to write.

## Changes

### 0.9.0

- TRDD-G5ZEU0NL: every review and measurement text the mod hands to the model ends with `[REVIEW-MOD-USAGE]` lines that
  carry the numbers of the usage box (see "Usage lines in the context"). New test `tests/usage-line.test.ts`;
  `tests/fail-closed.test.ts` compares the no-harness-review block without its usage lines.
- Issue #35: a turn is exempt as a janitor turn also when the recorded opener of the turn is a janitor prompt, so a compaction that leaves the scanner without an origin no longer makes the mod review a heartbeat turn.
- Issue #37: the first prompt of a subagent reaches its reviewer whole up to 240000 characters, and a message delivered into the turn whose text the harness cannot read is labelled as such.
- Issues #38 and #53: a report that is not answered by the subagent reaches the parent as its verdict and its findings, capped at 4000 characters, with the path of the whole report. Once a review of an agent turn has held the agent, a later PASS no longer holds it again, whatever SHOULD-FIX it raises; only a BLOCKER does.
- Issue #45: only drafts the turn wrote are sent to the review model.
- Issue #46: git hook lookups are tagged as output of the runner only.

### 0.8.3

- A subagent that stops to wait for a background shell it started itself (a command run with run_in_background, or one the harness moved to the background) is reviewed but not held, and the report goes to its parent (issue #36). Each such task exempts one stop: a later stop while only already-recorded tasks still run is held as usual. Known limits: the first stop that finds a task live is exempt even when it is the agent's last; an agent waiting on two tasks started together can be held at a later stop; the carry-over across agent turns is tested with hand-fired events only, not in a live run.
- The first prompt of a subagent reaches its reviewer whole up to 60000 characters, so a brief longer than 16000 no longer loses its middle (issue #37, partly: whether the mod sees a parent message to the agent is not measured).
- Not changed: issue #35 (a heartbeat turn that auto-compacts mid-turn may still be reviewed).

### 0.8.2 details (issue #49)

No round cap on a subagent turn (owner: "none of such limits should exist"). `SUBAGENT_MAX_ROUNDS` (2) is gone: a subagent turn past its second review is no longer let through with "cap of 2 review rounds reached", and a refused `SubagentHandback` no longer lets the next handback through unreviewed. Every new state of the turn is reviewed and held or refused while a BLOCKER or SHOULD-FIX remains; a stop or handback with nothing new since its last review is not reviewed again, and when that review had held the agent the parent is told once that its findings stay open; a subagent review whose model call failed is not retried until the turn changes (the cap had bounded those retries too; a failed scan or a thrown error is still retried at the next stop). The once-per-turn failure blocks (TRDD-3NSOOE3F), the no-harness-review bound (`VETO_BLOCK_MAX`) and the continuation limit of a main turn (Claude Code itself overrides the ninth stop-hook block in a row) are unchanged; past that limit a BLOCK report is told at the next prompt but not enforced at the next stop, as before. Two fixes found in its review: a subagent review whose model call failed now clears the hold of the review before it, so the parent is no longer told that an agent which did change "went on with nothing new" (the NOT REVIEWED note says instead that the earlier findings were not checked again); and a `SubagentHandback` refused once for a failure of the gate hook no longer lets every later handback of that agent turn through unreviewed: the refusal forgets the state its review may already have recorded, the handback called again is reviewed as usual, and only a second failure of the gate in that turn is let through. The subagent report headers no longer say "blocked once" or "held once". New tests: `tests/subagent-rounds.test.ts`, and in `tests/gate-catch.test.ts` one handback test rewritten and two added.

### 0.8.2

- No round cap on a subagent turn (issue #49): every new revision is reviewed.
- A blocking hook that fails now refuses once and names the error, instead of letting the stop or handback through unreviewed.
- The reviewer receives the text of an untracked file only when the turn wrote that file (issue #45). A file written through a relative path is no longer sent.

### 0.8.1

TRDD-JD8XGKDL. The usage box prices from the saved llmpricing.dev feed (`models.json` in the AgentlensPro data directory) as well as the bundled table and `pricing-overrides.json`; it reads the file from disk and never fetches. Lookup order: exact local row or explicit alias, the exact feed id, then a local short-id or prefix match; a feed id whose offers disagree is unpriced, and feed rows never join prefix or `-latest` inference. An alias must name an exact local or exact feed target. A manual override row merges field by field into a bundled row and keeps its cache prices, its above-100000 tier and its 1-hour cache-write price; `cacheWrite1hPerMTok` sets that price explicitly. A manual-only row needs input and output prices, and its missing cache prices are no longer guessed: a call that needs an unknown price is shown as unpriced, never as 0 USD.

### 0.8.0

TRDD-IB3SE3R5. Owner rulings of 2026-11-29: a review "either is done or not done", never deferred; "Review again, no cap";
"Continue at once"; and only a significant turn is reviewed ("if the turn only contains answers to user questions, and
not actual decisions or proposals or changes to the codebase, it should not trigger the review").

- **No review is deferred any more.** A turn is reviewed at its own stop, on the warm cache, or marked NOT REVIEWED.
  `defer`, `deferFromTimer`, `deferredLine`, the debt fields of the stored record (`pendingReview`), the in-memory debt,
  the deferral line of `prompt.submit` and the deferral count in `$.store` are gone. Traced case: a session sat idle
  after `REVIEW DEFERRED to the next stop (not dropped)` until the user typed again, hours later.
- **No round cap on a main turn.** Every stop with new output is reviewed again; subagent turns keep 2 rounds
  (`SUBAGENT_MAX_ROUNDS`). The BLOCK re-check of an interrupted turn has no cap either.
- **A failed review is retried once on the same stop** when the hook budget leaves room (`RETRY_MIN_MS`, read from
  `next.budget`; an API error, which the fork retries itself, gets no third call). A turn still not reviewed is blocked
  once with the no-harness-review text, which keeps the two veto keys of the agentlenspro reader, so an agentlenspro
  with the veto runs its gate for the turn and may ask for one review fork. The self-review request of 0.7.14 is gone.
  `selfReviewBlock` keeps its name and its two placeholders, which `src/test/reviewModLive.test.ts` reads; the second
  one now says what happened to the retry. An interrupted turn whose review cannot run or finish is NOT REVIEWED, shown
  in one row and told to the model as final.
- **The PASS of a new proposal is handed back at once** with "carry it out now, applying the findings", once per
  proposal (per turn, plus a hash of the proposal text), so the session no longer waits for the next prompt. The stop
  after the implementation is not continued again, and it is measured for its claims and actions, not as a proposal.
- **The continuation limit**: after 6 main stops in a row with no tool call, nothing is handed back; the report waits
  for the next prompt with a line that says why, and the user sees it.
- **Only significant turns are reviewed**: work, a decision (new verdict field `decision`), a proposal, a named
  `design_dev/` draft (below), or a decision phrase in the prose of the final reply (switch `DECISION_PHRASE_CHECK`,
  exported matcher `decisionPhrase`, plugin option `decision_phrase_check`; the check ships OFF in 0.8.0 until card item R4 is measured, after a live probe
  reviewed an answer-only reply only because it said "instead of"). An answer-only turn is no longer reviewed or measured. A turn that only repeats
  memgrep writes a PASSed review covered (new verdict field `actions`) is not reviewed either; every other action is
  never a repeat. Janitor turns stay excluded from both review and measurement (owner, 2026-11-29: "no true new
  decision is made by the janitor, ever, by design").
- **New setting `decision_phrase_check`** (plugin userConfig, boolean, default false): turns the R3 phrase
  check on. In 0.8.0 the check is off by default (`DECISION_PHRASE_CHECK` false) until card item R4 is measured. The
  option is also how the tests run the check: of the two other channels tried, a global and an exported setter set in a
  test file, neither reached the copy of the mod the test kit runs (measured with a throwaway mod: both read false).
- **The measurement runs before every main review** (item M, owner answer "Every reviewed turn"; up to 0.7.15 only on
  a new proposal). With no new proposal it checks the load-bearing claims of the final reply and the actions of the
  turn; when there is nothing checkable the plan is empty and no MEASURE row is written, so the review runs alone. The
  interrupted-turn review is measured the same way. A measure call that throws (a fork another mod refuses) becomes one
  `MEASURE did not run: <reason>` row and the review still runs. A subagent review still measures only a proposal. Cost: one more
  fork per reviewed turn (two when the plan lists checks).
- **Drafts under `design_dev/` reach the reviewer** of a proposal that wrote or names them (a "Draft artifacts"
  section with their text, or only the path, size and type of a binary such as an image): `design_dev/` is
  gitignored, so the git context does not show them as a rule; a draft git already shows is named, not repeated.
  A turn whose final reply names a draft it wrote (by path or file name; fenced blocks, quoted lines and quoted user
  text excluded, inline code counted) is reviewed and measured, with that section (item D): an unmarked "here are two
  button styles, pick one" reply asks the user to choose.
- New tests: `tests/proposal-continuation.test.ts`, `tests/continuation-limit.test.ts`, `tests/significance.test.ts`,
  `tests/phrase.test.ts`; `tests/deferred-review.test.ts` and `tests/fail-closed.test.ts` rewritten (95 tests in 12
  files, run with `claude plugin test`).
- Run live on Claude Code 2.1.332 (card item 7, tmux sessions with the transcripts kept, 2026-11-29): the PASS of a
  proposal was handed back once, and the stop after the implementation was measured for its claims and reviewed; with
  every fork refused, the turn got one no-harness-review block, the next stop went through, and the gate of agentlenspro
  2.35.0 then asked for one review fork (no control run separates the veto from the gate's ordinary write trigger); and Claude Code ran the Stop hook 9 times on a hook that always
  blocks, overriding the 9th block (8 continuations; `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` raises the cap), so the hook does
  run on the overridden stop and its block is lost; the mod holds back from the 7th stop. A fork asked to call Bash
  and Write got "A model fork cannot use tools" for both and left no entry in the session transcript. The phrase list
  is not yet measured on a sample (card item R4), so the check ships off; the live false positive that decided it:
  "instead of" in a reply that only explained a tool choice.

### 0.7.15

- **A long tool result reaches the subagent reviewer with its head and its tail** (issue #32). It keeps up to 8,000
  characters: the first 6,000, a `[... cut at` mark, then the last 2,000, so error and summary lines at the end survive.
  Up to 0.7.14 only the first 2,000 were kept. The copy of the conversation grows from about 60,000 to about 120,000
  characters, so that about as many messages stay in view.
- **The reviewer is told when its copy is incomplete** (issue #21). A copy may leave messages out or cut a part: the
  bounded copy of a subagent turn, or the last 40 messages, as JSON, of the interrupted-turn fallback. When it does, the
  review prompt says what is missing. It also forbids stating as fact, or marking as checked or VERIFIED, that the agent did
  not do something the copy does not show; a finding that rests only on an unseen part is a NIT at most. A newest message
  too long for the copy is named as left out, no longer as an "earlier" one. The main review fork reads its own
  conversation and gets no such note.
- **Commands a finding gives follow the tool rules of the reviewed session** (issue #33). This covers SETTLE WITH and any
  command that reads or searches files. They use the tools those rules allow, with absolute paths, never `cd` and never a
  cut of the output. The mod names no tool itself. A subagent reviewer sees those rules only where the agent's brief
  carries them, so the first prompt of a subagent now keeps up to 16,000 characters, head and tail. Up to 0.7.14 it kept
  the first 2,000 only.
- New test `tests/review-view.test.ts` (8 tests, run with `claude plugin test`). `tests/rig.ts` records the prompt and
  the system prompt of each completion, and the main conversation rows the fallback reads.

### 0.7.14

- **Every prompt now carries the mod's context** (TRDD-RGF48XSW, increment 3b). When no report and no deferral line is
  waiting, `prompt.submit` adds the one line `[agentlenspro-review-mod] active` (32 characters). It says only that the mod
  is loaded, never that a turn was reviewed or passed. The mod's entries are appended after any other mod's context, as
  before. The `agentlenspro review-gate` and `review-supervisor` settings hooks of an agentlenspro with the matching reader
  stand down for a turn only when the main transcript shows that context after the turn's prompt (see Requirements).
  - The line comes from the hooks module only, never from the command hook `hooks/show.py`. A command hook still runs when
    the module failed to register, and a line written then would stand the gate down in a session whose review never runs.
  - Nothing is added until `register()` has run to its last statement, past the Stop and SubagentStop reviews (a module
    flag), nor when the report store cannot be read: the gate then reviews that turn too.
  - The Stop path fails closed in more places (one known hole, below). A deferral that cannot be stored blocks the stop again; up to 0.7.13 that
    throw escaped the hook, which the engine skipped, so the stop went through unreviewed. A subagent whose wait for a
    review slot cannot be set up is handed to the parent, like one that waited too long. The usage reads of the main and
    the subagent review moved inside their `try`.
  - Not run live: a prompt typed while a turn runs (its `prompt.submit` fires at queue time, by the measurement in the
    contract) and a session with another `prompt.submit` mod loaded.
  - Not tested: the slot-wait guard (no test makes `$.clock.after` throw or reject: the rig never fills the review slots,
    and its mock clock owns that event), and the two usage reads moved into their `try` (neither can throw today).
  - Known hole, narrowed, owner-visible: when a review cannot run three times in one turn, or a turn that used its two
    blocking rounds cannot defer, AND the deferral cannot be stored, the stop is blocked ONCE more with a self-review
    request. The block text says that the turn's latest work has no harness review and could not be deferred. It asks the
    model to review its own turn in its reply: the strongest reason not to keep what it did, the most likely way it is
    wrong, then a fix or a stated rejection of each point. Tool calls and edits that fix a point are allowed; a review fork
    of its own is not, with one exception: if an agentlenspro gate with the veto asks for a review fork at a later stop of
    that turn, the model spawns it as the gate says. This mod lets the next stop of that turn through; up to this change
    every later stop was blocked again until the engine's own block cap (not measured here) let one through.
    - "That turn" is told apart by the Stop's `prompt_id`, so a turn that never reached `turn.complete` cannot let the
      next turn's first such stop through. By the type documentation the id is one per user prompt; that it stays the same
      across a block continuation is measured 3/3 on Claude Code 2.1.332 only (a probe, TRDD-BFF6P9Z3). A Stop with no
      `prompt_id` falls back to the `turn.complete` reset. A second bound does not rest on the id: after two self-review
      blocks since the last `turn.complete`, every such stop goes through, so an id that changed on every stop could not
      loop to the engine's block cap.
    - A self-review by the same model is weaker than a harness review, and nothing checks that it was done. An agentlenspro
      with the veto (TRDD-BFF6P9Z3) is built to run its gate for that turn: it looks for the block text in the transcript
      at the next stop and then does not stand down (row shapes measured with a stand-in text in a probe, n=3, Claude Code
      2.1.332; neither the real self-review path nor the reader on the real text has run live). Without the veto the gate
      stands down for it too, and the self-review alone remains. The veto looks for the first key
      (`[agentlenspro-review-mod] The review could not run (`) at the start of a line of the Stop feedback row and the
      second (`has NO harness review`) after it to the end of the row text, so the block text keeps the first key as its
      very first characters; rewording either key, or text put in front of the first on its line, breaks the veto (the mod
      test is stricter on purpose: it wants the first key as the very first characters). The mod tests
      pin copies of the keys and that position; a test in `src/test/reviewModLive.test.ts` checks the `selfReviewBlock`
      template of `hooks/register.js` against the reader keys, and one that runs the real text through the reader is to
      run there too.
    - Yellow rows say that the deferral could not be stored, that the turn got a self-review only and no review by this mod,
      and that an agentlenspro with the veto (TRDD-BFF6P9Z3) runs its gate for the turn. `defer()` now prints
      its `REVIEW DEFERRED to the next stop (not dropped)` row and bumps its count only after the debt is stored, so this
      path no longer shows that false row first.
    - The debt is kept in the module's memory, so the next main review also reviews that work, the self-review's fixes
      included. A reload of the mod loses it, and /clear, /resume and /branch drop it.
    - The interrupted-turn review (a timer) does the same when its deferral cannot be stored: one yellow row and the debt
      kept in memory. Up to this change that throw left the timer with no row and no debt.
    - A proposal on this path gets no measurement and no deferred line.
    - Not run live. Tested in `tests/fail-closed.test.ts` with a refused session-state write; the same file pins the two veto
      keys and that the first one opens the block text.
- **A report over the hook output limit is no longer lost from the screen** (TRDD-14468RRX, owner 2026-11-28: "make
  sure the report is always read in full by the agent"). `hooks/show.py` saves the whole display, colour off, under
  `.claude/tmp/agentlenspro-review-mod/reports/` before it cuts anything, and the line that marks the cut names that file
  (up to 0.7.13 the cut lines were deleted). The model's copies were already whole and are now pinned by
  `tests/full-report.test.ts`: the block string of a BLOCK and the context injected for a PASS hold the review text
  character for character, as the mod returns them (what the engine does with a long one is not tested).
- **A measure plan longer than 8 assumptions says how many were not run** (`N more assumptions not run (the harness runs
  at most 8)`), and a raw plan longer than 2,000 characters says it was cut and how long it was. Up to 0.7.13 both were cut
  with no word.
- **The completion reviews have a cap of 10,000 tokens, and an answer that reached it says so** (TRDD-14468RRX). The
  subagent review and the interrupted-turn fallback are `$.model.complete` calls. Their cap was 4,000 tokens and is 10,000
  by owner order of 2026-11-28 ("put it at 10000"); left out, the host default would be 1,024. The host reports no stop
  reason, so an answer whose `usage.output_tokens` reached the cap is taken as cut. It reaches the model and the user with
  the first line `[review answer cut at the output limit of 10000 tokens; findings after the cut are missing]`.
  - There is no retry.
  - An answer that ended exactly at the cap is marked too.
  - The proxy has not been checked against a live host. The host types document `usage.output_tokens` only as "Tokens the
    call generated", and no real call has been seen to reach the cap.
  - A cut answer whose verdict line says PASS is still treated as a PASS: only the line is added.
  - The main review, a `$.model.fork`, is not checked: its cap is not known to the mod.
- **The README no longer gives a marketplace install line** (see Install).
- Tests: `tests/full-report.test.ts` (new, 5), `tests/cut-answer.test.ts` (new, 5), `tests/live-line.test.ts` (new, 4),
  `tests/register-order.test.ts` (new, 1), `tests/fail-closed.test.ts` (new, 13), `tests/test_show.py` (7 new, 4 updated;
  run it under `/usr/bin/python3` 3.9 too, since `hooks.json` runs a bare `python3`), and one assertion of
  `tests/deferred-review.test.ts` (a prompt after the deferral line now gets the line).

### 0.7.13

- **A held interrupted-turn box no longer cuts the report of the turn that shows it** (TRDD-IT5KUORN). Over the
  10,000-character hook limit, `hooks/show.py` kept the last usage box and cut the lines before it from their end,
  which is where this turn's own report sits, so a held box could remove this turn's verdict and findings (probe of
  2026-11-18). The mod now writes a separator line (U+001E, never printed) after the held boxes, and `show.py` cuts
  the held part first: the held usage boxes, newest first, then the held report lines, marked
  `… held interrupted-turn report truncated: this turn's report comes first …`. What the user sees: the current
  turn's verdict, its findings and its usage box come first; an old box is shortened or left out. Its verdict and
  cost stay in the row printed when its review ended.
- **A held interrupted-turn report is no longer dropped with no line** (TRDD-0IFG1B11). (a) After a reload of the
  mod, `session.start` counts the held boxes again from the session state, so a later `/clear`, `/resume` or
  `/branch` still prints `review-mod: N held interrupted-turn report(s) dropped, not shown: …`. (c) When the held
  boxes cannot be read or cleared at one of those commands, a row (no longer a status line only) says
  `… may be dropped, not shown: … could not be read or cleared (<reason>); any still held is shown at the next Stop`.
  (e) A display file older than 120 seconds when the Stop hook runs is not shown as this Stop's; one line says
  `review-mod: a review display N s old was dropped, not shown: past the 120 s limit …`.
- **The row of a reviewed interrupted turn** (TRDD-M62ZBT7E): shipped in 0.7.12, no code change in 0.7.13.
  `review of the interrupted turn finished: PASS` (or `BLOCK`) means the review of the turn the user cut short ran
  to its end, with its verdict before its cost; `REVIEW DEFERRED, the review of the interrupted turn did not finish`
  means it produced no report and the work is reviewed at the next stop.
- **A deferred review is told to the model** (TRDD-ASXUW08U). Up to 0.7.12 a review deferred by the round cap, or
  one that could not run, left the model with nothing, and a proposer waited for a review and a measurement that
  did not come (2026-11-17: two review BLOCKs of one turn raised the round count to 2, and the next two Stops of
  that turn were deferred). The next prompt now carries one line for the model,
  `[agentlenspro-review-mod] REVIEW DEFERRED: the harness deferred its review of your earlier turn (<reason>); …`, given
  once per deferral. A deferred proposal is still not measured later; when the turn had a proposal (or the mod
  could not tell), the same line says so and asks for the proposal again in the next reply, where it is measured.
- Tests: `tests/held-interrupted.test.ts` (4 new), `tests/deferred-review.test.ts` (new), both run by
  `claude plugin test`, sharing `tests/rig.ts`; `tests/test_show.py` (new, `python3 -I tests/test_show.py`) for
  `hooks/show.py`.

### 0.7.12

- **The report and usage box of a reviewed interrupted turn are no longer dropped by the mod at a compaction**
  (TRDD-ISEF8YO7). They were kept in a module variable that every `classic.SessionStart` emptied, and that event
  also fires after a compaction, so a box held before a compaction was dropped and no later Stop showed it (the new
  test fails on 0.7.11 for this reason). A live case of 2026-11-17 fits this; its cause is not established, because
  a reload of the mod at the compaction would have emptied the variable too. They are now session state (`$.state`,
  key `heldInterrupted`), which by the mods documentation a compaction and a reload of the mod leave in place.
  `/clear`, `/resume` and `/branch` drop them, and one row says how many went. This is shown by the test of the
  mod, not yet by a live session.
- **The row of an interrupted turn says what the review did** (TRDD-M62ZBT7E). The old row,
  `review-mod: interrupted review $… · box after next reply`, read as a review that was itself interrupted. It is
  the TURN that was interrupted. The row now reads `review of the interrupted turn finished: PASS` or `… BLOCK`
  when the review ran to its end, with the verdict before the cost, and `REVIEW DEFERRED, the review of the
  interrupted turn did not finish` when it made model calls and produced no report. "After the next completed
  reply" means the display of the next main-thread Stop.
- New test `tests/held-interrupted.test.ts` (run with `claude plugin test`).

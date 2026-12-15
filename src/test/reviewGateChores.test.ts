import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
// `commandWriteReason` in this file is the SCANNER's view (reviewWriteReason: global installs, builds and test runs are chores); `legacyWriteReason` is
// what every other caller (delegate gate, review-loop gate) still gets.
import { reviewWriteReason as commandWriteReason, commandWriteReason as legacyWriteReason, decisionReason, commandActions, toolUseActions } from '../cli/reviewGateTriggers'
import { scanTranscriptLines, decideGate, computeVerdict } from '../cli/reviewGate'

// TRDD-IB3SE3R5 — the significance rule on the scanner side: B1 baseline table, B2 chore class, memgrep verbs, B3 decision class,
// B4 skill/slash turns, C matrix, R1 actions. The `was` column of each B1 row is what the classifier answered BEFORE this card
// (measured on the commit this work started from, not assumed); `now` is what it answers after. Paths use /proj and /tmp.
const CWD = '/proj'
// (end of the shared constants)

suite('TRDD-IB3SE3R5 B1/B2: classification of the chore, check, read-only and build commands (was -> now)', () => {
  // [command, was, now]
  const TABLE: [string, string | null, string | null][] = [
    // the owner's B1 list
    ['npm install', null, null],
    ['npm install left-pad', 'npm install <pkg>', 'npm install <pkg>'],          // a project dependency change stays work
    ['npm i -g left-pad', 'npm install <pkg>', null],                              // a global install is a chore
    ['pnpm add -g left-pad', 'pnpm add', null],
    ['brew install jq', null, null],
    ['uv tool install ruff', null, null],
    ['cargo install ripgrep', 'cargo install <pkg>', null],
    ['pipx install black', null, null],
    ['claude plugin install x@y', null, null],
    ['claude plugin update x', null, null],
    ['ubs src/a.ts', null, null],
    ['eslint src', null, null],
    ['eslint --fix src', null, 'eslint --fix'],                                    // a fix flag turns a check into a write
    ['ruff check .', null, null],
    ['ruff check --fix .', null, 'ruff --fix'],
    ['tsc --noEmit', null, null],
    ['shellcheck x.sh', null, null],
    ['cargo clippy', null, null],
    ['cargo clippy --fix', null, 'cargo clippy --fix'],
    ['trufflehog filesystem .', null, null],
    ['gitleaks detect', null, null],
    ['memgrep new-mem-atom --page p', 'memgrep new-mem-atom', 'memgrep new-mem-atom'],
    ['memgrep update-mem-atom --page p', 'memgrep update-mem-atom', 'memgrep update-mem-atom'],
    // read-only commands never count as work (scope addition 1)
    ['tldr structure src/a.ts', null, null], ['tldr body src/a.ts --from 1 --to 5 -f text', null, null],
    ['tldr search --regex x src --lang typescript -k 100', null, null], ['tldr references foo src', null, null],
    ['jgrep "does x" /proj/src', null, null],
    ['node /Users/name/.claude/skills/quicksilver/scripts/qs.mjs filter "q" /proj/src', null, null],
    ['node ~/.claude/skills/quicksilver/scripts/qs.mjs find "x" f.ts --top 5', null, null],
    ['memgrep recall "x" dir', null, null], ['memgrep find x dir', null, null], ['memgrep overview dir', null, null],
    ['memgrep validate p.md', null, null],
    ['memgrep lint dir', null, null],                                              // lint autofixes pages by default, but the owner ruled it a CHORE in every form (formatting fixes)
    ['memgrep lint dir --no-fix', null, null], ['memgrep lint dir --diff', null, null], ['memgrep lint --help', null, null], // the pure check forms stay read
    ['memgrep lint dir --apply-fixes', null, null],
    ['memgrep recall-mem-atom ATOM-1 dir', 'memgrep recall-mem-atom', null],      // a READ alias the old -mem- test armed on
    ['memgrep recall-mem-topic x dir', 'memgrep recall-mem-topic', null],
    ['trddgrep', null, null], ['trddgrep show ABCD1234', null, null], ['trddgrep next', null, null],
    ['prrdgrep show 1', null, null], ['specgrep show 1', null, null], ['prrdgrep lint', null, null],
    ['agentlenspro statusline-history project', null, null], ['agentlenspro review-gate --directive', null, null], ['agentlenspro server status', null, null],
    ['fastedit read src/a.ts', null, null], ['fastedit diff src/a.ts', null, null],
    // test runs and build scripts are chores (scope addition 2), recognised by name and subcommand only
    ['pnpm test', null, null], ['npm test', null, null], ['pnpm run test:unit', null, null], ['npm run test', null, null],
    ['npx mocha out/test/x.js', null, null], ['cargo test', null, null], ['cargo build', null, null], ['go test ./...', null, null], ['pytest tests/x.py', null, null],
    ['node esbuild.js', 'node esbuild.js', null],
    ['pnpm run compile', 'pnpm run compile', null], ['pnpm run package', 'pnpm run package', null],
    ['pnpm run check-types', null, null], ['pnpm run compile-tests', null, null],
    ['pnpm run watch', 'pnpm run watch', 'pnpm run watch'], ['pnpm run local', 'pnpm run local', 'pnpm run local'], // long-running processes, not builds
    ['tsc', null, null], ['pnpm exec tsc -p x', null, null],
    // fastedit write verbs are work whenever the agent runs them itself (scope addition 3: already so)
    ['fastedit edit src/a.ts --replace f --snippet x', 'fastedit edit', 'fastedit edit'],
    ['fastedit create src/n.ts --content x', 'fastedit create', 'fastedit create'],
    ['fastedit batch-edit src/a.ts', 'fastedit batch-edit', 'fastedit batch-edit'],
    ['fastedit multi-edit --file-edits []', 'fastedit multi-edit', 'fastedit multi-edit'],
    ['fastedit rename-all a b', 'fastedit rename-all', 'fastedit rename-all'],
    ['fastedit move-to-file a b c', 'fastedit move-to-file', 'fastedit move-to-file'],
    ['fastedit undo src/a.ts', 'fastedit undo', 'fastedit undo'],
    ['fastedit create /tmp/x.ts --content x', null, null],                         // a scratch target is not work (rule of 2026-11-29, unchanged)
  ]
  test('every row answers its `now`; the rows that changed are exactly the ones listed', () => {
    for (const [cmd, , now] of TABLE) assert.strictEqual(commandWriteReason(cmd, CWD), now, cmd)
    const changed = TABLE.filter(([, was, now]) => was !== now).map(([c]) => c)
    assert.deepStrictEqual(changed, [
      'npm i -g left-pad', 'pnpm add -g left-pad', 'cargo install ripgrep', 'eslint --fix src', 'ruff check --fix .', 'cargo clippy --fix',
      'memgrep recall-mem-atom ATOM-1 dir', 'memgrep recall-mem-topic x dir', 'node esbuild.js', 'pnpm run compile', 'pnpm run package',
    ])
  })

  test('B2: other global installs and project dependency changes', () => {
    for (const cmd of ['npm install --global x', 'npm install -g x', 'pnpm add --global x', 'yarn global add x', 'bun add -g x', 'cargo install --path .', 'npm --location=global i x', 'npm --location global i x']) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
    }
    assert.strictEqual(commandWriteReason('npm install x --save-dev', CWD), 'npm install <pkg>')
    assert.strictEqual(commandWriteReason('pnpm add x', CWD), 'pnpm add')
    assert.strictEqual(commandWriteReason('cargo add serde', CWD), 'cargo add')
    assert.strictEqual(commandWriteReason('npm uninstall -g x', CWD), 'npm uninstall') // not an install: unchanged
  })

  test('B2: a fix flag is an EXACT token, only on the named check binaries', () => {
    assert.strictEqual(commandWriteReason('eslint --fix-dry-run src', CWD), null)
    assert.strictEqual(commandWriteReason('ruff check --fix-only .', CWD), 'ruff --fix-only')
    assert.strictEqual(commandWriteReason('ruff check --unsafe-fixes .', CWD), 'ruff --unsafe-fixes')
    assert.strictEqual(commandWriteReason('eslint --fix=true src', CWD), 'eslint --fix=true')
    assert.strictEqual(commandWriteReason('ubs --fix src', CWD), 'ubs --fix')
    assert.strictEqual(commandWriteReason('gitleaks detect --write x', CWD), 'gitleaks --write')
    assert.strictEqual(commandWriteReason('grep -w foo f', CWD), null)
    assert.strictEqual(commandWriteReason('wc -w f', CWD), null)
    assert.strictEqual(commandWriteReason('tsc --noEmit -w', CWD), null)            // watch mode, not a fix
    assert.strictEqual(commandWriteReason('cargo clippy -- --fix', CWD), null)       // after a bare -- the flag belongs to the wrapped tool
    assert.strictEqual(commandWriteReason('pnpm lint', CWD), null)                   // a package-script runner is not a chore and not work
    assert.strictEqual(commandWriteReason('npm run lint', CWD), null)
  })

  test('B2: the named janitor scripts stay chores; a plugin script named publish or carrying push/publish in its argv is work', () => {
    for (const name of ['dispatcher-stub.py', 'arm_prepare.py', 'arm_record.py', 'reload_trigger.py', 'resume_trigger.py', 'safe_delete.py']) {
      assert.strictEqual(commandWriteReason('uv run ~/.claude/plugins/cache/x/y/scripts/' + name + ' a', CWD), null, name)
    }
    assert.strictEqual(commandWriteReason('uv run "$CLAUDE_PLUGIN_ROOT/scripts/safe_delete.py" a b', CWD), null)
    assert.strictEqual(commandWriteReason('python ~/.claude/plugins/cache/x/scripts/publish.py', CWD), 'plugin script publish.py (publish)')
    assert.strictEqual(commandWriteReason('uv run ~/.claude/plugins/cache/x/scripts/release.py --push', CWD), 'plugin script release.py (publish)')
    assert.strictEqual(commandWriteReason('uv run ~/.claude/plugins/cache/x/scripts/release.py publish', CWD), 'plugin script release.py (publish)')
    assert.strictEqual(commandWriteReason('bash /Users/name/.claude/plugins/data/x/publish.sh', CWD), 'plugin script publish.sh (publish)')
    assert.strictEqual(commandWriteReason('uv run ~/.claude/plugins/cache/x/scripts/arm_prepare.py --publish', CWD), 'plugin script arm_prepare.py (publish)')
    assert.strictEqual(commandWriteReason('uv run ~/.claude/plugins/cache/x/scripts/other.py --branch pushed', CWD), null) // `pushed` is not the word push
    assert.strictEqual(commandWriteReason('uv run ./scripts/publish.py', CWD), null) // outside a plugin folder: classified as before
  })

  test('memgrep: the legacy names of the write verbs write; --help does not; lint and the read verbs do not', () => {
    for (const verb of ['new-page', 'add-atom', 'edit', 'migrate', 'new-mem-topic', 'update-mem-topic', 'replace-mem-topic', 'delete-mem-topic', 'merge-mem-topic', 'split-mem-topic', 'reference-mem-topic',
      'new-mem-atom', 'update-mem-atom', 'delete-mem-atom', 'merge-mem-atom', 'split-mem-atom', 'reference-mem-atom', 'migrate-mem-atom']) {
      assert.strictEqual(commandWriteReason('memgrep ' + verb + ' --page p', CWD), 'memgrep ' + verb, verb)
    }
    assert.strictEqual(commandWriteReason('memgrep edit --help', CWD), null)
    for (const verb of ['recall', 'find', 'overview', 'atom', 'fact', 'links', 'validate', 'index', 'reindex']) assert.strictEqual(commandWriteReason('memgrep ' + verb + ' x', CWD), null, verb)
    // lint is a CHORE in every form (owner correction 2026-11-29: formatting fixes / maintenance chores): never work, class chore; the other write verbs above stay work
    for (const cmd of ['memgrep lint x', 'memgrep lint x --apply-fixes', 'memgrep lint x --no-fix', 'memgrep lint x --diff', 'memgrep lint x --no-fix --min-severity warn']) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
      assert.deepStrictEqual(commandActions(cmd, CWD).map((a) => a.class), ['chore'], cmd)
    }
  })

  test('the chore exemptions are scanner-only: the delegate and review-loop gates still treat a global install and a build as a write', () => {
    for (const [cmd, was] of [['npm i -g left-pad', 'npm install <pkg>'], ['pnpm add -g left-pad', 'pnpm add'], ['cargo install ripgrep', 'cargo install <pkg>'],
      ['node esbuild.js', 'node esbuild.js'], ['pnpm run compile', 'pnpm run compile'], ['pnpm run package', 'pnpm run package']]) {
      assert.strictEqual(legacyWriteReason(cmd, CWD), was, cmd)
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
    }
    assert.strictEqual(legacyWriteReason('eslint --fix src', CWD), 'eslint --fix') // a fix flag is a plain classification change: every caller sees it
  })

  test('prrdgrep edit and specgrep edit are work (confirmed, unchanged)', () => {
    assert.strictEqual(commandWriteReason('prrdgrep edit 1 --expect x --replace y', CWD), 'prrdgrep edit')
    assert.strictEqual(commandWriteReason('specgrep edit 1 --expect x --replace y', CWD), 'specgrep edit')
  })
})

suite('TRDD-IB3SE3R5 B3: the decision class (inverted: every tool_use is a decision unless read-only)', () => {
  test('the read-only list is not a decision; Bash and the file editors are left to the work classifier', () => {
    for (const name of ['Read', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'ToolSearch', 'LSP', 'ListAgents', 'CronList', 'Skill', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'Bash', 'Edit', 'Write', 'NotebookEdit']) {
      assert.strictEqual(decisionReason({ name, input: {} }), null, name)
    }
    assert.strictEqual(decisionReason({ name: 'Agent', input: { subagent_type: 'Explore' } }), null)
    assert.strictEqual(decisionReason({ name: 'Agent', input: { subagent_type: 'Plan' } }), null)
  })

  test('everything else is a decision, including a tool nobody listed', () => {
    for (const name of ['SendMessage', 'CronCreate', 'CronDelete', 'RemoteTrigger', 'ScheduleWakeup', 'Artifact', 'AskUserQuestion', 'ExitPlanMode', 'Monitor', 'MultiEdit', 'SomeFutureTool']) {
      assert.strictEqual(decisionReason({ name, input: {} }), name, name)
    }
    assert.strictEqual(decisionReason({ name: 'Agent', input: { subagent_type: 'general-purpose' } }), 'Agent general-purpose')
    assert.strictEqual(decisionReason({ name: 'Agent', input: { subagent_type: 'fork' } }), 'Agent fork')
    assert.strictEqual(decisionReason({ name: 'Agent', input: {} }), 'Agent general-purpose')
  })

  test('ArtifactData / ArtifactComments: only a plainly read action is exempt; an unknown or missing action is a decision', () => {
    for (const action of ['get', 'list', 'read', 'search']) {
      assert.strictEqual(decisionReason({ name: 'ArtifactData', input: { action } }), null, action)
      assert.strictEqual(decisionReason({ name: 'ArtifactComments', input: { action } }), null, action)
    }
    for (const action of ['publish', 'delete', 'write', 'reply', 'resolve', 'get_and_delete']) assert.strictEqual(decisionReason({ name: 'ArtifactComments', input: { action } }), 'ArtifactComments ' + action, action)
    assert.strictEqual(decisionReason({ name: 'ArtifactData', input: {} }), 'ArtifactData (no action)')
  })

  test('mcp tools: whole tokens of the tool segment decide, so forget/target/thread_post never read as get/post', () => {
    for (const n of ['mcp__srv__search_mods', 'mcp__plugin_x__get_mod', 'mcp__a__list_things', 'mcp__a__readFile', 'mcp__a__find_all', 'mcp__a__browse_catalogue', 'mcp__plugin_mod-finder_mods__search_mods']) {
      assert.strictEqual(decisionReason({ name: n, input: {} }), null, n)
    }
    for (const n of ['mcp__a__get_and_delete', 'mcp__a__forget_thing', 'mcp__a__thread_post', 'mcp__a__target_update', 'mcp__a__create_issue', 'mcp__a__run_query', 'mcp__a__blacklist_add']) {
      assert.strictEqual(decisionReason({ name: n, input: {} }), n, n)
    }
  })
})

suite('TRDD-IB3SE3R5 C / B4: the review matrix over whole turns (owner examples -> no review; near-misses -> review)', () => {
  const user = (content: string): string => JSON.stringify({ type: 'user', message: { role: 'user', content } })
  const asst = (blocks: unknown[]): string => blocks.map((b) => JSON.stringify({ type: 'assistant', message: { content: [b] } })).join('\n')
  const bash = (command: string) => ({ type: 'tool_use', id: 'tb' + Math.random().toString(36).slice(2), name: 'Bash', input: { command } })
  const tool = (name: string, input: object = {}) => ({ type: 'tool_use', id: 'tt' + Math.random().toString(36).slice(2), name, input })
  const text = (t: string) => ({ type: 'text', text: t })
  const turn = (prompt: string, ...blocks: unknown[]): string[] => [user(prompt), ...blocks.map((b) => asst([b]))]
  const verdict = (lines: string[]) => { const scan = scanTranscriptLines(lines, CWD); return { scan, demand: decideGate(scan) } }
  const JANITOR_ARM = '<command-message>ai-maestro-janitor:janitor-arm</command-message> <command-name>/ai-maestro-janitor:janitor-arm</command-name>'
  const SLASH = '<command-message>review</command-message> <command-name>/review</command-name>'
  const STUB = 'uv run ~/.claude/plugins/data/ai-maestro-janitor-ai-maestro-plugins/scripts/dispatcher-stub.py'

  const NO_REVIEW: [string, string[]][] = [
    ['answer only', turn('what is x?', text('x is y'))],
    ['only tldr / jgrep / qs calls', turn('find it', bash('tldr structure src/a.ts'), bash('jgrep "x" /proj/src'), bash('node ~/.claude/skills/quicksilver/scripts/qs.mjs filter "q" /proj/src'), tool('Read', { file_path: '/proj/a.ts' }), tool('Grep', { pattern: 'x' }), text('found'))],
    ['only a test file and a build', turn('check', bash('npx mocha out/test/x.js'), bash('pnpm run compile'), bash('node esbuild.js'), bash('pnpm run check-types'), text('green'))],
    ['plugin load and update', turn('update', bash('claude plugin update x@y'), bash('claude plugin install z@y'))],
    ['installing a tool', turn('install', bash('brew install jq'), bash('npm i -g left-pad'), bash('cargo install ripgrep'), bash('uv tool install ruff'))],
    ['a secrets scan and a linter without acting on the results', turn('scan', bash('trufflehog filesystem .'), bash('gitleaks detect'), bash('ubs src/a.ts'), bash('eslint src'), bash('ruff check .'), bash('tsc --noEmit'))],
    ['a janitor heartbeat that spawns its agent and arms a cron', turn('[janitor-heartbeat]\nrun it', bash(STUB), tool('Agent', { subagent_type: 'ai-maestro-janitor:janitor-memory-subconscious-agent', prompt: 'STATE_DIR=x' }), tool('SendMessage', { to: 'a', message: 'resume' }), tool('CronCreate', { prompt: '[janitor-heartbeat]' }))],
    ['a janitor arm slash command (cron calls and its scripts)', turn(JANITOR_ARM, tool('Skill', { skill: 'ai-maestro-janitor:janitor-arm' }), tool('CronList'), tool('CronDelete', { id: 'x' }), tool('CronCreate', { prompt: '[janitor-heartbeat]' }), bash(STUB))],
    ['B4: a slash-command turn that only runs chores and loads a skill', turn(SLASH, tool('Skill', { skill: 'some-skill' }), bash('claude plugin update x'), bash('pnpm run compile'), bash('npx mocha out/test/x.js'))],
    ['B4: a Skill-opened turn that only runs a chore', turn('run the skill', tool('Skill', { skill: 'npm-pre-publish-checklist' }), bash('pnpm run check-types'))],
    ['read-only memgrep / trddgrep / fastedit', turn('look', bash('memgrep recall x dir'), bash('trddgrep show ABCD1234'), bash('fastedit read src/a.ts'), bash('fastedit diff src/a.ts'))],
    ['a REVIEW fork and a MEASURE fork alone are the review machinery, not a decision', turn('review', tool('Agent', { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nx' }), tool('Agent', { subagent_type: 'fork', prompt: 'ROLE: MEASURE\nx' }))],
    ['an Explore / Plan spawn', turn('look', tool('Agent', { subagent_type: 'Explore', prompt: 'find x' }), tool('Agent', { subagent_type: 'Plan', prompt: 'plan x' }))],
    ['a write to the scratchpad', turn('note', bash('echo x > /tmp/a.txt'), tool('Write', { file_path: '/tmp/b.txt', content: 'x' }))],
  ]
  for (const [name, lines] of NO_REVIEW) {
    test('NO review: ' + name, () => {
      const { scan, demand } = verdict(lines)
      assert.strictEqual(scan.work, null, 'work')
      assert.strictEqual(scan.decision, null, 'decision')
      assert.strictEqual(demand, null, 'demand')
    })
  }

  const REVIEW: [string, string[], 'work' | 'decision'][] = [
    ['eslint --fix', turn('fix', bash('eslint --fix src')), 'work'],
    ['ruff --fix', turn('fix', bash('ruff check --fix .')), 'work'],
    ['cargo clippy --fix', turn('fix', bash('cargo clippy --fix')), 'work'],
    ['a skill run that edits src/', turn(SLASH, tool('Skill', { skill: 's' }), tool('Edit', { file_path: '/proj/src/a.ts' })), 'work'],
    ['an answer turn that also merges a PR', turn('what is x?', text('x is y'), bash('gh pr merge 12 --merge')), 'work'],
    ['one fastedit edit', turn('go', bash('fastedit edit src/a.ts --replace f --snippet x')), 'work'],
    ['a project dependency change', turn('add', bash('pnpm add left-pad')), 'work'],
    ['a plugin publish script', turn('ship', bash('python ~/.claude/plugins/cache/x/scripts/publish.py')), 'work'],
    ['a turn whose only action is a SendMessage granting another agent permission', turn('ok', tool('SendMessage', { to: 'worker-1', message: 'you may push to main' })), 'decision'],
    ['a general-purpose agent spawn', turn('go', tool('Agent', { subagent_type: 'general-purpose', prompt: 'do x' })), 'decision'],
    ['an AskUserQuestion', turn('go', tool('AskUserQuestion', { questions: [] })), 'decision'],
    ['an MCP write tool nobody listed', turn('go', tool('mcp__srv__create_issue', { title: 'x' })), 'decision'],
    ['a cron created outside a janitor turn', turn('remind me', tool('CronCreate', { prompt: 'x' })), 'decision'],
    ['a prompt that merely mentions the janitor', turn('please do the janitor thing', tool('SendMessage', { to: 'a', message: 'x' })), 'decision'],
    ['work inside a janitor turn still counts', turn('[janitor-resume]\nresume', tool('Edit', { file_path: '/proj/src/a.ts' })), 'work'],
  ]
  for (const [name, lines, kind] of REVIEW) {
    test('REVIEW: ' + name, () => {
      const { scan, demand } = verdict(lines)
      assert.strictEqual(demand, 'review')
      if (kind === 'work') assert.notStrictEqual(scan.work, null)
      else { assert.strictEqual(scan.work, null); assert.notStrictEqual(scan.decision, null) }
    })
  }

  test('TaskCreate / TaskUpdate: status-only is bookkeeping, an owner or assignee is a delegation (decision)', () => {
    assert.strictEqual(decisionReason({ name: 'TaskUpdate', input: { taskId: '1', status: 'completed' } }), null)
    assert.strictEqual(decisionReason({ name: 'TaskCreate', input: { subject: 'x' } }), null)
    assert.strictEqual(decisionReason({ name: 'TaskUpdate', input: { taskId: '1', owner: 'worker-1' } }), 'TaskUpdate owner=worker-1')
    assert.strictEqual(decisionReason({ name: 'TaskCreate', input: { subject: 'x', assignee: 'worker-2' } }), 'TaskCreate owner=worker-2')
    assert.strictEqual(decisionReason({ name: 'TaskUpdate', input: { taskId: '1', owner: '  ' } }), null)
    const done = verdict(turn('go', tool('TaskUpdate', { taskId: '1', status: 'completed' })))
    assert.strictEqual(done.demand, null)
    const delegated = verdict(turn('go', tool('TaskUpdate', { taskId: '1', owner: 'worker-1' })))
    assert.strictEqual(delegated.demand, 'review')
    assert.deepStrictEqual(delegated.scan.decision?.reasons, ['TaskUpdate owner=worker-1'])
  })

  for (const name of ['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList']) {
    test('NO review: a turn whose only tool is ' + name + ' (session bookkeeping)', () => {
      const { scan, demand } = verdict(turn('plan it', tool(name, { todos: [] }), text('listed')))
      assert.strictEqual(scan.decision, null)
      assert.strictEqual(demand, null)
    })
  }
  for (const name of ['ExitPlanMode', 'Monitor']) {
    test('REVIEW: ' + name + ' stays a decision', () => {
      const { scan, demand } = verdict(turn('go', tool(name, {})))
      assert.deepStrictEqual(scan.decision?.reasons, [name])
      assert.strictEqual(demand, 'review')
    })
  }

  test('a credited REVIEW fork after a decision releases the gate, and the decision is still reported', () => {
    const lines = turn('go', tool('SendMessage', { to: 'a', message: 'x' }), tool('Agent', { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nattack it' }))
    const { scan, demand } = verdict(lines)
    assert.strictEqual(demand, null)
    assert.deepStrictEqual(scan.decision?.reasons, ['SendMessage'])
  })

  test('a decision AFTER the review fork re-arms; the reasons are distinct and in order', () => {
    const lines = turn('go', tool('Agent', { subagent_type: 'fork', prompt: 'ROLE: REVIEW\nx' }), tool('SendMessage', { to: 'a', message: 'x' }), tool('CronCreate', { prompt: 'p' }), tool('SendMessage', { to: 'a', message: 'y' }))
    const { scan, demand } = verdict(lines)
    assert.strictEqual(demand, 'review')
    assert.deepStrictEqual(scan.decision?.reasons, ['SendMessage', 'CronCreate'])
  })

  test('a heartbeat floor clears the decisions and actions before it; a decision after it counts', () => {
    const lines = turn('go', tool('SendMessage', { to: 'a', message: 'x' }))
    const { scan } = verdict([...lines, user('[janitor-heartbeat]\nbeat')])
    assert.strictEqual(scan.decision, null)
    assert.deepStrictEqual(scan.actions, [])
  })

  test('computeVerdict reports decision, decisionReasons and actions beside work (work null, decision true)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-ib3-'))
    try {
      const turnStart = JSON.stringify({ type: 'user', isSidechain: false, message: { role: 'user', content: 'ok' }, turnOrigin: 'human', turnPosition: { promptIndex: 1, turnIndex: 1 } })
      const file = path.join(dir, 't.jsonl')
      fs.writeFileSync(file, [turnStart, asst([tool('SendMessage', { to: 'worker-1', message: 'you may push' })])].join('\n') + '\n')
      const v = computeVerdict({ transcript_path: file, cwd: CWD })
      assert.strictEqual(v.demands, true)
      assert.strictEqual(v.work, null)
      assert.strictEqual(v.decision, true)
      assert.deepStrictEqual(v.decisionReasons, ['SendMessage'])
      assert.match(v.reasons[0], /decision-class action/)
      assert.deepStrictEqual(v.actions, [{ tool: 'SendMessage', argv: ['to=worker-1', 'message=you may push'], target: null, class: 'decision' }])
      fs.writeFileSync(file, [turnStart, asst([text('x is y')])].join('\n') + '\n')
      const clean = computeVerdict({ transcript_path: file, cwd: CWD })
      assert.strictEqual(clean.demands, false)
      assert.strictEqual(clean.decision, false)
      assert.deepStrictEqual(clean.decisionReasons, [])
      assert.deepStrictEqual(clean.actions, [])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

suite('TRDD-IB3SE3R5 R1: the actions array (tool, argv, target, class)', () => {
  const classes = (cmd: string): string[] => commandActions(cmd, CWD).map((a) => a.class)

  test('destructive: rm, git reset --hard, git branch -D, git clean, git checkout -- <path>, safe-delete, --force/-f on push or a delete command', () => {
    for (const cmd of [
      'rm -rf src/x', 'git reset --hard HEAD~1', 'git branch -D old', 'git clean -fd', 'git checkout -- src/a.ts',
      'uv run ~/.claude/plugins/cache/x/scripts/safe_delete.py src/a.ts', 'safe-delete src/a.ts',
      'git push --force origin main', 'git push -f', 'git push --force-with-lease', 'git push origin --delete old', 'git push origin :old',
      'gh release delete v1 --yes', 'gh api -X DELETE repos/a/b/git/refs/heads/x', 'foo delete --force', 'foo rm -f x', 'find . -delete', 'git branch -d --force old',
    ]) assert.deepStrictEqual(classes(cmd), ['destructive'], cmd)
    assert.deepStrictEqual(classes('rm -f /tmp/x'), [])               // an ephemeral removal is not consequential
    assert.deepStrictEqual(classes('git checkout main'), ['work'])    // switching is not `checkout -- <path>`
    assert.deepStrictEqual(classes('git reset HEAD~1'), ['work'])     // soft reset is not destructive
  })

  test('outward: push, publish and release, mutating gh', () => {
    for (const cmd of ['git push origin main', 'gh pr merge 1', 'gh issue create -t x', 'npm publish', 'cargo publish', 'gh release create v1', 'gh workflow run publish.yml', 'python ~/.claude/plugins/cache/x/scripts/publish.py']) {
      assert.deepStrictEqual(classes(cmd), ['outward'], cmd)
    }
  })

  test('work, chore and read-only', () => {
    for (const cmd of ['git commit -m x', 'eslint --fix src', 'pnpm add x', 'fastedit edit src/a.ts --replace f --snippet x', 'echo x > src/a.ts']) assert.deepStrictEqual(classes(cmd), ['work'], cmd)
    for (const cmd of ['npm i -g x', 'brew install jq', 'pnpm run compile', 'npx mocha out/x.js', 'cargo test', 'claude plugin update x', 'uv run ~/.claude/plugins/cache/x/scripts/dispatcher-stub.py', 'eslint src', 'pnpm test']) assert.deepStrictEqual(classes(cmd), ['chore'], cmd)
    for (const cmd of ['tldr structure a.ts', 'git status', 'jgrep "x" /proj', 'fastedit read a.ts', 'memgrep recall x dir', 'pnpm lint', 'ls -la']) assert.deepStrictEqual(classes(cmd), [], cmd)
  })

  test('a chained command yields one action per consequential segment', () => {
    assert.deepStrictEqual(classes('git add a && git commit -m x && git push origin main'), ['work', 'outward'])
    assert.deepStrictEqual(classes('npm i -g x; rm -rf src/y; tldr structure a.ts'), ['chore', 'destructive'])
  })

  test('targets: card + field + new value for trddgrep writes, the path for edits', () => {
    // a trddgrep write is a write into the design tree: class design (see reviewGateDesign.test.ts), still work for the demand
    assert.deepStrictEqual(commandActions('trddgrep move TRDD-ib3se3r5 ai_review', CWD)[0], { tool: 'Bash', argv: ['trddgrep', 'move', 'TRDD-ib3se3r5', 'ai_review'], target: { card: 'IB3SE3R5', field: 'column', value: 'ai_review' }, class: 'design' })
    assert.deepStrictEqual(commandActions('trddgrep set ABCD1234 status done', CWD)[0].target, { card: 'ABCD1234', field: 'status', value: 'done' })
    assert.deepStrictEqual(commandActions('trddgrep --design-dir design append ABCD1234 "## H" "a line"', CWD)[0].target, { card: 'ABCD1234', field: '## H', value: 'a line' })
    assert.deepStrictEqual(commandActions('fastedit edit src/a.ts --replace f --snippet x', CWD)[0].target, { path: 'src/a.ts' })
    assert.deepStrictEqual(commandActions('echo x > src/a.ts', CWD)[0].target, { path: 'src/a.ts' })
    // two moves of one card to different columns are different actions; the identical move twice is the same action
    const a = commandActions('trddgrep move ABCD1234 dev', CWD)[0]
    const b = commandActions('trddgrep move ABCD1234 testing', CWD)[0]
    assert.notDeepStrictEqual(a, b)
    assert.deepStrictEqual(a, commandActions('trddgrep move ABCD1234 dev', CWD)[0])
  })

  test('argv keeps real paths, refs and values; only timestamps and temp-file names are normalized', () => {
    assert.deepStrictEqual(commandActions('rm -rf src/old-dir', CWD)[0].argv, ['rm', '-rf', 'src/old-dir'])
    assert.deepStrictEqual(commandActions('git push origin feat/x', CWD)[0].argv, ['git', 'push', 'origin', 'feat/x'])
    assert.deepStrictEqual(commandActions('git commit -m "run 2026-11-29T21:07:17+0100"', CWD)[0].argv, ['git', 'commit', '-m', 'run <ts>'])
    assert.deepStrictEqual(commandActions('fastedit create src/n.ts --content-file /tmp/abc.XYZ123', CWD)[0].argv, ['fastedit', 'create', 'src/n.ts', '--content-file', '<tmp>'])
    assert.deepStrictEqual(commandActions('gh pr merge 12', CWD)[0].argv, ['gh', 'pr', 'merge', '12'])
  })

  test('fastedit create takes its target after the value of --content-file, not the temp file (issue 45)', () => {
    assert.deepStrictEqual(commandActions('fastedit create --content-file /tmp/abc.XYZ123 src/n.ts', CWD)[0].target, { path: 'src/n.ts' })
    assert.deepStrictEqual(commandActions('fastedit create src/n.ts --content-file /tmp/x', CWD)[0].target, { path: 'src/n.ts' })
  })

  test('tool_use blocks: an edit is work with its path, a scratch edit and a read are nothing, a decision carries its input as key=value argv', () => {
    assert.deepStrictEqual(toolUseActions({ name: 'Edit', input: { file_path: '/proj/src/a.ts' } }, CWD), [{ tool: 'Edit', argv: ['/proj/src/a.ts'], target: { path: '/proj/src/a.ts' }, class: 'work' }])
    assert.deepStrictEqual(toolUseActions({ name: 'Write', input: { file_path: '/tmp/x.txt' } }, CWD), [])
    assert.deepStrictEqual(toolUseActions({ name: 'Read', input: { file_path: '/proj/a.ts' } }, CWD), [])
    assert.deepStrictEqual(toolUseActions({ name: 'Agent', input: { subagent_type: 'Explore', prompt: 'x' } }, CWD), [])
    assert.deepStrictEqual(toolUseActions({ name: 'CronCreate', input: { prompt: 'p', cron: '0 * * * *' } }, CWD), [{ tool: 'CronCreate', argv: ['prompt=p', 'cron=0 * * * *'], target: null, class: 'decision' }])
  })
})

import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  commandWriteReason, isEphemeralTarget, shellWords, textArms, PROPOSAL_MARKER,
  GIT_WRITE_SUBCOMMANDS, GH_MUTATING_VERBS, PKG_WRITE_VERBS, ALL_ARGS_ARE_TARGETS, LAST_ARG_IS_TARGET,
  scriptRunnerReason, isNeverGatedTarget, isNoReviewSentinel, NO_REVIEW_SENTINEL, NO_REVIEW_SENTINEL_EXAMPLES,
  commandWriteReasons, commandActions,
} from '../cli/reviewGateTriggers'
import { stripHeredocBodies, recordWrite } from '../cli/reviewGateTriggers'

// WHAT ARMS the review gate (TRDD-0E3W5C45). The ARM rows are the guard against the fail-OPEN
// direction (a write that goes unreviewed); the PASS rows guard the fail-CLOSED direction (the
// idle-turn livelock — every PASS row also passed the OLD gate, which armed Bash only on `git
// commit`). Both are needed: a gate that never arms is green on the PASS table alone.
// Paths use `/proj` and `/tmp` — a `/Users/<name>` fixture would trip check-identities.

const CWD = '/proj'
// The suffix every armed removal (rm, unlink, rmdir) reason carries: the owner's decision to use the janitor safe-delete.
const SAFE_DELETE = ' (use the janitor safe-delete: recoverable)'

suite('review-gate triggers: a $VAR/suffix write target resolves through the recorded literal', () => {
  test('a redirect to $SP/f.py after SP=/tmp/x is scratch, not work', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > $SP/f.py', CWD), null)
  })

  test('a quoted "$SP/f.json" redirect after SP=/tmp/x is scratch, not work', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; q > "$SP/f.json"', CWD), null)
  })

  test('the braced ${SP}/f form after SP=/tmp/x is scratch, not work', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > ${SP}/f', CWD), null)
  })

  test('a "$SP"/f write after SP=/tmp/x is scratch: the quoted suffix still resolves to /tmp/x/f', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > "$SP"/f', CWD), null)
  })

  test('a $SP"/f" write after SP=/tmp/x is scratch: the shell joins the quoted suffix to /tmp/x/f', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > $SP"/f"', CWD), null)
  })

  test('a $SP/../../etc/f escape from the recorded /tmp/x still arms', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > $SP/../../etc/f', CWD), 'redirect into $SP/../../etc/f')
  })

  test('a $SP reassigned to a repo path before the write still arms', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; SP=src; cat > $SP/f', CWD), 'redirect into $SP/f')
  })

  test('an assignment in a segment that also runs a command records nothing, so $SP/f still arms', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x cat > $SP/f', CWD), 'redirect into $SP/f')
  })

  test('a $SP/$OTHER suffix (an expansion in the LAST component) under a recorded /tmp literal arms (TRDD-5UFK1H6E: an unresolved last component is a write)', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > $SP/$OTHER', CWD), 'redirect into $SP/$OTHER')
  })

  test('a $SP/$OTHER/f suffix (an expansion in a DIRECTORY component) still arms', () => {
    assert.strictEqual(commandWriteReason('SP=/tmp/x; cat > $SP/$OTHER/f', CWD), 'redirect into $SP/$OTHER/f')
  })

  test('a $UNSET/f target with no recorded literal still arms', () => {
    assert.strictEqual(commandWriteReason('cat > $UNSET/f', CWD), 'redirect into $UNSET/f')
  })
})

// gh#22: a write target whose DIRECTORY is a literal exempt one (/tmp, /private/tmp, the macOS TMPDIR, /dev/null,
// the project's reports/ or a *_dev/ folder) is scratch even when its LAST path component holds `$var`, `${var}` or
// `$(…)`: a read-only diagnostic loop that writes `> /tmp/x-$id.txt` demanded a full review fork before. A variable in a
// DIRECTORY component still arms unless a same-command literal assignment is substituted first, and every other path
// outside the repository (`~/.claude` config and rules, any non-temp path) still arms: those writes are reviewable work.
suite('review-gate triggers: a dynamic LAST path component under a literal exempt directory (gh#22)', () => {
  // Every PASS row armed on the code before gh#22: the `$` (or, for the macOS TMPDIR rows, the unlisted /var/folders)
  // made isEphemeralTarget false and only a declared-role worker had the dynamic-name exemption.
  const PASS = [
    'for id in a b; do tldr search x > /tmp/claude-hd-$id.txt; done',                     // the loop of the issue comment
    'for side in a b; do cmd > /tmp/claude-inuse-$side.txt; done',
    'D=/tmp/x; for side in a b; do cmd > $D/inuse-strict-$side.txt; done',               // $D assigned a literal exempt dir
    'D=/tmp/x; for i in 1 2; do cmd > ${D}/f-$i.txt; done',                              // braced directory variable
    'echo x > reports_dev/x/$(date +%s).md',                                              // unquoted: the tokenizer cuts it at `$(`
    'echo x > "reports_dev/x/$(date +%s).md"',                                           // quoted: seen whole
    'fastedit create reports_dev/sonnet-worker/$(date +%s)-t.md --content x',
    'echo x > /var/folders/ab/cd1234/T/x.txt',                                             // macOS TMPDIR, literal
    'echo x > /dev/null',
  ]
  // The ARM rows hold the new exemption to the decided scope. They also armed before gh#22: each is a control that the
  // exemption did not reach beyond its rule, not a regression pin.
  const ARM: [string, string][] = [
    ['echo x > /tmp/$d/x.txt', 'redirect into /tmp/$d/x.txt'],                 // a variable in a DIRECTORY component
    ['echo x > /tmp/x-$id/../../src/a.ts', 'redirect into /tmp/x-$id/../../src/a.ts'], // the dynamic part climbs out
    ['echo x > $D/x-$i.txt', 'redirect into $D/x-$i.txt'],                    // $D never assigned in the command
    ['for D in /tmp/*; do echo x > $D/f; done', 'redirect into $D/f'],          // a glob loop records no literal values
    ['D=/tmp/x; D=$X; echo x > $D/a-$i.txt', 'redirect into $D/a-$i.txt'],   // a reassignment deletes the literal
    ['D=/proj/src; echo x > $D/x-$i.txt', 'redirect into $D/x-$i.txt'],       // assigned, but to a non-exempt directory
    ['echo x > ' + '~' + '/.claude/settings.json', 'redirect into ' + '~' + '/.claude/settings.json'], // config outside the repo
    ['echo x > ' + '~' + '/.claude/rules/x-$i.md', 'redirect into ' + '~' + '/.claude/rules/x-$i.md'],
    ['echo x > /opt/out/x-$i.txt', 'redirect into /opt/out/x-$i.txt'],          // outside the repo, not a temp path
    ['echo x > /tmp/../etc/x-$i', 'redirect into /tmp/../etc/x-$i'],            // `..` in the directory is normalised first
    ['echo x > src/x-$i.ts', 'redirect into src/x-$i.ts'],                      // inside the repo
    ['echo x > /tmp/x/$(printf ../src)/a.ts', 'redirect into /tmp/x/$'],        // a cut `$(…)` holding a `/`
    ['cp x reports/$(printf ..)', 'cp reports/$'],                              // a cut `$(…)` that spells `..`
    ['fastedit create src/x-$i.ts --content x', 'fastedit create'],
    ['echo x > /var/folders/ab/cd1234/C/x.txt', 'redirect into /var/folders/ab/cd1234/C/x.txt'], // the cache dir, not TMPDIR
    ['echo x > /var/folders/ab/T/x.txt', 'redirect into /var/folders/ab/T/x.txt'],               // a level missing
  ]

  test('every PASS row is scratch: nothing demands a review', () => {
    for (const cmd of PASS) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
      assert.deepStrictEqual(commandWriteReasons(cmd, CWD), [], cmd)
    }
  })

  test('every ARM row still arms with the reason the message prints', () => {
    for (const [cmd, why] of ARM) assert.strictEqual(commandWriteReason(cmd, CWD), why, cmd)
  })

  // gh#22, review addition 2: a loop whose values are all literal in the same command is judged value by value (each
  // value substituted, `..` and `/` resolved by isEphemeralTarget) instead of exempting the file-name variable on faith.
  test('a for loop over literal values: exempt only when EVERY substituted target stays exempt', () => {
    assert.strictEqual(commandWriteReason('for v in a b c; do echo > /tmp/x-$v.txt; done', CWD), null, 'all values stay under /tmp')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > /tmp/x/$v; done', CWD), null, 'the loop variable as the whole last component')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > /tmp/$v/f; done', CWD), null, 'a literal value in a DIRECTORY component is resolved too')
    assert.strictEqual(commandWriteReason('for v in a ../../etc; do echo > /tmp/x/$v; done', CWD), 'redirect into /tmp/x/$v', 'one value escapes /tmp')
    assert.strictEqual(commandWriteReason('for v in a ../b; do echo > /tmp/x/$v; done', CWD), null, '`../b` is /tmp/b: still under /tmp')
    assert.strictEqual(commandWriteReason('for v in a /proj/src/f; do echo > /tmp/x-$v; done', CWD), null, 'a value holding `/` is joined, not absolute')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > $v; done', CWD), 'redirect into $v', 'the whole target is the variable: values `a` `b` are in the repo')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > /tmp/x/${v}.txt; done', CWD), null, 'braced')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > /tmp/x/$v; done; v=../../etc; echo > /tmp/x/$v', CWD), 'redirect into /tmp/x/$v', 'a plain assignment after the loop drops its values: an unresolved last component arms (TRDD-5UFK1H6E)')
  })

  test('a for loop over a glob or a substitution records no values: the file-name rule applies', () => {
    assert.strictEqual(commandWriteReason('for v in /tmp/*; do echo > /tmp/x-$v; done', CWD), 'redirect into /tmp/x-$v')
    assert.strictEqual(commandWriteReason('for v in $(ls); do echo > /tmp/x-$v; done', CWD), 'redirect into /tmp/x-$v')
    assert.strictEqual(commandWriteReason('for v in a b; do echo > src/$v; done', CWD), 'redirect into src/$v', 'a literal loop does not make a repo path scratch')
  })

  test('a for loop variable replaces an earlier NAME=literal, so the stale literal is not used', () => {
    assert.strictEqual(commandWriteReason('D=/tmp/x; for D in src; do echo > $D/f; done', CWD), 'redirect into $D/f')
    assert.strictEqual(commandWriteReason('D=/proj/src; for D in /tmp/a; do echo > $D/f; done', CWD), null)
  })

  test('a scratch write chained to a real write reports only the real one', () => {
    assert.deepStrictEqual(commandWriteReasons('for i in 1 2; do cmd > /tmp/x-$i.txt; done; git commit -m x', CWD), ['git commit'])
    assert.deepStrictEqual(commandWriteReasons('cmd > /tmp/x-$(date +%s).txt; echo y > src/a.ts', CWD), ['redirect into src/a.ts'])
  })

  // Owner decision 2026-11-29: "just use janitor safe delete". A removal (rm, unlink, rmdir) is released ONLY when its
  // RESOLVED target (after the same-command assignment and the literal-loop expansion) is a literal path, with no `$` except `$$`,
  // backtick, `*`, `?` or `[`, strictly INSIDE an exempt directory; everything else arms, for every caller, with the reason
  // `<verb> <target> (use the janitor safe-delete: recoverable)`. The one release kept is a role worker's own same-command
  // `$(mktemp -d)` directory. Outcome changes versus f6d06856: `rm reports_dev/$(date +%s)-x.log`, `rm -rf
  // reports_dev/x-$i.txt` and `rm -rf /tmp/x-$i` went from released to ARMED (a name with literal text beside an expansion
  // was released then); `rmdir src/x` went from not classified to ARMED (like `rm`); every other row keeps its outcome, and
  // every armed reason gained the safe-delete suffix.
  test('a removal whose target is not a plain literal path inside an exempt directory arms', () => {
    const arm = (cmd: string, why: string): void => assert.strictEqual(commandWriteReason(cmd, CWD), why + SAFE_DELETE, cmd)
    arm('rm -rf reports_dev/$X', 'rm reports_dev/$X')
    arm('rm reports_dev/$(date +%s)-x.log', 'rm reports_dev/$')        // changed: released before (tail is literal text)
    arm('rm -rf /tmp/x-$i', 'rm /tmp/x-$i')                            // changed: released before
    arm('rm -rf /tmp/x-$RANDOM', 'rm /tmp/x-$RANDOM')                  // $RANDOM is empty under dash and POSIX sh: rm -rf /tmp/x- is fine, /tmp/$RANDOM is all of /tmp
    arm('rm -rf /tmp/x-$RANDOMx', 'rm /tmp/x-$RANDOMx')                // $RANDOMx is another variable, empty when unset: must stay armed
    arm('rm -rf reports_dev/*', 'rm reports_dev/*')
    arm('rm -rf reports_dev', 'rm reports_dev')                        // the exempt root itself is not inside it
    arm('rm -rf /tmp/', 'rm /tmp/')
    arm('rm -rf reports_dev/', 'rm reports_dev/')                      // trailing slash: isEphemeralTarget resolves it to the root, not inside it
    arm('rm -rf reports_dev/$X*', 'rm reports_dev/$X*')               // a glob after an expansion
    arm('rm -rf reports_dev/$X/', 'rm reports_dev/$X/')
    arm('rm -r docs_dev/$(cat f)', 'rm docs_dev/$')                   // cut by the tokenizer
    arm('rm reports_dev/$(date +%s)_x.log', 'rm reports_dev/$')
    arm('rm -rf /tmp/${X}', 'rm /tmp/${X}')
    arm('rm -rf /tmp/{a,../etc}', 'rm /tmp/{a,../etc}')                // brace expansion can leave /tmp; isEphemeralTarget rejects `{}`
    arm('X=; rm -rf reports_dev/$X', 'rm reports_dev/$X')
    arm('unlink src/a.ts', 'unlink src/a.ts')
    arm('rmdir src/x', 'rmdir src/x')                                  // changed: not classified before
    arm('rmdir /tmp/$X', 'rmdir /tmp/$X')
    arm('rm -rf src/x', 'rm src/x')
    assert.deepStrictEqual(commandWriteReasons('rm -rf reports_dev/$X', CWD, { roleScratch: true }), ['rm reports_dev/$X' + SAFE_DELETE], 'the same for a role worker')
  })

  test('a removal of a literal path inside an exempt directory, or of a resolved literal, stays released', () => {
    assert.strictEqual(commandWriteReason('rm -rf /tmp/x', CWD), null)
    assert.strictEqual(commandWriteReason('rm -f /tmp/x.$$', CWD), null, 'control: $$ expands to digits, never empty')
    assert.strictEqual(commandWriteReason('rm reports_dev/old.md', CWD), null)
    assert.strictEqual(commandWriteReason('unlink /tmp/x', CWD), null)
    assert.strictEqual(commandWriteReason('rmdir /tmp/x', CWD), null)
    assert.deepStrictEqual(commandWriteReasons('D=/tmp/x; rm -rf $D', CWD), [], 'an assigned literal resolves before the check')
    assert.deepStrictEqual(commandWriteReasons('for i in 1 2; do rm -rf /tmp/x-$i; done', CWD), [], 'a literal loop is judged value by value')
    assert.deepStrictEqual(commandWriteReasons('D="$(mktemp -d -t fe)"\nrm -rf "$D"', CWD, { roleScratch: true }), [], "a role worker's own mktemp directory")
  })

  test('the new removal rule leaves every other verb on the dynamic-name release', () => {
    assert.strictEqual(commandWriteReason('echo x > /tmp/$(date +%s).txt', CWD), null, 'control: redirect')
    assert.notStrictEqual(commandWriteReason('touch /tmp/$X', CWD), null, 'control: touch')
  })
})

suite('review-gate triggers: same-command variables and the last path component (TRDD-5UFK1H6E)', () => {
  // Rule (1): a `$VAR` in an assignment takes the literal value an earlier segment gave VAR. Rule (2), narrowed: an unresolved `$VAR`
  // as the last path component stays a write; the only substitution that component may hold is `$(date +FORMAT)`, FORMAT with no `/`.
  const PASS_NEW = [
    'S=/tmp/x; T=$S/t.jsonl; printf a > $T',                                              // rule (1): the literal reaches the target
    'f=/proj/reports_dev/x/$(date +%s)-a.md; echo a > "$f"',                              // rule (2): a date stamp as the last component
    'echo x > /tmp/$(date +%s).md',
  ]
  const ARM_NEW = [
    'S=/repo/src; T=$S/t.jsonl; printf a > $T',                                           // a variable resolving to a non-ephemeral path
    'S=/tmp/..; T=$S/repo/a; printf a > $T',                                              // `..` in the resolved path
    'S=/tmp/x; S=/repo/src; T=$S/a; printf a > $T',                                       // T takes the value S had when T was set
    'D=$(date); S=/tmp/$D/x; printf a > $S',                                              // a dynamic DIRECTORY component
    'D=$(date); echo x > /tmp/$D/x',
    'D=reports_dev/x; cmd > $D/a-$i.txt',                                                  // an unresolved $i as the last component
    'echo x > /tmp/$X',
    'echo x > /tmp/$(cat p)',
    'echo x > /tmp/f-${id}.txt',
    'echo x > /private/tmp/f-$id.txt',
    'echo x > /proj/reports_dev/x/$i.md',
    'echo x > reports/x/y-$i.md',
    'cmd | tee /tmp/a-$i.txt', 'cp x reports/y-$i.txt', 'mv x /private/tmp/m-${i}.txt', 'touch /tmp/t-$i',
    'fastedit create /tmp/f-$i.md --content x',
    'echo x > /private/var/folders/ab/cd1234/T/x-$i.txt',
    'f=/repo/reports_dev/x/$(echo ../../src); echo a > "$f"',                              // a substitution holding `..`
    'f=/tmp/$(echo ../repo/src)/a; echo a > "$f"',                                         // a substitution holding `/`
    'f=/tmp/$(cat p); echo a > "$f"',
    'f=/tmp/$X; echo a > "$f"',
    'f=/repo/src/x$(date +%s); echo a > "$f"',                                             // a stamp in a non-ephemeral directory
    'f=/repo/reports_dev/x/$(date +%s); f=/repo/src/a; echo a > "$f"',                     // reassigned to a non-ephemeral path
    'f=/repo/reports_dev/x/$(echo a > /repo/src/x); echo a > "$f"',                        // the substitution's own text writes
    'echo x > /tmp/$(echo a > /repo/src/x)',
  ]
  test('the PASS rows are scratch', () => {
    for (const cmd of PASS_NEW) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
      assert.deepStrictEqual(commandWriteReasons(cmd, CWD), [], cmd)
    }
  })
  test('the ARM rows arm', () => {
    for (const cmd of ARM_NEW) {
      assert.notStrictEqual(commandWriteReason(cmd, CWD), null, cmd)
      assert.ok(commandWriteReasons(cmd, CWD).length > 0, cmd)
    }
  })
})

suite('review-gate triggers: write-shaped commands', () => {
  // Real shapes from this session's own JSONL (41 distinct main-conversation commands), genericized.
  const ARM: [string, string][] = [
    ['git commit -m x', 'git commit'],
    ['git -C /proj push', 'git push'],
    ['git add a && git commit -F - <<\'EOF\'\nsubject\nEOF', 'git commit'],
    ['git status\ngit commit -m x', 'git commit'],           // a NEWLINE is a command boundary (review 2026-09-08)
    ['X=$(git commit -m x)', 'git commit'],                  // so is `$(`
    ['echo `git commit -m x`', 'git commit'],                // and a backtick
    ['bash -c \'git commit -m x\'', 'git commit'],           // a shell given a string runs it
    ['eval "git push"', 'git push'],
    ['for f in a b; do git commit -m x; done', 'git commit'],  // `do` heads the body (post-write review)
    ['if true; then git push; fi', 'git push'],
    ['if git commit -m x; then :; fi', 'git commit'],          // the CONDITION is a command too
    ['while ! git push; do sleep 1; done', 'git push'],
    ['{ git commit -m x; }', 'git commit'],
    ['find . -print0 | xargs -0 rm', 'rm via xargs (targets unknown)' + SAFE_DELETE],  // `-0` is xargs's option, not the command
    ['xargs -I {} rm {} < list', 'rm via xargs (targets unknown)' + SAFE_DELETE],
    ['find . | xargs -n 1 rm', 'rm via xargs (targets unknown)' + SAFE_DELETE],  // a SEPARATE option value (third review)
    ['find . | xargs -P 4 rm', 'rm via xargs (targets unknown)' + SAFE_DELETE],
    ['find . -exec rm {} \\;', 'rm via find -exec (targets unknown)' + SAFE_DELETE],
    ['find . -exec ls {} \\; -exec rm {} \\;', 'rm via find -exec (targets unknown)' + SAFE_DELETE],  // EVERY -exec (fourth review)
    ['find . -exec sudo rm {} \\;', 'rm via find -exec (targets unknown)' + SAFE_DELETE],           // through the wrapper walk
    ['find . -name \'*.log\' -delete', 'find -delete'],
    ['echo "->"| tee notes.md', 'tee notes.md'],               // a quoted `>` must not glue the pipe
    ['git -c a=b commit -m x', 'git commit'],                   // `-c k=v` takes a value
    ['git commit -F - <<\'EOF\'\nsubject\n- a line with > in it\nEOF', 'git commit'],  // segments before redirects
    ['echo x >| src/a', 'redirect into src/a'],
    ['perl -i -pe \'s/a/b/\' f', 'perl -i'],
    ['git mv a b', 'git mv'],
    ['git checkout -- x', 'git checkout'],
    ['git stash', 'git stash'],
    ['sed -i \'\' \'s/a/b/\' f', 'sed -i'],
    ['perl -pi -e \'s/a/b/\' f', 'perl -i'],
    ['perl -lpi -e \'s/a/b/\' f', 'perl -i'],                  // a longer switch cluster still edits in place
    ['perl -wpi -e \'s/a/b/\' f', 'perl -i'],                  // -w (warnings) in the cluster still edits in place
    ['gh api --method=DELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'],  // attached pflag spelling
    ['gh api -XPOST repos/a/b/issues', 'gh api (mutating)'],
    ['echo x > src/a.ts', 'redirect into src/a.ts'],
    ['echo x >> notes.md', 'redirect into notes.md'],
    ['cat > "$F" <<\'EOF\'\nbody\nEOF', 'redirect into $F'],  // undecidable target ⇒ arm
    ['echo x > $OUT', 'redirect into $OUT'],
    ['cd reports && echo x > y', 'redirect into y'],          // the cd is not tracked ⇒ resolves wrong ⇒ arm
    ['echo x > ' + '~' + '/n.txt', 'redirect into ' + '~' + '/n.txt'],
    ['echo x > reports_dev', 'redirect into reports_dev'],    // the dir ITSELF is not inside the dir
    ['cmd | tee out.txt', 'tee out.txt'],
    ['cp a src/b', 'cp src/b'],
    ['mv a b', 'mv b'],
    ['rm -rf src/x', 'rm src/x' + SAFE_DELETE],
    ['rm /proj/.git/index.lock', 'rm /proj/.git/index.lock' + SAFE_DELETE],
    ['touch new.ts', 'touch new.ts'],
    ['find . | xargs rm', 'rm via xargs (targets unknown)' + SAFE_DELETE],
    ['find . | xargs rmdir', 'rmdir via xargs (targets unknown)' + SAFE_DELETE],
    ['pnpm add x', 'pnpm add'],
    ['pnpm install foo', 'pnpm install <pkg>'],
    ['uv add y', 'uv add'],
    ['gh issue create -t x', 'gh issue create'],
    ['gh pr comment 1 -b y', 'gh pr comment'],
    ['gh api -X POST repos/a/b/issues -f title=x', 'gh api (mutating)'],  // method drives the verdict, not the flags
    ['gh api --method DELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'],  // spaced pflag spelling
    ['gh api -X DELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'],
    ['gh api repos/a/b/issues -f title=x', 'gh api (mutating)'],          // no method + a field: gh defaults to POST (gh#23)
    ['gh api repos/a/b/issues -F n=1', 'gh api (mutating)'],
    ['gh api repos/a/b/issues --field title=x', 'gh api (mutating)'],
    ['gh api repos/a/b/issues --raw-field title=x', 'gh api (mutating)'],
    ['gh api repos/a/b/issues --field=title=x', 'gh api (mutating)'],     // attached long spelling
    ['gh api repos/a/b/issues -ftitle=x', 'gh api (mutating)'],           // attached short spelling
    ['gh api repos/a/b/rulesets --input r.json', 'gh api (mutating)'],    // a body from a file makes it a POST
    ['gh api graphql -f query=\'mutation{x}\'', 'gh api (mutating)'],     // a graphql mutation
    ['gh api graphql --input q.json', 'gh api (mutating)'],               // a graphql body the gate cannot read
    ['gh api graphql -F query=@q.graphql', 'gh api (mutating)'],          // a graphql query read from a file
    ['gh api repos/a/b/issues -f title=x --jq graphql', 'gh api (mutating)'], // a flag VALUE of graphql is not the graphql endpoint
    ['gh api -X GET -X DELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'], // the last method flag wins
    ['gh api repos/a/b/issues -if title=x', 'gh api (mutating)'],  // a grouped short flag that carries -f
    ['gh api -iXDELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'],  // a grouped short flag that carries -X
    ['gh api repos/a/b/issues -f title=x -tXGET', 'gh api (mutating)'],  // an X inside the value of -t is not a method
    ['gh api -X DELETE repos/a/b/git/refs/heads/x -tXGET', 'gh api (mutating)'],  // the value of -t does not replace the DELETE method
    ['gh api -iq graphql repos/a/b/issues -f title=x', 'gh api (mutating)'],  // the value after a grouped -q is not the graphql endpoint
    ['gh api graphql -f query="$(cat m.graphql)"', 'gh api (mutating)'],  // a query the gate cannot read, command substitution
    ['gh api graphql -f query="`cat m.graphql`"', 'gh api (mutating)'],  // a query the gate cannot read, backtick substitution
    ['gh api graphql -f query="$Q"', 'gh api (mutating)'],  // a whole query that is a shell variable
    ['gh api graphql -f query=$(cat m.graphql)', 'gh api (mutating)'],  // an unquoted substitution, cut by the word splitter
    ['gh api graphql -f=query="$(cat m.graphql)"', 'gh api (mutating)'],  // the equals spelling of the field flag
    ['gh api graphql -f query="$1"', 'gh api (mutating)'],  // a positional parameter is a shell expansion
    ['gh api graphql -f query="$@"', 'gh api (mutating)'],  // all positional parameters are shell expansions
    ['gh api graphql -f query="$Q$R"', 'gh api (mutating)'],  // adjacent shell expansions, a dollar sign right after a name is not a GraphQL variable
    ['gh api graphql -f query="$Q "', 'gh api (mutating)'],  // a trailing space does not hide a query that is only a shell variable
    ['gh api graphql -f query=" $Q"', 'gh api (mutating)'],  // a leading space does not either
    ['gh api -X=DELETE repos/a/b/git/refs/heads/x', 'gh api (mutating)'],  // an equals sign after the short flag does not hide a DELETE
    ['gh workflow run publish.yml', 'gh workflow run'],
    ['agentlenspro --install-hooks', 'agentlenspro config write'],
    ['agentlenspro setup', 'agentlenspro config write'],
    ['memgrep new-mem-atom x', 'memgrep new-mem-atom'],
    ['S=$(mktemp); echo x > "$S"', 'redirect into $S'],                       // undecidable assignment ⇒ arm
    ['S=/tmp/a; S=$X; echo x > "$S"', 'redirect into $S'],                    // reassignment deletes the resolved value
    ['S=/tmp/a; echo x > "$S/../../etc/x"', 'redirect into $S/../../etc/x'],  // $S/../.. resolves to /etc/x ⇒ arm
    ['echo x > /tmp/../etc/$$', 'redirect into /tmp/../etc/$$'],             // literal `..` escapes /tmp ⇒ arm
    ['echo x >| src/a.ts', 'redirect into src/a.ts'],
    ['S=/tmp/a; cp "$S" src/x', 'cp src/x'],                                  // $S is the FIRST arg, not the target
    ['S=/tmp/b tee "$S"', 'tee $S'],              // prefix assignment: $S expands to the OLD value, same segment
    ['echo x > "$S"; S=/tmp/a', 'redirect into $S'],  // assignment AFTER the use — too late to resolve it
  ]
  const PASS = [
    '/x/dispatcher-stub.py 2>&1',                                   // the janitor heartbeat, 10 fires this session
    'agentlenspro review-gate --directive 2>&1 | head -80',
    'agentlenspro review-gate --directive > /tmp/d.txt 2>&1; echo "exit=$?"; wc -l < /tmp/d.txt',
    'ps -eo pid,command > /private/tmp/claude-1/s/ps.txt',
    'git status --short && git log -1 --oneline',
    'git worktree list --porcelain | sed -n \'s/^worktree //p\'',
    'git stash list', 'git stash show', 'git diff', 'git rev-parse HEAD', 'git -C /proj log -3',
    'X=$(date); echo $X > /tmp/y', 'find . -name \'*.ts\' -exec grep -l foo {} +', 'bash -c "ls | wc -l"',
    'grep -E \'git (add|commit|merge)\' f', 'echo "git commit"', 'echo "cp x y"', 'grep \'mv \' f', 'cp --help',
    'cmd 2>/dev/null', 'cmd >/dev/null 2>&1', 'cmd 2>&1 | head', 'cmd &> /tmp/x',
    'cmd | tee /tmp/x', 'cmd | tee reports/x/y.md', 'rm -f /tmp/x', 'mv x reports_dev/x',
    'pnpm run lint', 'pnpm install', 'uv run --script --quiet "/x/compose.py" --project-root "/y"', 'cargo build',
    'gh issue view 1', 'gh api repos/a/b', 'gh run view 1', 'agentlenspro setup --dry-run',
    'gh api -X GET repos/a/b', 'gh api -X get repos/a/b', 'gh api -XGET repos/a/b',   // explicit GET is a READ
    'gh api --method GET repos/a/b', 'gh api --method=GET repos/a/b',                 // spaced + attached spellings
    'gh api -X GET repos/a/b/issues -f state=open',                                  // an explicit GET with fields stays a READ
    'gh api -iX GET repos/a/b',                                                       // a grouped short flag carrying an explicit GET stays a READ
    'gh api -X=GET repos/a/b', 'gh api -iX=GET repos/a/b',  // an equals sign after the short flag is not part of its value, so an explicit GET stays a READ
    'gh api repos/a/b -HX-GitHub-Api-Version:2022-11-28', 'gh api repos/a/b -HIf-None-Match:x', 'gh api repos/a/b -qfirst',  // attached values of -H and -q are not flags
    'gh api graphql -F owner="${OWNER}" -f query="{viewer{login}}"', 'gh api graphql -H "X: ${V}" -f query="{viewer{login}}"',  // a shell expansion outside the query field is not an unreadable query
    'gh api graphql -f query=\'query{viewer{login}}\'',                              // a graphql POST that only reads
    'gh api graphql -f query=\'query($login: String!){viewer{login}}\'',  // a GraphQL variable in a single-quoted query stays a read
    'agentlenspro statusline-history project 2>&1 | distill "A -> B"', 'memgrep recall "x" dir',
    'sed -n \'1,45p\' f', 'perl -ne \'print\' f', 'node -e \'console.log(1)\'', 'python3 -c "print(1)"',
    'perl -Mstrict -e \'print 1\'',                                  // a leading long-option flag must not be misread as `-i`

    'D=' + '~' + '/.claude/x; grep -rn "reports" "$D/s/" 2>/dev/null | head',
    'find .claude -type f -exec ls -la {} \\; 2>/dev/null',       // an escaped `;` is not a separator
    'sudo -n git status',                                            // `-n` takes NO value for sudo: git status must be reached
    'echo a \\> b',                                                  // an escaped `>` is not a redirect
    'echo a\\>| b', 'echo "a>"| tr a b',                             // …and does not glue the pipe after it
    'diff <(node -e \'1\') <(node -e \'2\')',
    'awk \'{print > "x"}\' f', 'echo "a > b"', 'date +%s', 'ls -la', 'cat file',
    'cargo install --list 2>/dev/null', 'npm install 2>&1 | tail -3',
    'echo hi > /tmp/x-$$.txt', 'echo hi > /tmp/janitor-$$-$RANDOM.txt',
    'S=/private/tmp/a/b.txt; echo x > "$S"',
    'O=/tmp/o.txt; { git log -3; } > "$O" 2>&1; cat "$O"',
    'S="/tmp/q.txt"; tee "$S" </dev/null',
    'cat /tmp/in > /tmp/out',
    'S=/tmp/a; cp src/x "$S"',
    'S=/tmp/a && echo x > "$S"',
    '(S=/tmp/a; echo x > "$S")',
  ]


  // The invariant is BOUNDARY equality, not count equality: `stripHeredocBodies(cmd, false)`
  // must always be an exact line-for-line PREFIX of `stripHeredocBodies(cmd, true)` (or equal to
  // it). Two different texts can share a segment COUNT while `cumulative[i]` means different
  // things to the two passes — that is the identical silent-release mechanism commit 1ade6293
  // fixed, and a count-only assertion would call such an input healthy. This checks the exported
  // production function DIRECTLY (no test-side reimplementation of the algorithm), so a
  // regression that breaks the shared-prefix guarantee is caught structurally, not by pinning one
  // instance of it.
  suite('review-gate triggers: heredoc pass agreement (class-level guard)', () => {
    function assertSharedPrefix(cmd: string, label: string): void {
      const closed = stripHeredocBodies(cmd, false)
      const open = stripHeredocBodies(cmd, true)
      assert.ok(
        open === closed || open.startsWith(closed + '\n'),
        `failOpen=false text is not a line-prefix of failOpen=true text for [${label}]\n` +
        `  closed: ${JSON.stringify(closed)}\n  open:   ${JSON.stringify(open)}`,
      )
    }


    // Guards the actual shared invariant: BOTH passes tokenize with the SAME `shellWords`, and
    // `segIdx` is a counter over those TOKENIZED segments, not over the raw strip text. Text-prefix
    // (assertSharedPrefix above) only guarantees the real segIdx invariant if shellWords is
    // prefix-stable (tokenizing a prefix of the text yields a prefix of tokenizing the whole text).
    // That is nowhere else asserted, so a future shellWords change with lookahead/line-joining could
    // break the segIdx pairing while the text-prefix test stays green.
    function assertSharedPrefixSegments(cmd: string, label: string): void {
      const closedSegs = shellWords(stripHeredocBodies(cmd, false))
      const openSegs = shellWords(stripHeredocBodies(cmd, true))
      assert.deepStrictEqual(
        openSegs.slice(0, closedSegs.length), closedSegs,
        `failOpen=false tokenization is not an element-wise prefix of failOpen=true tokenization ` +
        `(breaks the segIdx pairing the two commandWriteReason passes share) for [${label}]\n` +
        `  closed: ${JSON.stringify(closedSegs)}\n  open:   ${JSON.stringify(openSegs)}`,
      )
    }

    const CASES: [string, string][] = [
      ['no heredoc at all', 'echo x > src/a.ts'],
      ['one terminated heredoc, then a write', 'cat <<EOF > /tmp/a\nbody\nEOF\ntouch src/x'],
      ['two terminated heredocs, then a write', 'cat <<A\nfoo\nA\ncat <<B\nbar\nB\ntouch src/y'],
      ['terminated heredoc body containing `;`', 'cat <<EOF\na ; b ; c\nEOF\ntouch src/z'],
      ['terminated heredoc body containing `|`', 'cat <<EOF\na | b\nEOF\ntouch src/w'],
      ['terminated heredoc body containing `&&`', 'cat <<EOF\na && b\nEOF\ntouch src/v'],
      ['terminated heredoc body containing `&`', 'cat <<EOF\na & b\nEOF\ntouch src/u'],
      ['an unterminated heredoc, real write past it still arms', 'cat <<A\ntouch src/t'],
      ['a terminated heredoc FOLLOWED by an unterminated one, write past it still arms',
        'cat <<A\nfoo\nA\ncat <<B\ngit commit -m x'],
      ['`<<` inside single quotes is not an operator', "echo '<<EOF' && git commit -m x"],
      ['`<<` inside double quotes is not an operator', 'echo "<<EOF" && git commit -m x'],
      ['bash -c wrapping a heredoc, then a write outside it', "bash -c 'cat <<EOF\nbody\nEOF' && touch src/s"],
      ['CRLF line endings around a terminated heredoc', 'cat <<EOF\r\nbody\r\nEOF\r\ntouch src/r'],
      ['a quoted delimiter, then a write', "cat <<'EOF'\nbody\nEOF\ntouch src/q"],
      ['a body containing `>` and `>=`, then a write', "cat <<'EOF'\na > b\na >= b\nEOF\ntouch src/p"],
      // Coordinator-requested case: a terminated heredoc body with exactly one `;` (one internal
      // separator) followed, after an UNTERMINATED second heredoc, by a tail whose own separator
      // count differs from the body's. Segment COUNTS for `open` vs `closed` here are NOT expected
      // to be equal (fail-open legitimately appends the tail) — the point of this case is that
      // `assertSharedPrefix` verifies the CORRECT relationship (prefix, not count) rather than
      // asserting raw counts and being unable to tell a real desync from an intentional extension.
      ['one `;` in a terminated body, then an unterminated heredoc whose tail has a different separator count',
        'cat <<A\nx ; y\nA\ncat <<B\ntouch src/n ; touch src/m ; touch src/o'],
    ]


    test("every case: failOpen=false tokenization is an element-wise prefix of failOpen=true tokenization (the segIdx pair, not just the strip text)", () => {
      for (const [label, cmd] of CASES) assertSharedPrefixSegments(cmd, label)
    })

    test('every case: failOpen=false is always a line-prefix of failOpen=true (boundary equality, not count equality)', () => {
      for (const [label, cmd] of CASES) assertSharedPrefix(cmd, label)
    })

    // Same corpus, verdict-level check: the shared prefix above is necessary but the caller
    // (`commandWriteReason`) must also reach the one correct answer built on top of it.
    const WANT: Record<string, string | null> = {
      'echo x > src/a.ts': 'redirect into src/a.ts',
      'cat <<EOF > /tmp/a\nbody\nEOF\ntouch src/x': 'touch src/x',
      'cat <<A\nfoo\nA\ncat <<B\nbar\nB\ntouch src/y': 'touch src/y',
      'cat <<EOF\na ; b ; c\nEOF\ntouch src/z': 'touch src/z',
      'cat <<EOF\na | b\nEOF\ntouch src/w': 'touch src/w',
      'cat <<EOF\na && b\nEOF\ntouch src/v': 'touch src/v',
      'cat <<EOF\na & b\nEOF\ntouch src/u': 'touch src/u',
      'cat <<A\ntouch src/t': 'touch src/t',
      'cat <<A\nfoo\nA\ncat <<B\ngit commit -m x': 'git commit',
      "echo '<<EOF' && git commit -m x": 'git commit',
      'echo "<<EOF" && git commit -m x': 'git commit',
      "bash -c 'cat <<EOF\nbody\nEOF' && touch src/s": 'touch src/s',
      'cat <<EOF\r\nbody\r\nEOF\r\ntouch src/r': 'touch src/r',
      "cat <<'EOF'\nbody\nEOF\ntouch src/q": 'touch src/q',
      "cat <<'EOF'\na > b\na >= b\nEOF\ntouch src/p": 'touch src/p',
      'cat <<A\nx ; y\nA\ncat <<B\ntouch src/n ; touch src/m ; touch src/o': 'touch src/n',
    }
    test('every case also reaches the one correct commandWriteReason verdict', () => {
      for (const [label, cmd] of CASES) assert.strictEqual(commandWriteReason(cmd, CWD), WANT[cmd], label)
    })
  })

  // STEP-3 regressions: both are variants of 1ade6293's bug shape that its own pinned test cannot
  // catch — one flips the assignment order (so a desync would arm spuriously instead of releasing
  // silently), the other removes the unterminated heredoc entirely (so any remaining divergence
  // must come from something OTHER than the failOpen/failClosed split this file's comments already
  // document as by-design).
  suite('review-gate triggers: segIdx desync additional regressions (pass-agreement)', () => {
    test('assignment order reversed: the LAST value (ephemeral) must release silently, not arm on the stale first value', () => {
      assert.strictEqual(
        commandWriteReason('S=/repo/real\ncat <<A\nx ; y ; z\nA\nS=/tmp/fake\ncat <<EOF > $S\nunterminated body\n', CWD),
        null,
      )
    })

    test('two TERMINATED heredocs and no unterminated one: a later $VAR redirect still resolves against the one real assignment', () => {
      assert.strictEqual(
        commandWriteReason('S=/repo/real\ncat <<A\nfoo\nA\ncat <<B\nbar\nB\necho x > $S', CWD),
        'redirect into $S',
      )
    })
  })


  suite("review-gate triggers: earlier terminated heredoc must not leak into a later unterminated one's fail-open text", () => {
    test("an EARLIER terminated heredoc's body, reinjected via failOpen=true, must not desync segIdx and release a stale $VAR redirect", () => {
      assert.strictEqual(
        commandWriteReason("S=/tmp/fake\ncat <<A\nx ; y ; z\nA\nS=/repo/real\ncat <<EOF > $S\nunterminated body\n", CWD),
        "redirect into $S",
      )
    })
  })


  suite("review-gate triggers: segIdx desync across the two heredoc passes (TRDD segidx desync)", () => {
    test("1a: git commit on the operator line, unterminated body containing separators, still arms as the commit", () => {
      assert.strictEqual(commandWriteReason("cat <<EOF && git commit -m x\nbody ; with | seps & more\n", CWD), "git commit")
    })

    test("1b: a same-line $VAR redirect before an unterminated heredoc body (with separators) still resolves and arms", () => {
      assert.strictEqual(commandWriteReason("OUT=/repo/f\ncat <<EOF > $OUT\nbody ; sep\n", CWD), "redirect into $OUT")
    })

    test("2a: a write-shaped phrase not in command position, inside an unterminated heredoc body, does not arm", () => {
      assert.strictEqual(commandWriteReason("cat <<EOF\nrun git commit -m x to finish\n", CWD), null)
    })

    test("2b: a TERMINATED heredoc body containing a write-shaped phrase is data, not commands", () => {
      assert.strictEqual(commandWriteReason("cat <<EOF > /tmp/s\nrun git commit -m x to finish\nEOF\n", CWD), null)
    })

    test("R: the 74b24905 regression pin — a >= comparison inside a quoted-delimiter heredoc body never arms", () => {
      assert.strictEqual(commandWriteReason("cat > /tmp/s <<'SPEC'\nreturn { block: a >= b }\nSPEC\n", CWD), null)
    })
  })

  suite('review-gate triggers: heredoc terminator matching is lenient, unterminated fails open for classification', () => {
    test('quoted delimiter (`<<\'EOF\'`) terminates and a later write still arms', () => {
      assert.strictEqual(commandWriteReason("cat <<'EOF' > /tmp/x\nEOF\ngit commit -m real", CWD), 'git commit')
    })

    test('a heredoc quoted inside `bash -c \'...\'` is not stripped by the outer pass', () => {
      assert.strictEqual(commandWriteReason("bash -c 'cat <<EOF\nbody\nEOF' && git commit -m x", CWD), 'git commit')
    })

    test('`<<` inside a quoted argument (not an operator) never starts a heredoc', () => {
      assert.strictEqual(commandWriteReason("grep '<<EOF' file && git commit -m x", CWD), 'git commit')
    })

    test('a terminator line with trailing whitespace still terminates', () => {
      assert.strictEqual(commandWriteReason('cat <<EOF\nbody\nEOF \ngit commit -m x', CWD), 'git commit')
    })

    test('a CRLF-terminated heredoc still terminates', () => {
      assert.strictEqual(commandWriteReason('cat <<EOF\r\nbody\r\nEOF\r\ngit commit -m x', CWD), 'git commit')
    })

    test('a genuinely unterminated heredoc with both a commit and a redirect-shaped line arms as the commit, not a redirect', () => {
      assert.strictEqual(commandWriteReason('cat <<EOF\ngit commit -m x\na >= b', CWD), 'git commit')
    })
  })


  suite('review-gate triggers: heredoc bodies are data, not shell words', () => {
    test('a heredoc BODY is not tokenized as shell words — the >= false positive of 2026-09-13', () => {
      // This exact document (a JS/TS snippet with `>=`) armed the gate as "redirect into =" before
      // the fix — the heredoc body was tokenized as shell words and `>=` matched the redirect regex.
      assert.strictEqual(
        commandWriteReason("cat > /tmp/spec.md <<'SPEC'\nreturn { block: Math.min(a, b) >= work.index }\nSPEC", CWD),
        null,
      )
    })

    test('a heredoc body containing shell-write-shaped text is data, not commands', () => {
      assert.strictEqual(commandWriteReason('cat <<EOF\ngit commit -m x\nrm -rf /etc\nEOF', CWD), null)
    })

    test('a same-line redirect before the heredoc operator still arms — the true positive', () => {
      assert.strictEqual(commandWriteReason('cat <<EOF > /proj/f.txt\nhello\nEOF', CWD), 'redirect into /proj/f.txt')
    })

    test('a same-line redirect into an ephemeral target does not arm', () => {
      assert.strictEqual(commandWriteReason("cat <<'EOF' > /tmp/x\nhello\nEOF", CWD), null)
    })

    test('two heredocs in one command are each stripped', () => {
      assert.strictEqual(commandWriteReason('cat <<A\nfoo\nA\ncat <<B\nbar\nB', CWD), null)
    })

    test('an unterminated heredoc fails OPEN for classification — a real git commit past it still arms', () => {
      assert.strictEqual(commandWriteReason('cat <<A\ngit commit -m x', CWD), 'git commit')
    })
  })

  test('every ARM row arms, with the reason the message will print', () => {
    for (const [cmd, why] of ARM) assert.strictEqual(commandWriteReason(cmd, CWD), why, cmd)
  })

  test('every PASS row is read-only as far as its text shows — the livelock guard', () => {
    for (const cmd of PASS) assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
  })

  // TRDD-IB3SE3R5 R1: `actions` must never contradict `work`. A write the resolver calls scratch (a PASS row) yields no work/design/outward/destructive
  // action, and every ARM row yields at least one (a write the segmenter does not see, such as xargs rm, is still listed).
  test('actions agree with the classifier on every PASS and ARM row', () => {
    for (const cmd of PASS) {
      for (const a of commandActions(cmd, CWD)) assert.ok(a.class === 'chore' || a.class === 'decision', cmd + ' -> ' + a.class + ' ' + a.argv.join(' '))
    }
    for (const [cmd] of ARM) {
      const consequential = commandActions(cmd, CWD).filter((a) => a.class !== 'chore')
      assert.ok(consequential.length >= 1, cmd)
    }
  })

  test('commandWriteReason is the first of commandWriteReasons on every ARM and PASS row', () => {
    for (const cmd of [...ARM.map(([c]) => c), ...PASS]) assert.strictEqual(commandWriteReason(cmd, CWD), commandWriteReasons(cmd, CWD)[0] ?? null, cmd)
  })

  test('every member of every verb set arms — a hand-picked sample left most untested', () => {
    for (const sub of GIT_WRITE_SUBCOMMANDS) assert.strictEqual(commandWriteReason(`git ${sub} x`, CWD), `git ${sub}`)
    for (const verb of GH_MUTATING_VERBS) assert.strictEqual(commandWriteReason(`gh pr ${verb} 1`, CWD), `gh pr ${verb}`)
    for (const verb of PKG_WRITE_VERBS) assert.strictEqual(commandWriteReason(`npm ${verb} x`, CWD), `npm ${verb}`)
    for (const c of ALL_ARGS_ARE_TARGETS) assert.strictEqual(commandWriteReason(`${c} /tmp/a src/b`, CWD), `${c} src/b` + (c === 'rm' || c === 'unlink' ? SAFE_DELETE : ''))
    for (const c of LAST_ARG_IS_TARGET) assert.strictEqual(commandWriteReason(`${c} src/a /tmp/b`, CWD), null, `${c}: last arg ephemeral`)
    for (const c of LAST_ARG_IS_TARGET) assert.strictEqual(commandWriteReason(`${c} /tmp/a src/b`, CWD), `${c} src/b`)
  })
})

suite('review-gate triggers: commandWriteReasons reports every segment', () => {
  test('a chain of card records reports each record in order', () => {
    assert.deepStrictEqual(commandWriteReasons('trddgrep set X f v; trddgrep append X H l; trddgrep move X ai_review', CWD), ['trddgrep set', 'trddgrep append', 'trddgrep move'])
  })

  test('a write piped into a read reports only the write', () => {
    assert.deepStrictEqual(commandWriteReasons('trddgrep set X f v 2>&1 | tail -1', CWD), ['trddgrep set'])
  })

  test('a build chained to a sed -i reports both segments', () => {
    assert.deepStrictEqual(commandWriteReasons('pnpm run compile && sed -i s/a/b/ src/a.ts', CWD), ['pnpm run compile', 'sed -i'])
  })

  test('a segment reason comes before a redirect reason', () => {
    assert.deepStrictEqual(commandWriteReasons('trddgrep append X H l; cat > src/x', CWD), ['trddgrep append', 'redirect into src/x'])
  })

  test('a redirect into a same-command literal under /tmp reports nothing', () => {
    assert.deepStrictEqual(commandWriteReasons('SP=/tmp/x; trddgrep set X f v; cat > $SP/f', CWD), ['trddgrep set'])
  })

  test('a read-only command reports no reasons', () => {
    assert.deepStrictEqual(commandWriteReasons('ls -la', CWD), [])
  })
})

suite('review-gate triggers: ephemeral targets fail CLOSED', () => {
  test('literal paths under the roots are exempt; anything the shell would expand is not', () => {
    for (const t of ['/dev/null', '/tmp/x', '/private/tmp/a b', 'reports/x', './reports/x/y.md', 'docs_dev/n.md', '/proj/reports_dev/z']) {
      assert.strictEqual(isEphemeralTarget(t, CWD), true, t)
    }
    for (const t of ['', 'reports_dev', 'reports', '../x', 'src/x.ts', '/etc/hosts', '/proj/src/reports/x', '$F', '"$F"', '~' + '/x', '/tmp/*.txt', '/tmp/{a,b}', '`x`', '/tmp/x?']) {
      assert.strictEqual(isEphemeralTarget(t, CWD), false, t)
    }
  })
})

suite('review-gate triggers: text', () => {
  test('a line starting with the marker (plain, bold, or a heading prefix) arms', () => {
    for (const t of [
      'PROPOSAL FOR ACTION - PLEASE REVIEW\nchange X',
      '**PROPOSAL FOR ACTION - PLEASE REVIEW**\nchange X',
      '## PROPOSAL FOR ACTION - PLEASE REVIEW\nchange X',
      'intro\n\nPROPOSAL FOR ACTION - PLEASE REVIEW\nlater line',
    ]) {
      assert.strictEqual(textArms(t), true, t)
    }
  })

  test('the dash between ACTION and PLEASE may be a hyphen, an en dash or an em dash', () => {
    for (const dash of ['-', '–', '—']) {
      assert.strictEqual(textArms(`PROPOSAL FOR ACTION ${dash} PLEASE REVIEW\nbody`), true, dash)
    }
  })

  test('the old PROPOSAL: marker no longer arms, and the new marker mid-sentence or quoted does not arm', () => {
    for (const t of [
      'PROPOSAL: change X', '**PROPOSAL:** change X',
      'janitor heartbeat', 'Holding.', 'I propose changing X to Y.', 'my proposal is X',
      '> PROPOSAL FOR ACTION - PLEASE REVIEW: quoted',
      'here:\n```ts\nconst x = 1\n```',
      'I wrote a PROPOSAL FOR ACTION - PLEASE REVIEW mid-sentence',
    ]) {
      assert.strictEqual(textArms(t), false, t)
    }
  })

  test('PROPOSAL_MARKER equals the literal string', () => {
    assert.strictEqual(PROPOSAL_MARKER, 'PROPOSAL FOR ACTION - PLEASE REVIEW')
  })
})

suite('review-gate triggers: shellWords', () => {
  test('quotes, escapes, fd dups and boundaries', () => {
    assert.deepStrictEqual(shellWords('a "b c" d').map((w) => w.word), ['a', 'b c', 'd'])
    assert.deepStrictEqual(shellWords('x 2>&1 | y').map((w) => w.word), ['x', '2>&1', '|', 'y'])
    assert.deepStrictEqual(shellWords('x >| y').map((w) => w.word), ['x', '>|', 'y'])  // clobber, not a pipe
    assert.deepStrictEqual(shellWords('echo a\\>| b').map((w) => w.word), ['echo', 'a>', '|', 'b'])  // escaped `>`: a pipe
    assert.deepStrictEqual(shellWords('a&&b||c;d\ne').map((w) => w.word), ['a', '&&', 'b', '||', 'c', ';', 'd', ';', 'e'])
    assert.deepStrictEqual(shellWords('f \\; g').map((w) => [w.word, w.quoted]), [['f', false], [';', true], ['g', false]])
    assert.deepStrictEqual(shellWords('X=$(y) z').map((w) => w.word), ['X=$', ';', 'y', ';', 'z'])
  })
})

// ── STAGE 1, D7: fastedit / trddgrep / prrdgrep / specgrep write verbs, deploy commands, and
// script-runner classification (plan test 19). Also covers checklist items (b)/(c): read-only
// tools used by this repo's own agents must stay null, and flags-before-subcommand shapes must
// still classify.
suite('review-loop D7: additional write-shaped verbs (fastedit/trddgrep/prrdgrep/specgrep/deploy)', () => {
  test('fastedit write verbs arm; fastedit read verbs do not', () => {
    for (const [cmd, why] of [
      ['fastedit edit f.ts --replace x --snippet y', 'fastedit edit'],
      ['fastedit multi-edit --file-edits x', 'fastedit multi-edit'],
      ['fastedit create f.ts --content x', 'fastedit create'],
      ['fastedit rename f.ts old new', 'fastedit rename'],
      ['fastedit undo f.ts', 'fastedit undo'],
    ] as [string, string][]) {
      assert.strictEqual(commandWriteReason(cmd, CWD), why, cmd)
    }
    for (const cmd of ['fastedit read f.ts', 'fastedit search x dir', 'fastedit diff f.ts']) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
    }
  })

  test('fastedit duplicate with an ephemeral SOURCE still arms: the write lands in the destination', () => {
    assert.strictEqual(commandWriteReason('fastedit duplicate /tmp/a.md src/b.md', CWD), 'fastedit duplicate')
  })

  test('fastedit join with an ephemeral parts DIRECTORY still arms: the write lands in the -o target', () => {
    assert.strictEqual(commandWriteReason('fastedit join /tmp/parts -o src/x.md', CWD), 'fastedit join')
  })

  test('fastedit split with an ephemeral SOURCE still arms: the parts are written under --out', () => {
    assert.strictEqual(commandWriteReason('fastedit split /tmp/big.md --out src/', CWD), 'fastedit split')
  })

  test('a fastedit write into reports/ or /tmp is scratch, not work', () => {
    assert.strictEqual(commandWriteReason('fastedit create /tmp/a.md', CWD), null)
    assert.strictEqual(commandWriteReason('fastedit create reports/x.md', CWD), null)
  })

  test('a fastedit write into src still arms', () => {
    assert.strictEqual(commandWriteReason('fastedit edit src/a.ts --replace f', CWD), 'fastedit edit')
  })

  test('a flag-first `fastedit edit --replace x /tmp/a.md` stays armed (fail closed: its first non-flag word is `x`, not the /tmp file)', () => {
    assert.strictEqual(commandWriteReason('fastedit edit --replace x /tmp/a.md', CWD), 'fastedit edit')
  })

  test('a flag value that looks like /tmp does not stand in for the file (fail closed)', () => {
    assert.strictEqual(commandWriteReason('fastedit create --content-file /tmp/c.txt src/new.ts', CWD), 'fastedit create')
  })

  // TRDD-J2K6IM4R: a standalone -h/--help on a fastedit/memgrep write verb never runs the
  // handler (argparse/clap print help and exit first), so it must NOT arm; a --help that could
  // be an option's VALUE (preceded by another "-" token), one past a bare `--`, or embedded in a
  // larger/quoted token must still arm — that shape is a real write the parser will execute.
  test('a standalone -h/--help exempts fastedit/memgrep write verbs; anything else still arms', () => {
    for (const cmd of [
      'fastedit --help',
      'fastedit multi-edit --help',
      'fastedit delete f.ts --help',
      'fastedit edit f.ts -h --replace x',
      'memgrep new-mem-atom --help',
    ]) {
      assert.strictEqual(commandWriteReason(cmd, CWD), null, cmd)
    }
    for (const [cmd, why] of [
      ["fastedit edit f.ts --replace x --snippet 'a --help b'", 'fastedit edit'],
      ["fastedit edit f.ts --replace x --snippet s -- --help", 'fastedit edit'],
      ['fastedit edit f.ts --dry-run --help', 'fastedit edit'],
      ['fastedit edit f.ts --snippet=--help', 'fastedit edit'],
      ['fastedit --help && fastedit edit f.ts --replace x --snippet s', 'fastedit edit'],
      ['fastedit edit f.ts --help > notes.md', 'redirect into notes.md'],
      ["fastedit edit f.ts --replace x --snippet \"$(cat s --help)\"", 'fastedit edit'],
    ] as [string, string][]) {
      assert.strictEqual(commandWriteReason(cmd, CWD), why, cmd)
    }
  })

  test('trddgrep write verbs arm (including index-verify --repair); read verbs (incl. `show`) do not', () => {
    assert.strictEqual(commandWriteReason('trddgrep new --title X --task-type feature', CWD), 'trddgrep new')
    assert.strictEqual(commandWriteReason('trddgrep set TRDD-1 column dev', CWD), 'trddgrep set')
    assert.strictEqual(commandWriteReason('trddgrep index-verify --repair', CWD), 'trddgrep index-verify --repair')
    assert.strictEqual(commandWriteReason('trddgrep index-verify', CWD), null)
    assert.strictEqual(commandWriteReason('trddgrep show TRDD-1', CWD), null)
    assert.strictEqual(commandWriteReason('trddgrep --design-dir /proj/design set TRDD-1 column dev', CWD), 'trddgrep set') // (c): flag before subcommand
  })

  test('prrdgrep/specgrep edit arms; other verbs do not', () => {
    assert.strictEqual(commandWriteReason('prrdgrep edit 1 --expect x --replace y', CWD), 'prrdgrep edit')
    assert.strictEqual(commandWriteReason('specgrep edit 1 --expect x --replace y', CWD), 'specgrep edit')
    assert.strictEqual(commandWriteReason('prrdgrep lint', CWD), null)
    assert.strictEqual(commandWriteReason('AIM_PILLAR_ALLOW_WRITE=1 trddgrep --design-dir /proj/design edit 1 --expect x --replace y', CWD), 'trddgrep edit') // (c)
  })

  test('deploy commands arm, with flags before the subcommand still detected (checklist c)', () => {
    assert.strictEqual(commandWriteReason('node esbuild.js', CWD), 'node esbuild.js')
    assert.strictEqual(commandWriteReason('node ./esbuild.js', CWD), 'node esbuild.js')
    assert.strictEqual(commandWriteReason('node /abs/esbuild.js', CWD), 'node esbuild.js') // (c): basename match, any path
    assert.strictEqual(commandWriteReason('pnpm run package', CWD), 'pnpm run package')
    assert.strictEqual(commandWriteReason('pnpm --dir /repo run package', CWD), 'pnpm run package')
    assert.strictEqual(commandWriteReason('npm --prefix /repo run compile', CWD), 'npm run compile') // (c): --prefix skipped
    // TRDD-IB3SE3R5: these stay work for THIS caller (the delegate and review-loop gates); only the review scanner reads a build as a chore (reviewGateChores.test.ts).
    assert.strictEqual(commandWriteReason('agentlenspro server restart', CWD), 'agentlenspro server restart')
    assert.strictEqual(commandWriteReason('agentlenspro server status', CWD), null) // (b): read-only
    assert.strictEqual(commandWriteReason('pnpm run lint', CWD), null) // lint isn't in the deploy list
  })

  test('script runners need a window; a plugin-cache/data script is exempt; inline code never is', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rlt-'))
    // (h): the implementation resolves `~/.claude/plugins/{cache,data}` via `os.homedir()`, which
    // reads `HOME` at call time — override HOME for this test's scope instead of writing fixtures
    // into the REAL ~/.claude/plugins. Restored in `finally`, whatever happens.
    const realHome = process.env.HOME
    process.env.HOME = tmp
    try {
      assert.strictEqual(scriptRunnerReason('uv run /tmp/x.py', tmp), 'uv (script runner)')
      assert.strictEqual(scriptRunnerReason('node ./x.js', tmp), 'node (script runner)')
      assert.strictEqual(scriptRunnerReason('pnpm run build', tmp), 'pnpm (script runner)')
      assert.strictEqual(scriptRunnerReason('cargo test', tmp), 'cargo (script runner)')
      assert.strictEqual(scriptRunnerReason('git status', tmp), null) // not a runner at all
      assert.strictEqual(scriptRunnerReason('python -c "print(1)"', tmp), 'python (inline code)')
      assert.strictEqual(scriptRunnerReason('python3.11 -c "1"', tmp), 'python3.11 (inline code)')

      const pluginData = path.join(tmp, '.claude', 'plugins', 'data', 'ai-maestro-janitor-ai-maestro-plugins')
      fs.mkdirSync(pluginData, { recursive: true })
      const stub = path.join(pluginData, 'dispatcher-stub.py')
      fs.writeFileSync(stub, '# stub\n')
      assert.strictEqual(scriptRunnerReason(`uv run --script --quiet "${stub}" 2>&1`, tmp), null) // (b): exempt, PASS
      const outside = path.join(tmp, 'x.py')
      fs.writeFileSync(outside, '# not a plugin script\n')
      assert.strictEqual(scriptRunnerReason(`python3 ${outside}`, tmp), 'python3 (script runner)') // NOT exempt
    } finally {
      process.env.HOME = realHome
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })

  // MUTATION CHECK 19: disable the deploy-verb classification (comment out its call site) and
  // confirm 'node esbuild.js' goes from armed to unarmed, then restore and confirm it re-arms.
  // (This test documents the check performed manually via fastedit during development — see the
  // STAGE 1 report for the disable/restore transcript; the assertion below is the "confirm green"
  // half and is what CI actually runs on every commit.)
  test('mutation-check anchor: node esbuild.js must arm (guards against the deploy-verb branch silently no-op-ing)', () => {
    assert.strictEqual(commandWriteReason('node esbuild.js', CWD), 'node esbuild.js')
  })
})

suite('review-loop D3: isNeverGatedTarget (moved from delegateGate.ts, behaviour unchanged)', () => {
  test('ephemeral roots and ~/.claude/plans/ are never gated; everything else is decided normally', () => {
    const plansFile = path.join(os.homedir(), '.claude', 'plans', 'x.md')
    assert.strictEqual(isNeverGatedTarget('/tmp/x', CWD), true)
    assert.strictEqual(isNeverGatedTarget('reports/x', CWD), true)
    assert.strictEqual(isNeverGatedTarget(plansFile, CWD), true)
    assert.strictEqual(isNeverGatedTarget('src/x.ts', CWD), false)
    assert.strictEqual(isNeverGatedTarget('', CWD), false)
  })
})

// ── recordWrite: the only two record shapes that do not re-arm after a review (TRDD-9YWTNFU8) ─────
suite('review-gate-triggers — recordWrite', () => {
  test('a trddgrep append naming a card id is an append record, with the id upper-cased', () => {
    assert.deepStrictEqual(recordWrite('trddgrep append ABCD1234 "## H" "line"', CWD), { kind: 'append', id: 'ABCD1234' })
    assert.deepStrictEqual(recordWrite('trddgrep append TRDD-abcd1234 H l', CWD), { kind: 'append', id: 'ABCD1234' })
  })

  test('a NAME=value prefix and a --design-dir pair before append still make an append record', () => {
    assert.deepStrictEqual(recordWrite('AIM_PILLAR_ALLOW_WRITE=1 trddgrep --design-dir ' + CWD + '/design append ABCD1234 H l', CWD), { kind: 'append', id: 'ABCD1234' })
  })

  test('an append chained to another command is not a record', () => {
    assert.strictEqual(recordWrite('trddgrep append ABCD1234 H l && rm -rf src', CWD), null)
  })

  test('an append whose output is redirected, spaced or glued, is not a record', () => {
    assert.strictEqual(recordWrite('trddgrep append ABCD1234 H l > src/x', CWD), null)
    assert.strictEqual(recordWrite('trddgrep append ABCD1234 H l>src/x', CWD), null)
  })

  test('an append whose quoted argument runs a command is not a record', () => {
    assert.strictEqual(recordWrite('trddgrep append ABCD1234 H "$(rm -rf src)"', CWD), null)
  })

  test('the other trddgrep write verbs are not records', () => {
    assert.strictEqual(recordWrite('trddgrep edit ABCD1234 --expect a --replace b', CWD), null)
    assert.strictEqual(recordWrite('trddgrep set ABCD1234 status done', CWD), null)
  })

  test('a path-limited git commit of card files is a commit record, alone or after git add', () => {
    assert.deepStrictEqual(recordWrite('git add design/tasks/a.md && git commit -F /tmp/m -- design/tasks/a.md', CWD), { kind: 'commit' })
    assert.deepStrictEqual(recordWrite('git commit -m x -- design/tasks/a.md', CWD), { kind: 'commit' })
  })

  test('a commit that is not path-limited, or that stages or targets differently, is not a record', () => {
    assert.strictEqual(recordWrite('git add design/tasks/a.md && git commit -m x', CWD), null)
    assert.strictEqual(recordWrite('git commit -am x -- design/tasks/a.md', CWD), null)
    assert.strictEqual(recordWrite('git commit --amend -m x -- design/tasks/a.md', CWD), null)
    assert.strictEqual(recordWrite('git -C /r commit -m x -- design/tasks/a.md', CWD), null)
    assert.strictEqual(recordWrite('git add -A && git commit -m x -- design/tasks/a.md', CWD), null)
  })

  test('a commit of a path outside the card folders is not a record', () => {
    assert.strictEqual(recordWrite('git commit -m x -- src/a.ts', CWD), null)
    assert.strictEqual(recordWrite('git commit -m x -- design/requirements/PRRD.md', CWD), null)
    assert.strictEqual(recordWrite('git commit -m x -- design/tasks/../../src/a.ts', CWD), null)
    assert.strictEqual(recordWrite('git add src/a.ts && git commit -m x -- design/tasks/a.md', CWD), null)
  })
})

// ── recordWrite binds a record to this project and to the repo's hooks (TRDD-9YWTNFU8 review leaks) ─────
suite('review-gate-triggers — recordWrite binds the record to this project', () => {
  test('an append into another project corpus is not a record, before or after the id', () => {
    assert.strictEqual(recordWrite('trddgrep append ABCD1234 H l --design-dir /other/design', CWD), null)
    assert.strictEqual(recordWrite('trddgrep --design-dir /other/design append ABCD1234 H l', CWD), null)
  })

  test('an append naming this project design folder, relative or absolute, is still a record', () => {
    assert.deepStrictEqual(recordWrite('trddgrep --design-dir design append ABCD1234 H l', CWD), { kind: 'append', id: 'ABCD1234' })
    assert.deepStrictEqual(recordWrite('trddgrep --design-dir ' + CWD + '/design append ABCD1234 H l', CWD), { kind: 'append', id: 'ABCD1234' })
  })

  test('--create and --no-bump after the id keep an append a record', () => {
    assert.deepStrictEqual(recordWrite('trddgrep append ABCD1234 H l --create', CWD), { kind: 'append', id: 'ABCD1234' })
    assert.deepStrictEqual(recordWrite('trddgrep append ABCD1234 H l --no-bump', CWD), { kind: 'append', id: 'ABCD1234' })
  })

  test('a commit that skips hooks, fixes up or amends is not a record; the quiet and message forms are', () => {
    assert.strictEqual(recordWrite('git commit --no-verify -m x -- design/tasks/a.md', CWD), null)
    assert.strictEqual(recordWrite('git commit --fixup=abc -- design/tasks/a.md', CWD), null)
    assert.strictEqual(recordWrite('git commit -n -m x -- design/tasks/a.md', CWD), null)
    assert.deepStrictEqual(recordWrite('git commit -q -m x -- design/tasks/a.md', CWD), { kind: 'commit' })
    assert.deepStrictEqual(recordWrite('git commit --quiet -F /tmp/m -- design/tasks/a.md', CWD), { kind: 'commit' })
  })
})
suite('review-loop: isNoReviewSentinel (moved from reviewGate.ts, behaviour unchanged)', () => {
  test('a sentinel with a real reason releases; a bare or reasonless one does not', () => {
    assert.strictEqual(isNoReviewSentinel('REVIEW-GATE: NO REVIEW POSSIBLE — rate-limited'), true)
    assert.strictEqual(isNoReviewSentinel('REVIEW-GATE: NO REVIEW POSSIBLE'), false)
    assert.strictEqual(isNoReviewSentinel('REVIEW-GATE: NO REVIEW POSSIBLE — ab'), false)
    assert.strictEqual(isNoReviewSentinel('prose quoting REVIEW-GATE: NO REVIEW POSSIBLE — rate-limited'), false)
  })

  test('a 7-character reason is refused, an 8-character one is accepted, and every NO_REVIEW_SENTINEL_EXAMPLES entry is accepted', () => {
    assert.strictEqual(isNoReviewSentinel(NO_REVIEW_SENTINEL + ' — abcdefg'), false)
    assert.strictEqual(isNoReviewSentinel(NO_REVIEW_SENTINEL + ' — abcdefgh'), true)
    for (const ex of NO_REVIEW_SENTINEL_EXAMPLES) assert.strictEqual(isNoReviewSentinel(NO_REVIEW_SENTINEL + ' — ' + ex), true, ex)
  })
})

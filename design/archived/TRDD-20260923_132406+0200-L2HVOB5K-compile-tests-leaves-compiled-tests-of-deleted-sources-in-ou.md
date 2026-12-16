---
trdd-id: L2HVOB5K
title: compile-tests leaves compiled tests of deleted sources in out, and the mocha spec glob still runs them
column: complete
created: 2026-09-23T13:24:06+0200
updated: 2026-12-16T06:52:44+0100
current-owner: main-session
created-by: main-session
task-type: bugfix
min-approval-requirement: none
assignee: main-session
mandate: true
mandated-by: none
approved: true
approval-judge: main-session
approval-datetime: 2026-09-23T13:24:06+0200
status: archived
---

# compile-tests leaves compiled tests of deleted sources in out, and the mocha spec glob still runs them

Evidence — out/test/test/reviewGateEffects.test.js (dated 2026-09-14) exists while src/test/reviewGateEffects.test.ts is gone; .mocharc.cjs spec out/test/test/**/*.test.js picks it up, so test counts include tests of deleted code (seen 2026-09-23 on TRDD-2CYTNLY1's owed run). Fix candidates: clean out/test before compile-tests, or have compile-tests delete out/ outputs with no source. related: [2CYTNLY1].

## Approval log

- 2026-09-23T13:24:06+0200 — MANDATE issued by main-session (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-16T06:52:44+0100 — COMPLETE by main-agent@agentlenspro. stale outputs removed on every compile-tests, verified with planted files.

## Update

Scope widened 2026-09-23T13:30:51+0200: stale output also includes compiled SOURCE modules under out/test/cli/ (out/test/cli/reviewGateEffects.js and .map exist while src/cli/reviewGateEffects.ts is gone) — tests compile to out/test/, so the stale test's `../cli/reviewGateEffects` import resolves and its 34 tests PASSED against deleted code (161 − 127). The fix must clean out/test/ outputs with no source, not only test files.
2026-12-16: fixed. compile-tests removes out/test before tsc. Checked: planted out/test/test/zzStaleProbe.test.js and out/test/cli/zzStaleProbe.js, ran pnpm run compile-tests (exit 0), both gone and current outputs present.

## Acceptance criteria

- [x] after compile-tests, out/test holds no output whose source is gone.

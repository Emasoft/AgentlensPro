---
trdd-id: 6OM9SMLC
title: gh api graphql with an expansion in the middle of a quoted query value is judged on its literal text and reads as a read
column: todo
status: tasked
created: 2026-11-20T00:11:29+0100
updated: 2026-12-16T12:48:12+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: bugfix
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-11-20T00:11:29+0100
---

# gh api graphql with an expansion in the middle of a quoted query value is judged on its literal text and reads as a read

Split out of TRDD-1ZVRZGF1 on 2026-11-20T00:11:26+0100. ghApiIsMutating (src/cli/reviewGateTriggers.ts) sees the command text before the shell expands it. A quoted query value with an expansion mid-value (query="$Q { x }", query="$A$B") reaches queryText, holds no literal mutation word, and is classed a read, so a mutation inside the variable goes unreviewed (fail-open). Hiding every $ was rejected: parameterized GraphQL reads (query($o: String!)) in single quotes would then count as writes. Fix idea: have shellWords report whether a $ sat in single quotes (literal) or in double quotes or unquoted (an expansion), and hide the query only in the expansion case. Acceptance: a test row for each quoted mid-value form expects gh api (mutating); a single-quoted parameterized read stays a read.

## Approval log

- 2026-11-20T00:11:29+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings 2026-12-16

- From the 1ZVRZGF1 work and its reviews, traced by reading, none executed. Still classed as a read: (1) shellWords cuts at an unquoted command substitution or backtick, so a later -X DELETE, -f field or literal mutation is never seen; (2) a field or flags supplied wholly by a variable; (3) a backslash-newline before an unindented flag keeps the newline in the word; (4) some ANSI-C quoted query values. The opposite error also exists: a single-quoted read whose query text holds a backtick or a dollar-digit is classed a write. The fix belongs in shellWords (keep the quote kind, do not split at substitutions).
- Full over-block trigger list as merged in 83aa2247: a single-quoted read is classed a write when its query value holds a backtick, a dollar-brace, a dollar-paren, a lone dollar, a dollar-digit, or a name character right before a dollar (for example USD followed by a dollar).

---
trdd-id: FWV9FZUT
title: The auto-committer runs git with hooks off so UBS and the secret shield never see its commits
column: todo
status: tasked
created: 2026-12-16T17:07:46+0100
updated: 2026-12-16T17:07:46+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: security
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-16T17:07:46+0100
---

# The auto-committer runs git with hooks off so UBS and the secret shield never see its commits

Found 2026-12-16. The autocommit mod (claude-autocommit 1.1.0, third party, installed at user scope) commits with git hooks off: its hooks/register.tsx says at the commit call 'Claude Code runs a mod's git with the repo's hooks off'. The global pre-commit hook (janitor secret shield, chained to UBS) therefore does not run on its commits. 17 of the 43 commits ahead of origin/main on 2026-12-16 are its commits, among them 38ea47f3, a change to card_store.rs that the hook had refused when committed by hand. gitleaks 8 default rules found no leaks in those 43 commits or in the 21 auto-commits already on origin. UBS has not been run on them. Until decided, run gitleaks and UBS over origin/main..HEAD before every push. Owner decision: keep the mod on in this repo, turn it off here, or set a check of its own. Not our repository, so no upstream issue.

## Approval log

- 2026-12-16T17:07:46+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

---
trdd-id: VCZ8C9EH
title: Autocommit plugin commits unrelated half-edited files into a fix commit
column: todo
status: tasked
created: 2026-12-15T16:44:48+0100
updated: 2026-12-15T16:44:48+0100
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
approval-datetime: 2026-12-15T16:44:48+0100
---

# Autocommit plugin commits unrelated half-edited files into a fix commit

Evidence 2026-12-15: commit c628a9ed (subject fix(cli): skip review spawns refused by a PreToolUse hook) also holds 168 changed lines of src/test/costByProject.test.ts, a stage 1 worker's unreviewed work in progress; its footer reads Auto-commit: claude-autocommit. Earlier commits cbdd6156 105a9908 b6b0b47d 37067b09 have the same origin per the reflog. Effect: commit subjects do not match content, a half-edited loader reached main history, and one-file-one-commit revert points are lost. To verify: read the autocommit plugin hook, find whether it stages by name or by directory, and whether it can be limited to files the current turn wrote. Owner decision may be needed (plugin not owned by this repo). Rule: commit_after_each_file_change.

## Approval log

- 2026-12-15T16:44:48+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

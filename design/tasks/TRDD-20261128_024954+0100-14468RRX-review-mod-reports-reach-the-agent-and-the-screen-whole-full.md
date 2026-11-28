---
trdd-id: 14468RRX
title: review-mod reports reach the agent and the screen whole - full-report file, measure drop note
column: ai_review
status: tasked
created: 2026-11-28T02:49:54+0100
updated: 2026-11-28T03:01:10+0100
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
approval-datetime: 2026-11-28T02:49:54+0100
---

# review-mod reports reach the agent and the screen whole - full-report file, measure drop note

Assignment (coordinator, from the user): make sure the report is always read in full by the agent, and the reports shown on screen are not cut (report truncated). Coordinator corrections: the full-report file goes under <cwd>/.claude/tmp/agentlenspro-review-mod/reports/ (never reports_dev/); maxTokens of the two $.model.complete calls stays at 4000 until the owner decides (a later coordinator message withdrew the set-to-maximum rule); never move those reviews to $.model.fork; report marketplace assumptions without changing them.

## Findings before the change
- ModelCompleteResult and ModelForkResult (generated types, .claude-plugin/types/claude-code/index.d.ts 7300-7460) carry no stop reason; TurnStopReason exists only on turn.step results, and whether a mod's own model call fires turn.step is not documented. ModelForkRequest takes only prompt and effort, so the fork output cap cannot be set.
- claude-sonnet-5-5 output limit 128K (claude-api skill, cached 2026-11-03); $.model.complete caps maxTokens at min(model limit, 64000), default 1024.

## Checklist
- [x] Step 1: report that no stop reason is exposed; no detection code shipped
- [x] Step 2, rewritten (coordinator 2026-11-28: the owner ordered "don't change it from the claude code default. remove such setting." and has not answered the objection that removal falls back to 1024): maxTokens NOT changed, both calls stay at 4000; the options and their evidence are in the report
- [x] Step 3: show.py writes the whole plain report to .claude/tmp/agentlenspro-review-mod/reports/<ts>-<base>.txt when it does not fit, and names the file in place of each cut marker; usage box kept; write failure stated; sweep never removes it
- [x] Step 4: runMeasure says N more assumptions not run when the plan listed more than MAX_ASSUMPTIONS; raw-plan slice marked as cut
- [x] Step 5: tests pin the file, the path line, the model-facing copy (block string, injected context) equal to the full text, the drop note and the raw-plan cut note (maxTokens not pinned: unchanged pending the owner)
- [x] README and docstrings updated; check-mod.sh == PASS; python tests pass; each new test mutation-checked

## Approval log

- 2026-11-28T02:49:54+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

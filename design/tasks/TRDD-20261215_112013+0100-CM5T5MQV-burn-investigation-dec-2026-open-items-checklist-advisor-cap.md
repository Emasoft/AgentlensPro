---
trdd-id: CM5T5MQV
title: Burn investigation Dec 2026 - open items checklist (advisor, caps, sonnet-worker Opus)
column: dev
status: tasked
created: 2026-12-15T11:20:13+0100
updated: 2026-12-15T17:58:19+0100
current-owner: main-agent@agentlenspro
created-by: main-agent@agentlenspro
task-type: audit
min-approval-requirement: none
scope: project
project-id: agentlenspro
assignee: main-agent@agentlenspro
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@agentlenspro
approval-datetime: 2026-12-15T11:20:13+0100
---

# Burn investigation Dec 2026 - open items checklist (advisor, caps, sonnet-worker Opus)

Owner order 2026-12-15 (verbatim): continue the investigation and keep track of the tasks you must do. do not skip anything. the investigation must be through.

## Checklist (tick with trddgrep check-box)
- [x] 1. Advisor calls by spawning agent type and by session: who calls it most (subagent meta agentType joined to advisor iterations)
- [x] 2. What the fable-advisor SubagentStop hook enforces (advisor_hooks.py subagent_stop): enforce or nudge, thresholds
- [x] 3. Advisor iteration shape before Dec 3 (q8 shows tool uses from October)
- [ ] 4. Does the weekly limit meter advisor tokens: /usage percentage delta over a quiet interval vs summed transcript cost, with and without advisor
- [ ] 5. Account cap reconcile: plan and cap per account from get_account_status --all; fmuaddib shortfall (100 percent at 2.3k with advisor)
- [ ] 6. Opus-resolved sonnet-worker mechanism: older fable-advisor versions 1.12-1.15 pre_agent, CLAUDE_CODE_FORK_SUBAGENT, gate --stamp output, Claude Code 2.1.339 behavior; compare meta fields of Opus runs vs Sonnet runs
- [ ] 7. Cumulative cost timeline per account: at what cumulative cost did each window hit 100 percent
- [ ] 8. Heartbeat cost: 508 USD (about 12 percent) in ipazia window; cadence and context size per fire
- [x] 9. Rerun non-advisor shares on one boundary (16:00Z) and state the earlier 2.9k bounds from its own SQL
- [ ] 10. Update card 8PBKEEBC STATE and the memory note with final findings (note already marked superseded in part)
- [ ] 11. File Emasoft/AgentlensPro issue: investigate_burn, get_cost_rollup and other cost views ignore usage.iterations advisor_message
- [ ] 12. Report fable-advisor behaviors to the owner (plugin not Emasoft-owned: no upstream post)
- [ ] 13. Implement shortcut verbs (card F1M77C5O) after this investigation
Evidence: reports_dev/burn-investigation/q8-q13, reports_dev/cli-sql-shortcuts/

## Approval log

- 2026-12-15T11:20:13+0100 — MANDATE issued by main-agent@agentlenspro (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Progress notes

2026-12-15: item 1 done (q14: ipazia window sonnet-worker 251 advisor calls 583 USD, MAIN 126 calls 512 USD, cheap-worker 28 calls 54 USD). Item 2 partly read: fable-advisor 1.19.2 injects a worker policy at SubagentStart (verification review before finishing a change of N or more files; consult after two failed attempts) and SubagentStop holds once per prompt; policy report pending. Issue cards opened: G1S71CW2 33ZO4XKQ DEG5T8WF B3MYPTC4 FP3FQDQQ 483ZIQI5 Y92R9YWC 64M56D50 1IV6RWNJ 2GSE40EB DQFVAGRC.
2026-12-15: item 2 resolved - fable-advisor plugin is disabled at user scope (settings.json false; project and local settings name no fable plugin); advisorModel is fable, so the 1333 calls are the BUILT-IN advisor tool, driven by the global rule turn-protocol-and-review.md (consult the advisor, ask more often, owner 2026-12-04). See card 483ZIQI5.
2026-12-15: item 3 done. Advisor iterations (advisor_message, priced flat Fable 10/50 per MTok, no cache) by month over transcripts modified since Dec 1 (lower bound for Oct and Nov, 6256 files): Oct main 395 calls 1595 USD, sub 6 calls 19 USD; Nov main 699 calls 2869 USD, sub 132 calls 438 USD; Dec 1-13 main 383 calls 1574 USD, sub 950 calls 2358 USD. Subagent calls rose from 6 (Oct) to 132 (Nov) to 950 (Dec 1-13), after the rule change of 2026-12-04 asking agents to use the advisor more; main-session calls stayed about 400-700 per month. Query: reports_dev/burn-investigation/q10b-advisor-cost-all.sql.
2026-12-15 who and what spent it (ipazia window from Dec 9 16:00Z; API-equivalent USD; Opus 5.5 at the pricing.ts rate; advisor at Fable 10/50; q17 and q14; live data): sonnet-worker 803 USD of Opus (10791 calls) + 78 USD Sonnet + 583 USD advisor = about 1464; MAIN sessions 831 USD (of which heartbeat turns about 508) + 512 advisor = about 1343; mods-expert about 155; mods-forge about 60; cheap-worker about 67 (13 + 54 advisor); all other agents under 40 each. By tool of the billed turn: Bash 996 USD over 15805 turns (about 0.06 per turn), turns with no tool 871 USD (14886), advisor 87 turns 13 USD but the advisor iterations themselves 1273 USD over 445 calls (about 2.9 per call). Sources: reports_dev/burn-investigation/q17-agent.out q17-tool.out q14.out q13.out.
2026-12-15 window totals per account (transcripts on this machine, Opus 5.5 at pricing.ts rate, advisor Fable flat; q19 on a 3871-file list; live data): emanuele previous window (Dec 8 08:00Z to Dec 15 08:00Z) messages 2041 + advisor 836 = 2877; fmuaddib window messages 1380 + advisor 501 = 1881; ipazia window messages 1928 + advisor 1274 = 3202. Messages only: emanuele and ipazia within 6 percent, fmuaddib about 30 percent lower; with advisor: emanuele and ipazia within 11 percent, fmuaddib about 35 percent lower. Both views leave fmuaddib short, so the data does not discriminate whether the limit counts advisor tokens. Two further observations: (1) get_account_status --all shows a separate Fable meter at 0 percent on all three accounts although about 3.9k USD of Fable advisor calls ran, so the advisor did not register on that meter; (2) emanuele reads 2 percent now after only about 22 USD of local transcript cost since the 08:00Z reset (msgs 20 + advisor 1.7), which implies either a much smaller cap than the previous window or usage outside this machine's Claude Code transcripts (claude.ai, other devices); the same would explain the fmuaddib shortfall. Not settled.
2026-12-15 REATTRIBUTION by the account-switch timeline (~/.agentlens/account-state.ndjson, collector-observed switches; q20 on 5024 files; replaces the per-session email-marker attribution, which is wrong when a long session continues across a login switch). Slots (UTC), messages + advisor in USD: emanuele Dec 5 20:57 to Dec 7 07:22: 2002 + 367 = 2370; ipazia Dec 7 07:22 to Dec 8 05:56: 2136 + 527 = 2663; emanuele Dec 8 05:56 to Dec 10 07:45: 1866 + 705 = 2570; ipazia Dec 10 07:45 to Dec 11 20:46: 1862 + 1304 = 3166; fmuaddib Dec 11 20:46 to Dec 15 08:44: 1644 + 601 = 2245. Messages-only values 1644-2136 (mean 1902, spread about 10 percent), with advisor 2245-3166 (mean 2603, spread about 14 percent): messages-only is the tighter, a weak hint that the limit does not count advisor tokens; not proof. Last account in use before the exhaustion: fmuaddib (log) and fmuaddib (last transcript use Dec 13 06:01 CET) - the owner remembers ipazia as last; ipazia has the LATEST reset (Dec 16 16:00Z). Window starts may be set by usage probes (ipazia window start Dec 9 16:00Z precedes its first logged switch of Dec 10 07:45Z). Open: concurrent sessions on long-lived OAuth keys would not appear in the switch log.
2026-12-15 item 6 (model opus on sonnet-worker): worker scan found no hook with updatedInput that sets model; only unconfirmed candidate is the tokensaver spawn router (code read only, router state and first probe spawn not read); fork inheritance (CLAUDE_CODE_FORK_SUBAGENT=1) not yet checked; fable-advisor plugin uninstalled by user. Report: reports_dev/burn-investigation/20261215_model-injector-scan.md
2026-12-15 query fix: QUALIFY row-pick (one arbitrary streamed row per message) made by-tool splits nondeterministic and wrong (text-only 2095 turns vs 350 correct). Rewritten as per-message GROUP BY (reports_dev/burn-investigation/xcheck/). SVG-BBOX ipazia cross-checked vs TS costCli: 4477 calls and all 5 token sums equal, usd 336.68 vs 338.05 (Haiku step only), advisor 74 calls 208.95 equal. Earlier by-tool figures withdrawn. Report: reports_dev/burn-investigation/20261215_svg-bbox-breakdown-verified.md
2026-12-15 item 6 wording correction: the injector scan is a narrowed search, not a full negative; fork inheritance is a deliberate cache saving (user) and the parent model on Dec 11 was Sonnet per the router-state worker; setter of model opus still unidentified; open: Dec 11 content of sonnet-worker.md, tool_use inputs of 3 launches.

## Burn check 2026-12-15 evening

Scratch cost-by-project/cost-by-day bundle (src of this repo, list prices) since 09:19:20Z, all projects: 2039 message calls, total 142.79 usd (messages 101.41 + advisor 41.39). Project split: AgentlensPro 84.09 (58.9 percent), mods-claude-auto-allow 58.70 (41.1 percent). By kind: sub 91.82 (64 percent, advisor 34.98 of it), main 51.05. By model: sonnet-5-5 52.55, fable advisor 41.39, haiku-5-5 24.51, opus-5-5 24.42. AgentlensPro by kind: main 36.47, sub 47.92 (haiku workers 24.53, fable advisor 16.45, opus mods agent 6.44). mods-claude-auto-allow: fable advisor 24.93 of 58.88, opus 18.15, sonnet 15.80; its sub 302 calls 44.10. Reading: the advisor is billed on subagent calls too and is the largest controllable item (29 percent); worker handback loops under harness review add haiku calls. Not shown: which subagents called the advisor, and the mapping to the 8 percent weekly figure (cap value unverified).

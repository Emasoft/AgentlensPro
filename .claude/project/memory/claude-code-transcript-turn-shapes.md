---
name: claude-code-transcript-turn-shapes
description: "how do I find the start of a turn in a Claude Code transcript / what record starts a turn / turnPosition is an object / turnOrigin scheduled heartbeat cron prompt record shape / is a heartbeat a user record or an attachment / task notification turn / queued_command attachment / Stop hook feedback is not a new turn / isSidechain subagent transcript / origin kind human / isMeta user record / compact summary turn start / transcript parser counts turns wrong / tool results carry no turnPosition / isMeta must not exclude a turn start / does an attachment ever start a turn"
ocd: 2026-10-14
lmd: 2026-12-16
metadata:
  node_type: memory
  type: project
  tier: component
publish-globally: false
---

# Claude Code transcript turn shapes


^ATOM-WY82-EX6U [desc: "a promptId can resume after rows of another turn, so reading until the first foreign promptId misses the turn's later rows and their vetoes; reviewModLive shipped that bug", keywords: promptId_not_contiguous promptId_resumes interleaved_turns rows_of_one_turn scan_stops_at_first_foreign_promptId review_gate_skipped_an_unreviewed_turn review_gate_stood_down self_review_veto_missed reviewModLive veto_in_later_run_unseen, type: project, ocd: 2026-12-16, lmd: 2026-12-16]

The rows of one turn are NOT contiguous in a Claude Code transcript: a `promptId` can resume after rows of another turn. Measured 2026-12-16 in one real main transcript: 2418 contiguous runs for 2376 distinct promptIds. Some rows carry no `promptId` at all (hook attachments, the `system` / `stop_hook_summary` row).

So "find the first row of the turn and read until the first row of another promptId" reads only the FIRST run of the turn. In `src/cli/reviewModLive.ts` (shipped from v2.35.0 through v2.37.2) that loop ended at the first foreign row, so a "could not review" veto written in a later run was never seen and the review gate stood down on a turn nobody had reviewed. Every test fixture was contiguous, so the suite stayed green.


^ATOM-7GBX-OBYJ [desc: "a reader that decides from one turn's rows counts permitting evidence only in the first run and searches forbidding evidence in every run; add an interleaved A,B,A fixture", keywords: new_method_reader_decides_from_turn_rows permitting_evidence_counted_narrowly forbidding_evidence_searched_every_run interleaved_fixture_A_B_A contiguous_fixture_suite_green widening_window_before_measuring_cause stop_hook_summary_no_promptId has_NO_harness_review turn_window_boundary widen_transcript_tail_window, type: project, ocd: 2026-12-16, lmd: 2026-12-16]

How to apply, for any reader that decides something from "the rows of this turn":
- evidence that PERMITS skipping a check may be counted narrowly (the mod's marker counts only in the first run);
- evidence that FORBIDS skipping must be searched in every run of the promptId, and in promptId-less rows up to the last row of that id;
- write an interleaved fixture (`A, B, A`) beside the contiguous one;
- do not fix a miss by widening the read window before measuring that the window is the cause: a wider window can also reach a permitting row that a boundary rule then pairs with a run whose veto is still unseen.

Not measured: where Claude Code places a `stop_hook_summary` row relative to an interleaved turn. The fix treats it as belonging to the judged turn, which can only cause an extra review.

## Superseded

^ATOM-L7IT-Y08Y [desc: "a turn starts at a user record whose turnPosition is an object and isSidechain is not true: human prompts, heartbeats, task notifications; Stop-hook feedback and tool results carry no turnPosition", keywords: find_turn_start_in_transcript turnPosition_object turnOrigin_scheduled heartbeat_cron_prompt_record_shape task_notification_turn queued_command_attachment stop_hook_feedback_not_a_turn isSidechain_subagent_transcript origin_kind_human isMeta_user_record compact_summary_turn_start, ocd: 2026-10-14, lmd: 2026-10-14]
Claude Code transcript turn shapes, observed 2026-10-14 and corrected the same day after measurement on more than 130 real transcript entries. A turn starts at a record of type user whose turnPosition is an object and whose isSidechain is not true. That holds for human prompts (origin kind human), heartbeat cron prompts (turnOrigin scheduled, type user), task-notification turns and compact summaries. Heartbeat user records carry isMeta true, so isMeta must never exclude a turn start. turnPosition is absent on Stop-hook feedback (type user, isMeta true, no origin), on tool results, and on /clear and /exit. queued_command attachments carry task notifications, and one carried the heartbeat text mid-turn; six attachment records contain the heartbeat text and four sit mid-turn, so an attachment never starts a turn. Subagent transcripts carry no turnPosition. [^1]

## Governed by

- [[hook-events-pipeline]] — the hook pipeline overview this page details (what is hooked, what is deliberately not).

## Notes and lessons learned

[^1]: [id: ATOM-LDK1-K94Z, status: valid, supersedes: ATOM-L7IT-Y08Y, keywords: "queued_command_attachment_is_task_notification_only attachment_type_identifies_record heartbeat_text_in_attachment_mid-turn attachment_starts_a_turn classify_queued_command_by_text attachment_never_starts_turn task_notification_attachment_wrong heartbeat_attachment_mid-turn queued_command_record_type_assumption attachment_type_alone_not_enough heartbeat_attachment_record", ocd: 2026-10-14, lmd: 2026-10-14] DO NOT treat queued_command attachments as task-notification-only, BECAUSE one carried the heartbeat text mid-turn, so the attachment type alone does not identify the record. DO classify each queued_command attachment by its text, and never start a turn at an attachment record. SUPERSEDED BODY: Claude Code transcript turn shapes, observed 2026-10-14 and corrected the same day after measurement on more than 130 real transcript entries. A turn starts at a record of type user whose turnPosition is an object and whose isSidechain is not true. That holds for human prompts (origin kind human), heartbeat cron prompts (turnOrigin scheduled, type user), task-notification turns and compact summaries. Heartbeat user records carry isMeta true, so isMeta must never exclude a turn start. turnPosition is absent on Stop-hook feedback (type user, isMeta true, no origin), on tool results, and on /clear and /exit. queued_command attachments carry task notifications, and one carried the heartbeat text mid-turn; six attachment records contain the heartbeat text and four sit mid-turn, so an attachment never starts a turn. Subagent transcripts carry no turnPosition.
[^2]: [keywords: find_turn_start_in_transcript treat_hook_feedback_as_a_new_turn isMeta_user_record_mistaken_for_prompt origin_kind_human_turn_start hook_feedback_splits_one_turn cron_prompt_is_not_a_human_turn transcript_parser_counts_turns_wrong stop_hook_feedback_looks_like_prompt task_notification_attachment toolUseResult_misread_as_prompt transcript_record_type_user, ocd: 2026-10-14, lmd: 2026-10-14, id: ATOM-6P2F-IJB5, status: superseded] DO NOT treat a type "user" record without an origin as a new turn, BECAUSE Stop-hook feedback is a type "user" record with isMeta true and no origin, so a parser that keys on type "user" splits one turn in two. DO find a turn start by origin.kind "human", since cron prompts and task notifications are attachments and do not start a human turn.
[^3]: [keywords: heartbeat_recorded_as_attachment cron_prompt_is_an_attachment wrong_transcript_record_type turnOrigin_scheduled turnPosition_object_turn_start task_notification_attachment queued_command_attachment heartbeat_turn_missed_by_parser isSidechain_not_true correct_transcript_shape attachment_record_misread, ocd: 2026-10-14, lmd: 2026-10-14, id: ATOM-N1E3-KOT3, supersedes: ATOM-L7IT-Y08Y, status: superseded] DO NOT record heartbeat cron prompts as attachment records, BECAUSE they are type user entries with turnOrigin scheduled, so a parser that keys on attachments misses every heartbeat turn. DO start a turn at a user record whose turnPosition is an object and isSidechain is not true, and read queued_command attachments as task notifications. SUPERSEDED BODY: Claude Code transcript shapes, observed 2026-10-14. A human prompt is a record of type "user" with origin {kind:"human"}, plus promptSource, turnOrigin and turnPosition. Stop-hook feedback is type "user" with isMeta true and no origin. Tool results are type "user" with toolUseResult. Cron and heartbeat prompts and task notifications are type "attachment". [^4]
[^4]: [id: ATOM-0P76-VC51, status: valid, supersedes: ATOM-N1E3-KOT3, keywords: "isMeta_excludes_turn_start heartbeat_isMeta_true attachment_starts_a_turn attachment_contains_heartbeat_text 6_attachment_records_heartbeat 4_attachments_mid-turn turn_start_rule_wrong turnPosition_object_turn_start never_use_isMeta_to_exclude attachment_never_starts_a_turn heartbeat_user_record_isMeta", ocd: 2026-10-14, lmd: 2026-10-14] DO NOT exclude a turn start by isMeta, BECAUSE heartbeat user records carry isMeta true, and DO NOT start a turn at an attachment record, BECAUSE 6 attachment records contain the heartbeat text and 4 of them sit mid-turn. DO start a turn only at a user record whose turnPosition is an object and whose isSidechain is not true. SUPERSEDED BODY: (empty)

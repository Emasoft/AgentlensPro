"""Tests of hooks/show.py, the Stop/SubagentStop command hook that prints the mod's display file (0.7.13; whole-report file TRDD-14468RRX).

Run: python3 -I tests/test_show.py -v   (standard library only; `claude plugin test` runs only *.test.ts files, not this one).
hooks.json runs show.py with a bare `python3`, which can be /usr/bin/python3 3.9: run it there too, and keep both files 3.9 syntax.

What is real: show.main() itself, a real display file under a temporary folder, its real mtime, the real json.dumps measure, the
real reports/ copy. Nothing is stubbed but stdin, stdout and the environment, and in one test the clock of save_full (to put two
saves in the same second). The displays are built here in the shape register.js writes (usageTable rows painted with SGR spans,
a HELD_END line after the held boxes); the register.js side of that contract is tested in tests/held-interrupted.test.ts.
"""
import contextlib
import datetime
import importlib.util
import io
import json
import os
import re
import shutil
import tempfile
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
SPEC = importlib.util.spec_from_file_location("review_mod_show", os.path.join(HERE, "..", "hooks", "show.py"))
show = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(show)

SESSION = "test-session-1"
ESC = "\x1b"


def paint(code, text):
    return f"{ESC}[{code}m{text}{ESC}[0m"


def usage_box(title):
    """A usage box shaped like register.js usageTable (two sections, 80 cells wide, every span closed on its own row)."""
    rule = lambda left, right: paint("94", left + "─" * 78 + right)
    row = lambda text: paint("94", "╎") + " " + paint("93", text.ljust(76)) + " " + paint("94", "╎")
    bar = paint("94", "╎") + " " + paint("92", "█" * 50) + paint("91", "█" * 26) + " " + paint("94", "╎")
    lines = [rule("╭", "╮"), row(f"REVIEW-MOD USAGE | claude-opus-5 | {title}"), rule("├", "┤")]
    for section in ("TURN UNDER REVIEW (main):", "REVIEW TURN:"):
        lines += [row(section), bar, row("  hit 66.0% · miss 34.0%"), row("  in 2,807 · out 1,464 · cache read 120,000 · cache create 61,000"), row("  cost of this turn: $0.0203")]
        if section.startswith("TURN"):
            lines.append(rule("├", "┤"))
    lines.append(rule("╰", "╯"))
    return lines


def report(verdict, tag, findings):
    head = f"[AGENTLENSPRO-REVIEW-REPORT] (run by the harness{tag})"
    body = [f"VERDICT: {verdict}"] + [f"{i}. [{kind}] {claim} " + "x" * 160 + " — evidence — fix" for i, (kind, claim) in enumerate(findings, 1)]
    return [head] + body + ["NOT-DO: " + "n" * 120, "WRONG-IF: " + "w" * 120, "WEAKEST LINK: one sentence — SETTLE WITH: git diff"]


HELD_FINDINGS = [("SHOULD-FIX", "held finding one"), ("NIT", "held finding two"), ("NIT", "held finding three")]
CURRENT_FINDINGS = [("BLOCKER", "current blocker one"), ("BLOCKER", "current blocker two"), ("SHOULD-FIX", "current fix three"), ("NIT", "current nit four")]
HELD = ["interrupted turn 10:59"] + report("PASS", ", interrupted turn", HELD_FINDINGS) + usage_box("held")
CURRENT_REPORT = report("BLOCK", "", CURRENT_FINDINGS)
CURRENT = CURRENT_REPORT + usage_box("current")


class ShowTest(unittest.TestCase):
    def setUp(self):
        self.cwd = tempfile.mkdtemp(prefix="review-mod-show-test-")
        self.folder = os.path.join(self.cwd, *show.DISPLAY_DIR)
        os.makedirs(self.folder)

    def tearDown(self):
        shutil.rmtree(self.cwd)  # the temporary folder this test made, nothing else

    def run_hook(self, text, age=0.0, env=None, agent=None):
        """Write the display file (aged `age` seconds), run show.main(), return the printed systemMessage or None.

        With `agent`, the hook runs as that subagent's SubagentStop, whose display file is <session>__<agent>.txt."""
        base = SESSION if agent is None else f"{SESSION}__{agent}"
        path = os.path.join(self.folder, base + ".txt")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text)
        if age:
            then = time.time() - age
            os.utime(path, (then, then))
        event = {"hook_event_name": "Stop"} if agent is None else {"hook_event_name": "SubagentStop", "agent_id": agent}
        payload = json.dumps({"cwd": self.cwd, "session_id": SESSION, **event})
        out = io.StringIO()
        with mock.patch.object(show.sys, "stdin", io.StringIO(payload)), mock.patch.dict(os.environ, env or {"TERM": "xterm-256color"}, clear=True), contextlib.redirect_stdout(out):
            self.assertEqual(show.main(), 0)
        printed = out.getvalue()
        if printed == "":
            return None
        self.assertLessEqual(len(printed.rstrip("\n")), show.BUDGET, "the printed payload is over the budget")
        return json.loads(printed)["systemMessage"]

    def saved(self, lines, template, base=SESSION):
        """The one line of `lines` made from `template` (show.SAVED or show.HELD_SAVED) and the text of the file it names
        (14468RRX), which must be in the reports/ subfolder of the display folder, named <YYYYMMDD_HHMMSS±HHMM>-<base>.txt."""
        head = template.split("{path}")[0]
        found = [line for line in lines if line.startswith(head)]
        self.assertEqual(len(found), 1, f"exactly one line starts {head!r}")
        path = found[0][len(head):]
        self.assertEqual(os.path.dirname(path), os.path.join(self.folder, show.REPORTS))
        self.assertRegex(os.path.basename(path), r"^\d{8}_\d{6}[+-]\d{4}-" + re.escape(base) + r"\.txt$")
        with open(path, encoding="utf-8") as fh:
            return found[0], fh.read()

    def test_preconditions_of_the_over_budget_display(self):
        """The display used below is over the budget whole, and this turn's part alone is within it."""
        self.assertFalse(show.fits("\n".join(HELD + CURRENT)))
        self.assertTrue(show.fits("\n".join(CURRENT)))

    def test_held_box_over_budget_keeps_the_current_block_verdict_and_findings(self):
        """IT5KUORN: with one held box and a BLOCK report of this turn over the budget, the BLOCK verdict, every finding and the box of this turn are shown."""
        message = self.run_hook("\n".join(HELD + [show.HELD_END] + CURRENT) + "\n")
        lines = message.split("\n")
        for line in CURRENT_REPORT:
            self.assertIn(line, lines)
        self.assertEqual(lines[-len(usage_box("current")):], usage_box("current"))
        # 14468RRX: the line that marks the cut of the held part names the saved whole report, held part included.
        _, whole = self.saved(lines, show.HELD_SAVED)
        self.assertEqual(whole, show.monochrome("\n".join(HELD + CURRENT)) + "\n")
        self.assertNotIn(show.HELD_END, message)
        # The held part goes first: its usage box is gone, its heading is still there.
        self.assertNotIn(paint("93", "REVIEW-MOD USAGE | claude-opus-5 | held".ljust(76)), message)
        self.assertEqual(lines[0], "interrupted turn 10:59")

    def test_the_held_usage_box_goes_before_the_held_report(self):
        """IT5KUORN: when dropping the held usage box is enough, the held report stays whole; since 14468RRX the cut line names the saved whole report."""
        small_current = report("BLOCK", "", CURRENT_FINDINGS[:1]) + usage_box("current")
        text = "\n".join(HELD + [show.HELD_END] + small_current)
        self.assertFalse(show.fits(text))
        held_report = HELD[: HELD.index(usage_box("held")[0])]
        message = self.run_hook(text + "\n")
        marker, whole = self.saved(message.split("\n"), show.HELD_SAVED)
        self.assertEqual(message.split("\n"), held_report + [marker] + small_current)
        self.assertEqual(whole, show.monochrome("\n".join(HELD + small_current)) + "\n")

    def test_within_budget_the_held_end_line_is_never_printed(self):
        """IT5KUORN: a display within the budget prints held and current rows as written, without the HELD_END line."""
        held = ["interrupted turn 11:02", "VERDICT: PASS"]
        current = ["[AGENTLENSPRO-REVIEW-REPORT] (run by the harness)", "VERDICT: BLOCK", "1. [BLOCKER] a — b — c"]
        message = self.run_hook("\n".join(held + [show.HELD_END] + current) + "\n")
        self.assertEqual(message.split("\n"), held + current)

    def test_a_current_report_too_big_alone_still_keeps_its_verdict_and_box(self):
        """IT5KUORN: when even this turn's part is over the budget, its first lines and its whole usage box are kept; since 14468RRX both cut lines name the one saved whole report."""
        big = report("BLOCK", "", CURRENT_FINDINGS * 8)
        full = HELD + big + usage_box("current")
        message = self.run_hook("\n".join(HELD + [show.HELD_END] + big + usage_box("current")) + "\n")
        lines = message.split("\n")
        self.assertIn("VERDICT: BLOCK", lines)
        self.assertEqual(lines[-len(usage_box("current")):], usage_box("current"))
        held_marker, whole = self.saved(lines, show.HELD_SAVED)
        marker, _ = self.saved(lines, show.SAVED)
        self.assertEqual(held_marker[len(show.HELD_SAVED.split("{path}")[0]):], marker[len(show.SAVED.split("{path}")[0]):])
        self.assertEqual(whole, show.monochrome("\n".join(full)) + "\n")
        self.assertEqual(lines[-len(usage_box("current")) - 1], marker)
        self.assertNotIn("interrupted turn 10:59", lines)

    def test_colour_off_still_puts_the_current_report_first(self):
        """IT5KUORN: with NO_COLOR the cut works on the monochrome text and no escape code is printed."""
        message = self.run_hook("\n".join(HELD + [show.HELD_END] + CURRENT) + "\n", env={"NO_COLOR": "1"})
        self.assertNotIn(ESC, message)
        self.assertIn("VERDICT: BLOCK", message.split("\n"))
        for line in CURRENT_REPORT:
            self.assertIn(line, message.split("\n"))

    def test_without_held_boxes_the_last_box_is_kept_as_before(self):
        """Control: a display with no HELD_END line is cut by fit() as in 0.7.12 (report lines from the end, box kept); since 14468RRX the marker names the saved whole report."""
        big = report("BLOCK", "", CURRENT_FINDINGS * 8)
        message = self.run_hook("\n".join(big + usage_box("current")) + "\n")
        lines = message.split("\n")
        self.assertEqual(lines[0], big[0])
        self.assertEqual(lines[-len(usage_box("current")):], usage_box("current"))
        self.saved(lines, show.SAVED)

    def test_a_stale_display_with_text_is_dropped_with_one_line(self):
        """0IFG1B11 case e: a display file older than STALE_SECONDS is not shown, and one line says it was dropped and why."""
        message = self.run_hook("\n".join(CURRENT_REPORT) + "\n", age=show.STALE_SECONDS + 180)
        self.assertEqual(message.split("\n"), [show.STALE.format(age=show.STALE_SECONDS + 180, limit=show.STALE_SECONDS)])
        self.assertFalse(os.path.exists(os.path.join(self.folder, SESSION + ".txt")))

    def test_a_stale_empty_display_prints_nothing(self):
        """0IFG1B11 case e: the empty file a quiet Stop leaves says nothing, however old."""
        self.assertIsNone(self.run_hook("", age=show.STALE_SECONDS + 180))

    def test_a_fresh_display_is_shown(self):
        """Control for case e: a display file younger than STALE_SECONDS is shown as written."""
        self.assertEqual(self.run_hook("one\ntwo\n", age=5).split("\n"), ["one", "two"])


    def test_a_report_over_the_budget_is_saved_whole_and_the_cut_line_names_the_file(self):
        """14468RRX: a report longer than BUDGET is printed as far as it fits, then one line names the file that holds the whole report, colour off, then the whole usage box."""
        big = report("BLOCK", "", CURRENT_FINDINGS * 8)
        box = usage_box("current")
        full = "\n".join(big + box)
        self.assertFalse(show.fits(full))
        lines = self.run_hook(full + "\n").split("\n")
        marker, whole = self.saved(lines, show.SAVED)
        k = lines.index(marker)
        # What is printed is the start of the report, the marker, then the box; nothing after the box.
        self.assertGreater(k, 0)
        self.assertEqual(lines[:k], big[:k])
        self.assertEqual(lines[k + 1:], box)
        # The file holds the whole report: every line, in order, as printed with colour off.
        self.assertEqual(whole, show.monochrome(full) + "\n")
        self.assertEqual(whole.split("\n")[: len(big)], big)
        self.assertNotIn(ESC, whole)
        self.assertNotIn(show.TRUNCATED, lines)

    def test_a_report_within_the_budget_saves_no_file(self):
        """14468RRX: a display that fits is printed whole and no reports/ folder is made."""
        self.assertEqual(self.run_hook("\n".join(CURRENT_REPORT) + "\n").split("\n"), CURRENT_REPORT)
        self.assertFalse(os.path.exists(os.path.join(self.folder, show.REPORTS)))

    def test_the_sweep_never_deletes_a_saved_report(self):
        """14468RRX: a saved report older than STALE_SECONDS stays, while a stale temp file of the folder itself is deleted."""
        reports = os.path.join(self.folder, show.REPORTS)
        os.makedirs(reports)
        kept, stale = os.path.join(reports, "20261128_010000+0100-old.txt"), os.path.join(self.folder, "other-session.txt")
        then = time.time() - show.STALE_SECONDS - 1000
        for path in (kept, stale):
            with open(path, "w", encoding="utf-8") as fh:
                fh.write("x\n")
            os.utime(path, (then, then))
        self.run_hook("one\n")
        self.assertTrue(os.path.exists(kept))
        self.assertFalse(os.path.exists(stale))

    def test_a_report_that_cannot_be_saved_says_so_and_names_no_file(self):
        """14468RRX: when reports/ cannot be made (a file stands there), the cut line says the report could not be saved and why, and no file is named."""
        with open(os.path.join(self.folder, show.REPORTS), "w", encoding="utf-8") as fh:
            fh.write("not a folder\n")
        big = report("BLOCK", "", CURRENT_FINDINGS * 8)
        lines = self.run_hook("\n".join(big + usage_box("current")) + "\n").split("\n")
        failed = [line for line in lines if line.startswith(show.TRUNCATED + "; the whole report could not be saved (")]
        self.assertEqual(len(failed), 1)
        self.assertEqual(lines[-len(usage_box("current")):], usage_box("current"))
        self.assertFalse(any(line.startswith(show.SAVED.split("{path}")[0]) for line in lines))

    def test_two_saves_in_the_same_second_keep_both(self):
        """14468RRX: two whole reports of one session saved in the same second go to two files; neither overwrites the other."""
        fixed = datetime.datetime(2026, 11, 28, 2, 0, 0, tzinfo=datetime.timezone.utc)
        with mock.patch.object(show.datetime, "datetime", wraps=datetime.datetime) as clock:
            clock.now.return_value = fixed
            first, why_first = show.save_full(self.folder, SESSION, "first report")
            second, why_second = show.save_full(self.folder, SESSION, "second report")
        self.assertEqual((why_first, why_second), (None, None))
        self.assertNotEqual(first, second)
        self.assertTrue(second.endswith(f"-{SESSION}-2.txt"))
        for path, text in ((first, "first report\n"), (second, "second report\n")):
            with open(path, encoding="utf-8") as fh:
                self.assertEqual(fh.read(), text)


    def test_a_link_in_place_of_reports_is_refused_not_followed(self):
        """14468RRX: when reports/ is a symbolic link, nothing is written through it and the cut line says why the report was not saved."""
        elsewhere = os.path.join(self.cwd, "elsewhere")
        os.makedirs(elsewhere)
        os.symlink(elsewhere, os.path.join(self.folder, show.REPORTS))
        big = report("BLOCK", "", CURRENT_FINDINGS * 8)
        lines = self.run_hook("\n".join(big + usage_box("current")) + "\n").split("\n")
        self.assertEqual(os.listdir(elsewhere), [])
        self.assertIn(show.TRUNCATED + "; " + show.NOT_SAVED.format(why="reports/ is a symbolic link"), lines)
        self.assertEqual(lines[-len(usage_box("current")):], usage_box("current"))

    def test_a_subagent_report_over_the_budget_is_saved_under_its_own_name(self):
        """14468RRX: at a SubagentStop the whole report is saved as <stamp>-<session>__<agent>.txt, so it never takes the name of the main display."""
        big = report("BLOCK", ", subagent worker agent-7", CURRENT_FINDINGS * 8)
        full = "\n".join(big + usage_box("subagent"))
        lines = self.run_hook(full + "\n", agent="agent-7").split("\n")
        _, whole = self.saved(lines, show.SAVED, base=f"{SESSION}__agent-7")
        self.assertEqual(whole, show.monochrome(full) + "\n")


if __name__ == "__main__":
    unittest.main()
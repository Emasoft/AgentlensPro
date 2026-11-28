"""agentlenspro-review-mod Stop/SubagentStop command hook: print the mod's coloured user-only report as a systemMessage (TRDD-KZCSO0R2).

Why a command hook: a mod's classic.Stop handler cannot return systemMessage, and $.ui.log draws every row dim grey
with ESC turned into U+FFFD. A command hook's {"systemMessage": ...} is drawn with real ANSI colour and real newlines,
and the model never receives it (measured on Claude Code 2.1.325, 2026-11-14). On SubagentStop it is drawn in that
subagent's own view, in colour (measured, probe-060), not in the main view.

Handoff: the mod (hooks/register.js, writeDisplay) writes the finished, coloured text ONCE per main-thread Stop to
<cwd>/.claude/tmp/agentlenspro-review-mod/<session_id>.txt, and once per typed subagent's SubagentStop to
<session_id>__<agent_id>.txt (0.6.0), BEFORE it calls next(e); this hook runs inside that next(e)
(measured), so the file is complete when it is read. Both sides take cwd, session_id and agent_id from the same payload
(owner decision 0.5.1: no HOME, no USERPROFILE, no CLAUDE_PLUGIN_DATA). The mod writes the file on every main-thread
Stop, empty when there is nothing to show, so a leftover is overwritten before it could be shown.

The folder holds temp files only (owner: "once it is been printed on screen, it can be deleted"), and one subfolder of whole
reports (below): this session's file is deleted as soon as it is read; every other file older than STALE_SECONDS is deleted on
every run (a crashed session's leftover); a younger one is kept, because it may be another session in the same project between
its mod write and its own Stop hook. A `*` .gitignore keeps the folder out of git status. Nothing outside the folder is
touched, and a project where the mod never wrote has no folder and is left alone. Exactly one JSON object, or nothing,
goes to stdout, and the exit code is always 0 (non-zero takes the hook error path, not the display path).

Held interrupted-turn boxes (0.7.13, TRDD-IT5KUORN): a main Stop display may open with the boxes of reviewed interrupted
turns, ended by a HELD_END line. That line is never printed, and over the hook output cap the held part is cut before any row
of the Stop's own turn (fit_held), so this turn's verdict and findings come first. A display file of this stop older than
STALE_SECONDS that has text is not shown as this stop's: one STALE line says it was dropped (0.7.13, TRDD-0IFG1B11 case e).

Whole reports (TRDD-14468RRX, owner 2026-11-28: "make sure the report is always read in full"): a display over the hook output
cap is saved whole, colour off, as reports/<YYYYMMDD_HHMMSS±HHMM>-<base>.txt in the folder before anything is cut (save_full),
and the line that marks each cut names that file. The sweep never enters reports/, and nothing deletes a saved report.
"""
import datetime
import json
import os
import re
import stat
import sys
import time

DISPLAY_DIR = (".claude", "tmp", "agentlenspro-review-mod")
SESSION_ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
STALE_SECONDS = 120
KEEP = ".gitignore"
# Hook output is capped at 10,000 characters (hooks docs); past it the output is replaced by a preview and the colour is
# lost. The budget is measured on the SERIALIZED payload (json.dumps spends 6 characters per ESC), with a margin.
BUDGET = 9000
RESET = "\x1b[0m"
TRUNCATED = "… report truncated"
# TRDD-14468RRX (owner 2026-11-28: "make sure the report is always read in full"): a display over BUDGET is saved whole, colour
# off, in REPORTS under the display folder before it is cut (save_full), and the line that marks the cut names that file;
# TRUNCATED and HELD_TRUNCATED, with NOT_SAVED after them, are printed only when that copy could not be written.
REPORTS = "reports"
SAVE_TRIES = 100
SAVED = "… report cut to fit the hook output limit; the whole report: {path}"
HELD_SAVED = "… held interrupted-turn report cut: this turn's report comes first (that review's verdict and cost are in the row printed when it ended); the whole report: {path}"
NOT_SAVED = "the whole report could not be saved ({why})"
# CONTRACT with register.js (HELD_END there; 0.7.13, TRDD-IT5KUORN): a line that is exactly U+001E ends the held interrupted-turn
# boxes at the top of a main Stop display; the lines after it are that Stop's own turn. It is never printed (main, fit_held).
HELD_END = "\x1e"
HELD_TRUNCATED = "… held interrupted-turn report truncated: this turn's report comes first (that review's verdict and cost are in the row printed when it ended)"
# The one line printed instead of a display file older than STALE_SECONDS (0.7.13, TRDD-0IFG1B11 case e).
STALE = "review-mod: a review display {age} s old was dropped, not shown: past the {limit} s limit a display file is taken to be left by an earlier stop"
ANSI_SGR = re.compile(r"\x1b\[[0-9;]*m")
# CONTRACT with register.js (usageTable, RED + barSegs): the cache bar's miss run is exactly one `ESC[91m` span of U+2588 closed by
# `ESC[0m`. That shape is what MISS_RUN matches; changing the colour code or the glyph there breaks the monochrome bar here.
MISS_RUN = re.compile(r"\x1b\[91m(█+)\x1b\[0m")
MONO_MISS = "░"  # U+2591, East Asian Width N (U+2026 is A); hit cells stay U+2588, so `██░░░░ 28% hit` reads without colour
# Hosts that do not draw ANSI in a systemMessage (owner: VS Code). Only the value the owner named; an unmeasured host is not guessed.
NO_COLOUR_ENTRYPOINTS = ("claude-vscode",)


def colour_off(env):
    """True when the host shows no colour; no signal at all means colour ON (the CLI default).

    FORCE_COLOR set to anything but 0/false forces colour on (the no-color.org / Node convention, so it beats NO_COLOR);
    FORCE_COLOR 0/false, a non-empty NO_COLOR, TERM=dumb and CLAUDE_CODE_ENTRYPOINT naming an IDE host turn it off. A hook
    inherits Claude Code's own environment (measured, 2.1.325 probe: NO_COLOR, FORCE_COLOR and CLAUDE_CODE_ENTRYPOINT
    reach a Stop command hook)."""
    force = env.get("FORCE_COLOR")
    if force is not None and force.strip().lower() not in ("0", "false"):
        return False
    return (
        force is not None
        or env.get("NO_COLOR", "") != ""
        or env.get("TERM") == "dumb"
        or env.get("CLAUDE_CODE_ENTRYPOINT") in NO_COLOUR_ENTRYPOINTS
    )


def monochrome(text):
    """Colour-off rendering: each red bar run becomes the same count of U+2591, then every SGR code is stripped."""
    return ANSI_SGR.sub("", MISS_RUN.sub(lambda m: MONO_MISS * len(m.group(1)), text))


def fits(text):
    """True when the payload of `text`, serialized as it is printed, is within BUDGET."""
    return len(json.dumps({"systemMessage": text})) <= BUDGET


def fit(text, marker=TRUNCATED):
    """Drop whole trailing lines until the serialized payload fits BUDGET; the usage box is never cut.

    The box is the trailing block starting at the last line whose ANSI-stripped text starts with "╭" (the mod puts it
    last). Its size is reserved: only the lines before it are trimmed, from the end, and the `marker` line replaces what
    was dropped (no RESET follows: the box rows close their own spans). If the box alone does not fit, there is no box, or
    the message does not end in a "╰" line, trailing lines are dropped as before and the marker is appended after a RESET.

    `marker` is the line main() builds once it has saved the whole report (save_full, TRDD-14468RRX): SAVED, which names
    that file, so the cut text is not lost; TRUNCATED with the reason only when the copy could not be written. It is
    measured in the budget like every other line.

    Line-safe: an SGR escape never contains a newline, so a cut at a line boundary never splits one, and the mod
    closes every coloured span on its own line. The RESET before an appended marker closes anything left open anyway."""
    note = RESET + "\n" + marker
    lines = text.split("\n")
    box_at = next((i for i in range(len(lines) - 1, -1, -1) if ANSI_SGR.sub("", lines[i]).startswith("╭")), None)
    # A "╭" line in report text (a pasted box, a diff) is not the usage box: the real one ends the message with "╰".
    # Trailing blank lines are ignored in that test, so a text that ends in "\n" still keeps its box.
    if box_at is not None and not ANSI_SGR.sub("", next(l for l in reversed(lines) if l.strip())).startswith("╰"):
        box_at = None
    if box_at is not None:
        head, box = lines[:box_at], lines[box_at:]
        while head:
            head.pop()
            candidate = "\n".join(head + [marker] + box)
            if fits(candidate):
                return candidate
        candidate = "\n".join([marker] + box)
        if fits(candidate):
            return candidate
    while lines:
        candidate = "\n".join(lines) + note
        if fits(candidate):
            return candidate
        lines.pop()
    return note.lstrip("\n")


def cut_units(lines):
    """The held lines as cut units, in order: (True, a usage box) or (False, [one line]).

    A box runs from a line whose ANSI-stripped text starts with "╭" to the next one that starts with "╰"; it is dropped whole,
    never left half drawn. A "╭" with no "╰" after it is a plain line."""
    units, i = [], 0
    while i < len(lines):
        if ANSI_SGR.sub("", lines[i]).startswith("╭"):
            end = next((j for j in range(i + 1, len(lines)) if ANSI_SGR.sub("", lines[j]).startswith("╰")), None)
            if end is not None:
                units.append((True, lines[i:end + 1]))
                i = end + 1
                continue
        units.append((False, [lines[i]]))
        i += 1
    return units


def fit_held(held, current, marker=HELD_TRUNCATED, cut_marker=TRUNCATED):
    """Fit a main Stop display whose held interrupted-turn boxes (`held`, the lines before HELD_END) come before this turn's
    own rows (`current`), cutting the held part first (0.7.13, TRDD-IT5KUORN).

    Up to 0.7.12 fit() ran on the whole message: it kept the last usage box (this turn's) and cut the lines before it from
    their end, which is THIS turn's report, so a held box cut the current verdict and findings. Now the held usage boxes go
    first, newest first (each one's cost is in the row printed when its review ended), then the other held lines from the end;
    the `marker` line marks the cut (main() passes HELD_SAVED, which names the saved whole report, TRDD-14468RRX). Only when
    no held line is left is this turn's part cut, by fit() with `cut_marker`, which never cuts its box."""
    units = cut_units(held)

    def joined(kept):
        return "\n".join(kept + [marker, current])

    for i in range(len(units) - 1, -1, -1):
        if units[i][0]:
            del units[i]
            candidate = joined([line for _, unit in units for line in unit])
            if fits(candidate):
                return candidate
    kept = [line for _, unit in units for line in unit]
    while kept:
        kept.pop()
        candidate = joined(kept)
        if fits(candidate):
            return candidate
    candidate = joined([])
    # fit() drops a line before it measures, so a message that already fits must not reach it.
    return candidate if fits(candidate) else fit(candidate, cut_marker)


def sweep(folder, now):
    """Delete every regular file in the folder older than STALE_SECONDS, except the .gitignore; never follow a link.

    A subfolder is never entered, so the whole reports that save_full keeps in reports/ are never deleted (TRDD-14468RRX)."""
    try:
        names = os.listdir(folder)
    except OSError:
        return
    for name in names:
        if name == KEEP:
            continue
        path = os.path.join(folder, name)
        try:
            st = os.lstat(path)
            if stat.S_ISREG(st.st_mode) and now - st.st_mtime > STALE_SECONDS:
                os.remove(path)
        except OSError:
            continue  # gone already (the other session's own hook) or not ours to remove: leave it


def save_full(folder, base, text):
    """Save the whole display, colour off, as <folder>/reports/<YYYYMMDD_HHMMSS±HHMM>-<base>.txt: (path, None), or (None, why).

    Called only for a display over BUDGET, before anything is cut (TRDD-14468RRX: up to 0.7.13 the cut lines were lost).
    reports/ is inside the folder the mod owns, whose `*` .gitignore covers it, and sweep() never enters it (it removes the
    regular files of the folder itself only), so nothing deletes a saved report. The copy is the text as printed before the
    cut, HELD_END already removed, through monochrome() whatever the colour setting. Exclusive create: two stops of one base
    in the same second get -2, -3, ... instead of one overwriting the other. A link in place of reports/ is refused, not
    followed. Never raises: the caller prints the reason instead of a path."""
    target = os.path.join(folder, REPORTS)
    stamp = datetime.datetime.now().astimezone().strftime("%Y%m%d_%H%M%S%z")
    created = None
    try:
        if os.path.islink(target):
            return None, "reports/ is a symbolic link"
        os.makedirs(target, exist_ok=True)
        for n in range(1, SAVE_TRIES + 1):
            suffix = "" if n == 1 else f"-{n}"  # no nested same-quote f-string: that needs Python 3.12
            path = os.path.join(target, f"{stamp}-{base}{suffix}.txt")
            try:
                fh = open(path, "x", encoding="utf-8")
            except FileExistsError:
                continue
            created = path
            with fh:
                fh.write(monochrome(text) + "\n")
            return path, None
        return None, f"{SAVE_TRIES} report files named {stamp}-{base} already exist"
    except OSError as err:
        why = err.strerror or str(err)
        return None, why if created is None else f"{why}; a partial copy may be at {created}"


def main():
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except ValueError:
        return 0
    if not isinstance(payload, dict):
        return 0
    cwd, session_id = payload.get("cwd"), payload.get("session_id")
    if not isinstance(cwd, str) or not os.path.isabs(cwd) or not isinstance(session_id, str) or not SESSION_ID.match(session_id):
        return 0
    folder = os.path.join(cwd, *DISPLAY_DIR)
    if not os.path.isdir(folder):
        return 0
    gitignore = os.path.join(folder, KEEP)
    if not os.path.exists(gitignore):
        try:
            with open(gitignore, "w", encoding="utf-8") as fh:
                fh.write("*\n")
        except OSError:
            pass  # the report still prints; the mod writes the same file before each Stop
    now = time.time()
    # SubagentStop (0.6.0): the file is <session_id>__<agent_id>.txt, picked strictly by the payload's agent_id and NEVER
    # the main <session_id>.txt: every main-review $.model.fork fires a SubagentStop with the same session id, and falling
    # back would steal or delete the main display. The mod's scan copy of that agent's messages goes here too.
    if payload.get("hook_event_name") == "SubagentStop":
        agent_id = payload.get("agent_id")
        base = session_id + "__" + agent_id if isinstance(agent_id, str) and SESSION_ID.match(agent_id) else None
    else:
        base = session_id
    text = ""
    stale_age = None  # set when this stop's display file is older than STALE_SECONDS and had text
    if base is not None:
        if base != session_id:
            try:
                os.remove(os.path.join(folder, base + ".scan.jsonl"))
            except OSError:
                pass  # this agent's stop was not reviewed (no copy), or the sweep removes it later
        path = os.path.join(folder, base + ".txt")
        try:
            age = now - os.stat(path).st_mtime
            with open(path, encoding="utf-8", errors="replace") as fh:
                text = fh.read()
            os.remove(path)
            if age > STALE_SECONDS:
                # Case e of TRDD-0IFG1B11 (0.7.13): up to 0.7.12 such a display was dropped with no word. The mod writes this
                # file just before this hook runs, so one older than STALE_SECONDS is taken to be left by an earlier stop: it is
                # not shown as this stop's, and one line says so. The mod writes an empty file on every quiet Stop, so an empty
                # leftover says nothing.
                stale_age = age if text.strip() != "" else None
                text = ""
        except OSError:  # no file this Stop (the usual case when the mod wrote nothing), or unreadable
            pass
    sweep(folder, now)
    if stale_age is not None:
        text = STALE.format(age=int(stale_age), limit=STALE_SECONDS)
    text = text.rstrip("\n")
    # A main Stop display may open with held interrupted-turn boxes ended by a HELD_END line (register.js, 0.7.13): the line is
    # never printed, and over the budget the held part is cut before this turn's own rows (fit_held).
    lines = text.split("\n")
    held, current = None, text
    if HELD_END in lines:
        k = lines.index(HELD_END)
        held = lines[:k]
        current = "\n".join(line for line in lines[k + 1:] if line != HELD_END)
        text = "\n".join(held + ([current] if current != "" else []))
    if text.strip() == "":
        return 0
    if colour_off(os.environ):
        text = monochrome(text)
        if held is not None:
            held, current = [monochrome(line) for line in held], monochrome(current)
    if not fits(text):
        # TRDD-14468RRX (owner: "make sure the report is always read in full"): up to 0.7.13 the lines cut here were lost.
        # The whole display is saved first, and every line that marks a cut names the saved file; only when the copy could
        # not be written does the marker say so, with the reason, and name no file.
        saved, why = save_full(folder, base, text)
        if saved is not None:
            cut, held_cut = SAVED.format(path=saved), HELD_SAVED.format(path=saved)
        else:
            cut, held_cut = f"{TRUNCATED}; {NOT_SAVED.format(why=why)}", f"{HELD_TRUNCATED}; {NOT_SAVED.format(why=why)}"
        text = fit_held(held, current, held_cut, cut) if held and current.strip() != "" else fit(text, cut)
    print(json.dumps({"systemMessage": text}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""safe_config_edit.py — THE transactional editor for configuration files.

Every AgentLens write to a user configuration file (~/.claude/settings.json,
~/.codex/config.toml, VS Code settings.json, the telemetry marker, ...) MUST go
through this script. It exists because on 2026-07-07 a legacy writer responded
to a JSON parse failure by "starting fresh" and replaced a user's 57.8 KB
~/.claude/settings.json with a 620-byte file containing only AgentLens keys.
This editor makes that class of bug structurally impossible:

  1. SNAPSHOT   read the original bytes. An EXISTING file that fails to parse
                is REFUSED (exit 2) — never rebuilt, never "recovered".
  2. APPLY      declared ops (set / delete / append_unique) on a deep copy.
  3. VERIFY     structural diff original→new BEFORE any write: every leaf that
                existed before must be present and equal after unless its path
                is declared in an op; nothing changes outside the op paths.
                A bug in apply/serialize dies here, not on the user's disk.
  4. LINT       serialize → re-parse → round-trip equality.
  5. BACKUP     timestamped sibling copy, written atomically (tmp + rename).
  6. STAGE      write a temp sibling, fsync, RE-READ IT FROM DISK, re-verify;
                confirm the target was not concurrently modified meanwhile.
  7. COMMIT     os.replace (atomic on POSIX and Windows).
  8. AUDIT      re-read the committed file, verify it equals the new tree;
                on mismatch restore the backup and fail.
  9. LOCK+RETRY a sidecar lock file serializes writers across processes (the
                torn-write race source); transient failures retry with backoff
                up to --retries, then the transaction CANCELS with the original
                file untouched.

Stdlib only — must run on any python3 ≥ 3.8 (TOML mode needs 3.11's tomllib
and refuses loudly below that).

CLI:
  python3 safe_config_edit.py --file PATH --format json|toml [--retries 3]
                              [--no-backup] [--create-if-missing] < spec.json

Spec (stdin, JSON):
  { "ops": [
      {"op": "set",    "path": ["env", "OTEL_..."], "value": "..."},
      {"op": "delete", "path": ["env", "STALE"]},
      {"op": "append_unique", "path": ["hooks", "Stop"], "value": {...},
       "unique_by_substring": ".agentlens/pending-prompt.txt"},
      {"op": "remove_by_substring", "path": ["hooks", "Stop"],
       "substring": "my-hook.py", "nested_key": "hooks"},   // nested_key optional
      {"op": "ensure_line_in_section",              // TOML mode only
       "section": "otel", "key_prefix": "exporter", "line": "exporter = ..."}
  ] }

Stdout on success: {"changed": bool, "backupPath": str|null, "attempts": int}
Exit codes: 0 ok (changed or no-op) · 2 refused (existing file unparseable /
JSONC / missing without --create-if-missing) · 3 verify failed · 4 lock
timeout · 5 concurrent modification retries exhausted · 6 bad spec ·
7 unsupported (e.g. TOML without tomllib).
"""

import argparse
import copy
import errno
import json
import os
import re
import sys
import time
from datetime import datetime


# ---------------------------------------------------------------------------
# Failure taxonomy — each maps to a distinct exit code so callers can react
# precisely (refuse ≠ retry-exhausted ≠ verify-bug).
# ---------------------------------------------------------------------------
class Refused(Exception):
    exit_code = 2


class VerifyFailed(Exception):
    exit_code = 3


class LockTimeout(Exception):
    exit_code = 4


class ConcurrentModification(Exception):
    exit_code = 5

    def __init__(self, message, redo_safe=True):
        super().__init__(message)
        self.redo_safe = redo_safe


class BadSpec(Exception):
    exit_code = 6


class Unsupported(Exception):
    exit_code = 7


# ---------------------------------------------------------------------------
# Leaf flattening — the basis of the verify-diff. A "leaf" is any non-dict
# value (lists are leaves: order matters and partial list edits are only
# expressible via append_unique, which is verified as a whole-list change).
# ---------------------------------------------------------------------------
def flatten(tree, prefix=()):
    out = {}
    if isinstance(tree, dict):
        if not tree:
            out[prefix + ("<empty-dict>",)] = "{}"
        for k, v in tree.items():
            out.update(flatten(v, prefix + (str(k),)))
    else:
        # json.dumps gives a canonical, comparable form for any leaf incl. lists
        out[prefix] = json.dumps(tree, sort_keys=True, ensure_ascii=False)
    return out


def path_covered(leaf_path, op_paths):
    """A leaf is covered when an op path equals it or is a prefix of it
    (setting env.X covers env.X and everything below it), or when the leaf is
    an ancestor's empty-dict marker created on the way to an op path."""
    for op_path in op_paths:
        op_t = tuple(op_path)
        if leaf_path[: len(op_t)] == op_t:
            return True
        # parent containers materialized for a deeper set: ("env","<empty-dict>")
        # is covered by op path ("env","KEY")
        if leaf_path and leaf_path[-1] == "<empty-dict>" and op_t[: len(leaf_path) - 1] == leaf_path[:-1]:
            return True
    return False


def verify_diff(original_tree, new_tree, ops):
    """THE guarantee: nothing outside the declared op paths changed.
    Raises VerifyFailed with the exact offending paths otherwise."""
    op_paths = [op["path"] for op in ops if "path" in op]
    before = flatten(original_tree)
    after = flatten(new_tree)

    lost = [p for p in before if p not in after and not path_covered(p, op_paths)]
    mutated = [
        p for p in before
        if p in after and before[p] != after[p] and not path_covered(p, op_paths)
    ]
    invented = [p for p in after if p not in before and not path_covered(p, op_paths)]

    if lost or mutated or invented:
        raise VerifyFailed(
            "verify-diff REJECTED the transaction: "
            + (f"leaves LOST outside op paths: {[list(p) for p in lost]}; " if lost else "")
            + (f"leaves CHANGED outside op paths: {[list(p) for p in mutated]}; " if mutated else "")
            + (f"leaves ADDED outside op paths: {[list(p) for p in invented]}" if invented else "")
        )

    # Each op must have done exactly what it declared. `op_index` is needed because a
    # postcondition may legitimately be undone by a LATER op in the same transaction
    # (see remove_by_substring below), so an op can only be judged against the ops after it.
    inserted = 0
    for op_index, op in enumerate(ops):
        kind = op["op"]
        if kind in ("set", "set_if_absent"):
            path = op["path"]
            expected = op["value"]
            if kind == "set_if_absent":
                original = original_tree
                for seg in path[:-1]:
                    original = original.get(seg) if isinstance(original, dict) else None
                found = conditional_leaf(original, path[-1], op)
                if found is None:
                    inserted += 1
                else:
                    expected = original[found]
                    if found != path[-1]:
                        # Reusing a stored spelling must not create another spelling of the alias.
                        if path[-1] in new_tree.get("aliases", {}):
                            raise VerifyFailed(f"set_if_absent duplicated an equivalent alias at {path}")
                        path = [*path[:-1], found]
            node = new_tree
            for seg in path:
                if not isinstance(node, dict) or seg not in node:
                    raise VerifyFailed(f"{kind} op path {path} missing after apply")
                node = node[seg]
            if json.dumps(node, sort_keys=True) != json.dumps(expected, sort_keys=True):
                raise VerifyFailed(f"{kind} op path {path} holds a different value after apply")
        elif kind == "delete":
            node = new_tree
            present = True
            for seg in op["path"]:
                if not isinstance(node, dict) or seg not in node:
                    present = False
                    break
                node = node[seg]
            if present:
                raise VerifyFailed(f"delete op path {op['path']} still present after apply")
        elif kind == "remove_by_substring":
            node = new_tree
            for seg in op["path"]:
                if not isinstance(node, dict) or seg not in node:
                    node = None
                    break
                node = node[seg]
            if isinstance(node, list):
                needle = op["substring"]
                nested = op.get("nested_key")
                # Assert exactly what the op promised. With nested_key the promise
                # is scoped to the nested arrays -- an element that mentions the
                # needle OUTSIDE them (e.g. in a matcher string) is deliberately
                # kept, so asserting on the whole array would reject a correct run.
                if nested:
                    survivors = [
                        x for el in node if isinstance(el, dict) and isinstance(el.get(nested), list)
                        for x in el[nested]
                    ]
                else:
                    survivors = node
                # A LATER op in the SAME transaction may deliberately re-add the needle, and that
                # is precisely what a re-registration is: strip every generation of our command,
                # then append the current one. Ops apply IN ORDER, so the removal really happened
                # -- but this check runs against the FINAL tree, where the append has legitimately
                # put the needle back. Asserting there rejected the correct result and made hook
                # re-registration structurally impossible (`setup` aborted, fail-fast, every run).
                # An op's postcondition is about ITS OWN effect; exempt exactly the values later
                # ops on the same path re-introduced, and nothing else.
                readded = []
                for later in ops[op_index + 1:]:
                    if later.get("path") != op["path"] or "value" not in later:
                        continue
                    val = later["value"]
                    if nested and isinstance(val, dict) and isinstance(val.get(nested), list):
                        readded.extend(val[nested])
                    else:
                        readded.append(val)
                readded_keys = {json.dumps(x, ensure_ascii=False, sort_keys=True) for x in readded}
                offenders = [
                    el for el in survivors
                    if needle in json.dumps(el, ensure_ascii=False)
                    and json.dumps(el, ensure_ascii=False, sort_keys=True) not in readded_keys
                ]
                if offenders:
                    raise VerifyFailed(
                        f"remove_by_substring at {op['path']}: "
                        f"{needle!r} still present after apply"
                    )
    return inserted


def pricing_alias_key(key):
    # Mirror normalizeModelId: lower, remove the two ASCII date suffixes in order, then JS trim.
    key = re.sub(r"-[0-9]{4}-[0-9]{2}-[0-9]{2}\Z", "", key.lower())
    key = re.sub(r"-[0-9]{8}\Z", "", key)
    return key.strip("\t\n\v\f\r                  　﻿")


def conditional_leaf(parent, leaf, op):
    if not isinstance(parent, dict):
        return None
    if leaf in parent:
        return leaf
    if op.get("key_normalization") == "pricing_alias":
        key = pricing_alias_key(leaf)
        return next((candidate for candidate in parent if pricing_alias_key(candidate) == key), None)
    return None


def validate_conditional_ops(ops):
    if not any(op.get("op") == "set_if_absent" or "key_normalization" in op for op in ops):
        return
    paths = []
    alias_counts = {}
    normalized = set()
    for index, op in enumerate(ops):
        path = op.get("path")
        conditional = op.get("op") == "set_if_absent"
        if conditional and not isinstance(op.get("value"), str):
            raise BadSpec("set_if_absent value must be a string")
        if not isinstance(path, list) or not path or not all(isinstance(seg, str) for seg in path):
            raise BadSpec("conditional JSON transactions require nonempty string paths")
        if "key_normalization" in op:
            if not conditional or op["key_normalization"] != "pricing_alias" or len(path) != 2 or path[0] != "aliases":
                raise BadSpec("pricing_alias normalization requires set_if_absent at aliases.<key>")
            normalized.add(pricing_alias_key(path[1]))
        if len(path) >= 2 and path[0] == "aliases":
            key = pricing_alias_key(path[1])
            alias_counts[key] = alias_counts.get(key, 0) + 1
        paths.append((tuple(path), index, conditional))

    if any(alias_counts[key] > 1 for key in normalized):
        raise BadSpec("set_if_absent overlaps another op at an equivalent pricing alias")
    # Equal paths and descendants sort together. Reject overlaps involving a conditional so its
    # postcondition always refers to the locked pre-image, never to the effect of another op.
    ancestors = []
    for path, _, conditional in sorted(paths):
        while ancestors and path[:len(ancestors[-1][0])] != ancestors[-1][0]:
            ancestors.pop()
        if ancestors and (conditional or ancestors[-1][1]):
            raise BadSpec(f"set_if_absent overlaps another op at {list(path)}")
        ancestors.append((path, conditional))

# ---------------------------------------------------------------------------
# Op application (deep copy in, mutated copy out — original never touched)
# ---------------------------------------------------------------------------
def apply_ops(tree, ops):
    validate_conditional_ops(ops)
    new_tree = copy.deepcopy(tree)
    changed = False
    for op in ops:
        kind = op.get("op")
        if kind in ("set", "set_if_absent"):
            node = new_tree
            for seg in op["path"][:-1]:
                nxt = node.get(seg)
                if nxt is None and (kind == "set" or seg not in node):
                    nxt = {}
                    node[seg] = nxt
                if not isinstance(nxt, dict):
                    raise Refused(
                        f"cannot set {op['path']}: '{seg}' exists but is not an object — refusing to overwrite it"
                    )
                node = nxt
            leaf = op["path"][-1]
            if kind == "set_if_absent" and conditional_leaf(node, leaf, op) is not None:
                continue
            if json.dumps(node.get(leaf), sort_keys=True) != json.dumps(op["value"], sort_keys=True):
                node[leaf] = op["value"]
                changed = True
        elif kind == "delete":
            node = new_tree
            ok = True
            for seg in op["path"][:-1]:
                node = node.get(seg) if isinstance(node, dict) else None
                if node is None:
                    ok = False
                    break
            if ok and isinstance(node, dict) and op["path"][-1] in node:
                del node[op["path"][-1]]
                changed = True
        elif kind == "append_unique":
            node = new_tree
            for seg in op["path"][:-1]:
                nxt = node.get(seg)
                if nxt is None:
                    nxt = {}
                    node[seg] = nxt
                if not isinstance(nxt, dict):
                    raise Refused(f"cannot append at {op['path']}: '{seg}' is not an object")
                node = nxt
            leaf = op["path"][-1]
            arr = node.get(leaf)
            if arr is None:
                arr = []
                node[leaf] = arr
            if not isinstance(arr, list):
                raise Refused(f"append_unique at {op['path']}: target is not an array")
            needle = op["unique_by_substring"]
            if not any(needle in json.dumps(el, ensure_ascii=False) for el in arr):
                arr.append(op["value"])
                changed = True
        elif kind == "remove_by_substring":
            # The symmetric counterpart of append_unique, and it exists for the same
            # reason (S3-F5): a caller that removes entries by computing the surviving
            # array and sending `set` computes it from a read taken BEFORE the lock, so
            # a foreign entry another tool appends in between is clobbered. Evaluated
            # here, the filter runs on the fresh tree inside the lock instead.
            needle = op.get("substring")
            if not isinstance(needle, str) or not needle:
                raise BadSpec("remove_by_substring requires a non-empty 'substring'")
            nested = op.get("nested_key")
            if nested is not None and not isinstance(nested, str):
                raise BadSpec("remove_by_substring 'nested_key' must be a string")
            prune = op.get("prune_empty")
            if prune is not None and not isinstance(prune, bool):
                raise BadSpec("remove_by_substring 'prune_empty' must be a boolean")

            container = new_tree
            for seg in op["path"][:-1]:
                container = container.get(seg) if isinstance(container, dict) else None
                if container is None:
                    break
            if not isinstance(container, dict):
                continue  # the path does not exist -- a no-op, not an error
            leaf = op["path"][-1]
            arr = container.get(leaf)
            if arr is None:
                continue  # nothing there to remove -- a no-op, not an error
            if not isinstance(arr, list):
                raise Refused(f"remove_by_substring at {op['path']}: target is not an array")

            def hit(element):
                return needle in json.dumps(element, ensure_ascii=False)

            kept = []
            for el in arr:
                if nested and isinstance(el, dict) and isinstance(el.get(nested), list):
                    inner = [x for x in el[nested] if not hit(x)]
                    if not inner:
                        continue  # the element held only ours -- drop the husk
                    kept.append({**el, nested: inner} if len(inner) != len(el[nested]) else el)
                elif hit(el):
                    continue
                else:
                    kept.append(el)
            # prune_empty: when nothing survives, take the key out instead of leaving an empty
            # array behind. It belongs HERE and not in a separate `delete` op for the same reason
            # the filter does: a caller can only decide "this array is now empty" from its pre-lock
            # read, and a `delete` issued on that basis removes an entry a concurrent writer added
            # in between. Evaluated on the fresh array, the deletion happens only when it is true.
            if not kept and op.get("prune_empty") is True:
                if leaf in container:
                    del container[leaf]
                    changed = True
            elif json.dumps(kept, ensure_ascii=False) != json.dumps(arr, ensure_ascii=False):
                container[leaf] = kept
                changed = True
        else:
            raise BadSpec(f"unknown op kind: {kind!r}")
    return new_tree, changed


# ---------------------------------------------------------------------------
# Atomic IO helpers
# ---------------------------------------------------------------------------
def fsync_write(path, data):
    # WHY a loop: os.write may write FEWER bytes than asked — a full disk or RLIMIT_FSIZE returns a
    # short count with NO error. Ignoring the count silently produced a TRUNCATED backup (and a
    # truncated staged file) that nothing re-read. Looping makes the next write raise instead.
    pending = memoryview(data.encode("utf-8"))
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        while pending:
            pending = pending[os.write(fd, pending):]
        os.fsync(fd)
    finally:
        os.close(fd)



def atomic_backup(base, raw):
    # Microseconds + pid: two transactions in the same second (or the same millisecond, from two
    # processes) must never share a name, or the second silently overwrites the first one's restore point.
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S%f")
    backup = f"{base}.agentlens-bak-{stamp}-{os.getpid()}"
    tmp = f"{backup}.tmp"
    try:
        fsync_write(tmp, raw)
        os.replace(tmp, backup)
    except BaseException:
        # a failed backup (disk full) must not leave its half-written temp behind
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
        raise
    return backup


# Backups kept on disk per target. Every real repair writes one, and agentlenspro repairs on launch, so
# without a cap they grow without bound beside ~/.claude/settings.json. Two is the owner's ruling
# (2026-10-02): the pristine pre-image of the latest edit (the restore copy) plus the one before it.
BACKUPS_KEPT = 2


def match_mode(tmp, target):
    """Staging files are born 0600; give the replacement the mode the user's file already had, or a
    0644 settings.json silently turns 0600 (and a shared 0640 one locks its group out)."""
    try:
        os.chmod(tmp, os.stat(target).st_mode & 0o7777)
    except FileNotFoundError:
        pass  # creating a new file: keep the private 0600 default


def identity(path):
    """(inode, mtime_ns, size) — changes whenever another process atomically replaces the file."""
    st = os.stat(path)
    return (st.st_ino, st.st_mtime_ns, st.st_size)



def is_backup_name(base, name):
    """EXACTLY `<base>.agentlens-bak-YYYYmmdd_HHMMSSffffff-<pid>`: never a `.tmp` staging leftover, and
    never a user file that merely looks similar (`...agentlens-bak-keep`)."""
    prefix = base + ".agentlens-bak-"
    if not name.startswith(prefix):
        return False
    stamp, sep, pid = name[len(prefix):].partition("-")
    return (
        len(stamp) == 21 and stamp[:8].isdigit() and stamp[8] == "_" and stamp[9:].isdigit()
        and sep == "-" and pid.isdigit()
    )


def prune_backups(base):
    """Keep only the BACKUPS_KEPT newest backups of `base`. Called ONLY after a transaction has committed
    AND passed its post-commit audit, and only while the caller still holds the lock: before that, the
    newest backup is the restore point, and an aborted transaction must leave every earlier one alone.
    The stamp is fixed-width, so a lexical sort is chronological."""
    directory = os.path.dirname(base) or "."
    name = os.path.basename(base)
    mine = sorted(n for n in os.listdir(directory) if is_backup_name(name, n))
    for old in mine[:-BACKUPS_KEPT]:
        try:
            os.unlink(os.path.join(directory, old))
        except FileNotFoundError:
            pass  # a concurrent prune got there first


class FileLock:
    """O_EXCL sidecar lock. Serializes ALL safe_config_edit writers to one file
    across processes — the torn-write race (two servers writing settings.json
    simultaneously) is what corrupted the JSON that the old writer then 'fixed'
    by wiping. Stale locks (>30s, e.g. a killed process) are broken with a note."""

    def __init__(self, target, timeout=20.0):
        self.lock_path = target + ".agentlens-lock"
        self.timeout = timeout
        self.acquired = False

    def __enter__(self):
        deadline = time.monotonic() + self.timeout
        while True:
            try:
                fd = os.open(self.lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
                os.write(fd, f"{os.getpid()} {time.time()}\n".encode())
                os.close(fd)
                self.acquired = True
                return self
            except OSError as e:
                if e.errno != errno.EEXIST:
                    raise
                try:
                    age = time.time() - os.stat(self.lock_path).st_mtime
                    if age > 30.0:
                        os.unlink(self.lock_path)  # stale: owner died mid-transaction
                        continue
                except FileNotFoundError:
                    continue
                if time.monotonic() > deadline:
                    raise LockTimeout(f"could not acquire {self.lock_path} within {self.timeout}s")
                time.sleep(0.15)

    def __exit__(self, *_exc):
        if self.acquired:
            try:
                os.unlink(self.lock_path)
            except FileNotFoundError:
                pass


# ---------------------------------------------------------------------------
# JSON transaction
# ---------------------------------------------------------------------------
def read_json_or_refuse(target, create_if_missing):
    try:
        # newline="" = no CRLF→LF translation, so `raw` (which becomes the backup) is the file's exact text
        with open(target, "r", encoding="utf-8", newline="") as f:
            raw = f.read()
    except FileNotFoundError:
        if create_if_missing:
            return None, {}
        raise Refused(f"{target} does not exist (pass --create-if-missing to allow creation)")
    try:
        tree = json.loads(raw)
    except json.JSONDecodeError as e:
        # THE rule this whole file exists for: an existing-but-unparseable config
        # is NEVER rebuilt. (Also catches JSONC — VS Code settings with comments.)
        raise Refused(
            f"{target} exists but is not valid strict JSON ({e}). REFUSING to touch it. "
            "Fix the file (or its JSONC comments) manually, then retry."
        )
    if not isinstance(tree, dict):
        raise Refused(f"{target}: top-level JSON is not an object — refusing.")
    return raw, tree



def has_container_op(tree, ops):
    """True when an op writes or removes a WHOLE object/array. Such a value was computed by the caller from
    a read taken before the lock, so re-applying it after another process changed the file would erase
    that process's change — a concurrent change must cancel, never redo (per-scalar and predicate ops are
    re-evaluated against the fresh tree on a redo and are safe)."""
    for op in ops:
        kind = op.get("op")
        if kind == "set" and isinstance(op.get("value"), (dict, list)):
            return True
        if kind == "delete":
            node = tree
            for seg in op["path"]:
                node = node.get(seg) if isinstance(node, dict) else None
            if isinstance(node, (dict, list)):
                return True
    return False


def transact_json(target, ops, create_if_missing, do_backup, logical=None):
    """`target` is the RESOLVED file (staging, swap, mode, identity all happen on it, so a symlinked
    settings.json keeps its link and the temp sibling shares the real file's volume). Backups sit beside
    the LOGICAL path the caller named — never inside a dotfiles repo, where a `git add -A` would commit
    secrets from settings env."""
    logical = logical or target
    raw, tree = read_json_or_refuse(target, create_if_missing)
    # Identity of the file the snapshot came from, checked again immediately before the swap. Taken right
    # after the read; a write landing between the two is still caught by the gate-4 content compare.
    snap = identity(target) if raw is not None else None
    redo_safe = not has_container_op(tree, ops)
    new_tree, changed = apply_ops(tree, ops)
    if not changed:
        return {"changed": False, "backupPath": None, "inserted": 0}

    verify_diff(tree, new_tree, ops)  # gate 1: intent verification (in memory)

    serialized = json.dumps(new_tree, indent=2, ensure_ascii=False) + "\n"
    reparsed = json.loads(serialized)  # gate 2: lint + round-trip
    if json.dumps(reparsed, sort_keys=True) != json.dumps(new_tree, sort_keys=True):
        raise VerifyFailed("serialize→parse round-trip mismatch")

    backup = atomic_backup(logical, raw) if (do_backup and raw is not None) else None

    tmp = f"{target}.{os.getpid()}.safeedit.tmp"
    try:
        fsync_write(tmp, serialized)
        with open(tmp, "r", encoding="utf-8") as f:  # gate 3: what actually hit disk
            staged = json.loads(f.read())
        verify_diff(tree, staged, ops)

        # gate 4: the target must not have changed under us since the snapshot. newline="" keeps the
        # compare (and the backup, which is written from `raw`) byte-exact: text mode would translate
        # CRLF to LF and the backup of a CRLF file would no longer be a copy of it.
        try:
            with open(target, "r", encoding="utf-8", newline="") as f:
                current = f.read()
            if raw is not None and current != raw:
                raise ConcurrentModification(f"{target} was modified during the transaction", redo_safe)
            if raw is None:
                raise ConcurrentModification(f"{target} appeared during the transaction", redo_safe)
        except FileNotFoundError:
            if raw is not None:
                raise ConcurrentModification(f"{target} vanished during the transaction", redo_safe)

        # gate 4b: re-check the file's identity as the very last step before the swap. The content
        # compare above spends a read+decode of the whole file between looking and swapping; a stat is
        # several times shorter, so a foreign atomic rename (Claude Code takes no lock of ours) has less
        # room to land in the gap — and it is detected even when it rewrote identical bytes.
        if snap is not None:
            try:
                now = identity(target)
            except FileNotFoundError:
                raise ConcurrentModification(f"{target} vanished during the transaction", redo_safe)
            if now != snap:
                raise ConcurrentModification(f"{target} was replaced during the transaction", redo_safe)

        match_mode(tmp, target)
        os.replace(tmp, target)  # COMMIT (atomic)
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass

    with open(target, "r", encoding="utf-8", newline="") as f:  # gate 5: post-commit audit
        committed_raw = f.read()
    # WHY this check exists: the rollback below puts the PRE-image back. If another process (Claude Code
    # takes none of our locks) replaced the file between our swap and this audit, the file no longer
    # holds what we wrote, the audit would fail, and rolling back would overwrite THEIR newer write with
    # our stale pre-image. Their write is not ours to undo: redo the whole cycle from a fresh snapshot.
    if committed_raw != serialized:
        raise ConcurrentModification(f"{target} was replaced by another process right after the commit", redo_safe)
    committed = json.loads(committed_raw)
    try:
        inserted = verify_diff(tree, committed, ops)
    except VerifyFailed:
        if backup:
            # Restore from the in-memory snapshot via a temp beside the RESOLVED file: the backup may sit
            # on another volume (symlinked settings.json), where os.replace(backup, target) fails EXDEV.
            # The backup file itself stays as a restore point.
            rollback = f"{target}.{os.getpid()}.rollback.tmp"
            try:
                fsync_write(rollback, raw)
                match_mode(rollback, target)
                os.replace(rollback, target)  # roll back — leave the user whole
            finally:
                try:
                    os.unlink(rollback)
                except FileNotFoundError:
                    pass
        raise

    if backup:
        prune_backups(logical)  # only now: the transaction is committed AND audited, and we hold the lock
    return {"changed": True, "backupPath": backup, "inserted": inserted}


# ---------------------------------------------------------------------------
# TOML transaction (line-preserving edits, tomllib-verified)
# ---------------------------------------------------------------------------
def transact_toml(target, ops, create_if_missing, do_backup):
    try:
        import tomllib  # py3.11+
    except ImportError:
        raise Unsupported("TOML mode needs python ≥ 3.11 (tomllib) — refusing to edit without structural verification")

    for op in ops:
        if op.get("op") != "ensure_line_in_section":
            raise BadSpec("TOML mode supports only ensure_line_in_section ops")

    try:
        # newline="" (TRDD-AHM7OUG1): no CRLF→LF translation, so `raw` — which becomes the backup —
        # is the file's exact text, as on the JSON path. The gate-4 compare below must match.
        with open(target, "r", encoding="utf-8", newline="") as f:
            raw = f.read()
    except FileNotFoundError:
        if not create_if_missing:
            raise Refused(f"{target} does not exist (pass --create-if-missing to allow creation)")
        raw = None

    try:
        original_tree = tomllib.loads(raw) if raw is not None else {}
    except tomllib.TOMLDecodeError as e:
        raise Refused(f"{target} exists but is not valid TOML ({e}). REFUSING to touch it.")

    lines = raw.split("\n") if raw is not None else []
    file_cr = "\r" if raw is not None and "\r\n" in raw else ""

    def own_eol(lo, hi):
        # WHY per line, not per file: a file may mix LF and CRLF lines. A file-wide flag stamped CR on
        # every written line and made an op line compare unequal to its own LF copy (rewritten, or
        # appended twice). Endings come from the neighbouring line instead; the last element of the
        # split has no "\n" after it, so it carries no ending evidence. No evidence: the file-wide flag.
        for i in range(min(hi, len(lines) - 1) - 1, lo - 1, -1):
            if lines[i].strip():
                return "\r" if lines[i].endswith("\r") else ""
        return file_cr

    changed = False
    for op in ops:
        section, prefix, bare = op["section"], op["key_prefix"], op["line"]
        # TRDD-CODXTOML1: the key may already exist as an explicit sub-table header
        # ([otel.exporter.otlp-http]) rather than an inline line in the section body. The line
        # scan below cannot see that form — a header line TERMINATES the body range — and
        # inserting the inline twin makes tomllib refuse the whole edit ("Cannot declare
        # ('otel', 'exporter', 'otlp-http') twice"; observed live 2026-08-13, leaving Codex
        # auto-config permanently unconfigured on such configs). An existing key in ANY parsed
        # form is the user's explicit choice: skip it, never fight or rewrite it. Consulted only
        # when the inline line scan finds nothing, so inline lines keep replace semantics.
        sec_tree = original_tree.get(section)
        key_in_tree = isinstance(sec_tree, dict) and any(k.startswith(prefix) for k in sec_tree)
        header = f"[{section}]"
        idx = next((i for i, l in enumerate(lines) if l.strip() == header), -1)
        if idx == -1:
            if key_in_tree:
                continue  # section exists only via sub-table headers and already carries the key
            eol = own_eol(0, len(lines))
            if lines and lines[-1].strip():
                lines.append(eol)
            elif lines and lines[-1] == "":
                lines[-1] = eol  # the blank separator after a trailing newline takes the same ending
            lines.extend([header + eol, bare + eol])
            changed = True
            continue
        end = next(
            (i for i in range(idx + 1, len(lines))
             if lines[i].strip().startswith("[") and not lines[i].strip().startswith("#")),
            len(lines),
        )
        existing = next(
            (i for i in range(idx + 1, end) if lines[i].strip().startswith(prefix)), -1
        )
        if existing != -1:
            have = lines[existing]
            if have.rstrip("\r") != bare:  # compare without the line's own ending
                lines[existing] = bare + ("\r" if have.endswith("\r") else "")
                changed = True
        else:
            if key_in_tree:
                continue  # present as a sub-table form the line scan cannot express — skip
            lines.insert(idx + 1, bare + own_eol(idx, end))
            changed = True

    if not changed:
        return {"changed": False, "backupPath": None}

    serialized = "\n".join(lines)
    if raw is not None and not serialized.endswith("\n") and raw.endswith("\n"):
        serialized += "\n"

    try:
        new_tree = tomllib.loads(serialized)  # lint gate
    except tomllib.TOMLDecodeError as e:
        raise VerifyFailed(f"edited TOML no longer parses: {e}")

    # verify-diff on the PARSED trees: only keys under the declared
    # (section, key_prefix) pairs may differ; everything else must survive.
    allowed = [(op["section"], op["key_prefix"]) for op in ops]

    def toml_leaves(tree, prefix=()):
        out = {}
        if isinstance(tree, dict):
            for k, v in tree.items():
                out.update(toml_leaves(v, prefix + (k,)))
        else:
            out[prefix] = json.dumps(tree, sort_keys=True, default=str)
        return out

    before, after = toml_leaves(original_tree), toml_leaves(new_tree)

    def toml_covered(path):
        return any(len(path) >= 2 and path[0] == s and path[1].startswith(p) for s, p in allowed)

    bad = (
        [p for p in before if p not in after and not toml_covered(p)]
        + [p for p in before if p in after and before[p] != after[p] and not toml_covered(p)]
        + [p for p in after if p not in before and not toml_covered(p)]
    )
    if bad:
        raise VerifyFailed(f"TOML verify-diff rejected: unexpected changes at {[list(p) for p in bad]}")

    backup = atomic_backup(target, raw) if (do_backup and raw is not None) else None
    tmp = f"{target}.{os.getpid()}.safeedit.tmp"
    try:
        fsync_write(tmp, serialized)
        try:
            with open(target, "r", encoding="utf-8", newline="") as f:
                if raw is not None and f.read() != raw:
                    raise ConcurrentModification(f"{target} was modified during the transaction")
        except FileNotFoundError:
            if raw is not None:
                raise ConcurrentModification(f"{target} vanished during the transaction")
        os.makedirs(os.path.dirname(target) or ".", exist_ok=True)
        # TRDD-AHM7OUG1: staging files are born 0600; without this a 0644 config.toml turns 0600.
        match_mode(tmp, target)
        os.replace(tmp, target)
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass
    if backup:
        prune_backups(target)  # TRDD-AHM7OUG1: committed, still under the lock — keep BACKUPS_KEPT, as the JSON path does
    return {"changed": True, "backupPath": backup}



def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", required=True)
    ap.add_argument("--format", choices=["json", "toml"], default="json")
    ap.add_argument("--retries", type=int, default=3)
    ap.add_argument("--no-backup", action="store_true")
    ap.add_argument("--create-if-missing", action="store_true")
    args = ap.parse_args()

    try:
        spec = json.load(sys.stdin)
        ops = spec["ops"]
        if not isinstance(ops, list) or not ops:
            raise KeyError("ops")
    except (json.JSONDecodeError, KeyError) as e:
        print(json.dumps({"error": f"bad spec on stdin: {e}"}), file=sys.stderr)
        sys.exit(BadSpec.exit_code)

    # WHY two paths: settings.json is often a SYMLINK (dotfiles managers). os.replace over the link would
    # swap it for a regular file and leave the user's managed target stale, so the write path (staging
    # temp, swap, mode, identity check, lock) works on the RESOLVED file. Backups stay beside the LOGICAL
    # path the caller named, out of the user's dotfiles repo.
    logical = os.path.abspath(os.path.expanduser(args.file))
    target = os.path.realpath(logical)

    # Any failure we did not anticipate (EFBIG/ENOSPC, read-only directory, invalid UTF-8) must still end
    # as ONE JSON error line and a non-zero exit — never a bare traceback the caller has to parse. The
    # original file is untouched in all of them: every write goes through a staged temp.
    try:
        if args.create_if_missing:
            os.makedirs(os.path.dirname(target) or ".", exist_ok=True)

        attempts = 0
        last_error = None
        while attempts < max(1, args.retries):
            attempts += 1
            try:
                with FileLock(target):
                    if args.format == "json":
                        result = transact_json(target, ops, args.create_if_missing, not args.no_backup, logical)
                    else:
                        result = transact_toml(target, ops, args.create_if_missing, not args.no_backup)
                result["attempts"] = attempts
                print(json.dumps(result))
                return
            except ConcurrentModification as e:
                if not e.redo_safe:
                    # A whole object/array value was computed from a read taken before the lock; redoing
                    # it would re-apply that stale value over the other writer's change.
                    print(json.dumps({"error": f"cancelled, not redone: {e}; the ops carry a whole object/array value computed from an earlier read, which a redo would re-apply over the other writer's change", "attempts": attempts}), file=sys.stderr)
                    sys.exit(ConcurrentModification.exit_code)
                last_error = e  # someone else won the race — re-snapshot and retry
                time.sleep(0.2 * attempts)
            except (Refused, VerifyFailed, LockTimeout, BadSpec, Unsupported) as e:
                print(json.dumps({"error": str(e), "attempts": attempts}), file=sys.stderr)
                sys.exit(e.exit_code)

        print(json.dumps({"error": f"cancelled after {attempts} attempts: {last_error}", "attempts": attempts}), file=sys.stderr)
        sys.exit(ConcurrentModification.exit_code)
    except Exception as e:  # SystemExit is a BaseException and passes through untouched
        print(json.dumps({"error": f"{type(e).__name__}: {e}"}), file=sys.stderr)
        sys.exit(1)


# ---------------------------------------------------------------------------
# ---------------------------------------------------------------------------
if __name__ == "__main__":
    main()

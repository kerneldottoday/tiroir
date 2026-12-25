"""Who did what: one JSON line per change in <data>/journal.jsonl.

A line holds ids, never the text of a note, so what you delete for good does not survive here:
    {"at": ms, "who": "admin" | label of a guest, a token or an agent, "do": verb, "kind": "notes"|..., "id": "..."}
The journal is a convenience: if it cannot be written, the change itself is still saved.
"""
from __future__ import annotations

import json
import os
import sys
import threading
from pathlib import Path

from .model import now_ms

KEEP = 2000                 # lines kept when the file is trimmed
TRIM_AT = 400_000           # bytes
SAME_WITHIN = 10 * 60_000   # typing in a note is one line, not one per save (ms)


class Journal:
    def __init__(self, data_dir: Path) -> None:
        self.path = data_dir / "journal.jsonl"
        self.lock = threading.Lock()
        self._last: dict = {}

    def add(self, who: str, verb: str, kind: str, oid: str) -> None:
        entry = {"at": now_ms(), "who": who, "do": verb, "kind": kind, "id": oid}
        with self.lock:
            same = all(self._last.get(k) == entry[k] for k in ("who", "do", "kind", "id"))
            if verb == "edit" and same and entry["at"] - self._last["at"] < SAME_WITHIN:
                return
            self._last = entry
            try:
                self._append(entry)
            except OSError as exc:
                print(f"tiroir: journal not written ({exc})", file=sys.stderr, flush=True)

    def _append(self, entry: dict) -> None:
        fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
        with os.fdopen(fd, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, ensure_ascii=False) + "\n")
        if self.path.stat().st_size > TRIM_AT:
            lines = self.path.read_text(encoding="utf-8").splitlines()[-KEEP:]
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text("\n".join(lines) + "\n", encoding="utf-8")
            os.chmod(tmp, 0o600)
            os.replace(tmp, self.path)

    def read(self, limit: int = 200) -> list[dict]:
        """The last `limit` entries, newest first; damaged lines are skipped."""
        try:
            lines = self.path.read_text(encoding="utf-8").splitlines()
        except OSError:
            return []
        out = []
        for ln in reversed(lines):
            try:
                entry = json.loads(ln)
            except ValueError:
                continue
            if isinstance(entry, dict):
                out.append(entry)
            if len(out) >= limit:
                break
        return out


def verb_for(method: str, existed: bool, data: dict, purge: bool = False) -> str:
    """What a PUT / PATCH / DELETE means for a reader; "" for a change not worth a line (moving a note on the wall)."""
    if method == "DELETE":
        return "purge" if purge else "trash"
    if not existed:
        return "create"
    if data.get("restore") is True:
        return "restore"
    if "answer" in data:
        return "answer"
    if "link" in data or "unlink" in data:
        return "link"
    if data.get("status") == "done":
        return "done"
    if "folder" in data or "project" in data or "cabinet" in data:
        return "move"
    return "edit" if set(data) - {"x", "y", "z", "n", "order", "updatedAt", "textAt"} else ""

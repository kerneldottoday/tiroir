"""Work handed to agents: you offer a note, an agent takes it, asks if needed, then reports.

Fields on a note (only the server writes the last three):
    offer    True = agents may take this note
    by       who took it (label of the token, of the guest, or « admin »)
    takenAt  when it was taken (ms)
    replies  [{"at": ms, "who": label, "text": str}], the conversation, oldest first

Pure functions: they return (new note, None) or (None, (HTTP code, error)) and never touch the disk.
"""
from __future__ import annotations

from .model import STATUSES, now_ms

MAX_REPLIES = 100
MAX_REPLY = 2000
SILENT_AFTER = 24 * 3600 * 1000  # an agent that says nothing for a day no longer holds its note (ms)

Result = tuple[dict | None, tuple[int, dict] | None]


def _refuse(code: int, why: str) -> Result:
    return None, (code, {"error": why})


def _said(note: dict, who: str, text: str) -> list[dict]:
    return [*note.get("replies", []), {"at": now_ms(), "who": who, "text": text}]


def _checked(note: dict, text: object) -> tuple[str, tuple[int, dict] | None]:
    """The text to add, cut to MAX_REPLY, or why it cannot be added."""
    clean = str(text or "").strip()[:MAX_REPLY]
    if not clean:
        return "", (400, {"error": "empty text"})
    if len(note.get("replies", [])) >= MAX_REPLIES:
        return "", (409, {"error": "too many replies on this note"})
    return clean, None


def silent(note: dict, now: int | None = None) -> bool:
    """Taken, but its agent has said nothing for a day: another one may take it. Waiting for your answer is not silence."""
    if note.get("status") != "doing" or not note.get("by") or (note.get("ask") and not str(note.get("answer", "")).strip()):
        return False
    last = max([note.get("takenAt", 0), *(r.get("at", 0) for r in note.get("replies", []))])
    return (now_ms() if now is None else now) - last > SILENT_AFTER


def take(note: dict, who: str) -> Result:
    """`who` starts working on an offered note. Taking it again is harmless; two agents never get the same one,
    unless the first went silent."""
    holder = note.get("by", "")
    if note.get("status") == "doing" and holder == who:
        return note, None
    if not note.get("offer"):
        return _refuse(409, "not offered to agents")
    if note.get("status") == "doing" and not silent(note):
        return _refuse(409, f"already taken by {holder}" if holder else "already in progress")
    if note.get("status") == "done":
        return _refuse(409, "already done")
    return {**note, "by": who, "takenAt": now_ms(), "status": "doing", "updatedAt": now_ms()}, None


def reply(note: dict, who: str, text: object) -> Result:
    """Add a message to the conversation; nothing else changes."""
    clean, err = _checked(note, text)
    if err:
        return None, err
    return {**note, "replies": _said(note, who, clean), "updatedAt": now_ms()}, None


def report(note: dict, who: str, text: object, status: str = "done", ask: bool = False) -> Result:
    """The agent that took the note says what it did. status « todo » hands the note back to the others;
    `ask` = it needs an answer first: the note becomes a question and stays with the agent."""
    if note.get("by") != who or note.get("status") != "doing":
        return _refuse(409, "take this note first")
    if status not in STATUSES:
        return _refuse(400, f"status: one of {', '.join(STATUSES)}")
    clean, err = _checked(note, text)
    if err:
        return None, err
    out = {**note, "replies": _said(note, who, clean), "updatedAt": now_ms()}
    if ask:
        return {**out, "ask": True, "answer": ""}, None
    out = {**out, "status": status}
    return ({k: v for k, v in out.items() if k not in ("by", "takenAt")} if status == "todo" else out), None


def edited_by_guest(before: dict, after: dict) -> dict:
    """Agents obey offered notes: once a guest rewrote the text, it is no longer the note you offered. Offer it again to go on."""
    if not (before.get("offer") or before.get("by")) or all(after.get(k, "") == before.get(k, "") for k in ("title", "body")):
        return after
    kept = {k: v for k, v in after.items() if k not in ("offer", "by", "takenAt")}
    return {**kept, "status": "todo"} if kept.get("status") == "doing" else kept


def answered(before: dict, after: dict, who: str) -> dict:
    """Your answer to the question of an agent at work joins the conversation, and the agent goes on with the note."""
    text = str(after.get("answer", "")).strip()
    if not after.get("by") or not text or text == str(before.get("answer", "")).strip():
        return after
    return {**after, "status": "doing", "replies": _said(after, who, text[:MAX_REPLY])[-MAX_REPLIES:]}

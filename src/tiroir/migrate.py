"""One-time upgrades of boards written by older versions. Like model.py: plain data in, plain data out."""
from __future__ import annotations

from pathlib import Path

from . import agents, model


def migrate_folders(d: dict, names: dict) -> None:
    """Oldest format: each note tag becomes a folder."""
    for nid in sorted(d["notes"], key=lambda k: d["notes"][k].get("n", 0)):
        note = d["notes"][nid]
        d["notes"][nid] = {**note, "folder": model.folder_for_tag(d, note.get("tag", ""), names)}


def migrate_projects(d: dict, names: dict) -> None:
    """Cabinet format: each folder becomes a drawer whose first tab keeps its notes, with the default tabs next to it;
    folders of agents go to the inbox drawer."""
    agents = {k.split("/")[1].upper() for k in d["imported"] if k.count("/") >= 2}
    tabs = names["tabs"]
    for fid, f in sorted(d["folders"].items(), key=lambda kv: kv[1].get("order", 0)):
        if f.get("deletedAt"):
            d["folders"][fid] = {**f, "project": ""}
        elif f.get("name", "").upper() in agents:
            model.ensure_inbox(d, names)
            d["folders"][fid] = {**f, "project": model.INBOX_ID}
        else:
            pid = "p" + fid[1:]
            d["projects"][pid] = {"name": f["name"], "order": f.get("order", 0), "createdAt": f.get("createdAt", model.now_ms())}
            if f.get("archived"):
                d["projects"][pid]["archived"] = True
            d["folders"][fid] = {**{k: v for k, v in f.items() if k != "archived"}, "name": tabs[0], "order": 0, "project": pid}
            for i, name in enumerate(tabs[1:], start=1):
                d["folders"][f"{fid}{i}"[:40]] = {"name": name, "order": i, "createdAt": model.now_ms(), "project": pid}
    model.ensure_inbox(d, names)


# ---------- notes imported before 2.1 ----------
OLD_CUTS = (700, 4000)  # characters kept by 1.0 to 1.3.0, then by 1.3.1 to 2.0
OLD_READ = 6000         # bytes read from an agent file until 2.0


def old_body(raw: str) -> str:
    """The text those versions made of an agent file: every line starting with « # » and every empty line was lost."""
    kept = [ln.rstrip() for ln in raw.encode()[:OLD_READ].decode("utf-8", "replace").splitlines()]
    return "\n".join(ln for ln in kept if not ln.strip().startswith("#") and ln.strip() and set(ln.strip()) != {"-"})


def repair_agent_notes(d: dict, agents_dir: Path | None, names: dict) -> int:
    """Read again the files of agent notes that lost text, when the file is still there and nobody changed the note since.
    Returns how many notes got their text back."""
    if agents_dir is None or not agents_dir.is_dir() or agents_dir.is_symlink():
        return 0
    root, fixed = agents_dir.resolve(), 0
    for nid, note in d["notes"].items():
        parts = str(note.get("src", "")).split("/")
        if len(parts) != 3 or parts[0] != "from-agents" or note.get("deletedAt"):
            continue
        path = root / parts[1] / parts[2]
        raw = agents.read_agent_file(path, root)
        if raw is None:
            continue
        text = agents.split_header(raw)[1]
        # 1.0 and 1.1 did not know the header: it was part of the text
        before = {old[:n] for old in (old_body(raw), old_body(text)) for n in OLD_CUTS}
        body = agents.note_from_text(text, path.stem, note["src"], names)[1]
        if note.get("body", "") in before and note.get("body", "") != body:
            d["notes"][nid] = {**note, "body": body, "textAt": max(model.now_ms(), note.get("textAt", 0) + 1)}
            fixed += 1
    return fixed

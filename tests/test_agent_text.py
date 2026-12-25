"""What is kept of an agent file, and the repair of notes that older versions cut."""
import json

from tiroir import agents, migrate, model
from tiroir.migrate import old_body, repair_agent_notes

NAMES = model.NAMES["en"]
FILE = "# Prices\n\nThree quotes.\n\n\n## Oak\n- 410 €\n\n---\n\n## Walnut\n```\n# not a title\n\nls\n```\n"
SRC = "from-agents/scout/prices.md"


def _drop(tmp_path, text=FILE):
    folder = tmp_path / "agents" / "scout"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "prices.md").write_text(text, encoding="utf-8")
    return tmp_path / "agents"


def _board(body, **kw):
    return {"notes": {"a1": {"title": "Prices", "body": body, "src": SRC, "updatedAt": 5, **kw}}, "folders": {}, "projects": {},
            "cabinets": {}, "imported": {SRC: "a1"}}


def test_headings_empty_lines_and_code_are_kept():
    title, body = agents.note_from_text(FILE, "prices", SRC, NAMES)
    assert title == "Prices"
    assert body == "Three quotes.\n\n## Oak\n- 410 €\n\n## Walnut\n```\n# not a title\n\nls\n```"


def test_a_file_without_heading_is_named_after_the_file():
    assert agents.note_from_text("just text\n", "oak-prices", SRC, NAMES) == ("oak prices", "just text")


def test_a_text_too_long_says_where_the_rest_is():
    body = agents.note_from_text("# T\n" + "word " * 9000, "t", SRC, NAMES)[1]
    assert len(body) <= model.MAX_TEXT and body.endswith(f"cut here, the whole text is in {SRC}")


def test_notes_cut_by_older_versions_get_their_text_back(tmp_path):
    root = _drop(tmp_path, FILE + "x" * 5000)
    full = agents.note_from_text(FILE + "x" * 5000, "prices", SRC, NAMES)[1]
    for size in migrate.OLD_CUTS:
        d = _board(old_body(FILE + "x" * 5000)[:size])
        assert repair_agent_notes(d, root, NAMES) == 1
        assert d["notes"]["a1"]["body"] == full and d["notes"]["a1"]["updatedAt"] == 5
        assert repair_agent_notes(d, root, NAMES) == 0  # once is enough


def test_repair_leaves_your_changes_the_trash_and_lost_files_alone(tmp_path):
    root = _drop(tmp_path)
    old = old_body(FILE)
    for d in (_board(old + "\nmy own line"), _board(old, deletedAt=1), _board(old, src="from-agents/scout/gone.md"),
              _board(old, src="from-agents/../secret.md"), _board(old, src="")):
        before = json.dumps(d)
        assert repair_agent_notes(d, root, NAMES) == 0 and json.dumps(d) == before


def test_the_server_repairs_when_it_starts(make, tmp_path):
    root = _drop(tmp_path)
    s = make(agents_dir=root, notes=_board(old_body(FILE)))
    assert "## Oak" in s.board(s.login())[2]["a1"]["body"]


def test_more_files_than_one_pass_all_arrive(tmp_path):
    folder = tmp_path / "agents" / "bot"
    folder.mkdir(parents=True)
    for i in range(agents.MAX_NEW_PER_PASS + 20):
        (folder / f"{i:04d}.md").write_text(f"# {i}", encoding="utf-8")
    d = {"notes": {}, "folders": {}, "projects": {}, "cabinets": {}, "imported": {}}
    assert agents.import_agent_notes(d, tmp_path / "agents", NAMES) and len(d["notes"]) == agents.MAX_NEW_PER_PASS
    assert agents.import_agent_notes(d, tmp_path / "agents", NAMES) and len(d["notes"]) == agents.MAX_NEW_PER_PASS + 20
    assert not agents.import_agent_notes(d, tmp_path / "agents", NAMES)


def test_a_full_board_is_said_once(make, tmp_path, capfd, monkeypatch):
    monkeypatch.setattr(model, "MAX_AGENT_NOTES", 1)
    root = _drop(tmp_path)
    (root / "scout" / "second.md").write_text("# Second", encoding="utf-8")
    s = make(agents_dir=root)
    admin = s.login()
    for _ in range(3):
        s.app.last_import = 0
        assert len(s.board(admin)[2]) == 1
    assert capfd.readouterr().err.count("too many notes") == 1

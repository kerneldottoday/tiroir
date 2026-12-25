"""Live updates (revision, waiting pages), text conflicts, threads between notes, journal, pace of the tokens."""
import threading
import time

from tiroir import cli
from tiroir.auth import Pace
from tiroir.journal import Journal, verb_for
from tiroir.model import MAX_LINKS
from tiroir.server import Server
from tiroir.tokens import Tokens


def _bearer(s, label="pc", role="edit"):
    tok = Tokens(s.data).add(label, role)[1]
    return {"Authorization": f"Bearer {tok}", "Sec-Fetch-Site": None, "X-Tiroir": None}


def _notes(s, admin, *ids):
    for nid in ids:
        assert s.call("PUT", f"/api/notes/{nid}", admin, {"title": nid, "body": "first"}).code == 200


def test_a_waiting_page_hears_a_change_at_once(server):
    admin = server.login()
    _notes(server, admin, "n1")
    rev = server.call("GET", "/api/notes", admin).json["rev"]
    got = {}

    def wait():
        t0 = time.monotonic()
        got["rev"] = server.call("GET", f"/api/wait?rev={rev}", admin).json["rev"]
        got["after"] = time.monotonic() - t0

    page = threading.Thread(target=wait)
    page.start()
    time.sleep(0.3)
    assert "rev" not in got  # nothing happened yet: it holds
    server.call("PATCH", "/api/notes/n1", admin, {"status": "done"})
    page.join(5)
    assert got["rev"] != rev and got["after"] < 1.5
    assert server.call("GET", "/api/notes", admin).json["rev"] == got["rev"]


def test_a_page_closed_during_an_answer_is_silent(server, capsys):
    srv = Server(("127.0.0.1", 0), None, bind_and_activate=False)
    for exc in (ConnectionAbortedError(), TimeoutError(), ValueError("a real bug")):
        try:
            raise exc
        except (OSError, ValueError):
            srv.handle_error(None, ("127.0.0.1", 1))
    srv.server_close()
    err = capsys.readouterr().err
    assert "a real bug" in err and "ConnectionAborted" not in err and "TimeoutError" not in err


def test_wait_ends_without_news_and_needs_a_session(server):
    admin = server.login()
    _notes(server, admin, "n1")
    rev = server.app.store.rev()
    assert server.app.wait_change(rev, seconds=0.05) == rev
    assert server.call("GET", "/api/wait?rev=old", admin).json["rev"] == rev
    assert server.call("GET", "/api/wait?rev=old").code == 401


def test_too_many_waiting_pages_are_told_so(server):
    admin = server.login()
    while server.app.waiters.enter(admin, True):
        pass
    assert server.call("GET", "/api/wait?rev=x", admin).code == 503


def test_an_agent_file_wakes_the_waiting_page(make, tmp_path):
    (tmp_path / "agents" / "scout").mkdir(parents=True)
    s = make(agents_dir=tmp_path / "agents")
    admin = s.login()
    rev = s.call("GET", "/api/notes", admin).json["rev"]
    (tmp_path / "agents" / "scout" / "a.md").write_text("# Hello", encoding="utf-8")
    s.app.last_import = 0
    assert s.app.wait_change(rev, seconds=3) != rev
    assert [n["title"] for n in s.call("GET", "/api/notes", admin).json["notes"]] == ["Hello"]
    assert Journal(s.data).read()[0]["who"] == "scout"


def test_a_text_changed_elsewhere_is_never_overwritten(server):
    admin = server.login()
    _notes(server, admin, "n1")
    seen = server.board(admin)[2]["n1"].get("textAt", 0)
    first = server.call("PATCH", "/api/notes/n1", admin, {"body": "from the phone", "textAt": seen})
    assert first.code == 200 and first.json["textAt"] > seen
    late = server.call("PATCH", "/api/notes/n1", admin, {"body": "from the laptop", "textAt": seen})
    assert late.code == 409 and late.json["body"] == "from the phone" and late.json["textAt"] == first.json["textAt"]
    assert server.board(admin)[2]["n1"]["body"] == "from the phone"
    # same text, a move, a new state or a script that sends no version: no conflict
    assert server.call("PATCH", "/api/notes/n1", admin, {"body": "from the phone", "textAt": seen}).code == 200
    assert server.call("PATCH", "/api/notes/n1", admin, {"x": 5, "status": "done", "textAt": seen}).code == 200
    assert server.call("PATCH", "/api/notes/n1", admin, {"body": "script"}).code == 200
    assert server.call("PATCH", "/api/notes/n1", admin, {"body": "ok", "textAt": server.board(admin)[2]["n1"]["textAt"]}).code == 200


def test_threads_between_notes(server):
    admin = server.login()
    _notes(server, admin, "a", "b", "c")
    assert server.call("PATCH", "/api/notes/a", admin, {"link": "b"}).code == 200
    assert server.call("PATCH", "/api/notes/b", admin, {"link": "a"}).code == 200  # same thread, not a second one
    notes = server.board(admin)[2]
    assert notes["a"]["links"] == ["b"] and not notes["b"].get("links")
    for bad in ("a", "ghost"):
        assert server.call("PATCH", "/api/notes/a", admin, {"link": bad}).code == 400
    assert server.call("PATCH", "/api/notes/b", admin, {"unlink": "a"}).code == 200  # cut from the other end
    assert server.board(admin)[2]["a"]["links"] == []
    # the trash keeps a thread, deleting for good removes it
    server.call("PATCH", "/api/notes/a", admin, {"link": "c"})
    server.call("DELETE", "/api/notes/c", admin)
    assert server.board(admin)[2]["a"]["links"] == ["c"]
    server.call("DELETE", "/api/notes/c?purge=1", admin)
    assert server.board(admin)[2]["a"]["links"] == []


def test_threads_have_a_limit(make):
    ids = [f"n{i}" for i in range(MAX_LINKS + 2)]
    s = make(notes={"notes": {k: {"title": k} for k in ids}, "folders": {}, "projects": {}, "cabinets": {}})
    admin = s.login()
    codes = [s.call("PATCH", "/api/notes/n0", admin, {"link": k}).code for k in ids[1:]]
    assert codes == [200] * MAX_LINKS + [409]


def test_a_guest_never_learns_about_a_note_out_of_sight(server):
    admin = server.login()
    server.call("PUT", "/api/projects/p1", admin, {"name": "Work"})
    for f in ("fa", "fb"):
        server.call("PUT", f"/api/folders/{f}", admin, {"name": f, "project": "p1"})
    server.call("PUT", "/api/notes/a", admin, {"title": "a", "folder": "fa"})
    server.call("PUT", "/api/notes/b", admin, {"title": "b", "folder": "fb"})
    server.call("PATCH", "/api/notes/a", admin, {"link": "b"})
    inv = server.call("PUT", "/api/invites/g", admin, {"label": "Guest", "role": "edit", "folders": ["fa"]}).json
    guest = server.call("GET", "/i/" + inv["token"]).cookie
    assert server.board(guest)[2]["a"]["links"] == []
    assert server.call("PATCH", "/api/notes/a", guest, {"link": "b"}).code == 403
    assert server.call("PATCH", "/api/notes/a", guest, {"title": "still mine to edit"}).code == 200
    assert server.board(admin)[2]["a"]["links"] == ["b"]
    assert server.call("GET", "/api/journal", guest).code == 403
    assert server.call("POST", "/api/notes/b/reply", guest, {"text": "hi"}).code == 404


def test_journal_says_who_did_what_without_the_text(server, capsys):
    admin, pc = server.login(), _bearer(server)
    server.call("PUT", "/api/notes/n1", admin, {"title": "Secret plan"})
    server.call("PATCH", "/api/notes/n1", admin, {"x": 40, "y": 10})  # moving it on the wall is not news
    server.call("PATCH", "/api/notes/n1", body={"body": "a"}, headers=pc)
    server.call("PATCH", "/api/notes/n1", body={"body": "ab"}, headers=pc)  # still the same typing
    server.call("PATCH", "/api/notes/n1", body={"status": "done"}, headers=pc)
    server.call("DELETE", "/api/notes/n1", admin)
    j = server.call("GET", "/api/journal", admin).json["journal"]
    assert [(e["who"], e["do"]) for e in j] == [("admin", "trash"), ("pc", "done"), ("pc", "edit"), ("admin", "create")]
    assert "Secret" not in (server.data / "journal.jsonl").read_text(encoding="utf-8")
    assert server.call("GET", "/api/journal", headers=pc).code == 403
    assert cli.main(["--data", str(server.data), "log", "-n", "2"]) == 0
    out = capsys.readouterr().out.splitlines()
    assert len(out) == 2 and "pc" in out[0] and "trash" in out[1] and "Secret plan" in out[1]


def test_journal_file_is_trimmed_and_survives_damage(tmp_path, monkeypatch):
    monkeypatch.setattr("tiroir.journal.TRIM_AT", 2000)
    monkeypatch.setattr("tiroir.journal.KEEP", 10)
    j = Journal(tmp_path)
    for i in range(60):
        j.add("me", "create", "notes", f"n{i}")
    with open(j.path, "a", encoding="utf-8") as fh:
        fh.write("{broken\n")
    assert j.path.stat().st_size < 2200 and j.read(1)[0]["id"] == "n59"
    assert Journal(tmp_path / "missing").read() == []


def test_a_journal_that_cannot_be_written_does_not_block_the_change(server):
    admin = server.login()
    (server.data / "journal.jsonl").unlink(missing_ok=True)
    (server.data / "journal.jsonl").mkdir()
    _notes(server, admin, "n1")
    assert "n1" in server.board(admin)[2]


def test_verbs():
    assert verb_for("PATCH", True, {"x": 1, "z": 2}) == "" and verb_for("PATCH", True, {"title": "t", "textAt": 1}) == "edit"
    assert verb_for("DELETE", True, {}, True) == "purge" and verb_for("PATCH", True, {"restore": True}) == "restore"
    assert verb_for("PATCH", True, {"answer": "x", "status": "done"}) == "answer" and verb_for("PATCH", True, {"folder": "f"}) == "move"


def test_a_token_that_writes_too_fast_is_slowed_down(server):
    server.app.pace = Pace(limit=3, window=60)
    admin, a, b = server.login(), _bearer(server, "a"), _bearer(server, "b")
    codes = [server.call("POST", "/api/drop", body={"text": f"note {i}"}, headers=a).code for i in range(5)]
    assert codes == [200, 200, 200, 429, 429]
    nid = next(iter(server.board(admin)[2]))
    assert server.call("PATCH", f"/api/notes/{nid}", body={"title": "x"}, headers=a).code == 429
    assert server.call("GET", "/api/notes", headers=a).code == 200  # reading is not limited
    assert server.call("POST", "/api/drop", body={"text": "other token"}, headers=b).code == 200
    assert server.call("PUT", "/api/notes/me", admin, {"title": "you are never slowed down"}).code == 200


def _guest(server, admin, role="edit", folders=("fa",)):
    inv = server.call("PUT", "/api/invites/g9", admin, {"label": "Guest", "role": role, "folders": list(folders)}).json
    return server.call("GET", "/i/" + inv["token"]).cookie


def test_one_session_cannot_take_every_waiting_place(server):
    waiters = server.app.waiters
    assert sum(waiters.enter("guest-1", False) for _ in range(50)) == 8
    for i in range(2, 9):
        for _ in range(8):
            waiters.enter(f"guest-{i}", False)
    assert sum(waiters.held.values()) == 32 and waiters.enter("admin", True)
    waiters.leave("guest-1")
    assert waiters.held["guest-1"] == 7


def test_the_revision_tells_a_guest_nothing(server):
    size = (server.data / "notes.json").stat().st_size if (server.data / "notes.json").exists() else 0
    admin = server.login()
    _notes(server, admin, "n1")
    rev = server.app.store.rev()
    assert len(rev) == 24 and "-" not in rev and f"{size:x}" != rev
    assert rev == server.app.store.rev()


def test_a_guest_cannot_cut_a_thread_out_of_sight(server):
    admin = server.login()
    for t, n in (("fa", "a"), ("fb", "b")):
        server.call("PUT", "/api/folders/" + t, admin, {"name": t})
        server.call("PUT", "/api/notes/" + n, admin, {"title": n, "folder": t})
    server.call("PATCH", "/api/notes/a", admin, {"link": "b"})
    guest = _guest(server, admin)
    assert server.call("PATCH", "/api/notes/a", guest, {"unlink": "b"}).code == 403
    assert server.call("PATCH", "/api/notes/a", guest, {"link": ["b"]}).code == 403
    assert server.board(admin)[2]["a"]["links"] == ["b"]

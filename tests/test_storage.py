"""A damaged notes.json must NEVER erase the board."""
import json

from tiroir import store
from tiroir.store import NotesStore


def test_backups_rotate(tmp_path):
    st = NotesStore(tmp_path)
    for i in range(5):
        st.write({"notes": {f"n{i}": {"title": str(i)}}})
    assert json.loads((tmp_path / "notes.json.bak1").read_text())["notes"] == {"n3": {"title": "3"}}
    assert (tmp_path / "notes.json.bak3").exists() and not (tmp_path / "notes.json.bak4").exists()


def test_damaged_file_is_restored_from_backup(tmp_path):
    st = NotesStore(tmp_path)
    st.write({"notes": {"a": {"title": "keep me"}}})
    st.write({"notes": {"a": {"title": "keep me"}, "b": {"title": "me too"}}})
    (tmp_path / "notes.json").write_text('{"notes": {"a": tru', encoding="utf-8")  # cut in the middle of a write
    d = st.read()
    assert d["notes"] == {"a": {"title": "keep me"}}  # newest valid backup
    assert list(tmp_path.glob("notes.corrupt-*.json")), "the damaged file is kept aside"


def test_no_valid_copy_means_503_and_nothing_written(server):
    admin = server.login()
    server.call("PUT", "/api/notes/n1", admin, {"title": "x"})
    for p in server.data.glob("notes.json.bak*"):
        p.unlink()
    (server.data / "notes.json").write_text("garbage", encoding="utf-8")
    assert server.call("PUT", "/api/notes/n2", admin, {"title": "y"}).code == 503
    assert server.call("GET", "/api/notes", admin).code == 503
    assert (server.data / "notes.json").read_text(encoding="utf-8") == "garbage"


def test_one_copy_a_day_survives_a_busy_minute(tmp_path):
    st = NotesStore(tmp_path)
    st.write({"notes": {"a": {"title": "this morning"}}})
    for i in range(6):
        st.write({"notes": {"a": {"title": f"typing {i}"}}})
    days = list((tmp_path / "daily").glob("notes-*.json"))
    assert len(days) == 1 and json.loads(days[0].read_text(encoding="utf-8"))["notes"] == {"a": {"title": "this morning"}}
    for d in range(1, 21):
        (tmp_path / "daily" / f"notes-2020-01-{d:02d}.json").write_text("{}", encoding="utf-8")
    days[0].unlink()
    st.write({"notes": {}})
    kept = sorted(p.name for p in (tmp_path / "daily").iterdir())
    assert len(kept) == store.DAYS and kept[-1] == days[0].name and kept[0] == "notes-2020-01-08.json"


def test_the_daily_copy_is_the_last_resort(tmp_path):
    st = NotesStore(tmp_path)
    st.write({"notes": {"a": {"title": "keep me"}}})
    st.write({"notes": {}})
    for p in tmp_path.glob("notes.json*"):
        p.write_text("garbage", encoding="utf-8")
    assert st.read()["notes"] == {"a": {"title": "keep me"}}


def test_a_failed_daily_copy_does_not_block_the_write(tmp_path, capsys):
    (tmp_path / "daily").write_text("a file where the folder should be", encoding="utf-8")
    st = NotesStore(tmp_path)
    st.write({"notes": {"a": {"title": "1"}}})
    st.write({"notes": {"a": {"title": "2"}}})
    assert st.read()["notes"]["a"]["title"] == "2" and "daily copy not written" in capsys.readouterr().err

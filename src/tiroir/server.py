"""HTTP server of Tiroir (standard library only).

Listens on TIROIR_HOST:TIROIR_PORT (127.0.0.1 by default): put it behind a reverse proxy or a tunnel to reach it from outside.
Session cookie HttpOnly + SameSite=Strict (+ Secure when served over https), CSRF guard (Sec-Fetch-Site + X-Tiroir header),
login attempts booked before the scrypt check, strict Content-Security-Policy, no logging of URLs or addresses.
"""
from __future__ import annotations

import sys
import time
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import access, agents, model, tasks
from .app import App
from .config import Config
from .journal import verb_for
from .web import STATIC, WebHandler

FONTS = {f"inter-{v}{w}.woff2" for v in ("", "ext-") for w in (400, 500, 600)}
APP_FILES = {"manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"}  # installable app (PWA)
PUBLIC_STATIC = {"app.css", "home.css", "cabinet.css", "desk.css", "login.css", "theme.js", "i18n.js"} | FONTS | APP_FILES
AUTH_STATIC = {"board.js", "saving.js", "drawers.js", "app.js", "hub.js", "home.js", "cabinet.js", "meubles.js", "partage.js",
               "notetext.js", "search.js", "net.js", "wall.js", "courrier.js", "threads.js", "suggest.js", "work.js", "journal.js"}
CTYPES = {".css": "text/css; charset=utf-8", ".js": "application/javascript; charset=utf-8",
          ".webmanifest": "application/manifest+json", ".png": "image/png"}
KINDS = ("notes", "folders", "projects", "cabinets", "invites")


class Handler(WebHandler):
    # ---------- GET ----------
    def do_GET(self) -> None:
        if self.redirect_https():
            return
        path = urlsplit(self.path).path
        if path == "/":
            if self.ctx():
                self.send(200, (STATIC / "index.html").read_bytes(), "text/html; charset=utf-8")
            else:
                self.login_page("" if self.app.password.is_set() else self.lang()["no_password"])
        elif path.startswith("/static/"):
            self.static(path[len("/static/"):])
        elif path.startswith("/i/"):
            self.accept_invite(path[len("/i/"):])
        elif path.startswith("/api/"):
            self.guarded(lambda: self.api_get(path))
        else:
            self.send(404, b"", "text/plain")

    def static(self, name: str) -> None:
        if name in FONTS:
            self.send(200, (STATIC / name).read_bytes(), "font/woff2", {"Cache-Control": "public, max-age=31536000, immutable"})
        elif name in PUBLIC_STATIC or (name in AUTH_STATIC and self.ctx()):
            self.send(200, (STATIC / name).read_bytes(), CTYPES.get(Path(name).suffix, "application/javascript; charset=utf-8"))
        else:
            self.send(404, b"", "text/plain")

    def api_get(self, path: str) -> None:
        ctx = self.ctx()
        if not ctx:
            self.json(401, {"error": "auth"})
        elif path == "/api/me":
            self.json(200, {"role": ctx["role"], "folders": ctx["folders"], "label": ctx["label"], "cabinets": ctx.get("cabinets")})
        elif path == "/api/invites":
            if ctx["role"] != "admin":
                self.json(403, {"error": "admin only"})
            else:
                self.json(200, {"invites": self.app.access.list_invites()})
        elif path == "/api/notes":
            self.json(200, self.board(ctx))
        elif path == "/api/wait":
            self.wait(ctx)
        elif path == "/api/journal":
            if ctx["role"] != "admin":
                self.json(403, {"error": "admin only"})
            else:
                self.json(200, {"journal": self.app.journal.read()})
        else:
            self.json(404, {"error": "unknown"})

    def wait(self, ctx: dict) -> None:
        """GET /api/wait?rev=<rev of the last /api/notes>: answers as soon as the board changed, or after a while."""
        rev = (parse_qs(urlsplit(self.path).query).get("rev") or [""])[0]
        who = self.bearer() or self.cookie() or ""
        if not self.app.waiters.enter(who, ctx["role"] == "admin"):
            self.json(503, {"error": "too many pages waiting"})
            return
        try:
            now = self.app.wait_change(rev)
        finally:
            self.app.waiters.leave(who)
        self.json(200, {"rev": now})

    def board(self, ctx: dict) -> dict:
        """What this session may see: notes, tabs and drawers (a guest only sees drawers holding one of its tabs)."""
        self.app.maybe_import()
        with self.app.store.lock:
            d, rev = self.app.store.read(), self.app.store.rev()
        existing = set(d["folders"])
        admin = ctx["role"] == "admin"
        notes = [{"id": k, **v} for k, v in d["notes"].items() if access.can_see(ctx, v, existing)]
        if not admin:  # a thread never tells that a note exists out of sight
            ids = {n["id"] for n in notes}
            notes = [{**n, "links": [x for x in n["links"] if x in ids]} if n.get("links") else n for n in notes]
        folders = [{"id": k, **v} for k, v in d["folders"].items()
                   if access.in_scope(ctx, k, existing) and (admin or not v.get("deletedAt"))]
        shown = {f.get("project", "") for f in folders}
        projects = [{"id": k, **v} for k, v in d["projects"].items() if admin or k in shown]
        held = {p.get("cabinet", "") for p in projects}
        cabinets = [{"id": k, **v} for k, v in d["cabinets"].items() if admin or k in held]
        return {"notes": notes, "folders": folders, "projects": projects, "cabinets": cabinets, "rev": rev}

    def accept_invite(self, token: str) -> None:
        """Invitation link: opens a guest session then reloads « / » with a page (a direct redirect coming from
        another site, e.g. a chat app, would not send back the SameSite=Strict cookie)."""
        key = self.ip()
        if not self.app.attempts.reserve(key):
            self.login_page(self.lang()["slow"], 429)
            return
        iid = self.app.access.find_invite(token)
        if not iid:
            time.sleep(0.5)
            self.login_page(self.lang()["bad_invite"], 404)
            return
        self.app.attempts.release(key)
        tok = self.app.access.new_session("guest", iid)
        page = ('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/">'
                f'<title>Tiroir</title><p style="font-family:sans-serif">{self.lang()["opening"]}</p>').encode()
        self.send(200, page, "text/html; charset=utf-8", {"Set-Cookie": self.session_cookie(tok), "Referrer-Policy": "no-referrer"})

    # ---------- POST /login /logout ----------
    def do_POST(self) -> None:
        if self.redirect_https():
            return
        path = urlsplit(self.path).path
        if path == "/login":
            self.login()
        elif path == "/api/drop":
            self.guarded(self.drop)
        elif path.startswith("/api/notes/"):
            self.guarded(lambda: self.work(path))
        elif path == "/logout":
            if self.headers.get("X-Tiroir") != "1" or not self.same_origin():
                self.send(403, b"", "text/plain")
                return
            self.app.access.drop_session(self.cookie())
            self.send(204, b"", "text/plain", {"Set-Cookie": self.session_cookie("", 0)})
        else:
            self.send(404, b"", "text/plain")

    def writer(self) -> tuple[dict, dict] | None:
        """(session, body) of a POST that changes the board; None if it was refused (already answered)."""
        ctx = self.ctx()
        if not ctx:
            self.json(401, {"error": "auth"})
        elif not self.csrf_ok():
            self.json(403, {"error": "origin"})
        elif self.too_fast(ctx):
            self.json(429, {"error": "too many writes, slow down"})
        else:
            data = self.request_data("POST")
            if data is None:
                self.json(400, {"error": "body"})
            elif ctx["role"] not in ("admin", "edit"):
                self.json(403, {"error": "read only"})
            else:
                return ctx, data
        return None

    def too_fast(self, ctx: dict) -> bool:
        return bool(ctx.get("token")) and not self.app.pace.allow(ctx["token"])

    def work(self, path: str) -> None:
        """POST /api/notes/<id>/take | reply {"text"} | report {"text", "status"?, "ask"?}: see tasks.py."""
        nid, _, action = path[len("/api/notes/"):].partition("/")
        if action not in ("take", "reply", "report") or not model.ID_RE.match(nid):
            self.send(404, b"", "text/plain")
            return
        asked = self.writer()
        if asked is None:
            return
        ctx, data = asked
        who = ctx["label"]
        with self.app.store.lock:
            d = self.app.store.read()
            note = d["notes"].get(nid)
            if note is None or note.get("deletedAt") or not access.can_see(ctx, note, set(d["folders"])):
                self.json(404, {"error": "missing"})
                return
            if action == "take":
                new, err = tasks.take(note, who)
            elif action == "reply":
                new, err = tasks.reply(note, who, data.get("text"))
            else:
                new, err = tasks.report(note, who, data.get("text"), str(data.get("status") or "done"), data.get("ask") is True)
            if err or new is None:
                self.json(*(err or (500, {"error": "no result"})))
                return
            if new is not note:
                self.app.store.write({**d, "notes": {**d["notes"], nid: new}})
                self.app.journal.add(who, action, "notes", nid)
        self.json(200, {"ok": True, "note": {"id": nid, **new}})

    def drop(self) -> None:
        """POST /api/drop {"text", "project"?, "status"?, "ask"?, "offer"?}: a note from a terminal, placed by the server."""
        asked = self.writer()
        if asked is None:
            return
        ctx, data = asked
        if data.get("offer") is True and not (ctx["role"] == "admin" or ctx.get("token")):
            self.json(403, {"error": access.NO_OFFER})
            return
        tag = ctx["label"] if ctx.get("token") else "terminal"
        text = str(data.get("text", ""))[:model.MAX_TITLE + model.MAX_TEXT]
        with self.app.store.lock:
            d = self.app.store.read()
            try:
                nid, note = agents.drop_note(d, text, str(data.get("project", ""))[:40],
                                             str(data.get("status", ""))[:12], tag, self.app.names,
                                             ask=data.get("ask") is True, offer=data.get("offer") is True)
            except agents.DropError as exc:
                self.json(404 if "drawer" in str(exc) else 400, {"error": str(exc)})
                return
            if not access.in_scope(ctx, note["folder"], set(d["folders"])):
                self.json(403, {"error": "tab out of your scope"})
                return
            self.app.store.write({**d, "notes": {**d["notes"], nid: note}})
        self.app.journal.add(ctx["label"], "create", "notes", nid)
        self.json(200, {"ok": True, "id": nid, "folder": note["folder"]})

    def login(self) -> None:
        if not self.same_origin():
            self.send(403, b"", "text/plain")
            return
        key, t = self.ip(), self.lang()
        if not self.app.attempts.reserve(key):
            self.login_page(t["slow"], 429)
            return
        raw = self.body()
        if raw is None:
            self.send(400, b"", "text/plain")
            return
        pw = self.app.password
        if not pw.slots.acquire(blocking=False):
            self.app.attempts.release(key)
            self.login_page(t["busy"], 429)
            return
        try:
            ok = pw.check((parse_qs(raw.decode("utf-8", "replace")).get("password") or [""])[0])
        finally:
            pw.slots.release()
        if ok:
            self.app.attempts.release(key)
            tok = self.app.access.new_session("admin", pw_version=pw.version())
            self.send(303, b"", "text/plain", {"Location": "/", "Set-Cookie": self.session_cookie(tok)})
            return
        time.sleep(0.7)
        self.login_page(t["wrong"], 401)

    # ---------- PUT / PATCH / DELETE /api/<kind>/<id> ----------
    def do_PUT(self) -> None:
        self.guarded(lambda: self.mutate("PUT"))

    def do_PATCH(self) -> None:
        self.guarded(lambda: self.mutate("PATCH"))

    def do_DELETE(self) -> None:
        self.guarded(lambda: self.mutate("DELETE"))

    def mutate(self, method: str) -> None:
        path = urlsplit(self.path).path
        kind = next((k for k in KINDS if path.startswith(f"/api/{k}/")), None)
        ctx = self.ctx() if kind else None
        oid = path[len(f"/api/{kind}/"):] if kind else ""
        if not kind:
            self.send(404, b"", "text/plain")
        elif not ctx:
            self.json(401, {"error": "auth"})
        elif not self.csrf_ok():
            self.json(403, {"error": "origin"})
        elif kind != "notes" and ctx["role"] != "admin":
            self.json(403, {"error": "admin only"})
        elif not model.ID_RE.match(oid):
            self.json(400, {"error": "id"})
        elif self.too_fast(ctx):
            self.json(429, {"error": "too many writes, slow down"})
        else:
            data = self.request_data(method)
            if data is None:
                self.json(400, {"error": "body"})
            elif kind == "invites":
                self.invite(method, oid, data)
            else:
                self.change(ctx, kind, method, oid, data)

    def invite(self, method: str, iid: str, data: dict) -> None:
        if method == "DELETE":
            self.app.access.delete_invite(iid)
            self.app.journal.add("admin", "purge", "invites", iid)
            self.json(200, {"ok": True})
        else:
            code, inv = self.app.access.save_invite(iid, data)
            if code == 200:
                self.app.journal.add("admin", "create", "invites", iid)
            self.json(code, inv)

    def change(self, ctx: dict, kind: str, method: str, oid: str, data: dict) -> None:
        purge = "purge=1" in urlsplit(self.path).query.split("&")
        with self.app.store.lock:
            d = self.app.store.read()
            model.purge_trash(d)
            existed = oid in d[kind]
            if kind == "notes":
                err = self.change_note(ctx, d, method, oid, data, purge)
            elif kind == "projects":
                err = model.mutate_project(d, method, oid, data, purge)
            elif kind == "cabinets":
                err = model.mutate_cabinet(d, method, oid, data, purge)
            else:
                err = model.mutate_folder(d, method, oid, data, purge)
            if err:
                self.json(*err)
                return
            model.prune_links(d)
            model.adopt_orphans(d, self.app.names)
            model.adopt_drawers(d, self.app.names)
            self.app.store.write(d)
            text_at = d["notes"].get(oid, {}).get("textAt", 0) if kind == "notes" else None
        verb = verb_for(method, existed, data, purge)
        if verb:
            self.app.journal.add(ctx["label"], verb, kind, oid)
        self.json(200, {"ok": True} if text_at is None else {"ok": True, "textAt": text_at})

    def change_note(self, ctx: dict, d: dict, method: str, nid: str, data: dict, purge: bool) -> tuple[int, dict] | None:
        """Rights, then the change, then your answer handed to the agent that asked. None = done."""
        before, tabs = d["notes"].get(nid) or {}, set(d["folders"])
        visible = {k for k, n in d["notes"].items() if access.can_see(ctx, n, tabs)} if "link" in data or "unlink" in data else frozenset()
        why = access.can_write(ctx, method, d["notes"].get(nid), data, tabs, visible)
        err = (403, {"error": why}) if why else model.mutate_note(d, method, nid, data, purge)
        note = d["notes"].get(nid) or {}
        if not err and ctx["role"] != "admin" and not ctx.get("token"):
            note = tasks.edited_by_guest(before, note)
            if note:
                d["notes"][nid] = note
        if not err and note.get("answer", "") != before.get("answer", ""):
            d["notes"][nid] = tasks.answered(before, note, ctx["label"])
            agents.write_answer(self.app.cfg.data_dir, note)  # the agent reads it in <data>/answers/<agent>/
        return err


class Server(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64  # a browser opens several connections at once, and each open page keeps one waiting

    def handle_error(self, request, client_address) -> None:
        """Somebody closing a page in the middle of an answer is not an error worth a traceback."""
        if not isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            super().handle_error(request, client_address)


def make_server(cfg: Config) -> ThreadingHTTPServer:
    """A ready-to-serve server (not started). Used by `tiroir serve` and by the tests."""
    cfg.data_dir.mkdir(parents=True, exist_ok=True)
    app = App(cfg)
    app.migrate()
    srv = Server((cfg.host, cfg.port), Handler)
    srv.app = app  # type: ignore[attr-defined]
    return srv

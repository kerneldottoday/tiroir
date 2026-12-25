"""What every request needs, whatever its route: who is asking, cookies, CSRF guard, headers, reading and answering."""
from __future__ import annotations

import ipaddress
import json
from http.server import BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit

from . import access
from .app import App
from .auth import ip_key
from .store import StoreError

STATIC = Path(__file__).resolve().parent / "static"
COOKIE = "tiroir"
MAX_BODY = 200_000  # a note of model.MAX_TEXT characters, escaped as JSON
HEADERS = {
    "Content-Security-Policy": ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                                "font-src 'self'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; "
                                "frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "X-Frame-Options": "DENY",
    "Cache-Control": "no-store",
}
MESSAGES = {
    "en": {"wrong": "Wrong password.", "busy": "Server busy, try again in a moment.",
           "slow": "Too many attempts. Try again in a few minutes.",
           "bad_invite": "Invalid or revoked invitation link.", "no_password": "No password yet: run « tiroir set-password ».",
           "placeholder": "password", "enter": "Enter", "opening": "Opening Tiroir..."},
    "fr": {"wrong": "Mot de passe incorrect.", "busy": "Serveur occupé, réessaie dans un instant.",
           "slow": "Trop d'essais. Réessaie dans quelques minutes.", "bad_invite": "Lien d'invitation invalide ou révoqué.",
           "no_password": "Aucun mot de passe : lance « tiroir set-password ».",
           "placeholder": "mot de passe", "enter": "Entrer", "opening": "Ouverture du Tiroir..."},
}


class WebHandler(BaseHTTPRequestHandler):
    server_version = "tiroir"
    sys_version = ""
    timeout = 10  # a slow client never holds a thread forever

    def log_message(self, fmt, *args):  # no log of URLs or addresses
        pass

    @property
    def app(self) -> App:
        return self.server.app  # type: ignore[attr-defined]

    # ---------- request helpers ----------
    def proxied(self) -> bool:
        """Proxy headers are believed only when the request comes from a trusted proxy (TIROIR_TRUST_PROXY)."""
        try:
            peer = ipaddress.ip_address(self.client_address[0])
        except ValueError:
            return False
        return any(peer in net for net in self.app.cfg.trust_proxy if net.version == peer.version)

    def ip(self) -> str:
        if self.proxied():
            fwd = self.headers.get("CF-Connecting-IP") or (self.headers.get("X-Forwarded-For") or "").split(",")[0]
            if fwd.strip():
                return ip_key(fwd)
        return ip_key(self.client_address[0])

    def https(self) -> bool:
        return self.proxied() and (self.headers.get("X-Forwarded-Proto") or "").lower() == "https"

    def secure_cookie(self) -> bool:
        mode = self.app.cfg.cookie_secure
        if mode != "auto":
            return mode == "always"
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        return self.https() or host in ("localhost", "127.0.0.1", "::1")  # plain http on a LAN: no Secure flag

    def lang(self) -> dict:
        return MESSAGES["fr" if (self.headers.get("Accept-Language") or "").lower().startswith("fr") else "en"]

    def cookie(self) -> str | None:
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == COOKIE:
                return v
        return None

    def bearer(self) -> str | None:
        """API token sent by a terminal or a script (« Authorization: Bearer tir_... »)."""
        scheme, _, tok = (self.headers.get("Authorization") or "").partition(" ")
        return tok.strip() if scheme.lower() == "bearer" and tok.strip() else None

    def token_ctx(self, tok: str) -> dict | None:
        """A wrong token counts as a failed login attempt for this address. A good one never does, so several
        agents behind one address can talk at the same time."""
        key = self.ip()
        if self.app.attempts.blocked(key):
            return None
        ctx = self.app.tokens.context(tok)
        if not ctx:
            self.app.attempts.reserve(key)
        return ctx

    def ctx(self) -> dict | None:
        tok = self.bearer()
        if tok is not None:
            return self.token_ctx(tok)
        ctx = self.app.access.context(self.cookie(), self.app.password.version())
        if ctx and ctx.get("cabinets"):  # a shared cabinet: its tabs of the moment, including drawers added later
            ctx = {**ctx, "folders": self.app.cabinet_tabs(ctx["cabinets"])}
        return ctx

    def session_cookie(self, tok: str, max_age: int = access.SESSION_DAYS * 86400) -> str:
        return f"{COOKIE}={tok}; HttpOnly;{' Secure;' if self.secure_cookie() else ''} SameSite=Strict; Path=/; Max-Age={max_age}"

    def send(self, code: int, body: bytes, ctype: str, extra: dict | None = None) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        hsts = {"Strict-Transport-Security": "max-age=31536000"} if self.https() else {}
        for k, v in {**HEADERS, **hsts, **(extra or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def json(self, code: int, obj) -> None:
        self.send(code, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8")

    def csrf_ok(self) -> bool:
        """Cookie sessions need our header and our own page; a bearer token cannot be sent by another site
        (no CORS here, so a browser never adds an Authorization header cross-site)."""
        return self.bearer() is not None or (self.headers.get("X-Tiroir") == "1" and self.same_origin())

    def same_origin(self) -> bool:
        """Request made by our own page. Sec-Fetch-Site (cannot be forged by a web page) wins; else compare Origin and Host."""
        fetch_site = self.headers.get("Sec-Fetch-Site")
        if fetch_site:
            return fetch_site in ("same-origin", "none")
        origin = self.headers.get("Origin")
        return not origin or origin.split("://", 1)[-1] == self.headers.get("Host", "")

    def body(self) -> bytes | None:
        try:
            n = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            return None
        return None if n < 0 or n > MAX_BODY else self.rfile.read(n)

    def login_page(self, msg: str = "", code: int = 200) -> None:
        t = self.lang()
        html = (STATIC / "login.html").read_text(encoding="utf-8")
        for key, val in (("MSG", msg), ("PLACEHOLDER", t["placeholder"]), ("ENTER", t["enter"]),
                         ("LANG", "fr" if t is MESSAGES["fr"] else "en")):
            html = html.replace("{{" + key + "}}", val)
        self.send(code, html.encode(), "text/html; charset=utf-8")

    def redirect_https(self) -> bool:
        """Behind a trusted proxy, plain http is sent to https (a Secure cookie would be refused otherwise)."""
        if self.proxied() and (self.headers.get("X-Forwarded-Proto") or "").lower() == "http":
            host = (self.headers.get("Host") or "").split("/")[0]
            if host.replace(".", "").replace("-", "").replace(":", "").isalnum() and len(host) <= 100:
                self.send(308, b"", "text/plain", {"Location": f"https://{host}{urlsplit(self.path).path or '/'}"})
                return True
        return False

    def guarded(self, action) -> None:
        """Run an action on the board; if notes.json cannot be recovered, answer 503 without writing anything."""
        try:
            action()
        except StoreError:
            self.json(503, {"error": "storage unreadable: no write until notes.json is repaired"})

    def request_data(self, method: str) -> dict | None:
        if method == "DELETE":
            return {}
        raw = self.body()
        if raw is None:
            return None
        try:
            data = json.loads(raw or b"{}")
        except (TypeError, ValueError):
            return None
        return data if isinstance(data, dict) else None

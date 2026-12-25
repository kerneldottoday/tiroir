"""The application behind the HTTP server: the stores, the one-time migrations and the import of agent notes."""
from __future__ import annotations

import json
import sys
import threading
import time

from . import access, agents, migrate, model, tokens
from .auth import Attempts, Pace, Password
from .config import Config
from .journal import Journal
from .store import NotesStore, StoreError

IMPORT_EVERY = 10
WAIT_FOR = 25     # seconds a page waits for news before asking again (under the usual 60 s of a proxy)
WAIT_STEP = 2     # how often a waiting page looks at the agents' folder and at the file
MAX_WAITERS = 40  # threads that may wait at once; the next pages fall back to a reload every 10 s
MAX_WAITERS_EACH = 8   # for one session or token
KEPT_FOR_ADMIN = 8     # places guests and tokens cannot take


class Waiters:
    """Places for the pages that wait for news, so that nobody takes them all."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.held: dict[str, int] = {}

    def enter(self, who: str, admin: bool) -> bool:
        with self.lock:
            mine, total = self.held.get(who, 0), sum(self.held.values())
            if mine >= MAX_WAITERS_EACH or total >= MAX_WAITERS - (0 if admin else KEPT_FOR_ADMIN):
                return False
            self.held = {**self.held, who: mine + 1}
            return True

    def leave(self, who: str) -> None:
        with self.lock:
            left = {**self.held, who: self.held.get(who, 0) - 1}
            self.held = {k: n for k, n in left.items() if n > 0}


class App:
    """Everything a request needs; one per server (tests run several side by side)."""

    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self.names = model.NAMES[cfg.lang]
        self.store = NotesStore(cfg.data_dir)
        self.password = Password(cfg.data_dir)
        self.access = access.Store(cfg.data_dir)
        self.tokens = tokens.Tokens(cfg.data_dir)
        self.attempts = Attempts()
        self.pace = Pace()
        self.journal = Journal(cfg.data_dir)
        self.waiters = Waiters()
        self.import_lock = threading.Lock()
        self.last_import = 0.0
        self.told_full = False

    def migrate(self) -> None:
        """One-time upgrades of older files, then tabs without a drawer go to the misc drawer."""
        with self.store.lock:
            raw = self.store.raw()
            if raw is None:
                return
            d = self.store.read()
            changed = False
            if "folders" not in raw:
                migrate.migrate_folders(d, self.names)
                changed = True
            if "projects" not in raw:
                migrate.migrate_projects(d, self.names)
                changed = True
            fixed = migrate.repair_agent_notes(d, self.cfg.agents_dir, self.names)
            if fixed:
                print(f"tiroir: {fixed} agent notes read again from their file (text lost by an older version)", flush=True)
                changed = True
            orphans = model.adopt_orphans(d, self.names)
            if model.adopt_drawers(d, self.names) or orphans or changed:
                self.store.write(d)

    def cabinet_tabs(self, cabinets: list) -> list:
        """Live tabs of the drawers standing in these cabinets (the agents' inbox is never shared this way)."""
        try:
            with self.store.lock:
                d = self.store.read()
        except StoreError:
            return []
        drawers = {k for k, p in d["projects"].items()
                   if k != model.INBOX_ID and not p.get("deletedAt") and p.get("cabinet") in cabinets}
        return [k for k, f in d["folders"].items() if f.get("project") in drawers and not f.get("deletedAt")]

    def wait_change(self, rev: str, seconds: float = WAIT_FOR) -> str:
        """Hold until the board is no longer at `rev`, or until the time is up. Returns the current revision."""
        end = time.monotonic() + seconds
        while True:
            self.maybe_import()
            now = self.store.rev()
            left = end - time.monotonic()
            if now != rev or left <= 0:
                return now
            self.store.wait_news(min(WAIT_STEP, left))

    def maybe_import(self) -> None:
        """Import agent notes outside the main lock, at most once every IMPORT_EVERY seconds."""
        if self.cfg.agents_dir is None or time.time() - self.last_import <= IMPORT_EVERY:
            return
        if not self.import_lock.acquire(blocking=False):
            return
        try:
            self.last_import = time.time()
            with self.store.lock:
                snapshot = json.loads(json.dumps(self.store.read()))
            if not agents.import_agent_notes(snapshot, self.cfg.agents_dir, self.names):
                self.warn_full(snapshot)
                return
            with self.store.lock:
                cur = self.store.read()
                new = []
                for kind in ("projects", "folders"):
                    for k, v in snapshot[kind].items():
                        if k not in cur[kind] and (kind != "folders" or len(cur["folders"]) < model.MAX_FOLDERS):
                            cur[kind][k] = v
                for k, v in snapshot["notes"].items():
                    src = v.get("src")
                    if src and k not in cur["notes"] and snapshot["imported"].get(src) == k and src not in cur["imported"]:
                        cur["notes"][k] = v
                        cur["imported"][src] = k
                        new.append((v.get("tag", "").lower(), k))
                self.store.write(cur)
            for who, nid in new:
                self.journal.add(who, "create", "notes", nid)
        finally:
            self.import_lock.release()

    def warn_full(self, d: dict) -> None:
        """Say it once in the server log: agent files would otherwise be ignored without a word."""
        if agents.full(d) and not self.told_full:
            print("tiroir: too many notes, agent files are no longer imported (empty the trash)", file=sys.stderr, flush=True)
        self.told_full = agents.full(d)

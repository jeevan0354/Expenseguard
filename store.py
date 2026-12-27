"""Where ExpenseGuard keeps accounts, sessions, company details, file history and limits.

MongoDB Atlas when MONGODB_URI is set, which is what the website online uses. Otherwise a SQLite file on your own computer,
which needs nothing installed. Both classes offer the same methods. Ids are text, and times are seconds since 1970.
"""
import json
import os
import re
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote


def address(uri, password):
    """MONGODB_URI, with the password from MONGODB_PASSWORD put in when that is set, so nobody has to edit it into the address."""
    uri, password = uri.strip().strip("\"'"), password.strip()
    start, slashes, rest = uri.partition("://")
    login, at, place = rest.rpartition("@")
    return f"{start}://{login.partition(':')[0]}:{quote(password, safe='')}@{place}" if password and at else uri


URI = address(os.environ.get("MONGODB_URI", ""), os.environ.get("MONGODB_PASSWORD", ""))
FOLDER = Path(os.environ.get("DATA_DIR") or Path(__file__).resolve().parent / "userdata")
KEEP_FILES = 100


class Duplicate(Exception):
    """The email or Google account is already used."""


class Unavailable(Exception):
    """The database cannot be reached."""


class Mongo:
    def __init__(self):
        import pymongo
        from bson import ObjectId
        from pymongo.errors import DuplicateKeyError, PyMongoError
        self.ObjectId, self.DuplicateKeyError, self.PyMongoError, self.before = ObjectId, DuplicateKeyError, PyMongoError, pymongo.ReturnDocument.BEFORE
        # One connection pool for the whole program, reused between visits.
        self.db = pymongo.MongoClient(URI, serverSelectionTimeoutMS=8000, connectTimeoutMS=8000, socketTimeoutMS=20000, maxPoolSize=10, appname="ExpenseGuard").get_default_database("expenseguard")
        self.db.users.create_index("email", unique=True)
        self.db.users.create_index("google", unique=True, partialFilterExpression={"google": {"$type": "string"}})
        self.db.sessions.create_index("user")
        self.db.sessions.create_index("ends", expireAfterSeconds=0)            # MongoDB removes ended sessions and old tries by itself
        self.db.files.create_index([("user", 1), ("name", 1), ("size", 1)], unique=True)
        self.db.files.create_index([("user", 1), ("at", -1)])
        self.db.tries.create_index("last", expireAfterSeconds=2 * 86400)

    def _id(self, value):
        return self.ObjectId(value) if self.ObjectId.is_valid(value) else None

    @staticmethod
    def _plain(found):
        if found:
            found["id"] = str(found.pop("_id"))
        return found

    def add_user(self, email, name, password=None, google=None):
        try:
            return str(self.db.users.insert_one({"email": email, "name": name, "password": password, "google": google, "created": int(time.time()), "details": {}}).inserted_id)
        except self.DuplicateKeyError:
            raise Duplicate from None

    def find_user(self, **by):
        """by: one of email, google or id."""
        key, value = next(iter(by.items()))
        return self._plain(self.db.users.find_one({"_id": self._id(value)} if key == "id" else {key: str(value)}))

    def change_user(self, user, **fields):
        self.db.users.update_one({"_id": self._id(user)}, {"$set": fields})

    def add_session(self, token, user, expires):
        self.db.sessions.insert_one({"_id": token, "user": user, "expires": expires, "ends": datetime.fromtimestamp(expires, timezone.utc)})

    def session_user(self, token):
        session = self.db.sessions.find_one({"_id": token, "expires": {"$gt": int(time.time())}})
        return self.find_user(id=session["user"]) if session else None

    def end_session(self, token):
        self.db.sessions.delete_one({"_id": token})

    def end_sessions(self, user, keep=""):
        self.db.sessions.delete_many({"user": user, "_id": {"$ne": keep}})

    def files(self, user):
        return [self._plain(f) for f in self.db.files.find({"user": user}, {"user": 0}).sort([("at", -1), ("_id", -1)])]

    def save_file(self, user, name, size, **summary):
        same = {"user": user, "name": name, "size": size}
        try:
            self.db.files.update_one(same, {"$set": summary}, upsert=True)
        except self.DuplicateKeyError:                                         # saved twice at the same moment
            self.db.files.update_one(same, {"$set": summary})
        old = [f["_id"] for f in self.db.files.find({"user": user}, {"_id": 1}).sort([("at", -1), ("_id", -1)]).skip(KEEP_FILES)]
        if old:
            self.db.files.delete_many({"_id": {"$in": old}})

    def remove_file(self, user, file):
        self.db.files.delete_one({"_id": self._id(file), "user": user})

    def allow(self, what, limit, seconds):
        """Counts a try and says whether it is within the limit. One update does both, so tries at the same moment are all counted."""
        now = time.time()
        steps = [
            {"$set": {"at": {"$filter": {"input": {"$ifNull": ["$at", []]}, "cond": {"$gte": ["$$this", now - seconds]}}}}},
            {"$set": {"allowed": {"$lt": [{"$size": "$at"}, limit]}, "last": datetime.now(timezone.utc)}},
            {"$set": {"at": {"$cond": ["$allowed", {"$concatArrays": ["$at", [now]]}, "$at"]}}},
        ]
        for last in (False, True):
            try:
                before = self.db.tries.find_one_and_update({"_id": what}, steps, upsert=True, return_document=self.before)
                return sum(t >= now - seconds for t in (before or {}).get("at", [])) < limit
            except self.DuplicateKeyError:                                     # two first tries at the same moment
                if last:
                    raise


class Sqlite:
    """The same, in one file. For running the website on your own computer."""

    def __init__(self):
        FOLDER.mkdir(parents=True, exist_ok=True)
        with self._open() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT, google TEXT UNIQUE, created INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL, checked INTEGER NOT NULL, flagged INTEGER NOT NULL, high INTEGER NOT NULL, look INTEGER NOT NULL, at INTEGER NOT NULL, UNIQUE (user, name, size));
                CREATE TABLE IF NOT EXISTS tries (what TEXT NOT NULL, at REAL NOT NULL);
                CREATE INDEX IF NOT EXISTS tries_what ON tries (what, at);
            """)
            if "details" not in [c["name"] for c in db.execute("PRAGMA table_info(users)")]:   # accounts made before company details existed
                db.execute("ALTER TABLE users ADD COLUMN details TEXT NOT NULL DEFAULT '{}'")
            db.execute("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))
            db.execute("DELETE FROM tries WHERE at < ?", (time.time() - 2 * 86400,))
        try:
            os.chmod(FOLDER, 0o700)
            os.chmod(FOLDER / "accounts.db", 0o600)
        except OSError:
            pass

    class _open:
        """Opens the file for one piece of work, saves it and closes it."""

        def __enter__(self):
            self.db = sqlite3.connect(FOLDER / "accounts.db", timeout=15)
            self.db.row_factory = sqlite3.Row
            self.db.execute("PRAGMA foreign_keys = ON")
            return self.db

        def __exit__(self, kind, *_):
            self.db.rollback() if kind else self.db.commit()
            self.db.close()

    @staticmethod
    def _number(value):
        return int(value) if str(value).isascii() and str(value).isdigit() and len(str(value)) < 18 else -1

    def add_user(self, email, name, password=None, google=None):
        try:
            with self._open() as db:
                return str(db.execute("INSERT INTO users (email, name, password, google, created) VALUES (?, ?, ?, ?, ?)", (email, name, password, google, int(time.time()))).lastrowid)
        except sqlite3.IntegrityError:
            raise Duplicate from None

    def find_user(self, **by):
        key, value = next(iter(by.items()))
        column = {"email": "email", "google": "google", "id": "id"}[key]
        with self._open() as db:
            row = db.execute(f"SELECT * FROM users WHERE {column} = ?", (self._number(value) if key == "id" else str(value),)).fetchone()
        return {**dict(row), "id": str(row["id"]), "details": json.loads(row["details"])} if row else None

    def change_user(self, user, **fields):
        allowed = [k for k in ("name", "password", "google", "details") if k in fields]
        values = [json.dumps(fields[k]) if k == "details" else fields[k] for k in allowed]
        with self._open() as db:
            db.execute(f"UPDATE users SET {', '.join(k + ' = ?' for k in allowed)} WHERE id = ?", (*values, self._number(user)))

    def add_session(self, token, user, expires):
        with self._open() as db:
            db.execute("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))
            db.execute("INSERT INTO sessions VALUES (?, ?, ?)", (token, self._number(user), expires))

    def session_user(self, token):
        with self._open() as db:
            row = db.execute("SELECT user FROM sessions WHERE token = ? AND expires > ?", (token, int(time.time()))).fetchone()
        return self.find_user(id=row["user"]) if row else None

    def end_session(self, token):
        with self._open() as db:
            db.execute("DELETE FROM sessions WHERE token = ?", (token,))

    def end_sessions(self, user, keep=""):
        with self._open() as db:
            db.execute("DELETE FROM sessions WHERE user = ? AND token <> ?", (self._number(user), keep))

    def files(self, user):
        with self._open() as db:
            return [{**dict(r), "id": str(r["id"])} for r in db.execute("SELECT id, name, size, kind, scope, checked, flagged, high, look, at FROM files WHERE user = ? ORDER BY at DESC, id DESC", (self._number(user),))]

    def save_file(self, user, name, size, **s):
        values = [s[k] for k in ("kind", "scope", "checked", "flagged", "high", "look", "at")]
        with self._open() as db:
            db.execute("""INSERT INTO files (user, name, size, kind, scope, checked, flagged, high, look, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (user, name, size) DO UPDATE SET kind = excluded.kind, scope = excluded.scope, checked = excluded.checked, flagged = excluded.flagged, high = excluded.high, look = excluded.look, at = excluded.at""", (self._number(user), name, size, *values))
            db.execute("DELETE FROM files WHERE user = ? AND id NOT IN (SELECT id FROM files WHERE user = ? ORDER BY at DESC, id DESC LIMIT ?)", (self._number(user), self._number(user), KEEP_FILES))

    def remove_file(self, user, file):
        with self._open() as db:
            db.execute("DELETE FROM files WHERE id = ? AND user = ?", (self._number(file), self._number(user)))

    def allow(self, what, limit, seconds):
        now = time.time()
        with self._open() as db:
            db.execute("DELETE FROM tries WHERE what = ? AND at < ?", (what, now - seconds))
            within = db.execute("SELECT COUNT(*) FROM tries WHERE what = ?", (what,)).fetchone()[0] < limit
            if within:
                db.execute("INSERT INTO tries VALUES (?, ?)", (what, now))
        return within


def check_address(uri):
    """Describes likely mistakes in MONGODB_URI without showing any of its user name or password."""
    rest = uri.partition("://")[2]
    login, at, place = rest.rpartition("@")
    user, colon, password = login.partition(":")
    host = re.split(r"[/?]", place)[0]
    found = [text for text, wrong in (
        ("it does not start with mongodb+srv:// or mongodb://", not uri.startswith(("mongodb+srv://", "mongodb://"))),
        ("the user name or password is missing", not (at and user and password)),
        ("the word PASSWORD is still in it", "PASSWORD" in password or password.strip("<>").lower() in ("password", "db_password")),
        ("there are < > signs around the user name or password", bool(re.search("[<>]", login))),
        ("there is a space in it", bool(re.search(r"\s", uri))),
        ("the password has a character that must be percent-encoded", bool(re.search(r"[@:/?#\[\]]|%(?![0-9A-Fa-f]{2})", password))),
        ("the user name is not expenseguard", user != "expenseguard"),
    ) if wrong]
    return f"(host {host if re.fullmatch(r'[a-z0-9-]+([.][a-z0-9-]+)*[.]mongodb[.]net', host) else 'not an Atlas address'}; MONGODB_URI: {', '.join(found) or 'looks complete, so the password may be a different one'})"


def check_password(value):
    """Describes MONGODB_PASSWORD without showing any of it."""
    if value is None:
        return "(MONGODB_PASSWORD: not set)"
    value = value.strip()
    found = [text for text, wrong in (
        ("empty", not value),
        ("it is the name of the setting", value.strip("\"'=") == "MONGODB_PASSWORD"),
        ("it is a whole address", "mongodb" in value and "://" in value),
        ("it contains the word PASSWORD", "PASSWORD" in value),
        ("it has quotes or spaces", bool(re.search(r"[\s\"']", value))),
    ) if wrong]
    return f"(MONGODB_PASSWORD: {', '.join(found) or 'looks like a password'})"


class Store:
    """Opens the right database on first use and turns connection problems into Unavailable."""

    def __init__(self):
        self.inner, self.lock = None, threading.Lock()

    def __getattr__(self, name):
        def work(*args, **named):
            try:
                if not self.inner:
                    with self.lock:
                        if not self.inner:
                            if not URI and os.environ.get("VERCEL"):
                                print("MONGODB_URI is not set. Connect MongoDB Atlas to this project.", flush=True)
                                raise Unavailable
                            self.inner = Mongo() if URI else Sqlite()
                return getattr(self.inner, name)(*args, **named)
            except (Duplicate, Unavailable):
                raise
            except Exception as error:
                if URI and type(error).__module__.split(".")[0] in ("pymongo", "bson", "dns"):
                    print("Database problem:", type(error).__name__, getattr(error, "code", None) or "", check_address(URI), check_password(os.environ.get("MONGODB_PASSWORD")), flush=True)   # the message can hold the address, so it is not printed
                    raise Unavailable from None
                raise
        return work


store = Store()

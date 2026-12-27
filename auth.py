"""Accounts for ExpenseGuard: email and password, Google sign-in, sessions, company details and file history.

Everything is kept through store.py: MongoDB Atlas online, or a file on your own computer.

Passwords are kept as salted scrypt hashes and session tokens as SHA-256 hashes, so the database never holds either in plain text.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

from store import Duplicate, Unavailable, store  # noqa: F401

CLIENT_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
CLIENT_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
GOOGLE_PAGE = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN = os.environ.get("GOOGLE_TOKEN_URL", "https://oauth2.googleapis.com/token")   # changed only in tests
SESSION_DAYS = 7
EMAIL = re.compile(r"[^@\s,;<>\"']+@[^@\s,;<>\"']+\.[^@\s,;<>\"'.]{2,}")
HASHING = threading.Semaphore(4)       # each hash needs 32 MB, so only a few run at once


class Refused(Exception):
    """A problem to show on the sign-in page."""


# ---------- limits ----------
class Window:
    """Allows a number of tries per key in a period. Kept in the database, because an online host may run several copies of the server."""

    def __init__(self, name, limit, seconds, message="Too many tries. Wait a few minutes, then try again."):
        self.name, self.limit, self.seconds, self.message = name, limit, seconds, message

    def check(self, key=""):
        what = self.name + ":" + hashlib.sha256(str(key).encode()).hexdigest()[:32]      # emails and addresses are not stored here in plain text
        if not store.allow(what, self.limit, self.seconds):
            raise Refused(self.message)


BY_VISITOR, BY_EMAIL, NEW_ACCOUNTS = Window("visitor", 60, 600), Window("email", 10, 600), Window("new", 60, 3600)   # a whole class can share one address


# ---------- passwords ----------
def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    with HASHING:
        digest = hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=2**27)
    return f"{salt.hex()}:{digest.hex()}"


NOBODY = hash_password(secrets.token_hex(16))   # checked when an email is unknown, so both cases take the same time


def matches(password, stored):
    return hmac.compare_digest(hash_password(password, bytes.fromhex(stored.split(":")[0])), stored)


def clean_email(value):
    email = str(value or "").strip().lower()
    if len(email) > 200 or not EMAIL.fullmatch(email):
        raise Refused("Enter a valid email address.")
    return email


def clean_name(value):
    return re.sub(r"[\x00-\x1f\x7f]+|\s+", " ", str(value or "")).strip()[:80]


def good_password(value, email, name):
    password = str(value or "")
    if len(password) < 8:
        raise Refused("Use at least 8 characters for your password.")
    if len(password) > 128:
        raise Refused("Use at most 128 characters for your password.")
    if password.lower() in (email, email.split("@")[0], name.lower()) or len(set(password)) < 4 or password.lower() in ("password", "password1", "password123", "12345678", "123456789", "1234567890", "qwertyuiop", "qwerty123"):
        raise Refused("That password is easy to guess. Choose another one.")
    return password


def sign_up(data, visitor):
    name, email = clean_name(data.get("name")), clean_email(data.get("email"))
    if not name:
        raise Refused("Enter your name.")
    password = good_password(data.get("password"), email, name)
    NEW_ACCOUNTS.check(visitor)
    hashed = hash_password(password)
    try:
        user = store.add_user(email, name, password=hashed)
    except Duplicate:
        raise Refused("This email already has an account. Sign in instead.") from None
    return start_session(user)


def sign_in(data, visitor):
    email, password = clean_email(data.get("email")), str(data.get("password") or "")[:128]
    BY_VISITOR.check(visitor)
    BY_EMAIL.check(email)
    user = store.find_user(email=email)
    right = matches(password, user["password"] if user and user["password"] else NOBODY)
    if not (right and user and user["password"]):
        raise Refused("The email or password is wrong.")
    return start_session(user["id"])


# ---------- sessions ----------
def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(user):
    token = secrets.token_urlsafe(32)
    store.add_session(digest(token), user, int(time.time()) + SESSION_DAYS * 86400)
    return token


def who(token):
    """The signed-in user, or None."""
    return store.session_user(digest(token)) if token else None


# ---------- profile ----------
DETAILS = {"role": 80, "phone": 20, "company": 120, "industry": 80, "gstin": 25, "city": 80, "state": 60, "website": 120}


def save_profile(user, data):
    """Saves the name and any of the details that were sent. All details are optional."""
    details = dict(user["details"])
    for key, longest in DETAILS.items():
        if key in data:
            details[key] = clean_name(data[key])[:longest]
    details["gstin"] = re.sub(r"[\s-]", "", details.get("gstin", "")).upper()
    if details["gstin"] and not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]", details["gstin"]):
        raise Refused("This GSTIN does not look right. It has 15 characters, such as 22AAAAA0000A1Z5.")
    if details.get("phone") and not (re.fullmatch(r"\+?[\d\s()-]+", details["phone"]) and 8 <= len(re.sub(r"\D", "", details["phone"])) <= 15):
        raise Refused("Enter a valid phone number.")
    if details.get("website") and not re.fullmatch(r"(https?://)?[^\s/:@]+\.[^\s/:@.]{2,}(/\S*)?", details["website"], re.I):
        raise Refused("Enter a valid website, such as example.com.")
    name = clean_name(data["name"]) if "name" in data else None
    if name == "":
        raise Refused("Enter your name.")
    changes = {"details": {k: v for k, v in details.items() if v}}
    if name:
        changes["name"] = name
    store.change_user(user["id"], **changes)


def add_file(user, data):
    """Remembers a summary of an analysed file, never the file. The same file again replaces its earlier entry."""
    name, scope, kind = clean_name(data["name"])[:200], clean_name(data.get("scope"))[:40], data["kind"]
    numbers = [data[k] for k in ("size", "checked", "flagged", "high", "look")]
    if not name or kind not in ("payments", "companies") or any(type(n) is not int or not 0 <= n < 2**50 for n in numbers):
        raise ValueError("file")
    size, checked, flagged, high, look = numbers
    store.save_file(user["id"], name, size, kind=kind, scope=scope, checked=checked, flagged=flagged, high=high, look=look, at=int(time.time()))


def remove_file(user, data):
    if type(data["id"]) is not str:
        raise ValueError("id")
    store.remove_file(user["id"], data["id"])


def change_password(user, data, token):
    """Checks the current password, saves the new one and signs out every other device."""
    BY_EMAIL.check(user["email"])
    if not user["password"]:
        raise Refused("You sign in with Google, so there is no password to change.")
    if not matches(str(data.get("old") or "")[:128], user["password"]):
        raise Refused("Your current password is wrong.")
    store.change_user(user["id"], password=hash_password(good_password(data.get("password"), user["email"], user["name"])))
    store.end_sessions(user["id"], keep=digest(token))


def sign_out(token):
    if token:
        store.end_session(digest(token))


# ---------- Google ----------
def google_ready():
    """Google sign-in is off, and the sign-in page has no button for it, unless GOOGLE_SIGN_IN is set to on."""
    return bool(CLIENT_ID and CLIENT_SECRET and os.environ.get("GOOGLE_SIGN_IN") == "on")


def google_start(redirect):
    """The Google page to open, and the secret this browser must bring back."""
    state, nonce, verifier = (secrets.token_urlsafe(32) for _ in range(3))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    query = {"client_id": CLIENT_ID, "redirect_uri": redirect, "response_type": "code", "scope": "openid email profile", "state": state, "nonce": nonce, "code_challenge": challenge, "code_challenge_method": "S256", "prompt": "select_account"}
    return f"{GOOGLE_PAGE}?{urllib.parse.urlencode(query)}", f"{state}.{nonce}.{verifier}"


def google_finish(query, kept, redirect):
    """Checks Google's answer and returns a session token."""
    parts = (kept or "").split(".")
    if len(parts) != 3 or not hmac.compare_digest(parts[0].encode(), query.get("state", "").encode()):
        raise Refused("expired")
    if not query.get("code"):
        raise Refused("cancelled")
    form = {"code": query["code"], "client_id": CLIENT_ID, "client_secret": CLIENT_SECRET, "redirect_uri": redirect, "grant_type": "authorization_code", "code_verifier": parts[2]}
    try:
        with urllib.request.urlopen(GOOGLE_TOKEN, data=urllib.parse.urlencode(form).encode(), timeout=20) as response:
            token = json.loads(response.read())["id_token"]
        body = token.split(".")[1]      # it came straight from Google over HTTPS, so Google does not require a signature check
        info = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
        fine = (info["iss"] in ("https://accounts.google.com", "accounts.google.com") and info["aud"] == CLIENT_ID and int(info["exp"]) > time.time()
                and hmac.compare_digest(str(info.get("nonce", "")), parts[1]) and info.get("email_verified") in (True, "true"))
        person, email = str(info["sub"]), clean_email(info["email"])
    except urllib.error.HTTPError as error:
        print("Google sign-in error:", error.code, error.read()[:300], flush=True)
        raise Refused("google") from error
    except (OSError, ValueError, KeyError, IndexError, TypeError, Refused) as error:
        print("Google sign-in problem:", repr(error), flush=True)
        raise Refused("google") from error
    if not fine:
        raise Refused("google")
    user = store.find_user(google=person)
    if not user:
        user = store.find_user(email=email)
        if user:   # Google proves who owns the email. A password set earlier by someone else must stop working.
            store.change_user(user["id"], google=person, password=None)
            store.end_sessions(user["id"])
    if user:
        return start_session(user["id"])
    try:
        return start_session(store.add_user(email, clean_name(info.get("name")) or email.split("@")[0], google=person))
    except Duplicate:
        raise Refused("google") from None

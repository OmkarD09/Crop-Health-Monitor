"""Local accounts and opaque, revocable browser sessions."""
import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.database import connect

router = APIRouter(prefix="/api/auth", tags=["Accounts"])
COOKIE = "crop_session"
SESSION_SECONDS = 12 * 60 * 60
ORIGINS = {"http://127.0.0.1:5174", "http://localhost:5174",
           "http://127.0.0.1:8001", "http://localhost:8001"}
attempts = defaultdict(deque)
attempt_lock = threading.Lock()


def check_origin(request: Request):
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        if request.headers.get("origin") not in ORIGINS:
            raise HTTPException(403, "Open the app locally and try again.")


def throttle(request: Request):
    key = request.client.host if request.client else "local"
    now = time.monotonic()
    with attempt_lock:
        queue = attempts[key]
        while queue and queue[0] < now - 60:
            queue.popleft()
        if len(queue) >= 10:
            raise HTTPException(429, "Too many attempts. Wait one minute and try again.",
                                headers={"Retry-After": "60"})
        queue.append(now)


def password_hash(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    value = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt),
                           n=2**17, r=8, p=1, maxmem=256*1024*1024).hex()
    return f"scrypt$131072$8$1${salt}${value}"


DUMMY_HASH = password_hash(secrets.token_urlsafe(32))


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Credentials(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_]+$")
    password: str = Field(min_length=12, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize(cls, value):
        return value.lower()


class Registration(Credentials):
    display_name: str = Field(min_length=1, max_length=80)

    @field_validator("display_name")
    @classmethod
    def name(cls, value):
        if not value.strip():
            raise ValueError("Enter your name.")
        return value.strip()


class PreferencesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    preferred_language: Literal["en", "mr", "hi"] | None = None
    large_text: bool | None = None
    read_aloud: bool | None = None
    alerts_enabled: bool | None = None


def new_session(conn, user, request, response):
    old = request.cookies.get(COOKIE)
    if old:
        conn.execute("DELETE FROM sessions WHERE token_hash=%s", (token_hash(old),))
    conn.execute("DELETE FROM sessions WHERE expires_at <= now()")
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    conn.execute("""
        INSERT INTO sessions (token_hash, farmer_id, csrf_token, expires_at)
        VALUES (%s,%s,%s,now() + interval '12 hours')
    """, (token_hash(token), user["id"], csrf))
    # Loopback HTTP during development. HTTPS deployment must enable Secure.
    response.set_cookie(COOKIE, token, httponly=True, samesite="strict",
                        max_age=SESSION_SECONDS, path="/api")
    return {**user, "csrf_token": csrf}


def current_user(request: Request):
    token = request.cookies.get(COOKIE, "")
    if not token or len(token) > 128:
        raise HTTPException(401, "Please sign in to continue.")
    with connect(row_factory=dict_row) as conn:
        user = conn.execute("""
            SELECT f.id, f.username, f.display_name, f.preferred_language,
                   f.large_text, f.read_aloud, f.alerts_enabled, s.csrf_token
            FROM sessions s JOIN farmers f ON f.id=s.farmer_id
            WHERE s.token_hash=%s AND s.expires_at > now()
        """, (token_hash(token),)).fetchone()
    if not user:
        raise HTTPException(401, "Your session has ended. Please sign in again.")
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        if not hmac.compare_digest(request.headers.get("x-csrf-token", ""), user["csrf_token"]):
            raise HTTPException(403, "Refresh the page and try again.")
    return user


User = Annotated[dict, Depends(current_user)]


@router.post("/register", status_code=201, dependencies=[Depends(throttle)])
def register(data: Registration, request: Request, response: Response):
    hashed = password_hash(data.password)
    try:
        with connect(row_factory=dict_row) as conn:
            user = conn.execute("""
                INSERT INTO farmers (username,display_name,password_hash) VALUES (%s,%s,%s)
                RETURNING id,username,display_name,preferred_language,large_text,read_aloud,alerts_enabled
            """, (data.username, data.display_name, hashed)).fetchone()
            return new_session(conn, user, request, response)
    except UniqueViolation:
        raise HTTPException(409, "That username is already in use. Choose another.")


@router.post("/login", dependencies=[Depends(throttle)])
def login(data: Credentials, request: Request, response: Response):
    with connect(row_factory=dict_row) as conn:
        user = conn.execute("""
            SELECT id,username,display_name,preferred_language,large_text,read_aloud,alerts_enabled,password_hash
            FROM farmers WHERE username=%s
        """, (data.username,)).fetchone()
        stored = (user or {}).get("password_hash") or DUMMY_HASH
        valid = hmac.compare_digest(password_hash(data.password, stored.split("$")[4]), stored)
        if not user or not user["password_hash"] or not valid:
            raise HTTPException(401, "Username or password is incorrect.")
        del user["password_hash"]
        return new_session(conn, user, request, response)


@router.get("/me")
def me(user: User):
    return user


@router.patch("/preferences")
def update_preferences(data: PreferencesUpdate, user: User):
    updates = data.model_dump(exclude_none=True)
    if not updates:
        return {k: user[k] for k in ("id", "username", "display_name", "preferred_language", "large_text", "read_aloud", "alerts_enabled", "csrf_token")}
    clauses = []
    values = []
    for key in ("preferred_language", "large_text", "read_aloud", "alerts_enabled"):
        if key in updates:
            clauses.append(f"{key} = %s")
            values.append(updates[key])
    values.append(user["id"])
    with connect(row_factory=dict_row) as conn:
        row = conn.execute(
            f"""
            UPDATE farmers
            SET {", ".join(clauses)}
            WHERE id = %s
            RETURNING id, username, display_name, preferred_language, large_text, read_aloud, alerts_enabled
            """,
            values,
        ).fetchone()
    return {**row, "csrf_token": user["csrf_token"]}


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, user: User):
    with connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash=%s",
                     (token_hash(request.cookies[COOKIE]),))
    response.delete_cookie(COOKIE, path="/api", httponly=True, samesite="strict")

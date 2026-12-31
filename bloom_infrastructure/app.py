"""Bloom central identity, company directory, access control and collection."""

import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

HERE = Path(__file__).parent
REGISTRY = json.loads((HERE / "registry.json").read_text())
LOG = logging.getLogger("bloom")
NAME = r"^[a-zA-Z0-9_.-]{2,40}$"
ENTITY = r"^[A-Z0-9][A-Z0-9.-]{0,31}$"
MAX_BYTES = 4 * 1024 * 1024


@contextmanager
def db(path):
    con = sqlite3.connect(path, timeout=5)
    con.row_factory = sqlite3.Row
    try:
        with con:
            yield con
    finally:
        con.close()


def setup(path, demo):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with db(path) as con:
        con.executescript("""
          PRAGMA journal_mode=WAL;
          CREATE TABLE IF NOT EXISTS mode(demo INTEGER PRIMARY KEY);
          CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY, symbol TEXT UNIQUE,
             name TEXT NOT NULL, sector TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY, salt BLOB, digest BLOB, role TEXT);
          CREATE TABLE IF NOT EXISTS sessions(digest TEXT PRIMARY KEY, name TEXT, expires REAL);
          CREATE TABLE IF NOT EXISTS attempts(ip TEXT, at REAL);
          CREATE TABLE IF NOT EXISTS snapshots(module TEXT, scope TEXT, stamp TEXT, data TEXT,
              PRIMARY KEY(module,scope));
          CREATE TABLE IF NOT EXISTS audit(at TEXT, actor TEXT, module TEXT, action TEXT, changed INTEGER);
        """)
        row = con.execute("SELECT demo FROM mode").fetchone()
        if row and row[0] != int(demo):
            raise ValueError("Use a separate state directory for each data mode")
        if not row:
            con.execute("INSERT INTO mode VALUES(?)", (int(demo),))
            if demo:
                con.executemany(
                    "INSERT INTO companies VALUES (:id,:symbol,:name,:sector)",
                    json.loads((HERE / "companies.json").read_text()),
                )


def password_digest(password, salt):
    return hashlib.scrypt(
        password.encode(), salt=salt, n=2**15, r=8, p=2, maxmem=128 * 1024**2
    )


def put_user(path, name, password, role):
    if not re.fullmatch(NAME, name) or role not in ("admin", "editor", "reader"):
        raise ValueError("Use a valid username and role")
    if not 12 <= len(password) <= 240:
        raise ValueError("Password must contain 12 to 240 characters")
    salt = secrets.token_bytes(16)
    with db(path) as con:
        con.execute(
            "INSERT OR REPLACE INTO users VALUES(?,?,?,?)",
            (name, salt, password_digest(password, salt), role),
        )
        con.execute("DELETE FROM sessions WHERE name=?", (name,))


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def session(path, name):
    token = secrets.token_urlsafe(32)
    with db(path) as con:
        con.execute("DELETE FROM sessions WHERE expires<=?", (time.time(),))
        con.execute(
            "INSERT INTO sessions VALUES(?,?,?)",
            (digest(token), name, time.time() + 8 * 3600),
        )
    return token


def now():
    return datetime.now(timezone.utc).isoformat()


class Login(BaseModel):
    name: str = Field(pattern=NAME)
    password: str = Field(min_length=1, max_length=240)


class Company(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(pattern=ENTITY)
    symbol: str = Field(pattern=ENTITY)
    name: str = Field(min_length=1, max_length=100)
    sector: str = Field(min_length=1, max_length=60)


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    entity: str = Field(pattern=ENTITY)
    text: str = Field(min_length=1, max_length=1800)
    reply_to: str | None = Field(default=None, max_length=96)


def build(path, services, demo=False, client=None):
    setup(path, demo)
    app = FastAPI(title="Bloom Infrastructure", version="0.1.0", redoc_url=None)
    http = client or httpx.Client(timeout=4, trust_env=False)

    @app.middleware("http")
    async def headers(request: Request, call_next):
        if request.method == "POST":
            length = request.headers.get("content-length", "")
            if not length.isdigit() or int(length) > MAX_BYTES:
                return JSONResponse(
                    {"detail": "Send a body up to 4 MiB with Content-Length"}, 413
                )
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        if request.url.path == "/":
            response.headers["Content-Security-Policy"] = (
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                "object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
            )
        return response

    def user(authorization: str = Header("")):
        if authorization.startswith("Bearer "):
            with db(path) as con:
                row = con.execute(
                    """SELECT users.name,role FROM users JOIN sessions
                   ON sessions.name=users.name WHERE sessions.digest=? AND expires>?""",
                    (digest(authorization[7:]), time.time()),
                ).fetchone()
                if row:
                    return dict(row)
        raise HTTPException(401, "Sign in to continue")

    def require_editor(actor):
        if actor["role"] not in ("editor", "admin"):
            raise HTTPException(403, "Editor or admin required")

    def call(mid, endpoint, *, payload=None, params=None):
        if mid not in REGISTRY:
            raise HTTPException(404, "Unknown module")
        if mid not in services:
            raise HTTPException(503, f"Module {mid} is disabled")
        cfg = services[mid]
        try:
            response = http.request(
                "POST" if payload is not None else "GET",
                cfg["url"].rstrip("/") + endpoint,
                headers={"Authorization": "Bearer " + cfg["key"]},
                params=params,
                json=payload,
            )
            if response.status_code == 422:
                raise HTTPException(422, response.json()["detail"])
            if response.status_code in (401, 403):
                raise HTTPException(502, "Module credentials rejected")
            response.raise_for_status()
            result = response.json()
            if endpoint in ("/v1/view", "/healthz") and (
                result["module"] != mid
                or result["api"] != REGISTRY[mid]["api"]
                or result["demo"] != demo
            ):
                raise HTTPException(502, "Module identity, mode or API mismatch")
            return result
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            LOG.warning("Module %s request failed (%s)", mid, type(exc).__name__)
            raise HTTPException(503, f"Module {mid} unavailable") from exc

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(HERE / "static/index.html")

    @app.get("/terminal.js", include_in_schema=False)
    def terminal():
        """Load the optional, locally built Bloom Terminal bundle."""
        bundle = HERE / "static/terminal.js"
        if bundle.is_file():
            return FileResponse(bundle, media_type="text/javascript")
        return Response("// Core dashboard", media_type="text/javascript")

    app.mount("/static", StaticFiles(directory=HERE / "static"), name="static")

    @app.get("/healthz")
    def health():
        return {"api": 1, "product": "Bloom", "demo": demo}

    @app.post("/api/v1/login")
    def login(data: Login, request: Request):
        ip = request.client.host if request.client else "local"
        with db(path) as con:
            con.execute("DELETE FROM attempts WHERE at<?", (time.time() - 60,))
            if (
                con.execute(
                    "SELECT count(*) FROM attempts WHERE ip=?", (ip,)
                ).fetchone()[0]
                >= 10
            ):
                raise HTTPException(429, "Wait a minute and try again")
            con.execute("INSERT INTO attempts VALUES(?,?)", (ip, time.time()))
            row = con.execute(
                "SELECT * FROM users WHERE name=?", (data.name,)
            ).fetchone()
        check = password_digest(data.password, row["salt"] if row else bytes(16))
        if not row or not hmac.compare_digest(check, row["digest"]):
            raise HTTPException(401, "Invalid username or password")
        return {"token": session(path, data.name), "expires_in": 28800}

    @app.post("/api/v1/logout")
    def logout(authorization: str = Header(""), actor=Depends(user)):
        with db(path) as con:
            con.execute(
                "DELETE FROM sessions WHERE digest=?", (digest(authorization[7:]),)
            )
        return {"ok": True}

    @app.get("/api/v1/workspace")
    def workspace(actor=Depends(user)):
        with db(path) as con:
            companies = [
                dict(r) for r in con.execute("SELECT * FROM companies ORDER BY id")
            ]
        return {
            "modules": {k: dict(v, enabled=k in services) for k, v in REGISTRY.items()},
            "companies": companies,
            "demo": demo,
            "user": actor,
        }

    @app.post("/api/v1/companies")
    def company(data: Company, actor=Depends(user)):
        if actor["role"] != "admin":
            raise HTTPException(403, "Admin required")
        try:
            with db(path) as con:
                con.execute(
                    """INSERT INTO companies VALUES(:id,:symbol,:name,:sector)
                    ON CONFLICT(id) DO UPDATE SET symbol=excluded.symbol, name=excluded.name,
                    sector=excluded.sector""",
                    data.model_dump(),
                )
                con.execute(
                    "INSERT INTO audit VALUES(?,?,?,?,?)",
                    (now(), actor["name"], "00", "company " + data.id, 1),
                )
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "Symbol already registered") from exc
        return data

    @app.get("/api/v1/audit")
    def audit(actor=Depends(user)):
        if actor["role"] != "admin":
            raise HTTPException(403, "Admin required")
        with db(path) as con:
            return [
                dict(r)
                for r in con.execute(
                    "SELECT * FROM audit ORDER BY rowid DESC LIMIT 100"
                )
            ]

    @app.get("/api/v1/{mid}/schema")
    def schema(mid: str, actor=Depends(user)):
        return call(mid, "/v1/schema")

    @app.get("/api/v1/{mid}/view")
    def view(
        mid: str,
        entity: str | None = None,
        limit: int = 2000,
        offset: int = 0,
        actor=Depends(user),
    ):
        if entity and not re.fullmatch(ENTITY, entity):
            raise HTTPException(422, "Invalid company ID")
        params = {"limit": limit, "offset": offset}
        if entity:
            params["entity"] = entity
        cacheable = mid != "19" and not entity and offset == 0 and limit == 2000
        try:
            result = call(mid, "/v1/view", params=params)
        except HTTPException as exc:
            if exc.status_code != 503 or not cacheable or mid not in services:
                raise
            with db(path) as con:
                row = con.execute(
                    "SELECT * FROM snapshots WHERE module=? AND scope='all'", (mid,)
                ).fetchone()
            if row:
                return dict(json.loads(row["data"]), stale=True, cached_at=row["stamp"])
            raise
        if cacheable:
            with db(path) as con:
                con.execute(
                    """INSERT INTO snapshots VALUES(?,'all',?,?)
                           ON CONFLICT(module,scope) DO UPDATE SET stamp=excluded.stamp,
                           data=excluded.data WHERE snapshots.data<>excluded.data""",
                    (mid, now(), json.dumps(result, separators=(",", ":"))),
                )
        return dict(result, stale=False)

    def collect(mid, rows, actor):
        require_editor(actor)
        if not 1 <= len(rows) <= 5000:
            raise HTTPException(422, "Expected 1 to 5000 records")
        with db(path) as con:
            ids = {row[0] for row in con.execute("SELECT id FROM companies")}
        for row in rows:
            ref = row.get("entity")
            if mid == "09":
                if not isinstance(ref, str) or not re.fullmatch("[A-Z]{2}", ref):
                    raise HTTPException(422, "Use a two-letter country ID")
            elif not isinstance(ref, str) or ref not in ids:
                raise HTTPException(422, "Register this company ID first")
            if mid == "16" and (
                not isinstance(row.get("customer"), str) or row["customer"] not in ids
            ):
                raise HTTPException(422, "Register the customer first")
        call(mid, "/healthz")
        result = call(mid, "/v1/ingest", payload=rows)
        with db(path) as con:
            con.execute(
                "INSERT INTO audit VALUES(?,?,?,?,?)",
                (now(), actor["name"], mid, "ingest", result["changed"]),
            )
            if result["changed"]:
                con.execute("DELETE FROM snapshots WHERE module=?", (mid,))
        return result

    @app.post("/api/v1/{mid}/ingest")
    def ingest(mid: str, rows: list[dict], actor=Depends(user)):
        if mid == "19":
            raise HTTPException(403, "Use the authenticated messages endpoint")
        return collect(mid, rows, actor)

    @app.post("/api/v1/messages")
    def message(data: Message, actor=Depends(user)):
        item = dict(
            data.model_dump(),
            uid=secrets.token_hex(16),
            at=now(),
            author=actor["name"],
            source="Team",
        )
        collect("19", [item], actor)
        return item

    return app


def main():
    import uvicorn

    settings = json.loads(Path(os.environ["SETTINGS"]).read_text())
    app = build(os.environ["CENTRAL_DB"], settings["services"], settings["demo"])
    uvicorn.run(
        app,
        host=os.getenv("BIND", "127.0.0.1"),
        port=int(os.getenv("PORT", "8300")),
        access_log=False,
    )


if __name__ == "__main__":
    main()

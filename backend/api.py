# Read-only lookup API for call memory (Phase 4 step E).
# Serves what steps B-D saved; never writes session/turn rows. Phase 5 UI calls
# these addresses. Personas and document ingest live in app.api_routes.
# Run with: scripts\run_api.bat  (http://127.0.0.1:8000)

from __future__ import annotations

import json
import sqlite3

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.api_routes import router as extra_routes
from app.memory.session import normalize_user_id
from app.memory.store import MemoryStore

app = FastAPI(title="voice-agent memory")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(extra_routes)


def _store() -> MemoryStore:
    return MemoryStore()


def _user_from_header(x_vocari_user: str | None) -> str:
    return normalize_user_id(x_vocari_user)


def _session_for_user(
    session_id: str, user_id: str, after_turn_id: int | None = None
) -> dict:
    try:
        session = _store().get_session(session_id, after_turn_id=after_turn_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable") from None
    if session is None or session.get("user_id", "local") != user_id:
        raise HTTPException(status_code=404, detail="session not found")
    return session


@app.get("/api/health")
def health(x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User")) -> dict:
    user_id = _user_from_header(x_vocari_user)
    try:
        total = _store().count_sessions(user_id=user_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable") from None
    return {"status": "ok", "sessions": total}


@app.get("/api/sessions")
def list_sessions(
    limit: int = 50,
    x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User"),
) -> dict:
    user_id = _user_from_header(x_vocari_user)
    try:
        sessions = _store().list_sessions(
            limit=max(1, min(limit, 200)), user_id=user_id
        )
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable") from None
    return {"sessions": sessions}


@app.get("/api/sessions/{session_id}")
def get_session(
    session_id: str,
    after: int | None = None,
    x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User"),
) -> dict:
    # Phase 5: `after` returns only turns with id > after, so the live
    # transcript poll fetches small deltas instead of the whole session.
    user_id = _user_from_header(x_vocari_user)
    return _session_for_user(session_id, user_id, after_turn_id=after)


@app.get("/api/sessions/{session_id}/summary")
def get_summary(
    session_id: str,
    x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User"),
) -> dict:
    user_id = _user_from_header(x_vocari_user)
    session = _session_for_user(session_id, user_id)
    if not session.get("summary"):
        raise HTTPException(status_code=404, detail="summary not found")
    return {"session_id": session_id, "summary": session["summary"]}


@app.get("/api/sessions/{session_id}/metrics")
def get_metrics(
    session_id: str,
    x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User"),
) -> dict:
    user_id = _user_from_header(x_vocari_user)
    session = _session_for_user(session_id, user_id)
    if session.get("metrics") is None:
        raise HTTPException(status_code=404, detail="metrics not found")
    try:
        metrics = json.loads(session["metrics"])
    except (TypeError, ValueError):
        raise HTTPException(status_code=500, detail="metrics unreadable") from None
    return {"session_id": session_id, "metrics": metrics}


@app.delete("/api/sessions/{session_id}")
def delete_session(
    session_id: str,
    x_vocari_user: str | None = Header(default=None, alias="X-Vocari-User"),
) -> dict:
    user_id = _user_from_header(x_vocari_user)
    try:
        deleted = _store().delete_session(session_id, user_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable") from None
    if not deleted:
        raise HTTPException(status_code=404, detail="session not found")
    return {"session_id": session_id, "deleted": True}

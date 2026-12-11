# Read-only lookup API for call memory (Phase 4 step E).
# Serves what steps B-D saved; never writes. Phase 5 UI calls these same
# addresses. Run with: scripts\run_api.bat  (http://127.0.0.1:8000)

from __future__ import annotations

import json
import sqlite3

from fastapi import FastAPI, HTTPException

from app.memory.store import MemoryStore

app = FastAPI(title="voice-agent memory")


def _store() -> MemoryStore:
    return MemoryStore()


@app.get("/api/health")
def health() -> dict:
    try:
        total = _store().count_sessions()
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    return {"status": "ok", "sessions": total}


@app.get("/api/sessions")
def list_sessions(limit: int = 50) -> dict:
    try:
        sessions = _store().list_sessions(limit=max(1, min(limit, 200)))
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    return {"sessions": sessions}


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    return session


@app.get("/api/sessions/{session_id}/summary")
def get_summary(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None or not session.get("summary"):
        raise HTTPException(status_code=404, detail="summary not found")
    return {"session_id": session_id, "summary": session["summary"]}


@app.get("/api/sessions/{session_id}/metrics")
def get_metrics(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None or session.get("metrics") is None:
        raise HTTPException(status_code=404, detail="metrics not found")
    try:
        metrics = json.loads(session["metrics"])
    except (TypeError, ValueError):
        raise HTTPException(status_code=500, detail="metrics unreadable")
    return {"session_id": session_id, "metrics": metrics}

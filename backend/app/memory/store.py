# SQLite store for call memory: sessions and turns (Phase 4 step B).
# All methods block on disk IO: call them from worker threads, never the
# event loop. Each call opens its own connection, so threads never share one.

from __future__ import annotations

import os
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
SCHEMA_PATH = BACKEND_DIR / "app" / "memory" / "schema.sql"
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "memory.db"


def _utcnow_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def resolve_db_path() -> Path:
    load_dotenv(BACKEND_DIR / ".env", override=False)
    override = os.getenv("MEMORY_DB_PATH", "").strip()
    return Path(override) if override else DEFAULT_DB_PATH


@dataclass(frozen=True)
class Turn:
    id: int
    speaker: str
    text: str
    started_at: str
    latency_ms: int | None


class MemoryStore:
    def __init__(self, db_path: Path | None = None) -> None:
        self._db_path = db_path or resolve_db_path()

    @property
    def db_path(self) -> Path:
        return self._db_path

    def _connect(self) -> sqlite3.Connection:
        self._db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(self._db_path, timeout=30)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        return conn

    def ensure_schema(self) -> None:
        schema = SCHEMA_PATH.read_text(encoding="utf-8")
        conn = self._connect()
        try:
            conn.executescript(schema)
            cols = [
                row[1]
                for row in conn.execute("PRAGMA table_info(sessions)").fetchall()
            ]
            if "stats" not in cols:
                conn.execute("ALTER TABLE sessions ADD COLUMN stats TEXT")
            conn.commit()
        finally:
            conn.close()

    def create_session(self, session_id: str, persona_id: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "INSERT INTO sessions (id, persona_id, started_at) "
                "VALUES (?, ?, ?)",
                (session_id, persona_id, _utcnow_iso()),
            )
            conn.commit()
        finally:
            conn.close()

    def session_exists(self, session_id: str) -> bool:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT 1 FROM sessions WHERE id = ?", (session_id,)
            ).fetchone()
            return row is not None
        finally:
            conn.close()

    def latest_session(
        self, exclude_id: str | None = None
    ) -> tuple[str, str | None] | None:
        # Most recently started session, optionally skipping the live call.
        conn = self._connect()
        try:
            if exclude_id:
                row = conn.execute(
                    "SELECT id, summary FROM sessions WHERE id != ? "
                    "ORDER BY started_at DESC, rowid DESC LIMIT 1",
                    (exclude_id,),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT id, summary FROM sessions "
                    "ORDER BY started_at DESC, rowid DESC LIMIT 1"
                ).fetchone()
            return (row[0], row[1]) if row else None
        finally:
            conn.close()

    def append_turn(
        self,
        session_id: str,
        speaker: str,
        text: str,
        latency_ms: int | None = None,
    ) -> int:
        conn = self._connect()
        try:
            cursor = conn.execute(
                "INSERT INTO turns (session_id, speaker, text, started_at, latency_ms) "
                "VALUES (?, ?, ?, ?, ?)",
                (session_id, speaker, text, _utcnow_iso(), latency_ms),
            )
            conn.commit()
            return int(cursor.lastrowid or 0)
        finally:
            conn.close()

    def set_persona(self, session_id: str, persona_id: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE sessions SET persona_id = ? WHERE id = ?",
                (persona_id, session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def finish_session(self, session_id: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE sessions SET ended_at = ? WHERE id = ?",
                (_utcnow_iso(), session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def set_summary(self, session_id: str, summary: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE sessions SET summary = ? WHERE id = ?",
                (summary, session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def set_stats(self, session_id: str, stats_json: str) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE sessions SET stats = ? WHERE id = ?",
                (stats_json, session_id),
            )
            conn.commit()
        finally:
            conn.close()

    def get_turns(self, session_id: str) -> list[Turn]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT id, speaker, text, started_at, latency_ms FROM turns "
                "WHERE session_id = ? ORDER BY id",
                (session_id,),
            ).fetchall()
            return [Turn(*row) for row in rows]
        finally:
            conn.close()

    def turn_count(self, session_id: str) -> int:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT COUNT(*) FROM turns WHERE session_id = ?", (session_id,)
            ).fetchone()
            return int(row[0]) if row else 0
        finally:
            conn.close()

    def count_sessions(self) -> int:
        conn = self._connect()
        try:
            row = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()
            return int(row[0]) if row else 0
        finally:
            conn.close()

    def list_sessions(self, limit: int = 50) -> list[dict]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT s.id, s.persona_id, s.started_at, s.ended_at, "
                "s.summary IS NOT NULL, COUNT(t.id) FROM sessions s "
                "LEFT JOIN turns t ON t.session_id = s.id "
                "GROUP BY s.id ORDER BY s.started_at DESC, s.rowid DESC "
                "LIMIT ?",
                (limit,),
            ).fetchall()
            return [
                {
                    "id": row[0],
                    "persona_id": row[1],
                    "started_at": row[2],
                    "ended_at": row[3],
                    "has_summary": bool(row[4]),
                    "turn_count": int(row[5]),
                }
                for row in rows
            ]
        finally:
            conn.close()

    def get_session(self, session_id: str) -> dict | None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT id, persona_id, user_id, started_at, ended_at, "
                "recording_path, summary, stats FROM sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                return None
            turns = [
                {
                    "id": t.id,
                    "speaker": t.speaker,
                    "text": t.text,
                    "started_at": t.started_at,
                }
                for t in self.get_turns(session_id)
            ]
            return {
                "id": row[0],
                "persona_id": row[1],
                "user_id": row[2],
                "started_at": row[3],
                "ended_at": row[4],
                "recording_path": row[5],
                "summary": row[6],
                "metrics": row[7],
                "turns": turns,
            }
        finally:
            conn.close()

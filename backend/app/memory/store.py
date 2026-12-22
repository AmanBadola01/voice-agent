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
            if "user_id" not in cols:
                conn.execute(
                    "ALTER TABLE sessions ADD COLUMN user_id TEXT NOT NULL DEFAULT 'local'"
                )
            conn.commit()
        finally:
            conn.close()

    def create_session(
        self, session_id: str, persona_id: str, user_id: str = "local"
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "INSERT INTO sessions (id, persona_id, user_id, started_at) "
                "VALUES (?, ?, ?, ?)",
                (session_id, persona_id, user_id, _utcnow_iso()),
            )
            conn.commit()
        finally:
            conn.close()

    def delete_session(self, session_id: str, user_id: str) -> bool:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT 1 FROM sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            ).fetchone()
            if row is None:
                return False
            conn.execute("DELETE FROM turns WHERE session_id = ?", (session_id,))
            conn.execute(
                "DELETE FROM sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            )
            conn.commit()
            return True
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

    def session_belongs_to_user(self, session_id: str, user_id: str) -> bool:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT 1 FROM sessions WHERE id = ? AND user_id = ?",
                (session_id, user_id),
            ).fetchone()
            return row is not None
        finally:
            conn.close()

    def latest_session(
        self, exclude_id: str | None = None, user_id: str = "local"
    ) -> tuple[str, str | None] | None:
        # Most recently started session for this account, optionally skipping the live call.
        conn = self._connect()
        try:
            if exclude_id:
                row = conn.execute(
                    "SELECT id, summary FROM sessions WHERE id != ? AND user_id = ? "
                    "ORDER BY started_at DESC, rowid DESC LIMIT 1",
                    (exclude_id, user_id),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT id, summary FROM sessions WHERE user_id = ? "
                    "ORDER BY started_at DESC, rowid DESC LIMIT 1",
                    (user_id,),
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

    def save_turn_latency(
        self,
        turn_id: int,
        stt_to_llm_ms: int | None,
        llm_span_ms: int | None,
        llm_to_tts_ms: int | None,
        total_ms: int | None,
    ) -> None:
        # Phase 0: store one reply's per-stage gaps (all milliseconds).
        conn = self._connect()
        try:
            conn.execute(
                "INSERT OR REPLACE INTO turn_latency "
                "(turn_id, stt_to_llm_ms, llm_span_ms, llm_to_tts_ms, total_ms) "
                "VALUES (?, ?, ?, ?, ?)",
                (turn_id, stt_to_llm_ms, llm_span_ms, llm_to_tts_ms, total_ms),
            )
            conn.commit()
        finally:
            conn.close()

    def get_turn_latencies(self, session_id: str) -> list[dict]:
        # Phase 0: per-stage gaps for every measured reply in one call.
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT l.stt_to_llm_ms, l.llm_span_ms, l.llm_to_tts_ms, l.total_ms "
                "FROM turn_latency l JOIN turns t ON t.id = l.turn_id "
                "WHERE t.session_id = ? ORDER BY l.turn_id",
                (session_id,),
            ).fetchall()
            return [
                {
                    "stt_to_llm_ms": row[0],
                    "llm_span_ms": row[1],
                    "llm_to_tts_ms": row[2],
                    "total_ms": row[3],
                }
                for row in rows
            ]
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

    def get_turns(
        self, session_id: str, after_id: int | None = None
    ) -> list[Turn]:
        # Phase 5: after_id returns only turns with id > after_id (poll deltas).
        conn = self._connect()
        try:
            if after_id is None:
                rows = conn.execute(
                    "SELECT id, speaker, text, started_at, latency_ms FROM turns "
                    "WHERE session_id = ? ORDER BY id",
                    (session_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT id, speaker, text, started_at, latency_ms FROM turns "
                    "WHERE session_id = ? AND id > ? ORDER BY id",
                    (session_id, after_id),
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

    def count_sessions(self, user_id: str | None = None) -> int:
        conn = self._connect()
        try:
            if user_id:
                row = conn.execute(
                    "SELECT COUNT(*) FROM sessions WHERE user_id = ?", (user_id,)
                ).fetchone()
            else:
                row = conn.execute("SELECT COUNT(*) FROM sessions").fetchone()
            return int(row[0]) if row else 0
        finally:
            conn.close()

    def list_sessions(self, limit: int = 50, user_id: str = "local") -> list[dict]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT s.id, s.persona_id, s.started_at, s.ended_at, "
                "s.summary, s.summary IS NOT NULL, COUNT(t.id) FROM sessions s "
                "LEFT JOIN turns t ON t.session_id = s.id "
                "WHERE s.user_id = ? "
                "GROUP BY s.id ORDER BY s.started_at DESC, s.rowid DESC "
                "LIMIT ?",
                (user_id, limit),
            ).fetchall()
            return [
                {
                    "id": row[0],
                    "persona_id": row[1],
                    "started_at": row[2],
                    "ended_at": row[3],
                    "summary": row[4],
                    "has_summary": bool(row[5]),
                    "turn_count": int(row[6]),
                }
                for row in rows
            ]
        finally:
            conn.close()

    def get_session(
        self, session_id: str, after_turn_id: int | None = None
    ) -> dict | None:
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
                for t in self.get_turns(session_id, after_id=after_turn_id)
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

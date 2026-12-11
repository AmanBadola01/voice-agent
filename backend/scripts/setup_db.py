# Create the voice-agent SQLite database and tables (Phase 4 step A).
# Safe to re-run: creates only what is missing. No server, no secrets.

from __future__ import annotations

import os
import sqlite3
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
SCHEMA_PATH = BACKEND_DIR / "app" / "memory" / "schema.sql"
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "memory.db"


def _db_path() -> Path:
    load_dotenv(BACKEND_DIR / ".env", override=False)
    override = os.getenv("MEMORY_DB_PATH", "").strip()
    return Path(override) if override else DEFAULT_DB_PATH


def main() -> None:
    db_path = _db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    print("Database file:", db_path)
    schema = SCHEMA_PATH.read_text(encoding="utf-8")
    conn = sqlite3.connect(db_path, timeout=30)
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA foreign_keys=ON;")
        conn.executescript(schema)
        tables = [
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master "
                "WHERE type = 'table' AND name IN ('sessions', 'turns') "
                "ORDER BY 1"
            ).fetchall()
        ]
        conn.commit()
    finally:
        conn.close()
    print("Tables ready:", ", ".join(tables))
    if tables != ["sessions", "turns"]:
        raise SystemExit("Schema incomplete, expected sessions + turns.")
    print("Step A database check passed.")


if __name__ == "__main__":
    main()

# Verify Phase 4 step D: stats math and old-database migration run locally;
# the summary itself needs one real Groq call with your key (free tier).

from __future__ import annotations

import asyncio
import json
import sqlite3
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings  # noqa: E402
from app.memory.store import MemoryStore  # noqa: E402
from app.memory.summarize import compute_stats, summarize_session  # noqa: E402


def main() -> None:
    tmp = tempfile.TemporaryDirectory(
        prefix="voiceagent-summary-check", ignore_cleanup_errors=True
    )
    try:
        db_path = Path(tmp.name) / "check.db"

        # Old database without the stats column still migrates.
        conn = sqlite3.connect(db_path)
        conn.execute(
            "CREATE TABLE sessions (id TEXT PRIMARY KEY, "
            "persona_id TEXT, started_at TEXT, summary TEXT)"
        )
        conn.commit()
        conn.close()
        store = MemoryStore(db_path)
        store.ensure_schema()

        store.create_session("sum-1", "support")
        store.append_turn("sum-1", "user", "my bill is wrong")
        store.append_turn("sum-1", "assistant", "I will fix your bill")
        stats = compute_stats(store, "sum-1")
        assert stats["turns"] == 2, stats
        assert stats["user_turns"] == 1 and stats["assistant_turns"] == 1
        assert stats["user_chars"] == len("my bill is wrong")
        assert stats["duration_s"] is not None
        print("check_summary: stats + migration PASS", json.dumps(stats))

        # End to end with one live Groq call.
        settings = get_settings()
        asyncio.run(
            summarize_session(
                store,
                "sum-1",
                groq_api_key=settings.groq_api_key,
                groq_model=settings.groq_llm_model,
            )
        )
        conn = sqlite3.connect(db_path)
        row = conn.execute(
            "SELECT summary, stats FROM sessions WHERE id = 'sum-1'"
        ).fetchone()
        conn.close()
        assert row[0] and len(row[0]) > 20, row
        assert json.loads(row[1])["turns"] == 2, row
        print("check_summary: live summary PASS")
        print("summary text:", row[0][:300])
    finally:
        tmp.cleanup()


if __name__ == "__main__":
    main()

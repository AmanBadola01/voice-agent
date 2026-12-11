# Verify Phase 4 step C without a call: seed fake sessions in a throwaway
# database, then check resume notes, background notes, and id resolution.

from __future__ import annotations

import os
import sqlite3
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.memory.recall import build_background_note, build_resume_note  # noqa: E402
from app.memory.session import resolve_requested_session_id  # noqa: E402
from app.memory.store import MemoryStore  # noqa: E402


def main() -> None:
    with tempfile.TemporaryDirectory(prefix="voiceagent-recall-check") as tmp:
        store = MemoryStore(Path(tmp) / "check.db")
        store.ensure_schema()

        # Empty database: no history anywhere.
        assert build_resume_note(store, "missing") == ""
        assert build_background_note(store, "live") == ""
        assert store.latest_session("live") is None
        assert not store.session_exists("missing")

        # Seed one finished call with turns and a summary.
        store.create_session("old-call", "support")
        store.append_turn("old-call", "user", "my bill is wrong")
        store.append_turn("old-call", "assistant", "I will fix your bill")
        assert store.session_exists("old-call")
        conn = sqlite3.connect(Path(tmp) / "check.db")
        conn.execute(
            "UPDATE sessions SET summary = ? WHERE id = ?",
            ("billing dispute, promised fix", "old-call"),
        )
        conn.commit()
        conn.close()

        resume = build_resume_note(store, "old-call")
        assert "my bill is wrong" in resume and "I will fix" in resume, resume
        assert "continues a previous conversation" in resume

        background = build_background_note(store, "live-call")
        assert "billing dispute" in background, background
        assert "new conversation" in background

        # Summary missing: background falls back to recent turns.
        conn = sqlite3.connect(Path(tmp) / "check.db")
        conn.execute("UPDATE sessions SET summary = NULL WHERE id = 'old-call'")
        conn.commit()
        conn.close()
        fallback = build_background_note(store, "live-call")
        assert "my bill is wrong" in fallback, fallback

        # Resolver: body wins, env is fallback, blank means fresh.
        assert resolve_requested_session_id({"session_id": "abc"}) == "abc"
        assert resolve_requested_session_id({"sessionId": "xyz"}) == "xyz"
        assert resolve_requested_session_id({}) is None
        os.environ["RESUME_SESSION_ID"] = "from-env"
        try:
            assert resolve_requested_session_id({}) == "from-env"
            assert resolve_requested_session_id({"session_id": "abc"}) == "abc"
        finally:
            del os.environ["RESUME_SESSION_ID"]

        print("check_recall: PASS (resume + background + fallback + resolver)")


if __name__ == "__main__":
    main()

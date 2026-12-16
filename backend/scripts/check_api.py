# Verify Phase 4 step E: seed a throwaway database, then hit every lookup
# endpoint through FastAPI's test client and check the JSON.

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

tmp = tempfile.TemporaryDirectory(
    prefix="voiceagent-api-check", ignore_cleanup_errors=True
)
os.environ["MEMORY_DB_PATH"] = str(Path(tmp.name) / "api.db")

from fastapi.testclient import TestClient  # noqa: E402

from api import app  # noqa: E402
from app.memory.store import MemoryStore  # noqa: E402

LOCAL_HEADERS = {"X-Vocari-User": "local"}
OTHER_HEADERS = {"X-Vocari-User": "other@example.com"}


def main() -> None:
    try:
        store = MemoryStore(Path(tmp.name) / "api.db")
        store.ensure_schema()
        store.create_session("api-1", "sales", "local")
        store.append_turn("api-1", "user", "price please")
        store.append_turn("api-1", "assistant", "twenty dollars")
        store.set_summary("api-1", "Topics: pricing.")
        store.set_stats("api-1", '{"turns": 2}')
        store.create_session("api-2", "tech", "local")
        store.create_session("other-1", "support", "other@example.com")

        client = TestClient(app)
        health = client.get("/api/health", headers=LOCAL_HEADERS)
        assert health.status_code == 200 and health.json()["sessions"] == 2

        listing = client.get("/api/sessions", headers=LOCAL_HEADERS)
        assert listing.status_code == 200
        sessions = listing.json()["sessions"]
        assert [s["id"] for s in sessions] == ["api-2", "api-1"], sessions
        assert sessions[1]["turn_count"] == 2
        assert sessions[1]["has_summary"] is True
        assert sessions[0]["has_summary"] is False

        other_list = client.get("/api/sessions", headers=OTHER_HEADERS).json()["sessions"]
        assert [s["id"] for s in other_list] == ["other-1"]

        detail = client.get("/api/sessions/api-1", headers=LOCAL_HEADERS)
        assert detail.status_code == 200
        body = detail.json()
        assert body["persona_id"] == "sales"
        assert [t["text"] for t in body["turns"]] == [
            "price please",
            "twenty dollars",
        ]
        assert client.get("/api/sessions/other-1", headers=LOCAL_HEADERS).status_code == 404

        summary = client.get("/api/sessions/api-1/summary", headers=LOCAL_HEADERS)
        assert summary.status_code == 200 and "pricing" in summary.json()["summary"]
        assert client.get("/api/sessions/api-2/summary", headers=LOCAL_HEADERS).status_code == 404

        metrics = client.get("/api/sessions/api-1/metrics", headers=LOCAL_HEADERS)
        assert metrics.status_code == 200
        assert metrics.json()["metrics"] == {"turns": 2}
        assert client.get("/api/sessions/api-2/metrics", headers=LOCAL_HEADERS).status_code == 404
        assert client.get("/api/sessions/nope", headers=LOCAL_HEADERS).status_code == 404

        print(
            "check_api: PASS (health + per-user list + detail + summary + metrics + 404s)"
        )
    finally:
        tmp.cleanup()


if __name__ == "__main__":
    main()

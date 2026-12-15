# Verify the HTTP API: seed throwaway databases, then hit every endpoint
# through FastAPI's test client and check the JSON. The chat model call is
# stubbed so no API key or network is needed.

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

tmp = tempfile.TemporaryDirectory(
    prefix="voiceagent-api-check", ignore_cleanup_errors=True
)
os.environ["MEMORY_DB_PATH"] = str(Path(tmp.name) / "api.db")
os.environ["CHROMA_DIR"] = str(Path(tmp.name) / "chroma")
os.environ["RAG_DOCS_DIR"] = str(Path(tmp.name) / "documents")

from fastapi.testclient import TestClient  # noqa: E402

import api  # noqa: E402
from api import app  # noqa: E402
from app.memory.store import MemoryStore  # noqa: E402


def main() -> None:
    try:
        store = MemoryStore(Path(tmp.name) / "api.db")
        store.ensure_schema()
        store.create_session("api-1", "sales")
        store.append_turn("api-1", "user", "price please")
        store.append_turn("api-1", "assistant", "twenty dollars")
        store.set_summary("api-1", "Topics: pricing.")
        store.set_stats("api-1", '{"turns": 2}')
        store.create_session("api-2", "tech")

        client = TestClient(app)
        health = client.get("/api/health")
        assert health.status_code == 200 and health.json()["sessions"] == 2

        # Vite dev server must be allowed through CORS.
        cors = client.get(
            "/api/health", headers={"Origin": "http://localhost:5173"}
        )
        assert cors.headers.get("access-control-allow-origin") in (
            "http://localhost:5173",
            "*",
        ), dict(cors.headers)

        listing = client.get("/api/sessions")
        assert listing.status_code == 200
        sessions = listing.json()["sessions"]
        assert [s["id"] for s in sessions] == ["api-2", "api-1"], sessions
        assert sessions[1]["turn_count"] == 2
        assert sessions[1]["has_summary"] is True
        assert sessions[0]["has_summary"] is False

        detail = client.get("/api/sessions/api-1")
        assert detail.status_code == 200
        body = detail.json()
        assert body["persona_id"] == "sales"
        assert [t["text"] for t in body["turns"]] == [
            "price please",
            "twenty dollars",
        ]

        summary = client.get("/api/sessions/api-1/summary")
        assert summary.status_code == 200 and "pricing" in summary.json()["summary"]
        assert client.get("/api/sessions/api-2/summary").status_code == 404

        metrics = client.get("/api/sessions/api-1/metrics")
        assert metrics.status_code == 200
        assert metrics.json()["metrics"] == {"turns": 2}
        assert client.get("/api/sessions/api-2/metrics").status_code == 404
        assert client.get("/api/sessions/nope").status_code == 404

        # --- Phase 5: create / resume sessions ---
        created = client.post("/api/sessions", json={"persona_id": "tech"})
        assert created.status_code == 201, created.text
        fresh = created.json()
        assert len(fresh["session_id"]) == 12
        assert fresh["resumed"] is False and fresh["persona_id"] == "tech"
        assert (
            client.post(
                "/api/sessions", json={"persona_id": "nope"}
            ).status_code
            == 422
        )
        resumed = client.post(
            "/api/sessions", json={"resume_session_id": "api-1"}
        )
        assert resumed.status_code == 201
        assert resumed.json() == {
            "session_id": "api-1",
            "resumed": True,
            "persona_id": "sales",
        }
        store.set_persona("api-1", "tech")
        assert store.get_session("api-1")["persona_id"] == "tech"
        store.set_persona("api-1", "sales")  # leave the seed as found
        assert (
            client.post(
                "/api/sessions", json={"resume_session_id": "nope"}
            ).status_code
            == 404
        )

        # --- Phase 5: documents ---
        assert client.get("/api/documents").json() == {"documents": []}
        uploaded = client.post(
            "/api/documents",
            files={
                "file": (
                    "policy.txt",
                    b"Refunds take five business days.\n\nContact billing@example.com.",
                    "text/plain",
                )
            },
        )
        assert uploaded.status_code == 201, uploaded.text
        assert uploaded.json()["name"] == "policy.txt"
        assert uploaded.json()["chunks"] >= 1
        listed = client.get("/api/documents").json()["documents"]
        assert listed == [
            {"name": "policy.txt", "chunks": uploaded.json()["chunks"]}
        ], listed
        # Re-uploading replaces instead of duplicating.
        again = client.post(
            "/api/documents",
            files={"file": ("policy.txt", b"Refunds take one day.", "text/plain")},
        )
        assert again.status_code == 201
        assert client.get("/api/documents").json()["documents"] == [
            {"name": "policy.txt", "chunks": again.json()["chunks"]}
        ]
        assert (
            client.post(
                "/api/documents",
                files={
                    "file": ("evil.exe", b"x", "application/octet-stream")
                },
            ).status_code
            == 422
        )
        # Uploads went to the throwaway folder, never backend/documents/.
        assert (Path(tmp.name) / "documents" / "policy.txt").is_file()

        # --- Phase 5: typed chat (model stubbed, RAG live) ---
        seen: dict = {}

        async def fake_complete(**kwargs):
            seen.update(kwargs)
            return "canned reply"

        api._complete_chat = fake_complete
        api.get_settings = lambda: SimpleNamespace(  # noqa: E731
            gemini_api_key="test",
            gemini_model="test-model",
            rag_enabled=True,
        )
        chat = client.post(
            "/api/chat",
            json={"session_id": fresh["session_id"], "text": "refund time?"},
        )
        assert chat.status_code == 200, chat.text
        assert chat.json() == {
            "session_id": fresh["session_id"],
            "reply": "canned reply",
        }
        turns = store.get_turns(fresh["session_id"])
        assert [(t.speaker, t.text) for t in turns] == [
            ("user", "refund time?"),
            ("assistant", "canned reply"),
        ]
        assert "policy.txt" in seen["system"], seen["system"]
        assert seen["messages"][-1] == {
            "role": "user",
            "content": "refund time?",
        }
        assert (
            client.post(
                "/api/chat", json={"session_id": "nope", "text": "hi"}
            ).status_code
            == 404
        )
        assert (
            client.post(
                "/api/chat",
                json={"session_id": fresh["session_id"], "text": "  "},
            ).status_code
            == 422
        )

        print(
            "check_api: PASS (health + CORS + list + detail + summary + "
            "metrics + sessions + documents + chat + 404s/422s)"
        )
    finally:
        tmp.cleanup()


if __name__ == "__main__":
    main()

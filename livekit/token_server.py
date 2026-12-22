# Tiny token server for the browser UI (Phase 0-4, used by persona + memory calls).
# Mints a LiveKit room token carrying persona_id/session_id/user_id for the worker.
# Run with: uvicorn token_server:app --host 127.0.0.1 --port 8001

from __future__ import annotations

# Standard library first: env, paths, and token metadata payload.
import json
import os
from pathlib import Path

# Load livekit/.env next to this file before reading LiveKit keys.
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

load_dotenv(Path(__file__).resolve().parent / ".env")

# LiveKit server SDK mints the signed JWT the browser joins with.
from livekit import api  # noqa: E402

# One FastAPI app with a single token endpoint.
app = FastAPI(title="voice-agent livekit tokens")

# Let any local page (Vite UI, test_call.html) call this dev server.
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)


def _resolve_persona_id(persona_id: str | None, personaId: str | None, persona: str | None) -> str:
    # Pick the persona id from any key spelling, defaulting to general.
    for raw in (persona_id, personaId, persona):
        if raw and str(raw).strip():
            return str(raw).strip().lower()
    return "general"


def _resolve_user_id(user_id: str | None, userId: str | None, user: str | None) -> str | None:
    # Pick the user id from any key spelling; the worker normalizes it later.
    for raw in (user_id, userId, user):
        if raw and str(raw).strip():
            return str(raw).strip()
    return None


@app.get("/livekit/token")
def mint_token(
    room: str = "call",
    identity: str = "caller",
    persona_id: str | None = None,
    session_id: str | None = None,
    personaId: str | None = None,
    persona: str | None = None,
    user_id: str | None = None,
    userId: str | None = None,
    user: str | None = None,
) -> dict:
    # Build one join token; ids travel in metadata + attributes for the worker.
    resolved = _resolve_persona_id(persona_id, personaId, persona)
    resolved_user = _resolve_user_id(user_id, userId, user)
    metadata = json.dumps({"persona_id": resolved, "session_id": session_id, "user_id": resolved_user})
    # Attributes are plain strings so the worker can read ids without JSON parsing.
    attributes = {"persona_id": resolved, "session_id": session_id or "", "user_id": resolved_user or ""}
    # Sign the JWT with the LiveKit API key/secret from .env.
    token = (
        api.AccessToken(os.environ["LIVEKIT_API_KEY"], os.environ["LIVEKIT_API_SECRET"])
        .with_identity(identity)
        .with_metadata(metadata)
        .with_attributes(attributes)
        .with_grants(api.VideoGrants(room_join=True, room=room))
    )
    # Return the token plus the server URL and room the browser must join.
    return {
        "token": token.to_jwt(),
        "url": os.environ.get("LIVEKIT_URL", "ws://localhost:7880"),
        "room": room,
    }

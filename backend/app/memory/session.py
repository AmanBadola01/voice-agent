# Resolve which memory session a call belongs to (Phase 4 step C).
# Same road as personas: call request body first, .env fallback for the
# playground (Phase 5 UI will send the id in the body).

from __future__ import annotations

import os
from typing import Any

_SESSION_BODY_KEYS = ("session_id", "sessionId", "session")
_USER_BODY_KEYS = ("user_id", "userId", "user")
_SESSION_ENV_KEY = "RESUME_SESSION_ID"


def normalize_user_id(raw: str | None) -> str:
    value = (raw or "").strip().lower()
    return value if value else "local"


def resolve_requested_session_id(body: Any = None) -> str | None:
    if isinstance(body, dict):
        for key in _SESSION_BODY_KEYS:
            raw = body.get(key)
            if raw is not None and str(raw).strip():
                return str(raw).strip()
    from_env = os.getenv(_SESSION_ENV_KEY, "").strip()
    return from_env or None


def resolve_requested_user_id(body: Any = None) -> str:
    if isinstance(body, dict):
        for key in _USER_BODY_KEYS:
            raw = body.get(key)
            if raw is not None and str(raw).strip():
                return normalize_user_id(str(raw))
    return "local"

# Build the "what happened before" note for a new call (Phase 4 step C).
# Resume loads the same session's transcript; a fresh call carries only the
# latest summary (or recent turns until Step D writes summaries) as background.
# History stays bounded so replies stay fast.

from __future__ import annotations

from app.memory.store import MemoryStore

MAX_RESUME_TURNS = 12
MAX_BACKGROUND_TURNS = 6


def _format_turns(store: MemoryStore, session_id: str, limit: int) -> str:
    turns = store.get_turns(session_id)[-limit:]
    return "\n".join(f"{t.speaker}: {t.text}" for t in turns)


def build_resume_note(store: MemoryStore, session_id: str) -> str:
    transcript = _format_turns(store, session_id, MAX_RESUME_TURNS)
    if not transcript:
        return ""
    return (
        "This call continues a previous conversation. "
        "Here is its transcript so far:\n"
        f"{transcript}\n"
        "Continue naturally: greet briefly, then pick up where it left off."
    )


def build_background_note(
    store: MemoryStore, exclude_session_id: str, user_id: str = "local"
) -> str:
    latest = store.latest_session(exclude_session_id, user_id=user_id)
    if latest is None:
        return ""
    session_id, summary = latest
    if summary and summary.strip():
        return (
            "Background from the user's most recent call "
            f"(session {session_id}):\n{summary.strip()}\n"
            "Use it only if relevant; this is a new conversation."
        )
    transcript = _format_turns(store, session_id, MAX_BACKGROUND_TURNS)
    if not transcript:
        return ""
    return (
        "Background from the user's most recent call "
        f"(session {session_id}):\n{transcript}\n"
        "Use it only if relevant; this is a new conversation."
    )

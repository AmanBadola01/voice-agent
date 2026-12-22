"""Call memory: sessions, transcripts, recall (Phase 4)."""

from app.memory.store import MemoryStore, Turn

try:
    from app.memory.tap import TranscriptTap
except ImportError:
    # LiveKit track has no pipecat; taps stay unavailable there.
    TranscriptTap = None  # type: ignore[assignment]

__all__ = ["MemoryStore", "TranscriptTap", "Turn"]

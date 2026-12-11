# Verify Phase 4 step B without a microphone: drive the real TranscriptTap
# with real Pipecat frames into a throwaway database, then check the rows.

from __future__ import annotations

import asyncio
import sys
import tempfile
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from pipecat.frames.frames import (  # noqa: E402
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    LLMMessagesAppendFrame,
    LLMTextFrame,
    TranscriptionFrame,
)
from pipecat.processors.frame_processor import FrameDirection  # noqa: E402

from app.memory.store import MemoryStore  # noqa: E402
from app.memory.tap import TranscriptTap  # noqa: E402

SESSION_ID = "check-memory-1"


async def _noop_push(self, frame, direction=None):
    return None


async def main() -> None:
    with tempfile.TemporaryDirectory(prefix="voiceagent-memory-check") as tmp:
        store = MemoryStore(Path(tmp) / "check.db")
        store.ensure_schema()
        store.create_session(SESSION_ID, "support")
        tap = TranscriptTap(store, SESSION_ID, name="check")
        tap.push_frame = _noop_push.__get__(tap)  # type: ignore[method-assign]

        down = FrameDirection.DOWNSTREAM
        await tap.process_frame(TranscriptionFrame("hello bot", "u1", "t"), down)
        await tap.process_frame(TranscriptionFrame("   ", "u1", "t"), down)
        await tap.process_frame(LLMFullResponseStartFrame(), down)
        await tap.process_frame(LLMTextFrame("Hi "), down)
        await tap.process_frame(LLMTextFrame("there."), down)
        await tap.process_frame(LLMFullResponseEndFrame(), down)
        await tap.process_frame(
            LLMMessagesAppendFrame(
                messages=[
                    {"role": "user", "content": "typed hello"},
                    {"role": "developer", "content": "note (not saved)"},
                ],
                run_llm=True,
            ),
            down,
        )
        await tap.process_frame(LLMFullResponseStartFrame(), down)
        await tap.process_frame(LLMTextFrame("Unfinished "), down)
        await tap.flush()

        turns = store.get_turns(SESSION_ID)
        assert [(t.speaker, t.text) for t in turns] == [
            ("user", "hello bot"),
            ("assistant", "Hi there."),
            ("user", "typed hello"),
            ("assistant", "Unfinished"),
        ], turns
        assert store.turn_count(SESSION_ID) == 4
        store.finish_session(SESSION_ID)
        print("check_memory: PASS (voice + reply + typed chat + flushed partial)")


if __name__ == "__main__":
    asyncio.run(main())

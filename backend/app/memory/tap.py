# Observe pipeline frames and save each finished turn (Phase 4 step B).
# Three small taps share one store, each placed before the processor that
# consumes its frame type (aggregators swallow what they handle):
#   after transport input: typed chat (LLMMessagesAppendFrame)
#   after STT: spoken utterances (TranscriptionFrame, one per Groq segment)
#   after the LLM: replies (LLMTextFrame chunks between FullResponse start/end)
# Every frame passes through untouched. A failed write only logs a warning.

from __future__ import annotations

import asyncio

from loguru import logger
from pipecat.frames.frames import (
    Frame,
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    LLMMessagesAppendFrame,
    LLMTextFrame,
    TranscriptionFrame,
)
from pipecat.processors.aggregators.llm_context import standard_message_text
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from app.memory.store import MemoryStore


class TranscriptTap(FrameProcessor):
    def __init__(
        self,
        store: MemoryStore,
        session_id: str,
        *,
        name: str,
        watch: tuple[str, ...] = ("chat", "voice", "reply"),
    ) -> None:
        super().__init__()
        self._store = store
        self._session_id = session_id
        self._name = name
        self._watch = frozenset(watch)
        self._assistant_parts: list[str] = []

    async def _save(self, speaker: str, text: str) -> None:
        text = text.strip()
        if not text:
            return
        try:
            await asyncio.to_thread(
                self._store.append_turn, self._session_id, speaker, text
            )
        except Exception as exc:
            logger.warning("memory({}): turn not saved ({})", self._name, exc)
            return
        logger.info(
            "memory({}): {} turn saved ({} chars)", self._name, speaker, len(text)
        )

    async def _flush_assistant(self) -> None:
        if not self._assistant_parts:
            return
        text = "".join(self._assistant_parts)
        self._assistant_parts = []
        await self._save("assistant", text)

    async def flush(self) -> None:
        # Save any unfinished assistant reply (call before closing a session).
        await self._flush_assistant()

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if direction == FrameDirection.DOWNSTREAM:
            if "voice" in self._watch and isinstance(frame, TranscriptionFrame):
                await self._save("user", frame.text)
            elif "chat" in self._watch and isinstance(
                frame, LLMMessagesAppendFrame
            ):
                for message in frame.messages or []:
                    if isinstance(message, dict) and message.get("role") == "user":
                        await self._save("user", standard_message_text(message))
            elif "reply" in self._watch and isinstance(
                frame, LLMFullResponseStartFrame
            ):
                await self._flush_assistant()
            elif "reply" in self._watch and isinstance(frame, LLMTextFrame):
                self._assistant_parts.append(frame.text)
            elif "reply" in self._watch and isinstance(
                frame, LLMFullResponseEndFrame
            ):
                await self._flush_assistant()
        await self.push_frame(frame, direction)

# Observe pipeline frames and save each finished turn (Phase 4 step B).
# Four small taps share one store, each placed before the processor that
# consumes its frame type (aggregators swallow what they handle):
#   after transport input: typed chat (LLMMessagesAppendFrame)
#   after STT: spoken utterances (TranscriptionFrame, one per Groq segment)
#   after the LLM: replies (LLMTextFrame chunks between FullResponse start/end)
#   after TTS: first voice audio (OutputAudioRawFrame, Phase 0 stopwatch)
# Every frame passes through untouched. A failed write only logs a warning.
# Phase 0 latency: taps also tap a shared LatencyTracker (in-memory only);
# gaps are saved with the assistant turn and never block voice.
# Phase 4: taps enqueue turns into a shared TurnSaver instead of awaiting
# SQLite, so frames never wait on disk. Callers without a saver (older
# tests) still save directly, exactly as before.

from __future__ import annotations

import asyncio

from loguru import logger
from pipecat.frames.frames import (
    Frame,
    LLMFullResponseEndFrame,
    LLMFullResponseStartFrame,
    LLMMessagesAppendFrame,
    LLMTextFrame,
    OutputAudioRawFrame,
    TranscriptionFrame,
)
from pipecat.processors.aggregators.llm_context import standard_message_text
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from app.memory.latency import LatencyTracker
from app.memory.saver import TurnSaver
from app.memory.store import MemoryStore

_Gaps = tuple[int | None, int | None, int | None, int | None]


class TranscriptTap(FrameProcessor):
    def __init__(
        self,
        store: MemoryStore,
        session_id: str,
        *,
        name: str,
        watch: tuple[str, ...] = ("chat", "voice", "reply"),
        tracker: LatencyTracker | None = None,
        saver: TurnSaver | None = None,
    ) -> None:
        super().__init__()
        self._store = store
        self._session_id = session_id
        self._name = name
        self._watch = frozenset(watch)
        self._tracker = tracker
        self._saver = saver
        self._assistant_parts: list[str] = []

    async def _save(
        self, speaker: str, text: str, gaps: _Gaps | None = None
    ) -> int | None:
        text = text.strip()
        if not text:
            return None
        if self._saver is not None:
            # Hot path: enqueue and return at once; the worker writes later,
            # carrying the latency gaps with the turn so no id is needed back.
            self._saver.save_turn(self._session_id, speaker, text, gaps, self._name)
            return None
        try:
            turn_id = await asyncio.to_thread(
                self._store.append_turn, self._session_id, speaker, text
            )
        except Exception as exc:
            logger.warning("memory({}): turn not saved ({})", self._name, exc)
            return None
        logger.info(
            "memory({}): {} turn saved ({} chars)", self._name, speaker, len(text)
        )
        turn_id = int(turn_id)
        if gaps is not None:
            try:
                await asyncio.to_thread(
                    self._store.save_turn_latency, turn_id, *gaps
                )
            except Exception as exc:
                logger.warning(
                    "latency: turn {} gaps not saved ({})", turn_id, exc
                )
                return turn_id
            logger.info(
                "latency: turn {} stt->llm={}ms llm_span={}ms llm->tts={}ms total={}ms",
                turn_id,
                *gaps,
            )
        return turn_id

    async def _flush_assistant(self, turn: dict | None = None) -> None:
        if not self._assistant_parts:
            return
        text = "".join(self._assistant_parts)
        self._assistant_parts = []
        gaps: _Gaps | None = None
        if turn is not None and turn.get("stt_to_llm_ms") is not None:
            gaps = (
                turn.get("stt_to_llm_ms"),
                turn.get("llm_span_ms"),
                turn.get("llm_to_tts_ms"),
                turn.get("total_ms"),
            )
        # Greeting-style replies (no user mark) save the turn with no gaps.
        await self._save("assistant", text, gaps)

    async def flush(self) -> None:
        # Save any unfinished assistant reply (call before closing a session).
        await self._flush_assistant()

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if direction == FrameDirection.DOWNSTREAM:
            if "voice" in self._watch and isinstance(frame, TranscriptionFrame):
                if self._tracker is not None:
                    self._tracker.mark_user()
                await self._save("user", frame.text)
            elif "chat" in self._watch and isinstance(
                frame, LLMMessagesAppendFrame
            ):
                for message in frame.messages or []:
                    if isinstance(message, dict) and message.get("role") == "user":
                        if self._tracker is not None:
                            self._tracker.mark_user()
                        await self._save("user", standard_message_text(message))
            elif "reply" in self._watch and isinstance(
                frame, LLMFullResponseStartFrame
            ):
                await self._flush_assistant()
            elif "reply" in self._watch and isinstance(frame, LLMTextFrame):
                if self._tracker is not None:
                    self._tracker.mark_llm_first()
                self._assistant_parts.append(frame.text)
            elif "reply" in self._watch and isinstance(
                frame, LLMFullResponseEndFrame
            ):
                turn = (
                    self._tracker.mark_llm_end()
                    if self._tracker is not None
                    else None
                )
                await self._flush_assistant(turn)
            elif "tts" in self._watch and isinstance(frame, OutputAudioRawFrame):
                if self._tracker is not None and self._tracker.mark_tts_first():
                    logger.info("latency: first voice audio marked")
        await self.push_frame(frame, direction)

# Inject retrieved document notes into each live turn (Phase 3 step D).
# Retrieval runs only when Chroma has chunks from user uploads (Agent attach / POST /api/documents).

from __future__ import annotations

import asyncio
import time
from pathlib import Path

from loguru import logger
from pipecat.frames.frames import Frame, LLMContextFrame
from pipecat.processors.aggregators.llm_context import LLMContext, standard_message_text
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from app.rag.store import RagHit, RagStore


class RagContextProcessor(FrameProcessor):
    """Append matching document notes to the context before the LLM answers.

    Sits between the user aggregator and the LLM. Every frame passes through
    untouched; only a downstream LLMContextFrame triggers retrieval, and the
    notes go into that frame's context (the same object the LLM reads).
    """

    def __init__(self, chroma_dir: str | Path | None, *, top_k: int = 3) -> None:
        super().__init__()
        self._chroma_dir = str(chroma_dir) if chroma_dir else None
        self._top_k = top_k

    def _store_with_chunks(self) -> RagStore | None:
        if not self._chroma_dir:
            return None
        try:
            store = RagStore(self._chroma_dir)
        except Exception as exc:
            logger.warning("RAG store unavailable: {}", exc)
            return None
        if store.count == 0:
            return None
        return store

    @staticmethod
    def _latest_user_text(context: LLMContext) -> str:
        for message in reversed(context.get_messages()):
            if isinstance(message, dict) and message.get("role") == "user":
                return standard_message_text(message)
        return ""

    @staticmethod
    def _build_note(hits: list[RagHit]) -> str:
        lines = ["Document notes that may answer the user's question:"]
        for hit in hits:
            lines.append(f"- ({hit.source}, {hit.location}): {hit.text}")
        lines.append(
            "Use these notes if they answer the question; otherwise ignore them. "
            "When you use them, name the source out loud in a short phrase."
        )
        return "\n".join(lines)

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if (
            isinstance(frame, LLMContextFrame)
            and direction == FrameDirection.DOWNSTREAM
            and not frame.speculation
            and self._chroma_dir
        ):
            await self._inject(frame.context)
        await self.push_frame(frame, direction)

    async def _inject(self, context: LLMContext) -> None:
        # Retrieval must never break voice: any failure just skips the notes.
        store = self._store_with_chunks()
        if store is None:
            return
        try:
            question = self._latest_user_text(context)
            if not question.strip():
                return
            started = time.perf_counter()
            hits = await asyncio.to_thread(store.query, question, self._top_k)
            elapsed_ms = (time.perf_counter() - started) * 1000
            if not hits:
                return
            context.add_message({"role": "developer", "content": self._build_note(hits)})
            logger.info("RAG: {} chunk(s) in {:.0f}ms", len(hits), elapsed_ms)
        except Exception as exc:
            logger.warning("RAG retrieval failed, continuing without notes: {}", exc)

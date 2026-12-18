# Background diary writer: taps enqueue turns, one worker saves them (Phase 4).
# Frames never wait on disk IO; order is preserved (single FIFO worker) and
# hang-up drains the queue before the session closes, so nothing is lost.

from __future__ import annotations

import asyncio
from dataclasses import dataclass

from loguru import logger

from app.memory.store import MemoryStore


@dataclass(frozen=True, slots=True)
class _SaveJob:
    session_id: str
    speaker: str
    text: str
    gaps: tuple[int | None, int | None, int | None, int | None] | None
    source: str


class TurnSaver:
    """One FIFO queue + one worker per call; owns no connections itself."""

    def __init__(self, store: MemoryStore) -> None:
        self._store = store
        self._queue: asyncio.Queue[_SaveJob] = asyncio.Queue()
        self._worker: asyncio.Task | None = None

    def start(self) -> None:
        # Call once, from the call's event loop, before frames flow.
        if self._worker is None:
            self._worker = asyncio.create_task(self._run())
            logger.info("memory: background turn saver started")

    def save_turn(
        self,
        session_id: str,
        speaker: str,
        text: str,
        gaps: tuple[int | None, int | None, int | None, int | None] | None = None,
        source: str = "?",
    ) -> None:
        # Never blocks: the queue is unbounded, so put_nowait always succeeds.
        self._queue.put_nowait(_SaveJob(session_id, speaker, text, gaps, source))

    async def drain(self) -> None:
        # Wait until every queued turn is written (call at hang-up).
        await self._queue.join()

    async def stop(self) -> None:
        # Drain, then stop the worker. Safe to call even if never started.
        await self._queue.join()
        if self._worker is not None:
            self._worker.cancel()
            try:
                await self._worker
            except asyncio.CancelledError:
                pass
            self._worker = None
            logger.info("memory: background turn saver stopped")

    async def _run(self) -> None:
        while True:
            job = await self._queue.get()
            try:
                await self._write(job)
            finally:
                self._queue.task_done()

    async def _write(self, job: _SaveJob) -> None:
        try:
            turn_id = await asyncio.to_thread(
                self._store.append_turn, job.session_id, job.speaker, job.text
            )
        except Exception as exc:
            logger.warning("memory({}): turn not saved ({})", job.source, exc)
            return
        logger.info(
            "memory({}): {} turn saved ({} chars)",
            job.source,
            job.speaker,
            len(job.text),
        )
        if job.gaps is None:
            return
        turn_id = int(turn_id)
        try:
            await asyncio.to_thread(
                self._store.save_turn_latency, turn_id, *job.gaps
            )
        except Exception as exc:
            logger.warning("latency: turn {} gaps not saved ({})", turn_id, exc)
            return
        logger.info(
            "latency: turn {} stt->llm={}ms llm_span={}ms llm->tts={}ms total={}ms",
            turn_id,
            *job.gaps,
        )

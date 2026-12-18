# Per-turn latency stopwatch (Phase 0: observe only, never blocks voice).
# One LatencyTracker lives per call and is shared by the transcript taps.
# All methods only record in-memory timestamps, so they are safe to call
# from the event loop. Gaps are saved with the assistant turn.

from __future__ import annotations

import time


class LatencyTracker:
    """Record when each stage of a turn happens, in order.

    Marks arrive from the pipeline taps: user text -> first LLM token ->
    LLM done -> first TTS audio. Each finished reply produces one dict with
    millisecond gaps (None when a mark never arrived, e.g. the greeting).
    """

    def __init__(self) -> None:
        self._user_at: float | None = None
        self._llm_first_at: float | None = None
        self._llm_end_at: float | None = None
        self._tts_first_at: float | None = None
        self._generation = 0
        self._closed = True
        self.turns: list[dict] = []

    @staticmethod
    def _ms(start: float | None, end: float | None) -> int | None:
        if start is None or end is None:
            return None
        return max(0, int((end - start) * 1000))

    def mark_user(self) -> None:
        # A new user turn opens a fresh measurement window.
        self._generation += 1
        self._user_at = time.perf_counter()
        self._llm_first_at = None
        self._llm_end_at = None
        self._tts_first_at = None
        self._closed = False

    def mark_llm_first(self) -> None:
        if self._llm_first_at is None:
            self._llm_first_at = time.perf_counter()

    def mark_llm_end(self) -> dict:
        # Close the current reply exactly once; a repeated end frame
        # returns the same turn instead of double-counting it.
        if self._closed and self.turns:
            return self.turns[-1]
        if self._llm_end_at is None:
            self._llm_end_at = time.perf_counter()
        turn = {
            "stt_to_llm_ms": self._ms(self._user_at, self._llm_first_at),
            "llm_span_ms": self._ms(self._llm_first_at, self._llm_end_at),
            "llm_to_tts_ms": self._ms(self._llm_first_at, self._tts_first_at),
            "total_ms": self._ms(self._user_at, self._tts_first_at),
            "_gen": self._generation,
        }
        self.turns.append(turn)
        self._closed = True
        return turn

    def mark_tts_first(self) -> bool:
        # Record first TTS audio; True only the first time per turn.
        if self._tts_first_at is not None:
            return False
        self._tts_first_at = time.perf_counter()
        # First audio usually arrives before the reply closes (streaming),
        # so mark_llm_end already saw it. When it arrives late, backfill
        # this turn's gaps, but never another turn's.
        for turn in reversed(self.turns):
            if turn.get("_gen") != self._generation:
                continue
            if (
                turn.get("stt_to_llm_ms") is not None
                and turn.get("total_ms") is None
            ):
                turn["llm_to_tts_ms"] = self._ms(
                    self._llm_first_at, self._tts_first_at
                )
                turn["total_ms"] = self._ms(self._user_at, self._tts_first_at)
            break
        return True

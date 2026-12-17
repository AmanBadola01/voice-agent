# Rolling context window (Phase 2): the live LLM prompt holds the latest
# WINDOW_SIZE conversation messages plus one rolling "earlier in this call"
# note. Older turns fold into the note in the background; voice never waits.

from __future__ import annotations

import asyncio

import httpx
from loguru import logger
from pipecat.frames.frames import Frame, LLMContextFrame
from pipecat.processors.aggregators.llm_context import LLMContext, standard_message_text
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from app.memory.summarize import GROQ_CHAT_URL

# Word-for-word conversation kept per window; older turns fold into the note.
WINDOW_SIZE = 12

# Rolling note stays short so it can never bloat the prompt.
NOTE_MAX_CHARS = 500

_FOLD_SYSTEM = (
    "You maintain a running note of facts from a voice call. Merge the OLD "
    "NOTE with the NEW TURNS into one short note under 500 characters: names, "
    "numbers, decisions, open topics, and the most recent topic with any "
    "options or choices mentioned. Plain words, no bullets, no greeting. "
    "If nothing is worth keeping, reply with the old note unchanged."
)


async def _summarize_turns(
    transcript: str, *, previous: str, api_key: str, model: str
) -> str:
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            GROQ_CHAT_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": _FOLD_SYSTEM},
                    {
                        "role": "user",
                        "content": f"OLD NOTE:\n{previous or '(empty)'}\n\nNEW TURNS:\n{transcript}",
                    },
                ],
                "temperature": 0.0,
                "max_tokens": 200,
            },
        )
        response.raise_for_status()
        data = response.json()
    return str(data["choices"][0]["message"]["content"]).strip()


def _conversation_indexes(messages: list) -> list[int]:
    return [
        i
        for i, m in enumerate(messages)
        if isinstance(m, dict) and m.get("role") in ("user", "assistant")
    ]


class RollingWindow:
    """Fold old turns into one rolling note, twelve messages at a time."""

    def __init__(self, *, groq_api_key: str, groq_model: str) -> None:
        self._groq_api_key = groq_api_key
        self._groq_model = groq_model
        self._note_text = ""
        self._note_obj: dict | None = None
        self._fold_task: asyncio.Task | None = None

    def maybe_fold(self, context: LLMContext) -> None:
        # Launch one background fold when the window overflows; at most one
        # fold runs at a time, and voice never waits for it.
        messages = context.get_messages()
        idx = _conversation_indexes(messages)
        if len(idx) <= WINDOW_SIZE:
            return
        if self._fold_task is not None and not self._fold_task.done():
            return
        targets = [(i, messages[i]) for i in idx[:WINDOW_SIZE]]
        texts = [f"{m.get('role')}: {standard_message_text(m)}" for _, m in targets]
        self._fold_task = asyncio.create_task(self._fold(context, targets, texts))

    def _render_note(self) -> str:
        return (
            f"Earlier in this call: {self._note_text}\n"
            "Use these facts only if the user refers back to earlier details."
        )

    async def _fold(
        self, context: LLMContext, targets: list, texts: list[str]
    ) -> None:
        try:
            transcript = "\n".join(texts)
            folded = await _summarize_turns(
                transcript,
                previous=self._note_text,
                api_key=self._groq_api_key,
                model=self._groq_model,
            )
        except Exception as exc:
            # Never break or bloat the call: keep the turns and retry next turn.
            logger.warning("context: rolling fold failed, retrying next turn ({})", exc)
            return
        try:
            doomed = {id(obj) for _, obj in targets}
            messages = context.get_messages()
            messages[:] = [m for m in messages if id(m) not in doomed]
            self._note_text = folded[:NOTE_MAX_CHARS].strip()
            if self._note_obj is None:
                self._note_obj = {"role": "developer", "content": self._render_note()}
                messages = context.get_messages()
                pos = 0
                while (
                    pos < len(messages)
                    and isinstance(messages[pos], dict)
                    and messages[pos].get("role") == "developer"
                ):
                    pos += 1
                messages.insert(pos, self._note_obj)
            else:
                self._note_obj["content"] = self._render_note()
            logger.info(
                "context: folded {} turns into rolling note ({} chars)",
                len(targets),
                len(self._note_text),
            )
        except Exception as exc:
            logger.warning("context: rolling note update failed ({})", exc)


class RollingWindowProcessor(FrameProcessor):
    """Check the window on every turn; the fold itself runs in the background."""

    def __init__(self, window: RollingWindow) -> None:
        super().__init__()
        self._window = window

    async def process_frame(self, frame: Frame, direction: FrameDirection) -> None:
        await super().process_frame(frame, direction)
        if (
            isinstance(frame, LLMContextFrame)
            and direction == FrameDirection.DOWNSTREAM
            and not frame.speculation
        ):
            try:
                self._window.maybe_fold(frame.context)
            except Exception as exc:
                logger.warning("context: window check failed ({})", exc)
        await self.push_frame(frame, direction)

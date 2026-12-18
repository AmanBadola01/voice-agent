# Inject retrieved document notes into each live turn (Phase 3 step D).
# Retrieval runs only when Chroma has chunks from user uploads (Agent attach / POST /api/documents).
# Summary/overview questions get a whole-document digest (evenly-spaced excerpts),
# because semantic top-k matches boilerplate for those and can never cover a doc.

from __future__ import annotations

import asyncio
import re
import time
from pathlib import Path

from loguru import logger
from pipecat.frames.frames import Frame, LLMContextFrame
from pipecat.processors.aggregators.llm_context import LLMContext, standard_message_text
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor

from app.rag.store import RagHit, RagStore

# "Summarize the book" / "what is this story about" / "tell me about the PDF".
_SUMMARY_RE = re.compile(
    r"summar|overview|tl\s?;\s?dr|gist of"
    r"|what(?:'s| is)(?: this| that| the| my)? "
    r"(book|story|document|pdf|file|paper|article)s?( about| on)?\b"
    r"|tell me about (this|that|the|my) (book|story|document|pdf|file)"
    r"|describe (this|that|the|my) (book|story|document|pdf|file)"
    r"|what is (it|this|that) about",
    re.IGNORECASE,
)

# "What files do you have" / "can you access another PDF" / "list my documents".
_DOCS_RE = re.compile(
    r"\b(what|which|list|show)\b.{0,30}?"
    r"\b(documents|files|pdfs|uploads|attachments|attached|uploaded)\b"
    r"|can you (see|access|read|open)\b.{0,25}?"
    r"\b(documents?|files?|pdfs?|uploads?)\b"
    r"|\bdo you have\b.{0,25}?\b(documents?|files?|pdfs?|my file)\b",
    re.IGNORECASE,
)

# Whole-message small talk: greetings, thanks, farewells, bare acknowledgements.
# Phase 1: anchored full-match only, so "hi, tell me about the pdf" still
# searches while a bare "hi" skips the database entirely.
_SKIP_RE = re.compile(
    r"(hi+|hello+|hey+|yo|good\s*morning|good\s*afternoon|good\s*evening|"
    r"thanks?|thank\s*you|thx|bye+|good\s*bye|good\s*night|see\s*you|"
    r"ok|okay|yes+|yeah?|yep|yup|sure|no+|nope)\W*",
    re.IGNORECASE,
)

_DIGEST_CHARS = 1500


def _is_greeting(question: str) -> bool:
    return bool(_SKIP_RE.fullmatch(question.strip()))


def _is_too_short(question: str) -> bool:
    # Fragments with no question in them ("tell me"). Runs only after the
    # filename/summary/docs checks, so short real questions still search.
    if "?" in question:
        return False
    words = re.findall(r"[a-z0-9']+", question.lower())
    return len(words) < 3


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
        # Phase 1: one store per call, opened here instead of per turn.
        self._store: RagStore | None = None
        self._retry_at = 0.0
        # Phase 2: the current turn's RAG note, if any (old ones are replaced).
        self._note_objs: list = []
        if self._chroma_dir:
            self._store = self._try_open()

    def _try_open(self) -> RagStore | None:
        try:
            return RagStore(self._chroma_dir)
        except Exception as exc:
            logger.warning("RAG store unavailable: {}", exc)
            self._retry_at = time.monotonic() + 60
            return None

    def _store_ready(self) -> RagStore | None:
        # Reuse the call-long store; an empty index skips retrieval while a
        # failed open retries at most once a minute (never warn-spam per turn).
        if self._store is not None:
            try:
                if self._store.count == 0:
                    return None
            except Exception as exc:
                logger.warning("RAG store unreadable: {}", exc)
                self._store = None
                self._retry_at = time.monotonic() + 60
                return None
            return self._store
        if not self._chroma_dir or time.monotonic() < self._retry_at:
            return None
        self._store = self._try_open()
        if self._store is None:
            return None
        try:
            return self._store if self._store.count else None
        except Exception as exc:
            logger.warning("RAG store unreadable: {}", exc)
            self._store = None
            self._retry_at = time.monotonic() + 60
            return None

    def _clear_notes(self, context: LLMContext) -> None:
        # Phase 2: only the current turn's note may survive; drop the old one.
        if not self._note_objs:
            return
        doomed = {id(obj) for obj in self._note_objs}
        messages = context.get_messages()
        messages[:] = [m for m in messages if id(m) not in doomed]
        self._note_objs = []

    def _replace_note(self, context: LLMContext, note: dict) -> None:
        self._clear_notes(context)
        context.add_message(note)
        self._note_objs.append(note)

    @staticmethod
    def _latest_user_text(context: LLMContext) -> str:
        for message in reversed(context.get_messages()):
            if isinstance(message, dict) and message.get("role") == "user":
                return standard_message_text(message)
        return ""

    @staticmethod
    def _match_source(question: str, sources: list[str]) -> str | None:
        # The user names (or pastes) an attached file, e.g. "2_B_R_0_2_B-...pdf"
        # or "tell me about contract.pdf". Tolerates separator/case slips and
        # small typos (letter O for digit 0) via word-token containment.
        squashed = re.sub(r"[\s_\-]+", "", question.lower())
        for src in sources:
            flat = re.sub(r"[\s_\-]+", "", src.lower())
            stem = re.sub(r"[\s_\-]+", "", Path(src).stem.lower())
            if len(flat) > 8 and flat in squashed:
                return src
            if len(stem) > 8 and stem in squashed:
                return src
        lowered = question.lower()
        for src in sources:
            toks = [
                t for t in re.split(r"[^a-z0-9]+", src.lower()) if len(t) > 2
            ]
            if toks and all(t in lowered for t in toks):
                return src
        return None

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

    @staticmethod
    def _build_digest_note(hits: list[RagHit], source: str | None) -> str:
        if source:
            head = (
                f"The user asks about the attached file {source}. Answer ONLY "
                "from these excerpts from that file, shown in document order:"
            )
            tail = (
                f"Describe what {source} is about from the excerpts. Name the "
                "source out loud in one short phrase. Never claim you are unable to "
                "access the file."
            )
        else:
            head = (
                "The user attached document(s) and asks for a summary/overview. "
                "Summarize ONLY from these excerpts, which span the whole "
                "document from start to end, in order:"
            )
            tail = (
                "Keep the summary short and spoken-friendly, covering what the "
                "document is about. Name the source out loud in one short phrase."
            )
        lines = [head]
        for hit in hits:
            lines.append(f"- ({hit.source}, {hit.location}): {hit.text}")
        lines.append(tail)
        return "\n".join(lines)

    @staticmethod
    def _build_docs_note(docs: list[dict]) -> str:
        lines = [
            "The user asks which documents you can read. You CAN read these "
            "attached files (already ingested, quotes below are proof):"
        ]
        for doc in docs:
            lines.append(f"- {doc['file']} ({doc['chunks']} chunks)")
        lines.append(
            "Say you can read them and invite a question about any of them. "
            "Never claim you are unable to access files."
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
        try:
            question = self._latest_user_text(context)
            if not question.strip():
                return
            # Phase 1: greetings skip before touching the database at all.
            if _is_greeting(question):
                self._clear_notes(context)
                logger.debug("RAG skipped: greeting")
                return
            store = self._store_ready()
            if store is None:
                return
            started = time.perf_counter()
            sources = [d["file"] for d in store.list_sources()]
            matched = self._match_source(question, sources)
            if matched:
                hits = await asyncio.to_thread(
                    store.sample_digest, matched, _DIGEST_CHARS
                )
                if hits:
                    elapsed_ms = (time.perf_counter() - started) * 1000
                    self._replace_note(
                        context,
                        {
                            "role": "developer",
                            "content": self._build_digest_note(hits, matched),
                        },
                    )
                    logger.info(
                        "RAG digest for {} ({} excerpt(s), {} chars) in {:.0f}ms",
                        matched,
                        len(hits),
                        sum(len(h.text) for h in hits),
                        elapsed_ms,
                    )
                    return
            if _SUMMARY_RE.search(question):
                hits = await asyncio.to_thread(
                    store.sample_digest, None, _DIGEST_CHARS
                )
                if hits:
                    elapsed_ms = (time.perf_counter() - started) * 1000
                    self._replace_note(
                        context,
                        {
                            "role": "developer",
                            "content": self._build_digest_note(hits, None),
                        },
                    )
                    logger.info(
                        "RAG summary digest ({} excerpt(s), {} chars) in {:.0f}ms",
                        len(hits),
                        sum(len(h.text) for h in hits),
                        elapsed_ms,
                    )
                    return
            if _DOCS_RE.search(question):
                self._replace_note(
                    context,
                    {
                        "role": "developer",
                        "content": self._build_docs_note(store.list_sources()),
                    },
                )
                logger.info("RAG: attached-docs list ({} file(s))", len(sources))
                return
            # Phase 1: short fragments skip; only real questions pay for search.
            if _is_too_short(question):
                self._clear_notes(context)
                logger.debug("RAG skipped: short message")
                return
            hits = await asyncio.to_thread(store.query, question, self._top_k)
            elapsed_ms = (time.perf_counter() - started) * 1000
            if not hits:
                return
            self._replace_note(
                context,
                {"role": "developer", "content": self._build_note(hits)},
            )
            logger.info("RAG: {} chunk(s) in {:.0f}ms", len(hits), elapsed_ms)
        except Exception as exc:
            logger.warning("RAG retrieval failed, continuing without notes: {}", exc)

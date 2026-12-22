# LiveKit Agents worker for Phase 4 (call memory on the Phase 3 document loop).
# Run with: python agent.py dev (LiveKit room) or python agent.py console --text (terminal check).
# Providers switch via STT_PROVIDER / TTS_PROVIDER in .env with no code change.
# Missing keys fall back automatically with a warning so setup gaps never crash the worker.

from __future__ import annotations

# Standard library first: env, paths, room metadata parsing, and event tasks.
import asyncio
import json
import os
import re
import sys
import uuid
from pathlib import Path

# Load livekit/.env next to this file before reading any setting.
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")

# Reuse Pipecat-track personas until they move to a shared package.
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

# LiveKit runtime plus one plugin per voice job (ears, brain, mouth, pause detection).
from livekit import agents  # noqa: E402
from livekit.agents import Agent, AgentSession, llm  # noqa: E402
from livekit.agents.voice.room_io import RoomOptions, TextInputOptions  # noqa: E402
from livekit.plugins import cartesia, deepgram, google, openai, silero  # noqa: E402

# HTTP client for the Groq background model (rolling folds).
import httpx

# Persona prompts and voice names shared with the Pipecat track.
from app.personas import get_persona  # noqa: E402

# User id parsing shared with the Pipecat track (stdlib-only, always safe).
from app.memory.session import normalize_user_id  # noqa: E402

# Document index shared with the Pipecat track; missing chromadb only disables RAG.
try:
    from app.rag.store import RagStore  # noqa: E402
    _RAG_IMPORT_ERROR = ""
except Exception as exc:  # noqa: BLE001
    RagStore = None  # type: ignore[assignment]
    _RAG_IMPORT_ERROR = str(exc)

# Call memory shared with the Pipecat track; missing helpers only disable history.
try:
    from app.memory.recall import build_background_note, build_resume_note  # noqa: E402
    from app.memory.saver import TurnSaver  # noqa: E402
    from app.memory.store import MemoryStore  # noqa: E402
    from app.memory.summarize import GROQ_CHAT_URL, summarize_session  # noqa: E402
    _MEMORY_IMPORT_ERROR = ""
except Exception as exc:  # noqa: BLE001
    build_background_note = None  # type: ignore[assignment]
    build_resume_note = None  # type: ignore[assignment]
    TurnSaver = None  # type: ignore[assignment]
    MemoryStore = None  # type: ignore[assignment]
    GROQ_CHAT_URL = None  # type: ignore[assignment]
    summarize_session = None  # type: ignore[assignment]
    _MEMORY_IMPORT_ERROR = str(exc)

# Cap each spoken reply so answers stay short like the Pipecat track.
REPLY_MAX_TOKENS = 150
# Pause length that ends a turn, matching Pipecat trailing_silence_secs=0.4.
TURN_SILENCE_SECS = 0.4
# Longest wait after silence before the turn always closes.
TURN_MAX_WAIT_SECS = 1.0
# Groq speaks the OpenAI API shape, so the OpenAI plugin can drive it.
GROQ_BASE_URL = "https://api.groq.com/openai/v1"
# Kokoro-FastAPI ignores the model name but the OpenAI client requires one.
KOKORO_DEFAULT_MODEL = "kokoro"
# Kokoro needs no key but the OpenAI client requires a non-empty string.
KOKORO_DUMMY_KEY = "not-needed"
# Persona id keys accepted in room/participant metadata, mirroring Pipecat body keys.
_PERSONA_ID_KEYS = ("persona_id", "personaId", "persona")
# Per-persona Cartesia voice env vars; CARTESIA_VOICE stays the default fallback.
_CARTESIA_VOICE_ENV = {
    "support": "CARTESIA_VOICE_SUPPORT",
    "tech": "CARTESIA_VOICE_TECH",
    "sales": "CARTESIA_VOICE_SALES",
    "general": "CARTESIA_VOICE_GENERAL",
}
# Folders both tracks share: the document index lives under backend/data/chroma.
_LIVEKIT_DIR = Path(__file__).resolve().parent
_BACKEND_DIR = _LIVEKIT_DIR.parent / "backend"
# Chunks injected per content question when RAG_TOP_K is unset or invalid.
_RAG_DEFAULT_TOP_K = 2
# Excerpt budget for summary/filename digests, matching the Pipecat track.
_RAG_DIGEST_CHARS = 1500
# Session/user id keys accepted in room/participant metadata, mirroring Pipecat body keys.
_SESSION_ID_KEYS = ("session_id", "sessionId", "session")
_USER_ID_KEYS = ("user_id", "userId", "user")
# Resume fallback for local runs with no room data, mirroring the Pipecat default.
_SESSION_ENV_KEY = "RESUME_SESSION_ID"
# Rolling note mirrors app.memory.rolling (WINDOW_SIZE/NOTE_MAX_CHARS/_FOLD_SYSTEM);
# that module needs pipecat, so the LiveKit track keeps its own copy of the values.
_MEM_WINDOW_SIZE = 12
_MEM_NOTE_MAX_CHARS = 500
_MEM_FOLD_SYSTEM = (
    "You maintain a running note of facts from a voice call. Merge the OLD "
    "NOTE with the NEW TURNS into one short note under 500 characters: names, "
    "numbers, decisions, open topics, and the most recent topic with any "
    "options or choices mentioned. Plain words, no bullets, no greeting. "
    "If nothing is worth keeping, reply with the old note unchanged."
)
# Groq background model for folds + summaries, mirroring backend/app/config.py.
_GROQ_LLM_DEFAULT_MODEL = "openai/gpt-oss-120b"
# Hang-up summary tasks live here so they finish after disconnect.
_background_tasks: set[asyncio.Task] = set()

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

# Whole-message small talk only, so "hi, tell me about the pdf" still searches.
_SKIP_RE = re.compile(
    r"(hi+|hello+|hey+|yo|good\s*morning|good\s*afternoon|good\s*evening|"
    r"thanks?|thank\s*you|thx|bye+|good\s*bye|good\s*night|see\s*you|"
    r"ok|okay|yes+|yeah?|yep|yup|sure|no+|nope)\W*",
    re.IGNORECASE,
)


def _persona_id_from_metadata_text(raw: str) -> str:
    # Parse one JSON metadata blob and return its persona id (any key spelling) or "".
    if not raw:
        return ""
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return ""
    if not isinstance(data, dict):
        return ""
    for key in _PERSONA_ID_KEYS:
        value = data.get(key) or ""
        if str(value).strip():
            return str(value).strip().lower()
    return ""


def _persona_id_from_participant(participant: object) -> str:
    # Read persona from one joined participant (token attributes first, then token metadata).
    attrs = getattr(participant, "attributes", None) or {}
    if isinstance(attrs, dict):
        for key in _PERSONA_ID_KEYS:
            if attrs.get(key) and str(attrs[key]).strip():
                return str(attrs[key]).strip().lower()
    return _persona_id_from_metadata_text(getattr(participant, "metadata", "") or "")


def _persona_id_from_job(ctx: agents.JobContext) -> str:
    # Resolve persona: room metadata, then joined participants, then PERSONA_ID env.
    room = getattr(ctx, "room", None)
    # Room metadata covers rooms created with {"persona_id": ...} up front.
    found = _persona_id_from_metadata_text(getattr(room, "metadata", "") or "")
    if found:
        return found
    # Participant metadata covers tokens minted by token_server.py after join.
    remote = getattr(room, "remote_participants", None) or {}
    # remote_participants is a dict of identity -> participant on current SDKs.
    members = remote.values() if hasattr(remote, "values") else remote
    try:
        for member in members:
            found = _persona_id_from_participant(member)
            if found:
                return found
    except TypeError:
        pass
    # Env default keeps local runs working with no room or participant data.
    return os.getenv("PERSONA_ID", "general").strip().lower() or "general"


def _cartesia_voice_for_persona(persona_id: str) -> str:
    # Return this persona's Cartesia voice id, falling back to the shared default.
    key = (persona_id or "general").strip().lower()
    specific = os.getenv(_CARTESIA_VOICE_ENV.get(key, ""), "").strip()
    if specific:
        return specific
    return os.getenv("CARTESIA_VOICE", "").strip()


def _should_switch_persona(current_id: str, new_id: str) -> bool:
    # Return True only when the new persona is known and different from current.
    current = (current_id or "").strip().lower()
    new = (new_id or "").strip().lower()
    if not new or new == current:
        return False
    return new in _CARTESIA_VOICE_ENV


def _room_has_participants(room: object) -> bool:
    # Return True when at least one remote participant has joined the room.
    remote = getattr(room, "remote_participants", None) or {}
    try:
        return len(remote) > 0
    except TypeError:
        return False


def _rag_enabled() -> bool:
    # Return False only for explicit off values; RAG stays on by default.
    return os.getenv("RAG_ENABLED", "1").strip().lower() not in ("0", "false", "no", "off")


def _rag_top_k() -> int:
    # Return chunks per question, defaulting to 2 when unset or invalid.
    try:
        return int(os.getenv("RAG_TOP_K", "").strip() or str(_RAG_DEFAULT_TOP_K))
    except ValueError:
        return _RAG_DEFAULT_TOP_K


def _rag_chroma_dir() -> str | None:
    # Resolve the shared index dir, honoring the kill-switch and relative paths.
    if not _rag_enabled():
        return None
    raw = os.getenv("CHROMA_DIR", "").strip()
    if not raw:
        return str(_BACKEND_DIR / "data" / "chroma")
    if os.path.isabs(raw):
        return raw
    return os.path.normpath(os.path.join(str(_LIVEKIT_DIR), raw))


def _open_rag_store(chroma_dir: str | None):
    # Open the shared index and log its size; None when off, empty-safe, or broken.
    if not chroma_dir:
        return None
    if RagStore is None:
        print(f"[livekit] RAG unavailable ({_RAG_IMPORT_ERROR}); run pip install -r requirements.txt", flush=True)
        return None
    try:
        store = RagStore(chroma_dir)
        n = store.count
    except Exception as exc:
        print(f"[livekit] RAG index unreadable ({exc}); voice continues without it", flush=True)
        return None
    if n == 0:
        print("[livekit] RAG idle — no documents yet; attach PDF/TXT/DOCX in the Agent console", flush=True)
    else:
        print(f"[livekit] RAG ready ({n} chunk(s) from user uploads)", flush=True)
    return store


def _is_greeting(question: str) -> bool:
    # Return True for whole-message small talk that must skip the index entirely.
    return bool(_SKIP_RE.fullmatch(question.strip()))


def _is_too_short(question: str) -> bool:
    # Return True for fragments with no question in them ("tell me").
    if "?" in question:
        return False
    words = re.findall(r"[a-z0-9']+", question.lower())
    return len(words) < 3


def _match_source(question: str, sources: list[str]) -> str | None:
    # Return the attached file the user names, tolerating case/separator slips.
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
        toks = [t for t in re.split(r"[^a-z0-9]+", src.lower()) if len(t) > 2]
        if toks and all(t in lowered for t in toks):
            return src
    return None


def _build_rag_note(hits) -> str:
    # Format top-k chunks as a developer note with a spoken cite instruction.
    lines = ["Document notes that may answer the user's question:"]
    for hit in hits:
        lines.append(f"- ({hit.source}, {hit.location}): {hit.text}")
    lines.append(
        "Use these notes if they answer the question; otherwise ignore them. "
        "When you use them, name the source out loud in a short phrase."
    )
    return "\n".join(lines)


def _build_digest_note(hits, source: str | None) -> str:
    # Format spanning excerpts as a summary-only note that names its source.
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


def _build_docs_note(docs: list[dict]) -> str:
    # Format the attached-files list as a note proving the bot can read them.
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


async def _retrieve_rag_note(store, question: str, top_k: int) -> str | None:
    # Return this turn's document note text, or None when nothing should inject.
    try:
        text = (question or "").strip()
        if not text or store is None:
            return None
        # Greetings skip before touching the index at all.
        if _is_greeting(text):
            return None
        if store.count == 0:
            return None
        sources = [d["file"] for d in await asyncio.to_thread(store.list_sources)]
        matched = _match_source(text, sources)
        if matched:
            hits = await asyncio.to_thread(store.sample_digest, matched, _RAG_DIGEST_CHARS)
            if hits:
                return _build_digest_note(hits, matched)
        if _SUMMARY_RE.search(text):
            hits = await asyncio.to_thread(store.sample_digest, None, _RAG_DIGEST_CHARS)
            if hits:
                return _build_digest_note(hits, None)
        if _DOCS_RE.search(text):
            docs = await asyncio.to_thread(store.list_sources)
            return _build_docs_note(docs)
        # Short fragments skip; only real questions pay for a semantic search.
        if _is_too_short(text):
            return None
        hits = await asyncio.to_thread(store.query, text, top_k)
        if not hits:
            return None
        return _build_rag_note(hits)
    except Exception as exc:
        print(f"[livekit] RAG retrieval skipped ({exc})", flush=True)
        return None


def _session_id_from_metadata_text(raw: str) -> str:
    # Parse one JSON metadata blob and return its session id (any key spelling) or "".
    if not raw:
        return ""
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return ""
    if not isinstance(data, dict):
        return ""
    for key in _SESSION_ID_KEYS:
        value = data.get(key) or ""
        if str(value).strip():
            return str(value).strip()
    return ""


def _user_id_from_metadata_text(raw: str) -> str:
    # Parse one JSON metadata blob and return its user id raw (job level normalizes).
    if not raw:
        return ""
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        return ""
    if not isinstance(data, dict):
        return ""
    for key in _USER_ID_KEYS:
        value = data.get(key) or ""
        if str(value).strip():
            return str(value).strip()
    return ""


def _session_id_from_participant(participant: object) -> str:
    # Read the session id from one joined participant (token attributes, then metadata).
    attrs = getattr(participant, "attributes", None) or {}
    if isinstance(attrs, dict):
        for key in _SESSION_ID_KEYS:
            if attrs.get(key) and str(attrs[key]).strip():
                return str(attrs[key]).strip()
    return _session_id_from_metadata_text(getattr(participant, "metadata", "") or "")


def _user_id_from_participant(participant: object) -> str:
    # Read the user id from one joined participant (token attributes, then metadata).
    attrs = getattr(participant, "attributes", None) or {}
    if isinstance(attrs, dict):
        for key in _USER_ID_KEYS:
            if attrs.get(key) and str(attrs[key]).strip():
                return str(attrs[key]).strip()
    return _user_id_from_metadata_text(getattr(participant, "metadata", "") or "")


def _iter_participants(ctx: agents.JobContext):
    # Yield every remote participant regardless of the SDK's container shape.
    room = getattr(ctx, "room", None)
    remote = getattr(room, "remote_participants", None) or {}
    members = remote.values() if hasattr(remote, "values") else remote
    try:
        for member in members:
            yield member
    except TypeError:
        return


def _session_id_from_job(ctx: agents.JobContext) -> str:
    # Resolve session: room metadata, then joined participants, then RESUME_SESSION_ID env.
    room = getattr(ctx, "room", None)
    # Room metadata covers rooms created with {"session_id": ...} up front.
    found = _session_id_from_metadata_text(getattr(room, "metadata", "") or "")
    if found:
        return found
    # Participant metadata covers tokens minted by token_server.py after join.
    for member in _iter_participants(ctx):
        found = _session_id_from_participant(member)
        if found:
            return found
    # Env default keeps local runs working with no room or participant data.
    return os.getenv(_SESSION_ENV_KEY, "").strip()


def _user_id_from_job(ctx: agents.JobContext) -> str:
    # Resolve user: room metadata, then joined participants, then "local" like Pipecat.
    room = getattr(ctx, "room", None)
    found = _user_id_from_metadata_text(getattr(room, "metadata", "") or "")
    if not found:
        for member in _iter_participants(ctx):
            found = _user_id_from_participant(member)
            if found:
                break
    return normalize_user_id(found)


def _memory_db_path() -> str:
    # Resolve the shared call database, honoring relative paths like CHROMA_DIR.
    raw = os.getenv("MEMORY_DB_PATH", "").strip()
    if not raw:
        return str(_BACKEND_DIR / "data" / "memory.db")
    if os.path.isabs(raw):
        return raw
    return os.path.normpath(os.path.join(str(_LIVEKIT_DIR), raw))


def _open_memory_store(db_path: str | None):
    # Open the shared call database; None when unavailable (voice continues).
    if MemoryStore is None:
        print(f"[livekit] memory unavailable ({_MEMORY_IMPORT_ERROR}); calls continue without history", flush=True)
        return None
    try:
        store = MemoryStore(Path(db_path) if db_path else None)
        store.ensure_schema()
    except Exception as exc:
        print(f"[livekit] memory database unreadable ({exc}); calls continue without history", flush=True)
        return None
    return store


def _groq_background_model() -> str:
    # Background model for folds + summaries, mirroring backend/app/config.py.
    return os.getenv("GROQ_LLM_MODEL", "").strip() or _GROQ_LLM_DEFAULT_MODEL


async def _open_memory_session(store, requested_id: str | None, user_id: str, persona_id: str) -> tuple[str, bool]:
    # Resume the requested call when it belongs to this user, create it when the
    # UI generated the id, else open a fresh one.
    resumed = False
    session_id = (requested_id or "").strip()
    if session_id and await asyncio.to_thread(store.session_belongs_to_user, session_id, user_id):
        resumed = True
    else:
        if session_id and await asyncio.to_thread(store.session_exists, session_id):
            print(f"[livekit] memory: session {session_id} belongs to another account, starting fresh", flush=True)
            session_id = uuid.uuid4().hex[:12]
        elif session_id and re.fullmatch(r"[0-9a-f]{12}", session_id):
            print(f"[livekit] memory: session {session_id} created for the UI request", flush=True)
        else:
            if session_id:
                print(f"[livekit] memory: session id {session_id} not usable, starting fresh", flush=True)
            session_id = uuid.uuid4().hex[:12]
        await asyncio.to_thread(store.create_session, session_id, persona_id, user_id)
    print(f"[livekit] memory: session {session_id} {'resumed' if resumed else 'opened'} (persona={persona_id}, user={user_id})", flush=True)
    return session_id, resumed


def _recall_note_for_call(store, session_id: str, user_id: str, resumed: bool) -> str:
    # Resume note for a continued call, background note for a new one, "" when empty.
    # Blocking: the worker calls it via to_thread so voice never waits on disk.
    try:
        if resumed:
            return build_resume_note(store, session_id)
        return build_background_note(store, session_id, user_id)
    except Exception as exc:
        print(f"[livekit] memory: history note skipped ({exc})", flush=True)
        return ""


def _history_has_conversation(chat_ctx: llm.ChatContext) -> bool:
    # True once history holds a real user/assistant turn (rejoins skip injection then).
    try:
        items = chat_ctx.messages()
    except Exception:
        return False
    return any(m.role in ("user", "assistant") for m in items)


def _commit_turn(item: object) -> tuple[str, str] | None:
    # Turn a committed conversation item into (speaker, text); None skips it.
    if not isinstance(item, llm.ChatMessage):
        return None
    if item.role not in ("user", "assistant"):
        return None
    try:
        text = (item.text_content or "").strip()
    except Exception:
        return None
    if not text:
        return None
    return (item.role, text)


def _save_conversation_item(ev: object, saver, session_id: str) -> bool:
    # Save one committed turn; returns True when a turn was queued.
    if saver is None or not session_id:
        return False
    try:
        item = ev.item  # type: ignore[attr-defined]
    except Exception:
        return False
    commit = _commit_turn(item)
    if commit is None:
        return False
    speaker, text = commit
    try:
        saver.save_turn(session_id, speaker, text, None, "livekit")
    except Exception as exc:
        print(f"[livekit] memory: turn not saved ({exc})", flush=True)
        return False
    return True


async def _summarize_fold(transcript: str, *, previous: str, api_key: str, model: str) -> str:
    # Merge the old note + old turns into one short note via the Groq background model.
    async with httpx.AsyncClient(timeout=30) as client:
        response = await client.post(
            GROQ_CHAT_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": _MEM_FOLD_SYSTEM},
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


class MemoryRoller:
    # Fold old turns into one rolling note, twelve messages at a time (Pipecat parity).

    def __init__(self, *, groq_api_key: str, groq_model: str) -> None:
        # Hold Groq credentials plus the rolling note text, id, and pending fold.
        self._groq_api_key = groq_api_key
        self._groq_model = groq_model
        self._note_text = ""
        self._note_id: str | None = None
        self._fold_task: asyncio.Task | None = None

    def maybe_fold(self, chat_ctx: llm.ChatContext) -> None:
        # Launch one background fold when the window overflows; voice never waits.
        if GROQ_CHAT_URL is None:
            return
        try:
            convo = [m for m in chat_ctx.messages() if m.role in ("user", "assistant")]
        except Exception:
            return
        if len(convo) <= _MEM_WINDOW_SIZE:
            return
        if self._fold_task is not None and not self._fold_task.done():
            return
        targets = convo[:_MEM_WINDOW_SIZE]
        try:
            texts = [f"{m.role}: {m.text_content}" for m in targets]
        except Exception:
            return
        try:
            self._fold_task = asyncio.create_task(self._fold(chat_ctx, targets, texts))
        except RuntimeError:
            return

    def _render_note(self) -> str:
        return (
            f"Earlier in this call: {self._note_text}\n"
            "Use these facts only if the user refers back to earlier details."
        )

    async def _fold(self, chat_ctx: llm.ChatContext, targets: list, texts: list[str]) -> None:
        try:
            transcript = "\n".join(texts)
            folded = await _summarize_fold(
                transcript,
                previous=self._note_text,
                api_key=self._groq_api_key,
                model=self._groq_model,
            )
        except Exception as exc:
            # Never break or bloat the call: keep the turns and retry next turn.
            print(f"[livekit] memory: rolling fold failed, retrying next turn ({exc})", flush=True)
            return
        try:
            doomed = {m.id for m in targets}
            for item_id in doomed:
                try:
                    chat_ctx.remove(item_id)
                except Exception:
                    pass
            self._note_text = folded[:_MEM_NOTE_MAX_CHARS].strip()
            if self._note_id is not None:
                try:
                    chat_ctx.remove(self._note_id)
                except Exception:
                    pass
            note = llm.ChatMessage(role="developer", content=[self._render_note()])
            items = chat_ctx.items
            pos = 0
            while pos < len(items) and getattr(items[pos], "role", "") in ("developer", "system"):
                pos += 1
            items.insert(pos, note)
            self._note_id = note.id
            print(f"[livekit] memory: folded {len(targets)} turns into rolling note ({len(self._note_text)} chars)", flush=True)
        except Exception as exc:
            print(f"[livekit] memory: rolling note update failed ({exc})", flush=True)


async def _close_memory_session(store, saver, session_id: str, *, groq_api_key: str, groq_model: str):
    # Drain queued turns, close the session, summarize in the background.
    # The saver keeps running for rejoins; returns the summary task (or None).
    try:
        if saver is not None:
            await saver.drain()
        if store is not None and session_id:
            await asyncio.to_thread(store.finish_session, session_id)
            print(f"[livekit] memory: session {session_id} closed", flush=True)
    except Exception as exc:
        print(f"[livekit] memory: session close failed ({exc})", flush=True)
    if store is None or not session_id or summarize_session is None:
        return None
    task = asyncio.create_task(
        summarize_session(store, session_id, groq_api_key=groq_api_key, groq_model=groq_model)
    )
    _background_tasks.add(task)
    task.add_done_callback(_background_tasks.discard)
    return task


class RagVoiceAgent(Agent):
    # Voice agent that injects retrieved document notes before each LLM reply.

    def __init__(self, *, instructions: str, rag_store=None, rag_top_k: int = 2) -> None:
        # Hold one call-long index handle plus the ids of injected notes.
        super().__init__(instructions=instructions)
        self._rag_store = rag_store
        self._rag_top_k = rag_top_k
        self._rag_note_ids: list[str] = []

    def _clear_rag_notes(self, turn_ctx: llm.ChatContext) -> None:
        # Drop last turn's document note so only the current one reaches the LLM.
        for note_id in self._rag_note_ids:
            try:
                turn_ctx.remove(note_id)
            except Exception:
                pass
        self._rag_note_ids = []

    async def on_user_turn_completed(self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage) -> None:
        # Replace last turn's document note with this turn's retrieved note, if any.
        self._clear_rag_notes(turn_ctx)
        try:
            question = (new_message.text_content or "").strip()
        except Exception:
            question = ""
        if not question:
            return
        note = await _retrieve_rag_note(self._rag_store, question, self._rag_top_k)
        if not note:
            return
        try:
            message = turn_ctx.add_message(role="developer", content=note)
            self._rag_note_ids.append(message.id)
        except Exception as exc:
            print(f"[livekit] RAG note not added ({exc})", flush=True)


async def _text_input_with_rag(sess, ev, rag_store=None, rag_top_k: int = 2) -> None:
    # Typed chat never fires on_user_turn_completed, so run the same RAG
    # lookup here and hand this reply the note as instructions.
    question = ev.text if ev is not None else ""
    note = await _retrieve_rag_note(rag_store, question, rag_top_k)
    async with sess._claim_user_turn():
        await sess.interrupt()
        if note:
            sess.generate_reply(user_input=ev.text, instructions=note)
        else:
            sess.generate_reply(user_input=ev.text)


async def _apply_persona_switch(agent_obj, session, state: dict, new_id: str, *, announce: bool = True) -> None:
    # Switch instructions + voice to the new persona and optionally speak a handover.
    if not _should_switch_persona(state.get("persona_id", ""), new_id):
        return
    new_persona = get_persona(new_id)
    try:
        await agent_obj.update_instructions(new_persona.system_prompt)
    except Exception as exc:
        print(f"[livekit] persona instructions not updated ({exc})", flush=True)
        return
    try:
        if isinstance(session.tts, cartesia.TTS):
            new_voice = _cartesia_voice_for_persona(new_persona.id)
            if new_voice:
                session.tts.update_options(voice=new_voice)
            else:
                print("[livekit] no Cartesia voice for persona, keeping current voice", flush=True)
        else:
            session.tts.update_options(voice=new_persona.kokoro_voice)
    except Exception as exc:
        print(f"[livekit] persona voice not updated ({exc})", flush=True)
    state["persona_id"] = new_persona.id
    print(f"[livekit] persona switched to {new_persona.id}", flush=True)
    if not announce:
        return
    try:
        await session.generate_reply(instructions=_switch_announcement(new_persona))
    except Exception as exc:
        print(f"[livekit] switch announcement skipped ({exc})", flush=True)


def _build_stt():
    # Build the ears: Deepgram streaming first, Groq Whisper fallback.
    use_groq = os.getenv("STT_PROVIDER", "deepgram").strip().lower() == "groq"
    deepgram_key = os.getenv("DEEPGRAM_API_KEY", "").strip()
    # Fall back when asked to or when no Deepgram key exists.
    if use_groq or not deepgram_key:
        if not use_groq:
            print("[livekit] no DEEPGRAM_API_KEY, falling back to Groq STT", flush=True)
        # Groq model name comes from env so it stays in sync with Pipecat.
        return openai.STT(
            model=os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
            base_url=GROQ_BASE_URL,
            api_key=os.getenv("GROQ_API_KEY", "").strip(),
            language="en",
        )
    # Nova-3 streams partial transcripts while the caller still speaks.
    return deepgram.STT(model="nova-3", api_key=deepgram_key)


def _build_llm():
    # Build the brain: Gemini with the same short-reply cap as Pipecat.
    return google.LLM(
        model=os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        max_output_tokens=REPLY_MAX_TOKENS,
    )


def _build_tts(persona_voice: str, persona_id: str = "general"):
    # Build the mouth: per-persona Cartesia streaming first, local Kokoro fallback.
    use_kokoro = os.getenv("TTS_PROVIDER", "cartesia").strip().lower() == "kokoro"
    cartesia_key = os.getenv("CARTESIA_API_KEY", "").strip()
    cartesia_voice = _cartesia_voice_for_persona(persona_id)
    # Fall back when asked to or when Cartesia key/voice is missing.
    if use_kokoro or not (cartesia_key and cartesia_voice):
        if not use_kokoro:
            print("[livekit] no Cartesia key/voice, falling back to Kokoro TTS", flush=True)
        # Kokoro-FastAPI is OpenAI-compatible and runs locally with no key.
        return openai.TTS(
            base_url=os.getenv("KOKORO_BASE_URL", "http://localhost:8880/v1"),
            api_key=KOKORO_DUMMY_KEY,
            voice=persona_voice,
            model=os.getenv("KOKORO_MODEL", KOKORO_DEFAULT_MODEL),
        )
    # Sonic starts audio in ~90ms while Gemini still writes.
    return cartesia.TTS(voice=cartesia_voice, api_key=cartesia_key)


def _build_vad():
    # Build pause detection: Silero tuned to the Pipecat 0.4s feel.
    return silero.VAD.load(min_silence_duration=TURN_SILENCE_SECS)


def _greeting_instruction(persona) -> str:
    # Ask Gemini to open in character without reading the preview line verbatim.
    return (
        f"You are {persona.display_name}. Greet the user in one short spoken sentence "
        f"in character, then ask how you can help. Topics you focus on: {persona.topics}."
    )


def _switch_announcement(persona) -> str:
    # Ask Gemini to announce a mid-call persona switch in one short in-character sentence.
    return (
        f"You are now {persona.display_name}. In one short spoken sentence, say you are "
        f"taking over and ask how you can help. Topics you focus on: {persona.topics}."
    )


async def entrypoint(ctx: agents.JobContext) -> None:
    # Run one LiveKit job: connect, listen, think, speak until the caller leaves.
    persona = get_persona(_persona_id_from_job(ctx))
    print(f"[livekit] job starting (persona={persona.id})", flush=True)
    # Open the shared document index once; empty or off means RAG stays silent.
    rag_store = _open_rag_store(_rag_chroma_dir())
    rag_top_k = _rag_top_k()
    # Open the shared call database once; None means this job keeps no history.
    mem_store = _open_memory_store(_memory_db_path())
    mem_saver = TurnSaver(mem_store) if mem_store is not None and TurnSaver is not None else None
    if mem_saver is not None:
        mem_saver.start()
    mem_roller = MemoryRoller(
        groq_api_key=os.getenv("GROQ_API_KEY", "").strip(),
        groq_model=_groq_background_model(),
    )
    # Mutable holder so room event handlers can track the memory session.
    mem_state = {"session_id": "", "user_id": "local", "open": False}
    # Join the LiveKit room before starting the voice pipeline.
    await ctx.connect()
    # One agent object holds persona instructions plus the per-turn RAG hook.
    agent_obj = RagVoiceAgent(instructions=persona.system_prompt, rag_store=rag_store, rag_top_k=rag_top_k)
    # One session owns ears + brain + mouth + pause detection for this call.
    session = AgentSession(
        stt=_build_stt(),
        llm=_build_llm(),
        tts=_build_tts(persona.kokoro_voice, persona.id),
        vad=_build_vad(),
        # Closest wait to Pipecat 0.4s trailing silence on this SDK.
        min_endpointing_delay=TURN_SILENCE_SECS,
        # Force the turn closed if silence runs long.
        max_endpointing_delay=TURN_MAX_WAIT_SECS,
    )
    # Mutable holder so room event handlers can track the active persona id.
    state = {"persona_id": persona.id}

    async def _apply_switch(new_id: str) -> None:
        # Switch persona on a room event and speak the one-line handover.
        await _apply_persona_switch(agent_obj, session, state, new_id)

    async def _reconcile_initial_persona() -> None:
        # Correct a persona missed at job start once the caller appears, before greeting.
        for _ in range(30):
            if _room_has_participants(ctx.room):
                found = _persona_id_from_job(ctx)
                if _should_switch_persona(state["persona_id"], found):
                    await _apply_persona_switch(agent_obj, session, state, found, announce=False)
                return
            await asyncio.sleep(0.1)

    def _on_participant_event(participant: object) -> None:
        # Switch persona when a (re)joined participant carries a different persona id.
        try:
            new_id = _persona_id_from_participant(participant)
        except Exception:
            return
        if new_id:
            asyncio.create_task(_apply_switch(new_id))

    def _on_attributes_changed(changed: object, participant: object) -> None:
        # Treat attribute updates like rejoins so live persona switches apply.
        _on_participant_event(participant)

    async def _inject_history_note(resumed: bool) -> None:
        # Add the recall note once, only when history holds no conversation yet.
        if mem_store is None or not mem_state["session_id"]:
            return
        try:
            history = session.history
        except Exception:
            return
        if _history_has_conversation(history):
            return
        note = await asyncio.to_thread(
            _recall_note_for_call, mem_store, mem_state["session_id"], mem_state["user_id"], resumed
        )
        if not note:
            return
        try:
            history.add_message(role="developer", content=note)
            print(f"[livekit] memory: history injected ({len(note)} chars)", flush=True)
        except Exception as exc:
            print(f"[livekit] memory: history note not added ({exc})", flush=True)

    async def _close_memory() -> None:
        # Close this call's memory session once (rejoins reopen it).
        if not mem_state["open"]:
            return
        mem_state["open"] = False
        await _close_memory_session(
            mem_store,
            mem_saver,
            mem_state["session_id"],
            groq_api_key=os.getenv("GROQ_API_KEY", "").strip(),
            groq_model=_groq_background_model(),
        )

    async def _ensure_memory_open() -> None:
        # Open or resume this call's memory session; later calls only switch to a
        # requested id when the open session is still empty (late join with resume id).
        if mem_store is None or mem_saver is None:
            return
        requested = _session_id_from_job(ctx)
        user_id = _user_id_from_job(ctx)
        if mem_state["open"] and requested == mem_state["session_id"] and user_id == mem_state["user_id"]:
            return
        if mem_state["open"]:
            try:
                belongs = await asyncio.to_thread(mem_store.session_belongs_to_user, requested, user_id) if requested else False
                empty = await asyncio.to_thread(mem_store.turn_count, mem_state["session_id"]) == 0
            except Exception:
                return
            if not (belongs and empty and user_id == mem_state["user_id"]):
                return
            await _close_memory()
        sid, resumed = await _open_memory_session(mem_store, requested or None, user_id, state["persona_id"])
        mem_state.update(session_id=sid, user_id=user_id, open=True)
        await _inject_history_note(resumed)

    def _on_memory_connected(participant: object) -> None:
        # Reopen the memory session when a caller (re)joins the room.
        try:
            asyncio.create_task(_ensure_memory_open())
        except RuntimeError:
            pass

    def _on_memory_disconnected(participant: object) -> None:
        # Close the memory session once the last caller leaves the room.
        try:
            if _room_has_participants(ctx.room):
                return
            asyncio.create_task(_close_memory())
        except RuntimeError:
            pass
        except Exception:
            return

    def _on_room_closed(reason: object) -> None:
        # Close the memory session when the worker leaves the room.
        try:
            asyncio.create_task(_close_memory())
        except RuntimeError:
            pass

    def _on_conversation_item(ev: object) -> None:
        # Save each committed turn and fold the window; voice never waits for either.
        try:
            if mem_state["open"]:
                _save_conversation_item(ev, mem_saver, mem_state["session_id"])
                try:
                    mem_roller.maybe_fold(session.history)
                except Exception as exc:
                    print(f"[livekit] memory: window check failed ({exc})", flush=True)
        except Exception as exc:
            print(f"[livekit] memory: conversation event skipped ({exc})", flush=True)

    # Watch for rejoins and attribute updates; a missing event API must not kill the call.
    try:
        ctx.room.on("participant_connected", _on_participant_event)
        ctx.room.on("participant_attributes_changed", _on_attributes_changed)
    except Exception as exc:
        print(f"[livekit] persona switch events unavailable ({exc})", flush=True)
    # Memory handlers reopen on (re)join and close on leave; missing API is not fatal.
    try:
        ctx.room.on("participant_connected", _on_memory_connected)
        ctx.room.on("participant_disconnected", _on_memory_disconnected)
        ctx.room.on("disconnected", _on_room_closed)
    except Exception as exc:
        print(f"[livekit] memory room events unavailable ({exc})", flush=True)
    try:
        session.on("conversation_item_added", _on_conversation_item)
    except Exception as exc:
        print(f"[livekit] memory transcript events unavailable ({exc})", flush=True)
    async def _on_typed_text(sess, ev) -> None:
        await _text_input_with_rag(sess, ev, rag_store=rag_store, rag_top_k=rag_top_k)

    # Start listening with this persona's system prompt as instructions.
    await session.start(
        room=ctx.room,
        agent=agent_obj,
        room_options=RoomOptions(text_input=TextInputOptions(text_input_cb=_on_typed_text)),
    )
    # Fix a persona missed by the job-start race so the greeting uses the right one.
    await _reconcile_initial_persona()
    persona = get_persona(state["persona_id"])
    # Open this call's memory session now that the persona is settled.
    await _ensure_memory_open()
    # Speak the greeting; a key or TTS outage must not kill the call.
    try:
        await session.generate_reply(instructions=_greeting_instruction(persona))
    except Exception as exc:
        print(f"[livekit] greeting skipped ({exc})", flush=True)


if __name__ == "__main__":
    # Launch the worker CLI (dev / console / start subcommands).
    agents.cli.run_app(agents.WorkerOptions(entrypoint_fnc=entrypoint))

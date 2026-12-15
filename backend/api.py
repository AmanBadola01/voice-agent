# HTTP API for the Phase 5 UI (Home page integration).
# Serves call memory, answers typed chat via Gemini + RAG, and ingests
# uploaded documents. Reads/writes backend/data/*. Run with:
# scripts\run_api.bat  (http://127.0.0.1:8000)

from __future__ import annotations

import asyncio
import json
import sqlite3
import time
import uuid
from pathlib import Path

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.config import get_rag_settings, get_settings
from app.memory.store import MemoryStore
from app.personas import DEFAULT_PERSONA_ID, get_persona, is_valid_persona_id
from app.rag.documents import SUPPORTED_SUFFIXES, DocChunk, load_chunks
from app.rag.store import RagStore

# Local Vite dev server (npm run dev). The UI never calls the API from
# anywhere else, so nothing else is allowed to.
VITE_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

# Gemini's OpenAI-compatible endpoint: same model name as the voice
# pipeline, reached through the already-installed openai package.
GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

# Past turns sent to the model with each typed message (bounded, like recall).
CHAT_HISTORY_TURNS = 12

MAX_CHAT_CHARS = 4000
MAX_UPLOAD_BYTES = 10 * 1024 * 1024

app = FastAPI(title="voice-agent")
app.add_middleware(
    CORSMiddleware,
    allow_origins=VITE_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _store() -> MemoryStore:
    return MemoryStore()


def _rag() -> RagStore:
    return RagStore(get_rag_settings().chroma_dir)


def _rag_note(question: str) -> str:
    # Same note shape as the voice pipeline's RagContextProcessor, minus
    # the "out loud" wording. Retrieval must never break chat.
    try:
        rag_settings = get_rag_settings()
        hits = RagStore(rag_settings.chroma_dir).query(
            question, rag_settings.top_k
        )
    except Exception:
        return ""
    if not hits:
        return ""
    lines = ["Document notes that may answer the user's question:"]
    lines += [f"- ({h.source}, {h.location}): {h.text}" for h in hits]
    lines.append(
        "Use these notes if they answer the question; otherwise ignore them. "
        "When you use them, name the source in a short phrase."
    )
    return "\n".join(lines)


def _ingest_chunks(dest: Path, chunks: list[DocChunk]) -> tuple[int, int]:
    # Blocking Chroma write; call from a worker thread. Returns
    # (chunks stored for this file, total chunks in the collection).
    rag = _rag()
    return rag.upsert_file(dest, chunks), rag.count


async def _complete_chat(
    *, api_key: str, model: str, system: str, messages: list[dict]
) -> str:
    from openai import AsyncOpenAI

    client = AsyncOpenAI(api_key=api_key, base_url=GEMINI_OPENAI_BASE_URL)
    try:
        response = await client.chat.completions.create(
            model=model,
            messages=[{"role": "system", "content": system}, *messages],
            temperature=0.7,
            max_tokens=300,
        )
    finally:
        await client.close()
    return (response.choices[0].message.content or "").strip()


class SessionCreate(BaseModel):
    persona_id: str | None = None
    resume_session_id: str | None = None


class ChatRequest(BaseModel):
    session_id: str
    text: str


@app.get("/api/health")
def health() -> dict:
    try:
        total = _store().count_sessions()
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    return {"status": "ok", "sessions": total}


@app.get("/api/sessions")
def list_sessions(limit: int = 50) -> dict:
    try:
        sessions = _store().list_sessions(limit=max(1, min(limit, 200)))
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    return {"sessions": sessions}


@app.post("/api/sessions", status_code=201)
def create_session(body: SessionCreate) -> dict:
    # Resume an existing session, or open a fresh one (uuid12, like the
    # voice pipeline). The UI calls this before typed chat and voice calls.
    store = _store()
    try:
        store.ensure_schema()
        if body.resume_session_id:
            sid = body.resume_session_id.strip()
            session = store.get_session(sid)
            if session is None:
                raise HTTPException(status_code=404, detail="session not found")
            return {
                "session_id": sid,
                "resumed": True,
                "persona_id": session["persona_id"],
            }
        persona_id = (body.persona_id or DEFAULT_PERSONA_ID).strip().lower()
        if not is_valid_persona_id(persona_id):
            raise HTTPException(
                status_code=422,
                detail="unknown persona_id; use one of support, tech, sales, general",
            )
        session_id = uuid.uuid4().hex[:12]
        store.create_session(session_id, persona_id)
        return {
            "session_id": session_id,
            "resumed": False,
            "persona_id": persona_id,
        }
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")


@app.post("/api/chat")
async def post_chat(body: ChatRequest) -> dict:
    # Typed chat without a voice call: same persona prompt, history, and
    # RAG notes as voice; both turns saved to the session.
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=422, detail="text must not be empty")
    if len(text) > MAX_CHAT_CHARS:
        raise HTTPException(
            status_code=422,
            detail=f"text too long (max {MAX_CHAT_CHARS} chars)",
        )
    store = _store()
    try:
        session = await asyncio.to_thread(
            store.get_session, body.session_id.strip()
        )
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    try:
        settings = get_settings()
    except ValueError as exc:
        raise HTTPException(status_code=500, detail=str(exc))
    history = await asyncio.to_thread(store.get_turns, session["id"])
    await asyncio.to_thread(store.append_turn, session["id"], "user", text)
    note = await asyncio.to_thread(_rag_note, text) if settings.rag_enabled else ""
    persona = get_persona(session["persona_id"])
    system = persona.system_prompt + (("\n\n" + note) if note else "")
    messages = [
        {
            "role": "user" if t.speaker == "user" else "assistant",
            "content": t.text,
        }
        for t in history[-CHAT_HISTORY_TURNS:]
    ]
    messages.append({"role": "user", "content": text})
    started = time.perf_counter()
    try:
        reply = await _complete_chat(
            api_key=settings.gemini_api_key,
            model=settings.gemini_model,
            system=system,
            messages=messages,
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502, detail=f"chat model unreachable: {exc}"
        )
    if not reply:
        raise HTTPException(
            status_code=502, detail="chat model returned an empty reply"
        )
    latency_ms = int((time.perf_counter() - started) * 1000)
    await asyncio.to_thread(
        store.append_turn, session["id"], "assistant", reply, latency_ms
    )
    return {"session_id": session["id"], "reply": reply}


@app.get("/api/documents")
def list_documents() -> dict:
    try:
        documents = _rag().list_sources()
    except Exception:
        raise HTTPException(status_code=500, detail="document store unreadable")
    return {"documents": documents}


@app.post("/api/documents", status_code=201)
async def upload_document(file: UploadFile) -> dict:
    # Save into backend/documents/ (same folder the CLI ingests) and index
    # at once, so voice and typed chat can quote the file right away.
    name = Path(file.filename or "").name
    suffix = Path(name).suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise HTTPException(
            status_code=422,
            detail=f"unsupported file type; use one of {', '.join(SUPPORTED_SUFFIXES)}",
        )
    data = await file.read()
    if not data:
        raise HTTPException(status_code=422, detail="file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=422, detail="file too large (max 10 MB)")
    docs_dir = Path(get_rag_settings().docs_dir)
    docs_dir.mkdir(parents=True, exist_ok=True)
    dest = docs_dir / name
    try:
        dest.write_bytes(data)
        chunks = await asyncio.to_thread(load_chunks, dest)
        stored, total = await asyncio.to_thread(_ingest_chunks, dest, chunks)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception:
        raise HTTPException(status_code=500, detail="document ingest failed")
    return {"name": name, "chunks": stored, "total_chunks": total}


@app.get("/api/sessions/{session_id}")
def get_session(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None:
        raise HTTPException(status_code=404, detail="session not found")
    return session


@app.get("/api/sessions/{session_id}/summary")
def get_summary(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None or not session.get("summary"):
        raise HTTPException(status_code=404, detail="summary not found")
    return {"session_id": session_id, "summary": session["summary"]}


@app.get("/api/sessions/{session_id}/metrics")
def get_metrics(session_id: str) -> dict:
    try:
        session = _store().get_session(session_id)
    except sqlite3.Error:
        raise HTTPException(status_code=500, detail="database unreadable")
    if session is None or session.get("metrics") is None:
        raise HTTPException(status_code=404, detail="metrics not found")
    try:
        metrics = json.loads(session["metrics"])
    except (TypeError, ValueError):
        raise HTTPException(status_code=500, detail="metrics unreadable")
    return {"session_id": session_id, "metrics": metrics}

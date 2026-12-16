# HTTP routes for personas, previews, and document ingest (additive to memory API).

from __future__ import annotations

import threading
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse

from app.config import get_rag_settings
from app.personas import get_persona, list_personas
from app.rag.documents import SUPPORTED_SUFFIXES, load_chunks
from app.rag.store import RagStore

router = APIRouter()
_ingest_lock = threading.Lock()
_MAX_UPLOAD_BYTES = 10 * 1024 * 1024


def _backend_dir() -> Path:
    return Path(__file__).resolve().parent.parent


def _open_rag() -> RagStore:
    settings = get_rag_settings()
    return RagStore(settings.chroma_dir)


@router.get("/api/personas")
def api_list_personas() -> dict:
    personas = []
    for p in list_personas():
        topics = [t.strip() for t in p.topics.split(",") if t.strip()]
        personas.append(
            {
                "id": p.id,
                "display_name": p.display_name,
                "description": p.description,
                "topics": topics,
                "kokoro_voice": p.kokoro_voice,
                "preview_line": p.preview_line,
            }
        )
    return {"personas": personas}


@router.get("/api/personas/{persona_id}/preview")
def api_persona_preview(persona_id: str):
    persona = get_persona(persona_id)
    path = _backend_dir() / "previews" / f"{persona.id}.wav"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="preview not found")
    return FileResponse(path, media_type="audio/wav", filename=f"{persona.id}.wav")


@router.get("/api/documents")
def api_list_documents() -> dict:
    try:
        store = _open_rag()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"document store unreadable: {exc}") from exc
    return {"documents": store.list_sources()}


@router.post("/api/documents")
async def api_upload_document(file: UploadFile = File(...)) -> dict:
    name = (file.filename or "upload").strip()
    suffix = Path(name).suffix.lower()
    if suffix not in SUPPORTED_SUFFIXES:
        raise HTTPException(
            status_code=400,
            detail=f"unsupported file type; use one of {', '.join(SUPPORTED_SUFFIXES)}",
        )
    data = await file.read()
    if len(data) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="file too large (max 10 MB)")
    settings = get_rag_settings()
    docs_dir = Path(settings.docs_dir)
    docs_dir.mkdir(parents=True, exist_ok=True)
    dest = docs_dir / Path(name).name
    with _ingest_lock:
        dest.write_bytes(data)
        try:
            chunks = load_chunks(dest)
            count = _open_rag().upsert_file(dest, chunks)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"ingest failed: {exc}") from exc
    return {"file": dest.name, "chunks": count}

@router.delete("/api/documents/{filename}")
def api_delete_document(filename: str) -> dict:
    name = Path(filename).name.strip()
    if not name or name in (".", ".."):
        raise HTTPException(status_code=400, detail="invalid file name")
    settings = get_rag_settings()
    docs_dir = Path(settings.docs_dir)
    dest = docs_dir / name
    with _ingest_lock:
        try:
            removed_chunks = _open_rag().delete_source(name)
        except Exception as exc:
            raise HTTPException(
                status_code=500, detail=f"document store unreadable: {exc}"
            ) from exc
        removed_file = False
        if dest.is_file():
            dest.unlink()
            removed_file = True
    if removed_chunks == 0 and not removed_file:
        raise HTTPException(status_code=404, detail="document not found")
    return {"file": name, "removed_chunks": removed_chunks, "removed_file": removed_file}

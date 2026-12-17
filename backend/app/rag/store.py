# ChromaDB store for document chunks (Phase 3 step B).

from __future__ import annotations

import threading
from dataclasses import dataclass
from pathlib import Path

import chromadb

from app.rag.documents import DocChunk

COLLECTION_NAME = "voice_docs"

# Phase 1: one shared client per folder per process. Opening a PersistentClient
# is slow; the client object is meant to stay open and be reused.
_CLIENTS = {}
_CLIENTS_LOCK = threading.Lock()


def _open_collection(chroma_dir: str):
    key = str(Path(chroma_dir).resolve())
    with _CLIENTS_LOCK:
        cached = _CLIENTS.get(key)
        if cached is None:
            cached = chromadb.PersistentClient(path=key).get_or_create_collection(
                name=COLLECTION_NAME
            )
            _CLIENTS[key] = cached
        return cached


@dataclass(frozen=True, slots=True)
class RagHit:
    text: str
    source: str
    location: str
    distance: float | None


def _spread_order(n: int) -> list[int]:
    # Progressive coverage of a document: first chunk, then evenly spaced
    # picks through to the last one, so a summary sees start, middle, end.
    if n <= 1:
        return [0]
    order = [0]
    stride = max(1, -(-(n - 1) // 7))  # ceil((n-1)/7): ~8 picks span any doc
    i = stride
    while i < n:
        order.append(i)
        i += stride
    if order[-1] != n - 1:
        order.append(n - 1)
    return order


class RagStore:
    def __init__(self, chroma_dir: str | Path) -> None:
        # Reuse the process-wide client for this folder (Phase 1: no reopen
        # per turn). Upload/delete routes share it too; all stay correct.
        self._collection = _open_collection(str(chroma_dir))
        self._sources_cache: list[dict] | None = None
        self._sources_count: int | None = None

    @property
    def count(self) -> int:
        return self._collection.count()

    def _invalidate_sources(self) -> None:
        self._sources_cache = None
        self._sources_count = None

    def upsert_file(self, path: str | Path, chunks: list[DocChunk]) -> int:
        # Store one file's chunks; re-ingesting the same file never duplicates.
        self._invalidate_sources()
        source = Path(path).name
        self._collection.delete(where={"source": source})
        if not chunks:
            return 0
        self._collection.upsert(
            ids=[f"{source}:{c.chunk_index}" for c in chunks],
            documents=[c.text for c in chunks],
            metadatas=[{"source": c.source, "location": c.location} for c in chunks],
        )
        return len(chunks)

    def delete_source(self, source: str) -> int:
        # Remove every chunk ingested from one file; returns how many went away.
        self._invalidate_sources()
        source = source.strip()
        if not source or self._collection.count() == 0:
            return 0
        rows = self._collection.get(where={"source": source})
        ids = rows.get("ids") or []
        if not ids:
            return 0
        self._collection.delete(ids=ids)
        return len(ids)

    def list_sources(self) -> list[dict]:
        """Return ingested file names with chunk counts."""
        # Phase 1: rescan only when the chunk count changed. Uploads and
        # deletes (even from another process) change the count, so they are
        # always picked up; repeat turns reuse the remembered listing.
        n = self._collection.count()
        if n == 0:
            self._sources_cache = []
            self._sources_count = 0
            return []
        if self._sources_cache is not None and self._sources_count == n:
            return [dict(row) for row in self._sources_cache]
        rows = self._collection.get(include=["metadatas"])
        metas = rows.get("metadatas") or []
        counts: dict[str, int] = {}
        for meta in metas:
            if not meta:
                continue
            source = str(meta.get("source") or "").strip()
            if source:
                counts[source] = counts.get(source, 0) + 1
        result = [{"file": name, "chunks": counts[name]} for name in sorted(counts)]
        self._sources_cache = result
        self._sources_count = n
        return [dict(row) for row in result]

    def query(self, question: str, top_k: int = 3) -> list[RagHit]:
        # Return the most matching chunks for a question (empty when nothing fits).
        if not question.strip() or top_k <= 0 or self._collection.count() == 0:
            return []
        res = self._collection.query(query_texts=[question], n_results=top_k)
        docs = res["documents"][0]
        metas = res["metadatas"][0]
        dists = res["distances"][0] if res.get("distances") else [None] * len(docs)
        return [
            RagHit(
                text=d,
                source=(m or {}).get("source", ""),
                location=(m or {}).get("location", ""),
                distance=dist,
            )
            for d, m, dist in zip(docs, metas, dists)
        ]

    def sample_digest(
        self, source: str | None = None, max_chars: int = 4000
    ) -> list[RagHit]:
        # Evenly-spaced excerpts spanning one (or every) document, in doc order.
        # Used for summary/overview questions, where semantic top-k matches
        # boilerplate ("downloaded from ...", "thank you for reading") instead
        # of story content and can never cover a whole document anyway.
        if self._collection.count() == 0:
            return []
        rows = self._collection.get(include=["documents", "metadatas"])
        ids = rows.get("ids") or []
        docs = rows.get("documents") or []
        metas = rows.get("metadatas") or []
        per_source: dict[str, list[tuple[int, RagHit]]] = {}
        for cid, doc, meta in zip(ids, docs, metas):
            meta = meta or {}
            src = str(meta.get("source") or "").strip()
            text = (doc or "").strip()
            if not src or not text:
                continue
            if source is not None and src != source:
                continue
            try:
                idx = int(str(cid).rsplit(":", 1)[1])
            except (ValueError, IndexError):
                idx = 0
            per_source.setdefault(src, []).append(
                (
                    idx,
                    RagHit(
                        text=text,
                        source=src,
                        location=str(meta.get("location") or ""),
                        distance=None,
                    ),
                )
            )
        if not per_source:
            return []
        ordered = {
            name: sorted(hits, key=lambda pair: pair[0])
            for name, hits in sorted(per_source.items())
        }
        plans = {name: _spread_order(len(hits)) for name, hits in ordered.items()}
        budget = max(500, int(max_chars))
        chosen: dict[str, list[tuple[int, RagHit]]] = {
            name: [] for name in ordered
        }
        used = 0
        progressed = True
        while progressed:
            progressed = False
            for name in ordered:
                plan = plans[name]
                if not plan:
                    continue
                pos = plan.pop(0)
                idx, hit = ordered[name][pos]
                if used + len(hit.text) > budget and used > 0:
                    continue
                chosen[name].append((idx, hit))
                used += len(hit.text)
                progressed = True
        out = [
            pair
            for name in sorted(chosen)
            for pair in sorted(chosen[name], key=lambda pair: pair[0])
        ]
        return [hit for _, hit in out]

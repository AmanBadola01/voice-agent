# ChromaDB store for document chunks (Phase 3 step B).

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import chromadb

from app.rag.documents import DocChunk

COLLECTION_NAME = "voice_docs"


@dataclass(frozen=True, slots=True)
class RagHit:
    text: str
    source: str
    location: str
    distance: float | None


class RagStore:
    def __init__(self, chroma_dir: str | Path) -> None:
        # Open (or create) the on-disk database; files load automatically on start.
        self._collection = chromadb.PersistentClient(
            path=str(chroma_dir)
        ).get_or_create_collection(name=COLLECTION_NAME)

    @property
    def count(self) -> int:
        return self._collection.count()

    def upsert_file(self, path: str | Path, chunks: list[DocChunk]) -> int:
        # Store one file's chunks; re-ingesting the same file never duplicates.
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
        if self._collection.count() == 0:
            return []
        rows = self._collection.get(include=["metadatas"])
        metas = rows.get("metadatas") or []
        counts: dict[str, int] = {}
        for meta in metas:
            if not meta:
                continue
            source = str(meta.get("source") or "").strip()
            if source:
                counts[source] = counts.get(source, 0) + 1
        return [{"file": name, "chunks": counts[name]} for name in sorted(counts)]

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

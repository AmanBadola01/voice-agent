# Optional dev utility: ingest files into ChromaDB for local RAG testing.
# Production UX: users attach files in the Agent console (POST /api/documents).
#
#   scripts\ingest_docs.bat path\to\file.pdf
#
# Do not drop seed policies in backend/documents/ for production.

from __future__ import annotations

import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_rag_settings  # noqa: E402
from app.rag.documents import SUPPORTED_SUFFIXES, load_chunks  # noqa: E402
from app.rag.store import RagStore  # noqa: E402


def _collect(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for raw in paths:
        p = Path(raw)
        if p.is_dir():
            for child in sorted(p.iterdir()):
                if child.suffix.lower() in SUPPORTED_SUFFIXES:
                    files.append(child)
        elif p.suffix.lower() in SUPPORTED_SUFFIXES:
            files.append(p)
    return files


def main(argv: list[str] | None = None) -> None:
    argv = list(argv or sys.argv[1:])
    settings = get_rag_settings()
    docs_dir = Path(settings.docs_dir)
    paths = argv if argv else [str(docs_dir)]
    files = _collect(paths)
    if not files:
        print(f"No supported files found under {paths}.")
        raise SystemExit(1)
    store = RagStore(settings.chroma_dir)
    total = 0
    for path in files:
        chunks = load_chunks(path)
        n = store.upsert_file(path, chunks)
        total += n
        print(f"  {path.name}: {n} chunk(s)")
    print(f"Ingested {len(files)} file(s), {total} chunk(s). Collection size: {store.count}")


if __name__ == "__main__":
    main()

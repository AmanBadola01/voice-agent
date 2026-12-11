# Ingest documents into ChromaDB for voice RAG (Phase 3 step C).
# Fully local: needs no API keys.
#
# Usage:
#   scripts\ingest_docs.bat            ingest backend/documents/
#   scripts\ingest_docs.bat path ...   ingest given files or folders

from __future__ import annotations

import sys
import time
from pathlib import Path

# Run from backend/ or backend/scripts/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_rag_settings  # noqa: E402
from app.rag.documents import SUPPORTED_SUFFIXES, load_chunks  # noqa: E402
from app.rag.store import RagStore  # noqa: E402


def _iter_files(paths: list[str], default_dir: Path) -> tuple[list[Path], list[Path]]:
    # Resolve CLI args (or the default folder) into supported + skipped files.
    roots = [Path(p) for p in paths] if paths else [default_dir]
    files: list[Path] = []
    skipped: list[Path] = []
    for root in roots:
        if root.is_file():
            candidates = [root]
        elif root.is_dir():
            candidates = sorted(p for p in root.iterdir() if p.is_file())
        else:
            print(f"! not found: {root}")
            continue
        for cand in candidates:
            if cand.suffix.lower() in SUPPORTED_SUFFIXES:
                files.append(cand)
            else:
                skipped.append(cand)
    return files, skipped


def main(argv: list[str]) -> int:
    settings = get_rag_settings()
    docs_dir = Path(settings.docs_dir)
    docs_dir.mkdir(parents=True, exist_ok=True)
    started = time.time()
    store = RagStore(settings.chroma_dir)

    files, skipped = _iter_files(argv, docs_dir)
    if not files:
        print(f"No documents found in {docs_dir}.")
        print("Drop PDF, TXT, or DOCX files there and run again.")
        return 0

    failed = 0
    total_chunks = 0
    for path in files:
        try:
            chunks = load_chunks(path)
            n = store.upsert_file(path, chunks)
            total_chunks += n
            print(f"{path.name}: {n} chunks")
        except Exception as exc:  # keep going; report at the end
            failed += 1
            print(f"{path.name}: ERROR {exc}")

    elapsed = time.time() - started
    print(
        f"Done: {len(files) - failed}/{len(files)} files, "
        f"{total_chunks} chunks, collection count {store.count}, "
        f"{elapsed:.1f}s."
    )
    if skipped:
        names = ", ".join(p.name for p in skipped)
        print(f"Skipped {len(skipped)} unsupported file(s): {names}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

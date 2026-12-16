# Delete-document check: removing a file drops its chunks so answers stop quoting it.
# Prints DELETE_DOCUMENT_OK; exits nonzero on any failure.
# Run from backend/ with the venv:
#   .venv/Scripts/python.exe scripts/check_delete_document.py

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

# Run from backend/ or backend/scripts/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import HTTPException  # noqa: E402

from app.api_routes import api_delete_document  # noqa: E402
from app.rag.documents import load_chunks  # noqa: E402
from app.rag.store import RagStore  # noqa: E402


def _seed(docs_dir: Path) -> tuple[Path, Path]:
    keep = docs_dir / "keep.txt"
    keep.write_text(
        "The office wifi password is correct-horse-battery.\n\nDoors lock at 9pm.\n",
        encoding="utf-8",
    )
    drop = docs_dir / "drop.txt"
    drop.write_text(
        "The cafeteria serves purple spaghetti on Fridays.\n\nPenguins prefer decaf.\n",
        encoding="utf-8",
    )
    return keep, drop


def main() -> int:
    workdir = Path(tempfile.mkdtemp(prefix="check_delete_doc_"))
    docs_dir = workdir / "documents"
    docs_dir.mkdir()
    os.environ["RAG_DOCS_DIR"] = str(docs_dir)
    os.environ["CHROMA_DIR"] = str(workdir / "chroma_db")
    keep, drop = _seed(docs_dir)

    store = RagStore(workdir / "chroma_db")
    for path in (keep, drop):
        chunks = load_chunks(path)
        assert chunks, f"no chunks from {path.name}"
        store.upsert_file(path, chunks)
    names = {d["file"] for d in store.list_sources()}
    assert names == {"keep.txt", "drop.txt"}, names
    print("1. two files ingested and listed: OK")

    result = api_delete_document("drop.txt")
    assert result["file"] == "drop.txt", result
    assert result["removed_chunks"] > 0, result
    assert result["removed_file"] is True, result
    assert not drop.exists(), "dropped file still on disk"
    assert keep.exists(), "kept file wrongly removed"
    print(f"2. delete reports {result['removed_chunks']} chunk(s) + file gone: OK")

    names = {d["file"] for d in store.list_sources()}
    assert names == {"keep.txt"}, names
    hits = store.query("purple spaghetti penguins decaf", top_k=3)
    assert all(h.source != "drop.txt" for h in hits), [h.source for h in hits]
    hits = store.query("wifi password doors lock", top_k=3)
    assert hits and hits[0].source == "keep.txt", [(h.source, h.text) for h in hits]
    print("3. dropped file no longer answers, kept file still does: OK")

    try:
        api_delete_document("drop.txt")
    except HTTPException as exc:
        assert exc.status_code == 404, exc.status_code
    else:
        raise AssertionError("second delete did not raise 404")
    print("4. deleting again gives 404: OK")

    try:
        api_delete_document("../config.py")
    except HTTPException as exc:
        assert exc.status_code == 404, exc.status_code
    else:
        raise AssertionError("traversal name did not raise 404")
    assert (BACKEND_DIR / "app" / "config.py").is_file(), "traversal harmed real file"
    print("5. traversal name rejected, real files untouched: OK")

    print("DELETE_DOCUMENT_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())

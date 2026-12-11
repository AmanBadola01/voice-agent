# Step B check: round-trip sample files through documents + store.
# Prints STEP_B_OK; exits nonzero on any failure.

from __future__ import annotations

import dataclasses
import sys
import tempfile
from pathlib import Path

# Run from backend/ or backend/scripts/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import config  # noqa: E402
from app.rag.documents import chunk_text, load_chunks  # noqa: E402
from app.rag.store import RagStore  # noqa: E402


def _minimal_pdf(text: bytes) -> bytes:
    # Tiny one-page PDF built by hand so the check needs no sample file.
    stream = (
        b"BT /F1 12 Tf 10 50 Td ("
        + text.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
        + b") Tj ET"
    )
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objs, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"
    xref_pos = len(out)
    out += b"xref\n0 %d\n" % (len(objs) + 1)
    out += b"0000000000 65535 f \n"
    for off in offsets:
        out += b"%010d 00000 n \n" % off
    out += (
        b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n"
        % (len(objs) + 1, xref_pos)
    )
    return bytes(out)


def check_chunker() -> None:
    assert chunk_text("") == []
    assert chunk_text("abc") == ["abc"]
    pieces = chunk_text("x" * 1200)
    assert len(pieces) == 3, f"expected 3 pieces, got {len(pieces)}"
    assert all(len(p) <= 500 for p in pieces)
    print("1. chunk_text splits with overlap: OK")


def check_config_fields() -> None:
    fields = {f.name for f in dataclasses.fields(config.Settings)}
    assert {"chroma_dir", "rag_docs_dir", "rag_top_k"} <= fields, fields
    print("2. config.Settings has RAG fields: OK")


def check_round_trip(workdir: Path) -> None:
    txt_path = workdir / "policy.txt"
    txt_path.write_text(
        "The refund policy allows returns within 30 days.\n\n"
        "Support hours are Monday to Friday, 9am to 5pm.\n",
        encoding="utf-8",
    )
    from docx import Document

    docx_path = workdir / "vpn.docx"
    doc = Document()
    doc.add_paragraph("A VPN password reset takes five minutes with the IT desk.")
    doc.save(str(docx_path))
    pdf_path = workdir / "contract.pdf"
    pdf_path.write_bytes(_minimal_pdf(b"The contract payment term is net forty-five days."))

    store = RagStore(workdir / "chroma_db")
    total = 0
    for path in (txt_path, docx_path, pdf_path):
        chunks = load_chunks(path)
        assert chunks, f"no chunks from {path.name}"
        total += store.upsert_file(path, chunks)
    assert store.count == total, f"count {store.count} != {total}"
    print(f"3. ingest 3 files ({total} chunks): OK")

    cases = [
        ("how do refunds work", "policy.txt", "30 days"),
        ("reset my VPN password", "vpn.docx", "five minutes"),
        ("what are the payment terms", "contract.pdf", "forty-five"),
    ]
    for question, source, keyword in cases:
        hits = store.query(question, top_k=3)
        assert hits, f"no hits for {question!r}"
        assert hits[0].source == source, f"{question!r} -> {hits[0].source}, want {source}"
        assert keyword in hits[0].text, f"{question!r} -> {hits[0].text!r}"
        assert hits[0].location, "missing location"
    print("4. query returns right chunk + source + location: OK")

    for path in (txt_path, docx_path, pdf_path):
        store.upsert_file(path, load_chunks(path))
    assert store.count == total, f"re-ingest changed count to {store.count}"
    print("5. re-ingest is idempotent: OK")

    assert store.query("", top_k=3) == []
    assert store.query("anything", top_k=0) == []
    empty = RagStore(workdir / "empty_db")
    assert empty.query("anything") == []
    print("6. empty/edge queries stay silent: OK")


def main() -> int:
    check_chunker()
    check_config_fields()
    check_round_trip(Path(tempfile.mkdtemp(prefix="check_step_b_")))
    print("STEP_B_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())

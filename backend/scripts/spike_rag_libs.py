# Step A spike: verify chromadb, pypdf, python-docx work in backend/.venv.
# Prints 5 OKs and ALL_SPIKE_CHECKS_PASSED; exits nonzero on any failure.

from __future__ import annotations

import sys
import tempfile
from importlib.metadata import version
from pathlib import Path


def _escape_pdf_text(text: bytes) -> bytes:
    return text.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _minimal_pdf(text: bytes) -> bytes:
    # Tiny one-page PDF built by hand so the spike needs no sample file.
    stream = b"BT /F1 12 Tf 10 50 Td (" + _escape_pdf_text(text) + b") Tj ET"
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


def check_persistent_client(workdir: Path):
    import chromadb

    db_path = workdir / "chroma_db"
    client = chromadb.PersistentClient(path=str(db_path))
    col = client.get_or_create_collection(name="spike")
    col.upsert(
        ids=["id1", "id2"],
        documents=[
            "This is a document about pineapple",
            "This is a document about oranges",
        ],
    )
    assert col.count() == 2, f"expected 2 docs, got {col.count()}"
    assert any(db_path.iterdir()), "expected database files on disk"
    print("1. PersistentClient add+count+persist-files: OK")
    return col


def check_query(col) -> None:
    res = col.query(query_texts=["pineapple fruit"], n_results=1)
    docs = res["documents"][0]
    assert docs and "pineapple" in docs[0], f"unexpected results: {res}"
    print("2. Default embedding + semantic query: OK")


def check_pdf(workdir: Path) -> None:
    from pypdf import PdfReader

    pdf_path = workdir / "spike.pdf"
    pdf_path.write_bytes(_minimal_pdf(b"Spike PDF reads fine"))
    text = ""
    for page in PdfReader(str(pdf_path)).pages:
        text += page.extract_text() or ""
    assert "Spike PDF reads fine" in text, f"unexpected pdf text: {text!r}"
    print("3. pypdf extract_text: OK")


def check_docx(workdir: Path) -> None:
    from docx import Document

    docx_path = workdir / "spike.docx"
    doc = Document()
    doc.add_paragraph("Spike DOCX reads fine")
    doc.save(str(docx_path))
    text = "\n".join(p.text for p in Document(str(docx_path)).paragraphs)
    assert "Spike DOCX reads fine" in text, f"unexpected docx text: {text!r}"
    print("4. python-docx write+read round-trip: OK")


def check_versions() -> None:
    for dist in ("chromadb", "pypdf", "python-docx"):
        print(f"5. {dist}=={version(dist)}")
    print("5. Versions recorded: OK")


def main() -> int:
    workdir = Path(tempfile.mkdtemp(prefix="spike_rag_"))
    col = check_persistent_client(workdir)
    check_query(col)
    check_pdf(workdir)
    check_docx(workdir)
    check_versions()
    print("ALL_SPIKE_CHECKS_PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())

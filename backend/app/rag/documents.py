# Read PDF/TXT/DOCX files and split them into small text chunks (Phase 3 step B).

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

# Tunables: keep chunks short so only a little text reaches the LLM per question.
CHUNK_SIZE = 500
CHUNK_OVERLAP = 50

SUPPORTED_SUFFIXES = (".pdf", ".txt", ".docx")


@dataclass(frozen=True, slots=True)
class DocChunk:
    text: str
    source: str  # file name, e.g. "contract.pdf"
    location: str  # e.g. "page 2" or "paragraph 5"
    chunk_index: int  # position inside this file, used for stable ids


def _read_pdf(path: Path) -> list[tuple[str, str]]:
    from pypdf import PdfReader

    segments = []
    for i, page in enumerate(PdfReader(str(path)).pages, start=1):
        text = (page.extract_text() or "").strip()
        if text:
            segments.append((text, f"page {i}"))
    return segments


def _read_txt(path: Path) -> list[tuple[str, str]]:
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    parts = [p.strip() for p in re.split(r"\n\s*\n", text)]
    parts = [p for p in parts if p]
    return [(p, f"paragraph {i}") for i, p in enumerate(parts, start=1)]


def _read_docx(path: Path) -> list[tuple[str, str]]:
    from docx import Document

    doc = Document(str(path))
    segments = []
    for i, para in enumerate(doc.paragraphs, start=1):
        text = para.text.strip()
        if text:
            segments.append((text, f"paragraph {i}"))
    for ti, table in enumerate(doc.tables, start=1):
        for ri, row in enumerate(table.rows, start=1):
            line = " | ".join(cell.text.strip() for cell in row.cells).strip(" |")
            if line:
                segments.append((line, f"table {ti}, row {ri}"))
    return segments


def read_document(path: str | Path) -> list[tuple[str, str]]:
    # Return (text, location) segments for one file; raises on problems.
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"Document not found: {path}")
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return _read_pdf(path)
    if suffix == ".txt":
        return _read_txt(path)
    if suffix == ".docx":
        return _read_docx(path)
    raise ValueError(f"Unsupported file type {suffix}; use one of {SUPPORTED_SUFFIXES}")


def chunk_text(text: str, size: int = CHUNK_SIZE, overlap: int = CHUNK_OVERLAP) -> list[str]:
    # Split text into short overlapping pieces.
    text = " ".join(text.split())
    if not text:
        return []
    if len(text) <= size:
        return [text]
    chunks = []
    start = 0
    while start < len(text):
        end = start + size
        chunks.append(text[start:end])
        if end >= len(text):
            break
        start = end - overlap
    return chunks


def load_chunks(path: str | Path) -> list[DocChunk]:
    # Read one file and return its chunks with source + location attached.
    path = Path(path)
    chunks = []
    index = 0
    for text, location in read_document(path):
        pieces = chunk_text(text)
        for part_no, piece in enumerate(pieces, start=1):
            loc = location if len(pieces) == 1 else f"{location}, part {part_no}"
            chunks.append(
                DocChunk(text=piece, source=path.name, location=loc, chunk_index=index)
            )
            index += 1
    return chunks

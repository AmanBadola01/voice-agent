# Step D check: RAG processor injects notes on a fake turn, stays silent otherwise.
# Prints STEP_D_OK; exits nonzero on any failure.

from __future__ import annotations

import asyncio
import sys
import tempfile
from pathlib import Path

# Run from backend/ or backend/scripts/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from pipecat.frames.frames import LLMContextFrame, TextFrame  # noqa: E402
from pipecat.processors.aggregators.llm_context import LLMContext  # noqa: E402
from pipecat.processors.frame_processor import FrameDirection  # noqa: E402

from app.rag.documents import load_chunks  # noqa: E402
from app.rag.processor import RagContextProcessor  # noqa: E402
from app.rag.store import RagStore  # noqa: E402


def _capture(proc: RagContextProcessor) -> list:
    pushed: list = []

    async def capture(frame, direction):
        pushed.append((frame, direction))

    proc.push_frame = capture  # type: ignore[method-assign]
    return pushed


def check_pipeline_wiring() -> None:
    import app.pipeline  # noqa: F401  # must import with RAG wiring

    print("1. pipeline imports with RAG wiring: OK")


async def _fake_turns(workdir: Path) -> None:
    doc = workdir / "policy.txt"
    doc.write_text(
        "The refund policy allows returns within 30 days.\n", encoding="utf-8"
    )
    store = RagStore(workdir / "chroma_db")
    store.upsert_file(doc, load_chunks(doc))

    context = LLMContext()
    context.add_message({"role": "user", "content": "how do refunds work"})
    proc = RagContextProcessor(workdir / "chroma_db", top_k=3)
    pushed = _capture(proc)
    frame = LLMContextFrame(context=context)
    await proc.process_frame(frame, FrameDirection.DOWNSTREAM)
    texts = [
        m.get("content", "") for m in context.get_messages() if isinstance(m, dict)
    ]
    assert any("30 days" in t and "policy.txt" in t for t in texts), texts
    assert pushed and pushed[0][0] is frame
    assert pushed[0][1] == FrameDirection.DOWNSTREAM
    print("2. fake turn injects notes + passes frame: OK")

    empty_store = RagStore(workdir / "empty_db")
    context2 = LLMContext()
    context2.add_message({"role": "user", "content": "how do refunds work"})
    before = len(context2.get_messages())
    proc2 = RagContextProcessor(workdir / "empty_db", top_k=3)
    pushed2 = _capture(proc2)
    frame2 = LLMContextFrame(context=context2)
    await proc2.process_frame(frame2, FrameDirection.DOWNSTREAM)
    assert len(context2.get_messages()) == before
    assert pushed2 and pushed2[0][0] is frame2
    print("3. empty store stays silent + passes frame: OK")

    context3 = LLMContext()
    proc3 = RagContextProcessor(workdir / "chroma_db", top_k=3)
    pushed3 = _capture(proc3)
    text_frame = TextFrame(text="hello")
    await proc3.process_frame(text_frame, FrameDirection.DOWNSTREAM)
    assert pushed3 and pushed3[0][0] is text_frame
    assert context3.get_messages() == []
    print("4. non-context frames pass through untouched: OK")

    context4 = LLMContext()
    context4.add_message({"role": "developer", "content": "Greet the user."})
    before4 = len(context4.get_messages())
    proc4 = RagContextProcessor(workdir / "chroma_db", top_k=3)
    pushed4 = _capture(proc4)
    frame4 = LLMContextFrame(context=context4)
    await proc4.process_frame(frame4, FrameDirection.DOWNSTREAM)
    assert len(context4.get_messages()) == before4
    assert pushed4 and pushed4[0][0] is frame4
    print("5. greeting (no user text) skips retrieval: OK")

    context5 = LLMContext()
    context5.add_message({"role": "user", "content": "how do refunds work"})
    before5 = len(context5.get_messages())
    proc5 = RagContextProcessor(workdir / "chroma_db", top_k=3)
    pushed5 = _capture(proc5)
    frame5 = LLMContextFrame(context=context5, speculation=True)
    await proc5.process_frame(frame5, FrameDirection.DOWNSTREAM)
    assert len(context5.get_messages()) == before5
    assert pushed5 and pushed5[0][0] is frame5
    print("6. speculative frames skipped: OK")

    proc6 = RagContextProcessor(None, top_k=3)
    pushed6 = _capture(proc6)
    context6 = LLMContext()
    context6.add_message({"role": "user", "content": "how do refunds work"})
    frame6 = LLMContextFrame(context=context6)
    await proc6.process_frame(frame6, FrameDirection.DOWNSTREAM)
    assert len(context6.get_messages()) == 1
    assert pushed6 and pushed6[0][0] is frame6
    print("7. missing store (None) passes through safely: OK")


def main() -> int:
    check_pipeline_wiring()
    asyncio.run(_fake_turns(Path(tempfile.mkdtemp(prefix="check_step_d_"))))
    print("STEP_D_OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())

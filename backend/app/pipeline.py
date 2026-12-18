# Builds the Pipecat voice pipeline: Groq STT, Gemini LLM, and Kokoro TTS over WebRTC.

from __future__ import annotations

import asyncio
import time
import uuid

from loguru import logger

from pipecat.frames.frames import LLMRunFrame
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.worker import PipelineWorker, ProcessorUnusablePolicy
from pipecat.processors.aggregators.llm_context import LLMContext
from pipecat.processors.aggregators.llm_response_universal import LLMContextAggregatorPair
from pipecat.runner.types import RunnerArguments
from pipecat.services.google.llm import GoogleLLMService
from pipecat.services.groq.stt import GroqSTTService
from pipecat.services.kokoro.tts import KokoroTTSService
from pipecat.transcriptions.language import Language
from pipecat.transports.base_transport import BaseTransport
from pipecat.workers.runner import WorkerRunner

from app.config import Settings, get_settings
from app.memory.latency import LatencyTracker
from app.memory.recall import build_background_note, build_resume_note
from app.memory.rolling import RollingWindow, RollingWindowProcessor
from app.memory.saver import TurnSaver
from app.memory.store import MemoryStore
from app.memory.summarize import summarize_session
from app.memory.tap import TranscriptTap
from app.personas import Persona
from app.rag.processor import RagContextProcessor
from app.rag.store import RagStore

# Hang-up summary tasks live here so they finish after disconnect.
_background_tasks: set[asyncio.Task] = set()


def _build_stt(settings: Settings) -> GroqSTTService:
    # Turn microphone audio into text using Groq-hosted Whisper.
    # Phase 3: finalize a turn after 0.4s of trailing silence (default 0.5).
    # Conservative start: sub-400ms pauses never split a sentence, and live
    # feel decides whether 0.3 follows.
    stt = GroqSTTService(
        api_key=settings.groq_api_key,
        settings=GroqSTTService.Settings(
            model=settings.groq_stt_model,
            language=Language.EN,
        ),
        trailing_silence_secs=0.4,
    )
    logger.info("STT endpointing: trailing silence 0.4s")
    return stt


def _build_llm(settings: Settings, persona: Persona) -> GoogleLLMService:
    # Generate short spoken replies with Gemini using this persona's system prompt.
    # Phase 2: hard reply cap (~110 words). Spoken answers are 1-2 sentences,
    # so this only ever cuts rambling, never a good reply.
    return GoogleLLMService(
        api_key=settings.gemini_api_key,
        settings=GoogleLLMService.Settings(
            model=settings.gemini_model,
            system_instruction=persona.system_prompt,
            max_tokens=150,
        ),
    )


def _build_tts(persona: Persona) -> KokoroTTSService:
    # Speak assistant text locally with this persona's Kokoro voice.
    # Phase 3: construction loads the model (~1.6s); it runs while the
    # browser connects, and this log line proves it stays there.
    started = time.perf_counter()
    service = KokoroTTSService(
        settings=KokoroTTSService.Settings(
            voice=persona.kokoro_voice,
            language=Language.EN,
        ),
    )
    logger.info(
        "TTS engine built for voice {} in {:.0f}ms",
        persona.kokoro_voice,
        (time.perf_counter() - started) * 1000,
    )
    return service


def _rag_chroma_dir(settings: Settings) -> str | None:
    # RAG uses only chunks ingested via Agent attach / POST /api/documents.
    if not settings.rag_enabled:
        logger.info("RAG disabled by settings")
        return None
    return settings.chroma_dir


def _opening_greeting_instruction(persona: Persona) -> str:
    # Nudge the model to open in character without reading the preview line verbatim.
    return (
        f"You are {persona.display_name}. Greet the user in one short spoken sentence "
        f"in character, then ask how you can help. Topics you focus on: {persona.topics}."
    )


async def run_voice_bot(
    transport: BaseTransport,
    runner_args: RunnerArguments,
    *,
    persona: Persona,
    session_id: str | None = None,
    user_id: str = "local",
) -> None:
    # Wire transport, STT, LLM, and TTS into one Pipecat worker and run until disconnect.
    settings = get_settings()
    logger.info(
        "Starting voice bot for persona {} ({}) — voice={}, Groq STT + Gemini LLM + Kokoro TTS",
        persona.display_name,
        persona.id,
        persona.kokoro_voice,
    )

    memory = MemoryStore()
    await asyncio.to_thread(memory.ensure_schema)
    resumed = False
    if session_id and await asyncio.to_thread(
        memory.session_belongs_to_user, session_id, user_id
    ):
        resumed = True
    else:
        if session_id and await asyncio.to_thread(memory.session_exists, session_id):
            logger.warning(
                "memory: session {} belongs to another account, starting fresh",
                session_id,
            )
        elif session_id:
            logger.warning("memory: session {} not found, starting fresh", session_id)
        session_id = uuid.uuid4().hex[:12]
        await asyncio.to_thread(memory.create_session, session_id, persona.id, user_id)
    logger.info(
        "memory: session {} {} (persona={}, user={})",
        session_id,
        "resumed" if resumed else "opened",
        persona.id,
        user_id,
    )

    stt = _build_stt(settings)
    llm = _build_llm(settings, persona)
    tts = _build_tts(persona)

    context = LLMContext()
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(context)
    rag_dir = _rag_chroma_dir(settings)
    if rag_dir:
        try:
            n = RagStore(rag_dir).count
        except Exception as exc:
            logger.warning("RAG index unreadable ({}); voice continues without it", exc)
            rag_dir = None
            n = 0
        if rag_dir and n == 0:
            logger.info(
                "RAG idle — no documents yet; attach PDF/TXT/DOCX in the Agent console"
            )
        elif rag_dir:
            logger.info("RAG ready ({} chunk(s) from user uploads)", n)
    rag = RagContextProcessor(rag_dir, top_k=settings.rag_top_k)
    # Phase 2: rolling window folds old turns into one background note.
    window = RollingWindow(
        groq_api_key=settings.groq_api_key,
        groq_model=settings.groq_llm_model,
    )
    ctx_window = RollingWindowProcessor(window)
    # One tap per frame source: aggregators swallow what they handle, so each
    # tap sits just before its frames get consumed. All taps share one
    # stopwatch (Phase 0 latency); the tts tap sits where TTS audio exists.
    # Phase 4: all taps share one background saver, so frames never wait on disk.
    latency = LatencyTracker()
    saver = TurnSaver(memory)
    saver.start()
    tap_chat = TranscriptTap(memory, session_id, name="chat", watch=("chat",), tracker=latency, saver=saver)
    tap_voice = TranscriptTap(memory, session_id, name="voice", watch=("voice",), tracker=latency, saver=saver)
    tap_reply = TranscriptTap(memory, session_id, name="reply", watch=("reply",), tracker=latency, saver=saver)
    tap_tts = TranscriptTap(memory, session_id, name="tts", watch=("tts",), tracker=latency, saver=saver)

    pipeline = Pipeline(
        [
            transport.input(),
            tap_chat,
            stt,
            tap_voice,
            user_aggregator,
            rag,
            ctx_window,
            llm,
            tap_reply,
            tts,
            tap_tts,
            transport.output(),
            assistant_aggregator,
        ]
    )

    worker = PipelineWorker(
        pipeline,
        idle_timeout_secs=runner_args.pipeline_idle_timeout_secs,
        processor_unusable_policy=ProcessorUnusablePolicy.END,
    )

    runner = WorkerRunner(handle_sigint=runner_args.handle_sigint)
    await runner.add_workers(worker)

    @transport.event_handler("on_client_connected")
    async def on_client_connected(transport_obj, client):  # noqa: ARG001
        # Greet the user when the browser WebRTC session is ready.
        logger.info("Client connected (persona={})", persona.id)
        if resumed:
            note = await asyncio.to_thread(build_resume_note, memory, session_id)
        else:
            note = await asyncio.to_thread(build_background_note, memory, session_id, user_id)
        if note:
            context.add_message({"role": "developer", "content": note})
            logger.info("memory: history injected ({} chars)", len(note))
        context.add_message(
            {
                "role": "developer",
                "content": _opening_greeting_instruction(persona),
            }
        )
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport_obj, client):  # noqa: ARG001
        # Flush queued turns, close the session, summarize in the
        # background, then stop the pipeline.
        logger.info("Client disconnected")
        try:
            await tap_reply.flush()
            await saver.drain()
            await asyncio.to_thread(memory.finish_session, session_id)
            logger.info("memory: session {} closed", session_id)
        except Exception as exc:
            logger.warning("memory: session close failed ({})", exc)
        finally:
            await saver.stop()
        task = asyncio.create_task(
            summarize_session(
                memory,
                session_id,
                groq_api_key=settings.groq_api_key,
                groq_model=settings.groq_llm_model,
            )
        )
        _background_tasks.add(task)
        task.add_done_callback(_background_tasks.discard)
        await runner.cancel()

    await runner.run()

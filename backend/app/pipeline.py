# Builds the Pipecat voice pipeline: Groq STT, Gemini LLM, and Kokoro TTS over WebRTC.

from __future__ import annotations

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
from app.personas import Persona
from app.rag.processor import RagContextProcessor
from app.rag.store import RagStore


def _build_stt(settings: Settings) -> GroqSTTService:
    # Turn microphone audio into text using Groq-hosted Whisper.
    return GroqSTTService(
        api_key=settings.groq_api_key,
        settings=GroqSTTService.Settings(
            model=settings.groq_stt_model,
            language=Language.EN,
        ),
    )


def _build_llm(settings: Settings, persona: Persona) -> GoogleLLMService:
    # Generate short spoken replies with Gemini using this persona's system prompt.
    return GoogleLLMService(
        api_key=settings.gemini_api_key,
        settings=GoogleLLMService.Settings(
            model=settings.gemini_model,
            system_instruction=persona.system_prompt,
        ),
    )


def _build_tts(persona: Persona) -> KokoroTTSService:
    # Speak assistant text locally with this persona's Kokoro voice.
    return KokoroTTSService(
        settings=KokoroTTSService.Settings(
            voice=persona.kokoro_voice,
            language=Language.EN,
        ),
    )


def _open_rag_store(settings: Settings) -> RagStore | None:
    # Open the document store; voice works without it if anything goes wrong.
    if not settings.rag_enabled:
        logger.info("RAG disabled by settings")
        return None
    try:
        store = RagStore(settings.chroma_dir)
    except Exception as exc:
        logger.warning("RAG disabled, ChromaDB failed to open: {}", exc)
        return None
    logger.info("RAG enabled ({} chunk(s) stored)", store.count)
    return store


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
) -> None:
    # Wire transport, STT, LLM, and TTS into one Pipecat worker and run until disconnect.
    settings = get_settings()
    logger.info(
        "Starting voice bot for persona {} ({}) — voice={}, Groq STT + Gemini LLM + Kokoro TTS",
        persona.display_name,
        persona.id,
        persona.kokoro_voice,
    )

    stt = _build_stt(settings)
    llm = _build_llm(settings, persona)
    tts = _build_tts(persona)

    context = LLMContext()
    user_aggregator, assistant_aggregator = LLMContextAggregatorPair(context)
    rag = RagContextProcessor(_open_rag_store(settings), top_k=settings.rag_top_k)

    pipeline = Pipeline(
        [
            transport.input(),
            stt,
            user_aggregator,
            rag,
            llm,
            tts,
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
        context.add_message(
            {
                "role": "developer",
                "content": _opening_greeting_instruction(persona),
            }
        )
        await worker.queue_frames([LLMRunFrame()])

    @transport.event_handler("on_client_disconnected")
    async def on_client_disconnected(transport_obj, client):  # noqa: ARG001
        # Stop the pipeline when the browser disconnects.
        logger.info("Client disconnected")
        await runner.cancel()

    await runner.run()

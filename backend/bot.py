# Pipecat runner entry point: starts the WebRTC dev server and voice pipeline.

from __future__ import annotations

from loguru import logger

from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport

from app.memory.session import resolve_requested_session_id
from app.persona_session import resolve_persona_from_session
from app.pipeline import run_voice_bot
from app.transports import get_transport_params


def _ensure_env() -> None:
    # Validate settings early so missing API keys fail before the server binds a port.
    from app.config import get_settings

    get_settings()


async def bot(runner_args: RunnerArguments) -> None:
    # Create the transport for this session type and run the voice pipeline.
    _ensure_env()
    persona = resolve_persona_from_session(runner_args)
    session_id = resolve_requested_session_id(getattr(runner_args, "body", None))
    transport = await create_transport(runner_args, get_transport_params())
    await run_voice_bot(transport, runner_args, persona=persona, session_id=session_id)


if __name__ == "__main__":
    logger.info("Launching voice-agent backend (Phase 2 — persona selection)")
    from pipecat.runner.run import main

    main()

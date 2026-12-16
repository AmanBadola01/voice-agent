# Pipecat runner entry point: starts the WebRTC dev server and voice pipeline.

from __future__ import annotations

from loguru import logger

from pipecat.runner.types import RunnerArguments
from pipecat.runner.utils import create_transport

from app.memory.session import resolve_requested_session_id, resolve_requested_user_id
from app.persona_session import resolve_persona_from_session
from app.pipeline import run_voice_bot
from app.transports import get_transport_params
from app.webrtc_offer_body import install_pipecat_webrtc_offer_fix, merge_runner_body


def _ensure_env() -> None:
    from app.config import get_settings

    get_settings()


def _install_webrtc_fix() -> None:
    install_pipecat_webrtc_offer_fix()


async def bot(runner_args: RunnerArguments) -> None:
    _ensure_env()
    raw_body = getattr(runner_args, "body", None)
    body = merge_runner_body(raw_body)
    runner_args.body = body
    persona = resolve_persona_from_session(runner_args)
    session_id = resolve_requested_session_id(body)
    user_id = resolve_requested_user_id(body)
    logger.info(
        "bot() session: persona={} session_id={} user_id={} body_keys={}",
        persona.id,
        session_id,
        user_id,
        sorted(body.keys()) if isinstance(body, dict) else type(raw_body).__name__,
    )
    transport = await create_transport(runner_args, get_transport_params())
    await run_voice_bot(
        transport,
        runner_args,
        persona=persona,
        session_id=session_id,
        user_id=user_id,
    )


if __name__ == "__main__":
    logger.info("Launching voice-agent backend (persona selection)")
    _install_webrtc_fix()
    from pipecat.runner.run import main

    main()

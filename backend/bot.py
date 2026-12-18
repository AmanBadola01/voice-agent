# Pipecat runner entry point: starts the WebRTC dev server and voice pipeline.

from __future__ import annotations

import os
import sys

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


def _set_log_level() -> None:
    # Phase 5: Pipecat's runner forces DEBUG (TRACE with -v) with no INFO
    # option, so re-apply our own level here. bot() runs per call, after the
    # runner configures logging, which is exactly when the override sticks.
    # LOG_LEVEL=DEBUG restores full dev noise.
    level = os.getenv("LOG_LEVEL", "INFO").strip().upper() or "INFO"
    if level not in ("TRACE", "DEBUG", "INFO", "WARNING", "ERROR"):
        level = "INFO"
    logger.remove()
    logger.add(sys.stderr, level=level)


def _install_webrtc_fix() -> None:
    install_pipecat_webrtc_offer_fix()


def _ensure_voice_files() -> None:
    # Phase 3: voice model files download on first use (~20s). Do that at
    # boot on fresh machines so no caller ever waits for it. No-op when the
    # files are already cached, and never fatal: worst case the first call
    # downloads them exactly like before.
    try:
        from pipecat.services.kokoro.tts import KOKORO_CACHE_DIR, _ensure_model_files

        model_file = KOKORO_CACHE_DIR / "kokoro-v1.0.onnx"
        voices_file = KOKORO_CACHE_DIR / "voices-v1.0.bin"
        if model_file.is_file() and voices_file.is_file():
            logger.info("Voice files cached, TTS ready")
            return
        logger.info("Downloading voice files at boot (one-time setup)")
        _ensure_model_files(model_file, voices_file)
        logger.info("Voice files ready")
    except Exception as exc:
        logger.warning(
            "Voice file check skipped ({}); first call may download them", exc
        )


async def bot(runner_args: RunnerArguments) -> None:
    _set_log_level()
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
    _ensure_voice_files()
    from pipecat.runner.run import main

    main()

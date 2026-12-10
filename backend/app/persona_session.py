# Resolve which persona applies to one browser/WebRTC session.

from __future__ import annotations

import os
from typing import Any

from loguru import logger
from pipecat.runner.types import RunnerArguments

from app.personas import Persona, get_persona, is_valid_persona_id

_PERSONA_BODY_KEYS = ("persona_id", "personaId", "persona")


def _body_as_dict(body: Any) -> dict[str, Any]:
    if isinstance(body, dict):
        return body
    return {}


def _requested_persona_id(runner_args: RunnerArguments | None) -> str | None:
    if runner_args is not None:
        for key in _PERSONA_BODY_KEYS:
            raw = _body_as_dict(runner_args.body).get(key)
            if raw is not None and str(raw).strip():
                return str(raw).strip().lower()

    from_env = os.getenv("PERSONA_ID", "").strip().lower()
    return from_env or None


def resolve_persona_from_session(runner_args: RunnerArguments | None = None) -> Persona:
    requested = _requested_persona_id(runner_args)
    if not requested:
        persona = get_persona(None)
        logger.info("No persona in session; using default '{}'", persona.id)
        return persona

    if not is_valid_persona_id(requested):
        logger.warning(
            "Unknown persona_id {!r}; falling back to 'general'. Valid: support, tech, sales, general",
            requested,
        )
        return get_persona(None)

    persona = get_persona(requested)
    logger.info("Session persona: {} ({})", persona.display_name, persona.id)
    return persona

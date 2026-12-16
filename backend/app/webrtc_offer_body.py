# Normalize Pipecat Small WebRTC offer JSON and fix FastAPI parsing.
#
# FastAPI binds SmallWebRTCRequest incorrectly (request_data stays None).
# We replace POST /api/offer and pass a flat session dict into the bot callback.

from __future__ import annotations

import inspect
import json
import uuid
from typing import Any

from fastapi import BackgroundTasks
from fastapi.routing import APIRoute
from loguru import logger
from starlette.requests import Request

_pc_persona: dict[str, str] = {}

_PERSONA_KEYS = ("persona_id", "personaId", "persona")
_SESSION_KEYS = ("session_id", "sessionId", "session")
_USER_KEYS = ("user_id", "userId")


def flatten_session_custom_fields(raw: Any) -> dict[str, Any]:
    """Extract persona_id / session_id / user_id from any nesting depth."""
    cur: Any = raw
    persona: str | None = None
    session: str | None = None
    user: str | None = None

    for _ in range(10):
        if not isinstance(cur, dict):
            break
        for key in _PERSONA_KEYS:
            v = cur.get(key)
            if v is not None and str(v).strip():
                persona = str(v).strip().lower()
                break
        for key in _SESSION_KEYS:
            v = cur.get(key)
            if v is not None and str(v).strip():
                session = str(v).strip()
                break
        for key in _USER_KEYS:
            v = cur.get(key)
            if v is not None and str(v).strip():
                user = str(v).strip()
                break
        inner = cur.get("request_data") or cur.get("requestData")
        if isinstance(inner, dict) and inner is not cur:
            cur = inner
            continue
        break

    out: dict[str, Any] = {}
    if persona:
        out["persona_id"] = persona
    if session:
        out["session_id"] = session
    if user:
        out["user_id"] = user
    return out


def flatten_offer_custom_fields(data: dict[str, Any]) -> dict[str, Any]:
    out = dict(data)
    nested = out.get("request_data")
    if nested is None:
        nested = out.get("requestData")
    if isinstance(nested, dict) and out.get("request_data") is None:
        out["request_data"] = nested
    return out


def merge_runner_body(body: Any) -> dict[str, Any]:
    flat = flatten_session_custom_fields(body)
    if flat:
        return flat
    if isinstance(body, dict):
        return {
            k: v
            for k, v in body.items()
            if k not in ("request_data", "requestData", "sdp", "type", "pc_id", "restart_pc")
        }
    return {}


def parse_smallwebrtc_request(data: dict[str, Any]):
    from pipecat.transports.smallwebrtc.request_handler import SmallWebRTCRequest

    fixed = flatten_offer_custom_fields(data)
    if "request_data" in fixed:
        fixed.pop("requestData", None)
    return SmallWebRTCRequest.from_dict(fixed)


def _apply_persona_reuse_policy(swr, flat: dict[str, Any]) -> None:
    pid = flat.get("persona_id")
    if not pid:
        return
    pc = swr.pc_id
    if pc and _pc_persona.get(pc) not in (None, pid):
        logger.info(
            "Persona changed on pc_id {} ({} -> {}); starting new WebRTC session",
            pc,
            _pc_persona.get(pc),
            pid,
        )
        swr.pc_id = None
        swr.restart_pc = True


def _remember_pc_persona(answer: dict[str, Any] | None, flat: dict[str, Any]) -> None:
    if not answer or not isinstance(answer, dict):
        return
    pc = answer.get("pc_id")
    pid = flat.get("persona_id")
    if pc and pid:
        _pc_persona[str(pc)] = str(pid)


def _find_post_offer_route(app) -> tuple[int, APIRoute] | tuple[None, None]:
    for i, route in enumerate(app.routes):
        if isinstance(route, APIRoute) and route.path == "/api/offer" and "POST" in route.methods:
            return i, route
    return None, None


def _hijack_post_offer_route(app) -> None:
    import pipecat.runner.run as run_mod
    from app.memory.session import resolve_requested_session_id
    from pipecat.runner.types import SmallWebRTCRunnerArguments
    from pipecat.transports.smallwebrtc.connection import SmallWebRTCConnection

    idx, route = _find_post_offer_route(app)
    if idx is None or route is None:
        logger.warning("Could not find POST /api/offer to hijack")
        return

    pipecat_offer = inspect.unwrap(route.endpoint)
    nl = inspect.getclosurevars(pipecat_offer).nonlocals
    try:
        small_webrtc_handler = nl["small_webrtc_handler"]
        active_sessions = nl["active_sessions"]
        cli_args = nl["args"]
    except KeyError as exc:
        logger.error("Offer route closure missing {}; persona fix not applied", exc)
        return

    get_bot_module = run_mod._get_bot_module
    run_bot_session = run_mod._run_bot_session
    runner_file_storage = run_mod.RUNNER_FILE_STORAGE

    async def vocari_post_offer(
        request: Request,
        background_tasks: BackgroundTasks,
        session_id: str | None = None,
    ):
        try:
            data = await request.json()
        except json.JSONDecodeError:
            data = {}
        if not isinstance(data, dict):
            data = {}

        swr = parse_smallwebrtc_request(data)
        flat = flatten_session_custom_fields(data) or flatten_session_custom_fields(swr.request_data)
        if flat:
            swr.request_data = flat
        _apply_persona_reuse_policy(swr, flat)
        logger.info(
            "POST /api/offer persona_id={} session_id={} pc_id={}",
            flat.get("persona_id"),
            flat.get("session_id"),
            swr.pc_id,
        )

        resolved_session_id = (
            session_id or resolve_requested_session_id(flat) or str(uuid.uuid4())
        )
        session_body = dict(flat)

        async def webrtc_connection_callback(connection: SmallWebRTCConnection):
            bot_module = get_bot_module()
            runner_args = SmallWebRTCRunnerArguments(
                file_storage=runner_file_storage,
                webrtc_connection=connection,
                body=session_body,
                session_id=resolved_session_id,
            )
            runner_args.cli_args = cli_args
            background_tasks.add_task(
                run_bot_session,
                bot_module.bot(runner_args),
                resolved_session_id,
                active_sessions,
            )

        answer = await small_webrtc_handler.handle_web_request(
            request=swr,
            webrtc_connection_callback=webrtc_connection_callback,
        )
        _remember_pc_persona(answer, flat)
        return answer

    app.routes[idx] = APIRoute(
        path="/api/offer",
        endpoint=vocari_post_offer,
        methods=["POST"],
        name=getattr(route, "name", "offer"),
        include_in_schema=getattr(route, "include_in_schema", True),
    )
    logger.info("Hijacked POST /api/offer (raw JSON persona_id for bot callback)")


def install_pipecat_webrtc_offer_fix() -> None:
    import pipecat.runner.run as run_mod

    if getattr(install_pipecat_webrtc_offer_fix, "_done", False):
        return

    original = run_mod._setup_webrtc_routes

    def _setup_webrtc_routes_with_parser(app, args, active_sessions):
        original(app, args, active_sessions)
        _hijack_post_offer_route(app)

    run_mod._setup_webrtc_routes = _setup_webrtc_routes_with_parser
    install_pipecat_webrtc_offer_fix._done = True


async def webrtc_offer_body_middleware(request: Request, call_next):
    return await call_next(request)

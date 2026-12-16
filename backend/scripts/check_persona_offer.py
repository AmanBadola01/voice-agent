#!/usr/bin/env python3
"""Verify WebRTC offer JSON maps persona_id into the bot session."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.persona_session import resolve_persona_from_session
from app.webrtc_offer_body import install_pipecat_webrtc_offer_fix, parse_smallwebrtc_request
from pipecat.runner.types import RunnerArguments


def main() -> int:
    payload = {
        "sdp": "v=0\n",
        "type": "offer",
        "requestData": {
            "persona_id": "sales",
            "session_id": "e2e-session-01",
            "user_id": "test@example.com",
        },
    }
    swr = parse_smallwebrtc_request(payload)
    if not swr.request_data or swr.request_data.get("persona_id") != "sales":
        print("FAIL: parse_smallwebrtc_request lost persona_id")
        return 1

    class RA(RunnerArguments):
        pass

    ra = RA(body=swr.request_data)
    persona = resolve_persona_from_session(ra)
    if persona.id != "sales":
        print(f"FAIL: expected sales persona, got {persona.id!r}")
        return 1

    install_pipecat_webrtc_offer_fix()
    if not getattr(install_pipecat_webrtc_offer_fix, "_done", False):
        print("FAIL: offer fix hook not marked installed")
        return 1

    print("OK: sales persona survives offer JSON parsing")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

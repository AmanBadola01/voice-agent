#!/usr/bin/env python3
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.persona_session import resolve_persona_from_session
from app.webrtc_offer_body import merge_runner_body, parse_smallwebrtc_request
from pipecat.runner.types import RunnerArguments

# Same shape as @pipecat-ai/small-webrtc-transport POST body
payload = {
    "sdp": "v=0\n",
    "type": "offer",
    "pc_id": None,
    "restart_pc": False,
    "requestData": {
        "sdp": "v=0\n",
        "type": "offer",
        "pc_id": None,
        "restart_pc": False,
        "requestData": {
            "persona_id": "sales",
            "session_id": "abc",
            "user_id": "u@test.com",
        },
    },
}

swr = parse_smallwebrtc_request(payload)
print("parsed request_data:", swr.request_data)
body = merge_runner_body(swr.request_data)
print("merged body:", body)

class RA(RunnerArguments):
    pass

ra = RA(body=body)
print("persona:", resolve_persona_from_session(ra).id)

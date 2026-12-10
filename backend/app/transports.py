# Factory map for Pipecat create_transport (WebRTC, WebSocket, and telephony).

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from pipecat.transports.base_transport import TransportParams
from pipecat.transports.websocket.fastapi import FastAPIWebsocketParams


def _webrtc_params() -> TransportParams:
    # Enable mic in and speaker out for SmallWebRTC browser sessions.
    return TransportParams(
        audio_in_enabled=True,
        audio_out_enabled=True,
    )


def _websocket_params() -> FastAPIWebsocketParams:
    # Enable audio for the Playground plain WebSocket transport.
    return FastAPIWebsocketParams(
        audio_in_enabled=True,
        audio_out_enabled=True,
    )


def get_transport_params() -> dict[str, Callable[[], Any]]:
    # Return transport param factories required by Pipecat 1.18 create_transport().
    ws = _websocket_params
    return {
        "webrtc": _webrtc_params,
        "websocket": ws,
        "twilio": ws,
        "telnyx": ws,
        "plivo": ws,
        "exotel": ws,
    }

// LiveKit connection settings for this engine. Localhost defaults match the
// laptop dev stack: token server :8001, self-hosted livekit-server :7880.
// Override with VITE_LIVEKIT_URL / VITE_LIVEKIT_TOKEN_BASE / VITE_LIVEKIT_ROOM.
const env = typeof import.meta !== "undefined" ? import.meta.env : {};

export const LIVEKIT_URL = env.VITE_LIVEKIT_URL || "ws://localhost:7880";
export const LIVEKIT_TOKEN_BASE = (env.VITE_LIVEKIT_TOKEN_BASE || "http://127.0.0.1:8001").replace(
  /\/$/,
  ""
);
export const LIVEKIT_ROOM = env.VITE_LIVEKIT_ROOM || "call";

// Room text-stream topics (must match the worker's TOPIC_CHAT / TOPIC_TRANSCRIPTION).
export const TOPIC_CHAT = "lk.chat";
export const TOPIC_TRANSCRIPTION = "lk.transcription";

// One LiveKit room connection for the LiveKit engine UI.
// Text chat rides the room text streams the worker enables by default:
// the UI sends on "lk.chat"; both sides' speech arrives on "lk.transcription"
// with the sender's identity, so the UI can tell agent turns from user turns.
// Speech text is delivered chunk by chunk as it arrives, keeping captions
// in sync with the voice instead of popping in when it ends.
// Agent voice plays through one shared audio element in every mode.
import { Room, RoomEvent, Track } from "livekit-client";
import { AuthAPI } from "../../shared/auth.js";
import {
  LIVEKIT_ROOM,
  LIVEKIT_TOKEN_BASE,
  LIVEKIT_URL,
  TOPIC_CHAT,
  TOPIC_TRANSCRIPTION,
} from "./livekit-config.js";

let room = null;
let state = "idle"; // idle | connecting | live | error
let lastError = "";
let agentAudio = null;
const listeners = new Set();

function setState(next, err = "") {
  state = next;
  lastError = err;
  for (const fn of listeners) {
    try {
      fn(state, lastError);
    } catch {
      /* ignore listener faults */
    }
  }
}

function friendlyError(err) {
  const msg = err && err.message ? err.message : String(err);
  if (msg === "Failed to fetch" || msg === "NetworkError when attempting to fetch resource.") {
    return "Can't reach the voice server — start it and try again.";
  }
  return msg;
}

function ensureAgentAudio() {
  if (typeof Audio === "undefined") return null;
  if (!agentAudio) {
    agentAudio = new Audio();
    agentAudio.autoplay = true;
  }
  return agentAudio;
}

export function onRoomState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function roomState() {
  return { state, error: lastError };
}

export function selfIdentity() {
  return room && room.localParticipant ? room.localParticipant.identity : "";
}

async function fetchToken({ personaId, sessionId, userId, identity }) {
  const qs = new URLSearchParams({ room: LIVEKIT_ROOM, identity });
  if (personaId) qs.set("persona_id", personaId);
  if (sessionId) qs.set("session_id", sessionId);
  if (userId) qs.set("user_id", userId);
  const res = await fetch(`${LIVEKIT_TOKEN_BASE}/livekit/token?${qs.toString()}`);
  if (!res.ok) throw new Error(`token server said ${res.status}`);
  return res.json();
}

export async function connectRoom({ personaId, sessionId, onReply }) {
  if (room) return room;
  setState("connecting");
  const accountId = AuthAPI.getAccountId();
  try {
    const { token, url } = await fetchToken({
      personaId,
      sessionId,
      userId: accountId || undefined,
      identity: accountId || "caller",
    });
    const next = new Room();
    next.registerTextStreamHandler(TOPIC_TRANSCRIPTION, async (reader, participantInfo) => {
      const streamId =
        reader && reader.info && reader.info.id
          ? reader.info.id
          : `s-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
      let acc = "";
      try {
        // Chunks are deltas: appending them rebuilds the segment live.
        for await (const chunk of reader) {
          if (typeof chunk !== "string" || !chunk) continue;
          acc += chunk;
          if (onReply) onReply(acc, participantInfo, streamId);
        }
      } catch {
        /* ignore broken stream */
      }
    });
    next.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind === Track.Kind.Audio) {
        const el = ensureAgentAudio();
        if (el) {
          try {
            track.attach(el);
          } catch {
            /* ignore attach faults */
          }
        }
      }
    });
    next.on(RoomEvent.Disconnected, () => {
      if (room === next) {
        room = null;
        setState("idle");
      }
    });
    await next.connect(url || LIVEKIT_URL, token);
    room = next;
    setState("live");
    return room;
  } catch (err) {
    setState("error", friendlyError(err));
    throw err;
  }
}

export async function disconnectRoom() {
  const current = room;
  room = null;
  if (current) {
    try {
      await current.disconnect();
    } catch {
      /* ignore */
    }
  }
  setState("idle");
}

export async function sendRoomText(text) {
  if (!room) throw new Error("not connected");
  await room.localParticipant.sendText(text, { topic: TOPIC_CHAT });
}

export async function setMicEnabled(on) {
  if (!room) throw new Error("not connected");
  await room.localParticipant.setMicrophoneEnabled(on);
}

export function isRoomLive() {
  return room !== null && state === "live";
}

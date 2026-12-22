// AgentAPI: the ONE adapter between the agent console UI and data/voice.

import {
  getSession,
  listDocuments,
  mapApiDocuments,
  mapApiTurns,
  uploadDocument,
  deleteDocument,
} from "../../shared/api-client.js";
import { ACCEPTED_EXTENSIONS } from "../../shared/config.js";
import { resolvePersonaId } from "../../shared/personas.js";
import { VoiceClient } from "./voice-client.js";

let uid = 0;
const nextId = (prefix) => `${prefix}-${Date.now().toString(36)}-${uid++}`;

function newSessionId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}

function maxApiTurnId(turns) {
  // Highest numeric (server-side) turn id; local ids are strings, never touch this.
  let best = null;
  for (const t of turns || []) {
    if (typeof t.id === "number" && Number.isInteger(t.id)) {
      if (best === null || t.id > best) best = t.id;
    }
  }
  return best;
}

export class AgentAPI {
  constructor() {
    this.events = {};
    this.personaId = "general";
    this.sessionId = null;
    this.thinking = false;
    this.recording = false;
    this.docs = [];
    this.seedTranscript = [];
    this._activeReplyId = null;
    this._lastUserText = "";
    this._connectGen = 0;
    this._pollTimer = null;
    this._knownTurnIds = new Set();
    this._lastApiTurnId = null;
    this.voice = new VoiceClient({
      connected: () => this._startPoll(),
      disconnected: () => this._stopPoll(),
      error: (err) => {
        console.error("voice error", err);
        this.thinking = false;
        this.emit("thinking", false);
      },
      interim: (text) => this.emit("interim", text),
      "user-final": (text) => this._onUserSpoken(text),
      "bot-text": (payload) => this._onBotText(payload),
      speaking: (payload) => this.emit("speaking", payload),
    });
  }

  on(name, fn) {
    if (!this.events[name]) this.events[name] = new Set();
    this.events[name].add(fn);
    return () => this.events[name]?.delete(fn);
  }

  emit(name, payload) {
    (this.events[name] || []).forEach((fn) => {
      try {
        fn(payload);
      } catch {
        /* listener error */
      }
    });
  }

  beginFresh() {
    this.sessionId = null;
    this.seedTranscript = [];
    this._knownTurnIds = new Set();
    this._lastApiTurnId = null;
  }

  /** Resume: set session id + seed turns before connect(). */
  setResume(sessionId, turns = []) {
    if (sessionId) this.sessionId = sessionId;
    this.seedTranscript = turns.map((t) => ({ ...t }));
    this._knownTurnIds = new Set(this.seedTranscript.map((t) => t.id).filter(Boolean));
    this._lastApiTurnId = maxApiTurnId(this.seedTranscript);
  }

  connect(personaId) {
    this.personaId = resolvePersonaId(personaId);
    if (!this.sessionId) this.sessionId = newSessionId();
    const gen = ++this._connectGen;
    void this._connectLive(gen);
    void this._refreshDocs();
    return this.personaId;
  }

  async _connectLive(gen) {
    try {
      await this.voice.disconnect();
      if (gen !== this._connectGen) return;
      await this.voice.connect({
        personaId: this.personaId,
        sessionId: this.sessionId,
      });
    } catch (err) {
      console.error("connect failed", err);
    }
  }

  onTranscript(fn) {
    return this.on("turn", fn);
  }

  getTranscript({ empty = false } = {}) {
    if (empty) return [];
    return this.seedTranscript.map((t) => ({ ...t }));
  }

  getDocs() {
    return this.docs.map((d) => ({ ...d }));
  }

  isThinking() {
    return this.thinking;
  }

  isRecording() {
    return this.recording;
  }

  async sendText(text) {
    const clean = String(text || "").trim();
    if (!clean || this.thinking || this.recording) return null;
    this.thinking = true;
    this.emit("thinking", true);
    const turn = { id: nextId("u"), speaker: "user", kind: "typed", text: clean };
    this.emit("turn", turn);
    this._knownTurnIds.add(turn.id);
    this._lastUserText = clean;
    try {
      await this.voice.sendText(clean);
      return null;
    } catch (err) {
      console.error("sendText failed", err);
      this.thinking = false;
      this.emit("thinking", false);
      return null;
    }
  }

  async startMic() {
    if (this.recording || this.thinking) return false;
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
      await this.voice.setMicEnabled(true);
      this.recording = true;
      this.emit("mic", { state: "recording" });
      this.emit("interim", "");
      return true;
    } catch (err) {
      console.error("mic start", err);
      this.emit("mic", { state: "denied" });
      return false;
    }
  }

  async stopMic(finalText) {
    if (!this.recording) return null;
    this.recording = false;
    await this.voice.setMicEnabled(false);
    this.emit("mic", { state: "idle" });
    const clean = String(finalText || "").trim();
    this.emit("interim", "");
    if (clean && clean !== this._lastUserText) {
      return this._onUserSpoken(clean, { manual: true });
    }
    return null;
  }

  _onUserSpoken(text, { manual = false } = {}) {
    const clean = String(text || "").trim();
    if (!clean || clean === this._lastUserText) return null;
    this._lastUserText = clean;
    if (!manual) {
      this.thinking = true;
      this.emit("thinking", true);
    }
    const turn = { id: nextId("u"), speaker: "user", kind: "spoken", text: clean };
    this.emit("turn", turn);
    this._knownTurnIds.add(turn.id);
    return turn;
  }

  _onBotText({ id, text, done }) {
    if (!id) return;
    if (this._activeReplyId && this._activeReplyId !== id) {
      this._activeReplyId = null;
    }
    if (!this._activeReplyId) {
      this._activeReplyId = id;
      this.thinking = true;
      this.emit("thinking", true);
      this.emit("reply-start", {
        id,
        speaker: "agent",
        kind: "reply",
        text: "",
        duration: 0,
      });
    }
    const turn = { id, speaker: "agent", kind: "reply", text: text || "", duration: 0 };
    this.emit("reply-chunk", { ...turn });
    if (done) {
      this.emit("reply-done", { ...turn });
      this._activeReplyId = null;
      this.thinking = false;
      this.emit("thinking", false);
      this._knownTurnIds.add(id);
      this._lastUserText = "";
    }
  }

  async attachFile(file) {
    const name = file?.name || "file";
    const lower = name.toLowerCase();
    const ok = ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!ok) {
      this.emit("upload", { name, state: "rejected" });
      return null;
    }
    const id = nextId("doc");
    this.emit("upload", { id, name, state: "started", progress: 0 });
    try {
      const result = await uploadDocument(file, (progress) => {
        this.emit("upload", { id, name, state: "progress", progress });
      });
      await this._refreshDocs();
      this.emit("upload", {
        id,
        name,
        state: "done",
        progress: 100,
        chunks: result.chunks,
      });
      return this.docs.find((d) => d.name === result.file) || null;
    } catch {
      this.emit("upload", { id, name, state: "rejected" });
      return null;
    }
  }

  async _refreshDocs() {
    try {
      const { documents } = await listDocuments();
      this.docs = mapApiDocuments(documents);
    } catch {
      this.docs = [];
    }
  }

  async removeDoc(name) {
    await deleteDocument(name);
    await this._refreshDocs();
    return this.getDocs();
  }

  _startPoll() {
    this._stopPoll();
    if (!this.sessionId) return;
    const tick = async () => {
      // Phase 5: no polling for a hidden tab; live events resume on return.
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        // First tick fetches the full session; later ticks fetch only new turns.
        const session = await getSession(this.sessionId, this._lastApiTurnId);
        for (const t of session.turns || []) {
          if (typeof t.id === "number" && Number.isInteger(t.id)) {
            if (this._lastApiTurnId === null || t.id > this._lastApiTurnId) {
              this._lastApiTurnId = t.id;
            }
          }
          if (this._knownTurnIds.has(t.id)) continue;
          this._knownTurnIds.add(t.id);
          const mapped = mapApiTurns([t])[0];
          if (mapped.speaker === "user") this.emit("turn", mapped);
          else if (!this._activeReplyId) {
            this.emit("reply-start", { ...mapped, text: mapped.text || "" });
            this.emit("reply-done", { ...mapped, text: mapped.text || "" });
          }
        }
      } catch {
        /* not created yet */
      }
    };
    tick();
    this._pollTimer = setInterval(tick, 8000);
  }

  _stopPoll() {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  async disconnectVoice() {
    this._connectGen += 1;
    await this.voice.disconnect();
  }

  dispose() {
    this._stopPoll();
    this._connectGen += 1;
    this.recording = false;
    void this.voice.disconnect();
  }
}

export const agentAPI = new AgentAPI();

export async function loadResumeTranscript(sessionId) {
  const session = await getSession(sessionId);
  return { personaId: session.persona_id, turns: mapApiTurns(session.turns) };
}

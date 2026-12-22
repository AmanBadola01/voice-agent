import { PipecatClient } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";
import { botOfferEndpoint } from "../../shared/config.js";
import { AuthAPI } from "../../shared/auth.js";

/**
 * Merge bot text chunks without duplicating cumulative or repeated sentences.
 */
function mergeBotText(current, chunk) {
  const next = String(chunk || "").trim();
  if (!next) return current;
  const prev = String(current || "");
  if (!prev) return next;
  if (prev === next) return prev;
  if (next.startsWith(prev)) return next;
  if (prev.startsWith(next)) return prev;
  if (prev.endsWith(next)) return prev;
  if (prev.includes(next) && next.length > 24) return prev;
  const gap = /[\s.!?]$/.test(prev) || /^[,.!?]/.test(next) ? "" : " ";
  return prev + gap + next;
}

/**
 * Append one spoken sentence to the displayed reply.
 */
function appendSentence(current, sentence) {
  const next = String(sentence || "").trim();
  if (!next) return current;
  const prev = String(current || "");
  if (!prev) return next;
  if (prev === next || prev.endsWith(next)) return prev;
  const gap = /[\s.!?]$/.test(prev) || /^[,.!?]/.test(next) ? "" : " ";
  return prev + gap + next;
}

// How long the screen waits for voice events before falling back to
// instant text (covers bots whose backend never sends them).
const SYNC_FALLBACK_MS = 2500;

/**
 * Thin Pipecat WebRTC wrapper.
 */
export class VoiceClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.pc = null;
    this._replyText = "";
    this._replyId = null;
    this._segmentId = null;
    this._llmText = "";
    this._fallbackActive = false;
    this._syncTimer = null;
    this._botAudio = null;
    // Phase 0 stopwatch: baseline mark when you finish talking / send text.
    this._userFinalAt = 0;
    this._botFirstAt = 0;
    if (typeof window !== "undefined" && !window.__latency) window.__latency = [];
  }

  _emit(name, payload) {
    this.handlers[name]?.(payload);
  }

  _markLatency(event) {
    // Phase 0: stopwatch only, no behavior change. The greeting has no
    // user mark, so its deltas stay null instead of measuring from zero.
    try {
      const now = Math.round(performance.now());
      const base = this._userFinalAt || 0;
      const entry = { event, at: now, sinceUserMs: base ? now - base : null };
      if (typeof window !== "undefined" && window.__latency) {
        window.__latency.push(entry);
        if (window.__latency.length > 200) window.__latency.shift();
      }
      if (entry.sinceUserMs === null) console.info(`[latency] ${event} (no user mark yet)`);
      else console.info(`[latency] ${event} +${entry.sinceUserMs}ms after you finished`);
    } catch {
      /* never break voice for metrics */
    }
  }

  _beginReply() {
    if (!this._replyId) this._replyId = `reply-${Date.now()}`;
    return this._replyId;
  }

  _emitBotText(done = false) {
    const id = this._beginReply();
    this._emit("bot-text", { id, text: this._replyText, done });
  }

  _handleBotOutput(data) {
    // Buffer-only: the screen follows the voice (see _handleBotTtsText).
    // This buffer is the fallback if voice events ever go missing.
    const chunk = data?.text || "";
    if (!chunk) return;
    const seg = data?.segment_id;
    if (seg !== undefined && seg !== this._segmentId) {
      if (this._segmentId !== null && (this._replyText || this._llmText)) {
        this._finalizeReply();
      }
      this._segmentId = seg;
      this._llmText = "";
    }
    const isFirst = !this._llmText && !this._replyText;
    this._llmText = mergeBotText(this._llmText, chunk);
    if (isFirst) this._armSyncFallback();
    if (this._fallbackActive) {
      this._beginReply();
      this._replyText = this._llmText;
      this._emitBotText(false);
    }
  }

  _handleBotTtsText(data) {
    // Primary display path: one sentence appears as its audio starts.
    if (this._fallbackActive) return;
    const sentence = String(data?.text || "").trim();
    if (!sentence) return;
    this._clearSyncFallback();
    const isFirst = !this._replyText;
    this._beginReply();
    this._replyText = appendSentence(this._replyText, sentence);
    this._emitBotText(false);
    console.info(`[sync] sentence shown (${this._replyText.length} chars)`);
    if (isFirst && !this._botFirstAt) {
      this._botFirstAt = Math.round(performance.now());
      this._markLatency("first answer words arrived");
    }
  }

  _armSyncFallback() {
    this._clearSyncFallback();
    this._syncTimer = setTimeout(() => {
      this._syncTimer = null;
      if (this._replyText || !this._llmText) return;
      this._fallbackActive = true;
      this._beginReply();
      this._replyText = this._llmText;
      this._emitBotText(false);
      console.info("[sync] voice events missing, showing instant text");
    }, SYNC_FALLBACK_MS);
  }

  _clearSyncFallback() {
    if (this._syncTimer) {
      clearTimeout(this._syncTimer);
      this._syncTimer = null;
    }
  }

  _finalizeReply() {
    // End the current reply: flush any words the voice never narrated,
    // so the transcript stays complete.
    this._clearSyncFallback();
    this._fallbackActive = false;
    if (!this._replyText && this._llmText) {
      this._beginReply();
      this._replyText = this._llmText;
    } else if (this._replyText && this._llmText.startsWith(this._replyText)) {
      this._replyText = this._llmText;
    }
    if (this._replyText) this._emitBotText(true);
    this._replyId = null;
    this._replyText = "";
    this._llmText = "";
  }

  _ensureBotAudioEl() {
    if (this._botAudio) return this._botAudio;
    const el = document.createElement("audio");
    el.autoplay = true;
    el.playsInline = true;
    el.setAttribute("playsinline", "true");
    el.style.display = "none";
    document.body.appendChild(el);
    this._botAudio = el;
    return el;
  }

  _mountBotAudioTrack(track) {
    if (!track || track.kind !== "audio") return;
    const el = this._ensureBotAudioEl();
    el.srcObject = new MediaStream([track]);
    const play = () => el.play().catch(() => {});
    if (track.readyState === "live" && !track.muted) play();
    else track.addEventListener("unmute", () => play(), { once: true });
  }

  _clearBotAudio() {
    if (this._botAudio) {
      this._botAudio.pause();
      this._botAudio.srcObject = null;
    }
  }

  async connect({ personaId, sessionId, userId }) {
    await this.disconnect();
    const accountId = userId || AuthAPI.getAccountId() || "local";
    const requestData = {
      persona_id: personaId,
      session_id: sessionId,
      user_id: accountId,
    };
    this.pc = new PipecatClient({
      transport: new SmallWebRTCTransport({
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      }),
      enableCam: false,
      enableMic: false,
      callbacks: {
        onTrackStarted: (track, participant) => {
          if (participant?.local) return;
          this._mountBotAudioTrack(track);
        },
        onTrackStopped: (track, participant) => {
          if (participant?.local) return;
          if (track?.kind === "audio") this._clearBotAudio();
        },
        onConnected: () => this._emit("connected"),
        onDisconnected: () => {
          this._clearBotAudio();
          this._emit("disconnected");
        },
        onError: (err) => this._emit("error", err),
        onUserInput: (data) => {
          if (data?.input_type !== "transcription" || !data?.text) return;
          if (data.final) {
            this._userFinalAt = Math.round(performance.now());
            this._botFirstAt = 0;
            this._emit("interim", "");
            this._emit("user-final", data.text);
          } else {
            this._emit("interim", data.text);
          }
        },
        // Transcript follows the voice: onBotTtsText shows each sentence as
        // it is spoken; onBotOutput only buffers the LLM stream as a fallback.
        onBotOutput: (data) => this._handleBotOutput(data),
        onBotTtsText: (data) => this._handleBotTtsText(data),
        onBotStartedSpeaking: () => {
          this._beginReply();
          this._markLatency("voice started playing");
          this._emit("speaking", { id: this._replyId, on: true });
          this._botAudio?.play().catch(() => {});
        },
        onBotStoppedSpeaking: () => {
          const id = this._replyId;
          this._finalizeReply();
          this._emit("speaking", { id, on: false });
          this._segmentId = null;
          this._botFirstAt = 0;
        },
      },
    });
    try {
      await this.pc.initDevices();
    } catch (err) {
      console.warn("initDevices:", err);
    }
    await this.pc.connect({
      webrtcRequestParams: {
        endpoint: botOfferEndpoint(),
        requestData,
      },
    });
  }

  async disconnect() {
    if (this.pc) {
      try {
        await this.pc.disconnect();
      } catch {
        /* ignore */
      }
      this.pc = null;
    }
    this._clearSyncFallback();
    this._clearBotAudio();
    this._replyId = null;
    this._replyText = "";
    this._llmText = "";
    this._fallbackActive = false;
    this._segmentId = null;
    this._userFinalAt = 0;
    this._botFirstAt = 0;
  }

  async setMicEnabled(on) {
    if (!this.pc) return;
    this.pc.enableMic(on);
  }

  async sendText(text) {
    if (!this.pc) throw new Error("not connected");
    this._ensureBotAudioEl();
    this._botAudio?.play().catch(() => {});
    this._userFinalAt = Math.round(performance.now());
    this._botFirstAt = 0;
    await this.pc.sendText(text, {
      run_immediately: true,
      audio_response: true,
    });
  }

  isConnected() {
    return Boolean(this.pc);
  }
}

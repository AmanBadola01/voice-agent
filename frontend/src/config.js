// Central URLs for the memory API and WebRTC bot.

const env = typeof import.meta !== "undefined" ? import.meta.env : {};

const dev = Boolean(env.DEV);

/** Memory + personas + documents API (FastAPI :8000). */
export const API_BASE = (env.VITE_API_BASE || "").replace(/\/$/, "");

/** Pipecat WebRTC bot (:7860). In dev, Vite proxies /api/offer to the bot. */
export const BOT_BASE = (env.VITE_BOT_BASE || "").replace(/\/$/, "");

/**
 * Base path for fetch() calls. Empty in dev → same-origin + Vite proxy to :8000.
 * In production, set VITE_API_BASE=http://127.0.0.1:8000 (or your host).
 */
export function apiUrl(path) {
  const p = path.startsWith("/") ? path : `/${path}`;
  if (API_BASE) return `${API_BASE}${p}`;
  return p;
}

/**
 * WebRTC signaling endpoint for SmallWebRTCTransport.
 * Dev: proxied /api/offer → bot :7860. Prod: BOT_BASE + /api/offer.
 */
export function botOfferEndpoint() {
  if (BOT_BASE) return `${BOT_BASE}/api/offer`;
  if (dev) return "/api/offer";
  return "http://127.0.0.1:7860/api/offer";
}

export const ACCEPTED_EXTENSIONS = [".pdf", ".txt", ".docx"];

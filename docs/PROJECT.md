# Voice Agent — Project Information

## What we are building

A **browser voice call-center bot** for Assignment 15. You speak in the microphone, the bot answers out loud, and answers questions from your uploaded documents (Phase 3).

## Stack (zero paid APIs)

| Part | Technology |
|------|------------|
| Voice pipeline | Pipecat (Python) |
| Ears (speech-to-text) | Groq Whisper (`whisper-large-v3-turbo`) |
| Brain (live answers) | Gemini (`gemini-3.5-flash-lite`) |
| Brain (background tasks) | Groq (summary/sentiment, later phases) |
| Mouth (text-to-speech) | Kokoro (runs on your PC, no key) |
| Browser audio | SmallWebRTC (self-hosted) |
| API server (Phase 4) | FastAPI + SQLite (sessions, transcripts, summaries) |
| Document search | ChromaDB + local embeddings (Phase 3) |
| Web UI (Phase 5, reset 2026-12-15) | New concept coming; contract: `docs/BACKEND_API.md` |

## Secrets you need

Two free keys: **Groq** (`GROQ_API_KEY`, speech-to-text) and **Gemini** (`GEMINI_API_KEY`, answers). Kokoro, ChromaDB, and the runner need no keys.

## Folder layout

```
voice-agent/
  docs/              ← plans and project notes (this folder)
  backend/           ← Python bot, API (grows over phases)
  backend/app/rag/   ← document brain: reader, store, turn hook (Phase 3)
  backend/documents/ ← drop PDF/TXT/DOCX here, then ingest (Phase 3)
  frontend/          ← removed 2026-12-15; new UI concept coming
```

## Where we work

All code and docs live here:

`C:\Users\atule\Desktop\voice-agent`

## Python environment

- Pipecat supports **Python 3.11–3.14**. Your PC may only have 3.15 installed globally.
- `backend/scripts/setup_venv.bat` uses **uv** to download **Python 3.12** and create `backend/.venv`. **No global pip installs.**

## Note vs assignment PDF

The PDF mentions WebSocket for browser audio. We use **WebRTC** because Pipecat recommends it for browsers (lower delay, more stable). We document this in the root README.

## Current phase

**Phase 4 (memory)** — Step A done (SQLite live); Step B next (transcript tap). Recording deferred to Phase 7. Phase 3 code is complete; one live voice proof (Step E) still to run.

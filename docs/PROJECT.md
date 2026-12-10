# Voice Agent — Project Information

## What we are building

A **browser voice call-center bot** for Assignment 15. You speak in the microphone, the bot answers out loud, and later it can use your uploaded documents to answer questions.

## Stack (zero paid APIs)

| Part | Technology |
|------|------------|
| Voice pipeline | Pipecat (Python) |
| Ears (speech-to-text) | Groq Whisper (`whisper-large-v3-turbo`) |
| Brain (chat) | Groq `llama-3.3-70b-versatile` |
| Mouth (text-to-speech) | Kokoro (runs on your PC, no key) |
| Browser audio | SmallWebRTC (self-hosted) |
| API server (later phases) | FastAPI + SQLite |
| Document search (later phases) | ChromaDB + local embeddings |
| Web UI (later phases) | Next.js + Pipecat React SDK |

## Only secret you need

One free **Groq API key** (`GROQ_API_KEY`). Kokoro and the runner do not need keys.

## Folder layout

```
voice-agent/
  docs/          ← plans and project notes (this folder)
  backend/       ← Python bot, API (grows over phases)
  frontend/      ← Next.js app (Phase 5)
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

**Phase 0 (setup)** and **Phase 1 (first voice loop)** — get a working talk-back bot in the browser.

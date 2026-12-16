# Voice Agent (Assignment 15)

Browser voice call-center bot built on **Pipecat**, **Groq**, **Gemini**, **Kokoro**, and **ChromaDB**. See `docs/PROJECT.md`, `docs/PLAN.md`, and `docs/SKILLS.md`.

Docs rule: this file plus `docs/` hold every project instruction. Do not add per-folder READMEs.

## Quick start (Windows)

1. Get free API keys from [Groq Console](https://console.groq.com/) and [Google AI Studio](https://aistudio.google.com/apikey).
2. Copy `backend/env.example` to `backend/.env` and set `GROQ_API_KEY` and `GEMINI_API_KEY`.
3. Create the venv (Python 3.12 via uv, packages only in `backend/.venv`):

```bat
cd backend
scripts\setup_venv.bat
```

If setup fails on `loudness` DLLs, read `docs/WINDOWS_SETUP.md`.

4. Start the whole backend (memory API + voice bot) with one command:

```bat
cd backend
scripts\run_all.bat
```

(To run them separately: `scripts\run_api.bat` and `scripts\run_bot.bat`.)

5. Open the URL printed in the terminal (usually `http://localhost:7860/client`), allow the microphone, and click **Connect**. The memory API listens on `http://127.0.0.1:8000`.

First run may take ~20s while Kokoro downloads voice models.

## Transport note

We use **WebRTC** (SmallWebRTC) for browser audio, not raw WebSocket, for lower latency and stability. See `docs/PROJECT.md`.

## Project layout

| Path | Purpose |
|------|---------|
| `docs/PROJECT.md` | What we are building |
| `docs/SKILLS.md` | Tools and skills for this project |
| `docs/PLAN.md` | Phase-wise plan |
| `docs/WINDOWS_SETUP.md` | Python 3.12 venv and Windows fixes |
| `backend/` | Pipecat bot (Phase 1+) |
| `backend/app/rag/` | Document brain: reader, store, turn hook (Phase 3) |
| `backend/documents/` | Your RAG files: drop PDF/TXT/DOCX here, then ingest |
| `backend/previews/` | Persona voice sample WAVs (see below) |
| `frontend/` | Removed 2026-12-15 — new UI concept coming (see below) |

## Persona voice previews

Short WAV samples for each persona (`support`, `tech`, `sales`, `general`), made with the same local Kokoro models as the voice bot. After editing personas in `backend/app/personas.py`, regenerate sample clips:

```bat
cd backend
scripts\preview_voices.bat
```

WAV files are written to `backend/previews/` (no API keys needed).

## Frontend (Phase 5 — reset 2026-12-15)

The previous UI was removed and the backend was verified standalone. A new UI
concept is coming; it must talk to the backend only through `docs/BACKEND_API.md`.
Until then, use the built-in Pipecat browser client at the URL printed when you
run the bot.

## Document brain (RAG)

Ask the bot about your own files. Drop PDF, TXT, or DOCX files into
`backend/documents/` (bot stopped), then run:

```bat
cd backend
scripts\ingest_docs.bat
```

Then start the bot and ask about them on your next call. Fully local:
ChromaDB plus the file readers need no API keys. Details: `docs/PLAN.md` (Phase 3).

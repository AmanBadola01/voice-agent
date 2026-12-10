# Voice Agent (Assignment 15)

Browser voice call-center bot built on **Pipecat**, **Groq**, and **Kokoro**. See `docs/PROJECT.md`, `docs/PLAN.md`, and `docs/SKILLS.md`.

## Quick start (Windows)

1. Get a free API key from [Groq Console](https://console.groq.com/).
2. Copy `backend/env.example` to `backend/.env` and set `GROQ_API_KEY`.
3. Create the venv (Python 3.12 via uv, packages only in `backend/.venv`):

```bat
cd backend
scripts\setup_venv.bat
```

If setup fails on `loudness` DLLs, read `docs/WINDOWS_SETUP.md`.

4. Run the voice bot:

```bat
cd backend
scripts\run_bot.bat
```

5. Open the URL printed in the terminal (usually `http://localhost:7860/client`), allow the microphone, and click **Connect**.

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
| `frontend/` | Next.js UI (Phase 5) |

## Persona voice previews

After editing personas in `backend/app/personas.py`, regenerate sample clips:

```bat
cd backend
scripts\preview_voices.bat
```

WAV files are written to `backend/previews/` (no API keys needed).

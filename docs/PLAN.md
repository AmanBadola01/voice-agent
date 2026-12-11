# Phase-wise build plan

Total API cost: **$0** (free Groq + Gemini keys).

## Phase 0 — Setup (workbench) ✅ (on your PC)

- [x] Folder structure under `C:\Users\atule\Desktop\voice-agent`
- [x] Docs: `PROJECT.md`, `SKILLS.md`, this file, `WINDOWS_SETUP.md`
- [x] `backend/.venv` with Python 3.12 (uv) and Pipecat 1.18
- [ ] **You:** copy `backend/env.example` → `backend/.env` and add `GROQ_API_KEY` and `GEMINI_API_KEY`

**Done when:** `backend/bot.py` starts and the browser client loads.

## Phase 1 — First voice loop 🔄 (code ready)

- [x] Groq Whisper STT + Gemini answers + Kokoro TTS in `backend/app/pipeline.py`
- [ ] **You:** run `scripts\run_bot.bat` and complete 3 spoken turns

**Done when:** 3 back-and-forth spoken turns all get spoken replies.

## Phase 2 — Personas 🔄 (code done, live test left)

- [x] Step A: four roles (Support, Tech Expert, Sales, General) in `backend/app/personas.py`
- [x] Step B: per-session persona selection in `backend/app/persona_session.py`
- [x] Step C: prompt + Kokoro voice wired into `backend/app/pipeline.py`
- [x] Step D: voice preview WAVs via `backend/scripts/preview_voices.py`
- [ ] **You (Step E):** one short live call per persona

**Done when:** One short call per persona sounds and behaves differently.

## Phase 3 — Document brain (RAG) 🔄 (code done, live test left)

- [x] Step A: RAG library spike (`chromadb`, `pypdf`, `python-docx`)
- [x] Step B: file reader + ChromaDB store in `backend/app/rag/`
- [x] Step C: one-command ingest (`backend/scripts/ingest_docs.py`)
- [x] Step D: live-turn injection wired into `backend/app/pipeline.py`
- [ ] **You (Step E):** voice test — ingest a file, ask 2 doc questions + 1 off-topic (see README)
- [x] Step F: docs + safety pass

**Done when:** Voice question about an uploaded PDF gets a correct spoken answer with a natural cite.

## Phase 4 — Memory 🔄 (docs updated, build next)

- [x] Step 0: docs pass — Postgres decision, recall + resume scope, single-README rule
- [ ] Step A: Postgres database + schema (`sessions`, `turns`) on your laptop
- [ ] Step B: transcript tap + session writer wired into `backend/app/pipeline.py`
- [ ] Step C: call recording — one WAV per session under `backend/recordings/`
- [ ] Step D: recall injection + resume by session id (continue where you left off)
- [ ] Step E: summary + stats on hang-up (Groq background model)
- [ ] Step F: FastAPI lookups — list/get sessions, transcript, recording, summary, metrics
- [ ] **You (Step G):** live test — call, resume it, fetch transcript + recording + summary

**Done when:** After a call, transcript, recording, summary, and stats return real data; resuming an old conversation continues with its context.

## Phase 5 — Web pages

- Next.js: pre-call, live call, review, analytics dashboard

**Done when:** Full click-through; text fallback works if mic is blocked.

## Phase 6 — Smart extras

- Per-turn sentiment, post-call summary, latency metrics

**Done when:** Frustrated line moves mood timeline; summary lists a real decision.

## Phase 7 — Harden and ship

- Reconnect, empty transcript reprompt, Docker, README, demo video

**Done when:** 5-turn call averages under 2s latency; mid-call restart reconnects.

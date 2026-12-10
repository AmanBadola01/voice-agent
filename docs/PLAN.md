# Phase-wise build plan

Total API cost: **$0** (one free Groq key).

## Phase 0 — Setup (workbench) ✅ (on your PC)

- [x] Folder structure under `C:\Users\atule\Desktop\voice-agent`
- [x] Docs: `PROJECT.md`, `SKILLS.md`, this file, `WINDOWS_SETUP.md`
- [x] `backend/.venv` with Python 3.12 (uv) and Pipecat 1.18
- [ ] **You:** copy `backend/env.example` → `backend/.env` and add `GROQ_API_KEY`

**Done when:** `backend/bot.py` starts and the browser client loads.

## Phase 1 — First voice loop 🔄 (code ready)

- [x] Groq Whisper STT + Groq Llama + Kokoro TTS in `backend/app/pipeline.py`
- [ ] **You:** run `scripts\run_bot.bat` and complete 3 spoken turns

**Done when:** 3 back-and-forth spoken turns all get spoken replies.

## Phase 2 — Personas

- Four roles: Support, Tech Expert, Sales, General
- Each has its own prompt and Kokoro voice + voice preview

**Done when:** One short call per persona sounds and behaves differently.

## Phase 3 — Document brain (RAG)

- Upload PDF / TXT / DOCX
- Chunk, embed, store in ChromaDB; inject into answers

**Done when:** Voice question about an uploaded PDF gets a correct spoken answer with a natural cite.

## Phase 4 — Memory

- SQLite sessions, transcript, recording file, summary, metrics APIs

**Done when:** After a call, transcript, recording, summary, and stats return real data.

## Phase 5 — Web pages

- Next.js: pre-call, live call, review, analytics dashboard

**Done when:** Full click-through; text fallback works if mic is blocked.

## Phase 6 — Smart extras

- Per-turn sentiment, post-call summary, latency metrics

**Done when:** Frustrated line moves mood timeline; summary lists a real decision.

## Phase 7 — Harden and ship

- Reconnect, empty transcript reprompt, Docker, README, demo video

**Done when:** 5-turn call averages under 2s latency; mid-call restart reconnects.

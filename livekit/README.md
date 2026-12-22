# Voice Agent — LiveKit track

Same voice call-center bot as `../backend/` (Pipecat), rebuilt on the
**LiveKit Agents** framework. All features stay the same; only the
real-time framework changes.

- Pipecat track: `../backend/` + `../frontend/src/voice-client.js`
  (Pipecat runner, SmallWebRTC, `client-js`).
- LiveKit track (this folder): LiveKit room + Agents worker + `livekit-client`
  in the browser.

Start here: [`PLAN.md`](./PLAN.md) holds the phase-wise build plan.
`agent.py` is the worker skeleton, `token_server.py` mints room tokens
for the browser.

## Layout

| Path | Purpose |
|------|---------|
| `PLAN.md` | Phase-wise plan (mirrors Pipecat Phases 0–7) |
| `agent.py` | LiveKit Agents worker (voice pipeline, grows over phases) |
| `token_server.py` | Tiny FastAPI app: mints LiveKit room tokens for the UI |
| `test_call.html` | Dev-only browser page for live mic tests (not the Phase 5 UI) |
| `requirements.txt` | LiveKit + plugin packages (own venv, see below) |
| `env.example` | Copy to `.env` and fill in keys + LiveKit server address |

## Reuse, don't duplicate

Personas, RAG, and memory already exist and are framework-free:

- `../backend/app/personas.py` — the 4 personas (prompts; voices re-mapped
  to Cartesia, Kokoro kept as fallback — see `PLAN.md` Provider choices)
- `../backend/app/rag/` — ChromaDB reader/store (Phase 3)
- `../backend/app/memory/` — SQLite store, recall, summaries (Phase 4)

The LiveKit worker imports these until/unless we decide to move them
into a shared package. Only the real-time layer is new.

## Quick start (once Phase 0 lands)

```bat
cd livekit
copy env.example .env
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
python token_server.py
python agent.py dev
```

Then open the UI, which fetches a token and joins the LiveKit room.
Details and order of work: [`PLAN.md`](./PLAN.md).

# Backend API contract (for the next UI)

Standalone backend as of the 2026-12-15 UI rollback. The backend runs with no
`frontend/` folder present and imports nothing from it. Any future UI talks to
the backend only through the interfaces below — no shared code, no file reads.

## Processes and ports

| Process | Command (from `backend/`) | Listens on |
|---------|---------------------------|------------|
| Memory API | `scripts\run_api.bat` | `http://127.0.0.1:8000` |
| Voice bot (WebRTC) | `scripts\run_bot.bat` | `http://localhost:7860/client` (Pipecat runner + test client) |
| Both at once | `scripts\run_all.bat` | both of the above |

## Memory API (`api.py`)

No CORS is configured. The next UI must add CORS (or a same-origin proxy)
when it starts calling these from a browser. Suggested snippet for that day:

```python
from fastapi.middleware.cors import CORSMiddleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)
```

| Method + path | Returns |
|---------------|---------|
| `GET /api/health` | `{"status": "ok", "sessions": <int>}` |
| `GET /api/sessions?limit=50` | `{"sessions": [{id, persona_id, started_at, ended_at, turn_count, has_summary, summary, ...}]}` (newest first) |
| `GET /api/sessions/{id}` | `{id, persona_id, started_at, ended_at, summary, metrics, turns: [{id, speaker, text, started_at}]}` |
| `GET /api/sessions/{id}/summary` | `{"session_id": ..., "summary": "..."}` (plain prose with Topics/Decisions/Action-items headings; 404 when missing) |
| `GET /api/sessions/{id}/metrics` | `{"session_id": ..., "metrics": {turns, user_turns, assistant_turns, duration_s, avg_reply_gap_s, ...}}` (404 when missing) |
| `DELETE /api/sessions/{id}` | `{"session_id": ..., "deleted": true}` (removes the session row plus all its turns for your user; 404 when unknown) |

Notes:

- Turns carry `{id, speaker, text, started_at}` — there is **no** voice/typed
  channel field. Map real turns to one channel or leave the field optional.
- Errors are FastAPI `HTTPException`s: 404 for unknown session/summary/metrics,
  500 when the database is unreadable.
- The API writes only session deletes (`DELETE`). All other rows are written by the voice pipeline.

## Voice bot (`bot.py` + `app/pipeline.py`)

- Pipecat runner, WebRTC transport (`-t webrtc`), STUN:
  `stun:stun.l.google.com:19302`.
- Pipeline per call: Groq Whisper STT → Gemini LLM (persona prompt) →
  Kokoro TTS (persona voice) + RAG injection + SQLite transcript tap +
  background summary/stats on hang-up.
- The pipeline rebuilds its LLM/TTS once per connection, so a mid-call
  persona switch means reconnecting with the same `session_id` and the new
  `persona_id` (transcript context is kept, voice/prompt change).

### Session knobs (request body)

Both are optional and read from the connect-request body:

| Key spellings | Meaning |
|---------------|---------|
| `persona_id` / `personaId` / `persona` | one of `support`, `tech`, `sales`, `general` (unknown → `general`) |
| `session_id` / `sessionId` / `session` | resume id; replays transcript context into the new call |

Fallbacks: `PERSONA_ID` env for persona, `RESUME_SESSION_ID` env for session.
New sessions get a 12-char uuid id from the pipeline.

## Personas (`app/personas.py`)

| id | Display name | Kokoro voice | Preview WAV |
|----|--------------|--------------|-------------|
| `support` | Customer Support | `af_heart` | `backend/previews/support.wav` |
| `tech` | Technical Expert | `am_adam` | `backend/previews/tech.wav` |
| `sales` | Sales Assistant | `af_bella` | `backend/previews/sales.wav` |
| `general` | General Assistant | `am_michael` | `backend/previews/general.wav` |

There is no HTTP route for personas or previews today; the next UI needs
`GET /api/personas` + preview streaming if it wants them over HTTP.

## RAG ingest (CLI + HTTP)

1. Drop PDF/TXT/DOCX into `backend/documents/` (bot stopped).
2. Run `scripts\ingest_docs.bat` from `backend/`.
3. Local ChromaDB (`backend/data/`); no API keys needed.

| Method + path | Returns |
|---------------|---------|
| `GET /api/documents` | `{"documents": [{file, chunks}]}` (from the vector store) |
| `POST /api/documents` | `{"file": ..., "chunks": <int>}` (multipart `file`; saves + ingests) |
| `DELETE /api/documents/{filename}` | `{"file": ..., "removed_chunks": <int>, "removed_file": <bool>}` (404 when unknown; also deletes the file so re-ingest can't bring it back) |

## Storage

- `backend/data/memory.db` — SQLite (`sessions`, `turns`); single writer
  (the bot) plus API session deletes. Local disk only.
- `backend/data/` is git-ignored; never commit user documents or the vector DB.

## Health checks (run from `backend/` with the venv)

`scripts\check_api.py`, `check_memory.py`, `check_recall.py`,
`check_step_b.py`, `check_step_d.py`, `check_summary.py`, `check_keys.py`.
All must print PASS with no `frontend/` folder present.

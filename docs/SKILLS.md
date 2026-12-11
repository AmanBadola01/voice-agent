# Skills and tools used in this project

Simple list of what you learn or use while building. Not AgentWorks skills — **your** project skills.

## Languages and runtimes

- **Python 3.11+** — backend voice bot and API
- **TypeScript / React** — frontend (later phases)
- **Node.js** — run Next.js (later phases)

## Frameworks and libraries

- **Pipecat** — real-time voice pipeline (STT → LLM → TTS)
- **Pipecat runner + SmallWebRTC** — browser connect and dev server
- **FastAPI** — REST API for sessions, transcripts, uploads (later)
- **Next.js** — call UI and dashboards (later)
- **ChromaDB** — vector store for document RAG (later)
- **SQLite** — call history, transcripts, summaries (Phase 4; Postgres later if multi-user)

## AI services

- **Groq** — Whisper STT + Llama LLM (one API key)
- **Kokoro (local)** — free TTS on your machine
- **sentence-transformers** — local embeddings for RAG (later)

## Dev practices

- **venv** — isolated Python packages in `backend/.venv`
- **`.env`** — secrets (never commit; use `.env.example` as template)
- **Git** — version control
- **Docker** — optional packaging (Phase 7)

## Concepts you will use

- Voice Activity Detection (VAD)
- Turn-taking and interruptions
- WebRTC vs WebSocket for live audio
- RAG (retrieve document chunks before each answer)
- Personas (system prompt + voice per role)

## Official docs (bookmarks)

- https://docs.pipecat.ai/pipecat/get-started/quickstart
- https://docs.pipecat.ai/api-reference/server/services/stt/groq
- https://docs.pipecat.ai/api-reference/server/services/llm/groq
- https://docs.pipecat.ai/api-reference/server/services/tts/kokoro

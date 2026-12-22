# LiveKit track — phase-wise plan

Rebuild the Pipecat voice agent on **LiveKit Agents (Python)** with zero
feature loss. Same features and persona characters; the voice providers
switch to LiveKit-native streaming ones (see Provider choices below).
Memory API contract stays (`../docs/BACKEND_API.md`).

Total API cost stays **$0 while building** (free keys + free tiers:
Deepgram, Cartesia, Groq, Gemini; LiveKit server self-hosted). Every
provider below has a free fallback, so nothing can surprise-bill you.

## Pipecat → LiveKit map

| Pipecat today | LiveKit equivalent |
|---------------|--------------------|
| Pipecat runner + SmallWebRTC transport | LiveKit room (self-hosted `livekit-server` or LiveKit Cloud free tier) + Agents worker |
| `GroqSTTService` | Deepgram Nova-3 streaming (`livekit-plugins-deepgram`); Groq Whisper fallback |
| `GoogleLLMService` (Gemini) | `google.LLM()` (`livekit-plugins-google`) — unchanged |
| `KokoroTTSService` (in-process) | Cartesia Sonic streaming (`livekit-plugins-cartesia`); local Kokoro fallback |
| VAD / endpointing (`trailing_silence_secs`) | Silero VAD (`livekit-plugins-silero`) + built-in turn detection |
| `bot.py` entry + request body (`persona_id`, `session_id`) | Worker `entrypoint(ctx)` + LiveKit room metadata / token attributes |
| `@pipecat-ai/client-js` + `small-webrtc-transport` | `livekit-client` (JS) + token fetch from `token_server.py` |
| `../backend/app/{personas,rag,memory}` | Prompts + RAG + memory reused as-is; persona voices re-mapped (Phase 2) |

## Provider choices (LiveKit-native first, free fallback each)

LiveKit fits best with streaming providers — they send partial results
while you speak instead of waiting for silence. So ears and mouth change
from the Pipecat track; each has a free fallback:

| Job | Primary (LiveKit fit) | Fallback (strict $0) |
|-----|----------------------|---------------------|
| Ears (STT) | Deepgram Nova-3 streaming — live partial transcripts, shortest pause-to-text delay | Groq Whisper (`openai.STT` via Groq `base_url`) — same key as today |
| Brain (live) | Gemini (`google.LLM()`) — unchanged, generous free tier | Groq LLM (`openai.LLM` via Groq `base_url`) — fast, free |
| Mouth (TTS) | Cartesia Sonic — first audio ~90ms, speaks while Gemini still writes | Kokoro via Kokoro-FastAPI Docker — local, unlimited, offline |
| Voice activity | Silero VAD — unchanged, it is the LiveKit standard | — |
| Doc search | ChromaDB local — unchanged, not framework-related | — |
| Memory | SQLite — unchanged, not framework-related | — |

Free-tier notes (Dec 2026): Deepgram signup includes $200 credit (lasts
a long time in dev); Cartesia Free is ~27 min of speech/month, personal
use; Gemini + Groq stay on their free keys. Switch providers with
`STT_PROVIDER` / `TTS_PROVIDER` in `.env` (`deepgram|groq`,
`cartesia|kokoro`) — no code change. If you ever pick LiveKit Cloud over
self-hosting, Deepgram/Cartesia can also run through LiveKit Inference
with no separate keys.

## Phase 0 — Setup (workbench)

- [ ] Pick the server: self-hosted `livekit-server` (Docker, local dev) vs
      LiveKit Cloud free tier. Default: self-hosted for $0 + parity.
- [ ] `livekit/` venv (Python 3.11–3.12) + `requirements.txt` install.
- [ ] Copy `env.example` → `.env`: `LIVEKIT_URL`, `LIVEKIT_API_KEY`,
      `LIVEKIT_API_SECRET`, plus `DEEPGRAM_API_KEY`, `CARTESIA_API_KEY`
      (both free tier) and existing `GROQ_API_KEY`, `GEMINI_API_KEY`.
- [ ] `token_server.py` mints a join token for a test room; `agent.py dev`
      joins it and logs `participant_connected`.
- [ ] Phase 0 spikes (1–2 hours each): (a) Deepgram vs Groq STT latency
      on your mic; (b) Cartesia vs Kokoro-FastAPI voice quality + delay.
      Keep both fallbacks wired regardless of who wins.

**Done when:** worker + token server run, and the worker sees a test
participant join the room.

## Phase 1 — First voice loop

- [x] STT: Deepgram Nova-3 streaming (`STT_PROVIDER=deepgram`), Groq
      `whisper-large-v3-turbo` fallback (`STT_PROVIDER=groq`).
- [x] LLM: `google.LLM()` with `gemini-3.5-flash-lite`, same spoken-style
      system prompt, same ~150-token reply cap.
- [x] TTS: Cartesia Sonic (`TTS_PROVIDER=cartesia`), Kokoro-FastAPI
      fallback (`TTS_PROVIDER=kokoro`).
- [x] VAD + endpointing tuned to feel like today's 0.4s trailing silence.
- [x] Greeting on join (same "greet in one short sentence" instruction).

Verified 2026-12-21: `scripts/check_phase1.py` 7/7 pass; worker joins a
LiveKit room, links to the caller, and closes cleanly; live Gemini reply
+ live Groq transcription proven; Kokoro request shape proven against a
fake speech server. Owner live mic test passed 2026-12-21: 3 spoken turns
via test_call.html against native Windows livekit-server (Docker Desktop
media path failed on the laptop, native binary works).

**Done when:** 3 back-and-forth spoken turns over a LiveKit room, same
as the Pipecat Phase 1 bar.

## Phase 2 — Personas

Same 4 roles, same prompts, new voices. Prompts imported from
`../backend/app/personas.py` (`list_personas`, `get_persona`).

- [x] Step A: persona resolved per room from token attributes / room
      metadata (`persona_id`; unknown → `general`), mirroring today's
      body keys + `PERSONA_ID` fallback. Alias keys `personaId`/`persona`
      accepted in room metadata, participant attributes, and token params.
- [x] Step B: persona system prompt → Gemini session instructions;
      persona voice → Cartesia voice id per worker job (Kokoro voice
      kept as the fallback mapping). Mapping via `CARTESIA_VOICE_SUPPORT` /
      `_TECH` / `_SALES` / `_GENERAL` with `CARTESIA_VOICE` default.
- [x] Step C: mid-call persona switch = rejoin same room (or new room with
      same `session_id`) with the new `persona_id`, transcript context kept.
      Worker watches `participant_connected` + `participant_attributes_changed`
      and hot-swaps instructions + TTS voice; `test_call.html` has a Switch
      button + session id field.
- [x] Step D: voices picked 2026-12-21 — support
      `db6b0ed5-d5d3-463d-ae85-518a07d3c2b4`, tech
      `47c38ca4-5f35-497b-b1a3-415245fb35e1`, sales
      `86faee7e-bf54-4293-bd90-076138544609`, general
      `47c38ca4-5f35-497b-b1a3-415245fb35e1` (tech and general share one
      voice); preview clips via `scripts/preview_cartesia_voices.py` into
      `livekit/previews/`; Kokoro `../backend/previews/*.wav` kept for
      fallback mode.

Verified 2026-12-21: `scripts/check_phase2.py` 8/8 pass,
`scripts/check_phase1.py` 7/7 still pass, token aliases proven over live
HTTP, preview script + all-4 greeting paths proven on the laptop.
Owner live test passed 2026-12-21: all 4 personas greet and reply;
mid-call switch works. Fixed along the way: persona join-race
(reconcile before greeting), missing `await` on `update_instructions`,
preview-script `http_context`; livekit-server pinned with `--keys`
so restarts keep working.

**Done when:** one short call per persona sounds and behaves differently,
matching today's Phase 2 bar.

## Phase 3 — Document brain (RAG)

Reuse `../backend/app/rag/` (reader + `RagStore`) and the same ChromaDB
dir + `documents/` folder, so both tracks share one index.

- [x] Step A: worker loads `RagStore(chroma_dir)` at job start; logs chunk
      count, stays silent-voiced when empty ("RAG idle" parity).
- [x] Step B: per-turn retrieval (`RAG_TOP_K`, default 2) injects chunks
      into the LLM context before reply generation (same natural-cite
      behavior), via `RagVoiceAgent.on_user_turn_completed` + one
      `developer` note per turn (old note replaced, greetings skip).
      Summary/filename questions get spanning digests and access
      questions get the attached-files list, mirroring the Pipecat track.
- [x] Step C: ingest stays one command (`../backend/scripts/ingest_docs.py`)
      plus the existing `POST /api/documents` route — no LiveKit-side copy.
- [x] Step D: RAG kill-switch via `RAG_ENABLED=0` (also false/no/off)
      honored in the worker; missing chromadb only disables RAG.

Verified 2026-12-21 (code side): `scripts/check_phase3.py` 11/11 pass,
`scripts/check_phase1.py` 7/7 + `scripts/check_phase2.py` 8/8 still
pass on server and laptop, real-ChromaDB round-trip + real-hook
injection proven on both. Needs `chromadb==1.5.9` + `tokenizers<1`
in `livekit/.venv` (see `requirements.txt`). Fixed along the way:
absolute `CHROMA_DIR` passes through verbatim (Windows `normpath`
mangles `/tmp`-style paths). Owner live proof still open: one voice
question about an uploaded PDF → correct spoken answer with a
natural cite.

**Done when:** voice question about an uploaded PDF gets a correct spoken
answer with a natural cite, same as today's Phase 3 bar.

## Phase 4 — Memory

Reuse `../backend/app/memory/` (`MemoryStore`, recall, rolling window,
summaries) and the same `memory.db`, so history survives the framework
switch and both tracks read one store.

- [x] Step A: worker opens/resumes the SQLite session on job start
      (`session_id` from room metadata; unknown/other-user → fresh id).
      `user_id` travels the same road (token params `user_id`/`userId`/`user`
      → metadata + attributes → worker), normalized like the Pipecat body.
- [x] Step B: transcript writer on LiveKit conversation events
      (user + assistant turns), replacing the Pipecat `TranscriptTap`s.
      One `conversation_item_added` handler filters to committed
      user/assistant `ChatMessage`s and enqueues into the shared `TurnSaver`.
- [x] Step C: recall injection on join — resume note for resumed sessions,
      background note otherwise (same `build_resume_note` /
      `build_background_note` helpers). Skipped when history already holds
      conversation (same-job rejoins, e.g. persona switch).
- [x] Step D: rolling-window context folding + summary/stats on leave via
      the Groq background model (same helpers as `pipeline.py`). The fold
      mirrors `rolling.py` values in the worker (`rolling.py` itself needs
      pipecat); close runs on last-participant-leave and room shutdown, and
      rejoins reopen the same session.
- [x] Step E: keep the existing read-only FastAPI (`../backend/api.py`)
      untouched — sessions, transcript, summary, metrics endpoints stay
      byte-compatible so the UI needs no memory changes.

Verified 2026-12-21 (code side): `scripts/check_phase4.py` 12/12 pass,
`scripts/check_phase1.py` 7/7 + `scripts/check_phase2.py` 8/8 +
`scripts/check_phase3.py` 11/11 still pass. Live room e2e on the server
(Docker livekit-server): join opens a per-user session, leave closes it
with stats, a second job resumes the same id with the recall note
injected, and a real Groq summary lands in the row. Needs `loguru==0.8.0`
+ `python-multipart==0.0.37` in `livekit/.venv` (see `requirements.txt`).
One backend touch: `app/memory/__init__.py` guards the pipecat-only
`TranscriptTap` import so the framework-free helpers import without
pipecat (same convention as `app/rag/__init__.py`). Owner live proof
still open: one voice call → transcript/summary/stats real in the API,
then resume that session from the other framework with context.

**Done when:** after a LiveKit call, transcript, summary, and stats return
real data; resuming the session continues with context (today's Phase 4 bar).

## Phase 5 — Web UI

Pages stay; only the voice transport swaps.

- [ ] Add `livekit-client` to `../frontend/`; new voice module fetches a
      token from `token_server.py` and joins the room (replaces the
      `@pipecat-ai/client-js` + `small-webrtc-transport` path).
- [ ] Keep every page as-is: Agent console, Personas (+ preview clips),
      Sessions (transcript/summary/metrics), login/auth.
- [ ] Persona + session selection flows through token request params
      instead of the Pipecat request body.
- [ ] Text fallback when the mic is blocked (same bar as Pipecat Phase 5).
      Full chat decided 2026-12-21: typed query → printed + spoken
      answer through the same RAG hook as voice (no test-page chat box).

**Done when:** full click-through on the LiveKit transport; text fallback
works if the mic is blocked.

## Phase 6 — Smart extras

Port, don't reinvent:

- [ ] Per-turn sentiment → mood timeline (same Groq background model).
- [ ] Post-call summary with a real decision listed.
- [ ] Latency metrics (reply gap, turn counts, duration) in `/metrics`.

**Done when:** frustrated line moves the mood timeline; summary lists a
real decision — today's Phase 6 bar.

## Phase 7 — Harden and ship

- [ ] Reconnect on mid-call drop; empty-transcript reprompt.
- [ ] Docker: `livekit-server` + worker + token server compose (alongside
      or replacing today's `docker-compose.yml`).
- [ ] README + root docs updated; demo video re-recorded on LiveKit.
- [ ] Retire-or-keep decision for the Pipecat track (keep both until the
      LiveKit demo passes the 5-turn / sub-2s-latency bar).

**Done when:** 5-turn call averages under 2s latency; mid-call restart
reconnects — today's Phase 7 bar.

## Suggested build order

Phase 0 → 1 → 2 → 4 (memory early, so later voice tests accumulate
history) → 3 → 5 → 6 → 7. Phases 2–4 reuse Pipecat code directly, so
each is mostly wiring + one live voice proof.

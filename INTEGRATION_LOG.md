# Integration log

## 2026-12-15 - Personas page (React adaptation of personas brief)

Scope: new Personas section with the 4 real personas from backend/app/personas.py
(support, tech, sales, general), one Try Now per card redirecting to the Agent
section with ?persona=<id>; unknown ids fall back to general. No GET
/api/personas route exists, so content lives in frontend/src/personas.js,
which mirrors personas.py exactly. The brief assumed plain HTML files, but the
frontend is Vite + React (user-approved migration), so this was built as React
components reusing index.css; share links use ?persona= on the SPA root.

### Break 1 - persona cards invisible after first build
- Step: personas page render check (screenshot).
- Expected: 4 visible glass cards under "Choose your agent".
- Actual: header rendered, 0 cards visible; DOM query found all 4 cards with
  correct names/chips/buttons (present but opacity 0).
- Root cause: .pers-card used `animation: card-in ...` but no @keyframes
  card-in exists in index.css (only settle-title and others), so the entrance
  never ran and opacity stayed 0.
- Fix: .pers-card now uses the existing settle-title entrance with a
  translateY(12px) base (same pattern as .sess-card); added transform:none to
  the .pers-card reduced-motion override.
- Re-test: rebuilt on laptop, re-staged dist, re-screenshotted - 4 cards
  visible with icon, name, one-liner, chips, Try Now. PASS.

### Verification (laptop build output, headless browser, zero console errors)
- 4 cards render: Customer Support (5 chips), Technical Expert (5), Sales
  Assistant (5), General Assistant (4), each with SVG icon + Try Now. PASS.
- Try Now card 1 -> URL ?persona=support, agent shows Customer Support. PASS.
- Try Now card 3 -> URL ?persona=sales, agent shows Sales Assistant. PASS.
- Direct open ?persona=bogus -> Agent boots General Assistant. PASS.
- Resource hosts: only 127.0.0.1 + fonts.googleapis.com + fonts.gstatic.com
  (no external image hosts; icons are inline SVG). PASS.
- Home hero screenshot unchanged (title, sub, button, silhouette, cards). PASS.

### Not covered
- Narrow/mobile layout: could not resize the headless viewport; CSS uses an
auto-fit grid plus 1 column under 620px (by construction, needs a human look).
- Reduced-motion behavior: override rule is in the CSS but was not run with
  the OS setting on.
- Live backend feed: API was not running, so the page renders from the
  personas.js mirror (backend persona edits must update that file too).

## 2026-12-15 - Agent console Phase 1 (frontend-only, React adaptation)

Scope: agent console (header + transcript + live transcription + composer
type/mic/attach + docs) as React components reusing index.css; all dummy
data in frontend/src/agent-dummy.js; all behavior in the AgentAPI adapter
(frontend/src/agent-api.js, 9 TODO(BACKEND) markers). No backend calls:
isolation grep for fetch(/WebSocket/RTCPeerConnection/8000/7860 across
frontend/src returned CLEAN. backend/ untouched. Verified with API :8000
and bot :7860 confirmed stopped on the laptop.

Adaptations vs the brief: frontend is Vite + React (user-approved), so no
agent.html/agent.js pair - AgentConsole.jsx + adapter instead; page loads
always boot home per the user's refresh rule, so ?persona= pre-selects the
voice (visible after clicking Agent) instead of jumping straight there.

### Break 1 - auto-scroll stranded mid-stream
- Step: send with transcript pinned to bottom; expect scrollTop == maxTop.
- Expected: 733 == 733. Actual: scrollTop 604 vs maxTop 733 after reply.
- Root cause: programmatic scrollTop sets fire async scroll events; with
  new chunks landing between the set and the event, the handler read a
  large gap and flipped stick=false mid-stream, so later chunks stopped
  scrolling.
- Fix: lockRef guards programmatic scrolls - the scroll handler ignores
  the next scroll event after each programmatic set (AgentConsole.jsx).
- Re-test: rebuilt, restaged, re-ran the flow - scrollTop 222 == maxTop
  222 exactly at bottom. PASS. Scroll-up pause re-checked on the fixed
  build (stayed 0 while turns arrived). PASS.

### Verification (laptop build output, headless browser, zero console errors)
- Console loads: header Customer Support (from ?persona=support), 8 dummy
  turns (4 user + 4 agent), live box, composer, 3 docs. PASS.
- Type + send: user bubble, thinking indicator, word-by-word streamed
  reply (observer log), speaking state on then off. PASS.
- Mic: recording state, interim words streamed into the on-page live box
  (observer: Listening... -> full line), stop commits a spoken turn and a
  reply follows. PASS.
- Attach notes.txt: progress 0-90%, ingested line with 5 chunks, docs
  list 3 -> 4. Attach photo.png: clean rejection, list unchanged. PASS.
- Send-while-thinking: rapid double send added exactly one user+agent
  pair; second send ignored with text left in the box. PASS.
- Switcher: sales swap updates header + URL, turns kept. PASS.
- ?persona=bogus boots General Assistant. PASS.
- ?demo=empty: 0 turns + empty message; send works from empty. PASS.
- ?demo=mic-denied: friendly error, no recording, typing works. PASS.
- Reload: transcript + docs reset to dummy initial (nothing kept). PASS.
- Personas (4 cards) + home (title + silhouette) still fine. PASS.

### Not covered
- Narrow/mobile layout: headless viewport cannot resize; CSS rules in
  place by construction, needs a human look.
- Reduced-motion: override rules in CSS, behavior not run with OS on.

## 2026-12-15 - Full-stack integration (Phase 2)

### Automated checks
- backend/scripts/check_*.py (7 scripts): all PASS on laptop venv.
- FastAPI TestClient: GET /api/personas (4), GET /api/documents, POST /api/documents (txt ingest).
- frontend: `npm run build` PASS; grep frontend/src for DUMMY_|agent-dummy|simulated → clean.

### Proxy / CORS
- CORS on api.py for localhost:5173 and 127.0.0.1:5173.
- Vite dev: `/api/offer` → :7860 (WebRTC), `/api` → :8000 (memory + personas + documents).
- Production builds use `VITE_API_BASE` / `VITE_BOT_BASE` when set.

### Not manually verified in this pass (needs run_api + run_bot + browser)
- Live WebRTC connect, typed + spoken golden rule with real audio.
- Phase D integrated walkthrough (RAG mid-call, persona switch audio, resume live call).
- Persona preview WAV playback on cards.


## 2026-12-15 - Login page + frontend auth gate (Phase 1)

Scope: Login.jsx on the same .sky stack, auth.js adapter (sessionStorage /
localStorage when Remember me), root gate in main.jsx, Sign out in nav.
Phase 1 rule: any well-formed email + password length >= 8 (no fixed credentials in source).
Human demo: you@example.com / password123 (documented here only).
No auth fetch calls.

### Verification
- npm run build: PASS.
- vite preview :5173 HTTP 200.
- AuthAPI node smoke: empty fields rejected; login + logout PASS.
- App.jsx section routing grep unchanged for home, agent, personas, sessions, about.

### Not covered
- Full Playwright UI (playwright not installed); use npm run dev for manual UI pass.

## 2026-12-15 - Sign up + Log in tabs

Added Sign up mode on Login.jsx (tabs + forms). AuthAPI.signup + browser-local user registry (vocari.auth.users). Login now requires a registered account. TODO(BACKEND): POST /api/auth/register.


## 2026-12-15 - Per-account session isolation

Cause: memory API and voice pipeline stored all calls in one global list (user_id stayed default local).
Fix: scope by signed-in email via X-Vocari-User on API requests and user_id on WebRTC connect; list/get session endpoints filter by user; new calls tagged with account on create_session.
Restart run_api + run_bot after pull. Old rows with user_id=local no longer appear for logged-in accounts; new calls after sign-in are private per email.
 check_api.py: PASS with two-user isolation test.


## 2026-12-15 - Wiped call memory database

Deleted backend/data/memory.db (+ WAL/SHM), re-ran setup_db.py. Fresh empty sessions/turns tables. Per-user isolation remains (X-Vocari-User + pipeline user_id). Restart API + bot before testing.


## 2026-12-15 - Persona ignored (always general) on WebRTC connect

Cause: client sends requestData (camelCase) but FastAPI SmallWebRTCRequest only bound request_data, so persona_id never reached the bot.
Fix: webrtc_offer_body middleware in bot.py + merge_runner_body in bot(); verified tech persona resolves. Restart run_bot.


## 2026-12-15 - RAG upload-only (no seed policy)

Removed backend/documents/test-policy.txt and phase2-test.txt; reset Chroma collection (0 chunks). RAG processor now uses chroma_dir and skips retrieval until POST /api/documents (Agent attach). Do not use ingest_docs.bat with seed files in production. Restart API + bot.


## 2026-12-15 Persona WebRTC fix

**Root cause:** Pipecat  uses FastAPI  binding. The JS client sends , but FastAPI ignores camelCase and nested mapping, so  was always . The bot then defaulted to **general** (greeting mentions summaries/reminders/research).

**Fix:**  hooks  and wraps POST  to parse JSON via .  calls  before .

**Verify:** restart , hard-refresh UI, pick Sales Assistant, say hi � bot log should show . Run .

## 2026-12-16 - Resume past session opened a new chat (fixed)

Symptom: Past sessions -> open a session -> "Resume this conversation"
landed on the Agent console with an empty transcript and a NEW session id;
the old conversation was not continued (same for the card Resume button).

Root cause (frontend-only; the backend resume path was already correct):
- App.jsx selectPersona() always ran setResumeId(null).
- Agent.jsx, while loading the resumed session, called
  onSelectPersona(row.persona_id) to sync the voice, which cleared
  resumeId/contextId mid-load. The load effect re-ran with contextId=null,
  wiped the resume state, and AgentConsole.beginFresh() minted a new id.
- The load effect also depended on the unstable onSelectPersona function
  identity, so it could refetch on every parent re-render.

Fix (frontend/src/App.jsx, frontend/src/Agent.jsx):
- App.jsx keeps selectPersona() for manual voice switches (fresh chat) and
  adds syncPersona(), which updates the voice + ?persona= URL without
  clearing resumeId. Both plus resumeSession are now useCallback-stable.
- Agent.jsx calls onSyncPersona (only when the voice actually differs) via
  latest-refs, and its load effect depends only on [contextId].
- A manual voice switch still starts a fresh chat, as before.

Verification: production build passes (vite build); resume flow traced end
to end (Sessions -> resumeId -> AgentSection loads turns ->
setResume(sessionId) before voice connect -> same id sent in the offer
body -> backend resumes the SQLite session and injects the resume note).

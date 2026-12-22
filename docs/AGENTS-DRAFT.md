# AGENTS.md — standing rules for every coding agent in this repo

Read this file before acting on any instruction in this repo. It covers both
voice tracks: Pipecat (`backend/` + `frontend/src/engines/pipecat/`) and
LiveKit (`livekit/` + `frontend/src/engines/livekit/`).

## Workflow (non-negotiable)

1. Test where you build. Ship only tested code to the other machine, and
   verify the copy (hash check) before reporting done.
2. Never move secrets across machines. Each machine's `.env` files are
   managed by the owner; only example values live in `env.example` files.
3. Keep every check green. The LiveKit track has four suites — run all of
   them from `livekit/` after any change there:
   `.venv/Scripts/python.exe scripts/check_phaseN.py` on Windows,
   `.venv/bin/python scripts/check_phaseN.py` on Linux.

## Build loop (generate → test → fix → ship)

When asked to generate something (feature, fix, script, page):
1. Generate it on the server first — never write untested code to the laptop.
2. Test it there. On any failure, fix it and re-test; repeat until every
   issue is solved and the relevant checks pass.
3. Only then copy the tested files to the laptop folder, and verify each
   copy (hash check) before reporting done.

## Reuse, don't duplicate

- Personas, RAG, and memory are framework-free and shared:
  `backend/app/personas.py`, `backend/app/rag/`, `backend/app/memory/`.
  The LiveKit worker imports them; never copy them into `livekit/`.
- Both tracks share one ChromaDB index (`backend/data/chroma`) and one
  call database (`backend/data/memory.db`).
- The memory API contract (`docs/BACKEND_API.md`) is frozen: sessions,
  transcript, summary, and metrics endpoints stay byte-compatible.

## Code style

- Single-line `#` comments in Python (no multi-line comment blocks).
- One README rule: instructions live in the root `README.md` plus `docs/`;
  never add per-folder READMEs.
- No runner scripts under `livekit/` (no `.bat`/`.ps1`/`.sh`): the owner
  runs all commands manually, so document copy-paste steps instead.

## Environments

- Two venvs, never mixed: `backend/.venv` (Pipecat) and `livekit/.venv`
  (LiveKit plus the shared RAG/memory helpers).
- A new dependency means pinning it in the right `requirements.txt` and
  installing it in the matching venv on every machine that runs the code.

## Verify before claiming done

- Reproduce first, fix at the root cause, keep the change minimal.
- Run the repo's own checks for the area touched; a patch you never saw
  pass is not done.
- Report the actual stage: edited, tested, synced, live-verified — and
  name what remains unchecked.

## Standing gotchas

- Run the LiveKit worker and checks with a short TMPDIR; very long temp
  paths break worker child processes (`AF_UNIX path too long`).
- In Windows shell commands use forward slashes (`livekit/.venv/...`);
  single backslashes get eaten.
- Start `livekit-server` with `--keys` pinned to the `.env` values, or
  restarts invalidate tokens.
- Never commit binaries, `.env` files, `backend/data/`, or user documents
  (see `.gitignore`).

# Summarize a finished call from its transcript (Phase 4 step D).
# The summary comes from the reserved Groq background model; stats are
# computed locally from turn timestamps. Runs after hang-up, never in a call.

from __future__ import annotations

import asyncio
import json
from datetime import datetime

import httpx
from loguru import logger

from app.memory.store import MemoryStore

GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions"
SUMMARY_SYSTEM = (
    "Summarize a voice call transcript in plain sentences under three short "
    "headings: Topics, Decisions, Action items. No bullets, no markdown, "
    "no greeting. Say 'none' under a heading with nothing to report."
)
MAX_SUMMARY_TURNS = 60


def _parse_ts(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def compute_stats(store: MemoryStore, session_id: str) -> dict:
    turns = store.get_turns(session_id)
    gaps: list[float] = []
    last_user_at = None
    for turn in turns:
        at = _parse_ts(turn.started_at)
        if turn.speaker == "user":
            last_user_at = at
        elif last_user_at is not None and at is not None:
            gaps.append((at - last_user_at).total_seconds())
            last_user_at = None
    duration_s = None
    if turns:
        first = _parse_ts(turns[0].started_at)
        last = _parse_ts(turns[-1].started_at)
        if first is not None and last is not None:
            duration_s = max(0.0, (last - first).total_seconds())
    return {
        "turns": len(turns),
        "user_turns": sum(1 for t in turns if t.speaker == "user"),
        "assistant_turns": sum(1 for t in turns if t.speaker == "assistant"),
        "user_chars": sum(len(t.text) for t in turns if t.speaker == "user"),
        "assistant_chars": sum(
            len(t.text) for t in turns if t.speaker == "assistant"
        ),
        "duration_s": round(duration_s, 1) if duration_s is not None else None,
        "avg_reply_gap_s": round(sum(gaps) / len(gaps), 1) if gaps else None,
    }


def _transcript_text(store: MemoryStore, session_id: str) -> str:
    turns = store.get_turns(session_id)[-MAX_SUMMARY_TURNS:]
    return "\n".join(f"{t.speaker}: {t.text}" for t in turns)


async def generate_summary(transcript: str, *, api_key: str, model: str) -> str:
    async with httpx.AsyncClient(timeout=60) as client:
        response = await client.post(
            GROQ_CHAT_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "messages": [
                    {"role": "system", "content": SUMMARY_SYSTEM},
                    {"role": "user", "content": transcript},
                ],
                "temperature": 0.2,
                "max_tokens": 500,
            },
        )
        response.raise_for_status()
        data = response.json()
    return str(data["choices"][0]["message"]["content"]).strip()


async def summarize_session(
    store: MemoryStore,
    session_id: str,
    *,
    groq_api_key: str,
    groq_model: str,
) -> None:
    # Compute stats, ask Groq for a summary, store both. Never raises.
    try:
        stats = await asyncio.to_thread(compute_stats, store, session_id)
        await asyncio.to_thread(store.set_stats, session_id, json.dumps(stats))
        transcript = await asyncio.to_thread(_transcript_text, store, session_id)
        if not transcript.strip():
            logger.info(
                "memory: session {} has no turns, summary skipped", session_id
            )
            return
        summary = await generate_summary(
            transcript, api_key=groq_api_key, model=groq_model
        )
        await asyncio.to_thread(store.set_summary, session_id, summary)
        logger.info(
            "memory: session {} summary saved ({} chars)", session_id, len(summary)
        )
    except Exception as exc:
        logger.warning("memory: session {} summary failed ({})", session_id, exc)

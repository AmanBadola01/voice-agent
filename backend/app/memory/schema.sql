-- Phase 4 memory tables: one row per call, one row per turn.
-- Safe to apply more than once. Timestamps are UTC ISO-8601 text.

CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    persona_id TEXT NOT NULL DEFAULT 'general',
    user_id TEXT NOT NULL DEFAULT 'local',
    started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ended_at TEXT,
    recording_path TEXT,
    summary TEXT,
    stats TEXT
);

CREATE TABLE IF NOT EXISTS turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    speaker TEXT NOT NULL CHECK (speaker IN ('user', 'assistant')),
    text TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    ended_at TEXT,
    latency_ms INTEGER
);

CREATE INDEX IF NOT EXISTS turns_session_idx ON turns (session_id, id);

-- Phase 0 latency: one row of per-stage gaps per measured assistant turn.
-- All gaps are milliseconds; NULL means that mark never arrived.
CREATE TABLE IF NOT EXISTS turn_latency (
    turn_id INTEGER PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,
    stt_to_llm_ms INTEGER,
    llm_span_ms INTEGER,
    llm_to_tts_ms INTEGER,
    total_ms INTEGER
);

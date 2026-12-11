# Loads environment variables and shared settings for the voice bot backend.

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv


_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ENV_PATH = _BACKEND_DIR / ".env"

# Live-answer model runs on Gemini (generous free tier); Groq keeps STT + background tasks.
_DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

# Groq chat model, kept for background tasks (summary/sentiment) in later phases.
_DEFAULT_GROQ_LLM_MODEL = "openai/gpt-oss-120b"


def _load_env_file() -> None:
    # Load .env from the backend folder so secrets stay next to the venv.
    load_dotenv(_ENV_PATH, override=False)


@dataclass(frozen=True)
class RagSettings:
    chroma_dir: str
    docs_dir: str
    top_k: int


@dataclass(frozen=True)
class Settings:
    groq_api_key: str
    gemini_api_key: str
    gemini_model: str
    groq_llm_model: str
    groq_stt_model: str
    kokoro_voice: str
    system_prompt: str
    chroma_dir: str
    rag_docs_dir: str
    rag_top_k: int
    rag_enabled: bool


def _require_key(name: str) -> str:
    # Read one API key and fail fast with a helpful message if it is missing.
    value = os.getenv(name, "").strip()
    if not value:
        raise ValueError(
            f"{name} is not set. Copy backend/env.example to backend/.env and add your key."
        )
    return value


def get_rag_settings() -> RagSettings:
    # Read RAG settings without needing API keys (ingest runs fully locally).
    _load_env_file()
    return RagSettings(
        chroma_dir=os.getenv("CHROMA_DIR", "") or str(_BACKEND_DIR / "data" / "chroma"),
        docs_dir=os.getenv("RAG_DOCS_DIR", "") or str(_BACKEND_DIR / "documents"),
        top_k=int(os.getenv("RAG_TOP_K", "") or "3"),
    )


def get_settings() -> Settings:
    # Read settings from the environment and fail fast if a key is missing.
    _load_env_file()
    rag = get_rag_settings()
    return Settings(
        groq_api_key=_require_key("GROQ_API_KEY"),
        gemini_api_key=_require_key("GEMINI_API_KEY"),
        gemini_model=os.getenv("GEMINI_MODEL", _DEFAULT_GEMINI_MODEL),
        groq_llm_model=os.getenv("GROQ_LLM_MODEL", _DEFAULT_GROQ_LLM_MODEL),
        groq_stt_model=os.getenv("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
        kokoro_voice=os.getenv("KOKORO_VOICE", "af_heart"),
        system_prompt=os.getenv(
            "SYSTEM_PROMPT",
            (
                "You are a helpful call-center voice assistant. "
                "Keep replies short and spoken-friendly: no bullets, emojis, or markdown. "
                "Answer clearly in one or two sentences unless the user asks for more."
            ),
        ),
        chroma_dir=rag.chroma_dir,
        rag_docs_dir=rag.docs_dir,
        rag_top_k=rag.top_k,
        rag_enabled=os.getenv("RAG_ENABLED", "1").strip().lower()
        not in ("0", "false", "no", "off"),
    )

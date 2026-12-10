# Safe key check: prints only presence and length, never the secret values.
import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

for name in ("GROQ_API_KEY", "GEMINI_API_KEY"):
    value = os.getenv(name, "").strip()
    looks_real = bool(value) and "your_" not in value and "here" not in value
    print(name, "looks set:", looks_real, "len:", len(value))

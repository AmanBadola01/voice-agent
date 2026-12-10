# Generate short Kokoro WAV previews for each persona (Phase 2 step D).

from __future__ import annotations

import sys
import wave
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro
from loguru import logger

# Run from backend/ or backend/scripts/
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.personas import Persona, list_personas  # noqa: E402
from pipecat.services.kokoro.tts import (  # noqa: E402
    KOKORO_CACHE_DIR,
    _ensure_model_files,
)

OUTPUT_DIR = BACKEND_DIR / "previews"
MODEL_PATH = KOKORO_CACHE_DIR / "kokoro-v1.0.onnx"
VOICES_PATH = KOKORO_CACHE_DIR / "voices-v1.0.bin"


def write_wav(path: Path, audio: np.ndarray, sample_rate: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    clipped = np.clip(audio, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())


def synthesize_preview(kokoro: Kokoro, persona: Persona) -> tuple[np.ndarray, int]:
    text = persona.preview_line.strip()
    if not text:
        raise ValueError(f"Persona {persona.id} has empty preview_line")
    audio, sample_rate = kokoro.create(text, voice=persona.kokoro_voice, speed=1.0)
    return audio, int(sample_rate)


def main() -> int:
    logger.info("Ensuring Kokoro model files (first run may download)...")
    _ensure_model_files(MODEL_PATH, VOICES_PATH)

    kokoro = Kokoro(str(MODEL_PATH), str(VOICES_PATH))
    personas = list_personas()
    logger.info("Writing {} preview file(s) to {}", len(personas), OUTPUT_DIR)

    for persona in personas:
        out_path = OUTPUT_DIR / f"{persona.id}.wav"
        audio, sample_rate = synthesize_preview(kokoro, persona)
        write_wav(out_path, audio, sample_rate)
        logger.info(
            "  {} — {} (voice={}, {:.1f}s)",
            out_path.name,
            persona.display_name,
            persona.kokoro_voice,
            len(audio) / sample_rate,
        )

    logger.info("Done. Open files in {} with any audio player.", OUTPUT_DIR)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

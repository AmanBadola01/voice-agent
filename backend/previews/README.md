# Persona voice previews

Short WAV samples for each persona (`support`, `tech`, `sales`, `general`).

Regenerate after changing Kokoro voices or preview lines in `app/personas.py`:

```bat
cd backend
scripts\preview_voices.bat
```

No Groq or Gemini keys required. Uses the same local Kokoro models as the voice bot.

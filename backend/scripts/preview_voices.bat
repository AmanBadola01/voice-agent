@echo off
REM Generate backend/previews/*.wav for each persona (Kokoro, no API keys).
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python scripts\preview_voices.py %*

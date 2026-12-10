@echo off
REM Creates backend/.venv with Python 3.12 via uv and installs requirements.txt locally.
setlocal

cd /d "%~dp0.."

where uv >nul 2>&1
if errorlevel 1 (
  echo uv is not on PATH. Install from https://docs.astral.sh/uv/getting-started/
  exit /b 1
)

echo [voice-agent] Installing Python 3.12 for this project only (via uv) ...
uv python install 3.12

echo [voice-agent] Creating .venv with Python 3.12 ...
uv venv --python 3.12 .venv
if errorlevel 1 exit /b 1

echo [voice-agent] Installing pip packages into .venv (not global) ...
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
if errorlevel 1 exit /b 1

echo.
echo Done. Run:  scripts\run_bot.bat
if not exist .env (
  echo Copy env.example to .env and set GROQ_API_KEY before running.
)
endlocal

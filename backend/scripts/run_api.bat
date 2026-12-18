@echo off
REM Start the read-only memory lookup API (Phase 4 step E).
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python.exe -m uvicorn api:app --host 127.0.0.1 --port 8000 --log-level info

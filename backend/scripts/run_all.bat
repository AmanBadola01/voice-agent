@echo off
REM Start the whole backend with one command: memory API + voice bot.
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python.exe scripts\run_all.py %*

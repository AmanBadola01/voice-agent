@echo off
REM Create the Postgres database + tables for Phase 4 (safe to re-run).
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python.exe scripts\setup_db.py

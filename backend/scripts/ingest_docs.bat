@echo off
REM Ingest documents into ChromaDB for voice RAG (local, no API keys).
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python.exe scripts\ingest_docs.py %*

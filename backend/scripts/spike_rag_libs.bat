@echo off
REM Step A spike: verify chromadb, pypdf, python-docx in backend/.venv.
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
.venv\Scripts\python.exe scripts\spike_rag_libs.py

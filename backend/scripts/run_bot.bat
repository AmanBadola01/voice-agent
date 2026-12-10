@echo off
REM Run the voice bot using only the local venv Python (WebRTC transport).
cd /d "%~dp0.."
if not exist .venv\Scripts\python.exe (
  echo Run scripts\setup_venv.bat first.
  exit /b 1
)
REM -t webrtc: Playground must use WebRTC, not WebSocket (WS needs extra deps).
.venv\Scripts\python bot.py -t webrtc --ice-servers stun:stun.l.google.com:19302 %*

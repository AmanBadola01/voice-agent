# Windows setup notes

## Python version

Pipecat needs **Python 3.11–3.14**. If you only have 3.15 installed, run `backend/scripts/setup_venv.bat`. It uses **uv** to install **3.12** into the project (not your global Python).

## Virtual environment only

All packages install under `backend/.venv`. Do not `pip install` into global Python for this project.

## If you see `DLL load failed while importing loudness`

Pipecat uses native libraries (ONNX). On Windows you usually need:

1. **Microsoft Visual C++ 2015–2022 Redistributable (x64)**  
   `winget install Microsoft.VCRedist.2015+.x64`
2. Close and reopen the terminal after installing.

Test:

```bat
cd backend
.venv\Scripts\python -c "import loudness; print('ok')"
```

## Pipecat Playground: WebRTC, not WebSocket

If **Connect** fails with `websocket connection closed. Code: 1006`:

1. Stop the bot (Ctrl+C) and start again with `scripts\run_bot.bat` (it uses **WebRTC**).
2. In the browser, open the transport dropdown (top bar) and choose **WebRTC** (not WebSocket).
3. Click **Connect** again.

WebSocket is not what this project uses in Phase 1.

## Groq key

Copy `backend/env.example` to `backend/.env` and set `GROQ_API_KEY`.

# Start the whole backend with one command: memory API + voice bot.
#
# Usage (from backend/):
#   scripts\run_all.bat               API (:8000) + voice bot (:7860), one terminal
#   scripts\run_all.bat --api-only    memory API only
#   scripts\run_all.bat --bot-only    voice bot only
#
# Log lines are prefixed with [api] / [bot]. If either process exits,
# the other is stopped too. Ctrl+C stops everything.

from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent

API_CMD = [
    sys.executable,
    "-u",
    "-m",
    "uvicorn",
    "api:app",
    "--host",
    "127.0.0.1",
    "--port",
    "8000",
    "--log-level",
    "info",
]
# Log level: the runner forces DEBUG on the bot; bot() re-applies LOG_LEVEL itself.
BOT_CMD = [
    sys.executable,
    "-u",
    "bot.py",
    "-t",
    "webrtc",
    "--ice-servers",
    "stun:stun.l.google.com:19302",
]


class _Done(Exception):
    pass


def _stream(prefix: str, proc: subprocess.Popen[str]) -> None:
    assert proc.stdout is not None
    for line in proc.stdout:
        print(f"[{prefix}] {line}", end="", flush=True)


def _launch(name: str, cmd: list[str]) -> subprocess.Popen[str]:
    # Force UTF-8 both ways: a piped stdout on Windows defaults to
    # cp1252, which crashes on Pipecat's box-drawing banner — first in
    # the child (print), then here (read). errors="replace" keeps one
    # stray byte from ever killing the streaming thread again.
    env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"}
    proc = subprocess.Popen(
        cmd,
        cwd=BACKEND_DIR,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        encoding="utf-8",
        errors="replace",
        env=env,
    )
    threading.Thread(target=_stream, args=(name, proc), daemon=True).start()
    return proc


def main(argv: list[str]) -> int:
    # Our own output must survive the banner lines we forward when
    # redirected to a file (consoles already handle Unicode, so only
    # switch when stdout is not a console).
    if not sys.stdout.isatty():
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    api_only = "--api-only" in argv
    bot_only = "--bot-only" in argv
    if api_only and bot_only:
        print("Pick only one of --api-only / --bot-only.")
        return 2

    procs: dict[str, subprocess.Popen[str]] = {}
    if not bot_only:
        procs["api"] = _launch("api", API_CMD)
        print("[run] memory API starting on http://127.0.0.1:8000", flush=True)
    if not api_only:
        procs["bot"] = _launch("bot", BOT_CMD)
        print(
            "[run] voice bot starting "
            "(client usually at http://localhost:7860/client)",
            flush=True,
        )

    exit_code = 0
    try:
        while True:
            for name, proc in procs.items():
                code = proc.poll()
                if code is not None:
                    print(
                        f"[run] {name} exited with code {code}; "
                        "stopping the rest.",
                        flush=True,
                    )
                    exit_code = code
                    raise _Done
            time.sleep(0.5)
    except _Done:
        pass
    except KeyboardInterrupt:
        print("\n[run] stopping...", flush=True)
    finally:
        for proc in procs.values():
            if proc.poll() is None:
                proc.terminate()
        for proc in procs.values():
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
    return exit_code


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))

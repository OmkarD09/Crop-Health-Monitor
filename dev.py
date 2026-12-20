"""Run both local servers in the foreground, with a single shutdown path."""
import asyncio
import socket
import subprocess
import sys

import httpx
import uvicorn
from alembic import command
from alembic.config import Config

from app.database import ROOT

RUNNING = ROOT / ".dev-running"
STOP = ROOT / ".dev-stop"
URL = "http://127.0.0.1:5174"


async def serve():
    api = uvicorn.Server(uvicorn.Config("app.main:app", host="127.0.0.1", port=8001))
    vite = subprocess.Popen(
        ["node", "node_modules/vite/bin/vite.js"], cwd=ROOT / "frontend"
    )
    task = asyncio.create_task(api.serve())
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            for _ in range(60):
                if vite.poll() is not None or task.done():
                    raise RuntimeError("A server exited during startup.")
                if api.started:
                    try:
                        response = await client.get(URL + "/api/health")
                    except httpx.ConnectError:
                        pass
                    else:
                        if response.status_code != 200:
                            raise RuntimeError("Check database and PostGIS availability.")
                        print(f"Ready at {URL}  |  Ctrl+C stops the web servers.", flush=True)
                        break
                await asyncio.sleep(0.25)
            else:
                raise RuntimeError("Timed out waiting for the Vite proxy.")
        while not STOP.exists() and not api.should_exit:
            if vite.poll() is not None or task.done():
                raise RuntimeError("A development server exited unexpectedly.")
            await asyncio.sleep(0.25)
    finally:
        api.should_exit = True
        if vite.poll() is None:
            vite.terminate()
        vite.wait(timeout=5)
        await task


def main():
    for port in (5174, 8001):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                sys.exit(f"Port {port} is busy. Check for an existing server.")
    try:
        RUNNING.touch(exist_ok=False)
    except FileExistsError:
        sys.exit("A launch is already active. See docs/SETUP.md for crash recovery.")
    try:
        STOP.unlink(missing_ok=True)
        command.upgrade(Config(str(ROOT / "backend/alembic.ini")), "head")
        asyncio.run(serve())
    except KeyboardInterrupt:
        pass
    finally:
        STOP.unlink(missing_ok=True)
        RUNNING.unlink(missing_ok=True)


if __name__ == "__main__":
    main()

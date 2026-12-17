"""Run browser acceptance on a disposable database. Requires free ports 8001 and 5174."""
import os
import socket
import subprocess
import sys
import time
from uuid import uuid4

import httpx
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app.database import ROOT, connect


def main():
    for port in (8001, 5174):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
    name = "monitor_test_" + uuid4().hex
    processes = []
    with connect(autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            engine = create_engine("postgresql+psycopg://", creator=lambda: connect(name), poolclass=NullPool)
            with engine.connect() as conn:
                conn.exec_driver_sql("CREATE EXTENSION postgis")
                conn.commit()
                config = Config(str(ROOT / "backend/alembic.ini"))
                config.attributes["connection"] = conn
                command.upgrade(config, "head")
            engine.dispose()
            env = {**os.environ, "DB_NAME": name}
            with open(ROOT / "phase2-browser.log", "w") as log:
                processes.append(subprocess.Popen([sys.executable, "-m", "uvicorn", "app.main:app",
                    "--host", "127.0.0.1", "--port", "8001"], env=env, stdout=log, stderr=log))
                processes.append(subprocess.Popen(["node", "node_modules/vite/bin/vite.js"],
                    cwd=ROOT / "frontend", stdout=log, stderr=log))
                with httpx.Client(timeout=3, trust_env=False) as client:
                    for _ in range(90):
                        if any(p.poll() is not None for p in processes):
                            raise RuntimeError("Server exited. Inspect phase2-browser.log.")
                        try:
                            if client.get("http://127.0.0.1:5174/api/health").status_code == 200:
                                break
                        except httpx.HTTPError:
                            pass
                        time.sleep(.5)
                    else:
                        raise RuntimeError("Local servers did not start.")
                subprocess.run(["node", "tests/farms.mjs"], cwd=ROOT / "frontend", check=True)
                subprocess.run(["node", "tests/browser.mjs"], cwd=ROOT / "frontend", check=True)
        finally:
            for process in reversed(processes):
                if process.poll() is None:
                    process.terminate()
                process.wait(timeout=10)
            # Only the generated disposable database is removed.
            admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))


if __name__ == "__main__":
    main()

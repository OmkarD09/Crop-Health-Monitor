import asyncio
from unittest.mock import MagicMock

import httpx
import psycopg
import pytest

from app import main


async def request():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=main.app), base_url="http://test"
    ) as client:
        return await client.get("/api/health")


@pytest.mark.parametrize("stage,code,database,postgis", [
    ("ok", 200, "connected", "available"),
    ("connect", 503, "unavailable", "unknown"),
    ("query", 503, "unavailable", "unknown"),
    ("extension", 503, "connected", "unavailable"),
])
def test_health(monkeypatch, stage, code, database, postgis):
    error = psycopg.OperationalError("secret-password")
    connect = MagicMock()
    if stage == "connect":
        connect.side_effect = error
    cursor = connect.return_value.__enter__.return_value.execute.return_value
    cursor.fetchone.side_effect = [
        error if stage == "query" else (1,),
        error if stage == "extension" else ("3.7.0",),
    ]
    monkeypatch.setattr(main, "connect", connect)
    response = asyncio.run(request())
    assert response.status_code == code
    assert response.headers["cache-control"] == "no-store"
    assert response.json() == {
        "status": "healthy" if code == 200 else "unhealthy",
        "database": database,
        "postgis": postgis,
    }
    assert "secret-password" not in response.text


def test_invalid_configuration(monkeypatch):
    monkeypatch.setenv("DB_PORT", "bad-port")
    response = asyncio.run(request())
    assert response.status_code == 503
    assert "bad-port" not in response.text

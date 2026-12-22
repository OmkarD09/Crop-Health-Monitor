"""Integration tests for optional 7/12, 8A, and Ferfar land_record persistence."""
import asyncio
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, main
from app.database import ROOT, connect

PASSWORD = "a memorable testing passphrase"
SHAPE = {"type": "Polygon", "coordinates": [[[75.4, 19.48], [75.402, 19.48], [75.402, 19.482], [75.4, 19.482]]]}
FARM_PAYLOAD = {"name": "Paithan Plot", "crop": "Cotton", "sowing_date": "2026-06-15", "boundary": SHAPE}


@pytest.fixture
def database(monkeypatch):
    name = "monitor_test_" + uuid4().hex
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
            monkeypatch.setenv("DB_NAME", name)
            accounts.attempts.clear()
            yield name
            engine.dispose()
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


class Client:
    def __init__(self):
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:5174",
            headers={"origin": "http://127.0.0.1:5174"},
        )

    def request(self, method, url, **kwargs):
        return asyncio.run(self.client.request(method, "/api" + url, **kwargs))

    def register(self, name):
        res = self.request("POST", "/auth/register", json={
            "username": name, "display_name": "Farmer", "password": PASSWORD
        })
        assert res.status_code == 201, res.text
        self.client.headers["x-csrf-token"] = res.json()["csrf_token"]
        return res


def test_land_record_persistence_and_ownership(database):
    owner = Client()
    owner.register("owner_lr")
    created = owner.request("POST", "/farms", json=FARM_PAYLOAD)
    assert created.status_code == 201, created.text
    farm = created.json()
    assert farm["land_record"] is None

    payload = {
        "district": "Chhatrapati Sambhajinagar",
        "taluka": "Paithan",
        "village": "Dhangaon",
        "gatSurveyNo": "142/2A",
        "khata8aNo": "584",
        "ferfarNo": "2914",
        "areaUnit": "hectare_are",
        "declaredPrimary": "4",
        "declaredAre": "66",
    }
    updated = owner.request("PATCH", f"/farms/{farm['id']}/land-record", json=payload)
    assert updated.status_code == 200, updated.text
    saved = updated.json()["land_record"]
    assert saved["gatSurveyNo"] == "142/2A"
    assert saved["khata8aNo"] == "584"
    assert saved["ferfarNo"] == "2914"
    assert saved["declaredPrimary"] == "4"
    assert saved["declaredAre"] == "66"
    assert saved["updatedAt"]

    fetched = owner.request("GET", f"/farms/{farm['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["land_record"]["gatSurveyNo"] == "142/2A"

    # Another farmer cannot read or modify it
    other = Client()
    other.register("other_lr")
    denied = other.request("PATCH", f"/farms/{farm['id']}/land-record", json=payload)
    assert denied.status_code == 404

    # Negative area or invalid unit is rejected cleanly
    bad_unit = owner.request("PATCH", f"/farms/{farm['id']}/land-record", json={**payload, "areaUnit": "bigha"})
    assert bad_unit.status_code == 422
    bad_area = owner.request("PATCH", f"/farms/{farm['id']}/land-record", json={**payload, "declaredPrimary": "-3"})
    assert bad_area.status_code == 422

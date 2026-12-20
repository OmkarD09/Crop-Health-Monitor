import asyncio
from uuid import uuid4

import httpx
import pytest
from alembic import command
from alembic.config import Config
from psycopg import sql
from pyproj import Geod
from sqlalchemy import create_engine
from sqlalchemy.pool import NullPool

from app import accounts, farms, main
from app.database import ROOT, connect

PASSWORD = "a memorable testing passphrase"
SHAPE = {"type": "Polygon", "coordinates": [[[75,19],[75.001,19],[75.001,19.001],[75,19.001]]]}
PAYLOAD = {"name": "Test field", "crop": "Cotton", "sowing_date": "2026-06-15", "boundary": SHAPE}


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
        self.client = httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app),
            base_url="http://127.0.0.1:5174", headers={"origin":"http://127.0.0.1:5174"})
    def request(self, method, url, **kwargs):
        return asyncio.run(self.client.request(method, "/api" + url, **kwargs))
    def register(self, name):
        response = self.request("POST", "/auth/register", json={
            "username": name, "display_name": "Test Farmer", "password": PASSWORD})
        assert response.status_code == 201, response.text
        self.client.headers["x-csrf-token"] = response.json()["csrf_token"]
        return response


def test_accounts_sessions_and_validation(database):
    client = Client()
    assert client.request("GET", "/farms").status_code == 401
    response = client.register("farmer_a")
    cookie = response.headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie
    assert "password" not in response.text
    assert client.request("GET", "/auth/me").json()["username"] == "farmer_a"
    with connect() as conn:
        stored = conn.execute("SELECT password_hash FROM farmers").fetchone()[0]
        assert stored.startswith("scrypt$") and PASSWORD not in stored
        assert conn.execute("SELECT token_hash FROM sessions").fetchone()[0] != client.client.cookies.get(accounts.COOKIE)
    duplicate = Client().request("POST", "/auth/register", json={
        "username":"FARMER_A", "display_name":"Other", "password":PASSWORD})
    assert duplicate.status_code == 409
    assert client.request("POST", "/auth/logout").status_code == 204
    assert client.request("GET", "/auth/me").status_code == 401
    assert client.request("POST", "/auth/login", json={
        "username":"farmer_a","password":"wrong long password"}).status_code == 401
    result = client.request("POST", "/auth/login", json={"username":"FARMER_A","password":PASSWORD})
    assert result.status_code == 200
    client.client.headers["x-csrf-token"] = result.json()["csrf_token"]
    assert client.request("POST", "/farms", json=PAYLOAD, headers={"x-csrf-token":"wrong"}).status_code == 403
    assert client.request("POST", "/farms", json=PAYLOAD, headers={"origin":"https://untrusted.example"}).status_code == 403
    invalid = client.request("POST", "/auth/register", json={
        "username":"ab", "display_name":"Test", "password":"sensitive-short"})
    assert invalid.status_code == 422 and "sensitive-short" not in invalid.text
    with connect() as conn:
        conn.execute("UPDATE sessions SET expires_at=now()-interval '1 second'")
    assert client.request("GET", "/farms").status_code == 401


def test_farms_area_ownership_and_versions(database):
    a, b = Client(), Client()
    a.register("farmer_a")
    b.register("farmer_b")
    created = a.request("POST", "/farms", json=PAYLOAD)
    assert created.status_code == 201, created.text
    f = created.json()
    identifier = f["id"]
    closed = f["boundary"]["coordinates"][0]
    assert len(closed) == 5 and closed[0] == closed[-1]
    geod = Geod(ellps="WGS84")
    independent = abs(geod.polygon_area_perimeter(*zip(*closed))[0])
    assert f["area_m2"] == pytest.approx(independent, rel=1e-7)
    assert a.request("POST", "/farms", json={**PAYLOAD,"name":"Second field"}).status_code == 201
    assert a.request("GET", "/farms?limit=1&offset=1").json()["total"] == 2
    assert b.request("GET", "/farms").json() == {"items":[], "total":0}
    season = f["seasons"][0]["id"]
    for path in [f"/farms/{identifier}", f"/farms/{identifier}/boundaries",
                 f"/farms/{identifier}/seasons", f"/farms/{identifier}/seasons/{season}"]:
        assert b.request("GET", path).status_code == 404
    assert b.request("POST", f"/farms/{identifier}/seasons", json={
        "crop":"Rice", "sowing_date":"2027-06-01"}).status_code == 404
    shape = {"type":"Polygon", "coordinates":[[[75,19],[75.002,19],[75.002,19.002],[75,19.002]]]}
    update = {"boundary":shape,"expected_version":1}
    assert b.request("PUT", f"/farms/{identifier}/boundary", json=update).status_code == 404
    assert a.request("PUT", f"/farms/{identifier}/boundary", json=update).json()["boundary_version"] == 2
    assert a.request("PUT", f"/farms/{identifier}/boundary", json=update).status_code == 409
    versions = a.request("GET", f"/farms/{identifier}/boundaries").json()
    assert [v["version"] for v in versions] == [2,1]
    assert versions[1]["area_m2"] == f["area_m2"]
    season_data = {"crop":"Rice", "sowing_date":"2027-06-01","end_date":"2027-10-01"}
    saved_season = a.request("POST", f"/farms/{identifier}/seasons", json=season_data)
    assert saved_season.status_code == 201
    assert a.request("POST", f"/farms/{identifier}/seasons", json=season_data).status_code == 409
    assert a.request("GET", f"/farms/{identifier}/seasons/{saved_season.json()['id']}").json()["crop"] == "Rice"
    assert len(a.request("GET", f"/farms/{identifier}").json()["seasons"]) == 2
    assert a.request("POST", "/farms", json={**PAYLOAD,"owner_id":str(uuid4())}).status_code == 422
    assert a.request("POST", "/farms", json={**PAYLOAD,"area_m2":1}).status_code == 422
    # Sign out and sign back in with a fresh client. Persistence is server-side.
    a.request("POST", "/auth/logout")
    c = Client()
    assert c.request("POST", "/auth/login", json={"username":"farmer_a","password":PASSWORD}).status_code == 200
    assert c.request("GET", "/farms").json()["total"] == 2


@pytest.mark.parametrize("ring", [
    [[75,19],[75.001,19.001],[75,19.001],[75.001,19]],
    [[75,19],[75.001,19]],
    [[75,19],[75.001,19],[75.001,19],[75,19.001]],
    [[75,19],[75,20],[75,21],[75,22]],
    [[181,19],[182,19],[182,20],[181,20]],
    [[75,91],[76,91],[76,92],[75,92]],
    [[179,19],[-179,19],[-179,20],[179,20]],
])
def test_reject_invalid_geometry(ring):
    from pydantic import ValidationError
    with pytest.raises(ValidationError):
        farms.Boundary(type="Polygon", coordinates=[ring])


def test_accept_three_corner_triangle(database):
    client = Client()
    client.register("tri_farmer")
    triangle = {"type": "Polygon", "coordinates": [[[75, 19], [75.001, 19], [75, 19.001]]]}
    prev = client.request("POST", "/farms/preview", json=triangle)
    assert prev.status_code == 200
    assert 5500 < prev.json()["area_m2"] < 6200
    saved = client.request("POST", "/farms", json={**PAYLOAD, "name": "Triangle plot", "boundary": triangle})
    assert saved.status_code == 201
    assert len(saved.json()["boundary"]["coordinates"][0]) == 4


def test_invalid_geometry_does_not_create_farm(database):
    client = Client()
    client.register("farmer_a")
    bad = {**PAYLOAD, "boundary": {"type":"Polygon","coordinates":[[[75,19],[76,20],[75,20],[76,19]]]}}
    response = client.request("POST", "/farms", json=bad)
    assert response.status_code == 422 and "Edges must not cross" in response.text
    assert client.request("GET", "/farms").json()["total"] == 0
    reversed_shape = {"type":"Polygon","coordinates":[list(reversed(SHAPE["coordinates"][0]))]}
    one = client.request("POST", "/farms/preview", json=SHAPE)
    two = client.request("POST", "/farms/preview", json=reversed_shape)
    assert one.status_code == two.status_code == 200
    assert one.json()["area_m2"] == pytest.approx(two.json()["area_m2"])


def test_throttle(database):
    client = Client()
    for _ in range(10):
        response = client.request("POST", "/auth/login", json={"username":"nobody","password":PASSWORD})
        assert response.status_code == 401
    response = client.request("POST", "/auth/login", json={"username":"nobody","password":PASSWORD})
    assert response.status_code == 429 and response.headers["retry-after"] == "60"

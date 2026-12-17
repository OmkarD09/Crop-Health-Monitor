"""Integration check restricted to a newly created, uniquely named test database."""
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from psycopg import sql
from sqlalchemy import create_engine
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import NullPool

from app.database import ROOT, connect


@pytest.fixture
def isolated_database():
    name = "monitor_test_" + uuid4().hex
    with connect(autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
        try:
            engine = create_engine("postgresql+psycopg://", creator=lambda: connect(name),
                                   poolclass=NullPool)
            with engine.connect() as conn:
                conn.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS postgis")
                conn.commit()
                yield conn
        finally:
            admin.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))


def test_farm_schema(isolated_database):
    conn = isolated_database
    config = Config(str(ROOT / "backend/alembic.ini"))
    config.attributes["connection"] = conn
    command.upgrade(config, "0001_farms")
    query = conn.exec_driver_sql
    indexes = dict(query("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public'").all())
    assert "USING gist (polygon)" in indexes["ix_boundaries_polygon"]
    assert "(owner_id)" in indexes["ix_farms_owner"]
    new_farm = "INSERT INTO farms (owner_id,name) VALUES (gen_random_uuid(),'Plot') RETURNING id"
    farm = query(new_farm).scalar_one()
    insert = """INSERT INTO boundaries (farm_id,version,polygon)
                VALUES (%s,%s,ST_GeomFromText(%s,4326)) RETURNING area_m2"""
    square = "POLYGON((0 0,0.001 0,0.001 0.001,0 0.001,0 0))"
    area = query(insert, (farm, 1, square)).scalar_one()
    assert 12300 < area < 12320
    other_farm = query(new_farm).scalar_one()
    query(insert, (other_farm, 1, square))
    conn.commit()
    for version, shape in [
        (1, square),
        (2, "POLYGON((0 0,1 1,0 1,1 0,0 0))"),
        (2, "POLYGON EMPTY"),
        (2, "POLYGON((0 0,1 0,1 91,0 1,0 0))"),
    ]:
        with pytest.raises(IntegrityError), conn.begin_nested():
            query(insert, (farm, version, shape))
    with pytest.raises(IntegrityError), conn.begin_nested():
        # A version belonging only to a different farm must not satisfy the reference.
        query(insert, (other_farm, 2, square))
        query("UPDATE farms SET active_boundary_version=2 WHERE id=%s", (farm,))
        query("SET CONSTRAINTS active_outline IMMEDIATE")
    bigger = query(insert, (farm, 2, square.replace("0.001", "0.002"))).scalar_one()
    assert bigger == pytest.approx(4 * area)
    query("UPDATE farms SET active_boundary_version=2 WHERE id=%s", (farm,))
    conn.commit()
    versions = query("SELECT version FROM boundaries WHERE farm_id=%s ORDER BY version", (farm,))
    assert versions.scalars().all() == [1, 2]
    conn.commit()
    command.upgrade(config, "head")
    assert query("SELECT count(*) FROM farmers WHERE password_hash IS NULL").scalar_one() == 2
    assert query("SELECT count(*) FROM farms").scalar_one() == 2
    conn.commit()
    command.downgrade(config, "0001_farms")
    assert query("SELECT count(*) FROM farms").scalar_one() == 2
    assert query("SELECT to_regclass('farmers')").scalar_one() is None
    conn.commit()
    command.upgrade(config, "head")
    command.downgrade(config, "base")
    assert query("SELECT to_regclass('farms'), to_regclass('boundaries')").one() == (None, None)
    conn.commit()
    command.upgrade(config, "head")

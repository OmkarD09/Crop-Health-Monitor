"""Store owner-linked farms and versioned WGS 84 boundaries."""
from alembic import op

revision = "0001_farms"
down_revision = None


def upgrade():
    # PostGIS is provisioned by the database image and survives downgrade.
    op.execute("""
        CREATE TABLE farms (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            owner_id uuid NOT NULL,
            name text NOT NULL CHECK (btrim(name) <> ''),
            active_boundary_version integer NOT NULL DEFAULT 1
        )
    """)
    op.create_index("ix_farms_owner", "farms", ["owner_id"])
    op.execute("""
        CREATE TABLE boundaries (
            farm_id uuid NOT NULL REFERENCES farms(id),
            version integer NOT NULL CHECK (version > 0),
            polygon geometry(Polygon, 4326) NOT NULL,
            area_m2 double precision GENERATED ALWAYS AS
                (ST_Area(polygon::geography)) STORED NOT NULL,
            valid_from timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
            PRIMARY KEY (farm_id, version),
            CONSTRAINT valid_outline CHECK (
                NOT ST_IsEmpty(polygon) AND ST_IsValid(polygon)
                AND ST_NPoints(ST_ExteriorRing(polygon)) >= 5
                AND ST_XMin(polygon) >= -180 AND ST_XMax(polygon) <= 180
                AND ST_YMin(polygon) >= -90 AND ST_YMax(polygon) <= 90
            ),
            CONSTRAINT positive_area CHECK (area_m2 > 0)
        )
    """)
    op.create_index("ix_boundaries_polygon", "boundaries", ["polygon"], postgresql_using="gist")
    # Insert a farm and its first outline together in either stage of one transaction.
    op.execute("""
        ALTER TABLE farms ADD CONSTRAINT active_outline
        FOREIGN KEY (id, active_boundary_version) REFERENCES boundaries(farm_id, version)
        DEFERRABLE INITIALLY DEFERRED
    """)


def downgrade():
    op.drop_constraint("active_outline", "farms", type_="foreignkey")
    op.drop_table("boundaries")
    op.drop_table("farms")

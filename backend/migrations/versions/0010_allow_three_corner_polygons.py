"""Allow valid triangles (>= 3 distinct corners = 4 closed ring points) in boundaries."""
from alembic import op

revision = "0010_allow_three_corner_polygons"
down_revision = "0009_field_validation"


def upgrade():
    op.execute("""
        ALTER TABLE boundaries DROP CONSTRAINT valid_outline;
        ALTER TABLE boundaries ADD CONSTRAINT valid_outline CHECK (
            NOT ST_IsEmpty(polygon) AND ST_IsValid(polygon)
            AND ST_NPoints(ST_ExteriorRing(polygon)) >= 4
            AND ST_XMin(polygon) >= -180 AND ST_XMax(polygon) <= 180
            AND ST_YMin(polygon) >= -90 AND ST_YMax(polygon) <= 90
        );
    """)


def downgrade():
    op.execute("""
        ALTER TABLE boundaries DROP CONSTRAINT valid_outline;
        ALTER TABLE boundaries ADD CONSTRAINT valid_outline CHECK (
            NOT ST_IsEmpty(polygon) AND ST_IsValid(polygon)
            AND ST_NPoints(ST_ExteriorRing(polygon)) >= 5
            AND ST_XMin(polygon) >= -180 AND ST_XMax(polygon) <= 180
            AND ST_YMin(polygon) >= -90 AND ST_YMax(polygon) <= 90
        );
    """)

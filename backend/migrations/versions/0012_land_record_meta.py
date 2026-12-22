"""Add optional land_record JSONB metadata column to farms."""
from alembic import op

revision = "0012_land_record_meta"
down_revision = "0011_imagery_selection"


def upgrade():
    op.execute("ALTER TABLE farms ADD COLUMN land_record jsonb")


def downgrade():
    op.execute("ALTER TABLE farms DROP COLUMN IF EXISTS land_record")

"""Persist farmer UI language, accessibility and notification preferences."""
from alembic import op

revision = "0008_farmer_preferences"
down_revision = "0007_weather_monitoring_alerts"


def upgrade():
    op.execute("""
        ALTER TABLE farmers
        ADD COLUMN preferred_language text NOT NULL DEFAULT 'en'
            CHECK (preferred_language IN ('en', 'mr', 'hi')),
        ADD COLUMN large_text boolean NOT NULL DEFAULT false,
        ADD COLUMN read_aloud boolean NOT NULL DEFAULT true,
        ADD COLUMN alerts_enabled boolean NOT NULL DEFAULT true
    """)


def downgrade():
    op.execute("""
        ALTER TABLE farmers
        DROP COLUMN IF EXISTS alerts_enabled,
        DROP COLUMN IF EXISTS read_aloud,
        DROP COLUMN IF EXISTS large_text,
        DROP COLUMN IF EXISTS preferred_language
    """)

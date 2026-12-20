"""Accounts, expiring sessions and crop seasons."""
from alembic import op

revision = "0002_accounts"
down_revision = "0001_farms"


def upgrade():
    op.execute("""
        CREATE TABLE farmers (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            username text NOT NULL UNIQUE,
            display_name text NOT NULL,
            password_hash text,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    # Preserve any Phase 1 synthetic owners without giving them login credentials.
    op.execute("""
        INSERT INTO farmers (id,username,display_name)
        SELECT DISTINCT owner_id, 'legacy-' || owner_id::text, 'Imported owner' FROM farms
    """)
    op.create_foreign_key("farm_owner", "farms", "farmers", ["owner_id"], ["id"])
    op.execute("""
        CREATE TABLE sessions (
            token_hash text PRIMARY KEY,
            farmer_id uuid NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
            csrf_token text NOT NULL,
            expires_at timestamptz NOT NULL
        )
    """)
    op.create_index("ix_sessions_expiry", "sessions", ["expires_at"])
    op.execute("""
        CREATE TABLE seasons (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id),
            crop text NOT NULL CHECK (btrim(crop) <> ''),
            sowing_date date NOT NULL,
            end_date date CHECK (end_date >= sowing_date),
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (farm_id, crop, sowing_date)
        )
    """)
    op.create_index("ix_seasons_farm", "seasons", ["farm_id"])


def downgrade():
    op.drop_table("seasons")
    op.drop_table("sessions")
    op.drop_constraint("farm_owner", "farms", type_="foreignkey")
    op.drop_table("farmers")

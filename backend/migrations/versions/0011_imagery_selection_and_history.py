"""Add scene footprint storage, farm scene discovery history, and targeted analysis columns."""
from alembic import op

revision = "0011_imagery_selection"
down_revision = "0010_allow_three_corner_polygons"


def upgrade():
    op.execute("ALTER TABLE observations ADD COLUMN footprint jsonb")

    op.execute("""
        CREATE TABLE farm_scene_discoveries (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL,
            boundary_version integer NOT NULL,
            observation_id uuid NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
            first_discovered_at timestamptz NOT NULL DEFAULT now(),
            last_seen_at timestamptz NOT NULL DEFAULT now(),
            search_start date,
            search_end date,
            FOREIGN KEY (farm_id, boundary_version) REFERENCES boundaries(farm_id, version) ON DELETE CASCADE,
            UNIQUE (farm_id, boundary_version, observation_id)
        )
    """)
    op.create_index(
        "ix_farm_scene_discoveries_farm",
        "farm_scene_discoveries",
        ["farm_id", "boundary_version", "last_seen_at"],
    )

    op.execute("""
        ALTER TABLE analyses
            ADD COLUMN target_provider text,
            ADD COLUMN target_product text,
            ADD COLUMN target_scene_id text
    """)
    op.create_index(
        "ix_analyses_farm_target",
        "analyses",
        ["farm_id", "boundary_version", "target_scene_id"],
    )


def downgrade():
    op.drop_index("ix_analyses_farm_target", table_name="analyses")
    op.execute("""
        ALTER TABLE analyses
            DROP COLUMN IF EXISTS target_scene_id,
            DROP COLUMN IF EXISTS target_product,
            DROP COLUMN IF EXISTS target_provider
    """)
    op.drop_index("ix_farm_scene_discoveries_farm", table_name="farm_scene_discoveries")
    op.drop_table("farm_scene_discoveries")
    op.execute("ALTER TABLE observations DROP COLUMN IF EXISTS footprint")

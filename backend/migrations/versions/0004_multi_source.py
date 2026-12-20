"""Multi-index optical layers, Sentinel-1 radar and multi-source status."""
from alembic import op

revision = "0004_multi_source"
down_revision = "0003_analyses"


def upgrade():
    op.execute("""
        ALTER TABLE analyses
        ADD COLUMN sources_status jsonb NOT NULL DEFAULT '{}'::jsonb
    """)
    op.execute("""
        CREATE TABLE analysis_layers (
            analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
            layer_key text NOT NULL,
            source text NOT NULL,
            label text NOT NULL,
            native_resolution_m double precision NOT NULL CHECK (native_resolution_m > 0),
            bounds_wgs84 jsonb NOT NULL,
            stats jsonb NOT NULL DEFAULT '{}'::jsonb,
            png_path text NOT NULL,
            grid_path text,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (analysis_id, layer_key)
        )
    """)
    op.create_index("ix_analysis_layers_analysis", "analysis_layers", ["analysis_id"])


def downgrade():
    op.drop_table("analysis_layers")
    op.execute("ALTER TABLE analyses DROP COLUMN IF EXISTS sources_status")

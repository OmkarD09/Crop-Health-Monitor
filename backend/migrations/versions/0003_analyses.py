"""Observations, farm analyses and observation links."""
from alembic import op

revision = "0003_analyses"
down_revision = "0002_accounts"


def upgrade():
    op.execute("""
        CREATE TABLE observations (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            provider text NOT NULL,
            product text NOT NULL,
            scene_id text NOT NULL,
            acquired_at timestamptz NOT NULL,
            native_resolution_m double precision NOT NULL CHECK (native_resolution_m > 0),
            crs text,
            cloud_cover double precision,
            quality_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (provider, product, scene_id)
        )
    """)
    op.create_index("ix_observations_acquired", "observations", ["acquired_at"])

    op.execute("""
        CREATE TABLE analyses (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            boundary_version integer NOT NULL,
            season_id uuid REFERENCES seasons(id) ON DELETE SET NULL,
            start_date date NOT NULL,
            end_date date NOT NULL CHECK (end_date >= start_date),
            state text NOT NULL DEFAULT 'queued' CHECK (
                state IN ('queued', 'running', 'ready', 'partial', 'no_data', 'failed')
            ),
            algorithm_version text NOT NULL DEFAULT 's2-ndvi-v1',
            coverage_fraction double precision NOT NULL DEFAULT 0.0 CHECK (
                coverage_fraction >= 0.0 AND coverage_fraction <= 1.0
            ),
            valid_area_m2 double precision NOT NULL DEFAULT 0.0,
            unknown_area_m2 double precision NOT NULL DEFAULT 0.0,
            field_area_m2 double precision NOT NULL DEFAULT 0.0,
            ndvi_min double precision,
            ndvi_max double precision,
            ndvi_mean double precision,
            ndvi_median double precision,
            summary jsonb NOT NULL DEFAULT '{}'::jsonb,
            error_code text,
            error_message text,
            visible_layer_path text,
            ndvi_layer_path text,
            inspection_data_path text,
            created_at timestamptz NOT NULL DEFAULT now(),
            started_at timestamptz,
            completed_at timestamptz,
            FOREIGN KEY (farm_id, boundary_version) REFERENCES boundaries(farm_id, version)
        )
    """)
    op.create_index("ix_analyses_farm_created", "analyses", ["farm_id", "created_at"])
    op.create_index("ix_analyses_state", "analyses", ["state"])

    op.execute("""
        CREATE TABLE analysis_observations (
            analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
            observation_id uuid NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
            role text NOT NULL DEFAULT 'primary',
            PRIMARY KEY (analysis_id, observation_id)
        )
    """)


def downgrade():
    op.drop_table("analysis_observations")
    op.drop_table("analyses")
    op.drop_table("observations")

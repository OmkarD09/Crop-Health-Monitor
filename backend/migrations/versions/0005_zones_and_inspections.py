"""Priority inspection zones, separate water overlay and independent farmer visits."""
from alembic import op

revision = "0005_zones_and_inspections"
down_revision = "0004_multi_source"


def upgrade():
    op.execute("""
        ALTER TABLE analyses
        ADD COLUMN baseline_analysis_id uuid REFERENCES analyses(id) ON DELETE SET NULL,
        ADD COLUMN comparison_summary jsonb NOT NULL DEFAULT '{}'::jsonb
    """)

    op.execute("""
        CREATE TABLE zones (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
            zone_class text NOT NULL CHECK (
                zone_class IN (
                    'check_first',
                    'moderate_decline',
                    'watch',
                    'stable',
                    'insufficient_data',
                    'possible_water'
                )
            ),
            is_overlay boolean NOT NULL DEFAULT false,
            geometry geometry(MultiPolygon, 4326) NOT NULL CHECK (
                NOT ST_IsEmpty(geometry) AND ST_IsValid(geometry)
            ),
            area_m2 double precision NOT NULL CHECK (area_m2 >= 0),
            evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.create_index("ix_zones_analysis", "zones", ["analysis_id"])
    op.create_index("ix_zones_geometry", "zones", ["geometry"], postgresql_using="gist")

    op.execute("""
        CREATE TABLE inspections (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            analysis_id uuid REFERENCES analyses(id) ON DELETE SET NULL,
            zone_id uuid REFERENCES zones(id) ON DELETE SET NULL,
            farmer_id uuid NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
            visited_at timestamptz NOT NULL DEFAULT now(),
            patch_label text,
            findings text NOT NULL CHECK (btrim(findings) <> ''),
            condition_tag text NOT NULL DEFAULT 'unknown' CHECK (
                condition_tag IN (
                    'pest_or_disease',
                    'water_stress',
                    'waterlogging',
                    'nutrient',
                    'soil_or_weed',
                    'normal_growth',
                    'unknown'
                )
            ),
            follow_up text,
            recovery_status text NOT NULL DEFAULT 'pending_recheck' CHECK (
                recovery_status IN ('pending_recheck', 'improving', 'stable', 'worsening', 'inconclusive')
            ),
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.create_index("ix_inspections_farm_visited", "inspections", ["farm_id", "visited_at"])


def downgrade():
    op.drop_table("inspections")
    op.drop_table("zones")
    op.execute("""
        ALTER TABLE analyses
        DROP COLUMN IF EXISTS comparison_summary,
        DROP COLUMN IF EXISTS baseline_analysis_id
    """)

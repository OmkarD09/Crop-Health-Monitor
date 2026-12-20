"""Phase 9 field validation consent, held-out split designation, and sampled observations (V01)."""
from alembic import op

revision = "0009_field_validation"
down_revision = "0008_farmer_preferences"


def upgrade():
    op.execute("""
        ALTER TABLE farms
        ADD COLUMN split_role text NOT NULL DEFAULT 'evaluation'
            CHECK (split_role IN ('evaluation', 'training', 'unassigned')),
        ADD COLUMN consent_recorded boolean NOT NULL DEFAULT false,
        ADD COLUMN consent_note text,
        ADD COLUMN consented_at timestamptz
    """)

    op.execute("""
        CREATE TABLE validation_samples (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            season_id uuid REFERENCES seasons(id) ON DELETE SET NULL,
            analysis_id uuid REFERENCES analyses(id) ON DELETE SET NULL,
            zone_id uuid REFERENCES zones(id) ON DELETE SET NULL,
            inspection_id uuid REFERENCES inspections(id) ON DELETE SET NULL,
            farmer_id uuid NOT NULL REFERENCES farmers(id) ON DELETE CASCADE,
            consent_granted boolean NOT NULL CHECK (consent_granted = true),
            dataset_split text NOT NULL DEFAULT 'evaluation'
                CHECK (dataset_split IN ('evaluation', 'training')),
            sample_group text NOT NULL
                CHECK (sample_group IN ('flagged_patch', 'typical_patch')),
            predicted_flagged boolean NOT NULL,
            scene_date date,
            visit_date date NOT NULL,
            crop_stage text,
            ground_outcome text NOT NULL
                CHECK (ground_outcome IN ('confirmed_issue', 'no_issue_normal', 'unknown')),
            notes text,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.create_index("ix_validation_farm_created", "validation_samples", ["farm_id", "created_at"])
    op.create_index("ix_validation_split", "validation_samples", ["farmer_id", "dataset_split", "ground_outcome"])


def downgrade():
    op.drop_table("validation_samples")
    op.execute("""
        ALTER TABLE farms
        DROP COLUMN IF EXISTS consented_at,
        DROP COLUMN IF EXISTS consent_note,
        DROP COLUMN IF EXISTS consent_recorded,
        DROP COLUMN IF EXISTS split_role
    """)

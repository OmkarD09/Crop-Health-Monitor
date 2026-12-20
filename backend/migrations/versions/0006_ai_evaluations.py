"""Persisted Phase 6 ML benchmarks, assistant evaluations and supervised readiness gates."""
from alembic import op

revision = "0006_ai_evaluations"
down_revision = "0005_zones_and_inspections"


def upgrade():
    op.execute("""
        CREATE TABLE ai_evaluations (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
            kind text NOT NULL CHECK (
                kind IN ('ml_comparison', 'assistant_comparison', 'xgboost_gate')
            ),
            results jsonb NOT NULL DEFAULT '{}'::jsonb,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.create_index("ix_ai_evaluations_analysis_kind", "ai_evaluations", ["analysis_id", "kind", "created_at"])


def downgrade():
    op.drop_table("ai_evaluations")

"""Attributed weather cache, deduplicated alerts, monitoring checks and recovery event timestamp."""
from alembic import op

revision = "0007_weather_monitoring_alerts"
down_revision = "0006_ai_evaluations"


def upgrade():
    op.execute("""
        ALTER TABLE inspections
        ADD COLUMN recovery_recorded_at timestamptz
    """)

    op.execute("""
        CREATE TABLE weather_snapshots (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            provider text NOT NULL DEFAULT 'open-meteo',
            grid_lat double precision NOT NULL,
            grid_lon double precision NOT NULL,
            location_precision_km double precision NOT NULL DEFAULT 11.0,
            fetched_at timestamptz NOT NULL DEFAULT now(),
            daily jsonb NOT NULL DEFAULT '[]'::jsonb,
            units jsonb NOT NULL DEFAULT '{}'::jsonb,
            status text NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'unavailable')),
            error_message text
        )
    """)
    op.create_index("ix_weather_farm_fetched", "weather_snapshots", ["farm_id", "fetched_at"])

    op.execute("""
        CREATE TABLE alerts (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            analysis_id uuid REFERENCES analyses(id) ON DELETE SET NULL,
            scene_id text,
            algorithm_version text NOT NULL,
            event_type text NOT NULL CHECK (
                event_type IN ('check_first', 'moderate_decline', 'watch', 'radar_change')
            ),
            dedup_key text NOT NULL,
            severity text NOT NULL CHECK (severity IN ('high', 'medium', 'low')),
            title text NOT NULL,
            message text NOT NULL,
            affected_area_m2 double precision NOT NULL DEFAULT 0.0,
            observed_at timestamptz,
            acknowledged boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            UNIQUE (farm_id, dedup_key)
        )
    """)
    op.create_index("ix_alerts_farm_created", "alerts", ["farm_id", "created_at"])

    op.execute("""
        CREATE TABLE monitoring_checks (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
            checked_at timestamptz NOT NULL DEFAULT now(),
            status text NOT NULL CHECK (status IN ('ok', 'degraded', 'offline')),
            weather_ok boolean NOT NULL DEFAULT false,
            satellite_ok boolean NOT NULL DEFAULT false,
            new_alerts_count integer NOT NULL DEFAULT 0,
            downtime_reason text,
            details jsonb NOT NULL DEFAULT '{}'::jsonb
        )
    """)
    op.create_index("ix_monitoring_farm_checked", "monitoring_checks", ["farm_id", "checked_at"])


def downgrade():
    op.drop_table("monitoring_checks")
    op.drop_table("alerts")
    op.drop_table("weather_snapshots")
    op.execute("ALTER TABLE inspections DROP COLUMN IF EXISTS recovery_recorded_at")

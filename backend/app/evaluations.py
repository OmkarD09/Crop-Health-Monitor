"""Owner-scoped Phase 6 ML benchmark, assistant evaluation and XGBoost gate routes."""
from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, HTTPException
from psycopg.rows import dict_row

from app.accounts import User
from app.analyses import _owned_analysis
from app.assistant import compare_assistant_candidates
from app.database import connect
from app.farms import owned
from app.ml_eval import evaluate_ml_against_rules, evaluate_xgboost_readiness
from app.models import AssistantRequest

router = APIRouter(tags=["AI Evaluations"])


@router.post("/api/analyses/{analysis_id}/ml-eval")
def run_ml_evaluation(analysis_id: UUID, user: User):
    """Compare K-Means and Isolation Forest against Phase 5 rules and check XGBoost readiness."""
    with connect(row_factory=dict_row) as conn:
        _owned_analysis(conn, analysis_id, user)
        try:
            return evaluate_ml_against_rules(conn, analysis_id)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc


@router.get("/api/analyses/{analysis_id}/ml-eval")
def get_ml_evaluation(analysis_id: UUID, user: User):
    """Read the latest persisted ML comparison report for an owned analysis."""
    with connect(row_factory=dict_row) as conn:
        _owned_analysis(conn, analysis_id, user)
        row = conn.execute(
            """
            SELECT results
            FROM ai_evaluations
            WHERE analysis_id = %s AND kind = 'ml_comparison'
            ORDER BY created_at DESC
            LIMIT 1
            """,
            (analysis_id,),
        ).fetchone()
        return row["results"] if row else None


@router.post("/api/analyses/{analysis_id}/ask")
def ask_assistant(analysis_id: UUID, data: AssistantRequest, user: User):
    """Generate a grounded EN/MR/HI explanation and benchmark local Nemotron/Qwen vs template fallback."""
    with connect(row_factory=dict_row) as conn:
        _owned_analysis(conn, analysis_id, user)
        try:
            return compare_assistant_candidates(
                conn,
                analysis_id,
                lang=data.language,
                question=data.question,
                compare_candidates=data.compare_candidates,
            )
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc


@router.get("/api/farms/{farm_id}/ml-readiness")
def get_ml_readiness(farm_id: UUID, user: User):
    """Report whether independent field-visit labels are sufficient for supervised XGBoost training."""
    with connect(row_factory=dict_row) as conn:
        owned(conn, farm_id, user)
        return evaluate_xgboost_readiness(conn)

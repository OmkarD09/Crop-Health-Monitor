from contextlib import asynccontextmanager
import threading
from typing import Literal

import psycopg
from fastapi import Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from app.accounts import check_origin, router as accounts_router
from app.analyses import router as analyses_router
from app.analysis_service import recover_interrupted_analyses
from app.database import connect
from app.evaluations import router as evaluations_router
from app.farms import router as farms_router
from app.hyperspectral_routes import router as hyperspectral_router
from app.inspections import router as inspections_router
from app.monitoring import start_monitoring_loop
from app.validation_routes import router as validation_router
from app.weather_routes import router as weather_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    recover_interrupted_analyses()
    stop_event = threading.Event()
    thread = start_monitoring_loop(stop_event)
    try:
        yield
    finally:
        stop_event.set()
        if thread is not None:
            thread.join(timeout=2)


app = FastAPI(title="Crop Health Monitor", dependencies=[Depends(check_origin)], lifespan=lifespan)
app.include_router(accounts_router)
app.include_router(farms_router)
app.include_router(analyses_router)
app.include_router(inspections_router)
app.include_router(evaluations_router)
app.include_router(weather_router)
app.include_router(validation_router)
app.include_router(hyperspectral_router)


@app.middleware("http")
async def private_responses(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # Never echo submitted passwords or precise coordinates in error payloads.
    issues = [
        {"field": ".".join(map(str, e["loc"][1:])), "message": e["msg"]}
        for e in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": issues})


@app.exception_handler(psycopg.Error)
async def database_failure(request, exc):
    return JSONResponse(status_code=503, content={"detail": "Storage is unavailable. Please try again."})


class Health(BaseModel):
    status: Literal["healthy", "unhealthy"] = "unhealthy"
    database: Literal["connected", "unavailable"] = "unavailable"
    postgis: Literal["available", "unavailable", "unknown"] = "unknown"


@app.get("/api/health", responses={503: {"model": Health}})
def health(response: Response) -> Health:
    response.headers["Cache-Control"] = "no-store"
    result = Health()
    try:
        with connect(autocommit=True) as conn:
            conn.execute("SELECT 1").fetchone()
            result.database = "connected"
            result.postgis = "unavailable"
            if conn.execute("SELECT postgis_lib_version()").fetchone()[0]:
                return Health(status="healthy", database="connected", postgis="available")
    except (psycopg.Error, ValidationError):
        # Drivers can include connection details in their exception messages.
        pass
    response.status_code = 503
    return result

from typing import Literal

import psycopg
from fastapi import FastAPI, Response, Depends, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from app.database import connect
from app.accounts import router as accounts_router, check_origin
from app.farms import router as farms_router

app = FastAPI(title="Crop Health Monitor", dependencies=[Depends(check_origin)])
app.include_router(accounts_router)
app.include_router(farms_router)


@app.middleware("http")
async def private_responses(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.exception_handler(RequestValidationError)
async def invalid_request(request, exc):
    # Never echo submitted passwords or precise coordinates in error payloads.
    issues = [{"field": ".".join(map(str, e["loc"][1:])), "message": e["msg"]}
              for e in exc.errors()]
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

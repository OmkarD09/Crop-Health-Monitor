from typing import Literal

import psycopg
from fastapi import FastAPI, Response
from pydantic import BaseModel, ValidationError

from app.database import connect

app = FastAPI(title="Crop Health Monitor")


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

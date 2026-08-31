"""Nxtcell MES API."""
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import analytics, auth, master, materials, production, quality, serialisation
from app.core.config import get_settings
from app.core.db import Base, engine

settings = get_settings()

@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(engine)
    yield


app = FastAPI(
    lifespan=lifespan,
    title="Nxtcell MES",
    version=settings.version,
    description=(
        "Manufacturing Execution System for Nxtcell Mobility Private Limited.\n\n"
        "Every write goes through a domain service that enforces the state machine, "
        "writes an immutable audit record and, where regulation requires it, binds an "
        "electronic signature to the record."
    ),
    openapi_tags=[
        {"name": "auth", "description": "Authentication, session and role catalogue"},
        {"name": "master data", "description": "Items, BOMs, routings, resources"},
        {"name": "production", "description": "Work orders, confirmations, andon, downtime"},
        {"name": "quality", "description": "Inspections, AQL, SPC, NCR and CAPA"},
        {"name": "materials", "description": "Stock, lots, movements and shortages"},
        {"name": "serialisation", "description": "IMEI/TAC, aggregation, traceability, exports"},
        {"name": "analytics", "description": "OEE, KPI snapshot and the audit trail"},
    ],
)

app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])

for router in (auth.router, master.router, production.router, quality.router,
               materials.router, serialisation.router, analytics.router):
    app.include_router(router, prefix="/api/v1")


@app.get("/health", tags=["auth"])
def health() -> dict:
    return {"status": "ok", "app": settings.app_name, "version": settings.version}

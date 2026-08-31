"""Analytics, KPI snapshot and audit trail."""
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import AuditLog, ESignature
from app.services import analytics as an

router = APIRouter(tags=["analytics"])


@router.get("/analytics/snapshot")
def snapshot(plant_id: str | None = None, db: Session = Depends(get_db),
             principal: Principal = Depends(require("core.dashboard.view"))):
    return an.snapshot(db, plant_id or principal.plant_id)


@router.get("/analytics/oee")
def oee(days: int = 30, plant_id: str | None = None, line_id: str | None = None,
        db: Session = Depends(get_db), _: Principal = Depends(require("rep.analytics.view"))):
    return an.oee_range(db, days, plant_id, line_id)


@router.get("/analytics/oee/by-line")
def oee_by_line(days: int = 7, plant_id: str | None = None, db: Session = Depends(get_db),
                _: Principal = Depends(require("rep.analytics.view"))):
    return an.oee_by_line(db, days, plant_id)


@router.get("/analytics/oee/by-day")
def oee_by_day(days: int = 30, plant_id: str | None = None, db: Session = Depends(get_db),
               _: Principal = Depends(require("rep.analytics.view"))):
    return an.oee_by_day(db, days, plant_id)


@router.get("/analytics/downtime")
def downtime(days: int = 30, plant_id: str | None = None, db: Session = Depends(get_db),
             _: Principal = Depends(require("rep.analytics.view"))):
    return an.downtime_pareto(db, days, plant_id)


@router.get("/audit")
def audit(command: str | None = None, user_id: str | None = None,
          limit: int = Query(100, le=2000), offset: int = 0, db: Session = Depends(get_db),
          _: Principal = Depends(require("adm.audit.view"))):
    stmt = select(AuditLog)
    if command:
        stmt = stmt.where(AuditLog.command == command)
    if user_id:
        stmt = stmt.where(AuditLog.user_id == user_id)
    rows = db.scalars(stmt.order_by(AuditLog.at.desc()).offset(offset).limit(limit)).all()
    return [{"id": r.id, "at": r.at.isoformat(), "user": r.user_name, "command": r.command,
             "entity": r.entity, "entity_id": r.entity_id, "summary": r.summary,
             "signature_id": r.signature_id, "hash": r.record_hash} for r in rows]


@router.get("/audit/signatures")
def signatures(limit: int = Query(100, le=2000), db: Session = Depends(get_db),
               _: Principal = Depends(require("adm.audit.view"))):
    rows = db.scalars(select(ESignature).order_by(ESignature.at.desc()).limit(limit)).all()
    return [{"id": s.id, "at": s.at.isoformat(), "user": s.user_name, "role": s.role,
             "action": s.action, "ref_type": s.ref_type, "ref_id": s.ref_id,
             "meaning": s.meaning, "comment": s.comment, "hash": s.record_hash} for s in rows]

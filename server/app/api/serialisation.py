"""IMEI / TAC, aggregation, traceability and regulatory export."""
import csv
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import Carton, ImeiAllocation, ImeiPool, Setting, Unit, WorkOrder
from app.schemas import AggregateRequest, ImeiValidateOut
from app.services import serial as ser
from app.services.common import DomainError, record_audit, sign

router = APIRouter(prefix="/serial", tags=["serialisation"])


def _prefix(db: Session) -> str:
    s = db.get(Setting, "company.gs1Prefix")
    return str(s.value) if s else "8901234"


@router.get("/pools")
def pools(db: Session = Depends(get_db), _: Principal = Depends(require("serial.imei.view"))):
    out = []
    for p in db.scalars(select(ImeiPool)).all():
        out.append({"tac": p.tac, "model": p.model, "brand": p.brand, "capacity": p.capacity,
                    "allocated": p.allocated, "consumed": p.consumed, "voided": p.voided,
                    "remaining": p.capacity - p.allocated,
                    "util_pct": round(p.allocated / p.capacity * 100, 3),
                    "dual_sim": p.dual_sim, "status": p.status})
    return out


@router.get("/reconcile")
def reconcile(db: Session = Depends(get_db), _: Principal = Depends(require("serial.imei.view"))):
    return ser.reconcile(db)


@router.get("/validate", response_model=ImeiValidateOut)
def validate(imei: str = Query(min_length=1), db: Session = Depends(get_db),
             _: Principal = Depends(require("serial.imei.view"))):
    return ser.validate_imei(db, imei)


@router.post("/allocations", status_code=201)
def allocate(wo_id: str, qty: int | None = None, db: Session = Depends(get_db),
             principal: Principal = Depends(require("serial.imei.allocate"))):
    wo = db.get(WorkOrder, wo_id)
    if not wo:
        raise HTTPException(404, "Work order not found")
    try:
        alloc = ser.allocate(db, wo, qty, principal.user.id)
    except DomainError as exc:
        raise HTTPException(409, exc.message) from exc
    record_audit(db, user=principal.user, command="imei.allocate", entity="imei_allocations",
                 entity_id=alloc.id,
                 summary=f"Allocated {alloc.qty:,} IMEIs from TAC {alloc.tac} to {wo.number}")
    db.commit()
    return {"id": alloc.id, "tac": alloc.tac, "qty": alloc.qty,
            "serial_start": alloc.serial_start, "serial_end": alloc.serial_end}


@router.post("/allocations/{alloc_id}/void")
def void(alloc_id: str, qty: int, reason: str, comment: str = "",
         db: Session = Depends(get_db),
         principal: Principal = Depends(require("serial.imei.void"))):
    alloc = db.get(ImeiAllocation, alloc_id)
    if not alloc:
        raise HTTPException(404, "Allocation not found")
    if qty <= 0 or qty > alloc.qty - alloc.consumed - alloc.voided:
        raise HTTPException(409, "Quantity exceeds the unconsumed block")
    sig = sign(db, user=principal.user, action="imei.void", ref_type="imei_allocations",
               ref_id=alloc.id, comment=comment or reason)
    alloc.voided += qty
    pool = db.get(ImeiPool, alloc.pool_id)
    if pool:
        pool.voided += qty
    record_audit(db, user=principal.user, command="imei.void", entity="imei_allocations",
                 entity_id=alloc.id, summary=f"Voided {qty:,} IMEIs — {reason}",
                 signature_id=sig.id)
    db.commit()
    return {"ok": True, "voided": alloc.voided}


@router.post("/aggregate")
def aggregate(body: AggregateRequest, db: Session = Depends(get_db),
              principal: Principal = Depends(require("serial.pack.aggregate"))):
    carton = db.get(Carton, body.carton_id) if body.carton_id else None
    try:
        carton, added = ser.aggregate_units(db, body.unit_ids, carton, body.planned_qty,
                                            principal.user.id, _prefix(db))
    except DomainError as exc:
        raise HTTPException(409, exc.message) from exc
    record_audit(db, user=principal.user, command="pack.aggregate", entity="cartons",
                 entity_id=carton.id, summary=f"Aggregated {added} unit(s) into {carton.code}")
    db.commit()
    return {"carton_id": carton.id, "code": carton.code, "sscc": carton.sscc,
            "qty": carton.qty, "added": added, "status": carton.status}


@router.get("/trace")
def trace(key: str = Query(min_length=3), db: Session = Depends(get_db),
          _: Principal = Depends(require("serial.imei.view"))):
    result = ser.trace(db, key)
    if not result:
        raise HTTPException(404, f"No unit matches {key}")
    return result


@router.get("/export/icdr")
def export_icdr(limit: int = Query(1000, le=100000), db: Session = Depends(get_db),
                principal: Principal = Depends(require("serial.export.run"))):
    units = db.scalars(select(Unit).where(Unit.imei.is_not(None)).limit(limit)).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["IMEI1", "IMEI2", "BRAND", "MODEL", "MANUFACTURER", "MFG_DATE",
                     "PLANT", "SOURCE", "STATUS"])
    for u in units:
        writer.writerow([u.imei, u.imei2 or "", "", "", "Nxtcell Mobility Private Limited",
                         u.started_at.date().isoformat(), "Noida, Uttar Pradesh, India",
                         "LOCAL", u.status])
    record_audit(db, user=principal.user, command="export.run", entity="export_jobs",
                 summary=f"Ran ICDR_IMEI export — {len(units):,} records")
    db.commit()
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv",
                             headers={"Content-Disposition": "attachment; filename=icdr_imei.csv"})

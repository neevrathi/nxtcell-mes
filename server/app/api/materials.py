"""Inventory, lots, movements and shortages."""
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import Hold, Item, Lot, StockMove
from app.services import inventory
from app.services.common import record_audit, sign

router = APIRouter(prefix="/materials", tags=["materials"])


@router.get("/valuation")
def valuation(db: Session = Depends(get_db), _: Principal = Depends(require("mat.stock.view"))):
    rows = inventory.valuation(db)
    return {"total_value": round(sum(r["value"] for r in rows), 2), "items": rows[:500]}


@router.get("/shortages")
def shortages(horizon_days: int = 14, db: Session = Depends(get_db),
              _: Principal = Depends(require("mat.stock.view"))):
    return inventory.shortages(db, horizon_days)


@router.get("/lots")
def lots(item_id: str | None = None, status: str | None = None,
         limit: int = Query(200, le=2000), offset: int = 0, db: Session = Depends(get_db),
         _: Principal = Depends(require("mat.stock.view"))):
    stmt = select(Lot)
    if item_id:
        stmt = stmt.where(Lot.item_id == item_id)
    if status:
        stmt = stmt.where(Lot.status == status)
    return db.scalars(stmt.order_by(Lot.received_at.desc()).offset(offset).limit(limit)).all()


@router.post("/lots/{lot_id}/adjust")
def adjust(lot_id: str, qty: float, reason: str, db: Session = Depends(get_db),
           principal: Principal = Depends(require("mat.count.post"))):
    lot = db.get(Lot, lot_id)
    if not lot:
        raise HTTPException(404, "Lot not found")
    if not reason:
        raise HTTPException(422, "A reason is required")
    before = {"qty": lot.qty}
    delta = qty - lot.qty
    lot.qty = qty
    db.add(StockMove(move_type="ADJUST", item_id=lot.item_id, lot_id=lot.id, qty=delta,
                     from_wh=lot.warehouse_id, to_wh=lot.warehouse_id, ref_type="ADJUSTMENT",
                     user_id=principal.user.id, note=reason))
    record_audit(db, user=principal.user, command="stock.adjust", entity="lots", entity_id=lot.id,
                 summary=f"Adjusted lot {lot.code} to {qty:,.0f} — {reason}",
                 before=before, after={"qty": qty})
    db.commit()
    return {"ok": True, "qty": lot.qty}


@router.post("/lots/{lot_id}/hold")
def hold_lot(lot_id: str, reason: str, db: Session = Depends(get_db),
             principal: Principal = Depends(require("exec.hold.apply"))):
    lot = db.get(Lot, lot_id)
    if not lot:
        raise HTTPException(404, "Lot not found")
    lot.status = "HOLD"
    lot.hold_reason = reason
    db.add(Hold(ref_type="LOT", ref_id=lot.id, item_id=lot.item_id, qty=lot.qty, reason=reason,
                raised_by=principal.user.id))
    record_audit(db, user=principal.user, command="lot.hold", entity="lots", entity_id=lot.id,
                 summary=f"Placed lot {lot.code} on hold — {reason}")
    db.commit()
    return {"ok": True, "status": lot.status}


@router.post("/lots/{lot_id}/release")
def release_lot(lot_id: str, comment: str = "", db: Session = Depends(get_db),
                principal: Principal = Depends(require("qual.release.lot"))):
    lot = db.get(Lot, lot_id)
    if not lot:
        raise HTTPException(404, "Lot not found")
    sig = sign(db, user=principal.user, action="lot.release", ref_type="lots", ref_id=lot.id,
               comment=comment)
    before = {"status": lot.status}
    lot.status = "AVAILABLE"
    lot.hold_reason = None
    for h in db.scalars(select(Hold).where(Hold.ref_type == "LOT", Hold.ref_id == lot.id,
                                            Hold.status == "ACTIVE")).all():
        h.status = "RELEASED"
        h.released_at = datetime.now(UTC)
        h.released_by = principal.user.id
    record_audit(db, user=principal.user, command="lot.release", entity="lots", entity_id=lot.id,
                 summary=f"Released lot {lot.code} to available stock", before=before,
                 after={"status": lot.status}, signature_id=sig.id)
    db.commit()
    return {"ok": True, "signature_id": sig.id}


@router.get("/moves")
def moves(item_id: str | None = None, limit: int = Query(200, le=2000),
          db: Session = Depends(get_db), _: Principal = Depends(require("mat.stock.view"))):
    stmt = select(StockMove)
    if item_id:
        stmt = stmt.where(StockMove.item_id == item_id)
    return db.scalars(stmt.order_by(StockMove.at.desc()).limit(limit)).all()

"""IMEI / GS1 identifiers, aggregation and genealogy."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (Aggregation, Carton, ImeiAllocation, ImeiPool, Item, Lot, Unit,
                        UnitDefect, UnitEvent, WorkOrder)
from app.services.common import DomainError, ean13_check_digit, luhn_check_digit


def build_imei(tac: str, serial: int) -> str:
    body = f"{tac}{serial:06d}"
    return body + luhn_check_digit(body)


def validate_imei(db: Session, imei: str) -> dict:
    imei = (imei or "").strip()
    if len(imei) != 15 or not imei.isdigit():
        return {"valid": False, "reason": "IMEI must be exactly 15 digits"}
    if luhn_check_digit(imei[:-1]) != imei[-1]:
        return {"valid": False, "reason": "Luhn check digit does not match"}
    tac = imei[:8]
    pool = db.scalars(select(ImeiPool).where(ImeiPool.tac == tac)).first()
    if not pool:
        return {"valid": False, "reason": f"TAC {tac} is not registered to Nxtcell", "tac": tac}
    return {"valid": True, "tac": tac, "model": pool.model, "brand": pool.brand,
            "serial": imei[8:14]}


def sscc(company_prefix: str, serial: int) -> str:
    base = ("0" + company_prefix + str(serial).zfill(max(0, 17 - 1 - len(company_prefix))))[:17]
    return base + ean13_check_digit(base[:12])


def gtin(company_prefix: str, item_code: str) -> str:
    seed = abs(hash(item_code)) % 100000
    d12 = (company_prefix + str(seed).zfill(5))[:12]
    return d12 + ean13_check_digit(d12)


def allocate(db: Session, wo: WorkOrder, qty: int | None, user_id: str | None) -> ImeiAllocation:
    item = db.get(Item, wo.item_id)
    tac = item.tac if item else None
    pool = db.scalars(select(ImeiPool).where(ImeiPool.tac == tac)).first() if tac else None
    if not pool:
        raise DomainError("No IMEI pool registered for this model")
    need = (qty or wo.qty) * (2 if pool.dual_sim else 1)
    if pool.allocated + need > pool.capacity:
        raise DomainError("TAC block exhausted")
    alloc = ImeiAllocation(pool_id=pool.id, wo_id=wo.id, tac=pool.tac, qty=need,
                           serial_start=pool.allocated, serial_end=pool.allocated + need - 1,
                           allocated_by=user_id)
    pool.allocated += need
    db.add(alloc)
    db.flush()
    return alloc


def aggregate_units(db: Session, unit_ids: list[str], carton: Carton | None,
                    planned_qty: int, user_id: str | None, company_prefix: str) -> tuple[Carton, int]:
    units = [db.get(Unit, uid) for uid in unit_ids]
    units = [u for u in units if u]
    if not units:
        raise DomainError("No units to aggregate")
    if carton is None:
        n = db.query(Carton).count() + 1
        carton = Carton(code=f"CTN-{n:06d}", sscc=sscc(company_prefix, n),
                        wo_id=units[0].wo_id, item_id=units[0].item_id,
                        planned_qty=planned_qty, packed_by=user_id)
        db.add(carton)
        db.flush()
    added = 0
    for u in units:
        if u.carton_id:
            continue
        u.carton_id = carton.id
        carton.qty += 1
        added += 1
        db.add(Aggregation(parent_type="CARTON", parent_id=carton.id, child_type="UNIT",
                           child_id=u.id, by=user_id))
    if carton.qty >= carton.planned_qty:
        carton.status = "CLOSED"
    return carton, added


def trace(db: Session, key: str) -> dict | None:
    unit = db.scalars(select(Unit).where(
        (Unit.serial_no == key) | (Unit.imei == key) | (Unit.imei2 == key))).first()
    if not unit:
        return None
    events = db.scalars(select(UnitEvent).where(UnitEvent.unit_id == unit.id)
                        .order_by(UnitEvent.at)).all()
    defects = db.scalars(select(UnitDefect).where(UnitDefect.unit_id == unit.id)).all()
    carton = db.get(Carton, unit.carton_id) if unit.carton_id else None
    components = []
    for lot_id in unit.component_lots or []:
        lot = db.get(Lot, lot_id)
        if not lot:
            continue
        item = db.get(Item, lot.item_id)
        components.append({"lot_id": lot.id, "lot_code": lot.code,
                           "item_code": item.code if item else lot.item_id,
                           "supplier_lot": lot.supplier_lot,
                           "received_at": lot.received_at.isoformat()})
    return {
        "unit": {"id": unit.id, "serial_no": unit.serial_no, "imei": unit.imei,
                 "imei2": unit.imei2, "status": unit.status, "wo_id": unit.wo_id,
                 "line_id": unit.line_id, "firmware": unit.firmware},
        "events": [{"seq": e.seq, "op_code": e.op_code, "at": e.at.isoformat(),
                    "result": e.result, "station_id": e.station_id,
                    "measurements": e.measurements} for e in events],
        "defects": [{"defect_code": d.defect_code, "severity": d.severity,
                     "at": d.at.isoformat(), "disposition": d.disposition} for d in defects],
        "carton": {"code": carton.code, "sscc": carton.sscc, "qty": carton.qty} if carton else None,
        "components": components,
    }


def reconcile(db: Session) -> list[dict]:
    out = []
    for pool in db.scalars(select(ImeiPool)).all():
        allocs = db.scalars(select(ImeiAllocation).where(ImeiAllocation.pool_id == pool.id)).all()
        allocated = sum(a.qty for a in allocs)
        consumed = sum(a.consumed for a in allocs)
        voided = sum(a.voided for a in allocs)
        out.append({"tac": pool.tac, "model": pool.model, "blocks": len(allocs),
                    "allocated": allocated, "consumed": consumed, "voided": voided,
                    "unaccounted": allocated - consumed - voided,
                    "ok": allocated - consumed - voided >= 0})
    return out

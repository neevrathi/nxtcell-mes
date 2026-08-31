"""Stock availability, requirement explosion and shortage analysis."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Bom, BomLine, Item, Lot, StockMove, WorkOrder


def on_hand(db: Session, item_id: str, warehouse_id: str | None = None) -> float:
    stmt = select(func.coalesce(func.sum(Lot.qty), 0)).where(Lot.item_id == item_id)
    if warehouse_id:
        stmt = stmt.where(Lot.warehouse_id == warehouse_id)
    return float(db.execute(stmt).scalar_one())


def available(db: Session, item_id: str) -> float:
    stmt = select(func.coalesce(func.sum(Lot.qty), 0)).where(
        Lot.item_id == item_id, Lot.status == "AVAILABLE")
    return float(db.execute(stmt).scalar_one())


def valuation(db: Session) -> list[dict]:
    rows = db.execute(
        select(Item, func.coalesce(func.sum(Lot.qty), 0).label("qty"))
        .join(Lot, Lot.item_id == Item.id, isouter=True)
        .group_by(Item.id)
    ).all()
    out = []
    for item, qty in rows:
        qty = float(qty or 0)
        if qty <= 0:
            continue
        out.append({
            "item_id": item.id, "code": item.code, "name": item.name,
            "type": item.item_type, "abc": item.abc, "qty": qty,
            "available": available(db, item.id),
            "std_cost": float(item.std_cost), "value": qty * float(item.std_cost),
            "safety_stock": item.safety_stock, "below_safety": qty < item.safety_stock,
        })
    return sorted(out, key=lambda r: -r["value"])


def total_value(db: Session) -> float:
    return sum(r["value"] for r in valuation(db))


def gross_requirements(db: Session, horizon_days: int = 14) -> dict[str, float]:
    cutoff = datetime.now(UTC) + timedelta(days=horizon_days)
    statuses = ("PLANNED", "FIRM_PLANNED", "RELEASED", "IN_PROGRESS")
    wos = db.scalars(select(WorkOrder).where(
        WorkOrder.status.in_(statuses), WorkOrder.planned_start <= cutoff)).all()
    req: dict[str, float] = {}
    for wo in wos:
        bom = db.get(Bom, wo.bom_id) if wo.bom_id else db.scalars(
            select(Bom).where(Bom.item_id == wo.item_id)).first()
        if not bom:
            continue
        remaining = max(0, wo.qty - wo.good_qty)
        if remaining <= 0:
            continue
        for line in db.scalars(select(BomLine).where(BomLine.bom_id == bom.id)).all():
            need = remaining * line.qty_per * (1 + line.scrap_pct / 100)
            req[line.item_id] = req.get(line.item_id, 0) + need
    return req


def shortages(db: Session, horizon_days: int = 14) -> list[dict]:
    req = gross_requirements(db, horizon_days)
    out = []
    for item_id, qty in req.items():
        item = db.get(Item, item_id)
        if not item:
            continue
        avail = available(db, item_id)
        gap = qty - avail
        if gap <= 0:
            continue
        procurement = "MAKE" if item.item_type == "SFG" else "BUY"
        out.append({
            "item_id": item_id, "code": item.code, "name": item.name,
            "procurement": procurement, "abc": item.abc,
            "required": round(qty), "available": round(avail), "short_by": round(gap),
            "lead_time_days": item.lead_time_days,
            "impact_value": round(gap * float(item.std_cost), 2),
            "severity": "BUILD_REQUIRED" if procurement == "MAKE"
            else ("CRITICAL" if gap > qty * 0.6 else "WATCH"),
        })
    return sorted(out, key=lambda r: -r["short_by"])


def check_work_order(db: Session, wo: WorkOrder) -> dict:
    bom = db.get(Bom, wo.bom_id) if wo.bom_id else db.scalars(
        select(Bom).where(Bom.item_id == wo.item_id)).first()
    lines: list[dict] = []
    ok = True
    if bom:
        for bl in db.scalars(select(BomLine).where(BomLine.bom_id == bom.id)).all():
            item = db.get(Item, bl.item_id)
            need = wo.qty * bl.qty_per * (1 + bl.scrap_pct / 100)
            avail = available(db, bl.item_id)
            short = max(0.0, need - avail)
            if short > 0:
                ok = False
            lines.append({"item_id": bl.item_id, "code": item.code if item else bl.item_id,
                          "required": round(need), "available": round(avail),
                          "short": round(short), "critical": bl.critical,
                          "coverage": round(avail / need, 4) if need else 1.0})
    lines.sort(key=lambda r: r["coverage"])
    return {"wo_id": wo.id, "ok": ok, "lines": lines,
            "short_count": sum(1 for line in lines if line["short"] > 0)}


def post_move(db: Session, **kwargs) -> StockMove:
    move = StockMove(**kwargs)
    db.add(move)
    return move

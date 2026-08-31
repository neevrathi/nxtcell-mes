"""OEE, output and KPI roll-ups."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import AndonCall, DowntimeEvent, Line, MaintOrder, OeeHour
from app.services import inventory, quality


def _since(days: int) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


def oee_range(db: Session, days: int = 30, plant_id: str | None = None,
              line_id: str | None = None, shift: str | None = None) -> dict:
    stmt = select(OeeHour).where(OeeHour.at >= _since(days))
    if plant_id:
        stmt = stmt.where(OeeHour.plant_id == plant_id)
    if line_id:
        stmt = stmt.where(OeeHour.line_id == line_id)
    if shift:
        stmt = stmt.where(OeeHour.shift == shift)
    hours = db.scalars(stmt).all()
    if not hours:
        return {"hours": 0, "oee": 0.0, "availability": 0.0, "performance": 0.0,
                "quality": 0.0, "produced": 0, "good": 0, "scrap": 0,
                "planned_min": 0.0, "run_min": 0.0, "down_min": 0.0}
    planned = sum(h.planned_min for h in hours)
    run = sum(h.run_min for h in hours)
    produced = sum(h.produced_qty for h in hours)
    good = sum(h.good_qty for h in hours)
    ideal = sum(h.ideal_cph * h.run_min / 60 for h in hours) or 1
    availability = run / planned if planned else 0
    performance = min(1.2, produced / ideal)
    qual = good / produced if produced else 0
    return {"hours": len(hours), "planned_min": planned, "run_min": run,
            "down_min": planned - run, "produced": produced, "good": good,
            "scrap": produced - good,
            "availability": round(availability * 100, 1),
            "performance": round(performance * 100, 1),
            "quality": round(qual * 100, 1),
            "oee": round(availability * performance * qual * 100, 1)}


def oee_by_line(db: Session, days: int = 7, plant_id: str | None = None) -> list[dict]:
    out = []
    stmt = select(Line)
    if plant_id:
        stmt = stmt.where(Line.plant_id == plant_id)
    for line in db.scalars(stmt).all():
        r = oee_range(db, days, line_id=line.id)
        if r["hours"]:
            out.append({"line_id": line.id, "code": line.code, "name": line.name, **r})
    return out


def oee_by_day(db: Session, days: int = 30, plant_id: str | None = None) -> list[dict]:
    out = []
    now = datetime.now(UTC)
    for d in range(days - 1, -1, -1):
        start = (now - timedelta(days=d)).replace(hour=0, minute=0, second=0, microsecond=0)
        stmt = select(OeeHour).where(OeeHour.at >= start, OeeHour.at < start + timedelta(days=1))
        if plant_id:
            stmt = stmt.where(OeeHour.plant_id == plant_id)
        hours = db.scalars(stmt).all()
        if not hours:
            out.append({"date": start.date().isoformat(), "oee": None, "good": 0})
            continue
        planned = sum(h.planned_min for h in hours)
        run = sum(h.run_min for h in hours)
        produced = sum(h.produced_qty for h in hours)
        good = sum(h.good_qty for h in hours)
        ideal = sum(h.ideal_cph * h.run_min / 60 for h in hours) or 1
        a = run / planned if planned else 0
        p = min(1.2, produced / ideal)
        q = good / produced if produced else 0
        out.append({"date": start.date().isoformat(), "oee": round(a * p * q * 100, 1),
                    "good": good, "scrap": produced - good})
    return out


def downtime_pareto(db: Session, days: int = 30, plant_id: str | None = None) -> list[dict]:
    stmt = (select(DowntimeEvent.reason_code, func.sum(DowntimeEvent.minutes),
                   func.count(DowntimeEvent.id))
            .where(DowntimeEvent.start_at >= _since(days)).group_by(DowntimeEvent.reason_code))
    if plant_id:
        stmt = stmt.where(DowntimeEvent.plant_id == plant_id)
    rows = [{"reason_code": c, "minutes": float(m or 0), "events": int(n)}
            for c, m, n in db.execute(stmt).all()]
    rows.sort(key=lambda r: -r["minutes"])
    total = sum(r["minutes"] for r in rows) or 1
    cum = 0.0
    for r in rows:
        cum += r["minutes"]
        r["pct"] = round(r["minutes"] / total, 4)
        r["cum_pct"] = round(cum / total, 4)
    return rows


def snapshot(db: Session, plant_id: str | None = None) -> dict:
    d7 = oee_range(db, 7, plant_id)
    d30 = oee_range(db, 30, plant_id)
    y = quality.fpy(db, 30)
    d = quality.dpmo(db, 30)
    open_andon = db.scalar(select(func.count(AndonCall.id)).where(AndonCall.status != "RESOLVED"))
    breakdowns = db.scalar(select(func.count(MaintOrder.id)).where(
        MaintOrder.order_type == "BREAKDOWN", MaintOrder.raised_at >= _since(90)))
    return {
        "oee": d7["oee"], "availability": d7["availability"], "performance": d7["performance"],
        "quality_rate": d7["quality"], "fpy": y["fpy"], "scrap_pct": y["scrap_pct"],
        "dpmo": d["dpmo"], "sigma": d["sigma"],
        "output_7d": d7["good"], "output_30d": d30["good"],
        "inventory_value": round(inventory.total_value(db), 2),
        "open_andon": int(open_andon or 0), "breakdowns_90d": int(breakdowns or 0),
    }

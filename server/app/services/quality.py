"""Quality mathematics: AQL sampling, yield, DPMO, SPC control limits."""
from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Confirmation, InspectionChar, SpcSubgroup, UnitDefect, WorkOrder

# ANSI/ASQ Z1.4 general inspection level II
_Z14_CODE = [(2, 8, "A"), (9, 15, "B"), (16, 25, "C"), (26, 50, "D"), (51, 90, "E"),
             (91, 150, "F"), (151, 280, "G"), (281, 500, "H"), (501, 1200, "J"),
             (1201, 3200, "K"), (3201, 10000, "L"), (10001, 35000, "M"),
             (35001, 150000, "N"), (150001, 500000, "P")]
_Z14_N = {"A": 2, "B": 3, "C": 5, "D": 8, "E": 13, "F": 20, "G": 32, "H": 50,
          "J": 80, "K": 125, "L": 200, "M": 315, "N": 500, "P": 800, "Q": 1250}
_Z14_AC = {"A": (0, 0), "B": (0, 0), "C": (0, 0), "D": (0, 0), "E": (0, 1), "F": (0, 1),
           "G": (0, 2), "H": (1, 3), "J": (1, 5), "K": (2, 7), "L": (3, 10), "M": (5, 14),
           "N": (7, 21), "P": (10, 21), "Q": (14, 21)}

# X-bar / R control chart constants
_A2 = {2: 1.880, 3: 1.023, 4: 0.729, 5: 0.577, 6: 0.483, 7: 0.419, 8: 0.373, 9: 0.337, 10: 0.308}
_D3 = {2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0.076, 8: 0.136, 9: 0.184, 10: 0.223}
_D4 = {2: 3.267, 3: 2.574, 4: 2.282, 5: 2.114, 6: 2.004, 7: 1.924, 8: 1.864, 9: 1.816, 10: 1.777}
_d2 = {2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326, 6: 2.534, 7: 2.704, 8: 2.847, 9: 2.970, 10: 3.078}


def aql_plan(lot_size: int) -> dict:
    letter = "Q"
    for lo, hi, code in _Z14_CODE:
        if lo <= lot_size <= hi:
            letter = code
            break
    ac_major, ac_minor = _Z14_AC[letter]
    return {"code_letter": letter, "sample_size": _Z14_N[letter],
            "ac_major": ac_major, "re_major": ac_major + 1,
            "ac_minor": ac_minor, "re_minor": ac_minor + 1}


def verdict_for(plan: dict, critical: int, major: int, minor: int) -> str:
    if critical > 0 or major > plan["ac_major"] or minor > plan["ac_minor"]:
        return "REJECT"
    return "ACCEPT"


def _since(days: int) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


def fpy(db: Session, days: int = 30, line_id: str | None = None) -> dict:
    stmt = select(WorkOrder).where(WorkOrder.actual_start >= _since(days), WorkOrder.good_qty > 0)
    if line_id:
        stmt = stmt.where(WorkOrder.line_id == line_id)
    wos = db.scalars(stmt).all()
    good = sum(w.good_qty for w in wos)
    rework = sum(w.rework_qty for w in wos)
    scrap = sum(w.scrap_qty for w in wos)
    total = good + scrap
    return {"good": good, "rework": rework, "scrap": scrap, "total": total, "orders": len(wos),
            "fpy": round(((total - rework - scrap) / total) * 100, 2) if total else 100.0,
            "scrap_pct": round(scrap / total * 100, 3) if total else 0.0,
            "rework_pct": round(rework / total * 100, 3) if total else 0.0}


def sigma_level(defect_rate: float) -> float:
    if defect_rate <= 0:
        return 6.0
    p = 1 - defect_rate
    t = math.sqrt(-2 * math.log(min(0.5, 1 - p)))
    z = t - (2.30753 + 0.27061 * t) / (1 + 0.99229 * t + 0.04481 * t * t)
    return round(min(6.0, max(0.0, (z if p > 0.5 else -z) + 1.5)), 2)


def dpmo(db: Session, days: int = 30, line_id: str | None = None, opportunities_per_unit: int = 12) -> dict:
    stmt = select(func.coalesce(func.sum(UnitDefect.qty), 0)).where(UnitDefect.at >= _since(days))
    if line_id:
        stmt = stmt.where(UnitDefect.line_id == line_id)
    defects = int(db.execute(stmt).scalar_one() or 0)
    y = fpy(db, days, line_id)
    produced = max(1, y["total"])
    opportunities = max(1, produced * opportunities_per_unit)
    rate = defects / opportunities
    return {"defects": defects, "units": produced, "opportunities": opportunities,
            "dpmo": round(rate * 1_000_000), "dpu": round(defects / produced, 5),
            "sigma": sigma_level(rate)}


def defect_pareto(db: Session, days: int = 30, line_id: str | None = None) -> list[dict]:
    stmt = (select(UnitDefect.defect_code, func.sum(UnitDefect.qty), func.count(UnitDefect.id))
            .where(UnitDefect.at >= _since(days)).group_by(UnitDefect.defect_code))
    if line_id:
        stmt = stmt.where(UnitDefect.line_id == line_id)
    rows = [{"code": c, "count": int(q or 0), "occurrences": int(n)}
            for c, q, n in db.execute(stmt).all()]
    rows.sort(key=lambda r: -r["count"])
    total = sum(r["count"] for r in rows) or 1
    cum = 0
    for r in rows:
        cum += r["count"]
        r["pct"] = round(r["count"] / total, 4)
        r["cum_pct"] = round(cum / total, 4)
    return rows


def control_chart(db: Session, char_code: str, line_id: str | None = None, limit: int = 60) -> dict | None:
    stmt = select(SpcSubgroup).where(SpcSubgroup.char_code == char_code)
    if line_id:
        stmt = stmt.where(SpcSubgroup.line_id == line_id)
    subgroups = db.scalars(stmt.order_by(SpcSubgroup.at.desc()).limit(limit)).all()
    if not subgroups:
        return None
    subgroups = list(reversed(subgroups))
    ch = db.get(InspectionChar, char_code)
    n = len(subgroups[0].values) or 5
    xbar = sum(s.mean for s in subgroups) / len(subgroups)
    rbar = sum(s.range_val for s in subgroups) / len(subgroups)
    a2, d3, d4, d2 = _A2.get(n, 0.577), _D3.get(n, 0), _D4.get(n, 2.114), _d2.get(n, 2.326)
    sigma_hat = rbar / d2 if d2 else 0
    cp = cpk = None
    if ch and ch.lsl is not None and ch.usl is not None and sigma_hat > 0:
        cp = round((ch.usl - ch.lsl) / (6 * sigma_hat), 3)
        cpk = round(min((ch.usl - xbar) / (3 * sigma_hat), (xbar - ch.lsl) / (3 * sigma_hat)), 3)
    means = [s.mean for s in subgroups]
    ucl, lcl = xbar + a2 * rbar, xbar - a2 * rbar
    violations = [{"i": i, "rule": 1, "text": "Point beyond 3σ control limit"}
                  for i, m in enumerate(means) if m > ucl or m < lcl]
    for i in range(8, len(means)):
        window = means[i - 8:i + 1]
        if all(v > xbar for v in window) or all(v < xbar for v in window):
            violations.append({"i": i, "rule": 2,
                               "text": "Nine consecutive points on one side of the centre line"})
            break
    return {"char_code": char_code, "line_id": line_id, "n": n,
            "subgroups": [{"at": s.at.isoformat(), "mean": s.mean, "range": s.range_val,
                           "values": s.values} for s in subgroups],
            "xbar": round(xbar, 4), "rbar": round(rbar, 4), "sigma_hat": round(sigma_hat, 5),
            "ucl_x": round(ucl, 4), "lcl_x": round(lcl, 4),
            "ucl_r": round(d4 * rbar, 4), "lcl_r": round(d3 * rbar, 4),
            "target": ch.target if ch else None, "lsl": ch.lsl if ch else None,
            "usl": ch.usl if ch else None, "cp": cp, "cpk": cpk,
            "violations": violations}

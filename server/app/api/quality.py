"""Quality: inspections, SPC, non-conformance and CAPA."""
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import (Capa, DefectCode, Inspection, InspectionChar, InspectionPlan, Item,
                        Ncr, SpcSubgroup, WorkOrder)
from app.schemas import InspectionCreate, InspectionOut, NcrCreate, NcrDisposition, NcrOut, SpcSampleCreate
from app.services import quality as q
from app.services.common import next_number, record_audit, shift_of, sign

router = APIRouter(prefix="/quality", tags=["quality"])


@router.get("/aql-plan")
def aql_plan(lot_size: int = Query(gt=0), _: Principal = Depends(require("qual.insp.view"))):
    return q.aql_plan(lot_size)


@router.get("/inspections", response_model=list[InspectionOut])
def inspections(verdict: str | None = None, limit: int = Query(100, le=1000), offset: int = 0,
                db: Session = Depends(get_db), _: Principal = Depends(require("qual.insp.view"))):
    stmt = select(Inspection)
    if verdict:
        stmt = stmt.where(Inspection.verdict == verdict)
    return db.scalars(stmt.order_by(Inspection.at.desc()).offset(offset).limit(limit)).all()


@router.post("/inspections", response_model=InspectionOut, status_code=201)
def record_inspection(body: InspectionCreate, db: Session = Depends(get_db),
                      principal: Principal = Depends(require("qual.insp.record"))):
    wo = db.get(WorkOrder, body.wo_id)
    plan = db.get(InspectionPlan, body.plan_code)
    if not wo or not plan:
        raise HTTPException(404, "Work order or inspection plan not found")
    lot_size = wo.good_qty or wo.qty
    ap = q.aql_plan(lot_size)
    verdict = q.verdict_for(ap, body.critical_defects, body.major_defects, body.minor_defects)
    insp = Inspection(number=next_number(db, "INSP"), plan_code=plan.code, wo_id=wo.id,
                      item_id=wo.item_id, line_id=wo.line_id, lot_size=lot_size,
                      sample_size=ap["sample_size"] if plan.mode == "AQL" else lot_size,
                      code_letter=ap["code_letter"], ac_major=ap["ac_major"],
                      ac_minor=ap["ac_minor"], critical_defects=body.critical_defects,
                      major_defects=body.major_defects, minor_defects=body.minor_defects,
                      verdict=verdict, inspector_id=principal.user.id, remarks=body.remarks)
    db.add(insp)
    record_audit(db, user=principal.user, command="insp.record", entity="inspections",
                 entity_id=insp.id,
                 summary=f"Recorded {plan.code} inspection on {wo.number} — {verdict}",
                 after={"verdict": verdict, "sample_size": insp.sample_size})
    db.commit()
    return insp


@router.get("/spc/{char_code}")
def spc(char_code: str, line_id: str | None = None, limit: int = 60,
        db: Session = Depends(get_db), _: Principal = Depends(require("qual.spc.view"))):
    chart = q.control_chart(db, char_code, line_id, limit)
    if not chart:
        raise HTTPException(404, "No SPC data for this characteristic")
    return chart


@router.post("/spc", status_code=201)
def add_subgroup(body: SpcSampleCreate, db: Session = Depends(get_db),
                 principal: Principal = Depends(require("qual.insp.record"))):
    ch = db.get(InspectionChar, body.char_code)
    if not ch:
        raise HTTPException(404, "Characteristic not found")
    if len(body.values) < 2:
        raise HTTPException(422, "At least two readings are required")
    mean = sum(body.values) / len(body.values)
    rng = max(body.values) - min(body.values)
    var = sum((v - mean) ** 2 for v in body.values) / (len(body.values) - 1)
    now = datetime.now(UTC)
    sg = SpcSubgroup(char_code=ch.code, line_id=body.line_id, at=now, values=body.values,
                     mean=round(mean, 4), range_val=round(rng, 4), stdev=round(var ** 0.5, 4),
                     shift=shift_of(now), operator_id=principal.user.id)
    db.add(sg)
    db.commit()
    return {"id": sg.id, "mean": sg.mean, "range": sg.range_val}


@router.get("/ncrs", response_model=list[NcrOut])
def ncrs(status: str | None = None, limit: int = Query(100, le=1000), offset: int = 0,
         db: Session = Depends(get_db), _: Principal = Depends(require("qual.insp.view"))):
    stmt = select(Ncr)
    if status:
        stmt = stmt.where(Ncr.status == status)
    return db.scalars(stmt.order_by(Ncr.raised_at.desc()).offset(offset).limit(limit)).all()


@router.post("/ncrs", response_model=NcrOut, status_code=201)
def create_ncr(body: NcrCreate, db: Session = Depends(get_db),
               principal: Principal = Depends(require("qual.ncr.create"))):
    dc = db.get(DefectCode, body.defect_code)
    if not dc:
        raise HTTPException(404, "Unknown defect code")
    wo = db.get(WorkOrder, body.wo_id) if body.wo_id else None
    item_id = body.item_id or (wo.item_id if wo else None)
    ncr = Ncr(number=next_number(db, "NCR"), raised_by=principal.user.id, source=body.source,
              item_id=item_id, wo_id=wo.id if wo else None,
              line_id=wo.line_id if wo else None, defect_code=dc.code, severity=dc.severity,
              qty_affected=body.qty_affected, description=body.description,
              containment=body.containment, cost_impact=body.cost_impact)
    db.add(ncr)
    db.flush()
    if wo and wo.status in ("RELEASED", "IN_PROGRESS"):
        from app.services import workorders
        workorders.hold(db, wo, principal.user, f"Auto-hold on {ncr.number}", ncr_id=ncr.id)
    record_audit(db, user=principal.user, command="ncr.create", entity="ncrs", entity_id=ncr.id,
                 summary=f"Raised {ncr.number} — {dc.name} ({body.qty_affected:,} units)")
    db.commit()
    return ncr


@router.post("/ncrs/{ncr_id}/disposition", response_model=NcrOut)
def disposition(ncr_id: str, body: NcrDisposition, db: Session = Depends(get_db),
                principal: Principal = Depends(require("qual.ncr.disposition"))):
    ncr = db.get(Ncr, ncr_id)
    if not ncr:
        raise HTTPException(404, "NCR not found")
    sig = sign(db, user=principal.user, action="ncr.disposition", ref_type="ncrs",
               ref_id=ncr.id, comment=body.comment or body.rationale)
    before = {"status": ncr.status, "disposition": ncr.disposition}
    ncr.disposition = body.disposition
    ncr.disposition_by = principal.user.id
    ncr.disposition_at = datetime.now(UTC)
    ncr.root_cause = body.root_cause or ncr.root_cause
    ncr.status = "DISPOSITION"
    record_audit(db, user=principal.user, command="ncr.disposition", entity="ncrs",
                 entity_id=ncr.id, summary=f"Dispositioned {ncr.number} as {body.disposition}",
                 before=before, after={"status": ncr.status, "disposition": ncr.disposition},
                 signature_id=sig.id)
    db.commit()
    return ncr


@router.get("/metrics")
def metrics(days: int = 30, line_id: str | None = None, db: Session = Depends(get_db),
            _: Principal = Depends(require("qual.insp.view"))):
    return {"fpy": q.fpy(db, days, line_id), "dpmo": q.dpmo(db, days, line_id),
            "pareto": q.defect_pareto(db, days, line_id)[:15]}


@router.get("/capas")
def capas(status: str | None = None, db: Session = Depends(get_db),
          _: Principal = Depends(require("qual.insp.view"))):
    stmt = select(Capa)
    if status:
        stmt = stmt.where(Capa.status == status)
    return db.scalars(stmt.order_by(Capa.opened_at.desc()).limit(200)).all()


@router.post("/capas", status_code=201)
def open_capa(title: str, ncr_id: str | None = None, capa_type: str = "CORRECTIVE",
              problem: str = "", containment: str = "", db: Session = Depends(get_db),
              principal: Principal = Depends(require("qual.capa.manage"))):
    capa = Capa(number=next_number(db, "CAPA"), title=title, ncr_id=ncr_id,
                capa_type=capa_type, owner_id=principal.user.id, d2_problem=problem,
                d3_containment=containment, d1_team=[principal.user.id],
                due_at=datetime.now(UTC) + timedelta(days=45))
    db.add(capa)
    db.flush()
    if ncr_id:
        ncr = db.get(Ncr, ncr_id)
        if ncr:
            ncr.capa_id = capa.id
    record_audit(db, user=principal.user, command="capa.open", entity="capas", entity_id=capa.id,
                 summary=f"Opened {capa.number} — {title}")
    db.commit()
    return {"id": capa.id, "number": capa.number, "status": capa.status}


@router.post("/capas/{capa_id}/close")
def close_capa(capa_id: str, effectiveness_pct: float = 85, closure: str = "",
               comment: str = "", db: Session = Depends(get_db),
               principal: Principal = Depends(require("qual.capa.manage"))):
    capa = db.get(Capa, capa_id)
    if not capa:
        raise HTTPException(404, "CAPA not found")
    if not capa.d4_root_cause:
        raise HTTPException(409, "Root cause (D4) must be documented before closure")
    sig = sign(db, user=principal.user, action="capa.close", ref_type="capas", ref_id=capa.id,
               comment=comment)
    capa.status = "CLOSED"
    capa.closed_at = datetime.now(UTC)
    capa.effectiveness_pct = effectiveness_pct
    capa.d8_closure = closure or "Effectiveness verified."
    record_audit(db, user=principal.user, command="capa.close", entity="capas", entity_id=capa.id,
                 summary=f"Closed {capa.number} — effectiveness {effectiveness_pct}%",
                 signature_id=sig.id)
    db.commit()
    return {"ok": True, "signature_id": sig.id}

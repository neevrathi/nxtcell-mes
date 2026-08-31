"""Work orders, shop-floor execution and the station terminal."""
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import (AndonCall, Confirmation, DowntimeEvent, DowntimeReason, Item, Line,
                        Unit, UnitDefect, UnitEvent, WorkOrder, WorkOrderOp)
from app.schemas import (ConfirmRequest, HoldRequest, ReleaseRequest, SignedRequest,
                         WorkOrderCreate, WorkOrderDetail, WorkOrderOut)
from app.services import inventory, workorders
from app.services.common import DomainError, record_audit, shift_of

router = APIRouter(prefix="/production", tags=["production"])


def _wo(db: Session, wo_id: str) -> WorkOrder:
    wo = db.get(WorkOrder, wo_id)
    if not wo:
        raise HTTPException(404, "Work order not found")
    return wo


def _domain(fn, *args, **kwargs):
    try:
        return fn(*args, **kwargs)
    except DomainError as exc:
        raise HTTPException(409, detail={"message": exc.message, "code": exc.code,
                                          "detail": exc.detail}) from exc


@router.get("/work-orders", response_model=list[WorkOrderOut])
def list_work_orders(status: str | None = None, line_id: str | None = None,
                     plant_id: str | None = None, limit: int = Query(100, le=1000), offset: int = 0,
                     db: Session = Depends(get_db),
                     _: Principal = Depends(require("plan.wo.view"))):
    stmt = select(WorkOrder)
    if status:
        stmt = stmt.where(WorkOrder.status == status)
    if line_id:
        stmt = stmt.where(WorkOrder.line_id == line_id)
    if plant_id:
        stmt = stmt.where(WorkOrder.plant_id == plant_id)
    return db.scalars(stmt.order_by(WorkOrder.planned_start.desc()).offset(offset).limit(limit)).all()


@router.post("/work-orders", response_model=WorkOrderDetail, status_code=201)
def create_work_order(body: WorkOrderCreate, db: Session = Depends(get_db),
                      principal: Principal = Depends(require("plan.wo.create"))):
    wo = _domain(workorders.create, db, item_code=body.item_code, qty=body.qty,
                 line_id=body.line_id, user=principal.user, priority=body.priority,
                 planned_start=body.planned_start, notes=body.notes)
    db.commit()
    db.refresh(wo)
    return wo


@router.get("/work-orders/{wo_id}", response_model=WorkOrderDetail)
def get_work_order(wo_id: str, db: Session = Depends(get_db),
                   _: Principal = Depends(require("plan.wo.view"))):
    return _wo(db, wo_id)


@router.get("/work-orders/{wo_id}/material-check")
def material_check(wo_id: str, db: Session = Depends(get_db),
                   _: Principal = Depends(require("plan.wo.view"))):
    return inventory.check_work_order(db, _wo(db, wo_id))


@router.post("/work-orders/{wo_id}/release", response_model=WorkOrderOut)
def release(wo_id: str, body: ReleaseRequest, db: Session = Depends(get_db),
            principal: Principal = Depends(require("plan.wo.release"))):
    wo = _domain(workorders.release, db, _wo(db, wo_id), principal.user, body.force)
    db.commit()
    return wo


@router.post("/work-orders/{wo_id}/start", response_model=WorkOrderOut)
def start(wo_id: str, db: Session = Depends(get_db),
          principal: Principal = Depends(require("exec.confirm.post"))):
    wo = _domain(workorders.start, db, _wo(db, wo_id), principal.user)
    db.commit()
    return wo


@router.post("/work-orders/{wo_id}/hold", response_model=WorkOrderOut)
def hold(wo_id: str, body: HoldRequest, db: Session = Depends(get_db),
         principal: Principal = Depends(require("exec.hold.apply"))):
    wo = _wo(db, wo_id)
    _domain(workorders.hold, db, wo, principal.user, body.reason)
    db.commit()
    return wo


@router.post("/work-orders/{wo_id}/resume", response_model=WorkOrderOut)
def resume(wo_id: str, body: SignedRequest, db: Session = Depends(get_db),
           principal: Principal = Depends(require("exec.hold.release"))):
    wo = _domain(workorders.resume, db, _wo(db, wo_id), principal.user, body.comment)
    db.commit()
    return wo


@router.post("/work-orders/{wo_id}/close", response_model=WorkOrderOut)
def close(wo_id: str, body: SignedRequest, db: Session = Depends(get_db),
          principal: Principal = Depends(require("plan.wo.close"))):
    wo = _domain(workorders.close, db, _wo(db, wo_id), principal.user, body.comment)
    db.commit()
    return wo


@router.post("/operations/{op_id}/confirm")
def confirm(op_id: str, body: ConfirmRequest, db: Session = Depends(get_db),
            principal: Principal = Depends(require("exec.confirm.post"))):
    op = db.get(WorkOrderOp, op_id)
    if not op:
        raise HTTPException(404, "Operation not found")
    cfm = _domain(workorders.confirm, db, op, principal.user, good=body.good_qty,
                  scrap=body.scrap_qty, rework=body.rework_qty,
                  duration_min=body.duration_min, note=body.note,
                  scrap_reason=body.scrap_reason, defect_code=body.defect_code,
                  source=body.source)
    db.commit()
    wo = db.get(WorkOrder, op.wo_id)
    return {"confirmation_id": cfm.id, "op_status": op.status, "op_good_qty": op.good_qty,
            "wo_status": wo.status, "wo_good_qty": wo.good_qty}


@router.post("/confirmations/{cfm_id}/reverse")
def reverse(cfm_id: str, reason: str = "", db: Session = Depends(get_db),
            principal: Principal = Depends(require("exec.confirm.reverse"))):
    cfm = db.get(Confirmation, cfm_id)
    if not cfm:
        raise HTTPException(404, "Confirmation not found")
    if cfm.reversed_flag:
        raise HTTPException(409, "Already reversed")
    op = db.get(WorkOrderOp, cfm.wo_op_id)
    wo = db.get(WorkOrder, cfm.wo_id)
    cfm.reversed_flag = True
    cfm.reversal_reason = reason
    op.good_qty -= cfm.good_qty
    op.scrap_qty -= cfm.scrap_qty
    op.rework_qty -= cfm.rework_qty
    op.status = "RUNNING"
    if op.milestone:
        wo.good_qty -= cfm.good_qty
        wo.scrap_qty -= cfm.scrap_qty
        wo.rework_qty -= cfm.rework_qty
        if wo.status == "COMPLETED":
            wo.status = "IN_PROGRESS"
    record_audit(db, user=principal.user, command="op.reverse", entity="confirmations",
                 entity_id=cfm.id, summary=f"Reversed confirmation on {wo.number} — {reason}")
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------- terminal
@router.post("/units/{unit_id}/record")
def record_unit(unit_id: str, seq: int, op_code: str, result: str, station_id: str | None = None,
                defect_code: str | None = None, scrap: bool = False,
                cycle_sec: float | None = None, db: Session = Depends(get_db),
                principal: Principal = Depends(require("exec.terminal.use"))):
    unit = db.get(Unit, unit_id)
    if not unit:
        raise HTTPException(404, "Unit not found")
    now = datetime.now(UTC)
    db.add(UnitEvent(unit_id=unit.id, wo_id=unit.wo_id, seq=seq, op_code=op_code,
                     station_id=station_id, at=now, result=result,
                     operator_id=principal.user.id, cycle_sec=cycle_sec))
    unit.current_op_seq = seq
    if result == "FAIL":
        unit.status = "SCRAP" if scrap else "REWORK"
        unit.test_result = "FAIL"
        db.add(UnitDefect(unit_id=unit.id, wo_id=unit.wo_id, line_id=unit.line_id, at=now,
                          op_code=op_code, defect_code=defect_code or "D-SW-BOOT",
                          disposition="SCRAP" if scrap else "REWORK",
                          detected_by=principal.user.id))
    else:
        wo = db.get(WorkOrder, unit.wo_id)
        last = max((o.seq for o in wo.ops), default=seq)
        unit.status = ("PACKED" if wo.wo_type == "PACK" else "COMPLETE") if seq >= last else "WIP"
        if unit.status != "WIP":
            unit.completed_at = now
    record_audit(db, user=principal.user, command="unit.record", entity="units",
                 entity_id=unit.id,
                 summary=f"{'Passed' if result == 'PASS' else 'Failed'} {unit.serial_no} at {op_code}")
    db.commit()
    return {"unit_id": unit.id, "status": unit.status, "current_op_seq": unit.current_op_seq}


# ------------------------------------------------------------------ andon
@router.get("/andon")
def andon_list(open_only: bool = True, db: Session = Depends(get_db),
               _: Principal = Depends(require("core.dashboard.view"))):
    stmt = select(AndonCall)
    if open_only:
        stmt = stmt.where(AndonCall.status != "RESOLVED")
    return db.scalars(stmt.order_by(AndonCall.at.desc()).limit(200)).all()


@router.post("/andon", status_code=201)
def andon_raise(line_id: str, call_type: str = "OTHER", severity: str = "MEDIUM",
                message: str = "", station_id: str | None = None,
                db: Session = Depends(get_db),
                principal: Principal = Depends(require("exec.andon.raise"))):
    line = db.get(Line, line_id)
    if not line:
        raise HTTPException(404, "Line not found")
    call = AndonCall(line_id=line_id, station_id=station_id, call_type=call_type,
                     severity=severity, message=message, raised_by=principal.user.id)
    db.add(call)
    line.andon_state = "RED" if severity == "HIGH" else "AMBER"
    record_audit(db, user=principal.user, command="andon.raise", entity="andon_calls",
                 summary=f"Raised {call_type} andon on {line.name}")
    db.commit()
    return {"id": call.id, "status": call.status}


@router.post("/andon/{call_id}/resolve")
def andon_resolve(call_id: str, resolution: str = "", db: Session = Depends(get_db),
                  principal: Principal = Depends(require("exec.andon.close"))):
    call = db.get(AndonCall, call_id)
    if not call:
        raise HTTPException(404, "Call not found")
    now = datetime.now(UTC)
    if not call.acknowledged_at:
        call.acknowledged_at = now
        call.response_min = round((now - call.at).total_seconds() / 60, 1)
    call.resolved_at = now
    call.resolution_min = round((now - call.at).total_seconds() / 60, 1)
    call.status = "RESOLVED"
    record_audit(db, user=principal.user, command="andon.resolve", entity="andon_calls",
                 entity_id=call.id, summary=f"Resolved andon in {call.resolution_min} min")
    db.commit()
    return {"ok": True, "resolution_min": call.resolution_min}


# --------------------------------------------------------------- downtime
@router.post("/downtime", status_code=201)
def post_downtime(line_id: str, reason_code: str, minutes: float, comment: str = "",
                  db: Session = Depends(get_db),
                  principal: Principal = Depends(require("exec.downtime.post"))):
    line = db.get(Line, line_id)
    reason = db.get(DowntimeReason, reason_code)
    if not line or not reason:
        raise HTTPException(404, "Line or reason not found")
    now = datetime.now(UTC)
    from datetime import timedelta
    evt = DowntimeEvent(line_id=line_id, plant_id=line.plant_id, reason_code=reason_code,
                        start_at=now - timedelta(minutes=minutes), end_at=now, minutes=minutes,
                        shift=shift_of(now), wo_id=line.current_wo_id,
                        reported_by=principal.user.id, comment=comment)
    db.add(evt)
    if reason.category == "BREAKDOWN":
        line.status = "DOWN"
    record_audit(db, user=principal.user, command="downtime.post", entity="downtime_events",
                 summary=f"Recorded {minutes:,.0f} min downtime on {line.name} — {reason.name}")
    db.commit()
    return {"id": evt.id, "minutes": evt.minutes}

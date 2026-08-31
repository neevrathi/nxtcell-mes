"""Work-order lifecycle: create, release, start, confirm, hold, close."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (Bom, BomLine, Confirmation, Hold, Item, Line, Lot, Routing, RoutingOp,
                        User, WorkOrder, WorkOrderOp)
from app.services import inventory, serial
from app.services.common import DomainError, next_number, record_audit, shift_of, sign

STATUS_FLOW = {
    "PLANNED": {"FIRM_PLANNED", "RELEASED", "CANCELLED"},
    "FIRM_PLANNED": {"RELEASED", "PLANNED", "CANCELLED"},
    "RELEASED": {"IN_PROGRESS", "ON_HOLD", "CANCELLED"},
    "IN_PROGRESS": {"COMPLETED", "ON_HOLD"},
    "ON_HOLD": {"RELEASED", "IN_PROGRESS", "CANCELLED"},
    "COMPLETED": {"CLOSED"},
    "CLOSED": set(),
    "CANCELLED": set(),
}


def can_transition(current: str, target: str) -> bool:
    return target in STATUS_FLOW.get(current, set())


def create(db: Session, *, item_code: str, qty: int, line_id: str | None, user: User,
           priority: str = "NORMAL", planned_start: datetime | None = None,
           notes: str = "") -> WorkOrder:
    if qty <= 0:
        raise DomainError("Quantity must be greater than zero")
    item = db.scalars(select(Item).where(Item.code == item_code)).first()
    if not item:
        raise DomainError(f"Item {item_code} not found")
    routing = db.scalars(select(Routing).where(Routing.item_id == item.id,
                                               Routing.status == "ACTIVE")).first()
    if not routing:
        raise DomainError(f"No active routing for {item_code}")
    line_id = line_id or (routing.allowed_lines[0] if routing.allowed_lines else None)
    line = db.get(Line, line_id) if line_id else None
    if not line:
        raise DomainError("Line not found")
    bom = db.scalars(select(Bom).where(Bom.item_id == item.id)).first()
    start = planned_start or datetime.now(UTC) + timedelta(hours=1)
    end = start + timedelta(hours=qty / max(1, routing.standard_cph))
    wo = WorkOrder(number=next_number(db, "WO", start), item_id=item.id, plant_id=line.plant_id,
                   line_id=line.id, routing_id=routing.id, bom_id=bom.id if bom else None,
                   wo_type="PACK" if item.item_type == "FG" else
                   ("SMT" if "PCBA" in item.code else "ASSEMBLY"),
                   qty=qty, status="PLANNED", priority=priority,
                   planned_start=start, planned_end=end, created_by=user.id,
                   supervisor_id=user.id, cph=routing.standard_cph, notes=notes)
    db.add(wo)
    db.flush()
    ops = db.scalars(select(RoutingOp).where(RoutingOp.routing_id == routing.id)
                     .order_by(RoutingOp.seq)).all()
    for op in ops:
        db.add(WorkOrderOp(wo_id=wo.id, seq=op.seq, op_code=op.op_code, name=op.name,
                           work_center_id=op.work_center_id,
                           station_id=f"ST-{line.code}-{op.seq:03d}",
                           planned_qty=qty, setup_min=op.setup_min, cycle_sec=op.cycle_sec,
                           serial_capture=op.serial_capture, inspection_code=op.inspection_code,
                           spc_char=op.spc_char, milestone=op.milestone))
    record_audit(db, user=user, command="wo.create", entity="work_orders", entity_id=wo.id,
                 summary=f"Created work order {wo.number} — {item.code} × {qty:,}",
                 after={"number": wo.number, "qty": qty, "status": wo.status})
    return wo


def release(db: Session, wo: WorkOrder, user: User, force: bool = False) -> WorkOrder:
    if not can_transition(wo.status, "RELEASED"):
        raise DomainError(f"Cannot release from status {wo.status}")
    check = inventory.check_work_order(db, wo)
    if not check["ok"] and not force:
        raise DomainError(
            f"Material shortage on {check['short_count']} component(s)",
            code="MATERIAL_SHORT", detail=check)
    before = {"status": wo.status}
    wo.status = "RELEASED"
    wo.released_at = datetime.now(UTC)
    wo.released_by = user.id
    wo.material_status = "OK" if check["ok"] else "SHORT_OVERRIDE"
    item = db.get(Item, wo.item_id)
    if wo.wo_type == "ASSEMBLY" and item and item.tac:
        try:
            serial.allocate(db, wo, wo.qty, user.id)
        except DomainError:
            pass
    record_audit(db, user=user, command="wo.release", entity="work_orders", entity_id=wo.id,
                 summary=f"Released {wo.number} to {wo.line_id}",
                 before=before, after={"status": wo.status})
    return wo


def start(db: Session, wo: WorkOrder, user: User) -> WorkOrder:
    if wo.status != "RELEASED":
        raise DomainError("Only a released order can be started")
    wo.status = "IN_PROGRESS"
    wo.actual_start = datetime.now(UTC)
    ops = sorted(wo.ops, key=lambda o: o.seq)
    if ops:
        ops[0].status = "RUNNING"
        ops[0].started_at = wo.actual_start
    line = db.get(Line, wo.line_id)
    if line:
        line.status = "RUNNING"
        line.current_wo_id = wo.id
    record_audit(db, user=user, command="wo.start", entity="work_orders", entity_id=wo.id,
                 summary=f"Started production on {wo.number}", after={"status": wo.status})
    return wo


def confirm(db: Session, op: WorkOrderOp, user: User, *, good: int, scrap: int = 0,
            rework: int = 0, duration_min: float | None = None, note: str = "",
            scrap_reason: str | None = None, defect_code: str | None = None,
            source: str = "TERMINAL", backflush: bool = True) -> Confirmation:
    wo = db.get(WorkOrder, op.wo_id)
    if wo.status not in ("IN_PROGRESS", "RELEASED"):
        raise DomainError("Work order is not running")
    if good + scrap + rework <= 0:
        raise DomainError("Nothing to confirm")
    now = datetime.now(UTC)
    if wo.status == "RELEASED":
        wo.status = "IN_PROGRESS"
        wo.actual_start = now
    if not op.started_at:
        op.started_at = now
    op.good_qty += good
    op.scrap_qty += scrap
    op.rework_qty += rework
    op.status = "CONFIRMED" if op.good_qty >= op.planned_qty else "RUNNING"
    if op.status == "CONFIRMED":
        op.finished_at = now
    op.actual_min += duration_min if duration_min is not None else op.cycle_sec * good / 60

    cfm = Confirmation(wo_id=wo.id, wo_op_id=op.id, line_id=wo.line_id, station_id=op.station_id,
                       at=now, shift=shift_of(now), good_qty=good, scrap_qty=scrap,
                       rework_qty=rework,
                       duration_min=duration_min if duration_min is not None else op.cycle_sec * good / 60,
                       operator_id=user.id, source=source, scrap_reason=scrap_reason,
                       defect_code=defect_code)
    db.add(cfm)

    if op.milestone:
        wo.good_qty += good
        wo.scrap_qty += scrap
        wo.rework_qty += rework
        if wo.good_qty >= wo.qty:
            wo.status = "COMPLETED"
            wo.actual_end = now
            line = db.get(Line, wo.line_id)
            if line and line.current_wo_id == wo.id:
                line.status = "IDLE"
                line.current_wo_id = None

    if backflush and wo.bom_id and good > 0:
        for bl in db.scalars(select(BomLine).where(BomLine.bom_id == wo.bom_id,
                                                    BomLine.issue_method == "BACKFLUSH")).all():
            need = good * bl.qty_per * (1 + bl.scrap_pct / 100)
            lot = db.scalars(select(Lot).where(Lot.item_id == bl.item_id,
                                                Lot.status == "AVAILABLE",
                                                Lot.qty > 0).order_by(Lot.received_at)).first()
            if lot:
                lot.qty = max(0.0, lot.qty - need)

    record_audit(db, user=user, command="op.confirm", entity="work_order_ops", entity_id=op.id,
                 summary=f"Confirmed {good:,} good at {op.op_code} on {wo.number}",
                 after={"good_qty": op.good_qty, "status": op.status})
    db.flush()
    return cfm


def hold(db: Session, wo: WorkOrder, user: User, reason: str, ncr_id: str | None = None) -> Hold:
    if not reason:
        raise DomainError("A reason is required")
    h = Hold(ref_type="WO", ref_id=wo.id, item_id=wo.item_id, qty=wo.qty - wo.good_qty,
             reason=reason, raised_by=user.id, ncr_id=ncr_id)
    db.add(h)
    db.flush()
    wo.status = "ON_HOLD"
    wo.hold_id = h.id
    record_audit(db, user=user, command="wo.hold", entity="work_orders", entity_id=wo.id,
                 summary=f"Placed {wo.number} on hold — {reason}", after={"status": "ON_HOLD"})
    return h


def resume(db: Session, wo: WorkOrder, user: User, comment: str = "") -> WorkOrder:
    if wo.status != "ON_HOLD":
        raise DomainError("Order is not on hold")
    sig = sign(db, user=user, action="hold.release", ref_type="work_orders", ref_id=wo.id,
               comment=comment)
    if wo.hold_id:
        h = db.get(Hold, wo.hold_id)
        if h:
            h.status = "RELEASED"
            h.released_at = datetime.now(UTC)
            h.released_by = user.id
    wo.status = "IN_PROGRESS" if wo.good_qty > 0 else "RELEASED"
    wo.hold_id = None
    record_audit(db, user=user, command="wo.resume", entity="work_orders", entity_id=wo.id,
                 summary=f"Released hold on {wo.number}", signature_id=sig.id,
                 after={"status": wo.status})
    return wo


def close(db: Session, wo: WorkOrder, user: User, comment: str = "") -> WorkOrder:
    if wo.status not in ("COMPLETED", "IN_PROGRESS"):
        raise DomainError("Only a completed or running order can be closed")
    sig = sign(db, user=user, action="wo.close", ref_type="work_orders", ref_id=wo.id,
               comment=comment)
    before = {"status": wo.status}
    wo.status = "CLOSED"
    wo.closed_at = datetime.now(UTC)
    wo.actual_end = wo.actual_end or wo.closed_at
    record_audit(db, user=user, command="wo.close", entity="work_orders", entity_id=wo.id,
                 summary=(f"Technically closed {wo.number} — {wo.good_qty:,} good, "
                          f"{wo.scrap_qty:,} scrap"),
                 before=before, after={"status": wo.status}, signature_id=sig.id)
    return wo

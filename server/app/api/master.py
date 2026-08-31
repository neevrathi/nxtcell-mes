"""Master data endpoints."""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import Principal, require
from app.core.db import get_db
from app.models import Bom, BomLine, Item, Line, Plant, Routing, RoutingOp, Station, Supplier, WorkCenter
from app.schemas import ItemCreate, ItemOut
from app.services.common import record_audit, sign

router = APIRouter(prefix="/master", tags=["master data"])


@router.get("/plants")
def plants(db: Session = Depends(get_db), _: Principal = Depends(require("core.dashboard.view"))):
    return [{"id": p.id, "code": p.code, "name": p.name, "gstin": p.gstin,
             "type": p.plant_type, "capacity_per_day": p.capacity_per_day} for p in db.scalars(select(Plant)).all()]


@router.get("/items", response_model=list[ItemOut])
def items(item_type: str | None = None, q: str | None = None, limit: int = Query(100, le=1000),
          offset: int = 0, db: Session = Depends(get_db),
          _: Principal = Depends(require("master.item.view"))):
    stmt = select(Item)
    if item_type:
        stmt = stmt.where(Item.item_type == item_type)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(Item.code.ilike(like) | Item.name.ilike(like))
    return db.scalars(stmt.order_by(Item.code).offset(offset).limit(limit)).all()


@router.post("/items", response_model=ItemOut, status_code=201)
def create_item(body: ItemCreate, db: Session = Depends(get_db),
                principal: Principal = Depends(require("master.item.edit"))):
    if db.scalars(select(Item).where(Item.code == body.code)).first():
        raise HTTPException(409, f"Item {body.code} already exists")
    item = Item(id=f"ITM-{body.code}", **body.model_dump())
    db.add(item)
    record_audit(db, user=principal.user, command="item.create", entity="items",
                 entity_id=item.id, summary=f"Created item {item.code}",
                 after={"code": item.code, "name": item.name})
    db.commit()
    return item


@router.get("/items/{item_id}/bom")
def item_bom(item_id: str, db: Session = Depends(get_db),
             _: Principal = Depends(require("master.bom.view"))):
    bom = db.scalars(select(Bom).where(Bom.item_id == item_id)).first()
    if not bom:
        raise HTTPException(404, "No bill of material for this item")
    lines = db.scalars(select(BomLine).where(BomLine.bom_id == bom.id)).all()
    total = 0.0
    out_lines = []
    for line in lines:
        child = db.get(Item, line.item_id)
        ext = float(child.std_cost) * line.qty_per * (1 + line.scrap_pct / 100) if child else 0
        total += ext
        out_lines.append({"item_id": line.item_id, "code": child.code if child else line.item_id,
                          "name": child.name if child else "", "qty_per": line.qty_per,
                          "scrap_pct": line.scrap_pct, "issue_method": line.issue_method,
                          "op_seq": line.op_seq, "critical": line.critical,
                          "unit_cost": float(child.std_cost) if child else 0,
                          "extended_cost": round(ext, 4)})
    return {"id": bom.id, "code": bom.code, "rev": bom.rev, "status": bom.status,
            "kind": bom.kind, "rolled_cost": round(total, 4), "lines": out_lines}


@router.post("/boms/{bom_id}/approve")
def approve_bom(bom_id: str, comment: str = "", db: Session = Depends(get_db),
                principal: Principal = Depends(require("master.bom.approve"))):
    bom = db.get(Bom, bom_id)
    if not bom:
        raise HTTPException(404, "BOM not found")
    sig = sign(db, user=principal.user, action="bom.approve", ref_type="boms", ref_id=bom.id,
               comment=comment)
    before = {"status": bom.status}
    bom.status = "ACTIVE"
    bom.approved_by = principal.user.id
    from app.api.deps import utcnow
    bom.approved_at = utcnow()
    record_audit(db, user=principal.user, command="bom.approve", entity="boms", entity_id=bom.id,
                 summary=f"Approved BOM {bom.code}", before=before,
                 after={"status": bom.status}, signature_id=sig.id)
    db.commit()
    return {"ok": True, "signature_id": sig.id, "status": bom.status}


@router.get("/routings/{item_id}")
def item_routing(item_id: str, db: Session = Depends(get_db),
                 _: Principal = Depends(require("master.routing.view"))):
    rt = db.scalars(select(Routing).where(Routing.item_id == item_id)).first()
    if not rt:
        raise HTTPException(404, "No routing for this item")
    ops = db.scalars(select(RoutingOp).where(RoutingOp.routing_id == rt.id)
                     .order_by(RoutingOp.seq)).all()
    return {"id": rt.id, "code": rt.code, "standard_cph": rt.standard_cph,
            "allowed_lines": rt.allowed_lines,
            "ops": [{"seq": o.seq, "op_code": o.op_code, "name": o.name,
                     "work_center_id": o.work_center_id, "setup_min": o.setup_min,
                     "cycle_sec": o.cycle_sec, "serial_capture": o.serial_capture,
                     "inspection_code": o.inspection_code, "spc_char": o.spc_char,
                     "milestone": o.milestone} for o in ops]}


@router.get("/lines")
def lines(db: Session = Depends(get_db), _: Principal = Depends(require("master.resource.view"))):
    return [{"id": line.id, "code": line.code, "name": line.name, "plant_id": line.plant_id,
             "work_center_id": line.work_center_id, "shifts": line.shifts,
             "crew_size": line.crew_size, "status": line.status,
             "andon_state": line.andon_state, "current_wo_id": line.current_wo_id}
            for line in db.scalars(select(Line)).all()]


@router.get("/stations")
def stations(line_id: str | None = None, db: Session = Depends(get_db),
             _: Principal = Depends(require("master.resource.view"))):
    stmt = select(Station)
    if line_id:
        stmt = stmt.where(Station.line_id == line_id)
    return db.scalars(stmt.order_by(Station.line_id, Station.seq)).all()


@router.get("/work-centers")
def work_centers(db: Session = Depends(get_db),
                 _: Principal = Depends(require("master.resource.view"))):
    return db.scalars(select(WorkCenter)).all()


@router.get("/suppliers")
def suppliers(db: Session = Depends(get_db), _: Principal = Depends(require("master.item.view"))):
    return db.scalars(select(Supplier)).all()

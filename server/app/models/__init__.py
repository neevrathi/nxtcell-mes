"""SQLAlchemy models.

The table set mirrors the collections used by the browser engine so the two
implementations stay interchangeable: the same identifiers, the same state
machines and the same audit semantics.
"""
from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (JSON, Boolean, DateTime, Float, ForeignKey, Index, Integer,
                        Numeric, String, Text, UniqueConstraint)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import Base


def _uid() -> str:
    return uuid.uuid4().hex[:24]


def utcnow() -> datetime:
    return datetime.now(UTC)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# --------------------------------------------------------------- organisation
class Plant(Base, TimestampMixin):
    __tablename__ = "plants"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(12), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    legal_entity: Mapped[str] = mapped_column(String(160), default="Nxtcell Mobility Private Limited")
    address: Mapped[str] = mapped_column(Text, default="")
    gstin: Mapped[str] = mapped_column(String(20), default="")
    timezone: Mapped[str] = mapped_column(String(48), default="Asia/Kolkata")
    plant_type: Mapped[str] = mapped_column(String(32), default="MANUFACTURING")
    capacity_per_day: Mapped[int] = mapped_column(Integer, default=0)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class User(Base, TimestampMixin):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    emp_code: Mapped[str] = mapped_column(String(24), unique=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(160), default="")
    title: Mapped[str] = mapped_column(String(120), default="")
    password_hash: Mapped[str] = mapped_column(String(200))
    roles: Mapped[list] = mapped_column(JSON, default=list)
    default_plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    shift_code: Mapped[str] = mapped_column(String(2), default="A")
    is_operator: Mapped[bool] = mapped_column(Boolean, default=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Shift(Base):
    __tablename__ = "shifts"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(2))
    name: Mapped[str] = mapped_column(String(64))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    start_minute: Mapped[int] = mapped_column(Integer)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=480)
    break_minutes: Mapped[int] = mapped_column(Integer, default=40)


class Setting(Base, TimestampMixin):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[dict] = mapped_column(JSON)
    group: Mapped[str] = mapped_column(String(48), default="General")
    label: Mapped[str] = mapped_column(String(160), default="")
    value_type: Mapped[str] = mapped_column(String(16), default="text")
    help: Mapped[str] = mapped_column(Text, default="")


class NumberSeries(Base):
    __tablename__ = "number_series"
    code: Mapped[str] = mapped_column(String(12), primary_key=True)
    prefix: Mapped[str] = mapped_column(String(12))
    pattern: Mapped[str] = mapped_column(String(48), default="{prefix}{yy}{seq:5}")
    next_value: Mapped[int] = mapped_column(Integer, default=1)
    description: Mapped[str] = mapped_column(String(120), default="")


# --------------------------------------------------------------- master data
class Item(Base, TimestampMixin):
    __tablename__ = "items"
    id: Mapped[str] = mapped_column(String(48), primary_key=True)
    code: Mapped[str] = mapped_column(String(48), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    item_type: Mapped[str] = mapped_column(String(8), index=True)          # FG SFG RM PKG CONS
    item_group: Mapped[str] = mapped_column(String(24), default="")
    uom: Mapped[str] = mapped_column(String(8), default="EA")
    abc: Mapped[str] = mapped_column(String(1), default="C")
    brand: Mapped[str | None] = mapped_column(String(32), nullable=True)
    model: Mapped[str | None] = mapped_column(String(32), nullable=True)
    family: Mapped[str | None] = mapped_column(String(32), nullable=True)
    std_cost: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    mrp: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    lead_time_days: Mapped[int] = mapped_column(Integer, default=21)
    safety_stock: Mapped[int] = mapped_column(Integer, default=0)
    moq: Mapped[int] = mapped_column(Integer, default=0)
    serialised: Mapped[bool] = mapped_column(Boolean, default=False)
    lot_controlled: Mapped[bool] = mapped_column(Boolean, default=True)
    inspection_required: Mapped[bool] = mapped_column(Boolean, default=False)
    hazardous: Mapped[bool] = mapped_column(Boolean, default=False)
    shelf_life_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tac: Mapped[str | None] = mapped_column(String(8), nullable=True)
    hsn: Mapped[str] = mapped_column(String(12), default="85177090")
    pack_qty: Mapped[int | None] = mapped_column(Integer, nullable=True)
    primary_supplier_id: Mapped[str | None] = mapped_column(ForeignKey("suppliers.id"), nullable=True)
    attributes: Mapped[dict] = mapped_column(JSON, default=dict)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Supplier(Base, TimestampMixin):
    __tablename__ = "suppliers"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    location: Mapped[str] = mapped_column(String(120), default="")
    scope: Mapped[str] = mapped_column(String(120), default="")
    grade: Mapped[str] = mapped_column(String(1), default="B")
    lead_time_days: Mapped[int] = mapped_column(Integer, default=30)
    otd_pct: Mapped[float] = mapped_column(Float, default=95)
    quality_ppm: Mapped[int] = mapped_column(Integer, default=0)
    audit_score: Mapped[float] = mapped_column(Float, default=85)
    incoterm: Mapped[str] = mapped_column(String(40), default="")
    payment_terms: Mapped[str] = mapped_column(String(40), default="")
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Customer(Base, TimestampMixin):
    __tablename__ = "customers"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    location: Mapped[str] = mapped_column(String(120), default="")
    channel: Mapped[str] = mapped_column(String(16), default="DOMESTIC")
    tier: Mapped[str] = mapped_column(String(1), default="B")
    payment_terms_days: Mapped[int] = mapped_column(Integer, default=30)
    credit_limit: Mapped[float] = mapped_column(Numeric(16, 2), default=0)
    requires_serial_file: Mapped[bool] = mapped_column(Boolean, default=False)
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class WorkCenter(Base):
    __tablename__ = "work_centers"
    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    wc_type: Mapped[str] = mapped_column(String(24), default="ASSEMBLY")
    cost_rate_per_hour: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    default_crew: Mapped[int] = mapped_column(Integer, default=1)


class Line(Base):
    __tablename__ = "lines"
    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    work_center_id: Mapped[str] = mapped_column(ForeignKey("work_centers.id"))
    shifts: Mapped[list] = mapped_column(JSON, default=list)
    crew_size: Mapped[int] = mapped_column(Integer, default=10)
    capacity_per_day: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="IDLE")
    andon_state: Mapped[str] = mapped_column(String(8), default="GREY")
    current_wo_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class Station(Base):
    __tablename__ = "stations"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    work_center_id: Mapped[str] = mapped_column(ForeignKey("work_centers.id"))
    op_code: Mapped[str] = mapped_column(String(16))
    seq: Mapped[int] = mapped_column(Integer)
    station_type: Mapped[str] = mapped_column(String(16), default="MANUAL")
    serial_capture: Mapped[bool] = mapped_column(Boolean, default=False)
    inspection_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    spc_char: Mapped[str | None] = mapped_column(String(24), nullable=True)
    terminal_ip: Mapped[str] = mapped_column(String(24), default="")
    status: Mapped[str] = mapped_column(String(16), default="IDLE")


class Bom(Base, TimestampMixin):
    __tablename__ = "boms"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"), index=True)
    kind: Mapped[str] = mapped_column(String(16), default="ASSEMBLY")
    rev: Mapped[str] = mapped_column(String(8), default="01")
    status: Mapped[str] = mapped_column(String(16), default="DRAFT")
    base_qty: Mapped[float] = mapped_column(Float, default=1)
    approved_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    lines: Mapped[list[BomLine]] = relationship(back_populates="bom", cascade="all, delete-orphan")


class BomLine(Base):
    __tablename__ = "bom_lines"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    bom_id: Mapped[str] = mapped_column(ForeignKey("boms.id"), index=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"))
    qty_per: Mapped[float] = mapped_column(Float, default=1)
    scrap_pct: Mapped[float] = mapped_column(Float, default=0)
    issue_method: Mapped[str] = mapped_column(String(12), default="PICK")
    op_seq: Mapped[int] = mapped_column(Integer, default=10)
    critical: Mapped[bool] = mapped_column(Boolean, default=False)
    bom: Mapped[Bom] = relationship(back_populates="lines")


class Routing(Base, TimestampMixin):
    __tablename__ = "routings"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"), index=True)
    rev: Mapped[str] = mapped_column(String(8), default="01")
    status: Mapped[str] = mapped_column(String(16), default="ACTIVE")
    standard_cph: Mapped[int] = mapped_column(Integer, default=600)
    allowed_lines: Mapped[list] = mapped_column(JSON, default=list)
    ops: Mapped[list[RoutingOp]] = relationship(back_populates="routing", cascade="all, delete-orphan")


class RoutingOp(Base):
    __tablename__ = "routing_ops"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    routing_id: Mapped[str] = mapped_column(ForeignKey("routings.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    op_code: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(120))
    work_center_id: Mapped[str] = mapped_column(ForeignKey("work_centers.id"))
    setup_min: Mapped[float] = mapped_column(Float, default=0)
    cycle_sec: Mapped[float] = mapped_column(Float, default=1)
    labour_std_sec: Mapped[float] = mapped_column(Float, default=1)
    serial_capture: Mapped[bool] = mapped_column(Boolean, default=False)
    is_test: Mapped[bool] = mapped_column(Boolean, default=False)
    is_auto: Mapped[bool] = mapped_column(Boolean, default=False)
    inspection_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    spc_char: Mapped[str | None] = mapped_column(String(24), nullable=True)
    milestone: Mapped[bool] = mapped_column(Boolean, default=False)
    routing: Mapped[Routing] = relationship(back_populates="ops")


# ------------------------------------------------------------------ planning
class SalesOrder(Base, TimestampMixin):
    __tablename__ = "sales_orders"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    ordered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    promised_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(16), default="OPEN")
    priority: Mapped[str] = mapped_column(String(8), default="NORMAL")
    value: Mapped[float] = mapped_column(Numeric(16, 2), default=0)
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    lines: Mapped[list[SalesOrderLine]] = relationship(back_populates="order", cascade="all, delete-orphan")


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    so_id: Mapped[str] = mapped_column(ForeignKey("sales_orders.id"), index=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"))
    qty: Mapped[int] = mapped_column(Integer)
    shipped_qty: Mapped[int] = mapped_column(Integer, default=0)
    price: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    status: Mapped[str] = mapped_column(String(12), default="OPEN")
    order: Mapped[SalesOrder] = relationship(back_populates="lines")


class WorkOrder(Base, TimestampMixin):
    __tablename__ = "work_orders"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"), index=True)
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"), index=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    routing_id: Mapped[str | None] = mapped_column(ForeignKey("routings.id"), nullable=True)
    bom_id: Mapped[str | None] = mapped_column(ForeignKey("boms.id"), nullable=True)
    wo_type: Mapped[str] = mapped_column(String(12), default="ASSEMBLY")
    qty: Mapped[int] = mapped_column(Integer)
    good_qty: Mapped[int] = mapped_column(Integer, default=0)
    scrap_qty: Mapped[int] = mapped_column(Integer, default=0)
    rework_qty: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="PLANNED", index=True)
    priority: Mapped[str] = mapped_column(String(8), default="NORMAL")
    colour: Mapped[str | None] = mapped_column(String(32), nullable=True)
    planned_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    planned_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    actual_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    released_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    supervisor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    material_status: Mapped[str] = mapped_column(String(20), default="UNCHECKED")
    hold_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    cph: Mapped[int] = mapped_column(Integer, default=600)
    notes: Mapped[str] = mapped_column(Text, default="")
    ops: Mapped[list[WorkOrderOp]] = relationship(back_populates="work_order",
                                                  cascade="all, delete-orphan",
                                                  order_by="WorkOrderOp.seq")


class WorkOrderOp(Base):
    __tablename__ = "work_order_ops"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    op_code: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(120))
    work_center_id: Mapped[str] = mapped_column(ForeignKey("work_centers.id"))
    station_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    planned_qty: Mapped[int] = mapped_column(Integer, default=0)
    good_qty: Mapped[int] = mapped_column(Integer, default=0)
    scrap_qty: Mapped[int] = mapped_column(Integer, default=0)
    rework_qty: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(12), default="PENDING")
    setup_min: Mapped[float] = mapped_column(Float, default=0)
    cycle_sec: Mapped[float] = mapped_column(Float, default=1)
    actual_min: Mapped[float] = mapped_column(Float, default=0)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    serial_capture: Mapped[bool] = mapped_column(Boolean, default=False)
    inspection_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    spc_char: Mapped[str | None] = mapped_column(String(24), nullable=True)
    milestone: Mapped[bool] = mapped_column(Boolean, default=False)
    work_order: Mapped[WorkOrder] = relationship(back_populates="ops")


class Confirmation(Base):
    __tablename__ = "confirmations"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"), index=True)
    wo_op_id: Mapped[str] = mapped_column(ForeignKey("work_order_ops.id"), index=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"))
    station_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    shift: Mapped[str] = mapped_column(String(2), default="A")
    good_qty: Mapped[int] = mapped_column(Integer, default=0)
    scrap_qty: Mapped[int] = mapped_column(Integer, default=0)
    rework_qty: Mapped[int] = mapped_column(Integer, default=0)
    duration_min: Mapped[float] = mapped_column(Float, default=0)
    operator_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    source: Mapped[str] = mapped_column(String(12), default="TERMINAL")
    scrap_reason: Mapped[str | None] = mapped_column(String(16), nullable=True)
    defect_code: Mapped[str | None] = mapped_column(String(16), nullable=True)
    reversed_flag: Mapped[bool] = mapped_column("reversed", Boolean, default=False)
    reversal_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


# ----------------------------------------------------------- serialisation
class ImeiPool(Base):
    __tablename__ = "imei_pools"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    tac: Mapped[str] = mapped_column(String(8), unique=True, index=True)
    model: Mapped[str] = mapped_column(String(32))
    brand: Mapped[str] = mapped_column(String(32))
    capacity: Mapped[int] = mapped_column(Integer, default=1_000_000)
    allocated: Mapped[int] = mapped_column(Integer, default=0)
    consumed: Mapped[int] = mapped_column(Integer, default=0)
    voided: Mapped[int] = mapped_column(Integer, default=0)
    dual_sim: Mapped[bool] = mapped_column(Boolean, default=True)
    gsma_ref: Mapped[str] = mapped_column(String(40), default="")
    status: Mapped[str] = mapped_column(String(12), default="ACTIVE")


class ImeiAllocation(Base):
    __tablename__ = "imei_allocations"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    pool_id: Mapped[str] = mapped_column(ForeignKey("imei_pools.id"), index=True)
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"), index=True)
    tac: Mapped[str] = mapped_column(String(8))
    qty: Mapped[int] = mapped_column(Integer)
    serial_start: Mapped[int] = mapped_column(Integer)
    serial_end: Mapped[int] = mapped_column(Integer)
    consumed: Mapped[int] = mapped_column(Integer, default=0)
    voided: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(12), default="ALLOCATED")
    allocated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    allocated_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class Unit(Base):
    __tablename__ = "units"
    __table_args__ = (Index("ix_units_imei", "imei"), Index("ix_units_serial", "serial_no"))
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    serial_no: Mapped[str] = mapped_column(String(32), unique=True)
    imei: Mapped[str | None] = mapped_column(String(15), nullable=True)
    imei2: Mapped[str | None] = mapped_column(String(15), nullable=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"))
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"), index=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    status: Mapped[str] = mapped_column(String(12), default="WIP", index=True)
    current_op_seq: Mapped[int] = mapped_column(Integer, default=0)
    colour: Mapped[str | None] = mapped_column(String(32), nullable=True)
    firmware: Mapped[str | None] = mapped_column(String(48), nullable=True)
    test_result: Mapped[str | None] = mapped_column(String(8), nullable=True)
    rework_count: Mapped[int] = mapped_column(Integer, default=0)
    carton_id: Mapped[str | None] = mapped_column(ForeignKey("cartons.id"), nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    component_lots: Mapped[list] = mapped_column(JSON, default=list)


class UnitEvent(Base):
    __tablename__ = "unit_events"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    unit_id: Mapped[str] = mapped_column(ForeignKey("units.id"), index=True)
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"))
    seq: Mapped[int] = mapped_column(Integer)
    op_code: Mapped[str] = mapped_column(String(16))
    station_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    result: Mapped[str] = mapped_column(String(8), default="PASS")
    operator_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    cycle_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    measurements: Mapped[list] = mapped_column(JSON, default=list)
    note: Mapped[str] = mapped_column(Text, default="")


class UnitDefect(Base):
    __tablename__ = "unit_defects"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    unit_id: Mapped[str | None] = mapped_column(ForeignKey("units.id"), nullable=True, index=True)
    wo_id: Mapped[str] = mapped_column(ForeignKey("work_orders.id"), index=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    op_code: Mapped[str] = mapped_column(String(16))
    defect_code: Mapped[str] = mapped_column(String(16), index=True)
    severity: Mapped[str] = mapped_column(String(10), default="MAJOR")
    qty: Mapped[int] = mapped_column(Integer, default=1)
    disposition: Mapped[str] = mapped_column(String(12), default="REWORK")
    detected_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class Carton(Base):
    __tablename__ = "cartons"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(24), unique=True)
    sscc: Mapped[str] = mapped_column(String(20), default="")
    wo_id: Mapped[str | None] = mapped_column(ForeignKey("work_orders.id"), nullable=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"))
    qty: Mapped[int] = mapped_column(Integer, default=0)
    planned_qty: Mapped[int] = mapped_column(Integer, default=20)
    status: Mapped[str] = mapped_column(String(12), default="OPEN")
    pallet_id: Mapped[str | None] = mapped_column(ForeignKey("pallets.id"), nullable=True)
    packed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    packed_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    weight_kg: Mapped[float] = mapped_column(Float, default=0)


class Pallet(Base):
    __tablename__ = "pallets"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(24), unique=True)
    sscc: Mapped[str] = mapped_column(String(20), default="")
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    carton_count: Mapped[int] = mapped_column(Integer, default=0)
    unit_count: Mapped[int] = mapped_column(Integer, default=0)
    weight_kg: Mapped[float] = mapped_column(Float, default=0)
    status: Mapped[str] = mapped_column(String(12), default="OPEN")
    shipment_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    built_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Aggregation(Base):
    __tablename__ = "aggregations"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    parent_type: Mapped[str] = mapped_column(String(10))
    parent_id: Mapped[str] = mapped_column(String(24), index=True)
    child_type: Mapped[str] = mapped_column(String(10))
    child_id: Mapped[str] = mapped_column(String(24), index=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    voided: Mapped[bool] = mapped_column(Boolean, default=False)


# ----------------------------------------------------------------- materials
class Warehouse(Base):
    __tablename__ = "warehouses"
    id: Mapped[str] = mapped_column(String(24), primary_key=True)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    wh_type: Mapped[str] = mapped_column(String(16), default="RAW")


class Lot(Base, TimestampMixin):
    __tablename__ = "lots"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"), index=True)
    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"), index=True)
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    qty: Mapped[float] = mapped_column(Float, default=0)
    original_qty: Mapped[float] = mapped_column(Float, default=0)
    status: Mapped[str] = mapped_column(String(12), default="AVAILABLE", index=True)
    supplier_id: Mapped[str | None] = mapped_column(ForeignKey("suppliers.id"), nullable=True)
    supplier_lot: Mapped[str | None] = mapped_column(String(32), nullable=True)
    grn_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expiry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    unit_cost: Mapped[float] = mapped_column(Numeric(14, 4), default=0)
    hold_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class StockMove(Base):
    __tablename__ = "stock_moves"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    move_type: Mapped[str] = mapped_column(String(24))
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"), index=True)
    lot_id: Mapped[str | None] = mapped_column(ForeignKey("lots.id"), nullable=True)
    qty: Mapped[float] = mapped_column(Float, default=0)
    from_wh: Mapped[str | None] = mapped_column(String(24), nullable=True)
    to_wh: Mapped[str | None] = mapped_column(String(24), nullable=True)
    ref_type: Mapped[str | None] = mapped_column(String(24), nullable=True)
    ref_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    user_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    note: Mapped[str] = mapped_column(Text, default="")


class Hold(Base):
    __tablename__ = "holds"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    ref_type: Mapped[str] = mapped_column(String(12))
    ref_id: Mapped[str] = mapped_column(String(24), index=True)
    item_id: Mapped[str | None] = mapped_column(ForeignKey("items.id"), nullable=True)
    qty: Mapped[float] = mapped_column(Float, default=0)
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(12), default="ACTIVE")
    raised_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    raised_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    released_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    ncr_id: Mapped[str | None] = mapped_column(String(24), nullable=True)


# ------------------------------------------------------------------- quality
class DefectCode(Base):
    __tablename__ = "defect_codes"
    code: Mapped[str] = mapped_column(String(16), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(24))
    severity: Mapped[str] = mapped_column(String(10))
    op_code: Mapped[str] = mapped_column(String(16))
    reworkable: Mapped[bool] = mapped_column(Boolean, default=True)
    target_ppm: Mapped[int] = mapped_column(Integer, default=1000)


class DowntimeReason(Base):
    __tablename__ = "downtime_reasons"
    code: Mapped[str] = mapped_column(String(16), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    reason_type: Mapped[str] = mapped_column(String(12))
    category: Mapped[str] = mapped_column(String(24))
    counts_against_oee: Mapped[bool] = mapped_column(Boolean, default=True)


class InspectionChar(Base):
    __tablename__ = "inspection_chars"
    code: Mapped[str] = mapped_column(String(24), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(12), default="VARIABLE")
    uom: Mapped[str] = mapped_column(String(12), default="")
    target: Mapped[float | None] = mapped_column(Float, nullable=True)
    lsl: Mapped[float | None] = mapped_column(Float, nullable=True)
    usl: Mapped[float | None] = mapped_column(Float, nullable=True)
    op_code: Mapped[str] = mapped_column(String(16), default="")
    subgroup_size: Mapped[int] = mapped_column(Integer, default=5)
    spc_enabled: Mapped[bool] = mapped_column(Boolean, default=True)


class InspectionPlan(Base):
    __tablename__ = "inspection_plans"
    code: Mapped[str] = mapped_column(String(16), primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    stage: Mapped[str] = mapped_column(String(16))
    mode: Mapped[str] = mapped_column(String(8), default="AQL")
    char_codes: Mapped[list] = mapped_column(JSON, default=list)
    aql_major: Mapped[float] = mapped_column(Float, default=0.65)
    aql_minor: Mapped[float] = mapped_column(Float, default=2.5)
    inspection_level: Mapped[str] = mapped_column(String(4), default="II")


class Inspection(Base):
    __tablename__ = "inspections"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True)
    plan_code: Mapped[str] = mapped_column(ForeignKey("inspection_plans.code"))
    wo_id: Mapped[str | None] = mapped_column(ForeignKey("work_orders.id"), nullable=True, index=True)
    item_id: Mapped[str] = mapped_column(ForeignKey("items.id"))
    line_id: Mapped[str | None] = mapped_column(ForeignKey("lines.id"), nullable=True)
    lot_size: Mapped[int] = mapped_column(Integer)
    sample_size: Mapped[int] = mapped_column(Integer)
    code_letter: Mapped[str] = mapped_column(String(2))
    ac_major: Mapped[int] = mapped_column(Integer)
    ac_minor: Mapped[int] = mapped_column(Integer)
    critical_defects: Mapped[int] = mapped_column(Integer, default=0)
    major_defects: Mapped[int] = mapped_column(Integer, default=0)
    minor_defects: Mapped[int] = mapped_column(Integer, default=0)
    verdict: Mapped[str] = mapped_column(String(12))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    inspector_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    remarks: Mapped[str] = mapped_column(Text, default="")


class SpcSubgroup(Base):
    __tablename__ = "spc_subgroups"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    char_code: Mapped[str] = mapped_column(ForeignKey("inspection_chars.code"), index=True)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    values: Mapped[list] = mapped_column(JSON, default=list)
    mean: Mapped[float] = mapped_column(Float, default=0)
    range_val: Mapped[float] = mapped_column("range", Float, default=0)
    stdev: Mapped[float] = mapped_column(Float, default=0)
    shift: Mapped[str] = mapped_column(String(2), default="A")
    operator_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)


class Ncr(Base, TimestampMixin):
    __tablename__ = "ncrs"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True, index=True)
    raised_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    raised_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    source: Mapped[str] = mapped_column(String(16), default="IN_PROCESS")
    item_id: Mapped[str | None] = mapped_column(ForeignKey("items.id"), nullable=True)
    wo_id: Mapped[str | None] = mapped_column(ForeignKey("work_orders.id"), nullable=True)
    line_id: Mapped[str | None] = mapped_column(ForeignKey("lines.id"), nullable=True)
    defect_code: Mapped[str] = mapped_column(ForeignKey("defect_codes.code"))
    severity: Mapped[str] = mapped_column(String(10), default="MAJOR")
    qty_affected: Mapped[int] = mapped_column(Integer)
    description: Mapped[str] = mapped_column(Text, default="")
    containment: Mapped[str] = mapped_column(Text, default="")
    root_cause: Mapped[str | None] = mapped_column(Text, nullable=True)
    disposition: Mapped[str | None] = mapped_column(String(24), nullable=True)
    disposition_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    disposition_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cost_impact: Mapped[float] = mapped_column(Numeric(14, 2), default=0)
    capa_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="OPEN", index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Capa(Base, TimestampMixin):
    __tablename__ = "capas"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True)
    title: Mapped[str] = mapped_column(String(200))
    ncr_id: Mapped[str | None] = mapped_column(ForeignKey("ncrs.id"), nullable=True)
    capa_type: Mapped[str] = mapped_column(String(12), default="CORRECTIVE")
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    opened_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="ANALYSIS")
    d1_team: Mapped[list] = mapped_column(JSON, default=list)
    d2_problem: Mapped[str] = mapped_column(Text, default="")
    d3_containment: Mapped[str] = mapped_column(Text, default="")
    d4_root_cause: Mapped[str] = mapped_column(Text, default="")
    d5_corrective: Mapped[str] = mapped_column(Text, default="")
    d6_implemented: Mapped[bool] = mapped_column(Boolean, default=False)
    d7_preventive: Mapped[str] = mapped_column(Text, default="")
    d8_closure: Mapped[str | None] = mapped_column(Text, nullable=True)
    effectiveness_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# --------------------------------------------------------------- maintenance
class Asset(Base, TimestampMixin):
    __tablename__ = "assets"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    code: Mapped[str] = mapped_column(String(16), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    model: Mapped[str] = mapped_column(String(120), default="")
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    line_id: Mapped[str | None] = mapped_column(ForeignKey("lines.id"), nullable=True)
    op_code: Mapped[str] = mapped_column(String(16), default="")
    criticality: Mapped[str] = mapped_column(String(1), default="C")
    condition: Mapped[str] = mapped_column(String(12), default="GOOD")
    status: Mapped[str] = mapped_column(String(12), default="RUNNING")
    capex: Mapped[float] = mapped_column(Numeric(16, 2), default=0)
    rate_per_hour: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    last_service_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    next_service_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MaintOrder(Base, TimestampMixin):
    __tablename__ = "maint_orders"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    number: Mapped[str] = mapped_column(String(24), unique=True)
    asset_id: Mapped[str] = mapped_column(ForeignKey("assets.id"), index=True)
    order_type: Mapped[str] = mapped_column(String(16), default="BREAKDOWN")
    priority: Mapped[str] = mapped_column(String(8), default="NORMAL")
    status: Mapped[str] = mapped_column(String(16), default="ASSIGNED")
    raised_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    raised_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    assigned_to: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    downtime_min: Mapped[float] = mapped_column(Float, default=0)
    problem: Mapped[str] = mapped_column(Text, default="")
    work_done: Mapped[str] = mapped_column(Text, default="")
    spares_cost: Mapped[float] = mapped_column(Numeric(12, 2), default=0)
    labour_cost: Mapped[float] = mapped_column(Numeric(12, 2), default=0)


# ---------------------------------------------------------------- monitoring
class DowntimeEvent(Base):
    __tablename__ = "downtime_events"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    station_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    asset_id: Mapped[str | None] = mapped_column(ForeignKey("assets.id"), nullable=True)
    reason_code: Mapped[str] = mapped_column(ForeignKey("downtime_reasons.code"))
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    minutes: Mapped[float] = mapped_column(Float, default=0)
    shift: Mapped[str] = mapped_column(String(2), default="A")
    wo_id: Mapped[str | None] = mapped_column(ForeignKey("work_orders.id"), nullable=True)
    reported_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    comment: Mapped[str] = mapped_column(Text, default="")


class OeeHour(Base):
    __tablename__ = "oee_hours"
    __table_args__ = (UniqueConstraint("line_id", "hour_key", name="uq_oee_line_hour"),)
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    plant_id: Mapped[str] = mapped_column(ForeignKey("plants.id"))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    hour_key: Mapped[str] = mapped_column(String(16))
    shift: Mapped[str] = mapped_column(String(2), default="A")
    wo_id: Mapped[str | None] = mapped_column(ForeignKey("work_orders.id"), nullable=True)
    planned_min: Mapped[float] = mapped_column(Float, default=60)
    down_min: Mapped[float] = mapped_column(Float, default=0)
    run_min: Mapped[float] = mapped_column(Float, default=60)
    produced_qty: Mapped[int] = mapped_column(Integer, default=0)
    good_qty: Mapped[int] = mapped_column(Integer, default=0)
    scrap_qty: Mapped[int] = mapped_column(Integer, default=0)
    ideal_cph: Mapped[float] = mapped_column(Float, default=600)


class AndonCall(Base):
    __tablename__ = "andon_calls"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    line_id: Mapped[str] = mapped_column(ForeignKey("lines.id"), index=True)
    station_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    call_type: Mapped[str] = mapped_column(String(16), default="OTHER")
    severity: Mapped[str] = mapped_column(String(8), default="MEDIUM")
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    raised_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    response_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    resolution_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="RAISED", index=True)
    message: Mapped[str] = mapped_column(Text, default="")


# ------------------------------------------------------------- audit & sign
class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    user_id: Mapped[str | None] = mapped_column(String(24), nullable=True, index=True)
    user_name: Mapped[str] = mapped_column(String(120), default="")
    plant_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    command: Mapped[str] = mapped_column(String(48), index=True)
    entity: Mapped[str] = mapped_column(String(48), default="")
    entity_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    summary: Mapped[str] = mapped_column(Text, default="")
    before: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    after: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    signature_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    source: Mapped[str] = mapped_column(String(12), default="api")
    ip: Mapped[str] = mapped_column(String(45), default="")
    record_hash: Mapped[str] = mapped_column(String(64), default="")


class ESignature(Base):
    __tablename__ = "e_signatures"
    id: Mapped[str] = mapped_column(String(24), primary_key=True, default=_uid)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    user_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(32), default="")
    action: Mapped[str] = mapped_column(String(48))
    ref_type: Mapped[str] = mapped_column(String(48))
    ref_id: Mapped[str | None] = mapped_column(String(24), nullable=True)
    meaning: Mapped[str] = mapped_column(String(160))
    comment: Mapped[str] = mapped_column(Text, default="")
    record_hash: Mapped[str] = mapped_column(String(64), default="")

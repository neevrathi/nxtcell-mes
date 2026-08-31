"""Pydantic request/response models."""
from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ------------------------------------------------------------------- auth
class LoginRequest(BaseModel):
    username: str
    password: str
    plant_id: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: "UserOut"


class UserOut(ORMModel):
    id: str
    emp_code: str
    username: str
    name: str
    email: str
    title: str
    roles: list[str]
    default_plant_id: str
    shift_code: str
    is_operator: bool
    active: bool


class SessionOut(BaseModel):
    user: UserOut
    plant_id: str
    permissions: list[str]


# ------------------------------------------------------------- master data
class ItemOut(ORMModel):
    id: str
    code: str
    name: str
    item_type: str
    item_group: str
    uom: str
    abc: str
    std_cost: float
    mrp: float | None = None
    lead_time_days: int
    safety_stock: int
    serialised: bool
    tac: str | None = None
    active: bool


class ItemCreate(BaseModel):
    code: str
    name: str
    item_type: str = "RM"
    item_group: str = "RM-MECH"
    uom: str = "EA"
    abc: str = "C"
    std_cost: float = 0
    lead_time_days: int = 21
    safety_stock: int = 0
    inspection_required: bool = False


# ---------------------------------------------------------------- planning
class WorkOrderOpOut(ORMModel):
    id: str
    seq: int
    op_code: str
    name: str
    station_id: str | None
    planned_qty: int
    good_qty: int
    scrap_qty: int
    rework_qty: int
    status: str
    setup_min: float
    cycle_sec: float
    actual_min: float
    milestone: bool


class WorkOrderOut(ORMModel):
    id: str
    number: str
    item_id: str
    plant_id: str
    line_id: str
    wo_type: str
    qty: int
    good_qty: int
    scrap_qty: int
    rework_qty: int
    status: str
    priority: str
    planned_start: datetime
    planned_end: datetime
    actual_start: datetime | None
    actual_end: datetime | None
    material_status: str
    cph: int


class WorkOrderDetail(WorkOrderOut):
    ops: list[WorkOrderOpOut] = []


class WorkOrderCreate(BaseModel):
    item_code: str
    qty: int = Field(gt=0)
    line_id: str | None = None
    priority: str = "NORMAL"
    planned_start: datetime | None = None
    notes: str = ""


class ReleaseRequest(BaseModel):
    force: bool = False


class ConfirmRequest(BaseModel):
    good_qty: int = 0
    scrap_qty: int = 0
    rework_qty: int = 0
    duration_min: float | None = None
    scrap_reason: str | None = None
    defect_code: str | None = None
    note: str = ""
    source: str = "TERMINAL"


class SignedRequest(BaseModel):
    comment: str = ""


class HoldRequest(BaseModel):
    reason: str


# ----------------------------------------------------------------- quality
class InspectionCreate(BaseModel):
    wo_id: str
    plan_code: str
    critical_defects: int = 0
    major_defects: int = 0
    minor_defects: int = 0
    remarks: str = ""


class InspectionOut(ORMModel):
    id: str
    number: str
    plan_code: str
    wo_id: str | None
    lot_size: int
    sample_size: int
    code_letter: str
    ac_major: int
    ac_minor: int
    critical_defects: int
    major_defects: int
    minor_defects: int
    verdict: str
    at: datetime


class NcrCreate(BaseModel):
    wo_id: str | None = None
    item_id: str | None = None
    defect_code: str
    qty_affected: int = Field(gt=0)
    source: str = "IN_PROCESS"
    description: str = ""
    containment: str = ""
    cost_impact: float = 0


class NcrDisposition(BaseModel):
    disposition: str
    root_cause: str = ""
    rationale: str = ""
    comment: str = ""


class NcrOut(ORMModel):
    id: str
    number: str
    raised_at: datetime
    source: str
    item_id: str | None
    wo_id: str | None
    defect_code: str
    severity: str
    qty_affected: int
    description: str
    disposition: str | None
    status: str
    cost_impact: float


class SpcSampleCreate(BaseModel):
    char_code: str
    line_id: str
    values: list[float]


# ------------------------------------------------------------ serialisation
class ImeiValidateOut(BaseModel):
    valid: bool
    reason: str | None = None
    tac: str | None = None
    model: str | None = None
    brand: str | None = None
    serial: str | None = None


class AggregateRequest(BaseModel):
    unit_ids: list[str]
    carton_id: str | None = None
    planned_qty: int = 20


# ------------------------------------------------------------------ common
class Message(BaseModel):
    ok: bool = True
    message: str = ""


class Page(BaseModel):
    total: int
    limit: int
    offset: int


TokenResponse.model_rebuild()

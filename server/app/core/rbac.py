"""Role-based access control.

The permission strings and role grants are identical to the browser engine in
/app so a screen that renders for a role also authorises on the server.
"""
from dataclasses import dataclass

PERMISSIONS: list[tuple[str, str]] = [
    ("core.dashboard.view", "View dashboards"),
    ("core.plant.switch", "Switch plant context"),
    ("master.item.view", "View item master"),
    ("master.item.edit", "Create / change items"),
    ("master.bom.view", "View bills of material"),
    ("master.bom.edit", "Change bills of material"),
    ("master.bom.approve", "Approve BOM revisions"),
    ("master.routing.view", "View routings"),
    ("master.routing.edit", "Change routings"),
    ("master.resource.view", "View work centres, lines, stations"),
    ("master.resource.edit", "Change work centres, lines, stations"),
    ("plan.demand.view", "View sales orders and forecast"),
    ("plan.demand.edit", "Maintain demand"),
    ("plan.wo.view", "View work orders"),
    ("plan.wo.create", "Create work orders"),
    ("plan.wo.release", "Release work orders to the floor"),
    ("plan.wo.close", "Technically close work orders"),
    ("plan.schedule.edit", "Sequence and schedule the lines"),
    ("exec.terminal.use", "Operate a shop-floor station"),
    ("exec.confirm.post", "Post production confirmations"),
    ("exec.confirm.reverse", "Reverse a confirmation"),
    ("exec.hold.apply", "Place production on hold"),
    ("exec.hold.release", "Release a production hold"),
    ("exec.andon.raise", "Raise an andon call"),
    ("exec.andon.close", "Acknowledge / close andon calls"),
    ("exec.downtime.post", "Record downtime"),
    ("serial.imei.view", "View IMEI / serial records"),
    ("serial.imei.allocate", "Allocate IMEI ranges to work orders"),
    ("serial.imei.void", "Void or quarantine IMEIs"),
    ("serial.pack.aggregate", "Aggregate units into cartons and pallets"),
    ("serial.export.run", "Run regulatory / GS1 exports"),
    ("mat.stock.view", "View stock and lots"),
    ("mat.stock.move", "Post stock movements"),
    ("mat.grn.post", "Post goods receipts"),
    ("mat.count.post", "Post cycle-count results"),
    ("mat.issue.post", "Issue material to the line"),
    ("qual.insp.view", "View inspections"),
    ("qual.insp.record", "Record inspection results"),
    ("qual.ncr.create", "Raise non-conformance reports"),
    ("qual.ncr.disposition", "Disposition non-conforming material"),
    ("qual.capa.manage", "Manage CAPA / 8D"),
    ("qual.spc.view", "View SPC charts"),
    ("qual.release.lot", "Release finished lots to stock"),
    ("maint.asset.view", "View assets"),
    ("maint.order.manage", "Raise and close maintenance orders"),
    ("maint.pm.manage", "Maintain preventive-maintenance plans"),
    ("rep.analytics.view", "View analytics and reports"),
    ("rep.export.run", "Export report data"),
    ("adm.user.manage", "Manage users and roles"),
    ("adm.audit.view", "View the audit trail"),
    ("adm.config.manage", "Change system configuration"),
    ("adm.integration.manage", "Manage ERP interfaces and API keys"),
]

PERMISSION_KEYS = [p[0] for p in PERMISSIONS]


@dataclass(frozen=True)
class Role:
    code: str
    name: str
    grants: tuple[str, ...]
    description: str


ROLES: dict[str, Role] = {r.code: r for r in [
    Role("SYS_ADMIN", "System Administrator", ("*",),
         "Unrestricted. Reserved for IT. Every action is signed into the audit trail."),
    Role("PLANT_MANAGER", "Plant Manager",
         ("core.*", "master.*.view", "plan.*", "exec.*", "serial.*.view", "mat.*.view",
          "qual.*.view", "qual.release.lot", "maint.*.view", "rep.*", "adm.audit.view"),
         "Full visibility across the plant, release and closure authority, lot release."),
    Role("PLANNER", "Production Planner",
         ("core.dashboard.view", "master.*.view", "plan.*", "mat.stock.view",
          "rep.analytics.view", "rep.export.run"),
         "Owns MPS, work-order creation, sequencing and the finite-capacity board."),
    Role("SUPERVISOR", "Line Supervisor",
         ("core.dashboard.view", "master.*.view", "plan.wo.view", "plan.wo.release", "exec.*",
          "serial.imei.view", "serial.imei.allocate", "serial.pack.aggregate", "mat.stock.view",
          "mat.issue.post", "qual.insp.view", "qual.ncr.create", "maint.order.manage",
          "rep.analytics.view"),
         "Runs the shift: dispatch, confirmations, downtime, andon, first-line escalation."),
    Role("OPERATOR", "Line Operator",
         ("core.dashboard.view", "exec.terminal.use", "exec.confirm.post", "exec.andon.raise",
          "serial.imei.view", "qual.insp.record"),
         "Station terminal only — scan, confirm, record defects, call for help."),
    Role("QUALITY_ENGINEER", "Quality Engineer",
         ("core.dashboard.view", "master.*.view", "plan.wo.view", "exec.hold.apply", "qual.*",
          "serial.imei.view", "mat.stock.view", "rep.*"),
         "Inspection plans, SPC, NCR/CAPA ownership, hold authority."),
    Role("QUALITY_MANAGER", "Quality Manager",
         ("core.dashboard.view", "master.*.view", "master.bom.approve", "plan.wo.view",
          "exec.hold.*", "qual.*", "serial.*", "mat.stock.view", "rep.*", "adm.audit.view"),
         "Signs off dispositions, CAPA closure and finished-lot release."),
    Role("STORES", "Stores / Warehouse",
         ("core.dashboard.view", "master.item.view", "mat.*", "plan.wo.view",
          "serial.pack.aggregate", "rep.analytics.view"),
         "Goods receipt, put-away, line feeding, cycle counts, dispatch."),
    Role("MAINTENANCE", "Maintenance Engineer",
         ("core.dashboard.view", "master.resource.view", "maint.*", "exec.downtime.post",
          "exec.andon.close", "rep.analytics.view"),
         "Asset care, PM execution, breakdown response, spares."),
    Role("INTEGRATION", "Integration / IT",
         ("core.dashboard.view", "adm.integration.manage", "adm.audit.view", "rep.*",
          "serial.export.run", "master.*.view"),
         "ERP interfaces, API keys, regulatory uploads."),
    Role("AUDITOR", "Auditor (read-only)",
         ("*.view", "core.dashboard.view", "adm.audit.view", "rep.analytics.view",
          "qual.spc.view", "serial.imei.view"),
         "Read-only across the system for internal and customer audits."),
]}


def grant_matches(grant: str, perm: str) -> bool:
    if grant == "*":
        return True
    g, p = grant.split("."), perm.split(".")
    if len(g) == 2 and g[0] == "*":
        return p[-1] == g[1]
    if g[-1] == "*":
        if len(p) < len(g) - 1:
            return False
        return all(gi == "*" or gi == pi for gi, pi in zip(g[:-1], p, strict=False))
    if len(g) != len(p):
        return False
    return all(gi == "*" or gi == pi for gi, pi in zip(g, p, strict=True))


def role_can(role_code: str, perm: str) -> bool:
    role = ROLES.get(role_code)
    return bool(role) and any(grant_matches(g, perm) for g in role.grants)


def can(roles: list[str], perm: str) -> bool:
    return any(role_can(r, perm) for r in roles)


def permissions_for(roles: list[str]) -> list[str]:
    return [p for p in PERMISSION_KEYS if can(roles, p)]


# Actions that require a second factor: meaning of signature per 21 CFR 11.50
SIGNED_ACTIONS: dict[str, str] = {
    "ncr.disposition": "Disposition of non-conforming product",
    "lot.release": "Release of finished lot to saleable stock",
    "capa.close": "Closure of corrective / preventive action",
    "bom.approve": "Approval of engineering change to bill of material",
    "wo.close": "Technical closure of work order",
    "imei.void": "Voiding of allocated IMEI",
    "hold.release": "Release of quality hold",
    "deviation.approve": "Approval of production deviation",
}

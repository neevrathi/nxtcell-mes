"""End-to-end API tests against a seeded in-memory plant."""
from app.core.rbac import can, permissions_for
from app.seed import DEFAULT_PASSWORD
from app.services.common import luhn_check_digit
from app.services.quality import aql_plan, verdict_for
from app.services.serial import build_imei


# ------------------------------------------------------------------ health
def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_login_and_session(client, admin):
    r = client.get("/api/v1/auth/session", headers=admin)
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["username"] == "neev.rathi"
    assert len(body["permissions"]) == 52


def test_login_rejects_bad_password(client):
    r = client.post("/api/v1/auth/login", json={"username": "neev.rathi", "password": "wrong"})
    assert r.status_code == 401


def test_unauthenticated_is_rejected(client):
    assert client.get("/api/v1/production/work-orders").status_code == 401


# -------------------------------------------------------------------- rbac
def test_role_permission_counts():
    assert len(permissions_for(["SYS_ADMIN"])) == 52
    assert len(permissions_for(["OPERATOR"])) == 6
    assert can(["OPERATOR"], "exec.terminal.use")
    assert not can(["OPERATOR"], "plan.wo.close")
    assert can(["AUDITOR"], "qual.insp.view")
    assert not can(["AUDITOR"], "plan.wo.create")


def test_operator_cannot_create_work_order(client, operator):
    r = client.post("/api/v1/production/work-orders", headers=operator,
                    json={"item_code": "FG-NX-ROXPRO", "qty": 100})
    assert r.status_code == 403


# ------------------------------------------------------------ master data
def test_item_master(client, admin):
    r = client.get("/api/v1/master/items", headers=admin, params={"item_type": "FG"})
    assert r.status_code == 200
    codes = [i["code"] for i in r.json()]
    assert "FG-NX-ROXPRO" in codes and "FG-ALC-A62" in codes
    assert len(codes) == 17


def test_bom_rolls_up_cost(client, admin):
    items = client.get("/api/v1/master/items", headers=admin,
                       params={"q": "SF-ROXPRO-DEV"}).json()
    r = client.get(f"/api/v1/master/items/{items[0]['id']}/bom", headers=admin)
    assert r.status_code == 200
    body = r.json()
    assert body["rolled_cost"] > 0
    assert len(body["lines"]) == 5


def test_routing_has_milestone_operation(client, admin):
    items = client.get("/api/v1/master/items", headers=admin,
                       params={"q": "SF-A62-DEV"}).json()
    ops = client.get(f"/api/v1/master/routings/{items[0]['id']}", headers=admin).json()["ops"]
    assert len(ops) == 13
    assert sum(1 for o in ops if o["milestone"]) == 1


# ------------------------------------------------------ work-order lifecycle
def test_work_order_lifecycle(client, admin):
    created = client.post("/api/v1/production/work-orders", headers=admin,
                          json={"item_code": "FG-NX-ROXPRO", "qty": 500,
                                "line_id": "LN-PACK-1"})
    assert created.status_code == 201, created.text
    wo = created.json()
    assert wo["status"] == "PLANNED" and len(wo["ops"]) == 6

    check = client.get(f"/api/v1/production/work-orders/{wo['id']}/material-check", headers=admin)
    assert check.status_code == 200

    released = client.post(f"/api/v1/production/work-orders/{wo['id']}/release", headers=admin,
                           json={"force": True})
    assert released.status_code == 200 and released.json()["status"] == "RELEASED"

    started = client.post(f"/api/v1/production/work-orders/{wo['id']}/start", headers=admin)
    assert started.json()["status"] == "IN_PROGRESS"

    detail = client.get(f"/api/v1/production/work-orders/{wo['id']}", headers=admin).json()
    first_op = detail["ops"][0]
    conf = client.post(f"/api/v1/production/operations/{first_op['id']}/confirm", headers=admin,
                       json={"good_qty": 200, "scrap_qty": 3})
    assert conf.status_code == 200 and conf.json()["op_good_qty"] == 200

    milestone = [o for o in detail["ops"] if o["milestone"]][0]
    client.post(f"/api/v1/production/operations/{milestone['id']}/confirm", headers=admin,
                json={"good_qty": 500})
    after = client.get(f"/api/v1/production/work-orders/{wo['id']}", headers=admin).json()
    assert after["status"] == "COMPLETED" and after["good_qty"] == 500

    closed = client.post(f"/api/v1/production/work-orders/{wo['id']}/close", headers=admin,
                         json={"comment": "verified"})
    assert closed.json()["status"] == "CLOSED"

    sigs = client.get("/api/v1/audit/signatures", headers=admin).json()
    assert any(s["action"] == "wo.close" and s["ref_id"] == wo["id"] for s in sigs)


def test_release_blocked_by_material_shortage(client, admin):
    wo = client.post("/api/v1/production/work-orders", headers=admin,
                     json={"item_code": "FG-ALC-A62", "qty": 9_000_000,
                           "line_id": "LN-PACK-1"}).json()
    blocked = client.post(f"/api/v1/production/work-orders/{wo['id']}/release", headers=admin,
                          json={"force": False})
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "MATERIAL_SHORT"
    forced = client.post(f"/api/v1/production/work-orders/{wo['id']}/release", headers=admin,
                         json={"force": True})
    assert forced.status_code == 200
    assert forced.json()["material_status"] == "SHORT_OVERRIDE"


def test_hold_and_resume_requires_signature(client, admin):
    wo = client.post("/api/v1/production/work-orders", headers=admin,
                     json={"item_code": "FG-NX-ROXNEO", "qty": 200,
                           "line_id": "LN-PACK-1"}).json()
    client.post(f"/api/v1/production/work-orders/{wo['id']}/release", headers=admin,
                json={"force": True})
    held = client.post(f"/api/v1/production/work-orders/{wo['id']}/hold", headers=admin,
                       json={"reason": "Suspect display batch"})
    assert held.json()["status"] == "ON_HOLD"
    resumed = client.post(f"/api/v1/production/work-orders/{wo['id']}/resume", headers=admin,
                          json={"comment": "cleared by QA"})
    assert resumed.json()["status"] == "RELEASED"
    sigs = client.get("/api/v1/audit/signatures", headers=admin).json()
    assert any(s["action"] == "hold.release" for s in sigs)


# ---------------------------------------------------------------- quality
def test_aql_table_matches_z14():
    assert aql_plan(5000) == {"code_letter": "L", "sample_size": 200, "ac_major": 3,
                              "re_major": 4, "ac_minor": 10, "re_minor": 11}
    assert aql_plan(120)["code_letter"] == "F"
    assert verdict_for(aql_plan(5000), 0, 4, 0) == "REJECT"
    assert verdict_for(aql_plan(5000), 0, 3, 10) == "ACCEPT"
    assert verdict_for(aql_plan(5000), 1, 0, 0) == "REJECT"


def test_record_inspection(client, admin):
    wos = client.get("/api/v1/production/work-orders", headers=admin,
                     params={"status": "COMPLETED", "limit": 5}).json()
    r = client.post("/api/v1/quality/inspections", headers=admin,
                    json={"wo_id": wos[0]["id"], "plan_code": "OQA", "major_defects": 9})
    assert r.status_code == 201
    assert r.json()["verdict"] == "REJECT"


def test_ncr_auto_holds_work_order(client, admin, qmanager):
    wo = client.post("/api/v1/production/work-orders", headers=admin,
                     json={"item_code": "FG-NX-FLEX1PRO", "qty": 300,
                           "line_id": "LN-PACK-1"}).json()
    client.post(f"/api/v1/production/work-orders/{wo['id']}/release", headers=admin,
                json={"force": True})
    ncr = client.post("/api/v1/quality/ncrs", headers=admin,
                      json={"wo_id": wo["id"], "defect_code": "D-LCD-DEAD",
                            "qty_affected": 40, "description": "Dead line on display"})
    assert ncr.status_code == 201
    after = client.get(f"/api/v1/production/work-orders/{wo['id']}", headers=admin).json()
    assert after["status"] == "ON_HOLD"

    disp = client.post(f"/api/v1/quality/ncrs/{ncr.json()['id']}/disposition", headers=qmanager,
                       json={"disposition": "REWORK", "root_cause": "Supplier lot variation"})
    assert disp.status_code == 200 and disp.json()["disposition"] == "REWORK"


def test_spc_chart_has_control_limits(client, admin):
    r = client.get("/api/v1/quality/spc/SCREW_TORQUE", headers=admin,
                   params={"line_id": "LN-ASSY-1"})
    assert r.status_code == 200
    c = r.json()
    assert c["lcl_x"] < c["xbar"] < c["ucl_x"]
    assert c["cp"] is not None and c["cpk"] is not None
    assert len(c["subgroups"]) > 10


def test_quality_metrics(client, admin):
    m = client.get("/api/v1/quality/metrics", headers=admin, params={"days": 30}).json()
    assert 80 <= m["fpy"]["fpy"] <= 100
    assert m["dpmo"]["dpmo"] >= 0
    assert m["pareto"]


# ---------------------------------------------------------- serialisation
def test_imei_check_digit():
    assert luhn_check_digit("35771202000001") == build_imei("35771202", 1)[-1]
    assert len(build_imei("35771202", 42)) == 15


def test_imei_validation_endpoint(client, admin):
    pools = client.get("/api/v1/serial/pools", headers=admin).json()
    tac = pools[0]["tac"]
    good = build_imei(tac, 7)
    r = client.get("/api/v1/serial/validate", headers=admin, params={"imei": good}).json()
    assert r["valid"] and r["tac"] == tac
    bad = client.get("/api/v1/serial/validate", headers=admin,
                     params={"imei": good[:-1] + ("0" if good[-1] != "0" else "1")}).json()
    assert not bad["valid"]
    short = client.get("/api/v1/serial/validate", headers=admin, params={"imei": "123"}).json()
    assert not short["valid"]


def test_trace_and_aggregate(client, admin, db):
    from app.models import Unit
    unit = db.query(Unit).first()
    tr = client.get("/api/v1/serial/trace", headers=admin, params={"key": unit.imei})
    assert tr.status_code == 200
    body = tr.json()
    assert body["unit"]["serial_no"] == unit.serial_no
    assert len(body["events"]) >= 5

    free = db.query(Unit).filter(Unit.carton_id.is_(None)).limit(3).all()
    agg = client.post("/api/v1/serial/aggregate", headers=admin,
                      json={"unit_ids": [u.id for u in free], "planned_qty": 3})
    assert agg.status_code == 200
    assert agg.json()["added"] == 3 and agg.json()["status"] == "CLOSED"


def test_reconciliation_balances(client, admin):
    rows = client.get("/api/v1/serial/reconcile", headers=admin).json()
    assert rows and all(r["ok"] for r in rows)


def test_icdr_export(client, admin):
    r = client.get("/api/v1/serial/export/icdr", headers=admin, params={"limit": 20})
    assert r.status_code == 200
    lines = r.text.strip().splitlines()
    assert lines[0].startswith("IMEI1,IMEI2")
    assert len(lines) > 1


# ------------------------------------------------------------- materials
def test_valuation_and_shortages(client, admin):
    v = client.get("/api/v1/materials/valuation", headers=admin).json()
    assert v["total_value"] > 0 and v["items"]
    s = client.get("/api/v1/materials/shortages", headers=admin, params={"horizon_days": 14})
    assert s.status_code == 200


def test_lot_hold_and_release_is_signed(client, admin, qmanager):
    lots = client.get("/api/v1/materials/lots", headers=admin, params={"limit": 1}).json()
    lot_id = lots[0]["id"]
    held = client.post(f"/api/v1/materials/lots/{lot_id}/hold", headers=admin,
                       params={"reason": "IQC investigation"})
    assert held.json()["status"] == "HOLD"
    rel = client.post(f"/api/v1/materials/lots/{lot_id}/release", headers=qmanager,
                      params={"comment": "cleared"})
    assert rel.status_code == 200 and rel.json()["signature_id"]


# ------------------------------------------------------------- analytics
def test_snapshot_and_oee(client, admin):
    snap = client.get("/api/v1/analytics/snapshot", headers=admin).json()
    assert 0 < snap["oee"] <= 100
    assert snap["output_30d"] > 0
    by_line = client.get("/api/v1/analytics/oee/by-line", headers=admin,
                         params={"days": 14}).json()
    assert len(by_line) >= 4
    by_day = client.get("/api/v1/analytics/oee/by-day", headers=admin, params={"days": 7}).json()
    assert len(by_day) == 7


def test_audit_trail_records_every_write(client, admin):
    before = len(client.get("/api/v1/audit", headers=admin, params={"limit": 2000}).json())
    client.post("/api/v1/production/work-orders", headers=admin,
                json={"item_code": "FG-NX-STAR", "qty": 100, "line_id": "LN-PACK-2"})
    after = client.get("/api/v1/audit", headers=admin, params={"limit": 2000}).json()
    assert len(after) == before + 1
    assert after[0]["command"] == "wo.create"
    assert after[0]["hash"]


def test_auditor_is_read_only(client):
    token = client.post("/api/v1/auth/login",
                        json={"username": "shubham.shetty",
                              "password": DEFAULT_PASSWORD}).json()["access_token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/audit", headers=h).status_code == 200
    assert client.post("/api/v1/production/work-orders", headers=h,
                       json={"item_code": "FG-NX-STAR", "qty": 10}).status_code == 403

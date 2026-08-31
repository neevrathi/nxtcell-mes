"""Seed the database with the Nxtcell reference plant.

Deterministic: the same seed integer always produces the same plant, so the
server dataset can be compared against the browser engine.
"""
from __future__ import annotations

import random
from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.core.db import Base, SessionLocal, engine
from app.core.security import hash_password
from app.models import (AndonCall, Asset, Bom, BomLine, Carton, Confirmation, Customer,
                        DefectCode, DowntimeEvent, DowntimeReason, ImeiAllocation, ImeiPool,
                        Inspection, InspectionChar, InspectionPlan, Item, Line, Lot, MaintOrder,
                        Ncr, NumberSeries, OeeHour, Plant, Routing, RoutingOp, Setting, Shift,
                        SpcSubgroup, Station, StockMove, Supplier, Unit, UnitDefect, UnitEvent,
                        User, Warehouse, WorkCenter, WorkOrder, WorkOrderOp)
from app.services.common import shift_of
from app.services.quality import aql_plan, verdict_for
from app.services.serial import build_imei, sscc

PRODUCTS = [
    # code, brand, name, class, network, mrp, fob, tac, cph, colours
    ("A62", "Alcatel", "Alcatel A62 4G", "ASSY", "4G", 8999, 52.4, "35412907", 640,
     ["Midnight Blue", "Titanium Grey", "Sand Gold"]),
    ("A83", "Alcatel", "Alcatel A83 5G", "ASSY", "5G", 11999, 74.8, "35412908", 560,
     ["Aurora Black", "Ice Silver"]),
    ("A03", "Alcatel", "Alcatel A03 4G Smart Feature", "ASSY", "4G", 3499, 21.6, "35412909", 820,
     ["Charcoal", "Ocean Blue"]),
    ("C3F", "Alcatel", "Alcatel C3F 2G", "FEATURE", "2G", 1299, 7.9, "35412910", 1050,
     ["Black", "Blue"]),
    ("C3FSE", "Alcatel", "Alcatel C3F SE 2G", "FEATURE", "2G", 1099, 6.4, "35412911", 1200,
     ["Black"]),
    ("ROXNEO", "NX", "NX ROX NEO", "ASSY", "4G", 5999, 36.2, "35771201", 700,
     ["Nebula Black", "Frost White"]),
    ("ROXPRO", "NX", "NX ROX PRO 4G", "ASSY", "4G", 7999, 48.9, "35771202", 620,
     ["Graphite", "Cobalt", "Rose Mist"]),
    ("FLEX1PRO", "NX", "NX FLEX 1 PRO 5G", "ASSY", "5G", 10999, 68.5, "35771203", 540,
     ["Obsidian", "Lunar Silver"]),
    ("FLEXPAD1", "NX", "NX FLEX PAD 1 5G", "ASSY", "5G", 15999, 102.0, "35771204", 220,
     ["Space Grey"]),
    ("STAR", "NX", "NX STAR", "FEATURE", "2G", 1199, 7.1, "35771205", 1240, ["Black", "Red"]),
    ("VIBE", "NX", "NX VIBE", "FEATURE", "2G", 1399, 8.3, "35771206", 1080,
     ["Black", "Blue", "Wine"]),
    ("TORCH", "NX", "NX TORCH+", "FEATURE", "2G", 1499, 8.8, "35771207", 1060,
     ["Black", "Army Green"]),
    ("ROXBUDS", "NX", "NX ROX BUDS", "KIT", "—", 1299, 6.9, None, 900, ["White", "Black"]),
    ("FLEXPODS", "NX", "NX FLEX PODS", "KIT", "—", 2499, 13.4, None, 780, ["White", "Midnight"]),
    ("FLEXOPEN", "NX", "NX FLEX OPEN", "KIT", "—", 2999, 16.2, None, 700, ["Ivory"]),
    ("ROXWATCH", "NX", "NX ROX WATCH PRO", "KIT", "—", 2999, 15.8, None, 640, ["Black", "Silver"]),
    ("FLEXWATCH", "NX", "NX FLEX WATCH PRO", "KIT", "—", 4499, 24.1, None, 560,
     ["Gunmetal", "Champagne"]),
]

T_ASSY = [(10, "PREP", "PCBA preparation & kitting", "WC-ASSY", 8, 12, {}),
          (20, "CAM", "Camera module assembly", "WC-ASSY", 6, 14, {"spc": "CAM_TORQUE"}),
          (30, "LCD", "Display bonding", "WC-ASSY", 10, 18, {"spc": "LCD_PRESS"}),
          (40, "BATT", "Battery installation", "WC-ASSY", 5, 11, {}),
          (50, "CLOSE", "Housing close & adhesive", "WC-ASSY", 6, 15, {}),
          (60, "SCREW", "Automated screw fastening", "WC-ASSY", 4, 9,
           {"auto": True, "spc": "SCREW_TORQUE"}),
          (70, "IMEI", "IMEI write & software download", "WC-TEST", 12, 42,
           {"serial": True, "test": True}),
          (80, "RFCAL", "RF calibration", "WC-TEST", 16, 38, {"test": True, "spc": "RF_TXPWR"}),
          (90, "WLAN", "Wi-Fi / BT / GNSS verification", "WC-TEST", 6, 22, {"test": True}),
          (100, "FUNC", "Functional test", "WC-TEST", 6, 34, {"test": True, "insp": "FUNC"}),
          (110, "AGING", "Aging / burn-in", "WC-TEST", 0, 8, {"auto": True}),
          (120, "COSM", "Cosmetic inspection", "WC-ASSY", 2, 9, {"insp": "COSM"}),
          (130, "FQC", "Final quality check", "WC-ASSY", 2, 16,
           {"insp": "FQC", "serial": True, "milestone": True})]
T_PACK = [(10, "KIT", "Accessory kitting", "WC-PACK", 6, 9, {}),
          (20, "LABEL", "Label print & apply", "WC-PACK", 4, 5, {"serial": True, "auto": True}),
          (30, "BOXP", "Box packing", "WC-PACK", 3, 8, {}),
          (40, "WEIGH", "Check-weigh & seal", "WC-PACK", 2, 4, {"auto": True, "spc": "PACK_WT"}),
          (50, "CARTON", "Carton aggregation", "WC-PACK", 2, 3, {"serial": True}),
          (60, "OQA", "Outgoing quality audit (AQL)", "WC-PACK", 0, 2,
           {"insp": "OQA", "milestone": True})]

CHARS = [("SCREW_TORQUE", "Screw fastening torque", "N·cm", 21, 18, 24, "SCREW"),
         ("LCD_PRESS", "Display bonding pressure", "N", 45, 38, 52, "LCD"),
         ("CAM_TORQUE", "Camera bracket torque", "N·cm", 13, 11, 15, "CAM"),
         ("RF_TXPWR", "GSM900 Tx power", "dBm", 32.5, 31.0, 34.0, "RFCAL"),
         ("PACK_WT", "Retail pack weight", "g", 412, 400, 424, "WEIGH")]

DEFECTS = [("D-LCD-DEAD", "Dead pixel / line defect", "DISPLAY", "CRITICAL", "FUNC"),
           ("D-CAM-DUST", "Particle under lens", "CAMERA", "MAJOR", "FUNC"),
           ("D-RF-TXPWR", "Tx power out of spec", "RF", "CRITICAL", "RFCAL"),
           ("D-MEC-SCRW", "Screw torque out of range", "MECHANICAL", "MAJOR", "SCREW"),
           ("D-MEC-SCRA", "Scratch on housing", "COSMETIC", "MINOR", "COSM"),
           ("D-SW-IMEI", "IMEI write failure", "SOFTWARE", "CRITICAL", "IMEI"),
           ("D-SW-BOOT", "Boot loop / software hang", "SOFTWARE", "CRITICAL", "IMEI"),
           ("D-PK-LBL", "Label misprint / unreadable", "PACKING", "MAJOR", "LABEL"),
           ("D-PK-MISS", "Missing in-box accessory", "PACKING", "MAJOR", "WEIGH"),
           ("D-AUD-SPK", "Speaker distortion / low SPL", "AUDIO", "MAJOR", "FUNC")]

DOWNTIME = [("DT-CHG", "Product changeover", "PLANNED", "CHANGEOVER", False),
            ("DT-PM", "Preventive maintenance", "PLANNED", "MAINTENANCE", False),
            ("DT-BRK", "Scheduled break", "PLANNED", "BREAK", False),
            ("DT-MECH", "Mechanical breakdown", "UNPLANNED", "BREAKDOWN", True),
            ("DT-FEED", "Feeder / nozzle error", "UNPLANNED", "BREAKDOWN", True),
            ("DT-MAT", "Material shortage at line", "UNPLANNED", "MATERIAL", True),
            ("DT-TEST", "Test equipment failure", "UNPLANNED", "BREAKDOWN", True),
            ("DT-QA", "Quality hold / investigation", "UNPLANNED", "QUALITY", True)]

PEOPLE = [("Ansh Rathi", "ansh.rathi", ["PLANT_MANAGER"], "Head of Operations"),
          ("Neev Rathi", "neev.rathi", ["SYS_ADMIN", "PLANT_MANAGER"], "Director"),
          ("Sunita Deshpande", "sunita.deshpande", ["PLANNER"], "Senior Production Planner"),
          ("Imran Sheikh", "imran.sheikh", ["SUPERVISOR"], "Line Supervisor — ASSY-1"),
          ("Priya Nair", "priya.nair", ["SUPERVISOR"], "Line Supervisor — ASSY-2"),
          ("Anjali Verma", "anjali.verma", ["QUALITY_MANAGER"], "Head of Quality"),
          ("Sanjay Bhatt", "sanjay.bhatt", ["QUALITY_ENGINEER"], "Senior Quality Engineer"),
          ("Kavita Joshi", "kavita.joshi", ["STORES"], "Stores Manager"),
          ("Arun Pillai", "arun.pillai", ["MAINTENANCE"], "Maintenance Manager"),
          ("Nikhil Bansal", "nikhil.bansal", ["INTEGRATION"], "IT / MES Administrator"),
          ("Shubham Shetty", "shubham.shetty", ["AUDITOR"], "Internal Auditor"),
          ("Pooja Rani", "pooja.rani", ["OPERATOR"], "Line Operator"),
          ("Sandeep Tomar", "sandeep.tomar", ["OPERATOR"], "Line Operator"),
          ("Rekha Devi", "rekha.devi", ["OPERATOR"], "Line Operator")]

DEFAULT_PASSWORD = "Nxtcell@2026"


def reset_database() -> None:
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)


def seed(db: Session, seed_int: int = 20260827, history_days: int = 30) -> dict:
    rng = random.Random(seed_int)
    now = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)

    db.add_all([
        Plant(id="PL-NOI", code="NOI", name="Noida Assembly Plant",
              address="Plot 21-A, Sector 63, Noida, Uttar Pradesh 201301",
              gstin="09AAJCN4821K1Z6", plant_type="MANUFACTURING", capacity_per_day=34000),
        Plant(id="PL-FBD", code="FBD", name="Faridabad HQ & Central Warehouse",
              address="Plot 44, Sector 27-C, Mathura Road, Faridabad, Haryana 121003",
              gstin="06AAJCN4821K1ZB", plant_type="WAREHOUSE_REWORK", capacity_per_day=4000),
    ])
    db.flush()

    for code, prefix, desc in [("WO", "WO-", "Work order"), ("NCR", "NCR-", "Non-conformance"),
                               ("CAPA", "CAPA-", "Corrective action"), ("INSP", "INSP-", "Inspection"),
                               ("MO", "MO-", "Maintenance order"), ("LOT", "LOT-", "Material lot")]:
        db.add(NumberSeries(code=code, prefix=prefix, description=desc))

    for key, value, group, label, vtype in [
        ("company.gs1Prefix", "8901234", "Company", "GS1 India company prefix", "text"),
        ("mes.oee.targetPct", 85, "KPI targets", "OEE target (%)", "number"),
        ("mes.fpy.targetPct", 97.5, "KPI targets", "First-pass-yield target (%)", "number"),
        ("mes.backflush", True, "Execution", "Backflush components on confirmation", "bool"),
        ("mes.esign.enabled", True, "Compliance", "Require electronic signature", "bool"),
    ]:
        db.add(Setting(key=key, value=value, group=group, label=label, value_type=vtype))

    for code, start in [("A", 360), ("B", 840), ("C", 1320)]:
        db.add(Shift(code=code, name=f"Shift {code}", plant_id="PL-NOI", start_minute=start))

    users: list[User] = []
    for i, (name, username, roles, title) in enumerate(PEOPLE, start=1):
        u = User(id=f"USR-{i:03d}", emp_code=f"NX{1000 + i:05d}", username=username, name=name,
                 email=f"{username}@nxtcell.in", title=title,
                 password_hash=hash_password(DEFAULT_PASSWORD), roles=roles,
                 default_plant_id="PL-NOI", shift_code="ABC"[i % 3],
                 is_operator="OPERATOR" in roles)
        users.append(u)
        db.add(u)
    db.flush()
    admin = users[1]
    operators = [u for u in users if u.is_operator]

    for sid, name, wtype, rate in [("WC-SMT", "Surface Mount Technology", "SMT", 1180),
                                    ("WC-ASSY", "Device Assembly", "ASSEMBLY", 940),
                                    ("WC-TEST", "Test & Calibration", "TEST", 1620),
                                    ("WC-PACK", "Packing & Aggregation", "PACK", 610),
                                    ("WC-KIT", "Accessory Kitting", "PACK", 480)]:
        db.add(WorkCenter(id=sid, code=sid.replace("WC-", ""), name=name, plant_id="PL-NOI",
                          wc_type=wtype, cost_rate_per_hour=rate))
    db.flush()

    lines_def = [("LN-ASSY-1", "Assembly Line 1", "WC-ASSY", ["A", "B", "C"], 26, 15000),
                 ("LN-ASSY-2", "Assembly Line 2", "WC-ASSY", ["A", "B"], 26, 13000),
                 ("LN-ASSY-3", "Assembly Line 3", "WC-ASSY", ["A", "B", "C"], 22, 11000),
                 ("LN-ASSY-4", "Assembly Line 4", "WC-ASSY", ["A", "B"], 18, 22000),
                 ("LN-PACK-1", "Packing Line 1", "WC-PACK", ["A", "B", "C"], 12, 20000),
                 ("LN-PACK-2", "Packing Line 2", "WC-PACK", ["A", "B"], 10, 26000),
                 ("LN-KIT-1", "Kitting Line 1", "WC-KIT", ["A"], 8, 9000)]
    for lid, name, wc, shifts, crew, cap in lines_def:
        db.add(Line(id=lid, code=lid.replace("LN-", ""), name=name, plant_id="PL-NOI",
                    work_center_id=wc, shifts=shifts, crew_size=crew, capacity_per_day=cap))
    db.flush()

    for wid, name, wtype in [("WH-NOI-RM", "Noida — Raw material store", "RAW"),
                             ("WH-NOI-WIP", "Noida — Line-side WIP", "WIP"),
                             ("WH-NOI-FG", "Noida — Finished goods", "FINISHED"),
                             ("WH-NOI-QA", "Noida — Quarantine / hold", "QUARANTINE"),
                             ("WH-FBD-FG", "Faridabad — Central FG warehouse", "FINISHED")]:
        db.add(Warehouse(id=wid, code=wid.replace("WH-", ""), name=name,
                         plant_id="PL-FBD" if "FBD" in wid else "PL-NOI", wh_type=wtype))

    db.flush()

    for code, name, cat, sev, op in DEFECTS:
        db.add(DefectCode(code=code, name=name, category=cat, severity=sev, op_code=op,
                          reworkable=sev != "CRITICAL"))
    for code, name, rtype, cat, oee in DOWNTIME:
        db.add(DowntimeReason(code=code, name=name, reason_type=rtype, category=cat,
                              counts_against_oee=oee))
    for code, name, uom, target, lsl, usl, op in CHARS:
        db.add(InspectionChar(code=code, name=name, uom=uom, target=target, lsl=lsl, usl=usl,
                              op_code=op))
    for code, name, stage, mode, chars in [
        ("FUNC", "Functional test", "IN_PROCESS", "100%", []),
        ("COSM", "Cosmetic inspection", "IN_PROCESS", "100%", []),
        ("FQC", "Final quality check", "FINAL", "100%", []),
        ("OQA", "Outgoing quality audit", "OUTGOING", "AQL", ["PACK_WT"]),
    ]:
        db.add(InspectionPlan(code=code, name=name, stage=stage, mode=mode, char_codes=chars))

    db.add(Supplier(id="SUP-RME", code="RME", name="Realmobile Electronics (Hong Kong) Ltd",
                    location="Hong Kong", scope="ODM / CKD kit supplier", grade="A",
                    lead_time_days=45, incoterm="FOB Hong Kong",
                    payment_terms="L/C 90d usance", currency="USD"))
    db.add(Supplier(id="SUP-ILJ", code="ILJ", name="Iljin Electronics India Pvt Ltd",
                    location="Noida, India", scope="Contract manufacturer — CKD/SKD assembly",
                    grade="A", lead_time_days=7, incoterm="Ex-works Noida",
                    payment_terms="Net 45"))
    db.add(Customer(id="CUS-NDS", code="NDS", name="North India Distribution Services",
                    location="Delhi NCR", channel="DOMESTIC", tier="A"))
    db.add(Customer(id="CUS-MRC", code="MRC", name="Distri Maroc Télécom SARL",
                    location="Casablanca, Morocco", channel="EXPORT", tier="A",
                    requires_serial_file=True, currency="USD"))
    db.flush()

    # ---- items, BOMs, routings -------------------------------------------
    fg_items: list[Item] = []
    for code, brand, name, cls, net, mrp, fob, tac, cph, colours in PRODUCTS:
        fg_code = f"FG-{brand.upper()[:3]}-{code}"
        fg = Item(id=f"ITM-{fg_code}", code=fg_code, name=f"{name} — retail pack",
                  item_type="FG", item_group="FG-PHONE" if cls != "KIT" else "FG-ACC",
                  brand=brand, model=code, family=code[:4], std_cost=round(fob * 88.4 * 1.06, 2),
                  mrp=mrp, serialised=tac is not None, tac=tac, pack_qty=20,
                  inspection_required=True, lead_time_days=3, safety_stock=5000,
                  attributes={"network": net, "colours": colours, "cph": cph})
        db.add(fg)
        fg_items.append(fg)
        if cls == "KIT":
            module = Item(id=f"ITM-RM-{code}-MOD", code=f"RM-{code}-MOD",
                          name=f"{name} — imported module", item_type="RM",
                          item_group="RM-SEMI", std_cost=round(fob * 88.4 * 0.62, 2),
                          primary_supplier_id="SUP-RME", lead_time_days=34, moq=5000)
            db.add(module)
            db.flush()
            bom = Bom(code=f"{fg_code}/R01", item_id=fg.id, kind="PACK", status="ACTIVE")
            db.add(bom)
            db.flush()
            db.add(BomLine(bom_id=bom.id, item_id=module.id, qty_per=1, scrap_pct=0.15))
            rt = Routing(code=f"{fg_code}/RT01", item_id=fg.id, standard_cph=cph,
                         allowed_lines=["LN-KIT-1"])
            db.add(rt)
            db.flush()
            for seq, op_code, opname, wc, setup, cyc, flags in T_PACK:
                db.add(RoutingOp(routing_id=rt.id, seq=seq, op_code=op_code, name=opname,
                                 work_center_id="WC-KIT", setup_min=setup, cycle_sec=cyc,
                                 labour_std_sec=cyc * 0.93,
                                 serial_capture=flags.get("serial", False),
                                 is_test=flags.get("test", False), is_auto=flags.get("auto", False),
                                 inspection_code=flags.get("insp"), spc_char=flags.get("spc"),
                                 milestone=flags.get("milestone", False)))
            continue

        dev_code = f"SF-{code}-DEV"
        dev = Item(id=f"ITM-{dev_code}", code=dev_code, name=f"{name} — assembled device",
                   item_type="SFG", item_group="SF-DEVICE", brand=brand, model=code,
                   std_cost=round(fob * 88.4 * 0.86, 2), serialised=True, tac=tac,
                   inspection_required=True, lead_time_days=1)
        db.add(dev)
        db.flush()

        comps = []
        for suffix, label, group, factor, lt in [
            ("LCD", "display module", "RM-DISP", 0.22, 32),
            ("BAT", "battery pack", "RM-BATT", 0.09, 28),
            ("HSG", "housing kit", "RM-MECH", 0.075, 12),
            ("CAMR", "rear camera module", "RM-CAM", 0.085, 30),
            ("PCBA", "main PCBA", "RM-SEMI", 0.44, 34),
        ]:
            c = Item(id=f"ITM-RM-{code}-{suffix}", code=f"RM-{code}-{suffix}",
                     name=f"{name} — {label}", item_type="RM", item_group=group,
                     std_cost=round(fob * 88.4 * factor, 2), primary_supplier_id="SUP-RME",
                     lead_time_days=lt, moq=5000, abc="A" if factor > 0.2 else "B",
                     inspection_required=group in ("RM-DISP", "RM-CAM", "RM-BATT"))
            db.add(c)
            comps.append(c)
        db.flush()

        dev_bom = Bom(code=f"{dev_code}/R01", item_id=dev.id, kind="ASSEMBLY", status="ACTIVE")
        db.add(dev_bom)
        db.flush()
        for c in comps:
            db.add(BomLine(bom_id=dev_bom.id, item_id=c.id, qty_per=1, scrap_pct=0.3,
                           critical=c.item_group in ("RM-SEMI", "RM-BATT", "RM-DISP")))

        fg_bom = Bom(code=f"{fg_code}/R01", item_id=fg.id, kind="PACK", status="ACTIVE")
        db.add(fg_bom)
        db.flush()
        db.add(BomLine(bom_id=fg_bom.id, item_id=dev.id, qty_per=1, scrap_pct=0.05))

        assy_lines = ["LN-ASSY-4"] if cls == "FEATURE" else ["LN-ASSY-1", "LN-ASSY-2", "LN-ASSY-3"]
        rt_dev = Routing(code=f"{dev_code}/RT01", item_id=dev.id, standard_cph=cph,
                         allowed_lines=assy_lines)
        db.add(rt_dev)
        db.flush()
        base_sum = sum(o[5] for o in T_ASSY)
        k = (3600 / cph * len(T_ASSY) * 0.92) / base_sum
        for seq, op_code, opname, wc, setup, cyc, flags in T_ASSY:
            db.add(RoutingOp(routing_id=rt_dev.id, seq=seq, op_code=op_code, name=opname,
                             work_center_id=wc, setup_min=setup, cycle_sec=round(cyc * k, 2),
                             labour_std_sec=round(cyc * k * 0.93, 2),
                             serial_capture=flags.get("serial", False),
                             is_test=flags.get("test", False), is_auto=flags.get("auto", False),
                             inspection_code=flags.get("insp"), spc_char=flags.get("spc"),
                             milestone=flags.get("milestone", False)))

        pack_line = "LN-PACK-2" if cls == "FEATURE" else "LN-PACK-1"
        rt_fg = Routing(code=f"{fg_code}/RT01", item_id=fg.id,
                        standard_cph=int(cph * 1.5), allowed_lines=[pack_line])
        db.add(rt_fg)
        db.flush()
        for seq, op_code, opname, wc, setup, cyc, flags in T_PACK:
            db.add(RoutingOp(routing_id=rt_fg.id, seq=seq, op_code=op_code, name=opname,
                             work_center_id="WC-PACK", setup_min=setup, cycle_sec=cyc,
                             labour_std_sec=cyc * 0.93,
                             serial_capture=flags.get("serial", False),
                             is_test=flags.get("test", False), is_auto=flags.get("auto", False),
                             inspection_code=flags.get("insp"), spc_char=flags.get("spc"),
                             milestone=flags.get("milestone", False)))

        if tac:
            db.add(ImeiPool(tac=tac, model=code, brand=brand, dual_sim=True,
                            gsma_ref=f"TAC/{tac}/2026"))
    db.flush()

    # ---- stations ---------------------------------------------------------
    ip = 20
    for lid, _n, _wc, _s, _c, _cap in lines_def:
        tmpl = T_PACK if "PACK" in lid or "KIT" in lid else T_ASSY
        for seq, op_code, opname, wc, _setup, _cyc, flags in tmpl:
            code = f"{lid.replace('LN-', '')}-{seq:03d}"
            db.add(Station(id=f"ST-{code}", code=code, name=f"{lid} · {opname}", line_id=lid,
                           work_center_id=wc if "ASSY" in lid else
                           ("WC-KIT" if "KIT" in lid else "WC-PACK"),
                           op_code=op_code, seq=seq,
                           station_type="AUTOMATED" if flags.get("auto") else
                           ("TEST" if flags.get("test") else "MANUAL"),
                           serial_capture=flags.get("serial", False),
                           inspection_code=flags.get("insp"), spc_char=flags.get("spc"),
                           terminal_ip=f"10.42.20.{ip}"))
            ip += 1

    # ---- assets -----------------------------------------------------------
    for i, (name, model, line_id, op_code, capex, crit) in enumerate([
        ("IMEI programming station", "Nxtcell IMEI-Writer v3", "LN-ASSY-1", "IMEI", 850000, "B"),
        ("RF test set", "Rohde & Schwarz CMW500", "LN-ASSY-1", "RFCAL", 7400000, "A"),
        ("Automated screwdriver", "Kolver K-Duo robotic cell", "LN-ASSY-1", "SCREW", 1900000, "B"),
        ("IMEI programming station", "Nxtcell IMEI-Writer v3", "LN-ASSY-2", "IMEI", 850000, "B"),
        ("5G NR test set", "Keysight UXM 5G E7515B", "LN-ASSY-2", "RFCAL", 18900000, "A"),
        ("Check-weigher", "Mettler-Toledo C33 PlusLine", "LN-PACK-1", "WEIGH", 2200000, "B"),
        ("Label print & apply", "Zebra ZE511 print engine", "LN-PACK-1", "LABEL", 1450000, "B"),
    ], start=1):
        db.add(Asset(id=f"AST-{i:04d}", code=f"EQ{i:04d}", name=name, model=model,
                     plant_id="PL-NOI", line_id=line_id, op_code=op_code, capex=capex,
                     criticality=crit, last_service_at=now - timedelta(days=rng.randint(3, 60)),
                     next_service_at=now + timedelta(days=rng.randint(-5, 40))))
    db.flush()

    # ---- opening stock ----------------------------------------------------
    lot_no = 0
    for item in db.query(Item).filter(Item.item_type.in_(["RM", "SFG"])).all():
        lot_no += 1
        qty = rng.randint(6000, 40000) if item.item_type == "RM" else rng.randint(800, 4000)
        lot = Lot(code=f"L{now:%y%m}{lot_no:05d}", item_id=item.id,
                  warehouse_id="WH-NOI-RM" if item.item_type == "RM" else "WH-NOI-WIP",
                  plant_id="PL-NOI", qty=qty, original_qty=qty,
                  supplier_id=item.primary_supplier_id, supplier_lot=f"SL{rng.randint(10000, 999999)}",
                  received_at=now - timedelta(days=rng.randint(2, 45)), unit_cost=item.std_cost)
        db.add(lot)
        db.add(StockMove(move_type="RECEIPT", item_id=item.id, lot_id=lot.id, qty=qty,
                         to_wh=lot.warehouse_id, ref_type="OPENING", user_id=users[7].id))
    db.flush()

    # ---- production history ----------------------------------------------
    wo_seq = 0
    unit_seq = 0
    assy_lines = ["LN-ASSY-1", "LN-ASSY-2", "LN-ASSY-3", "LN-ASSY-4"]
    pack_lines = ["LN-PACK-1", "LN-PACK-2"]
    routings = {r.item_id: r for r in db.query(Routing).all()}
    boms = {b.item_id: b for b in db.query(Bom).all()}
    dev_items = db.query(Item).filter(Item.item_type == "SFG").all()

    for day in range(-history_days, 1):
        day_start = (now + timedelta(days=day)).replace(hour=6, minute=0)
        for line_id in assy_lines + pack_lines:
            pool = dev_items if line_id in assy_lines else fg_items
            item = rng.choice([i for i in pool if routings.get(i.id)
                               and line_id in routings[i.id].allowed_lines] or pool)
            rt = routings.get(item.id)
            if not rt:
                continue
            wo_seq += 1
            qty = int(rt.standard_cph * rng.uniform(4, 9))
            status = "COMPLETED" if day < 0 else "IN_PROGRESS"
            good = int(qty * (1 if day < 0 else rng.uniform(0.2, 0.8)))
            scrap = int(good * abs(rng.gauss(0.006, 0.003)))
            rework = int(good * abs(rng.gauss(0.025, 0.01)))
            good -= scrap
            wo = WorkOrder(number=f"WO-26{wo_seq:05d}", item_id=item.id, plant_id="PL-NOI",
                           line_id=line_id, routing_id=rt.id,
                           bom_id=boms[item.id].id if item.id in boms else None,
                           wo_type="PACK" if item.item_type == "FG" else "ASSEMBLY",
                           qty=qty, good_qty=good, scrap_qty=scrap, rework_qty=rework,
                           status=status, planned_start=day_start,
                           planned_end=day_start + timedelta(hours=qty / rt.standard_cph),
                           actual_start=day_start, cph=rt.standard_cph,
                           actual_end=day_start + timedelta(hours=qty / rt.standard_cph)
                           if status == "COMPLETED" else None,
                           released_at=day_start - timedelta(hours=6), released_by=admin.id,
                           created_by=users[2].id, supervisor_id=users[3].id)
            db.add(wo)
            db.flush()
            ops = db.query(RoutingOp).filter(RoutingOp.routing_id == rt.id).order_by(RoutingOp.seq).all()
            for op in ops:
                woo = WorkOrderOp(wo_id=wo.id, seq=op.seq, op_code=op.op_code, name=op.name,
                                  work_center_id=op.work_center_id,
                                  station_id=f"ST-{line_id.replace('LN-', '')}-{op.seq:03d}",
                                  planned_qty=qty, good_qty=good, scrap_qty=scrap // max(1, len(ops)),
                                  rework_qty=rework // max(1, len(ops)),
                                  status="CONFIRMED" if status == "COMPLETED" else "RUNNING",
                                  setup_min=op.setup_min, cycle_sec=op.cycle_sec,
                                  actual_min=round(op.cycle_sec * good / 60, 1),
                                  serial_capture=op.serial_capture,
                                  inspection_code=op.inspection_code, spc_char=op.spc_char,
                                  milestone=op.milestone)
                db.add(woo)
                db.flush()
                if day >= -7:
                    db.add(Confirmation(wo_id=wo.id, wo_op_id=woo.id, line_id=line_id,
                                        station_id=woo.station_id,
                                        at=day_start + timedelta(hours=2), shift="A",
                                        good_qty=good, scrap_qty=woo.scrap_qty,
                                        rework_qty=woo.rework_qty,
                                        duration_min=woo.actual_min,
                                        operator_id=rng.choice(operators).id))
            # defect records
            for _ in range(rng.randint(1, 3)):
                dc = rng.choice(DEFECTS)
                db.add(UnitDefect(wo_id=wo.id, line_id=line_id,
                                  at=day_start + timedelta(hours=rng.randint(1, 8)),
                                  op_code=dc[4], defect_code=dc[0], severity=dc[3],
                                  qty=max(1, rework // rng.randint(2, 5)),
                                  detected_by=rng.choice(operators).id))
            # OEE hours
            hours = min(16, max(3, int(qty / rt.standard_cph * 1.2)))
            for h in range(hours):
                at = day_start + timedelta(hours=h)
                if at > now:
                    break
                down = max(0, int(rng.gauss(7, 5)))
                run = 60 - down
                perf = min(1.02, max(0.7, rng.gauss(0.96, 0.035)))
                produced = int(rt.standard_cph * run / 60 * perf)
                q = min(1.0, max(0.93, rng.gauss(0.988, 0.007)))
                db.add(OeeHour(line_id=line_id, plant_id="PL-NOI", at=at,
                               hour_key=f"{at:%Y-%m-%dT%H}", shift=shift_of(at), wo_id=wo.id,
                               planned_min=60, down_min=down, run_min=run,
                               produced_qty=produced, good_qty=int(produced * q),
                               scrap_qty=produced - int(produced * q),
                               ideal_cph=rt.standard_cph))
            for _ in range(rng.randint(1, 4)):
                reason = rng.choice(DOWNTIME)
                at = day_start + timedelta(minutes=rng.randint(0, hours * 60))
                mins = rng.randint(5, 45)
                db.add(DowntimeEvent(line_id=line_id, plant_id="PL-NOI", reason_code=reason[0],
                                     start_at=at, end_at=at + timedelta(minutes=mins),
                                     minutes=mins, shift=shift_of(at), wo_id=wo.id,
                                     reported_by=rng.choice(operators).id))
            # OQA inspection on packing orders
            if item.item_type == "FG" and status == "COMPLETED":
                ap = aql_plan(good)
                major = max(0, int(rng.gauss(0.4, 0.9)))
                minor = max(0, int(rng.gauss(1.5, 1.6)))
                db.add(Inspection(number=f"INSP-26{wo_seq:05d}", plan_code="OQA", wo_id=wo.id,
                                  item_id=item.id, line_id=line_id, lot_size=good,
                                  sample_size=ap["sample_size"], code_letter=ap["code_letter"],
                                  ac_major=ap["ac_major"], ac_minor=ap["ac_minor"],
                                  major_defects=major, minor_defects=minor,
                                  verdict=verdict_for(ap, 0, major, minor),
                                  at=day_start + timedelta(hours=hours),
                                  inspector_id=users[6].id))
            # serialised units for the live window
            if day >= -2 and item.item_type == "SFG" and item.tac:
                pool_row = db.query(ImeiPool).filter(ImeiPool.tac == item.tac).first()
                alloc = ImeiAllocation(pool_id=pool_row.id, wo_id=wo.id, tac=item.tac,
                                       qty=qty * 2, serial_start=pool_row.allocated,
                                       serial_end=pool_row.allocated + qty * 2 - 1,
                                       allocated_by=admin.id)
                pool_row.allocated += qty * 2
                db.add(alloc)
                db.flush()
                for i in range(min(25, good)):
                    unit_seq += 1
                    u = Unit(serial_no=f"NX{unit_seq:08d}",
                             imei=build_imei(item.tac, alloc.serial_start + i * 2),
                             imei2=build_imei(item.tac, alloc.serial_start + i * 2 + 1),
                             item_id=item.id, wo_id=wo.id, line_id=line_id, plant_id="PL-NOI",
                             status="COMPLETE", current_op_seq=ops[-1].seq,
                             started_at=day_start + timedelta(minutes=i),
                             completed_at=day_start + timedelta(minutes=i + 95),
                             test_result="PASS", component_lots=[])
                    db.add(u)
                    db.flush()
                    for op in ops:
                        db.add(UnitEvent(unit_id=u.id, wo_id=wo.id, seq=op.seq,
                                         op_code=op.op_code,
                                         station_id=f"ST-{line_id.replace('LN-', '')}-{op.seq:03d}",
                                         at=u.started_at + timedelta(seconds=op.seq * 30),
                                         result="PASS",
                                         operator_id=None if op.is_auto else rng.choice(operators).id,
                                         cycle_sec=round(op.cycle_sec, 2)))
                pool_row.consumed += min(25, good) * 2
                alloc.consumed = min(25, good) * 2

    # ---- SPC subgroups ----------------------------------------------------
    for ch in db.query(InspectionChar).all():
        for line_id in ["LN-ASSY-1", "LN-ASSY-2"] if ch.op_code != "WEIGH" else ["LN-PACK-1"]:
            spread = (ch.usl - ch.lsl) / rng.uniform(7.6, 12.5)
            bias = rng.gauss(0, 0.035) * (ch.usl - ch.lsl)
            for d in range(-20, 1):
                for k in range(2):
                    at = now + timedelta(days=d, hours=6 + k * 6)
                    if at > now:
                        continue
                    values = [round(rng.gauss(ch.target + bias, spread), 3) for _ in range(5)]
                    mean = sum(values) / len(values)
                    var = sum((v - mean) ** 2 for v in values) / (len(values) - 1)
                    db.add(SpcSubgroup(char_code=ch.code, line_id=line_id, at=at, values=values,
                                       mean=round(mean, 4),
                                       range_val=round(max(values) - min(values), 4),
                                       stdev=round(var ** 0.5, 4), shift=shift_of(at)))

    # ---- quality & maintenance events ------------------------------------
    all_wos = db.query(WorkOrder).all()
    for i in range(12):
        wo = rng.choice(all_wos)
        dc = rng.choice(DEFECTS)
        raised = now - timedelta(days=rng.randint(1, history_days))
        db.add(Ncr(number=f"NCR-26{i + 1:04d}", raised_at=raised, raised_by=users[6].id,
                   source="IN_PROCESS", item_id=wo.item_id, wo_id=wo.id, line_id=wo.line_id,
                   defect_code=dc[0], severity=dc[3], qty_affected=rng.randint(20, 600),
                   description=f"{dc[1]} observed at {dc[4]}",
                   containment="Suspect lot segregated and re-inspected",
                   status=rng.choice(["OPEN", "DISPOSITION", "CLOSED"]),
                   cost_impact=rng.randint(20000, 400000)))
    for i, asset in enumerate(db.query(Asset).all(), start=1):
        for j in range(rng.randint(1, 3)):
            raised = now - timedelta(days=rng.randint(1, history_days))
            db.add(MaintOrder(number=f"MO-26{i * 10 + j:04d}", asset_id=asset.id,
                              order_type=rng.choice(["BREAKDOWN", "PREVENTIVE"]),
                              status="COMPLETED", raised_at=raised,
                              started_at=raised + timedelta(minutes=10),
                              completed_at=raised + timedelta(minutes=70),
                              duration_min=60, downtime_min=rng.randint(15, 90),
                              assigned_to=users[8].id, problem="Recorded during shift",
                              work_done="Component replaced and verified",
                              spares_cost=rng.randint(0, 40000), labour_cost=390))
    for i in range(6):
        at = now - timedelta(hours=rng.randint(1, 48))
        db.add(AndonCall(line_id=rng.choice(assy_lines), call_type=rng.choice(
            ["MATERIAL", "QUALITY", "MAINTENANCE"]), severity=rng.choice(["LOW", "MEDIUM", "HIGH"]),
            at=at, raised_by=rng.choice(operators).id,
            status="RESOLVED" if i > 1 else "RAISED",
            resolved_at=at + timedelta(minutes=20) if i > 1 else None,
            response_min=6 if i > 1 else None, resolution_min=20 if i > 1 else None,
            message="Raised from the station terminal"))

    # advance the document number series past everything generated above so
    # runtime numbering continues cleanly instead of colliding with history
    for code, used in [("WO", wo_seq), ("INSP", wo_seq), ("NCR", 12),
                       ("MO", db.query(MaintOrder).count() + 10)]:
        series = db.get(NumberSeries, code)
        if series:
            series.next_value = used + 1

    db.commit()
    return {
        "plants": db.query(Plant).count(), "users": db.query(User).count(),
        "items": db.query(Item).count(), "work_orders": db.query(WorkOrder).count(),
        "units": db.query(Unit).count(), "oee_hours": db.query(OeeHour).count(),
        "spc_subgroups": db.query(SpcSubgroup).count(),
    }


def main() -> None:  # pragma: no cover - CLI
    reset_database()
    with SessionLocal() as db:
        stats = seed(db)
    print("Seeded Nxtcell MES:", stats)


if __name__ == "__main__":  # pragma: no cover
    main()

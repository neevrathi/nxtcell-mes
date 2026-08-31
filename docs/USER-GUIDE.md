# User guide

## Signing in and switching role

The avatar at the top right opens the session panel. Pick any of the eleven roles to see
the system exactly as that person does — the navigation, the buttons and the permitted
actions all change, because access control is enforced on the command bus rather than
hidden in the menu.

| Role | What it can do | Permissions |
|---|---|---|
| System Administrator | Everything | 52 / 52 |
| Plant Manager | Full visibility, release and closure authority, lot release | 30 |
| Production Planner | MPS, work-order creation, sequencing, capacity board | 15 |
| Line Supervisor | Dispatch, confirmations, downtime, andon, first-line escalation | 24 |
| Line Operator | Station terminal only — scan, confirm, defects, call for help | 6 |
| Quality Engineer | Inspection, SPC, NCR/CAPA, hold authority | 18 |
| Quality Manager | Adds disposition, CAPA closure and finished-lot release | 25 |
| Stores / Warehouse | Receipt, put-away, line feeding, counts, dispatch | 10 |
| Maintenance Engineer | Assets, PM, breakdowns, spares | 8 |
| Integration / IT | ERP interfaces, API keys, regulatory uploads | 10 |
| Auditor | Read-only everywhere, including the audit trail | 14 |

`⌘K` / `Ctrl-K` opens the command palette — it searches screens, work orders, items,
lines, NCRs and IMEIs.

---

## Day in the life

### Planner — creating and releasing work

1. **Demand & MPS** shows the open order book, the weekly master schedule and, under
   *Order proposals*, the net requirement for every finished good
   (`open demand + safety stock − stock − work in progress`). *Create order* turns a
   proposal into a work order.
2. **Work orders → New work order** takes the routing, BOM and standard rate from the
   item master. The order starts in `PLANNED`.
3. **Release to line** runs the material-availability check first. If a component is
   short the release is refused and the shortfall is itemised; releasing anyway records a
   documented override against your user in the audit trail.
4. **Scheduling board → Optimise sequence** runs a nearest-neighbour pass over the
   changeover matrix weighted by due date and priority, shows the minutes saved per line,
   and reschedules the queue when you apply it.

### Supervisor — running the shift

**Live floor** is the line view: OEE for the shift, the loaded order and its progress,
every station and who is on it, hourly output, and the last 24 hours of downtime. Raise
an andon or record a stoppage from the header.

**Andon board** is the plant-wide version — one tile per line, colour-coded, with
acknowledge and resolve on the tile and response/resolution times measured for you.

### Operator — the station terminal

Pick a line and station. *Next unit* pulls the next item from the line buffer (or starts
one), and the terminal shows:

* the work instruction for that operation, with the controlling SOP and revision;
* the unit's serial, both IMEIs, model, colour and firmware;
* the measurement field when the operation carries an SPC characteristic, with the
  specification printed underneath.

**Pass** posts a unit event, an operation confirmation and — every fifth reading — an SPC
subgroup that appears immediately on the control chart. A reading outside specification
cannot be passed; the terminal offers to record it as a failure instead.

**Fail** asks for the defect code and disposition (repair cell or scrap), writes the
defect against the unit and routes it.

### Quality — from defect to closed CAPA

1. **Inspections & AQL** — record an inspection and the sample size, code letter and
   accept numbers are computed from the lot size per ANSI/ASQ Z1.4 level II. The verdict
   follows the accept numbers, not an opinion.
2. **Non-conformance** — raising an NCR against a running order automatically places that
   order on hold. The Pareto and category charts sit above the register.
3. **Disposition** requires an electronic signature: the meaning of the signature is
   shown, the signer is bound to the record, and the audit entry carries the signature id.
4. **CAPA / 8D** — a board across Analysis → Implementation → Verification → Closed. The
   drawer lays out D1–D8 with the action plan; closure needs a documented root cause and a
   second signature.
5. **SPC & capability** — X̄ and R charts with control limits from R̄/d₂, specification
   limits, Nelson rule violations, a capability table across every characteristic and line,
   and a histogram against specification.

### Stores — material flow

**Inventory** carries stock by item, by lot and by movement, plus a recomputed ABC
classification compared against the item master. **Line feeding** is the kanban board —
fill level per bin with one-click replenishment. **Cycle counting** posts variances
straight to stock. **Goods receipt** shows GRNs with incoming inspection results and the
purchase-order book.

### Serialisation and traceability

**Track & trace** takes an IMEI, serial, carton or pallet code and returns the whole
story: the unit's identifiers and work order, every operation with station, operator,
cycle time and measurement, its defects, the carton, pallet and shipment it left in, and
the component lots that went into it with supplier, supplier lot and GRN.

*Forward trace this lot* inverts the question — given a component lot, which units, work
orders, cartons and customers are affected. *Recall simulation* scopes the containment,
estimates the cost and can raise the covering NCR.

**IMEI & TAC** manages the GSMA pools: capacity, allocated, consumed and voided per TAC,
allocation blocks per work order, and a reconciliation table that answers the question a
DoT or GSMA audit actually asks — every allocated IMEI accounted for.

### Maintenance

Asset register with MTBF and MTTR computed from the hours the equipment was actually
scheduled to run, downtime ranked by asset, preventive plans with compliance, breakdown
orders through assigned → in progress → completed, a calibration register and spares with
reorder points.

---

## Reading the numbers

* **OEE** = availability × performance × quality, from hourly records per line.
  Availability is run time over planned production time; performance is produced against
  the ideal rate for the run time; quality is good over produced.
* **First pass yield** is measured per unit at the order level — units through every
  operation without rework or scrap, over units started. It is deliberately *not* the
  product of per-operation confirmations, which would double-count.
* **DPMO** uses twelve defect opportunities per unit; the sigma level is derived from it.
* **Cpk** uses σ̂ = R̄/d₂ (within-subgroup); **Ppk** uses the overall standard deviation.
* **Cost of poor quality** adds internal failure (scrap, rework, NCR handling), external
  failure (customer credits) and appraisal, expressed against dispatched value.

## Keeping or clearing your changes

Everything you do is journalled and replayed on the next load, so the plant remembers
your work orders, confirmations, NCRs and signatures. **Administration → System & data →
Reset demo data** clears the journal and rebuilds the original plant.

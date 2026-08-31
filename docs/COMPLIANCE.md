# Compliance & controls

Nxtcell MES is a record-keeping system for a regulated product: handsets carry BIS CRS
registration, TEC MTCTE approval, GSMA type allocation codes and a DoT obligation to
report every manufactured IMEI. The controls below are what make the records defensible.

## Audit trail

Every state change is a named command, and every command writes one audit record:

| Field | Content |
|---|---|
| `seq`, `at` | Monotonic sequence and timestamp |
| `userId`, `userName`, `plantId` | Who, and in which plant context |
| `command` | `wo.release`, `ncr.disposition`, `lot.release`, … |
| `entity`, `entityId` | The record affected |
| `summary` | A human-readable sentence, not a diff dump |
| `before`, `after` | Field-level snapshots for changed values |
| `signatureId` | Set when the action carried an electronic signature |
| `source`, `ip` | UI, terminal, PLC, ERP or replay, and origin address |
| `hash` | Content hash over command, user, timestamp and payload |

Records are append-only. There is no command that edits or deletes one, and the retention
period is configuration (`mes.audit.retentionDays`, default 2,555 days ≈ 7 years).

**Administration → Audit trail** exposes the full register with filters by command, user,
entity and source, a record drawer showing before/after, and a CSV extract.

## Electronic signatures

Eight actions require a signature. Each captures the signer's identity, their role, the
**meaning** of the signature, an optional comment and a hash bound to the record —
the components 21 CFR Part 11 §11.50 asks for, with §11.200's two-component entry
represented by the credential prompt.

| Action | Meaning of signature |
|---|---|
| `ncr.disposition` | Disposition of non-conforming product |
| `lot.release` | Release of finished lot to saleable stock |
| `capa.close` | Closure of corrective / preventive action |
| `bom.approve` | Approval of engineering change to bill of material |
| `wo.close` | Technical closure of work order |
| `imei.void` | Voiding of allocated IMEI |
| `hold.release` | Release of quality hold |
| `deviation.approve` | Approval of production deviation |

Signatures are listed separately under **Audit trail → Electronic signatures** and are
joined to their audit record by id.

## Access control

Eleven roles, fifty-two permissions, enforced at the command bus in the client and as a
FastAPI dependency on the server — never only in the navigation. A role that cannot see
a screen also cannot call the operation behind it.

The `AUDITOR` role demonstrates the separation: read access everywhere including the audit
trail, and no write permission anywhere.

## ISO 9001:2015 mapping

| Clause | Where it lives |
|---|---|
| 7.1.5 Monitoring and measuring resources | Calibration register; tool life; gauge R&R on characteristics |
| 7.2 Competence | Skills matrix, training records, certification expiry |
| 7.5 Documented information | SOP register with revision, effective date and next review; work instructions surfaced at the station |
| 8.1 Operational planning | Master schedule, finite-capacity board, work-order release gate |
| 8.4 Externally provided processes | Approved vendor list, incoming inspection, supplier scorecard |
| 8.5.1 Production control | Routings, station terminals, confirmations, parameter capture |
| 8.5.2 Identification and traceability | Serialisation, aggregation, forward and backward genealogy |
| 8.6 Release of products | OQA audit against AQL; signed lot release |
| 8.7 Control of nonconforming outputs | Hold, NCR, MRB disposition, rework routing |
| 9.1 Monitoring and measurement | OEE, FPY, DPMO, SPC, KPI scorecard |
| 10.2 Nonconformity and corrective action | CAPA on the 8D discipline with effectiveness verification |

## Indian regulatory obligations

| Obligation | Support in the system |
|---|---|
| **GSMA TAC** | TAC registry per model with approval date and reference; pools sized to the allocated block |
| **DoT ICDR / Device Setu** | Every manufactured IMEI exportable in the upload format; reconciliation proves allocated = consumed + voided + unconsumed |
| **BIS CRS** | Registration number held on the item master and printed on the retail label |
| **TEC MTCTE** | Certificate number on the item master |
| **GS1 India** | Company prefix in configuration; EAN-13 for retail packs, GS1-128 SSCC for cartons and pallets |
| **e-Way bill / GST** | GSTIN per plant, e-Way bill and invoice numbers on receipts and shipments |

## Data integrity (ALCOA+)

| Principle | How it holds |
|---|---|
| Attributable | Every record carries the user and, at the terminal, the station |
| Legible | Human-readable summaries alongside structured before/after |
| Contemporaneous | Timestamps are set by the engine at dispatch, not by the client form |
| Original | The journal keeps the command as issued; the audit trail keeps the effect |
| Accurate | Validators refuse impossible states; reversals are recorded, never erased |
| Complete | Reversed confirmations remain visible with their reversal reason |
| Consistent | One state machine, enforced in one place, on both implementations |
| Enduring | Retention configured in days; export to CSV for archival |
| Available | Audit, signatures and traceability are queryable by any auditor role |

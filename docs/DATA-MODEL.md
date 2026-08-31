# Data model

The browser engine and the server use the same entity set. The browser calls them
collections, the server calls them tables; the fields and semantics match.

## Platform

| Entity | Purpose |
|---|---|
| `plants` | Legal entity, site, GSTIN, certifications, capacity |
| `users` | People, roles, plant, shift, certifications, MFA |
| `roles` | Eleven role definitions with permission grants |
| `shifts` | A/B/C with start, duration and break |
| `settings` | Typed configuration with group, label and help |
| `numberSeries` | Document numbering patterns per document type |
| `auditLog` | Immutable record of every state change |
| `eSignatures` | Signed actions with meaning, signer and hash |
| `sops`, `trainingRecords`, `skills`, `operatorSkills` | Document control and competence |

## Master data

`items` · `itemGroups` · `uoms` · `boms` / `bomLines` · `bomSubstitutes` ·
`routings` / `routingOps` · `workCenters` · `lines` · `stations` · `tools` ·
`changeovers` · `suppliers` · `customers` · `approvedVendorList` ·
`defectCodes` · `downtimeReasons` · `scrapReasons` · `inspectionPlans` ·
`inspectionChars` · `testPrograms` · `kpiTargets`

The product structure is three levels deep:

```
FG-NX-ROXPRO            retail pack
└── SF-ROXPRO-DEV       assembled device
    ├── SF-ROXPRO-PCBA  populated main board
    │   ├── RM-ROXPRO-PCB, -SOC, -MEM, -PMIC, -RFPA, -SHLD
    │   └── passives, connectors, MEMS microphones, solder paste
    ├── RM-ROXPRO-LCD, -BAT, -HSG, -SPK, -FPC, -CAMR, -CAMF
    └── screws, adhesive frame, SIM tray, vibration motor, fingerprint sensor
```

## Planning

`salesOrders` / `salesOrderLines` · `forecasts` · `mps` · `workOrders` /
`workOrderOps` · `reservations` · `capacityProfiles`

Work-order state machine:

```
PLANNED ──► FIRM_PLANNED ──► RELEASED ──► IN_PROGRESS ──► COMPLETED ──► CLOSED
   │              │              │             │
   └──────────────┴──────────────┴─► CANCELLED └─► ON_HOLD ─► (RELEASED | IN_PROGRESS)
```

Transitions are enforced in one place (`MES.planning.STATUS_FLOW` /
`services/workorders.STATUS_FLOW`) and every transition writes an audit record.

## Execution

`confirmations` · `laborEntries` · `shiftLogs` · `units` · `unitEvents` ·
`unitDefects` · `reworkOrders` · `holds` · `downtimeEvents` · `oeeHours` ·
`andonCalls` · `machineSignals` · `energyReadings`

A confirmation carries good, scrap and rework quantities against one operation. Only the
**milestone** operation of a routing rolls up into the work-order header, which is what
stops a thirteen-operation routing from counting one unit thirteen times.

## Serialisation

`tacs` · `imeiPools` · `imeiAllocations` · `cartons` · `pallets` · `aggregations` ·
`labelTemplates` · `labelPrints` · `shipments` / `shipmentLines`

* IMEI = 8-digit GSMA TAC + 6-digit serial + Luhn check digit.
* Dual-SIM models consume two IMEIs per device; the pool knows.
* `aggregations` is a parent/child edge table, so unit → carton → pallet → shipment is a
  graph walk in either direction.
* `units.bomLotIds` links each unit to the component lots consumed, which is the backward
  half of genealogy.

## Materials

`warehouses` · `locations` · `lots` · `stockMoves` · `grns` / `grnLines` ·
`purchaseOrders` / `purchaseOrderLines` · `pickLists` / `pickListLines` ·
`kanbanCards` · `cycleCounts` / `cycleCountLines` · `issues`

`lots` are the source of truth for stock; balances are summed from them, so a lot can be
held, released, transferred or adjusted without a separate balance table drifting.

## Quality

`inspections` / `inspectionResults` · `spcSubgroups` · `ncrs` · `mrb` · `capas` /
`capaActions` · `deviations` · `calibrations` · `complaints`

## Maintenance

`assets` · `pmPlans` · `maintOrders` / `maintTasks` · `spares` / `spareIssues`

## Integration

`erpMessages` · `interfaceLogs` · `exportJobs` · `apiKeys`

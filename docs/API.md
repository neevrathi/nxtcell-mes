# API reference

Base path `/api/v1`. Bearer JWT on every route except `/health` and `/api/v1/auth/login`.

Interactive documentation is served at `/docs` (Swagger UI) and `/redoc`.

```bash
curl -X POST localhost:8000/api/v1/auth/login \
  -H "content-type: application/json" \
  -d '{"username":"neev.rathi","password":"Nxtcell@2026"}'
```

## Auth

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/auth/login` | Login |
| `GET` | `/api/v1/auth/roles` | Roles |
| `GET` | `/api/v1/auth/session` | Session Info |
| `GET` | `/health` | Health |

## Master Data

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/master/boms/{bom_id}/approve` | Approve Bom |
| `GET` | `/api/v1/master/items` | Items |
| `POST` | `/api/v1/master/items` | Create Item |
| `GET` | `/api/v1/master/items/{item_id}/bom` | Item Bom |
| `GET` | `/api/v1/master/lines` | Lines |
| `GET` | `/api/v1/master/plants` | Plants |
| `GET` | `/api/v1/master/routings/{item_id}` | Item Routing |
| `GET` | `/api/v1/master/stations` | Stations |
| `GET` | `/api/v1/master/suppliers` | Suppliers |
| `GET` | `/api/v1/master/work-centers` | Work Centers |

## Production

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/production/andon` | Andon List |
| `POST` | `/api/v1/production/andon` | Andon Raise |
| `POST` | `/api/v1/production/andon/{call_id}/resolve` | Andon Resolve |
| `POST` | `/api/v1/production/confirmations/{cfm_id}/reverse` | Reverse |
| `POST` | `/api/v1/production/downtime` | Post Downtime |
| `POST` | `/api/v1/production/operations/{op_id}/confirm` | Confirm |
| `POST` | `/api/v1/production/units/{unit_id}/record` | Record Unit |
| `GET` | `/api/v1/production/work-orders` | List Work Orders |
| `POST` | `/api/v1/production/work-orders` | Create Work Order |
| `GET` | `/api/v1/production/work-orders/{wo_id}` | Get Work Order |
| `POST` | `/api/v1/production/work-orders/{wo_id}/close` | Close |
| `POST` | `/api/v1/production/work-orders/{wo_id}/hold` | Hold |
| `GET` | `/api/v1/production/work-orders/{wo_id}/material-check` | Material Check |
| `POST` | `/api/v1/production/work-orders/{wo_id}/release` | Release |
| `POST` | `/api/v1/production/work-orders/{wo_id}/resume` | Resume |
| `POST` | `/api/v1/production/work-orders/{wo_id}/start` | Start |

## Quality

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/quality/aql-plan` | Aql Plan |
| `GET` | `/api/v1/quality/capas` | Capas |
| `POST` | `/api/v1/quality/capas` | Open Capa |
| `POST` | `/api/v1/quality/capas/{capa_id}/close` | Close Capa |
| `GET` | `/api/v1/quality/inspections` | Inspections |
| `POST` | `/api/v1/quality/inspections` | Record Inspection |
| `GET` | `/api/v1/quality/metrics` | Metrics |
| `GET` | `/api/v1/quality/ncrs` | Ncrs |
| `POST` | `/api/v1/quality/ncrs` | Create Ncr |
| `POST` | `/api/v1/quality/ncrs/{ncr_id}/disposition` | Disposition |
| `POST` | `/api/v1/quality/spc` | Add Subgroup |
| `GET` | `/api/v1/quality/spc/{char_code}` | Spc |

## Materials

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/materials/lots` | Lots |
| `POST` | `/api/v1/materials/lots/{lot_id}/adjust` | Adjust |
| `POST` | `/api/v1/materials/lots/{lot_id}/hold` | Hold Lot |
| `POST` | `/api/v1/materials/lots/{lot_id}/release` | Release Lot |
| `GET` | `/api/v1/materials/moves` | Moves |
| `GET` | `/api/v1/materials/shortages` | Shortages |
| `GET` | `/api/v1/materials/valuation` | Valuation |

## Serialisation

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/serial/aggregate` | Aggregate |
| `POST` | `/api/v1/serial/allocations` | Allocate |
| `POST` | `/api/v1/serial/allocations/{alloc_id}/void` | Void |
| `GET` | `/api/v1/serial/export/icdr` | Export Icdr |
| `GET` | `/api/v1/serial/pools` | Pools |
| `GET` | `/api/v1/serial/reconcile` | Reconcile |
| `GET` | `/api/v1/serial/trace` | Trace |
| `GET` | `/api/v1/serial/validate` | Validate |

## Analytics

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/analytics/downtime` | Downtime |
| `GET` | `/api/v1/analytics/oee` | Oee |
| `GET` | `/api/v1/analytics/oee/by-day` | Oee By Day |
| `GET` | `/api/v1/analytics/oee/by-line` | Oee By Line |
| `GET` | `/api/v1/analytics/snapshot` | Snapshot |
| `GET` | `/api/v1/audit` | Audit |
| `GET` | `/api/v1/audit/signatures` | Signatures |

**64 operations across 58 paths.**

## Errors

| Status | Meaning |
|---|---|
| `401` | Missing, invalid or expired bearer token |
| `403` | Authenticated, but the role lacks the permission the route declares |
| `404` | Record not found |
| `409` | A business rule refused the operation — the body carries `{message, code, detail}` |
| `422` | Request body failed schema validation |

A refused release is the interesting one: it returns `409` with
`code: "MATERIAL_SHORT"` and a `detail` listing every short component, so the caller can
show the shortfall and decide whether to override.

## Signed operations

Eight operations bind an electronic signature to the record and return its id. The
signature captures signer, role, meaning, comment and a hash, and the audit entry
references it.

`wo.close` · `hold.release` · `ncr.disposition` · `capa.close` · `lot.release` ·
`bom.approve` · `imei.void` · `deviation.approve`


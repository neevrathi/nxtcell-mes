# Architecture

## Two implementations, one domain

Nxtcell MES ships as two runnable systems that share a domain model:

```
                     ┌──────────────────────────────────────────┐
                     │            Domain model                  │
                     │  items · BOM · routing · work order ·    │
                     │  unit · lot · inspection · NCR · asset   │
                     │  state machines · permissions · audit    │
                     └──────────────────────────────────────────┘
                             │                        │
        ┌────────────────────┘                        └─────────────────────┐
        ▼                                                                    ▼
┌────────────────────────────┐                         ┌──────────────────────────────┐
│  app/  — browser engine    │                         │  server/ — FastAPI service   │
│  · deterministic seed      │                         │  · SQLAlchemy 2.0 · Postgres │
│  · command bus + journal   │                         │  · JWT auth, RBAC dependency │
│  · 45 screens, SVG charts  │                         │  · 58 REST endpoints         │
│  · single HTML file        │                         │  · OpenAPI at /docs          │
└────────────────────────────┘                         └──────────────────────────────┘
```

The permission strings, role grants, state machines, AQL tables, SPC constants and
signature meanings are identical on both sides. A screen that renders for a role also
authorises on the server; a work order that cannot be released in the browser cannot be
released through the API either.

## The command bus

Nothing writes to the store directly. Every state change goes through
`Engine.dispatch(name, payload)`:

1. **Permission check** — the command declares a permission; RBAC decides.
2. **Electronic signature** — eight commands declare `sign`, which captures the signer,
   the meaning of the signature and a hash bound to the record.
3. **Handler** — a pure-ish function over the document store that enforces the business
   rule and the state machine. It returns before/after snapshots.
4. **Audit** — an immutable record: sequence, timestamp, user, command, entity, summary,
   before, after, signature reference, source, IP and a content hash.
5. **Journal** — the command is appended to a durable event journal.
6. **Notify** — subscribers re-render.

```js
Engine.register('wo.release', {
  perm: 'plan.wo.release',
  fn(payload, ctx) {
    const wo = DB.get('workOrders', payload.id);
    req(MES.planning.canTransition(wo.status, 'RELEASED'), `Cannot release from ${wo.status}`);
    const check = INV.checkWorkOrder(wo.id);
    if (!check.ok && !payload.force) throw materialShortage(check);
    ...
  }
});
```

The server expresses the same rule in `server/app/services/workorders.py`.

## Deterministic world, event-sourced changes

The reference plant is generated at boot from one integer seed and a stored epoch:
master data, 90 days of production, quality, maintenance and logistics history — around
90,000 records in roughly 600 ms. Because generation is deterministic, only *your*
changes need to persist: the journal holds them as commands and replays them on load.

Consequences worth having:

* State rebuilds byte-for-byte from a few kilobytes, so nothing depends on a large
  client-side database or a storage quota.
* Every session sees the same factory, so screenshots, tests and demos are comparable.
* Replay is a first-class test: `tests/run-domain.js` rebuilds the world, replays the
  journal and asserts the resulting state is identical.

## Client layers

```
core/     util (RNG, dates, stats, Luhn/EAN)  ·  db (collections, lazy indexes,
          number series)  ·  rbac (permissions, roles, signatures)  ·  engine
          (command bus, journal, audit, event bus)
seed/     org · items · resources · BOM & routing · quality master · supply ·
          production history · quality & maintenance history · logistics
domain/   inventory · planning · execution · serialisation · quality ·
          maintenance · analytics · commands (the registry of every write)
ui/       charts (SVG kit) · components · grid · app shell & router · 45 views
```

Views are pure functions from state to HTML strings; interaction happens through
delegated `data-action` handlers that dispatch commands. There is no framework and no
build step — the bundler concatenates the manifest into one file.

## Server layers

```
core/     config · db (engine, session) · security (bcrypt, JWT) · rbac
models/   47 SQLAlchemy tables mirroring the client collections
services/ common (numbering, audit, signature) · inventory · workorders ·
          quality · serial · analytics
api/      auth · master · production · quality · materials · serialisation ·
          analytics — 58 endpoints behind a permission dependency
```

`require("plan.wo.release")` is a FastAPI dependency, so authorisation is declared on the
route and cannot be forgotten in a handler.

## Data volumes in the reference plant

| Collection | Rows |
|---|---|
| unit events | ~21,000 |
| work-order operations | ~10,400 |
| SPC subgroups | ~8,900 |
| confirmations | ~7,300 |
| hourly OEE records | ~5,500 |
| audit records | ~3,400 |
| downtime events | ~2,100 |
| serialised units | 2,200 |
| work orders | ~1,060 |
| **total** | **~93,000** |

---

## Multi-user architecture (v5)

The single-user browser engine described above is now one of three places the
*same* domain code runs. `server-node/` loads `app/src/{core,domain,seed}` into
a Node `vm` context, which makes the server an authoritative replica rather than
a reimplementation.

```
app/src/core     util · db · rbac · engine · net      ← shared, no DOM
app/src/domain   inventory · planning · execution · serialization ·
                 quality · maintenance · analytics · commands
app/src/seed     the deterministic world generator
        │
        ├── browser  → app/src/ui (46 screens)   optimistic replica
        └── node     → server-node/src/world.js  authoritative replica
```

Layers added on the server side only:

| Module | Responsibility |
| --- | --- |
| `world.js` | loads the shared domain code into a sandbox; applies one command |
| `store.js` | the authoritative world, the single write queue, reset / backup / restore / compaction |
| `db.js` | one narrow interface over PostgreSQL and SQLite |
| `auth.js` | scrypt passwords, opaque revocable sessions, API keys, lockout |
| `hub.js` | connection registry, presence, the live commit broadcast |
| `ws.js` | a dependency-free RFC 6455 implementation |
| `http.js` | router, body parsing, static serving with ETag + gzip, CSP |
| `routes/` | auth and bootstrap, the admin console API, the read-only data API |

Client side, `core/net.js` is the only new module in the critical path. It
detects whether a server is present; if not, every other module behaves exactly
as it did in the standalone build. That is why `dist/nxtcell-mes.html` remains a
single file that works offline from a file:// URL.

The ordering guarantees, the digest scheme and the rebuild protocol are in
`CONCURRENCY.md`.

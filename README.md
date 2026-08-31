# Nxtcell MES

Manufacturing Execution System for **Nxtcell Mobility India Private Limited** —
handset assembly at the Noida CKD/SKD plant, with the Faridabad central
warehouse and repair cell as a second site.

Full MES scope: master data, planning and finite-capacity scheduling,
shop-floor execution and station terminals, IMEI/GS1 serialisation and
genealogy, materials and warehouse, quality (AQL, SPC, NCR, CAPA), maintenance,
OEE and analytics — with role-based access, an immutable audit trail,
electronic signatures, and **real multi-user concurrency**.

**Live:** <https://nxtcell-mes.onrender.com> — sign in as `USR-002`. The
password is the `BOOTSTRAP_PASSWORD` repository secret; every seeded account
is manageable from **Administration → Server console → Accounts**.

> The instance runs on Render's free tier, so it sleeps after 15 minutes of
> inactivity and takes about a minute to wake. State lives in PostgreSQL and
> survives sleeping, restarts and redeploys.

---

## What is in the box

| | |
|---|---|
| **`app/`** | The MES client — 46 screens over its own in-browser domain engine, command bus and event journal. No framework, no build step beyond concatenation, no runtime dependency. |
| **`server-node/`** | The authoritative multi-user server. Runs the *same* domain code as the browser inside a `vm` sandbox, orders every command, persists the journal to PostgreSQL or SQLite, and broadcasts over WebSocket. |
| **`server/`** | A FastAPI + SQLAlchemy reference implementation of the same domain model, for teams that want the REST server in Python. 58 endpoints, 47 tables, 27 tests. |
| **`build/`** | The bundler. Three targets: hosted, single-file standalone, artifact. |
| **`tests/`** | Domain assertions, headless route walk, UI interaction suite, accessibility audit, two-browser concurrency test, load probe. |
| **`docs/`** | Architecture, concurrency, data model, user guide, API, administration, accessibility, compliance, deployment. |

---

## Run it

```bash
npm install          # installs pg and builds the client bundle
npm start            # http://localhost:8080
```

Sign in as `USR-001` with `Nxtcell@2026`, or pick any of the eleven roles from
the chips on the sign-in screen. Open a second browser and sign in as someone
else — you will see each other's changes as they happen, and each other in the
presence list.

**Single-user, no server, no install:**

```bash
node build/build.js standalone && open dist/nxtcell-mes.html
```

One HTML file. It detects that there is no server and runs entirely offline
against a browser-local journal.

## Multi-user, and how it stays honest

The server never ships state — only an ordered stream of commands. Every browser
holds its own replica built from a seed plus that stream, so reads are instant
and writes are authoritative.

Determinism is the mechanism: the same commands in the same order from the same
seed produce byte-identical state everywhere. Every command carries a digest
that both sides compute with the same function, so a divergence is caught on the
command that caused it — not an hour later as an unexplained variance. When a
replica is provably behind the authoritative order, it rebuilds itself in about
a second and says so.

Measured, in `docs/CONCURRENCY.md`: two live browsers converge byte-identically
through simultaneous write bursts, disconnects and reconnects; 25 concurrent
users sustain **560 commands/s at 67 ms p95** on 55 MB of memory.

## Configure it without touching code

**Administration → Server console.** Rename and re-skin the product, switch whole
modules off, set password and signature policy, move the KPI targets, reset
passwords, revoke sessions, clear transactions, regenerate the whole plant from
a new seed, take and restore backups, compact the journal, issue API keys, wire
up webhooks, broadcast a notice to everyone online. Changes reach open browsers
in under a second. See `docs/ADMINISTRATION.md`.

## Deploy it

One Node process, 512 MB, PostgreSQL optional. `render.yaml`, `fly.toml`, a
multi-stage `Dockerfile` and GitHub Actions for CI and deploy are all in the
repository. Free-tier hosting that actually works for this shape of app is
covered in `docs/DEPLOYMENT.md`.

## Test it

```bash
npm test                 # 60 domain assertions + seed integrity
npm run test:ui          # 46 routes in headless Chromium + 24 UI workflows
npm run test:live        # accessibility audit + two-browser concurrency (needs the server running)
node tests/load.js       # concurrent-user load probe
cd server && pytest -q   # 27 API tests against the Python reference server
```

---

## The modules

**Planning** — demand and forecast, weekly master schedule, order proposals from
net requirements, a finite-capacity Gantt board with a changeover-matrix
sequence optimiser, and a material-availability gate that blocks release with an
auditable override.

**Shop floor** — live line board with OEE, andon and station state; the station
terminal an operator actually works on (scan, work instruction, measurement
capture, pass/fail, defect entry); downtime capture with a six-big-losses
waterfall; labour efficiency and shift logs.

**Serialisation** — GSMA TAC pools, IMEI allocation blocks with Luhn-valid
numbers, consumption reconciliation, unit → carton → pallet aggregation with GS1
SSCC, full forward and backward genealogy, recall scoping, and the DoT ICDR
(Device Setu) export.

**Materials** — lots and locations, goods receipt with incoming inspection,
ABC/XYZ analysis, kanban line feeding, cycle counting, dispatch with on-time
delivery.

**Quality** — ANSI/ASQ Z1.4 sampling computed from lot size, X̄–R control charts
with Nelson rules and Cp/Cpk/Ppk, defect Pareto and DPMO, NCR with MRB
disposition, CAPA on the 8D discipline, supplier scorecards and cost of poor
quality.

**Maintenance** — asset register with MTBF/MTTR from actual operating hours,
preventive plans and compliance, breakdown orders, calibration register, spares.

**Compliance** — every state change is a named command with a permission, an
immutable audit record carrying before/after values and a hash, and — for the
eight actions that warrant it — an electronic signature bound to the record with
its meaning. On the server the signer's password is re-verified before the
command is applied (21 CFR Part 11 §11.50 / §11.200 style, ISO 9001 clause 8.7).

## Accessibility

WCAG 2.1 AA is the target and it is machine-verified on every push: one `h1` per
screen with no skipped levels, landmarks, a skip link, an accessible name on
every interactive control on every screen, focus trapped in dialogs, full
keyboard operation with a shortcut sheet, live-region announcements when other
people change something. Users can set theme, high contrast, text size 90–150 %,
density, reduced motion and a shop-floor scale with 44 px touch targets. The
hosted build is an installable PWA with an offline shell. `docs/ACCESSIBILITY.md`.

---

## Design notes

The client is not a mock. Every write is a named command with a permission, a
validator, an audit record and an optional signature. Commands are appended to a
journal and replayed on load, so the full state rebuilds deterministically from
a few kilobytes — which is also how the test suite proves replay reproduces
state byte-for-byte, and how a browser and the server prove they agree.

The reference plant is generated from a single integer seed, so every deployment
sees the same factory: the same work orders, the same defects, the same SPC
drift. Regenerating it from a different seed in the server console gives a
completely different, equally coherent plant in about a second.

`docs/ARCHITECTURE.md` for the full picture; `docs/CONCURRENCY.md` for how
several people share it.

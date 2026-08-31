# Deployment

Nxtcell MES ships as one Node process. It serves the client bundle, holds the
authoritative world, runs the WebSocket command stream and exposes the REST API.
There is nothing else to run — no queue, no cache, no worker.

```
                     ┌──────────────────────────────────────┐
  browsers  ◄──WS───►│  node  server-node/src/index.js      │
  (replicas)  HTTP   │   • authoritative world (vm sandbox) │
                     │   • command bus + RBAC + signatures  │──► PostgreSQL
                     │   • static client bundle             │    or SQLite
                     └──────────────────────────────────────┘   (journal only)
```

---

## 0. The current deployment

| | |
| --- | --- |
| URL | <https://nxtcell-mes.onrender.com> |
| Host | Render web service `nxtcell-mes`, Singapore, free plan |
| Database | Render PostgreSQL `nxtcell-mes-db`, reached over the private network |
| Administrator | `USR-002` (Neev Rathi, System Administrator) |
| Passwords | the `BOOTSTRAP_PASSWORD` and `DEMO_PASSWORD` repository secrets |
| Demo role chips | off — switch them on in the server console under Modules |
| Deploy | GitHub Actions → **Provision Render** (`workflow_dispatch`) |

The free instance sleeps after 15 minutes idle and takes roughly a minute to
wake; the world then rebuilds in about nine seconds. Nothing is lost — state is
`{epoch, seed}` plus the command journal, both in PostgreSQL.

Render's free database is time-limited. When it lapses, create a free
PostgreSQL at [neon.tech](https://neon.tech) and change `DATABASE_URL` in the
Render dashboard; nothing else needs to change. Take a backup from the server
console first — it is a few kilobytes and restores the state exactly.

## 1. Requirements

* **Node 22.5 or newer** — the SQLite driver is built in from 22.5.
* **512 MB of memory.** The generated world holds ~90,000 records in about
  45–60 MB of heap; the rest is headroom.
* **A database is optional.** With no `DATABASE_URL` the server writes a SQLite
  file. Both hold only `{epoch, seed}` and the command journal — a few hundred
  kilobytes for a busy month, not the 90,000 records, which are regenerated
  deterministically at start-up in about a second.

## 2. Run it locally

```bash
npm install                 # also builds the client bundle
npm start                   # http://localhost:8080
```

Sign in with `USR-001` (or any user id, email or employee number shown on the
sign-in screen) and the password in `BOOTSTRAP_PASSWORD` — `Nxtcell@2026` until
you change it.

## 3. Configuration

Everything is an environment variable, so one image promotes through
environments without a rebuild.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | listen port |
| `HOST` | `0.0.0.0` | bind address |
| `DATABASE_URL` | — | PostgreSQL connection string. Unset ⇒ SQLite. |
| `SQLITE_PATH` | `server-node/data/mes.db` | SQLite file when no Postgres |
| `DATA_DIR` | — | parent directory for the SQLite file |
| `SESSION_SECRET` | random | **set this.** A generated secret means every restart signs everyone out. |
| `SESSION_TTL_HOURS` | `12` | session lifetime |
| `BOOTSTRAP_ADMIN` | `USR-001` | which seeded user gets the bootstrap password |
| `BOOTSTRAP_PASSWORD` | `Nxtcell@2026` | that user's initial password |
| `DEMO_PASSWORD` | `Nxtcell@2026` | initial password for every other seeded user |
| `RESET_ADMIN_PASSWORD` | `false` | break-glass. On start-up, resets the bootstrap administrator's password from `BOOTSTRAP_PASSWORD`, clears any lockout and revokes their sessions. Set it, restart once, then set it back to `false`. |
| `ALLOW_DEMO_LOGIN` | `true` | show the role picker on the sign-in screen. **Set to `false` for anything real.** |
| `WORLD_SEED` | `20260827` | integer seed for the generated plant |
| `TRUST_PROXY` | `true` | read the client IP from `x-forwarded-for` |
| `CORS_ORIGIN` | — | comma-separated origins, or `*`. Leave unset when the client is served from the same origin. |
| `RATE_MAX_WRITES` | `600` | commands per minute per connection |
| `RATE_MAX_LOGINS` | `20` | sign-in attempts per minute per IP |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |

Passwords are stored with scrypt (N=16384, r=8, p=1). Only the bootstrap
administrator is hashed during start-up; the other seeded accounts are filled in
by a background trickle and provisioned on demand at first sign-in, so a cold
start on a small instance is not held up by 62 deliberately slow hashes. Six
failed attempts lock an account for ten minutes. Session tokens are opaque, stored as SHA-256 digests
so a database dump cannot be replayed, and revocable from the server console.

## 4. Free hosting that actually works

The service needs a **long-lived process with WebSocket support**. That rules
out serverless platforms (Vercel, Netlify functions, Cloudflare Workers) — they
cannot hold the world in memory or keep a socket open.

### Recommended: Render web service + Neon Postgres

Both have a free tier that does not ask for a card.

1. **Database** — create a project at [neon.tech](https://neon.tech), copy the
   pooled connection string.
2. **Service** — push this repository to GitHub, then in Render choose
   **New → Blueprint** and select it. `render.yaml` describes the service.
3. Set `DATABASE_URL` to the Neon string and `BOOTSTRAP_PASSWORD` to something
   of your own. `SESSION_SECRET` is generated for you and stays stable.
4. Deploy. First boot takes about 40 s (install, bundle, generate the world);
   afterwards a restart is about 3 s.

Render's free instance sleeps after 15 minutes of inactivity and takes roughly
a minute to wake. State is safe — it lives in Neon.

### Alternatives

| Platform | Notes |
| --- | --- |
| **Fly.io** | `fly.toml` and the `Dockerfile` are included. A 1 GB volume at `/data` gives durable SQLite with no separate database. |
| **Koyeb** | Free web service; point it at the `Dockerfile`, add `DATABASE_URL`. |
| **Railway / Northflank** | Docker + managed Postgres; trial credit rather than a permanent free tier. |
| **Your own box** | `docker build -t nxtcell-mes . && docker run -p 8080:8080 -v mes:/data -e SESSION_SECRET=… nxtcell-mes` |

## 5. Docker

```bash
docker build -t nxtcell-mes .
docker run -d --name mes -p 8080:8080 \
  -v mes-data:/data \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  -e BOOTSTRAP_PASSWORD='choose-something' \
  -e ALLOW_DEMO_LOGIN=false \
  nxtcell-mes
```

The image is multi-stage, runs as a non-root user, and carries a health check
against `/api/health`.

## 6. Continuous delivery

`.github/workflows/ci.yml` builds every bundle and runs the full suite on each
push: seed and domain assertions, the route walk, the interaction suite, the
accessibility audit and the two-browser concurrency test.

`.github/workflows/deploy.yml` deploys only after CI passes. Add whichever
secret matches your platform — anything unset is skipped:

* `RENDER_DEPLOY_HOOK` — Render → service → Settings → Deploy Hook
* `FLY_API_TOKEN` — `fly tokens create deploy`

## 7. A custom domain

Every platform above terminates TLS for you.

* **Render** — Settings → Custom Domains → add `mes.example.com`, then create
  the `CNAME` it shows you at your DNS provider.
* **Fly** — `fly certs add mes.example.com`, then the `A`/`AAAA` records it
  prints.

No application change is needed: the client talks to whatever origin served it.

## 8. Day-two operations

Everything below is in the interface, under **Administration → Server console**.

| Task | Where |
| --- | --- |
| Rename the product, change colours, upload a logo | Identity |
| Switch whole modules off | Modules |
| Password rules, session length, signature policy | Security policy |
| Move the OEE / FPY / OTD targets | KPI targets |
| Reset passwords, disable or unlock accounts | Accounts |
| See who is signed in; revoke a session | Live sessions |
| Clear transactions, regenerate the plant, factory reset | Data & backups |
| Take, download, restore or import a backup | Data & backups |
| Compact the journal | Data & backups |
| Issue API keys for BI tools | API keys |
| Push commands to an ERP over HTTP | Webhooks |
| Broadcast a message to everyone online | System |

A backup is `{epoch, seed, journal, config}` — usually a few kilobytes, and it
reconstructs the state exactly. Take one before any reset; the console does that
for you automatically.

## 9. Health and monitoring

`GET /api/health` is unauthenticated and returns status, version, uptime,
sequence number, record count and open connections — point your platform's
health check at it.

`GET /api/stats` (signed in) adds memory, per-collection row counts, command
counters and rebuild counts.

Logs are single-line `key=value`, so `grep`, `jq` and every log shipper handle
them without configuration.

## 10. Before you call it production

- [ ] `SESSION_SECRET` set to a long random value
- [ ] `BOOTSTRAP_PASSWORD` changed, and changed again after first sign-in
- [ ] `ALLOW_DEMO_LOGIN=false`
- [ ] `DATABASE_URL` pointing at managed Postgres with backups
- [ ] A custom domain with TLS
- [ ] The health check wired to your platform
- [ ] Server console → Accounts: unused seeded users disabled
- [ ] A backup taken and downloaded off-platform

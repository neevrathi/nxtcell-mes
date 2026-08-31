# The server console

**Administration → Server console** (`/#/admin/console`). Requires
`adm.config.manage`; individual tabs additionally require `adm.user.manage`,
`adm.integration.manage` or `adm.audit.view`.

Everything here changes the deployment for **everyone**, immediately. Changes
reach open browsers over the same live channel that carries production
commands — no reload, no cache to clear. Every change is written to the
administrative log with who made it, from which address.

---

## Identity

White-labelling. Application name, legal entity, tagline, logo (a two-character
monogram or an image URL), two accent colours, tab icon, the notice on the
sign-in screen, a support address and a footer line.

The accents feed the CSS custom properties the whole interface is built on, so
changing them re-themes charts, badges, buttons and the sign-in screen together.

## Modules

One switch per functional area: planning, work orders, shop floor, station
terminal, serialisation, materials, quality, maintenance, analytics, master
data, administration. Switching one off removes its navigation group for
everyone.

Also here: live multi-user sync, presence, electronic signatures, exports,
kiosk mode as the default, high contrast as the default, reduced motion as the
default, and the installable app.

## Security policy

| Setting | Effect |
| --- | --- |
| Session length | hours before a token expires |
| Minimum password length, mixed-case requirement | enforced on every set and change |
| Failed attempts before lockout | ten-minute lock |
| Signature requires the password | when on, a signed command is refused unless the signer's password is re-verified **by the server** (21 CFR Part 11 §11.200) |
| Idle sign-out | minutes; `0` disables |
| Audit retention | days |
| Allow plant switching | hides the plant selector when off |

These are enforced server-side. Turning one off does not weaken the audit
trail, and the change is itself audited.

## KPI targets

OEE, first pass yield, on-time delivery, DPMO ceiling, cost of poor quality
ceiling, MTTR and the scrap ceiling. Every gauge, RAG colour and variance
figure across the analytics screens reads from here.

## Interface

Default theme and density, rows per page, landing screen, number format, and an
announcement banner (text plus information / warning / urgent styling) that
appears above the top bar for everyone.

Individual users can still set their own preferences under **Display &
accessibility**; these are the defaults for a browser that has none.

## Accounts

Every user with their credential state: online now, last sign-in, failed
attempts, locked, disabled, must-change-at-next-sign-in.

* **Reset password** — supply one, or have a strong one generated and shown
  once. Optionally force a change at next sign-in and sign the person out
  everywhere.
* **Disable / enable** — a disabled account cannot sign in and its sessions are
  revoked. You cannot disable your own account.
* **Unlock** — clears a lockout without changing the password.

Roles themselves come from the domain model and are managed under
**Users & roles**.

## Live sessions

Who is signed in right now, how many tabs each has open and which screen they
are on; and below that every unexpired token with its IP, client, sign-in time
and expiry. Revoke one session, or revoke all — everyone is signed out
immediately, including you.

## Data & backups

**Reset** has three scopes, and takes a backup automatically before any of them:

| Scope | What it discards | What it keeps |
| --- | --- | --- |
| Clear transactions | every command anyone has entered | the generated plant, configuration, accounts |
| Regenerate the plant | commands, and the world itself — a new seed and time anchor produce a different plant | configuration, accounts |
| Factory reset | the above, plus configuration, API keys, webhooks and all sessions | accounts |

Each requires typing `RESET`. Everyone connected is rebuilt onto the new state.

**Backups** are `{epoch, seed, journal, config}`, gzipped — usually a few
kilobytes, and they reconstruct the state exactly. Take, download, restore,
import from a file, or delete. Restoring takes a backup of the current state
first.

**Compaction** archives everything before the last *N* commands into a backup
and removes it, shortening start-up. State earlier than the cut-off is
genuinely gone, which is why the archive is taken first.

## API keys

Read access to every collection for BI tools and ERP polling.

```
GET /api/v1/collections
GET /api/v1/data/{collection}?limit=200&offset=0&sort=number&order=desc&status=RELEASED&q=A62
GET /api/v1/data/{collection}/{id}
GET /api/v1/kpi?plant=PL-NOI&days=7
GET /api/v1/commands
```

Any unrecognised query parameter is an equality filter on that field; `q` is a
full-text scan; `fields` projects columns. Authenticate with
`Authorization: Bearer mes_…` or `x-api-key`. The key is shown once, stored as a
SHA-256 digest, and its call count and last use are tracked.

## Webhooks

Push commands to an external system as they are accepted.

* **Events** — `*`, an exact command name (`ncr.create`), or a prefix
  (`wo.*`). The full command list is on the same screen.
* **Payload** — `{event, seq, at, user, plant, payload}`.
* **Signature** — `x-mes-signature: sha256=<HMAC-SHA256(body, secret)>`. The
  secret is shown once at creation.
* **Delivery** — fire-and-forget with an eight-second timeout; last status code,
  last delivery time and consecutive failure count are shown. A webhook can
  never delay or fail a command.

## Admin log

Configuration changes, resets, restores, password resets, key and webhook
management — who, what, when, from where. Separate from the production audit
trail, which records manufacturing actions and lives under
**Administration → Audit trail**.

## System

Runtime facts (Node version, storage engine, uptime, heap, connections, command
counters, rebuild count), a **broadcast** box that puts a notice in front of
everyone online, a **rebuild** button that regenerates the server's own replica
from the seed and journal as a consistency measure, and the full collection list
with each one's REST path.

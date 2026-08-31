# Multi-user concurrency

*How several people work in the same plant at the same time without stepping on
each other, and how a browser tab proves it is not silently out of date.*

---

## 1. The shape of the problem

Nxtcell MES holds a live model of a handset plant — around 90,000 records across
100 collections — and every screen queries it synchronously. That is what makes
the interface fast: a scheduling board that re-sequences 400 work orders does
not wait on a network round trip.

Shipping that state to each browser on every change would be hopeless. So the
system does the opposite: **it never ships state, only commands.**

## 2. One engine, three places it runs

`app/src/core` and `app/src/domain` are plain browser JavaScript with no DOM
dependency. The Node server loads those *exact same files* into a `vm` context
(`server-node/src/world.js`). There is no second implementation of a business
rule to drift out of step — the server and every browser evaluate identical
code.

That gives the property everything else rests on:

> The same commands, applied in the same order, from the same
> `{epoch, seed}`, produce byte-identical state everywhere.

Determinism is not an accident; it is designed for and enforced:

| Source of nondeterminism | How it is removed |
| --- | --- |
| `Math.random()` in the world generator | a seeded `mulberry32` PRNG (`util.js`) |
| `Date.now()` inside a handler | the command bus passes `ctx.at` from the envelope |
| Signature timestamps | `RBAC.sign(..., at)` takes the envelope time, so hashes match |
| Insertion order of surrogate ids | commands are applied in the server's total order |

## 3. Ordering

The server holds one authoritative world and a single write queue. A command
that arrives is:

1. authorised against the acting user's role (`RBAC.require`),
2. checked for an electronic signature if the command demands one — the
   password is re-verified server-side (21 CFR Part 11 §11.200),
3. timestamp-clamped to ±120 s of server time,
4. applied to the authoritative world,
5. appended to `mes_journal`, which assigns the **sequence number**,
6. broadcast to every connected client, in sequence order.

The journal sequence is the single total order in the system. Everything a
client believes is derived from it.

## 4. What a browser does

A write is applied locally the instant it is issued, so the UI stays
synchronous and the operator sees no lag. In parallel the command goes to the
server, and the client waits for it to come back on the stream.

Because a socket delivers commits in commit order, the stream *is* the
authoritative order. That makes divergence detectable without guesswork:

```
own command comes back first          → confirmed; apply queued peers; carry on
a peer's command arrives while ours   → the server ordered theirs first, so our
is still unconfirmed                    local order is provably wrong → rebuild
a peer command applies but the digest → the state differs → rebuild
does not match the server's
```

A **rebuild** re-fetches `{epoch, seed, journal}` and reconstructs the replica
from scratch. It takes roughly a second, is announced in the interface, and
loses nothing. It is not a failure mode — it is the honest response to a
provable divergence, chosen over letting two people quietly see different
numbers.

### The digest

Every command produces a fingerprint (`Engine.digestOf`) over the audit record
it wrote plus the total row count and the audit sequence. The server computes it
with the same function and sends it with the commit. A mismatch on any single
command is caught immediately rather than surfacing an hour later as an
unexplainable variance.

### The background audit

Every 45 seconds while idle, and on every tab focus, the client sends
`Engine.stateHash()` — per-collection row counts plus the last audit hash — and
the server compares it against its own. This catches anything the per-command
digest could not.

## 5. Reconnection

The WebSocket reconnects with exponential back-off. On `hello` the client sends
the last sequence it applied; the server replays everything after it. If the
client had unconfirmed writes when the connection dropped, it rebuilds instead
of catching up, because their position in the order is unknown.

Writes are blocked while disconnected and the interface says so. Queueing them
would mean guessing at an order the server has not agreed to.

## 6. Measured behaviour

`tests/concurrency.js` — two real Chromium browsers signed in as different
roles against one server:

```
PASS  both replicas start identical
PASS  presence sees both users
PASS  B received A's work order over the live stream
PASS  A received B's andon call
PASS  replicas identical after two-way traffic
PASS  both converge after a simultaneous burst (5 writes each, at once)
PASS  both reached the same sequence
PASS  server sequence matches the clients
PASS  supervisor is refused the admin API                       (HTTP 403)
PASS  a command outside the role is rejected by the server      (403 FORBIDDEN)
PASS  B caught up after reconnecting
PASS  replicas identical after catch-up
PASS  server confirms this replica matches
PASS  no console errors
```

`tests/load.js` — 25 signed-in users, 1,000 commands, PostgreSQL:

```
accepted            1000        rejected           0
throughput          560 commands/s
latency p50 / p95   43 ms / 67 ms      max 84 ms
server memory       55 MB       records held       97,981
PASS  every accepted command took exactly one sequence slot
PASS  no sequence number was issued twice
```

## 7. Deliberate limits

* **One writer process.** The total order comes from a single in-process queue.
  Horizontal scaling would need a shared sequencer — a Postgres advisory lock
  around the append, or a small leader election. The read path (every screen)
  is already fully distributed, because it runs in the browser.
* **Rebuilds under sustained contention.** Two people editing at the same
  instant costs one of them a one-second rebuild. At plant write rates this is
  rare; at thousands of writes per second it would not be the right design.
* **No offline writes.** By choice. See §5.
* **Journal growth.** Start-up replays the whole journal. At roughly 1 ms per
  100 commands this is unnoticeable for a long time; the server console offers
  compaction, which archives history to a backup before trimming.

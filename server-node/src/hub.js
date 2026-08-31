/* ==========================================================================
 * Nxtcell MES server — hub.js
 * Connection registry, presence and the live command feed. Every accepted
 * command is broadcast to every connected client in commit order, so all
 * replicas converge on the same total order.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const config = require('./config');
const log = require('./log');
const ws = require('./ws');
const auth = require('./auth');
const { Store, submit, journalSince } = require('./store');

const clients = new Map();  // clientId -> client
let counter = 0;

function newClientId() {
  counter += 1;
  return 'cl' + counter.toString(36) + crypto.randomBytes(3).toString('hex');
}

function userOf(userId) {
  return Store.world ? Store.world.MES.db.get('users', userId) : null;
}

function presenceList() {
  const byUser = new Map();
  for (const c of clients.values()) {
    if (!c.session) continue;
    const u = userOf(c.session.userId);
    if (!u) continue;
    let rec = byUser.get(u.id);
    if (!rec) {
      rec = {
        id: u.id, name: u.name, role: (u.roles || [])[0] || '',
        initials: (u.name || '?').split(/\s+/).map((s) => s[0]).slice(0, 2).join('').toUpperCase(),
        plantId: c.plantId, since: c.since, routes: [], tabs: 0, idle: true
      };
      byUser.set(u.id, rec);
    }
    rec.tabs += 1;
    rec.since = Math.min(rec.since, c.since);
    if (c.route && rec.routes.indexOf(c.route) < 0) rec.routes.push(c.route);
    if (Date.now() - c.lastSeen < 90000) rec.idle = false;
  }
  return Array.from(byUser.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function broadcast(msg, filter) {
  const text = JSON.stringify(msg);
  let n = 0;
  for (const c of clients.values()) {
    if (filter && !filter(c)) continue;
    if (c.conn.send(text)) n++;
  }
  return n;
}

let presenceTimer = null;
function schedulePresence() {
  if (presenceTimer) return;
  presenceTimer = setTimeout(() => {
    presenceTimer = null;
    const users = presenceList();
    broadcast({ type: 'presence', users, connections: clients.size });
  }, 250);
}

/* ------------------------------------------------------------- handlers -- */
async function handleMessage(client, msg) {
  if (!msg || typeof msg !== 'object') return;
  client.lastSeen = Date.now();

  switch (msg.type) {
    case 'hello': return onHello(client, msg);
    case 'ping': return client.conn.send({ type: 'pong', t: Date.now(), seq: Store.seq });
    case 'route':
      if (!client.session) return;
      client.route = String(msg.route || '').slice(0, 80);
      schedulePresence();
      return;
    case 'plant':
      if (!client.session) return;
      client.plantId = String(msg.plantId || '').slice(0, 24);
      await auth.touchSession(client.session.tokenHash, client.plantId);
      schedulePresence();
      return;
    case 'catchup': return onCatchup(client, msg);
    case 'cmd': return onCommand(client, msg);
    case 'check': return onCheck(client, msg);
    default: return;
  }
}

async function onHello(client, msg) {
  const session = await auth.resolveSession(msg.token);
  if (!session) {
    client.conn.send({ type: 'unauthorised' });
    client.conn.close(4401, 'Unauthorised');
    return;
  }
  client.session = session;
  client.plantId = msg.plantId || session.plantId;
  client.route = String(msg.route || '/').slice(0, 80);
  await auth.touchSession(session.tokenHash, client.plantId);

  const u = userOf(session.userId);
  client.conn.send({
    type: 'hello',
    clientId: client.id,
    userId: session.userId,
    userName: u ? u.name : session.userId,
    seq: Store.seq,
    serverTime: Date.now(),
    epoch: Store.epoch,
    seed: Store.seed,
    config: publicConfig(),
    presence: presenceList(),
    connections: clients.size
  });
  log.info('ws hello', { user: session.userId, clientId: client.id, clients: clients.size });
  schedulePresence();

  // Deliver anything committed while this client was away.
  if (Number(msg.seq) >= 0 && Number(msg.seq) < Store.seq) {
    await onCatchup(client, { seq: Number(msg.seq) });
  }
}

async function onCatchup(client, msg) {
  if (!client.session) return;
  const from = Number(msg.seq) || 0;
  const entries = await journalSince(from, 20000);
  client.conn.send({ type: 'catchup', from, to: Store.seq, entries });
}

async function onCommand(client, msg) {
  const rid = msg.rid;
  if (!client.session) {
    client.conn.send({ type: 'ack', rid, ok: false, code: 'UNAUTHORISED', message: 'Not signed in' });
    return;
  }
  if (!rateOk(client)) {
    client.conn.send({ type: 'ack', rid, ok: false, code: 'RATE_LIMIT', message: 'Too many commands — slow down' });
    return;
  }
  const env = msg.env || {};
  try {
    // Authorisation first: someone who may not run the command should never be
    // told whether their password was accepted for it.
    const perm = permissionFor(env.n);
    const actor = Store.world.MES.db.get('users', client.session.userId);
    if (perm && !Store.world.MES.rbac.can(perm, actor)) {
      client.conn.send({ type: 'ack', rid, ok: false, cid: env.cid || null, code: 'FORBIDDEN', message: 'Your role does not permit ' + env.n + ' (' + perm + ').' });
      Store.stats.rejected++;
      return;
    }
    if (needsSignature(env.n) && Store.config.policy.signatureRequiresPassword) {
      const check = await auth.checkPassword(client.session.userId, env.password || '');
      if (!check.ok) {
        client.conn.send({ type: 'ack', rid, ok: false, code: 'SIGNATURE_REJECTED', message: 'Electronic signature failed — password not accepted' });
        return;
      }
    }
    delete env.password;
    const out = await submit(env, { userId: client.session.userId, plantId: client.plantId || client.session.plantId });
    client.conn.send({
      type: 'ack', rid, ok: true, cid: env.cid || null,
      seq: out.seq, digest: out.digest, at: out.at, clamped: out.clamped, sig: out.sig
    });
    broadcast({ type: 'commit', e: out.entry }, (c) => c !== client && !!c.session);
    // The originating client gets the committed entry too, so a tab that
    // reloads mid-flight still sees a consistent stream.
    client.conn.send({ type: 'commit', e: out.entry, own: true });
    fireWebhooks(out.entry);
  } catch (e) {
    client.conn.send({
      type: 'ack', rid, ok: false, cid: env.cid || null,
      code: e.code || 'ERROR', message: e.message || 'Command failed', status: e.status || 500
    });
  }
}

function onCheck(client, msg) {
  // Client-driven background consistency audit: it sends its own state hash
  // and the sequence it believes it is at; we compare against ours.
  if (!client.session) return;
  const mine = Store.world.MES.engine.stateHash();
  const same = mine === msg.hash && Number(msg.seq) === Store.seq;
  client.conn.send({ type: 'check', ok: same, seq: Store.seq, hash: mine, yours: msg.hash, yourSeq: Number(msg.seq) });
  if (!same && Number(msg.seq) === Store.seq) {
    Store.stats.resyncs++;
    log.warn('replica divergence', { user: client.session.userId, seq: Store.seq, mine, theirs: msg.hash });
  }
}

function permissionFor(name) {
  const h = Store.world && Store.world.MES.engine.handlers[name];
  return h ? h.perm : null;
}

function needsSignature(name) {
  const h = Store.world && Store.world.MES.engine.handlers[name];
  return !!(h && h.sign);
}

/* ---------------------------------------------------------- rate limits -- */
function rateOk(client) {
  const now = Date.now();
  if (now - client.rateStart > config.rateWindowMs) { client.rateStart = now; client.rateCount = 0; }
  client.rateCount += 1;
  return client.rateCount <= config.rateMaxWrites;
}

/* ------------------------------------------------------------- webhooks -- */
let webhookCache = { at: 0, rows: [] };
async function fireWebhooks(entry) {
  try {
    const db = require('./db');
    if (Date.now() - webhookCache.at > 30000) {
      webhookCache = { at: Date.now(), rows: await db.query('SELECT * FROM mes_webhooks WHERE enabled = 1', []) };
    }
    for (const w of webhookCache.rows) {
      let events = [];
      try { events = JSON.parse(w.events); } catch (e) { events = []; }
      const match = events.some((p) => p === '*' || entry.n === p || (p.endsWith('.*') && entry.n.startsWith(p.slice(0, -1))));
      if (!match) continue;
      deliver(w, entry).catch(() => { /* recorded in deliver */ });
    }
  } catch (e) { /* never let a webhook break a command */ }
}

async function deliver(w, entry) {
  const db = require('./db');
  const body = JSON.stringify({ event: entry.n, seq: entry.seq, at: entry.t, user: entry.u, plant: entry.pl, payload: entry.p });
  const sig = crypto.createHmac('sha256', w.secret || '').update(body).digest('hex');
  let status = 0;
  try {
    const res = await fetch(w.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mes-signature': 'sha256=' + sig, 'x-mes-event': entry.n },
      body,
      signal: AbortSignal.timeout(8000)
    });
    status = res.status;
  } catch (e) { status = 0; }
  await db.run('UPDATE mes_webhooks SET last_status=?, last_at=?, failures = CASE WHEN ? BETWEEN 200 AND 299 THEN 0 ELSE failures + 1 END WHERE id=?',
    [status, Date.now(), status, w.id]);
}

/* ------------------------------------------------------------- lifecycle -- */
function attach(server) {
  server.on('upgrade', (req, socket, head) => {
    if (!/^\/ws(\?|$)/.test(req.url || '')) { socket.destroy(); return; }
    const conn = ws.upgrade(req, socket, head);
    if (!conn) return;
    const client = {
      id: newClientId(),
      conn,
      session: null,
      route: '/',
      plantId: null,
      since: Date.now(),
      lastSeen: Date.now(),
      rateStart: Date.now(),
      rateCount: 0,
      ip: clientIp(req),
      ua: String(req.headers['user-agent'] || '').slice(0, 200)
    };
    clients.set(client.id, client);
    conn.on('message', (msg) => { handleMessage(client, msg).catch((e) => log.error('ws handler', { err: e.message })); });
    conn.on('close', () => {
      clients.delete(client.id);
      schedulePresence();
      log.debug('ws close', { clientId: client.id, clients: clients.size });
    });
    conn.on('error', () => clients.delete(client.id));
    conn.send({ type: 'ready', clientId: client.id, serverTime: Date.now() });
  });

  setInterval(() => {
    for (const c of clients.values()) {
      if (!c.conn.isAlive && Date.now() - c.lastSeen > config.wsPingMs * 2) { c.conn.close(1001, 'Idle'); clients.delete(c.id); continue; }
      c.conn.ping();
    }
  }, config.wsPingMs).unref();
}

function clientIp(req) {
  if (config.trustProxy) {
    const f = req.headers['x-forwarded-for'];
    if (f) return String(f).split(',')[0].trim();
  }
  return req.socket.remoteAddress || '';
}

function publicConfig() {
  return {
    branding: Store.config.branding,
    features: Store.config.features,
    ui: Store.config.ui,
    targets: Store.config.targets,
    policy: {
      signatureRequiresPassword: Store.config.policy.signatureRequiresPassword,
      allowPlantSwitch: Store.config.policy.allowPlantSwitch,
      idleLogoutMinutes: Store.config.policy.idleLogoutMinutes,
      passwordMinLength: Store.config.policy.passwordMinLength
    }
  };
}

module.exports = {
  attach, broadcast, presenceList, clients, publicConfig, clientIp, fireWebhooks,
  notifyAll: (kind, title, msg) => broadcast({ type: 'notice', kind, title, msg }),
  reloadAll: (reason) => broadcast({ type: 'reload', reason }),
  configChanged: () => broadcast({ type: 'config', config: publicConfig() })
};

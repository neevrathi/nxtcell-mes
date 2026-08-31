/* ==========================================================================
 * Nxtcell MES server — store.js
 * The authoritative replica. Holds one world (built from {epoch, seed} and
 * the replayed command journal) and serialises every write through a single
 * queue so the journal sequence is a total order. Everything a client sees
 * is derived from that order, which is what makes concurrent editing safe.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const zlib = require('zlib');
const db = require('./db');
const config = require('./config');
const log = require('./log');
const world = require('./world');

const DEFAULT_CONFIG = {
  branding: {
    appName: 'Nxtcell MES',
    company: 'Nxtcell Mobility India Pvt. Ltd.',
    shortName: 'Nxtcell',
    tagline: 'Manufacturing Execution System',
    accent: '#3b82f6',
    accent2: '#8b5cf6',
    logoText: 'NX',
    logoUrl: '',
    faviconEmoji: '🏭',
    loginNote: 'Authorised users only. All activity is recorded in the audit trail.',
    supportEmail: 'mes-support@nxtcell.example',
    footer: 'Nxtcell Mobility India — Noida & Faridabad plants'
  },
  features: {
    planning: true, workorders: true, shopfloor: true, terminal: true,
    serialization: true, materials: true, quality: true, maintenance: true,
    analytics: true, masterdata: true, admin: true,
    liveSync: true, presence: true, eSignatures: true, twoManRule: false,
    kioskMode: false, allowSelfRegistration: false, exportsEnabled: true,
    demoAccounts: null,          // null = follow ALLOW_DEMO_LOGIN; true/false overrides
    highContrastDefault: false, reduceMotionDefault: false, pwa: true
  },
  policy: {
    sessionTtlHours: config.sessionTtlHours,
    passwordMinLength: 10,
    passwordRequireMixed: true,
    lockoutAttempts: 6,
    signatureRequiresPassword: true,
    idleLogoutMinutes: 0,
    auditRetentionDays: 3650,
    allowPlantSwitch: true
  },
  targets: {
    oee: 85, fpy: 97.5, otd: 96, dpmo: 3500, copqPct: 2.5, mttrHours: 2, scrapPct: 0.8
  },
  ui: {
    defaultTheme: 'dark',
    density: 'comfortable',
    pageSize: 25,
    landingRoute: '/',
    numberFormat: 'en-IN',
    showBanner: false,
    bannerText: '',
    bannerKind: 'info'
  }
};

const Store = {
  world: null,
  seq: 0,
  epoch: 0,
  seed: 0,
  config: JSON.parse(JSON.stringify(DEFAULT_CONFIG)),
  bootAt: 0,
  chain: Promise.resolve(),
  stats: { commands: 0, rejected: 0, resyncs: 0, bootstraps: 0 }
};

/* ---------------------------------------------------------------- meta -- */
async function meta(k, d) {
  const rows = await db.query('SELECT v FROM mes_meta WHERE k = ?', [k]);
  return rows.length ? rows[0].v : d;
}
async function setMeta(k, v) {
  const ddl = db.ddl;
  const sql = ddl.upsert('mes_meta', ['k', 'v', 'updated_at'], 'k', ['v', 'updated_at']);
  await db.run(sql, [k, String(v), Date.now()]);
}

/* -------------------------------------------------------------- config -- */
function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(patch || {})) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = deepMerge(base[k], v);
    } else out[k] = v;
  }
  return out;
}

async function loadConfig() {
  const rows = await db.query('SELECT k, v FROM mes_config', []);
  const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  for (const r of rows) {
    try { cfg[r.k] = deepMerge(cfg[r.k] || {}, JSON.parse(r.v)); } catch (e) { log.warn('bad config row', { k: r.k }); }
  }
  Store.config = cfg;
  return cfg;
}

async function saveConfigSection(section, patch, actor) {
  const merged = deepMerge(Store.config[section] || {}, patch);
  const sql = db.ddl.upsert('mes_config', ['k', 'v', 'updated_at', 'updated_by'], 'k', ['v', 'updated_at', 'updated_by']);
  await db.run(sql, [section, JSON.stringify(merged), Date.now(), actor || '']);
  Store.config[section] = merged;
  return merged;
}

async function resetConfigSection(section, actor) {
  await db.run('DELETE FROM mes_config WHERE k = ?', [section]);
  Store.config[section] = JSON.parse(JSON.stringify(DEFAULT_CONFIG[section] || {}));
  await adminLog(actor, 'config.reset', { section });
  return Store.config[section];
}

/* ------------------------------------------------------------ boot/init -- */
async function boot() {
  const t0 = Date.now();
  await loadConfig();

  let epoch = Number(await meta('epoch', 0));
  let seed = Number(await meta('seed', 0));
  if (!epoch) {
    const d = new Date(); d.setMinutes(0, 0, 0);
    epoch = d.getTime();
    await setMeta('epoch', epoch);
  }
  if (!seed) { seed = config.worldSeed; await setMeta('seed', seed); }

  Store.epoch = epoch;
  Store.seed = seed;
  Store.world = world.createWorld(epoch, seed);

  const rows = await db.query('SELECT seq, cid, name, payload, t, user_id, plant_id, sig FROM mes_journal ORDER BY seq ASC', []);
  let applied = 0, skipped = 0;
  for (const r of rows) {
    const env = {
      n: r.name, p: safeJson(r.payload, {}), t: Number(r.t),
      u: r.user_id, pl: r.plant_id, sig: safeJson(r.sig, null) || undefined
    };
    try { world.applyCommand(Store.world, env, { enforce: false, trusted: true, source: 'replay' }); applied++; }
    catch (e) { skipped++; log.warn('journal replay skipped', { seq: r.seq, name: r.name, err: e.message }); }
    Store.seq = Number(r.seq);
  }

  Store.bootAt = Date.now();
  log.info('store ready', {
    ms: Date.now() - t0, epoch, seed, rows: Store.world.MES.db.totalRows(),
    journal: rows.length, applied, skipped, seq: Store.seq
  });
  return Store;
}

function safeJson(s, d) {
  if (s == null) return d;
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch (e) { return d; }
}

/* ------------------------------------------------------------- writing -- */
/** Serialise onto the single write queue. */
function enqueue(fn) {
  const run = Store.chain.then(fn, fn);
  Store.chain = run.then(() => undefined, () => undefined);
  return run;
}

const CLOCK_TOLERANCE = 120000;

/**
 * Accept one command from a client.
 * @returns {Promise<{seq, digest, at, sig, entry}>}
 */
function submit(env, session) {
  return enqueue(async () => {
    const MES = Store.world.MES;
    const handler = MES.engine.handlers[env.n];
    if (!handler) { Store.stats.rejected++; throw httpErr(400, 'UNKNOWN_COMMAND', 'Unknown command ' + env.n); }
    if (handler.transient) { Store.stats.rejected++; throw httpErr(400, 'NOT_REPLICATED', 'Command is local-only'); }

    const user = MES.db.get('users', session.userId);
    if (!user) throw httpErr(401, 'UNKNOWN_USER', 'Session user no longer exists');
    if (user.active === false) throw httpErr(403, 'USER_INACTIVE', 'Account is inactive');

    // A client cannot backdate or postdate a command beyond a small tolerance.
    const now = Date.now();
    let at = Number(env.t) || now;
    let clamped = false;
    if (Math.abs(at - now) > CLOCK_TOLERANCE) { at = now; clamped = true; }

    const applyEnv = {
      n: env.n, p: env.p || {}, t: at, u: session.userId,
      pl: env.pl || session.plantId || user.defaultPlantId,
      meaning: env.meaning, comment: env.comment
    };

    let out;
    try {
      out = world.applyCommand(Store.world, applyEnv, { enforce: true, source: 'api' });
    } catch (e) {
      Store.stats.rejected++;
      if (e.code === 'FORBIDDEN') throw httpErr(403, 'FORBIDDEN', e.message);
      throw httpErr(422, 'REJECTED', e.message);
    }

    const r = await db.run(
      'INSERT INTO mes_journal (cid, name, payload, t, user_id, plant_id, sig, recorded_at) VALUES (?,?,?,?,?,?,?,?)',
      [env.cid || null, applyEnv.n, JSON.stringify(applyEnv.p), at, applyEnv.u, applyEnv.pl,
        out.sig ? JSON.stringify(out.sig) : null, now]
    );

    Store.seq = db.kind === 'sqlite' && r.lastId ? r.lastId : Store.seq + 1;
    Store.stats.commands++;

    return {
      seq: Store.seq,
      digest: out.digest,
      at,
      clamped,
      sig: out.sig || null,
      result: out.result,
      entry: {
        seq: Store.seq, cid: env.cid || null, n: applyEnv.n, p: applyEnv.p,
        t: at, u: applyEnv.u, pl: applyEnv.pl, sig: out.sig || undefined, d: out.digest
      }
    };
  });
}

function httpErr(status, code, message) {
  const e = new Error(message);
  e.status = status; e.code = code;
  return e;
}

/* ------------------------------------------------------ journal reading -- */
async function journalSince(seq, limit) {
  const rows = await db.query(
    'SELECT seq, cid, name, payload, t, user_id, plant_id, sig FROM mes_journal WHERE seq > ? ORDER BY seq ASC LIMIT ?',
    [Number(seq) || 0, Math.min(Number(limit) || 5000, 20000)]
  );
  return rows.map((r) => ({
    seq: Number(r.seq), cid: r.cid, n: r.name, p: safeJson(r.payload, {}),
    t: Number(r.t), u: r.user_id, pl: r.plant_id, sig: safeJson(r.sig, null) || undefined
  }));
}

async function journalCount() {
  const rows = await db.query('SELECT COUNT(*) AS c FROM mes_journal', []);
  return Number(rows[0].c || rows[0].count || 0);
}

/* ------------------------------------------------- administrative acts -- */
async function adminLog(actor, action, detail, ip) {
  await db.run('INSERT INTO mes_admin_log (id, at, actor, action, detail, ip) VALUES (?,?,?,?,?,?)',
    ['AL-' + crypto.randomBytes(8).toString('hex'), Date.now(), actor || 'system', action, JSON.stringify(detail || {}), ip || '']);
}

/** Rebuild the world in place from {epoch, seed} plus the stored journal. */
async function rebuild() {
  return enqueue(async () => {
    const t0 = Date.now();
    Store.world = world.createWorld(Store.epoch, Store.seed);
    const rows = await db.query('SELECT seq, name, payload, t, user_id, plant_id, sig FROM mes_journal ORDER BY seq ASC', []);
    let applied = 0;
    for (const r of rows) {
      try {
        world.applyCommand(Store.world, {
          n: r.name, p: safeJson(r.payload, {}), t: Number(r.t), u: r.user_id,
          pl: r.plant_id, sig: safeJson(r.sig, null) || undefined
        }, { enforce: false, trusted: true, source: 'replay' });
        applied++;
      } catch (e) { /* skipped */ }
      Store.seq = Number(r.seq);
    }
    log.info('world rebuilt', { ms: Date.now() - t0, applied });
    return { applied, ms: Date.now() - t0 };
  });
}

/**
 * Reset scopes:
 *   'transactions' — discard every user command, keep the generated world
 *   'world'        — regenerate the world from a fresh epoch (and optional new
 *                    seed) and discard the journal
 *   'all'          — 'world' plus configuration, API keys, webhooks, sessions
 */
async function reset(scope, opts, actor) {
  opts = opts || {};
  return enqueue(async () => {
    const before = { seq: Store.seq, epoch: Store.epoch, seed: Store.seed };
    await db.run('DELETE FROM mes_journal', []);
    Store.seq = 0;

    if (scope === 'world' || scope === 'all') {
      const d = new Date(); d.setMinutes(0, 0, 0);
      Store.epoch = Number(opts.epoch) || d.getTime();
      Store.seed = Number(opts.seed) || (Math.floor(Math.random() * 90000000) + 10000000);
      await setMeta('epoch', Store.epoch);
      await setMeta('seed', Store.seed);
    }
    if (scope === 'all') {
      await db.run('DELETE FROM mes_config', []);
      await db.run('DELETE FROM mes_apikeys', []);
      await db.run('DELETE FROM mes_webhooks', []);
      await db.run('UPDATE mes_sessions SET revoked=1 WHERE revoked=0', []);
      await loadConfig();
    }
    Store.world = world.createWorld(Store.epoch, Store.seed);
    await adminLog(actor, 'system.reset', { scope, before, after: { epoch: Store.epoch, seed: Store.seed } });
    log.warn('system reset', { scope, actor, epoch: Store.epoch, seed: Store.seed });
    return { scope, epoch: Store.epoch, seed: Store.seed, rows: Store.world.MES.db.totalRows() };
  });
}

/* ------------------------------------------------------ backup/restore -- */
async function createBackup(label, actor) {
  const rows = await db.query('SELECT seq, cid, name, payload, t, user_id, plant_id, sig FROM mes_journal ORDER BY seq ASC', []);
  const payload = {
    v: 1, epoch: Store.epoch, seed: Store.seed, at: Date.now(),
    config: Store.config,
    journal: rows.map((r) => ({ cid: r.cid, n: r.name, p: safeJson(r.payload, {}), t: Number(r.t), u: r.user_id, pl: r.plant_id, sig: safeJson(r.sig, null) || undefined }))
  };
  const body = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8')).toString('base64');
  const id = 'BK-' + new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex');
  await db.run('INSERT INTO mes_backups (id, label, created_at, created_by, epoch, seed, entries, bytes, body) VALUES (?,?,?,?,?,?,?,?,?)',
    [id, label || 'manual', Date.now(), actor || '', Store.epoch, Store.seed, rows.length, body.length, body]);
  await adminLog(actor, 'backup.create', { id, entries: rows.length });
  return { id, entries: rows.length, bytes: body.length, at: payload.at };
}

async function listBackups() {
  return (await db.query('SELECT id, label, created_at, created_by, epoch, seed, entries, bytes FROM mes_backups ORDER BY created_at DESC LIMIT 100', []))
    .map((r) => ({ id: r.id, label: r.label, createdAt: Number(r.created_at), createdBy: r.created_by, epoch: Number(r.epoch), seed: Number(r.seed), entries: Number(r.entries), bytes: Number(r.bytes) }));
}

async function exportBackup(id) {
  const rows = await db.query('SELECT body FROM mes_backups WHERE id = ?', [id]);
  if (!rows.length) return null;
  return JSON.parse(zlib.gunzipSync(Buffer.from(rows[0].body, 'base64')).toString('utf8'));
}

async function restoreBackup(payloadOrId, actor) {
  const payload = typeof payloadOrId === 'string' ? await exportBackup(payloadOrId) : payloadOrId;
  if (!payload || !Array.isArray(payload.journal)) throw httpErr(400, 'BAD_BACKUP', 'Backup payload is not readable');
  return enqueue(async () => {
    await db.run('DELETE FROM mes_journal', []);
    Store.epoch = Number(payload.epoch) || Store.epoch;
    Store.seed = Number(payload.seed) || Store.seed;
    await setMeta('epoch', Store.epoch);
    await setMeta('seed', Store.seed);
    if (payload.config) {
      await db.run('DELETE FROM mes_config', []);
      for (const k of Object.keys(payload.config)) {
        await db.run(db.ddl.upsert('mes_config', ['k', 'v', 'updated_at', 'updated_by'], 'k', ['v', 'updated_at', 'updated_by']),
          [k, JSON.stringify(payload.config[k]), Date.now(), actor || 'restore']);
      }
      await loadConfig();
    }
    Store.world = world.createWorld(Store.epoch, Store.seed);
    let n = 0;
    for (const e of payload.journal) {
      await db.run('INSERT INTO mes_journal (cid, name, payload, t, user_id, plant_id, sig, recorded_at) VALUES (?,?,?,?,?,?,?,?)',
        [e.cid || null, e.n, JSON.stringify(e.p || {}), Number(e.t), e.u, e.pl, e.sig ? JSON.stringify(e.sig) : null, Date.now()]);
      try { world.applyCommand(Store.world, e, { enforce: false, trusted: true, source: 'replay' }); } catch (_) { /* skip */ }
      n++;
    }
    const last = await db.query('SELECT MAX(seq) AS m FROM mes_journal', []);
    Store.seq = Number(last[0].m || last[0].max || n);
    await adminLog(actor, 'backup.restore', { entries: n });
    log.warn('backup restored', { entries: n, actor });
    return { entries: n, epoch: Store.epoch, seed: Store.seed };
  });
}

async function deleteBackup(id, actor) {
  await db.run('DELETE FROM mes_backups WHERE id = ?', [id]);
  await adminLog(actor, 'backup.delete', { id });
}

/** Archive everything before `keepLast` commands, then rebuild. */
async function compact(keepLast, actor) {
  const total = await journalCount();
  const keep = Math.max(0, Math.min(Number(keepLast) || 0, total));
  if (total - keep <= 0) return { archived: 0, kept: total };
  const backup = await createBackup('pre-compaction', actor);
  const rows = await db.query('SELECT seq FROM mes_journal ORDER BY seq DESC LIMIT ?', [keep]);
  const cutoff = rows.length ? Number(rows[rows.length - 1].seq) : Number.MAX_SAFE_INTEGER;
  const del = await db.run('DELETE FROM mes_journal WHERE seq < ?', [cutoff]);
  await adminLog(actor, 'journal.compact', { archived: del.changes, kept: keep, backup: backup.id });
  const rb = await rebuild();
  return { archived: del.changes, kept: keep, backup: backup.id, rebuilt: rb };
}

module.exports = {
  Store, DEFAULT_CONFIG,
  boot, meta, setMeta, loadConfig, saveConfigSection, resetConfigSection, deepMerge,
  submit, journalSince, journalCount, rebuild, reset,
  createBackup, listBackups, exportBackup, restoreBackup, deleteBackup, compact,
  adminLog, httpErr, enqueue
};

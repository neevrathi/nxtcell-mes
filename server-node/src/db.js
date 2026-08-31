/* ==========================================================================
 * Nxtcell MES server — db.js
 * One narrow persistence interface over two engines:
 *   • PostgreSQL  (DATABASE_URL set)  — for hosted deployments
 *   • SQLite      (node:sqlite)       — for local runs and single-node hosts
 * Everything above this file speaks the same async API and writes ANSI SQL
 * with `?` placeholders; the adapter rewrites them for Postgres.
 * ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const config = require('./config');
const log = require('./log');

let impl = null;

/* ------------------------------------------------------------ postgres -- */
function pgAdapter() {
  const { Pool } = require('pg');
  // TLS is for connections that leave the private network. A hostname with no
  // dot (Render's internal address) or an explicit localhost is inside it, and
  // forcing TLS there is what produces "Connection terminated unexpectedly".
  let host = '';
  try { host = new URL(config.databaseUrl).hostname; } catch (e) { host = ''; }
  const internal = !host || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) || !host.includes('.') || host.endsWith('.internal');
  const sslmode = /[?&]sslmode=([^&]+)/.exec(config.databaseUrl);
  const needsSsl = sslmode ? sslmode[1] !== 'disable' : !internal;
  log.info('postgres target', { host: host || '(socket)', ssl: needsSsl });

  const pool = new Pool({
    connectionString: config.databaseUrl,
    max: 8,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
    keepAlive: true,
    ssl: needsSsl ? { rejectUnauthorized: false } : false
  });
  // An idle-client error must not take the process down; the pool replaces it.
  pool.on('error', (e) => log.warn('pg idle client error', { err: e.message }));

  function conv(sql) {
    let i = 0;
    return sql.replace(/\?/g, () => '$' + ++i);
  }
  return {
    kind: 'postgres',
    async query(sql, params) {
      const r = await pool.query(conv(sql), params || []);
      return r.rows;
    },
    async exec(sql) { await pool.query(sql); },
    async run(sql, params) {
      const r = await pool.query(conv(sql), params || []);
      return { changes: r.rowCount };
    },
    async tx(fn) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const api = {
          query: async (s, p) => (await c.query(conv(s), p || [])).rows,
          run: async (s, p) => ({ changes: (await c.query(conv(s), p || [])).rowCount })
        };
        const out = await fn(api);
        await c.query('COMMIT');
        return out;
      } catch (e) {
        try { await c.query('ROLLBACK'); } catch (_) { /* noop */ }
        throw e;
      } finally { c.release(); }
    },
    async close() { await pool.end(); },
    ddl: {
      pk: 'TEXT PRIMARY KEY',
      bigserial: 'BIGSERIAL PRIMARY KEY',
      big: 'BIGINT',
      text: 'TEXT',
      int: 'INTEGER',
      json: 'TEXT',
      upsert: (table, cols, conflict, update) =>
        `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})` +
        ` ON CONFLICT (${conflict}) DO UPDATE SET ${update.map((c) => `${c}=EXCLUDED.${c}`).join(',')}`
    }
  };
}

/* -------------------------------------------------------------- sqlite -- */
function sqliteAdapter() {
  const { DatabaseSync } = require('node:sqlite');
  const dir = path.dirname(config.sqlitePath);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { /* noop */ }
  const db = new DatabaseSync(config.sqlitePath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA synchronous = NORMAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  const norm = (p) => (p || []).map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return Number.isInteger(v) ? v : v;
    return v;
  });
  return {
    kind: 'sqlite',
    async query(sql, params) { return db.prepare(sql).all(...norm(params)); },
    async exec(sql) { db.exec(sql); },
    async run(sql, params) {
      const r = db.prepare(sql).run(...norm(params));
      return { changes: Number(r.changes || 0), lastId: Number(r.lastInsertRowid || 0) };
    },
    async tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const api = {
          query: async (s, p) => db.prepare(s).all(...norm(p)),
          run: async (s, p) => {
            const r = db.prepare(s).run(...norm(p));
            return { changes: Number(r.changes || 0), lastId: Number(r.lastInsertRowid || 0) };
          }
        };
        const out = await fn(api);
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch (_) { /* noop */ }
        throw e;
      }
    },
    async close() { db.close(); },
    ddl: {
      pk: 'TEXT PRIMARY KEY',
      bigserial: 'INTEGER PRIMARY KEY AUTOINCREMENT',
      big: 'INTEGER',
      text: 'TEXT',
      int: 'INTEGER',
      json: 'TEXT',
      upsert: (table, cols, conflict, update) =>
        `INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})` +
        ` ON CONFLICT (${conflict}) DO UPDATE SET ${update.map((c) => `${c}=excluded.${c}`).join(',')}`
    }
  };
}

/* --------------------------------------------------------------- schema -- */
const SCHEMA = (d) => [
  `CREATE TABLE IF NOT EXISTS mes_meta (
     k ${d.pk}, v ${d.text}, updated_at ${d.big})`,

  `CREATE TABLE IF NOT EXISTS mes_journal (
     seq ${d.bigserial},
     cid ${d.text},
     name ${d.text} NOT NULL,
     payload ${d.json} NOT NULL,
     t ${d.big} NOT NULL,
     user_id ${d.text},
     plant_id ${d.text},
     sig ${d.json},
     recorded_at ${d.big} NOT NULL)`,

  `CREATE TABLE IF NOT EXISTS mes_credentials (
     user_id ${d.pk},
     pwd_hash ${d.text} NOT NULL,
     must_change ${d.int} DEFAULT 0,
     disabled ${d.int} DEFAULT 0,
     failed ${d.int} DEFAULT 0,
     locked_until ${d.big} DEFAULT 0,
     last_login ${d.big} DEFAULT 0,
     updated_at ${d.big})`,

  `CREATE TABLE IF NOT EXISTS mes_sessions (
     token ${d.pk},
     user_id ${d.text} NOT NULL,
     plant_id ${d.text},
     created_at ${d.big},
     last_seen ${d.big},
     expires_at ${d.big},
     ua ${d.text},
     ip ${d.text},
     revoked ${d.int} DEFAULT 0)`,

  `CREATE TABLE IF NOT EXISTS mes_config (
     k ${d.pk}, v ${d.json}, updated_at ${d.big}, updated_by ${d.text})`,

  `CREATE TABLE IF NOT EXISTS mes_apikeys (
     id ${d.pk}, name ${d.text}, prefix ${d.text}, hash ${d.text},
     scopes ${d.json}, created_at ${d.big}, created_by ${d.text},
     last_used ${d.big} DEFAULT 0, calls ${d.big} DEFAULT 0, disabled ${d.int} DEFAULT 0)`,

  `CREATE TABLE IF NOT EXISTS mes_webhooks (
     id ${d.pk}, name ${d.text}, url ${d.text}, events ${d.json}, secret ${d.text},
     enabled ${d.int} DEFAULT 1, created_at ${d.big}, last_status ${d.int} DEFAULT 0,
     last_at ${d.big} DEFAULT 0, failures ${d.int} DEFAULT 0)`,

  `CREATE TABLE IF NOT EXISTS mes_backups (
     id ${d.pk}, label ${d.text}, created_at ${d.big}, created_by ${d.text},
     epoch ${d.big}, seed ${d.big}, entries ${d.int}, bytes ${d.int}, body ${d.json})`,

  `CREATE TABLE IF NOT EXISTS mes_admin_log (
     id ${d.pk}, at ${d.big}, actor ${d.text}, action ${d.text}, detail ${d.json}, ip ${d.text})`,

  `CREATE INDEX IF NOT EXISTS ix_journal_seq ON mes_journal (seq)`,
  `CREATE INDEX IF NOT EXISTS ix_sessions_user ON mes_sessions (user_id)`,
  `CREATE INDEX IF NOT EXISTS ix_adminlog_at ON mes_admin_log (at)`
];

/* ----------------------------------------------------------------- api -- */
async function init() {
  impl = config.driver === 'postgres' ? pgAdapter() : sqliteAdapter();
  // A managed database can still be waking when the service starts.
  let lastErr = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try { await impl.query('SELECT 1', []); lastErr = null; break; }
    catch (e) {
      lastErr = e;
      log.warn('database not reachable yet', { attempt, err: e.message });
      await new Promise((r) => setTimeout(r, attempt * 2500));
    }
  }
  if (lastErr) throw lastErr;
  for (const stmt of SCHEMA(impl.ddl)) await impl.exec(stmt);
  log.info('database ready', { driver: impl.kind, target: impl.kind === 'sqlite' ? config.sqlitePath : 'DATABASE_URL' });
  return impl;
}

module.exports = {
  init,
  get kind() { return impl ? impl.kind : config.driver; },
  get ddl() { return impl.ddl; },
  query: (s, p) => impl.query(s, p),
  run: (s, p) => impl.run(s, p),
  exec: (s) => impl.exec(s),
  tx: (fn) => impl.tx(fn),
  close: () => (impl ? impl.close() : Promise.resolve())
};

/* ==========================================================================
 * Nxtcell MES server — config.js
 * All runtime configuration comes from the environment so the same image can
 * be promoted through dev / staging / production without a rebuild.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const path = require('path');

function bool(v, d) {
  if (v == null || v === '') return d;
  return /^(1|true|yes|on)$/i.test(String(v));
}
function int(v, d) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
}

const ROOT = path.resolve(__dirname, '..', '..');

const config = {
  root: ROOT,
  appDir: path.join(ROOT, 'app'),
  publicDir: path.join(__dirname, '..', 'public'),
  port: int(process.env.PORT, 8080),
  host: process.env.HOST || '0.0.0.0',
  env: process.env.NODE_ENV || 'production',

  // --- persistence -------------------------------------------------------
  databaseUrl: process.env.DATABASE_URL || '',
  sqlitePath: process.env.SQLITE_PATH || path.join(process.env.DATA_DIR || path.join(__dirname, '..', 'data'), 'mes.db'),

  // --- world -------------------------------------------------------------
  worldSeed: int(process.env.WORLD_SEED, 20260827),

  // --- security ----------------------------------------------------------
  secret: process.env.SESSION_SECRET || '',
  sessionTtlHours: int(process.env.SESSION_TTL_HOURS, 12),
  bootstrapAdminUser: process.env.BOOTSTRAP_ADMIN || 'USR-001',
  bootstrapPassword: process.env.BOOTSTRAP_PASSWORD || 'Nxtcell@2026',
  // Break-glass at start-up. 'admin' (or 'true') resets the bootstrap
  // administrator from BOOTSTRAP_PASSWORD; 'all' additionally returns every
  // other seeded account to DEMO_PASSWORD. Set it, restart once, then unset.
  resetPasswords: (() => {
    const v = String(process.env.RESET_ADMIN_PASSWORD || '').toLowerCase();
    if (v === 'all') return 'all';
    if (/^(1|true|yes|on|admin)$/.test(v)) return 'admin';
    return 'none';
  })(),
  demoPassword: process.env.DEMO_PASSWORD || 'Nxtcell@2026',
  allowDemoLogin: bool(process.env.ALLOW_DEMO_LOGIN, true),
  trustProxy: bool(process.env.TRUST_PROXY, true),
  corsOrigin: process.env.CORS_ORIGIN || '',

  // --- limits ------------------------------------------------------------
  maxBodyBytes: int(process.env.MAX_BODY_BYTES, 2 * 1024 * 1024),
  rateWindowMs: int(process.env.RATE_WINDOW_MS, 60000),
  rateMaxWrites: int(process.env.RATE_MAX_WRITES, 600),
  rateMaxLogins: int(process.env.RATE_MAX_LOGINS, 20),
  journalCompactAt: int(process.env.JOURNAL_COMPACT_AT, 250000),
  wsPingMs: int(process.env.WS_PING_MS, 25000)
};

if (!config.secret) {
  // A generated secret means sessions do not survive a restart. That is safe
  // (everyone simply signs in again) but we make it loud in the log.
  config.secret = crypto.randomBytes(32).toString('hex');
  config.ephemeralSecret = true;
}

config.driver = config.databaseUrl ? 'postgres' : 'sqlite';

module.exports = config;

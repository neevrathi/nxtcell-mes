/* ==========================================================================
 * Nxtcell MES server — auth.js
 * Password storage (scrypt), opaque bearer sessions with server-side
 * revocation, API keys, lockout and the electronic-signature credential check
 * required by 21 CFR Part 11 §11.200 for signed commands.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const db = require('./db');
const config = require('./config');
const log = require('./log');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const MAX_FAILED = 6;
const LOCK_MS = 10 * 60 * 1000;

/* --------------------------------------------------------------- hashing -- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 96 * 1024 * 1024 });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

function verifyPassword(pw, stored) {
  if (!stored) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const salt = Buffer.from(saltB64, 'base64');
  const expected = Buffer.from(keyB64, 'base64');
  let got;
  try {
    got = crypto.scryptSync(String(pw), salt, expected.length, { N: +N, r: +r, p: +p, maxmem: 96 * 1024 * 1024 });
  } catch (e) { return false; }
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/* ------------------------------------------------------------- accounts -- */
/** Ensure every seeded user has a credential row. Runs once at boot. */
async function ensureAccounts(users) {
  const rows = await db.query('SELECT user_id FROM mes_credentials', []);
  const have = new Set(rows.map((r) => r.user_id));
  const now = Date.now();
  let created = 0;
  for (const u of users) {
    if (have.has(u.id)) continue;
    const pw = u.id === config.bootstrapAdminUser ? config.bootstrapPassword : config.demoPassword;
    await db.run(
      'INSERT INTO mes_credentials (user_id, pwd_hash, must_change, disabled, failed, locked_until, last_login, updated_at) VALUES (?,?,?,?,?,?,?,?)',
      [u.id, hashPassword(pw), 0, u.active === false ? 1 : 0, 0, 0, 0, now]
    );
    created++;
  }
  if (created) log.info('credentials provisioned', { created });
  return created;
}

async function credential(userId) {
  const rows = await db.query('SELECT * FROM mes_credentials WHERE user_id = ?', [userId]);
  return rows[0] || null;
}

async function setPassword(userId, pw, mustChange) {
  const now = Date.now();
  const existing = await credential(userId);
  if (existing) {
    await db.run('UPDATE mes_credentials SET pwd_hash=?, must_change=?, failed=0, locked_until=0, updated_at=? WHERE user_id=?',
      [hashPassword(pw), mustChange ? 1 : 0, now, userId]);
  } else {
    await db.run('INSERT INTO mes_credentials (user_id, pwd_hash, must_change, disabled, failed, locked_until, last_login, updated_at) VALUES (?,?,?,?,?,?,?,?)',
      [userId, hashPassword(pw), mustChange ? 1 : 0, 0, 0, 0, 0, now]);
  }
}

async function setDisabled(userId, disabled) {
  await db.run('UPDATE mes_credentials SET disabled=?, updated_at=? WHERE user_id=?', [disabled ? 1 : 0, Date.now(), userId]);
  if (disabled) await db.run('UPDATE mes_sessions SET revoked=1 WHERE user_id=?', [userId]);
}

/**
 * Check a username/password pair. Returns { ok, reason?, mustChange? }.
 * Failed attempts lock the account for ten minutes — the same policy the
 * FastAPI reference server enforces.
 */
async function checkPassword(userId, pw) {
  const c = await credential(userId);
  if (!c) return { ok: false, reason: 'NO_ACCOUNT' };
  if (c.disabled) return { ok: false, reason: 'DISABLED' };
  const now = Date.now();
  if (Number(c.locked_until) > now) {
    return { ok: false, reason: 'LOCKED', until: Number(c.locked_until) };
  }
  if (!verifyPassword(pw, c.pwd_hash)) {
    const failed = Number(c.failed) + 1;
    const lock = failed >= MAX_FAILED ? now + LOCK_MS : 0;
    await db.run('UPDATE mes_credentials SET failed=?, locked_until=? WHERE user_id=?', [failed, lock, userId]);
    return { ok: false, reason: lock ? 'LOCKED' : 'BAD_CREDENTIALS', attemptsLeft: Math.max(0, MAX_FAILED - failed) };
  }
  await db.run('UPDATE mes_credentials SET failed=0, locked_until=0, last_login=? WHERE user_id=?', [now, userId]);
  return { ok: true, mustChange: !!Number(c.must_change) };
}

/* ------------------------------------------------------------- sessions -- */
async function createSession(userId, plantId, meta) {
  const raw = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const expires = now + config.sessionTtlHours * 3600 * 1000;
  await db.run(
    'INSERT INTO mes_sessions (token, user_id, plant_id, created_at, last_seen, expires_at, ua, ip, revoked) VALUES (?,?,?,?,?,?,?,?,0)',
    [sha256(raw), userId, plantId || null, now, now, expires, (meta && meta.ua) || '', (meta && meta.ip) || '']
  );
  return { token: raw, expiresAt: expires };
}

async function resolveSession(rawToken) {
  if (!rawToken) return null;
  const rows = await db.query('SELECT * FROM mes_sessions WHERE token = ?', [sha256(rawToken)]);
  const s = rows[0];
  if (!s || Number(s.revoked)) return null;
  if (Number(s.expires_at) < Date.now()) return null;
  return {
    tokenHash: s.token, userId: s.user_id, plantId: s.plant_id,
    createdAt: Number(s.created_at), expiresAt: Number(s.expires_at),
    ua: s.ua, ip: s.ip
  };
}

async function touchSession(tokenHash, plantId) {
  await db.run('UPDATE mes_sessions SET last_seen=?' + (plantId ? ', plant_id=?' : '') + ' WHERE token=?',
    plantId ? [Date.now(), plantId, tokenHash] : [Date.now(), tokenHash]);
}

async function revokeSession(tokenHash) {
  await db.run('UPDATE mes_sessions SET revoked=1 WHERE token=?', [tokenHash]);
}
async function revokeUserSessions(userId) {
  await db.run('UPDATE mes_sessions SET revoked=1 WHERE user_id=?', [userId]);
}
async function revokeAllSessions() {
  await db.run('UPDATE mes_sessions SET revoked=1 WHERE revoked=0', []);
}
async function listSessions() {
  return db.query('SELECT token, user_id, plant_id, created_at, last_seen, expires_at, ua, ip, revoked FROM mes_sessions WHERE revoked=0 AND expires_at > ? ORDER BY last_seen DESC', [Date.now()]);
}
async function pruneSessions() {
  const r = await db.run('DELETE FROM mes_sessions WHERE expires_at < ?', [Date.now() - 7 * 86400000]);
  return r.changes;
}

/* ------------------------------------------------------------- api keys -- */
async function createApiKey(name, scopes, actor) {
  const id = 'AK-' + crypto.randomBytes(6).toString('hex');
  const prefix = crypto.randomBytes(4).toString('hex');
  const secret = crypto.randomBytes(24).toString('base64url');
  const full = `mes_${prefix}_${secret}`;
  await db.run(
    'INSERT INTO mes_apikeys (id, name, prefix, hash, scopes, created_at, created_by, last_used, calls, disabled) VALUES (?,?,?,?,?,?,?,0,0,0)',
    [id, name, prefix, sha256(full), JSON.stringify(scopes || ['read']), Date.now(), actor || '']
  );
  return { id, name, prefix, key: full, scopes: scopes || ['read'] };
}

async function resolveApiKey(raw) {
  if (!raw || !/^mes_/.test(raw)) return null;
  const rows = await db.query('SELECT * FROM mes_apikeys WHERE hash = ? AND disabled = 0', [sha256(raw)]);
  const k = rows[0];
  if (!k) return null;
  await db.run('UPDATE mes_apikeys SET last_used=?, calls=calls+1 WHERE id=?', [Date.now(), k.id]);
  let scopes = ['read'];
  try { scopes = JSON.parse(k.scopes); } catch (e) { /* noop */ }
  return { id: k.id, name: k.name, scopes };
}

module.exports = {
  hashPassword, verifyPassword, sha256,
  ensureAccounts, credential, setPassword, setDisabled, checkPassword,
  createSession, resolveSession, touchSession, revokeSession, revokeUserSessions,
  revokeAllSessions, listSessions, pruneSessions,
  createApiKey, resolveApiKey,
  MAX_FAILED
};

/* ==========================================================================
 * Nxtcell MES server — routes/api.js
 * Authentication, world bootstrap, the command endpoint and presence.
 * ========================================================================== */
'use strict';
const config = require('../config');
const log = require('../log');
const auth = require('../auth');
const hub = require('../hub');
const { json, fail, readJson, bearer } = require('../http');
const { Store, submit, journalSince, journalCount } = require('../store');

const loginAttempts = new Map();

function rateLogin(ip) {
  const now = Date.now();
  let rec = loginAttempts.get(ip);
  if (!rec || now - rec.start > config.rateWindowMs) { rec = { start: now, n: 0 }; loginAttempts.set(ip, rec); }
  rec.n += 1;
  if (loginAttempts.size > 5000) loginAttempts.clear();
  return rec.n <= config.rateMaxLogins;
}

/** The console setting wins when set; otherwise the deploy-time default. */
function demoAllowed() {
  const f = Store.config.features || {};
  return f.demoAccounts == null ? config.allowDemoLogin : !!f.demoAccounts;
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id, name: u.name, email: u.email, roles: u.roles || [],
    defaultPlantId: u.defaultPlantId, employeeNo: u.employeeNo,
    department: u.department, shift: u.shift, active: u.active !== false
  };
}

function findUser(identifier) {
  const DB = Store.world.MES.db;
  const id = String(identifier || '').trim();
  if (!id) return null;
  let u = DB.get('users', id);
  if (u) return u;
  const lower = id.toLowerCase();
  return DB.all('users').find((x) =>
    (x.email && x.email.toLowerCase() === lower) ||
    (x.employeeNo && String(x.employeeNo).toLowerCase() === lower) ||
    (x.username && String(x.username).toLowerCase() === lower)
  ) || null;
}

function register(router) {
  /* ------------------------------------------------------------- health -- */
  router.get('/api/health', async (req, res) => {
    // Answers 200 from the moment the port is bound, so a platform health
    // check never kills the instance while the reference plant is building.
    const state = require('../index').state;
    const ready = !!state.ready && !!Store.world;
    json(res, 200, {
      status: ready ? 'ok' : (state.bootError ? 'error' : 'starting'),
      ready,
      phase: state.bootPhase,
      error: state.bootError || undefined,
      version: ready ? Store.world.MES.db.version : undefined,
      uptimeSec: Math.round(process.uptime()),
      seq: Store.seq,
      rows: ready ? Store.world.MES.db.totalRows() : 0,
      connections: hub.clients.size,
      driver: require('../db').kind,
      serverTime: Date.now()
    });
  });

  /* ------------------------------------------- unauthenticated config --- */
  router.get('/api/config', async (req, res) => {
    json(res, 200, {
      config: hub.publicConfig(),
      allowDemoLogin: demoAllowed(),
      serverTime: Date.now(),
      liveSync: true
    });
  });

  /** Directory of sign-in identities, used by the demo account picker. */
  router.get('/api/directory', async (req, res) => {
    if (!demoAllowed()) return json(res, 200, { users: [] });
    const DB = Store.world.MES.db;
    const roles = Store.world.MES.rbac.ROLE_DEFS;
    const picks = [];
    for (const r of roles) {
      const u = DB.all('users').find((x) => (x.roles || [])[0] === r.code && x.active !== false);
      if (u) picks.push({ id: u.id, name: u.name, role: r.code, roleName: r.name, color: r.color, plantId: u.defaultPlantId, department: u.department });
    }
    json(res, 200, { users: picks, hint: config.demoPassword ? 'Demo password applies to every listed account.' : '' });
  });

  /* --------------------------------------------------------------- auth -- */
  router.post('/api/auth/login', async (req, res) => {
    const ip = hub.clientIp(req);
    if (!rateLogin(ip)) return fail(res, 429, 'RATE_LIMIT', 'Too many sign-in attempts. Wait a minute and try again.');
    const body = await readJson(req);
    const u = findUser(body.userId || body.username || body.email);
    if (!u) return fail(res, 401, 'BAD_CREDENTIALS', 'That user id, email or employee number was not recognised.');
    if (u.active === false) return fail(res, 403, 'USER_INACTIVE', 'This account is deactivated.');

    const check = await auth.checkPassword(u.id, body.password || '', u);
    if (!check.ok) {
      log.warn('login failed', { user: u.id, ip, reason: check.reason });
      if (check.reason === 'LOCKED') return fail(res, 423, 'LOCKED', 'Account locked after repeated failures. Try again in 10 minutes.', { until: check.until });
      return fail(res, 401, 'BAD_CREDENTIALS', 'Password not accepted.', { attemptsLeft: check.attemptsLeft });
    }
    const DB = Store.world.MES.db;
    const plantId = (body.plantId && DB.get('plants', body.plantId)) ? body.plantId : u.defaultPlantId;
    const session = await auth.createSession(u.id, plantId, { ua: String(req.headers['user-agent'] || '').slice(0, 200), ip });
    log.info('login', { user: u.id, ip });
    json(res, 200, {
      token: session.token, expiresAt: session.expiresAt,
      user: publicUser(u), plantId, mustChangePassword: check.mustChange,
      config: hub.publicConfig()
    });
  });

  router.post('/api/auth/logout', async (req, res) => {
    const s = await auth.resolveSession(bearer(req));
    if (s) await auth.revokeSession(s.tokenHash);
    json(res, 200, { ok: true });
  });

  router.get('/api/auth/me', requireSession(async (req, res, ctx) => {
    json(res, 200, {
      user: publicUser(ctx.user), plantId: ctx.session.plantId,
      expiresAt: ctx.session.expiresAt,
      permissions: Store.world.MES.rbac.PERMISSIONS
        .filter((p) => Store.world.MES.rbac.can(p.key, ctx.user)).map((p) => p.key)
    });
  }));

  router.post('/api/auth/password', requireSession(async (req, res, ctx) => {
    const body = await readJson(req);
    const check = await auth.checkPassword(ctx.user.id, body.current || '');
    if (!check.ok) return fail(res, 401, 'BAD_CREDENTIALS', 'Current password not accepted.');
    const err = passwordProblem(body.next || '');
    if (err) return fail(res, 400, 'WEAK_PASSWORD', err);
    await auth.setPassword(ctx.user.id, body.next, false);
    await require('../store').adminLog(ctx.user.id, 'password.self-change', {});
    json(res, 200, { ok: true });
  }));

  /* ---------------------------------------------------------- bootstrap -- */
  router.get('/api/bootstrap', requireSession(async (req, res, ctx) => {
    const entries = await journalSince(0, 20000);
    Store.stats.bootstraps++;
    json(res, 200, {
      epoch: Store.epoch,
      seed: Store.seed,
      seq: Store.seq,
      serverTime: Date.now(),
      journal: entries,
      session: { user: publicUser(ctx.user), plantId: ctx.session.plantId, expiresAt: ctx.session.expiresAt },
      config: hub.publicConfig(),
      presence: hub.presenceList(),
      stateHash: Store.world.MES.engine.stateHash(),
      version: Store.world.MES.db.version
    });
  }));

  router.get('/api/journal', requireSession(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const since = Number(u.searchParams.get('since')) || 0;
    const entries = await journalSince(since, Number(u.searchParams.get('limit')) || 5000);
    json(res, 200, { since, to: Store.seq, entries });
  }));

  /* ----------------------------------------------------------- commands -- */
  router.post('/api/commands', requireSession(async (req, res, ctx) => {
    const body = await readJson(req);
    const envelopes = Array.isArray(body.commands) ? body.commands : [body];
    const out = [];
    for (const env of envelopes) {
      try {
        const h = Store.world.MES.engine.handlers[env.n];
        if (h && h.perm && !Store.world.MES.rbac.can(h.perm, ctx.user)) {
          out.push({ ok: false, cid: env.cid || null, code: 'FORBIDDEN', message: 'Your role does not permit ' + env.n + ' (' + h.perm + ').' });
          continue;
        }
        if (h && h.sign && Store.config.policy.signatureRequiresPassword) {
          const check = await auth.checkPassword(ctx.user.id, env.password || '');
          if (!check.ok) { out.push({ ok: false, cid: env.cid, code: 'SIGNATURE_REJECTED', message: 'Electronic signature failed — password not accepted' }); continue; }
        }
        delete env.password;
        const r = await submit(env, { userId: ctx.user.id, plantId: ctx.session.plantId });
        out.push({ ok: true, cid: env.cid || null, seq: r.seq, digest: r.digest, at: r.at, clamped: r.clamped, sig: r.sig });
        hub.broadcast({ type: 'commit', e: r.entry });
        hub.fireWebhooks(r.entry);
      } catch (e) {
        out.push({ ok: false, cid: env.cid || null, code: e.code || 'ERROR', message: e.message });
      }
    }
    const anyFail = out.some((r) => !r.ok);
    json(res, anyFail && out.length === 1 ? (out[0].code === 'FORBIDDEN' ? 403 : 422) : 200,
      out.length === 1 ? out[0] : { results: out });
  }));

  /* ----------------------------------------------------------- presence -- */
  router.get('/api/presence', requireSession(async (req, res) => {
    json(res, 200, { users: hub.presenceList(), connections: hub.clients.size, seq: Store.seq });
  }));

  router.get('/api/stats', requireSession(async (req, res) => {
    const DB = Store.world.MES.db;
    json(res, 200, {
      seq: Store.seq,
      journalEntries: await journalCount(),
      rows: DB.totalRows(),
      collections: DB.stats().slice(0, 25),
      connections: hub.clients.size,
      presence: hub.presenceList().length,
      epoch: Store.epoch, seed: Store.seed,
      buildMs: Store.world.buildMs,
      bootAt: Store.bootAt,
      uptimeSec: Math.round(process.uptime()),
      memoryMB: Math.round(process.memoryUsage().heapUsed / 1048576),
      counters: Store.stats,
      driver: require('../db').kind,
      node: process.version
    });
  }));
}

/* ----------------------------------------------------------- middleware -- */
function requireSession(handler, permission) {
  return async (req, res, params) => {
    const token = bearer(req);
    const session = await auth.resolveSession(token);
    if (!session) return fail(res, 401, 'UNAUTHORISED', 'Sign in to continue.');
    const user = Store.world.MES.db.get('users', session.userId);
    if (!user) return fail(res, 401, 'UNKNOWN_USER', 'Session user no longer exists.');
    if (permission && !Store.world.MES.rbac.can(permission, user)) {
      return fail(res, 403, 'FORBIDDEN', 'Your role does not permit this (' + permission + ').');
    }
    await auth.touchSession(session.tokenHash);
    return handler(req, res, { session, user, params });
  };
}

function passwordProblem(pw) {
  const p = Store.config.policy;
  if (String(pw).length < (p.passwordMinLength || 10)) return `Password must be at least ${p.passwordMinLength || 10} characters.`;
  if (p.passwordRequireMixed && !(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw))) {
    return 'Password must mix upper case, lower case and digits.';
  }
  return null;
}

module.exports = { register, requireSession, publicUser, passwordProblem, findUser };

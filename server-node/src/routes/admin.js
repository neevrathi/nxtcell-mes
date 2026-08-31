/* ==========================================================================
 * Nxtcell MES server — routes/admin.js
 * The configuration back end: branding, feature flags, policy, users and
 * passwords, live sessions, data reset and re-seed, backup / restore,
 * journal compaction, API keys, webhooks and the administrative log.
 * Every mutating call is written to mes_admin_log with the acting user.
 * ========================================================================== */
'use strict';
const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const log = require('../log');
const auth = require('../auth');
const hub = require('../hub');
const store = require('../store');
const { Store } = store;
const { json, fail, readJson } = require('../http');
const { requireSession, publicUser, passwordProblem, findUser } = require('./api');

const SECTIONS = ['branding', 'features', 'policy', 'targets', 'ui'];

function register(router) {
  const admin = (perm, fn) => requireSession(fn, perm);

  /* ------------------------------------------------------- configuration -- */
  router.get('/api/admin/config', admin('adm.config.manage', async (req, res) => {
    json(res, 200, { config: Store.config, defaults: store.DEFAULT_CONFIG, sections: SECTIONS });
  }));

  router.patch('/api/admin/config/:section', admin('adm.config.manage', async (req, res, ctx) => {
    const section = ctx.params.section;
    if (SECTIONS.indexOf(section) < 0) return fail(res, 404, 'NO_SECTION', 'Unknown configuration section.');
    const patch = await readJson(req);
    const merged = await store.saveConfigSection(section, patch, ctx.user.id);
    await store.adminLog(ctx.user.id, 'config.update', { section, keys: Object.keys(patch) }, hub.clientIp(req));
    hub.configChanged();
    json(res, 200, { section, config: merged });
  }));

  router.post('/api/admin/config/:section/reset', admin('adm.config.manage', async (req, res, ctx) => {
    const section = ctx.params.section;
    if (SECTIONS.indexOf(section) < 0) return fail(res, 404, 'NO_SECTION', 'Unknown configuration section.');
    const cfg = await store.resetConfigSection(section, ctx.user.id);
    hub.configChanged();
    json(res, 200, { section, config: cfg });
  }));

  /* --------------------------------------------------------------- users -- */
  router.get('/api/admin/users', admin('adm.user.manage', async (req, res) => {
    const DB = Store.world.MES.db;
    const creds = await db.query('SELECT user_id, must_change, disabled, failed, locked_until, last_login FROM mes_credentials', []);
    const byId = new Map(creds.map((c) => [c.user_id, c]));
    const online = new Set(hub.presenceList().map((p) => p.id));
    json(res, 200, {
      users: DB.all('users').map((u) => {
        const c = byId.get(u.id) || {};
        return Object.assign(publicUser(u), {
          hasCredential: byId.has(u.id),
          mustChange: !!Number(c.must_change),
          disabled: !!Number(c.disabled),
          failed: Number(c.failed || 0),
          lockedUntil: Number(c.locked_until || 0),
          lastLogin: Number(c.last_login || 0),
          online: online.has(u.id)
        });
      }),
      roles: Store.world.MES.rbac.ROLE_DEFS.map((r) => ({ code: r.code, name: r.name, color: r.color, desc: r.desc, grants: r.grants })),
      permissions: Store.world.MES.rbac.PERMISSIONS
    });
  }));

  router.post('/api/admin/users/:id/password', admin('adm.user.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const u = Store.world.MES.db.get('users', ctx.params.id);
    if (!u) return fail(res, 404, 'NO_USER', 'No such user.');
    const pw = body.password || generatePassword();
    const problem = passwordProblem(pw);
    if (body.password && problem) return fail(res, 400, 'WEAK_PASSWORD', problem);
    await auth.setPassword(u.id, pw, body.mustChange !== false);
    if (body.revokeSessions !== false) await auth.revokeUserSessions(u.id);
    await store.adminLog(ctx.user.id, 'user.password.reset', { target: u.id }, hub.clientIp(req));
    json(res, 200, { ok: true, userId: u.id, password: body.password ? undefined : pw, mustChange: body.mustChange !== false });
  }));

  router.post('/api/admin/users/:id/disable', admin('adm.user.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const u = Store.world.MES.db.get('users', ctx.params.id);
    if (!u) return fail(res, 404, 'NO_USER', 'No such user.');
    if (u.id === ctx.user.id && body.disabled) return fail(res, 400, 'SELF_LOCKOUT', 'You cannot disable your own account.');
    await auth.setDisabled(u.id, !!body.disabled);
    await store.adminLog(ctx.user.id, 'user.disable', { target: u.id, disabled: !!body.disabled }, hub.clientIp(req));
    json(res, 200, { ok: true, userId: u.id, disabled: !!body.disabled });
  }));

  router.post('/api/admin/users/:id/unlock', admin('adm.user.manage', async (req, res, ctx) => {
    await db.run('UPDATE mes_credentials SET failed=0, locked_until=0 WHERE user_id=?', [ctx.params.id]);
    await store.adminLog(ctx.user.id, 'user.unlock', { target: ctx.params.id }, hub.clientIp(req));
    json(res, 200, { ok: true });
  }));

  /* ------------------------------------------------------------ sessions -- */
  router.get('/api/admin/sessions', admin('adm.user.manage', async (req, res) => {
    const rows = await auth.listSessions();
    const DB = Store.world.MES.db;
    json(res, 200, {
      sessions: rows.map((s) => {
        const u = DB.get('users', s.user_id);
        return {
          id: String(s.token).slice(0, 12),
          token: s.token,
          userId: s.user_id,
          userName: u ? u.name : s.user_id,
          role: u ? (u.roles || [])[0] : '',
          plantId: s.plant_id,
          createdAt: Number(s.created_at),
          lastSeen: Number(s.last_seen),
          expiresAt: Number(s.expires_at),
          ua: s.ua, ip: s.ip
        };
      }),
      live: hub.presenceList(),
      connections: hub.clients.size
    });
  }));

  router.delete('/api/admin/sessions/:token', admin('adm.user.manage', async (req, res, ctx) => {
    await db.run('UPDATE mes_sessions SET revoked=1 WHERE token=?', [ctx.params.token]);
    await store.adminLog(ctx.user.id, 'session.revoke', { token: String(ctx.params.token).slice(0, 12) }, hub.clientIp(req));
    json(res, 200, { ok: true });
  }));

  router.post('/api/admin/sessions/revoke-all', admin('adm.user.manage', async (req, res, ctx) => {
    await auth.revokeAllSessions();
    await store.adminLog(ctx.user.id, 'session.revoke-all', {}, hub.clientIp(req));
    hub.broadcast({ type: 'unauthorised', reason: 'All sessions were revoked by an administrator.' });
    json(res, 200, { ok: true });
  }));

  /* ------------------------------------------------------- data lifecycle -- */
  router.post('/api/admin/reset', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const scope = ['transactions', 'world', 'all'].indexOf(body.scope) >= 0 ? body.scope : 'transactions';
    if (body.confirm !== 'RESET') return fail(res, 400, 'CONFIRM_REQUIRED', 'Send { "confirm": "RESET" } to proceed.');
    if (body.backup !== false) await store.createBackup('pre-reset (' + scope + ')', ctx.user.id);
    const out = await store.reset(scope, { seed: body.seed, epoch: body.epoch }, ctx.user.id);
    hub.reloadAll('Data was reset by ' + ctx.user.name + ' (' + scope + ').');
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  router.post('/api/admin/rebuild', admin('adm.config.manage', async (req, res, ctx) => {
    const out = await store.rebuild();
    await store.adminLog(ctx.user.id, 'system.rebuild', out, hub.clientIp(req));
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  router.post('/api/admin/compact', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const out = await store.compact(body.keepLast != null ? body.keepLast : 5000, ctx.user.id);
    hub.reloadAll('The command journal was compacted.');
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  /* ---------------------------------------------------------- backups ---- */
  router.get('/api/admin/backups', admin('adm.config.manage', async (req, res) => {
    json(res, 200, { backups: await store.listBackups() });
  }));

  router.post('/api/admin/backups', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const out = await store.createBackup(body.label || 'manual', ctx.user.id);
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  router.get('/api/admin/backups/:id/export', admin('adm.config.manage', async (req, res, ctx) => {
    const payload = await store.exportBackup(ctx.params.id);
    if (!payload) return fail(res, 404, 'NO_BACKUP', 'Backup not found.');
    json(res, 200, payload, { 'content-disposition': `attachment; filename="${ctx.params.id}.json"` });
  }));

  router.post('/api/admin/backups/:id/restore', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    if (body.confirm !== 'RESTORE') return fail(res, 400, 'CONFIRM_REQUIRED', 'Send { "confirm": "RESTORE" } to proceed.');
    await store.createBackup('pre-restore', ctx.user.id);
    const out = await store.restoreBackup(ctx.params.id, ctx.user.id);
    hub.reloadAll('A backup was restored by ' + ctx.user.name + '.');
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  router.delete('/api/admin/backups/:id', admin('adm.config.manage', async (req, res, ctx) => {
    await store.deleteBackup(ctx.params.id, ctx.user.id);
    json(res, 200, { ok: true });
  }));

  router.post('/api/admin/import', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req, 32 * 1024 * 1024);
    if (body.confirm !== 'RESTORE') return fail(res, 400, 'CONFIRM_REQUIRED', 'Send { "confirm": "RESTORE" } with the payload.');
    await store.createBackup('pre-import', ctx.user.id);
    const out = await store.restoreBackup(body.payload, ctx.user.id);
    hub.reloadAll('A snapshot was imported by ' + ctx.user.name + '.');
    json(res, 200, Object.assign({ ok: true }, out));
  }));

  /* ---------------------------------------------------------- api keys --- */
  router.get('/api/admin/apikeys', admin('adm.integration.manage', async (req, res) => {
    const rows = await db.query('SELECT id, name, prefix, scopes, created_at, created_by, last_used, calls, disabled FROM mes_apikeys ORDER BY created_at DESC', []);
    json(res, 200, {
      keys: rows.map((k) => ({
        id: k.id, name: k.name, prefix: k.prefix, scopes: safeArr(k.scopes),
        createdAt: Number(k.created_at), createdBy: k.created_by,
        lastUsed: Number(k.last_used), calls: Number(k.calls), disabled: !!Number(k.disabled)
      }))
    });
  }));

  router.post('/api/admin/apikeys', admin('adm.integration.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    if (!body.name) return fail(res, 400, 'NAME_REQUIRED', 'Give the key a name so it can be recognised later.');
    const key = await auth.createApiKey(body.name, body.scopes || ['read'], ctx.user.id);
    await store.adminLog(ctx.user.id, 'apikey.create', { id: key.id, name: key.name }, hub.clientIp(req));
    json(res, 200, Object.assign({ ok: true, notice: 'This is the only time the key is shown.' }, key));
  }));

  router.delete('/api/admin/apikeys/:id', admin('adm.integration.manage', async (req, res, ctx) => {
    await db.run('DELETE FROM mes_apikeys WHERE id=?', [ctx.params.id]);
    await store.adminLog(ctx.user.id, 'apikey.delete', { id: ctx.params.id }, hub.clientIp(req));
    json(res, 200, { ok: true });
  }));

  /* ---------------------------------------------------------- webhooks --- */
  router.get('/api/admin/webhooks', admin('adm.integration.manage', async (req, res) => {
    const rows = await db.query('SELECT id, name, url, events, enabled, created_at, last_status, last_at, failures FROM mes_webhooks ORDER BY created_at DESC', []);
    json(res, 200, {
      webhooks: rows.map((w) => ({
        id: w.id, name: w.name, url: w.url, events: safeArr(w.events),
        enabled: !!Number(w.enabled), createdAt: Number(w.created_at),
        lastStatus: Number(w.last_status), lastAt: Number(w.last_at), failures: Number(w.failures)
      })),
      commands: Object.keys(Store.world.MES.engine.handlers).sort()
    });
  }));

  router.post('/api/admin/webhooks', admin('adm.integration.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    if (!/^https?:\/\//.test(body.url || '')) return fail(res, 400, 'BAD_URL', 'A webhook needs an http(s) URL.');
    const id = 'WH-' + crypto.randomBytes(5).toString('hex');
    const secret = crypto.randomBytes(24).toString('base64url');
    await db.run('INSERT INTO mes_webhooks (id, name, url, events, secret, enabled, created_at, last_status, last_at, failures) VALUES (?,?,?,?,?,?,?,0,0,0)',
      [id, body.name || 'webhook', body.url, JSON.stringify(body.events || ['*']), secret, body.enabled === false ? 0 : 1, Date.now()]);
    await store.adminLog(ctx.user.id, 'webhook.create', { id, url: body.url }, hub.clientIp(req));
    json(res, 200, { ok: true, id, secret, notice: 'Payloads are signed with HMAC-SHA256 in the x-mes-signature header.' });
  }));

  router.patch('/api/admin/webhooks/:id', admin('adm.integration.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const sets = [], vals = [];
    if (body.name != null) { sets.push('name=?'); vals.push(body.name); }
    if (body.url != null) { sets.push('url=?'); vals.push(body.url); }
    if (body.events != null) { sets.push('events=?'); vals.push(JSON.stringify(body.events)); }
    if (body.enabled != null) { sets.push('enabled=?'); vals.push(body.enabled ? 1 : 0); }
    if (!sets.length) return fail(res, 400, 'NOTHING_TO_DO', 'No changes supplied.');
    vals.push(ctx.params.id);
    await db.run(`UPDATE mes_webhooks SET ${sets.join(',')} WHERE id=?`, vals);
    json(res, 200, { ok: true });
  }));

  router.delete('/api/admin/webhooks/:id', admin('adm.integration.manage', async (req, res, ctx) => {
    await db.run('DELETE FROM mes_webhooks WHERE id=?', [ctx.params.id]);
    await store.adminLog(ctx.user.id, 'webhook.delete', { id: ctx.params.id }, hub.clientIp(req));
    json(res, 200, { ok: true });
  }));

  router.post('/api/admin/webhooks/:id/test', admin('adm.integration.manage', async (req, res, ctx) => {
    const rows = await db.query('SELECT * FROM mes_webhooks WHERE id=?', [ctx.params.id]);
    if (!rows.length) return fail(res, 404, 'NO_WEBHOOK', 'Webhook not found.');
    await hub.fireWebhooks({ seq: 0, n: 'system.test', p: { message: 'Test delivery from Nxtcell MES' }, t: Date.now(), u: ctx.user.id, pl: ctx.session.plantId });
    json(res, 200, { ok: true, note: 'Test queued — check the delivery status in a few seconds.' });
  }));

  /* -------------------------------------------------------- broadcast ---- */
  router.post('/api/admin/broadcast', admin('adm.config.manage', async (req, res, ctx) => {
    const body = await readJson(req);
    const n = hub.notifyAll(body.kind || 'info', body.title || 'Notice', body.message || '');
    await store.adminLog(ctx.user.id, 'broadcast', { title: body.title, reached: n }, hub.clientIp(req));
    json(res, 200, { ok: true, reached: n });
  }));

  /* ------------------------------------------------------ administration -- */
  router.get('/api/admin/log', admin('adm.audit.view', async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const limit = Math.min(Number(u.searchParams.get('limit')) || 200, 1000);
    const rows = await db.query('SELECT id, at, actor, action, detail, ip FROM mes_admin_log ORDER BY at DESC LIMIT ?', [limit]);
    const DB = Store.world.MES.db;
    json(res, 200, {
      entries: rows.map((r) => ({
        id: r.id, at: Number(r.at), actor: r.actor,
        actorName: (DB.get('users', r.actor) || {}).name || r.actor,
        action: r.action, detail: safeObj(r.detail), ip: r.ip
      }))
    });
  }));

  router.get('/api/admin/system', admin('adm.config.manage', async (req, res) => {
    json(res, 200, {
      driver: db.kind,
      node: process.version,
      env: config.env,
      uptimeSec: Math.round(process.uptime()),
      memory: process.memoryUsage(),
      epoch: Store.epoch,
      seed: Store.seed,
      seq: Store.seq,
      journalEntries: await store.journalCount(),
      rows: Store.world.MES.db.totalRows(),
      buildMs: Store.world.buildMs,
      stateHash: Store.world.MES.engine.stateHash(),
      connections: hub.clients.size,
      ephemeralSecret: !!config.ephemeralSecret,
      counters: Store.stats,
      collections: Store.world.MES.db.stats()
    });
  }));
}

function safeArr(s) { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function safeObj(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }

function generatePassword() {
  const words = ['Noida', 'Faridabad', 'Nxtcell', 'Roxneo', 'Flexpad', 'Kanban', 'Poka', 'Andon', 'Gemba', 'Takt'];
  const w = words[crypto.randomInt(words.length)];
  return w + '@' + crypto.randomInt(1000, 9999) + crypto.randomBytes(2).toString('hex');
}

module.exports = { register };

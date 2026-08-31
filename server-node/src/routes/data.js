/* ==========================================================================
 * Nxtcell MES server — routes/data.js
 * Read-only REST access to every collection, for BI tools and ERP polling.
 * Authenticates with either a user session or an API key.
 * ========================================================================== */
'use strict';
const auth = require('../auth');
const { json, fail, bearer } = require('../http');
const { Store } = require('../store');

const MAX_LIMIT = 5000;

function register(router) {
  router.get('/api/v1/collections', withAccess('read', async (req, res) => {
    const DB = Store.world.MES.db;
    json(res, 200, { collections: DB.stats(), rows: DB.totalRows(), version: DB.version });
  }));

  router.get('/api/v1/data/:collection', withAccess('read', async (req, res, ctx) => {
    const DB = Store.world.MES.db;
    const name = ctx.params.collection;
    if (DB.collections.indexOf(name) < 0) return fail(res, 404, 'NO_COLLECTION', 'Unknown collection. GET /api/v1/collections lists them.');
    const url = new URL(req.url, 'http://x');
    const limit = Math.min(Number(url.searchParams.get('limit')) || 200, MAX_LIMIT);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const sort = url.searchParams.get('sort');
    const order = (url.searchParams.get('order') || 'asc').toLowerCase();

    let rows = DB.all(name);
    // Any remaining query parameter is an equality filter on that field.
    const reserved = new Set(['limit', 'offset', 'sort', 'order', 'fields', 'q']);
    for (const [k, v] of url.searchParams.entries()) {
      if (reserved.has(k)) continue;
      rows = rows.filter((d) => String(d[k]) === v);
    }
    const q = url.searchParams.get('q');
    if (q) {
      const needle = q.toLowerCase();
      rows = rows.filter((d) => JSON.stringify(d).toLowerCase().indexOf(needle) >= 0);
    }
    if (sort) {
      rows = rows.slice().sort((a, b) => {
        const x = a[sort], y = b[sort];
        const c = x == null ? -1 : y == null ? 1 : x > y ? 1 : x < y ? -1 : 0;
        return order === 'desc' ? -c : c;
      });
    }
    const total = rows.length;
    let page = rows.slice(offset, offset + limit);
    const fields = url.searchParams.get('fields');
    if (fields) {
      const keep = fields.split(',').map((s) => s.trim());
      page = page.map((d) => { const o = {}; for (const k of keep) o[k] = d[k]; return o; });
    }
    json(res, 200, { collection: name, total, offset, limit, rows: page });
  }));

  router.get('/api/v1/data/:collection/:id', withAccess('read', async (req, res, ctx) => {
    const DB = Store.world.MES.db;
    const doc = DB.get(ctx.params.collection, ctx.params.id);
    if (!doc) return fail(res, 404, 'NOT_FOUND', 'No such document.');
    json(res, 200, doc);
  }));

  router.get('/api/v1/kpi', withAccess('read', async (req, res) => {
    const MES = Store.world.MES;
    const url = new URL(req.url, 'http://x');
    const plantId = url.searchParams.get('plant') || MES.db.all('plants')[0].id;
    const days = Number(url.searchParams.get('days')) || 7;
    let payload = {};
    try {
      payload = {
        oee: MES.analytics.oeeSummary ? MES.analytics.oeeSummary(plantId, days) : null,
        quality: MES.analytics.qualitySummary ? MES.analytics.qualitySummary(plantId, days) : null,
        output: MES.analytics.outputSummary ? MES.analytics.outputSummary(plantId, days) : null
      };
    } catch (e) { payload = { error: e.message }; }
    json(res, 200, Object.assign({ plantId, days, targets: Store.config.targets }, payload));
  }));

  router.get('/api/v1/commands', withAccess('read', async (req, res) => {
    const handlers = Store.world.MES.engine.handlers;
    json(res, 200, {
      commands: Object.keys(handlers).sort().map((n) => ({
        name: n, permission: handlers[n].perm || null,
        requiresSignature: !!handlers[n].sign, entity: handlers[n].entity || null
      }))
    });
  }));
}

function withAccess(scope, handler) {
  return async (req, res, params) => {
    const token = bearer(req) || req.headers['x-api-key'];
    if (token && /^mes_/.test(String(token))) {
      const key = await auth.resolveApiKey(String(token));
      if (!key) return fail(res, 401, 'BAD_KEY', 'API key not recognised.');
      if (key.scopes.indexOf(scope) < 0 && key.scopes.indexOf('*') < 0) {
        return fail(res, 403, 'SCOPE', 'This key does not hold the "' + scope + '" scope.');
      }
      return handler(req, res, { params, apiKey: key });
    }
    const session = await auth.resolveSession(token);
    if (!session) return fail(res, 401, 'UNAUTHORISED', 'Provide a session token or an API key.');
    const user = Store.world.MES.db.get('users', session.userId);
    if (!user) return fail(res, 401, 'UNKNOWN_USER', 'Session user no longer exists.');
    return handler(req, res, { params, session, user });
  };
}

module.exports = { register };

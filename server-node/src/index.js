#!/usr/bin/env node
/* ==========================================================================
 * Nxtcell MES server — index.js
 * Boots the database, builds the authoritative world, wires the HTTP router
 * and the WebSocket hub, and serves the client bundle.
 * ========================================================================== */
'use strict';
const http = require('http');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const log = require('./log');
const db = require('./db');
const store = require('./store');
const hub = require('./hub');
const auth = require('./auth');
const { Router, json, fail, serveStatic, cors, CSP, SECURITY_HEADERS } = require('./http');

const router = new Router();
require('./routes/api').register(router);
require('./routes/admin').register(router);
require('./routes/data').register(router);

async function handle(req, res) {
  const started = process.hrtime.bigint();
  const url = req.url || '/';
  const pathname = url.split('?')[0];

  if (cors(req, res)) return;

  try {
    const match = router.match(req.method, pathname);
    if (match && match.handler) {
      await match.handler(req, res, match.params);
    } else if (match && match.methodMismatch) {
      fail(res, 405, 'METHOD_NOT_ALLOWED', `${req.method} is not allowed on ${pathname}.`);
    } else if (pathname.startsWith('/api/')) {
      fail(res, 404, 'NOT_FOUND', 'No such endpoint. See /api/health.');
    } else if (!serveStatic(req, res, pathname, config.publicDir)) {
      // Single-page app: every unknown non-asset path renders the shell.
      if (path.extname(pathname)) fail(res, 404, 'NOT_FOUND', 'File not found.');
      else if (!serveStatic(req, res, '/index.html', config.publicDir)) {
        fail(res, 503, 'NO_BUILD', 'The client bundle has not been built. Run: node build/build.js');
      }
    }
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) log.error('request failed', { path: pathname, err: e.message, stack: (e.stack || '').split('\n')[1] });
    if (!res.writableEnded) fail(res, status, e.code || 'SERVER_ERROR', status >= 500 ? 'Something went wrong on the server.' : e.message);
  } finally {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    if (ms > 500) log.warn('slow request', { path: pathname, ms: Math.round(ms) });
  }
}

async function main() {
  log.info('starting Nxtcell MES server', { node: process.version, env: config.env, driver: config.driver });
  if (config.ephemeralSecret) log.warn('SESSION_SECRET not set — sessions will not survive a restart');

  await db.init();
  await store.boot();
  await auth.ensureAccounts(store.Store.world.MES.db.all('users'));
  await auth.pruneSessions();

  const server = http.createServer(handle);
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 70000;
  hub.attach(server);

  server.listen(config.port, config.host, () => {
    log.info('listening', { url: `http://${config.host}:${config.port}`, publicDir: config.publicDir });
  });

  // Housekeeping: expire dead sessions once an hour.
  setInterval(() => { auth.pruneSessions().catch(() => {}); }, 3600000).unref();

  const shutdown = (sig) => {
    log.info('shutting down', { sig });
    server.close(() => { db.close().finally(() => process.exit(0)); });
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (e) => log.error('unhandled rejection', { err: String(e && e.message || e) }));
}

if (require.main === module) {
  main().catch((e) => { log.error('boot failed', { err: e.message, stack: e.stack }); process.exit(1); });
}

module.exports = { handle, router, main };

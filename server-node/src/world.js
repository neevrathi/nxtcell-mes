/* ==========================================================================
 * Nxtcell MES server — world.js
 * The server runs the *exact same* domain code as the browser. The client
 * bundle's core, seed and domain modules are loaded into a Node vm context,
 * so a command evaluated on the server and the same command evaluated in a
 * browser tab produce byte-identical state. That is what lets the client
 * apply optimistically and lets the server stay authoritative without a
 * second, drifting implementation of the business rules.
 * ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const config = require('./config');
const log = require('./log');

const MANIFEST = JSON.parse(fs.readFileSync(path.join(config.root, 'build/manifest.json'), 'utf8'));
// Everything except the UI layer — the server has no DOM and needs no views.
const SERVER_MODULES = MANIFEST.js.filter((f) => !f.startsWith('app/src/ui/'));

function noop() { return undefined; }

function makeSandbox() {
  const mem = new Map();
  const localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear()
  };
  const stubEl = () => ({
    style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    appendChild: noop, removeChild: noop, remove: noop, setAttribute: noop,
    getAttribute: () => null, addEventListener: noop, removeEventListener: noop,
    querySelector: () => null, querySelectorAll: () => [], focus: noop, click: noop
  });
  const sandbox = {
    console: { log: noop, info: noop, warn: noop, error: (...a) => log.warn('world', { msg: String(a[0]) }), debug: noop },
    localStorage,
    setTimeout, clearTimeout, setInterval, clearInterval,
    queueMicrotask,
    Date, Math, JSON, Intl,
    navigator: { userAgent: 'nxtcell-mes-server', clipboard: null, language: 'en-IN' },
    document: Object.assign(stubEl(), {
      createElement: stubEl, body: stubEl(), head: stubEl(), documentElement: stubEl(),
      getElementById: () => null, readyState: 'complete', createTextNode: stubEl
    }),
    URL: { createObjectURL: () => 'blob:server', revokeObjectURL: noop },
    Blob: function Blob() {},
    location: { hash: '', href: 'http://server/', origin: 'http://server' },
    requestAnimationFrame: (f) => setTimeout(f, 0),
    cancelAnimationFrame: clearTimeout,
    matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
    fetch: undefined,
    WebSocket: undefined
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  return vm.createContext(sandbox);
}

function loadModules(ctx) {
  for (const rel of SERVER_MODULES) {
    const p = path.join(config.root, rel);
    if (!fs.existsSync(p)) { log.warn('world module missing', { rel }); continue; }
    vm.runInContext(fs.readFileSync(p, 'utf8'), ctx, { filename: rel, timeout: 30000 });
  }
}

/**
 * Build a fresh authoritative world.
 * @param {number} epoch  simulated "now" anchor — the whole reference plant is
 *                        generated relative to this instant
 * @param {number} seed   integer seed for the deterministic generator
 */
function createWorld(epoch, seed) {
  const t0 = Date.now();
  const ctx = makeSandbox();
  loadModules(ctx);
  const MES = ctx.MES;
  if (!MES || !MES.seed) throw new Error('world modules failed to load');

  MES.engine.persistEnabled = false;   // the SQL journal is the durable store
  MES.db.epoch = epoch;
  MES.seed.build(epoch, seed);

  const world = {
    ctx,
    MES,
    epoch,
    seed,
    buildMs: Date.now() - t0,
    rows: MES.db.totalRows(),
    seqApplied: 0
  };
  log.info('world built', { ms: world.buildMs, rows: world.rows, epoch, seed });
  return world;
}

/**
 * Apply one command envelope to a world.
 * `enforce` = run the RBAC check for the acting user (always true for traffic
 * arriving from a client; false when replaying our own trusted journal).
 */
function applyCommand(world, env, opts) {
  const { MES } = world;
  const { engine: E, rbac: RBAC, db: DB } = MES;
  opts = opts || {};

  const user = DB.get('users', env.u);
  if (!user) throw Object.assign(new Error('Unknown user ' + env.u), { code: 'UNKNOWN_USER' });

  const handler = E.handlers[env.n];
  if (!handler) throw Object.assign(new Error('Unknown command ' + env.n), { code: 'UNKNOWN_COMMAND' });

  const prevSession = RBAC.session;
  RBAC.session = { user, plantId: env.pl || user.defaultPlantId, loginAt: env.t, token: 'srv' };
  try {
    if (opts.enforce !== false && handler.perm) RBAC.require(handler.perm);
    const result = E.dispatch(env.n, env.p, {
      at: env.t,
      plantId: env.pl,
      source: opts.source || 'api',
      meaning: env.meaning,
      comment: env.comment,
      // Replayed history is trusted; live traffic has just been authorised
      // above and re-signs deterministically from the envelope timestamp.
      fromServer: opts.trusted === true,
      sig: opts.trusted === true ? env.sig : undefined
    });
    world.seqApplied += 1;
    // Digest is produced by the shared engine, so the browser computes the
    // identical value for the identical state change.
    return { result, digest: E.lastDigest, sig: E.handlers[env.n].sign ? lastSignature(MES) : null };
  } finally {
    RBAC.session = prevSession;
  }
}

function lastSignature(MES) {
  const arr = MES.db.all('eSignatures');
  return arr.length ? arr[arr.length - 1] : null;
}

module.exports = { createWorld, applyCommand, SERVER_MODULES };

/* ==========================================================================
 * Nxtcell MES — core/engine.js
 * Command bus. Every state change in the system goes through Engine.dispatch:
 *   1. permission check (RBAC)
 *   2. optional electronic signature
 *   3. handler executes against the document store
 *   4. immutable audit record is written
 *   5. command is appended to the durable journal (event sourcing)
 *   6. the change is replicated to the server (multi-user mode) or to
 *      localStorage (standalone mode)
 *   7. subscribers are notified so the UI re-renders
 *
 * Because the world is generated deterministically from a fixed epoch and all
 * user changes live in the journal, the full state is reproducible byte-for-byte
 * from a few kilobytes of storage — which is also what lets every connected
 * browser and the authoritative Node server stay bit-identical.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util, RBAC = MES.rbac;

  const STORE_KEY = 'nxtcell.mes.journal.v4';
  const EPOCH_KEY = 'nxtcell.mes.epoch.v4';
  const PREF_KEY = 'nxtcell.mes.prefs.v4';

  const Engine = (MES.engine = {
    handlers: Object.create(null),
    journal: [],
    replaying: false,
    seq: 0,
    listeners: [],
    lastError: null,
    lastDigest: null,
    persistEnabled: true,
    /** Replication sink. Set by core/net.js when a server session is live. */
    remote: null,
    /** Monotonic id for optimistic commands awaiting server acknowledgement. */
    cidSeq: 0
  });

  /* ------------------------------------------------------------ storage -- */
  function safeGet(k) { try { return global.localStorage ? localStorage.getItem(k) : null; } catch (e) { return null; } }
  function safeSet(k, v) { try { if (global.localStorage) localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function safeDel(k) { try { if (global.localStorage) localStorage.removeItem(k); } catch (e) { /* noop */ } }
  Engine._safeGet = safeGet; Engine._safeSet = safeSet; Engine._safeDel = safeDel;

  Engine.loadEpoch = function () {
    let e = Number(safeGet(EPOCH_KEY));
    if (!e || isNaN(e)) {
      // Anchor the simulated world to the most recent hour boundary so shift
      // maths lines up with a real working day.
      const d = new Date();
      d.setMinutes(0, 0, 0);
      e = d.getTime();
      safeSet(EPOCH_KEY, String(e));
    }
    DB.epoch = e;
    return e;
  };

  Engine.loadJournal = function () {
    const raw = safeGet(STORE_KEY);
    if (!raw) { Engine.journal = []; return Engine.journal; }
    try {
      const j = JSON.parse(raw);
      Engine.journal = Array.isArray(j) ? j : [];
    } catch (e) { Engine.journal = []; }
    return Engine.journal;
  };

  Engine.persist = U.debounce(function () {
    if (!Engine.persistEnabled) return;
    const ok = safeSet(STORE_KEY, JSON.stringify(Engine.journal));
    if (!ok) {
      if (!Engine._warned) {
        Engine._warned = true;
        MES.bus && MES.bus.emit('toast', { kind: 'warn', title: 'Local persistence unavailable', msg: 'Changes stay in this tab only.' });
      }
    }
  }, 400);

  Engine.prefs = function () {
    try { return JSON.parse(safeGet(PREF_KEY) || '{}'); } catch (e) { return {}; }
  };
  Engine.setPref = function (k, v) {
    const p = Engine.prefs(); p[k] = v; safeSet(PREF_KEY, JSON.stringify(p));
  };

  Engine.resetWorld = function () {
    safeDel(STORE_KEY); safeDel(EPOCH_KEY);
    Engine.journal = [];
  };

  /* ------------------------------------------------------- registration -- */
  /**
   * @param {string} name  dot-separated command name, e.g. "wo.release"
   * @param {object} def   { perm, sign, describe(p, res), fn(payload, ctx) }
   */
  Engine.register = function (name, def) {
    Engine.handlers[name] = Object.assign({ name }, def);
    return def;
  };

  Engine.has = (name) => !!Engine.handlers[name];

  Engine.newCid = function () {
    Engine.cidSeq += 1;
    return (Engine.clientId || 'c') + '-' + Engine.cidSeq;
  };

  /* ------------------------------------------------------------ dispatch -- */
  /**
   * @param {string} name
   * @param {object} payload
   * @param {object} [opts]
   *   at         explicit timestamp (replay / server-ordered application)
   *   actorId    act as this user instead of the session user
   *   plantId    plant context override
   *   sig        pre-existing electronic signature to attach
   *   fromServer true when the server has already ordered and authorised this
   *   nested     internal — suppresses the change notification
   *   source     audit provenance tag
   */
  Engine.dispatch = function (name, payload, opts) {
    const h = Engine.handlers[name];
    if (!h) throw new Error('Unknown command: ' + name);
    payload = payload || {};
    opts = opts || {};

    // Commands the server has already ordered, and commands being replayed out
    // of the durable journal, are trusted: they were authorised when first
    // accepted and re-checking would fail if a role changed since.
    const trusted = Engine.replaying || opts.fromServer === true;

    if (!trusted && h.perm) RBAC.require(h.perm);

    const actor = (opts.actorId ? DB.get('users', opts.actorId) : null) || RBAC.user();

    const ctx = {
      at: opts.at != null ? opts.at : Date.now(),
      user: actor,
      userId: actor ? actor.id : 'SYSTEM',
      plantId: opts.plantId || RBAC.plantId(),
      replaying: Engine.replaying,
      remote: opts.fromServer === true,
      dispatch: (n, p, o) => Engine.dispatch(n, p, Object.assign({ nested: true, at: ctx.at, actorId: ctx.userId }, o))
    };
    if (ctx.at == null) ctx.at = Date.now();

    let signature = null;
    if (h.sign) {
      if (trusted) signature = opts.sig || null;
      // The timestamp is passed in explicitly so a signature generated in the
      // browser and the same signature regenerated on the server hash alike.
      else signature = RBAC.sign(h.sign, h.refType || name, payload.id || payload.refId, opts.meaning, opts.comment, ctx.at);
    }
    if (signature) { DB.insert('eSignatures', signature); ctx.signature = signature; }

    let result;
    try {
      result = h.fn(payload, ctx);
    } catch (err) {
      Engine.lastError = err;
      if (!Engine.replaying) throw err;
      // A replayed command that no longer applies is skipped rather than fatal.
      console.warn('[engine] replay skipped', name, err.message);
      return null;
    }

    // ---- audit ----
    const auditRec = {
      id: DB.nextId('auditLog'),
      at: ctx.at,
      seq: ++Engine.seq,
      userId: ctx.userId,
      userName: actor ? actor.name : 'System',
      plantId: ctx.plantId,
      command: name,
      entity: (result && result.__entity) || h.entity || '',
      entityId: (result && result.__entityId) || payload.id || '',
      summary: h.describe ? h.describe(payload, result, ctx) : name,
      before: (result && result.__before) || null,
      after: (result && result.__after) || null,
      signatureId: signature ? signature.id : null,
      source: Engine.replaying ? 'replay' : opts.source || (opts.fromServer ? 'peer' : 'ui'),
      ip: '10.42.7.' + (17 + (U.hashStr(ctx.userId) % 40)),
      hash: U.hashStr([name, ctx.userId, ctx.at, JSON.stringify(payload).slice(0, 400)].join('|')).toString(16)
    };
    if (!h.noAudit) DB.insert('auditLog', auditRec);

    // Fingerprint of the state change — compared across every replica.
    Engine.lastDigest = Engine.digestOf(h.noAudit ? null : auditRec);

    // ---- journal + replication ----
    if (!Engine.replaying && !h.transient) {
      const entry = {
        n: name, p: payload, t: ctx.at, u: ctx.userId, pl: ctx.plantId,
        sig: signature || undefined
      };
      Engine.journal.push(entry);
      if (Engine.remote && !opts.fromServer) {
        entry.cid = Engine.newCid();
        try { Engine.remote.send(entry, Engine.lastDigest, opts); }
        catch (e) { console.warn('[engine] replication failed', e); }
      } else {
        Engine.persist();
      }
    }

    if (!Engine.replaying && !opts.nested) Engine.notify(name, result);
    return result;
  };

  Engine.try = function (name, payload, opts) {
    try { return { ok: true, result: Engine.dispatch(name, payload, opts) }; }
    catch (e) { return { ok: false, error: e }; }
  };

  Engine.replay = function () {
    Engine.replaying = true;
    let applied = 0;
    for (const e of Engine.journal) {
      try {
        Engine.dispatch(e.n, e.p, { at: e.t, actorId: e.u, plantId: e.pl, sig: e.sig, source: 'replay' });
        applied++;
      } catch (err) { console.warn('[engine] replay error', e.n, err); }
    }
    Engine.replaying = false;
    return applied;
  };

  /* ------------------------------------------------------- consistency -- */
  /**
   * Fingerprint of the most recent state change. Identical inputs applied in
   * an identical order always produce an identical digest, so any two replicas
   * can detect divergence in constant time after every single command.
   */
  Engine.digestOf = function (rec) {
    const parts = rec
      ? [rec.id, rec.hash, rec.entity, rec.entityId, rec.summary]
      : ['-', '-', '-', '-', '-'];
    parts.push(DB.totalRows(), Engine.seq);
    return U.hashStr(parts.join('|')).toString(36);
  };

  /** Whole-of-store fingerprint, used for the periodic background audit. */
  Engine.stateHash = function () {
    let s = '';
    for (const c of DB.collections) s += DB.count(c) + ',';
    const al = DB.all('auditLog');
    s += '|' + (al.length ? al[al.length - 1].hash : '-') + '|' + Engine.seq + '|' + Engine.journal.length;
    return U.hashStr(s).toString(36);
  };

  /* ------------------------------------------------------------- events -- */
  Engine.subscribe = function (fn) {
    Engine.listeners.push(fn);
    return () => { Engine.listeners = Engine.listeners.filter((f) => f !== fn); };
  };
  Engine.notify = function (name, result) {
    for (const fn of Engine.listeners) {
      try { fn(name, result); } catch (e) { console.error(e); }
    }
  };

  /* ---------------------------------------------------------- tiny bus --- */
  const bus = (MES.bus = {
    map: Object.create(null),
    on(evt, fn) {
      (bus.map[evt] = bus.map[evt] || []).push(fn);
      return () => { bus.map[evt] = bus.map[evt].filter((f) => f !== fn); };
    },
    emit(evt, data) {
      for (const fn of bus.map[evt] || []) { try { fn(data); } catch (e) { console.error(e); } }
    }
  });

  /* ------------------------------------------------------- notifications -- */
  Engine.notifyUser = function (opts) {
    const rec = DB.insert('notifications', {
      id: DB.nextId('notifications'),
      at: opts.at || Date.now(),
      kind: opts.kind || 'info',
      title: opts.title,
      body: opts.body || '',
      link: opts.link || null,
      audience: opts.audience || 'ALL',
      plantId: opts.plantId || RBAC.plantId(),
      read: false,
      priority: opts.priority || 'normal'
    });
    if (!Engine.replaying) bus.emit('notification', rec);
    return rec;
  };
})(typeof window !== 'undefined' ? window : globalThis);

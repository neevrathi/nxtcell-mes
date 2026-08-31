/* ==========================================================================
 * Nxtcell MES — core/net.js
 * Multi-user transport.
 *
 * The server runs the identical domain engine, so it never ships state — it
 * ships an ordered stream of commands. Each browser holds its own replica and
 * converges by applying that stream in sequence.
 *
 *   • write  — apply locally at once (the UI stays synchronous), send the
 *              command to the server, wait for it to appear in the stream
 *   • read   — never leaves the browser; every screen queries the local replica
 *   • order  — the server's journal sequence is the single total order. If a
 *              peer's command is ordered ahead of one we already applied, the
 *              replica is provably divergent and rebuilds itself (~1s) rather
 *              than silently drifting
 *
 * When no server is reachable the module disables itself and the application
 * runs exactly as the standalone single-user build does.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util, DB = MES.db, E = MES.engine, RBAC = MES.rbac;

  const TOKEN_KEY = 'nxtcell.mes.token.v1';
  const RESYNC_DEBOUNCE = 400;

  const Net = (MES.net = {
    enabled: false,
    mode: 'offline',            // 'offline' | 'online'
    status: 'offline',          // offline | connecting | live | reconnecting | syncing | signed-out
    url: '',
    token: null,
    session: null,
    config: null,
    serverInfo: null,
    seq: 0,
    clock: 0,                   // serverTime - Date.now() at handshake
    presence: [],
    connections: 0,
    pending: new Map(),
    queue: [],
    pendingSignature: null,
    lastCheck: 0,
    stats: { sent: 0, acked: 0, rejected: 0, applied: 0, resyncs: 0, reconnects: 0 },
    listeners: []
  });

  Net.on = function (fn) { Net.listeners.push(fn); return () => { Net.listeners = Net.listeners.filter((f) => f !== fn); }; };
  function emit(evt, data) {
    for (const fn of Net.listeners) { try { fn(evt, data); } catch (e) { console.error(e); } }
    if (MES.bus) MES.bus.emit('net:' + evt, data);
  }
  function setStatus(s, detail) {
    if (Net.status === s) return;
    Net.status = s;
    emit('status', { status: s, detail });
  }

  /* -------------------------------------------------------------- token -- */
  Net.loadToken = function () {
    try { Net.token = global.localStorage ? localStorage.getItem(TOKEN_KEY) : null; } catch (e) { Net.token = null; }
    return Net.token;
  };
  Net.saveToken = function (t) {
    Net.token = t;
    try { if (global.localStorage) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } } catch (e) { /* noop */ }
  };

  /* ---------------------------------------------------------------- api -- */
  Net.api = async function (method, path, body, opts) {
    opts = opts || {};
    const headers = { 'accept': 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (Net.token && !opts.anonymous) headers['authorization'] = 'Bearer ' + Net.token;
    let res;
    try {
      res = await fetch(Net.url + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'same-origin',
        signal: opts.signal || (global.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(opts.timeout || 30000) : undefined)
      });
    } catch (e) {
      throw Object.assign(new Error('The server is not reachable.'), { code: 'NETWORK', cause: e });
    }
    let payload = null;
    const text = await res.text();
    if (text) { try { payload = JSON.parse(text); } catch (e) { payload = { raw: text }; } }
    if (!res.ok) {
      const err = new Error((payload && payload.message) || res.statusText || 'Request failed');
      err.code = (payload && payload.error) || 'HTTP_' + res.status;
      err.status = res.status;
      err.payload = payload;
      if (res.status === 401 && !opts.anonymous) Net.onUnauthorised();
      throw err;
    }
    return payload;
  };

  /* -------------------------------------------------------------- probe -- */
  /** Is there a Nxtcell MES server behind this origin? */
  Net.probe = async function () {
    if (global.__MES_STANDALONE__ === true) return null;
    // The bundled single-file build runs from file:// or a data URI — no server.
    if (global.location && /^(file|blob|data):/.test(global.location.protocol)) return null;
    Net.url = (global.__MES_SERVER__ || '').replace(/\/$/, '');
    try {
      const info = await Net.api('GET', '/api/config', undefined, { anonymous: true, timeout: 6000 });
      if (!info || !info.config) return null;
      Net.enabled = true;
      Net.mode = 'online';
      Net.config = info.config;
      Net.serverInfo = info;
      return info;
    } catch (e) {
      return null;
    }
  };

  /* ------------------------------------------------------------- session -- */
  Net.login = async function (userId, password, plantId) {
    const out = await Net.api('POST', '/api/auth/login', { userId, password, plantId }, { anonymous: true });
    Net.saveToken(out.token);
    Net.session = out;
    Net.config = out.config || Net.config;
    return out;
  };

  Net.logout = async function () {
    try { await Net.api('POST', '/api/auth/logout'); } catch (e) { /* best effort */ }
    Net.saveToken(null);
    Net.session = null;
    closeSocket(true);
    setStatus('signed-out');
  };

  Net.onUnauthorised = function () {
    Net.saveToken(null);
    Net.session = null;
    closeSocket(true);
    setStatus('signed-out');
    emit('signed-out', {});
  };

  /* ----------------------------------------------------------- bootstrap -- */
  /**
   * Build the local replica from the server: deterministic world from
   * {epoch, seed} plus every command the server has committed.
   */
  Net.bootstrap = async function () {
    const b = await Net.api('GET', '/api/bootstrap');
    applyBootstrap(b);
    return b;
  };

  function applyBootstrap(b) {
    E.persistEnabled = false;         // the server journal is the durable store
    DB.reset();
    E.seq = 0;
    E.journal = [];
    DB.epoch = b.epoch;
    MES.seed.build(b.epoch, b.seed);
    E.journal = b.journal.map(stripSeq);
    const applied = E.replay();
    Net.seq = b.seq;
    Net.clock = b.serverTime - Date.now();
    Net.config = b.config || Net.config;
    Net.session = { user: b.session.user, plantId: b.session.plantId, expiresAt: b.session.expiresAt };
    RBAC.login(b.session.user.id, b.session.plantId);
    Net.pending.clear();
    Net.queue.length = 0;
    E.remote = remoteSink;
    return applied;
  }

  function stripSeq(e) {
    return { n: e.n, p: e.p, t: e.t, u: e.u, pl: e.pl, sig: e.sig };
  }

  /* -------------------------------------------------------- replication -- */
  const remoteSink = {
    send(entry, digest, opts) {
      if (!socket || socket.readyState !== 1) {
        throw Object.assign(new Error('Not connected to the server — reconnecting. Your change was not saved.'), { code: 'OFFLINE' });
      }
      const env = { cid: entry.cid, n: entry.n, p: entry.p, t: entry.t, pl: entry.pl };
      if (opts && opts.comment) env.comment = opts.comment;
      if (opts && opts.meaning) env.meaning = opts.meaning;
      const pw = (opts && opts.password) || Net.pendingSignature;
      if (pw) { env.password = pw; Net.pendingSignature = null; }
      Net.pending.set(entry.cid, { entry, digest, at: Date.now() });
      Net.lastOwnDigest = digest;
      Net.stats.sent++;
      socket.send(JSON.stringify({ type: 'cmd', rid: entry.cid, env }));
      armTimeout(entry.cid);
      emit('pending', { count: Net.pending.size });
    }
  };

  const timeouts = new Map();
  function armTimeout(cid) {
    timeouts.set(cid, setTimeout(() => {
      if (!Net.pending.has(cid)) return;
      MES.bus.emit('toast', { kind: 'warn', title: 'No response from the server', msg: 'Rebuilding this tab from the authoritative state.' });
      resync('command timed out');
    }, 20000));
  }
  function clearTimeoutFor(cid) {
    const t = timeouts.get(cid);
    if (t) { clearTimeout(t); timeouts.delete(cid); }
  }

  /* -------------------------------------------------------- commit stream -- */
  function onCommit(e, own) {
    // Our socket receives commits in the server's commit order, so the stream
    // itself is the total order this replica must agree with.
    const isOurs = !!(e.cid && Net.pending.has(e.cid));

    if (Net.pending.size > 0 && !isOurs) {
      // A peer's command was ordered ahead of one we have already applied
      // locally. The replica is provably behind the authoritative order.
      resync('a concurrent change was ordered before yours');
      return;
    }

    if (isOurs) {
      clearTimeoutFor(e.cid);
      Net.pending.delete(e.cid);
      Net.stats.acked++;
      Net.seq = e.seq;
      if (e.d && Net.lastOwnDigest && e.d !== Net.lastOwnDigest) {
        resync('local result differed from the server');
        return;
      }
      emit('pending', { count: Net.pending.size });
      emit('commit', e);
      return;
    }
    if (own) return;   // echo of a command we already retired

    if (e.seq !== Net.seq + 1) {
      if (e.seq <= Net.seq) return;            // already applied
      requestCatchup();                        // a gap: ask for what we missed
      return;
    }

    const r = E.try(e.n, e.p, {
      at: e.t, actorId: e.u, plantId: e.pl, sig: e.sig,
      fromServer: true, source: 'peer'
    });
    Net.seq = e.seq;
    if (!r.ok) { resync('a peer command could not be applied here'); return; }
    if (e.d && E.lastDigest !== e.d) { resync('replica digest mismatch'); return; }
    Net.stats.applied++;
    emit('commit', e);
    scheduleRender(e);
  }

  let renderTimer = null;
  const recent = [];
  function scheduleRender(e) {
    if (e) {
      recent.unshift({ at: Date.now(), n: e.n, u: e.u, seq: e.seq });
      if (recent.length > 60) recent.pop();
    }
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      emit('changed', { seq: Net.seq });
      if (MES.app && MES.app.onRemoteChange) MES.app.onRemoteChange(recent);
    }, 180);
  }
  Net.recent = recent;

  function requestCatchup() {
    if (!socket || socket.readyState !== 1) return;
    socket.send(JSON.stringify({ type: 'catchup', seq: Net.seq }));
  }

  function onCatchup(msg) {
    if (Net.pending.size > 0) { resync('reconnected with unconfirmed changes'); return; }
    for (const e of msg.entries) {
      if (e.seq <= Net.seq) continue;
      if (e.seq !== Net.seq + 1) { resync('journal gap while catching up'); return; }
      const r = E.try(e.n, e.p, { at: e.t, actorId: e.u, plantId: e.pl, sig: e.sig, fromServer: true, source: 'peer' });
      Net.seq = e.seq;
      if (!r.ok) { resync('catch-up command failed'); return; }
      Net.stats.applied++;
    }
    if (msg.entries.length) scheduleRender();
  }

  /* -------------------------------------------------------------- resync -- */
  let resyncTimer = null, resyncing = false;
  function resync(reason) {
    if (resyncing) return;
    if (resyncTimer) clearTimeout(resyncTimer);
    resyncTimer = setTimeout(() => doResync(reason), RESYNC_DEBOUNCE);
  }
  Net.resync = resync;

  async function doResync(reason) {
    resyncing = true;
    resyncTimer = null;
    Net.stats.resyncs++;
    setStatus('syncing', reason);
    emit('resync', { reason });
    for (const cid of timeouts.keys()) clearTimeoutFor(cid);
    try {
      const b = await Net.api('GET', '/api/bootstrap');
      applyBootstrap(b);
      emit('resynced', { seq: Net.seq, reason });
      setStatus(socket && socket.readyState === 1 ? 'live' : 'reconnecting');
      if (socket && socket.readyState === 1) socket.send(JSON.stringify({ type: 'catchup', seq: Net.seq }));
      if (MES.app && MES.app.render) MES.app.render();
    } catch (e) {
      setStatus('reconnecting', 'resync failed');
      setTimeout(() => { resyncing = false; resync('retry'); }, 3000);
      return;
    }
    resyncing = false;
  }

  /* ----------------------------------------------------------- websocket -- */
  let socket = null, retry = 0, retryTimer = null, keepAlive = null;

  Net.connect = function () {
    if (!Net.enabled || !Net.token) return;
    if (socket && (socket.readyState === 0 || socket.readyState === 1)) return;
    const base = Net.url || (global.location.origin);
    const wsUrl = base.replace(/^http/, 'ws') + '/ws';
    setStatus(retry ? 'reconnecting' : 'connecting');
    try { socket = new WebSocket(wsUrl); }
    catch (e) { scheduleReconnect(); return; }

    socket.onopen = () => {
      retry = 0;
      socket.send(JSON.stringify({
        type: 'hello', token: Net.token, seq: Net.seq,
        route: (MES.app && MES.app.route) || '/', plantId: RBAC.plantId()
      }));
      if (keepAlive) clearInterval(keepAlive);
      keepAlive = setInterval(() => {
        if (socket && socket.readyState === 1) socket.send(JSON.stringify({ type: 'ping' }));
        maybeCheck();
      }, 20000);
    };

    socket.onmessage = (ev) => {
      let msg = null;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }
      handle(msg);
    };

    socket.onclose = () => {
      if (keepAlive) { clearInterval(keepAlive); keepAlive = null; }
      socket = null;
      if (Net.status !== 'signed-out') { setStatus('reconnecting'); scheduleReconnect(); }
    };
    socket.onerror = () => { /* onclose follows */ };
  };

  function scheduleReconnect() {
    if (retryTimer || Net.status === 'signed-out') return;
    retry = Math.min(retry + 1, 8);
    Net.stats.reconnects++;
    const delay = Math.min(500 * Math.pow(1.7, retry), 15000) + Math.random() * 400;
    retryTimer = setTimeout(() => { retryTimer = null; Net.connect(); }, delay);
  }

  function closeSocket(permanent) {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (keepAlive) { clearInterval(keepAlive); keepAlive = null; }
    if (socket) { try { socket.close(); } catch (e) { /* noop */ } socket = null; }
    if (permanent) E.remote = null;
  }
  Net.disconnect = closeSocket;

  function handle(msg) {
    switch (msg.type) {
      case 'ready': return;
      case 'hello':
        Net.clock = msg.serverTime - Date.now();
        Net.presence = msg.presence || [];
        Net.connections = msg.connections || 0;
        Net.clientId = msg.clientId;
        E.clientId = msg.clientId;
        E.remote = remoteSink;
        if (msg.config) { Net.config = msg.config; emit('config', msg.config); }
        setStatus('live');
        if (msg.seq > Net.seq) requestCatchup();
        emit('presence', Net.presence);
        return;
      case 'commit': return onCommit(msg.e, msg.own);
      case 'catchup': return onCatchup(msg);
      case 'ack': return onAck(msg);
      case 'presence':
        Net.presence = msg.users || [];
        Net.connections = msg.connections || 0;
        emit('presence', Net.presence);
        return;
      case 'config':
        Net.config = msg.config;
        emit('config', msg.config);
        return;
      case 'notice':
        MES.bus.emit('toast', { kind: msg.kind || 'info', title: msg.title, msg: msg.msg, sticky: true });
        return;
      case 'reload':
        MES.bus.emit('toast', { kind: 'warn', title: 'System data changed', msg: msg.reason || 'Reloading from the server.' });
        resync(msg.reason || 'server reload');
        return;
      case 'check': return onCheckResult(msg);
      case 'unauthorised':
        Net.onUnauthorised();
        return;
      case 'pong': return;
      default: return;
    }
  }

  function onAck(msg) {
    if (msg.ok) return;                       // the commit message completes it
    const cid = msg.cid || msg.rid;
    clearTimeoutFor(cid);
    if (cid) Net.pending.delete(cid);
    Net.stats.rejected++;
    emit('pending', { count: Net.pending.size });
    MES.bus.emit('toast', {
      kind: 'err',
      title: msg.code === 'FORBIDDEN' ? 'Not permitted' : msg.code === 'SIGNATURE_REJECTED' ? 'Signature rejected' : 'Change rejected',
      msg: msg.message || 'The server refused this command.'
    });
    // We applied it locally already — roll back by rebuilding from the server.
    resync('server rejected a command');
  }

  /* ------------------------------------------------ background integrity -- */
  function maybeCheck() {
    if (!socket || socket.readyState !== 1) return;
    if (Net.pending.size) return;
    if (Date.now() - Net.lastCheck < 45000) return;
    Net.lastCheck = Date.now();
    socket.send(JSON.stringify({ type: 'check', seq: Net.seq, hash: E.stateHash() }));
  }
  Net.check = function () { Net.lastCheck = 0; maybeCheck(); };

  function onCheckResult(msg) {
    Net.lastVerified = Date.now();
    Net.verified = msg.ok;
    if (msg.ok) { emit('verified', msg); return; }
    if (msg.yourSeq === msg.seq && Net.pending.size === 0) {
      resync('background integrity check found a difference');
    }
  }

  /* ------------------------------------------------------------ lifecycle -- */
  Net.route = function (route) {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify({ type: 'route', route }));
  };
  Net.setPlant = function (plantId) {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify({ type: 'plant', plantId }));
  };

  if (global.addEventListener) {
    global.addEventListener('online', () => { if (Net.enabled && Net.token) Net.connect(); });
    global.addEventListener('visibilitychange', () => {
      if (global.document && document.visibilityState === 'visible' && Net.enabled && Net.token) {
        if (!socket || socket.readyState > 1) Net.connect();
        else Net.check();
      }
    });
  }

  Net.summary = function () {
    return {
      mode: Net.mode, status: Net.status, seq: Net.seq,
      pending: Net.pending.size, users: Net.presence.length,
      connections: Net.connections, stats: Net.stats,
      verified: Net.verified, lastVerified: Net.lastVerified
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);

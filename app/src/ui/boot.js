/* ==========================================================================
 * Nxtcell MES — ui/boot.js
 * Two ways in:
 *   • server mode  — sign in, pull {epoch, seed, journal} from the server,
 *                    rebuild the replica, then join the live command stream
 *   • standalone   — build the world locally and replay the browser journal
 * The domain code is identical either way; only the source of the journal and
 * the destination of new commands differ.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const DB = MES.db, E = MES.engine, U = MES.util, RBAC = MES.rbac, Net = MES.net;

  /* -------------------------------------------------------------- splash -- */
  const SPLASH_HTML = `
    <div class="sp-inner">
      <div class="sp-mark">NX</div>
      <div class="sp-name">Nxtcell MES</div>
      <div class="sp-sub">Manufacturing Execution System</div>
      <div class="sp-track"><i id="splash-bar"></i></div>
      <div class="sp-msg" id="splash-msg">Initialising…</div>
    </div>`;

  function splash(msg, pct) {
    let el = document.getElementById('splash');
    if (!el) {
      el = document.createElement('div');
      el.id = 'splash';
      el.innerHTML = SPLASH_HTML;
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    const m = document.getElementById('splash-msg');
    if (m) m.textContent = msg;
    const bar = document.getElementById('splash-bar');
    if (bar) bar.style.width = pct + '%';
  }
  function hideSplash() {
    const sp = document.getElementById('splash');
    if (sp) sp.remove();
  }
  MES.splash = splash;

  /* ------------------------------------------------------------ standalone */
  function startStandalone() {
    const t0 = Date.now();
    splash('Building master data…', 15);
    const epoch = E.loadEpoch();
    MES.seed.build(epoch, 20260827);
    splash('Replaying journal…', 60);
    E.loadJournal();

    const prefs = E.prefs();
    const userId = prefs.userId && DB.get('users', prefs.userId) ? prefs.userId : 'USR-002';
    RBAC.login(userId, prefs.plantId && DB.get('plants', prefs.plantId) ? prefs.plantId : 'PL-NOI');
    const applied = E.replay();

    splash('Starting application…', 90);
    MES.bootInfo = {
      mode: 'standalone', buildMs: MES.seed.buildMs, rows: DB.totalRows(),
      journal: E.journal.length, applied, totalMs: Date.now() - t0, epoch
    };
    hideSplash();
    MES.app.boot();
    startClock();
    console.log('%cNxtcell MES', 'font-weight:700;font-size:13px', MES.bootInfo);
  }

  /* ---------------------------------------------------------- server mode -- */
  /** Called after a successful sign-in, and on every reload with a live token. */
  MES.startSession = async function (loginResult) {
    const t0 = Date.now();
    splash('Loading the authoritative state…', 20);
    const b = await Net.bootstrap();
    splash('Replaying ' + U.fmtInt(b.journal.length) + ' commands…', 65);
    applyBranding();
    splash('Starting application…', 90);
    MES.bootInfo = {
      mode: 'server', buildMs: MES.seed.buildMs, rows: DB.totalRows(),
      journal: E.journal.length, seq: Net.seq, totalMs: Date.now() - t0, epoch: b.epoch, seed: b.seed
    };
    hideSplash();
    MES.app.boot();
    Net.connect();
    startClock();
    if (loginResult && loginResult.mustChangePassword) MES.login.changePassword();
    console.log('%cNxtcell MES', 'font-weight:700;font-size:13px', MES.bootInfo);
  };

  function applyBranding() {
    const b = MES.app.branding();
    const root = document.documentElement;
    if (b.accent) root.style.setProperty('--accent', b.accent);
    if (b.accent2) root.style.setProperty('--accent-2', b.accent2);
    document.title = b.appName;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta && b.accent) meta.setAttribute('content', b.accent);
  }
  MES.applyBranding = applyBranding;

  /* --------------------------------------------------------------- clock -- */
  let clockTimer = null;
  function startClock() {
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(function () {
      if (document.hidden) return;
      if (MES.app.route === '/' || MES.app.route === '/shopfloor') {
        if (!document.querySelector('.overlay,.drawer-wrap')) MES.app.render();
      }
    }, 60000);
  }

  /* ---------------------------------------------------------------- start -- */
  MES.start = async function () {
    MES.bus.on('toast', (t) => MES.ui.toast(t));

    let server = null;
    try { server = await Net.probe(); } catch (e) { server = null; }

    if (!server) { startStandalone(); return; }

    // ---- multi-user mode ----
    wireNetEvents();
    Net.loadToken();
    if (!Net.token) { hideSplash(); MES.login.show(); return; }
    try {
      await MES.startSession(null);
    } catch (e) {
      hideSplash();
      if (e && e.status === 401) MES.login.show();
      else {
        MES.login.show();
        setTimeout(() => MES.ui.toast({ kind: 'err', title: 'Could not load the plant', msg: e.message || 'Sign in again.' }), 200);
      }
    }
  };

  function wireNetEvents() {
    Net.on((evt, data) => {
      if (evt === 'status') {
        MES.app.refreshNetChrome && MES.app.refreshNetChrome();
        if (data.status === 'reconnecting') MES.app.announce && MES.app.announce('Connection lost, reconnecting');
        if (data.status === 'live') MES.app.announce && MES.app.announce('Connected');
      }
      if (evt === 'presence') MES.app.refreshNetChrome && MES.app.refreshNetChrome();
      if (evt === 'pending') MES.app.refreshNetChrome && MES.app.refreshNetChrome();
      if (evt === 'resync') {
        splash('Rebuilding from the server…', 40);
      }
      if (evt === 'resynced') {
        hideSplash();
        MES.ui.toast({ kind: 'info', title: 'Rebuilt from the server', msg: 'This tab is back in step with everyone else.' });
      }
      if (evt === 'config') { applyBranding(); MES.app.boot && MES.app.boot(true); }
      if (evt === 'signed-out') {
        hideSplash();
        MES.login.show({ userId: RBAC.userId() });
        MES.ui.toast({ kind: 'warn', title: 'Signed out', msg: 'Your session ended. Sign in to continue.' });
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => MES.start());
  else MES.start();
})(typeof window !== 'undefined' ? window : globalThis);

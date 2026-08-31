/* ==========================================================================
 * Nxtcell MES — views/console.js
 * Server console. Everything an administrator can change about this
 * deployment without touching code: identity and branding, which modules are
 * switched on, security policy, KPI targets, interface defaults, accounts and
 * passwords, live sessions, data reset and re-seed, backup and restore,
 * journal compaction, API keys, webhooks and the administrative log.
 * Present only when the client is attached to a server.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, App = MES.app, RBAC = MES.rbac, Net = MES.net;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  let tab = 'branding';
  let state = { loading: false, error: null, config: null, users: null, sessions: null, backups: null, keys: null, hooks: null, log: null, system: null };

  const TABS = [
    { key: 'branding', label: 'Identity', perm: 'adm.config.manage' },
    { key: 'features', label: 'Modules', perm: 'adm.config.manage' },
    { key: 'policy', label: 'Security policy', perm: 'adm.config.manage' },
    { key: 'targets', label: 'KPI targets', perm: 'adm.config.manage' },
    { key: 'ui', label: 'Interface', perm: 'adm.config.manage' },
    { key: 'accounts', label: 'Accounts', perm: 'adm.user.manage' },
    { key: 'sessions', label: 'Live sessions', perm: 'adm.user.manage' },
    { key: 'data', label: 'Data & backups', perm: 'adm.config.manage' },
    { key: 'api', label: 'API keys', perm: 'adm.integration.manage' },
    { key: 'hooks', label: 'Webhooks', perm: 'adm.integration.manage' },
    { key: 'log', label: 'Admin log', perm: 'adm.audit.view' },
    { key: 'system', label: 'System', perm: 'adm.config.manage' }
  ];

  /* --------------------------------------------------------------- data -- */
  const LOADERS = {
    branding: () => api('GET', '/api/admin/config').then((d) => { state.config = d; }),
    features: () => LOADERS.branding(),
    policy: () => LOADERS.branding(),
    targets: () => LOADERS.branding(),
    ui: () => LOADERS.branding(),
    accounts: () => api('GET', '/api/admin/users').then((d) => { state.users = d; }),
    sessions: () => api('GET', '/api/admin/sessions').then((d) => { state.sessions = d; }),
    data: () => Promise.all([api('GET', '/api/admin/backups'), api('GET', '/api/admin/system')])
      .then(([b, s]) => { state.backups = b.backups; state.system = s; }),
    api: () => api('GET', '/api/admin/apikeys').then((d) => { state.keys = d.keys; }),
    hooks: () => api('GET', '/api/admin/webhooks').then((d) => { state.hooks = d; }),
    log: () => api('GET', '/api/admin/log?limit=300').then((d) => { state.log = d.entries; }),
    system: () => api('GET', '/api/admin/system').then((d) => { state.system = d; })
  };

  function api(m, p, b) { return Net.api(m, p, b); }

  function load(force) {
    if (!Net || !Net.enabled) return;
    const fn = LOADERS[tab];
    if (!fn) return;
    state.loading = true; state.error = null;
    fn().then(() => { state.loading = false; App.render(); })
      .catch((e) => { state.loading = false; state.error = e.message; App.render(); });
  }

  /* -------------------------------------------------------------- render -- */
  App.register('/admin/console', {
    title: 'Server console',
    perm: 'adm.config.manage',
    render() {
      if (!Net || !Net.enabled) {
        return H.page({
          title: 'Server console',
          subtitle: 'Configuration back end',
          body: H.card({
            title: 'Not connected to a server',
            body: `<p>This build is running standalone in your browser, so there is no server to configure.
              Deploy the Node service in <code>server-node/</code> and open the MES from that origin —
              every setting on this screen then applies to every person using it.</p>`
          })
        });
      }
      const allowed = TABS.filter((t) => RBAC.can(t.perm));
      if (!allowed.some((t) => t.key === tab)) tab = allowed.length ? allowed[0].key : 'branding';

      let body;
      if (!hasData()) body = H.card({ body: '<div class="empty" aria-busy="true">Loading…</div>' });
      else if (state.error) body = H.card({ title: 'Could not load', body: `<p class="danger">${esc(state.error)}</p><button class="btn" data-action="con-reload">Try again</button>` });
      else body = (RENDER[tab] || (() => H.empty('Nothing here')))();

      return H.page({
        title: 'Server console',
        subtitle: `Live configuration for this deployment · ${esc(Net.presence.length)} signed in · commit #${U.fmtInt(Net.seq)}`,
        actions: `<button class="btn ghost" data-action="con-reload">${H.icon('refresh', 14)} Reload</button>`,
        tabs: H.tabs(allowed.map((t) => ({ key: t.key, label: t.label })), tab, 'con-tab'),
        body
      });
    },
    mount() { if (Net && Net.enabled && !hasData()) load(); }
  });

  function hasData() {
    return ({
      branding: !!state.config, features: !!state.config, policy: !!state.config, targets: !!state.config, ui: !!state.config,
      accounts: !!state.users, sessions: !!state.sessions, data: !!state.backups, api: !!state.keys,
      hooks: !!state.hooks, log: !!state.log, system: !!state.system
    })[tab];
  }

  MES.actions['con-tab'] = (el) => { tab = el.getAttribute('data-tab'); state.error = null; App.render(); if (!hasData()) load(); };
  MES.actions['con-reload'] = () => load(true);

  /* --------------------------------------------------- generic settings -- */
  // Every configuration section is described declaratively, so adding a knob is
  // one line here and one default on the server.
  const SCHEMA = {
    branding: {
      title: 'Identity & white-label',
      note: 'Changes apply to every connected browser immediately — the sign-in screen, the sidebar, the browser tab and the installed app icon.',
      fields: [
        { k: 'appName', label: 'Application name', hint: 'Shown in the sidebar, the browser tab and the install prompt.' },
        { k: 'company', label: 'Legal entity' },
        { k: 'shortName', label: 'Short name', hint: 'Used where space is tight, e.g. the installed app.' },
        { k: 'tagline', label: 'Tagline' },
        { k: 'logoText', label: 'Logo monogram', hint: 'Two characters, used when no logo image is set.' },
        { k: 'logoUrl', label: 'Logo image URL', hint: 'Optional. An https URL or a data: URI.' },
        { k: 'accent', label: 'Accent colour', type: 'color' },
        { k: 'accent2', label: 'Secondary accent', type: 'color' },
        { k: 'faviconEmoji', label: 'Tab icon (emoji)' },
        { k: 'loginNote', label: 'Sign-in notice', type: 'textarea' },
        { k: 'supportEmail', label: 'Support address' },
        { k: 'footer', label: 'Footer line' }
      ]
    },
    features: {
      title: 'Modules & capabilities',
      note: 'Switching a module off hides it from the navigation for everyone and removes its screens from the router.',
      fields: [
        { k: 'planning', label: 'Planning', type: 'bool' }, { k: 'workorders', label: 'Work orders', type: 'bool' },
        { k: 'shopfloor', label: 'Shop floor', type: 'bool' }, { k: 'terminal', label: 'Station terminal', type: 'bool' },
        { k: 'serialization', label: 'Serialisation & IMEI', type: 'bool' }, { k: 'materials', label: 'Materials', type: 'bool' },
        { k: 'quality', label: 'Quality', type: 'bool' }, { k: 'maintenance', label: 'Maintenance', type: 'bool' },
        { k: 'analytics', label: 'Analytics', type: 'bool' }, { k: 'masterdata', label: 'Master data', type: 'bool' },
        { k: 'admin', label: 'Administration', type: 'bool' },
        { k: 'liveSync', label: 'Live multi-user sync', type: 'bool' }, { k: 'presence', label: 'Show who is online', type: 'bool' },
        { k: 'eSignatures', label: 'Electronic signatures', type: 'bool' },
        { k: 'exportsEnabled', label: 'CSV / report exports', type: 'bool' },
        { k: 'demoAccounts', label: 'One-click demo role chips on sign-in', type: 'bool', hint: 'Shows a chip per role on the sign-in screen. Convenient for a walkthrough; turn it off for day-to-day use.' },
        { k: 'kioskMode', label: 'Kiosk mode by default', type: 'bool', hint: 'Large touch targets for shop-floor tablets.' },
        { k: 'highContrastDefault', label: 'High contrast by default', type: 'bool' },
        { k: 'reduceMotionDefault', label: 'Reduced motion by default', type: 'bool' },
        { k: 'pwa', label: 'Installable app (PWA)', type: 'bool' }
      ]
    },
    policy: {
      title: 'Security & compliance policy',
      note: 'Enforced by the server, not the browser. Changing these does not weaken the audit trail — every change is itself audited.',
      fields: [
        { k: 'sessionTtlHours', label: 'Session length (hours)', type: 'number' },
        { k: 'passwordMinLength', label: 'Minimum password length', type: 'number' },
        { k: 'passwordRequireMixed', label: 'Require mixed case and digits', type: 'bool' },
        { k: 'lockoutAttempts', label: 'Failed attempts before lockout', type: 'number' },
        { k: 'signatureRequiresPassword', label: 'Electronic signature requires the password', type: 'bool', hint: '21 CFR Part 11 §11.200 — a signature must use two distinct components.' },
        { k: 'idleLogoutMinutes', label: 'Idle sign-out (minutes, 0 = never)', type: 'number' },
        { k: 'auditRetentionDays', label: 'Audit retention (days)', type: 'number' },
        { k: 'allowPlantSwitch', label: 'Allow switching plant context', type: 'bool' }
      ]
    },
    targets: {
      title: 'KPI targets',
      note: 'Used for every gauge, RAG colour and variance calculation across the analytics screens.',
      fields: [
        { k: 'oee', label: 'OEE target (%)', type: 'number', step: '0.1' },
        { k: 'fpy', label: 'First pass yield target (%)', type: 'number', step: '0.1' },
        { k: 'otd', label: 'On-time delivery target (%)', type: 'number', step: '0.1' },
        { k: 'dpmo', label: 'DPMO ceiling', type: 'number' },
        { k: 'copqPct', label: 'Cost of poor quality ceiling (% of revenue)', type: 'number', step: '0.1' },
        { k: 'mttrHours', label: 'MTTR target (hours)', type: 'number', step: '0.1' },
        { k: 'scrapPct', label: 'Scrap ceiling (%)', type: 'number', step: '0.01' }
      ]
    },
    ui: {
      title: 'Interface defaults',
      note: 'The starting point for a browser that has no saved preference of its own.',
      fields: [
        { k: 'defaultTheme', label: 'Default theme', type: 'select', options: ['dark', 'light'] },
        { k: 'density', label: 'Default density', type: 'select', options: ['comfortable', 'compact'] },
        { k: 'pageSize', label: 'Rows per page', type: 'number' },
        { k: 'landingRoute', label: 'Landing screen', type: 'select', options: App.flatNav().map((n) => n.path) },
        { k: 'numberFormat', label: 'Number format', type: 'select', options: ['en-IN', 'en-US', 'en-GB'] },
        { k: 'showBanner', label: 'Show announcement banner', type: 'bool' },
        { k: 'bannerText', label: 'Banner text', type: 'textarea' },
        { k: 'bannerKind', label: 'Banner style', type: 'select', options: ['info', 'warn', 'err'] }
      ]
    }
  };

  const RENDER = {};

  function settingsSection(section) {
    const def = SCHEMA[section];
    const cur = (state.config && state.config.config[section]) || {};
    const dflt = (state.config && state.config.defaults[section]) || {};
    return H.card({
      title: def.title,
      subtitle: def.note,
      body: `<form id="con-form" data-section="${esc(section)}" class="grid g2" style="gap:14px">
          ${def.fields.map((f) => renderField(f, cur[f.k], dflt[f.k])).join('')}
        </form>
        <div class="hr"></div>
        <div class="row" style="gap:8px">
          <button class="btn primary" data-action="con-save">Save changes</button>
          <button class="btn" data-action="con-defaults">Restore defaults</button>
          <div class="spacer"></div>
          <span class="small subtle">Saved settings reach every open browser within a second.</span>
        </div>`
    });
  }

  function renderField(f, value, dflt) {
    const id = 'cf-' + f.k;
    const v = value === undefined ? dflt : value;
    let control;
    if (f.type === 'bool') {
      control = `<label class="switch"><input type="checkbox" id="${id}" name="${esc(f.k)}" data-type="bool"${v ? ' checked' : ''}><span class="track"></span><span>${v ? 'Enabled' : 'Disabled'}</span></label>`;
    } else if (f.type === 'select') {
      control = `<select class="input" id="${id}" name="${esc(f.k)}">${(f.options || []).map((o) =>
        `<option value="${esc(o)}"${String(o) === String(v) ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else if (f.type === 'textarea') {
      control = `<textarea class="input" id="${id}" name="${esc(f.k)}" rows="2">${esc(v == null ? '' : v)}</textarea>`;
    } else if (f.type === 'color') {
      control = `<div class="row" style="gap:8px"><input type="color" class="input" style="width:52px;padding:2px" id="${id}" name="${esc(f.k)}" value="${esc(v || '#3b82f6')}">
        <input class="input" data-mirror="${id}" value="${esc(v || '')}" aria-label="${esc(f.label)} hex value"></div>`;
    } else {
      control = `<input class="input" id="${id}" name="${esc(f.k)}" type="${f.type === 'number' ? 'number' : 'text'}"${f.step ? ` step="${f.step}"` : ''}${f.type === 'number' ? ' data-type="number"' : ''} value="${esc(v == null ? '' : v)}">`;
    }
    return `<div class="field"${f.type === 'textarea' ? ' style="grid-column:1/-1"' : ''}>
      <label for="${id}">${esc(f.label)}</label>${control}
      ${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  }

  for (const k of Object.keys(SCHEMA)) RENDER[k] = () => settingsSection(k);

  MES.actions['con-save'] = function () {
    const form = document.getElementById('con-form');
    if (!form) return;
    const section = form.getAttribute('data-section');
    const patch = {};
    form.querySelectorAll('[name]').forEach((el) => {
      const type = el.getAttribute('data-type');
      if (type === 'bool') patch[el.name] = el.checked;
      else if (type === 'number') patch[el.name] = el.value === '' ? null : Number(el.value);
      else patch[el.name] = el.value;
    });
    Net.api('PATCH', '/api/admin/config/' + section, patch)
      .then(() => { H.ok('Configuration saved', 'Every connected browser has been updated.'); load(true); })
      .catch((e) => H.err('Could not save', e.message));
  };

  MES.actions['con-defaults'] = function () {
    const form = document.getElementById('con-form');
    const section = form && form.getAttribute('data-section');
    H.confirm({
      title: 'Restore defaults?',
      message: 'This section returns to the values shipped with the product. Other sections are untouched.',
      okText: 'Restore defaults',
      onOk: () => Net.api('POST', '/api/admin/config/' + section + '/reset')
        .then(() => { H.ok('Defaults restored'); load(true); })
        .catch((e) => H.err('Could not reset', e.message))
    });
  };

  // colour picker ↔ hex box
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.type === 'color' && t.id) {
      const m = document.querySelector(`[data-mirror="${t.id}"]`);
      if (m) m.value = t.value;
    } else if (t.getAttribute && t.getAttribute('data-mirror')) {
      const p = document.getElementById(t.getAttribute('data-mirror'));
      if (p && /^#[0-9a-f]{6}$/i.test(t.value)) p.value = t.value;
    }
  });

  /* ------------------------------------------------------------ accounts -- */
  RENDER.accounts = function () {
    const d = state.users;
    return H.card({
      tight: true,
      body: MES.grid.create({
        id: 'g-con-users', rows: d.users, pageSize: 25, exportName: 'accounts',
        search: ['name', 'email', 'id'],
        filters: [{ key: 'role', label: 'Role', get: (r) => (r.roles || [])[0] }, { key: 'disabled', label: 'State', labelFn: (v) => (v === 'true' || v === true ? 'Disabled' : 'Enabled') }],
        columns: [
          { key: 'name', label: 'User', fmt: (r) => `<div><div class="b">${esc(r.name)}</div><div class="xs subtle mono">${esc(r.id)}</div></div>` },
          { key: 'email', label: 'Email', fmt: (r) => `<span class="xs">${esc(r.email || '')}</span>` },
          { key: 'roles', label: 'Roles', fmt: (r) => (r.roles || []).map((x) => H.badge(x.replace(/_/g, ' '), 'accent')).join(' ') },
          { key: 'online', label: 'Online', align: 'center', fmt: (r) => r.online ? H.badge('online', 'ok') : '' },
          { key: 'lastLogin', label: 'Last sign-in', fmt: (r) => r.lastLogin ? esc(U.fmtAgo(r.lastLogin)) : '—' },
          { key: 'failed', label: 'Failed', align: 'right', fmt: (r) => r.failed || '' },
          { key: 'lockedUntil', label: 'State', fmt: (r) => r.disabled ? H.badge('Disabled', 'danger') : (r.lockedUntil > Date.now() ? H.badge('Locked', 'warn') : H.badge('Enabled', 'ok')) },
          { key: 'mustChange', label: 'Must change', align: 'center', fmt: (r) => r.mustChange ? H.icon('check', 14) : '' },
          { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `
            <div class="row" style="gap:4px;justify-content:flex-end">
              <button class="btn sm ghost" data-action="con-pw" data-id="${esc(r.id)}">Reset password</button>
              <button class="btn sm ghost" data-action="con-toggle" data-id="${esc(r.id)}" data-on="${r.disabled ? '0' : '1'}">${r.disabled ? 'Enable' : 'Disable'}</button>
              ${r.lockedUntil > Date.now() ? `<button class="btn sm ghost" data-action="con-unlock" data-id="${esc(r.id)}">Unlock</button>` : ''}
            </div>` }
        ]
      })
    });
  };

  MES.actions['con-pw'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Reset password',
      subtitle: DB.label('users', id) + ' (' + id + ')',
      size: 'narrow',
      body: `<div class="col" style="gap:12px">
        ${H.field({ label: 'New password', name: 'password', type: 'password', hint: 'Leave blank to have one generated.' })}
        ${H.field({ label: '', name: 'mustChange', type: 'checkbox', checkboxLabel: 'Require a change at next sign-in', value: true })}
        ${H.field({ label: '', name: 'revokeSessions', type: 'checkbox', checkboxLabel: 'Sign this person out everywhere', value: true })}
      </div>`,
      okText: 'Reset password',
      onOk: (d) => Net.api('POST', '/api/admin/users/' + id + '/password', {
        password: d.password || undefined, mustChange: d.mustChange, revokeSessions: d.revokeSessions
      }).then((r) => {
        if (r.password) {
          H.modal({
            title: 'Password generated',
            size: 'narrow',
            body: `<p>Give this to ${esc(DB.label('users', id))}. It is not shown again.</p>
              <pre class="code-block" style="user-select:all">${esc(r.password)}</pre>`,
            footer: '<button class="btn primary" data-close>Done</button>'
          });
        } else H.ok('Password reset');
        load(true);
      }).catch((e) => { H.err('Could not reset', e.message); return false; })
    });
  };

  MES.actions['con-toggle'] = function (el) {
    const id = el.getAttribute('data-id');
    const disable = el.getAttribute('data-on') === '1';
    Net.api('POST', '/api/admin/users/' + id + '/disable', { disabled: disable })
      .then(() => { H.ok(disable ? 'Account disabled' : 'Account enabled'); load(true); })
      .catch((e) => H.err('Could not change the account', e.message));
  };
  MES.actions['con-unlock'] = function (el) {
    Net.api('POST', '/api/admin/users/' + el.getAttribute('data-id') + '/unlock')
      .then(() => { H.ok('Account unlocked'); load(true); })
      .catch((e) => H.err('Could not unlock', e.message));
  };

  /* ------------------------------------------------------------ sessions -- */
  RENDER.sessions = function () {
    const d = state.sessions;
    return `<div class="col" style="gap:14px">
      ${H.card({
        title: 'Signed in right now',
        subtitle: `${d.live.length} people · ${d.connections} open connections`,
        body: d.live.length ? `<div class="grid g3" style="gap:10px">${d.live.map((p) => `
          <div class="row" style="gap:10px;align-items:center">
            <span class="pres-av${p.idle ? ' idle' : ''}">${esc(p.initials)}</span>
            <div><div class="b small">${esc(p.name)}</div>
            <div class="xs subtle">${esc(p.role.replace(/_/g, ' '))} · ${p.tabs} tab${p.tabs === 1 ? '' : 's'}${p.routes.length ? ' · ' + esc(p.routes[0]) : ''}</div></div>
          </div>`).join('')}</div>` : H.empty('Nobody is connected')
      })}
      ${H.card({
        title: 'Sessions',
        subtitle: 'Every unexpired token. Revoking one signs that browser out immediately.',
        tight: true,
        body: MES.grid.create({
          id: 'g-con-sessions', rows: d.sessions, pageSize: 20, exportName: 'sessions',
          search: ['userName', 'ip', 'ua'],
          columns: [
            { key: 'userName', label: 'User', fmt: (r) => `<div><div class="b">${esc(r.userName)}</div><div class="xs subtle">${esc(String(r.role || '').replace(/_/g, ' '))}</div></div>` },
            { key: 'plantId', label: 'Plant', fmt: (r) => esc(DB.label('plants', r.plantId, 'code')) },
            { key: 'lastSeen', label: 'Last seen', fmt: (r) => esc(U.fmtAgo(r.lastSeen)) },
            { key: 'createdAt', label: 'Signed in', fmt: (r) => esc(U.fmtDateTime(r.createdAt)) },
            { key: 'expiresAt', label: 'Expires', fmt: (r) => esc(U.fmtDateTime(r.expiresAt)) },
            { key: 'ip', label: 'IP', fmt: (r) => `<span class="mono xs">${esc(r.ip || '')}</span>` },
            { key: 'ua', label: 'Client', fmt: (r) => `<span class="xs subtle">${esc(shortUA(r.ua))}</span>` },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `<button class="btn sm ghost danger" data-action="con-revoke" data-token="${esc(r.token)}">Revoke</button>` }
          ]
        })
      })}
      <div class="row"><button class="btn danger" data-action="con-revoke-all">Revoke every session</button></div>
    </div>`;
  };

  function shortUA(ua) {
    if (!ua) return '';
    const m = /(Chrome|Firefox|Safari|Edg)\/([\d.]+)/.exec(ua);
    const os = /Windows|Macintosh|Linux|Android|iPhone|iPad/.exec(ua);
    return [(m ? m[1] : 'Browser'), os ? os[0] : ''].filter(Boolean).join(' · ');
  }

  MES.actions['con-revoke'] = (el) => Net.api('DELETE', '/api/admin/sessions/' + encodeURIComponent(el.getAttribute('data-token')))
    .then(() => { H.ok('Session revoked'); load(true); }).catch((e) => H.err('Failed', e.message));

  MES.actions['con-revoke-all'] = () => H.confirm({
    title: 'Revoke every session?',
    message: 'Everyone, including you, is signed out immediately and must sign in again.',
    okText: 'Revoke all',
    onOk: () => Net.api('POST', '/api/admin/sessions/revoke-all').then(() => H.warn('All sessions revoked'))
  });

  /* -------------------------------------------------------- data/backups -- */
  RENDER.data = function () {
    const s = state.system || {};
    return `<div class="col" style="gap:14px">
      ${H.card({
        title: 'This deployment',
        body: H.kv([
          ['Storage engine', s.driver === 'postgres' ? 'PostgreSQL' : 'SQLite'],
          ['Generated world', 'epoch ' + U.fmtDateTime(s.epoch) + ' · seed ' + s.seed],
          ['Commands in the journal', U.fmtInt(s.journalEntries || 0)],
          ['Records in memory', U.fmtInt(s.rows || 0)],
          ['World build time', (s.buildMs || 0) + ' ms'],
          ['State fingerprint', s.stateHash || '—'],
          ['Server uptime', U.fmtDuration ? U.fmtDuration((s.uptimeSec || 0) * 1000) : (s.uptimeSec || 0) + ' s']
        ])
      })}
      ${H.card({
        title: 'Reset',
        subtitle: 'A backup is taken automatically before anything is discarded.',
        body: `<div class="col" style="gap:10px">
          <div class="reset-row"><div><b>Clear transactions</b><div class="small subtle">Discards every command anyone has entered. The generated reference plant stays exactly as it is.</div></div>
            <button class="btn" data-action="con-reset" data-scope="transactions">Clear transactions</button></div>
          <div class="reset-row"><div><b>Regenerate the plant</b><div class="small subtle">Builds a brand new world from a fresh seed and a fresh time anchor, and discards all commands. Different work orders, different history, same structure.</div></div>
            <button class="btn warn" data-action="con-reset" data-scope="world">Regenerate</button></div>
          <div class="reset-row"><div><b>Factory reset</b><div class="small subtle">Regenerates the plant and additionally clears configuration, API keys, webhooks and every session.</div></div>
            <button class="btn danger" data-action="con-reset" data-scope="all">Factory reset</button></div>
        </div>`
      })}
      ${H.card({
        title: 'Backups',
        subtitle: 'A backup is the world seed plus every command — a few kilobytes that reconstruct the state exactly.',
        actions: `<button class="btn sm" data-action="con-backup">Create backup</button>
                  <button class="btn sm ghost" data-action="con-import">Import a file</button>`,
        tight: true,
        body: (state.backups && state.backups.length) ? MES.grid.create({
          id: 'g-con-backups', rows: state.backups, pageSize: 15, exportName: 'backups',
          columns: [
            { key: 'id', label: 'Backup', fmt: (r) => `<span class="mono xs">${esc(r.id)}</span>` },
            { key: 'label', label: 'Reason' },
            { key: 'createdAt', label: 'Taken', fmt: (r) => esc(U.fmtDateTime(r.createdAt)) },
            { key: 'createdBy', label: 'By', fmt: (r) => esc(DB.label('users', r.createdBy)) },
            { key: 'entries', label: 'Commands', align: 'right', fmt: (r) => U.fmtInt(r.entries) },
            { key: 'bytes', label: 'Size', align: 'right', fmt: (r) => (r.bytes / 1024).toFixed(1) + ' KB' },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `
              <div class="row" style="gap:4px;justify-content:flex-end">
                <button class="btn sm ghost" data-action="con-bk-download" data-id="${esc(r.id)}">Download</button>
                <button class="btn sm ghost" data-action="con-bk-restore" data-id="${esc(r.id)}">Restore</button>
                <button class="btn sm ghost danger" data-action="con-bk-delete" data-id="${esc(r.id)}">Delete</button>
              </div>` }
          ]
        }) : H.empty('No backups yet')
      })}
      ${H.card({
        title: 'Journal maintenance',
        body: `<p class="small subtle">The command journal is replayed on every server start and by every browser that joins.
          Compaction archives the oldest commands into a backup and keeps only the most recent, which shortens start-up.
          The state before the cut-off is discarded, so take the backup seriously.</p>
          <div class="row" style="gap:8px;align-items:flex-end">
            ${H.field({ label: 'Commands to keep', name: 'keepLast', type: 'number', value: 5000, style: 'max-width:200px' })}
            <button class="btn warn" data-action="con-compact">Compact journal</button>
          </div>`
      })}
    </div>`;
  };

  MES.actions['con-reset'] = function (el) {
    const scope = el.getAttribute('data-scope');
    const copy = {
      transactions: ['Clear every transaction?', 'Every work order created, confirmation posted, NCR raised and setting changed since deployment is discarded. The generated reference plant is untouched.'],
      world: ['Regenerate the plant?', 'A completely new reference plant is generated from a fresh seed, and every command is discarded. Everyone connected will be rebuilt onto the new world.'],
      all: ['Factory reset?', 'The plant is regenerated and configuration, API keys, webhooks and all sessions are cleared. This is the closest thing to a fresh install.']
    }[scope];
    H.modal({
      title: copy[0],
      subtitle: 'A backup is taken first',
      size: 'narrow',
      body: `<p>${esc(copy[1])}</p>
        <div class="field"><label for="rst">Type <b>RESET</b> to confirm</label>
        <input class="input" id="rst" name="confirm" autocomplete="off" placeholder="RESET"></div>
        ${scope !== 'transactions' ? H.field({ label: 'World seed (optional)', name: 'seed', type: 'number', hint: 'Leave blank for a random seed. The same seed always regenerates the same plant.' }) : ''}`,
      okText: 'Reset',
      onOk: (d) => {
        if (d.confirm !== 'RESET') { H.err('Not confirmed', 'Type RESET exactly.'); return false; }
        return Net.api('POST', '/api/admin/reset', { scope, confirm: 'RESET', seed: d.seed ? Number(d.seed) : undefined })
          .then((r) => { H.ok('Reset complete', U.fmtInt(r.rows) + ' records regenerated.'); load(true); })
          .catch((e) => { H.err('Reset failed', e.message); return false; });
      }
    });
  };

  MES.actions['con-backup'] = () => H.modal({
    title: 'Create a backup', size: 'narrow',
    body: H.field({ label: 'Label', name: 'label', value: 'manual', hint: 'Something you will recognise later.' }),
    okText: 'Create',
    onOk: (d) => Net.api('POST', '/api/admin/backups', { label: d.label })
      .then((r) => { H.ok('Backup created', U.fmtInt(r.entries) + ' commands, ' + (r.bytes / 1024).toFixed(1) + ' KB'); load(true); })
      .catch((e) => { H.err('Failed', e.message); return false; })
  });

  MES.actions['con-bk-download'] = function (el) {
    const id = el.getAttribute('data-id');
    Net.api('GET', '/api/admin/backups/' + id + '/export')
      .then((p) => U.download(id + '.json', JSON.stringify(p, null, 2), 'application/json'))
      .catch((e) => H.err('Could not download', e.message));
  };

  MES.actions['con-bk-restore'] = (el) => H.modal({
    title: 'Restore this backup?',
    subtitle: el.getAttribute('data-id'),
    size: 'narrow',
    body: `<p>The current state is backed up first, then replaced entirely by this snapshot. Everyone connected is rebuilt onto it.</p>
      <div class="field"><label for="rstc">Type <b>RESTORE</b> to confirm</label><input class="input" id="rstc" name="confirm" autocomplete="off"></div>`,
    okText: 'Restore',
    onOk: (d) => {
      if (d.confirm !== 'RESTORE') { H.err('Not confirmed', 'Type RESTORE exactly.'); return false; }
      return Net.api('POST', '/api/admin/backups/' + el.getAttribute('data-id') + '/restore', { confirm: 'RESTORE' })
        .then((r) => { H.ok('Restored', U.fmtInt(r.entries) + ' commands replayed.'); load(true); })
        .catch((e) => { H.err('Restore failed', e.message); return false; });
    }
  });

  MES.actions['con-bk-delete'] = (el) => H.confirm({
    title: 'Delete this backup?', message: el.getAttribute('data-id') + ' cannot be recovered.',
    okText: 'Delete',
    onOk: () => Net.api('DELETE', '/api/admin/backups/' + el.getAttribute('data-id'))
      .then(() => { H.ok('Deleted'); load(true); })
  });

  MES.actions['con-import'] = function () {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'application/json,.json';
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        let payload;
        try { payload = JSON.parse(reader.result); }
        catch (e) { H.err('Not a backup file', 'The file is not valid JSON.'); return; }
        H.confirm({
          title: 'Import this snapshot?',
          message: `${f.name} — ${(payload.journal || []).length} commands. The current state is backed up first, then replaced.`,
          okText: 'Import',
          onOk: () => Net.api('POST', '/api/admin/import', { confirm: 'RESTORE', payload })
            .then((r) => { H.ok('Imported', U.fmtInt(r.entries) + ' commands replayed.'); load(true); })
            .catch((e) => H.err('Import failed', e.message))
        });
      };
      reader.readAsText(f);
    });
    input.click();
  };

  MES.actions['con-compact'] = function () {
    const el = document.querySelector('[name="keepLast"]');
    const keepLast = el ? Number(el.value) : 5000;
    H.confirm({
      title: 'Compact the journal?',
      message: `Everything before the last ${U.fmtInt(keepLast)} commands is archived to a backup and then removed. State earlier than the cut-off is lost.`,
      okText: 'Compact',
      onOk: () => Net.api('POST', '/api/admin/compact', { keepLast })
        .then((r) => { H.ok('Compacted', U.fmtInt(r.archived) + ' commands archived to ' + r.backup); load(true); })
        .catch((e) => H.err('Compaction failed', e.message))
    });
  };

  /* ------------------------------------------------------------ api keys -- */
  RENDER.api = function () {
    return H.card({
      title: 'API keys',
      subtitle: 'Read access to every collection at /api/v1/data/{collection} for BI tools and ERP polling.',
      actions: '<button class="btn sm" data-action="con-key-new">New key</button>',
      tight: true,
      body: state.keys.length ? MES.grid.create({
        id: 'g-con-keys', rows: state.keys, pageSize: 20, exportName: 'api-keys',
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'prefix', label: 'Prefix', fmt: (r) => `<span class="mono xs">mes_${esc(r.prefix)}_…</span>` },
          { key: 'scopes', label: 'Scopes', fmt: (r) => (r.scopes || []).map((s) => H.tag(s)).join(' ') },
          { key: 'createdAt', label: 'Created', fmt: (r) => esc(U.fmtDate(r.createdAt)) },
          { key: 'createdBy', label: 'By', fmt: (r) => esc(DB.label('users', r.createdBy)) },
          { key: 'calls', label: 'Calls', align: 'right', fmt: (r) => U.fmtInt(r.calls) },
          { key: 'lastUsed', label: 'Last used', fmt: (r) => r.lastUsed ? esc(U.fmtAgo(r.lastUsed)) : 'never' },
          { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `<button class="btn sm ghost danger" data-action="con-key-del" data-id="${esc(r.id)}">Revoke</button>` }
        ]
      }) : H.empty('No API keys yet')
    });
  };

  MES.actions['con-key-new'] = () => H.modal({
    title: 'New API key', size: 'narrow',
    body: `${H.field({ label: 'Name', name: 'name', placeholder: 'Power BI — plant dashboard' })}
      ${H.field({ label: 'Scopes', name: 'scopes', type: 'select', options: [{ value: 'read', label: 'read — query every collection' }] })}`,
    okText: 'Create key',
    onOk: (d) => Net.api('POST', '/api/admin/apikeys', { name: d.name, scopes: [d.scopes || 'read'] })
      .then((r) => {
        H.modal({
          title: 'Key created', subtitle: 'Copy it now — it is never shown again',
          size: 'narrow',
          body: `<pre class="code-block" style="user-select:all;white-space:pre-wrap">${esc(r.key)}</pre>
            <p class="small subtle">Use it as <code>Authorization: Bearer &lt;key&gt;</code> or <code>x-api-key</code>.</p>`,
          footer: '<button class="btn primary" data-close>Done</button>'
        });
        load(true);
      })
      .catch((e) => { H.err('Could not create the key', e.message); return false; })
  });

  MES.actions['con-key-del'] = (el) => H.confirm({
    title: 'Revoke this key?', message: 'Anything using it stops working immediately.', okText: 'Revoke',
    onOk: () => Net.api('DELETE', '/api/admin/apikeys/' + el.getAttribute('data-id')).then(() => { H.ok('Key revoked'); load(true); })
  });

  /* ------------------------------------------------------------ webhooks -- */
  RENDER.hooks = function () {
    const d = state.hooks;
    return H.card({
      title: 'Webhooks',
      subtitle: 'Push every matching command to an external system. Payloads are signed with HMAC-SHA256 in x-mes-signature.',
      actions: '<button class="btn sm" data-action="con-hook-new">New webhook</button>',
      tight: true,
      body: d.webhooks.length ? MES.grid.create({
        id: 'g-con-hooks', rows: d.webhooks, pageSize: 20, exportName: 'webhooks',
        columns: [
          { key: 'name', label: 'Name' },
          { key: 'url', label: 'Endpoint', fmt: (r) => `<span class="mono xs">${esc(r.url)}</span>` },
          { key: 'events', label: 'Events', fmt: (r) => (r.events || []).map((e) => H.tag(e)).join(' ') },
          { key: 'enabled', label: 'State', fmt: (r) => r.enabled ? H.badge('Enabled', 'ok') : H.badge('Paused', 'muted') },
          { key: 'lastStatus', label: 'Last response', fmt: (r) => !r.lastAt ? '—' : (r.lastStatus >= 200 && r.lastStatus < 300 ? H.badge(String(r.lastStatus), 'ok') : H.badge(r.lastStatus ? String(r.lastStatus) : 'failed', 'danger')) },
          { key: 'lastAt', label: 'Last fired', fmt: (r) => r.lastAt ? esc(U.fmtAgo(r.lastAt)) : 'never' },
          { key: 'failures', label: 'Failures', align: 'right' },
          { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `
            <div class="row" style="gap:4px;justify-content:flex-end">
              <button class="btn sm ghost" data-action="con-hook-test" data-id="${esc(r.id)}">Test</button>
              <button class="btn sm ghost" data-action="con-hook-toggle" data-id="${esc(r.id)}" data-on="${r.enabled ? '1' : '0'}">${r.enabled ? 'Pause' : 'Resume'}</button>
              <button class="btn sm ghost danger" data-action="con-hook-del" data-id="${esc(r.id)}">Delete</button>
            </div>` }
        ]
      }) : H.empty('No webhooks configured')
    });
  };

  MES.actions['con-hook-new'] = () => H.modal({
    title: 'New webhook',
    body: `${H.field({ label: 'Name', name: 'name', placeholder: 'SAP inbound' })}
      ${H.field({ label: 'Endpoint URL', name: 'url', placeholder: 'https://erp.example.com/hooks/mes' })}
      ${H.field({ label: 'Events', name: 'events', placeholder: 'wo.*, ncr.create, *', hint: 'Comma separated. Use * for everything, or a prefix such as wo.* — see the command list in the API docs.' })}`,
    okText: 'Create',
    onOk: (d) => Net.api('POST', '/api/admin/webhooks', {
      name: d.name, url: d.url,
      events: (d.events || '*').split(',').map((s) => s.trim()).filter(Boolean)
    }).then((r) => {
      H.modal({
        title: 'Webhook created', subtitle: 'Signing secret — copy it now', size: 'narrow',
        body: `<pre class="code-block" style="user-select:all;white-space:pre-wrap">${esc(r.secret)}</pre>
          <p class="small subtle">Verify deliveries with <code>HMAC-SHA256(body, secret)</code> against <code>x-mes-signature</code>.</p>`,
        footer: '<button class="btn primary" data-close>Done</button>'
      });
      load(true);
    }).catch((e) => { H.err('Could not create', e.message); return false; })
  });

  MES.actions['con-hook-toggle'] = (el) => Net.api('PATCH', '/api/admin/webhooks/' + el.getAttribute('data-id'), { enabled: el.getAttribute('data-on') !== '1' })
    .then(() => load(true)).catch((e) => H.err('Failed', e.message));
  MES.actions['con-hook-test'] = (el) => Net.api('POST', '/api/admin/webhooks/' + el.getAttribute('data-id') + '/test')
    .then((r) => H.ok('Test queued', r.note)).catch((e) => H.err('Failed', e.message));
  MES.actions['con-hook-del'] = (el) => H.confirm({
    title: 'Delete this webhook?', message: 'Deliveries stop immediately.', okText: 'Delete',
    onOk: () => Net.api('DELETE', '/api/admin/webhooks/' + el.getAttribute('data-id')).then(() => { H.ok('Deleted'); load(true); })
  });

  /* --------------------------------------------------------- admin log --- */
  RENDER.log = function () {
    return H.card({
      title: 'Administrative log',
      subtitle: 'Configuration changes, resets, restores, password resets and key management. Separate from the production audit trail.',
      tight: true,
      body: state.log.length ? MES.grid.create({
        id: 'g-con-log', rows: state.log, pageSize: 30, exportName: 'admin-log',
        search: ['action', 'actorName'],
        filters: [{ key: 'action', label: 'Action' }],
        columns: [
          { key: 'at', label: 'When', fmt: (r) => esc(U.fmtDateTime(r.at)) },
          { key: 'actorName', label: 'Who' },
          { key: 'action', label: 'Action', fmt: (r) => H.tag(r.action) },
          { key: 'detail', label: 'Detail', fmt: (r) => `<span class="xs mono subtle">${esc(JSON.stringify(r.detail).slice(0, 140))}</span>` },
          { key: 'ip', label: 'IP', fmt: (r) => `<span class="mono xs">${esc(r.ip || '')}</span>` }
        ]
      }) : H.empty('Nothing logged yet')
    });
  };

  /* ------------------------------------------------------------- system -- */
  RENDER.system = function () {
    const s = state.system || {};
    const mem = s.memory || {};
    return `<div class="col" style="gap:14px">
      ${s.ephemeralSecret ? H.card({
        title: 'Set a session secret',
        body: `<p class="small">This server generated a random <code>SESSION_SECRET</code> at start-up, so every restart signs everyone out.
          Set the environment variable to a long random string to keep sessions across restarts.</p>`
      }) : ''}
      ${H.card({
        title: 'Runtime',
        body: H.kv([
          ['Node', s.node], ['Environment', s.env], ['Storage', s.driver === 'postgres' ? 'PostgreSQL' : 'SQLite'],
          ['Uptime', Math.round((s.uptimeSec || 0) / 60) + ' min'],
          ['Heap in use', Math.round((mem.heapUsed || 0) / 1048576) + ' MB'],
          ['Resident set', Math.round((mem.rss || 0) / 1048576) + ' MB'],
          ['Open connections', s.connections],
          ['Commands accepted', U.fmtInt((s.counters || {}).commands || 0)],
          ['Commands rejected', U.fmtInt((s.counters || {}).rejected || 0)],
          ['Replica rebuilds', U.fmtInt((s.counters || {}).resyncs || 0)]
        ])
      })}
      ${H.card({
        title: 'Broadcast a message',
        subtitle: 'Appears immediately as a notice in every open browser.',
        body: `<div class="grid g2" style="gap:12px">
            ${H.field({ label: 'Title', name: 'bcTitle', placeholder: 'Planned maintenance' })}
            ${H.field({ label: 'Style', name: 'bcKind', type: 'select', options: [{ value: 'info', label: 'Information' }, { value: 'warn', label: 'Warning' }, { value: 'err', label: 'Urgent' }] })}
          </div>
          ${H.field({ label: 'Message', name: 'bcMsg', type: 'textarea', placeholder: 'The MES will be unavailable from 22:00 to 22:30 IST.' })}
          <button class="btn primary" data-action="con-broadcast">Send to everyone</button>`
      })}
      ${H.card({
        title: 'Rebuild the server replica',
        subtitle: 'Regenerates the world from the seed and replays the journal. Nothing is lost — this is a consistency measure.',
        body: '<button class="btn" data-action="con-rebuild">Rebuild now</button>'
      })}
      ${H.card({
        title: 'Collections',
        tight: true,
        body: MES.grid.create({
          id: 'g-con-coll', rows: s.collections || [], pageSize: 20, exportName: 'collections',
          search: ['collection'],
          columns: [
            { key: 'collection', label: 'Collection' },
            { key: 'rows', label: 'Rows', align: 'right', fmt: (r) => U.fmtInt(r.rows) },
            { key: 'api', label: 'REST', sortable: false, fmt: (r) => `<span class="mono xs subtle">/api/v1/data/${esc(r.collection)}</span>` }
          ]
        })
      })}
    </div>`;
  };

  MES.actions['con-broadcast'] = function () {
    const g = (n) => { const el = document.querySelector(`[name="${n}"]`); return el ? el.value : ''; };
    Net.api('POST', '/api/admin/broadcast', { title: g('bcTitle'), message: g('bcMsg'), kind: g('bcKind') })
      .then((r) => H.ok('Sent', 'Delivered to ' + r.reached + ' connection' + (r.reached === 1 ? '' : 's')))
      .catch((e) => H.err('Could not send', e.message));
  };

  MES.actions['con-rebuild'] = () => Net.api('POST', '/api/admin/rebuild')
    .then((r) => { H.ok('Rebuilt', U.fmtInt(r.applied) + ' commands replayed in ' + r.ms + ' ms'); load(true); })
    .catch((e) => H.err('Rebuild failed', e.message));
})(typeof window !== 'undefined' ? window : globalThis);

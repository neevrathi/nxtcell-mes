/* ==========================================================================
 * Nxtcell MES — ui/app.js
 * Application shell: navigation, router, top bar, command palette, plant and
 * user context switching, notification centre, theme.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util, DB = MES.db, H = MES.ui, RBAC = MES.rbac, E = MES.engine;
  const App = (MES.app = { views: Object.create(null), route: null, params: {} });
  const esc = U.esc;

  /* ----------------------------------------------------------- nav model -- */
  App.NAV = [
    { group: 'Overview', items: [
      { path: '/', label: 'Command centre', icon: 'dashboard', perm: 'core.dashboard.view' },
      { path: '/analytics/exec', label: 'Executive KPIs', icon: 'target', perm: 'rep.analytics.view' }
    ] },
    { group: 'Planning', items: [
      { path: '/planning/demand', label: 'Demand & MPS', icon: 'calendar', perm: 'plan.demand.view' },
      { path: '/planning/board', label: 'Scheduling board', icon: 'layers', perm: 'plan.wo.view' },
      { path: '/workorders', label: 'Work orders', icon: 'clipboard', perm: 'plan.wo.view', badge: 'wo' },
      { path: '/planning/materials', label: 'Material availability', icon: 'alert', perm: 'plan.wo.view', badge: 'short' }
    ] },
    { group: 'Shop floor', items: [
      { path: '/shopfloor', label: 'Live floor', icon: 'factory', perm: 'core.dashboard.view' },
      { path: '/terminal', label: 'Station terminal', icon: 'monitor', perm: 'exec.terminal.use' },
      { path: '/shopfloor/andon', label: 'Andon board', icon: 'bell', perm: 'core.dashboard.view', badge: 'andon' },
      { path: '/shopfloor/oee', label: 'OEE & downtime', icon: 'activity', perm: 'core.dashboard.view' },
      { path: '/shopfloor/labour', label: 'Labour & shifts', icon: 'users', perm: 'core.dashboard.view' }
    ] },
    { group: 'Serialisation', items: [
      { path: '/serial/imei', label: 'IMEI & TAC', icon: 'barcode', perm: 'serial.imei.view' },
      { path: '/serial/trace', label: 'Track & trace', icon: 'scan', perm: 'serial.imei.view' },
      { path: '/serial/packing', label: 'Packing & aggregation', icon: 'box', perm: 'serial.imei.view' },
      { path: '/serial/exports', label: 'Regulatory exports', icon: 'upload', perm: 'serial.imei.view' }
    ] },
    { group: 'Materials', items: [
      { path: '/materials/stock', label: 'Inventory', icon: 'warehouse', perm: 'mat.stock.view' },
      { path: '/materials/grn', label: 'Goods receipt', icon: 'truck', perm: 'mat.stock.view' },
      { path: '/materials/kanban', label: 'Line feeding', icon: 'refresh', perm: 'mat.stock.view', badge: 'kanban' },
      { path: '/materials/counts', label: 'Cycle counting', icon: 'check', perm: 'mat.stock.view' },
      { path: '/materials/shipments', label: 'Dispatch', icon: 'truck', perm: 'mat.stock.view' }
    ] },
    { group: 'Quality', items: [
      { path: '/quality/inspections', label: 'Inspections & AQL', icon: 'beaker', perm: 'qual.insp.view' },
      { path: '/quality/spc', label: 'SPC & capability', icon: 'chart', perm: 'qual.spc.view' },
      { path: '/quality/ncr', label: 'Non-conformance', icon: 'alert', perm: 'qual.insp.view', badge: 'ncr' },
      { path: '/quality/capa', label: 'CAPA / 8D', icon: 'shield', perm: 'qual.insp.view' },
      { path: '/quality/supplier', label: 'Supplier quality', icon: 'truck', perm: 'qual.insp.view' },
      { path: '/quality/copq', label: 'Cost of quality', icon: 'gauge2', perm: 'rep.analytics.view' }
    ] },
    { group: 'Maintenance', items: [
      { path: '/maint/assets', label: 'Asset register', icon: 'tool', perm: 'maint.asset.view' },
      { path: '/maint/orders', label: 'Maintenance orders', icon: 'wrench', perm: 'maint.asset.view' },
      { path: '/maint/pm', label: 'Preventive plan', icon: 'clock', perm: 'maint.asset.view', badge: 'pm' },
      { path: '/maint/spares', label: 'Spares', icon: 'box', perm: 'maint.asset.view' }
    ] },
    { group: 'Analytics', items: [
      { path: '/analytics/production', label: 'Production', icon: 'chart', perm: 'rep.analytics.view' },
      { path: '/analytics/oee', label: 'OEE deep dive', icon: 'activity', perm: 'rep.analytics.view' },
      { path: '/analytics/quality', label: 'Quality analytics', icon: 'beaker', perm: 'rep.analytics.view' },
      { path: '/analytics/reports', label: 'Report library', icon: 'file', perm: 'rep.analytics.view' }
    ] },
    { group: 'Master data', items: [
      { path: '/master/items', label: 'Items', icon: 'database', perm: 'master.item.view' },
      { path: '/master/bom', label: 'Bills of material', icon: 'layers', perm: 'master.bom.view' },
      { path: '/master/routings', label: 'Routings', icon: 'grid', perm: 'master.routing.view' },
      { path: '/master/resources', label: 'Lines & work centres', icon: 'factory', perm: 'master.resource.view' },
      { path: '/master/partners', label: 'Suppliers & customers', icon: 'users', perm: 'master.item.view' },
      { path: '/master/quality', label: 'Quality master', icon: 'shield', perm: 'qual.insp.view' }
    ] },
    { group: 'Administration', items: [
      { path: '/admin/users', label: 'Users & roles', icon: 'users', perm: 'adm.user.manage' },
      { path: '/admin/audit', label: 'Audit trail', icon: 'lock', perm: 'adm.audit.view' },
      { path: '/admin/integration', label: 'Integration', icon: 'link', perm: 'adm.integration.manage' },
      { path: '/admin/settings', label: 'Configuration', icon: 'settings', perm: 'adm.config.manage' },
      { path: '/admin/console', label: 'Server console', icon: 'server', perm: 'adm.config.manage' },
      { path: '/admin/system', label: 'System & data', icon: 'database', perm: 'core.dashboard.view' }
    ] }
  ];

  App.register = function (path, view) { App.views[path] = view; };

  /* --------------------------------------------------------------- badges */
  function badgeCounts() {
    const plant = RBAC.plantId();
    return {
      wo: DB.all('workOrders').filter((w) => w.plantId === plant && w.status === 'RELEASED').length,
      short: MES.inventory.shortages({ horizonDays: 7 }).filter((s) => s.severity === 'CRITICAL').length,
      andon: DB.all('andonCalls').filter((a) => a.status !== 'RESOLVED').length,
      ncr: DB.all('ncrs').filter((n) => n.status === 'OPEN' || n.status === 'INVESTIGATION').length,
      pm: MES.maintenance.dueList(0).filter((p) => p.status === 'OVERDUE').length,
      kanban: DB.all('kanbanCards').filter((k) => k.status !== 'OK').length
    };
  }

  /* ------------------------------------------------------------- shell --- */
  App.renderShell = function () {
    const badges = badgeCounts();
    const u = RBAC.user();
    const nav = App.NAV.map((g) => {
      if (!App.groupEnabled(g.group)) return '';
      const items = g.items.filter((it) => (!it.perm || RBAC.can(it.perm)) && (!it.flag || App.feature(it.flag, true)));
      if (!items.length) return '';
      return `<div class="nav-group"><div class="nav-group-label">${esc(g.group)}</div>${
        items.map((it) => {
          const b = it.badge ? badges[it.badge] : 0;
          return `<a class="nav-item" href="#${esc(it.path)}" data-path="${esc(it.path)}">
            ${H.icon(it.icon, 16)}<span>${esc(it.label)}</span>
            ${b ? `<span class="nav-badge ${it.badge === 'wo' || it.badge === 'kanban' ? 'muted' : ''}">${b > 99 ? '99+' : b}</span>` : ''}</a>`;
        }).join('')}</div>`;
    }).join('');

    const plants = DB.all('plants');
    const b = App.branding();
    const unread = DB.all('notifications').filter((n) => !n.read).length;
    const ui = App.uiConfig();
    return `<a class="skip-link" href="#view">Skip to main content</a>
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        ${b.logoUrl
          ? `<img class="brand-logo" src="${esc(b.logoUrl)}" alt="">`
          : `<div class="brand-mark" aria-hidden="true" style="background:linear-gradient(140deg,${esc(b.accent)},${esc(b.accent2)})">${esc(b.logoText)}</div>`}
        <div class="brand-text"><b>${esc(b.appName)}</b><span>${esc(b.tagline)}</span></div>
      </div>
      <nav class="nav" id="mainnav" aria-label="Main">${nav}</nav>
      <div class="sidebar-foot">
        <span class="sidebar-foot-text">v${DB.version} · ${U.fmtInt(DB.totalRows())} records</span>
        ${App.renderPresence()}
      </div>
    </aside>
    <div class="main">
      ${ui.showBanner && ui.bannerText ? `<div class="app-banner ${esc(ui.bannerKind || 'info')}" role="status">${esc(ui.bannerText)}</div>` : ''}
      <header class="topbar" role="banner">
        <button class="icon-btn" data-action="toggle-nav" aria-label="Toggle navigation" aria-controls="sidebar" aria-expanded="true">${H.icon('menu', 17)}</button>
        <div class="crumb" id="crumb" aria-live="polite"></div>
        <div class="spacer"></div>
        ${App.renderNetChip()}
        <button class="searchbtn" data-action="palette" aria-keyshortcuts="Meta+K Control+K">${H.icon('search', 14)} <span>Search or jump to…</span> <kbd aria-hidden="true">⌘K</kbd></button>
        ${plants.length > 1 && App.feature('allowPlantSwitch', true) ? `<label class="sr-only" for="plant-select">Plant context</label>
        <select class="input sm" id="plant-select" style="width:auto;max-width:210px" data-action="plant">
          ${plants.map((p) => `<option value="${p.id}"${p.id === RBAC.plantId() ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}
        </select>` : ''}
        <button class="icon-btn" data-action="notifications" aria-label="Notifications${unread ? ' (' + unread + ' unread)' : ''}">
          ${H.icon('bell', 17)}${unread ? '<span class="dot"></span>' : ''}</button>
        <button class="icon-btn" data-action="theme" aria-label="Switch colour theme">${H.icon('sun', 17)}</button>
        <button class="icon-btn" data-action="user" aria-label="Account — ${esc(u.name)}" aria-haspopup="dialog" style="width:auto;padding:0 4px">${H.avatar(u, 26)}</button>
      </header>
      <main class="view" id="view" tabindex="-1" role="main"></main>
    </div>
    <div id="a11y-live" class="sr-only" role="status" aria-live="polite"></div>`;
  };

  /* ------------------------------------------------- server-driven config */
  App.serverConfig = function () { return (MES.net && MES.net.config) || null; };

  App.branding = function () {
    const c = (App.serverConfig() || {}).branding || {};
    return {
      appName: c.appName || 'Nxtcell MES',
      company: c.company || 'Nxtcell Mobility India',
      tagline: c.tagline || 'Manufacturing execution',
      logoText: c.logoText || 'NX',
      logoUrl: c.logoUrl || '',
      accent: c.accent || '#2563eb',
      accent2: c.accent2 || '#7c3aed',
      footer: c.footer || ''
    };
  };

  App.uiConfig = function () {
    return Object.assign({ density: 'comfortable', pageSize: 25, showBanner: false }, (App.serverConfig() || {}).ui || {});
  };

  /** Feature switch — unknown flags default to on so the offline build is whole. */
  App.feature = function (key, dflt) {
    const cfg = App.serverConfig();
    if (!cfg) return dflt !== undefined ? dflt : true;
    const f = Object.assign({}, cfg.features, cfg.policy);
    return f[key] === undefined ? (dflt !== undefined ? dflt : true) : !!f[key];
  };

  // Nav groups can be switched off centrally from the admin console.
  const GROUP_FLAG = {
    'Planning': 'planning', 'Shop floor': 'shopfloor', 'Serialisation': 'serialization',
    'Materials': 'materials', 'Quality': 'quality', 'Maintenance': 'maintenance',
    'Analytics': 'analytics', 'Master data': 'masterdata', 'Administration': 'admin'
  };
  App.groupEnabled = function (group) {
    const flag = GROUP_FLAG[group];
    return !flag || App.feature(flag, true);
  };

  /* --------------------------------------------------- connection state -- */
  App.renderNetChip = function () {
    if (!MES.net || !MES.net.enabled) return '';
    const s = MES.net.status;
    const map = {
      live: ['ok', 'Live', 'Connected — changes replicate to everyone in real time'],
      connecting: ['warn', 'Connecting', 'Opening the live connection'],
      reconnecting: ['err', 'Reconnecting', 'The live connection dropped — retrying'],
      syncing: ['warn', 'Syncing', 'Rebuilding this tab from the authoritative state'],
      offline: ['err', 'Offline', 'No server connection'],
      'signed-out': ['err', 'Signed out', 'Session ended']
    };
    const [kind, label, title] = map[s] || ['warn', s, ''];
    const n = MES.net.presence.length;
    return `<button class="net-chip ${kind}" data-action="net" title="${esc(title)}" aria-label="Connection: ${esc(label)}. ${n} ${n === 1 ? 'person' : 'people'} online.">
      <span class="net-dot" aria-hidden="true"></span><span class="net-label">${esc(label)}</span>
      ${n ? `<span class="net-count">${n}</span>` : ''}</button>`;
  };

  App.renderPresence = function () {
    if (!MES.net || !MES.net.enabled || !App.feature('presence', true)) return '';
    const list = MES.net.presence || [];
    if (!list.length) return '';
    const me = RBAC.userId();
    return `<div class="presence" aria-label="${list.length} ${list.length === 1 ? 'person' : 'people'} signed in">
      ${list.slice(0, 7).map((p) => `<span class="pres-av${p.id === me ? ' me' : ''}${p.idle ? ' idle' : ''}" title="${esc(p.name)} — ${esc(p.role.replace(/_/g, ' '))}${p.routes.length ? ' · ' + esc(p.routes[0]) : ''}">${esc(p.initials)}</span>`).join('')}
      ${list.length > 7 ? `<span class="pres-av more">+${list.length - 7}</span>` : ''}
    </div>`;
  };

  /** Repaint only the live-collaboration chrome, without a full re-render. */
  App.refreshNetChrome = function () {
    const chip = document.querySelector('.net-chip');
    if (chip) {
      const wrap = document.createElement('div');
      wrap.innerHTML = App.renderNetChip();
      if (wrap.firstElementChild) chip.replaceWith(wrap.firstElementChild);
    }
    const foot = document.querySelector('.sidebar-foot');
    if (foot) {
      const pres = foot.querySelector('.presence');
      const html = App.renderPresence();
      if (pres) { if (html) { const w = document.createElement('div'); w.innerHTML = html; pres.replaceWith(w.firstElementChild); } else pres.remove(); }
      else if (html) foot.insertAdjacentHTML('beforeend', html);
    }
  };

  /** Announce something to assistive technology without moving focus. */
  App.announce = function (msg) {
    const el = document.getElementById('a11y-live');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = msg; }, 40);
  };

  /* ------------------------------------------------------------ routing -- */
  App.parseHash = function () {
    const h = (global.location.hash || '#/').replace(/^#/, '');
    const [pathPart, queryPart] = h.split('?');
    const segs = pathPart.split('/').filter(Boolean);
    const params = {};
    if (queryPart) for (const kv of queryPart.split('&')) { const [k, v] = kv.split('='); params[k] = decodeURIComponent(v || ''); }
    return { segs, params, path: '/' + segs.join('/') };
  };

  App.resolve = function (path) {
    if (App.views[path]) return { view: App.views[path], rest: [] };
    const segs = path.split('/').filter(Boolean);
    for (let i = segs.length; i > 0; i--) {
      const p = '/' + segs.slice(0, i).join('/');
      if (App.views[p]) return { view: App.views[p], rest: segs.slice(i) };
    }
    return App.views['/'] ? { view: App.views['/'], rest: [] } : null;
  };

  App.navigate = function (path) {
    if (path.charAt(0) === '#') path = path.slice(1);
    global.location.hash = '#' + path;
  };

  App.render = function () {
    // any modal or drawer belongs to the screen that opened it
    document.querySelectorAll('.overlay,.drawer-wrap').forEach((el) => el.remove());
    const r = App.parseHash();
    const found = App.resolve(r.path);
    const viewEl = document.getElementById('view');
    if (!found) { viewEl.innerHTML = H.empty('Page not found'); return; }
    const view = found.view;
    if (view.perm && !RBAC.can(view.perm)) {
      viewEl.innerHTML = `<div class="page">${H.card({
        title: 'Access restricted',
        body: `<p>Your role does not include <code>${esc(view.perm)}</code>.</p>
          <p class="muted small">Signed in as ${esc(RBAC.user().name)} (${esc((RBAC.user().roles || []).join(', '))}). Switch user from the avatar menu to explore other role views.</p>`
      })}</div>`;
      return;
    }
    App.route = r.path; App.params = r.params; App.rest = found.rest;
    const ctx = { params: r.params, rest: found.rest, path: r.path };
    let html;
    try { html = view.render(ctx); }
    catch (err) {
      console.error(err);
      html = `<div class="page">${H.card({ title: 'Something went wrong rendering this screen', body: `<pre class="small" style="white-space:pre-wrap;color:var(--danger)">${esc(err.stack || err.message)}</pre>` })}</div>`;
    }
    viewEl.innerHTML = html;
    viewEl.scrollTop = 0;
    // breadcrumb
    const crumbEl = document.getElementById('crumb');
    const navItem = flatNav().find((n) => n.path === r.path) || flatNav().find((n) => r.path.indexOf(n.path) === 0 && n.path !== '/');
    const group = App.NAV.find((g) => g.items.some((i) => navItem && i.path === navItem.path));
    if (crumbEl) crumbEl.innerHTML = `${group ? esc(group.group) + ' ' + H.icon('chevronR', 12) + ' ' : ''}<b>${esc(view.title || (navItem ? navItem.label : 'Nxtcell MES'))}</b>`;
    document.title = (view.title || App.branding().appName) + ' · ' + App.branding().appName;
    // active nav
    document.querySelectorAll('.nav-item').forEach((el) => {
      const p = el.getAttribute('data-path');
      const on = p === r.path || (p !== '/' && r.path.indexOf(p) === 0);
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    if (MES.net && MES.net.enabled) MES.net.route(r.path);
    if (view.mount) { try { view.mount(viewEl, ctx); } catch (err) { console.error(err); } }
  };

  function flatNav() { return App.NAV.reduce((a, g) => a.concat(g.items), []); }
  App.flatNav = flatNav;

  App.refresh = function () {
    const sb = document.querySelector('.sidebar');
    if (sb) {
      const badges = badgeCounts();
      document.querySelectorAll('.nav-item').forEach((el) => {
        const item = flatNav().find((n) => n.path === el.getAttribute('data-path'));
        if (!item || !item.badge) return;
        const b = badges[item.badge];
        let node = el.querySelector('.nav-badge');
        if (b) {
          if (!node) { node = document.createElement('span'); node.className = 'nav-badge'; el.appendChild(node); }
          node.textContent = b > 99 ? '99+' : b;
        } else if (node) node.remove();
      });
    }
    App.render();
  };

  /* --------------------------------------------------- command palette --- */
  App.paletteItems = function () {
    const out = [];
    for (const g of App.NAV) {
      for (const it of g.items) {
        if (it.perm && !RBAC.can(it.perm)) continue;
        out.push({ label: it.label, sub: g.group, kind: 'page', go: '#' + it.path, icon: it.icon });
      }
    }
    for (const wo of DB.all('workOrders').slice(-160)) {
      out.push({ label: wo.number, sub: wo.itemCode + ' · ' + U.fmtInt(wo.qty) + ' ' + wo.uom, kind: 'work order', go: '#/workorders?id=' + wo.id, icon: 'clipboard' });
    }
    for (const it of DB.all('items').filter((i) => i.type === 'FG' || i.type === 'SFG')) {
      out.push({ label: it.code, sub: it.name, kind: 'item', go: '#/master/items?id=' + it.id, icon: 'database' });
    }
    for (const l of DB.all('lines')) out.push({ label: l.name, sub: 'Production line', kind: 'line', go: '#/shopfloor?line=' + l.id, icon: 'factory' });
    out.push({ label: 'Display & accessibility', sub: 'Theme, contrast, text size, density, shop-floor scale', kind: 'command', run: () => MES.a11y.open(), icon: 'accessibility' });
    out.push({ label: 'Keyboard shortcuts', sub: 'Everything you can do without the mouse', kind: 'command', run: () => MES.a11y.showShortcuts(), icon: 'keyboard' });
    if (MES.net && MES.net.enabled) {
      out.push({ label: 'Live collaboration', sub: 'Who is online, connection health, rebuild', kind: 'command', run: () => App.openConnection(), icon: 'users' });
      out.push({ label: 'Rebuild this tab from the server', sub: 'Discard local state and resynchronise', kind: 'command', run: () => MES.net.resync('requested from the palette'), icon: 'refresh' });
    }
    for (const n of DB.all('ncrs').slice(-60)) out.push({ label: n.number, sub: n.defectName, kind: 'ncr', go: '#/quality/ncr?id=' + n.id, icon: 'alert' });
    for (const u of DB.all('units').slice(-40)) if (u.imei) out.push({ label: u.imei, sub: u.model + ' · ' + u.serialNo, kind: 'imei', go: '#/serial/trace?q=' + u.imei, icon: 'barcode' });
    return out;
  };

  App.openPalette = function () {
    const items = App.paletteItems();
    let sel = 0, shown = items.slice(0, 30);
    const el = document.createElement('div');
    el.className = 'overlay';
    el.style.alignItems = 'flex-start';
    el.style.paddingTop = '12vh';
    el.innerHTML = `<div class="palette" role="dialog" aria-modal="true" aria-label="Command palette">
      <input placeholder="Search work orders, items, IMEI, screens…" autocomplete="off" role="combobox"
             aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" aria-label="Search or run a command">
      <div class="palette-list" id="palette-list" role="listbox"></div></div>`;
    document.body.appendChild(el);
    const input = el.querySelector('input'), list = el.querySelector('.palette-list');
    const paint = () => {
      list.innerHTML = shown.length ? shown.map((it, i) =>
        `<div class="palette-item ${i === sel ? 'sel' : ''}" data-i="${i}">${H.icon(it.icon || 'file', 15)}
          <div><div>${esc(it.label)}</div><div class="small subtle">${esc(it.sub || '')}</div></div>
          <span class="kind">${esc(it.kind)}</span></div>`).join('')
        : '<div class="empty">No matches</div>';
    };
    const filter = () => {
      const q = input.value.trim().toLowerCase();
      shown = (q ? items.filter((it) => (it.label + ' ' + (it.sub || '')).toLowerCase().indexOf(q) >= 0) : items).slice(0, 40);
      sel = 0; paint();
    };
    const close = () => el.remove();
    const go = (it) => { close(); if (it.run) { it.run(); return; } global.location.hash = it.go; };
    input.addEventListener('input', filter);
    el.addEventListener('click', (e) => {
      if (e.target === el) return close();
      const item = e.target.closest('.palette-item');
      if (item) go(shown[Number(item.getAttribute('data-i'))]);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); paint(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); paint(); e.preventDefault(); }
      else if (e.key === 'Enter') { if (shown[sel]) go(shown[sel]); }
      else if (e.key === 'Escape') close();
    });
    paint(); input.focus();
  };

  /* -------------------------------------------------------- notifications */
  App.openNotifications = function () {
    const notes = U.sortBy(DB.all('notifications'), 'at', 'desc');
    H.drawer({
      title: 'Notifications',
      subtitle: `${notes.filter((n) => !n.read).length} unread`,
      body: notes.length ? `<div class="stack-list" style="margin:-16px -18px">${notes.map((n) => `
        <div class="list-row" ${n.link ? `data-nav="${esc(n.link)}" style="cursor:pointer"` : ''}>
          <span class="dot-led ${n.kind === 'error' ? 'red' : n.kind === 'warn' ? 'amber' : 'blue'}"></span>
          <div style="min-width:0;flex:1">
            <div class="b">${esc(n.title)}</div>
            <div class="small muted">${esc(n.body)}</div>
            <div class="xs subtle mt8">${esc(U.fmtAgo(n.at))}</div>
          </div>
          ${n.read ? '' : '<span class="badge accent">New</span>'}
        </div>`).join('')}</div>` : H.empty('Nothing to report'),
      footer: `<button class="btn" data-action="mark-read">Mark all read</button>`,
      onClick: (e, close) => {
        if (e.target.closest('[data-action="mark-read"]')) {
          E.dispatch('notification.read', {});
          close(); App.refresh();
        }
      }
    });
  };

  /* --------------------------------------------------------- user menu --- */
  App.openUserMenu = function () {
    const u = RBAC.user();
    const online = MES.net && MES.net.enabled;
    const perms = RBAC.PERMISSIONS.filter((p) => RBAC.can(p.key)).length;
    const head = `<div class="row" style="gap:12px;margin-bottom:14px">${H.avatar(u, 44)}
      <div><div class="b" style="font-size:15px">${esc(u.name)}</div>
      <div class="small muted">${esc(u.title)} · ${esc(u.email)}</div>
      <div class="row mt8" style="gap:4px">${(u.roles || []).map((r) => H.badge(r.replace(/_/g, ' '), 'accent')).join('')}</div></div></div>`;

    if (online) {
      // On a shared server, identity comes from the session — switching users
      // means signing out and signing back in, so the audit trail stays true.
      const s = MES.net.summary();
      H.modal({
        title: 'Session',
        subtitle: 'Signed in on the Nxtcell MES server',
        body: `${head}
          <div class="hr"></div>
          <div class="kv">
            <div><span>Plant</span><b>${esc(DB.label('plants', RBAC.plantId()))}</b></div>
            <div><span>Permissions</span><b>${perms} of ${RBAC.PERMISSIONS.length}</b></div>
            <div><span>Connection</span><b>${esc(s.status)}</b></div>
            <div><span>Commit sequence</span><b>${U.fmtInt(s.seq)}</b></div>
            <div><span>People online</span><b>${s.users}</b></div>
            <div><span>Session expires</span><b>${MES.net.session && MES.net.session.expiresAt ? esc(U.fmtDateTime(MES.net.session.expiresAt)) : '—'}</b></div>
          </div>
          <div class="hr"></div>
          <div class="row" style="gap:8px;flex-wrap:wrap">
            <button class="btn" data-act="password">Change password</button>
            <button class="btn" data-action="a11y">Display &amp; accessibility</button>
            <button class="btn" data-action="shortcuts">Keyboard shortcuts</button>
            <button class="btn" data-act="verify">Verify this replica</button>
            <button class="btn danger" data-act="signout">Sign out</button>
          </div>`,
        footer: '<button class="btn" data-close>Close</button>',
        onMount: (el, close) => {
          el.addEventListener('click', (ev) => {
            const b = ev.target.closest('[data-act]');
            if (!b) return;
            const act = b.getAttribute('data-act');
            if (act === 'password') { close(); MES.login.changePassword(); }
            if (act === 'verify') { MES.net.check(); H.ok('Integrity check sent', 'Comparing this tab against the server.'); }
            if (act === 'signout') { close(); MES.net.logout().then(() => MES.login.show({ userId: u.id })); }
          });
        }
      });
      return;
    }

    const users = U.sortBy(DB.all('users').filter((x) => !x.isOperator || x.id === 'USR-023'), 'name');
    H.modal({
      title: 'Session',
      subtitle: 'Switch identity to see the MES exactly as that role does',
      body: `${head}
      <div class="hr"></div>
      <div class="field"><label for="um-user">Sign in as</label>
        <select class="input" id="um-user" name="user">${users.map((x) => `<option value="${x.id}"${x.id === u.id ? ' selected' : ''}>${esc(x.name)} — ${esc(x.title)}</option>`).join('')}</select>
        <div class="hint">Every role sees a different navigation set, different permitted actions and different data. This is the same RBAC model the server enforces.</div></div>
      <div class="hr"></div>
      <div class="row" style="gap:8px">
        <button class="btn" data-action="a11y">Display &amp; accessibility</button>
        <button class="btn" data-action="shortcuts">Keyboard shortcuts</button>
      </div>
      <div class="hr"></div>
      <div class="small muted">Permissions granted to this session: <b>${perms}</b> of ${RBAC.PERMISSIONS.length}</div>`,
      okText: 'Switch user',
      onOk: (data) => {
        RBAC.login(data.user, RBAC.plantId());
        E.setPref('userId', data.user);
        App.boot(true);
        H.ok('Signed in as ' + RBAC.user().name, RBAC.user().title);
      }
    });
  };

  /* -------------------------------------------------- connection drawer -- */
  App.openConnection = function () {
    if (!MES.net || !MES.net.enabled) return;
    const s = MES.net.summary();
    const list = MES.net.presence || [];
    const feed = MES.net.recent || [];
    H.drawer({
      title: 'Live collaboration',
      subtitle: `<span class="small subtle">Everyone on this server shares one authoritative state</span>`,
      body: `<div class="col" style="gap:16px">
        <div class="kv">
          <div><span>Status</span><b>${esc(s.status)}</b></div>
          <div><span>Commit sequence</span><b>${U.fmtInt(s.seq)}</b></div>
          <div><span>Unconfirmed</span><b>${s.pending}</b></div>
          <div><span>Open connections</span><b>${s.connections}</b></div>
          <div><span>Commands sent</span><b>${U.fmtInt(s.stats.sent)}</b></div>
          <div><span>Peer commands applied</span><b>${U.fmtInt(s.stats.applied)}</b></div>
          <div><span>Rebuilds</span><b>${U.fmtInt(s.stats.resyncs)}</b></div>
          <div><span>Last integrity check</span><b>${s.lastVerified ? esc(U.fmtTime(s.lastVerified)) + (s.verified ? ' · match' : ' · differed') : 'not yet run'}</b></div>
        </div>
        <div>
          <h3 class="sec-title">Signed in now (${list.length})</h3>
          ${list.length ? `<div class="col" style="gap:6px">${list.map((p) => `
            <div class="row" style="gap:9px;align-items:center">
              <span class="pres-av${p.idle ? ' idle' : ''}">${esc(p.initials)}</span>
              <div><div class="b small">${esc(p.name)}</div>
              <div class="small subtle">${esc(p.role.replace(/_/g, ' '))} · ${esc(DB.label('plants', p.plantId))}${p.routes.length ? ' · ' + esc(p.routes.join(', ')) : ''}</div></div>
              <div class="spacer"></div>${p.idle ? H.badge('idle', 'muted') : H.badge('active', 'ok')}
            </div>`).join('')}</div>` : H.empty('Nobody else is connected')}
        </div>
        <div>
          <h3 class="sec-title">Recent changes from others</h3>
          ${feed.length ? `<div class="col" style="gap:4px">${feed.slice(0, 20).map((f) => `
            <div class="row small" style="gap:8px"><span class="subtle mono">${esc(U.fmtTime(f.at))}</span>
            <b>${esc(f.n)}</b><span class="subtle">${esc(DB.label('users', f.u))}</span></div>`).join('')}</div>`
            : H.empty('No changes from other users yet')}
        </div>
      </div>`,
      footer: `<button class="btn" data-close>Close</button><button class="btn primary" data-act="resync">Rebuild from server</button>`,
      onClick: (ev, close) => {
        if (ev.target.closest('[data-act="resync"]')) { close(); MES.net.resync('requested by the user'); }
      }
    });
  };

  /** A peer changed something — refresh the current screen, cheaply. */
  App.onRemoteChange = function () {
    if (document.querySelector('.overlay,.drawer-wrap')) {
      // Never yank a form out from under someone mid-edit.
      App.pendingRemote = true;
      App.refreshNetChrome();
      return;
    }
    App.refresh();
  };

  /* ------------------------------------------------------------- theme --- */
  App.setTheme = function (mode) {
    document.documentElement.setAttribute('data-theme', mode);
    E.setPref('theme', mode);
    const btn = document.querySelector('[data-action="theme"]');
    if (btn) btn.innerHTML = H.icon(mode === 'dark' ? 'moon' : 'sun', 17);
  };

  /* ------------------------------------------------------------- events -- */
  App.bind = function () {
    document.addEventListener('click', (e) => {
      if (MES.grid.handle(e)) return;
      const nav = e.target.closest('[data-nav]');
      if (nav) { global.location.hash = nav.getAttribute('data-nav'); return; }
      const act = e.target.closest('[data-action]');
      if (!act) return;
      const a = act.getAttribute('data-action');
      if (a === 'toggle-nav') {
        const root = document.getElementById('app');
        const cls = global.innerWidth < 860 ? 'nav-open' : 'nav-collapsed';
        root.classList.toggle(cls);
        const open = cls === 'nav-open' ? root.classList.contains('nav-open') : !root.classList.contains('nav-collapsed');
        act.setAttribute('aria-expanded', String(open));
      }
      else if (a === 'palette') App.openPalette();
      else if (a === 'notifications') App.openNotifications();
      else if (a === 'user') App.openUserMenu();
      else if (a === 'theme') App.setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
      else if (a === 'refresh') App.refresh();
      else if (a === 'net') App.openConnection();
      else if (a === 'a11y') MES.a11y.open();
      else if (a === 'shortcuts') MES.a11y.showShortcuts();
      else if (a === 'install') MES.a11y.install();
      else if (MES.actions && MES.actions[a]) MES.actions[a](act, e);
    });
    document.addEventListener('change', (e) => {
      if (MES.grid.handleInput(e)) return;
      const act = e.target.closest('[data-action]');
      if (!act) return;
      const a = act.getAttribute('data-action');
      if (a === 'plant') {
        RBAC.setPlant(act.value); E.setPref('plantId', act.value);
        if (MES.net && MES.net.enabled) MES.net.setPlant(act.value);
        App.refresh();
      }
      else if (MES.actions && MES.actions[a]) MES.actions[a](act, e);
    });
    document.addEventListener('input', (e) => {
      if (MES.grid.handleInput(e)) return;
      const act = e.target.closest('[data-action]');
      if (act && MES.actions && MES.actions[act.getAttribute('data-action') + ':input']) {
        MES.actions[act.getAttribute('data-action') + ':input'](act, e);
      }
    });
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); App.openPalette(); }
      if (e.key === 'Escape') { const ov = document.querySelectorAll('.overlay,.drawer-wrap'); if (ov.length) ov[ov.length - 1].remove(); }
    });
    global.addEventListener('hashchange', () => App.render());
    E.subscribe(() => { /* command executed — views refresh explicitly */ });
  };

  /* -------------------------------------------------------------- boot --- */
  App.boot = function (rerender) {
    const root = document.getElementById('app');
    root.innerHTML = App.renderShell();
    if (!rerender) App.bind();
    const theme = E.prefs().theme;
    if (theme) App.setTheme(theme);
    else {
      const btn = document.querySelector('[data-action="theme"]');
      if (btn) btn.innerHTML = H.icon(document.documentElement.getAttribute('data-theme') === 'dark' ? 'moon' : 'sun', 17);
    }
    App.render();
  };
})(typeof window !== 'undefined' ? window : globalThis);

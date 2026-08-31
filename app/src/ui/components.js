/* ==========================================================================
 * Nxtcell MES — ui/components.js
 * String-returning view helpers, an inline icon set, and the imperative
 * overlays (modal, drawer, toast, confirm, signature prompt).
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util, DB = MES.db;
  const H = (MES.ui = MES.ui || {});
  const esc = U.esc;

  /* -------------------------------------------------------------- icons -- */
  const ICONS = {
    dashboard: 'M3 3h7v8H3zM14 3h7v5h-7zM14 11h7v10h-7zM3 14h7v7H3z',
    calendar: 'M3 5h18v16H3zM3 9h18M8 3v4M16 3v4',
    clipboard: 'M9 3h6v3H9zM7 5H5v16h14V5h-2M9 11h6M9 15h4',
    factory: 'M3 21h18M4 21V9l6 4V9l6 4V4h4v17M8 17h1M13 17h1M18 17h1',
    monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
    barcode: 'M3 5v14M6 5v14M9 5v10M12 5v14M15 5v10M18 5v14M21 5v14',
    box: 'M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8',
    beaker: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M7 15h10',
    wrench: 'M14.5 5.5a4 4 0 105 5L18 12l-6 6-3 3-3-3 3-3 6-6 1.5-3.5z',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    shield: 'M12 2l8 4v6c0 5-3.4 9.2-8 10-4.6-.8-8-5-8-10V6l8-4zM9 12l2 2 4-4',
    keyboard: 'M2 6h20v12H2zM6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h12',
    server: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01M11 7h6M11 17h6',
    contrast: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 2v20a10 10 0 000-20z',
    accessibility: 'M12 6a2 2 0 100-4 2 2 0 000 4zM4 9h16M9 22l3-8 3 8M12 14V9',
    settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 11-4 0v-.1A1.6 1.6 0 007 19.4l-.1.1a2 2 0 11-2.8-2.8l.1-.1A1.6 1.6 0 003 14H3a2 2 0 110-4h.1A1.6 1.6 0 004.6 7l-.1-.1a2 2 0 112.8-2.8l.1.1A1.6 1.6 0 0010 3.6V3a2 2 0 114 0v.1A1.6 1.6 0 0017 4.6l.1-.1a2 2 0 112.8 2.8l-.1.1A1.6 1.6 0 0021 10h.1a2 2 0 110 4H21a1.6 1.6 0 00-1.6 1z',
    users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
    bell: 'M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0',
    search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3',
    plus: 'M12 5v14M5 12h14',
    check: 'M20 6L9 17l-5-5',
    x: 'M18 6L6 18M6 6l12 12',
    chevronR: 'M9 18l6-6-6-6',
    chevronD: 'M6 9l6 6 6-6',
    chevronL: 'M15 18l-6-6 6-6',
    arrowUp: 'M12 19V5M5 12l7-7 7 7',
    arrowDown: 'M12 5v14M19 12l-7 7-7-7',
    download: 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
    upload: 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12',
    filter: 'M22 3H2l8 9.5V19l4 2v-8.5L22 3z',
    refresh: 'M23 4v6h-6M1 20v-6h6M3.5 9a9 9 0 0114.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0020.5 15',
    play: 'M5 3l14 9-14 9V3z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    stop: 'M5 5h14v14H5z',
    alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
    info: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 16v-4M12 8h.01',
    lock: 'M5 11h14v10H5zM8 11V7a4 4 0 118 0v4',
    signature: 'M3 17c3 0 3-8 6-8s3 8 6 8 3-4 6-4M3 21h18',
    link: 'M10 13a5 5 0 007.5.5l3-3a5 5 0 00-7-7l-1.7 1.7M14 11a5 5 0 00-7.5-.5l-3 3a5 5 0 007 7l1.7-1.7',
    logout: 'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
    sun: 'M12 17a5 5 0 100-10 5 5 0 000 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4',
    moon: 'M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z',
    menu: 'M3 12h18M3 6h18M3 18h18',
    truck: 'M1 3h15v13H1zM16 8h4l3 3v5h-7V8zM5.5 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18.5 21a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
    layers: 'M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5',
    activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
    clock: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
    file: 'M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8zM14 2v6h6M9 13h6M9 17h6',
    trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
    edit: 'M11 4H4v16h16v-7M18.5 2.5a2.1 2.1 0 013 3L12 15l-4 1 1-4 9.5-9.5z',
    eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 100-6 3 3 0 000 6z',
    gauge2: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 12l4-4',
    grid: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z',
    target: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 18a6 6 0 100-12 6 6 0 000 12zM12 14a2 2 0 100-4 2 2 0 000 4z',
    scan: 'M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2M3 12h18',
    tool: 'M14.7 6.3a4 4 0 105.4 5.4l-8 8a2 2 0 01-3-3l8-8z',
    warehouse: 'M2 21V8l10-5 10 5v13M6 21v-8h12v8M9 21v-4h6v4'
  };

  H.icon = function (name, size, cls) {
    const d = ICONS[name] || ICONS.info;
    const s = size || 16;
    return `<svg class="ic ${cls || ''}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.split('M').filter(Boolean).map((p) => `<path d="M${p}"/>`).join('')}</svg>`;
  };

  /* ------------------------------------------------------------ badges --- */
  const STATUS_MAP = {
    PLANNED: 'plain', FIRM_PLANNED: 'info', RELEASED: 'accent', IN_PROGRESS: 'ok',
    COMPLETED: 'ok', CLOSED: 'plain', ON_HOLD: 'warn', CANCELLED: 'danger',
    RUNNING: 'ok', IDLE: 'plain', DOWN: 'danger', CHANGEOVER: 'warn', BLOCKED: 'warn',
    OPEN: 'warn', INVESTIGATION: 'info', DISPOSITION: 'violet', ANALYSIS: 'info',
    IMPLEMENTATION: 'accent', VERIFICATION: 'violet',
    ACCEPT: 'ok', REJECT: 'danger', ACCEPT_WITH_DEVIATION: 'warn',
    PASS: 'ok', FAIL: 'danger', WIP: 'info', REWORK: 'warn', SCRAP: 'danger',
    PACKED: 'ok', COMPLETE: 'ok', AVAILABLE: 'ok', HOLD: 'warn', ALLOCATED: 'info',
    ACTIVE: 'ok', RELEASED_HOLD: 'plain', OVERDUE: 'danger', DUE_SOON: 'warn', SCHEDULED: 'plain',
    ASSIGNED: 'info', POSTED: 'ok', PICKED: 'ok', PARTIAL: 'warn',
    CRITICAL: 'danger', MAJOR: 'warn', MINOR: 'plain', URGENT: 'danger', HIGH: 'warn',
    NORMAL: 'plain', LOW: 'plain', MEDIUM: 'info',
    OK: 'ok', WATCH: 'warn', COVERED_BY_PO: 'info', REPLENISH: 'warn', BUILD_REQUIRED: 'violet',
    CAPABLE: 'ok', MARGINAL: 'warn', NOT_CAPABLE: 'danger',
    PROCESSED: 'ok', FAILED: 'danger', RETRY: 'warn', VALID: 'ok',
    DISPATCHED: 'ok', RAISED: 'danger', ACKNOWLEDGED: 'warn', RESOLVED: 'ok',
    APPROVED: 'ok', PENDING: 'warn', CONFIRMED: 'ok', SHIPPED: 'ok',
    DUE_REPLACEMENT: 'warn', ROTATING: 'warn', SHORT_OVERRIDE: 'warn', UNCHECKED: 'plain'
  };
  H.statusVariant = (s) => STATUS_MAP[s] || 'plain';
  H.status = function (s, extraCls) {
    if (s == null) return '<span class="badge plain">—</span>';
    return `<span class="badge ${H.statusVariant(s)} ${extraCls || ''}">${esc(U.titleCase(String(s).toLowerCase()))}</span>`;
  };
  H.badge = (text, variant) => `<span class="badge ${variant || 'plain'}">${esc(text)}</span>`;
  H.led = (state) => `<span class="dot-led ${state}"></span>`;

  H.avatar = function (user, size) {
    if (!user) return '';
    const s = size || 26;
    const hue = user.avatarHue != null ? user.avatarHue : U.hashStr(user.name || '') % 360;
    return `<span class="avatar" style="width:${s}px;height:${s}px;font-size:${Math.round(s * 0.4)}px;background:hsl(${hue} 52% 42%)" title="${esc(user.name)}">${esc(U.initials(user.name))}</span>`;
  };
  H.userChip = function (userId) {
    const u = DB.get('users', userId);
    if (!u) return '<span class="subtle">—</span>';
    return `<span class="row" style="gap:6px">${H.avatar(u, 20)}<span>${esc(u.name)}</span></span>`;
  };

  /* -------------------------------------------------------------- cards -- */
  H.card = function (o) {
    const head = (o.title || o.actions) ? `<div class="card-head">
      <div><h2 class="card-title">${esc(o.title || '')}</h2>${o.subtitle ? `<div class="sub">${esc(o.subtitle)}</div>` : ''}</div>
      ${o.actions ? `<div class="actions">${o.actions}</div>` : ''}</div>` : '';
    return `<section class="card ${o.cls || ''}"${o.id ? ` id="${o.id}"` : ''}>${head}
      <div class="card-body ${o.tight ? 'tight' : ''}"${o.bodyStyle ? ` style="${o.bodyStyle}"` : ''}>${o.body || ''}</div>
      ${o.foot ? `<div class="card-foot">${o.foot}</div>` : ''}</section>`;
  };

  H.kpi = function (o) {
    const dv = o.delta;
    const dcls = dv == null ? '' : dv > 0.05 ? 'up' : dv < -0.05 ? 'down' : 'flat';
    const dinv = o.lowerIsBetter ? { up: 'down', down: 'up', flat: 'flat' }[dcls] : dcls;
    let foot = '';
    if (o.target != null) {
      const good = o.lowerIsBetter ? o.rawValue <= o.target : o.rawValue >= o.target;
      const pct = o.lowerIsBetter
        ? U.clamp(o.target / Math.max(o.rawValue, 0.0001), 0, 1)
        : U.clamp(o.rawValue / (o.target || 1), 0, 1);
      foot = `<div class="meter" style="margin-top:6px"><i style="width:${(pct * 100).toFixed(1)}%;background:${good ? 'var(--ok)' : pct > 0.9 ? 'var(--warn)' : 'var(--danger)'}"></i></div>
        <div class="foot"><span>Target ${esc(o.targetDisplay || o.target + (o.unit || ''))}</span>
        ${dv != null ? `<span class="delta ${dinv}">${dv > 0 ? '▲' : dv < 0 ? '▼' : '■'} ${U.fmtNum(Math.abs(dv), 1)}</span>` : ''}</div>`;
    } else if (o.foot) {
      foot = `<div class="foot">${o.foot}</div>`;
    }
    return `<div class="card kpi ${o.cls || ''}"${o.href ? ` data-nav="${esc(o.href)}" style="cursor:pointer"` : ''}>
      <div class="label">${o.icon ? H.icon(o.icon, 13) : ''}${esc(o.label)}</div>
      <div class="value">${esc(o.value)}${o.unit ? `<small>${esc(o.unit)}</small>` : ''}</div>
      ${o.spark ? `<div class="spark">${o.spark}</div>` : ''}
      ${foot}</div>`;
  };

  H.kv = function (pairs) {
    return '<dl class="kv">' + pairs.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v == null ? '<span class="subtle">—</span>' : v}</dd>`).join('') + '</dl>';
  };

  H.empty = (text, icon) => `<div class="empty"><div class="big">${H.icon(icon || 'info', 26)}</div>${esc(text)}</div>`;

  H.progress = (pct, color) => `<div class="progress-bar"><i style="width:${U.clamp(pct * 100, 0, 100).toFixed(1)}%${color ? ';background:' + color : ''}"></i></div>`;

  H.tabs = function (tabs, active, action) {
    return '<div class="tabs">' + tabs.map((t) =>
      `<div class="tab ${t.key === active ? 'active' : ''}" data-action="${action || 'tab'}" data-tab="${esc(t.key)}">${esc(t.label)}${t.count != null ? ` <span class="subtle">${U.fmtInt(t.count)}</span>` : ''}</div>`).join('') + '</div>';
  };

  H.pills = function (opts, active, action) {
    return '<div class="pills">' + opts.map((o) =>
      `<div class="pill ${o.key === active ? 'active' : ''}" data-action="${action}" data-val="${esc(o.key)}">${esc(o.label)}</div>`).join('') + '</div>';
  };

  H.chartCard = function (o) {
    return H.card({
      title: o.title, subtitle: o.subtitle, actions: o.actions, cls: o.cls,
      body: `<div class="chart-holder" style="height:${o.height || 260}px">${o.chart}</div>${o.legend ? `<div class="mt8">${o.legend}</div>` : ''}${o.note ? `<div class="small subtle mt8">${o.note}</div>` : ''}`
    });
  };

  /* ------------------------------------------------------------ overlay -- */
  let modalStack = [];
  /* --------------------------------------------------------- overlays --- */
  // Modal and drawer share one accessible shell: a labelled dialog, a focus
  // trap while open, Escape to dismiss, and focus returned to whatever opened
  // it. `onOk` may be async — the confirm button shows a busy state and the
  // dialog stays open if the handler returns false or throws.
  let dialogSeq = 0;

  function trapFocus(el) {
    const SELECTOR = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    return function (e) {
      if (e.key !== 'Tab') return;
      const items = Array.from(el.querySelectorAll(SELECTOR)).filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
  }

  function collect(el) {
    const data = {};
    el.querySelectorAll('[name]').forEach((f) => {
      if (f.type === 'checkbox') data[f.name] = f.checked;
      else if (f.type === 'radio') { if (f.checked) data[f.name] = f.value; }
      else data[f.name] = f.value;
    });
    return data;
  }

  function overlay(kind, o) {
    const id = 'dlg' + (++dialogSeq);
    const opener = document.activeElement;
    const el = document.createElement('div');
    el.className = kind === 'drawer' ? 'drawer-wrap' : 'overlay';
    const dismissable = o.dismissable !== false;
    const inner = kind === 'drawer' ? 'drawer' : 'modal';
    el.innerHTML = `<div class="${inner} ${o.size || ''}" role="dialog" aria-modal="true" aria-labelledby="${id}-t"${o.subtitle ? ` aria-describedby="${id}-s"` : ''}>
      <div class="modal-head">
        <div><h3 id="${id}-t">${esc(o.title)}</h3>${o.subtitle ? `<div class="sub" id="${id}-s">${kind === 'drawer' ? o.subtitle : esc(o.subtitle)}</div>` : ''}</div>
        <div class="spacer"></div>
        ${dismissable ? `<button class="icon-btn" data-close aria-label="Close dialog">${H.icon('x', 16)}</button>` : ''}
      </div>
      <div class="modal-body"${kind === 'drawer' ? ' style="flex:1 1 auto"' : ''}>${o.body}</div>
      ${footerFor(kind, o, dismissable)}
    </div>`;
    document.body.appendChild(el);
    modalStack.push(el);
    document.body.classList.add('has-overlay');

    const onKey = trapFocus(el);
    const onEsc = (e) => {
      if (e.key === 'Escape' && dismissable) { e.stopPropagation(); close(); }
      else onKey(e);
    };
    el.addEventListener('keydown', onEsc);

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      el.remove();
      modalStack = modalStack.filter((x) => x !== el);
      if (!modalStack.length) document.body.classList.remove('has-overlay');
      if (opener && opener.focus && document.contains(opener)) { try { opener.focus(); } catch (e) { /* noop */ } }
      if (o.onClose) o.onClose();
    }

    el.addEventListener('click', (e) => {
      if ((e.target === el && dismissable) || e.target.closest('[data-close]')) { close(); return; }
      const ok = e.target.closest('[data-ok]');
      if (!ok || ok.disabled) { if (o.onClick) o.onClick(e, close); return; }
      const data = collect(el);
      if (!o.onOk) { close(); return; }
      let out;
      try { out = o.onOk(data, el, close); }
      catch (err) { H.err('Could not complete', err.message); return; }
      if (out && typeof out.then === 'function') {
        const label = ok.textContent;
        ok.disabled = true; ok.setAttribute('aria-busy', 'true'); ok.textContent = 'Working…';
        out.then((v) => { if (v !== false) close(); }, (err) => H.err('Could not complete', err && err.message))
          .then(() => { if (!closed) { ok.disabled = false; ok.removeAttribute('aria-busy'); ok.textContent = label; } });
        return;
      }
      if (out !== false) close();
    });

    const first = el.querySelector('input:not([type=hidden]),select,textarea,[data-autofocus]') || el.querySelector('[data-ok]');
    if (first) setTimeout(() => { try { first.focus(); } catch (e) { /* noop */ } }, 30);
    if (o.onMount) o.onMount(el, close);
    return { el, close };
  }

  function footerFor(kind, o, dismissable) {
    if (o.footer === null) return '';
    if (o.footer) return `<div class="modal-foot">${o.footer}</div>`;
    if (kind === 'drawer') return '';
    return `<div class="modal-foot">${dismissable ? '<button class="btn" data-close>Cancel</button>' : ''}<button class="btn primary" data-ok>${esc(o.okText || 'Confirm')}</button></div>`;
  }

  H.modal = (o) => overlay('modal', o);
  H.drawer = (o) => overlay('drawer', o);

  H.toast = function (o) {
    let host = document.getElementById('toasts');
    if (!host) {
      host = document.createElement('div'); host.id = 'toasts';
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      host.setAttribute('aria-relevant', 'additions text');
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toast ' + (o.kind || '');
    if (o.kind === 'err') { el.setAttribute('role', 'alert'); }
    el.innerHTML = `<b>${esc(o.title)}</b>${o.msg ? `<span>${esc(o.msg)}</span>` : ''}`;
    host.appendChild(el);
    if (!o.sticky) setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 320); }, o.ms || 3800);
    else { el.classList.add('sticky'); el.addEventListener('click', () => el.remove()); }
  };
  H.ok = (title, msg) => H.toast({ kind: 'ok', title, msg });
  H.err = (title, msg) => H.toast({ kind: 'error', title, msg, ms: 6000 });
  H.warn = (title, msg) => H.toast({ kind: 'warn', title, msg, ms: 5000 });

  H.confirm = function (o) {
    return H.modal({
      title: o.title, subtitle: o.subtitle, size: 'narrow',
      body: `<p>${esc(o.message)}</p>${o.detail || ''}`,
      okText: o.okText || 'Confirm',
      onOk: (data, el, close) => { o.onOk(data); }
    });
  };

  /* --------------------------------------------- electronic signature ---- */
  H.signature = function (o) {
    const u = MES.rbac.user();
    return H.modal({
      title: o.title || 'Electronic signature required',
      subtitle: o.meaning,
      size: 'narrow',
      body: `<div class="col" style="gap:12px">
        <div class="card" style="box-shadow:none;background:var(--bg-sunken)">
          <div class="card-body" style="padding:11px">
            <div class="row" style="gap:9px">${H.avatar(u, 30)}<div>
              <div class="b">${esc(u.name)}</div>
              <div class="small subtle">${esc(u.title)} · ${esc((u.roles || [])[0] || '')}</div>
            </div></div>
          </div>
        </div>
        ${o.body || ''}
        <div class="field"><label>Meaning of signature</label>
          <div class="small">${esc(o.meaning || '')}</div></div>
        <div class="field"><label for="sig-password">Password</label>
          <input class="input" id="sig-password" type="password" name="password" autocomplete="current-password"
                 placeholder="Re-enter your password to sign" aria-describedby="sig-note"></div>
        <div class="field"><label>Comment (optional)</label>
          <textarea class="input" name="comment" rows="2" placeholder="Reason, reference, further detail"></textarea></div>
        <div class="small subtle row" id="sig-note" style="gap:6px">${H.icon('lock', 13)} Signature is bound to this record and written to the audit trail (21 CFR Part 11 §11.50).</div>
      </div>`,
      okText: 'Sign and apply',
      onOk: (data, el, close) => {
        // The server re-verifies the signer's credentials before it will apply
        // a signed command; core/net.js picks the password up from here so the
        // ~40 command call sites need no change.
        if (MES.net && MES.net.enabled) {
          const policy = (MES.net.config && MES.net.config.policy) || {};
          if (policy.signatureRequiresPassword && !data.password) {
            H.err('Password required', 'Re-enter your password to sign this record.');
            return false;
          }
          MES.net.pendingSignature = data.password || null;
        }
        return o.onSign(data);
      }
    });
  };

  /* --------------------------------------------------------- form field -- */
  H.field = function (o) {
    let control;
    if (o.type === 'select') {
      control = `<select class="input" name="${esc(o.name)}"${o.disabled ? ' disabled' : ''}>${
        (o.options || []).map((op) => `<option value="${esc(op.value)}"${op.value === o.value ? ' selected' : ''}>${esc(op.label)}</option>`).join('')}</select>`;
    } else if (o.type === 'textarea') {
      control = `<textarea class="input" name="${esc(o.name)}" rows="${o.rows || 3}" placeholder="${esc(o.placeholder || '')}">${esc(o.value || '')}</textarea>`;
    } else if (o.type === 'checkbox') {
      control = `<label class="switch"><input type="checkbox" name="${esc(o.name)}"${o.value ? ' checked' : ''}><span class="track"></span><span>${esc(o.checkboxLabel || '')}</span></label>`;
    } else {
      control = `<input class="input" type="${o.type || 'text'}" name="${esc(o.name)}" value="${esc(o.value == null ? '' : o.value)}" placeholder="${esc(o.placeholder || '')}"${o.min != null ? ` min="${o.min}"` : ''}${o.step ? ` step="${o.step}"` : ''}${o.disabled ? ' disabled' : ''}>`;
    }
    return `<div class="field" ${o.style ? `style="${o.style}"` : ''}><label>${esc(o.label)}</label>${control}${o.hint ? `<div class="hint">${esc(o.hint)}</div>` : ''}</div>`;
  };

  H.formGrid = (fields, cols) => `<div class="grid g${cols || 2}" style="gap:12px">${fields.join('')}</div>`;

  /* --------------------------------------------------------------- page -- */
  H.page = function (o) {
    return `<div class="page">
      <div class="page-head">
        <div><h1>${esc(o.title)}</h1>${o.subtitle ? `<div class="sub">${o.subtitle}</div>` : ''}</div>
        ${o.actions ? `<div class="actions">${o.actions}</div>` : ''}
      </div>
      ${o.tabs || ''}
      ${o.body}
    </div>`;
  };

  /* ------------------------------------------------------------ helpers -- */
  H.link = (label, href) => `<a href="${esc(href)}">${esc(label)}</a>`;
  H.navLink = (label, href, cls) => `<span class="linkish ${cls || ''}" data-nav="${esc(href)}">${esc(label)}</span>`;
  H.mono = (v) => `<span class="mono">${esc(v)}</span>`;
  H.tag = (v) => `<span class="tag">${esc(v)}</span>`;
  H.trendArrow = function (curr, prev, lowerIsBetter) {
    if (prev == null || curr == null) return '';
    const d = curr - prev;
    const good = lowerIsBetter ? d < 0 : d > 0;
    if (Math.abs(d) < 0.05) return '<span class="delta flat">■ flat</span>';
    return `<span class="delta ${good ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${U.fmtNum(Math.abs(d), 1)}</span>`;
  };
})(typeof window !== 'undefined' ? window : globalThis);

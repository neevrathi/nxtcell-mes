/* ==========================================================================
 * Nxtcell MES — ui/a11y.js
 * Accessibility and device-fit layer:
 *   • display preferences  — theme, high contrast, larger text, reduced
 *     motion, comfortable/compact density, shop-floor (kiosk) scale
 *   • keyboard             — global shortcuts, roving focus, a shortcut sheet
 *   • installable app      — service worker + install prompt (PWA)
 * Preferences persist per browser and are applied before the first paint of
 * the shell, so nothing flashes.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const E = MES.engine, H = MES.ui, U = MES.util;
  const A = (MES.a11y = {});

  const DEFAULTS = {
    theme: 'dark',
    contrast: 'normal',      // normal | high
    textScale: 100,          // 90 – 150
    motion: 'auto',          // auto | reduced
    density: 'comfortable',  // comfortable | compact
    scale: 'desktop',        // desktop | tablet | kiosk
    underlineLinks: false,
    focusRing: 'auto'        // auto | always
  };

  A.prefs = function () {
    const p = E.prefs();
    const out = Object.assign({}, DEFAULTS);
    for (const k of Object.keys(DEFAULTS)) if (p['a11y.' + k] !== undefined) out[k] = p['a11y.' + k];
    if (p.theme) out.theme = p.theme;
    return out;
  };

  A.set = function (key, value) {
    E.setPref('a11y.' + key, value);
    if (key === 'theme') E.setPref('theme', value);
    A.apply();
    A.announce(LABELS[key] ? LABELS[key] + ' set to ' + describe(key, value) : 'Display preference updated');
  };

  const LABELS = {
    theme: 'Theme', contrast: 'Contrast', textScale: 'Text size', motion: 'Motion',
    density: 'Density', scale: 'Display scale', underlineLinks: 'Link underlines', focusRing: 'Focus outline'
  };
  function describe(k, v) {
    if (k === 'textScale') return v + '%';
    if (typeof v === 'boolean') return v ? 'on' : 'off';
    return String(v);
  }

  A.apply = function () {
    const p = A.prefs();
    const root = document.documentElement;
    root.setAttribute('data-theme', p.theme);
    root.setAttribute('data-contrast', p.contrast);
    root.setAttribute('data-density', p.density);
    root.setAttribute('data-scale', p.scale);
    root.setAttribute('data-focus', p.focusRing);
    root.classList.toggle('underline-links', !!p.underlineLinks);
    const prefersReduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.setAttribute('data-motion', p.motion === 'reduced' || (p.motion === 'auto' && prefersReduced) ? 'reduced' : 'full');
    root.style.setProperty('--text-scale', (Number(p.textScale) || 100) / 100);
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', p.theme === 'light' ? 'light' : 'dark');
  };

  A.announce = function (msg) { if (MES.app && MES.app.announce) MES.app.announce(msg); };

  /* ------------------------------------------------------ preferences UI -- */
  A.open = function () {
    const p = A.prefs();
    const row = (label, name, options, value, hint) => `
      <div class="field">
        <label for="a11y-${name}">${U.esc(label)}</label>
        <select class="input" id="a11y-${name}" data-a11y="${name}">
          ${options.map((o) => `<option value="${U.esc(String(o.v))}"${String(o.v) === String(value) ? ' selected' : ''}>${U.esc(o.l)}</option>`).join('')}
        </select>
        ${hint ? `<div class="hint">${U.esc(hint)}</div>` : ''}
      </div>`;

    H.modal({
      title: 'Display & accessibility',
      subtitle: 'Applies to this browser only, and takes effect immediately',
      size: 'wide',
      body: `<div class="grid g2" style="gap:14px">
        ${row('Theme', 'theme', [{ v: 'dark', l: 'Dark' }, { v: 'light', l: 'Light' }], p.theme)}
        ${row('Contrast', 'contrast', [{ v: 'normal', l: 'Standard' }, { v: 'high', l: 'High contrast' }], p.contrast, 'High contrast raises every foreground/background pair past WCAG AA.')}
        ${row('Text size', 'textScale', [90, 100, 110, 125, 140, 150].map((v) => ({ v, l: v + '%' })), p.textScale)}
        ${row('Density', 'density', [{ v: 'comfortable', l: 'Comfortable' }, { v: 'compact', l: 'Compact' }], p.density, 'Compact fits more rows per screen on a large monitor.')}
        ${row('Display scale', 'scale', [{ v: 'desktop', l: 'Desktop' }, { v: 'tablet', l: 'Tablet' }, { v: 'kiosk', l: 'Shop floor (large touch targets)' }], p.scale, 'Shop floor mode enlarges every control to at least 48 px for gloved hands.')}
        ${row('Motion', 'motion', [{ v: 'auto', l: 'Follow system setting' }, { v: 'reduced', l: 'Reduce motion' }], p.motion)}
        ${row('Focus outline', 'focusRing', [{ v: 'auto', l: 'When navigating by keyboard' }, { v: 'always', l: 'Always visible' }], p.focusRing)}
        ${row('Link underlines', 'underlineLinks', [{ v: 'false', l: 'Off' }, { v: 'true', l: 'On' }], String(p.underlineLinks))}
      </div>
      <div class="hr"></div>
      <div class="small subtle">Nxtcell MES targets WCAG 2.1 AA: every control is reachable and operable by keyboard, every icon-only button carries a label, live regions announce changes made by other users, and no information is conveyed by colour alone.</div>`,
      footer: `<button class="btn" data-act="reset">Reset to defaults</button><div class="spacer"></div><button class="btn primary" data-close>Done</button>`,
      onMount: (el, close) => {
        el.addEventListener('change', (ev) => {
          const sel = ev.target.closest('[data-a11y]');
          if (!sel) return;
          const key = sel.getAttribute('data-a11y');
          let v = sel.value;
          if (v === 'true') v = true; else if (v === 'false') v = false;
          else if (key === 'textScale') v = Number(v);
          A.set(key, v);
        });
        el.addEventListener('click', (ev) => {
          if (!ev.target.closest('[data-act="reset"]')) return;
          for (const k of Object.keys(DEFAULTS)) E.setPref('a11y.' + k, DEFAULTS[k]);
          E.setPref('theme', DEFAULTS.theme);
          A.apply(); close(); A.open();
        });
      }
    });
  };

  /* ---------------------------------------------------------- shortcuts -- */
  const SHORTCUTS = [
    ['⌘K / Ctrl K', 'Open the command palette'],
    ['g then d', 'Go to the command centre'],
    ['g then w', 'Go to work orders'],
    ['g then f', 'Go to the live shop floor'],
    ['g then q', 'Go to non-conformance'],
    ['g then a', 'Go to analytics'],
    ['g then s', 'Go to system & data'],
    ['/', 'Focus the search box on the current screen'],
    ['r', 'Refresh the current screen'],
    ['?', 'Show this list'],
    ['Escape', 'Close the top-most dialog'],
    ['Tab / Shift Tab', 'Move between controls — focus stays inside an open dialog']
  ];
  const GOTO = { d: '/', w: '/workorders', f: '/shopfloor', q: '/quality/ncr', a: '/analytics/production', s: '/admin/system', t: '/terminal', i: '/materials/stock' };

  A.showShortcuts = function () {
    H.modal({
      title: 'Keyboard shortcuts',
      size: 'narrow',
      body: `<table class="kbd-table"><tbody>${SHORTCUTS.map(([k, d]) =>
        `<tr><th scope="row"><kbd>${U.esc(k)}</kbd></th><td>${U.esc(d)}</td></tr>`).join('')}</tbody></table>`,
      footer: '<button class="btn primary" data-close>Close</button>'
    });
  };

  let awaitingGo = false, goTimer = null;
  function typingInField(t) {
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  }

  A.bind = function () {
    document.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (typingInField(e.target)) return;
      const k = e.key;
      if (awaitingGo) {
        awaitingGo = false; clearTimeout(goTimer);
        const dest = GOTO[k.toLowerCase()];
        if (dest) { e.preventDefault(); MES.app.navigate(dest); }
        return;
      }
      if (k === 'g') { awaitingGo = true; goTimer = setTimeout(() => { awaitingGo = false; }, 1200); return; }
      if (k === '?') { e.preventDefault(); A.showShortcuts(); return; }
      if (k === '/') {
        const box = document.querySelector('.grid-search input, input[type="search"]');
        if (box) { e.preventDefault(); box.focus(); box.select(); }
        return;
      }
      if (k === 'r' && !document.querySelector('.overlay,.drawer-wrap')) { e.preventDefault(); MES.app.refresh(); }
    });

    // Show focus outlines only once the keyboard is actually in use.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') document.documentElement.classList.add('kb-nav');
    });
    document.addEventListener('mousedown', () => document.documentElement.classList.remove('kb-nav'));
  };

  /* --------------------------------------------------------------- PWA --- */
  A.installPrompt = null;
  A.initPWA = function () {
    if (!('serviceWorker' in navigator)) return;
    if (!global.location || !/^https?:$/.test(global.location.protocol)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => { /* offline shell unavailable */ });
    global.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      A.installPrompt = e;
      if (MES.app && MES.app.refreshNetChrome) MES.app.refreshNetChrome();
    });
  };
  A.install = async function () {
    if (!A.installPrompt) { H.err('Not available', 'Your browser has not offered an install prompt for this site.'); return; }
    A.installPrompt.prompt();
    try { await A.installPrompt.userChoice; } catch (e) { /* noop */ }
    A.installPrompt = null;
  };

  A.apply();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { A.bind(); A.initPWA(); });
  else { A.bind(); A.initPWA(); }
})(typeof window !== 'undefined' ? window : globalThis);

/* ==========================================================================
 * Nxtcell MES — core/util.js
 * Deterministic RNG, date/number formatting, statistics, collection helpers.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = (MES.util = {});

  /* ---------------------------------------------------------------- RNG -- */
  // mulberry32 — small, fast, deterministic 32-bit PRNG.
  U.rng = function rng(seed) {
    let a = seed >>> 0;
    const f = function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.int = (lo, hi) => lo + Math.floor(f() * (hi - lo + 1));
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    f.pickw = (pairs) => { // [[value, weight], ...]
      if (!pairs || !pairs.length) return undefined;
      let tot = 0; for (const p of pairs) tot += p[1];
      let r = f() * tot;
      for (const p of pairs) { r -= p[1]; if (r <= 0) return p[0]; }
      return pairs[pairs.length - 1][0];
    };
    f.bool = (p) => f() < (p == null ? 0.5 : p);
    f.norm = (mu, sd) => { // Box–Muller
      let u = 0, v = 0;
      while (u === 0) u = f();
      while (v === 0) v = f();
      return mu + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
    f.shuffle = (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) {
        const j = Math.floor(f() * (i + 1));
        [a2[i], a2[j]] = [a2[j], a2[i]];
      }
      return a2;
    };
    return f;
  };

  U.hashStr = function (s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };

  /* -------------------------------------------------------------- dates -- */
  const MS = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
  U.MS = MS;
  U.iso = (d) => new Date(d).toISOString();
  U.now = () => Date.now();

  U.parse = (v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v));

  const P2 = (n) => String(n).padStart(2, '0');
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  U.MONTHS = MONTHS;

  U.fmtDate = function (v) {
    if (v == null) return '—';
    const d = new Date(U.parse(v));
    return `${P2(d.getDate())} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  };
  U.fmtDateShort = function (v) {
    if (v == null) return '—';
    const d = new Date(U.parse(v));
    return `${P2(d.getDate())} ${MONTHS[d.getMonth()]}`;
  };
  U.fmtTime = function (v) {
    if (v == null) return '—';
    const d = new Date(U.parse(v));
    return `${P2(d.getHours())}:${P2(d.getMinutes())}`;
  };
  U.fmtDateTime = function (v) {
    if (v == null) return '—';
    return `${U.fmtDate(v)} ${U.fmtTime(v)}`;
  };
  U.fmtStamp = function (v) {
    if (v == null) return '—';
    const d = new Date(U.parse(v));
    return `${d.getFullYear()}-${P2(d.getMonth() + 1)}-${P2(d.getDate())} ${P2(d.getHours())}:${P2(d.getMinutes())}:${P2(d.getSeconds())}`;
  };
  U.dayKey = function (v) {
    const d = new Date(U.parse(v));
    return `${d.getFullYear()}-${P2(d.getMonth() + 1)}-${P2(d.getDate())}`;
  };
  U.startOfDay = function (v) {
    const d = new Date(U.parse(v)); d.setHours(0, 0, 0, 0); return d.getTime();
  };
  U.addDays = (v, n) => U.parse(v) + n * MS.d;
  U.addHours = (v, n) => U.parse(v) + n * MS.h;
  U.addMinutes = (v, n) => U.parse(v) + n * MS.m;
  U.diffDays = (a, b) => Math.round((U.parse(a) - U.parse(b)) / MS.d);

  U.fmtDuration = function (ms) {
    if (ms == null || isNaN(ms)) return '—';
    const neg = ms < 0; ms = Math.abs(ms);
    const d = Math.floor(ms / MS.d), h = Math.floor((ms % MS.d) / MS.h),
      m = Math.floor((ms % MS.h) / MS.m), s = Math.floor((ms % MS.m) / MS.s);
    let out;
    if (d > 0) out = `${d}d ${h}h`;
    else if (h > 0) out = `${h}h ${P2(m)}m`;
    else if (m > 0) out = `${m}m ${P2(s)}s`;
    else out = `${s}s`;
    return (neg ? '-' : '') + out;
  };
  U.fmtAgo = function (v) {
    const diff = Date.now() - U.parse(v);
    if (diff < 0) return 'in ' + U.fmtDuration(-diff);
    if (diff < 45000) return 'just now';
    return U.fmtDuration(diff) + ' ago';
  };
  // ISO week number
  U.isoWeek = function (v) {
    const d = new Date(U.parse(v));
    const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    const dayNum = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return { year: t.getUTCFullYear(), week: Math.ceil((((t - yearStart) / 86400000) + 1) / 7) };
  };
  U.weekKey = function (v) { const w = U.isoWeek(v); return `${w.year}-W${P2(w.week)}`; };
  U.monthKey = function (v) { const d = new Date(U.parse(v)); return `${d.getFullYear()}-${P2(d.getMonth() + 1)}`; };

  /* ------------------------------------------------------------ numbers -- */
  U.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  U.round = (v, dp) => { const f = Math.pow(10, dp || 0); return Math.round((v + Number.EPSILON) * f) / f; };

  U.fmtInt = function (v) {
    if (v == null || isNaN(v)) return '—';
    return Math.round(v).toLocaleString('en-IN');
  };
  U.fmtNum = function (v, dp) {
    if (v == null || isNaN(v)) return '—';
    return Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp == null ? 2 : dp, maximumFractionDigits: dp == null ? 2 : dp });
  };
  U.fmtPct = function (v, dp) {
    if (v == null || isNaN(v)) return '—';
    return U.fmtNum(v * 100, dp == null ? 1 : dp) + '%';
  };
  U.fmtPctRaw = function (v, dp) { // value already 0-100
    if (v == null || isNaN(v)) return '—';
    return U.fmtNum(v, dp == null ? 1 : dp) + '%';
  };
  U.fmtINR = function (v, dp) {
    if (v == null || isNaN(v)) return '—';
    return '₹' + Number(v).toLocaleString('en-IN', { minimumFractionDigits: dp == null ? 0 : dp, maximumFractionDigits: dp == null ? 0 : dp });
  };
  U.fmtCr = function (v) { // rupees -> crore
    if (v == null || isNaN(v)) return '—';
    if (Math.abs(v) >= 1e7) return '₹' + U.fmtNum(v / 1e7, 2) + ' cr';
    if (Math.abs(v) >= 1e5) return '₹' + U.fmtNum(v / 1e5, 2) + ' L';
    return U.fmtINR(v);
  };
  U.fmtCompact = function (v) {
    if (v == null || isNaN(v)) return '—';
    const a = Math.abs(v);
    if (a >= 1e7) return U.fmtNum(v / 1e7, 2) + 'Cr';
    if (a >= 1e5) return U.fmtNum(v / 1e5, 2) + 'L';
    if (a >= 1000) return U.fmtNum(v / 1000, 1) + 'k';
    return U.fmtInt(v);
  };
  U.fmtDelta = function (v, dp) {
    if (v == null || isNaN(v)) return '—';
    return (v > 0 ? '+' : '') + U.fmtNum(v, dp == null ? 1 : dp);
  };

  /* ---------------------------------------------------------- statistics -- */
  const S = (U.stats = {});
  S.sum = (a) => a.reduce((x, y) => x + y, 0);
  S.mean = (a) => (a.length ? S.sum(a) / a.length : 0);
  S.median = (a) => {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  S.stdev = (a) => { // sample standard deviation
    if (a.length < 2) return 0;
    const m = S.mean(a);
    return Math.sqrt(a.reduce((acc, v) => acc + (v - m) * (v - m), 0) / (a.length - 1));
  };
  S.pstdev = (a) => {
    if (!a.length) return 0;
    const m = S.mean(a);
    return Math.sqrt(a.reduce((acc, v) => acc + (v - m) * (v - m), 0) / a.length);
  };
  S.range = (a) => (a.length ? Math.max.apply(null, a) - Math.min.apply(null, a) : 0);
  S.percentile = (a, p) => {
    if (!a.length) return 0;
    const s = a.slice().sort((x, y) => x - y);
    const idx = (s.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
  };
  // Control-chart constants (subgroup size n = 2..10)
  S.d2 = { 2: 1.128, 3: 1.693, 4: 2.059, 5: 2.326, 6: 2.534, 7: 2.704, 8: 2.847, 9: 2.970, 10: 3.078 };
  S.A2 = { 2: 1.880, 3: 1.023, 4: 0.729, 5: 0.577, 6: 0.483, 7: 0.419, 8: 0.373, 9: 0.337, 10: 0.308 };
  S.D3 = { 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0.076, 8: 0.136, 9: 0.184, 10: 0.223 };
  S.D4 = { 2: 3.267, 3: 2.574, 4: 2.282, 5: 2.114, 6: 2.004, 7: 1.924, 8: 1.864, 9: 1.816, 10: 1.777 };
  S.cp = (sd, usl, lsl) => (sd > 0 ? (usl - lsl) / (6 * sd) : null);
  S.cpk = (mean, sd, usl, lsl) => {
    if (!(sd > 0)) return null;
    const a = usl != null ? (usl - mean) / (3 * sd) : Infinity;
    const b = lsl != null ? (mean - lsl) / (3 * sd) : Infinity;
    return Math.min(a, b);
  };
  S.linreg = (pts) => { // pts: [[x,y],...]
    const n = pts.length; if (!n) return { m: 0, b: 0 };
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (const [x, y] of pts) { sx += x; sy += y; sxy += x * y; sxx += x * x; }
    const den = n * sxx - sx * sx;
    const m = den === 0 ? 0 : (n * sxy - sx * sy) / den;
    return { m, b: (sy - m * sx) / n };
  };

  /* --------------------------------------------------------- collections -- */
  U.groupBy = function (arr, keyFn) {
    const out = new Map();
    for (const it of arr) {
      const k = typeof keyFn === 'function' ? keyFn(it) : it[keyFn];
      let a = out.get(k); if (!a) { a = []; out.set(k, a); }
      a.push(it);
    }
    return out;
  };
  U.countBy = function (arr, keyFn) {
    const out = new Map();
    for (const it of arr) {
      const k = typeof keyFn === 'function' ? keyFn(it) : it[keyFn];
      out.set(k, (out.get(k) || 0) + 1);
    }
    return out;
  };
  U.sumBy = function (arr, valFn) {
    let t = 0;
    for (const it of arr) t += (typeof valFn === 'function' ? valFn(it) : it[valFn]) || 0;
    return t;
  };
  U.indexBy = function (arr, key) {
    const m = new Map();
    for (const it of arr) m.set(typeof key === 'function' ? key(it) : it[key], it);
    return m;
  };
  U.uniq = (arr) => Array.from(new Set(arr));
  U.sortBy = function (arr, fn, dir) {
    const d = dir === 'desc' ? -1 : 1;
    return arr.slice().sort((a, b) => {
      const x = typeof fn === 'function' ? fn(a) : a[fn];
      const y = typeof fn === 'function' ? fn(b) : b[fn];
      if (x == null && y == null) return 0;
      if (x == null) return 1; if (y == null) return -1;
      return x < y ? -d : x > y ? d : 0;
    });
  };
  U.top = (arr, n, fn) => U.sortBy(arr, fn, 'desc').slice(0, n);
  U.chunk = function (arr, n) {
    const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out;
  };
  U.range = (n, start) => Array.from({ length: n }, (_, i) => (start || 0) + i);
  U.clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

  /* ------------------------------------------------------------- strings -- */
  U.esc = function (s) {
    if (s == null) return '';
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  };
  U.attr = (s) => U.esc(s);
  U.pad = (v, n, c) => String(v).padStart(n, c || '0');
  U.titleCase = (s) => String(s || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  U.slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  U.initials = (s) => String(s || '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  U.truncate = (s, n) => (String(s || '').length > n ? String(s).slice(0, n - 1) + '…' : String(s || ''));

  // Luhn check digit (used for IMEI-15)
  U.luhn = function (digits) {
    let sum = 0, dbl = true;
    for (let i = digits.length - 1; i >= 0; i--) {
      let d = digits.charCodeAt(i) - 48;
      if (dbl) { d *= 2; if (d > 9) d -= 9; }
      sum += d; dbl = !dbl;
    }
    return String((10 - (sum % 10)) % 10);
  };
  U.luhnValid = function (full) {
    if (!/^\d+$/.test(full)) return false;
    return U.luhn(full.slice(0, -1)) === full.slice(-1);
  };
  // GS1 / EAN-13 check digit
  U.ean13 = function (d12) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += (d12.charCodeAt(i) - 48) * (i % 2 === 0 ? 1 : 3);
    return String((10 - (sum % 10)) % 10);
  };

  /* ------------------------------------------------------------- misc ---- */
  U.debounce = function (fn, ms) {
    let t; return function () { const a = arguments, c = this; clearTimeout(t); t = setTimeout(() => fn.apply(c, a), ms || 200); };
  };
  U.throttle = function (fn, ms) {
    let last = 0, t;
    return function () {
      const a = arguments, c = this, now = Date.now();
      if (now - last >= ms) { last = now; fn.apply(c, a); }
      else { clearTimeout(t); t = setTimeout(() => { last = Date.now(); fn.apply(c, a); }, ms - (now - last)); }
    };
  };
  U.csv = function (rows) {
    const q = (v) => {
      if (v == null) return '';
      const s = String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return rows.map((r) => r.map(q).join(',')).join('\r\n');
  };
  // File delivery. Served inside the Artifact viewer the page cannot download
  // directly, so it hands the file to the host's save surface; opened as a
  // standalone file it uses an ordinary anchor download.
  U.saver = null;
  U.hostFramed = !!(global.claude && typeof global.claude.use === 'function');
  if (U.hostFramed) {
    global.claude.use('downloads')
      .then((ns) => { U.saver = ns; })
      .catch(() => { U.saver = null; });
  }

  function toast(kind, title, msg) {
    const H = MES.ui;
    if (!H) return;
    if (kind === 'ok') H.ok(title, msg); else H.err(title, msg);
  }

  U.download = function (filename, content, mime) {
    if (U.saver) {
      U.saver.save({ filename, data: content })
        .then(() => toast('ok', 'File saved', filename))
        .catch((err) => {
          const code = err && err.code;
          if (code === 'declined') return;
          toast('err', 'Could not save the file',
            code === 'too_large' ? 'The export is larger than the 16 MB save limit — narrow the filter and try again.'
              : (err && err.message) || 'The viewer refused the download.');
        });
      return true;
    }
    if (U.hostFramed) {
      toast('err', 'Downloads are unavailable here',
        'Open this page in its own tab, or use the standalone build, to export files.');
      return false;
    }
    try {
      const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 500);
      return true;
    } catch (e) { return false; }
  };
  U.copy = function (text) {
    try {
      if (navigator.clipboard) { navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* ignore */ }
    return false;
  };
})(typeof window !== 'undefined' ? window : globalThis);

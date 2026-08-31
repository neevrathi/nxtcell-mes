/* ==========================================================================
 * Nxtcell MES — ui/charts.js
 * Dependency-free SVG chart kit. Every chart returns a string of SVG that is
 * responsive (viewBox + preserveAspectRatio) and theme-aware (currentColor and
 * CSS custom properties only — no hard-coded palette).
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util;
  const C = (MES.charts = {});

  const PAL = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)',
    'var(--chart-5)', 'var(--chart-6)', 'var(--chart-7)', 'var(--chart-8)'];
  C.palette = PAL;
  C.color = (i) => PAL[i % PAL.length];

  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);
  let uid = 0;
  const nid = () => 'c' + (++uid);
  const esc = U.esc;

  function niceTicks(min, max, count) {
    if (min === max) { min = min - 1; max = max + 1; }
    const span = max - min;
    const step0 = span / (count || 5);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const out = [];
    for (let v = lo; v <= hi + step * 1e-9; v += step) out.push(U.round(v, 8));
    return out;
  }
  C.niceTicks = niceTicks;

  function fmtTick(v, fmt) {
    if (fmt === 'pct') return U.round(v, 0) + '%';
    if (fmt === 'compact') return U.fmtCompact(v);
    if (fmt === 'inr') return U.fmtCompact(v);
    if (Math.abs(v) >= 1000) return U.fmtCompact(v);
    return U.round(v, Math.abs(v) < 10 ? 1 : 0);
  }

  function frame(w, h, cls) {
    return { w, h, open: `<svg class="chart ${cls || ''}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:100%;height:100%;display:block;overflow:visible" role="img">`, close: '</svg>' };
  }

  /* ------------------------------------------------------------- axes ---- */
  function axes(o) {
    const { x, y, w, h, ticks, fmt, xLabels, gridX } = o;
    let s = '';
    for (const t of ticks) {
      const ty = y + h - ((t - o.min) / (o.max - o.min)) * h;
      if (!isFinite(ty)) continue;
      s += `<line x1="${x}" y1="${ty.toFixed(1)}" x2="${x + w}" y2="${ty.toFixed(1)}" stroke="var(--grid-line)" stroke-width="1"/>`;
      s += `<text x="${x - 7}" y="${(ty + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--fg-subtle)">${fmtTick(t, fmt)}</text>`;
    }
    if (xLabels && xLabels.length) {
      const step = Math.max(1, Math.ceil(xLabels.length / (o.maxXLabels || 12)));
      const last = xLabels.length - 1;
      // drop the trailing label when the regular tick sequence lands too close
      const showLast = last % step === 0 || last % step > step * 0.55;
      xLabels.forEach((lab, i) => {
        if (i % step !== 0 && !(i === last && showLast)) return;
        const tx = x + (xLabels.length === 1 ? w / 2 : (i / (xLabels.length - 1)) * w);
        s += `<text x="${tx.toFixed(1)}" y="${y + h + 14}" text-anchor="middle" font-size="10" fill="var(--fg-subtle)">${esc(lab)}</text>`;
        if (gridX) s += `<line x1="${tx.toFixed(1)}" y1="${y}" x2="${tx.toFixed(1)}" y2="${y + h}" stroke="var(--grid-line)" stroke-width="1" stroke-dasharray="2 3"/>`;
      });
    }
    return s;
  }

  /* ------------------------------------------------------------- line ---- */
  /**
   * series: [{ name, values: [numbers], color?, dashed?, fill? }]
   * labels: [strings]
   */
  C.line = function (opts) {
    const w = opts.width || 860, h = opts.height || 260;
    const pad = Object.assign({ l: 46, r: 14, t: 12, b: 24 }, opts.pad);
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const series = opts.series || [];
    let all = [];
    for (const s of series) all = all.concat(s.values.filter((v) => v != null && isFinite(v)));
    if (opts.refLines) for (const r of opts.refLines) all.push(r.value);
    if (!all.length) return C.empty(w, h, opts.emptyText);
    let min = opts.min != null ? opts.min : Math.min.apply(null, all);
    let max = opts.max != null ? opts.max : Math.max.apply(null, all);
    if (opts.zero) min = Math.min(0, min);
    const ticks = niceTicks(min, max, opts.tickCount || 4);
    min = ticks[0]; max = ticks[ticks.length - 1];
    const n = (series[0] && series[0].values.length) || 0;
    const X = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const Y = (v) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;

    const f = frame(w, h, 'chart-line');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks, min, max, fmt: opts.fmt, xLabels: opts.labels, maxXLabels: opts.maxXLabels });

    for (const r of (opts.refLines || [])) {
      const ry = Y(r.value);
      s += `<line x1="${pad.l}" y1="${ry.toFixed(1)}" x2="${pad.l + iw}" y2="${ry.toFixed(1)}" stroke="${r.color || 'var(--warn)'}" stroke-width="1.2" stroke-dasharray="5 4"/>`;
      if (r.label) s += `<text x="${pad.l + iw - 3}" y="${(ry - 4).toFixed(1)}" text-anchor="end" font-size="9.5" fill="${r.color || 'var(--warn)'}">${esc(r.label)}</text>`;
    }

    series.forEach((se, si) => {
      const col = se.color || C.color(si);
      const pts = se.values.map((v, i) => (v == null || !isFinite(v)) ? null : [X(i), Y(v)]).filter(Boolean);
      if (!pts.length) return;
      const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
      if (opts.area && (se.fill === true || (si === 0 && se.fill !== false))) {
        const gid = nid();
        s += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${col}" stop-opacity="0.26"/><stop offset="100%" stop-color="${col}" stop-opacity="0.01"/></linearGradient></defs>`;
        s += `<path d="${d} L ${pts[pts.length - 1][0].toFixed(1)} ${(pad.t + ih).toFixed(1)} L ${pts[0][0].toFixed(1)} ${(pad.t + ih).toFixed(1)} Z" fill="url(#${gid})"/>`;
      }
      s += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${se.width || 1.9}" stroke-linejoin="round" stroke-linecap="round"${se.dashed ? ' stroke-dasharray="5 4"' : ''}/>`;
      if (opts.dots !== false && n <= 40) {
        pts.forEach((p) => { s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.4" fill="var(--bg-elev)" stroke="${col}" stroke-width="1.6"/>`; });
      }
      if (opts.lastLabel) {
        const last = pts[pts.length - 1];
        s += `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.4" fill="${col}"/>`;
      }
    });

    // hover targets
    if (opts.labels && opts.tooltip !== false) {
      for (let i = 0; i < n; i++) {
        const tip = opts.labels[i] + '\n' + series.map((se) => `${se.name}: ${fmtTick(se.values[i], opts.fmt)}`).join('\n');
        s += `<rect x="${(X(i) - iw / (2 * Math.max(1, n - 1))).toFixed(1)}" y="${pad.t}" width="${(iw / Math.max(1, n - 1)).toFixed(1)}" height="${ih}" fill="transparent"><title>${esc(tip)}</title></rect>`;
      }
    }
    return s + f.close;
  };

  C.area = function (opts) { return C.line(Object.assign({ area: true, zero: true }, opts)); };

  /* -------------------------------------------------------------- bars --- */
  /** series: [{name, values, color}] ; stacked or grouped */
  C.bar = function (opts) {
    const w = opts.width || 860, h = opts.height || 260;
    const pad = Object.assign({ l: 46, r: 14, t: 12, b: 26 }, opts.pad);
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const series = opts.series || [];
    const n = (series[0] && series[0].values.length) || 0;
    if (!n) return C.empty(w, h, opts.emptyText);
    const stacked = !!opts.stacked;
    let tot = [];
    for (let i = 0; i < n; i++) {
      tot.push(stacked ? U.sumBy(series, (s) => num(s.values[i])) : Math.max.apply(null, series.map((s) => num(s.values[i]))));
    }
    let max = opts.max != null ? opts.max : Math.max.apply(null, tot.concat(opts.refLines ? opts.refLines.map((r) => num(r.value)) : []).map(num));
    if (!isFinite(max) || max === 0) max = 1;
    let min = Math.min(0, Math.min.apply(null, [].concat.apply([], series.map((s) => s.values.map(num)))));
    const ticks = niceTicks(min, max, opts.tickCount || 4);
    min = ticks[0]; max = ticks[ticks.length - 1];
    const Y = (v) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
    const slot = iw / n;
    const gap = Math.min(10, slot * 0.28);
    const bw = stacked ? slot - gap : (slot - gap) / series.length;

    const f = frame(w, h, 'chart-bar');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks, min, max, fmt: opts.fmt, xLabels: opts.labels, maxXLabels: opts.maxXLabels });
    for (const r of (opts.refLines || [])) {
      const ry = Y(r.value);
      s += `<line x1="${pad.l}" y1="${ry.toFixed(1)}" x2="${pad.l + iw}" y2="${ry.toFixed(1)}" stroke="${r.color || 'var(--warn)'}" stroke-width="1.2" stroke-dasharray="5 4"/>`;
      if (r.label) s += `<text x="${pad.l + iw - 3}" y="${(ry - 4).toFixed(1)}" text-anchor="end" font-size="9.5" fill="${r.color || 'var(--warn)'}">${esc(r.label)}</text>`;
    }
    for (let i = 0; i < n; i++) {
      let acc = 0;
      series.forEach((se, si) => {
        const v = num(se.values[i]);
        const col = se.color || C.color(si);
        let x, y0, y1;
        if (stacked) { x = pad.l + i * slot + gap / 2; y0 = Y(acc); y1 = Y(acc + v); acc += v; }
        else { x = pad.l + i * slot + gap / 2 + si * bw; y0 = Y(0); y1 = Y(v); }
        const top = Math.min(y0, y1), hh = Math.max(1, Math.abs(y1 - y0));
        s += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${Math.max(1, bw - (stacked ? 0 : 1)).toFixed(1)}" height="${hh.toFixed(1)}" fill="${col}" rx="${Math.min(2.5, bw / 4).toFixed(1)}"><title>${esc((opts.labels ? opts.labels[i] + ' · ' : '') + se.name + ': ' + fmtTick(v, opts.fmt))}</title></rect>`;
      });
    }
    return s + f.close;
  };

  /* ------------------------------------------------------ horizontal bar -- */
  C.hbar = function (opts) {
    const rows = opts.rows || [];
    if (!rows.length) return C.empty(opts.width || 400, opts.height || 200, opts.emptyText);
    const w = opts.width || 480;
    const rowH = opts.rowH || 24;
    const h = rows.length * rowH + 8;
    const labelW = opts.labelW || 150;
    const valueW = opts.valueW || 62;
    const iw = w - labelW - valueW - 12;
    const max = opts.max || Math.max.apply(null, rows.map((r) => Math.abs(num(r.value)))) || 1;
    const f = frame(w, h, 'chart-hbar');
    let s = f.open;
    rows.forEach((r, i) => {
      const y = i * rowH + 4;
      const bw = Math.max(1.5, (Math.abs(num(r.value)) / max) * iw);
      const col = r.color || C.color(i);
      s += `<text x="0" y="${y + rowH / 2 + 3.5}" font-size="11" fill="var(--fg-muted)">${esc(U.truncate(r.name, opts.labelChars || 24))}</text>`;
      s += `<rect x="${labelW}" y="${y + 4}" width="${iw}" height="${rowH - 11}" fill="var(--bg-sunken)" rx="3"/>`;
      s += `<rect x="${labelW}" y="${y + 4}" width="${bw.toFixed(1)}" height="${rowH - 11}" fill="${col}" rx="3"><title>${esc(r.name + ': ' + (r.display || fmtTick(r.value, opts.fmt)))}</title></rect>`;
      s += `<text x="${w}" y="${y + rowH / 2 + 3.5}" text-anchor="end" font-size="11" font-family="var(--font-mono)" fill="var(--fg)">${esc(r.display || fmtTick(r.value, opts.fmt))}</text>`;
    });
    return s + f.close;
  };

  /* ------------------------------------------------------------- donut --- */
  C.donut = function (opts) {
    const size = opts.size || 180;
    const data = (opts.data || []).filter((d) => d.value > 0);
    const total = U.sumBy(data, 'value');
    if (!total) return C.empty(size, size, opts.emptyText);
    const r = size / 2 - 4, ir = r * (opts.thickness || 0.62);
    const cx = size / 2, cy = size / 2;
    let a0 = -Math.PI / 2;
    const f = frame(size, size, 'chart-donut');
    let s = f.open;
    data.forEach((d, i) => {
      const a1 = a0 + (d.value / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (ang, rad) => [cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad];
      const [x0, y0] = p(a0, r), [x1, y1] = p(a1, r), [x2, y2] = p(a1, ir), [x3, y3] = p(a0, ir);
      s += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} A${ir} ${ir} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z" fill="${d.color || C.color(i)}" stroke="var(--bg-elev)" stroke-width="1.5"><title>${esc(d.name + ': ' + U.fmtInt(d.value) + ' (' + U.fmtPct(d.value / total) + ')')}</title></path>`;
      a0 = a1;
    });
    if (opts.centerValue != null) {
      s += `<text x="${cx}" y="${cy - 1}" text-anchor="middle" font-size="${opts.centerSize || 19}" font-weight="600" fill="var(--fg)">${esc(opts.centerValue)}</text>`;
      if (opts.centerLabel) s += `<text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="var(--fg-muted)">${esc(opts.centerLabel)}</text>`;
    }
    return s + f.close;
  };

  /* ------------------------------------------------------------- gauge --- */
  C.gauge = function (opts) {
    const size = opts.size || 160;
    const w = size, h = size * 0.62;
    const cx = w / 2, cy = h - 6, r = w / 2 - 12;
    const v = U.clamp(opts.value == null ? 0 : opts.value, 0, opts.max || 100);
    const pct = v / (opts.max || 100);
    const a0 = Math.PI, a1 = Math.PI + Math.PI * pct;
    const p = (ang, rad) => [cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad];
    const arc = (from, to, rad, color, width) => {
      const [x0, y0] = p(from, rad), [x1, y1] = p(to, rad);
      const large = to - from > Math.PI ? 1 : 0;
      return `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)} A${rad} ${rad} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`;
    };
    const col = opts.color || (opts.target != null ? (v >= opts.target ? 'var(--ok)' : v >= opts.target * 0.92 ? 'var(--warn)' : 'var(--danger)') : 'var(--accent)');
    const f = frame(w, h + 4, 'chart-gauge');
    let s = f.open;
    s += arc(a0, Math.PI * 2, r, 'var(--bg-sunken)', 11);
    if (pct > 0.002) s += arc(a0, a1, r, col, 11);
    if (opts.target != null) {
      const ta = Math.PI + Math.PI * (opts.target / (opts.max || 100));
      const [tx0, ty0] = p(ta, r - 9), [tx1, ty1] = p(ta, r + 9);
      s += `<line x1="${tx0.toFixed(2)}" y1="${ty0.toFixed(2)}" x2="${tx1.toFixed(2)}" y2="${ty1.toFixed(2)}" stroke="var(--fg-muted)" stroke-width="1.6"/>`;
    }
    s += `<text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="22" font-weight="600" fill="var(--fg)">${esc(opts.display != null ? opts.display : U.round(v, 1) + '%')}</text>`;
    if (opts.label) s += `<text x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="10" fill="var(--fg-muted)">${esc(opts.label)}</text>`;
    return s + f.close;
  };

  /* ---------------------------------------------------------- sparkline -- */
  C.spark = function (values, opts) {
    opts = opts || {};
    const w = opts.width || 78, h = opts.height || 22;
    const vals = (values || []).filter((v) => v != null && isFinite(v));
    if (vals.length < 2) return '';
    const min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    const X = (i) => (i / (vals.length - 1)) * w;
    const Y = (v) => h - 2 - ((v - min) / (max - min || 1)) * (h - 4);
    const d = vals.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
    const col = opts.color || (vals[vals.length - 1] >= vals[0] ? 'var(--ok)' : 'var(--danger)');
    const gid = nid();
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="display:block;overflow:visible">
      <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${col}" stop-opacity=".28"/><stop offset="100%" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L ${w} ${h} L 0 ${h} Z" fill="url(#${gid})"/>
      <path d="${d}" fill="none" stroke="${col}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
  };

  /* ------------------------------------------------------------ pareto --- */
  C.pareto = function (opts) {
    const rows = (opts.rows || []).slice(0, opts.limit || 12);
    if (!rows.length) return C.empty(opts.width || 860, opts.height || 280, opts.emptyText);
    const w = opts.width || 860, h = opts.height || 280;
    const pad = { l: 46, r: 42, t: 12, b: 62 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const valOf = (r) => num(opts.valueKey ? r[opts.valueKey] : (r.count != null ? r.count : r.value != null ? r.value : r.minutes));
    const max = Math.max(1, Math.max.apply(null, rows.map(valOf)));
    const ticks = niceTicks(0, max, 4);
    const top = ticks[ticks.length - 1];
    const Y = (v) => pad.t + ih - (v / top) * ih;
    const Yc = (p) => pad.t + ih - p * ih;
    const slot = iw / rows.length, bw = Math.min(46, slot * 0.68);
    const f = frame(w, h, 'chart-pareto');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks, min: 0, max: top, fmt: opts.fmt });
    // right axis for cumulative %
    [0, 0.25, 0.5, 0.75, 1].forEach((p) => {
      s += `<text x="${pad.l + iw + 7}" y="${(Yc(p) + 3.5).toFixed(1)}" font-size="10" fill="var(--fg-subtle)">${p * 100}%</text>`;
    });
    let cumPts = [];
    rows.forEach((r, i) => {
      const v = valOf(r);
      const x = pad.l + i * slot + (slot - bw) / 2;
      const y = Y(v);
      const col = r.color || (r.severity === 'CRITICAL' ? 'var(--danger)' : r.severity === 'MAJOR' ? 'var(--chart-3)' : 'var(--chart-1)');
      s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${(pad.t + ih - y).toFixed(1)}" fill="${col}" rx="2"><title>${esc(r.name + ': ' + U.fmtInt(v) + ' (' + U.fmtPct(r.pct || 0) + ')')}</title></rect>`;
      cumPts.push([x + bw / 2, Yc(r.cumPct || 0)]);
      const lab = U.truncate(r.name, 22);
      s += `<text transform="translate(${(x + bw / 2).toFixed(1)},${pad.t + ih + 8}) rotate(35)" font-size="9.5" fill="var(--fg-subtle)">${esc(lab)}</text>`;
    });
    s += `<path d="${cumPts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--fg-muted)" stroke-width="1.6"/>`;
    cumPts.forEach((p) => { s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.6" fill="var(--bg-elev)" stroke="var(--fg-muted)" stroke-width="1.4"/>`; });
    s += `<line x1="${pad.l}" y1="${Yc(0.8).toFixed(1)}" x2="${pad.l + iw}" y2="${Yc(0.8).toFixed(1)}" stroke="var(--warn)" stroke-width="1" stroke-dasharray="4 4"/>`;
    return s + f.close;
  };

  /* ----------------------------------------------------- control chart --- */
  C.controlChart = function (cc, opts) {
    opts = opts || {};
    if (!cc || !cc.subgroups.length) return C.empty(opts.width || 860, opts.height || 240, 'No SPC data');
    const w = opts.width || 860, h = opts.height || 240;
    const pad = { l: 52, r: 52, t: 14, b: 28 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const means = cc.subgroups.map((s) => s.mean);
    let lo = Math.min(cc.lclX, Math.min.apply(null, means));
    let hi = Math.max(cc.uclX, Math.max.apply(null, means));
    if (opts.showSpec && cc.lsl != null) { lo = Math.min(lo, cc.lsl); hi = Math.max(hi, cc.usl); }
    const padv = (hi - lo) * 0.12 || 1;
    lo -= padv; hi += padv;
    const ticks = niceTicks(lo, hi, 4);
    const min = ticks[0], max = ticks[ticks.length - 1];
    const n = means.length;
    const X = (i) => pad.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const Y = (v) => pad.t + ih - ((v - min) / (max - min || 1)) * ih;
    const f = frame(w, h, 'chart-spc');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks, min, max });
    const band = (v, color, label, dash) => {
      const y = Y(v);
      if (!isFinite(y)) return '';
      return `<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${pad.l + iw}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="1.1"${dash ? ` stroke-dasharray="${dash}"` : ''}/>
        <text x="${pad.l + iw + 5}" y="${(y + 3.5).toFixed(1)}" font-size="9.5" fill="${color}">${esc(label)}</text>`;
    };
    if (opts.showSpec && cc.usl != null) s += band(cc.usl, 'var(--danger)', 'USL', '2 3');
    if (opts.showSpec && cc.lsl != null) s += band(cc.lsl, 'var(--danger)', 'LSL', '2 3');
    s += band(cc.uclX, 'var(--warn)', 'UCL', '5 4');
    s += band(cc.lclX, 'var(--warn)', 'LCL', '5 4');
    s += band(cc.xbar, 'var(--accent)', 'x̄', '');
    const step = Math.max(1, Math.ceil(n / 10));
    for (let i = 0; i < n; i += step) {
      s += `<text x="${X(i).toFixed(1)}" y="${pad.t + ih + 14}" text-anchor="middle" font-size="9.5" fill="var(--fg-subtle)">${esc(U.fmtDateShort(cc.subgroups[i].at))}</text>`;
    }
    const pts = means.map((v, i) => [X(i), Y(v)]);
    s += `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="var(--fg-muted)" stroke-width="1.4"/>`;
    const viol = new Set((cc.violations || []).map((v) => v.i));
    pts.forEach((p, i) => {
      const out = means[i] > cc.uclX || means[i] < cc.lclX || viol.has(i);
      s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${out ? 4 : 2.6}" fill="${out ? 'var(--danger)' : 'var(--bg-elev)'}" stroke="${out ? 'var(--danger)' : 'var(--accent)'}" stroke-width="1.5"><title>${esc(U.fmtStamp(cc.subgroups[i].at) + '\nMean ' + U.round(means[i], 3) + ' ' + (cc.uom || '') + '\nRange ' + U.round(cc.subgroups[i].range, 3))}</title></circle>`;
    });
    return s + f.close;
  };

  /* --------------------------------------------------------- histogram --- */
  C.histogram = function (opts) {
    const values = (opts.values || []).filter((v) => isFinite(v));
    if (values.length < 3) return C.empty(opts.width || 420, opts.height || 200, 'Not enough data');
    const w = opts.width || 420, h = opts.height || 200;
    const pad = { l: 36, r: 12, t: 10, b: 24 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    let lo = Math.min.apply(null, values), hi = Math.max.apply(null, values);
    if (opts.lsl != null) lo = Math.min(lo, opts.lsl);
    if (opts.usl != null) hi = Math.max(hi, opts.usl);
    const bins = opts.bins || Math.min(18, Math.max(6, Math.round(Math.sqrt(values.length))));
    const bw = (hi - lo) / bins || 1;
    const counts = new Array(bins).fill(0);
    for (const v of values) counts[U.clamp(Math.floor((v - lo) / bw), 0, bins - 1)]++;
    const maxC = Math.max.apply(null, counts);
    const X = (v) => pad.l + ((v - lo) / (hi - lo || 1)) * iw;
    const f = frame(w, h, 'chart-hist');
    let s = f.open;
    counts.forEach((c, i) => {
      const x = pad.l + (i / bins) * iw, bwPx = iw / bins;
      const bh = (c / maxC) * ih;
      const centre = lo + (i + 0.5) * bw;
      const oos = (opts.lsl != null && centre < opts.lsl) || (opts.usl != null && centre > opts.usl);
      s += `<rect x="${(x + 0.6).toFixed(1)}" y="${(pad.t + ih - bh).toFixed(1)}" width="${(bwPx - 1.2).toFixed(1)}" height="${bh.toFixed(1)}" fill="${oos ? 'var(--danger)' : 'var(--chart-1)'}" rx="1.5"><title>${esc(U.round(lo + i * bw, 3) + '–' + U.round(lo + (i + 1) * bw, 3) + ': ' + c)}</title></rect>`;
    });
    s += `<line x1="${pad.l}" y1="${pad.t + ih}" x2="${pad.l + iw}" y2="${pad.t + ih}" stroke="var(--border-strong)"/>`;
    for (const [v, col, lab] of [[opts.lsl, 'var(--danger)', 'LSL'], [opts.usl, 'var(--danger)', 'USL'], [opts.target, 'var(--ok)', 'T']]) {
      if (v == null) continue;
      s += `<line x1="${X(v).toFixed(1)}" y1="${pad.t}" x2="${X(v).toFixed(1)}" y2="${pad.t + ih}" stroke="${col}" stroke-width="1.3" stroke-dasharray="4 3"/>
        <text x="${X(v).toFixed(1)}" y="${pad.t - 1}" text-anchor="middle" font-size="9" fill="${col}">${lab}</text>`;
    }
    [lo, (lo + hi) / 2, hi].forEach((v) => {
      s += `<text x="${X(v).toFixed(1)}" y="${pad.t + ih + 14}" text-anchor="middle" font-size="9.5" fill="var(--fg-subtle)">${U.round(v, 2)}</text>`;
    });
    return s + f.close;
  };

  /* -------------------------------------------------------- waterfall ---- */
  C.waterfall = function (opts) {
    const steps = opts.steps || [];
    if (!steps.length) return C.empty(opts.width || 800, opts.height || 260);
    const w = opts.width || 800, h = opts.height || 260;
    const pad = { l: 52, r: 12, t: 12, b: 54 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    let acc = 0; const bars = [];
    for (const st of steps) {
      const v = num(st.value);
      if (st.type === 'total') { bars.push({ name: st.name, from: 0, to: v, total: true, value: v }); acc = v; }
      else { bars.push({ name: st.name, from: acc, to: acc + v, total: false, value: v }); acc += v; }
    }
    const max = Math.max(1, Math.max.apply(null, bars.map((b) => Math.max(b.from, b.to))));
    const ticks = niceTicks(0, max, 4);
    const top = ticks[ticks.length - 1];
    const Y = (v) => pad.t + ih - (v / top) * ih;
    const slot = iw / bars.length, bw = Math.min(64, slot * 0.62);
    const f = frame(w, h, 'chart-waterfall');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks, min: 0, max: top, fmt: opts.fmt || 'compact' });
    bars.forEach((b, i) => {
      const x = pad.l + i * slot + (slot - bw) / 2;
      const y0 = Y(Math.max(b.from, b.to)), y1 = Y(Math.min(b.from, b.to));
      const col = b.total ? 'var(--chart-1)' : 'var(--danger)';
      s += `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1.5, y1 - y0).toFixed(1)}" fill="${col}" fill-opacity="${b.total ? 1 : 0.82}" rx="2"><title>${esc(b.name + ': ' + U.fmtInt(b.value))}</title></rect>`;
      if (i < bars.length - 1) s += `<line x1="${(x + bw).toFixed(1)}" y1="${Y(b.to).toFixed(1)}" x2="${(x + slot).toFixed(1)}" y2="${Y(b.to).toFixed(1)}" stroke="var(--border-strong)" stroke-dasharray="2 2"/>`;
      s += `<text transform="translate(${(x + bw / 2).toFixed(1)},${pad.t + ih + 10}) rotate(22)" font-size="9.5" fill="var(--fg-subtle)">${esc(U.truncate(b.name, 20))}</text>`;
      s += `<text x="${(x + bw / 2).toFixed(1)}" y="${(y0 - 4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--fg)">${esc(U.fmtCompact(Math.abs(b.value)))}</text>`;
    });
    return s + f.close;
  };

  /* ------------------------------------------------------------- gantt --- */
  /** tasks: [{ label, rows:[{start,end,color,title,text}] }] */
  C.gantt = function (opts) {
    const rows = opts.rows || [];
    if (!rows.length) return C.empty(opts.width || 900, 160, 'Nothing scheduled');
    const w = opts.width || 900;
    const rowH = opts.rowH || 30, labelW = opts.labelW || 128, headH = 24;
    const h = rows.length * rowH + headH + 8;
    const iw = w - labelW - 8;
    const t0 = opts.from, t1 = opts.to;
    const X = (t) => labelW + ((t - t0) / (t1 - t0 || 1)) * iw;
    const f = frame(w, h, 'chart-gantt');
    let s = f.open;
    // day/hour gridlines
    const spanH = (t1 - t0) / 3600000;
    const stepH = spanH > 168 ? 24 : spanH > 48 ? 12 : spanH > 18 ? 4 : 2;
    for (let t = Math.ceil(t0 / (stepH * 3600000)) * stepH * 3600000; t <= t1; t += stepH * 3600000) {
      const x = X(t);
      const d = new Date(t);
      const isDay = d.getHours() === 0;
      s += `<line x1="${x.toFixed(1)}" y1="${headH}" x2="${x.toFixed(1)}" y2="${h}" stroke="var(--grid-line)" stroke-width="${isDay ? 1.4 : 1}"/>`;
      s += `<text x="${x.toFixed(1)}" y="${headH - 8}" text-anchor="middle" font-size="9.5" fill="var(--fg-subtle)">${isDay || stepH >= 24 ? U.fmtDateShort(t) : U.pad(d.getHours(), 2) + ':00'}</text>`;
    }
    const now = Date.now();
    if (now >= t0 && now <= t1) {
      s += `<line x1="${X(now).toFixed(1)}" y1="${headH}" x2="${X(now).toFixed(1)}" y2="${h}" stroke="var(--danger)" stroke-width="1.4"/>`;
      s += `<circle cx="${X(now).toFixed(1)}" cy="${headH}" r="3" fill="var(--danger)"/>`;
    }
    rows.forEach((r, i) => {
      const y = headH + i * rowH;
      s += `<text x="0" y="${(y + rowH / 2 + 3.5).toFixed(1)}" font-size="11" font-weight="500" fill="var(--fg-muted)">${esc(U.truncate(r.label, 18))}</text>`;
      s += `<rect x="${labelW}" y="${(y + 3).toFixed(1)}" width="${iw}" height="${rowH - 6}" fill="var(--bg-sunken)" rx="3"/>`;
      for (const b of (r.bars || [])) {
        const x0 = Math.max(labelW, X(b.start)), x1 = Math.min(labelW + iw, X(b.end));
        if (x1 <= x0) continue;
        s += `<g class="gantt-bar" ${b.id ? `data-gantt="${esc(b.id)}"` : ''} style="cursor:pointer">
          <rect x="${x0.toFixed(1)}" y="${(y + 5).toFixed(1)}" width="${Math.max(2, x1 - x0).toFixed(1)}" height="${rowH - 10}" fill="${b.color || 'var(--chart-1)'}" rx="3" stroke="${b.stroke || 'transparent'}" stroke-width="1.2"><title>${esc(b.title || '')}</title></rect>`;
        if (x1 - x0 > 52 && b.text) s += `<text x="${(x0 + 5).toFixed(1)}" y="${(y + rowH / 2 + 3.5).toFixed(1)}" font-size="9.5" fill="#fff" font-weight="600">${esc(U.truncate(b.text, Math.floor((x1 - x0) / 6)))}</text>`;
        s += '</g>';
      }
    });
    return s + f.close;
  };

  /* ----------------------------------------------------------- heatmap --- */
  /** cells: [{x, y, value}] with xLabels/yLabels */
  C.heatmap = function (opts) {
    const xl = opts.xLabels || [], yl = opts.yLabels || [];
    if (!xl.length || !yl.length) return C.empty(opts.width || 700, 200);
    const cell = opts.cell || 22, labelW = opts.labelW || 74, headH = 18;
    const w = labelW + xl.length * cell + 6, h = headH + yl.length * cell + 6;
    const max = opts.max || Math.max.apply(null, opts.cells.map((c) => c.value)) || 1;
    const min = opts.min != null ? opts.min : 0;
    const f = frame(w, h, 'chart-heat');
    let s = f.open;
    xl.forEach((l, i) => {
      if (xl.length > 20 && i % 2) return;
      s += `<text x="${(labelW + i * cell + cell / 2).toFixed(1)}" y="${headH - 6}" text-anchor="middle" font-size="9" fill="var(--fg-subtle)">${esc(l)}</text>`;
    });
    yl.forEach((l, j) => {
      s += `<text x="${labelW - 6}" y="${(headH + j * cell + cell / 2 + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--fg-muted)">${esc(U.truncate(l, 13))}</text>`;
    });
    for (const c of opts.cells) {
      const t = U.clamp((c.value - min) / (max - min || 1), 0, 1);
      const col = opts.invert
        ? `color-mix(in srgb, var(--danger) ${Math.round(t * 92)}%, var(--bg-sunken))`
        : `color-mix(in srgb, var(--accent) ${Math.round(t * 92)}%, var(--bg-sunken))`;
      s += `<rect x="${(labelW + c.x * cell + 1).toFixed(1)}" y="${(headH + c.y * cell + 1).toFixed(1)}" width="${cell - 2}" height="${cell - 2}" fill="${col}" rx="2.5"><title>${esc((c.title || '') + ' ' + U.round(c.value, 2))}</title></rect>`;
    }
    return s + f.close;
  };

  /* ---------------------------------------------------------- scatter ---- */
  C.scatter = function (opts) {
    const pts = opts.points || [];
    const w = opts.width || 520, h = opts.height || 300;
    if (!pts.length) return C.empty(w, h);
    const pad = { l: 48, r: 14, t: 12, b: 32 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
    const xt = niceTicks(Math.min.apply(null, xs), Math.max.apply(null, xs), 4);
    const yt = niceTicks(Math.min.apply(null, ys), Math.max.apply(null, ys), 4);
    const X = (v) => pad.l + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * iw;
    const Y = (v) => pad.t + ih - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * ih;
    const f = frame(w, h, 'chart-scatter');
    let s = f.open;
    s += axes({ x: pad.l, y: pad.t, w: iw, h: ih, ticks: yt, min: yt[0], max: yt[yt.length - 1], fmt: opts.yFmt });
    xt.forEach((t) => { s += `<text x="${X(t).toFixed(1)}" y="${pad.t + ih + 14}" text-anchor="middle" font-size="9.5" fill="var(--fg-subtle)">${fmtTick(t, opts.xFmt)}</text>`; });
    for (const p of pts) {
      s += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="${p.r || 4}" fill="${p.color || 'var(--chart-1)'}" fill-opacity=".78" stroke="var(--bg-elev)" stroke-width="1"><title>${esc(p.label || '')}</title></circle>`;
    }
    if (opts.trend) {
      const lr = U.stats.linreg(pts.map((p) => [p.x, p.y]));
      const x0 = xt[0], x1 = xt[xt.length - 1];
      s += `<line x1="${X(x0).toFixed(1)}" y1="${Y(lr.m * x0 + lr.b).toFixed(1)}" x2="${X(x1).toFixed(1)}" y2="${Y(lr.m * x1 + lr.b).toFixed(1)}" stroke="var(--fg-muted)" stroke-dasharray="5 4" stroke-width="1.3"/>`;
    }
    return s + f.close;
  };

  /* ------------------------------------------------------------- misc ---- */
  C.empty = function (w, h, text) {
    return `<svg viewBox="0 0 ${w || 400} ${h || 200}" preserveAspectRatio="none" style="width:100%;height:100%;display:block">
      <text x="${(w || 400) / 2}" y="${(h || 200) / 2}" text-anchor="middle" font-size="12" fill="var(--fg-subtle)">${esc(text || 'No data for this period')}</text></svg>`;
  };

  C.legend = function (items) {
    return '<div class="row wrap" style="gap:12px;font-size:11.5px;color:var(--fg-muted)">' +
      items.map((it, i) => `<span class="row" style="gap:5px"><i style="width:9px;height:9px;border-radius:2px;background:${it.color || C.color(i)};display:inline-block"></i>${esc(it.name)}${it.value != null ? ' <b style="color:var(--fg)">' + esc(it.value) + '</b>' : ''}</span>`).join('') +
      '</div>';
  };
})(typeof window !== 'undefined' ? window : globalThis);

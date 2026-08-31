/* ==========================================================================
 * Nxtcell MES — domain/analytics.js
 * KPI roll-ups, time series and the loss models behind the dashboards.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const A = (MES.analytics = {});

  A.target = function (code) {
    const t = DB.get('kpiTargets', 'KPI-' + code);
    return t ? t.target : null;
  };

  /* ------------------------------------------------------------ OEE ------- */
  A.oeeRange = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 30 * 86400000;
    const to = opts.to || Date.now();
    let hrs = DB.all('oeeHours').filter((h) => h.at >= from && h.at <= to);
    if (opts.lineId) hrs = hrs.filter((h) => h.lineId === opts.lineId);
    if (opts.plantId) hrs = hrs.filter((h) => h.plantId === opts.plantId);
    if (opts.shift) hrs = hrs.filter((h) => h.shift === opts.shift);
    if (!hrs.length) return { oee: 0, availability: 0, performance: 0, quality: 0, hours: 0, produced: 0, good: 0, scrap: 0, downMin: 0, runMin: 0, plannedMin: 0 };
    const plannedMin = U.sumBy(hrs, 'plannedMin');
    const runMin = U.sumBy(hrs, 'runMin');
    const produced = U.sumBy(hrs, 'producedQty');
    const good = U.sumBy(hrs, 'goodQty');
    const idealUnits = U.sumBy(hrs, (h) => (h.idealCph * h.runMin) / 60) || 1;
    const availability = plannedMin ? runMin / plannedMin : 0;
    const performance = U.clamp(produced / idealUnits, 0, 1.2);
    const quality = produced ? good / produced : 0;
    return {
      hours: hrs.length, plannedMin, runMin, downMin: plannedMin - runMin,
      produced, good, scrap: produced - good,
      availability: U.round(availability * 100, 1),
      performance: U.round(performance * 100, 1),
      quality: U.round(quality * 100, 1),
      oee: U.round(availability * performance * quality * 100, 1)
    };
  };

  A.oeeByDay = function (days, opts) {
    opts = opts || {};
    const out = [];
    for (let d = (days || 30) - 1; d >= 0; d--) {
      const start = U.startOfDay(Date.now() - d * 86400000);
      const r = A.oeeRange(Object.assign({ from: start, to: start + 86400000 }, opts));
      if (!r.hours) { r.oee = null; r.availability = null; r.performance = null; r.quality = null; }
      out.push(Object.assign({ date: start, label: U.fmtDateShort(start) }, r));
    }
    return out;
  };

  A.oeeByLine = function (days, plantId) {
    const from = Date.now() - (days || 7) * 86400000;
    return DB.all('lines').filter((l) => !plantId || l.plantId === plantId).map((l) => {
      const r = A.oeeRange({ from, lineId: l.id });
      return Object.assign({ lineId: l.id, name: l.name, code: l.code, status: l.status }, r);
    }).filter((r) => r.hours > 0);
  };

  A.oeeByShift = function (days, plantId) {
    const from = Date.now() - (days || 7) * 86400000;
    return ['A', 'B', 'C'].map((s) => Object.assign({ shift: s }, A.oeeRange({ from, shift: s, plantId })));
  };

  // Six-big-losses waterfall from planned time down to fully productive time.
  A.lossWaterfall = function (days, plantId) {
    const from = Date.now() - (days || 7) * 86400000;
    let hrs = DB.all('oeeHours').filter((h) => h.at >= from);
    if (plantId) hrs = hrs.filter((h) => h.plantId === plantId);
    const planned = U.sumBy(hrs, 'plannedMin');
    const dt = DB.all('downtimeEvents').filter((d) => d.startAt >= from && (!plantId || d.plantId === plantId));
    const breakdown = U.sumBy(dt.filter((d) => d.category === 'BREAKDOWN'), 'minutes');
    const changeover = U.sumBy(dt.filter((d) => d.category === 'CHANGEOVER'), 'minutes');
    const otherDown = U.sumBy(hrs, 'downMin') - breakdown - changeover;
    const runMin = U.sumBy(hrs, 'runMin');
    const produced = U.sumBy(hrs, 'producedQty');
    const good = U.sumBy(hrs, 'goodQty');
    const idealUnits = U.sumBy(hrs, (h) => (h.idealCph * h.runMin) / 60) || 1;
    const speedLossMin = U.round(runMin * (1 - U.clamp(produced / idealUnits, 0, 1)), 0) || 0;
    const qualityLossMin = U.round(runMin * (produced ? (produced - good) / produced : 0), 0) || 0;
    return [
      { name: 'Planned production time', value: planned, type: 'total' },
      { name: 'Breakdown loss', value: -breakdown, type: 'loss' },
      { name: 'Changeover loss', value: -changeover, type: 'loss' },
      { name: 'Other stoppages', value: -Math.max(0, otherDown), type: 'loss' },
      { name: 'Speed loss', value: -speedLossMin, type: 'loss' },
      { name: 'Quality loss', value: -qualityLossMin, type: 'loss' },
      { name: 'Fully productive time', value: Math.max(0, planned - breakdown - changeover - Math.max(0, otherDown) - speedLossMin - qualityLossMin), type: 'total' }
    ];
  };

  /* -------------------------------------------------------- production --- */
  A.productionByDay = function (days, plantId) {
    const out = [];
    for (let d = (days || 30) - 1; d >= 0; d--) {
      const start = U.startOfDay(Date.now() - d * 86400000);
      const hrs = DB.all('oeeHours').filter((h) => h.at >= start && h.at < start + 86400000 && (!plantId || h.plantId === plantId));
      out.push({
        date: start, label: U.fmtDateShort(start),
        produced: U.sumBy(hrs, 'producedQty'),
        good: U.sumBy(hrs, 'goodQty'),
        scrap: U.sumBy(hrs, 'scrapQty')
      });
    }
    return out;
  };

  A.productionByModel = function (days) {
    const from = Date.now() - (days || 30) * 86400000;
    const wos = DB.all('workOrders').filter((w) => w.actualStart && w.actualStart >= from && w.type !== 'SMT');
    const g = U.groupBy(wos, 'model');
    const rows = [];
    for (const [model, list] of g) {
      const item = DB.all('items').find((i) => i.model === model && i.type === 'FG');
      rows.push({
        model, name: item ? item.name : model, brand: list[0].brand,
        orders: list.length,
        planned: U.sumBy(list, 'qty'),
        good: U.sumBy(list, 'goodQty'),
        scrap: U.sumBy(list, 'scrapQty'),
        rework: U.sumBy(list, 'reworkQty'),
        value: U.sumBy(list, (w) => w.goodQty * (item ? item.mrp || 0 : 0)),
        yieldPct: U.sumBy(list, (w) => w.goodQty + w.scrapQty) > 0
          ? U.round((U.sumBy(list, 'goodQty') / U.sumBy(list, (w) => w.goodQty + w.scrapQty)) * 100, 2) : 100
      });
    }
    return U.sortBy(rows, 'good', 'desc');
  };

  A.brandSplit = function (days) {
    const rows = A.productionByModel(days);
    const g = U.groupBy(rows, 'brand');
    const out = [];
    for (const [brand, list] of g) out.push({ name: brand, value: U.sumBy(list, 'good') });
    return U.sortBy(out, 'value', 'desc');
  };

  /* -------------------------------------------------------- KPI snapshot -- */
  A.snapshot = function (plantId) {
    const d30 = A.oeeRange({ from: Date.now() - 30 * 86400000, plantId });
    const d7 = A.oeeRange({ from: Date.now() - 7 * 86400000, plantId });
    const prev7 = A.oeeRange({ from: Date.now() - 14 * 86400000, to: Date.now() - 7 * 86400000, plantId });
    const fpy = MES.quality.fpy({ from: Date.now() - 30 * 86400000 });
    const dpmo = MES.quality.dpmo({ from: Date.now() - 30 * 86400000 });
    const otd = MES.planning.otd(30);
    const sa = MES.planning.scheduleAdherence(plantId, 30);
    const rel = MES.maintenance.plantReliability(90);
    const copq = MES.quality.copq(30);
    return {
      oee: { value: d7.oee, prev: prev7.oee, target: A.target('OEE'), unit: '%' },
      availability: { value: d7.availability, prev: prev7.availability, target: A.target('AVAIL'), unit: '%' },
      performance: { value: d7.performance, prev: prev7.performance, target: A.target('PERF'), unit: '%' },
      quality: { value: d7.quality, prev: prev7.quality, target: A.target('QUAL'), unit: '%' },
      fpy: { value: fpy.fpy, target: A.target('FPY'), unit: '%' },
      scrap: { value: fpy.scrapPct, target: A.target('SCRAP'), unit: '%', lowerIsBetter: true },
      dpmo: { value: dpmo.dpmo, target: A.target('DPMO'), unit: 'ppm', lowerIsBetter: true },
      otd: { value: otd.pct, target: A.target('OTD'), unit: '%' },
      scheduleAdherence: { value: sa.pct, target: A.target('SCHADH'), unit: '%' },
      mtbf: { value: rel.mtbfHours, target: A.target('MTBF'), unit: 'h' },
      mttr: { value: rel.mttrMin, target: A.target('MTTR'), unit: 'min', lowerIsBetter: true },
      inventoryAccuracy: { value: MES.inventory.accuracy(), target: A.target('INVACC'), unit: '%' },
      copq: { value: copq.pctOfRevenue, target: A.target('COPQ'), unit: '% rev', lowerIsBetter: true },
      labourEfficiency: { value: MES.execution.labourEfficiency({ from: Date.now() - 7 * 86400000 }).efficiencyPct, target: A.target('LABEFF'), unit: '%' },
      output30d: d30.good, output7d: d7.good,
      inventoryValue: MES.inventory.totalValue(plantId)
    };
  };

  /* ------------------------------------------------------------ trends --- */
  A.trend = function (metric, days, plantId) {
    const out = [];
    for (let d = (days || 30) - 1; d >= 0; d--) {
      const start = U.startOfDay(Date.now() - d * 86400000);
      const end = start + 86400000;
      let v = 0;
      if (metric === 'oee' || metric === 'availability' || metric === 'performance' || metric === 'quality') {
        v = A.oeeRange({ from: start, to: end, plantId })[metric];
      } else if (metric === 'fpy') {
        v = MES.quality.fpy({ from: start }).fpy;
      } else if (metric === 'output') {
        v = A.oeeRange({ from: start, to: end, plantId }).good;
      } else if (metric === 'defects') {
        v = DB.all('unitDefects').filter((x) => x.at >= start && x.at < end).length;
      } else if (metric === 'downtime') {
        v = U.sumBy(DB.all('downtimeEvents').filter((x) => x.startAt >= start && x.startAt < end), 'minutes');
      }
      out.push({ date: start, label: U.fmtDateShort(start), value: v });
    }
    return out;
  };

  /* ------------------------------------------------------ exec narrative -- */
  A.headlines = function (plantId) {
    const s = A.snapshot(plantId);
    const out = [];
    const cmp = (k, label) => {
      const m = s[k];
      if (!m || m.target == null) return;
      const good = m.lowerIsBetter ? m.value <= m.target : m.value >= m.target;
      out.push({
        key: k, label, value: m.value, target: m.target, unit: m.unit, ok: good,
        gap: U.round(m.lowerIsBetter ? m.target - m.value : m.value - m.target, 2)
      });
    };
    ['oee', 'fpy', 'scrap', 'otd', 'scheduleAdherence', 'dpmo', 'copq', 'inventoryAccuracy'].forEach((k) =>
      cmp(k, DB.get('kpiTargets', 'KPI-' + ({ oee: 'OEE', fpy: 'FPY', scrap: 'SCRAP', otd: 'OTD', scheduleAdherence: 'SCHADH', dpmo: 'DPMO', copq: 'COPQ', inventoryAccuracy: 'INVACC' }[k])) || { name: k }).name);
    return out;
  };
})(typeof window !== 'undefined' ? window : globalThis);

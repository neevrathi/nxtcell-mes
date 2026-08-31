/* ==========================================================================
 * Nxtcell MES — domain/quality.js
 * Yield mathematics (FPY/RTY/DPMO), SPC control limits and capability,
 * AQL sampling, defect Pareto and cost of poor quality.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util, S = U.stats;
  const Q = (MES.quality = {});

  /* ------------------------------------------------------------- yields --- */
  // First-pass yield is measured per unit at the order level: units that came
  // through every operation without rework or scrap, over units started.
  Q.fpy = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 30 * 86400000;
    let wos = DB.all('workOrders').filter((w) => (w.actualStart || 0) >= from && w.goodQty > 0);
    if (opts.lineId) wos = wos.filter((w) => w.lineId === opts.lineId);
    if (opts.woId) wos = wos.filter((w) => w.id === opts.woId);
    const good = U.sumBy(wos, 'goodQty');
    const rework = U.sumBy(wos, 'reworkQty');
    const scrap = U.sumBy(wos, 'scrapQty');
    const total = good + scrap;
    return {
      good, rework, scrap, total,
      fpy: total > 0 ? U.round(((total - rework - scrap) / total) * 100, 2) : 100,
      orders: wos.length,
      scrapPct: total > 0 ? U.round((scrap / total) * 100, 3) : 0,
      reworkPct: total > 0 ? U.round((rework / total) * 100, 3) : 0
    };
  };

  // Rolled throughput yield: the product of every operation's first-pass yield.
  Q.rty = function (woId) {
    const ops = U.sortBy(DB.by('workOrderOps', 'woId', woId), 'seq');
    let rty = 1;
    const steps = ops.map((o) => {
      const t = o.goodQty + o.scrapQty + o.reworkQty;
      const y = t > 0 ? (o.goodQty) / t : 1;
      rty *= y;
      return { seq: o.seq, opCode: o.opCode, name: o.name, yieldPct: U.round(y * 100, 2), qty: t };
    });
    return { rty: U.round(rty * 100, 2), steps };
  };

  // DPMO across the defect opportunities defined by the routing.
  Q.dpmo = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 30 * 86400000;
    let defects = DB.all('unitDefects').filter((d) => d.at >= from);
    if (opts.lineId) defects = defects.filter((d) => d.lineId === opts.lineId);
    let wos = DB.all('workOrders').filter((w) => (w.actualStart || 0) >= from && w.goodQty > 0);
    if (opts.lineId) wos = wos.filter((w) => w.lineId === opts.lineId);
    const produced = U.sumBy(wos, (w) => w.goodQty + w.scrapQty) || 1;
    const defectCount = U.sumBy(defects, (d) => d.qty || 1);
    const opportunities = Math.max(1, produced * 12);
    return {
      defects: defectCount, units: produced, opportunities,
      dpmo: Math.round((defectCount / opportunities) * 1e6),
      dpu: U.round(defectCount / produced, 5),
      sigma: Q.sigmaLevel(defectCount / opportunities)
    };
  };

  Q.sigmaLevel = function (defectRate) {
    if (defectRate <= 0) return 6;
    // normal inverse approximation (Beasley-Springer-Moro style short form)
    const p = 1 - defectRate;
    const t = Math.sqrt(-2 * Math.log(Math.min(0.5, 1 - p)));
    const z = t - (2.30753 + 0.27061 * t) / (1 + 0.99229 * t + 0.04481 * t * t);
    return U.round(Math.min(6, Math.max(0, (p > 0.5 ? z : -z) + 1.5)), 2);
  };

  /* ---------------------------------------------------------------- SPC --- */
  Q.controlChart = function (charCode, lineId, limit) {
    let sgs = DB.all('spcSubgroups').filter((s) => s.charCode === charCode);
    if (lineId) sgs = sgs.filter((s) => s.lineId === lineId);
    sgs = U.sortBy(sgs, 'at').slice(-(limit || 60));
    if (!sgs.length) return null;
    const n = sgs[0].values.length;
    const xbar = S.mean(sgs.map((s) => s.mean));
    const rbar = S.mean(sgs.map((s) => s.range));
    const A2 = S.A2[n] || 0.577, D3 = S.D3[n] || 0, D4 = S.D4[n] || 2.114, d2 = S.d2[n] || 2.326;
    const sigmaHat = rbar / d2;
    const ch = DB.get('inspectionChars', 'IC-' + charCode) || {};
    const all = [];
    for (const s of sgs) for (const v of s.values) all.push(v);
    return {
      charCode, charName: ch.name || charCode, uom: ch.uom || '', lineId,
      subgroups: sgs, n,
      xbar, rbar, sigmaHat,
      uclX: xbar + A2 * rbar, lclX: xbar - A2 * rbar,
      uclR: D4 * rbar, lclR: D3 * rbar,
      target: ch.target, lsl: ch.lsl, usl: ch.usl,
      cp: ch.lsl != null && ch.usl != null ? U.round(S.cp(sigmaHat, ch.usl, ch.lsl), 3) : null,
      cpk: ch.lsl != null || ch.usl != null ? U.round(S.cpk(xbar, sigmaHat, ch.usl, ch.lsl), 3) : null,
      pp: ch.lsl != null && ch.usl != null ? U.round(S.cp(S.stdev(all), ch.usl, ch.lsl), 3) : null,
      ppk: U.round(S.cpk(S.mean(all), S.stdev(all), ch.usl, ch.lsl), 3),
      violations: Q.nelsonRules(sgs, xbar, sigmaHat, A2 * rbar)
    };
  };

  // Nelson rules 1–4 (the set most factories actually alarm on).
  Q.nelsonRules = function (sgs, xbar, sigmaHat, threeSigma) {
    const out = [];
    const s1 = threeSigma / 3;
    const means = sgs.map((s) => s.mean);
    means.forEach((m, i) => {
      if (Math.abs(m - xbar) > threeSigma) out.push({ i, rule: 1, text: 'Point beyond 3σ control limit' });
    });
    for (let i = 8; i < means.length; i++) {
      const w = means.slice(i - 8, i + 1);
      if (w.every((v) => v > xbar) || w.every((v) => v < xbar)) { out.push({ i, rule: 2, text: 'Nine consecutive points on one side of the centre line' }); break; }
    }
    for (let i = 5; i < means.length; i++) {
      const w = means.slice(i - 5, i + 1);
      let inc = true, dec = true;
      for (let k = 1; k < w.length; k++) { if (w[k] <= w[k - 1]) inc = false; if (w[k] >= w[k - 1]) dec = false; }
      if (inc || dec) { out.push({ i, rule: 3, text: 'Six consecutive points trending in one direction' }); break; }
    }
    for (let i = 2; i < means.length; i++) {
      const w = means.slice(i - 2, i + 1);
      if (w.filter((v) => Math.abs(v - xbar) > 2 * s1).length >= 2) { out.push({ i, rule: 5, text: 'Two of three points beyond 2σ' }); break; }
    }
    return out;
  };

  Q.capabilitySummary = function () {
    const rows = [];
    for (const ch of DB.all('inspectionChars').filter((c) => c.spcEnabled)) {
      const lines = U.uniq(DB.all('spcSubgroups').filter((s) => s.charCode === ch.code).map((s) => s.lineId));
      for (const l of lines) {
        const cc = Q.controlChart(ch.code, l, 60);
        if (!cc) continue;
        rows.push({
          charCode: ch.code, charName: ch.name, lineId: l, lineName: DB.label('lines', l),
          uom: ch.uom, mean: U.round(cc.xbar, 3), sigma: U.round(cc.sigmaHat, 4),
          cp: cc.cp, cpk: cc.cpk, ppk: cc.ppk,
          target: ch.target, lsl: ch.lsl, usl: ch.usl,
          status: cc.cpk == null ? 'N/A' : cc.cpk >= 1.33 ? 'CAPABLE' : cc.cpk >= 1.0 ? 'MARGINAL' : 'NOT_CAPABLE',
          violations: cc.violations.length
        });
      }
    }
    return U.sortBy(rows, 'cpk');
  };

  /* -------------------------------------------------------- defect Pareto */
  Q.defectPareto = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 30 * 86400000;
    let d = DB.all('unitDefects').filter((x) => x.at >= from);
    if (opts.lineId) d = d.filter((x) => x.lineId === opts.lineId);
    const key = opts.by || 'defectName';
    const g = U.groupBy(d, key);
    const rows = [];
    for (const [name, list] of g) {
      rows.push({
        name, count: U.sumBy(list, (x) => x.qty || 1), occurrences: list.length,
        category: list[0].category, severity: list[0].severity,
        code: list[0].defectCode, opCode: list[0].opCode
      });
    }
    const sorted = U.sortBy(rows, 'count', 'desc');
    const total = U.sumBy(sorted, 'count') || 1;
    let cum = 0;
    return sorted.map((r) => { cum += r.count; return Object.assign({}, r, { pct: r.count / total, cumPct: cum / total }); });
  };

  /* --------------------------------------------------------------- COPQ --- */
  Q.copq = function (days) {
    const from = Date.now() - (days || 30) * 86400000;
    const wos = DB.all('workOrders').filter((w) => (w.actualStart || 0) >= from);
    const scrapUnits = U.sumBy(wos, 'scrapQty');
    const reworkUnits = U.sumBy(wos, 'reworkQty');
    const ncrCost = U.sumBy(DB.all('ncrs').filter((n) => n.raisedAt >= from), 'costImpact');
    const complaintCost = U.sumBy(DB.all('complaints').filter((c) => c.receivedAt >= from), 'creditIssued');
    const scrapCost = scrapUnits * 1450;
    const reworkCost = reworkUnits * 180;
    const appraisal = DB.all('inspections').filter((i) => i.at >= from).length * 420;
    const total = scrapCost + reworkCost + ncrCost + complaintCost + appraisal;
    const revenue = U.sumBy(DB.all('shipments').filter((s) => s.shippedAt >= from), 'invoiceValue') || 1;
    return {
      internal: scrapCost + reworkCost + ncrCost, external: complaintCost, appraisal,
      scrapCost, reworkCost, ncrCost, complaintCost, total,
      pctOfRevenue: U.round((total / revenue) * 100, 2), revenue,
      breakdown: [
        { name: 'Scrap', value: scrapCost }, { name: 'Rework', value: reworkCost },
        { name: 'NCR handling', value: ncrCost }, { name: 'Customer credits', value: complaintCost },
        { name: 'Appraisal / inspection', value: appraisal }
      ]
    };
  };

  /* ------------------------------------------------------ supplier quality */
  Q.supplierScorecard = function () {
    const rows = [];
    for (const s of DB.all('suppliers')) {
      const grns = DB.all('grns').filter((g) => g.supplierId === s.id);
      const lines = DB.all('grnLines').filter((l) => grns.some((g) => g.id === l.grnId));
      const received = U.sumBy(lines, 'receivedQty');
      const rejected = U.sumBy(lines, 'rejectedQty');
      const ncrs = DB.all('ncrs').filter((n) => n.source === 'INCOMING').length;
      rows.push({
        id: s.id, name: s.name, grade: s.grade, location: s.location,
        receipts: grns.length, receivedQty: received, rejectedQty: rejected,
        ppm: received > 0 ? Math.round((rejected / received) * 1e6) : 0,
        otdPct: s.otdPct, auditScore: s.auditScore, leadTimeDays: s.leadTimeDays,
        ncrs, value: U.sumBy(grns, 'value'),
        rating: U.round((s.otdPct * 0.35 + s.auditScore * 0.35 + (100 - Math.min(100, (received > 0 ? (rejected / received) * 1e6 : 0) / 100)) * 0.30), 1)
      });
    }
    return U.sortBy(rows, 'rating', 'desc');
  };

  Q.aqlPlan = MES.aql.plan;
})(typeof window !== 'undefined' ? window : globalThis);

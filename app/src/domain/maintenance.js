/* ==========================================================================
 * Nxtcell MES — domain/maintenance.js
 * Asset reliability: PM compliance, MTBF/MTTR, breakdown analysis, spares.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const M = (MES.maintenance = {});

  M.dueList = function (days) {
    const horizon = Date.now() + (days || 14) * 86400000;
    return U.sortBy(DB.all('pmPlans').filter((p) => p.active && p.nextDueAt <= horizon).map((p) => {
      const asset = DB.get('assets', p.assetId);
      return {
        id: p.id, assetId: p.assetId, assetName: p.assetName,
        lineId: asset ? asset.lineId : null,
        criticality: asset ? asset.criticality : 'C',
        frequencyDays: p.frequencyDays, nextDueAt: p.nextDueAt,
        overdueDays: Math.max(0, Math.floor((Date.now() - p.nextDueAt) / 86400000)),
        estimatedMin: p.estimatedMin, assignedTo: p.assignedTo,
        status: p.nextDueAt < Date.now() ? 'OVERDUE' : p.nextDueAt < Date.now() + 3 * 86400000 ? 'DUE_SOON' : 'SCHEDULED'
      };
    }), 'nextDueAt');
  };

  M.compliance = function (days) {
    const from = Date.now() - (days || 90) * 86400000;
    const pms = DB.all('maintOrders').filter((o) => o.type === 'PREVENTIVE' && o.raisedAt >= from);
    const done = pms.filter((o) => o.status === 'COMPLETED');
    const onTime = done.filter((o) => o.completedAt && o.completedAt <= o.raisedAt + 7 * 86400000);
    return {
      planned: pms.length, completed: done.length, onTime: onTime.length,
      compliancePct: pms.length ? U.round((done.length / pms.length) * 100, 1) : 100,
      onTimePct: done.length ? U.round((onTime.length / done.length) * 100, 1) : 100
    };
  };

  // Plant-level reliability is the mean of the individual assets, not a single
  // pooled figure — pooling 43 machines would make MTBF meaninglessly short.
  M.plantReliability = function (days) {
    const assets = DB.all('assets');
    const per = assets.map((a) => M.reliability(a.id, days));
    const failing = per.filter((r) => r.failures > 0);
    return {
      failures: U.sumBy(per, 'failures'),
      mtbfHours: U.round(U.stats.mean(per.map((r) => r.mtbfHours)), 1),
      mttrMin: failing.length ? U.round(U.stats.mean(failing.map((r) => r.mttrMin)), 1) : 0,
      downtimeMin: U.sumBy(per, 'downtimeMin'),
      availabilityPct: U.round(U.stats.mean(per.map((r) => r.availabilityPct)), 2)
    };
  };

  // Reliability is measured against the hours the equipment was actually
  // scheduled to run, taken from the OEE record of the line it sits on.
  M.operatingHours = function (assetId, days) {
    const from = Date.now() - (days || 90) * 86400000;
    const asset = assetId ? DB.get('assets', assetId) : null;
    if (asset && asset.lineId) {
      const hrs = DB.by('oeeHours', 'lineId', asset.lineId).filter((h) => h.at >= from);
      return U.round(U.sumBy(hrs, 'runMin') / 60, 1);
    }
    return (days || 90) * 16;
  };

  M.reliability = function (assetId, days) {
    const from = Date.now() - (days || 90) * 86400000;
    const bds = DB.all('maintOrders').filter((o) =>
      o.type === 'BREAKDOWN' && o.raisedAt >= from && (!assetId || o.assetId === assetId));
    const totalDown = U.sumBy(bds, (o) => o.downtimeMin || 0);
    const opHours = M.operatingHours(assetId, days);
    const opMin = Math.max(1, opHours * 60);
    return {
      failures: bds.length,
      operatingHours: opHours,
      mtbfHours: U.round(opHours / Math.max(1, bds.length), 1),
      mttrMin: bds.length ? U.round(totalDown / bds.length, 1) : 0,
      downtimeMin: totalDown,
      availabilityPct: U.round(U.clamp((opMin - totalDown) / opMin, 0, 1) * 100, 2)
    };
  };

  M.assetRanking = function () {
    return U.sortBy(DB.all('assets').map((a) => {
      const r = M.reliability(a.id, 90);
      const orders = DB.all('maintOrders').filter((o) => o.assetId === a.id);
      return {
        id: a.id, code: a.code, name: a.name, model: a.model, lineId: a.lineId,
        criticality: a.criticality, condition: a.condition, status: a.status,
        failures: r.failures, mtbfHours: r.mtbfHours, mttrMin: r.mttrMin,
        downtimeMin: r.downtimeMin, availabilityPct: r.availabilityPct,
        maintCost: U.sumBy(orders, (o) => (o.sparesCost || 0) + (o.labourCost || 0)),
        nextServiceAt: a.nextServiceAt, runningHours: a.runningHours
      };
    }), 'downtimeMin', 'desc');
  };

  M.spareAlerts = function () {
    return DB.all('spares').filter((s) => s.qty <= s.minQty);
  };

  M.maintenanceCost = function (days) {
    const from = Date.now() - (days || 90) * 86400000;
    const orders = DB.all('maintOrders').filter((o) => o.raisedAt >= from);
    const pm = orders.filter((o) => o.type === 'PREVENTIVE');
    const bd = orders.filter((o) => o.type === 'BREAKDOWN');
    const cost = (list) => U.sumBy(list, (o) => (o.sparesCost || 0) + (o.labourCost || 0));
    return {
      total: cost(orders), preventive: cost(pm), breakdown: cost(bd),
      spares: U.sumBy(orders, 'sparesCost'), labour: U.sumBy(orders, 'labourCost'),
      pmRatio: orders.length ? U.round((pm.length / orders.length) * 100, 1) : 0
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);

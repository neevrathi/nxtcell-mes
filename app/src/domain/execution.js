/* ==========================================================================
 * Nxtcell MES — domain/execution.js
 * Shop-floor execution model: work-order and operation state, confirmations,
 * unit routing, downtime, andon and live line telemetry.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const EX = (MES.execution = {});

  EX.opsFor = function (woId) {
    return U.sortBy(DB.by('workOrderOps', 'woId', woId), 'seq');
  };

  EX.progress = function (wo) {
    const target = wo.qty || 1;
    return {
      donePct: U.clamp((wo.goodQty || 0) / target, 0, 1),
      remaining: Math.max(0, target - (wo.goodQty || 0)),
      yieldPct: (wo.goodQty + wo.scrapQty) > 0 ? wo.goodQty / (wo.goodQty + wo.scrapQty) : 1,
      scrapPct: (wo.goodQty + wo.scrapQty) > 0 ? wo.scrapQty / (wo.goodQty + wo.scrapQty) : 0
    };
  };

  EX.currentOp = function (woId) {
    const ops = EX.opsFor(woId);
    return ops.find((o) => o.status === 'RUNNING') || ops.find((o) => o.status === 'PENDING') || ops[ops.length - 1];
  };

  /* ------------------------------------------------------- line telemetry -- */
  EX.lineState = function (lineId) {
    const line = DB.get('lines', lineId);
    if (!line) return null;
    const wo = line.currentWoId ? DB.get('workOrders', line.currentWoId) : null;
    const now = Date.now();
    const since = now - 3600000 * 8;
    const hours = DB.by('oeeHours', 'lineId', lineId).filter((h) => h.at >= since);
    const dt = DB.by('downtimeEvents', 'lineId', lineId).filter((d) => d.startAt >= since);
    const andon = DB.by('andonCalls', 'lineId', lineId).filter((a) => a.status !== 'RESOLVED');
    const produced = U.sumBy(hours, 'producedQty');
    const good = U.sumBy(hours, 'goodQty');
    return {
      line, wo,
      status: line.status,
      andonState: line.andonState,
      openAndon: andon,
      shiftProduced: produced,
      shiftGood: good,
      shiftScrap: produced - good,
      downMin: U.sumBy(dt, 'minutes'),
      oee: hours.length ? U.round(U.stats.mean(hours.map((h) => h.oee)) * 100, 1) : 0,
      availability: hours.length ? U.round(U.stats.mean(hours.map((h) => h.availability)) * 100, 1) : 0,
      performance: hours.length ? U.round(U.stats.mean(hours.map((h) => h.performance)) * 100, 1) : 0,
      quality: hours.length ? U.round(U.stats.mean(hours.map((h) => h.quality)) * 100, 1) : 0,
      taktSec: line.taktSec,
      actualCycleSec: produced > 0 ? U.round((hours.length * 3600) / produced, 2) : null,
      crew: DB.by('stations', 'lineId', lineId).filter((s) => s.currentOperatorId).length,
      stations: DB.by('stations', 'lineId', lineId)
    };
  };

  EX.plantPulse = function (plantId) {
    const lines = DB.all('lines').filter((l) => l.plantId === plantId);
    const states = lines.map((l) => EX.lineState(l.id)).filter(Boolean);
    const running = states.filter((s) => s.status === 'RUNNING');
    const withData = states.filter((s) => s.oee > 0);
    return {
      lines: states,
      running: running.length,
      down: states.filter((s) => s.status === 'DOWN').length,
      idle: states.filter((s) => s.status === 'IDLE' || s.status === 'CHANGEOVER').length,
      oee: withData.length ? U.round(U.stats.mean(withData.map((s) => s.oee)), 1) : 0,
      produced: U.sumBy(states, 'shiftProduced'),
      good: U.sumBy(states, 'shiftGood'),
      openAndon: U.sumBy(states, (s) => s.openAndon.length)
    };
  };

  /* -------------------------------------------------------- today's output */
  EX.outputSince = function (fromTs, plantId) {
    const hrs = DB.all('oeeHours').filter((h) => h.at >= fromTs && (!plantId || h.plantId === plantId));
    return {
      produced: U.sumBy(hrs, 'producedQty'),
      good: U.sumBy(hrs, 'goodQty'),
      scrap: U.sumBy(hrs, 'scrapQty'),
      downMin: U.sumBy(hrs, 'downMin'),
      runMin: U.sumBy(hrs, 'runMin'),
      oee: hrs.length ? U.round(U.stats.mean(hrs.map((h) => h.oee)) * 100, 1) : 0
    };
  };

  EX.shiftOf = function (ts) {
    const h = new Date(ts).getHours();
    return h >= 6 && h < 14 ? 'A' : h >= 14 && h < 22 ? 'B' : 'C';
  };

  EX.shiftStart = function (ts) {
    const d = new Date(ts); const h = d.getHours();
    const startH = h >= 6 && h < 14 ? 6 : h >= 14 && h < 22 ? 14 : 22;
    d.setHours(startH, 0, 0, 0);
    if (startH === 22 && h < 6) d.setDate(d.getDate() - 1);
    return d.getTime();
  };

  /* --------------------------------------------------------- dispatch list */
  EX.dispatchList = function (lineId) {
    const wos = DB.by('workOrders', 'lineId', lineId)
      .filter((w) => ['RELEASED', 'IN_PROGRESS', 'FIRM_PLANNED'].indexOf(w.status) >= 0);
    return U.sortBy(wos, (w) => (w.status === 'IN_PROGRESS' ? 0 : 1) * 1e13 + w.plannedStart);
  };

  /* ------------------------------------------------------------- downtime */
  EX.downtimePareto = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 30 * 86400000;
    let evts = DB.all('downtimeEvents').filter((d) => d.startAt >= from);
    if (opts.lineId) evts = evts.filter((d) => d.lineId === opts.lineId);
    if (opts.plantId) evts = evts.filter((d) => d.plantId === opts.plantId);
    if (opts.unplannedOnly) evts = evts.filter((d) => d.type === 'UNPLANNED');
    const g = U.groupBy(evts, 'reasonName');
    const rows = [];
    for (const [name, list] of g) {
      rows.push({
        name, code: list[0].reasonCode, type: list[0].type, category: list[0].category,
        minutes: U.sumBy(list, 'minutes'), events: list.length,
        mttrMin: U.round(U.stats.mean(list.map((x) => x.minutes)), 1)
      });
    }
    const sorted = U.sortBy(rows, 'minutes', 'desc');
    const total = U.sumBy(sorted, 'minutes') || 1;
    let cum = 0;
    return sorted.map((r) => { cum += r.minutes; return Object.assign({}, r, { pct: r.minutes / total, cumPct: cum / total }); });
  };

  /* ---------------------------------------------------------- labour KPI -- */
  EX.labourEfficiency = function (opts) {
    opts = opts || {};
    const from = opts.from || Date.now() - 7 * 86400000;
    let e = DB.all('laborEntries').filter((l) => l.at >= from);
    if (opts.lineId) e = e.filter((l) => l.lineId === opts.lineId);
    if (opts.userId) e = e.filter((l) => l.userId === opts.userId);
    const worked = U.sumBy(e, 'minutes'), earned = U.sumBy(e, 'earnedMinutes');
    return {
      entries: e.length, workedMin: worked, earnedMin: earned,
      efficiencyPct: worked > 0 ? U.round((earned / worked) * 100, 1) : 0
    };
  };

  EX.operatorLeaderboard = function (days) {
    const from = Date.now() - (days || 7) * 86400000;
    const e = DB.all('laborEntries').filter((l) => l.at >= from);
    const g = U.groupBy(e, 'userId');
    const rows = [];
    for (const [userId, list] of g) {
      const u = DB.get('users', userId);
      const worked = U.sumBy(list, 'minutes'), earned = U.sumBy(list, 'earnedMinutes');
      const conf = DB.all('confirmations').filter((c) => c.operatorId === userId && c.at >= from);
      rows.push({
        userId, name: u ? u.name : userId, shift: u ? u.shiftCode : '',
        workedMin: worked, earnedMin: earned,
        efficiencyPct: worked > 0 ? U.round((earned / worked) * 100, 1) : 0,
        units: U.sumBy(conf, 'goodQty'), scrap: U.sumBy(conf, 'scrapQty'),
        confirmations: conf.length
      });
    }
    return U.sortBy(rows.filter((r) => r.workedMin > 30), 'efficiencyPct', 'desc');
  };

  /* -------------------------------------------------------------- andon --- */
  EX.andonStats = function (days) {
    const from = Date.now() - (days || 30) * 86400000;
    const calls = DB.all('andonCalls').filter((a) => a.at >= from);
    const closed = calls.filter((a) => a.status === 'RESOLVED');
    return {
      total: calls.length, open: calls.length - closed.length,
      avgResponseMin: closed.length ? U.round(U.stats.mean(closed.map((c) => c.responseMin)), 1) : 0,
      avgResolutionMin: closed.length ? U.round(U.stats.mean(closed.map((c) => c.resolutionMin)), 1) : 0,
      byType: U.countBy(calls, 'type')
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);

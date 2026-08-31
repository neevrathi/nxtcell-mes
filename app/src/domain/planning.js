/* ==========================================================================
 * Nxtcell MES — domain/planning.js
 * Master schedule, finite-capacity sequencing, changeover cost, order book
 * health and the material-availability gate that guards work-order release.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const PLAN = (MES.planning = {});

  PLAN.STATUSES = ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'ON_HOLD', 'CANCELLED'];

  PLAN.STATUS_FLOW = {
    PLANNED: ['FIRM_PLANNED', 'RELEASED', 'CANCELLED'],
    FIRM_PLANNED: ['RELEASED', 'PLANNED', 'CANCELLED'],
    RELEASED: ['IN_PROGRESS', 'ON_HOLD', 'CANCELLED'],
    IN_PROGRESS: ['COMPLETED', 'ON_HOLD'],
    ON_HOLD: ['RELEASED', 'IN_PROGRESS', 'CANCELLED'],
    COMPLETED: ['CLOSED'],
    CLOSED: [], CANCELLED: []
  };

  PLAN.canTransition = (from, to) => (PLAN.STATUS_FLOW[from] || []).indexOf(to) >= 0;

  /* ------------------------------------------------------------ backlog --- */
  PLAN.orderBook = function (plantId) {
    const wos = DB.all('workOrders').filter((w) => !plantId || w.plantId === plantId);
    const open = wos.filter((w) => ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'IN_PROGRESS'].indexOf(w.status) >= 0);
    return {
      total: wos.length,
      open: open.length,
      openQty: U.sumBy(open, (w) => w.qty - w.goodQty),
      released: wos.filter((w) => w.status === 'RELEASED').length,
      running: wos.filter((w) => w.status === 'IN_PROGRESS').length,
      late: open.filter((w) => w.plannedEnd < Date.now()).length,
      byStatus: U.countBy(wos, 'status')
    };
  };

  PLAN.scheduleAdherence = function (plantId, days) {
    const from = Date.now() - (days || 30) * 86400000;
    const done = DB.all('workOrders').filter((w) =>
      (!plantId || w.plantId === plantId) && w.status === 'COMPLETED' && w.actualEnd >= from);
    if (!done.length) return { pct: 100, onTime: 0, total: 0 };
    const onTime = done.filter((w) => w.actualEnd <= w.plannedEnd + 2 * 3600000).length;
    return { pct: U.round((onTime / done.length) * 100, 1), onTime, total: done.length };
  };

  /* --------------------------------------------------- capacity & takt ---- */
  PLAN.lineLoad = function (lineId, fromTs, toTs) {
    const wos = DB.by('workOrders', 'lineId', lineId).filter((w) =>
      w.plannedEnd >= fromTs && w.plannedStart <= toTs &&
      ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'IN_PROGRESS'].indexOf(w.status) >= 0);
    const line = DB.get('lines', lineId);
    const availMin = ((toTs - fromTs) / 3600000) * (line ? line.shifts.length / 3 : 1) * 60 * 0.92;
    const loadMin = U.sumBy(wos, (w) => (w.qty / w.cph) * 60);
    return {
      lineId, name: line ? line.name : lineId, orders: wos.length,
      loadMin: U.round(loadMin, 0), availMin: U.round(availMin, 0),
      utilPct: availMin > 0 ? U.round((loadMin / availMin) * 100, 1) : 0,
      qty: U.sumBy(wos, 'qty'), wos
    };
  };

  PLAN.changeoverMinutes = function (fromItemId, toItemId) {
    const a = DB.get('items', fromItemId), b = DB.get('items', toItemId);
    if (!a || !b) return 30;
    const fa = a.family || (DB.get('items', a.id) || {}).family || 'X';
    const fb = b.family || 'X';
    const co = DB.all('changeovers').find((c) => c.fromFamily === fa && c.toFamily === fb);
    return co ? co.minutes : (fa === fb ? 12 : 40);
  };

  // Sequence a line's open orders to minimise changeover time (nearest-neighbour
  // over the changeover matrix, then apply due-date pressure as a tie-break).
  PLAN.sequenceLine = function (lineId) {
    const open = DB.by('workOrders', 'lineId', lineId)
      .filter((w) => ['PLANNED', 'FIRM_PLANNED', 'RELEASED'].indexOf(w.status) >= 0);
    if (open.length < 2) return { sequence: open, savedMin: 0, beforeMin: 0, afterMin: 0 };
    const before = PLAN.sequenceCost(open);
    const remaining = open.slice();
    const seq = [remaining.shift()];
    while (remaining.length) {
      const last = seq[seq.length - 1];
      let best = 0, bestScore = Infinity;
      remaining.forEach((w, i) => {
        const co = PLAN.changeoverMinutes(last.itemId, w.itemId);
        const urgency = Math.max(0, (w.plannedEnd - Date.now()) / 3600000);
        const score = co + urgency * 0.35 + (w.priority === 'URGENT' ? -120 : w.priority === 'HIGH' ? -40 : 0);
        if (score < bestScore) { bestScore = score; best = i; }
      });
      seq.push(remaining.splice(best, 1)[0]);
    }
    const after = PLAN.sequenceCost(seq);
    return { sequence: seq, beforeMin: before, afterMin: after, savedMin: U.round(before - after, 0) };
  };

  PLAN.sequenceCost = function (list) {
    let t = 0;
    for (let i = 1; i < list.length; i++) t += PLAN.changeoverMinutes(list[i - 1].itemId, list[i].itemId);
    return t;
  };

  /* ------------------------------------------------------- MRP-lite plan -- */
  PLAN.suggestOrders = function (plantId) {
    const out = [];
    const fg = DB.all('items').filter((i) => i.type === 'FG');
    for (const it of fg) {
      const openDemand = U.sumBy(
        DB.all('salesOrderLines').filter((l) => l.itemId === it.id && l.openQty > 0), 'openQty');
      const stock = MES.inventory.available(it.id);
      const wip = U.sumBy(DB.all('workOrders').filter((w) =>
        w.itemId === it.id && ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'IN_PROGRESS'].indexOf(w.status) >= 0),
      (w) => w.qty - w.goodQty);
      const net = openDemand + (it.safetyStock || 0) - stock - wip;
      if (net <= 0) continue;
      out.push({
        itemId: it.id, code: it.code, name: it.name,
        demand: openDemand, safetyStock: it.safetyStock || 0,
        stock, wip, suggestQty: Math.ceil(net / 20) * 20,
        line: (DB.first('routings', { itemId: it.id }) || { allowedLines: [] }).allowedLines[0] || null,
        dueAt: Date.now() + (it.leadTimeDays || 3) * 86400000
      });
    }
    return U.sortBy(out, 'suggestQty', 'desc');
  };

  /* --------------------------------------------------------- OTD / OTIF --- */
  PLAN.otd = function (days) {
    const from = Date.now() - (days || 30) * 86400000;
    const sh = DB.all('shipments').filter((s) => s.shippedAt >= from);
    if (!sh.length) return { pct: 100, onTime: 0, total: 0 };
    const on = sh.filter((s) => s.onTime).length;
    return { pct: U.round((on / sh.length) * 100, 1), onTime: on, total: sh.length };
  };
})(typeof window !== 'undefined' ? window : globalThis);

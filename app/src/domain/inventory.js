/* ==========================================================================
 * Nxtcell MES — domain/inventory.js
 * Stock balances, availability, valuation, ABC/XYZ, coverage and shortages.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const INV = (MES.inventory = {});

  INV.lotsFor = function (itemId, opts) {
    opts = opts || {};
    let lots = DB.by('lots', 'itemId', itemId);
    if (opts.warehouseId) lots = lots.filter((l) => l.warehouseId === opts.warehouseId);
    if (opts.plantId) lots = lots.filter((l) => l.plantId === opts.plantId);
    if (opts.status) lots = lots.filter((l) => l.status === opts.status);
    return lots;
  };

  INV.onHand = function (itemId, opts) {
    return U.sumBy(INV.lotsFor(itemId, opts), 'qty');
  };

  INV.available = function (itemId, opts) {
    return U.sumBy(INV.lotsFor(itemId, opts).filter((l) => l.status === 'AVAILABLE'), 'qty');
  };

  INV.blocked = function (itemId, opts) {
    return U.sumBy(INV.lotsFor(itemId, opts).filter((l) => l.status !== 'AVAILABLE'), 'qty');
  };

  INV.valuation = function (filter) {
    const rows = [];
    const byItem = U.groupBy(DB.all('lots'), 'itemId');
    for (const [itemId, lots] of byItem) {
      const item = DB.get('items', itemId);
      if (!item) continue;
      if (filter && !filter(item)) continue;
      const qty = U.sumBy(lots, 'qty');
      rows.push({
        itemId, code: item.code, name: item.name, group: item.group, type: item.type,
        abc: item.abc, uom: item.uom, qty,
        available: U.sumBy(lots.filter((l) => l.status === 'AVAILABLE'), 'qty'),
        hold: U.sumBy(lots.filter((l) => l.status === 'HOLD'), 'qty'),
        allocated: U.sumBy(lots.filter((l) => l.status === 'ALLOCATED'), 'qty'),
        lots: lots.length,
        stdCost: item.stdCost, value: qty * item.stdCost,
        safetyStock: item.safetyStock || 0,
        belowSafety: qty < (item.safetyStock || 0)
      });
    }
    return U.sortBy(rows, 'value', 'desc');
  };

  INV.totalValue = function (plantId) {
    let t = 0;
    for (const l of DB.all('lots')) {
      if (plantId && l.plantId !== plantId) continue;
      const it = DB.get('items', l.itemId);
      if (it) t += l.qty * it.stdCost;
    }
    return t;
  };

  /* ------------------------------------------------ requirement explosion -- */
  // Explode the released + firm-planned order book into component demand.
  INV.grossRequirements = function (opts) {
    opts = opts || {};
    const horizon = opts.horizonDays == null ? 14 : opts.horizonDays;
    const cutoff = Date.now() + horizon * 86400000;
    const req = new Map();
    const add = (itemId, qty, woId) => {
      let r = req.get(itemId);
      if (!r) { r = { itemId, qty: 0, orders: [] }; req.set(itemId, r); }
      r.qty += qty; if (woId && r.orders.indexOf(woId) < 0) r.orders.push(woId);
    };
    const statuses = opts.statuses || ['RELEASED', 'FIRM_PLANNED', 'IN_PROGRESS', 'PLANNED'];
    for (const wo of DB.all('workOrders')) {
      if (statuses.indexOf(wo.status) < 0) continue;
      if (wo.plannedStart > cutoff) continue;
      const bom = wo.bomId ? DB.get('boms', wo.bomId) : DB.first('boms', { itemId: wo.itemId });
      if (!bom) continue;
      const remaining = Math.max(0, wo.qty - (wo.goodQty || 0));
      if (remaining <= 0) continue;
      for (const bl of DB.by('bomLines', 'bomId', bom.id)) {
        add(bl.itemId, Math.ceil(remaining * bl.qtyPer * (1 + bl.scrapPct / 100)), wo.id);
      }
    }
    return req;
  };

  INV.shortages = function (opts) {
    const req = INV.grossRequirements(opts);
    const out = [];
    for (const [itemId, r] of req) {
      const item = DB.get('items', itemId);
      if (!item) continue;
      const avail = INV.available(itemId);
      const onOrder = U.sumBy(
        DB.all('purchaseOrderLines').filter((l) => l.itemId === itemId && l.status !== 'RECEIVED'),
        (l) => l.qty - l.receivedQty);
      const gap = r.qty - avail;
      if (gap <= 0) continue;
      const procurement = item.type === 'SFG' ? 'MAKE' : 'BUY';
      out.push({
        itemId, code: item.code, name: item.name, group: item.group, abc: item.abc, procurement,
        required: r.qty, available: avail, onOrder, shortBy: gap,
        coverDays: r.qty > 0 ? U.round((avail / (r.qty / ((opts && opts.horizonDays) || 14))), 1) : 99,
        leadTimeDays: item.leadTimeDays, supplier: item.primarySupplier,
        supplierName: procurement === 'MAKE' ? 'Produced in-house' : ((DB.get('suppliers', item.primarySupplier) || {}).name || '—'),
        orders: r.orders, impactValue: gap * item.stdCost,
        severity: procurement === 'MAKE' ? 'BUILD_REQUIRED'
          : onOrder >= gap ? 'COVERED_BY_PO' : gap > r.qty * 0.6 ? 'CRITICAL' : 'WATCH'
      });
    }
    return U.sortBy(out, 'shortBy', 'desc');
  };

  /* --------------------------------------------- material availability ---- */
  INV.checkWorkOrder = function (woId) {
    const wo = DB.get('workOrders', woId);
    if (!wo) return null;
    const bom = wo.bomId ? DB.get('boms', wo.bomId) : DB.first('boms', { itemId: wo.itemId });
    const lines = [];
    let ok = true;
    if (bom) {
      for (const bl of DB.by('bomLines', 'bomId', bom.id)) {
        const need = Math.ceil(wo.qty * bl.qtyPer * (1 + bl.scrapPct / 100));
        const avail = INV.available(bl.itemId);
        const short = Math.max(0, need - avail);
        if (short > 0) ok = false;
        lines.push({
          itemId: bl.itemId, code: bl.itemCode, name: bl.itemName,
          required: need, available: avail, short, uom: bl.uom,
          issueMethod: bl.issueMethod, critical: bl.critical,
          coverage: need > 0 ? U.round(avail / need, 3) : 1
        });
      }
    }
    return { woId, ok, lines: U.sortBy(lines, 'coverage'), shortCount: lines.filter((l) => l.short > 0).length };
  };

  /* ------------------------------------------------------------- ageing --- */
  INV.ageing = function (plantId) {
    const buckets = [
      { label: '0–7 days', min: 0, max: 7 }, { label: '8–30 days', min: 8, max: 30 },
      { label: '31–60 days', min: 31, max: 60 }, { label: '61–90 days', min: 61, max: 90 },
      { label: '> 90 days', min: 91, max: 1e9 }
    ].map((b) => Object.assign({ qty: 0, value: 0, lots: 0 }, b));
    const now = Date.now();
    for (const l of DB.all('lots')) {
      if (plantId && l.plantId !== plantId) continue;
      const age = Math.floor((now - l.receivedAt) / 86400000);
      const b = buckets.find((x) => age >= x.min && age <= x.max) || buckets[buckets.length - 1];
      const it = DB.get('items', l.itemId);
      b.qty += l.qty; b.lots++; b.value += l.qty * (it ? it.stdCost : 0);
    }
    return buckets;
  };

  INV.abcAnalysis = function () {
    const rows = INV.valuation();
    const total = U.sumBy(rows, 'value');
    let cum = 0;
    return rows.map((r) => {
      cum += r.value;
      const pct = total ? cum / total : 0;
      return Object.assign({}, r, {
        cumPct: pct, computedClass: pct <= 0.8 ? 'A' : pct <= 0.95 ? 'B' : 'C'
      });
    });
  };

  INV.accuracy = function () {
    const counts = DB.all('cycleCounts').filter((c) => c.status === 'POSTED');
    if (!counts.length) return 100;
    return U.round(U.stats.mean(counts.map((c) => c.accuracyPct)), 2);
  };

  /* ---------------------------------------------------------- movements --- */
  INV.postMove = function (o) {
    const move = DB.insert('stockMoves', Object.assign({
      id: DB.nextId('stockMoves'), at: Date.now(), userId: MES.rbac.userId() || 'SYSTEM'
    }, o));
    const lot = o.lotId ? DB.get('lots', o.lotId) : null;
    if (lot) {
      if (o.type === 'ISSUE' || o.type === 'SCRAP' || o.type === 'TRANSFER_OUT') lot.qty -= o.qty;
      else if (o.type === 'RECEIPT' || o.type === 'PRODUCTION_RECEIPT' || o.type === 'TRANSFER_IN') lot.qty += o.qty;
      else if (o.type === 'ADJUST') lot.qty = o.qty;
      if (o.toWh) { lot.warehouseId = o.toWh; lot.locationId = o.toLoc || lot.locationId; }
      if (lot.qty < 0) lot.qty = 0;
    }
    DB.invalidate('lots');
    return move;
  };
})(typeof window !== 'undefined' ? window : globalThis);

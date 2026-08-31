/* ==========================================================================
 * Nxtcell MES — seed/50-supply.js
 * Demand (sales orders, forecast, MPS), procurement (PO, GRN, incoming
 * inspection) and the opening inventory position in lots and locations.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.supply = function (ctx) {
    const R = ctx.rng;
    const E = ctx.epoch;
    const fgItems = DB.all('items').filter((i) => i.type === 'FG');
    const customers = DB.all('customers');

    /* --------------------------------------------------------- forecast -- */
    // 6 rolling months of demand plan per SKU, in units.
    for (let m = -2; m <= 3; m++) {
      const monthStart = new Date(E); monthStart.setMonth(monthStart.getMonth() + m, 1);
      for (const it of fgItems) {
        const base = it.productClass === 'FEATURE' ? 92000 : it.productClass === 'KIT' ? 26000 : 58000;
        const seasonal = 1 + 0.18 * Math.sin((monthStart.getMonth() / 12) * Math.PI * 2);
        const growth = 1 + 0.045 * m;
        DB.insert('forecasts', {
          id: 'FC-' + it.code + '-' + U.monthKey(monthStart.getTime()),
          itemId: it.id, itemCode: it.code, period: U.monthKey(monthStart.getTime()),
          periodStart: monthStart.getTime(),
          qty: Math.round(base * seasonal * growth * (0.7 + R() * 0.6) / 100) * 100,
          version: 'FC-2026-08-R2', createdBy: 'USR-004',
          confidence: R.pickw([['HIGH', 40], ['MEDIUM', 45], ['LOW', 15]])
        });
      }
    }

    /* ----------------------------------------------------- sales orders -- */
    let soSeq = 0, solSeq = 0;
    const orderDays = 118;
    for (let d = -90; d <= 28; d++) {
      const date = U.addDays(E, d);
      const dow = new Date(date).getDay();
      if (dow === 0) continue;
      const nOrders = R.int(1, 4);
      for (let k = 0; k < nOrders; k++) {
        const cust = R.pickw(customers.map((c) => [c, c.tier === 'A' ? 5 : c.tier === 'B' ? 3 : 2]));
        const nLines = R.int(1, 4);
        const id = 'SO-' + U.pad(++soSeq, 5);
        const promised = U.addDays(date, R.int(7, 30));
        const lines = [];
        let value = 0;
        for (let l = 0; l < nLines; l++) {
          const it = R.pick(fgItems);
          const qty = Math.round(R.int(200, 4200) / 20) * 20;
          const price = Math.round(it.mrp * (cust.channel === 'EXPORT' ? 0.58 : cust.channel === 'ECOM' ? 0.72 : 0.68));
          value += qty * price;
          lines.push({ it, qty, price });
        }
        const shippedRatio = d < -14 ? 1 : d < -3 ? R.pickw([[1, 70], [0.6, 20], [0, 10]]) : 0;
        const status = d > 3 ? 'OPEN' : shippedRatio === 1 ? 'SHIPPED' : shippedRatio > 0 ? 'PARTIAL' : 'CONFIRMED';
        DB.insert('salesOrders', {
          id, number: 'SO-26' + U.pad(soSeq, 5), customerId: cust.id, customerName: cust.name,
          channel: cust.channel, orderedAt: date, promisedAt: promised,
          status, currency: cust.currency, value,
          incoterm: cust.incoterm, plantId: cust.channel === 'EXPORT' ? 'PL-NOI' : 'PL-FBD',
          priority: R.pickw([['NORMAL', 74], ['HIGH', 20], ['URGENT', 6]]),
          createdBy: 'USR-004', notes: '',
          requiresSerialFile: cust.requiresSerialFile
        });
        for (const ln of lines) {
          const shipped = Math.round(ln.qty * shippedRatio);
          DB.insert('salesOrderLines', {
            id: 'SOL-' + U.pad(++solSeq, 6), soId: id, soNumber: 'SO-26' + U.pad(soSeq, 5),
            itemId: ln.it.id, itemCode: ln.it.code, itemName: ln.it.name,
            qty: ln.qty, shippedQty: shipped, openQty: ln.qty - shipped,
            price: ln.price, value: ln.qty * ln.price,
            promisedAt: promised, customerId: cust.id,
            status: shipped >= ln.qty ? 'SHIPPED' : shipped > 0 ? 'PARTIAL' : 'OPEN',
            colorVariant: (ln.it.colors && ln.it.colors.length) ? R.pick(ln.it.colors) : null
          });
        }
      }
    }

    /* ------------------------------------------------------------- MPS --- */
    for (let w = -6; w <= 8; w++) {
      const ws = U.startOfDay(U.addDays(E, w * 7));
      for (const it of fgItems) {
        const demand = U.sumBy(
          DB.all('salesOrderLines').filter((l) => l.itemId === it.id && Math.abs(l.promisedAt - ws) < 3.5 * 86400000),
          'qty');
        if (demand === 0 && R() > 0.35) continue;
        DB.insert('mps', {
          id: 'MPS-' + it.code + '-' + U.weekKey(ws), itemId: it.id, itemCode: it.code,
          week: U.weekKey(ws), weekStart: ws,
          demandQty: demand,
          planQty: Math.round((demand * (1 + R() * 0.25) + (R() < 0.4 ? R.int(0, 3000) : 0)) / 20) * 20,
          firmed: w <= 1, createdBy: 'USR-004',
          plantId: 'PL-NOI'
        });
      }
    }

    /* ----------------------------------------------- purchase & receipts -- */
    const buyItems = DB.all('items').filter((i) => ['RM', 'PKG', 'CONS'].indexOf(i.type) >= 0);
    let poSeq = 0, polSeq = 0, grnSeq = 0, grnlSeq = 0, lotSeq = 0, moveSeq = 0;

    const rmLocs = DB.all('locations').filter((l) => l.warehouseId === 'WH-NOI-RM');
    const qaLocs = DB.all('locations').filter((l) => l.warehouseId === 'WH-NOI-QA');

    function newLot(item, qty, whId, locId, at, opts) {
      const id = 'LOT-' + U.pad(++lotSeq, 6);
      return DB.insert('lots', Object.assign({
        id, code: 'L' + U.dayKey(at).replace(/-/g, '').slice(2) + U.pad(lotSeq, 5),
        itemId: item.id, itemCode: item.code, itemName: item.name,
        qty, originalQty: qty, uom: item.uom,
        warehouseId: whId, locationId: locId, plantId: DB.get('warehouses', whId).plantId,
        status: 'AVAILABLE', receivedAt: at,
        expiryAt: item.shelfLifeDays ? at + item.shelfLifeDays * 86400000 : null,
        supplierId: item.primarySupplier || null, supplierLot: 'SL' + U.pad(R.int(10000, 999999), 6),
        unitCost: item.stdCost, coa: null, holdReason: null,
        grnId: null, woId: null, inspectionId: null
      }, opts || {}));
    }
    MES.seed._newLot = newLot;

    function move(o) {
      return DB.insert('stockMoves', Object.assign({
        id: 'SM-' + U.pad(++moveSeq, 7), at: E, qty: 0, type: 'RECEIPT',
        itemId: null, lotId: null, fromWh: null, fromLoc: null, toWh: null, toLoc: null,
        refType: null, refId: null, userId: 'USR-015', plantId: 'PL-NOI', note: ''
      }, o));
    }
    MES.seed._move = move;

    // Purchase orders across the last 120 days
    for (let d = -120; d <= 20; d += 1) {
      if (R() > 0.55) continue;
      const date = U.addDays(E, d);
      const supplier = R.pick(DB.all('suppliers'));
      const supItems = buyItems.filter((i) => i.primarySupplier === supplier.id);
      if (!supItems.length) continue;
      const id = 'PO-' + U.pad(++poSeq, 5);
      const nLines = R.int(1, 5);
      let value = 0;
      const chosen = R.shuffle(supItems).slice(0, nLines);
      const eta = U.addDays(date, supplier.leadTimeDays);
      const received = eta < E && R() < 0.93;
      for (const it of chosen) {
        const qty = (it.moq || 1000) * R.int(1, 4);
        value += qty * it.stdCost;
        DB.insert('purchaseOrderLines', {
          id: 'POL-' + U.pad(++polSeq, 6), poId: id, itemId: it.id, itemCode: it.code,
          qty, receivedQty: received ? qty : 0, price: it.stdCost, value: qty * it.stdCost,
          etaAt: eta, status: received ? 'RECEIVED' : eta < E ? 'OVERDUE' : 'OPEN'
        });
      }
      DB.insert('purchaseOrders', {
        id, number: 'PO-26' + U.pad(poSeq, 4), supplierId: supplier.id, supplierName: supplier.name,
        orderedAt: date, etaAt: eta, status: received ? 'CLOSED' : eta < E ? 'OVERDUE' : 'OPEN',
        value, currency: supplier.currency, incoterm: supplier.incoterm,
        paymentTerms: supplier.paymentTerms, buyerId: 'USR-005', plantId: 'PL-NOI',
        lineCount: chosen.length
      });

      if (!received) continue;

      // GRN + incoming inspection + put-away
      const grnId = 'GRN-' + U.pad(++grnSeq, 5);
      const grnAt = U.addHours(eta, R.int(1, 10));
      let grnValue = 0;
      const grnLines = [];
      for (const pol of DB.where('purchaseOrderLines', { poId: id })) {
        const it = DB.get('items', pol.itemId);
        const insp = it.inspectionRequired;
        const rejPpm = insp ? Math.max(0, R.norm(1200, 900)) : 0;
        const rejected = Math.round(pol.qty * rejPpm / 1e6);
        const accepted = pol.qty - rejected;
        const loc = R.pick(rmLocs);
        const lot = newLot(it, accepted, 'WH-NOI-RM', loc.id, grnAt, {
          grnId, supplierId: supplier.id,
          status: 'AVAILABLE'
        });
        if (rejected > 0) {
          newLot(it, rejected, 'WH-NOI-QA', R.pick(qaLocs).id, grnAt, {
            grnId, supplierId: supplier.id, status: 'HOLD', holdReason: 'Incoming inspection reject'
          });
        }
        move({ at: grnAt, type: 'RECEIPT', itemId: it.id, lotId: lot.id, qty: accepted,
          toWh: 'WH-NOI-RM', toLoc: loc.id, refType: 'GRN', refId: grnId, note: 'PO ' + id });
        grnValue += accepted * it.stdCost;
        grnLines.push({ pol, it, accepted, rejected, lot });
        DB.insert('grnLines', {
          id: 'GRNL-' + U.pad(++grnlSeq, 6), grnId, poId: id, itemId: it.id, itemCode: it.code,
          orderedQty: pol.qty, receivedQty: pol.qty, acceptedQty: accepted, rejectedQty: rejected,
          lotId: lot.id, locationId: loc.id, unitCost: it.stdCost,
          inspectionRequired: insp, inspectionResult: rejected > 0 ? (rejected / pol.qty > 0.02 ? 'REJECT' : 'ACCEPT_WITH_DEVIATION') : 'ACCEPT'
        });
      }
      DB.insert('grns', {
        id: grnId, number: 'GRN-26' + U.pad(grnSeq, 4), poId: id, poNumber: 'PO-26' + U.pad(poSeq, 4),
        supplierId: supplier.id, supplierName: supplier.name,
        receivedAt: grnAt, receivedBy: R.pick(['USR-015', 'USR-016']),
        status: 'POSTED', value: grnValue, lineCount: grnLines.length,
        invoiceNo: 'INV/' + supplier.code + '/' + U.pad(R.int(100, 9999), 4),
        ewayBill: '3' + U.pad(R.int(10000000000, 99999999999), 11),
        vehicleNo: 'HR' + U.pad(R.int(10, 99), 2) + String.fromCharCode(65 + R.int(0, 25)) + String.fromCharCode(65 + R.int(0, 25)) + U.pad(R.int(1000, 9999), 4),
        plantId: 'PL-NOI', warehouseId: 'WH-NOI-RM'
      });
    }

    /* ------------------------------------------- opening / working stock -- */
    // Target cover is derived from the actual bill of material, not guessed:
    // explode a nominal daily build for every finished good down to purchased
    // parts, then hold ABC-appropriate days of cover on each.
    const dailyUsage = new Map();
    (function explodeAll() {
      const NOMINAL_FG_PER_DAY = 1400;
      const visit = (itemId, perDay, depth) => {
        if (depth > 4) return;
        const bom = DB.first('boms', { itemId });
        if (!bom) { dailyUsage.set(itemId, (dailyUsage.get(itemId) || 0) + perDay); return; }
        dailyUsage.set(itemId, (dailyUsage.get(itemId) || 0) + perDay);
        for (const bl of DB.where('bomLines', { bomId: bom.id })) {
          visit(bl.itemId, perDay * bl.qtyPer * (1 + bl.scrapPct / 100), depth + 1);
        }
      };
      for (const it of fgItems) visit(it.id, NOMINAL_FG_PER_DAY, 0);
    })();

    const coverDays = (it) => it.type === 'SFG' ? 2
      : it.abc === 'A' ? R.int(6, 14) : it.abc === 'B' ? R.int(14, 30) : R.int(30, 55);

    const stockable = DB.all('items').filter((i) => ['RM', 'PKG', 'CONS', 'SFG'].indexOf(i.type) >= 0);
    for (const it of stockable) {
      const perDay = dailyUsage.get(it.id) || (it.type === 'CONS' ? 4 : 60);
      const target = Math.max(500, Math.round(perDay * coverDays(it)));
      it.safetyStock = Math.round(perDay * (it.abc === 'A' ? 3 : 7));
      const onHand = U.sumBy(DB.all('lots').filter((l) => l.itemId === it.id && l.status === 'AVAILABLE'), 'qty');
      if (onHand >= target) continue;
      let need = target - onHand;
      const nLots = R.int(1, 3);
      const wh = it.type === 'SFG' ? 'WH-NOI-WIP' : 'WH-NOI-RM';
      const locs = DB.all('locations').filter((l) => l.warehouseId === wh);
      for (let i = 0; i < nLots; i++) {
        const q = i === nLots - 1 ? need : Math.round(need / nLots);
        need -= q;
        if (q <= 0) continue;
        newLot(it, q, wh, (R.pick(locs) || R.pick(rmLocs)).id, U.addDays(E, -R.int(2, 45)), {});
      }
    }

    // Deliberate shortages on genuinely constrained parts so the material
    // availability gate has something real to say.
    const criticalGroups = ['RM-DISP', 'RM-CAM', 'RM-BATT', 'RM-SEMI', 'ACC-INBOX'];
    const shortItems = R.shuffle(stockable.filter((i) => criticalGroups.indexOf(i.group) >= 0)).slice(0, 7);
    for (const it of shortItems) {
      for (const l of DB.all('lots').filter((x) => x.itemId === it.id)) {
        l.qty = Math.round(l.qty * (0.05 + R() * 0.16));
      }
    }
    DB.invalidate('lots');
  };
})(typeof window !== 'undefined' ? window : globalThis);

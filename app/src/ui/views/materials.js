/* ==========================================================================
 * Nxtcell MES — views/materials.js
 * Inventory and lots, goods receipt, line feeding, cycle counting, dispatch.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ========================================================= INVENTORY ==== */
  let invTab = 'items';
  App.register('/materials/stock', {
    title: 'Inventory',
    perm: 'mat.stock.view',
    render() {
      const plantId = RBAC.plantId();
      const val = MES.inventory.valuation();
      const ageing = MES.inventory.ageing();
      const lots = U.sortBy(DB.all('lots'), 'receivedAt', 'desc');
      const abc = MES.inventory.abcAnalysis();
      const moves = U.sortBy(DB.all('stockMoves'), 'at', 'desc');
      const byType = Array.from(U.groupBy(val, 'type')).map(([name, list]) => ({ name, value: U.sumBy(list, 'value') }));
      const belowSafety = val.filter((v) => v.belowSafety);

      const tabs = [
        { key: 'items', label: 'Stock by item', count: val.length },
        { key: 'lots', label: 'Lots', count: lots.length },
        { key: 'moves', label: 'Movements', count: moves.length },
        { key: 'abc', label: 'ABC analysis' }
      ];

      let body;
      if (invTab === 'items') {
        body = H.card({ tight: true, body: MES.grid.create({
          id: 'g-inv', rows: val, pageSize: 20, exportName: 'inventory',
          search: ['code', 'name'], filters: [{ key: 'type', label: 'Type' }, { key: 'abc', label: 'ABC' }, { key: 'group', label: 'Group' }],
          columns: [
            { key: 'code', label: 'Item', fmt: (r) => `<div class="b mono">${esc(r.code)}</div><div class="xs subtle">${esc(U.truncate(r.name, 44))}</div>` },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, 'plain') },
            { key: 'abc', label: 'ABC', align: 'center', fmt: (r) => H.badge(r.abc, r.abc === 'A' ? 'accent' : 'plain') },
            { key: 'qty', label: 'On hand', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
            { key: 'available', label: 'Available', align: 'right', fmt: (r) => U.fmtInt(r.available) },
            { key: 'hold', label: 'On hold', align: 'right', fmt: (r) => r.hold ? `<span style="color:var(--warn)">${U.fmtInt(r.hold)}</span>` : '—' },
            { key: 'safetyStock', label: 'Safety', align: 'right', fmt: (r) => U.fmtInt(r.safetyStock) },
            { key: 'lots', label: 'Lots', align: 'right' },
            { key: 'stdCost', label: 'Std cost', align: 'right', fmt: (r) => U.fmtINR(r.stdCost, 2) },
            { key: 'value', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.value) },
            { key: 'flag', label: '', sortable: false, fmt: (r) => r.belowSafety ? H.badge('Below safety', 'warn') : '' }
          ],
          footer: [{ key: 'value', agg: 'sum', fmt: (v) => U.fmtCr(v) }],
          onRow: (r) => openItemStock(r.itemId)
        }) });
      } else if (invTab === 'lots') {
        body = H.card({ tight: true, body: MES.grid.create({
          id: 'g-lots', rows: lots, pageSize: 20, exportName: 'lots',
          search: ['code', 'itemCode', 'supplierLot'],
          filters: [{ key: 'status', label: 'Status' }, { key: 'warehouseId', label: 'Warehouse', labelFn: (v) => DB.label('warehouses', v) }],
          columns: [
            { key: 'code', label: 'Lot', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'itemCode', label: 'Item', fmt: (r) => `<div class="mono">${esc(r.itemCode)}</div><div class="xs subtle">${esc(U.truncate(r.itemName, 34))}</div>` },
            { key: 'qty', label: 'Qty', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
            { key: 'originalQty', label: 'Received', align: 'right', fmt: (r) => U.fmtInt(r.originalQty) },
            { key: 'warehouseId', label: 'Location', fmt: (r) => `<div>${esc(DB.label('warehouses', r.warehouseId, 'code'))}</div><div class="xs subtle mono">${esc(DB.label('locations', r.locationId, 'code'))}</div>` },
            { key: 'supplierId', label: 'Supplier', fmt: (r) => esc(U.truncate(DB.label('suppliers', r.supplierId), 22)) },
            { key: 'supplierLot', label: 'Supplier lot', fmt: (r) => `<span class="mono xs">${esc(r.supplierLot || '—')}</span>` },
            { key: 'receivedAt', label: 'Received', fmt: (r) => esc(U.fmtDate(r.receivedAt)) },
            { key: 'expiryAt', label: 'Expiry', fmt: (r) => r.expiryAt ? `<span style="${r.expiryAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.expiryAt))}</span>` : '—' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => openLot(r.id)
        }) });
      } else if (invTab === 'moves') {
        body = H.card({ tight: true, body: MES.grid.create({
          id: 'g-moves', rows: moves, pageSize: 20, exportName: 'stock-movements',
          search: ['note'], filters: [{ key: 'type', label: 'Type' }],
          columns: [
            { key: 'at', label: 'Posted', fmt: (r) => esc(U.fmtStamp(r.at)) },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type.replace(/_/g, ' '), 'plain') },
            { key: 'itemId', label: 'Item', fmt: (r) => `<span class="mono">${esc(DB.label('items', r.itemId, 'code'))}</span>` },
            { key: 'lotId', label: 'Lot', fmt: (r) => `<span class="mono xs">${esc(DB.label('lots', r.lotId, 'code'))}</span>` },
            { key: 'qty', label: 'Qty', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
            { key: 'fromWh', label: 'From', fmt: (r) => esc(r.fromWh ? DB.label('warehouses', r.fromWh, 'code') : '—') },
            { key: 'toWh', label: 'To', fmt: (r) => esc(r.toWh ? DB.label('warehouses', r.toWh, 'code') : '—') },
            { key: 'refType', label: 'Reference', fmt: (r) => esc((r.refType || '') + ' ' + (r.refId || '')) },
            { key: 'userId', label: 'By', fmt: (r) => esc(DB.label('users', r.userId)) }
          ]
        }) });
      } else {
        body = `<div class="grid g-2-1">
          ${H.chartCard({ title: 'ABC / Pareto of inventory value', height: 280,
            chart: C.line({
              series: [{ name: 'Cumulative share', values: abc.slice(0, 60).map((r) => r.cumPct * 100), color: 'var(--chart-1)' }],
              labels: abc.slice(0, 60).map((r) => r.code), fmt: 'pct', dots: false, area: true, maxXLabels: 8,
              refLines: [{ value: 80, label: 'A / B boundary' }, { value: 95, label: 'B / C boundary', color: 'var(--fg-subtle)' }]
            }),
            note: `${abc.filter((r) => r.computedClass === 'A').length} items carry 80% of the value` })}
          ${H.chartCard({ title: 'Value by item type', height: 280,
            chart: C.donut({ size: 220, data: byType, centerValue: U.fmtCr(U.sumBy(byType, 'value')), centerLabel: 'total' }),
            legend: C.legend(byType.map((b, i) => ({ name: b.name, color: C.color(i), value: U.fmtCr(b.value) }))) })}
        </div>
        ${H.card({ title: 'Recomputed ABC classification', subtitle: 'Compared against the class held in the item master', tight: true, cls: 'mt16',
          body: MES.grid.create({
            id: 'g-abc', rows: abc.slice(0, 120), pageSize: 20, exportName: 'abc-analysis',
            search: ['code', 'name'], filters: [{ key: 'computedClass', label: 'Computed' }, { key: 'abc', label: 'Master' }],
            columns: [
              { key: 'code', label: 'Item', fmt: (r) => `<div class="mono b">${esc(r.code)}</div><div class="xs subtle">${esc(U.truncate(r.name, 40))}</div>` },
              { key: 'value', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.value) },
              { key: 'cumPct', label: 'Cumulative', align: 'right', fmt: (r) => U.fmtPct(r.cumPct, 1) },
              { key: 'abc', label: 'Master class', align: 'center', fmt: (r) => H.badge(r.abc, 'plain') },
              { key: 'computedClass', label: 'Computed', align: 'center', fmt: (r) => H.badge(r.computedClass, r.computedClass === 'A' ? 'accent' : 'plain') },
              { key: 'match', label: '', sortable: false, fmt: (r) => r.abc === r.computedClass ? '' : H.badge('Reclassify', 'warn') }
            ]
          }) })}`;
      }

      return H.page({
        title: 'Inventory',
        subtitle: `${U.fmtCr(MES.inventory.totalValue())} across ${U.fmtInt(DB.all('lots').length)} lots · ${U.fmtPctRaw(MES.inventory.accuracy(), 2)} count accuracy`,
        tabs: H.tabs(tabs, invTab, 'inv-tab'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Inventory value', value: U.fmtCr(MES.inventory.totalValue()), icon: 'warehouse' })}
          ${H.kpi({ label: 'Items below safety stock', value: U.fmtInt(belowSafety.length), icon: 'alert' })}
          ${H.kpi({ label: 'Stock on hold', value: U.fmtCr(U.sumBy(val, (v) => v.hold * v.stdCost)), icon: 'lock', foot: `<span class="muted">${U.fmtInt(DB.all('lots').filter((l) => l.status === 'HOLD').length)} lots quarantined</span>` })}
          ${H.kpi({ label: 'Ageing > 90 days', value: U.fmtCr(ageing[4].value), icon: 'clock', foot: `<span class="muted">${U.fmtInt(ageing[4].lots)} lots</span>` })}
        </div>${body}`
      });
    }
  });
  MES.actions['inv-tab'] = (el) => { invTab = el.getAttribute('data-tab'); App.render(); };

  function openItemStock(itemId) {
    const item = DB.get('items', itemId);
    const lots = MES.inventory.lotsFor(itemId);
    const moves = U.sortBy(DB.all('stockMoves').filter((m) => m.itemId === itemId), 'at', 'desc').slice(0, 20);
    H.drawer({
      title: item.code, subtitle: esc(item.name),
      body: H.kv([
        ['Type / group', esc(item.type + ' · ' + item.group)],
        ['UoM', esc(item.uom)], ['ABC', H.badge(item.abc, 'plain')],
        ['Standard cost', U.fmtINR(item.stdCost, 2)],
        ['Lead time', item.leadTimeDays + ' days'],
        ['Safety stock', U.fmtInt(item.safetyStock)],
        ['On hand', U.fmtInt(MES.inventory.onHand(itemId))],
        ['Available', U.fmtInt(MES.inventory.available(itemId))],
        ['Primary supplier', esc(DB.label('suppliers', item.primarySupplier))],
        ['HSN', esc(item.hsn)]
      ]) + H.card({ title: 'Lots', tight: true, cls: 'mt12', body: lots.length
        ? `<table class="tbl dense"><thead><tr><th>Lot</th><th>Location</th><th class="num">Qty</th><th>Status</th><th></th></tr></thead><tbody>
          ${lots.map((l) => `<tr><td class="mono xs">${esc(l.code)}</td>
            <td class="xs">${esc(DB.label('locations', l.locationId, 'code'))}</td>
            <td class="num">${U.fmtInt(l.qty)}</td><td>${H.status(l.status)}</td>
            <td>${RBAC.can('mat.count.post') ? `<button class="btn sm ghost" data-action="lot-adjust" data-id="${l.id}">Adjust</button>` : ''}</td></tr>`).join('')}</tbody></table>`
        : H.empty('No stock') })
      + H.card({ title: 'Recent movements', tight: true, cls: 'mt12', body: moves.length
        ? `<table class="tbl dense"><thead><tr><th>Date</th><th>Type</th><th class="num">Qty</th><th>Reference</th></tr></thead><tbody>
          ${moves.map((m) => `<tr><td class="xs">${esc(U.fmtStamp(m.at))}</td><td>${H.badge(m.type.replace(/_/g, ' '), 'plain')}</td>
            <td class="num">${U.fmtInt(m.qty)}</td><td class="xs">${esc((m.refType || '') + ' ' + (m.refId || ''))}</td></tr>`).join('')}</tbody></table>`
        : H.empty('No movements') })
    });
  }

  function openLot(id) {
    const l = DB.get('lots', id);
    const holds = DB.all('holds').filter((h) => h.refType === 'LOT' && h.refId === id);
    const trace = MES.serial.traceFromLot(id);
    H.drawer({
      title: 'Lot ' + l.code, subtitle: esc(l.itemCode + ' · ' + l.itemName),
      footer: `${RBAC.can('exec.hold.apply') && l.status === 'AVAILABLE' ? `<button class="btn" data-action="lot-hold" data-id="${id}">Place on hold</button>` : ''}
        ${RBAC.can('qual.release.lot') && l.status !== 'AVAILABLE' ? `<button class="btn primary" data-action="lot-release" data-id="${id}">Release to stock</button>` : ''}
        ${RBAC.can('mat.stock.move') ? `<button class="btn" data-action="lot-transfer" data-id="${id}">Transfer</button>` : ''}`,
      body: H.kv([
        ['Item', `<span class="mono">${esc(l.itemCode)}</span>`],
        ['Quantity', U.fmtInt(l.qty) + ' of ' + U.fmtInt(l.originalQty) + ' ' + esc(l.uom)],
        ['Warehouse', esc(DB.label('warehouses', l.warehouseId))],
        ['Location', `<span class="mono">${esc(DB.label('locations', l.locationId, 'code'))}</span>`],
        ['Supplier', esc(DB.label('suppliers', l.supplierId))],
        ['Supplier lot', `<span class="mono">${esc(l.supplierLot || '—')}</span>`],
        ['GRN', l.grnId ? esc(DB.label('grns', l.grnId, 'number')) : '—'],
        ['Received', esc(U.fmtDateTime(l.receivedAt))],
        ['Expiry', l.expiryAt ? esc(U.fmtDate(l.expiryAt)) : '—'],
        ['Unit cost', U.fmtINR(l.unitCost, 2)],
        ['Value', U.fmtCr(l.qty * l.unitCost)],
        ['Status', H.status(l.status)],
        ['Hold reason', l.holdReason ? esc(l.holdReason) : '—']
      ]) + (trace && trace.unitCount ? H.card({ title: 'Consumed in production', tight: true, cls: 'mt12',
        body: `<div class="card-body">${H.kv([['Units built', U.fmtInt(trace.unitCount)], ['Work orders', String(trace.wos.length)],
          ['Cartons', String(trace.cartons.length)], ['Shipments', String(trace.shipments.length)]])}
          <button class="btn sm mt8" data-action="trace-lot" data-id="${id}">Open forward trace</button></div>` }) : '')
      + (holds.length ? H.card({ title: 'Hold history', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Raised</th><th>Reason</th><th>By</th><th>Status</th></tr></thead><tbody>
        ${holds.map((h) => `<tr><td class="xs">${esc(U.fmtDateTime(h.raisedAt))}</td><td class="small">${esc(h.reason)}</td>
          <td class="xs">${esc(DB.label('users', h.raisedBy))}</td><td>${H.status(h.status)}</td></tr>`).join('')}</tbody></table>` }) : '')
    });
  }

  MES.actions['lot-adjust'] = function (el) {
    const lot = DB.get('lots', el.getAttribute('data-id'));
    H.modal({
      title: 'Adjust lot ' + lot.code, size: 'narrow',
      body: H.field({ label: 'System quantity', name: 'sys', value: lot.qty, disabled: true })
        + H.field({ label: 'Counted quantity', name: 'qty', type: 'number', value: lot.qty, style: 'margin-top:12px' })
        + H.field({ label: 'Reason', name: 'reason', style: 'margin-top:12px', placeholder: 'Cycle count variance, damage, …' }),
      okText: 'Post adjustment',
      onOk: (d) => {
        const r = E.try('stock.adjust', { lotId: lot.id, qty: Number(d.qty), reason: d.reason });
        if (r.ok) { H.ok('Adjustment posted'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['lot-hold'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Place lot on hold', size: 'narrow',
      body: H.field({ label: 'Reason', name: 'reason', type: 'textarea', rows: 2 }),
      okText: 'Hold',
      onOk: (d) => { const r = E.try('lot.hold', { lotId: id, reason: d.reason }); if (r.ok) { H.ok('Lot quarantined'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };
  MES.actions['lot-release'] = function (el) {
    const id = el.getAttribute('data-id');
    H.signature({
      meaning: 'Release of finished lot to saleable stock',
      onSign: (d) => { const r = E.try('lot.release', { lotId: id }, { comment: d.comment }); if (r.ok) { H.ok('Lot released'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };
  MES.actions['lot-transfer'] = function (el) {
    const lot = DB.get('lots', el.getAttribute('data-id'));
    H.modal({
      title: 'Transfer lot ' + lot.code, size: 'narrow',
      body: H.field({ label: 'Quantity', name: 'qty', type: 'number', value: lot.qty, min: 1 })
        + H.field({ label: 'Destination warehouse', name: 'toWh', type: 'select', style: 'margin-top:12px', options: DB.all('warehouses').map((w) => ({ value: w.id, label: w.name })) })
        + H.field({ label: 'Note', name: 'note', style: 'margin-top:12px' }),
      okText: 'Transfer',
      onOk: (d) => { const r = E.try('stock.transfer', { lotId: lot.id, qty: Number(d.qty), toWh: d.toWh, note: d.note }); if (r.ok) { H.ok('Stock transferred'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };

  /* ====================================================== GOODS RECEIPT === */
  App.register('/materials/grn', {
    title: 'Goods receipt',
    perm: 'mat.stock.view',
    render() {
      const grns = U.sortBy(DB.all('grns'), 'receivedAt', 'desc');
      const pos = U.sortBy(DB.all('purchaseOrders'), 'orderedAt', 'desc');
      const overdue = pos.filter((p) => p.status === 'OVERDUE');
      const lines = DB.all('grnLines');
      const rejected = U.sumBy(lines, 'rejectedQty');
      const received = U.sumBy(lines, 'receivedQty');
      return H.page({
        title: 'Goods receipt & incoming quality',
        subtitle: `${grns.length} receipts · incoming reject rate ${received ? U.fmtNum((rejected / received) * 1e6, 0) : 0} ppm`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Receipts (120 d)', value: U.fmtInt(grns.length), icon: 'truck' })}
          ${H.kpi({ label: 'Received value', value: U.fmtCr(U.sumBy(grns, 'value')), icon: 'warehouse' })}
          ${H.kpi({ label: 'Incoming reject rate', value: U.fmtInt(received ? (rejected / received) * 1e6 : 0), unit: 'ppm', icon: 'alert' })}
          ${H.kpi({ label: 'Overdue purchase orders', value: U.fmtInt(overdue.length), icon: 'clock' })}
        </div>
        <div class="grid g2">
          ${H.card({ title: 'Goods receipt notes', tight: true, body: MES.grid.create({
            id: 'g-grn', rows: grns, pageSize: 14, exportName: 'grn',
            search: ['number', 'supplierName', 'invoiceNo'],
            columns: [
              { key: 'number', label: 'GRN', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
              { key: 'supplierName', label: 'Supplier', fmt: (r) => esc(U.truncate(r.supplierName, 30)) },
              { key: 'receivedAt', label: 'Received', fmt: (r) => esc(U.fmtDateTime(r.receivedAt)) },
              { key: 'lineCount', label: 'Lines', align: 'right' },
              { key: 'value', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.value) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ],
            onRow: (r) => openGrn(r.id)
          }) })}
          ${H.card({ title: 'Purchase orders', tight: true, body: MES.grid.create({
            id: 'g-po', rows: pos, pageSize: 14, exportName: 'purchase-orders',
            search: ['number', 'supplierName'], filters: [{ key: 'status', label: 'Status' }],
            columns: [
              { key: 'number', label: 'PO', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
              { key: 'supplierName', label: 'Supplier', fmt: (r) => esc(U.truncate(r.supplierName, 26)) },
              { key: 'etaAt', label: 'ETA', fmt: (r) => `<span style="${r.status === 'OVERDUE' ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.etaAt))}</span>` },
              { key: 'lineCount', label: 'Lines', align: 'right' },
              { key: 'value', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.value) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ]
          }) })}
        </div>`
      });
    }
  });
  function openGrn(id) {
    const g = DB.get('grns', id);
    const lines = DB.by('grnLines', 'grnId', id);
    H.drawer({
      title: g.number, subtitle: esc(g.supplierName),
      body: H.kv([
        ['Purchase order', esc(g.poNumber)], ['Supplier', esc(g.supplierName)],
        ['Received', esc(U.fmtDateTime(g.receivedAt)) + ' by ' + esc(DB.label('users', g.receivedBy))],
        ['Invoice', esc(g.invoiceNo)], ['e-Way bill', `<span class="mono">${esc(g.ewayBill)}</span>`],
        ['Vehicle', `<span class="mono">${esc(g.vehicleNo)}</span>`],
        ['Warehouse', esc(DB.label('warehouses', g.warehouseId))],
        ['Value', U.fmtCr(g.value)], ['Status', H.status(g.status)]
      ]) + H.card({ title: 'Lines', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Accepted</th><th class="num">Rejected</th><th>IQC</th><th>Lot</th></tr></thead><tbody>
        ${lines.map((l) => `<tr><td class="mono">${esc(l.itemCode)}</td>
          <td class="num">${U.fmtInt(l.orderedQty)}</td><td class="num">${U.fmtInt(l.receivedQty)}</td>
          <td class="num">${U.fmtInt(l.acceptedQty)}</td>
          <td class="num">${l.rejectedQty ? `<span style="color:var(--danger)">${U.fmtInt(l.rejectedQty)}</span>` : '—'}</td>
          <td>${l.inspectionRequired ? H.status(l.inspectionResult) : '<span class="subtle">n/a</span>'}</td>
          <td class="mono xs">${esc(DB.label('lots', l.lotId, 'code'))}</td></tr>`).join('')}</tbody></table>` })
    });
  }

  /* ======================================================= LINE FEEDING === */
  App.register('/materials/kanban', {
    title: 'Line feeding',
    perm: 'mat.stock.view',
    render() {
      const cards = DB.all('kanbanCards');
      const need = cards.filter((c) => c.status !== 'OK');
      const picks = U.sortBy(DB.all('pickLists'), 'createdAt', 'desc');
      return H.page({
        title: 'Line feeding & kanban',
        subtitle: `${need.length} of ${cards.length} bins need replenishment`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Kanban loops', value: U.fmtInt(cards.length), icon: 'refresh' })}
          ${H.kpi({ label: 'Replenishment due', value: U.fmtInt(cards.filter((c) => c.status === 'REPLENISH').length), icon: 'alert' })}
          ${H.kpi({ label: 'Critical bins', value: U.fmtInt(cards.filter((c) => c.status === 'CRITICAL').length), icon: 'alert' })}
          ${H.kpi({ label: 'Open pick lists', value: U.fmtInt(picks.filter((p) => p.status !== 'PICKED').length), icon: 'clipboard' })}
        </div>
        ${H.card({ title: 'Kanban board', tight: true, body: MES.grid.create({
          id: 'g-kanban', rows: U.sortBy(cards, (c) => c.onHandQty / (c.binQty || 1)), pageSize: 20, exportName: 'kanban',
          search: ['itemCode', 'itemName'], filters: [{ key: 'status', label: 'Status' }, { key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }],
          columns: [
            { key: 'itemCode', label: 'Item', fmt: (r) => `<div class="mono b">${esc(r.itemCode)}</div><div class="xs subtle">${esc(U.truncate(r.itemName, 40))}</div>` },
            { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId)) },
            { key: 'binQty', label: 'Bin size', align: 'right', fmt: (r) => U.fmtInt(r.binQty) },
            { key: 'onHandQty', label: 'Line-side', align: 'right', fmt: (r) => U.fmtInt(r.onHandQty) },
            { key: 'fill', label: 'Fill level', sortVal: (r) => r.onHandQty / (r.binQty || 1), fmt: (r) => {
              const f = r.onHandQty / (r.binQty || 1);
              return `<div style="width:120px">${H.progress(f, f < 0.15 ? 'var(--danger)' : f < 0.35 ? 'var(--warn)' : 'var(--ok)')}</div>`;
            } },
            { key: 'cycleMin', label: 'Loop', align: 'right', fmt: (r) => r.cycleMin + ' min' },
            { key: 'lastReplenishedAt', label: 'Last fed', fmt: (r) => esc(U.fmtAgo(r.lastReplenishedAt)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => RBAC.can('mat.issue.post') && r.status !== 'OK'
              ? `<button class="btn sm" data-action="kanban-feed" data-id="${r.id}">Replenish</button>` : '' }
          ]
        }) })}
        ${H.card({ title: 'Pick lists', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-picks', rows: picks, pageSize: 12, exportName: 'pick-lists',
          search: ['number', 'woNumber'], filters: [{ key: 'status', label: 'Status' }],
          columns: [
            { key: 'number', label: 'Pick list', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'woNumber', label: 'Work order', fmt: (r) => `<span class="mono">${esc(r.woNumber)}</span>` },
            { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId)) },
            { key: 'lineCount', label: 'Lines', align: 'right' },
            { key: 'createdAt', label: 'Created', fmt: (r) => esc(U.fmtDateTime(r.createdAt)) },
            { key: 'pickedBy', label: 'Picker', fmt: (r) => esc(DB.label('users', r.pickedBy)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => {
            const ls = DB.by('pickListLines', 'pickListId', r.id);
            H.drawer({ title: r.number, subtitle: 'Work order ' + esc(r.woNumber),
              body: `<table class="tbl dense"><thead><tr><th>Item</th><th class="num">Required</th><th class="num">Picked</th><th>From</th><th>Status</th></tr></thead><tbody>
                ${ls.map((l) => `<tr><td class="mono">${esc(l.itemCode)}</td><td class="num">${U.fmtInt(l.requiredQty)}</td>
                  <td class="num">${U.fmtInt(l.pickedQty)}</td><td class="xs">${esc(DB.label('locations', l.fromLoc, 'code'))}</td>
                  <td>${H.status(l.status)}</td></tr>`).join('')}</tbody></table>` });
          }
        }) })}`
      });
    }
  });
  MES.actions['kanban-feed'] = function (el) {
    const card = DB.get('kanbanCards', el.getAttribute('data-id'));
    const lot = DB.by('lots', 'itemId', card.itemId).filter((l) => l.status === 'AVAILABLE' && l.qty > 0)[0];
    if (!lot) return H.err('No stock available', card.itemCode + ' has no available lot in the store');
    const qty = Math.min(lot.qty, card.binQty - card.onHandQty);
    const r = E.try('stock.issue', { lotId: lot.id, qty, woId: null, note: 'Kanban replenishment to ' + card.lineId });
    if (r.ok) { card.onHandQty += qty; card.lastReplenishedAt = Date.now(); card.status = 'OK'; H.ok('Bin replenished', U.fmtInt(qty) + ' × ' + card.itemCode); App.refresh(); }
    else H.err('Failed', r.error.message);
  };

  /* ====================================================== CYCLE COUNTING == */
  App.register('/materials/counts', {
    title: 'Cycle counting',
    perm: 'mat.stock.view',
    render() {
      const counts = U.sortBy(DB.all('cycleCounts'), 'scheduledAt', 'desc');
      const posted = counts.filter((c) => c.status === 'POSTED');
      return H.page({
        title: 'Cycle counting',
        subtitle: `Rolling ABC cycle count programme — ${U.fmtPctRaw(MES.inventory.accuracy(), 2)} accuracy over the last ${posted.length} counts`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Inventory accuracy', value: U.fmtNum(MES.inventory.accuracy(), 2), unit: '%', rawValue: MES.inventory.accuracy(), target: 99.5, targetDisplay: '99.5%' })}
          ${H.kpi({ label: 'Counts posted', value: U.fmtInt(posted.length), icon: 'check' })}
          ${H.kpi({ label: 'Open counts', value: U.fmtInt(counts.length - posted.length), icon: 'clipboard' })}
          ${H.kpi({ label: 'Variance value', value: U.fmtCr(U.sumBy(counts, 'varianceValue')), icon: 'alert' })}
        </div>
        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-counts', rows: counts, pageSize: 20, exportName: 'cycle-counts',
          search: ['number'], filters: [{ key: 'status', label: 'Status' }, { key: 'method', label: 'Method' }, { key: 'warehouseId', label: 'Warehouse', labelFn: (v) => DB.label('warehouses', v) }],
          columns: [
            { key: 'number', label: 'Count', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'warehouseId', label: 'Warehouse', fmt: (r) => esc(DB.label('warehouses', r.warehouseId)) },
            { key: 'method', label: 'Method', fmt: (r) => H.badge(r.method.replace(/_/g, ' '), 'plain') },
            { key: 'scheduledAt', label: 'Date', fmt: (r) => esc(U.fmtDate(r.scheduledAt)) },
            { key: 'lineCount', label: 'Lines', align: 'right' },
            { key: 'varianceCount', label: 'Variances', align: 'right', fmt: (r) => r.varianceCount ? `<span style="color:var(--warn)">${r.varianceCount}</span>` : '—' },
            { key: 'accuracyPct', label: 'Accuracy', align: 'right', fmt: (r) => U.fmtNum(r.accuracyPct, 2) + '%' },
            { key: 'varianceValue', label: 'Variance value', align: 'right', fmt: (r) => U.fmtCr(r.varianceValue) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => r.status !== 'POSTED' && RBAC.can('mat.count.post')
              ? `<button class="btn sm primary" data-action="count-post" data-id="${r.id}">Post</button>` : '' }
          ],
          onRow: (r) => {
            const ls = DB.by('cycleCountLines', 'countId', r.id);
            H.drawer({ title: r.number, subtitle: esc(DB.label('warehouses', r.warehouseId)),
              body: `<table class="tbl dense"><thead><tr><th>Item</th><th>Location</th><th class="num">System</th><th class="num">Counted</th><th class="num">Variance</th></tr></thead><tbody>
                ${ls.map((l) => `<tr><td class="mono">${esc(l.itemCode)}</td><td class="xs">${esc(DB.label('locations', l.locationId, 'code'))}</td>
                  <td class="num">${U.fmtInt(l.systemQty)}</td><td class="num">${U.fmtInt(l.countedQty)}</td>
                  <td class="num" style="${l.variance ? 'color:var(--warn)' : ''}">${l.variance ? U.fmtDelta(l.variance, 0) : '—'}</td></tr>`).join('')}</tbody></table>` });
          }
        }) })}`
      });
    }
  });
  MES.actions['count-post'] = function (el) {
    const r = E.try('count.post', { id: el.getAttribute('data-id') });
    if (r.ok) { H.ok('Count posted', 'Adjustments written to stock'); App.refresh(); } else H.err('Failed', r.error.message);
  };

  /* =========================================================== DISPATCH === */
  App.register('/materials/shipments', {
    title: 'Dispatch',
    perm: 'mat.stock.view',
    render() {
      const ships = U.sortBy(DB.all('shipments'), 'shippedAt', 'desc');
      const otd = MES.planning.otd(30);
      const byMonth = U.groupBy(ships, (s) => U.monthKey(s.shippedAt));
      const months = Array.from(byMonth.keys()).sort();
      return H.page({
        title: 'Dispatch',
        subtitle: `${U.fmtInt(ships.length)} shipments · ${U.fmtCompact(U.sumBy(ships, 'units'))} units dispatched`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'On-time delivery (30d)', value: U.fmtNum(otd.pct, 1), unit: '%', rawValue: otd.pct, target: 95, targetDisplay: '95%' })}
          ${H.kpi({ label: 'Units dispatched', value: U.fmtCompact(U.sumBy(ships, 'units')), icon: 'truck' })}
          ${H.kpi({ label: 'Invoiced value', value: U.fmtCr(U.sumBy(ships, 'invoiceValue')), icon: 'warehouse' })}
          ${H.kpi({ label: 'Serial files sent', value: U.fmtInt(ships.filter((s) => s.serialFileSent).length), icon: 'barcode', foot: '<span class="muted">export & e-commerce customers</span>' })}
        </div>
        ${H.chartCard({ title: 'Dispatched units by month', height: 220,
          chart: C.bar({ series: [{ name: 'Units', values: months.map((m) => U.sumBy(byMonth.get(m), 'units')), color: 'var(--chart-1)' }], labels: months, fmt: 'compact' }) })}
        ${H.card({ tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-ship', rows: ships, pageSize: 20, exportName: 'shipments',
          search: ['number', 'customerName', 'awb', 'invoiceNo'],
          filters: [{ key: 'channel', label: 'Channel' }, { key: 'transporter', label: 'Transporter' }, { key: 'status', label: 'Status' }],
          columns: [
            { key: 'number', label: 'Shipment', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'customerName', label: 'Customer', fmt: (r) => `<div>${esc(U.truncate(r.customerName, 28))}</div><div class="xs subtle">${esc(r.destination)}</div>` },
            { key: 'shippedAt', label: 'Dispatched', fmt: (r) => esc(U.fmtDate(r.shippedAt)) },
            { key: 'units', label: 'Units', align: 'right', fmt: (r) => U.fmtInt(r.units) },
            { key: 'cartons', label: 'Cartons', align: 'right' },
            { key: 'transporter', label: 'Transporter', fmt: (r) => esc(r.transporter) },
            { key: 'awb', label: 'AWB', fmt: (r) => `<span class="mono xs">${esc(r.awb)}</span>` },
            { key: 'invoiceValue', label: 'Invoice', align: 'right', fmt: (r) => U.fmtCr(r.invoiceValue) },
            { key: 'onTime', label: 'On time', align: 'center', fmt: (r) => r.onTime ? H.badge('Yes', 'ok') : H.badge('Late', 'danger') },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          footer: [{ key: 'units', agg: 'sum' }, { key: 'invoiceValue', agg: 'sum', fmt: (v) => U.fmtCr(v) }],
          onRow: (r) => {
            const ls = DB.by('shipmentLines', 'shipmentId', r.id);
            H.drawer({ title: r.number, subtitle: esc(r.customerName),
              body: H.kv([['Sales order', esc(r.soNumber)], ['Dispatched', esc(U.fmtDateTime(r.shippedAt))],
                ['Transporter', esc(r.transporter)], ['AWB', `<span class="mono">${esc(r.awb)}</span>`],
                ['Vehicle', `<span class="mono">${esc(r.vehicleNo)}</span>`], ['e-Way bill', `<span class="mono">${esc(r.ewayBill)}</span>`],
                ['Invoice', esc(r.invoiceNo) + ' · ' + U.fmtCr(r.invoiceValue)],
                ['Units / cartons / pallets', `${U.fmtInt(r.units)} / ${r.cartons} / ${r.pallets}`],
                ['Serial file', r.serialFileSent ? H.badge('Sent with ASN', 'ok') : H.badge('Not required', 'plain')],
                ['Proof of delivery', r.podAt ? esc(U.fmtDate(r.podAt)) : 'pending'],
                ['On time', r.onTime ? H.badge('Yes', 'ok') : H.badge('Late', 'danger')]])
                + H.card({ title: 'Lines', tight: true, cls: 'mt12', body: `<table class="tbl dense"><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Value</th></tr></thead><tbody>
                  ${ls.map((l) => `<tr><td class="mono">${esc(l.itemCode)}</td><td class="num">${U.fmtInt(l.qty)}</td>
                    <td class="num">${U.fmtINR(l.price)}</td><td class="num">${U.fmtCr(l.value)}</td></tr>`).join('')}</tbody></table>` }) });
          }
        }) })}`
      });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);

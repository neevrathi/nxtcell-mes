/* ==========================================================================
 * Nxtcell MES — views/planning.js
 * Demand and master schedule, finite-capacity scheduling board, and the
 * material-availability gate.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ====================================================== DEMAND & MPS ==== */
  let demandTab = 'orders';
  App.register('/planning/demand', {
    title: 'Demand & master schedule',
    perm: 'plan.demand.view',
    render() {
      const sos = U.sortBy(DB.all('salesOrders'), 'orderedAt', 'desc');
      const lines = DB.all('salesOrderLines');
      const open = lines.filter((l) => l.openQty > 0);
      const fgItems = DB.all('items').filter((i) => i.type === 'FG');
      const weeks = U.uniq(DB.all('mps').map((m) => m.week)).sort();
      const mpsByWeek = U.groupBy(DB.all('mps'), 'week');
      const demandSeries = weeks.map((w) => U.sumBy(mpsByWeek.get(w) || [], 'demandQty'));
      const planSeries = weeks.map((w) => U.sumBy(mpsByWeek.get(w) || [], 'planQty'));
      const suggestions = MES.planning.suggestOrders();

      const fcMonths = U.uniq(DB.all('forecasts').map((f) => f.period)).sort();
      const fcByMonth = fcMonths.map((m) => U.sumBy(DB.all('forecasts').filter((f) => f.period === m), 'qty'));

      const tabs = [
        { key: 'orders', label: 'Sales orders', count: sos.length },
        { key: 'mps', label: 'Master schedule', count: DB.all('mps').length },
        { key: 'forecast', label: 'Forecast', count: DB.all('forecasts').length },
        { key: 'suggest', label: 'Order proposals', count: suggestions.length }
      ];

      let body = '';
      if (demandTab === 'orders') {
        body = H.card({ tight: true, body: MES.grid.create({
          id: 'g-so', rows: sos, pageSize: 20, exportName: 'sales-orders',
          search: ['number', 'customerName'],
          filters: [{ key: 'status', label: 'Status' }, { key: 'channel', label: 'Channel' }, { key: 'priority', label: 'Priority' }],
          columns: [
            { key: 'number', label: 'Order', fmt: (r) => `<span class="b mono">${esc(r.number)}</span>` },
            { key: 'customerName', label: 'Customer', fmt: (r) => `<div>${esc(r.customerName)}</div><div class="xs subtle">${esc(r.channel)}</div>` },
            { key: 'orderedAt', label: 'Ordered', fmt: (r) => esc(U.fmtDate(r.orderedAt)) },
            { key: 'promisedAt', label: 'Promised', fmt: (r) => `<span style="${r.promisedAt < Date.now() && r.status !== 'SHIPPED' ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.promisedAt))}</span>` },
            { key: 'lines', label: 'Lines', align: 'right', sortVal: (r) => DB.by('salesOrderLines', 'soId', r.id).length, fmt: (r) => DB.by('salesOrderLines', 'soId', r.id).length },
            { key: 'qty', label: 'Units', align: 'right', sortVal: (r) => U.sumBy(DB.by('salesOrderLines', 'soId', r.id), 'qty'), fmt: (r) => U.fmtInt(U.sumBy(DB.by('salesOrderLines', 'soId', r.id), 'qty')) },
            { key: 'value', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.value) },
            { key: 'priority', label: 'Priority', fmt: (r) => H.status(r.priority) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          footer: [{ key: 'value', agg: 'sum', fmt: (v) => U.fmtCr(v) }],
          onRow: (r) => openSo(r.id)
        }) });
      } else if (demandTab === 'mps') {
        const rows = fgItems.map((it) => {
          const cells = weeks.map((w) => {
            const m = (mpsByWeek.get(w) || []).find((x) => x.itemId === it.id);
            return m || { demandQty: 0, planQty: 0, week: w, firmed: false };
          });
          return { item: it, cells, total: U.sumBy(cells, 'planQty') };
        });
        body = H.card({
          title: 'Master production schedule', subtitle: 'Weekly buckets — demand against plan',
          tight: true,
          body: `<div class="tbl-wrap"><table class="tbl dense"><thead><tr><th>Item</th>${weeks.map((w) => `<th class="num">${esc(w.replace('2026-', ''))}</th>`).join('')}<th class="num">Total</th></tr></thead><tbody>
            ${rows.map((r) => `<tr><td><div class="b mono">${esc(r.item.code)}</div><div class="xs subtle">${esc(U.truncate(r.item.name, 30))}</div></td>
              ${r.cells.map((c) => `<td class="num" title="Demand ${U.fmtInt(c.demandQty)} / Plan ${U.fmtInt(c.planQty)}">
                <div style="${c.firmed ? 'font-weight:600' : 'opacity:.72'}">${c.planQty ? U.fmtCompact(c.planQty) : '—'}</div>
                <div class="xs subtle">${c.demandQty ? U.fmtCompact(c.demandQty) : ''}</div></td>`).join('')}
              <td class="num b">${U.fmtCompact(r.total)}</td></tr>`).join('')}
          </tbody></table></div>`,
          foot: 'Bold = firmed bucket. Upper figure is the plan, lower figure is confirmed demand.'
        }) + H.chartCard({
          title: 'Demand vs plan by week', height: 250, cls: 'mt12',
          chart: C.bar({
            series: [{ name: 'Confirmed demand', values: demandSeries, color: 'var(--chart-1)' },
              { name: 'Master plan', values: planSeries, color: 'var(--chart-3)' }],
            labels: weeks.map((w) => w.replace('2026-', '')), fmt: 'compact'
          }),
          legend: C.legend([{ name: 'Confirmed demand', color: 'var(--chart-1)' }, { name: 'Master plan', color: 'var(--chart-3)' }])
        });
      } else if (demandTab === 'forecast') {
        body = H.chartCard({
          title: 'Rolling demand forecast', subtitle: 'Version FC-2026-08-R2', height: 260,
          chart: C.bar({ series: [{ name: 'Forecast', values: fcByMonth, color: 'var(--chart-2)' }], labels: fcMonths, fmt: 'compact' })
        }) + H.card({
          tight: true, cls: 'mt12', body: MES.grid.create({
            id: 'g-fc', rows: DB.all('forecasts'), pageSize: 20, exportName: 'forecast',
            search: ['itemCode'], filters: [{ key: 'period', label: 'Period' }, { key: 'confidence', label: 'Confidence' }],
            columns: [
              { key: 'itemCode', label: 'Item', fmt: (r) => `<span class="mono">${esc(r.itemCode)}</span>` },
              { key: 'period', label: 'Period' },
              { key: 'qty', label: 'Forecast qty', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
              { key: 'confidence', label: 'Confidence', fmt: (r) => H.badge(r.confidence, r.confidence === 'HIGH' ? 'ok' : r.confidence === 'LOW' ? 'warn' : 'info') },
              { key: 'version', label: 'Version' }
            ],
            footer: [{ key: 'qty', agg: 'sum' }]
          })
        });
      } else {
        body = H.card({
          title: 'Suggested work orders',
          subtitle: 'Net requirement = open demand + safety stock − stock − work in progress',
          tight: true,
          body: suggestions.length ? `<table class="tbl"><thead><tr><th>Item</th><th class="num">Open demand</th><th class="num">Safety stock</th><th class="num">Stock</th><th class="num">WIP</th><th class="num">Suggested</th><th>Line</th><th></th></tr></thead><tbody>
            ${suggestions.map((s) => `<tr>
              <td><div class="b mono">${esc(s.code)}</div><div class="xs subtle">${esc(U.truncate(s.name, 38))}</div></td>
              <td class="num">${U.fmtInt(s.demand)}</td><td class="num">${U.fmtInt(s.safetyStock)}</td>
              <td class="num">${U.fmtInt(s.stock)}</td><td class="num">${U.fmtInt(s.wip)}</td>
              <td class="num b" style="color:var(--accent)">${U.fmtInt(s.suggestQty)}</td>
              <td class="small">${esc(s.line ? DB.label('lines', s.line) : '—')}</td>
              <td>${RBAC.can('plan.wo.create') ? `<button class="btn sm primary" data-action="plan-accept" data-code="${esc(s.code)}" data-qty="${s.suggestQty}" data-line="${esc(s.line || '')}">Create order</button>` : ''}</td>
            </tr>`).join('')}</tbody></table>` : H.empty('Demand is fully covered by stock and work in progress', 'check')
        });
      }

      return H.page({
        title: 'Demand & master schedule',
        subtitle: `${U.fmtInt(open.length)} open order lines · ${U.fmtCompact(U.sumBy(open, 'openQty'))} units to ship · ${U.fmtCr(U.sumBy(DB.all('salesOrders').filter((s) => s.status !== 'SHIPPED'), 'value'))} open value`,
        tabs: H.tabs(tabs, demandTab, 'demand-tab'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Open order value', value: U.fmtCr(U.sumBy(DB.all('salesOrders').filter((s) => s.status !== 'SHIPPED'), 'value')), icon: 'clipboard' })}
          ${H.kpi({ label: 'Units to ship', value: U.fmtCompact(U.sumBy(open, 'openQty')), unit: 'u', icon: 'truck' })}
          ${H.kpi({ label: 'Past due lines', value: U.fmtInt(open.filter((l) => l.promisedAt < Date.now()).length), icon: 'alert' })}
          ${H.kpi({ label: 'On-time delivery (30d)', value: U.fmtNum(MES.planning.otd(30).pct, 1), unit: '%', rawValue: MES.planning.otd(30).pct, target: 95, targetDisplay: '95%' })}
        </div>${body}`
      });
    }
  });
  MES.actions['demand-tab'] = (el) => { demandTab = el.getAttribute('data-tab'); App.render(); };
  MES.actions['plan-accept'] = function (el) {
    const r = E.try('wo.create', { itemCode: el.getAttribute('data-code'), qty: Number(el.getAttribute('data-qty')), lineId: el.getAttribute('data-line') || undefined });
    if (r.ok) { H.ok('Created ' + r.result.wo.number); App.refresh(); } else H.err('Failed', r.error.message);
  };

  function openSo(id) {
    const so = DB.get('salesOrders', id);
    const lines = DB.by('salesOrderLines', 'soId', id);
    const ships = DB.all('shipments').filter((s) => s.soId === id);
    H.drawer({
      title: so.number, subtitle: esc(so.customerName) + ' · ' + H.status(so.status),
      body: `${H.kv([
        ['Customer', esc(so.customerName)], ['Channel', esc(so.channel)],
        ['Ordered', esc(U.fmtDate(so.orderedAt))], ['Promised', esc(U.fmtDate(so.promisedAt))],
        ['Incoterm', esc(so.incoterm)], ['Value', U.fmtCr(so.value) + ' ' + esc(so.currency)],
        ['Serial file required', so.requiresSerialFile ? 'Yes — IMEI list sent with the ASN' : 'No']
      ])}
      ${H.card({ title: 'Order lines', tight: true, cls: 'mt12', body: `<table class="tbl dense"><thead><tr><th>Item</th><th>Colour</th><th class="num">Ordered</th><th class="num">Shipped</th><th class="num">Open</th><th class="num">Price</th><th>Status</th></tr></thead><tbody>
        ${lines.map((l) => `<tr><td><div class="b mono">${esc(l.itemCode)}</div><div class="xs subtle">${esc(U.truncate(l.itemName, 34))}</div></td>
          <td class="small">${esc(l.colorVariant || '—')}</td>
          <td class="num">${U.fmtInt(l.qty)}</td><td class="num">${U.fmtInt(l.shippedQty)}</td>
          <td class="num">${U.fmtInt(l.openQty)}</td><td class="num">${U.fmtINR(l.price)}</td>
          <td>${H.status(l.status)}</td></tr>`).join('')}</tbody></table>` })}
      ${ships.length ? H.card({ title: 'Shipments', tight: true, cls: 'mt12', body: `<table class="tbl dense"><thead><tr><th>Shipment</th><th>Date</th><th class="num">Units</th><th>Transporter</th><th>AWB</th><th>On time</th></tr></thead><tbody>
        ${ships.map((s) => `<tr><td class="mono">${esc(s.number)}</td><td>${esc(U.fmtDate(s.shippedAt))}</td>
          <td class="num">${U.fmtInt(s.units)}</td><td class="small">${esc(s.transporter)}</td>
          <td class="mono xs">${esc(s.awb)}</td><td>${s.onTime ? H.badge('On time', 'ok') : H.badge('Late', 'danger')}</td></tr>`).join('')}</tbody></table>` }) : ''}`
    });
  }

  /* ==================================================== SCHEDULING BOARD == */
  let boardDays = 3;
  App.register('/planning/board', {
    title: 'Scheduling board',
    perm: 'plan.wo.view',
    render() {
      const plantId = RBAC.plantId();
      const lines = DB.all('lines').filter((l) => l.plantId === plantId);
      const from = U.startOfDay(Date.now());
      const to = from + boardDays * 86400000;
      const rows = lines.map((l) => ({
        label: l.code,
        bars: DB.by('workOrders', 'lineId', l.id)
          .filter((w) => w.plannedEnd >= from && w.plannedStart <= to && w.status !== 'CANCELLED')
          .map((w) => ({
            id: w.id, start: w.plannedStart, end: w.plannedEnd,
            text: w.itemCode.replace(/^(FG|SF)-/, '') + ' · ' + U.fmtCompact(w.qty),
            color: w.status === 'IN_PROGRESS' ? 'var(--ok)' : w.status === 'RELEASED' ? 'var(--chart-1)'
              : w.status === 'COMPLETED' ? 'var(--fg-subtle)' : w.status === 'ON_HOLD' ? 'var(--danger)' : 'var(--chart-4)',
            stroke: w.priority === 'URGENT' ? 'var(--danger)' : 'transparent',
            title: `${w.number}\n${w.itemCode} · ${U.fmtInt(w.qty)} ${w.uom}\n${w.status} · ${w.priority}\n${U.fmtDateTime(w.plannedStart)} → ${U.fmtDateTime(w.plannedEnd)}`
          }))
      }));
      const loads = lines.map((l) => MES.planning.lineLoad(l.id, from, to));

      return H.page({
        title: 'Scheduling board',
        subtitle: 'Finite-capacity view of the released and planned order book',
        actions: `${H.pills([{ key: '1', label: '1 day' }, { key: '3', label: '3 days' }, { key: '7', label: '1 week' }, { key: '14', label: '2 weeks' }], String(boardDays), 'board-range')}
          <button class="btn sm" data-action="board-optimise">${H.icon('activity', 14)} Optimise sequence</button>`,
        body: `${H.card({
          title: 'Line schedule', subtitle: U.fmtDate(from) + ' → ' + U.fmtDate(to),
          body: `<div style="overflow-x:auto">${C.gantt({ rows, from, to, width: Math.max(1100, boardDays * 260), rowH: 34, labelW: 96 })}</div>
            <div class="row wrap mt12" style="gap:14px;font-size:11.5px;color:var(--fg-muted)">
              ${[['In progress', 'var(--ok)'], ['Released', 'var(--chart-1)'], ['Planned', 'var(--chart-4)'], ['On hold', 'var(--danger)'], ['Completed', 'var(--fg-subtle)']]
                .map(([n, c]) => `<span class="row" style="gap:5px"><i class="legend-swatch" style="background:${c}"></i>${n}</span>`).join('')}
            </div>`
        })}
        <div class="grid g2 mt16">
          ${H.card({
            title: 'Capacity load', subtitle: 'Scheduled minutes against available minutes in the window', tight: true,
            body: `<table class="tbl dense"><thead><tr><th>Line</th><th class="num">Orders</th><th class="num">Units</th><th class="num">Load (min)</th><th class="num">Available</th><th>Utilisation</th></tr></thead><tbody>
              ${loads.map((l) => `<tr><td class="b">${esc(l.name)}</td><td class="num">${l.orders}</td>
                <td class="num">${U.fmtInt(l.qty)}</td><td class="num">${U.fmtInt(l.loadMin)}</td>
                <td class="num">${U.fmtInt(l.availMin)}</td>
                <td style="width:150px"><div class="row" style="gap:8px">${H.progress(l.utilPct / 100, l.utilPct > 100 ? 'var(--danger)' : l.utilPct > 85 ? 'var(--warn)' : 'var(--ok)')}
                  <span class="mono xs" style="min-width:44px;text-align:right">${U.fmtNum(l.utilPct, 0)}%</span></div></td></tr>`).join('')}
            </tbody></table>`
          })}
          ${H.card({
            title: 'Changeover matrix', subtitle: 'Minutes lost switching between product families', tight: true,
            body: (function () {
              const fams = U.uniq(DB.all('changeovers').map((c) => c.fromFamily));
              return `<div class="tbl-wrap"><table class="tbl dense"><thead><tr><th>From \\ To</th>${fams.map((f) => `<th class="num">${esc(f)}</th>`).join('')}</tr></thead><tbody>
                ${fams.map((a) => `<tr><td class="b">${esc(a)}</td>${fams.map((b) => {
                  const co = DB.all('changeovers').find((c) => c.fromFamily === a && c.toFamily === b);
                  const m = co ? co.minutes : 0;
                  return `<td class="num" style="background:color-mix(in srgb, var(--danger) ${Math.round(m / 50 * 26)}%, transparent)">${m}</td>`;
                }).join('')}</tr>`).join('')}</tbody></table></div>`;
            })()
          })}
        </div>
        <div class="mt16">${H.card({ title: 'Order queue', tight: true, body: MES.grid.create({
          id: 'g-board', pageSize: 15, exportName: 'schedule',
          rows: U.sortBy(DB.all('workOrders').filter((w) => w.plantId === plantId && ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'IN_PROGRESS'].indexOf(w.status) >= 0), 'plannedStart'),
          search: ['number', 'itemCode'],
          filters: [{ key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }, { key: 'status', label: 'Status' }],
          columns: [
            { key: 'number', label: 'Order', fmt: (w) => `<span class="mono b">${esc(w.number)}</span>` },
            { key: 'itemCode', label: 'Item', fmt: (w) => esc(w.itemCode) },
            { key: 'lineId', label: 'Line', fmt: (w) => esc(DB.label('lines', w.lineId)) },
            { key: 'qty', label: 'Qty', align: 'right', fmt: (w) => U.fmtInt(w.qty) },
            { key: 'plannedStart', label: 'Start', fmt: (w) => esc(U.fmtDateTime(w.plannedStart)) },
            { key: 'runtime', label: 'Run time', align: 'right', sortVal: (w) => w.qty / w.cph, fmt: (w) => U.fmtDuration((w.qty / w.cph) * 3600000) },
            { key: 'priority', label: 'Priority', fmt: (w) => H.status(w.priority) },
            { key: 'status', label: 'Status', fmt: (w) => H.status(w.status) },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (w) => RBAC.can('plan.schedule.edit')
              ? `<button class="btn sm ghost" data-action="wo-move" data-id="${w.id}">Move</button>` : '' }
          ],
          onRow: (w) => MES.openWorkOrder(w.id)
        }) })}</div>`
      });
    }
  });
  MES.actions['board-range'] = (el) => { boardDays = Number(el.getAttribute('data-val')); App.render(); };
  MES.actions['board-optimise'] = function () {
    const lines = DB.all('lines').filter((l) => l.plantId === RBAC.plantId());
    const results = lines.map((l) => Object.assign({ line: l }, MES.planning.sequenceLine(l.id)));
    const total = U.sumBy(results, 'savedMin');
    H.modal({
      title: 'Sequence optimisation',
      subtitle: 'Nearest-neighbour over the changeover matrix, weighted by due date and priority',
      body: `<table class="tbl dense"><thead><tr><th>Line</th><th class="num">Orders</th><th class="num">Current changeover</th><th class="num">Optimised</th><th class="num">Saving</th></tr></thead><tbody>
        ${results.map((r) => `<tr><td class="b">${esc(r.line.name)}</td><td class="num">${r.sequence.length}</td>
          <td class="num">${U.fmtInt(r.beforeMin)} min</td><td class="num">${U.fmtInt(r.afterMin)} min</td>
          <td class="num" style="color:${r.savedMin > 0 ? 'var(--ok)' : 'inherit'}">${r.savedMin > 0 ? '−' + U.fmtInt(r.savedMin) + ' min' : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="4">Total changeover saving</td><td class="num">${U.fmtInt(total)} min</td></tr></tfoot></table>
      <p class="small muted mt12">Applying the sequence reschedules the planned start of each order on the line, back to back from now, keeping released orders first.</p>`,
      okText: 'Apply sequence',
      onOk: () => {
        let n = 0;
        for (const r of results) {
          let cursor = Date.now() + 1800000;
          for (const w of r.sequence) {
            if (['PLANNED', 'FIRM_PLANNED', 'RELEASED'].indexOf(w.status) < 0) continue;
            E.try('wo.reschedule', { id: w.id, plannedStart: cursor });
            cursor += (w.qty / w.cph) * 3600000 + MES.planning.changeoverMinutes(w.itemId, w.itemId) * 60000;
            n++;
          }
        }
        H.ok('Sequence applied', n + ' orders rescheduled · ' + U.fmtInt(total) + ' changeover minutes saved');
        App.refresh();
      }
    });
  };
  MES.actions['wo-move'] = function (el) {
    const id = el.getAttribute('data-id');
    const wo = DB.get('workOrders', id);
    const rt = DB.get('routings', wo.routingId);
    const allowed = (rt && rt.allowedLines) || DB.all('lines').map((l) => l.id);
    H.modal({
      title: 'Move ' + wo.number, size: 'narrow',
      body: H.field({ label: 'Line', name: 'lineId', type: 'select', value: wo.lineId, options: allowed.map((l) => ({ value: l, label: DB.label('lines', l) })) })
        + H.field({ label: 'Planned start', name: 'start', type: 'datetime-local', style: 'margin-top:12px', value: new Date(wo.plannedStart - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) }),
      okText: 'Apply',
      onOk: (d) => {
        if (d.lineId !== wo.lineId) E.try('wo.reassign', { id, lineId: d.lineId });
        E.try('wo.reschedule', { id, plannedStart: new Date(d.start).getTime() });
        H.ok('Order rescheduled'); App.refresh();
      }
    });
  };

  /* ================================================ MATERIAL AVAILABILITY = */
  App.register('/planning/materials', {
    title: 'Material availability',
    perm: 'plan.wo.view',
    render() {
      const horizon = 14;
      const shortages = MES.inventory.shortages({ horizonDays: horizon });
      const critical = shortages.filter((s) => s.severity === 'CRITICAL');
      const buy = shortages.filter((s) => s.procurement === 'BUY');
      const woChecks = DB.all('workOrders')
        .filter((w) => w.plantId === RBAC.plantId() && ['PLANNED', 'FIRM_PLANNED', 'RELEASED'].indexOf(w.status) >= 0)
        .slice(0, 200)
        .map((w) => Object.assign({ wo: w }, MES.inventory.checkWorkOrder(w.id)))
        .filter((c) => c && !c.ok);

      return H.page({
        title: 'Material availability',
        subtitle: `Gross requirement explosion over the next ${horizon} days against available stock`,
        actions: `<button class="btn sm" data-nav="#/materials/stock">${H.icon('warehouse', 14)} Inventory</button>`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Purchased parts short', value: U.fmtInt(buy.length), icon: 'alert', foot: `<span class="muted">${shortages.length - buy.length} sub-assemblies still to build</span>` })}
          ${H.kpi({ label: 'Critical shortages', value: U.fmtInt(critical.length), icon: 'alert', foot: '<span class="muted">no purchase order cover</span>' })}
          ${H.kpi({ label: 'Orders blocked', value: U.fmtInt(woChecks.length), icon: 'clipboard', foot: '<span class="muted">cannot be released cleanly</span>' })}
          ${H.kpi({ label: 'Shortage value', value: U.fmtCr(U.sumBy(shortages, 'impactValue')), icon: 'warehouse' })}
        </div>
        ${H.card({ title: 'Shortage list', subtitle: 'Sorted by shortfall quantity', tight: true, body: MES.grid.create({
          id: 'g-short', rows: shortages, pageSize: 20, exportName: 'shortages',
          search: ['code', 'name', 'supplierName'],
          filters: [{ key: 'severity', label: 'Severity' }, { key: 'procurement', label: 'Source' }, { key: 'abc', label: 'ABC class' }, { key: 'group', label: 'Group' }],
          columns: [
            { key: 'code', label: 'Component', fmt: (r) => `<div class="b mono">${esc(r.code)}</div><div class="xs subtle">${esc(U.truncate(r.name, 44))}</div>` },
            { key: 'procurement', label: 'Source', align: 'center', fmt: (r) => H.badge(r.procurement === 'MAKE' ? 'Make' : 'Buy', r.procurement === 'MAKE' ? 'violet' : 'plain') },
            { key: 'abc', label: 'ABC', align: 'center', fmt: (r) => H.badge(r.abc, r.abc === 'A' ? 'accent' : 'plain') },
            { key: 'required', label: 'Required', align: 'right', fmt: (r) => U.fmtInt(r.required) },
            { key: 'available', label: 'Available', align: 'right', fmt: (r) => U.fmtInt(r.available) },
            { key: 'onOrder', label: 'On order', align: 'right', fmt: (r) => U.fmtInt(r.onOrder) },
            { key: 'shortBy', label: 'Short by', align: 'right', fmt: (r) => `<span style="color:var(--danger)">${U.fmtInt(r.shortBy)}</span>` },
            { key: 'leadTimeDays', label: 'Lead time', align: 'right', fmt: (r) => r.leadTimeDays + ' d' },
            { key: 'supplierName', label: 'Supplier', fmt: (r) => esc(U.truncate(r.supplierName, 26)) },
            { key: 'impactValue', label: 'Value', align: 'right', fmt: (r) => U.fmtCr(r.impactValue) },
            { key: 'severity', label: 'Status', fmt: (r) => H.status(r.severity) }
          ],
          footer: [{ key: 'impactValue', agg: 'sum', fmt: (v) => U.fmtCr(v) }]
        }) })}
        ${woChecks.length ? H.card({
          title: 'Orders that cannot be released', subtitle: woChecks.length + ' orders with at least one short component', tight: true, cls: 'mt16',
          body: `<table class="tbl dense"><thead><tr><th>Order</th><th>Item</th><th>Line</th><th class="num">Qty</th><th class="num">Short lines</th><th>Worst cover</th><th></th></tr></thead><tbody>
            ${woChecks.slice(0, 18).map((c) => `<tr class="clickable" data-action="open-wo" data-id="${c.wo.id}">
              <td class="mono b">${esc(c.wo.number)}</td><td>${esc(c.wo.itemCode)}</td>
              <td class="small">${esc(DB.label('lines', c.wo.lineId))}</td>
              <td class="num">${U.fmtInt(c.wo.qty)}</td><td class="num">${c.shortCount}</td>
              <td style="width:120px">${H.progress(c.lines[0].coverage, 'var(--danger)')}<div class="xs subtle">${esc(c.lines[0].code)}</div></td>
              <td>${H.status(c.wo.status)}</td></tr>`).join('')}
          </tbody></table>`
        }) : ''}`
      });
    }
  });
  MES.actions['open-wo'] = (el) => MES.openWorkOrder(el.getAttribute('data-id'));
})(typeof window !== 'undefined' ? window : globalThis);

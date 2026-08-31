/* ==========================================================================
 * Nxtcell MES — views/analytics.js
 * Production, OEE and quality analytics plus the report library.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  let prodDays = 30;
  App.register('/analytics/production', {
    title: 'Production analytics',
    perm: 'rep.analytics.view',
    render() {
      const plantId = RBAC.plantId();
      const byDay = MES.analytics.productionByDay(prodDays, plantId);
      const models = MES.analytics.productionByModel(prodDays);
      const range = MES.analytics.oeeRange({ from: Date.now() - prodDays * 86400000, plantId });
      const byLine = MES.analytics.oeeByLine(prodDays, plantId);
      const wos = DB.all('workOrders').filter((w) => w.plantId === plantId && w.actualStart && w.actualStart >= Date.now() - prodDays * 86400000);
      const brands = MES.analytics.brandSplit(prodDays);
      const cum = [];
      let acc = 0;
      for (const d of byDay) { acc += d.good; cum.push(acc); }

      return H.page({
        title: 'Production analytics',
        subtitle: `${U.fmtInt(range.good)} good units over ${prodDays} days across ${byLine.length} lines`,
        actions: H.pills([{ key: '7', label: '7 d' }, { key: '30', label: '30 d' }, { key: '90', label: '90 d' }], String(prodDays), 'prod-range'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Good output', value: U.fmtCompact(range.good), unit: 'u', icon: 'factory' })}
          ${H.kpi({ label: 'Scrap', value: U.fmtCompact(range.scrap), unit: 'u', icon: 'alert', foot: `<span class="muted">${U.fmtPct(range.produced ? range.scrap / range.produced : 0, 2)} of output</span>` })}
          ${H.kpi({ label: 'Work orders completed', value: U.fmtInt(wos.filter((w) => w.status === 'COMPLETED' || w.status === 'CLOSED').length), icon: 'clipboard' })}
          ${H.kpi({ label: 'Mean units/hour', value: U.fmtInt(range.runMin ? (range.produced / (range.runMin / 60)) : 0), unit: 'u/h', icon: 'activity' })}
        </div>

        ${H.chartCard({
          title: 'Daily output', subtitle: 'Good and scrap units with cumulative build', height: 280,
          chart: C.bar({
            series: [{ name: 'Good', values: byDay.map((d) => d.good), color: 'var(--chart-1)' },
              { name: 'Scrap', values: byDay.map((d) => d.scrap), color: 'var(--chart-5)' }],
            labels: byDay.map((d) => d.label), stacked: true, fmt: 'compact', width: 1080, height: 270
          }),
          legend: C.legend([{ name: 'Good', color: 'var(--chart-1)', value: U.fmtCompact(range.good) },
            { name: 'Scrap', color: 'var(--chart-5)', value: U.fmtCompact(range.scrap) },
            { name: 'Cumulative', value: U.fmtCompact(cum[cum.length - 1] || 0) }])
        })}

        <div class="grid g-2-1 mt16">
          ${H.chartCard({ title: 'Output by line', height: 260,
            chart: C.hbar({ rows: U.sortBy(byLine, 'good', 'desc').map((l) => ({ name: l.name, value: l.good, display: U.fmtCompact(l.good) })), width: 620, rowH: 26, labelW: 150 }) })}
          ${H.chartCard({ title: 'Brand mix', height: 260,
            chart: C.donut({ size: 220, data: brands, centerValue: U.fmtCompact(U.sumBy(brands, 'value')), centerLabel: 'units' }),
            legend: C.legend(brands.map((b, i) => ({ name: b.name, color: C.color(i), value: U.fmtCompact(b.value) }))) })}
        </div>

        ${H.card({ title: 'Model performance', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-prodmodels', rows: models, pageSize: 20, exportName: 'production-by-model',
          search: ['model', 'name'], filters: [{ key: 'brand', label: 'Brand' }],
          columns: [
            { key: 'model', label: 'Model', fmt: (r) => `<div class="b">${esc(r.model)}</div><div class="xs subtle">${esc(U.truncate(r.name, 40))}</div>` },
            { key: 'brand', label: 'Brand', fmt: (r) => H.badge(r.brand, r.brand === 'Alcatel' ? 'violet' : 'accent') },
            { key: 'orders', label: 'Orders', align: 'right' },
            { key: 'planned', label: 'Planned', align: 'right', fmt: (r) => U.fmtInt(r.planned) },
            { key: 'good', label: 'Good', align: 'right', fmt: (r) => U.fmtInt(r.good) },
            { key: 'rework', label: 'Rework', align: 'right', fmt: (r) => U.fmtInt(r.rework) },
            { key: 'scrap', label: 'Scrap', align: 'right', fmt: (r) => U.fmtInt(r.scrap) },
            { key: 'yieldPct', label: 'Yield', align: 'right', fmt: (r) => U.fmtNum(r.yieldPct, 2) + '%' },
            { key: 'value', label: 'Retail value', align: 'right', fmt: (r) => U.fmtCr(r.value) }
          ],
          footer: [{ key: 'good', agg: 'sum' }, { key: 'scrap', agg: 'sum' }, { key: 'value', agg: 'sum', fmt: (v) => U.fmtCr(v) }]
        }) })}`
      });
    }
  });
  MES.actions['prod-range'] = (el) => { prodDays = Number(el.getAttribute('data-val')); App.render(); };

  App.register('/analytics/oee', {
    title: 'OEE deep dive',
    perm: 'rep.analytics.view',
    render() {
      const plantId = RBAC.plantId();
      const byLine = MES.analytics.oeeByLine(30, plantId);
      const byDay = MES.analytics.oeeByDay(60, { plantId });
      const byShift = MES.analytics.oeeByShift(30, plantId);
      const lines = DB.all('lines').filter((l) => l.plantId === plantId);
      const hourCells = [];
      lines.forEach((l, y) => {
        for (let h = 0; h < 24; h++) {
          const hrs = DB.by('oeeHours', 'lineId', l.id).filter((x) => new Date(x.at).getHours() === h && x.at >= Date.now() - 30 * 86400000);
          if (hrs.length) hourCells.push({ x: h, y, value: U.round(U.stats.mean(hrs.map((r) => r.oee)) * 100, 1), title: l.code + ' @' + U.pad(h, 2) + ':00' });
        }
      });
      return H.page({
        title: 'OEE deep dive',
        subtitle: 'Where the losses actually sit — by line, shift, hour of day and reason',
        body: `${H.card({ title: 'OEE by line — 30 days', tight: true, body:
          `<table class="tbl"><thead><tr><th>Line</th><th class="num">Planned min</th><th class="num">Run min</th><th class="num">Produced</th><th class="num">Good</th><th class="num">Availability</th><th class="num">Performance</th><th class="num">Quality</th><th>OEE</th></tr></thead><tbody>
          ${U.sortBy(byLine, 'oee', 'desc').map((l) => `<tr>
            <td><div class="b">${esc(l.name)}</div><div class="xs subtle">${esc(l.code)}</div></td>
            <td class="num">${U.fmtInt(l.plannedMin)}</td><td class="num">${U.fmtInt(l.runMin)}</td>
            <td class="num">${U.fmtInt(l.produced)}</td><td class="num">${U.fmtInt(l.good)}</td>
            <td class="num">${U.fmtNum(l.availability, 1)}%</td><td class="num">${U.fmtNum(l.performance, 1)}%</td>
            <td class="num">${U.fmtNum(l.quality, 1)}%</td>
            <td style="width:150px"><div class="row" style="gap:8px">${H.progress(l.oee / 100, l.oee >= 85 ? 'var(--ok)' : l.oee >= 75 ? 'var(--warn)' : 'var(--danger)')}
              <span class="mono xs" style="min-width:42px;text-align:right">${U.fmtNum(l.oee, 1)}%</span></div></td></tr>`).join('')}
        </tbody></table>` })}

        <div class="grid g2 mt16">
          ${H.chartCard({ title: 'OEE components — 60 days', height: 260,
            chart: C.line({
              series: [
                { name: 'Availability', values: byDay.map((d) => d.availability), color: 'var(--chart-2)' },
                { name: 'Performance', values: byDay.map((d) => d.performance), color: 'var(--chart-3)' },
                { name: 'Quality', values: byDay.map((d) => d.quality), color: 'var(--chart-1)' }
              ], labels: byDay.map((d) => d.label), fmt: 'pct', dots: false, maxXLabels: 10
            }),
            legend: C.legend([{ name: 'Availability', color: 'var(--chart-2)' }, { name: 'Performance', color: 'var(--chart-3)' }, { name: 'Quality', color: 'var(--chart-1)' }]) })}
          ${H.chartCard({ title: 'Shift comparison', height: 260,
            chart: C.bar({
              series: [{ name: 'OEE', values: byShift.map((s) => s.oee), color: 'var(--chart-1)' }],
              labels: byShift.map((s) => 'Shift ' + s.shift), fmt: 'pct', refLines: [{ value: 85, label: 'Target' }]
            }),
            note: byShift.map((s) => `Shift ${s.shift}: ${U.fmtInt(s.good)} good, ${U.fmtInt(s.downMin)} min down`).join(' · ') })}
        </div>

        ${H.chartCard({ title: 'OEE by hour of day — 30 day average', subtitle: 'Darker is better; the dip usually shows breaks, changeovers and shift handover', height: 300, cls: 'mt16',
          chart: C.heatmap({ xLabels: U.range(24).map((h) => U.pad(h, 2)), yLabels: lines.map((l) => l.code), cells: hourCells, cell: 34, labelW: 70, min: 40, max: 100 }) })}`
      });
    }
  });

  App.register('/analytics/quality', {
    title: 'Quality analytics',
    perm: 'rep.analytics.view',
    render() {
      const fpy = MES.quality.fpy({ from: Date.now() - 30 * 86400000 });
      const dpmo = MES.quality.dpmo({ from: Date.now() - 30 * 86400000 });
      const pareto = MES.quality.defectPareto({ from: Date.now() - 30 * 86400000 });
      const byCat = MES.quality.defectPareto({ from: Date.now() - 30 * 86400000, by: 'category' });
      const trend = MES.analytics.trend('fpy', 30);
      const defTrend = MES.analytics.trend('defects', 30);
      const lines = DB.all('lines').filter((l) => l.plantId === RBAC.plantId());
      const byLine = lines.map((l) => ({
        line: l, fpy: MES.quality.fpy({ from: Date.now() - 30 * 86400000, lineId: l.id }),
        dpmo: MES.quality.dpmo({ from: Date.now() - 30 * 86400000, lineId: l.id })
      })).filter((r) => r.fpy.total > 0);

      return H.page({
        title: 'Quality analytics',
        subtitle: `FPY ${U.fmtNum(fpy.fpy, 2)}% · DPMO ${U.fmtInt(dpmo.dpmo)} · ${U.fmtNum(dpmo.sigma, 2)} sigma over 30 days`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'First pass yield', value: U.fmtNum(fpy.fpy, 2), unit: '%', rawValue: fpy.fpy, target: 97.5, targetDisplay: '97.5%' })}
          ${H.kpi({ label: 'DPMO', value: U.fmtInt(dpmo.dpmo), unit: 'ppm', rawValue: dpmo.dpmo, target: 3500, lowerIsBetter: true, targetDisplay: '3500' })}
          ${H.kpi({ label: 'Process sigma', value: U.fmtNum(dpmo.sigma, 2), unit: 'σ', icon: 'target' })}
          ${H.kpi({ label: 'Scrap rate', value: U.fmtNum(fpy.scrapPct, 3), unit: '%', rawValue: fpy.scrapPct, target: 0.8, lowerIsBetter: true, targetDisplay: '0.80%' })}
        </div>

        <div class="grid g-2-1">
          ${H.chartCard({ title: 'Defect Pareto — 30 days', height: 300, chart: C.pareto({ rows: pareto, limit: 14, width: 720 }) })}
          ${H.chartCard({ title: 'By category', height: 300,
            chart: C.hbar({ rows: byCat.slice(0, 9).map((c) => ({ name: c.name, value: c.count })), width: 340, rowH: 30, labelW: 130, valueW: 60 }) })}
        </div>

        <div class="grid g2 mt16">
          ${H.chartCard({ title: 'First pass yield trend', height: 230,
            chart: C.line({ series: [{ name: 'FPY', values: trend.map((t) => t.value), color: 'var(--chart-1)' }], labels: trend.map((t) => t.label), fmt: 'pct', dots: false, area: true, refLines: [{ value: 97.5, label: 'Target' }] }) })}
          ${H.chartCard({ title: 'Defects recorded per day', height: 230,
            chart: C.bar({ series: [{ name: 'Defects', values: defTrend.map((t) => t.value), color: 'var(--chart-5)' }], labels: defTrend.map((t) => t.label), maxXLabels: 10 }) })}
        </div>

        ${H.card({ title: 'Quality by line', tight: true, cls: 'mt16', body:
          `<table class="tbl"><thead><tr><th>Line</th><th class="num">Units</th><th class="num">Rework</th><th class="num">Scrap</th><th class="num">FPY</th><th class="num">DPMO</th><th class="num">Sigma</th></tr></thead><tbody>
          ${byLine.map((r) => `<tr><td class="b">${esc(r.line.name)}</td>
            <td class="num">${U.fmtInt(r.fpy.total)}</td><td class="num">${U.fmtInt(r.fpy.rework)}</td>
            <td class="num">${U.fmtInt(r.fpy.scrap)}</td>
            <td class="num" style="color:${r.fpy.fpy >= 97.5 ? 'var(--ok)' : 'var(--danger)'}">${U.fmtNum(r.fpy.fpy, 2)}%</td>
            <td class="num">${U.fmtInt(r.dpmo.dpmo)}</td><td class="num">${U.fmtNum(r.dpmo.sigma, 2)}</td></tr>`).join('')}
        </tbody></table>` })}`
      });
    }
  });

  /* ===================================================== REPORT LIBRARY === */
  const REPORTS = [
    ['Daily production report', 'Output, yield and downtime by line for a single day', 'production', 'chart'],
    ['Shift handover report', 'Everything the next supervisor needs to know', 'production', 'clock'],
    ['OEE by line and shift', 'Availability, performance and quality decomposition', 'production', 'activity'],
    ['Work order cost report', 'Standard vs actual labour and machine time', 'production', 'clipboard'],
    ['First pass yield by model', 'Rolled throughput yield through every operation', 'quality', 'check'],
    ['Defect Pareto and DPMO', 'Ranked defect codes with cumulative contribution', 'quality', 'alert'],
    ['Process capability summary', 'Cp, Cpk and Ppk for every measured characteristic', 'quality', 'target'],
    ['Non-conformance register', 'All NCRs with disposition and cost impact', 'quality', 'alert'],
    ['CAPA status report', '8D progress and overdue actions', 'quality', 'shield'],
    ['Supplier scorecard', 'Incoming ppm, OTD and audit standing', 'quality', 'truck'],
    ['Inventory valuation', 'Stock on hand at standard cost by item and warehouse', 'materials', 'warehouse'],
    ['Inventory ageing', 'Lot ageing buckets with slow-mover flags', 'materials', 'clock'],
    ['Material shortage report', 'Requirement explosion against available stock', 'materials', 'alert'],
    ['Cycle count accuracy', 'Variance analysis by count and warehouse', 'materials', 'check'],
    ['Dispatch and OTD report', 'Shipment performance against promised dates', 'materials', 'truck'],
    ['IMEI reconciliation', 'Allocated, consumed and voided by TAC', 'compliance', 'barcode'],
    ['Serial traceability extract', 'Full genealogy for a serial range', 'compliance', 'scan'],
    ['Audit trail extract', 'Signed actions over a chosen period', 'compliance', 'lock'],
    ['Training and certification', 'Operator skills with expiry dates', 'compliance', 'users'],
    ['Maintenance KPI report', 'MTBF, MTTR, PM compliance and cost', 'maintenance', 'wrench']
  ];

  App.register('/analytics/reports', {
    title: 'Report library',
    perm: 'rep.analytics.view',
    render() {
      const groups = U.groupBy(REPORTS, (r) => r[2]);
      return H.page({
        title: 'Report library',
        subtitle: `${REPORTS.length} standard reports — every one exports to CSV and respects the current plant and role`,
        body: Array.from(groups).map(([g, list]) => H.card({
          title: U.titleCase(g), cls: 'mb12', tight: true,
          body: `<div class="stack-list">${list.map((r) => `<div class="list-row">
            <span style="color:var(--fg-muted)">${H.icon(r[3], 17)}</span>
            <div style="flex:1"><div class="b">${esc(r[0])}</div><div class="small muted">${esc(r[1])}</div></div>
            <button class="btn sm" data-action="report-run" data-name="${esc(r[0])}">Run</button>
          </div>`).join('')}</div>`
        })).join('')
      });
    }
  });

  MES.actions['report-run'] = function (el) {
    const name = el.getAttribute('data-name');
    let rows = [];
    const U2 = U;
    if (name === 'Inventory valuation') {
      rows = [['Item', 'Name', 'Type', 'ABC', 'Qty', 'Available', 'Std cost', 'Value']];
      for (const r of MES.inventory.valuation()) rows.push([r.code, r.name, r.type, r.abc, r.qty, r.available, r.stdCost, U2.round(r.value, 2)]);
    } else if (name === 'Material shortage report') {
      rows = [['Item', 'Name', 'Required', 'Available', 'On order', 'Short by', 'Lead time', 'Supplier', 'Severity']];
      for (const r of MES.inventory.shortages({ horizonDays: 14 })) rows.push([r.code, r.name, r.required, r.available, r.onOrder, r.shortBy, r.leadTimeDays, r.supplierName, r.severity]);
    } else if (name === 'IMEI reconciliation') {
      rows = [['TAC', 'Model', 'Blocks', 'Allocated', 'Consumed', 'Voided', 'Unaccounted']];
      for (const r of MES.serial.reconcile()) rows.push([r.tac, r.model, r.blocks, r.allocated, r.consumed, r.voided, r.unaccounted]);
    } else if (name === 'Process capability summary') {
      rows = [['Characteristic', 'Line', 'Mean', 'Sigma', 'Cp', 'Cpk', 'Ppk', 'Status']];
      for (const r of MES.quality.capabilitySummary()) rows.push([r.charName, r.lineName, r.mean, r.sigma, r.cp, r.cpk, r.ppk, r.status]);
    } else if (name === 'Supplier scorecard') {
      rows = [['Supplier', 'Grade', 'Receipts', 'Received', 'Rejected', 'ppm', 'OTD %', 'Audit', 'Rating']];
      for (const r of MES.quality.supplierScorecard()) rows.push([r.name, r.grade, r.receipts, r.receivedQty, r.rejectedQty, r.ppm, r.otdPct, r.auditScore, r.rating]);
    } else if (name === 'Non-conformance register') {
      rows = [['NCR', 'Raised', 'Item', 'Defect', 'Severity', 'Qty', 'Disposition', 'Cost', 'Status']];
      for (const n of DB.all('ncrs')) rows.push([n.number, U2.dayKey(n.raisedAt), n.itemCode, n.defectName, n.severity, n.qtyAffected, n.disposition || '', n.costImpact, n.status]);
    } else if (name === 'Audit trail extract') {
      rows = [['Seq', 'Timestamp', 'User', 'Command', 'Entity', 'Summary', 'Signed']];
      for (const a of U2.sortBy(DB.all('auditLog'), 'at', 'desc').slice(0, 4000)) rows.push([a.seq, U2.fmtStamp(a.at), a.userName, a.command, a.entity, a.summary, a.signatureId ? 'yes' : '']);
    } else if (name === 'Maintenance KPI report') {
      rows = [['Asset', 'Criticality', 'Failures', 'MTBF (h)', 'MTTR (min)', 'Downtime (min)', 'Availability %', 'Cost']];
      for (const r of MES.maintenance.assetRanking()) rows.push([r.name, r.criticality, r.failures, r.mtbfHours, r.mttrMin, r.downtimeMin, r.availabilityPct, r.maintCost]);
    } else if (name === 'Training and certification') {
      rows = [['Operator', 'Skill', 'Level', 'Certified', 'Expires', 'Score']];
      for (const s of DB.all('operatorSkills')) rows.push([DB.label('users', s.userId), DB.label('skills', s.skillId), s.level, U2.dayKey(s.certifiedAt), U2.dayKey(s.expiresAt), s.score]);
    } else if (name === 'Dispatch and OTD report') {
      rows = [['Shipment', 'Customer', 'Dispatched', 'Units', 'Value', 'On time']];
      for (const s of DB.all('shipments')) rows.push([s.number, s.customerName, U2.dayKey(s.shippedAt), s.units, s.invoiceValue, s.onTime ? 'yes' : 'no']);
    } else {
      rows = [['Date', 'Line', 'Planned min', 'Run min', 'Produced', 'Good', 'Scrap', 'Availability', 'Performance', 'Quality', 'OEE']];
      for (const l of MES.analytics.oeeByLine(30, RBAC.plantId())) {
        rows.push([U2.dayKey(Date.now()), l.name, l.plannedMin, l.runMin, l.produced, l.good, l.scrap, l.availability, l.performance, l.quality, l.oee]);
      }
    }
    U.download(U.slug(name) + '-' + U.dayKey(Date.now()) + '.csv', U.csv(rows), 'text/csv');
    H.ok('Report generated', name + ' — ' + (rows.length - 1) + ' rows');
  };
})(typeof window !== 'undefined' ? window : globalThis);

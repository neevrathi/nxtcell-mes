/* ==========================================================================
 * Nxtcell MES — views/dashboard.js
 * Plant command centre and the executive KPI board.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  function lineTile(s) {
    const line = s.line;
    const wo = s.wo;
    const led = line.andonState === 'RED' ? 'red' : line.andonState === 'AMBER' ? 'amber'
      : line.status === 'RUNNING' ? 'green' : 'grey';
    const prog = wo ? U.clamp(wo.goodQty / (wo.qty || 1), 0, 1) : 0;
    return `<div class="line-tile" data-nav="#/shopfloor?line=${line.id}">
      <div class="row" style="gap:7px">
        ${H.led(led)}
        <b style="font-size:12.5px">${esc(line.code)}</b>
        <span class="badge ${H.statusVariant(line.status)}" style="margin-left:auto">${esc(U.titleCase(line.status.toLowerCase()))}</span>
      </div>
      <div class="small muted nowrap" style="overflow:hidden;text-overflow:ellipsis">${wo ? esc(wo.itemCode) : 'No order loaded'}</div>
      <div class="row" style="gap:8px;margin-top:auto">
        <div style="flex:1">${H.progress(prog, prog > 0.98 ? 'var(--ok)' : undefined)}</div>
        <span class="mono xs">${wo ? U.fmtCompact(wo.goodQty) + '/' + U.fmtCompact(wo.qty) : '—'}</span>
      </div>
      <div class="row small" style="gap:10px">
        <span title="OEE this shift">OEE <b>${s.oee ? U.fmtNum(s.oee, 1) : '—'}</b></span>
        <span title="Units produced this shift" class="muted">${U.fmtCompact(s.shiftProduced)} u</span>
        <span class="muted" title="Downtime this shift">${U.fmtInt(s.downMin)} min dt</span>
      </div>
    </div>`;
  }

  App.register('/', {
    title: 'Command centre',
    perm: 'core.dashboard.view',
    render() {
      const plantId = RBAC.plantId();
      const plant = DB.get('plants', plantId);
      const snap = MES.analytics.snapshot(plantId);
      const pulse = MES.execution.plantPulse(plantId);
      const shiftStart = MES.execution.shiftStart(Date.now());
      const shiftOut = MES.execution.outputSince(shiftStart, plantId);
      const dayOut = MES.execution.outputSince(U.startOfDay(Date.now()), plantId);
      const oeeDays = MES.analytics.oeeByDay(30, { plantId });
      const prodDays = MES.analytics.productionByDay(21, plantId);
      const shortages = MES.inventory.shortages({ horizonDays: 7 });
      const openAndon = U.sortBy(DB.all('andonCalls').filter((a) => a.status !== 'RESOLVED'), 'at', 'desc');
      const openNcr = DB.all('ncrs').filter((n) => ['OPEN', 'INVESTIGATION', 'DISPOSITION'].indexOf(n.status) >= 0);
      const pmOverdue = MES.maintenance.dueList(3);
      const models = MES.analytics.productionByModel(7).slice(0, 6);

      const kpis = [
        H.kpi({ label: 'OEE — last 7 days', value: U.fmtNum(snap.oee.value, 1), unit: '%', icon: 'activity',
          rawValue: snap.oee.value, target: snap.oee.target, targetDisplay: snap.oee.target + '%',
          delta: U.round(snap.oee.value - snap.oee.prev, 1), href: '#/analytics/oee' }),
        H.kpi({ label: 'Good output — today', value: U.fmtInt(dayOut.good), unit: 'u', icon: 'factory',
          foot: `<span class="muted">${U.fmtInt(shiftOut.good)} this shift</span><span class="spark">${C.spark(prodDays.slice(-14).map((d) => d.good))}</span>`,
          href: '#/analytics/production' }),
        H.kpi({ label: 'First pass yield', value: U.fmtNum(snap.fpy.value, 2), unit: '%', icon: 'check',
          rawValue: snap.fpy.value, target: snap.fpy.target, targetDisplay: snap.fpy.target + '%', href: '#/analytics/quality' }),
        H.kpi({ label: 'On-time delivery', value: U.fmtNum(snap.otd.value, 1), unit: '%', icon: 'truck',
          rawValue: snap.otd.value, target: snap.otd.target, targetDisplay: snap.otd.target + '%', href: '#/materials/shipments' }),
        H.kpi({ label: 'Open non-conformances', value: U.fmtInt(openNcr.length), icon: 'alert',
          foot: `<span class="muted">${DB.all('capas').filter((c) => c.status !== 'CLOSED').length} CAPA in flight</span>`, href: '#/quality/ncr' }),
        H.kpi({ label: 'Inventory value', value: U.fmtCr(snap.inventoryValue), icon: 'warehouse',
          foot: `<span class="muted">${U.fmtInt(DB.all('lots').filter((l) => l.plantId === plantId).length)} lots · ${U.fmtPctRaw(snap.inventoryAccuracy.value)} accuracy</span>`,
          href: '#/materials/stock' })
      ].join('');

      const alerts = [];
      for (const a of openAndon.slice(0, 5)) {
        alerts.push({ kind: a.severity === 'HIGH' ? 'red' : 'amber', title: DB.label('lines', a.lineId) + ' · ' + U.titleCase(a.type.toLowerCase()),
          body: a.message, at: a.at, link: '#/shopfloor/andon' });
      }
      for (const s of shortages.filter((x) => x.severity === 'CRITICAL' && x.procurement === 'BUY').slice(0, 4)) {
        alerts.push({ kind: 'red', title: 'Material shortage — ' + s.code,
          body: `Short ${U.fmtInt(s.shortBy)} against released orders · ${s.leadTimeDays} day lead time`, at: Date.now(), link: '#/planning/materials' });
      }
      for (const p of pmOverdue.filter((x) => x.status === 'OVERDUE').slice(0, 3)) {
        alerts.push({ kind: 'amber', title: 'PM overdue — ' + p.assetName, body: `${p.overdueDays} days past due`, at: Date.now(), link: '#/maint/pm' });
      }
      for (const n of openNcr.filter((x) => x.severity === 'CRITICAL').slice(0, 3)) {
        alerts.push({ kind: 'red', title: n.number + ' — ' + n.defectName, body: `${U.fmtInt(n.qtyAffected)} units of ${n.itemCode} affected`, at: n.raisedAt, link: '#/quality/ncr?id=' + n.id });
      }

      const audit = U.sortBy(DB.all('auditLog'), 'at', 'desc').slice(0, 12);

      const ganttFrom = U.startOfDay(Date.now());
      const ganttTo = ganttFrom + 2 * 86400000;
      const ganttRows = DB.all('lines').filter((l) => l.plantId === plantId).map((l) => ({
        label: l.code,
        bars: DB.by('workOrders', 'lineId', l.id)
          .filter((w) => w.plannedEnd >= ganttFrom && w.plannedStart <= ganttTo && ['CANCELLED'].indexOf(w.status) < 0)
          .map((w) => ({
            id: w.id, start: w.plannedStart, end: w.plannedEnd, text: w.itemCode.replace(/^(FG|SF)-/, ''),
            color: w.status === 'IN_PROGRESS' ? 'var(--ok)' : w.status === 'RELEASED' ? 'var(--chart-1)'
              : w.status === 'COMPLETED' ? 'var(--fg-subtle)' : w.status === 'ON_HOLD' ? 'var(--danger)' : 'var(--chart-4)',
            title: `${w.number} · ${w.itemCode}\n${U.fmtInt(w.qty)} ${w.uom} · ${w.status}\n${U.fmtDateTime(w.plannedStart)} → ${U.fmtDateTime(w.plannedEnd)}`
          }))
      }));

      return H.page({
        title: plant.name,
        subtitle: `${esc(plant.legalEntity)} · Shift ${MES.execution.shiftOf(Date.now())} · ${esc(U.fmtStamp(Date.now()))} IST`,
        actions: `<span class="badge ok"><span class="dot-led green"></span> ${pulse.running} of ${pulse.lines.length} lines running</span>
          <button class="btn sm" data-action="refresh">${H.icon('refresh', 14)} Refresh</button>`,
        body: `
        <div class="grid g6">${kpis}</div>

        <div class="grid g-3-2 mt16">
          ${H.card({
            title: 'Line status', subtitle: 'Live from station terminals and PLC gateway',
            actions: `<span class="small muted">${U.fmtInt(pulse.produced)} units this shift</span>`,
            body: `<div class="line-tiles">${pulse.lines.map(lineTile).join('')}</div>`,
            tight: false
          })}
          ${H.card({
            title: 'Attention required', subtitle: alerts.length + ' open items',
            body: alerts.length ? `<div class="alert-list">${alerts.slice(0, 9).map((a) => `
              <div class="alert-row" data-nav="${esc(a.link)}">
                <span class="dot-led ${a.kind}"></span>
                <div style="min-width:0">
                  <div class="b nowrap" style="overflow:hidden;text-overflow:ellipsis">${esc(a.title)}</div>
                  <div class="small muted">${esc(U.truncate(a.body || '', 74))}</div>
                </div>
              </div>`).join('')}</div>` : H.empty('No open alerts — everything is running to plan', 'check')
          })}
        </div>

        <div class="grid g-2-1 mt16">
          ${H.chartCard({
            title: 'OEE trend — 30 days',
            subtitle: 'Availability × performance × quality, all lines',
            height: 250,
            chart: C.line({
              series: [
                { name: 'OEE', values: oeeDays.map((d) => d.oee), color: 'var(--chart-1)' },
                { name: 'Availability', values: oeeDays.map((d) => d.availability), color: 'var(--chart-2)', width: 1.2 },
                { name: 'Performance', values: oeeDays.map((d) => d.performance), color: 'var(--chart-3)', width: 1.2 }
              ],
              labels: oeeDays.map((d) => d.label), fmt: 'pct', dots: false, area: true,
              refLines: [{ value: MES.analytics.target('OEE'), label: 'Target 85%' }]
            }),
            legend: C.legend([{ name: 'OEE', color: 'var(--chart-1)', value: U.fmtNum(U.stats.mean(oeeDays.filter((d) => d.oee != null).slice(-7).map((d) => d.oee)), 1) + '%' },
              { name: 'Availability', color: 'var(--chart-2)' }, { name: 'Performance', color: 'var(--chart-3)' }])
          })}
          ${H.chartCard({
            title: 'Output mix — 7 days', height: 250,
            chart: C.donut({
              size: 200, data: MES.analytics.brandSplit(7),
              centerValue: U.fmtCompact(U.sumBy(models, 'good')), centerLabel: 'units'
            }),
            legend: C.legend(MES.analytics.brandSplit(7).map((b, i) => ({ name: b.name, color: C.color(i), value: U.fmtCompact(b.value) })))
          })}
        </div>

        <div class="mt16">
          ${H.card({
            title: 'Line schedule — today and tomorrow',
            subtitle: 'Planned sequence with live progress; the red marker is now',
            actions: `<button class="btn sm" data-nav="#/planning/board">Open scheduling board</button>`,
            body: `<div style="overflow-x:auto">${C.gantt({ rows: ganttRows, from: ganttFrom, to: ganttTo, width: 1180, rowH: 28 })}</div>`
          })}
        </div>

        <div class="grid g-2-1 mt16">
          ${H.chartCard({
            title: 'Daily production — 21 days', height: 230,
            chart: C.bar({
              series: [
                { name: 'Good', values: prodDays.map((d) => d.good), color: 'var(--chart-1)' },
                { name: 'Scrap', values: prodDays.map((d) => d.scrap), color: 'var(--chart-5)' }
              ],
              labels: prodDays.map((d) => d.label), stacked: true, fmt: 'compact'
            }),
            legend: C.legend([{ name: 'Good', color: 'var(--chart-1)' }, { name: 'Scrap', color: 'var(--chart-5)' }])
          })}
          ${H.card({
            title: 'Top models — 7 days', tight: true,
            body: `<table class="tbl dense"><thead><tr><th>Model</th><th class="num">Good</th><th class="num">Yield</th></tr></thead><tbody>
              ${models.map((m) => `<tr><td><div class="b">${esc(m.model)}</div><div class="xs subtle">${esc(U.truncate(m.name, 26))}</div></td>
                <td class="num">${U.fmtInt(m.good)}</td>
                <td class="num" style="color:${m.yieldPct >= 99 ? 'var(--ok)' : m.yieldPct >= 97 ? 'var(--fg)' : 'var(--danger)'}">${U.fmtNum(m.yieldPct, 2)}%</td></tr>`).join('')}
            </tbody></table>`
          })}
        </div>

        <div class="grid g2 mt16">
          ${H.card({
            title: 'Material watch-list', subtitle: 'Shortages against the released and firm-planned order book',
            actions: `<button class="btn sm" data-nav="#/planning/materials">All shortages</button>`,
            tight: true,
            body: shortages.length ? `<table class="tbl dense"><thead><tr><th>Component</th><th class="num">Required</th><th class="num">Available</th><th class="num">Short</th><th>Status</th></tr></thead><tbody>
              ${shortages.filter((s) => s.procurement === 'BUY').slice(0, 7).map((s) => `<tr class="clickable" data-nav="#/planning/materials">
                <td><div class="b mono">${esc(s.code)}</div><div class="xs subtle">${esc(U.truncate(s.name, 34))}</div></td>
                <td class="num">${U.fmtInt(s.required)}</td><td class="num">${U.fmtInt(s.available)}</td>
                <td class="num" style="color:var(--danger)">${U.fmtInt(s.shortBy)}</td>
                <td>${H.status(s.severity)}</td></tr>`).join('')}</tbody></table>`
              : H.empty('Full material coverage for the current horizon', 'check')
          })}
          ${H.card({
            title: 'Activity', subtitle: 'Every change is written to the audit trail',
            actions: `<button class="btn sm" data-nav="#/admin/audit">Audit trail</button>`,
            body: `<div class="timeline">${audit.map((a) => `
              <div class="ev ${a.command.indexOf('close') >= 0 || a.command.indexOf('release') >= 0 ? 'ok' : a.command.indexOf('ncr') >= 0 ? 'fail' : 'muted'}">
                <div class="small">${esc(a.summary)}</div>
                <div class="xs subtle">${esc(a.userName)} · ${esc(U.fmtAgo(a.at))}${a.signatureId ? ' · ' + H.icon('signature', 11) + ' signed' : ''}</div>
              </div>`).join('')}</div>`
          })}
        </div>`
      });
    }
  });

  /* ------------------------------------------------------ executive KPIs -- */
  App.register('/analytics/exec', {
    title: 'Executive KPIs',
    perm: 'rep.analytics.view',
    render() {
      const plantId = RBAC.plantId();
      const snap = MES.analytics.snapshot(plantId);
      const targets = DB.all('kpiTargets');
      const groups = U.groupBy(targets, 'group');
      const map = {
        OEE: snap.oee, AVAIL: snap.availability, PERF: snap.performance, QUAL: snap.quality,
        FPY: snap.fpy, SCRAP: snap.scrap, DPMO: snap.dpmo, OTD: snap.otd,
        SCHADH: snap.scheduleAdherence, MTBF: snap.mtbf, MTTR: snap.mttr,
        INVACC: snap.inventoryAccuracy, COPQ: snap.copq, LABEFF: snap.labourEfficiency
      };
      const oee90 = MES.analytics.oeeByDay(90, { plantId });
      const copq = MES.quality.copq(30);
      const byLine = MES.analytics.oeeByLine(30, plantId);
      const byShift = MES.analytics.oeeByShift(30, plantId);
      const prodModels = MES.analytics.productionByModel(30);

      const scorecard = [];
      for (const [group, list] of groups) {
        scorecard.push(`<tr class="group-row"><td colspan="6">${esc(group)}</td></tr>`);
        for (const t of list) {
          const m = map[t.code];
          if (!m) continue;
          const ok = t.direction === 'down' ? m.value <= t.target : m.value >= t.target;
          const gap = t.direction === 'down' ? t.target - m.value : m.value - t.target;
          scorecard.push(`<tr>
            <td>${esc(t.name)}</td>
            <td class="num b">${U.fmtNum(m.value, m.value < 100 ? 2 : 0)}</td>
            <td class="mid subtle">${esc(t.unit)}</td>
            <td class="num">${U.fmtNum(t.target, t.target < 100 ? 2 : 0)}</td>
            <td class="num" style="color:${ok ? 'var(--ok)' : 'var(--danger)'}">${U.fmtDelta(gap, 2)}</td>
            <td>${ok ? H.badge('On target', 'ok') : H.badge('Below target', 'danger')}</td>
          </tr>`);
        }
      }

      return H.page({
        title: 'Executive KPI board',
        subtitle: 'Rolling performance against the plant scorecard — ' + esc(DB.get('plants', plantId).name),
        actions: `<button class="btn sm" data-action="export-exec">${H.icon('download', 14)} Export scorecard</button>`,
        body: `
        <div class="grid g4">
          ${H.kpi({ label: 'OEE (7d)', value: U.fmtNum(snap.oee.value, 1), unit: '%', rawValue: snap.oee.value, target: 85, targetDisplay: '85%', delta: U.round(snap.oee.value - snap.oee.prev, 1) })}
          ${H.kpi({ label: 'Output (30d)', value: U.fmtCompact(snap.output30d), unit: 'units', foot: `<span class="muted">${U.fmtCompact(snap.output7d)} last 7 days</span>` })}
          ${H.kpi({ label: 'Cost of poor quality', value: U.fmtNum(copq.pctOfRevenue, 2), unit: '% rev', rawValue: copq.pctOfRevenue, target: 2.5, lowerIsBetter: true, targetDisplay: '2.50%' })}
          ${H.kpi({ label: 'Schedule adherence', value: U.fmtNum(snap.scheduleAdherence.value, 1), unit: '%', rawValue: snap.scheduleAdherence.value, target: 95, targetDisplay: '95%' })}
        </div>

        <div class="grid g-2-1 mt16">
          ${H.chartCard({
            title: 'OEE — 90 day trend with 7-day moving average', height: 260,
            chart: (function () {
              const vals = oee90.map((d) => d.oee);
              const ma = vals.map((v, i) => {
                const w = vals.slice(Math.max(0, i - 6), i + 1).filter((x) => x > 0);
                return w.length ? U.round(U.stats.mean(w), 1) : null;
              });
              return C.line({
                series: [{ name: 'Daily OEE', values: vals, color: 'var(--chart-1)', width: 1.1 },
                  { name: '7-day average', values: ma, color: 'var(--chart-3)', width: 2.4 }],
                labels: oee90.map((d) => d.label), fmt: 'pct', dots: false,
                refLines: [{ value: 85, label: 'Target' }]
              });
            })(),
            legend: C.legend([{ name: 'Daily OEE', color: 'var(--chart-1)' }, { name: '7-day moving average', color: 'var(--chart-3)' }])
          })}
          ${H.chartCard({
            title: 'Cost of poor quality — 30 days', height: 260,
            chart: C.hbar({ rows: copq.breakdown.map((b) => ({ name: b.name, value: b.value, display: U.fmtCr(b.value) })), width: 380, rowH: 34, labelW: 130, valueW: 78 }),
            note: `Total ${U.fmtCr(copq.total)} — ${U.fmtNum(copq.pctOfRevenue, 2)}% of dispatched value`
          })}
        </div>

        <div class="grid g2 mt16">
          ${H.card({
            title: 'Balanced scorecard', tight: true,
            body: `<table class="tbl dense scorecard"><thead><tr><th>Measure</th><th class="num">Actual</th><th class="mid">Unit</th><th class="num">Target</th><th class="num">Gap</th><th>Status</th></tr></thead>
              <tbody>${scorecard.join('')}</tbody></table>`
          })}
          <div>
            ${H.chartCard({
              title: 'OEE by line — 30 days', height: 210,
              chart: C.hbar({
                rows: U.sortBy(byLine, 'oee', 'desc').map((l) => ({ name: l.name, value: l.oee, display: U.fmtNum(l.oee, 1) + '%', color: l.oee >= 85 ? 'var(--ok)' : l.oee >= 75 ? 'var(--chart-3)' : 'var(--danger)' })),
                max: 100, width: 460, rowH: 22, labelW: 128, valueW: 56
              })
            })}
            ${H.chartCard({
              title: 'OEE by shift — 30 days', height: 180,
              chart: C.bar({
                series: [
                  { name: 'Availability', values: byShift.map((s) => s.availability), color: 'var(--chart-2)' },
                  { name: 'Performance', values: byShift.map((s) => s.performance), color: 'var(--chart-3)' },
                  { name: 'Quality', values: byShift.map((s) => s.quality), color: 'var(--chart-1)' }
                ],
                labels: byShift.map((s) => 'Shift ' + s.shift), fmt: 'pct', height: 170
              }),
              legend: C.legend([{ name: 'Availability', color: 'var(--chart-2)' }, { name: 'Performance', color: 'var(--chart-3)' }, { name: 'Quality', color: 'var(--chart-1)' }])
            })}
          </div>
        </div>

        <div class="mt16">${H.card({
          title: 'Model performance — 30 days', tight: true,
          body: MES.grid.create({
            id: 'g-exec-models', rows: prodModels, pageSize: 15, exportName: 'model-performance',
            columns: [
              { key: 'model', label: 'Model', fmt: (r) => `<div class="b">${esc(r.model)}</div><div class="xs subtle">${esc(r.name)}</div>` },
              { key: 'brand', label: 'Brand', fmt: (r) => H.badge(r.brand, r.brand === 'Alcatel' ? 'violet' : 'accent') },
              { key: 'orders', label: 'Orders', align: 'right', fmt: (r) => U.fmtInt(r.orders) },
              { key: 'planned', label: 'Planned', align: 'right', fmt: (r) => U.fmtInt(r.planned) },
              { key: 'good', label: 'Good', align: 'right', fmt: (r) => U.fmtInt(r.good) },
              { key: 'rework', label: 'Rework', align: 'right', fmt: (r) => U.fmtInt(r.rework) },
              { key: 'scrap', label: 'Scrap', align: 'right', fmt: (r) => U.fmtInt(r.scrap) },
              { key: 'yieldPct', label: 'Yield', align: 'right', fmt: (r) => `<span style="color:${r.yieldPct >= 99 ? 'var(--ok)' : r.yieldPct >= 97 ? 'inherit' : 'var(--danger)'}">${U.fmtNum(r.yieldPct, 2)}%</span>` },
              { key: 'value', label: 'Retail value', align: 'right', fmt: (r) => U.fmtCr(r.value) }
            ],
            footer: [{ key: 'good', agg: 'sum' }, { key: 'scrap', agg: 'sum' }, { key: 'planned', agg: 'sum' }, { key: 'value', agg: 'sum', fmt: (v) => U.fmtCr(v) }],
            defaultSort: { key: 'good', dir: 'desc' }
          })
        })}</div>`
      });
    }
  });

  MES.actions['export-exec'] = function () {
    const snap = MES.analytics.snapshot(RBAC.plantId());
    const rows = [['Measure', 'Actual', 'Unit', 'Target']];
    for (const t of DB.all('kpiTargets')) {
      const key = { OEE: 'oee', AVAIL: 'availability', PERF: 'performance', QUAL: 'quality', FPY: 'fpy', SCRAP: 'scrap', DPMO: 'dpmo', OTD: 'otd', SCHADH: 'scheduleAdherence', MTBF: 'mtbf', MTTR: 'mttr', INVACC: 'inventoryAccuracy', COPQ: 'copq', LABEFF: 'labourEfficiency' }[t.code];
      if (!key || !snap[key]) continue;
      rows.push([t.name, snap[key].value, t.unit, t.target]);
    }
    U.download('nxtcell-scorecard-' + U.dayKey(Date.now()) + '.csv', U.csv(rows), 'text/csv');
    H.ok('Scorecard exported');
  };
})(typeof window !== 'undefined' ? window : globalThis);

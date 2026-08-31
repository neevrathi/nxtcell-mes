/* ==========================================================================
 * Nxtcell MES — views/shopfloor.js
 * Live floor overview, andon board, OEE & downtime analysis, labour & shifts.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ======================================================== LIVE FLOOR ==== */
  App.register('/shopfloor', {
    title: 'Live floor',
    perm: 'core.dashboard.view',
    render(ctx) {
      const plantId = RBAC.plantId();
      const lines = DB.all('lines').filter((l) => l.plantId === plantId);
      const selected = ctx.params.line && DB.get('lines', ctx.params.line) ? ctx.params.line : lines[0].id;
      const s = MES.execution.lineState(selected);
      const pulse = MES.execution.plantPulse(plantId);
      const shiftStart = MES.execution.shiftStart(Date.now());
      const hours = DB.by('oeeHours', 'lineId', selected).filter((h) => h.at >= Date.now() - 24 * 3600000);
      const dt = U.sortBy(DB.by('downtimeEvents', 'lineId', selected).filter((d) => d.startAt >= Date.now() - 24 * 3600000), 'startAt', 'desc');
      const stations = U.sortBy(DB.by('stations', 'lineId', selected), 'seq');
      const dispatch = MES.execution.dispatchList(selected);
      const andon = DB.by('andonCalls', 'lineId', selected).filter((a) => a.status !== 'RESOLVED');

      return H.page({
        title: 'Live floor',
        subtitle: `${pulse.running} of ${lines.length} lines running · ${U.fmtInt(pulse.produced)} units this shift · shift ${MES.execution.shiftOf(Date.now())}`,
        actions: `${RBAC.can('exec.andon.raise') ? `<button class="btn sm" data-action="andon-new" data-line="${selected}">${H.icon('bell', 14)} Raise andon</button>` : ''}
          ${RBAC.can('exec.downtime.post') ? `<button class="btn sm" data-action="dt-new" data-line="${selected}">${H.icon('pause', 14)} Record downtime</button>` : ''}
          <button class="btn sm" data-action="refresh">${H.icon('refresh', 14)} Refresh</button>`,
        body: `
        <div class="row wrap mb12" style="gap:8px">
          ${lines.map((l) => {
            const st = MES.execution.lineState(l.id);
            const led = l.andonState === 'RED' ? 'red' : l.andonState === 'AMBER' ? 'amber' : l.status === 'RUNNING' ? 'green' : 'grey';
            return `<button class="btn sm ${l.id === selected ? 'primary' : ''}" data-nav="#/shopfloor?line=${l.id}">
              <span class="dot-led ${led}"></span> ${esc(l.code)} <span class="subtle">${st.oee ? U.fmtNum(st.oee, 0) + '%' : '—'}</span></button>`;
          }).join('')}
        </div>

        <div class="grid g-2-1">
          ${H.card({
            title: s.line.name,
            subtitle: `${esc(DB.label('workCenters', s.line.workCenterId))} · ${s.line.crewSize} operators · takt ${s.taktSec ? U.fmtNum(s.taktSec, 1) + ' s' : '—'}`,
            actions: `${H.status(s.status)} ${andon.length ? H.badge(andon.length + ' andon', 'danger') : ''}`,
            body: `
            <div class="stat-row mb12">
              <div class="mini-stat"><span class="v">${s.oee ? U.fmtNum(s.oee, 1) + '%' : '—'}</span><span class="l">OEE (8 h)</span></div>
              <div class="mini-stat"><span class="v">${U.fmtNum(s.availability, 1)}%</span><span class="l">Availability</span></div>
              <div class="mini-stat"><span class="v">${U.fmtNum(s.performance, 1)}%</span><span class="l">Performance</span></div>
              <div class="mini-stat"><span class="v">${U.fmtNum(s.quality, 1)}%</span><span class="l">Quality</span></div>
              <div class="mini-stat"><span class="v">${U.fmtInt(s.shiftProduced)}</span><span class="l">Produced</span></div>
              <div class="mini-stat"><span class="v" style="color:var(--danger)">${U.fmtInt(s.shiftScrap)}</span><span class="l">Scrap</span></div>
              <div class="mini-stat"><span class="v">${U.fmtInt(s.downMin)}</span><span class="l">Downtime min</span></div>
            </div>
            ${s.wo ? `<div class="card" style="box-shadow:none;background:var(--bg-sunken)"><div class="card-body" style="padding:11px">
              <div class="row"><div>
                <div class="b">${esc(s.wo.number)} · ${esc(s.wo.itemCode)}</div>
                <div class="small muted">${esc(s.wo.itemName)}${s.wo.colorVariant ? ' · ' + esc(s.wo.colorVariant) : ''}</div>
              </div><div class="spacer"></div>
              <button class="btn sm" data-action="open-wo" data-id="${s.wo.id}">Open order</button></div>
              <div class="row mt8" style="gap:12px">
                <div style="flex:1">${H.progress(U.clamp(s.wo.goodQty / s.wo.qty, 0, 1))}</div>
                <span class="mono small">${U.fmtInt(s.wo.goodQty)} / ${U.fmtInt(s.wo.qty)}</span>
              </div></div></div>` : `<div class="empty" style="padding:22px">No order loaded on this line</div>`}
            <div class="mt16"><div class="small muted mb8">Stations</div>
              <div class="station-strip">${stations.map((st) => `
                <div class="station-chip ${(st.status || 'idle').toLowerCase()}">
                  <div class="b">${esc(st.opCode)}</div>
                  <div class="xs subtle">${esc(st.type.toLowerCase())}${st.serialCapture ? ' · serial' : ''}</div>
                  <div class="xs">${st.currentOperatorId ? esc(U.truncate(DB.label('users', st.currentOperatorId), 14)) : '<span class="subtle">unmanned</span>'}</div>
                </div>`).join('')}</div></div>`
          })}
          ${H.chartCard({
            title: 'Hourly output — last 24 h', height: 240,
            chart: C.bar({
              series: [{ name: 'Good', values: hours.map((h) => h.goodQty), color: 'var(--chart-1)' },
                { name: 'Scrap', values: hours.map((h) => h.scrapQty), color: 'var(--chart-5)' }],
              labels: hours.map((h) => U.pad(new Date(h.at).getHours(), 2)), stacked: true, fmt: 'compact', maxXLabels: 12
            }),
            legend: C.legend([{ name: 'Good', color: 'var(--chart-1)', value: U.fmtInt(U.sumBy(hours, 'goodQty')) },
              { name: 'Scrap', color: 'var(--chart-5)', value: U.fmtInt(U.sumBy(hours, 'scrapQty')) }])
          })}
        </div>

        <div class="grid g-2-1 mt16">
          ${H.card({
            title: 'Dispatch list', subtitle: 'Next orders queued on this line', tight: true,
            body: dispatch.length ? `<table class="tbl dense"><thead><tr><th>Order</th><th>Item</th><th class="num">Qty</th><th>Start</th><th>Status</th></tr></thead><tbody>
              ${dispatch.slice(0, 8).map((w) => `<tr class="clickable" data-action="open-wo" data-id="${w.id}">
                <td class="mono b">${esc(w.number)}</td><td>${esc(w.itemCode)}</td>
                <td class="num">${U.fmtInt(w.qty)}</td><td class="small">${esc(U.fmtDateTime(w.plannedStart))}</td>
                <td>${H.status(w.status)}</td></tr>`).join('')}</tbody></table>`
              : H.empty('Nothing queued')
          })}
          ${H.card({
            title: 'Downtime — last 24 h', subtitle: U.fmtInt(U.sumBy(dt, 'minutes')) + ' minutes across ' + dt.length + ' events', tight: true,
            body: dt.length ? `<table class="tbl dense"><thead><tr><th>Time</th><th>Reason</th><th class="num">Min</th></tr></thead><tbody>
              ${dt.slice(0, 10).map((d) => `<tr><td class="small">${esc(U.fmtTime(d.startAt))}</td>
                <td><div>${esc(d.reasonName)}</div>${d.comment ? `<div class="xs subtle">${esc(U.truncate(d.comment, 40))}</div>` : ''}</td>
                <td class="num">${U.fmtInt(d.minutes)}</td></tr>`).join('')}</tbody></table>`
              : H.empty('No downtime recorded')
          })}
        </div>`
      });
    }
  });

  /* ============================================================ ANDON ===== */
  App.register('/shopfloor/andon', {
    title: 'Andon board',
    perm: 'core.dashboard.view',
    render() {
      const plantId = RBAC.plantId();
      const lines = DB.all('lines').filter((l) => l.plantId === plantId);
      const open = U.sortBy(DB.all('andonCalls').filter((a) => a.status !== 'RESOLVED'), 'at');
      const stats = MES.execution.andonStats(30);
      const recent = U.sortBy(DB.all('andonCalls').filter((a) => a.at >= Date.now() - 7 * 86400000), 'at', 'desc');
      const byType = Array.from(U.countBy(recent, 'type')).map(([name, value]) => ({ name, value }));

      return H.page({
        title: 'Andon board',
        subtitle: `${open.length} open calls · average response ${U.fmtNum(stats.avgResponseMin, 1)} min, resolution ${U.fmtNum(stats.avgResolutionMin, 1)} min`,
        actions: RBAC.can('exec.andon.raise') ? `<button class="btn primary sm" data-action="andon-new">${H.icon('bell', 14)} Raise andon</button>` : '',
        body: `
        <div class="andon-grid mb16">
          ${lines.map((l) => {
            const calls = open.filter((a) => a.lineId === l.id);
            const worst = calls.find((c) => c.severity === 'HIGH') || calls[0];
            const cls = worst ? (worst.severity === 'HIGH' ? 'red' : 'amber') : (l.status === 'RUNNING' ? 'green' : '');
            return `<div class="andon-tile ${cls}" data-nav="#/shopfloor?line=${l.id}" style="cursor:pointer">
              <div class="row"><span class="dot-led ${cls === 'red' ? 'red' : cls === 'amber' ? 'amber' : l.status === 'RUNNING' ? 'green' : 'grey'}"></span>
                <span class="big">${esc(l.code)}</span><span class="spacer"></span>${H.status(l.status)}</div>
              <div class="small muted mt8">${esc(l.name)}</div>
              ${worst ? `<div class="mt8"><div class="b">${esc(U.titleCase(worst.type.toLowerCase()))}</div>
                <div class="small">${esc(U.truncate(worst.message, 56))}</div>
                <div class="xs subtle mt8">Raised ${esc(U.fmtAgo(worst.at))} by ${esc(DB.label('users', worst.raisedBy))}</div>
                <div class="row mt8" style="gap:6px">
                  ${worst.status === 'RAISED' && RBAC.can('exec.andon.close') ? `<button class="btn sm" data-action="andon-ack" data-id="${worst.id}">Acknowledge</button>` : ''}
                  ${RBAC.can('exec.andon.close') ? `<button class="btn sm primary" data-action="andon-resolve" data-id="${worst.id}">Resolve</button>` : ''}
                </div></div>`
                : `<div class="small subtle mt8">No open calls</div>`}
              ${calls.length > 1 ? `<div class="xs subtle mt8">+${calls.length - 1} more open</div>` : ''}
            </div>`;
          }).join('')}
        </div>

        <div class="grid g-2-1">
          ${H.card({ title: 'Call log — 7 days', tight: true, body: MES.grid.create({
            id: 'g-andon', rows: recent, pageSize: 15, exportName: 'andon-calls',
            search: ['message'], filters: [{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'severity', label: 'Severity' }, { key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }],
            columns: [
              { key: 'at', label: 'Raised', fmt: (r) => `<div>${esc(U.fmtStamp(r.at))}</div><div class="xs subtle">shift ${esc(r.shift)}</div>` },
              { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId)) },
              { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, r.type === 'SAFETY' ? 'danger' : 'plain') },
              { key: 'message', label: 'Message', fmt: (r) => esc(U.truncate(r.message, 52)) },
              { key: 'raisedBy', label: 'Raised by', fmt: (r) => esc(DB.label('users', r.raisedBy)) },
              { key: 'responseMin', label: 'Response', align: 'right', fmt: (r) => r.responseMin != null ? U.fmtNum(r.responseMin, 1) + ' m' : '—' },
              { key: 'resolutionMin', label: 'Resolution', align: 'right', fmt: (r) => r.resolutionMin != null ? U.fmtNum(r.resolutionMin, 1) + ' m' : '—' },
              { key: 'severity', label: 'Severity', fmt: (r) => H.status(r.severity) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ]
          }) })}
          <div>
            ${H.chartCard({ title: 'Calls by type — 7 days', height: 200,
              chart: C.donut({ size: 190, data: byType, centerValue: recent.length, centerLabel: 'calls' }),
              legend: C.legend(byType.map((b, i) => ({ name: U.titleCase(b.name.toLowerCase()), color: C.color(i), value: b.value }))) })}
            ${H.chartCard({ title: 'Response time by line', height: 200, cls: 'mt12',
              chart: C.hbar({
                rows: lines.map((l) => {
                  const cs = recent.filter((a) => a.lineId === l.id && a.responseMin != null);
                  return { name: l.code, value: cs.length ? U.round(U.stats.mean(cs.map((c) => c.responseMin)), 1) : 0 };
                }).filter((r) => r.value > 0),
                width: 400, rowH: 22, labelW: 74, valueW: 54, fmt: 'num'
              }),
              note: 'Average minutes from call to acknowledgement'
            })}
          </div>
        </div>`
      });
    }
  });

  MES.actions['andon-new'] = function (el) {
    const lineId = el.getAttribute('data-line');
    H.modal({
      title: 'Raise andon call', size: 'narrow',
      body: H.field({ label: 'Line', name: 'lineId', type: 'select', value: lineId, options: DB.all('lines').filter((l) => l.plantId === RBAC.plantId()).map((l) => ({ value: l.id, label: l.name })) })
        + H.field({ label: 'Type', name: 'type', type: 'select', style: 'margin-top:12px', options: ['MATERIAL', 'QUALITY', 'MAINTENANCE', 'SAFETY', 'OTHER'].map((t) => ({ value: t, label: U.titleCase(t.toLowerCase()) })) })
        + H.field({ label: 'Severity', name: 'severity', type: 'select', style: 'margin-top:12px', value: 'MEDIUM', options: ['LOW', 'MEDIUM', 'HIGH'].map((t) => ({ value: t, label: U.titleCase(t.toLowerCase()) })) })
        + H.field({ label: 'Message', name: 'message', type: 'textarea', rows: 2, style: 'margin-top:12px' }),
      okText: 'Raise call',
      onOk: (d) => { const r = E.try('andon.raise', d); if (r.ok) { H.ok('Andon raised'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };
  MES.actions['andon-ack'] = function (el) {
    const r = E.try('andon.ack', { id: el.getAttribute('data-id') });
    if (r.ok) { H.ok('Acknowledged', 'Response ' + U.fmtNum(r.result.call.responseMin, 1) + ' min'); App.refresh(); } else H.err('Failed', r.error.message);
  };
  MES.actions['andon-resolve'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Resolve andon call', size: 'narrow',
      body: H.field({ label: 'Resolution', name: 'resolution', type: 'textarea', rows: 2, placeholder: 'What was done?' }),
      okText: 'Resolve',
      onOk: (d) => { const r = E.try('andon.resolve', { id, resolution: d.resolution }); if (r.ok) { H.ok('Call resolved', U.fmtNum(r.result.call.resolutionMin, 1) + ' min'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };
  MES.actions['dt-new'] = function (el) {
    const lineId = el.getAttribute('data-line');
    H.modal({
      title: 'Record downtime',
      body: H.formGrid([
        H.field({ label: 'Line', name: 'lineId', type: 'select', value: lineId, options: DB.all('lines').filter((l) => l.plantId === RBAC.plantId()).map((l) => ({ value: l.id, label: l.name })) }),
        H.field({ label: 'Reason', name: 'reasonCode', type: 'select', options: DB.all('downtimeReasons').map((r) => ({ value: r.code, label: r.name + ' (' + r.type.toLowerCase() + ')' })) }),
        H.field({ label: 'Duration (minutes)', name: 'minutes', type: 'number', value: 15, min: 1 }),
        H.field({ label: 'Comment', name: 'comment' })
      ]),
      okText: 'Post downtime',
      onOk: (d) => {
        const r = E.try('downtime.post', { lineId: d.lineId, reasonCode: d.reasonCode, minutes: Number(d.minutes), comment: d.comment });
        if (r.ok) { H.ok('Downtime recorded'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };

  /* ====================================================== OEE & DOWNTIME == */
  let oeeDays = 30;
  App.register('/shopfloor/oee', {
    title: 'OEE & downtime',
    perm: 'core.dashboard.view',
    render() {
      const plantId = RBAC.plantId();
      const from = Date.now() - oeeDays * 86400000;
      const range = MES.analytics.oeeRange({ from, plantId });
      const byLine = MES.analytics.oeeByLine(oeeDays, plantId);
      const byDay = MES.analytics.oeeByDay(oeeDays, { plantId });
      const pareto = MES.execution.downtimePareto({ from, plantId });
      const unplanned = MES.execution.downtimePareto({ from, plantId, unplannedOnly: true });
      const waterfall = MES.analytics.lossWaterfall(oeeDays, plantId);
      const events = U.sortBy(DB.all('downtimeEvents').filter((d) => d.startAt >= from && d.plantId === plantId), 'startAt', 'desc');

      // shift × line heat map
      const lines = DB.all('lines').filter((l) => l.plantId === plantId);
      const cells = [];
      lines.forEach((l, y) => {
        ['A', 'B', 'C'].forEach((sh, x) => {
          const r = MES.analytics.oeeRange({ from, plantId, lineId: l.id, shift: sh });
          if (r.hours) cells.push({ x, y, value: r.oee, title: l.code + ' shift ' + sh + ':' });
        });
      });

      return H.page({
        title: 'OEE & downtime',
        subtitle: `Overall equipment effectiveness and loss analysis over the last ${oeeDays} days`,
        actions: H.pills([{ key: '7', label: '7 d' }, { key: '30', label: '30 d' }, { key: '90', label: '90 d' }], String(oeeDays), 'oee-range'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'OEE', value: U.fmtNum(range.oee, 1), unit: '%', rawValue: range.oee, target: 85, targetDisplay: '85%' })}
          ${H.kpi({ label: 'Availability', value: U.fmtNum(range.availability, 1), unit: '%', rawValue: range.availability, target: 92, targetDisplay: '92%' })}
          ${H.kpi({ label: 'Performance', value: U.fmtNum(range.performance, 1), unit: '%', rawValue: range.performance, target: 95, targetDisplay: '95%' })}
          ${H.kpi({ label: 'Quality', value: U.fmtNum(range.quality, 1), unit: '%', rawValue: range.quality, target: 98.5, targetDisplay: '98.5%' })}
        </div>

        ${H.chartCard({
          title: 'Six big losses — planned time to fully productive time', height: 280,
          subtitle: 'Minutes across the plant for the selected window',
          chart: C.waterfall({ steps: waterfall, width: 1000 })
        })}

        <div class="grid g2 mt16">
          ${H.chartCard({ title: 'OEE trend', height: 250,
            chart: C.line({ series: [{ name: 'OEE', values: byDay.map((d) => d.oee), color: 'var(--chart-1)' }],
              labels: byDay.map((d) => d.label), fmt: 'pct', area: true, dots: oeeDays <= 30,
              refLines: [{ value: 85, label: 'Target' }] }) })}
          ${H.chartCard({ title: 'Downtime Pareto', subtitle: 'All reasons, minutes lost', height: 250,
            chart: C.pareto({ rows: pareto, limit: 10, width: 620 }) })}
        </div>

        <div class="grid g-2-1 mt16">
          ${H.card({ title: 'Downtime by reason', tight: true, body: `<table class="tbl dense"><thead><tr><th>Reason</th><th>Type</th><th class="num">Events</th><th class="num">Minutes</th><th class="num">Mean</th><th class="num">Share</th></tr></thead><tbody>
            ${pareto.map((r) => `<tr><td class="b">${esc(r.name)}</td><td>${H.badge(r.type, r.type === 'PLANNED' ? 'plain' : 'warn')}</td>
              <td class="num">${U.fmtInt(r.events)}</td><td class="num">${U.fmtInt(r.minutes)}</td>
              <td class="num">${U.fmtNum(r.mttrMin, 1)}</td><td class="num">${U.fmtPct(r.pct, 1)}</td></tr>`).join('')}
          </tbody></table>` })}
          ${H.chartCard({ title: 'OEE by line × shift', height: 260,
            chart: C.heatmap({ xLabels: ['Shift A', 'Shift B', 'Shift C'], yLabels: lines.map((l) => l.code), cells, cell: 46, labelW: 70, min: 50, max: 100 }),
            note: 'Darker is better — average OEE %' })}
        </div>

        ${H.card({ title: 'Downtime events', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-dt', rows: events, pageSize: 20, exportName: 'downtime',
          search: ['reasonName', 'comment'],
          filters: [{ key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }, { key: 'type', label: 'Type' }, { key: 'category', label: 'Category' }, { key: 'shift', label: 'Shift' }],
          columns: [
            { key: 'startAt', label: 'Start', fmt: (r) => esc(U.fmtStamp(r.startAt)) },
            { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId)) },
            { key: 'reasonName', label: 'Reason' },
            { key: 'category', label: 'Category', fmt: (r) => H.badge(r.category, 'plain') },
            { key: 'minutes', label: 'Minutes', align: 'right', fmt: (r) => U.fmtInt(r.minutes) },
            { key: 'shift', label: 'Shift', align: 'center' },
            { key: 'comment', label: 'Comment', fmt: (r) => esc(U.truncate(r.comment || '—', 46)) },
            { key: 'reportedBy', label: 'Reported by', fmt: (r) => esc(DB.label('users', r.reportedBy)) }
          ],
          footer: [{ key: 'minutes', agg: 'sum' }]
        }) })}`
      });
    }
  });
  MES.actions['oee-range'] = (el) => { oeeDays = Number(el.getAttribute('data-val')); App.render(); };

  /* ========================================================= LABOUR ======= */
  App.register('/shopfloor/labour', {
    title: 'Labour & shifts',
    perm: 'core.dashboard.view',
    render() {
      const plantId = RBAC.plantId();
      const leaders = MES.execution.operatorLeaderboard(7);
      const eff = MES.execution.labourEfficiency({ from: Date.now() - 7 * 86400000 });
      const logs = U.sortBy(DB.all('shiftLogs').filter((s) => s.plantId === plantId), 'startAt', 'desc');
      const skills = DB.all('operatorSkills');
      const expiring = skills.filter((s) => s.expiresAt < Date.now() + 30 * 86400000);
      const byShift = ['A', 'B', 'C'].map((sh) => {
        const l = logs.filter((x) => x.shift === sh && x.startAt >= Date.now() - 30 * 86400000);
        return { shift: sh, produced: U.sumBy(l, 'producedQty'), good: U.sumBy(l, 'goodQty'), oee: l.length ? U.round(U.stats.mean(l.map((x) => x.oee)) * 100, 1) : 0, down: U.sumBy(l, 'downMin'), absentees: U.sumBy(l, 'absentees') };
      });

      return H.page({
        title: 'Labour & shifts',
        subtitle: `${U.fmtInt(DB.all('users').filter((u) => u.isOperator).length)} operators · labour efficiency ${U.fmtNum(eff.efficiencyPct, 1)}% over the last 7 days`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Labour efficiency (7d)', value: U.fmtNum(eff.efficiencyPct, 1), unit: '%', rawValue: eff.efficiencyPct, target: 92, targetDisplay: '92%' })}
          ${H.kpi({ label: 'Hours worked (7d)', value: U.fmtInt(eff.workedMin / 60), unit: 'h', icon: 'clock' })}
          ${H.kpi({ label: 'Earned hours (7d)', value: U.fmtInt(eff.earnedMin / 60), unit: 'h', icon: 'target' })}
          ${H.kpi({ label: 'Certifications expiring', value: U.fmtInt(expiring.length), icon: 'shield', foot: '<span class="muted">within 30 days</span>' })}
        </div>

        <div class="grid g2">
          ${H.chartCard({ title: 'Shift comparison — 30 days', height: 230,
            chart: C.bar({ series: [{ name: 'Good output', values: byShift.map((s) => s.good), color: 'var(--chart-1)' }],
              labels: byShift.map((s) => 'Shift ' + s.shift), fmt: 'compact' }),
            note: byShift.map((s) => `Shift ${s.shift}: OEE ${U.fmtNum(s.oee, 1)}%, ${U.fmtInt(s.down)} min downtime, ${s.absentees} absentees`).join(' · ') })}
          ${H.chartCard({ title: 'Operator efficiency distribution', height: 230,
            chart: C.histogram({ values: leaders.map((l) => l.efficiencyPct), bins: 12, target: 92, width: 560, height: 220 }),
            note: 'Percentage of standard time earned against time booked' })}
        </div>

        ${H.card({ title: 'Operator performance — 7 days', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-labour', rows: leaders, pageSize: 15, exportName: 'operator-performance',
          search: ['name'], filters: [{ key: 'shift', label: 'Shift' }],
          columns: [
            { key: 'name', label: 'Operator', fmt: (r) => H.userChip(r.userId) },
            { key: 'shift', label: 'Shift', align: 'center' },
            { key: 'confirmations', label: 'Confirmations', align: 'right', fmt: (r) => U.fmtInt(r.confirmations) },
            { key: 'units', label: 'Good units', align: 'right', fmt: (r) => U.fmtInt(r.units) },
            { key: 'scrap', label: 'Scrap', align: 'right', fmt: (r) => U.fmtInt(r.scrap) },
            { key: 'workedMin', label: 'Worked (h)', align: 'right', fmt: (r) => U.fmtNum(r.workedMin / 60, 1) },
            { key: 'earnedMin', label: 'Earned (h)', align: 'right', fmt: (r) => U.fmtNum(r.earnedMin / 60, 1) },
            { key: 'efficiencyPct', label: 'Efficiency', align: 'right', fmt: (r) => `<span style="color:${r.efficiencyPct >= 92 ? 'var(--ok)' : r.efficiencyPct >= 80 ? 'inherit' : 'var(--danger)'}">${U.fmtNum(r.efficiencyPct, 1)}%</span>` },
            { key: 'skills', label: 'Certifications', sortable: false, fmt: (r) => U.fmtInt(DB.all('operatorSkills').filter((s) => s.userId === r.userId).length) }
          ],
          footer: [{ key: 'units', agg: 'sum' }, { key: 'confirmations', agg: 'sum' }]
        }) })}

        ${H.card({ title: 'Shift log', subtitle: 'Handover notes from the last shifts', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-shiftlog', rows: logs, pageSize: 12, exportName: 'shift-log',
          search: ['handover'], filters: [{ key: 'shift', label: 'Shift' }, { key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }],
          columns: [
            { key: 'date', label: 'Date' },
            { key: 'shift', label: 'Shift', align: 'center', fmt: (r) => H.badge(r.shift, 'accent') },
            { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId)) },
            { key: 'supervisorId', label: 'Supervisor', fmt: (r) => esc(DB.label('users', r.supervisorId)) },
            { key: 'producedQty', label: 'Produced', align: 'right', fmt: (r) => U.fmtInt(r.producedQty) },
            { key: 'goodQty', label: 'Good', align: 'right', fmt: (r) => U.fmtInt(r.goodQty) },
            { key: 'downMin', label: 'Downtime', align: 'right', fmt: (r) => U.fmtInt(r.downMin) + ' m' },
            { key: 'oee', label: 'OEE', align: 'right', fmt: (r) => U.fmtPct(r.oee, 1) },
            { key: 'manpower', label: 'Crew', align: 'right', fmt: (r) => r.manpower + (r.absentees ? ` <span class="subtle">(−${r.absentees})</span>` : '') },
            { key: 'handover', label: 'Handover', fmt: (r) => esc(U.truncate(r.handover, 60)) }
          ]
        }) })}`
      });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);

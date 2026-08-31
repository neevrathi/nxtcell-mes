/* ==========================================================================
 * Nxtcell MES — views/maintenance.js
 * Asset register and reliability, maintenance orders, preventive plan, spares.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  App.register('/maint/assets', {
    title: 'Asset register',
    perm: 'maint.asset.view',
    render() {
      const rows = MES.maintenance.assetRanking();
      const rel = MES.maintenance.plantReliability(90);
      const cost = MES.maintenance.maintenanceCost(90);
      return H.page({
        title: 'Asset register & reliability',
        subtitle: `${rows.length} assets · MTBF ${U.fmtNum(rel.mtbfHours, 0)} h · MTTR ${U.fmtNum(rel.mttrMin, 0)} min over 90 days`,
        actions: RBAC.can('maint.order.manage') ? `<button class="btn primary sm" data-action="maint-new">${H.icon('wrench', 14)} Raise maintenance order</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'MTBF', value: U.fmtNum(rel.mtbfHours, 0), unit: 'h', rawValue: rel.mtbfHours, target: 260, targetDisplay: '260 h' })}
          ${H.kpi({ label: 'MTTR', value: U.fmtNum(rel.mttrMin, 0), unit: 'min', rawValue: rel.mttrMin, target: 45, lowerIsBetter: true, targetDisplay: '45 min' })}
          ${H.kpi({ label: 'Equipment availability', value: U.fmtNum(rel.availabilityPct, 2), unit: '%', icon: 'activity' })}
          ${H.kpi({ label: 'Maintenance cost (90 d)', value: U.fmtCr(cost.total), icon: 'wrench', foot: `<span class="muted">${U.fmtNum(cost.pmRatio, 0)}% preventive</span>` })}
        </div>
        <div class="grid g2 mb16">
          ${H.chartCard({ title: 'Downtime by asset — 90 days', height: 300,
            chart: C.hbar({ rows: rows.slice(0, 12).map((r) => ({ name: r.name + ' (' + (r.lineId ? DB.label('lines', r.lineId, 'code') : 'utility') + ')', value: r.downtimeMin, display: U.fmtInt(r.downtimeMin) + ' min', color: r.criticality === 'A' ? 'var(--danger)' : 'var(--chart-3)' })), width: 520, rowH: 24, labelW: 220, labelChars: 34 }) })}
          ${H.chartCard({ title: 'Preventive vs breakdown spend', height: 300,
            chart: C.donut({ size: 230, data: [{ name: 'Preventive', value: cost.preventive }, { name: 'Breakdown', value: cost.breakdown }], centerValue: U.fmtCr(cost.total), centerLabel: '90 days' }),
            legend: C.legend([{ name: 'Preventive', color: C.color(0), value: U.fmtCr(cost.preventive) }, { name: 'Breakdown', color: C.color(1), value: U.fmtCr(cost.breakdown) }]) })}
        </div>
        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-assets', rows, pageSize: 20, exportName: 'assets',
          search: ['name', 'model', 'code'],
          filters: [{ key: 'criticality', label: 'Criticality' }, { key: 'condition', label: 'Condition' }, { key: 'lineId', label: 'Line', labelFn: (v) => v ? DB.label('lines', v) : 'Utility' }],
          columns: [
            { key: 'code', label: 'Asset', fmt: (r) => `<div class="b">${esc(r.name)}</div><div class="xs subtle mono">${esc(r.code)} · ${esc(r.model)}</div>` },
            { key: 'lineId', label: 'Location', fmt: (r) => esc(r.lineId ? DB.label('lines', r.lineId) : 'Utility block') },
            { key: 'criticality', label: 'Crit.', align: 'center', fmt: (r) => H.badge(r.criticality, r.criticality === 'A' ? 'danger' : r.criticality === 'B' ? 'warn' : 'plain') },
            { key: 'condition', label: 'Condition', fmt: (r) => H.badge(r.condition, r.condition === 'GOOD' ? 'ok' : r.condition === 'FAIR' ? 'warn' : 'danger') },
            { key: 'failures', label: 'Failures', align: 'right' },
            { key: 'mtbfHours', label: 'MTBF (h)', align: 'right', fmt: (r) => U.fmtNum(r.mtbfHours, 0) },
            { key: 'mttrMin', label: 'MTTR (min)', align: 'right', fmt: (r) => U.fmtNum(r.mttrMin, 0) },
            { key: 'downtimeMin', label: 'Downtime', align: 'right', fmt: (r) => U.fmtInt(r.downtimeMin) + ' m' },
            { key: 'availabilityPct', label: 'Availability', align: 'right', fmt: (r) => `<span style="color:${r.availabilityPct >= 98 ? 'var(--ok)' : r.availabilityPct >= 95 ? 'inherit' : 'var(--danger)'}">${U.fmtNum(r.availabilityPct, 2)}%</span>` },
            { key: 'maintCost', label: 'Cost (90d)', align: 'right', fmt: (r) => U.fmtINR(r.maintCost) },
            { key: 'nextServiceAt', label: 'Next PM', fmt: (r) => `<span style="${r.nextServiceAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.nextServiceAt))}</span>` }
          ],
          onRow: (r) => openAsset(r.id)
        }) })}`
      });
    }
  });

  function openAsset(id) {
    const a = DB.get('assets', id);
    const orders = U.sortBy(DB.all('maintOrders').filter((o) => o.assetId === id), 'raisedAt', 'desc');
    const plan = DB.first('pmPlans', { assetId: id });
    const cal = DB.all('calibrations').filter((c) => c.assetId === id);
    const rel = MES.maintenance.reliability(id, 90);
    H.drawer({
      title: a.name, subtitle: esc(a.model + ' · ' + a.code),
      footer: RBAC.can('maint.order.manage') ? `<button class="btn" data-action="maint-new" data-asset="${id}">Raise order</button>` : '',
      body: `<div class="stat-row mb12">
        <div class="mini-stat"><span class="v">${U.fmtNum(rel.mtbfHours, 0)}</span><span class="l">MTBF (h)</span></div>
        <div class="mini-stat"><span class="v">${U.fmtNum(rel.mttrMin, 0)}</span><span class="l">MTTR (min)</span></div>
        <div class="mini-stat"><span class="v">${rel.failures}</span><span class="l">Failures 90 d</span></div>
        <div class="mini-stat"><span class="v">${U.fmtNum(rel.availabilityPct, 1)}%</span><span class="l">Availability</span></div>
      </div>
      ${H.kv([
        ['Serial number', `<span class="mono">${esc(a.serialNo)}</span>`],
        ['Manufacturer', esc(a.manufacturer)],
        ['Line / operation', esc((a.lineId ? DB.label('lines', a.lineId) : 'Utility') + ' · ' + a.opCode)],
        ['Installed', esc(U.fmtDate(a.installedAt))],
        ['Capital cost', U.fmtCr(a.capex)],
        ['Machine rate', U.fmtINR(a.ratePerHour) + ' / hour'],
        ['Running hours', U.fmtInt(a.runningHours)],
        ['Criticality', H.badge(a.criticality, a.criticality === 'A' ? 'danger' : 'plain')],
        ['Condition', H.badge(a.condition, a.condition === 'GOOD' ? 'ok' : 'warn')],
        ['Warranty to', esc(U.fmtDate(a.warrantyTo))],
        ['Last service', esc(U.fmtDate(a.lastServiceAt))],
        ['Next service', esc(U.fmtDate(a.nextServiceAt))]
      ])}
      ${plan ? H.card({ title: 'Preventive plan', cls: 'mt12', body: H.kv([
        ['Frequency', plan.frequencyDays + ' days'], ['Estimated duration', plan.estimatedMin + ' min'],
        ['Requires shutdown', plan.requiresShutdown ? 'Yes' : 'No'], ['Assigned to', H.userChip(plan.assignedTo)],
        ['Task list', '<ul style="margin:0;padding-left:16px">' + plan.tasks.map((t) => `<li>${esc(t)}</li>`).join('') + '</ul>']
      ]) }) : ''}
      ${cal.length ? H.card({ title: 'Calibration', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Last</th><th>Due</th><th>Agency</th><th>Certificate</th><th>Status</th></tr></thead><tbody>
        ${cal.map((c) => `<tr><td>${esc(U.fmtDate(c.lastAt))}</td><td>${esc(U.fmtDate(c.dueAt))}</td>
          <td class="small">${esc(c.agency)}</td><td class="mono xs">${esc(c.certificateNo)}</td>
          <td>${H.status(c.status)}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${H.card({ title: 'Maintenance history', tight: true, cls: 'mt12', body: orders.length
        ? `<table class="tbl dense"><thead><tr><th>Order</th><th>Type</th><th>Raised</th><th class="num">Duration</th><th class="num">Cost</th><th>Status</th></tr></thead><tbody>
          ${orders.map((o) => `<tr><td class="mono xs">${esc(o.number)}</td><td>${H.badge(o.type, o.type === 'BREAKDOWN' ? 'danger' : 'plain')}</td>
            <td class="small">${esc(U.fmtDate(o.raisedAt))}</td><td class="num">${o.durationMin ? U.fmtInt(o.durationMin) + ' m' : '—'}</td>
            <td class="num">${U.fmtINR((o.sparesCost || 0) + (o.labourCost || 0))}</td><td>${H.status(o.status)}</td></tr>`).join('')}</tbody></table>`
        : H.empty('No maintenance history') })}`
    });
  }

  App.register('/maint/orders', {
    title: 'Maintenance orders',
    perm: 'maint.asset.view',
    render() {
      const orders = U.sortBy(DB.all('maintOrders'), 'raisedAt', 'desc');
      const open = orders.filter((o) => o.status !== 'COMPLETED');
      return H.page({
        title: 'Maintenance orders',
        subtitle: `${open.length} open · ${orders.filter((o) => o.type === 'BREAKDOWN').length} breakdowns in the last 90 days`,
        actions: RBAC.can('maint.order.manage') ? `<button class="btn primary sm" data-action="maint-new">${H.icon('plus', 14)} New order</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Open orders', value: U.fmtInt(open.length), icon: 'wrench' })}
          ${H.kpi({ label: 'Breakdowns (90 d)', value: U.fmtInt(orders.filter((o) => o.type === 'BREAKDOWN').length), icon: 'alert' })}
          ${H.kpi({ label: 'PM compliance', value: U.fmtNum(MES.maintenance.compliance(90).compliancePct, 1), unit: '%', rawValue: MES.maintenance.compliance(90).compliancePct, target: 95, targetDisplay: '95%' })}
          ${H.kpi({ label: 'Downtime caused', value: U.fmtInt(U.sumBy(orders, 'downtimeMin')), unit: 'min', icon: 'clock' })}
        </div>
        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-mo', rows: orders, pageSize: 20, exportName: 'maintenance-orders',
          search: ['number', 'assetName', 'problem'],
          filters: [{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'priority', label: 'Priority' }],
          columns: [
            { key: 'number', label: 'Order', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'assetName', label: 'Asset', fmt: (r) => `<div>${esc(U.truncate(r.assetName, 32))}</div><div class="xs subtle">${esc(r.lineId ? DB.label('lines', r.lineId, 'code') : 'Utility')}</div>` },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, r.type === 'BREAKDOWN' ? 'danger' : 'plain') },
            { key: 'priority', label: 'Priority', fmt: (r) => H.status(r.priority) },
            { key: 'raisedAt', label: 'Raised', fmt: (r) => esc(U.fmtDateTime(r.raisedAt)) },
            { key: 'assignedTo', label: 'Technician', fmt: (r) => esc(DB.label('users', r.assignedTo)) },
            { key: 'durationMin', label: 'Duration', align: 'right', fmt: (r) => r.durationMin ? U.fmtInt(r.durationMin) + ' m' : '—' },
            { key: 'downtimeMin', label: 'Downtime', align: 'right', fmt: (r) => r.downtimeMin ? U.fmtInt(r.downtimeMin) + ' m' : '—' },
            { key: 'problem', label: 'Problem', fmt: (r) => esc(U.truncate(r.problem, 40)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => !RBAC.can('maint.order.manage') ? ''
              : r.status === 'ASSIGNED' ? `<button class="btn sm" data-action="maint-start" data-id="${r.id}">Start</button>`
              : r.status === 'IN_PROGRESS' ? `<button class="btn sm primary" data-action="maint-done" data-id="${r.id}">Complete</button>` : '' }
          ],
          onRow: (r) => openAsset(r.assetId)
        }) })}`
      });
    }
  });

  App.register('/maint/pm', {
    title: 'Preventive plan',
    perm: 'maint.asset.view',
    render() {
      const due = MES.maintenance.dueList(30);
      const comp = MES.maintenance.compliance(90);
      const plans = DB.all('pmPlans');
      const cals = DB.all('calibrations');
      const overdueCal = cals.filter((c) => c.status === 'OVERDUE');
      return H.page({
        title: 'Preventive maintenance & calibration',
        subtitle: `${due.filter((d) => d.status === 'OVERDUE').length} overdue · ${due.filter((d) => d.status === 'DUE_SOON').length} due within 3 days`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'PM compliance (90 d)', value: U.fmtNum(comp.compliancePct, 1), unit: '%', rawValue: comp.compliancePct, target: 95, targetDisplay: '95%' })}
          ${H.kpi({ label: 'Overdue PMs', value: U.fmtInt(due.filter((d) => d.status === 'OVERDUE').length), icon: 'alert' })}
          ${H.kpi({ label: 'Active plans', value: U.fmtInt(plans.length), icon: 'clock' })}
          ${H.kpi({ label: 'Overdue calibrations', value: U.fmtInt(overdueCal.length), icon: 'target' })}
        </div>
        <div class="grid g-3-2">
          ${H.card({ title: 'PM schedule — next 30 days', tight: true, body: MES.grid.create({
            id: 'g-pm', rows: due, pageSize: 15, exportName: 'pm-schedule',
            search: ['assetName'], filters: [{ key: 'status', label: 'Status' }, { key: 'criticality', label: 'Criticality' }],
            columns: [
              { key: 'assetName', label: 'Asset', fmt: (r) => `<div class="b">${esc(U.truncate(r.assetName, 34))}</div><div class="xs subtle">${esc(r.lineId ? DB.label('lines', r.lineId, 'code') : 'Utility')}</div>` },
              { key: 'criticality', label: 'Crit.', align: 'center', fmt: (r) => H.badge(r.criticality, r.criticality === 'A' ? 'danger' : 'plain') },
              { key: 'frequencyDays', label: 'Every', align: 'right', fmt: (r) => r.frequencyDays + ' d' },
              { key: 'nextDueAt', label: 'Due', fmt: (r) => esc(U.fmtDate(r.nextDueAt)) },
              { key: 'estimatedMin', label: 'Est.', align: 'right', fmt: (r) => r.estimatedMin + ' m' },
              { key: 'assignedTo', label: 'Technician', fmt: (r) => esc(DB.label('users', r.assignedTo)) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) },
              { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => RBAC.can('maint.order.manage')
                ? `<button class="btn sm" data-action="pm-raise" data-id="${r.assetId}" data-plan="${r.id}">Raise</button>` : '' }
            ]
          }) })}
          ${H.card({ title: 'Calibration register', tight: true, body: MES.grid.create({
            id: 'g-cal', rows: U.sortBy(cals, 'dueAt'), pageSize: 15, exportName: 'calibration',
            search: ['name', 'certificateNo'], filters: [{ key: 'status', label: 'Status' }, { key: 'assetType', label: 'Type' }],
            columns: [
              { key: 'name', label: 'Instrument / tool', fmt: (r) => `<div>${esc(U.truncate(r.name, 34))}</div><div class="xs subtle">${esc(r.assetType)}</div>` },
              { key: 'dueAt', label: 'Due', fmt: (r) => `<span style="${r.dueAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.dueAt))}</span>` },
              { key: 'agency', label: 'Agency', fmt: (r) => esc(U.truncate(r.agency, 22)) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ]
          }) })}
        </div>`
      });
    }
  });

  App.register('/maint/spares', {
    title: 'Spares',
    perm: 'maint.asset.view',
    render() {
      const spares = DB.all('spares');
      const issues = U.sortBy(DB.all('spareIssues'), 'at', 'desc');
      const reorder = spares.filter((s) => s.qty <= s.minQty);
      return H.page({
        title: 'Spare parts',
        subtitle: `${spares.length} stocked items · ${reorder.length} below reorder point · ${U.fmtCr(U.sumBy(spares, (s) => s.qty * s.unitCost))} stock value`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Spare stock value', value: U.fmtCr(U.sumBy(spares, (s) => s.qty * s.unitCost)), icon: 'box' })}
          ${H.kpi({ label: 'Below reorder point', value: U.fmtInt(reorder.length), icon: 'alert' })}
          ${H.kpi({ label: 'Consumption (90 d)', value: U.fmtCr(U.sumBy(issues, 'cost')), icon: 'wrench' })}
          ${H.kpi({ label: 'Critical spares', value: U.fmtInt(spares.filter((s) => s.criticality === 'A').length), icon: 'shield' })}
        </div>
        <div class="grid g2">
          ${H.card({ title: 'Spare parts stock', tight: true, body: MES.grid.create({
            id: 'g-spares', rows: spares, pageSize: 16, exportName: 'spares',
            search: ['code', 'name'], filters: [{ key: 'status', label: 'Status' }, { key: 'criticality', label: 'Criticality' }],
            columns: [
              { key: 'code', label: 'Part', fmt: (r) => `<div class="b mono">${esc(r.code)}</div><div class="xs subtle">${esc(U.truncate(r.name, 34))}</div>` },
              { key: 'qty', label: 'On hand', align: 'right' },
              { key: 'minQty', label: 'Min', align: 'right' },
              { key: 'unitCost', label: 'Unit cost', align: 'right', fmt: (r) => U.fmtINR(r.unitCost) },
              { key: 'value', label: 'Value', align: 'right', sortVal: (r) => r.qty * r.unitCost, fmt: (r) => U.fmtINR(r.qty * r.unitCost) },
              { key: 'leadTimeDays', label: 'Lead', align: 'right', fmt: (r) => r.leadTimeDays + ' d' },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ]
          }) })}
          ${H.card({ title: 'Recent issues', tight: true, body: MES.grid.create({
            id: 'g-si', rows: issues, pageSize: 16, exportName: 'spare-issues',
            search: ['spareName'],
            columns: [
              { key: 'at', label: 'Date', fmt: (r) => esc(U.fmtDate(r.at)) },
              { key: 'spareName', label: 'Part', fmt: (r) => esc(U.truncate(r.spareName, 32)) },
              { key: 'qty', label: 'Qty', align: 'right' },
              { key: 'maintOrderId', label: 'Order', fmt: (r) => `<span class="mono xs">${esc(DB.label('maintOrders', r.maintOrderId, 'number'))}</span>` },
              { key: 'issuedTo', label: 'Issued to', fmt: (r) => esc(DB.label('users', r.issuedTo)) },
              { key: 'cost', label: 'Cost', align: 'right', fmt: (r) => U.fmtINR(r.cost) }
            ]
          }) })}
        </div>`
      });
    }
  });

  /* ------------------------------------------------------------ actions -- */
  MES.actions['maint-new'] = function (el) {
    const assetId = el && el.getAttribute('data-asset');
    H.modal({
      title: 'Raise a maintenance order',
      body: H.formGrid([
        H.field({ label: 'Asset', name: 'assetId', type: 'select', value: assetId || '', options: DB.all('assets').map((a) => ({ value: a.id, label: a.name + (a.lineId ? ' — ' + DB.label('lines', a.lineId, 'code') : '') })) }),
        H.field({ label: 'Type', name: 'type', type: 'select', options: [{ value: 'BREAKDOWN', label: 'Breakdown' }, { value: 'PREVENTIVE', label: 'Preventive' }, { value: 'IMPROVEMENT', label: 'Improvement' }] }),
        H.field({ label: 'Priority', name: 'priority', type: 'select', options: ['URGENT', 'HIGH', 'NORMAL'].map((p) => ({ value: p, label: U.titleCase(p.toLowerCase()) })) }),
        H.field({ label: 'Technician', name: 'assignedTo', type: 'select', options: DB.all('users').filter((u) => u.roles.indexOf('MAINTENANCE') >= 0).map((u) => ({ value: u.id, label: u.name })) })
      ]) + H.field({ label: 'Problem description', name: 'problem', type: 'textarea', rows: 3, style: 'margin-top:12px' }),
      okText: 'Raise order',
      onOk: (d) => { const r = E.try('maint.create', d); if (r.ok) { H.ok('Raised ' + r.result.mo.number); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };
  MES.actions['pm-raise'] = function (el) {
    const r = E.try('maint.create', { assetId: el.getAttribute('data-id'), type: 'PREVENTIVE', pmPlanId: el.getAttribute('data-plan'), problem: 'Scheduled preventive maintenance', priority: 'NORMAL' });
    if (r.ok) { H.ok('PM order raised', r.result.mo.number); App.refresh(); } else H.err('Failed', r.error.message);
  };
  MES.actions['maint-start'] = function (el) {
    const r = E.try('maint.start', { id: el.getAttribute('data-id') });
    if (r.ok) { H.ok('Work started'); App.refresh(); } else H.err('Failed', r.error.message);
  };
  MES.actions['maint-done'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Complete maintenance order',
      body: H.field({ label: 'Work done', name: 'workDone', type: 'textarea', rows: 3 })
        + H.formGrid([
          H.field({ label: 'Downtime caused (min)', name: 'downtimeMin', type: 'number', value: 45, min: 0 }),
          H.field({ label: 'Spares cost (₹)', name: 'sparesCost', type: 'number', value: 0, min: 0 })
        ], 2),
      okText: 'Complete',
      onOk: (d) => {
        const r = E.try('maint.complete', { id, workDone: d.workDone, downtimeMin: Number(d.downtimeMin), sparesCost: Number(d.sparesCost) });
        if (r.ok) { H.ok('Order completed', 'Asset returned to service'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

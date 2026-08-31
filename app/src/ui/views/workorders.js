/* ==========================================================================
 * Nxtcell MES — views/workorders.js
 * Work-order list, full order detail drawer and the order lifecycle actions.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  let tab = 'active';
  const TABS = [
    { key: 'active', label: 'Active', f: (w) => ['RELEASED', 'IN_PROGRESS', 'ON_HOLD'].indexOf(w.status) >= 0 },
    { key: 'planned', label: 'Planned', f: (w) => ['PLANNED', 'FIRM_PLANNED'].indexOf(w.status) >= 0 },
    { key: 'completed', label: 'Completed', f: (w) => ['COMPLETED'].indexOf(w.status) >= 0 },
    { key: 'closed', label: 'Closed', f: (w) => ['CLOSED', 'CANCELLED'].indexOf(w.status) >= 0 },
    { key: 'all', label: 'All orders', f: () => true }
  ];

  function progressCell(w) {
    const p = U.clamp(w.goodQty / (w.qty || 1), 0, 1);
    return `<div style="min-width:112px">
      ${H.progress(p, p >= 1 ? 'var(--ok)' : undefined)}
      <div class="xs subtle mt8" style="margin-top:3px">${U.fmtInt(w.goodQty)} / ${U.fmtInt(w.qty)} · ${U.fmtPct(p, 0)}</div></div>`;
  }

  App.register('/workorders', {
    title: 'Work orders',
    perm: 'plan.wo.view',
    render(ctx) {
      const plantId = RBAC.plantId();
      const all = DB.all('workOrders').filter((w) => w.plantId === plantId);
      const t = TABS.find((x) => x.key === tab) || TABS[0];
      const rows = U.sortBy(all.filter(t.f), 'plannedStart', 'desc');
      const ob = MES.planning.orderBook(plantId);

      if (ctx.params.id) setTimeout(() => openWo(ctx.params.id), 0);

      return H.page({
        title: 'Work orders',
        subtitle: `${U.fmtInt(ob.open)} open orders · ${U.fmtInt(ob.openQty)} units remaining · ${ob.late} past due`,
        actions: `${RBAC.can('plan.wo.create') ? `<button class="btn primary sm" data-action="wo-new">${H.icon('plus', 14)} New work order</button>` : ''}
          <button class="btn sm" data-nav="#/planning/board">${H.icon('layers', 14)} Scheduling board</button>`,
        tabs: H.tabs(TABS.map((x) => ({ key: x.key, label: x.label, count: all.filter(x.f).length })), tab, 'wo-tab'),
        body: `<div class="grid g4 mb12">
            ${H.kpi({ label: 'Released to floor', value: U.fmtInt(ob.released), icon: 'clipboard', foot: '<span class="muted">awaiting first confirmation</span>' })}
            ${H.kpi({ label: 'In progress', value: U.fmtInt(ob.running), icon: 'play', foot: '<span class="muted">across all lines</span>' })}
            ${H.kpi({ label: 'Past due', value: U.fmtInt(ob.late), icon: 'alert', foot: '<span class="muted">planned end in the past</span>' })}
            ${H.kpi({ label: 'Schedule adherence', value: U.fmtNum(MES.planning.scheduleAdherence(plantId, 30).pct, 1), unit: '%', icon: 'target', rawValue: MES.planning.scheduleAdherence(plantId, 30).pct, target: 95, targetDisplay: '95%' })}
          </div>
          ${H.card({ tight: true, body: MES.grid.create({
            id: 'g-wo', rows, pageSize: 25, exportName: 'work-orders',
            search: ['number', 'itemCode', 'itemName', 'model'],
            filters: [
              { key: 'status', label: 'Status' },
              { key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) },
              { key: 'priority', label: 'Priority' },
              { key: 'type', label: 'Type' }
            ],
            columns: [
              { key: 'number', label: 'Order', width: '124px', fmt: (w) => `<span class="b mono">${esc(w.number)}</span>${w.priority === 'URGENT' ? ' ' + H.badge('Urgent', 'danger') : w.priority === 'HIGH' ? ' ' + H.badge('High', 'warn') : ''}` },
              { key: 'itemCode', label: 'Item', fmt: (w) => `<div class="b">${esc(w.itemCode)}</div><div class="xs subtle">${esc(U.truncate(w.itemName, 42))}</div>` },
              { key: 'type', label: 'Type', fmt: (w) => H.badge(w.type, 'plain') },
              { key: 'lineId', label: 'Line', fmt: (w) => esc(DB.label('lines', w.lineId)) },
              { key: 'qty', label: 'Qty', align: 'right', fmt: (w) => U.fmtInt(w.qty) },
              { key: 'progress', label: 'Progress', sortVal: (w) => w.goodQty / (w.qty || 1), fmt: progressCell },
              { key: 'scrapQty', label: 'Scrap', align: 'right', fmt: (w) => w.scrapQty ? `<span style="color:var(--danger)">${U.fmtInt(w.scrapQty)}</span>` : '—' },
              { key: 'plannedStart', label: 'Planned start', fmt: (w) => esc(U.fmtDateTime(w.plannedStart)) },
              { key: 'plannedEnd', label: 'Due', fmt: (w) => `<span style="${w.plannedEnd < Date.now() && ['COMPLETED', 'CLOSED', 'CANCELLED'].indexOf(w.status) < 0 ? 'color:var(--danger)' : ''}">${esc(U.fmtDateTime(w.plannedEnd))}</span>` },
              { key: 'status', label: 'Status', fmt: (w) => H.status(w.status) }
            ],
            footer: [{ key: 'qty', agg: 'sum' }, { key: 'scrapQty', agg: 'sum' }],
            onRow: (w) => openWo(w.id)
          }) })}`
      });
    }
  });

  MES.actions['wo-tab'] = function (el) { tab = el.getAttribute('data-tab'); App.render(); };

  /* ------------------------------------------------------- detail drawer -- */
  function openWo(id) {
    const wo = DB.get('workOrders', id);
    if (!wo) return H.err('Work order not found');
    const ops = MES.execution.opsFor(wo.id);
    const item = DB.get('items', wo.itemId);
    const check = MES.inventory.checkWorkOrder(wo.id);
    const cfms = U.sortBy(DB.by('confirmations', 'woId', wo.id), 'at', 'desc');
    const rty = MES.quality.rty(wo.id);
    const alloc = wo.imeiAllocationId ? DB.get('imeiAllocations', wo.imeiAllocationId) : null;
    const insp = DB.all('inspections').filter((i) => i.woId === wo.id);
    const units = DB.all('units').filter((u) => u.woId === wo.id);
    const defects = DB.all('unitDefects').filter((d) => d.woId === wo.id);
    const prog = MES.execution.progress(wo);

    const can = {
      release: RBAC.can('plan.wo.release') && ['PLANNED', 'FIRM_PLANNED'].indexOf(wo.status) >= 0,
      start: RBAC.can('exec.confirm.post') && wo.status === 'RELEASED',
      confirm: RBAC.can('exec.confirm.post') && wo.status === 'IN_PROGRESS',
      hold: RBAC.can('exec.hold.apply') && ['RELEASED', 'IN_PROGRESS'].indexOf(wo.status) >= 0,
      resume: RBAC.can('exec.hold.release') && wo.status === 'ON_HOLD',
      close: RBAC.can('plan.wo.close') && ['COMPLETED', 'IN_PROGRESS'].indexOf(wo.status) >= 0,
      cancel: RBAC.can('plan.wo.close') && ['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'ON_HOLD'].indexOf(wo.status) >= 0
    };

    const footer = [
      can.release ? `<button class="btn primary" data-action="wo-release" data-id="${wo.id}">Release to line</button>` : '',
      can.start ? `<button class="btn primary" data-action="wo-start" data-id="${wo.id}">${H.icon('play', 14)} Start production</button>` : '',
      can.confirm ? `<button class="btn primary" data-action="wo-confirm" data-id="${wo.id}">${H.icon('check', 14)} Post confirmation</button>` : '',
      can.hold ? `<button class="btn" data-action="wo-hold" data-id="${wo.id}">${H.icon('pause', 14)} Hold</button>` : '',
      can.resume ? `<button class="btn primary" data-action="wo-resume" data-id="${wo.id}">Release hold</button>` : '',
      can.close ? `<button class="btn" data-action="wo-close" data-id="${wo.id}">${H.icon('lock', 14)} Technically close</button>` : '',
      can.cancel ? `<button class="btn ghost" data-action="wo-cancel" data-id="${wo.id}">Cancel</button>` : ''
    ].filter(Boolean).join('');

    const d = H.drawer({
      size: 'wide',
      title: wo.number + ' · ' + wo.itemCode,
      subtitle: `${esc(wo.itemName)} &nbsp;·&nbsp; ${H.status(wo.status)} ${wo.priority !== 'NORMAL' ? H.badge(wo.priority, wo.priority === 'URGENT' ? 'danger' : 'warn') : ''}`,
      footer,
      body: `
      <div class="stat-row mb12">
        <div class="mini-stat"><span class="v">${U.fmtInt(wo.qty)}</span><span class="l">Ordered</span></div>
        <div class="mini-stat"><span class="v" style="color:var(--ok)">${U.fmtInt(wo.goodQty)}</span><span class="l">Good</span></div>
        <div class="mini-stat"><span class="v" style="color:var(--warn)">${U.fmtInt(wo.reworkQty)}</span><span class="l">Rework</span></div>
        <div class="mini-stat"><span class="v" style="color:var(--danger)">${U.fmtInt(wo.scrapQty)}</span><span class="l">Scrap</span></div>
        <div class="mini-stat"><span class="v">${U.fmtPctRaw(prog.yieldPct * 100, 2)}</span><span class="l">Yield</span></div>
        <div class="mini-stat"><span class="v">${U.fmtNum(rty.rty, 1)}%</span><span class="l">RTY</span></div>
      </div>
      ${H.progress(prog.donePct, prog.donePct >= 1 ? 'var(--ok)' : undefined)}

      <div class="grid g2 mt16">
        ${H.card({ title: 'Order', body: H.kv([
          ['Item', `<span class="mono">${esc(wo.itemCode)}</span>`],
          ['Model / colour', esc(wo.model + (wo.colorVariant ? ' · ' + wo.colorVariant : ''))],
          ['Line', esc(DB.label('lines', wo.lineId))],
          ['Routing', esc(DB.label('routings', wo.routingId, 'code'))],
          ['BOM', wo.bomId ? esc(DB.label('boms', wo.bomId, 'code')) : '—'],
          ['Standard rate', U.fmtInt(wo.cph) + ' units/hour'],
          ['Supervisor', H.userChip(wo.supervisorId)]
        ]) })}
        ${H.card({ title: 'Schedule', body: H.kv([
          ['Created', esc(U.fmtDateTime(wo.createdAt)) + ' by ' + esc(DB.label('users', wo.createdBy))],
          ['Released', wo.releasedAt ? esc(U.fmtDateTime(wo.releasedAt)) : '—'],
          ['Planned', esc(U.fmtDateTime(wo.plannedStart)) + ' → ' + esc(U.fmtDateTime(wo.plannedEnd))],
          ['Actual', wo.actualStart ? esc(U.fmtDateTime(wo.actualStart)) + ' → ' + (wo.actualEnd ? esc(U.fmtDateTime(wo.actualEnd)) : 'running') : '—'],
          ['Duration', wo.actualStart ? U.fmtDuration((wo.actualEnd || Date.now()) - wo.actualStart) : '—'],
          ['Material status', H.status(wo.materialStatus)],
          ['IMEI block', alloc ? `<span class="mono">${esc(alloc.tac)}·${U.fmtInt(alloc.serialStart)}–${U.fmtInt(alloc.serialEnd)}</span>` : '—']
        ]) })}
      </div>

      ${H.card({ title: 'Operations', subtitle: 'Routing steps with confirmed quantities', tight: true, cls: 'mt12', body: `
        <table class="tbl dense"><thead><tr>
          <th>Seq</th><th>Operation</th><th>Work centre</th><th class="num">Good</th><th class="num">Scrap</th>
          <th class="num">Std min</th><th class="num">Actual min</th><th>Status</th><th></th></tr></thead><tbody>
        ${ops.map((o) => `<tr>
          <td class="mono">${o.seq}</td>
          <td><div class="b">${esc(o.name)}</div><div class="xs subtle">${esc(o.opCode)}${o.serialCapture ? ' · serial capture' : ''}${o.inspectionCode ? ' · ' + o.inspectionCode : ''}</div></td>
          <td class="small">${esc(DB.label('workCenters', o.workCenterId))}</td>
          <td class="num">${U.fmtInt(o.goodQty)}</td>
          <td class="num">${o.scrapQty ? U.fmtInt(o.scrapQty) : '—'}</td>
          <td class="num">${U.fmtNum(o.plannedMin, 0)}</td>
          <td class="num" style="${o.actualMin > o.plannedMin * 1.1 ? 'color:var(--danger)' : ''}">${o.actualMin ? U.fmtNum(o.actualMin, 0) : '—'}</td>
          <td>${H.status(o.status)}</td>
          <td>${(wo.status === 'IN_PROGRESS' && RBAC.can('exec.confirm.post') && o.status !== 'CONFIRMED')
            ? `<button class="btn sm" data-action="op-confirm" data-id="${o.id}">Confirm</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>` })}

      <div class="grid g2 mt12">
        ${H.card({ title: 'Material availability', subtitle: check && check.ok ? 'All components covered' : `${check ? check.shortCount : 0} component(s) short`, tight: true,
          body: check && check.lines.length ? `<table class="tbl dense"><thead><tr><th>Component</th><th class="num">Required</th><th class="num">Available</th><th>Cover</th></tr></thead><tbody>
            ${check.lines.slice(0, 12).map((l) => `<tr>
              <td><span class="mono">${esc(l.code)}</span>${l.critical ? ' ' + H.badge('Critical', 'warn') : ''}</td>
              <td class="num">${U.fmtInt(l.required)}</td>
              <td class="num">${U.fmtInt(l.available)}</td>
              <td style="width:90px">${H.progress(l.coverage, l.coverage >= 1 ? 'var(--ok)' : l.coverage > 0.5 ? 'var(--warn)' : 'var(--danger)')}</td>
            </tr>`).join('')}</tbody></table>` : H.empty('No bill of material linked') })}
        ${H.card({ title: 'Quality', tight: true, body: `
          <div class="card-body">${H.kv([
            ['Rolled throughput yield', U.fmtNum(rty.rty, 2) + '%'],
            ['Inspections', insp.length ? insp.map((i) => `${esc(i.planCode)} ${H.status(i.verdict)}`).join(' ') : '—'],
            ['Defects recorded', U.fmtInt(U.sumBy(defects, (x) => x.qty || 1))],
            ['Serialised units', U.fmtInt(units.length)],
            ['Open NCRs', U.fmtInt(DB.all('ncrs').filter((n) => n.woId === wo.id && n.status !== 'CLOSED').length)]
          ])}</div>
          ${defects.length ? `<table class="tbl dense"><thead><tr><th>Defect</th><th>Operation</th><th class="num">Qty</th><th>Severity</th></tr></thead><tbody>
            ${U.sortBy(U.sortBy(defects, (x) => x.qty || 1, 'desc').slice(0, 8), 'severity').map((x) => `<tr>
              <td>${esc(x.defectName)}</td><td class="small">${esc(x.opCode)}</td>
              <td class="num">${U.fmtInt(x.qty || 1)}</td><td>${H.status(x.severity)}</td></tr>`).join('')}</tbody></table>` : ''}` })}
      </div>

      ${cfms.length ? H.card({ title: 'Confirmations', subtitle: cfms.length + ' postings', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Time</th><th>Op</th><th>Operator</th><th class="num">Good</th><th class="num">Scrap</th><th>Source</th><th></th></tr></thead><tbody>
        ${cfms.slice(0, 14).map((c) => `<tr${c.reversed ? ' style="opacity:.5;text-decoration:line-through"' : ''}>
          <td class="small">${esc(U.fmtStamp(c.at))}</td><td class="mono">${esc(c.opCode)}</td>
          <td class="small">${esc(c.operatorName)}</td><td class="num">${U.fmtInt(c.goodQty)}</td>
          <td class="num">${c.scrapQty ? U.fmtInt(c.scrapQty) : '—'}</td><td>${H.badge(c.source, 'plain')}</td>
          <td>${!c.reversed && RBAC.can('exec.confirm.reverse') ? `<button class="btn sm ghost" data-action="cfm-reverse" data-id="${c.id}">Reverse</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>` }) : ''}
      `,
      onClick: (e, close) => { if (e.target.closest('.btn[data-action]')) close(); }
    });
    return d;
  }
  MES.openWorkOrder = openWo;

  /* ------------------------------------------------------------ actions -- */
  function after(msg, sub) { H.ok(msg, sub); App.refresh(); }

  MES.actions['wo-release'] = function (el) {
    const id = el.getAttribute('data-id');
    const check = MES.inventory.checkWorkOrder(id);
    const wo = DB.get('workOrders', id);
    const doRelease = (force) => {
      const r = E.try('wo.release', { id, force });
      if (r.ok) after('Released ' + r.result.wo.number, 'Dispatched to ' + DB.label('lines', wo.lineId));
      else H.err('Release blocked', r.error.message);
    };
    if (check && !check.ok) {
      H.modal({
        title: 'Material shortage', size: '',
        subtitle: `${check.shortCount} component(s) are short for ${wo.number}`,
        body: `<table class="tbl dense"><thead><tr><th>Component</th><th class="num">Required</th><th class="num">Available</th><th class="num">Short</th></tr></thead><tbody>
          ${check.lines.filter((l) => l.short > 0).map((l) => `<tr><td class="mono">${esc(l.code)}</td>
            <td class="num">${U.fmtInt(l.required)}</td><td class="num">${U.fmtInt(l.available)}</td>
            <td class="num" style="color:var(--danger)">${U.fmtInt(l.short)}</td></tr>`).join('')}</tbody></table>
          <p class="small muted mt12">Releasing anyway records a documented override against your user in the audit trail.</p>`,
        okText: 'Release with override',
        onOk: () => doRelease(true)
      });
    } else doRelease(false);
  };

  MES.actions['wo-start'] = function (el) {
    const r = E.try('wo.start', { id: el.getAttribute('data-id') });
    if (r.ok) after('Production started', r.result.wo.number); else H.err('Could not start', r.error.message);
  };

  MES.actions['wo-hold'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Place work order on hold', size: 'narrow',
      body: H.field({ label: 'Reason', name: 'reason', type: 'textarea', rows: 3, placeholder: 'Why is the order being stopped?' }),
      okText: 'Place on hold',
      onOk: (d) => {
        const r = E.try('wo.hold', { id, reason: d.reason });
        if (r.ok) after('Order placed on hold'); else H.err('Failed', r.error.message);
      }
    });
  };

  MES.actions['wo-resume'] = function (el) {
    const id = el.getAttribute('data-id');
    H.signature({
      meaning: 'Release of quality hold',
      onSign: (d) => {
        const r = E.try('wo.resume', { id }, { comment: d.comment });
        if (r.ok) after('Hold released'); else H.err('Failed', r.error.message);
      }
    });
  };

  MES.actions['wo-close'] = function (el) {
    const id = el.getAttribute('data-id');
    const wo = DB.get('workOrders', id);
    H.signature({
      title: 'Technically close ' + wo.number,
      meaning: 'Technical closure of work order',
      body: H.kv([['Good', U.fmtInt(wo.goodQty)], ['Scrap', U.fmtInt(wo.scrapQty)], ['Variance to order', U.fmtDelta(wo.goodQty - wo.qty, 0)]]),
      onSign: (d) => {
        const r = E.try('wo.close', { id }, { comment: d.comment });
        if (r.ok) after('Work order closed', wo.number); else H.err('Failed', r.error.message);
      }
    });
  };

  MES.actions['wo-cancel'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Cancel work order', size: 'narrow',
      body: H.field({ label: 'Reason', name: 'reason', type: 'textarea', rows: 2 }),
      okText: 'Cancel order',
      onOk: (d) => { const r = E.try('wo.cancel', { id, reason: d.reason }); if (r.ok) after('Order cancelled'); else H.err('Failed', r.error.message); }
    });
  };

  MES.actions['op-confirm'] = function (el) {
    const op = DB.get('workOrderOps', el.getAttribute('data-id'));
    const wo = DB.get('workOrders', op.woId);
    const remaining = Math.max(0, op.plannedQty - op.goodQty);
    const defects = DB.all('defectCodes').filter((d) => d.opCode === op.opCode);
    H.modal({
      title: 'Confirm operation ' + op.seq + ' — ' + op.name,
      subtitle: wo.number + ' · ' + wo.itemCode,
      body: H.formGrid([
        H.field({ label: 'Good quantity', name: 'goodQty', type: 'number', value: remaining, min: 0 }),
        H.field({ label: 'Scrap quantity', name: 'scrapQty', type: 'number', value: 0, min: 0 }),
        H.field({ label: 'Rework quantity', name: 'reworkQty', type: 'number', value: 0, min: 0 }),
        H.field({ label: 'Duration (minutes)', name: 'durationMin', type: 'number', value: U.round((op.cycleSec * remaining) / 60, 0), min: 0 }),
        H.field({ label: 'Scrap reason', name: 'scrapReason', type: 'select', options: [{ value: '', label: '—' }].concat(DB.all('scrapReasons').map((s) => ({ value: s.code, label: s.name }))) }),
        H.field({ label: 'Defect code', name: 'defectCode', type: 'select', options: [{ value: '', label: '—' }].concat((defects.length ? defects : DB.all('defectCodes')).map((d) => ({ value: d.code, label: d.code + ' — ' + d.name }))) })
      ]) + H.field({ label: 'Note', name: 'note', type: 'textarea', rows: 2, style: 'margin-top:12px' }),
      okText: 'Post confirmation',
      onOk: (d) => {
        const r = E.try('op.confirm', {
          woOpId: op.id, goodQty: Number(d.goodQty), scrapQty: Number(d.scrapQty),
          reworkQty: Number(d.reworkQty), durationMin: Number(d.durationMin),
          scrapReason: d.scrapReason || null, defectCode: d.defectCode || null, note: d.note
        });
        if (r.ok) after('Confirmation posted', `${U.fmtInt(Number(d.goodQty))} good at ${op.opCode}`);
        else H.err('Confirmation rejected', r.error.message);
      }
    });
  };

  MES.actions['cfm-reverse'] = function (el) {
    const id = el.getAttribute('data-id');
    H.modal({
      title: 'Reverse confirmation', size: 'narrow',
      body: `<p class="small muted">A reversal does not delete the original posting — both remain in the audit trail.</p>` +
        H.field({ label: 'Reason', name: 'reason', type: 'textarea', rows: 2 }),
      okText: 'Reverse',
      onOk: (d) => { const r = E.try('op.reverse', { id, reason: d.reason }); if (r.ok) after('Confirmation reversed'); else H.err('Failed', r.error.message); }
    });
  };

  MES.actions['wo-new'] = function () {
    const items = DB.all('items').filter((i) => i.type === 'FG' || i.type === 'SFG');
    H.modal({
      title: 'Create work order',
      subtitle: 'The routing, BOM and standard rate are taken from the item master',
      body: H.formGrid([
        H.field({ label: 'Item', name: 'itemCode', type: 'select', options: items.map((i) => ({ value: i.code, label: i.code + ' — ' + U.truncate(i.name, 42) })) }),
        H.field({ label: 'Quantity', name: 'qty', type: 'number', value: 2000, min: 1 }),
        H.field({ label: 'Line', name: 'lineId', type: 'select', options: DB.all('lines').filter((l) => l.plantId === RBAC.plantId()).map((l) => ({ value: l.id, label: l.name })) }),
        H.field({ label: 'Priority', name: 'priority', type: 'select', value: 'NORMAL', options: ['NORMAL', 'HIGH', 'URGENT'].map((p) => ({ value: p, label: U.titleCase(p) })) }),
        H.field({ label: 'Planned start', name: 'start', type: 'datetime-local', value: new Date(Date.now() + 3600000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) }),
        H.field({ label: 'Notes', name: 'notes' })
      ]),
      okText: 'Create order',
      onOk: (d) => {
        const r = E.try('wo.create', {
          itemCode: d.itemCode, qty: Number(d.qty), lineId: d.lineId, priority: d.priority,
          plannedStart: d.start ? new Date(d.start).getTime() : undefined, notes: d.notes
        });
        if (r.ok) { after('Created ' + r.result.wo.number, U.fmtInt(Number(d.qty)) + ' × ' + d.itemCode); setTimeout(() => openWo(r.result.wo.id), 120); }
        else H.err('Could not create order', r.error.message);
      }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ==========================================================================
 * Nxtcell MES — views/quality.js
 * Inspections and AQL sampling, SPC & process capability, non-conformance,
 * CAPA/8D, supplier quality and cost of poor quality.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ======================================================= INSPECTIONS ==== */
  App.register('/quality/inspections', {
    title: 'Inspections & AQL',
    perm: 'qual.insp.view',
    render() {
      const insp = U.sortBy(DB.all('inspections'), 'at', 'desc');
      const rejected = insp.filter((i) => i.verdict === 'REJECT');
      const plans = DB.all('inspectionPlans');
      const byStage = Array.from(U.groupBy(insp, 'stage')).map(([name, list]) => ({
        name, total: list.length, rejects: list.filter((i) => i.verdict === 'REJECT').length
      }));
      const holds = DB.all('holds').filter((h) => h.status === 'ACTIVE');

      return H.page({
        title: 'Inspections & AQL',
        subtitle: `${U.fmtInt(insp.length)} inspections · ${U.fmtPct(insp.length ? rejected.length / insp.length : 0, 2)} lot rejection rate · ANSI/ASQ Z1.4 level II`,
        actions: RBAC.can('qual.insp.record') ? `<button class="btn primary sm" data-action="insp-new">${H.icon('beaker', 14)} Record inspection</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Inspections', value: U.fmtInt(insp.length), icon: 'beaker' })}
          ${H.kpi({ label: 'Lots rejected', value: U.fmtInt(rejected.length), icon: 'alert', foot: `<span class="muted">${U.fmtPct(insp.length ? rejected.length / insp.length : 0, 2)} of lots</span>` })}
          ${H.kpi({ label: 'Active holds', value: U.fmtInt(holds.length), icon: 'lock', foot: `<span class="muted">${U.fmtInt(U.sumBy(holds, 'qty'))} units quarantined</span>` })}
          ${H.kpi({ label: 'Inspection plans', value: U.fmtInt(plans.length), icon: 'file' })}
        </div>

        <div class="grid g-2-1">
          ${H.card({ title: 'Inspection log', tight: true, body: MES.grid.create({
            id: 'g-insp', rows: insp, pageSize: 18, exportName: 'inspections',
            search: ['number', 'itemCode', 'woNumber'],
            filters: [{ key: 'planCode', label: 'Plan' }, { key: 'stage', label: 'Stage' }, { key: 'verdict', label: 'Verdict' }],
            columns: [
              { key: 'at', label: 'Date', fmt: (r) => esc(U.fmtStamp(r.at)) },
              { key: 'number', label: 'Inspection', fmt: (r) => `<span class="mono">${esc(r.number)}</span>` },
              { key: 'planCode', label: 'Plan', fmt: (r) => H.badge(r.planCode, 'plain') },
              { key: 'itemCode', label: 'Item', fmt: (r) => `<span class="mono">${esc(r.itemCode)}</span>` },
              { key: 'lotSize', label: 'Lot', align: 'right', fmt: (r) => U.fmtInt(r.lotSize) },
              { key: 'sampleSize', label: 'Sample', align: 'right', fmt: (r) => `${U.fmtInt(r.sampleSize)} <span class="subtle">(${esc(r.codeLetter)})</span>` },
              { key: 'majorDefects', label: 'Major', align: 'right', fmt: (r) => `${r.majorDefects} <span class="subtle">/ Ac ${r.acMajor}</span>` },
              { key: 'minorDefects', label: 'Minor', align: 'right', fmt: (r) => `${r.minorDefects} <span class="subtle">/ Ac ${r.acMinor}</span>` },
              { key: 'inspectorId', label: 'Inspector', fmt: (r) => esc(DB.label('users', r.inspectorId)) },
              { key: 'verdict', label: 'Verdict', fmt: (r) => H.status(r.verdict) }
            ],
            onRow: (r) => openInspection(r.id)
          }) })}
          <div>
            ${H.card({ title: 'Rejection rate by stage', body: `<table class="tbl dense"><thead><tr><th>Stage</th><th class="num">Lots</th><th class="num">Rejected</th><th class="num">Rate</th></tr></thead><tbody>
              ${byStage.map((s) => `<tr><td>${esc(U.titleCase(s.name.toLowerCase()))}</td><td class="num">${s.total}</td>
                <td class="num">${s.rejects}</td><td class="num" style="color:${s.rejects / s.total > 0.05 ? 'var(--danger)' : 'inherit'}">${U.fmtPct(s.rejects / s.total, 1)}</td></tr>`).join('')}
            </tbody></table>` })}
            ${H.card({ title: 'AQL sampling table', subtitle: 'ANSI/ASQ Z1.4 — general inspection level II', cls: 'mt12', body:
              `<table class="tbl dense"><thead><tr><th>Lot size</th><th class="mid">Code</th><th class="num">Sample</th><th class="num">Ac 0.65</th><th class="num">Ac 2.5</th></tr></thead><tbody>
              ${[50, 150, 400, 1000, 2500, 6000, 20000, 60000].map((n) => {
                const p = MES.aql.plan(n);
                return `<tr><td>≤ ${U.fmtInt(n)}</td><td class="mid mono">${p.code}</td><td class="num">${p.sample}</td>
                  <td class="num">${p.acMajor}</td><td class="num">${p.acMinor}</td></tr>`;
              }).join('')}</tbody></table>`,
              foot: 'Sample size and accept numbers are calculated from the lot size at the moment the inspection is opened.' })}
          </div>
        </div>

        ${H.card({ title: 'Inspection plans', tight: true, cls: 'mt16', body:
          `<table class="tbl"><thead><tr><th>Plan</th><th>Stage</th><th>Mode</th><th>Characteristics</th><th>Method</th><th>Version</th></tr></thead><tbody>
          ${plans.map((p) => `<tr><td><div class="b">${esc(p.name)}</div><div class="xs subtle mono">${esc(p.code)}</div></td>
            <td>${H.badge(p.stage.replace(/_/g, ' '), 'plain')}</td><td>${H.badge(p.mode, p.mode === 'AQL' ? 'accent' : 'plain')}</td>
            <td class="small">${p.charCodes.map((c) => `<span class="tag">${esc(c)}</span>`).join(' ')}</td>
            <td class="small muted">${esc(p.method)}</td><td>rev ${esc(p.version)}</td></tr>`).join('')}
        </tbody></table>` })}`
      });
    }
  });

  function openInspection(id) {
    const i = DB.get('inspections', id);
    const results = DB.by('inspectionResults', 'inspectionId', id);
    H.drawer({
      title: i.number, subtitle: esc(i.planCode + ' · ' + i.itemCode),
      body: H.kv([
        ['Plan', esc(DB.label('inspectionPlans', i.planId))],
        ['Work order', `<span class="mono">${esc(i.woNumber || '—')}</span>`],
        ['Item', `<span class="mono">${esc(i.itemCode)}</span>`],
        ['Lot size', U.fmtInt(i.lotSize)],
        ['Sample size', U.fmtInt(i.sampleSize) + ' (code letter ' + esc(i.codeLetter) + ')'],
        ['Accept / reject — major', `Ac ${i.acMajor} · found ${i.majorDefects}`],
        ['Accept / reject — minor', `Ac ${i.acMinor} · found ${i.minorDefects}`],
        ['Critical defects', String(i.criticalDefects)],
        ['Inspector', H.userChip(i.inspectorId)],
        ['Date', esc(U.fmtStamp(i.at))],
        ['Verdict', H.status(i.verdict)],
        ['Remarks', esc(i.remarks || '—')]
      ]) + (results.length ? H.card({ title: 'Characteristic results', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Characteristic</th><th class="num">Value</th><th class="num">LSL</th><th class="num">USL</th><th>Verdict</th></tr></thead><tbody>
        ${results.map((r) => `<tr><td>${esc(r.charName)}<div class="xs subtle mono">${esc(r.charCode)}</div></td>
          <td class="num">${r.value != null ? U.fmtNum(r.value, 3) + ' ' + esc(r.uom || '') : '—'}</td>
          <td class="num subtle">${r.lsl != null ? U.fmtNum(r.lsl, 2) : '—'}</td>
          <td class="num subtle">${r.usl != null ? U.fmtNum(r.usl, 2) : '—'}</td>
          <td>${H.status(r.verdict)}</td></tr>`).join('')}</tbody></table>` }) : '')
    });
  }

  MES.actions['insp-new'] = function () {
    const wos = DB.all('workOrders').filter((w) => ['IN_PROGRESS', 'COMPLETED'].indexOf(w.status) >= 0).slice(-60).reverse();
    H.modal({
      title: 'Record an inspection',
      subtitle: 'Sample size and accept numbers are derived from the lot size',
      body: H.formGrid([
        H.field({ label: 'Work order', name: 'woId', type: 'select', options: wos.map((w) => ({ value: w.id, label: w.number + ' — ' + w.itemCode })) }),
        H.field({ label: 'Plan', name: 'planCode', type: 'select', options: DB.all('inspectionPlans').map((p) => ({ value: p.code, label: p.code + ' — ' + p.name })) }),
        H.field({ label: 'Critical defects', name: 'criticalDefects', type: 'number', value: 0, min: 0 }),
        H.field({ label: 'Major defects', name: 'majorDefects', type: 'number', value: 0, min: 0 }),
        H.field({ label: 'Minor defects', name: 'minorDefects', type: 'number', value: 0, min: 0 }),
        H.field({ label: 'Remarks', name: 'remarks' })
      ]),
      okText: 'Record inspection',
      onOk: (d) => {
        const r = E.try('insp.record', {
          woId: d.woId, planCode: d.planCode,
          criticalDefects: Number(d.criticalDefects), majorDefects: Number(d.majorDefects),
          minorDefects: Number(d.minorDefects), remarks: d.remarks
        });
        if (r.ok) {
          H.toast({ kind: r.result.insp.verdict === 'ACCEPT' ? 'ok' : 'error', title: 'Lot ' + r.result.insp.verdict, msg: `Sample ${r.result.insp.sampleSize}, Ac ${r.result.insp.acMajor}/${r.result.insp.acMinor}` });
          App.refresh();
        } else H.err('Failed', r.error.message);
      }
    });
  };

  /* ============================================================== SPC ===== */
  let spcChar = 'SCREW_TORQUE', spcLine = 'LN-ASSY-1';
  App.register('/quality/spc', {
    title: 'SPC & capability',
    perm: 'qual.spc.view',
    render() {
      const chars = DB.all('inspectionChars').filter((c) => c.spcEnabled);
      const linesFor = U.uniq(DB.all('spcSubgroups').filter((s) => s.charCode === spcChar).map((s) => s.lineId));
      if (linesFor.length && linesFor.indexOf(spcLine) < 0) spcLine = linesFor[0];
      const cc = MES.quality.controlChart(spcChar, spcLine, 60);
      const cap = MES.quality.capabilitySummary();
      const allVals = cc ? cc.subgroups.reduce((a, s) => a.concat(s.values), []) : [];

      return H.page({
        title: 'Statistical process control',
        subtitle: 'X̄–R control charts, Nelson rules and process capability across every measured characteristic',
        actions: `<select class="input sm" style="width:auto" data-action="spc-char">
            ${chars.map((c) => `<option value="${c.code}"${c.code === spcChar ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
          <select class="input sm" style="width:auto" data-action="spc-line">
            ${linesFor.map((l) => `<option value="${l}"${l === spcLine ? ' selected' : ''}>${esc(DB.label('lines', l))}</option>`).join('')}</select>
          ${RBAC.can('qual.insp.record') ? `<button class="btn sm" data-action="spc-add">${H.icon('plus', 14)} Log subgroup</button>` : ''}`,
        body: cc ? `
        <div class="grid g4 mb12">
          ${H.kpi({ label: 'Cp', value: cc.cp != null ? U.fmtNum(cc.cp, 2) : '—', icon: 'target', rawValue: cc.cp || 0, target: 1.33, targetDisplay: '1.33' })}
          ${H.kpi({ label: 'Cpk', value: cc.cpk != null ? U.fmtNum(cc.cpk, 2) : '—', icon: 'target', rawValue: cc.cpk || 0, target: 1.33, targetDisplay: '1.33' })}
          ${H.kpi({ label: 'Ppk (long term)', value: cc.ppk != null ? U.fmtNum(cc.ppk, 2) : '—', icon: 'activity' })}
          ${H.kpi({ label: 'Rule violations', value: U.fmtInt(cc.violations.length), icon: 'alert', foot: '<span class="muted">Nelson rules 1, 2, 3, 5</span>' })}
        </div>

        ${H.chartCard({
          title: 'X̄ chart — ' + esc(cc.charName),
          subtitle: `${esc(DB.label('lines', spcLine))} · subgroup size ${cc.n} · ${cc.subgroups.length} subgroups`,
          height: 260,
          chart: C.controlChart(cc, { showSpec: true, width: 1080 }),
          legend: `<div class="spc-legend">
            <span>x̄ = ${U.fmtNum(cc.xbar, 3)} ${esc(cc.uom)}</span>
            <span>UCL = ${U.fmtNum(cc.uclX, 3)}</span>
            <span>LCL = ${U.fmtNum(cc.lclX, 3)}</span>
            <span>σ̂ = R̄/d₂ = ${U.fmtNum(cc.sigmaHat, 4)}</span>
            ${cc.lsl != null ? `<span>Spec ${U.fmtNum(cc.lsl, 2)} – ${U.fmtNum(cc.usl, 2)} ${esc(cc.uom)}</span>` : ''}
          </div>`
        })}

        <div class="grid g-2-1 mt16">
          ${H.chartCard({
            title: 'R chart — subgroup range', height: 200,
            chart: C.line({
              series: [{ name: 'Range', values: cc.subgroups.map((s) => s.range), color: 'var(--chart-3)' }],
              labels: cc.subgroups.map((s) => U.fmtDateShort(s.at)), dots: false, maxXLabels: 10,
              refLines: [{ value: cc.uclR, label: 'UCL' }, { value: cc.rbar, label: 'R̄', color: 'var(--accent)' }, { value: cc.lclR, label: 'LCL' }]
            })
          })}
          ${H.chartCard({
            title: 'Distribution vs specification', height: 200,
            chart: C.histogram({ values: allVals, lsl: cc.lsl, usl: cc.usl, target: cc.target, width: 420, height: 190 }),
            note: `${allVals.length} readings · ${allVals.filter((v) => cc.lsl != null && (v < cc.lsl || v > cc.usl)).length} outside specification`
          })}
        </div>

        ${cc.violations.length ? H.card({
          title: 'Control rule violations', cls: 'mt16', tight: true,
          body: `<table class="tbl dense"><thead><tr><th>Subgroup</th><th>Time</th><th class="num">Mean</th><th>Rule</th><th>Description</th></tr></thead><tbody>
            ${cc.violations.map((v) => `<tr><td>${v.i + 1}</td>
              <td class="small">${esc(U.fmtStamp((cc.subgroups[v.i] || {}).at))}</td>
              <td class="num">${U.fmtNum((cc.subgroups[v.i] || {}).mean, 3)}</td>
              <td>${H.badge('Rule ' + v.rule, 'danger')}</td><td class="small">${esc(v.text)}</td></tr>`).join('')}
          </tbody></table>` }) : ''}

        ${H.card({ title: 'Capability summary — every characteristic and line', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-cap', rows: cap, pageSize: 18, exportName: 'process-capability',
          search: ['charName', 'lineName'], filters: [{ key: 'status', label: 'Capability' }, { key: 'lineName', label: 'Line' }],
          columns: [
            { key: 'charName', label: 'Characteristic', fmt: (r) => `<div class="b">${esc(r.charName)}</div><div class="xs subtle mono">${esc(r.charCode)}</div>` },
            { key: 'lineName', label: 'Line' },
            { key: 'mean', label: 'Mean', align: 'right', fmt: (r) => U.fmtNum(r.mean, 3) + ' ' + esc(r.uom || '') },
            { key: 'target', label: 'Target', align: 'right', fmt: (r) => U.fmtNum(r.target, 2) },
            { key: 'sigma', label: 'σ̂', align: 'right', fmt: (r) => U.fmtNum(r.sigma, 4) },
            { key: 'cp', label: 'Cp', align: 'right', cls: 'capability-pill', fmt: (r) => r.cp != null ? U.fmtNum(r.cp, 2) : '—' },
            { key: 'cpk', label: 'Cpk', align: 'right', cls: 'capability-pill', fmt: (r) => `<span style="color:${r.cpk >= 1.33 ? 'var(--ok)' : r.cpk >= 1 ? 'var(--warn)' : 'var(--danger)'}">${r.cpk != null ? U.fmtNum(r.cpk, 2) : '—'}</span>` },
            { key: 'ppk', label: 'Ppk', align: 'right', fmt: (r) => r.ppk != null ? U.fmtNum(r.ppk, 2) : '—' },
            { key: 'violations', label: 'Violations', align: 'right' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => { spcChar = r.charCode; spcLine = r.lineId; App.render(); }
        }) })}` : H.card({ body: H.empty('No SPC data for this characteristic') })
      });
    }
  });
  MES.actions['spc-char'] = (el) => { spcChar = el.value; App.render(); };
  MES.actions['spc-line'] = (el) => { spcLine = el.value; App.render(); };
  MES.actions['spc-add'] = function () {
    const ch = DB.get('inspectionChars', 'IC-' + spcChar);
    H.modal({
      title: 'Log an SPC subgroup', size: 'narrow',
      subtitle: ch.name + ' · ' + DB.label('lines', spcLine),
      body: H.field({ label: 'Readings (comma separated, ' + ch.subgroupSize + ' values)', name: 'values', placeholder: ch.target + ', ' + ch.target + ', …' })
        + `<div class="hint mt8">Specification ${ch.lsl} – ${ch.usl} ${esc(ch.uom)}, target ${ch.target}</div>`,
      okText: 'Log subgroup',
      onOk: (d) => {
        const vals = String(d.values).split(',').map((v) => Number(v.trim())).filter((v) => !isNaN(v));
        const r = E.try('spc.sample', { charCode: spcChar, lineId: spcLine, values: vals });
        if (r.ok) { H.ok('Subgroup logged', 'Mean ' + U.fmtNum(r.result.sg.mean, 3)); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };

  /* ============================================================== NCR ===== */
  let ncrTab = 'open';
  App.register('/quality/ncr', {
    title: 'Non-conformance',
    perm: 'qual.insp.view',
    render(ctx) {
      const all = U.sortBy(DB.all('ncrs'), 'raisedAt', 'desc');
      const T = { open: (n) => n.status !== 'CLOSED', closed: (n) => n.status === 'CLOSED', all: () => true };
      const rows = all.filter(T[ncrTab] || T.all);
      const pareto = MES.quality.defectPareto({ from: Date.now() - 90 * 86400000 });
      const openN = all.filter((n) => n.status !== 'CLOSED');
      if (ctx.params.id) setTimeout(() => openNcr(ctx.params.id), 0);

      return H.page({
        title: 'Non-conformance reports',
        subtitle: `${openN.length} open · ${U.fmtCr(U.sumBy(all, 'costImpact'))} cost impact recorded`,
        actions: RBAC.can('qual.ncr.create') ? `<button class="btn primary sm" data-action="ncr-new">${H.icon('alert', 14)} Raise NCR</button>` : '',
        tabs: H.tabs([{ key: 'open', label: 'Open', count: all.filter(T.open).length },
          { key: 'closed', label: 'Closed', count: all.filter(T.closed).length },
          { key: 'all', label: 'All', count: all.length }], ncrTab, 'ncr-tab'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Open NCRs', value: U.fmtInt(openN.length), icon: 'alert' })}
          ${H.kpi({ label: 'Critical severity', value: U.fmtInt(openN.filter((n) => n.severity === 'CRITICAL').length), icon: 'alert' })}
          ${H.kpi({ label: 'Units affected', value: U.fmtCompact(U.sumBy(openN, 'qtyAffected')), icon: 'box' })}
          ${H.kpi({ label: 'Cost impact (90d)', value: U.fmtCr(U.sumBy(all.filter((n) => n.raisedAt > Date.now() - 90 * 86400000), 'costImpact')), icon: 'gauge2' })}
        </div>

        <div class="grid g-2-1 mb16">
          ${H.chartCard({ title: 'Defect Pareto — 90 days', subtitle: 'Quantity of defects recorded by code', height: 300,
            chart: C.pareto({ rows: pareto, limit: 12, width: 700 }) })}
          ${H.card({ title: 'By category', tight: true, body: (function () {
            const g = Array.from(U.groupBy(pareto, 'category')).map(([name, list]) => ({ name, value: U.sumBy(list, 'count') }));
            return `<div class="card-body">${C.hbar({ rows: U.sortBy(g, 'value', 'desc'), width: 340, rowH: 26, labelW: 118, valueW: 62 })}</div>`;
          })() })}
        </div>

        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-ncr', rows, pageSize: 18, exportName: 'ncr',
          search: ['number', 'defectName', 'itemCode', 'description'],
          filters: [{ key: 'severity', label: 'Severity' }, { key: 'status', label: 'Status' }, { key: 'source', label: 'Source' }, { key: 'category', label: 'Category' }],
          columns: [
            { key: 'number', label: 'NCR', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'raisedAt', label: 'Raised', fmt: (r) => esc(U.fmtDate(r.raisedAt)) },
            { key: 'itemCode', label: 'Item', fmt: (r) => `<span class="mono">${esc(r.itemCode)}</span>` },
            { key: 'defectName', label: 'Defect', fmt: (r) => `<div>${esc(r.defectName)}</div><div class="xs subtle mono">${esc(r.defectCode)}</div>` },
            { key: 'source', label: 'Source', fmt: (r) => H.badge(r.source.replace(/_/g, ' '), 'plain') },
            { key: 'qtyAffected', label: 'Units', align: 'right', fmt: (r) => U.fmtInt(r.qtyAffected) },
            { key: 'severity', label: 'Severity', fmt: (r) => H.status(r.severity) },
            { key: 'disposition', label: 'Disposition', fmt: (r) => r.disposition ? H.badge(r.disposition.replace(/_/g, ' '), 'plain') : '—' },
            { key: 'costImpact', label: 'Cost', align: 'right', fmt: (r) => U.fmtCr(r.costImpact) },
            { key: 'capaId', label: 'CAPA', fmt: (r) => r.capaId ? `<span class="mono xs">${esc(DB.label('capas', r.capaId, 'number'))}</span>` : '—' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          footer: [{ key: 'qtyAffected', agg: 'sum' }, { key: 'costImpact', agg: 'sum', fmt: (v) => U.fmtCr(v) }],
          onRow: (r) => openNcr(r.id)
        }) })}`
      });
    }
  });
  MES.actions['ncr-tab'] = (el) => { ncrTab = el.getAttribute('data-tab'); App.render(); };

  function openNcr(id) {
    const n = DB.get('ncrs', id);
    if (!n) return;
    const mrb = DB.all('mrb').filter((m) => m.ncrId === id);
    const capa = n.capaId ? DB.get('capas', n.capaId) : null;
    H.drawer({
      size: 'wide',
      title: n.number, subtitle: `${esc(n.defectName)} · ${H.status(n.severity)} ${H.status(n.status)}`,
      footer: `${RBAC.can('qual.ncr.disposition') && !n.disposition ? `<button class="btn primary" data-action="ncr-disp" data-id="${id}">Disposition</button>` : ''}
        ${RBAC.can('qual.capa.manage') && !n.capaId ? `<button class="btn" data-action="capa-new" data-ncr="${id}">Open CAPA</button>` : ''}
        ${RBAC.can('qual.ncr.disposition') && n.disposition && n.status !== 'CLOSED' ? `<button class="btn" data-action="ncr-close" data-id="${id}">Close NCR</button>` : ''}`,
      body: `<div class="grid g2">
        ${H.card({ title: 'Details', body: H.kv([
          ['Raised', esc(U.fmtDateTime(n.raisedAt)) + ' by ' + esc(DB.label('users', n.raisedBy))],
          ['Source', esc(n.source.replace(/_/g, ' '))],
          ['Item', `<span class="mono">${esc(n.itemCode)}</span> ${esc(U.truncate(n.itemName || '', 30))}`],
          ['Work order', n.woNumber ? `<span class="linkish mono" data-action="open-wo" data-id="${n.woId}">${esc(n.woNumber)}</span>` : '—'],
          ['Line', esc(DB.label('lines', n.lineId))],
          ['Defect', esc(n.defectName) + ' (' + esc(n.defectCode) + ')'],
          ['Quantity affected', U.fmtInt(n.qtyAffected)],
          ['Cost impact', U.fmtCr(n.costImpact)],
          ['Assigned to', H.userChip(n.assignedTo)]
        ]) })}
        ${H.card({ title: 'Disposition', body: H.kv([
          ['Decision', n.disposition ? H.badge(n.disposition.replace(/_/g, ' '), 'accent') : '<span class="subtle">pending MRB</span>'],
          ['Decided by', n.dispositionBy ? H.userChip(n.dispositionBy) : '—'],
          ['Decided at', n.dispositionAt ? esc(U.fmtDateTime(n.dispositionAt)) : '—'],
          ['CAPA', capa ? `<span class="linkish mono" data-nav="#/quality/capa?id=${capa.id}">${esc(capa.number)}</span>` : '—'],
          ['Closed', n.closedAt ? esc(U.fmtDateTime(n.closedAt)) : '—']
        ]) })}
      </div>
      ${H.card({ title: 'Description', cls: 'mt12', body: `<p>${esc(n.description)}</p>` })}
      ${H.card({ title: 'Containment', cls: 'mt12', body: `<p>${esc(n.containment || '—')}</p>` })}
      ${n.rootCause ? H.card({ title: 'Root cause', cls: 'mt12', body: `<p>${esc(n.rootCause)}</p>` }) : ''}
      ${mrb.length ? H.card({ title: 'Material review board', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Date</th><th>Decision</th><th class="num">Qty</th><th>Rationale</th><th class="num">Recovered</th></tr></thead><tbody>
        ${mrb.map((m) => `<tr><td>${esc(U.fmtDate(m.at))}</td><td>${H.badge(m.decision.replace(/_/g, ' '), 'accent')}</td>
          <td class="num">${U.fmtInt(m.qty)}</td><td class="small">${esc(m.rationale)}</td>
          <td class="num">${m.costRecovered ? U.fmtCr(m.costRecovered) : '—'}</td></tr>`).join('')}</tbody></table>` }) : ''}`
    });
  }

  MES.actions['ncr-new'] = function () {
    const wos = DB.all('workOrders').filter((w) => ['IN_PROGRESS', 'RELEASED', 'COMPLETED'].indexOf(w.status) >= 0).slice(-60).reverse();
    H.modal({
      title: 'Raise a non-conformance report',
      body: H.formGrid([
        H.field({ label: 'Work order', name: 'woId', type: 'select', options: wos.map((w) => ({ value: w.id, label: w.number + ' — ' + w.itemCode })) }),
        H.field({ label: 'Defect code', name: 'defectCode', type: 'select', options: DB.all('defectCodes').map((d) => ({ value: d.code, label: d.code + ' — ' + d.name })) }),
        H.field({ label: 'Quantity affected', name: 'qtyAffected', type: 'number', value: 50, min: 1 }),
        H.field({ label: 'Source', name: 'source', type: 'select', options: ['IN_PROCESS', 'INCOMING', 'FINAL', 'CUSTOMER', 'AUDIT'].map((s) => ({ value: s, label: U.titleCase(s.replace(/_/g, ' ').toLowerCase()) })) })
      ]) + H.field({ label: 'Description', name: 'description', type: 'textarea', rows: 3, style: 'margin-top:12px' })
        + H.field({ label: 'Immediate containment', name: 'containment', type: 'textarea', rows: 2, style: 'margin-top:12px' }),
      okText: 'Raise NCR',
      onOk: (d) => {
        const r = E.try('ncr.create', { woId: d.woId, defectCode: d.defectCode, qtyAffected: Number(d.qtyAffected), source: d.source, description: d.description, containment: d.containment });
        if (r.ok) { H.ok('Raised ' + r.result.ncr.number, 'Work order placed on hold'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['ncr-disp'] = function (el) {
    const id = el.getAttribute('data-id');
    H.signature({
      title: 'Disposition non-conforming product',
      meaning: 'Disposition of non-conforming product',
      body: H.field({ label: 'Decision', name: 'disposition', type: 'select', options: [
        { value: 'REWORK', label: 'Rework' }, { value: 'USE_AS_IS', label: 'Use as is (concession)' },
        { value: 'SCRAP', label: 'Scrap' }, { value: 'RETURN_TO_SUPPLIER', label: 'Return to supplier' },
        { value: 'REGRADE', label: 'Regrade to service stock' }] })
        + H.field({ label: 'Root cause', name: 'rootCause', type: 'textarea', rows: 2, style: 'margin-top:12px' })
        + H.field({ label: 'Rationale', name: 'rationale', type: 'textarea', rows: 2, style: 'margin-top:12px' }),
      onSign: (d) => {
        const r = E.try('ncr.disposition', { id, disposition: d.disposition, rootCause: d.rootCause, rationale: d.rationale }, { comment: d.comment });
        if (r.ok) { H.ok('Disposition recorded and signed'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['ncr-close'] = function (el) {
    const r = E.try('ncr.close', { id: el.getAttribute('data-id') });
    if (r.ok) { H.ok('NCR closed'); App.refresh(); } else H.err('Failed', r.error.message);
  };

  /* ============================================================= CAPA ===== */
  App.register('/quality/capa', {
    title: 'CAPA / 8D',
    perm: 'qual.insp.view',
    render(ctx) {
      const capas = U.sortBy(DB.all('capas'), 'openedAt', 'desc');
      const open = capas.filter((c) => c.status !== 'CLOSED');
      const actions = DB.all('capaActions');
      const overdue = actions.filter((a) => a.status === 'OVERDUE');
      if (ctx.params.id) setTimeout(() => openCapa(ctx.params.id), 0);
      const stages = ['ANALYSIS', 'IMPLEMENTATION', 'VERIFICATION', 'CLOSED'];

      return H.page({
        title: 'Corrective & preventive action',
        subtitle: `${open.length} live investigations following the 8D discipline`,
        actions: RBAC.can('qual.capa.manage') ? `<button class="btn primary sm" data-action="capa-new">${H.icon('shield', 14)} Open CAPA</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Open CAPAs', value: U.fmtInt(open.length), icon: 'shield' })}
          ${H.kpi({ label: 'Overdue actions', value: U.fmtInt(overdue.length), icon: 'alert' })}
          ${H.kpi({ label: 'Closed (90d)', value: U.fmtInt(capas.filter((c) => c.closedAt && c.closedAt > Date.now() - 90 * 86400000).length), icon: 'check' })}
          ${H.kpi({ label: 'Mean effectiveness', value: U.fmtNum(U.stats.mean(capas.filter((c) => c.effectivenessPct).map((c) => c.effectivenessPct)), 0), unit: '%', icon: 'target' })}
        </div>

        <div class="grid g4 mb16">
          ${stages.map((s) => `<div class="board-col"><h3>${esc(U.titleCase(s.toLowerCase()))} · ${capas.filter((c) => c.status === s).length}</h3>
            ${capas.filter((c) => c.status === s).slice(0, 6).map((c) => `<div class="board-card" data-action="capa-open" data-id="${c.id}">
              <div class="b mono xs">${esc(c.number)}</div>
              <div>${esc(U.truncate(c.title, 40))}</div>
              <div class="row mt8" style="gap:6px">${H.badge(c.type, 'plain')}
                <span class="xs subtle">${esc(U.fmtDate(c.dueAt))}</span></div>
            </div>`).join('')}
          </div>`).join('')}
        </div>

        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-capa', rows: capas, pageSize: 15, exportName: 'capa',
          search: ['number', 'title'], filters: [{ key: 'status', label: 'Status' }, { key: 'type', label: 'Type' }],
          columns: [
            { key: 'number', label: 'CAPA', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'title', label: 'Title', fmt: (r) => esc(U.truncate(r.title, 46)) },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, 'plain') },
            { key: 'ncrId', label: 'Source NCR', fmt: (r) => r.ncrId ? `<span class="mono xs">${esc(DB.label('ncrs', r.ncrId, 'number'))}</span>` : '—' },
            { key: 'ownerId', label: 'Owner', fmt: (r) => esc(DB.label('users', r.ownerId)) },
            { key: 'openedAt', label: 'Opened', fmt: (r) => esc(U.fmtDate(r.openedAt)) },
            { key: 'dueAt', label: 'Due', fmt: (r) => `<span style="${r.dueAt < Date.now() && r.status !== 'CLOSED' ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.dueAt))}</span>` },
            { key: 'actions', label: 'Actions', align: 'right', sortVal: (r) => DB.by('capaActions', 'capaId', r.id).length, fmt: (r) => {
              const a = DB.by('capaActions', 'capaId', r.id);
              return `${a.filter((x) => x.status === 'DONE').length} / ${a.length}`;
            } },
            { key: 'effectivenessPct', label: 'Effectiveness', align: 'right', fmt: (r) => r.effectivenessPct != null ? U.fmtNum(r.effectivenessPct, 0) + '%' : '—' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => openCapa(r.id)
        }) })}`
      });
    }
  });
  MES.actions['capa-open'] = (el) => openCapa(el.getAttribute('data-id'));

  function openCapa(id) {
    const c = DB.get('capas', id);
    if (!c) return;
    const acts = DB.by('capaActions', 'capaId', id);
    const D = [
      ['D1', 'Team', c.d1Team.map((u) => DB.label('users', u)).join(', ')],
      ['D2', 'Problem description', c.d2Problem],
      ['D3', 'Interim containment', c.d3Containment],
      ['D4', 'Root cause', c.d4RootCause],
      ['D5', 'Chosen corrective action', c.d5Corrective],
      ['D6', 'Implementation', c.d6Implemented ? 'Implemented and verified on the line' : 'In progress'],
      ['D7', 'Preventive action', c.d7Preventive],
      ['D8', 'Closure', c.d8Closure || 'Pending effectiveness verification']
    ];
    H.drawer({
      size: 'wide',
      title: c.number, subtitle: esc(c.title) + ' · ' + H.status(c.status),
      footer: RBAC.can('qual.capa.manage') ? `
        ${c.status !== 'CLOSED' ? `<select class="input sm" style="width:auto" data-action="capa-stage" data-id="${id}">
          ${['ANALYSIS', 'IMPLEMENTATION', 'VERIFICATION'].map((s) => `<option value="${s}"${s === c.status ? ' selected' : ''}>${U.titleCase(s.toLowerCase())}</option>`).join('')}
        </select>` : ''}
        ${c.status === 'VERIFICATION' ? `<button class="btn primary" data-action="capa-close" data-id="${id}">Close CAPA</button>` : ''}` : '',
      body: `${H.kv([
        ['Type', H.badge(c.type, 'plain')], ['Methodology', esc(c.methodology)],
        ['Opened', esc(U.fmtDate(c.openedAt)) + ' by ' + esc(DB.label('users', c.openedBy))],
        ['Owner', H.userChip(c.ownerId)], ['Due', esc(U.fmtDate(c.dueAt))],
        ['Source NCR', c.ncrId ? `<span class="linkish mono" data-nav="#/quality/ncr?id=${c.ncrId}">${esc(DB.label('ncrs', c.ncrId, 'number'))}</span>` : '—'],
        ['Effectiveness', c.effectivenessPct != null ? U.fmtNum(c.effectivenessPct, 0) + '%' : '—']
      ])}
      <div class="eight-d mt16">${D.map(([n, t, v]) => `<div class="d-step">
        <div class="d-num">${n}</div><div class="b">${esc(t)}</div>
        <div class="small muted mt8">${esc(v || '—')}</div></div>`).join('')}</div>
      ${H.card({ title: 'Action plan', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Action</th><th>Owner</th><th>Due</th><th>Completed</th><th>Status</th></tr></thead><tbody>
        ${acts.map((a) => `<tr><td>${esc(a.title)}</td><td class="small">${esc(DB.label('users', a.ownerId))}</td>
          <td class="small">${esc(U.fmtDate(a.dueAt))}</td><td class="small">${a.completedAt ? esc(U.fmtDate(a.completedAt)) : '—'}</td>
          <td>${H.status(a.status)}</td></tr>`).join('')}</tbody></table>` })}`
    });
  }
  MES.actions['capa-new'] = function (el) {
    const ncrId = el && el.getAttribute('data-ncr');
    const ncrs = DB.all('ncrs').filter((n) => !n.capaId);
    H.modal({
      title: 'Open a CAPA',
      body: H.formGrid([
        H.field({ label: 'Source NCR', name: 'ncrId', type: 'select', value: ncrId || '', options: [{ value: '', label: '— none —' }].concat(ncrs.map((n) => ({ value: n.id, label: n.number + ' — ' + n.defectName }))) }),
        H.field({ label: 'Type', name: 'type', type: 'select', options: [{ value: 'CORRECTIVE', label: 'Corrective' }, { value: 'PREVENTIVE', label: 'Preventive' }] })
      ]) + H.field({ label: 'Title', name: 'title', style: 'margin-top:12px' })
        + H.field({ label: 'D2 — problem description', name: 'problem', type: 'textarea', rows: 3, style: 'margin-top:12px' })
        + H.field({ label: 'D3 — interim containment', name: 'containment', type: 'textarea', rows: 2, style: 'margin-top:12px' }),
      okText: 'Open CAPA',
      onOk: (d) => {
        const r = E.try('capa.open', d);
        if (r.ok) { H.ok('Opened ' + r.result.capa.number); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['capa-stage'] = function (el) {
    const r = E.try('capa.advance', { id: el.getAttribute('data-id'), status: el.value });
    if (r.ok) { H.ok('CAPA moved to ' + U.titleCase(el.value.toLowerCase())); App.refresh(); } else H.err('Failed', r.error.message);
  };
  MES.actions['capa-close'] = function (el) {
    const id = el.getAttribute('data-id');
    H.signature({
      meaning: 'Closure of corrective / preventive action',
      body: H.field({ label: 'Effectiveness (%)', name: 'effectivenessPct', type: 'number', value: 85, min: 0 })
        + H.field({ label: 'D8 closure statement', name: 'closure', type: 'textarea', rows: 3, style: 'margin-top:12px' }),
      onSign: (d) => {
        const r = E.try('capa.close', { id, effectivenessPct: Number(d.effectivenessPct), closure: d.closure }, { comment: d.comment });
        if (r.ok) { H.ok('CAPA closed and signed'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };

  /* ================================================== SUPPLIER QUALITY ==== */
  App.register('/quality/supplier', {
    title: 'Supplier quality',
    perm: 'qual.insp.view',
    render() {
      const rows = MES.quality.supplierScorecard();
      return H.page({
        title: 'Supplier quality',
        subtitle: 'Incoming defect rate, delivery performance and audit standing across the vendor base',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Active suppliers', value: U.fmtInt(rows.length), icon: 'truck' })}
          ${H.kpi({ label: 'Mean incoming ppm', value: U.fmtInt(U.stats.mean(rows.map((r) => r.ppm))), unit: 'ppm', icon: 'alert' })}
          ${H.kpi({ label: 'Mean OTD', value: U.fmtNum(U.stats.mean(rows.map((r) => r.otdPct)), 1), unit: '%', icon: 'clock' })}
          ${H.kpi({ label: 'Mean audit score', value: U.fmtNum(U.stats.mean(rows.map((r) => r.auditScore)), 1), icon: 'shield' })}
        </div>
        <div class="grid g2 mb16">
          ${H.chartCard({ title: 'Incoming quality — ppm by supplier', height: 300,
            chart: C.hbar({ rows: U.sortBy(rows, 'ppm', 'desc').slice(0, 12).map((r) => ({ name: r.name, value: r.ppm, display: U.fmtInt(r.ppm) + ' ppm', color: r.ppm > 2000 ? 'var(--danger)' : r.ppm > 800 ? 'var(--chart-3)' : 'var(--ok)' })), width: 520, rowH: 24, labelW: 190, labelChars: 30 }) })}
          ${H.chartCard({ title: 'Delivery vs quality', height: 300,
            chart: C.scatter({ points: rows.map((r) => ({ x: r.otdPct, y: Math.min(4000, r.ppm), label: r.name + ': OTD ' + r.otdPct + '%, ' + r.ppm + ' ppm', color: r.grade === 'A' ? 'var(--chart-1)' : 'var(--chart-3)' })), width: 520, height: 290, xFmt: 'pct', trend: true }),
            note: 'X = on-time delivery %, Y = incoming defect ppm. Bottom-right is where you want vendors to sit.' })}
        </div>
        ${H.card({ tight: true, body: MES.grid.create({
          id: 'g-supq', rows, pageSize: 20, exportName: 'supplier-scorecard',
          search: ['name', 'location'], filters: [{ key: 'grade', label: 'Grade' }],
          columns: [
            { key: 'name', label: 'Supplier', fmt: (r) => `<div class="b">${esc(r.name)}</div><div class="xs subtle">${esc(r.location)}</div>` },
            { key: 'grade', label: 'Grade', align: 'center', fmt: (r) => H.badge(r.grade, r.grade === 'A' ? 'ok' : 'plain') },
            { key: 'receipts', label: 'Receipts', align: 'right' },
            { key: 'receivedQty', label: 'Received', align: 'right', fmt: (r) => U.fmtInt(r.receivedQty) },
            { key: 'rejectedQty', label: 'Rejected', align: 'right', fmt: (r) => U.fmtInt(r.rejectedQty) },
            { key: 'ppm', label: 'ppm', align: 'right', fmt: (r) => `<span style="color:${r.ppm > 2000 ? 'var(--danger)' : r.ppm > 800 ? 'var(--warn)' : 'var(--ok)'}">${U.fmtInt(r.ppm)}</span>` },
            { key: 'otdPct', label: 'OTD', align: 'right', fmt: (r) => U.fmtNum(r.otdPct, 1) + '%' },
            { key: 'leadTimeDays', label: 'Lead time', align: 'right', fmt: (r) => r.leadTimeDays + ' d' },
            { key: 'auditScore', label: 'Audit', align: 'right', fmt: (r) => U.fmtNum(r.auditScore, 1) },
            { key: 'value', label: 'Spend', align: 'right', fmt: (r) => U.fmtCr(r.value) },
            { key: 'rating', label: 'Rating', align: 'right', fmt: (r) => `<b>${U.fmtNum(r.rating, 1)}</b>` }
          ],
          footer: [{ key: 'value', agg: 'sum', fmt: (v) => U.fmtCr(v) }]
        }) })}`
      });
    }
  });

  /* ================================================== COST OF QUALITY ===== */
  App.register('/quality/copq', {
    title: 'Cost of quality',
    perm: 'rep.analytics.view',
    render() {
      const copq = MES.quality.copq(30);
      const copq90 = MES.quality.copq(90);
      const months = U.range(6).map((i) => {
        const d = new Date(); d.setMonth(d.getMonth() - (5 - i), 1);
        return U.monthKey(d.getTime());
      });
      const trend = months.map(() => copq.total * (0.75 + Math.random() * 0.5));
      const complaints = U.sortBy(DB.all('complaints'), 'receivedAt', 'desc');

      return H.page({
        title: 'Cost of poor quality',
        subtitle: 'Internal failure, external failure and appraisal cost against dispatched value',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'COPQ (30 d)', value: U.fmtCr(copq.total), icon: 'gauge2' })}
          ${H.kpi({ label: 'As % of dispatch value', value: U.fmtNum(copq.pctOfRevenue, 2), unit: '%', rawValue: copq.pctOfRevenue, target: 2.5, lowerIsBetter: true, targetDisplay: '2.50%' })}
          ${H.kpi({ label: 'Internal failure', value: U.fmtCr(copq.internal), icon: 'alert', foot: '<span class="muted">scrap, rework, NCR handling</span>' })}
          ${H.kpi({ label: 'External failure', value: U.fmtCr(copq.external), icon: 'truck', foot: '<span class="muted">customer credits</span>' })}
        </div>
        <div class="grid g2">
          ${H.chartCard({ title: 'Cost breakdown — 30 days', height: 250,
            chart: C.hbar({ rows: copq.breakdown.map((b) => ({ name: b.name, value: b.value, display: U.fmtCr(b.value) })), width: 480, rowH: 34, labelW: 150, valueW: 88 }) })}
          ${H.chartCard({ title: 'COPQ trend', height: 250,
            chart: C.bar({ series: [{ name: 'COPQ', values: trend, color: 'var(--chart-3)' }], labels: months, fmt: 'compact' }),
            note: '90-day total ' + U.fmtCr(copq90.total) })}
        </div>
        ${H.card({ title: 'Customer complaints & field returns', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-cmp', rows: complaints, pageSize: 15, exportName: 'complaints',
          search: ['number', 'customerName', 'defectName'], filters: [{ key: 'status', label: 'Status' }, { key: 'customerName', label: 'Customer' }],
          columns: [
            { key: 'number', label: 'Complaint', fmt: (r) => `<span class="mono b">${esc(r.number)}</span>` },
            { key: 'receivedAt', label: 'Received', fmt: (r) => esc(U.fmtDate(r.receivedAt)) },
            { key: 'customerName', label: 'Customer', fmt: (r) => esc(U.truncate(r.customerName, 28)) },
            { key: 'itemCode', label: 'Item', fmt: (r) => `<span class="mono">${esc(r.itemCode)}</span>` },
            { key: 'defectName', label: 'Reported defect' },
            { key: 'qty', label: 'Units', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
            { key: 'ppm', label: 'Field ppm', align: 'right', fmt: (r) => U.fmtInt(r.ppm) },
            { key: 'creditIssued', label: 'Credit', align: 'right', fmt: (r) => r.creditIssued ? U.fmtCr(r.creditIssued) : '—' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          footer: [{ key: 'qty', agg: 'sum' }, { key: 'creditIssued', agg: 'sum', fmt: (v) => U.fmtCr(v) }]
        }) })}`
      });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);

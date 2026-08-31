/* ==========================================================================
 * Nxtcell MES — views/serialization.js
 * IMEI / TAC administration, unit track & trace with genealogy, packing and
 * aggregation, and regulatory export jobs (DoT ICDR, GS1, GSMA, customer).
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ========================================================= IMEI / TAC === */
  App.register('/serial/imei', {
    title: 'IMEI & TAC',
    perm: 'serial.imei.view',
    render() {
      const pools = MES.serial.poolUtilisation();
      const allocs = U.sortBy(DB.all('imeiAllocations'), 'allocatedAt', 'desc');
      const recon = MES.serial.reconcile();
      const tacs = DB.all('tacs');
      const totalAllocated = U.sumBy(pools, 'allocated');
      const totalConsumed = U.sumBy(pools, 'consumed');

      return H.page({
        title: 'IMEI & TAC management',
        subtitle: 'GSMA type allocation codes, reserved blocks and consumption reconciliation',
        actions: `${RBAC.can('serial.export.run') ? `<button class="btn sm" data-action="ser-export" data-type="ICDR_IMEI">${H.icon('upload', 14)} Upload to Device Setu</button>` : ''}
          <button class="btn sm" data-action="imei-check">${H.icon('scan', 14)} Validate IMEI</button>`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Registered TACs', value: U.fmtInt(tacs.length), icon: 'barcode', foot: '<span class="muted">approved by GSMA</span>' })}
          ${H.kpi({ label: 'IMEIs allocated', value: U.fmtCompact(totalAllocated), icon: 'layers' })}
          ${H.kpi({ label: 'IMEIs consumed', value: U.fmtCompact(totalConsumed), icon: 'check', foot: `<span class="muted">${U.fmtPct(totalAllocated ? totalConsumed / totalAllocated : 0, 1)} of allocated</span>` })}
          ${H.kpi({ label: 'Reconciliation variance', value: U.fmtInt(U.sumBy(recon, 'unaccounted')), icon: 'shield', foot: `<span class="muted">${recon.filter((r) => !r.ok).length} pools out of balance</span>` })}
        </div>

        ${H.card({
          title: 'TAC pools', subtitle: 'Each model carries its own 8-digit type allocation code and a reserved serial block',
          tight: true,
          body: `<table class="tbl"><thead><tr><th>TAC</th><th>Model</th><th>Brand</th><th class="num">Capacity</th><th class="num">Allocated</th><th class="num">Consumed</th><th class="num">Voided</th><th>Utilisation</th><th>Dual SIM</th><th></th></tr></thead><tbody>
            ${pools.map((p) => `<tr>
              <td class="mono b">${esc(p.tac)}</td>
              <td>${esc(p.model)}</td>
              <td>${H.badge(p.brand, p.brand === 'Alcatel' ? 'violet' : 'accent')}</td>
              <td class="num">${U.fmtCompact(p.capacity)}</td>
              <td class="num">${U.fmtInt(p.allocated)}</td>
              <td class="num">${U.fmtInt(p.consumed)}</td>
              <td class="num">${p.voided ? U.fmtInt(p.voided) : '—'}</td>
              <td style="width:150px"><div class="row" style="gap:8px">
                <div class="pool-bar" style="flex:1">
                  <i style="width:${(p.consumed / p.capacity * 100).toFixed(3)}%;background:var(--ok)"></i>
                  <i style="width:${((p.allocated - p.consumed) / p.capacity * 100).toFixed(3)}%;background:var(--chart-3)"></i>
                </div><span class="mono xs">${U.fmtNum(p.utilPct, 2)}%</span></div></td>
              <td>${p.dualSim ? H.badge('2 per unit', 'plain') : H.badge('1 per unit', 'plain')}</td>
              <td><button class="btn sm ghost" data-action="tac-detail" data-tac="${esc(p.tac)}">Detail</button></td>
            </tr>`).join('')}
          </tbody></table>`,
          foot: 'Green = consumed on real units, amber = allocated to a released work order but not yet written.'
        })}

        <div class="grid g-2-1 mt16">
          ${H.card({ title: 'Allocation blocks', tight: true, body: MES.grid.create({
            id: 'g-imei-alloc', rows: allocs, pageSize: 12, exportName: 'imei-allocations',
            search: ['tac', 'model'], filters: [{ key: 'model', label: 'Model' }, { key: 'status', label: 'Status' }],
            columns: [
              { key: 'allocatedAt', label: 'Allocated', fmt: (r) => esc(U.fmtDateTime(r.allocatedAt)) },
              { key: 'woId', label: 'Work order', fmt: (r) => `<span class="mono">${esc(DB.label('workOrders', r.woId, 'number'))}</span>` },
              { key: 'tac', label: 'TAC', fmt: (r) => `<span class="mono">${esc(r.tac)}</span>` },
              { key: 'model', label: 'Model' },
              { key: 'range', label: 'Serial range', sortable: false, fmt: (r) => `<span class="mono xs">${U.fmtInt(r.serialStart)} – ${U.fmtInt(r.serialEnd)}</span>` },
              { key: 'qty', label: 'Qty', align: 'right', fmt: (r) => U.fmtInt(r.qty) },
              { key: 'consumed', label: 'Consumed', align: 'right', fmt: (r) => U.fmtInt(r.consumed) },
              { key: 'voided', label: 'Voided', align: 'right', fmt: (r) => r.voided ? U.fmtInt(r.voided) : '—' },
              { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => RBAC.can('serial.imei.void')
                ? `<button class="btn sm ghost" data-action="imei-void" data-id="${r.id}">Void</button>` : '' }
            ]
          }) })}
          ${H.card({
            title: 'Reconciliation', subtitle: 'Allocated = consumed + voided + unconsumed', tight: true,
            body: `<table class="tbl dense"><thead><tr><th>TAC</th><th class="num">Allocated</th><th class="num">Accounted</th><th class="num">Variance</th><th></th></tr></thead><tbody>
              ${recon.map((r) => `<tr><td class="mono">${esc(r.tac)}<div class="xs subtle">${esc(r.model)}</div></td>
                <td class="num">${U.fmtInt(r.allocated)}</td>
                <td class="num">${U.fmtInt(r.consumed + r.voided)}</td>
                <td class="num">${U.fmtInt(r.unaccounted)}</td>
                <td>${r.ok ? H.badge('Balanced', 'ok') : H.badge('Check', 'danger')}</td></tr>`).join('')}
            </tbody></table>`,
            foot: 'A DoT or GSMA audit asks exactly this question — every allocated IMEI must be accounted for.'
          })}
        </div>`
      });
    }
  });

  MES.actions['imei-check'] = function () {
    H.modal({
      title: 'Validate an IMEI', size: 'narrow',
      subtitle: 'Checks the length, the Luhn check digit and whether the TAC belongs to Nxtcell',
      body: H.field({ label: 'IMEI (15 digits)', name: 'imei', placeholder: '357712027952406' }) + '<div id="imei-result" class="mt12"></div>',
      okText: 'Validate',
      onOk: (d, el) => {
        const v = MES.serial.validateImei(d.imei.trim());
        const box = el.querySelector('#imei-result');
        box.innerHTML = v.valid
          ? `<div class="card" style="border-color:var(--ok)"><div class="card-body">
              ${H.badge('Valid', 'ok')} ${H.kv([['TAC', v.tac], ['Model', v.model], ['Brand', v.brand], ['Serial', v.serial]])}</div></div>`
          : `<div class="card" style="border-color:var(--danger)"><div class="card-body">${H.badge('Invalid', 'danger')}
              <div class="small mt8">${esc(v.reason)}</div></div></div>`;
        return false;
      }
    });
  };
  MES.actions['imei-void'] = function (el) {
    const a = DB.get('imeiAllocations', el.getAttribute('data-id'));
    H.signature({
      title: 'Void IMEIs from block ' + a.tac,
      meaning: 'Voiding of allocated IMEI',
      body: H.field({ label: 'Quantity to void', name: 'qty', type: 'number', value: 1, min: 1 })
        + H.field({ label: 'Reason', name: 'reason', style: 'margin-top:12px', placeholder: 'Programming failure, scrapped board, …' }),
      onSign: (d) => {
        const r = E.try('imei.void', { allocationId: a.id, qty: Number(d.qty), reason: d.reason || d.comment || 'Voided at station' });
        if (r.ok) { H.ok('IMEIs voided'); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['tac-detail'] = function (el) {
    const tac = el.getAttribute('data-tac');
    const rec = DB.first('tacs', { tac });
    const pool = DB.first('imeiPools', { tac });
    const units = DB.all('units').filter((u) => u.imei && u.imei.slice(0, 8) === tac);
    H.drawer({
      title: 'TAC ' + tac, subtitle: esc(rec.marketingName),
      body: H.kv([
        ['Marketing name', esc(rec.marketingName)], ['Brand / model', esc(rec.brand + ' · ' + rec.model)],
        ['Bands', esc(rec.bands)], ['Applicant', esc(rec.applicantId)],
        ['GSMA approval', esc(U.fmtDate(rec.approvedAt))], ['GSMA reference', esc(pool.gsmaRef)],
        ['ICDR / Device Setu', rec.icdrUploaded ? H.badge('Uploaded ' + U.fmtDate(rec.icdrUploadedAt), 'ok') : H.badge('Pending', 'warn')],
        ['Dual SIM', pool.dualSim ? 'Yes — two IMEIs per device' : 'No'],
        ['Block capacity', U.fmtInt(pool.capacity)], ['Allocated', U.fmtInt(pool.allocated)], ['Consumed', U.fmtInt(pool.consumed)]
      ]) + (units.length ? H.card({ title: 'Recent IMEIs', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>IMEI</th><th>Serial</th><th>Work order</th><th>Status</th></tr></thead><tbody>
        ${units.slice(0, 15).map((u) => `<tr><td class="imei-block">${esc(u.imei)}</td><td class="mono xs">${esc(u.serialNo)}</td>
          <td class="mono xs">${esc(u.woNumber)}</td><td>${H.status(u.status)}</td></tr>`).join('')}</tbody></table>` }) : '')
    });
  };

  /* ======================================================= TRACK & TRACE == */
  let traceQuery = '';
  App.register('/serial/trace', {
    title: 'Track & trace',
    perm: 'serial.imei.view',
    render(ctx) {
      if (ctx.params.q) traceQuery = ctx.params.q;
      const unit = traceQuery ? MES.serial.unitByAny(traceQuery) : null;
      const tr = unit ? MES.serial.trace(unit.id) : null;
      const recent = U.sortBy(DB.all('units'), 'startedAt', 'desc').slice(0, 10);

      return H.page({
        title: 'Track & trace',
        subtitle: 'Full forward and backward genealogy for any serialised unit, component lot or carton',
        body: `
        ${H.card({ body: `<div class="row" style="gap:10px">
          <div style="flex:1;position:relative">
            <input class="input" id="trace-q" data-action="trace-q" placeholder="Scan or type an IMEI, serial number, carton or pallet code…" value="${esc(traceQuery)}" style="height:38px;font-family:var(--font-mono);font-size:14px;padding-left:34px">
            <span style="position:absolute;left:10px;top:10px;color:var(--fg-subtle)">${H.icon('scan', 17)}</span>
          </div>
          <button class="btn primary" data-action="trace-go">Trace</button>
          ${RBAC.can('qual.ncr.create') && unit ? `<button class="btn" data-action="trace-recall" data-id="${unit.id}">${H.icon('alert', 14)} Recall simulation</button>` : ''}
        </div>
        <div class="row wrap mt8" style="gap:6px">
          <span class="xs subtle">Try:</span>
          ${recent.slice(0, 5).map((u) => `<button class="btn sm ghost" data-action="trace-set" data-q="${esc(u.imei || u.serialNo)}">${esc(u.imei || u.serialNo)}</button>`).join('')}
        </div>` })}

        ${!unit ? (traceQuery ? H.card({ cls: 'mt16', body: H.empty('No unit, carton or pallet matches “' + traceQuery + '”', 'search') })
          : H.card({ cls: 'mt16', body: H.empty('Enter a serial or IMEI to build the genealogy', 'scan') })) : `

        <div class="grid g-2-1 mt16">
          ${H.card({
            title: unit.serialNo, subtitle: esc(unit.model + ' · ' + (unit.color || '')),
            actions: H.status(unit.status),
            body: H.kv([
              ['IMEI 1', `<span class="imei-block">${esc(unit.imei || '—')}</span>`],
              ['IMEI 2', `<span class="imei-block">${esc(unit.imei2 || '—')}</span>`],
              ['Item', `<span class="mono">${esc(unit.itemCode)}</span>`],
              ['Work order', `<span class="linkish mono" data-action="open-wo" data-id="${unit.woId}">${esc(unit.woNumber)}</span>`],
              ['Line', esc(DB.label('lines', unit.lineId))],
              ['Firmware', esc(unit.firmware || '—')],
              ['Started', esc(U.fmtStamp(unit.startedAt))],
              ['Completed', unit.completedAt ? esc(U.fmtStamp(unit.completedAt)) : '—'],
              ['Test result', unit.testResult ? H.status(unit.testResult) : '—'],
              ['Rework count', String(unit.reworkCount || 0)]
            ])
          })}
          ${H.card({
            title: 'Downstream', subtitle: 'Where this unit ended up',
            body: `<div class="trace-tree">
              <div class="trace-node out"><div class="b">Carton</div>
                <div class="small">${tr.carton ? esc(tr.carton.code) + ' · SSCC ' + esc(tr.carton.sscc) + ' · ' + tr.carton.qty + ' units' : '<span class="subtle">not packed yet</span>'}</div></div>
              <div class="trace-node out"><div class="b">Pallet</div>
                <div class="small">${tr.pallet ? esc(tr.pallet.code) + ' · ' + tr.pallet.cartonCount + ' cartons · ' + U.fmtNum(tr.pallet.weightKg, 1) + ' kg' : '<span class="subtle">not palletised</span>'}</div></div>
              <div class="trace-node out"><div class="b">Shipment</div>
                <div class="small">${tr.shipment ? esc(tr.shipment.number) + ' → ' + esc(tr.shipment.customerName) + '<div class="xs subtle">' + esc(U.fmtDate(tr.shipment.shippedAt)) + ' · AWB ' + esc(tr.shipment.awb) + '</div>' : '<span class="subtle">in plant</span>'}</div></div>
            </div>`
          })}
        </div>

        ${H.card({
          title: 'Process history', subtitle: tr.events.length + ' operations recorded', tight: true, cls: 'mt16',
          body: `<table class="tbl dense"><thead><tr><th>Time</th><th>Seq</th><th>Operation</th><th>Station</th><th>Operator</th><th class="num">Cycle</th><th>Measurement</th><th>Result</th></tr></thead><tbody>
            ${tr.events.map((e) => `<tr>
              <td class="small">${esc(U.fmtStamp(e.at))}</td>
              <td class="mono">${e.seq}</td>
              <td>${esc(e.opName)}</td>
              <td class="mono xs">${esc(e.stationId)}</td>
              <td class="small">${e.operatorId ? esc(DB.label('users', e.operatorId)) : '<span class="subtle">automatic</span>'}</td>
              <td class="num">${e.cycleSec ? U.fmtNum(e.cycleSec, 1) + ' s' : '—'}</td>
              <td class="small mono">${(e.measurements || []).filter((m) => m.value != null).map((m) => `${esc(m.char)} ${U.fmtNum(m.value, 2)}${esc(m.uom || '')}`).join(', ') || '—'}</td>
              <td>${H.status(e.result)}</td></tr>`).join('')}
          </tbody></table>`
        })}

        ${tr.defects.length ? H.card({ title: 'Defects', tight: true, cls: 'mt12', body:
          `<table class="tbl dense"><thead><tr><th>Time</th><th>Operation</th><th>Defect</th><th>Severity</th><th>Disposition</th></tr></thead><tbody>
          ${tr.defects.map((d) => `<tr><td class="small">${esc(U.fmtStamp(d.at))}</td><td>${esc(d.opCode)}</td>
            <td>${esc(d.defectName)} <span class="mono xs subtle">${esc(d.defectCode)}</span></td>
            <td>${H.status(d.severity)}</td><td>${H.status(d.disposition)}</td></tr>`).join('')}</tbody></table>` }) : ''}

        ${H.card({
          title: 'Component genealogy', subtitle: 'Lots consumed in this unit — the backward trace an auditor asks for',
          cls: 'mt12',
          body: tr.components.length ? `<div class="genealogy">${tr.components.map((c) => `
            <div class="gen-card ${c.critical ? 'critical' : ''}">
              <div class="b mono">${esc(c.itemCode)}</div>
              <div class="xs subtle mb8">${esc(U.truncate(c.itemName, 40))}</div>
              ${H.kv([['Lot', `<span class="mono">${esc(c.lotCode)}</span>`], ['Supplier', esc(U.truncate(c.supplier, 22))],
                ['Supplier lot', `<span class="mono xs">${esc(c.supplierLot)}</span>`], ['GRN', esc(c.grn)],
                ['Received', esc(U.fmtDate(c.receivedAt))]])}
              <button class="btn sm ghost mt8" data-action="trace-lot" data-id="${esc(c.lotId)}">Forward trace this lot</button>
            </div>`).join('')}</div>` : H.empty('No component lots linked to this unit')
        })}`}`
      });
    },
    mount(root) { const el = root.querySelector('#trace-q'); if (el && !traceQuery) el.focus(); }
  });

  MES.actions['trace-go'] = function () {
    const el = document.getElementById('trace-q');
    traceQuery = el ? el.value.trim() : '';
    App.render();
  };
  MES.actions['trace-q'] = function (el, e) { if (e.type === 'change') { traceQuery = el.value.trim(); App.render(); } };
  MES.actions['trace-set'] = function (el) { traceQuery = el.getAttribute('data-q'); App.render(); };
  MES.actions['trace-lot'] = function (el) {
    const r = MES.serial.traceFromLot(el.getAttribute('data-id'));
    if (!r) return H.err('Lot not found');
    H.drawer({
      title: 'Forward trace — lot ' + r.lot.code,
      subtitle: esc(r.lot.itemCode + ' · ' + U.fmtInt(r.lot.originalQty) + ' received'),
      body: `${H.kv([
        ['Item', `<span class="mono">${esc(r.lot.itemCode)}</span> ${esc(r.lot.itemName)}`],
        ['Supplier', esc(DB.label('suppliers', r.lot.supplierId))],
        ['Supplier lot', `<span class="mono">${esc(r.lot.supplierLot)}</span>`],
        ['Received', esc(U.fmtDateTime(r.lot.receivedAt))],
        ['Balance', U.fmtInt(r.lot.qty) + ' of ' + U.fmtInt(r.lot.originalQty)],
        ['Status', H.status(r.lot.status)]
      ])}
      <div class="stat-row mt16">
        <div class="mini-stat"><span class="v">${U.fmtInt(r.unitCount)}</span><span class="l">Units built</span></div>
        <div class="mini-stat"><span class="v">${U.fmtInt(r.wos.length)}</span><span class="l">Work orders</span></div>
        <div class="mini-stat"><span class="v">${U.fmtInt(r.cartons.length)}</span><span class="l">Cartons</span></div>
        <div class="mini-stat"><span class="v">${U.fmtInt(r.shipments.length)}</span><span class="l">Shipments</span></div>
      </div>
      ${r.shipments.length ? H.card({ title: 'Customers reached', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Shipment</th><th>Customer</th><th>Date</th><th class="num">Units</th></tr></thead><tbody>
        ${r.shipments.map((s) => `<tr><td class="mono">${esc(s.number)}</td><td>${esc(s.customerName)}</td>
          <td>${esc(U.fmtDate(s.shippedAt))}</td><td class="num">${U.fmtInt(s.units)}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${r.units.length ? H.card({ title: 'Affected units', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Serial</th><th>IMEI</th><th>Work order</th><th>Status</th></tr></thead><tbody>
        ${r.units.slice(0, 25).map((u) => `<tr><td class="mono xs">${esc(u.serialNo)}</td><td class="imei-block">${esc(u.imei || '—')}</td>
          <td class="mono xs">${esc(u.woNumber)}</td><td>${H.status(u.status)}</td></tr>`).join('')}</tbody></table>` }) : ''}`
    });
  };
  MES.actions['trace-recall'] = function (el) {
    const unit = DB.get('units', el.getAttribute('data-id'));
    const lotId = (unit.bomLotIds || [])[0];
    const scope = MES.serial.recallScope(lotId ? { lotId } : { model: unit.model });
    H.modal({
      title: 'Recall simulation',
      subtitle: lotId ? 'Scope defined by component lot ' + DB.label('lots', lotId, 'code') : 'Scope defined by model ' + unit.model,
      body: `<div class="stat-row mb12">
          <div class="mini-stat"><span class="v">${U.fmtInt(scope.units)}</span><span class="l">Units in scope</span></div>
          <div class="mini-stat"><span class="v">${U.fmtInt(scope.inPlant)}</span><span class="l">Still in plant</span></div>
          <div class="mini-stat"><span class="v" style="color:var(--danger)">${U.fmtInt(scope.shipped)}</span><span class="l">Already shipped</span></div>
          <div class="mini-stat"><span class="v">${U.fmtInt(scope.cartons)}</span><span class="l">Cartons</span></div>
        </div>
        ${H.kv([['Customers affected', scope.customers.length ? scope.customers.map((c) => H.badge(c, 'warn')).join(' ') : '<span class="subtle">none shipped</span>'],
          ['Estimated containment cost', U.fmtCr(scope.estimatedCost)],
          ['Sample serials', `<span class="mono xs">${scope.sampleSerials.join(', ')}</span>`]])}
        <p class="small muted mt12">Confirming raises a non-conformance covering the whole scope and places the affected stock on hold.</p>`,
      okText: 'Raise NCR and hold stock',
      onOk: () => {
        const r = E.try('ncr.create', {
          woId: unit.woId, defectCode: 'D-BAT-CAP', qtyAffected: scope.units, source: 'CUSTOMER',
          description: 'Recall scope from track & trace: ' + scope.units + ' units, ' + scope.shipped + ' already shipped.',
          containment: 'Affected lots placed on hold; customers notified: ' + (scope.customers.join(', ') || 'none')
        });
        if (r.ok) { H.ok('Raised ' + r.result.ncr.number, 'Containment recorded'); App.navigate('/quality/ncr?id=' + r.result.ncr.id); }
        else H.err('Failed', r.error.message);
      }
    });
  };

  /* ==================================================== PACKING / AGGREG == */
  App.register('/serial/packing', {
    title: 'Packing & aggregation',
    perm: 'serial.imei.view',
    render() {
      const cartons = U.sortBy(DB.all('cartons'), 'packedAt', 'desc');
      const pallets = U.sortBy(DB.all('pallets'), 'builtAt', 'desc');
      const loose = DB.all('units').filter((u) => !u.cartonId && (u.status === 'PACKED' || u.status === 'COMPLETE'));
      const openCartons = cartons.filter((c) => c.status === 'OPEN');

      return H.page({
        title: 'Packing & aggregation',
        subtitle: 'Unit → carton → pallet → shipment, each level carrying a GS1 SSCC',
        actions: RBAC.can('serial.pack.aggregate') && loose.length
          ? `<button class="btn primary sm" data-action="pack-new">${H.icon('box', 14)} Pack a carton</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Cartons built', value: U.fmtInt(cartons.length), icon: 'box' })}
          ${H.kpi({ label: 'Open cartons', value: U.fmtInt(openCartons.length), icon: 'layers', foot: '<span class="muted">below pack quantity</span>' })}
          ${H.kpi({ label: 'Pallets', value: U.fmtInt(pallets.length), icon: 'truck', foot: `<span class="muted">${U.fmtInt(U.sumBy(pallets, 'unitCount'))} units aggregated</span>` })}
          ${H.kpi({ label: 'Loose units', value: U.fmtInt(loose.length), icon: 'alert', foot: '<span class="muted">packed but not aggregated</span>' })}
        </div>

        <div class="grid g2">
          ${H.card({ title: 'Cartons', tight: true, body: MES.grid.create({
            id: 'g-cartons', rows: cartons, pageSize: 12, exportName: 'cartons',
            search: ['code', 'sscc', 'itemCode'], filters: [{ key: 'status', label: 'Status' }, { key: 'model', label: 'Model' }],
            columns: [
              { key: 'code', label: 'Carton', fmt: (r) => `<div class="mono b">${esc(r.code)}</div><div class="xs subtle mono">SSCC ${esc(r.sscc)}</div>` },
              { key: 'itemCode', label: 'Item', fmt: (r) => esc(r.itemCode) },
              { key: 'qty', label: 'Units', align: 'right', fmt: (r) => `${r.qty} / ${r.plannedQty}` },
              { key: 'weightKg', label: 'Weight', align: 'right', fmt: (r) => U.fmtNum(r.weightKg, 2) + ' kg' },
              { key: 'palletId', label: 'Pallet', fmt: (r) => r.palletId ? `<span class="mono xs">${esc(DB.label('pallets', r.palletId, 'code'))}</span>` : '—' },
              { key: 'packedAt', label: 'Packed', fmt: (r) => esc(U.fmtDateTime(r.packedAt)) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
            ],
            onRow: (r) => openCarton(r.id)
          }) })}
          ${H.card({ title: 'Pallets', tight: true, body: MES.grid.create({
            id: 'g-pallets', rows: pallets, pageSize: 12, exportName: 'pallets',
            search: ['code', 'sscc'], filters: [{ key: 'status', label: 'Status' }],
            columns: [
              { key: 'code', label: 'Pallet', fmt: (r) => `<div class="mono b">${esc(r.code)}</div><div class="xs subtle mono">SSCC ${esc(r.sscc)}</div>` },
              { key: 'cartonCount', label: 'Cartons', align: 'right' },
              { key: 'unitCount', label: 'Units', align: 'right', fmt: (r) => U.fmtInt(r.unitCount) },
              { key: 'weightKg', label: 'Weight', align: 'right', fmt: (r) => U.fmtNum(r.weightKg, 1) + ' kg' },
              { key: 'builtAt', label: 'Built', fmt: (r) => esc(U.fmtDateTime(r.builtAt)) },
              { key: 'shipmentId', label: 'Shipment', fmt: (r) => r.shipmentId ? esc(DB.label('shipments', r.shipmentId, 'number')) : '—' }
            ],
            onRow: (r) => openPallet(r.id)
          }) })}
        </div>

        ${H.card({ title: 'Label templates', subtitle: 'Every level of the hierarchy carries its own label specification', tight: true, cls: 'mt16',
          body: `<table class="tbl dense"><thead><tr><th>Template</th><th>Level</th><th>Size</th><th>Symbology</th><th>Content</th><th>Rev</th></tr></thead><tbody>
            ${DB.all('labelTemplates').map((t) => `<tr><td class="b">${esc(t.name)}</td><td>${H.badge(t.level, 'plain')}</td>
              <td class="mono xs">${esc(t.size)}</td><td>${esc(t.symbology)}</td>
              <td class="small muted">${esc(t.content)}</td><td>${esc(t.rev)}</td></tr>`).join('')}
          </tbody></table>` })}`
      });
    }
  });

  function openCarton(id) {
    const c = DB.get('cartons', id);
    const units = MES.serial.cartonContents(id);
    H.drawer({
      title: 'Carton ' + c.code, subtitle: 'SSCC ' + esc(c.sscc),
      body: H.kv([
        ['Item', `<span class="mono">${esc(c.itemCode)}</span>`], ['Model', esc(c.model)],
        ['Quantity', c.qty + ' of ' + c.plannedQty], ['Weight', U.fmtNum(c.weightKg, 3) + ' kg'],
        ['Work order', `<span class="mono">${esc(DB.label('workOrders', c.woId, 'number'))}</span>`],
        ['Packed', esc(U.fmtDateTime(c.packedAt)) + ' by ' + esc(DB.label('users', c.packedBy))],
        ['Pallet', c.palletId ? esc(DB.label('pallets', c.palletId, 'code')) : '—'],
        ['Status', H.status(c.status)]
      ]) + H.card({ title: 'Contents', tight: true, cls: 'mt12', body: units.length
        ? `<table class="tbl dense"><thead><tr><th>#</th><th>Serial</th><th>IMEI 1</th><th>IMEI 2</th></tr></thead><tbody>
          ${units.map((u, i) => `<tr><td class="subtle">${i + 1}</td><td class="mono xs">${esc(u.serialNo)}</td>
            <td class="imei-block">${esc(u.imei || '—')}</td><td class="imei-block">${esc(u.imei2 || '—')}</td></tr>`).join('')}</tbody></table>`
        : H.empty('No units aggregated') })
    });
  }
  function openPallet(id) {
    const p = DB.get('pallets', id);
    const cartons = MES.serial.palletContents(id);
    H.drawer({
      title: 'Pallet ' + p.code, subtitle: 'SSCC ' + esc(p.sscc),
      body: H.kv([['Cartons', String(p.cartonCount)], ['Units', U.fmtInt(p.unitCount)],
        ['Weight', U.fmtNum(p.weightKg, 1) + ' kg'], ['Built', esc(U.fmtDateTime(p.builtAt))],
        ['Shipment', p.shipmentId ? esc(DB.label('shipments', p.shipmentId, 'number')) : '—'], ['Status', H.status(p.status)]])
        + H.card({ title: 'Cartons on this pallet', tight: true, cls: 'mt12', body:
          `<table class="tbl dense"><thead><tr><th>Carton</th><th>SSCC</th><th>Item</th><th class="num">Units</th></tr></thead><tbody>
          ${cartons.map((c) => `<tr class="clickable"><td class="mono xs">${esc(c.code)}</td><td class="mono xs">${esc(c.sscc)}</td>
            <td>${esc(c.itemCode)}</td><td class="num">${c.qty}</td></tr>`).join('')}</tbody></table>` })
    });
  }

  MES.actions['pack-new'] = function () {
    const loose = DB.all('units').filter((u) => !u.cartonId && (u.status === 'PACKED' || u.status === 'COMPLETE'));
    const byWo = U.groupBy(loose, 'woNumber');
    const opts = Array.from(byWo).map(([wo, list]) => ({ value: list[0].woId, label: wo + ' — ' + list[0].itemCode + ' (' + list.length + ' loose units)' }));
    H.modal({
      title: 'Pack a carton',
      subtitle: 'Units are aggregated in scan order; the carton closes at the pack quantity',
      body: H.formGrid([
        H.field({ label: 'Work order', name: 'woId', type: 'select', options: opts }),
        H.field({ label: 'Units to pack', name: 'count', type: 'number', value: 20, min: 1 })
      ]),
      okText: 'Aggregate',
      onOk: (d) => {
        const units = loose.filter((u) => u.woId === d.woId).slice(0, Number(d.count));
        const r = E.try('pack.aggregate', { unitIds: units.map((u) => u.id), plannedQty: Number(d.count) });
        if (r.ok) { H.ok('Carton ' + r.result.carton.code, r.result.added + ' units aggregated'); App.refresh(); }
        else H.err('Failed', r.error.message);
      }
    });
  };

  /* ================================================== REGULATORY EXPORTS == */
  App.register('/serial/exports', {
    title: 'Regulatory exports',
    perm: 'serial.imei.view',
    render() {
      const jobs = U.sortBy(DB.all('exportJobs'), 'at', 'desc');
      const preview = MES.serial.icdrCsv(6);
      return H.page({
        title: 'Regulatory & customer exports',
        subtitle: 'DoT ICDR (Device Setu) IMEI upload, GS1 catalogue sync, GSMA TAC filings and customer serial files',
        actions: RBAC.can('serial.export.run')
          ? `<button class="btn primary sm" data-action="ser-export" data-type="ICDR_IMEI">${H.icon('upload', 14)} Run ICDR upload</button>
             <button class="btn sm" data-action="ser-export" data-type="GS1_CATALOGUE">GS1 catalogue</button>
             <button class="btn sm" data-action="ser-export" data-type="CUSTOMER_SERIAL">Customer serial file</button>` : '',
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Export jobs (90d)', value: U.fmtInt(jobs.length), icon: 'upload' })}
          ${H.kpi({ label: 'Records exported', value: U.fmtCompact(U.sumBy(jobs, 'records')), icon: 'file' })}
          ${H.kpi({ label: 'Failed jobs', value: U.fmtInt(jobs.filter((j) => j.status === 'FAILED').length), icon: 'alert' })}
          ${H.kpi({ label: 'IMEIs pending upload', value: U.fmtInt(DB.all('units').filter((u) => u.imei).length), icon: 'barcode' })}
        </div>

        <div class="grid g-2-1">
          ${H.card({ title: 'Export history', tight: true, body: MES.grid.create({
            id: 'g-exports', rows: jobs, pageSize: 15, exportName: 'export-jobs',
            search: ['fileName', 'destination'], filters: [{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }],
            columns: [
              { key: 'at', label: 'Run at', fmt: (r) => esc(U.fmtStamp(r.at)) },
              { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type.replace(/_/g, ' '), 'plain') },
              { key: 'fileName', label: 'File', fmt: (r) => `<span class="mono xs">${esc(r.fileName)}</span>` },
              { key: 'records', label: 'Records', align: 'right', fmt: (r) => U.fmtInt(r.records) },
              { key: 'sizeKb', label: 'Size', align: 'right', fmt: (r) => U.fmtInt(r.sizeKb) + ' KB' },
              { key: 'destination', label: 'Destination', fmt: (r) => esc(U.truncate(r.destination, 34)) },
              { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) },
              { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `<button class="btn sm ghost" data-action="exp-download" data-type="${esc(r.type)}">${H.icon('download', 13)}</button>` }
            ]
          }) })}
          ${H.card({
            title: 'ICDR payload preview',
            subtitle: 'Format accepted by the DoT Device Setu IMEI upload API',
            body: `<div class="doc-preview">${esc(preview)}</div>
              <div class="small muted mt8">Every manufactured IMEI must be reported before the device is sold in India. The MES reconciles the uploaded set against the consumed set on each run.</div>`
          })}
        </div>`
      });
    }
  });
  MES.actions['ser-export'] = function (el) {
    const type = el.getAttribute('data-type');
    const r = E.try('export.run', { type, destination: type === 'ICDR_IMEI' ? 'https://icdr.gov.in/devicesetu/api/imei' : 'Manual download' });
    if (r.ok) {
      H.ok('Export completed', U.fmtInt(r.result.job.records) + ' records → ' + r.result.job.fileName);
      if (type === 'ICDR_IMEI') U.download(r.result.job.fileName, MES.serial.icdrCsv(5000), 'text/csv');
      App.refresh();
    } else H.err('Export failed', r.error.message);
  };
  MES.actions['exp-download'] = function (el) {
    const type = el.getAttribute('data-type');
    U.download(type.toLowerCase() + '.csv', MES.serial.icdrCsv(2000), 'text/csv');
    H.ok('File downloaded');
  };
})(typeof window !== 'undefined' ? window : globalThis);

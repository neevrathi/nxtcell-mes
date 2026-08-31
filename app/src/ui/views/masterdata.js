/* ==========================================================================
 * Nxtcell MES — views/masterdata.js
 * Item master, multi-level bills of material, routings, resources, trading
 * partners and the quality master (defect / downtime / scrap catalogues, SOPs).
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* =========================================================== ITEMS ===== */
  App.register('/master/items', {
    title: 'Items',
    perm: 'master.item.view',
    render(ctx) {
      const items = DB.all('items');
      if (ctx.params.id) setTimeout(() => openItem(ctx.params.id), 0);
      return H.page({
        title: 'Item master',
        subtitle: `${U.fmtInt(items.length)} items — ${items.filter((i) => i.type === 'FG').length} finished goods, ${items.filter((i) => i.type === 'SFG').length} semi-finished, ${items.filter((i) => i.type === 'RM').length} raw materials`,
        actions: RBAC.can('master.item.edit') ? `<button class="btn primary sm" data-action="item-new">${H.icon('plus', 14)} New item</button>` : '',
        body: H.card({ tight: true, body: MES.grid.create({
          id: 'g-items', rows: items, pageSize: 25, exportName: 'item-master',
          search: ['code', 'name', 'description'],
          filters: [{ key: 'type', label: 'Type' }, { key: 'group', label: 'Group' }, { key: 'abc', label: 'ABC' }, { key: 'brand', label: 'Brand' }],
          columns: [
            { key: 'code', label: 'Code', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Description', fmt: (r) => `<div>${esc(U.truncate(r.name, 52))}</div>${r.description ? `<div class="xs subtle">${esc(U.truncate(r.description, 60))}</div>` : ''}` },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, r.type === 'FG' ? 'accent' : 'plain') },
            { key: 'group', label: 'Group', fmt: (r) => esc(r.group) },
            { key: 'uom', label: 'UoM', align: 'center' },
            { key: 'abc', label: 'ABC', align: 'center', fmt: (r) => H.badge(r.abc, r.abc === 'A' ? 'accent' : 'plain') },
            { key: 'stdCost', label: 'Std cost', align: 'right', fmt: (r) => U.fmtINR(r.stdCost, 2) },
            { key: 'mrp', label: 'MRP', align: 'right', fmt: (r) => r.mrp ? U.fmtINR(r.mrp) : '—' },
            { key: 'leadTimeDays', label: 'Lead', align: 'right', fmt: (r) => r.leadTimeDays + ' d' },
            { key: 'onHand', label: 'On hand', align: 'right', sortVal: (r) => MES.inventory.onHand(r.id), fmt: (r) => U.fmtInt(MES.inventory.onHand(r.id)) },
            { key: 'serialised', label: 'Serial', align: 'center', fmt: (r) => r.serialised ? H.icon('check', 14) : '' },
            { key: 'active', label: 'Status', fmt: (r) => r.active ? H.badge('Active', 'ok') : H.badge('Blocked', 'plain') }
          ],
          onRow: (r) => openItem(r.id)
        }) })
      });
    }
  });

  function openItem(id) {
    const it = DB.get('items', id);
    if (!it) return;
    const bom = DB.first('boms', { itemId: id });
    const bomLines = bom ? DB.by('bomLines', 'bomId', bom.id) : [];
    const rt = DB.first('routings', { itemId: id });
    const ops = rt ? U.sortBy(DB.by('routingOps', 'routingId', rt.id), 'seq') : [];
    const whereUsed = DB.all('bomLines').filter((l) => l.itemId === id);
    H.drawer({
      size: 'wide',
      title: it.code, subtitle: esc(it.name),
      footer: RBAC.can('master.item.edit') ? `<button class="btn" data-action="item-edit" data-id="${id}">${H.icon('edit', 14)} Edit</button>` : '',
      body: `<div class="grid g2">
        ${H.card({ title: 'Master data', body: H.kv([
          ['Type / group', esc(it.type + ' · ' + it.group)],
          ['Description', esc(it.description || it.name)],
          ['Brand / model', esc((it.brand || '—') + (it.model ? ' · ' + it.model : ''))],
          ['UoM', esc(it.uom)], ['ABC class', H.badge(it.abc, 'plain')],
          ['Standard cost', U.fmtINR(it.stdCost, 2)],
          ['MRP', it.mrp ? U.fmtINR(it.mrp) : '—'],
          ['FOB', it.fobUsd ? '$' + U.fmtNum(it.fobUsd, 2) : '—'],
          ['Lead time', it.leadTimeDays + ' days'],
          ['Safety stock', U.fmtInt(it.safetyStock)],
          ['MOQ', U.fmtInt(it.moq)],
          ['HSN', esc(it.hsn)]
        ]) })}
        ${H.card({ title: 'Compliance & control', body: H.kv([
          ['Serialised', it.serialised ? 'Yes — IMEI / serial captured' : 'No'],
          ['Lot controlled', it.lotControlled ? 'Yes' : 'No'],
          ['Inspection required', it.inspectionRequired ? 'Yes' : 'No'],
          ['RoHS', it.rohs ? 'Compliant' : '—'],
          ['Hazardous', it.hazardous ? H.badge('Lithium cell — UN38.3', 'warn') : 'No'],
          ['Shelf life', it.shelfLifeDays ? it.shelfLifeDays + ' days' : '—'],
          ['TAC', it.tac ? `<span class="mono">${esc(it.tac)}</span>` : '—'],
          ['BIS registration', it.bisRegNo ? `<span class="mono">${esc(it.bisRegNo)}</span>` : '—'],
          ['TEC MTCTE', it.tecMtcte ? `<span class="mono">${esc(it.tecMtcte)}</span>` : '—'],
          ['GTIN (EAN-13)', it.type === 'FG' ? `<span class="mono">${esc(MES.serial.gtin(it.code))}</span>` : '—'],
          ['Colours', (it.colors || []).map((c) => H.tag(c)).join(' ') || '—'],
          ['Pack quantity', it.packQty ? it.packQty + ' per carton' : '—']
        ]) })}
      </div>
      <div class="stat-row mt12 mb12">
        <div class="mini-stat"><span class="v">${U.fmtInt(MES.inventory.onHand(id))}</span><span class="l">On hand</span></div>
        <div class="mini-stat"><span class="v">${U.fmtInt(MES.inventory.available(id))}</span><span class="l">Available</span></div>
        <div class="mini-stat"><span class="v">${U.fmtInt(MES.inventory.lotsFor(id).length)}</span><span class="l">Lots</span></div>
        <div class="mini-stat"><span class="v">${U.fmtCr(MES.inventory.onHand(id) * it.stdCost)}</span><span class="l">Value</span></div>
      </div>
      ${bom ? H.card({ title: 'Bill of material ' + esc(bom.code), subtitle: `${bomLines.length} components · rev ${esc(bom.rev)} · ${esc(bom.status)}`, tight: true, body:
        `<table class="tbl dense"><thead><tr><th>Pos</th><th>Component</th><th class="num">Qty per</th><th>UoM</th><th class="num">Scrap %</th><th>Issue</th><th>Op</th></tr></thead><tbody>
        ${bomLines.map((l, i) => `<tr><td class="subtle">${(i + 1) * 10}</td>
          <td><span class="mono">${esc(l.itemCode)}</span> ${l.critical ? H.badge('Critical', 'warn') : ''}<div class="xs subtle">${esc(U.truncate(l.itemName, 40))}</div></td>
          <td class="num">${U.fmtNum(l.qtyPer, l.qtyPer < 1 ? 4 : 0)}</td><td>${esc(l.uom)}</td>
          <td class="num">${U.fmtNum(l.scrapPct, 2)}</td><td>${H.badge(l.issueMethod, 'plain')}</td>
          <td class="mono">${l.opSeq}</td></tr>`).join('')}</tbody></table>` }) : ''}
      ${ops.length ? H.card({ title: 'Routing ' + esc(rt.code), subtitle: `${ops.length} operations · standard rate ${U.fmtInt(rt.standardCph)} units/hour`, tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Seq</th><th>Operation</th><th>Work centre</th><th class="num">Setup</th><th class="num">Cycle</th><th class="num">Labour</th><th>Controls</th></tr></thead><tbody>
        ${ops.map((o) => `<tr><td class="mono">${o.seq}</td><td>${esc(o.name)}<div class="xs subtle mono">${esc(o.opCode)}</div></td>
          <td class="small">${esc(DB.label('workCenters', o.workCenterId))}</td>
          <td class="num">${o.setupMin} m</td><td class="num">${U.fmtNum(o.cycleSec, 2)} s</td>
          <td class="num">${U.fmtNum(o.labourStdSec, 1)} s</td>
          <td class="small">${[o.serialCapture ? 'serial' : '', o.isTest ? 'test' : '', o.isAuto ? 'auto' : '', o.inspectionCode || '', o.spcChar ? 'SPC' : ''].filter(Boolean).map((t) => H.tag(t)).join(' ')}</td></tr>`).join('')}
        </tbody></table>` }) : ''}
      ${whereUsed.length ? H.card({ title: 'Where used', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Parent item</th><th class="num">Qty per</th><th>BOM</th></tr></thead><tbody>
        ${whereUsed.slice(0, 20).map((l) => `<tr><td class="mono">${esc(DB.label('items', l.parentItemId, 'code'))}</td>
          <td class="num">${U.fmtNum(l.qtyPer, l.qtyPer < 1 ? 4 : 0)}</td><td class="xs">${esc(DB.label('boms', l.bomId, 'code'))}</td></tr>`).join('')}</tbody></table>` }) : ''}`
    });
  }

  MES.actions['item-new'] = function () { itemForm(null); };
  MES.actions['item-edit'] = function (el) { itemForm(el.getAttribute('data-id')); };
  function itemForm(id) {
    const it = id ? DB.get('items', id) : null;
    H.modal({
      title: it ? 'Edit ' + it.code : 'Create item',
      body: H.formGrid([
        H.field({ label: 'Code', name: 'code', value: it ? it.code : '', disabled: !!it }),
        H.field({ label: 'Type', name: 'type', type: 'select', value: it ? it.type : 'RM', options: ['FG', 'SFG', 'RM', 'PKG', 'CONS'].map((t) => ({ value: t, label: t })) }),
        H.field({ label: 'Description', name: 'name', value: it ? it.name : '' }),
        H.field({ label: 'Group', name: 'group', type: 'select', value: it ? it.group : 'RM-MECH', options: DB.all('itemGroups').map((g) => ({ value: g.code, label: g.code + ' — ' + g.name })) }),
        H.field({ label: 'UoM', name: 'uom', type: 'select', value: it ? it.uom : 'EA', options: DB.all('uoms').map((u) => ({ value: u.code, label: u.code + ' — ' + u.name })) }),
        H.field({ label: 'ABC', name: 'abc', type: 'select', value: it ? it.abc : 'C', options: ['A', 'B', 'C'].map((a) => ({ value: a, label: a })) }),
        H.field({ label: 'Standard cost (₹)', name: 'stdCost', type: 'number', step: '0.01', value: it ? it.stdCost : 0 }),
        H.field({ label: 'Lead time (days)', name: 'leadTimeDays', type: 'number', value: it ? it.leadTimeDays : 21 }),
        H.field({ label: 'Safety stock', name: 'safetyStock', type: 'number', value: it ? it.safetyStock : 0 }),
        H.field({ label: 'Inspection required', name: 'inspectionRequired', type: 'checkbox', value: it ? it.inspectionRequired : false, checkboxLabel: 'Incoming / in-process inspection' })
      ]),
      okText: it ? 'Save changes' : 'Create item',
      onOk: (d) => {
        const r = E.try('item.upsert', Object.assign({ id: id || undefined }, d, {
          stdCost: Number(d.stdCost), leadTimeDays: Number(d.leadTimeDays), safetyStock: Number(d.safetyStock)
        }));
        if (r.ok) { H.ok(r.result.created ? 'Item created' : 'Item updated', r.result.item.code); App.refresh(); }
        else H.err('Failed', r.error.message);
      }
    });
  }

  /* ============================================================= BOM ===== */
  App.register('/master/bom', {
    title: 'Bills of material',
    perm: 'master.bom.view',
    render() {
      const boms = DB.all('boms');
      return H.page({
        title: 'Bills of material',
        subtitle: `${boms.length} active structures across three levels — retail pack, assembled device and populated board`,
        body: `${H.card({ tight: true, body: MES.grid.create({
          id: 'g-bom', rows: boms, pageSize: 20, exportName: 'boms',
          search: ['code', 'itemCode'], filters: [{ key: 'kind', label: 'Level' }, { key: 'status', label: 'Status' }],
          columns: [
            { key: 'code', label: 'BOM', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'itemCode', label: 'Parent item', fmt: (r) => `<div class="mono">${esc(r.itemCode)}</div><div class="xs subtle">${esc(U.truncate(DB.label('items', r.itemId), 42))}</div>` },
            { key: 'kind', label: 'Level', fmt: (r) => H.badge(r.kind, 'plain') },
            { key: 'rev', label: 'Rev', align: 'center' },
            { key: 'lineCount', label: 'Components', align: 'right' },
            { key: 'cost', label: 'Rolled cost', align: 'right', sortVal: (r) => bomCost(r.id), fmt: (r) => U.fmtINR(bomCost(r.id), 2) },
            { key: 'approvedBy', label: 'Approved by', fmt: (r) => esc(DB.label('users', r.approvedBy)) },
            { key: 'validFrom', label: 'Valid from', fmt: (r) => esc(U.fmtDate(r.validFrom)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => openBom(r.id)
        }) })}`
      });
    }
  });
  function bomCost(bomId) {
    return U.sumBy(DB.by('bomLines', 'bomId', bomId), (l) => {
      const it = DB.get('items', l.itemId);
      return it ? it.stdCost * l.qtyPer * (1 + l.scrapPct / 100) : 0;
    });
  }
  function openBom(id) {
    const b = DB.get('boms', id);
    const lines = DB.by('bomLines', 'bomId', id);
    const total = bomCost(id);
    // explode one level down where the component itself has a BOM
    const tree = lines.map((l) => {
      const sub = DB.first('boms', { itemId: l.itemId });
      return { line: l, sub, subLines: sub ? DB.by('bomLines', 'bomId', sub.id) : [] };
    });
    H.drawer({
      size: 'wide',
      title: b.code, subtitle: esc(DB.label('items', b.itemId)),
      footer: RBAC.can('master.bom.approve') ? `<button class="btn primary" data-action="bom-approve" data-id="${id}">${H.icon('signature', 14)} Approve revision</button>` : '',
      body: `${H.kv([
        ['Parent item', `<span class="mono">${esc(b.itemCode)}</span>`],
        ['Level', esc(b.kind)], ['Revision', esc(b.rev)], ['Status', H.status(b.status)],
        ['Base quantity', b.baseQty + ' ' + esc(b.uom)],
        ['Approved', esc(DB.label('users', b.approvedBy)) + ' on ' + esc(U.fmtDate(b.approvedAt))],
        ['Valid from', esc(U.fmtDate(b.validFrom))],
        ['Rolled material cost', '<b>' + U.fmtINR(total, 2) + '</b>']
      ])}
      ${H.card({ title: 'Structure', tight: true, cls: 'mt12', body:
        `<table class="tbl dense"><thead><tr><th>Component</th><th class="num">Qty per</th><th class="num">Scrap</th><th class="num">Unit cost</th><th class="num">Extended</th><th>Issue</th></tr></thead><tbody>
        ${tree.map((t) => {
          const it = DB.get('items', t.line.itemId);
          const ext = it ? it.stdCost * t.line.qtyPer * (1 + t.line.scrapPct / 100) : 0;
          return `<tr><td><span class="mono b">${esc(t.line.itemCode)}</span>${t.sub ? ' ' + H.badge('sub-assembly', 'accent') : ''}
              <div class="xs subtle">${esc(U.truncate(t.line.itemName, 46))}</div></td>
            <td class="num">${U.fmtNum(t.line.qtyPer, t.line.qtyPer < 1 ? 4 : 0)}</td>
            <td class="num">${U.fmtNum(t.line.scrapPct, 2)}%</td>
            <td class="num">${it ? U.fmtINR(it.stdCost, 2) : '—'}</td>
            <td class="num">${U.fmtINR(ext, 2)}</td>
            <td>${H.badge(t.line.issueMethod, 'plain')}</td></tr>` +
            t.subLines.slice(0, 40).map((s) => `<tr style="opacity:.72"><td style="padding-left:26px">↳ <span class="mono">${esc(s.itemCode)}</span>
              <div class="xs subtle" style="padding-left:16px">${esc(U.truncate(s.itemName, 40))}</div></td>
              <td class="num">${U.fmtNum(s.qtyPer * t.line.qtyPer, 3)}</td><td class="num">${U.fmtNum(s.scrapPct, 2)}%</td>
              <td class="num">${U.fmtINR((DB.get('items', s.itemId) || {}).stdCost || 0, 2)}</td><td class="num"></td><td></td></tr>`).join('');
        }).join('')}
        </tbody><tfoot><tr><td colspan="4">Rolled material cost</td><td class="num">${U.fmtINR(total, 2)}</td><td></td></tr></tfoot></table>` })}`
    });
  }
  MES.actions['bom-approve'] = function (el) {
    const id = el.getAttribute('data-id');
    H.signature({
      meaning: 'Approval of engineering change to bill of material',
      onSign: (d) => { const r = E.try('bom.approve', { id }, { comment: d.comment }); if (r.ok) { H.ok('BOM approved and signed'); App.refresh(); } else H.err('Failed', r.error.message); }
    });
  };

  /* ========================================================== ROUTINGS === */
  App.register('/master/routings', {
    title: 'Routings',
    perm: 'master.routing.view',
    render() {
      const rts = DB.all('routings');
      return H.page({
        title: 'Routings',
        subtitle: `${rts.length} routings · ${DB.all('routingOps').length} operations defined`,
        body: H.card({ tight: true, body: MES.grid.create({
          id: 'g-rt', rows: rts, pageSize: 20, exportName: 'routings',
          search: ['code', 'itemCode'], filters: [{ key: 'status', label: 'Status' }],
          columns: [
            { key: 'code', label: 'Routing', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'itemCode', label: 'Item', fmt: (r) => `<div class="mono">${esc(r.itemCode)}</div><div class="xs subtle">${esc(U.truncate(DB.label('items', r.itemId), 42))}</div>` },
            { key: 'opCount', label: 'Operations', align: 'right' },
            { key: 'standardCph', label: 'Std rate', align: 'right', fmt: (r) => U.fmtInt(r.standardCph) + ' u/h' },
            { key: 'cycle', label: 'Takt', align: 'right', sortVal: (r) => 3600 / r.standardCph, fmt: (r) => U.fmtNum(3600 / r.standardCph, 2) + ' s' },
            { key: 'allowedLines', label: 'Lines', fmt: (r) => r.allowedLines.map((l) => H.tag(DB.label('lines', l, 'code'))).join(' ') },
            { key: 'totalMin', label: 'Std minutes / 1000', align: 'right', sortVal: (r) => 1000 / r.standardCph * 60, fmt: (r) => U.fmtInt(1000 / r.standardCph * 60) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ],
          onRow: (r) => {
            const ops = U.sortBy(DB.by('routingOps', 'routingId', r.id), 'seq');
            H.drawer({ size: 'wide', title: r.code, subtitle: esc(DB.label('items', r.itemId)),
              body: `${H.kv([['Item', `<span class="mono">${esc(r.itemCode)}</span>`], ['Standard rate', U.fmtInt(r.standardCph) + ' units/hour'],
                ['Allowed lines', r.allowedLines.map((l) => DB.label('lines', l)).join(', ')],
                ['Approved', esc(DB.label('users', r.approvedBy)) + ' on ' + esc(U.fmtDate(r.approvedAt))]])}
              ${H.card({ title: 'Operations', tight: true, cls: 'mt12', body:
                `<table class="tbl dense"><thead><tr><th>Seq</th><th>Operation</th><th>Work centre</th><th class="num">Setup</th><th class="num">Cycle</th><th class="num">Queue</th><th class="num">Yield</th><th>Controls</th></tr></thead><tbody>
                ${ops.map((o) => `<tr><td class="mono">${o.seq}</td><td><div class="b">${esc(o.name)}</div><div class="xs subtle mono">${esc(o.opCode)}</div></td>
                  <td class="small">${esc(DB.label('workCenters', o.workCenterId))}</td>
                  <td class="num">${o.setupMin} m</td><td class="num">${U.fmtNum(o.cycleSec, 2)} s</td>
                  <td class="num">${o.queueMin} m</td><td class="num">${U.fmtNum(o.yieldPct, 2)}%</td>
                  <td class="small">${[o.serialCapture ? 'serial' : '', o.isTest ? 'test' : '', o.isAuto ? 'auto' : '', o.inspectionCode || '', o.spcChar || ''].filter(Boolean).map((t) => H.tag(t)).join(' ')}</td>
                </tr>`).join('')}</tbody></table>` })}` });
          }
        }) })
      });
    }
  });

  /* ========================================================= RESOURCES === */
  App.register('/master/resources', {
    title: 'Lines & work centres',
    perm: 'master.resource.view',
    render() {
      const wcs = DB.all('workCenters');
      const lines = DB.all('lines');
      const stations = DB.all('stations');
      const tools = DB.all('tools');
      return H.page({
        title: 'Lines, work centres & tooling',
        subtitle: `${wcs.length} work centres · ${lines.length} lines · ${stations.length} stations · ${tools.length} tools and fixtures`,
        body: `<div class="grid g2">
          ${H.card({ title: 'Work centres', tight: true, body:
            `<table class="tbl dense"><thead><tr><th>Work centre</th><th>Type</th><th class="num">Crew</th><th class="num">Rate/h</th><th class="num">Efficiency</th></tr></thead><tbody>
            ${wcs.map((w) => `<tr><td><div class="b">${esc(w.name)}</div><div class="xs subtle">${esc(w.description)}</div></td>
              <td>${H.badge(w.type, 'plain')}</td><td class="num">${w.defaultCrewSize}</td>
              <td class="num">${U.fmtINR(w.costRatePerHour)}</td><td class="num">${U.fmtNum(w.efficiencyPct, 1)}%</td></tr>`).join('')}
          </tbody></table>` })}
          ${H.card({ title: 'Production lines', tight: true, body:
            `<table class="tbl dense"><thead><tr><th>Line</th><th>Shifts</th><th class="num">Crew</th><th class="num">Capacity/day</th><th>Status</th></tr></thead><tbody>
            ${lines.map((l) => `<tr class="clickable" data-nav="#/shopfloor?line=${l.id}"><td><div class="b">${esc(l.name)}</div><div class="xs subtle">${esc(l.note)}</div></td>
              <td>${l.shifts.map((s) => H.tag(s)).join(' ')}</td><td class="num">${l.crewSize}</td>
              <td class="num">${U.fmtInt(l.capacityPerDay)}</td><td>${H.status(l.status)}</td></tr>`).join('')}
          </tbody></table>` })}
        </div>
        ${H.card({ title: 'Stations', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-stations', rows: stations, pageSize: 15, exportName: 'stations',
          search: ['code', 'name', 'terminalIp'], filters: [{ key: 'lineId', label: 'Line', labelFn: (v) => DB.label('lines', v) }, { key: 'type', label: 'Type' }],
          columns: [
            { key: 'code', label: 'Station', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Name', fmt: (r) => esc(U.truncate(r.name, 46)) },
            { key: 'lineId', label: 'Line', fmt: (r) => esc(DB.label('lines', r.lineId, 'code')) },
            { key: 'seq', label: 'Seq', align: 'right' },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, 'plain') },
            { key: 'terminalIp', label: 'Terminal', fmt: (r) => `<span class="mono xs">${esc(r.terminalIp)}</span>` },
            { key: 'serialCapture', label: 'Serial', align: 'center', fmt: (r) => r.serialCapture ? H.icon('check', 14) : '' },
            { key: 'inspectionCode', label: 'Inspection', fmt: (r) => r.inspectionCode ? H.badge(r.inspectionCode, 'plain') : '—' },
            { key: 'spcChar', label: 'SPC', fmt: (r) => r.spcChar ? `<span class="mono xs">${esc(r.spcChar)}</span>` : '—' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ]
        }) })}
        ${H.card({ title: 'Tooling & fixtures', tight: true, cls: 'mt16', body: MES.grid.create({
          id: 'g-tools', rows: tools, pageSize: 15, exportName: 'tools',
          search: ['code', 'name'], filters: [{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }],
          columns: [
            { key: 'code', label: 'Tool', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Description', fmt: (r) => esc(U.truncate(r.name, 46)) },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, 'plain') },
            { key: 'life', label: 'Life used', sortVal: (r) => r.lifeUsed / r.lifeLimit, fmt: (r) => `<div style="width:130px"><div class="row" style="gap:8px">
                ${H.progress(r.lifeUsed / r.lifeLimit, r.lifeUsed / r.lifeLimit > 0.9 ? 'var(--danger)' : r.lifeUsed / r.lifeLimit > 0.75 ? 'var(--warn)' : 'var(--ok)')}
                <span class="mono xs">${U.fmtPct(r.lifeUsed / r.lifeLimit, 0)}</span></div>
                <div class="xs subtle">${U.fmtCompact(r.lifeUsed)} / ${U.fmtCompact(r.lifeLimit)} ${esc(r.lifeUnit)}</div></div>` },
            { key: 'calibrationDueAt', label: 'Calibration due', fmt: (r) => `<span style="${r.calibrationDueAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.calibrationDueAt))}</span>` },
            { key: 'location', label: 'Location' },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ]
        }) })}`
      });
    }
  });

  /* ========================================================== PARTNERS === */
  let partnerTab = 'suppliers';
  App.register('/master/partners', {
    title: 'Suppliers & customers',
    perm: 'master.item.view',
    render() {
      const sup = DB.all('suppliers'), cus = DB.all('customers');
      const body = partnerTab === 'suppliers'
        ? H.card({ tight: true, body: MES.grid.create({
          id: 'g-sup', rows: sup, pageSize: 20, exportName: 'suppliers',
          search: ['name', 'location', 'scope'], filters: [{ key: 'grade', label: 'Grade' }, { key: 'currency', label: 'Currency' }],
          columns: [
            { key: 'name', label: 'Supplier', fmt: (r) => `<div class="b">${esc(r.name)}</div><div class="xs subtle">${esc(r.scope)}</div>` },
            { key: 'location', label: 'Location' },
            { key: 'grade', label: 'Grade', align: 'center', fmt: (r) => H.badge(r.grade, r.grade === 'A' ? 'ok' : 'plain') },
            { key: 'incoterm', label: 'Incoterm' },
            { key: 'paymentTerms', label: 'Payment terms' },
            { key: 'leadTimeDays', label: 'Lead', align: 'right', fmt: (r) => r.leadTimeDays + ' d' },
            { key: 'otdPct', label: 'OTD', align: 'right', fmt: (r) => U.fmtNum(r.otdPct, 1) + '%' },
            { key: 'qualityPpm', label: 'ppm', align: 'right', fmt: (r) => U.fmtInt(r.qualityPpm) },
            { key: 'auditScore', label: 'Audit', align: 'right', fmt: (r) => U.fmtNum(r.auditScore, 1) },
            { key: 'isoCerts', label: 'Certifications', fmt: (r) => r.isoCerts.map((c) => H.tag(c)).join(' ') }
          ]
        }) })
        : H.card({ tight: true, body: MES.grid.create({
          id: 'g-cus', rows: cus, pageSize: 20, exportName: 'customers',
          search: ['name', 'location'], filters: [{ key: 'channel', label: 'Channel' }, { key: 'tier', label: 'Tier' }],
          columns: [
            { key: 'name', label: 'Customer', fmt: (r) => `<div class="b">${esc(r.name)}</div><div class="xs subtle">${esc(r.location)}</div>` },
            { key: 'channel', label: 'Channel', fmt: (r) => H.badge(r.channel, r.channel === 'EXPORT' ? 'violet' : 'plain') },
            { key: 'tier', label: 'Tier', align: 'center', fmt: (r) => H.badge(r.tier, r.tier === 'A' ? 'ok' : 'plain') },
            { key: 'paymentTermsDays', label: 'Terms', align: 'right', fmt: (r) => r.paymentTermsDays + ' d' },
            { key: 'creditLimit', label: 'Credit limit', align: 'right', fmt: (r) => U.fmtCr(r.creditLimit) },
            { key: 'incoterm', label: 'Incoterm' },
            { key: 'requiresSerialFile', label: 'Serial file', align: 'center', fmt: (r) => r.requiresSerialFile ? H.icon('check', 14) : '' },
            { key: 'orders', label: 'Open orders', align: 'right', sortVal: (r) => DB.all('salesOrders').filter((s) => s.customerId === r.id && s.status !== 'SHIPPED').length, fmt: (r) => DB.all('salesOrders').filter((s) => s.customerId === r.id && s.status !== 'SHIPPED').length },
            { key: 'gstin', label: 'GSTIN', fmt: (r) => r.gstin ? `<span class="mono xs">${esc(r.gstin)}</span>` : '—' }
          ]
        }) });
      return H.page({
        title: 'Trading partners',
        subtitle: `${sup.length} suppliers · ${cus.length} customers`,
        tabs: H.tabs([{ key: 'suppliers', label: 'Suppliers', count: sup.length }, { key: 'customers', label: 'Customers', count: cus.length }], partnerTab, 'partner-tab'),
        body
      });
    }
  });
  MES.actions['partner-tab'] = (el) => { partnerTab = el.getAttribute('data-tab'); App.render(); };

  /* ===================================================== QUALITY MASTER == */
  let qmTab = 'defects';
  App.register('/master/quality', {
    title: 'Quality master',
    perm: 'qual.insp.view',
    render() {
      const tabs = [
        { key: 'defects', label: 'Defect codes', count: DB.all('defectCodes').length },
        { key: 'downtime', label: 'Downtime reasons', count: DB.all('downtimeReasons').length },
        { key: 'scrap', label: 'Scrap reasons', count: DB.all('scrapReasons').length },
        { key: 'chars', label: 'Characteristics', count: DB.all('inspectionChars').length },
        { key: 'sops', label: 'SOPs', count: DB.all('sops').length },
        { key: 'skills', label: 'Skills matrix', count: DB.all('skills').length }
      ];
      let body = '';
      if (qmTab === 'defects') {
        body = MES.grid.create({
          id: 'g-def', rows: DB.all('defectCodes'), pageSize: 25, exportName: 'defect-codes',
          search: ['code', 'name'], filters: [{ key: 'category', label: 'Category' }, { key: 'severity', label: 'Severity' }],
          columns: [
            { key: 'code', label: 'Code', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Description' },
            { key: 'category', label: 'Category', fmt: (r) => H.badge(r.category, 'plain') },
            { key: 'severity', label: 'Severity', fmt: (r) => H.status(r.severity) },
            { key: 'opCode', label: 'Detected at', fmt: (r) => `<span class="mono xs">${esc(r.opCode)}</span>` },
            { key: 'reworkable', label: 'Reworkable', align: 'center', fmt: (r) => r.reworkable ? H.icon('check', 14) : H.icon('x', 14) },
            { key: 'targetPpm', label: 'Target ppm', align: 'right', fmt: (r) => U.fmtInt(r.targetPpm) },
            { key: 'observed', label: 'Observed (90d)', align: 'right', sortVal: (r) => U.sumBy(DB.all('unitDefects').filter((d) => d.defectCode === r.code), (d) => d.qty || 1), fmt: (r) => U.fmtInt(U.sumBy(DB.all('unitDefects').filter((d) => d.defectCode === r.code), (d) => d.qty || 1)) }
          ]
        });
      } else if (qmTab === 'downtime') {
        body = MES.grid.create({
          id: 'g-dtr', rows: DB.all('downtimeReasons'), pageSize: 25, exportName: 'downtime-reasons',
          columns: [
            { key: 'code', label: 'Code', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Reason' },
            { key: 'type', label: 'Type', fmt: (r) => H.badge(r.type, r.type === 'PLANNED' ? 'plain' : 'warn') },
            { key: 'category', label: 'Category' },
            { key: 'countsAgainstOee', label: 'Counts against OEE', align: 'center', fmt: (r) => r.countsAgainstOee ? H.icon('check', 14) : '' },
            { key: 'requiresComment', label: 'Comment required', align: 'center', fmt: (r) => r.requiresComment ? H.icon('check', 14) : '' },
            { key: 'minutes', label: 'Minutes (30d)', align: 'right', sortVal: (r) => U.sumBy(DB.all('downtimeEvents').filter((d) => d.reasonCode === r.code && d.startAt > Date.now() - 30 * 86400000), 'minutes'), fmt: (r) => U.fmtInt(U.sumBy(DB.all('downtimeEvents').filter((d) => d.reasonCode === r.code && d.startAt > Date.now() - 30 * 86400000), 'minutes')) }
          ]
        });
      } else if (qmTab === 'scrap') {
        body = MES.grid.create({
          id: 'g-scr', rows: DB.all('scrapReasons'), pageSize: 25, exportName: 'scrap-reasons',
          columns: [
            { key: 'code', label: 'Code', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Reason' },
            { key: 'category', label: 'Category', fmt: (r) => H.badge(r.category, 'plain') },
            { key: 'requiresApproval', label: 'Approval required', align: 'center', fmt: (r) => r.requiresApproval ? H.icon('check', 14) : '' }
          ]
        });
      } else if (qmTab === 'chars') {
        body = MES.grid.create({
          id: 'g-chars', rows: DB.all('inspectionChars'), pageSize: 25, exportName: 'characteristics',
          filters: [{ key: 'kind', label: 'Kind' }],
          columns: [
            { key: 'code', label: 'Code', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'name', label: 'Characteristic' },
            { key: 'kind', label: 'Kind', fmt: (r) => H.badge(r.kind, r.kind === 'VARIABLE' ? 'accent' : 'plain') },
            { key: 'target', label: 'Target', align: 'right', fmt: (r) => r.target != null ? U.fmtNum(r.target, 2) + ' ' + esc(r.uom || '') : '—' },
            { key: 'lsl', label: 'LSL', align: 'right', fmt: (r) => r.lsl != null ? U.fmtNum(r.lsl, 2) : '—' },
            { key: 'usl', label: 'USL', align: 'right', fmt: (r) => r.usl != null ? U.fmtNum(r.usl, 2) : '—' },
            { key: 'opCode', label: 'Operation', fmt: (r) => `<span class="mono xs">${esc(r.opCode)}</span>` },
            { key: 'gaugeRRPct', label: 'Gauge R&R', align: 'right', fmt: (r) => U.fmtNum(r.gaugeRRPct, 1) + '%' },
            { key: 'cpkTarget', label: 'Cpk target', align: 'right', fmt: (r) => U.fmtNum(r.cpkTarget, 2) },
            { key: 'spcEnabled', label: 'SPC', align: 'center', fmt: (r) => r.spcEnabled ? H.icon('check', 14) : '' }
          ]
        });
      } else if (qmTab === 'sops') {
        body = MES.grid.create({
          id: 'g-sops', rows: DB.all('sops'), pageSize: 25, exportName: 'sops',
          search: ['code', 'title'], filters: [{ key: 'area', label: 'Area' }],
          columns: [
            { key: 'code', label: 'Document', fmt: (r) => `<span class="mono b">${esc(r.code)}</span>` },
            { key: 'title', label: 'Title' },
            { key: 'area', label: 'Area', fmt: (r) => H.badge(r.area, 'plain') },
            { key: 'rev', label: 'Rev', align: 'center' },
            { key: 'pages', label: 'Pages', align: 'right' },
            { key: 'effectiveFrom', label: 'Effective', fmt: (r) => esc(U.fmtDate(r.effectiveFrom)) },
            { key: 'nextReviewAt', label: 'Next review', fmt: (r) => `<span style="${r.nextReviewAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(r.nextReviewAt))}</span>` },
            { key: 'owner', label: 'Owner', fmt: (r) => esc(DB.label('users', r.owner)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ]
        });
      } else {
        const users = DB.all('users').filter((u) => u.isOperator || u.roles.indexOf('SUPERVISOR') >= 0);
        const skills = DB.all('skills');
        body = `<div class="tbl-wrap"><table class="tbl dense"><thead><tr><th>Operator</th>${skills.map((s) => `<th class="mid" title="${esc(s.name)}">${esc(s.code)}</th>`).join('')}</tr></thead><tbody>
          ${users.slice(0, 40).map((u) => `<tr><td class="b">${esc(u.name)}<div class="xs subtle">Shift ${esc(u.shiftCode)}</div></td>
            ${skills.map((s) => {
              const os = DB.all('operatorSkills').find((x) => x.userId === u.id && x.skillId === s.id);
              if (!os) return '<td class="mid subtle">—</td>';
              const expired = os.expiresAt < Date.now();
              const col = expired ? 'var(--danger)' : os.level === 'EXPERT' ? 'var(--ok)' : os.level === 'QUALIFIED' ? 'var(--accent)' : 'var(--warn)';
              return `<td class="mid" title="${esc(os.level)} — expires ${esc(U.fmtDate(os.expiresAt))}"><span class="dot-led" style="background:${col}"></span></td>`;
            }).join('')}</tr>`).join('')}
        </tbody></table></div>
        <div class="row wrap mt12" style="gap:14px;font-size:11.5px;color:var(--fg-muted)">
          <span class="row" style="gap:5px"><i class="dot-led" style="background:var(--ok)"></i>Expert</span>
          <span class="row" style="gap:5px"><i class="dot-led" style="background:var(--accent)"></i>Qualified</span>
          <span class="row" style="gap:5px"><i class="dot-led" style="background:var(--warn)"></i>Trainee</span>
          <span class="row" style="gap:5px"><i class="dot-led" style="background:var(--danger)"></i>Certification expired</span>
        </div>`;
      }
      return H.page({
        title: 'Quality master data',
        subtitle: 'The catalogues every shop-floor transaction references',
        tabs: H.tabs(tabs, qmTab, 'qm-tab'),
        body: H.card({ tight: qmTab !== 'skills', body })
      });
    }
  });
  MES.actions['qm-tab'] = (el) => { qmTab = el.getAttribute('data-tab'); App.render(); };
})(typeof window !== 'undefined' ? window : globalThis);

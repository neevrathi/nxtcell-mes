/* ==========================================================================
 * Nxtcell MES — domain/commands.js
 * Every write operation the application can perform, registered on the command
 * bus with its permission, audit description and (where required) electronic
 * signature. Handlers are deterministic — they use ctx.at, never Date.now() —
 * so the journal replays to exactly the same state.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util, E = MES.engine, INV = MES.inventory;
  const reg = E.register;

  function req(cond, msg) { if (!cond) { const e = new Error(msg); e.code = 'VALIDATION'; throw e; } }
  function ret(entity, entityId, before, after) {
    return { __entity: entity, __entityId: entityId, __before: before, __after: after };
  }
  function snap(obj, fields) {
    const o = {}; for (const f of fields) o[f] = obj[f]; return o;
  }

  /* ====================================================== WORK ORDERS ===== */
  reg('wo.create', {
    perm: 'plan.wo.create', entity: 'workOrders',
    describe: (p, r) => `Created work order ${r.wo.number} — ${r.wo.itemCode} × ${U.fmtInt(r.wo.qty)}`,
    fn(p, ctx) {
      const item = DB.get('items', p.itemId) || DB.first('items', { code: p.itemCode });
      req(item, 'Item not found');
      const rt = DB.first('routings', { itemId: item.id });
      req(rt, 'No active routing for ' + item.code);
      const lineId = p.lineId || rt.allowedLines[0];
      const line = DB.get('lines', lineId);
      req(line, 'Line not found');
      req(p.qty > 0, 'Quantity must be greater than zero');
      const number = DB.nextNumber('WO', { date: ctx.at });
      const id = 'WO-N' + U.pad(DB.count('workOrders') + 1, 5);
      const start = p.plannedStart || ctx.at + 3600000;
      const wo = DB.insert('workOrders', {
        id, number, itemId: item.id, itemCode: item.code, itemName: item.name,
        model: item.model, brand: item.brand, colorVariant: p.color || (item.colors || [])[0] || null,
        type: item.type === 'FG' ? 'PACK' : item.code.indexOf('PCBA') >= 0 ? 'SMT' : 'ASSEMBLY',
        qty: p.qty, goodQty: 0, scrapQty: 0, reworkQty: 0, uom: item.uom,
        plantId: line.plantId, lineId, workCenterId: line.workCenterId,
        routingId: rt.id, bomId: (DB.first('boms', { itemId: item.id }) || {}).id || null,
        status: 'PLANNED', priority: p.priority || 'NORMAL',
        plannedStart: start, plannedEnd: start + (p.qty / rt.standardCph) * 3600000,
        actualStart: null, actualEnd: null,
        createdAt: ctx.at, createdBy: ctx.userId, releasedAt: null, releasedBy: null,
        closedAt: null, supervisorId: p.supervisorId || ctx.userId,
        soId: p.soId || null, parentWoId: null, sourceWoId: null,
        cph: rt.standardCph, currentOpSeq: null, notes: p.notes || '',
        holdId: null, imeiAllocationId: null, materialStatus: 'UNCHECKED',
        dayOffset: Math.round((start - DB.epoch) / 86400000)
      });
      for (const op of U.sortBy(DB.where('routingOps', { routingId: rt.id }), 'seq')) {
        DB.insert('workOrderOps', {
          id: 'WOO-N' + U.pad(DB.count('workOrderOps') + 1, 6), woId: id, woNumber: number,
          seq: op.seq, opCode: op.opCode, name: op.name, workCenterId: op.workCenterId, lineId,
          stationId: 'ST-' + lineId.replace('LN-', '') + '-' + U.pad(op.seq, 3),
          plannedQty: p.qty, goodQty: 0, scrapQty: 0, reworkQty: 0, status: 'PENDING',
          setupMin: op.setupMin, cycleSec: op.cycleSec,
          plannedMin: U.round(op.setupMin + (op.cycleSec * p.qty) / 60, 1), actualMin: 0,
          startedAt: null, finishedAt: null, serialCapture: op.serialCapture,
          isTest: op.isTest, isAuto: op.isAuto, inspectionCode: op.inspectionCode,
          spcChar: op.spcChar, operatorId: null, milestone: op.milestone, plantId: line.plantId
        });
      }
      return Object.assign(ret('workOrders', id, null, snap(wo, ['number', 'itemCode', 'qty', 'status'])), { wo });
    }
  });

  reg('wo.release', {
    perm: 'plan.wo.release', entity: 'workOrders',
    describe: (p, r) => `Released ${r.wo.number} to ${DB.label('lines', r.wo.lineId)}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(MES.planning.canTransition(wo.status, 'RELEASED'), `Cannot release from status ${wo.status}`);
      const check = INV.checkWorkOrder(wo.id);
      if (check && !check.ok && !p.force) {
        const e = new Error(`Material shortage on ${check.shortCount} component(s). Release with override to proceed.`);
        e.code = 'MATERIAL_SHORT'; e.detail = check; throw e;
      }
      const before = snap(wo, ['status']);
      wo.status = 'RELEASED'; wo.releasedAt = ctx.at; wo.releasedBy = ctx.userId;
      wo.materialStatus = check && check.ok ? 'OK' : 'SHORT_OVERRIDE';
      if (wo.type === 'ASSEMBLY' && !wo.imeiAllocationId) {
        const pool = DB.first('imeiPools', { model: wo.model });
        if (pool) {
          const a = DB.insert('imeiAllocations', {
            id: 'IMA-N' + U.pad(DB.count('imeiAllocations') + 1, 5), poolId: pool.id,
            tac: pool.tac, model: wo.model, woId: wo.id,
            qty: wo.qty * (pool.dualSim ? 2 : 1), serialStart: pool.allocated,
            serialEnd: pool.allocated + wo.qty * (pool.dualSim ? 2 : 1) - 1,
            allocatedAt: ctx.at, allocatedBy: ctx.userId, consumed: 0, voided: 0, status: 'ALLOCATED'
          });
          pool.allocated += a.qty; wo.imeiAllocationId = a.id;
        }
      }
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo });
    }
  });

  reg('wo.start', {
    perm: 'exec.confirm.post', entity: 'workOrders',
    describe: (p, r) => `Started production on ${r.wo.number}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(wo.status === 'RELEASED', 'Only a released order can be started');
      const before = snap(wo, ['status']);
      wo.status = 'IN_PROGRESS'; wo.actualStart = ctx.at;
      const ops = MES.execution.opsFor(wo.id);
      if (ops.length) { ops[0].status = 'RUNNING'; ops[0].startedAt = ctx.at; wo.currentOpSeq = ops[0].seq; }
      const line = DB.get('lines', wo.lineId);
      if (line) { line.status = 'RUNNING'; line.currentWoId = wo.id; line.currentItemId = wo.itemId; line.taktSec = U.round(3600 / wo.cph, 2); }
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo });
    }
  });

  reg('wo.hold', {
    perm: 'exec.hold.apply', entity: 'workOrders',
    describe: (p, r) => `Placed ${r.wo.number} on hold — ${p.reason}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(p.reason, 'A reason is required');
      const before = snap(wo, ['status']);
      const hold = DB.insert('holds', {
        id: 'HLD-N' + U.pad(DB.count('holds') + 1, 4), refType: 'WO', refId: wo.id,
        itemId: wo.itemId, itemCode: wo.itemCode, qty: wo.qty - wo.goodQty,
        reason: p.reason, raisedAt: ctx.at, raisedBy: ctx.userId,
        status: 'ACTIVE', releasedAt: null, releasedBy: null, ncrId: p.ncrId || null,
        plantId: wo.plantId
      });
      wo.status = 'ON_HOLD'; wo.holdId = hold.id;
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo, hold });
    }
  });

  reg('wo.resume', {
    perm: 'exec.hold.release', sign: 'hold.release', entity: 'workOrders',
    describe: (p, r) => `Released hold on ${r.wo.number}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(wo.status === 'ON_HOLD', 'Order is not on hold');
      const before = snap(wo, ['status']);
      if (wo.holdId) {
        const h = DB.get('holds', wo.holdId);
        if (h) { h.status = 'RELEASED'; h.releasedAt = ctx.at; h.releasedBy = ctx.userId; }
      }
      wo.status = wo.goodQty > 0 ? 'IN_PROGRESS' : 'RELEASED'; wo.holdId = null;
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo });
    }
  });

  reg('wo.close', {
    perm: 'plan.wo.close', sign: 'wo.close', entity: 'workOrders',
    describe: (p, r) => `Technically closed ${r.wo.number} — ${U.fmtInt(r.wo.goodQty)} good / ${U.fmtInt(r.wo.scrapQty)} scrap`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(['COMPLETED', 'IN_PROGRESS'].indexOf(wo.status) >= 0, 'Only a completed or running order can be closed');
      const before = snap(wo, ['status']);
      wo.status = 'CLOSED'; wo.closedAt = ctx.at; if (!wo.actualEnd) wo.actualEnd = ctx.at;
      const line = DB.get('lines', wo.lineId);
      if (line && line.currentWoId === wo.id) { line.status = 'IDLE'; line.currentWoId = null; line.currentItemId = null; }
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo });
    }
  });

  reg('wo.cancel', {
    perm: 'plan.wo.close', entity: 'workOrders',
    describe: (p, r) => `Cancelled ${r.wo.number} — ${p.reason || 'no reason given'}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(['PLANNED', 'FIRM_PLANNED', 'RELEASED', 'ON_HOLD'].indexOf(wo.status) >= 0, 'Cannot cancel a running or closed order');
      const before = snap(wo, ['status']);
      wo.status = 'CANCELLED'; wo.notes = (wo.notes ? wo.notes + ' · ' : '') + 'Cancelled: ' + (p.reason || '');
      DB.invalidate('workOrders');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['status'])), { wo });
    }
  });

  reg('wo.priority', {
    perm: 'plan.wo.create', entity: 'workOrders',
    describe: (p, r) => `Changed priority of ${r.wo.number} to ${p.priority}`,
    fn(p) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      const before = snap(wo, ['priority']); wo.priority = p.priority;
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['priority'])), { wo });
    }
  });

  reg('wo.reassign', {
    perm: 'plan.schedule.edit', entity: 'workOrders',
    describe: (p, r) => `Moved ${r.wo.number} to ${DB.label('lines', p.lineId)}`,
    fn(p) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      req(['PLANNED', 'FIRM_PLANNED', 'RELEASED'].indexOf(wo.status) >= 0, 'Only an unstarted order can be moved');
      const line = DB.get('lines', p.lineId); req(line, 'Line not found');
      const before = snap(wo, ['lineId']);
      wo.lineId = p.lineId; wo.workCenterId = line.workCenterId; wo.plantId = line.plantId;
      for (const op of MES.execution.opsFor(wo.id)) {
        op.lineId = p.lineId;
        op.stationId = 'ST-' + p.lineId.replace('LN-', '') + '-' + U.pad(op.seq, 3);
      }
      DB.invalidate('workOrders'); DB.invalidate('workOrderOps');
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['lineId'])), { wo });
    }
  });

  reg('wo.reschedule', {
    perm: 'plan.schedule.edit', entity: 'workOrders',
    describe: (p, r) => `Rescheduled ${r.wo.number} to ${U.fmtDateTime(p.plannedStart)}`,
    fn(p) {
      const wo = DB.get('workOrders', p.id); req(wo, 'Work order not found');
      const before = snap(wo, ['plannedStart', 'plannedEnd']);
      wo.plannedStart = p.plannedStart;
      wo.plannedEnd = p.plannedStart + (wo.qty / wo.cph) * 3600000;
      wo.dayOffset = Math.round((wo.plannedStart - DB.epoch) / 86400000);
      return Object.assign(ret('workOrders', wo.id, before, snap(wo, ['plannedStart'])), { wo });
    }
  });

  /* ======================================================= EXECUTION ====== */
  reg('op.confirm', {
    perm: 'exec.confirm.post', entity: 'workOrderOps',
    describe: (p, r) => `Confirmed ${U.fmtInt(p.goodQty)} good at ${r.op.opCode} on ${r.wo.number}`,
    fn(p, ctx) {
      const op = DB.get('workOrderOps', p.woOpId); req(op, 'Operation not found');
      const wo = DB.get('workOrders', op.woId); req(wo, 'Work order not found');
      req(wo.status === 'IN_PROGRESS' || wo.status === 'RELEASED', 'Work order is not running');
      const good = Number(p.goodQty) || 0, scrap = Number(p.scrapQty) || 0, rework = Number(p.reworkQty) || 0;
      req(good + scrap + rework > 0, 'Nothing to confirm');
      const before = snap(op, ['goodQty', 'scrapQty', 'status']);
      if (wo.status === 'RELEASED') { wo.status = 'IN_PROGRESS'; wo.actualStart = ctx.at; }
      if (!op.startedAt) op.startedAt = ctx.at;
      op.goodQty += good; op.scrapQty += scrap; op.reworkQty += rework;
      op.status = op.goodQty >= op.plannedQty ? 'CONFIRMED' : 'RUNNING';
      if (op.status === 'CONFIRMED') op.finishedAt = ctx.at;
      op.actualMin = U.round(op.actualMin + (Number(p.durationMin) || (op.cycleSec * good) / 60), 1);
      wo.currentOpSeq = op.seq;

      const cfm = DB.insert('confirmations', {
        id: 'CFM-N' + U.pad(DB.count('confirmations') + 1, 7), woId: wo.id, woNumber: wo.number,
        woOpId: op.id, seq: op.seq, opCode: op.opCode, lineId: op.lineId, stationId: op.stationId,
        at: ctx.at, shift: MES.execution.shiftOf(ctx.at),
        goodQty: good, scrapQty: scrap, reworkQty: rework,
        durationMin: Number(p.durationMin) || U.round((op.cycleSec * good) / 60, 1),
        operatorId: p.operatorId || ctx.userId,
        operatorName: (DB.get('users', p.operatorId || ctx.userId) || {}).name || 'Operator',
        itemId: wo.itemId, itemCode: wo.itemCode, plantId: wo.plantId,
        source: p.source || 'TERMINAL', reversed: false, note: p.note || '',
        scrapReason: p.scrapReason || null, defectCode: p.defectCode || null
      });

      // milestone operation drives the order's headline quantity
      if (op.milestone) {
        wo.goodQty += good; wo.scrapQty += scrap; wo.reworkQty += rework;
        if (wo.goodQty >= wo.qty) {
          wo.status = 'COMPLETED'; wo.actualEnd = ctx.at;
          const line = DB.get('lines', wo.lineId);
          if (line && line.currentWoId === wo.id) { line.status = 'IDLE'; line.currentWoId = null; }
        }
      }
      // backflush components
      if (DB.first('settings', { key: 'mes.backflush' }).value && wo.bomId) {
        for (const bl of DB.by('bomLines', 'bomId', wo.bomId)) {
          if (bl.issueMethod !== 'BACKFLUSH') continue;
          const need = Math.ceil(good * bl.qtyPer * (1 + bl.scrapPct / 100));
          const lot = DB.by('lots', 'itemId', bl.itemId).filter((l) => l.status === 'AVAILABLE' && l.qty > 0)[0];
          if (lot) { lot.qty = Math.max(0, lot.qty - need); }
        }
        DB.invalidate('lots');
      }
      DB.invalidate('confirmations'); DB.invalidate('workOrders');
      return Object.assign(ret('workOrderOps', op.id, before, snap(op, ['goodQty', 'scrapQty', 'status'])), { op, wo, cfm });
    }
  });

  reg('op.reverse', {
    perm: 'exec.confirm.reverse', entity: 'confirmations',
    describe: (p, r) => `Reversed confirmation of ${U.fmtInt(r.cfm.goodQty)} on ${r.cfm.woNumber} (${p.reason || 'no reason'})`,
    fn(p, ctx) {
      const cfm = DB.get('confirmations', p.id); req(cfm, 'Confirmation not found');
      req(!cfm.reversed, 'Already reversed');
      const op = DB.get('workOrderOps', cfm.woOpId);
      const wo = DB.get('workOrders', cfm.woId);
      cfm.reversed = true; cfm.reversedAt = ctx.at; cfm.reversedBy = ctx.userId; cfm.reversalReason = p.reason || '';
      if (op) { op.goodQty -= cfm.goodQty; op.scrapQty -= cfm.scrapQty; op.reworkQty -= cfm.reworkQty; op.status = 'RUNNING'; }
      if (op && op.milestone && wo) { wo.goodQty -= cfm.goodQty; wo.scrapQty -= cfm.scrapQty; wo.reworkQty -= cfm.reworkQty; if (wo.status === 'COMPLETED') wo.status = 'IN_PROGRESS'; }
      DB.invalidate('confirmations');
      return Object.assign(ret('confirmations', cfm.id, { reversed: false }, { reversed: true }), { cfm });
    }
  });

  reg('downtime.post', {
    perm: 'exec.downtime.post', entity: 'downtimeEvents',
    describe: (p, r) => `Recorded ${U.fmtInt(r.evt.minutes)} min downtime on ${DB.label('lines', r.evt.lineId)} — ${r.evt.reasonName}`,
    fn(p, ctx) {
      const reason = DB.first('downtimeReasons', { code: p.reasonCode }); req(reason, 'Unknown downtime reason');
      const line = DB.get('lines', p.lineId); req(line, 'Line not found');
      req(p.minutes > 0, 'Duration must be positive');
      const evt = DB.insert('downtimeEvents', {
        id: 'DT-N' + U.pad(DB.count('downtimeEvents') + 1, 6), lineId: p.lineId, plantId: line.plantId,
        workCenterId: line.workCenterId, stationId: p.stationId || null, assetId: p.assetId || null,
        reasonCode: reason.code, reasonName: reason.name, type: reason.type, category: reason.category,
        startAt: p.startAt || ctx.at - p.minutes * 60000, endAt: p.endAt || ctx.at,
        minutes: p.minutes, shift: MES.execution.shiftOf(ctx.at),
        woId: line.currentWoId, reportedBy: ctx.userId, resolvedBy: null,
        comment: p.comment || '', maintOrderId: null
      });
      if (reason.category === 'BREAKDOWN') line.status = 'DOWN';
      DB.invalidate('downtimeEvents');
      return Object.assign(ret('downtimeEvents', evt.id, null, snap(evt, ['reasonCode', 'minutes'])), { evt });
    }
  });

  reg('andon.raise', {
    perm: 'exec.andon.raise', entity: 'andonCalls',
    describe: (p, r) => `Raised ${r.call.type} andon on ${DB.label('lines', r.call.lineId)}`,
    fn(p, ctx) {
      const line = DB.get('lines', p.lineId); req(line, 'Line not found');
      const call = DB.insert('andonCalls', {
        id: 'AND-N' + U.pad(DB.count('andonCalls') + 1, 6), lineId: p.lineId, plantId: line.plantId,
        stationId: p.stationId || null, type: p.type || 'OTHER', at: ctx.at,
        shift: MES.execution.shiftOf(ctx.at), raisedBy: ctx.userId,
        acknowledgedAt: null, acknowledgedBy: null, resolvedAt: null,
        responseMin: null, resolutionMin: null, status: 'RAISED',
        severity: p.severity || 'MEDIUM', message: p.message || '', woId: line.currentWoId
      });
      line.andonState = call.severity === 'HIGH' ? 'RED' : 'AMBER';
      DB.invalidate('andonCalls');
      MES.engine.notifyUser({
        at: ctx.at, kind: call.severity === 'HIGH' ? 'error' : 'warn',
        title: 'Andon — ' + line.name, body: call.message || call.type, link: '#/shopfloor/andon', priority: 'high'
      });
      return Object.assign(ret('andonCalls', call.id, null, snap(call, ['type', 'status'])), { call });
    }
  });

  reg('andon.ack', {
    perm: 'exec.andon.close', entity: 'andonCalls',
    describe: (p, r) => `Acknowledged andon ${r.call.id}`,
    fn(p, ctx) {
      const call = DB.get('andonCalls', p.id); req(call, 'Call not found');
      req(call.status === 'RAISED', 'Call already acknowledged');
      call.status = 'ACKNOWLEDGED'; call.acknowledgedAt = ctx.at; call.acknowledgedBy = ctx.userId;
      call.responseMin = U.round((ctx.at - call.at) / 60000, 1);
      return Object.assign(ret('andonCalls', call.id, { status: 'RAISED' }, { status: 'ACKNOWLEDGED' }), { call });
    }
  });

  reg('andon.resolve', {
    perm: 'exec.andon.close', entity: 'andonCalls',
    describe: (p, r) => `Resolved andon ${r.call.id} in ${U.fmtInt(r.call.resolutionMin)} min`,
    fn(p, ctx) {
      const call = DB.get('andonCalls', p.id); req(call, 'Call not found');
      req(call.status !== 'RESOLVED', 'Call already resolved');
      if (!call.acknowledgedAt) { call.acknowledgedAt = ctx.at; call.acknowledgedBy = ctx.userId; call.responseMin = U.round((ctx.at - call.at) / 60000, 1); }
      call.status = 'RESOLVED'; call.resolvedAt = ctx.at;
      call.resolutionMin = U.round((ctx.at - call.at) / 60000, 1);
      call.resolution = p.resolution || '';
      const others = DB.by('andonCalls', 'lineId', call.lineId).filter((a) => a.status !== 'RESOLVED');
      const line = DB.get('lines', call.lineId);
      if (line && !others.length) line.andonState = line.status === 'RUNNING' ? 'GREEN' : 'GREY';
      DB.invalidate('andonCalls');
      return Object.assign(ret('andonCalls', call.id, null, { status: 'RESOLVED' }), { call });
    }
  });

  reg('station.login', {
    perm: 'exec.terminal.use', entity: 'stations', transient: true,
    describe: (p, r) => `Signed in to ${r.station.name}`,
    fn(p, ctx) {
      const st = DB.get('stations', p.stationId); req(st, 'Station not found');
      st.currentOperatorId = p.operatorId || ctx.userId;
      st.status = 'RUNNING'; st.lastHeartbeat = ctx.at;
      return Object.assign(ret('stations', st.id, null, { operator: st.currentOperatorId }), { station: st });
    }
  });

  /* ==================================================== UNIT / TERMINAL === */
  reg('unit.scan', {
    perm: 'exec.terminal.use', transient: true, noAudit: true,
    fn(p) {
      const unit = MES.serial.unitByAny(p.key);
      return { unit, found: !!unit };
    }
  });

  reg('unit.record', {
    perm: 'exec.terminal.use', entity: 'units',
    describe: (p, r) => `${p.result === 'PASS' ? 'Passed' : 'Failed'} ${r.unit.serialNo} at ${p.opCode}`,
    fn(p, ctx) {
      const unit = DB.get('units', p.unitId); req(unit, 'Unit not found');
      const wo = DB.get('workOrders', unit.woId);
      const before = snap(unit, ['status', 'currentOpSeq', 'testResult']);
      const ev = DB.insert('unitEvents', {
        id: 'UEV-N' + U.pad(DB.count('unitEvents') + 1, 7), unitId: unit.id,
        serialNo: unit.serialNo, imei: unit.imei, woId: unit.woId,
        seq: p.seq, opCode: p.opCode, opName: p.opName || p.opCode,
        stationId: p.stationId, lineId: unit.lineId, at: ctx.at,
        shift: MES.execution.shiftOf(ctx.at), result: p.result,
        operatorId: ctx.userId, cycleSec: p.cycleSec || null,
        measurements: p.measurements || [], note: p.note || ''
      });
      unit.currentOpSeq = p.seq;
      if (p.result === 'FAIL') {
        unit.status = p.scrap ? 'SCRAP' : 'REWORK';
        unit.testResult = 'FAIL';
        const dc = DB.first('defectCodes', { code: p.defectCode });
        DB.insert('unitDefects', {
          id: 'UDF-N' + U.pad(DB.count('unitDefects') + 1, 6), unitId: unit.id, serialNo: unit.serialNo,
          woId: unit.woId, opCode: p.opCode, seq: p.seq, at: ctx.at,
          defectCode: p.defectCode, defectName: dc ? dc.name : p.defectCode,
          category: dc ? dc.category : '', severity: dc ? dc.severity : 'MAJOR',
          lineId: unit.lineId, plantId: unit.plantId, detectedBy: ctx.userId,
          disposition: p.scrap ? 'SCRAP' : 'REWORK', scrapReason: p.scrapReason || null,
          ncrId: null, closed: false
        });
      } else {
        const ops = wo ? MES.execution.opsFor(wo.id) : [];
        const last = ops.length ? ops[ops.length - 1].seq : p.seq;
        unit.status = p.seq >= last ? (wo && wo.type === 'PACK' ? 'PACKED' : 'COMPLETE') : 'WIP';
        if (unit.status !== 'WIP') unit.completedAt = ctx.at;
      }
      DB.invalidate('units'); DB.invalidate('unitEvents'); DB.invalidate('unitDefects');
      return Object.assign(ret('units', unit.id, before, snap(unit, ['status', 'currentOpSeq'])), { unit, ev });
    }
  });

  reg('unit.create', {
    perm: 'exec.terminal.use', entity: 'units',
    describe: (p, r) => `Started unit ${r.unit.serialNo} on ${r.unit.woNumber}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.woId); req(wo, 'Work order not found');
      const n = DB.count('units') + 1;
      const pool = DB.first('imeiPools', { model: wo.model });
      const alloc = wo.imeiAllocationId ? DB.get('imeiAllocations', wo.imeiAllocationId) : null;
      const idx = DB.all('units').filter((u) => u.woId === wo.id).length;
      const imei = alloc ? MES.serial.buildImei(alloc.tac, alloc.serialStart + idx * (pool && pool.dualSim ? 2 : 1)) : null;
      const imei2 = alloc && pool && pool.dualSim ? MES.serial.buildImei(alloc.tac, alloc.serialStart + idx * 2 + 1) : null;
      const unit = DB.insert('units', {
        id: 'UNT-N' + U.pad(n, 7), serialNo: 'NX' + U.pad(9000000 + n, 8),
        imei, imei2, itemId: wo.itemId, itemCode: wo.itemCode, model: wo.model, brand: wo.brand,
        color: wo.colorVariant, woId: wo.id, woNumber: wo.number, lineId: wo.lineId, plantId: wo.plantId,
        status: 'WIP', currentOpSeq: 0, startedAt: ctx.at, completedAt: null,
        cartonId: null, palletId: null, shipmentId: null,
        firmware: (DB.get('testPrograms', 'TP-' + wo.model) || {}).firmware || null,
        testResult: null, reworkCount: 0, bomLotIds: []
      });
      const bom = wo.bomId ? DB.get('boms', wo.bomId) : null;
      if (bom) {
        for (const bl of DB.by('bomLines', 'bomId', bom.id).slice(0, 6)) {
          const lot = DB.by('lots', 'itemId', bl.itemId)[0];
          if (lot) unit.bomLotIds.push(lot.id);
        }
      }
      DB.invalidate('units');
      return Object.assign(ret('units', unit.id, null, { serialNo: unit.serialNo }), { unit });
    }
  });

  reg('unit.rework', {
    perm: 'exec.confirm.post', entity: 'units',
    describe: (p, r) => `Sent ${r.unit.serialNo} to the repair cell`,
    fn(p, ctx) {
      const unit = DB.get('units', p.unitId); req(unit, 'Unit not found');
      const before = snap(unit, ['status']);
      unit.status = 'REWORK'; unit.reworkCount = (unit.reworkCount || 0) + 1;
      DB.invalidate('units');
      return Object.assign(ret('units', unit.id, before, snap(unit, ['status'])), { unit });
    }
  });

  /* ==================================================== SERIALISATION ===== */
  reg('imei.allocate', {
    perm: 'serial.imei.allocate', entity: 'imeiAllocations',
    describe: (p, r) => `Allocated ${U.fmtInt(r.alloc.qty)} IMEIs from TAC ${r.alloc.tac} to ${DB.label('workOrders', p.woId, 'number')}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.woId); req(wo, 'Work order not found');
      const pool = DB.first('imeiPools', { model: wo.model }); req(pool, 'No IMEI pool for model ' + wo.model);
      const qty = (p.qty || wo.qty) * (pool.dualSim ? 2 : 1);
      req(pool.allocated + qty <= pool.capacity, 'TAC block exhausted');
      const alloc = DB.insert('imeiAllocations', {
        id: 'IMA-N' + U.pad(DB.count('imeiAllocations') + 1, 5), poolId: pool.id, tac: pool.tac,
        model: wo.model, woId: wo.id, qty, serialStart: pool.allocated,
        serialEnd: pool.allocated + qty - 1, allocatedAt: ctx.at, allocatedBy: ctx.userId,
        consumed: 0, voided: 0, status: 'ALLOCATED'
      });
      pool.allocated += qty; wo.imeiAllocationId = alloc.id;
      DB.invalidate('imeiAllocations');
      return Object.assign(ret('imeiAllocations', alloc.id, null, snap(alloc, ['tac', 'qty'])), { alloc, pool });
    }
  });

  reg('imei.void', {
    perm: 'serial.imei.void', sign: 'imei.void', entity: 'imeiAllocations',
    describe: (p) => `Voided ${U.fmtInt(p.qty)} IMEIs — ${p.reason}`,
    fn(p, ctx) {
      const alloc = DB.get('imeiAllocations', p.allocationId); req(alloc, 'Allocation not found');
      req(p.qty > 0 && p.qty <= alloc.qty - alloc.consumed - alloc.voided, 'Quantity exceeds unconsumed block');
      req(p.reason, 'A reason is required');
      alloc.voided += p.qty;
      const pool = DB.get('imeiPools', alloc.poolId); if (pool) pool.voided += p.qty;
      alloc.voidReason = p.reason; alloc.voidedAt = ctx.at;
      return Object.assign(ret('imeiAllocations', alloc.id, null, { voided: alloc.voided }), { alloc });
    }
  });

  reg('pack.aggregate', {
    perm: 'serial.pack.aggregate', entity: 'cartons',
    describe: (p, r) => `Aggregated ${r.added} unit(s) into carton ${r.carton.code}`,
    fn(p, ctx) {
      let carton = p.cartonId ? DB.get('cartons', p.cartonId) : null;
      const units = (p.unitIds || []).map((id) => DB.get('units', id)).filter(Boolean);
      req(units.length, 'No units to aggregate');
      const wo = DB.get('workOrders', units[0].woId);
      if (!carton) {
        const n = DB.count('cartons') + 1;
        carton = DB.insert('cartons', {
          id: 'CTN-N' + U.pad(n, 6), code: 'CTN-N' + U.pad(n, 6), sscc: MES.serial.sscc(n),
          woId: wo ? wo.id : null, itemId: units[0].itemId, itemCode: units[0].itemCode,
          model: units[0].model, qty: 0, plannedQty: p.plannedQty || 20, status: 'OPEN',
          packedAt: ctx.at, packedBy: ctx.userId, lineId: units[0].lineId, plantId: units[0].plantId,
          weightKg: 0, palletId: null, shipmentId: null, locationId: null
        });
      }
      let added = 0;
      for (const u of units) {
        if (u.cartonId) continue;
        u.cartonId = carton.id; carton.qty++; added++;
        DB.insert('aggregations', {
          id: 'AGG-N' + U.pad(DB.count('aggregations') + 1, 7), parentType: 'CARTON', parentId: carton.id,
          childType: 'UNIT', childId: u.id, childSerial: u.serialNo, childImei: u.imei,
          at: ctx.at, by: ctx.userId, voided: false
        });
      }
      if (carton.qty >= carton.plannedQty) carton.status = 'CLOSED';
      DB.invalidate('units'); DB.invalidate('cartons');
      return Object.assign(ret('cartons', carton.id, null, { qty: carton.qty }), { carton, added });
    }
  });

  reg('pack.palletise', {
    perm: 'serial.pack.aggregate', entity: 'pallets',
    describe: (p, r) => `Added ${r.added} carton(s) to pallet ${r.pallet.code}`,
    fn(p, ctx) {
      let pallet = p.palletId ? DB.get('pallets', p.palletId) : null;
      const cartons = (p.cartonIds || []).map((id) => DB.get('cartons', id)).filter(Boolean);
      req(cartons.length, 'No cartons selected');
      if (!pallet) {
        const n = DB.count('pallets') + 1;
        pallet = DB.insert('pallets', {
          id: 'PLT-N' + U.pad(n, 5), code: 'PLT-N' + U.pad(n, 5), sscc: MES.serial.sscc(900000 + n),
          plantId: cartons[0].plantId, status: 'OPEN', builtAt: ctx.at, builtBy: ctx.userId,
          cartonCount: 0, unitCount: 0, weightKg: 0, shipmentId: null, locationId: null
        });
      }
      let added = 0;
      for (const c of cartons) {
        if (c.palletId) continue;
        c.palletId = pallet.id; pallet.cartonCount++; pallet.unitCount += c.qty;
        pallet.weightKg = U.round(pallet.weightKg + (c.weightKg || 0), 2); added++;
        DB.insert('aggregations', {
          id: 'AGG-N' + U.pad(DB.count('aggregations') + 1, 7), parentType: 'PALLET', parentId: pallet.id,
          childType: 'CARTON', childId: c.id, childSerial: c.code, childImei: null,
          at: ctx.at, by: ctx.userId, voided: false
        });
      }
      DB.invalidate('cartons'); DB.invalidate('pallets');
      return Object.assign(ret('pallets', pallet.id, null, { cartonCount: pallet.cartonCount }), { pallet, added });
    }
  });

  reg('export.run', {
    perm: 'serial.export.run', entity: 'exportJobs',
    describe: (p, r) => `Ran ${p.type} export — ${U.fmtInt(r.job.records)} records`,
    fn(p, ctx) {
      const records = p.type === 'ICDR_IMEI' ? DB.all('units').filter((u) => u.imei).length
        : p.type === 'GS1_CATALOGUE' ? DB.all('items').filter((i) => i.type === 'FG').length
          : DB.all('units').length;
      const job = DB.insert('exportJobs', {
        id: 'EXP-N' + U.pad(DB.count('exportJobs') + 1, 5), type: p.type, at: ctx.at,
        status: 'COMPLETED', records, fileName: p.type.toLowerCase() + '_' + U.dayKey(ctx.at) + '.csv',
        sizeKb: Math.max(1, Math.round(records * 0.12)), destination: p.destination || 'Manual download',
        requestedBy: ctx.userId, checksum: U.hashStr(p.type + ctx.at).toString(16)
      });
      return Object.assign(ret('exportJobs', job.id, null, { type: p.type, records }), { job });
    }
  });

  /* ======================================================== MATERIALS ===== */
  reg('stock.issue', {
    perm: 'mat.issue.post', entity: 'stockMoves',
    describe: (p, r) => `Issued ${U.fmtInt(p.qty)} of ${r.lot.itemCode} to ${DB.label('workOrders', p.woId, 'number')}`,
    fn(p, ctx) {
      const lot = DB.get('lots', p.lotId); req(lot, 'Lot not found');
      req(p.qty > 0 && p.qty <= lot.qty, 'Quantity exceeds lot balance');
      lot.qty -= p.qty;
      const mv = DB.insert('stockMoves', {
        id: 'SM-N' + U.pad(DB.count('stockMoves') + 1, 7), at: ctx.at, type: 'ISSUE',
        itemId: lot.itemId, lotId: lot.id, qty: p.qty,
        fromWh: lot.warehouseId, fromLoc: lot.locationId, toWh: 'WH-NOI-WIP', toLoc: null,
        refType: 'WO', refId: p.woId, userId: ctx.userId, plantId: lot.plantId, note: p.note || ''
      });
      DB.insert('issues', {
        id: 'ISS-N' + U.pad(DB.count('issues') + 1, 6), woId: p.woId,
        woNumber: DB.label('workOrders', p.woId, 'number'), itemId: lot.itemId,
        itemCode: lot.itemCode, lotId: lot.id, qty: p.qty, at: ctx.at, method: 'PICK',
        issuedBy: ctx.userId, fromWh: lot.warehouseId, toWh: 'WH-NOI-WIP', plantId: lot.plantId
      });
      DB.invalidate('lots');
      return Object.assign(ret('stockMoves', mv.id, null, { qty: p.qty }), { mv, lot });
    }
  });

  reg('stock.transfer', {
    perm: 'mat.stock.move', entity: 'stockMoves',
    describe: (p, r) => `Transferred ${U.fmtInt(p.qty)} of ${r.lot.itemCode} to ${DB.label('warehouses', p.toWh)}`,
    fn(p, ctx) {
      const lot = DB.get('lots', p.lotId); req(lot, 'Lot not found');
      req(p.qty > 0 && p.qty <= lot.qty, 'Quantity exceeds lot balance');
      const mv = DB.insert('stockMoves', {
        id: 'SM-N' + U.pad(DB.count('stockMoves') + 1, 7), at: ctx.at, type: 'TRANSFER',
        itemId: lot.itemId, lotId: lot.id, qty: p.qty, fromWh: lot.warehouseId, fromLoc: lot.locationId,
        toWh: p.toWh, toLoc: p.toLoc || null, refType: 'MANUAL', refId: null,
        userId: ctx.userId, plantId: lot.plantId, note: p.note || ''
      });
      if (p.qty === lot.qty) { lot.warehouseId = p.toWh; lot.locationId = p.toLoc || lot.locationId; lot.plantId = (DB.get('warehouses', p.toWh) || lot).plantId; }
      else {
        lot.qty -= p.qty;
        DB.insert('lots', Object.assign({}, lot, {
          id: 'LOT-N' + U.pad(DB.count('lots') + 1, 6), qty: p.qty,
          warehouseId: p.toWh, locationId: p.toLoc || null,
          plantId: (DB.get('warehouses', p.toWh) || lot).plantId
        }));
      }
      DB.invalidate('lots');
      return Object.assign(ret('stockMoves', mv.id, null, { qty: p.qty }), { mv, lot });
    }
  });

  reg('stock.adjust', {
    perm: 'mat.count.post', entity: 'lots',
    describe: (p, r) => `Adjusted lot ${r.lot.code} from ${U.fmtInt(r.before.qty)} to ${U.fmtInt(p.qty)} — ${p.reason}`,
    fn(p, ctx) {
      const lot = DB.get('lots', p.lotId); req(lot, 'Lot not found');
      req(p.reason, 'A reason is required');
      const before = snap(lot, ['qty']);
      const delta = p.qty - lot.qty;
      lot.qty = p.qty;
      DB.insert('stockMoves', {
        id: 'SM-N' + U.pad(DB.count('stockMoves') + 1, 7), at: ctx.at, type: 'ADJUST',
        itemId: lot.itemId, lotId: lot.id, qty: delta, fromWh: lot.warehouseId, toWh: lot.warehouseId,
        refType: 'ADJUSTMENT', refId: null, userId: ctx.userId, plantId: lot.plantId, note: p.reason
      });
      DB.invalidate('lots');
      return Object.assign(ret('lots', lot.id, before, snap(lot, ['qty'])), { lot, before });
    }
  });

  reg('lot.hold', {
    perm: 'exec.hold.apply', entity: 'lots',
    describe: (p, r) => `Placed lot ${r.lot.code} on hold — ${p.reason}`,
    fn(p, ctx) {
      const lot = DB.get('lots', p.lotId); req(lot, 'Lot not found');
      req(p.reason, 'A reason is required');
      const before = snap(lot, ['status']);
      lot.status = 'HOLD'; lot.holdReason = p.reason;
      const hold = DB.insert('holds', {
        id: 'HLD-N' + U.pad(DB.count('holds') + 1, 4), refType: 'LOT', refId: lot.id,
        itemId: lot.itemId, itemCode: lot.itemCode, qty: lot.qty, reason: p.reason,
        raisedAt: ctx.at, raisedBy: ctx.userId, status: 'ACTIVE',
        releasedAt: null, releasedBy: null, ncrId: p.ncrId || null, plantId: lot.plantId
      });
      DB.invalidate('lots');
      return Object.assign(ret('lots', lot.id, before, snap(lot, ['status'])), { lot, hold });
    }
  });

  reg('lot.release', {
    perm: 'qual.release.lot', sign: 'lot.release', entity: 'lots',
    describe: (p, r) => `Released lot ${r.lot.code} to available stock`,
    fn(p, ctx) {
      const lot = DB.get('lots', p.lotId); req(lot, 'Lot not found');
      req(lot.status !== 'AVAILABLE', 'Lot is already available');
      const before = snap(lot, ['status']);
      lot.status = 'AVAILABLE'; lot.holdReason = null;
      for (const h of DB.all('holds').filter((x) => x.refType === 'LOT' && x.refId === lot.id && x.status === 'ACTIVE')) {
        h.status = 'RELEASED'; h.releasedAt = ctx.at; h.releasedBy = ctx.userId;
      }
      DB.invalidate('lots');
      return Object.assign(ret('lots', lot.id, before, snap(lot, ['status'])), { lot });
    }
  });

  reg('count.post', {
    perm: 'mat.count.post', entity: 'cycleCounts',
    describe: (p, r) => `Posted cycle count ${r.count.number} — ${U.fmtPctRaw(r.count.accuracyPct)} accuracy`,
    fn(p, ctx) {
      const c = DB.get('cycleCounts', p.id); req(c, 'Count not found');
      req(c.status !== 'POSTED', 'Count already posted');
      const before = snap(c, ['status']);
      for (const l of DB.by('cycleCountLines', 'countId', c.id)) {
        const lot = DB.get('lots', l.lotId);
        if (lot && l.variance !== 0) {
          lot.qty = l.countedQty;
          DB.insert('stockMoves', {
            id: 'SM-N' + U.pad(DB.count('stockMoves') + 1, 7), at: ctx.at, type: 'ADJUST',
            itemId: lot.itemId, lotId: lot.id, qty: l.variance, fromWh: lot.warehouseId, toWh: lot.warehouseId,
            refType: 'CYCLE_COUNT', refId: c.id, userId: ctx.userId, plantId: lot.plantId,
            note: 'Cycle count variance'
          });
        }
      }
      c.status = 'POSTED'; c.approvedBy = ctx.userId;
      DB.invalidate('lots');
      return Object.assign(ret('cycleCounts', c.id, before, snap(c, ['status'])), { count: c });
    }
  });

  /* ========================================================== QUALITY ===== */
  reg('insp.record', {
    perm: 'qual.insp.record', entity: 'inspections',
    describe: (p, r) => `Recorded ${r.insp.planCode} inspection on ${r.insp.woNumber} — ${r.insp.verdict}`,
    fn(p, ctx) {
      const wo = DB.get('workOrders', p.woId); req(wo, 'Work order not found');
      const plan = DB.get('inspectionPlans', 'IP-' + p.planCode); req(plan, 'Inspection plan not found');
      const lotSize = p.lotSize || wo.goodQty || wo.qty;
      const ap = MES.aql.plan(lotSize);
      const majors = Number(p.majorDefects) || 0, minors = Number(p.minorDefects) || 0, crit = Number(p.criticalDefects) || 0;
      const verdict = crit > 0 || majors > ap.acMajor || minors > ap.acMinor ? 'REJECT' : 'ACCEPT';
      const n = DB.count('inspections') + 1;
      const insp = DB.insert('inspections', {
        id: 'INSP-N' + U.pad(n, 6), number: DB.nextNumber('INSP', { date: ctx.at }),
        planId: plan.id, planCode: plan.code, stage: plan.stage, mode: plan.mode,
        woId: wo.id, woNumber: wo.number, itemId: wo.itemId, itemCode: wo.itemCode,
        lineId: wo.lineId, plantId: wo.plantId, lotSize,
        sampleSize: plan.mode === 'AQL' ? ap.sample : lotSize, codeLetter: ap.code,
        acMajor: ap.acMajor, acMinor: ap.acMinor,
        majorDefects: majors, minorDefects: minors, criticalDefects: crit,
        verdict, at: ctx.at, inspectorId: ctx.userId, status: 'CLOSED', ncrId: null,
        remarks: p.remarks || ''
      });
      for (const r of (p.results || [])) {
        const ch = DB.get('inspectionChars', 'IC-' + r.charCode);
        DB.insert('inspectionResults', {
          id: 'IR-N' + U.pad(DB.count('inspectionResults') + 1, 6), inspectionId: insp.id,
          charCode: r.charCode, charName: ch ? ch.name : r.charCode, kind: ch ? ch.kind : 'ATTRIBUTE',
          value: r.value == null ? null : Number(r.value), uom: ch ? ch.uom : '',
          lsl: ch ? ch.lsl : null, usl: ch ? ch.usl : null,
          verdict: r.verdict || (ch && ch.kind === 'VARIABLE' && r.value != null
            ? (Number(r.value) >= ch.lsl && Number(r.value) <= ch.usl ? 'PASS' : 'FAIL') : 'PASS'),
          at: ctx.at, inspectorId: ctx.userId
        });
      }
      DB.invalidate('inspections');
      return Object.assign(ret('inspections', insp.id, null, snap(insp, ['planCode', 'verdict'])), { insp });
    }
  });

  reg('ncr.create', {
    perm: 'qual.ncr.create', entity: 'ncrs',
    describe: (p, r) => `Raised ${r.ncr.number} — ${r.ncr.defectName} (${U.fmtInt(r.ncr.qtyAffected)} units)`,
    fn(p, ctx) {
      const dc = DB.first('defectCodes', { code: p.defectCode }); req(dc, 'Unknown defect code');
      const wo = p.woId ? DB.get('workOrders', p.woId) : null;
      const item = wo ? DB.get('items', wo.itemId) : (p.itemId ? DB.get('items', p.itemId) : null);
      req(p.qtyAffected > 0, 'Affected quantity must be greater than zero');
      const n = DB.count('ncrs') + 1;
      const ncr = DB.insert('ncrs', {
        id: 'NCR-N' + U.pad(n, 4), number: DB.nextNumber('NCR', { date: ctx.at }),
        raisedAt: ctx.at, raisedBy: ctx.userId, source: p.source || 'IN_PROCESS',
        itemId: item ? item.id : null, itemCode: item ? item.code : p.itemCode || '',
        itemName: item ? item.name : '', woId: wo ? wo.id : null, woNumber: wo ? wo.number : null,
        lineId: p.lineId || (wo ? wo.lineId : null), plantId: p.plantId || MES.rbac.plantId(),
        defectCode: dc.code, defectName: dc.name, severity: dc.severity, category: dc.category,
        qtyAffected: p.qtyAffected, qtyDispositioned: 0,
        description: p.description || '', containment: p.containment || '',
        rootCause: null, disposition: null, dispositionBy: null, dispositionAt: null,
        costImpact: p.costImpact || 0, capaId: null, holdId: null,
        status: 'OPEN', closedAt: null, assignedTo: p.assignedTo || ctx.userId
      });
      if (wo && DB.first('settings', { key: 'mes.hold.autoOnNcr' }).value) {
        ctx.dispatch('wo.hold', { id: wo.id, reason: 'Auto-hold on ' + ncr.number, ncrId: ncr.id });
      }
      DB.invalidate('ncrs');
      return Object.assign(ret('ncrs', ncr.id, null, snap(ncr, ['number', 'defectCode'])), { ncr });
    }
  });

  reg('ncr.disposition', {
    perm: 'qual.ncr.disposition', sign: 'ncr.disposition', entity: 'ncrs',
    describe: (p, r) => `Dispositioned ${r.ncr.number} as ${U.titleCase(p.disposition)}`,
    fn(p, ctx) {
      const ncr = DB.get('ncrs', p.id); req(ncr, 'NCR not found');
      req(p.disposition, 'A disposition is required');
      const before = snap(ncr, ['status', 'disposition']);
      ncr.disposition = p.disposition; ncr.dispositionBy = ctx.userId; ncr.dispositionAt = ctx.at;
      ncr.rootCause = p.rootCause || ncr.rootCause;
      ncr.qtyDispositioned = ncr.qtyAffected; ncr.status = 'DISPOSITION';
      DB.insert('mrb', {
        id: 'MRB-N' + U.pad(DB.count('mrb') + 1, 4), ncrId: ncr.id, at: ctx.at,
        board: [ctx.userId], decision: p.disposition, qty: ncr.qtyAffected, itemCode: ncr.itemCode,
        rationale: p.rationale || '', costRecovered: p.costRecovered || 0, approvedBy: ctx.userId
      });
      DB.invalidate('ncrs');
      return Object.assign(ret('ncrs', ncr.id, before, snap(ncr, ['status', 'disposition'])), { ncr });
    }
  });

  reg('ncr.close', {
    perm: 'qual.ncr.disposition', entity: 'ncrs',
    describe: (p, r) => `Closed ${r.ncr.number}`,
    fn(p, ctx) {
      const ncr = DB.get('ncrs', p.id); req(ncr, 'NCR not found');
      req(ncr.disposition, 'Disposition must be recorded before closure');
      const before = snap(ncr, ['status']);
      ncr.status = 'CLOSED'; ncr.closedAt = ctx.at;
      DB.invalidate('ncrs');
      return Object.assign(ret('ncrs', ncr.id, before, snap(ncr, ['status'])), { ncr });
    }
  });

  reg('capa.open', {
    perm: 'qual.capa.manage', entity: 'capas',
    describe: (p, r) => `Opened ${r.capa.number} — ${r.capa.title}`,
    fn(p, ctx) {
      const ncr = p.ncrId ? DB.get('ncrs', p.ncrId) : null;
      const n = DB.count('capas') + 1;
      const capa = DB.insert('capas', {
        id: 'CAPA-N' + U.pad(n, 3), number: DB.nextNumber('CAPA', { date: ctx.at }),
        title: p.title || (ncr ? ncr.defectName + ' — ' + ncr.itemCode : 'CAPA'),
        ncrId: ncr ? ncr.id : null, openedAt: ctx.at, openedBy: ctx.userId,
        ownerId: p.ownerId || ctx.userId, type: p.type || 'CORRECTIVE', methodology: '8D',
        d1Team: p.team || [ctx.userId], d2Problem: p.problem || (ncr ? ncr.description : ''),
        d3Containment: p.containment || (ncr ? ncr.containment : ''),
        d4RootCause: p.rootCause || '', d5Corrective: p.corrective || '',
        d6Implemented: false, d7Preventive: p.preventive || '', d8Closure: null,
        dueAt: p.dueAt || ctx.at + 45 * 86400000, status: 'ANALYSIS', closedAt: null,
        effectivenessPct: null, plantId: MES.rbac.plantId()
      });
      if (ncr) ncr.capaId = capa.id;
      DB.invalidate('capas');
      return Object.assign(ret('capas', capa.id, null, snap(capa, ['number', 'title'])), { capa });
    }
  });

  reg('capa.advance', {
    perm: 'qual.capa.manage', entity: 'capas',
    describe: (p, r) => `Moved ${r.capa.number} to ${U.titleCase(p.status)}`,
    fn(p) {
      const capa = DB.get('capas', p.id); req(capa, 'CAPA not found');
      const before = snap(capa, ['status']);
      capa.status = p.status;
      if (p.fields) Object.assign(capa, p.fields);
      if (p.status === 'VERIFICATION') capa.d6Implemented = true;
      return Object.assign(ret('capas', capa.id, before, snap(capa, ['status'])), { capa });
    }
  });

  reg('capa.close', {
    perm: 'qual.capa.manage', sign: 'capa.close', entity: 'capas',
    describe: (p, r) => `Closed ${r.capa.number} — effectiveness ${U.fmtPctRaw(p.effectivenessPct || 0)}`,
    fn(p, ctx) {
      const capa = DB.get('capas', p.id); req(capa, 'CAPA not found');
      req(capa.d4RootCause, 'Root cause (D4) must be documented before closure');
      const before = snap(capa, ['status']);
      capa.status = 'CLOSED'; capa.closedAt = ctx.at;
      capa.d8Closure = p.closure || 'Effectiveness verified.';
      capa.effectivenessPct = p.effectivenessPct || 80;
      return Object.assign(ret('capas', capa.id, before, snap(capa, ['status'])), { capa });
    }
  });

  reg('spc.sample', {
    perm: 'qual.insp.record', entity: 'spcSubgroups',
    describe: (p, r) => `Logged SPC subgroup for ${r.sg.charName} on ${DB.label('lines', r.sg.lineId)}`,
    fn(p, ctx) {
      const ch = DB.get('inspectionChars', 'IC-' + p.charCode); req(ch, 'Characteristic not found');
      const vals = (p.values || []).map(Number).filter((v) => !isNaN(v));
      req(vals.length >= 2, 'At least two readings are required');
      const sg = DB.insert('spcSubgroups', {
        id: 'SG-N' + U.pad(DB.count('spcSubgroups') + 1, 7), charCode: ch.code, charName: ch.name,
        lineId: p.lineId, plantId: MES.rbac.plantId(), at: ctx.at,
        shift: MES.execution.shiftOf(ctx.at), values: vals,
        mean: U.round(U.stats.mean(vals), 4), range: U.round(U.stats.range(vals), 4),
        stdev: U.round(U.stats.stdev(vals), 4), target: ch.target, lsl: ch.lsl, usl: ch.usl,
        uom: ch.uom, operatorId: ctx.userId, woId: p.woId || null
      });
      DB.invalidate('spcSubgroups');
      return Object.assign(ret('spcSubgroups', sg.id, null, { mean: sg.mean }), { sg });
    }
  });

  /* ====================================================== MAINTENANCE ===== */
  reg('maint.create', {
    perm: 'maint.order.manage', entity: 'maintOrders',
    describe: (p, r) => `Raised ${r.mo.number} on ${r.mo.assetName}`,
    fn(p, ctx) {
      const asset = DB.get('assets', p.assetId); req(asset, 'Asset not found');
      const n = DB.count('maintOrders') + 1;
      const mo = DB.insert('maintOrders', {
        id: 'MO-N' + U.pad(n, 5), number: DB.nextNumber('MO', { date: ctx.at }),
        assetId: asset.id, assetName: asset.name, lineId: asset.lineId, plantId: asset.plantId,
        type: p.type || 'BREAKDOWN', pmPlanId: p.pmPlanId || null,
        priority: p.priority || (asset.criticality === 'A' ? 'URGENT' : 'NORMAL'),
        raisedAt: ctx.at, raisedBy: ctx.userId, assignedTo: p.assignedTo || 'USR-018',
        startedAt: null, completedAt: null, durationMin: null, downtimeMin: 0,
        status: 'ASSIGNED', problem: p.problem || '', workDone: '', sparesCost: 0, labourCost: 0
      });
      if (p.type === 'BREAKDOWN' && asset.lineId) {
        const line = DB.get('lines', asset.lineId);
        if (line) line.status = 'DOWN';
      }
      DB.invalidate('maintOrders');
      return Object.assign(ret('maintOrders', mo.id, null, snap(mo, ['number', 'type'])), { mo });
    }
  });

  reg('maint.start', {
    perm: 'maint.order.manage', entity: 'maintOrders',
    describe: (p, r) => `Started work on ${r.mo.number}`,
    fn(p, ctx) {
      const mo = DB.get('maintOrders', p.id); req(mo, 'Order not found');
      const before = snap(mo, ['status']);
      mo.status = 'IN_PROGRESS'; mo.startedAt = ctx.at;
      return Object.assign(ret('maintOrders', mo.id, before, snap(mo, ['status'])), { mo });
    }
  });

  reg('maint.complete', {
    perm: 'maint.order.manage', entity: 'maintOrders',
    describe: (p, r) => `Completed ${r.mo.number} in ${U.fmtDuration(r.mo.durationMin * 60000)}`,
    fn(p, ctx) {
      const mo = DB.get('maintOrders', p.id); req(mo, 'Order not found');
      req(p.workDone, 'Work done must be recorded');
      const before = snap(mo, ['status']);
      mo.status = 'COMPLETED'; mo.completedAt = ctx.at;
      mo.durationMin = mo.startedAt ? U.round((ctx.at - mo.startedAt) / 60000, 0) : (p.durationMin || 60);
      mo.downtimeMin = p.downtimeMin != null ? p.downtimeMin : mo.durationMin;
      mo.workDone = p.workDone; mo.sparesCost = p.sparesCost || 0;
      mo.labourCost = Math.round(mo.durationMin * 6.5);
      const asset = DB.get('assets', mo.assetId);
      if (asset) {
        asset.lastServiceAt = ctx.at; asset.status = 'RUNNING';
        if (mo.type === 'PREVENTIVE') {
          const plan = DB.get('pmPlans', mo.pmPlanId) || DB.first('pmPlans', { assetId: asset.id });
          if (plan) { plan.lastDoneAt = ctx.at; plan.nextDueAt = ctx.at + plan.frequencyDays * 86400000; asset.nextServiceAt = plan.nextDueAt; }
        }
        if (asset.lineId) {
          const line = DB.get('lines', asset.lineId);
          if (line && line.status === 'DOWN') line.status = 'IDLE';
        }
      }
      DB.invalidate('maintOrders');
      return Object.assign(ret('maintOrders', mo.id, before, snap(mo, ['status'])), { mo });
    }
  });

  /* ======================================================== ADMIN ========= */
  reg('setting.change', {
    perm: 'adm.config.manage', entity: 'settings',
    describe: (p, r) => `Changed setting ${r.setting.label} to ${p.value}`,
    fn(p) {
      const s = DB.first('settings', { key: p.key }); req(s, 'Setting not found');
      const before = snap(s, ['value']);
      s.value = p.value;
      return Object.assign(ret('settings', s.id, before, snap(s, ['value'])), { setting: s });
    }
  });

  reg('user.role', {
    perm: 'adm.user.manage', entity: 'users',
    describe: (p, r) => `Set roles for ${r.user.name} to ${(p.roles || []).join(', ')}`,
    fn(p) {
      const u = DB.get('users', p.id); req(u, 'User not found');
      req(p.roles && p.roles.length, 'At least one role is required');
      const before = snap(u, ['roles']);
      u.roles = p.roles.slice();
      for (const r of DB.all('roles')) r.userCount = DB.all('users').filter((x) => x.roles.indexOf(r.code) >= 0).length;
      return Object.assign(ret('users', u.id, before, snap(u, ['roles'])), { user: u });
    }
  });

  reg('user.toggle', {
    perm: 'adm.user.manage', entity: 'users',
    describe: (p, r) => `${r.user.active ? 'Activated' : 'Deactivated'} ${r.user.name}`,
    fn(p) {
      const u = DB.get('users', p.id); req(u, 'User not found');
      const before = snap(u, ['active']); u.active = !u.active;
      return Object.assign(ret('users', u.id, before, snap(u, ['active'])), { user: u });
    }
  });

  reg('item.upsert', {
    perm: 'master.item.edit', entity: 'items',
    describe: (p, r) => `${r.created ? 'Created' : 'Updated'} item ${r.item.code}`,
    fn(p, ctx) {
      let item = p.id ? DB.get('items', p.id) : DB.first('items', { code: p.code });
      const created = !item;
      if (!item) {
        req(p.code, 'Item code is required');
        item = DB.insert('items', {
          id: 'ITM-' + p.code, code: p.code, name: p.name || p.code, type: p.type || 'RM',
          group: p.group || 'RM-MECH', uom: p.uom || 'EA', abc: p.abc || 'C',
          active: true, serialised: false, lotControlled: true, stdCost: Number(p.stdCost) || 0,
          leadTimeDays: Number(p.leadTimeDays) || 21, safetyStock: Number(p.safetyStock) || 0,
          createdAt: ctx.at, inspectionRequired: !!p.inspectionRequired, hsn: p.hsn || '85177090',
          spec: p.spec || '', drawingRev: 'A', rohs: true, moq: 0
        });
      } else {
        const before = snap(item, ['name', 'stdCost', 'abc', 'safetyStock', 'active']);
        Object.assign(item, {
          name: p.name != null ? p.name : item.name,
          stdCost: p.stdCost != null ? Number(p.stdCost) : item.stdCost,
          abc: p.abc || item.abc,
          safetyStock: p.safetyStock != null ? Number(p.safetyStock) : item.safetyStock,
          leadTimeDays: p.leadTimeDays != null ? Number(p.leadTimeDays) : item.leadTimeDays,
          active: p.active != null ? p.active : item.active
        });
        DB.invalidate('items');
        return Object.assign(ret('items', item.id, before, snap(item, ['name', 'stdCost', 'abc'])), { item, created });
      }
      DB.invalidate('items');
      return Object.assign(ret('items', item.id, null, snap(item, ['code', 'name'])), { item, created });
    }
  });

  reg('bom.approve', {
    perm: 'master.bom.approve', sign: 'bom.approve', entity: 'boms',
    describe: (p, r) => `Approved BOM ${r.bom.code}`,
    fn(p, ctx) {
      const bom = DB.get('boms', p.id); req(bom, 'BOM not found');
      const before = snap(bom, ['status', 'approvedBy']);
      bom.status = 'ACTIVE'; bom.approvedBy = ctx.userId; bom.approvedAt = ctx.at;
      return Object.assign(ret('boms', bom.id, before, snap(bom, ['status'])), { bom });
    }
  });

  reg('notification.read', {
    perm: 'core.dashboard.view', transient: true, noAudit: true,
    fn(p) {
      if (p.id) { const n = DB.get('notifications', p.id); if (n) n.read = true; return { ok: true }; }
      for (const n of DB.all('notifications')) n.read = true;
      return { ok: true };
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);

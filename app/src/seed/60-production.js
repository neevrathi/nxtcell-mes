/* ==========================================================================
 * Nxtcell MES — seed/60-production.js
 * Ninety days of production history plus the live and future order book:
 * work orders, operation confirmations, labour, downtime, hourly OEE,
 * serialised unit genealogy and IMEI allocation.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  const HIST_DAYS = 90;
  const FUTURE_DAYS = 21;

  MES.seed.production = function (ctx) {
    const R = ctx.rng;
    const E = ctx.epoch;
    const P = MES.seed.PRODUCTS;
    const byModel = U.indexBy(P, 'code');

    const lineProducts = {
      'LN-SMT-A': P.filter((p) => p.cls === 'ASSY').map((p) => 'SF-' + p.code + '-PCBA'),
      'LN-SMT-B': P.filter((p) => p.cls === 'ASSY').map((p) => 'SF-' + p.code + '-PCBA'),
      'LN-ASSY-1': ['SF-A62-DEV', 'SF-ROXPRO-DEV', 'SF-ROXNEO-DEV'],
      'LN-ASSY-2': ['SF-A83-DEV', 'SF-FLEX1PRO-DEV'],
      'LN-ASSY-3': ['SF-FLEXPAD1-DEV', 'SF-A03-DEV', 'SF-ROXNEO-DEV'],
      'LN-ASSY-4': P.filter((p) => p.cls === 'FEATURE').map((p) => 'SF-' + p.code + '-DEV'),
      'LN-PACK-1': P.filter((p) => p.cls === 'ASSY').map((p) => 'FG-' + p.brand.toUpperCase().slice(0, 3) + '-' + p.code),
      'LN-PACK-2': P.filter((p) => p.cls === 'FEATURE').map((p) => 'FG-' + p.brand.toUpperCase().slice(0, 3) + '-' + p.code),
      'LN-KIT-1': P.filter((p) => p.cls === 'KIT').map((p) => 'FG-' + p.brand.toUpperCase().slice(0, 3) + '-' + p.code)
    };

    const supervisorByLine = {
      'LN-ASSY-1': 'USR-006', 'LN-ASSY-2': 'USR-007', 'LN-ASSY-3': 'USR-008',
      'LN-ASSY-4': 'USR-006', 'LN-SMT-A': 'USR-009', 'LN-SMT-B': 'USR-009',
      'LN-PACK-1': 'USR-010', 'LN-PACK-2': 'USR-010', 'LN-KIT-1': 'USR-010'
    };

    const operators = DB.all('users').filter((u) => u.isOperator);
    const defectCodes = DB.all('defectCodes');
    const downtimeReasons = DB.all('downtimeReasons');
    const scrapReasons = DB.all('scrapReasons');

    let woSeq = 0, woOpSeq = 0, cfmSeq = 0, dtSeq = 0, oeeSeq = 0,
      labSeq = 0, unitSeq = 0, ueSeq = 0, udSeq = 0, andonSeq = 0, sigSeq = 0;

    /* ------------------------------------------------------ IMEI / TAC ---- */
    const tacPools = {};
    for (const p of P) {
      if (!p.tac) continue;
      const pool = DB.insert('imeiPools', {
        id: 'POOL-' + p.tac, tac: p.tac, model: p.code,
        brand: p.brand, itemCode: 'SF-' + p.code + '-DEV',
        rangeStart: 0, rangeEnd: 999999, capacity: 1000000,
        allocated: 0, consumed: 0, voided: 0,
        gsmaApprovedAt: U.addDays(E, -R.int(120, 400)),
        gsmaRef: 'TAC/' + p.tac + '/2026',
        status: 'ACTIVE', dualSim: p.cls !== 'KIT'
      });
      DB.insert('tacs', {
        id: 'TAC-' + p.tac, tac: p.tac, model: p.code, brand: p.brand,
        marketingName: p.name, bands: p.net, applicantId: 'Nxtcell Mobility Private Limited',
        approvedAt: pool.gsmaApprovedAt, status: 'ACTIVE',
        icdrUploaded: true, icdrUploadedAt: U.addDays(E, -R.int(20, 120))
      });
      tacPools[p.code] = pool;
    }

    function allocateImeiBlock(model, qty, woId, at) {
      const pool = tacPools[model];
      if (!pool) return null;
      const start = pool.allocated;
      const need = qty * (pool.dualSim ? 2 : 1);
      pool.allocated += need;
      const alloc = DB.insert('imeiAllocations', {
        id: 'IMA-' + U.pad(DB.count('imeiAllocations') + 1, 5),
        poolId: pool.id, tac: pool.tac, model,
        woId, qty: need, serialStart: start, serialEnd: start + need - 1,
        allocatedAt: at, allocatedBy: 'USR-006', consumed: 0, voided: 0,
        status: 'ALLOCATED'
      });
      return alloc;
    }
    MES.seed._imei = function (tac, serial) {
      const body = tac + U.pad(serial, 6);
      return body + U.luhn(body);
    };

    const DT_COMMENTS = {
      'DT-FEED': ['Feeder pick error on slot 14', 'Nozzle clog — replaced and re-taught', 'Splice tape failure on reel 12', 'Feeder bank B re-calibrated'],
      'DT-MECH': ['Rail sensor misaligned', 'Conveyor motor overload trip', 'Servo alarm 0421 on Z axis', 'Belt tension re-set'],
      'DT-ELEC': ['Control transformer tripped', 'E-stop circuit fault traced to door switch', 'VFD fault F002 — reset and logged'],
      'DT-JAM': ['Board jammed at transfer', 'Rail width drifted, panel stuck', 'Magazine loader jam cleared'],
      'DT-MAT': ['Component reel exhausted, replenishment delayed', 'Kit short by 40 display modules', 'Wrong part presented at feeder — segregated'],
      'DT-QA': ['AOI false-call rate investigation', 'Suspect display lot held pending IQC', 'First-article rejected, line re-set'],
      'DT-TEST': ['Test set failed self-check', 'RF cable loss out of tolerance — cable replaced', 'Golden sample correlation drifted'],
      'DT-CAL': ['Torque driver calibration expired — swapped for spare', 'Check-weigher verification failed'],
      'DT-MAN': ['Operator absent, redeployed from Line 3', 'Shift handover ran long', 'Waiting for certified test operator'],
      'DT-POWER': ['Grid dip, DG changeover', 'Compressed air pressure below limit', 'Chiller trip — line paused'],
      'DT-SW': ['MES terminal unresponsive, restarted', 'Firmware download server timeout', 'Barcode scanner driver fault'],
      'DT-NOORD': ['No work order released to this line', 'Awaiting planner confirmation', 'Material staged but order not released']
    };

    /* -------------------------------------------------------- utilities -- */
    function shiftAt(ts) {
      const h = new Date(ts).getHours();
      return h >= 6 && h < 14 ? 'A' : h >= 14 && h < 22 ? 'B' : 'C';
    }
    function opsForItem(itemId) {
      const rt = DB.first('routings', { itemId });
      if (!rt) return { rt: null, ops: [] };
      return { rt, ops: U.sortBy(DB.where('routingOps', { routingId: rt.id }), 'seq') };
    }

    /* ------------------------------------------------------ work orders --- */
    const woByLineDay = {};

    function createWorkOrder(lineId, itemCode, dayOffset, opts) {
      opts = opts || {};
      const item = DB.first('items', { code: itemCode });
      if (!item) return null;
      const line = DB.get('lines', lineId);
      const { rt, ops } = opsForItem(item.id);
      if (!rt) return null;

      const model = item.model;
      const prod = byModel.get(model);
      const shiftsPerDay = line.shifts.length;
      const hoursAvail = shiftsPerDay * 7.33;
      const targetQty = Math.round(rt.standardCph * hoursAvail * (0.30 + R() * 0.26) / 20) * 20;
      const qty = U.clamp(targetQty, 200, 26000);

      const start = U.addHours(U.startOfDay(U.addDays(E, dayOffset)), 6);
      const durH = qty / rt.standardCph;
      const end = U.addHours(start, durH * (1 + R() * 0.22));

      let status;
      if (dayOffset < 0) status = 'COMPLETED';
      else if (dayOffset === 0) status = R() < 0.78 ? 'IN_PROGRESS' : 'RELEASED';
      else if (dayOffset <= 2) status = 'RELEASED';
      else if (dayOffset <= 7) status = 'FIRM_PLANNED';
      else status = 'PLANNED';
      if (opts.status) status = opts.status;

      const number = DB.nextNumber('WO', { date: start });
      const id = 'WO-' + U.pad(++woSeq, 5);

      // yield chain
      let goodQty = 0, scrapQty = 0, reworkQty = 0;
      const doneRatio = status === 'COMPLETED' ? 1 : status === 'IN_PROGRESS' ? (0.15 + R() * 0.65) : 0;
      if (doneRatio > 0) {
        const produced = Math.round(qty * doneRatio);
        const fpy = U.clamp(R.norm(0.975, 0.012), 0.90, 0.999);
        const scrapRate = Math.abs(R.norm(0.006, 0.004));
        scrapQty = Math.round(produced * scrapRate);
        reworkQty = Math.round(produced * (1 - fpy));
        goodQty = produced - scrapQty;
      }

      const wo = DB.insert('workOrders', {
        id, number, itemId: item.id, itemCode: item.code, itemName: item.name,
        model, brand: item.brand || (prod && prod.brand) || 'NX',
        colorVariant: prod && prod.colors ? R.pick(prod.colors) : null,
        type: item.type === 'FG' ? 'PACK' : item.code.indexOf('PCBA') >= 0 ? 'SMT' : 'ASSEMBLY',
        qty, goodQty, scrapQty, reworkQty,
        uom: item.uom, plantId: line.plantId, lineId, workCenterId: line.workCenterId,
        routingId: rt.id, bomId: (DB.first('boms', { itemId: item.id }) || {}).id || null,
        status,
        priority: R.pickw([['NORMAL', 72], ['HIGH', 22], ['URGENT', 6]]),
        plannedStart: start, plannedEnd: end,
        actualStart: doneRatio > 0 ? U.addMinutes(start, R.int(-20, 45)) : null,
        actualEnd: status === 'COMPLETED' ? U.addMinutes(end, R.int(-40, 90)) : null,
        createdAt: U.addDays(start, -R.int(2, 12)), createdBy: 'USR-004',
        releasedAt: ['COMPLETED', 'IN_PROGRESS', 'RELEASED'].indexOf(status) >= 0 ? U.addHours(start, -R.int(4, 30)) : null,
        releasedBy: ['COMPLETED', 'IN_PROGRESS', 'RELEASED'].indexOf(status) >= 0 ? supervisorByLine[lineId] : null,
        closedAt: status === 'COMPLETED' && dayOffset < -3 ? U.addDays(end, 1) : null,
        supervisorId: supervisorByLine[lineId] || 'USR-006',
        soId: opts.soId || null,
        parentWoId: opts.parentWoId || null,
        sourceWoId: opts.sourceWoId || null,
        cph: rt.standardCph,
        currentOpSeq: status === 'IN_PROGRESS' ? R.pick(ops).seq : status === 'COMPLETED' ? ops[ops.length - 1].seq : null,
        notes: '', holdId: null, imeiAllocationId: null,
        materialStatus: 'OK', dayOffset
      });

      // IMEI allocation for device orders
      if (wo.type === 'ASSEMBLY' && tacPools[model] && status !== 'PLANNED') {
        const a = allocateImeiBlock(model, qty, id, wo.releasedAt || wo.createdAt);
        if (a) { wo.imeiAllocationId = a.id; a.consumed = goodQty * (tacPools[model].dualSim ? 2 : 1); tacPools[model].consumed += a.consumed; }
      }

      /* ---- operations ---- */
      let cursor = wo.actualStart || start;
      ops.forEach((op, i) => {
        const opQty = doneRatio > 0 ? Math.round((goodQty + reworkQty) * (1 - i * 0.0008)) : 0;
        const opStatus = status === 'COMPLETED' ? 'CONFIRMED'
          : status === 'IN_PROGRESS' ? (op.seq < wo.currentOpSeq ? 'CONFIRMED' : op.seq === wo.currentOpSeq ? 'RUNNING' : 'PENDING')
            : 'PENDING';
        const runMin = (op.cycleSec * (opQty || qty)) / 60 / (op.isAuto ? 1 : 1);
        const woOp = DB.insert('workOrderOps', {
          id: 'WOO-' + U.pad(++woOpSeq, 6), woId: id, woNumber: number,
          seq: op.seq, opCode: op.opCode, name: op.name,
          workCenterId: op.workCenterId, lineId,
          stationId: 'ST-' + lineId.replace('LN-', '') + '-' + U.pad(op.seq, 3),
          plannedQty: qty, goodQty: opStatus === 'PENDING' ? 0 : opQty,
          scrapQty: opStatus === 'PENDING' ? 0 : Math.round(scrapQty / ops.length),
          reworkQty: opStatus === 'PENDING' ? 0 : Math.round(reworkQty / ops.length),
          status: opStatus,
          setupMin: op.setupMin, cycleSec: op.cycleSec,
          plannedMin: U.round(op.setupMin + (op.cycleSec * qty) / 60, 1),
          actualMin: opStatus === 'PENDING' ? 0 : U.round(op.setupMin * (0.8 + R() * 0.6) + runMin * (0.92 + R() * 0.24), 1),
          startedAt: opStatus === 'PENDING' ? null : cursor,
          finishedAt: opStatus === 'CONFIRMED' ? U.addMinutes(cursor, runMin) : null,
          serialCapture: op.serialCapture, isTest: op.isTest, isAuto: op.isAuto,
          inspectionCode: op.inspectionCode, spcChar: op.spcChar,
          operatorId: op.isAuto ? null : R.pick(operators).id,
          milestone: op.milestone, plantId: line.plantId
        });
        if (opStatus !== 'PENDING') cursor = U.addMinutes(cursor, runMin + op.queueMin);

        /* ---- confirmations ---- */
        if ((opStatus === 'CONFIRMED' || opStatus === 'RUNNING') && dayOffset >= -45) {
          const chunks = U.clamp(Math.ceil(runMin / 240), 1, 4);
          for (let c = 0; c < chunks; c++) {
            const cq = Math.round(woOp.goodQty / chunks);
            const cAt = U.addMinutes(woOp.startedAt, (runMin / chunks) * (c + 1));
            const oper = op.isAuto ? null : R.pick(operators);
            DB.insert('confirmations', {
              id: 'CFM-' + U.pad(++cfmSeq, 7), woId: id, woNumber: number, woOpId: woOp.id,
              seq: op.seq, opCode: op.opCode, lineId, stationId: woOp.stationId,
              at: cAt, shift: shiftAt(cAt),
              goodQty: cq, scrapQty: c === chunks - 1 ? woOp.scrapQty : 0,
              reworkQty: c === chunks - 1 ? woOp.reworkQty : 0,
              durationMin: U.round(runMin / chunks, 1),
              operatorId: oper ? oper.id : 'SYSTEM',
              operatorName: oper ? oper.name : 'Automatic',
              itemId: item.id, itemCode: item.code, plantId: line.plantId,
              source: op.isAuto ? 'PLC' : 'TERMINAL',
              reversed: false, note: ''
            });
            if (oper && dayOffset >= -24) {
              DB.insert('laborEntries', {
                id: 'LAB-' + U.pad(++labSeq, 6), userId: oper.id, userName: oper.name,
                woId: id, woOpId: woOp.id, lineId, at: cAt, shift: shiftAt(cAt),
                minutes: U.round(runMin / chunks, 1),
                earnedMinutes: U.round((op.labourStdSec * cq) / 60, 1),
                efficiencyPct: U.round(U.clamp(((op.labourStdSec * cq) / 60) / (runMin / chunks) * 100, 40, 145), 1),
                plantId: line.plantId
              });
            }
          }
        }
      });

      woByLineDay[lineId + '|' + dayOffset] = wo;
      return wo;
    }

    /* ---------------------------------------------- generate the order book */
    const LINES = Object.keys(lineProducts);
    for (let d = -HIST_DAYS; d <= FUTURE_DAYS; d++) {
      const dow = new Date(U.addDays(E, d)).getDay();
      if (dow === 0 && R() > 0.25) continue; // Sunday: skeleton crew only
      for (const lineId of LINES) {
        if (R() < 0.06) continue; // planned idle
        const codes = lineProducts[lineId];
        const n = R() < 0.28 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          createWorkOrder(lineId, R.pick(codes), d);
        }
      }
    }

    /* -------------------------------------------- downtime + hourly OEE --- */
    const prodLines = DB.all('lines').filter((l) => l.plantId === 'PL-NOI');
    for (const line of prodLines) {
      const shiftsN = line.shifts.length;
      for (let d = -HIST_DAYS; d <= 0; d++) {
        const dayStart = U.addHours(U.startOfDay(U.addDays(E, d)), 6);
        const woToday = DB.all('workOrders').filter((w) => w.lineId === line.id && w.dayOffset === d);
        if (!woToday.length) continue;
        const wo = woToday[0];
        // Planned production time follows the order book: a line is only "open"
        // for as long as it has work, the rest of the day is unscheduled.
        const workHours = U.sumBy(woToday, (w) => w.qty / w.cph) * 1.18;
        const hours = U.clamp(Math.round(workHours), 2, shiftsN * 8);

        // downtime events for the day
        const nEvents = U.clamp(R.int(1, 2 + Math.ceil(hours / 3)), 1, 8);
        let dayDown = 0;
        for (let i = 0; i < nEvents; i++) {
          const reason = R.pickw(downtimeReasons.map((r) => [r, r.weight]));
          const at = U.addMinutes(dayStart, R.int(0, hours * 60 - 30));
          const dur = reason.type === 'PLANNED'
            ? (reason.code === 'DT-BRK' ? 20 : reason.code === 'DT-CHG' ? R.int(18, 55) : R.int(20, 90))
            : Math.round(Math.abs(R.norm(12, 9)) + 3);
          dayDown += reason.countsAgainstOee ? dur : 0;
          DB.insert('downtimeEvents', {
            id: 'DT-' + U.pad(++dtSeq, 6), lineId: line.id, plantId: line.plantId,
            workCenterId: line.workCenterId,
            stationId: R() < 0.5 ? null : ('ST-' + line.id.replace('LN-', '') + '-' + U.pad(R.pick([10, 20, 30, 40, 50, 60, 70]), 3)),
            assetId: (DB.where('assets', { lineId: line.id })[0] || {}).id || null,
            reasonCode: reason.code, reasonName: reason.name,
            type: reason.type, category: reason.category,
            startAt: at, endAt: U.addMinutes(at, dur), minutes: dur,
            shift: shiftAt(at), woId: wo ? wo.id : null,
            reportedBy: R.pick(operators).id,
            resolvedBy: reason.category === 'BREAKDOWN' ? R.pick(['USR-018', 'USR-019', 'USR-020']) : null,
            comment: reason.type === 'UNPLANNED' ? R.pick(DT_COMMENTS[reason.code] || ['Investigated and cleared']) : '',
            maintOrderId: null
          });
        }

        // hourly OEE snapshots
        for (let h = 0; h < hours; h++) {
          const at = U.addHours(dayStart, h);
          if (at > E) break;
          const plannedMin = 60;
          const downMin = U.clamp(Math.round(dayDown / hours + R.norm(0, 3.5)), 0, 26);
          const runMin = plannedMin - downMin;
          const idealCph = wo ? wo.cph : line.capacityPerDay / 16;
          const idealUnits = (idealCph * runMin) / 60;
          const perf = U.clamp(R.norm(0.962, 0.038), 0.68, 1.02);
          const produced = Math.round(idealUnits * perf);
          const qualityRate = U.clamp(R.norm(0.988, 0.008), 0.93, 1);
          const good = Math.round(produced * qualityRate);
          DB.insert('oeeHours', {
            id: 'OEE-' + U.pad(++oeeSeq, 7), lineId: line.id, plantId: line.plantId,
            at, hourKey: U.dayKey(at) + 'T' + U.pad(new Date(at).getHours(), 2),
            shift: shiftAt(at), woId: wo ? wo.id : null, itemId: wo ? wo.itemId : null,
            plannedMin, downMin, runMin,
            producedQty: produced, goodQty: good, scrapQty: produced - good,
            idealCph,
            availability: U.round(runMin / plannedMin, 4),
            performance: U.round(perf, 4),
            quality: U.round(qualityRate, 4),
            oee: U.round((runMin / plannedMin) * perf * qualityRate, 4)
          });
        }
      }
    }

    /* ------------------------------------------------- serialised units --- */
    // Full unit-level genealogy is retained for the live window; older serials
    // are archived to the long-term serial store (aggregate counters only).
    const liveWos = DB.all('workOrders').filter(
      (w) => (w.status === 'IN_PROGRESS' || (w.status === 'COMPLETED' && w.dayOffset >= -4)) && w.type !== 'SMT');
    let unitBudget = 2200;
    for (const wo of U.sortBy(liveWos, 'dayOffset', 'desc')) {
      if (unitBudget <= 0) break;
      const { ops } = opsForItem(wo.itemId);
      if (!ops.length) continue;
      const n = U.clamp(Math.round(wo.goodQty * 0.06), 8, Math.min(120, unitBudget));
      unitBudget -= n;
      const pool = tacPools[wo.model];
      const alloc = wo.imeiAllocationId ? DB.get('imeiAllocations', wo.imeiAllocationId) : null;
      for (let i = 0; i < n; i++) {
        const serialNo = 'NX' + U.pad(++unitSeq, 8);
        const imei = alloc ? MES.seed._imei(alloc.tac, alloc.serialStart + i * (pool && pool.dualSim ? 2 : 1)) : null;
        const imei2 = alloc && pool && pool.dualSim ? MES.seed._imei(alloc.tac, alloc.serialStart + i * 2 + 1) : null;
        const failed = R() < 0.026;
        const failOpIdx = failed ? R.int(4, ops.length - 1) : -1;
        const lastIdx = wo.status === 'IN_PROGRESS' ? R.int(0, ops.length - 1) : ops.length - 1;
        const stopIdx = failed ? Math.min(failOpIdx, lastIdx) : lastIdx;
        const unit = DB.insert('units', {
          id: 'UNT-' + U.pad(unitSeq, 7), serialNo, imei, imei2,
          itemId: wo.itemId, itemCode: wo.itemCode, model: wo.model, brand: wo.brand,
          color: wo.colorVariant, woId: wo.id, woNumber: wo.number,
          lineId: wo.lineId, plantId: wo.plantId,
          status: failed ? (R() < 0.6 ? 'REWORK' : 'SCRAP')
            : stopIdx >= ops.length - 1 ? (wo.type === 'PACK' ? 'PACKED' : 'COMPLETE') : 'WIP',
          currentOpSeq: ops[stopIdx].seq,
          startedAt: U.addMinutes(wo.actualStart || wo.plannedStart, i * 0.6),
          completedAt: !failed && stopIdx >= ops.length - 1 ? U.addMinutes(wo.actualStart || wo.plannedStart, i * 0.6 + 95) : null,
          cartonId: null, palletId: null, shipmentId: null,
          firmware: (DB.get('testPrograms', 'TP-' + wo.model) || {}).firmware || null,
          testResult: failed ? 'FAIL' : 'PASS',
          reworkCount: failed && R() < 0.6 ? 1 : 0,
          bomLotIds: []
        });

        // consume component lots for genealogy
        const bom = DB.first('boms', { itemId: wo.itemId });
        if (bom) {
          const lines = DB.where('bomLines', { bomId: bom.id }).slice(0, 6);
          for (const bl of lines) {
            const lot = DB.all('lots').filter((l) => l.itemId === bl.itemId)[0];
            if (lot) unit.bomLotIds.push(lot.id);
          }
        }

        // operation-level event history
        for (let k = 0; k <= stopIdx; k++) {
          const op = ops[k];
          const at = U.addMinutes(unit.startedAt, k * 1.4 + R() * 0.4);
          const isFail = failed && k === stopIdx;
          const ev = DB.insert('unitEvents', {
            id: 'UEV-' + U.pad(++ueSeq, 7), unitId: unit.id, serialNo, imei,
            woId: wo.id, seq: op.seq, opCode: op.opCode, opName: op.name,
            stationId: 'ST-' + wo.lineId.replace('LN-', '') + '-' + U.pad(op.seq, 3),
            lineId: wo.lineId, at, shift: shiftAt(at),
            result: isFail ? 'FAIL' : 'PASS',
            operatorId: op.isAuto ? null : R.pick(operators).id,
            cycleSec: U.round(op.cycleSec * (0.85 + R() * 0.4), 2),
            measurements: op.spcChar ? [{ char: op.spcChar, value: null }] : [],
            note: ''
          });
          if (op.spcChar) {
            const ch = DB.get('inspectionChars', 'IC-' + op.spcChar);
            if (ch && ch.target != null) {
              const sd = (ch.usl - ch.lsl) / 9;
              ev.measurements[0].value = U.round(R.norm(ch.target, sd), 3);
              ev.measurements[0].uom = ch.uom;
              ev.measurements[0].lsl = ch.lsl; ev.measurements[0].usl = ch.usl;
            }
          }
          if (isFail) {
            let cand = defectCodes.filter((x) => x.opCode === op.opCode);
            if (!cand.length) cand = defectCodes;
            const dc = R.pickw(cand.map((x) => [x, x.weight]));
            DB.insert('unitDefects', {
              id: 'UDF-' + U.pad(++udSeq, 6), unitId: unit.id, serialNo,
              woId: wo.id, opCode: op.opCode, seq: op.seq, at,
              defectCode: dc.code, defectName: dc.name, category: dc.category,
              severity: dc.severity, lineId: wo.lineId, plantId: wo.plantId,
              detectedBy: R.pick(operators).id,
              disposition: unit.status === 'SCRAP' ? 'SCRAP' : 'REWORK',
              scrapReason: unit.status === 'SCRAP' ? R.pick(scrapReasons).code : null,
              ncrId: null, closed: unit.status !== 'WIP'
            });
          }
        }
      }
    }

    /* ---------------------------------------------- live-hour backfill ---- */
    // Guarantee the current shift is populated whatever time of day the world
    // is opened, so "today" and the live boards always have real numbers.
    for (const line of prodLines) {
      const wo = DB.all('workOrders').find((w) => w.lineId === line.id && w.status === 'IN_PROGRESS')
        || DB.all('workOrders').filter((w) => w.lineId === line.id && w.dayOffset === 0)[0];
      if (!wo) continue;
      const have = new Set(DB.by('oeeHours', 'lineId', line.id).map((h) => h.hourKey));
      for (let back = 11; back >= 0; back--) {
        const at = U.addHours(E, -back);
        const key = U.dayKey(at) + 'T' + U.pad(new Date(at).getHours(), 2);
        if (have.has(key)) continue;
        const downMin = U.clamp(Math.round(Math.abs(R.norm(6, 6))), 0, 34);
        const runMin = 60 - downMin;
        const idealCph = wo.cph;
        const perf = U.clamp(R.norm(0.955, 0.045), 0.62, 1.02);
        const produced = Math.round(((idealCph * runMin) / 60) * perf);
        const qualityRate = U.clamp(R.norm(0.988, 0.008), 0.93, 1);
        const good = Math.round(produced * qualityRate);
        DB.insert('oeeHours', {
          id: 'OEE-L' + U.pad(++oeeSeq, 7), lineId: line.id, plantId: line.plantId,
          at, hourKey: key, shift: shiftAt(at), woId: wo.id, itemId: wo.itemId,
          plannedMin: 60, downMin, runMin,
          producedQty: produced, goodQty: good, scrapQty: produced - good, idealCph,
          availability: U.round(runMin / 60, 4), performance: U.round(perf, 4),
          quality: U.round(qualityRate, 4),
          oee: U.round((runMin / 60) * perf * qualityRate, 4)
        });
      }
      DB.invalidate('oeeHours');
    }

    /* ------------------------------------------- aggregate defect records -- */
    // Operators record defects at the station even when the unit itself is not
    // individually serialised (SMT boards, feature-phone lines). These roll up
    // into the Pareto and DPMO analytics alongside serialised unit defects.
    for (const wo of DB.all('workOrders')) {
      if (wo.status !== 'COMPLETED' || wo.dayOffset < -45) continue;
      const bad = wo.reworkQty + wo.scrapQty;
      if (bad <= 0) continue;
      const ops = opsForItem(wo.itemId).ops;
      let left = bad;
      const n = R.int(2, 6);
      for (let i = 0; i < n && left > 0; i++) {
        const op = R.pick(ops);
        let cand = defectCodes.filter((x) => x.opCode === op.opCode);
        if (!cand.length) cand = defectCodes;
        const dc = R.pickw(cand.map((x) => [x, x.weight]));
        const qty = i === n - 1 ? left : Math.max(1, Math.round(left / (n - i) * (0.5 + R())));
        left -= qty;
        if (qty <= 0) continue;
        const at = U.addMinutes(wo.actualStart || wo.plannedStart, R.int(10, 600));
        DB.insert('unitDefects', {
          id: 'UDF-A' + U.pad(++udSeq, 6), unitId: null, serialNo: null,
          woId: wo.id, opCode: op.opCode, seq: op.seq, at,
          defectCode: dc.code, defectName: dc.name, category: dc.category,
          severity: dc.severity, lineId: wo.lineId, plantId: wo.plantId,
          detectedBy: R.pick(operators).id, qty,
          disposition: dc.reworkable ? 'REWORK' : 'SCRAP',
          scrapReason: dc.reworkable ? null : R.pick(scrapReasons).code,
          ncrId: null, closed: true, aggregate: true
        });
      }
    }

    /* --------------------------------------------------------- andon ------ */
    for (let d = -30; d <= 0; d++) {
      for (const line of prodLines) {
        const n = R.int(0, 3);
        for (let i = 0; i < n; i++) {
          const at = U.addMinutes(U.addHours(U.startOfDay(U.addDays(E, d)), 6), R.int(0, 900));
          if (at > E) continue;
          const kind = R.pickw([['MATERIAL', 34], ['QUALITY', 24], ['MAINTENANCE', 26], ['SAFETY', 4], ['OTHER', 12]]);
          const respMin = Math.round(Math.abs(R.norm(7, 5)) + 1);
          const resolveMin = respMin + Math.round(Math.abs(R.norm(16, 12)) + 2);
          const open = d === 0 && R() < 0.12;
          DB.insert('andonCalls', {
            id: 'AND-' + U.pad(++andonSeq, 6), lineId: line.id, plantId: line.plantId,
            stationId: 'ST-' + line.id.replace('LN-', '') + '-' + U.pad(R.pick([10, 20, 30, 40, 50, 60, 70]), 3),
            type: kind, at, shift: shiftAt(at),
            raisedBy: R.pick(operators).id,
            acknowledgedAt: open ? null : U.addMinutes(at, respMin),
            acknowledgedBy: open ? null : supervisorByLine[line.id],
            resolvedAt: open ? null : U.addMinutes(at, resolveMin),
            responseMin: open ? null : respMin, resolutionMin: open ? null : resolveMin,
            status: open ? (R() < 0.5 ? 'RAISED' : 'ACKNOWLEDGED') : 'RESOLVED',
            severity: R.pickw([['LOW', 40], ['MEDIUM', 45], ['HIGH', 15]]),
            message: {
              MATERIAL: R.pick(['Component reel empty at slot 8', 'Wrong part fed to feeder', 'Kit shortage — 40 pcs display', 'Awaiting line-side replenishment']),
              QUALITY: R.pick(['Repeat cosmetic reject on housing', 'AOI false-call rate spiking', 'Torque reading drifting high', 'Suspect display batch']),
              MAINTENANCE: R.pick(['Screwdriver head slipping', 'Conveyor stopping intermittently', 'Test set self-check failed', 'Vacuum pressure low']),
              SAFETY: R.pick(['ESD strap alarm at station 4', 'Spillage near battery store']),
              OTHER: R.pick(['Terminal not responding', 'Need supervisor sign-off', 'Shift handover query'])
            }[kind],
            woId: null
          });
        }
      }
    }

    /* --------------------------------------------------- line live state -- */
    for (const line of prodLines) {
      const live = DB.all('workOrders').find((w) => w.lineId === line.id && w.status === 'IN_PROGRESS');
      if (live) {
        line.status = 'RUNNING'; line.currentWoId = live.id; line.currentItemId = live.itemId;
        line.taktSec = U.round(3600 / live.cph, 2);
        const openAndon = DB.all('andonCalls').find((a) => a.lineId === line.id && a.status !== 'RESOLVED');
        line.andonState = openAndon ? (openAndon.severity === 'HIGH' ? 'RED' : 'AMBER') : 'GREEN';
      } else {
        line.status = R.pickw([['IDLE', 60], ['CHANGEOVER', 25], ['DOWN', 15]]);
        line.andonState = line.status === 'DOWN' ? 'RED' : 'GREY';
      }
    }
    // stations mirror their line
    for (const st of DB.all('stations')) {
      const line = DB.get('lines', st.lineId);
      st.status = line.status === 'RUNNING' ? (R() < 0.9 ? 'RUNNING' : 'BLOCKED') : line.status;
      st.currentOperatorId = st.type === 'MANUAL' && line.status === 'RUNNING' ? R.pick(operators).id : null;
      st.lastHeartbeat = E - R.int(0, 90) * 1000;
      st.currentWoId = line.currentWoId;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

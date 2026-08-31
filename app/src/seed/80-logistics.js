/* ==========================================================================
 * Nxtcell MES — seed/80-logistics.js
 * Finished-goods stock, serialised aggregation (unit → carton → pallet →
 * shipment), warehouse operations, holds and rework, ERP interfacing,
 * regulatory export jobs and shift logs.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.logistics = function (ctx) {
    const R = ctx.rng, E = ctx.epoch;
    const newLot = MES.seed._newLot, move = MES.seed._move;
    const fgItems = DB.all('items').filter((i) => i.type === 'FG');
    const fgLocsN = DB.all('locations').filter((l) => l.warehouseId === 'WH-NOI-FG');
    const fgLocsF = DB.all('locations').filter((l) => l.warehouseId === 'WH-FBD-FG');
    let ctnSeq = 0, pltSeq = 0, aggSeq = 0, shpSeq = 0, shlSeq = 0, holdSeq = 0,
      rwkSeq = 0, kbSeq = 0, ccSeq = 0, cclSeq = 0, issSeq = 0, plSeq = 0, pllSeq = 0,
      erpSeq = 0, ifSeq = 0, expSeq = 0, lpSeq = 0, slSeq = 0, msSeq = 0, enSeq = 0;

    /* --------------------------------------------- finished goods stock --- */
    for (const it of fgItems) {
      const nLots = R.int(3, 8);
      for (let i = 0; i < nLots; i++) {
        const at = U.addDays(E, -R.int(0, 40));
        const qty = Math.round(R.int(200, 5200) / 20) * 20;
        const noida = R() < 0.45;
        const lot = newLot(it, qty, noida ? 'WH-NOI-FG' : 'WH-FBD-FG',
          R.pick(noida ? fgLocsN : fgLocsF).id, at,
          { status: R.pickw([['AVAILABLE', 88], ['HOLD', 6], ['ALLOCATED', 6]]) });
        move({ at, type: 'PRODUCTION_RECEIPT', itemId: it.id, lotId: lot.id, qty,
          toWh: lot.warehouseId, toLoc: lot.locationId, refType: 'WO', refId: null,
          userId: 'USR-015', note: 'Production receipt' });
      }
    }

    /* -------------------------------------------- serialised aggregation -- */
    const packedUnits = DB.all('units').filter((u) => u.status === 'PACKED' || u.status === 'COMPLETE');
    const grouped = U.groupBy(packedUnits, (u) => u.woId);
    for (const [woId, units] of grouped) {
      const wo = DB.get('workOrders', woId);
      if (!wo) continue;
      const item = DB.get('items', wo.itemId);
      const packQty = (item && item.packQty) || 20;
      const chunks = U.chunk(units, Math.min(packQty, 20));
      let pallet = null, palletCtns = 0;
      for (const ch of chunks) {
        const at = ch[0].completedAt || E;
        const ctnId = 'CTN-' + U.pad(++ctnSeq, 6);
        const sscc = '0' + (DB.first('settings', { key: 'company.gs1Prefix' }) || { value: '8901234' }).value + U.pad(ctnSeq, 8);
        DB.insert('cartons', {
          id: ctnId, code: ctnId, sscc: sscc + U.ean13(sscc.slice(0, 12)),
          woId, itemId: wo.itemId, itemCode: wo.itemCode, model: wo.model,
          qty: ch.length, plannedQty: packQty,
          status: ch.length === packQty ? 'CLOSED' : 'OPEN',
          packedAt: at, packedBy: 'USR-016', lineId: wo.lineId, plantId: wo.plantId,
          weightKg: U.round(ch.length * ((item && item.netWeightKg) || 0.4) * 1.18, 3),
          palletId: null, shipmentId: null,
          locationId: R.pick(fgLocsN).id
        });
        for (const u of ch) {
          u.cartonId = ctnId;
          DB.insert('aggregations', {
            id: 'AGG-' + U.pad(++aggSeq, 7), parentType: 'CARTON', parentId: ctnId,
            childType: 'UNIT', childId: u.id, childSerial: u.serialNo, childImei: u.imei,
            at, by: 'USR-016', voided: false
          });
        }
        if (!pallet || palletCtns >= 40) {
          const pid = 'PLT-' + U.pad(++pltSeq, 5);
          pallet = DB.insert('pallets', {
            id: pid, code: pid, sscc: '1' + sscc.slice(1),
            plantId: wo.plantId, status: 'OPEN', builtAt: at, builtBy: 'USR-016',
            cartonCount: 0, unitCount: 0, weightKg: 0, shipmentId: null,
            locationId: R.pick(fgLocsN).id
          });
          palletCtns = 0;
        }
        DB.get('cartons', ctnId).palletId = pallet.id;
        DB.insert('aggregations', {
          id: 'AGG-' + U.pad(++aggSeq, 7), parentType: 'PALLET', parentId: pallet.id,
          childType: 'CARTON', childId: ctnId, childSerial: ctnId, childImei: null,
          at, by: 'USR-016', voided: false
        });
        pallet.cartonCount++; pallet.unitCount += ch.length;
        pallet.weightKg = U.round(pallet.weightKg + DB.get('cartons', ctnId).weightKg, 2);
        palletCtns++;
      }
    }
    DB.invalidate('units');

    /* ------------------------------------------------------- shipments ---- */
    const shippedSols = DB.all('salesOrderLines').filter((l) => l.shippedQty > 0);
    const bySo = U.groupBy(shippedSols, 'soId');
    for (const [soId, lines] of bySo) {
      const so = DB.get('salesOrders', soId);
      if (!so) continue;
      const at = U.addDays(so.promisedAt, R() < 0.955 ? -R.int(0, 6) : R.int(1, 4));
      if (at > E) continue;
      const id = 'SHP-' + U.pad(++shpSeq, 5);
      const cust = DB.get('customers', so.customerId);
      const units = U.sumBy(lines, 'shippedQty');
      DB.insert('shipments', {
        id, number: 'SHP-26' + U.pad(shpSeq, 4), soId, soNumber: so.number,
        customerId: so.customerId, customerName: so.customerName, channel: so.channel,
        shippedAt: at, plantId: so.plantId,
        warehouseId: so.plantId === 'PL-NOI' ? 'WH-NOI-FG' : 'WH-FBD-FG',
        status: 'DISPATCHED', units,
        cartons: Math.ceil(units / 20), pallets: Math.ceil(units / 800),
        transporter: R.pick(['Safexpress', 'Blue Dart Aviation', 'Gati-KWE', 'Delhivery', 'DHL Global Forwarding']),
        awb: 'AWB' + U.pad(R.int(1000000, 9999999), 7),
        vehicleNo: 'UP' + U.pad(R.int(10, 99), 2) + String.fromCharCode(65 + R.int(0, 25)) + U.pad(R.int(1000, 9999), 4),
        ewayBill: '3' + U.pad(R.int(10000000000, 99999999999), 11),
        invoiceNo: 'NXT/26-27/' + U.pad(shpSeq, 5),
        invoiceValue: U.sumBy(lines, (l) => l.shippedQty * l.price),
        serialFileSent: !!(cust && cust.requiresSerialFile),
        onTime: at <= so.promisedAt,
        podAt: at < U.addDays(E, -4) ? U.addDays(at, R.int(1, 6)) : null,
        destination: cust ? cust.location : ''
      });
      for (const l of lines) {
        DB.insert('shipmentLines', {
          id: 'SHL-' + U.pad(++shlSeq, 6), shipmentId: id, soLineId: l.id,
          itemId: l.itemId, itemCode: l.itemCode, qty: l.shippedQty,
          price: l.price, value: l.shippedQty * l.price,
          lotId: null, cartonCount: Math.ceil(l.shippedQty / 20)
        });
      }
    }

    /* ------------------------------------------------------------ holds --- */
    const holdTargets = DB.all('lots').filter((l) => l.status === 'HOLD');
    for (const lot of holdTargets.slice(0, 22)) {
      const at = U.addDays(E, -R.int(0, 30));
      DB.insert('holds', {
        id: 'HLD-' + U.pad(++holdSeq, 4), refType: 'LOT', refId: lot.id,
        itemId: lot.itemId, itemCode: lot.itemCode, qty: lot.qty,
        reason: R.pick([
          'Incoming inspection reject — awaiting MRB',
          'Suspect display batch pending supplier 8D',
          'AQL failure at outgoing audit',
          'Traceability gap — serial reconciliation pending',
          'Deviation expired before consumption'
        ]),
        raisedAt: at, raisedBy: R.pick(['USR-012', 'USR-013', 'USR-011']),
        status: R.pickw([['ACTIVE', 62], ['RELEASED', 38]]),
        releasedAt: null, releasedBy: null, ncrId: null, plantId: lot.plantId
      });
    }

    /* ------------------------------------------------------ rework orders -- */
    const reworkUnits = DB.all('units').filter((u) => u.status === 'REWORK');
    const rwGroups = U.groupBy(reworkUnits, 'woId');
    for (const [woId, units] of rwGroups) {
      const wo = DB.get('workOrders', woId);
      if (!wo) continue;
      const at = U.addHours(wo.actualStart || E, R.int(2, 20));
      const id = 'RWK-' + U.pad(++rwkSeq, 4);
      const done = R() < 0.62;
      DB.insert('reworkOrders', {
        id, number: 'RWK-26' + U.pad(rwkSeq, 3), sourceWoId: woId, sourceWoNumber: wo.number,
        itemId: wo.itemId, itemCode: wo.itemCode, qty: units.length,
        goodQty: done ? Math.round(units.length * (0.82 + R() * 0.16)) : 0,
        scrapQty: done ? Math.round(units.length * R() * 0.12) : 0,
        defectCodes: U.uniq(DB.all('unitDefects').filter((d) => units.some((u) => u.id === d.unitId)).map((d) => d.defectCode)).slice(0, 3),
        lineId: 'LN-REP-1', plantId: 'PL-FBD',
        raisedAt: at, raisedBy: wo.supervisorId,
        status: done ? 'COMPLETED' : R.pickw([['IN_PROGRESS', 55], ['OPEN', 45]]),
        completedAt: done ? U.addHours(at, R.int(4, 40)) : null,
        assignedTo: 'USR-019', costPerUnit: R.int(30, 260),
        instruction: 'Diagnose at repair cell, replace failed module, re-run full test flow, re-inspect cosmetics.'
      });
    }

    /* --------------------------------------------- line feeding / kanban -- */
    const rmItems = DB.all('items').filter((i) => i.type === 'RM' && i.abc !== 'C').slice(0, 90);
    for (const it of rmItems) {
      const lineId = R.pick(['LN-ASSY-1', 'LN-ASSY-2', 'LN-ASSY-3', 'LN-ASSY-4', 'LN-SMT-A', 'LN-SMT-B']);
      const binQty = R.int(200, 4000);
      const onHand = Math.round(binQty * (0.05 + R() * 1.1));
      DB.insert('kanbanCards', {
        id: 'KB-' + U.pad(++kbSeq, 4), itemId: it.id, itemCode: it.code, itemName: it.name,
        lineId, stationId: null, binQty, onHandQty: onHand,
        reorderPoint: Math.round(binQty * 0.35),
        status: onHand < binQty * 0.35 ? 'REPLENISH' : onHand < binQty * 0.15 ? 'CRITICAL' : 'OK',
        supplyLocation: 'WH-NOI-RM', lastReplenishedAt: U.addHours(E, -R.int(1, 60)),
        cycleMin: R.int(30, 240), plantId: 'PL-NOI'
      });
    }

    /* ----------------------------------------------------- cycle counts --- */
    for (let i = 0; i < 26; i++) {
      const at = U.addDays(E, -R.int(0, 60));
      const id = 'CC-' + U.pad(++ccSeq, 4);
      const wh = R.pick(['WH-NOI-RM', 'WH-NOI-FG', 'WH-FBD-FG']);
      const nLines = R.int(6, 22);
      let variances = 0, absVal = 0;
      const status = at < U.addDays(E, -2) ? 'POSTED' : R.pickw([['IN_PROGRESS', 50], ['OPEN', 50]]);
      for (let k = 0; k < nLines; k++) {
        const lot = R.pick(DB.all('lots').filter((l) => l.warehouseId === wh)) || R.pick(DB.all('lots'));
        if (!lot) continue;
        const sysQty = lot.qty;
        const drift = R() < 0.99 ? 0 : Math.round(sysQty * R.norm(0, 0.012));
        if (drift !== 0) { variances++; absVal += Math.abs(drift) * (DB.get('items', lot.itemId) || { stdCost: 0 }).stdCost; }
        DB.insert('cycleCountLines', {
          id: 'CCL-' + U.pad(++cclSeq, 6), countId: id, lotId: lot.id,
          itemId: lot.itemId, itemCode: lot.itemCode, locationId: lot.locationId,
          systemQty: sysQty, countedQty: sysQty + drift, variance: drift,
          countedBy: R.pick(['USR-015', 'USR-016', 'USR-017']),
          at, recount: Math.abs(drift) > sysQty * 0.05
        });
      }
      DB.insert('cycleCounts', {
        id, number: 'CC-26' + U.pad(ccSeq, 3), warehouseId: wh, plantId: DB.get('warehouses', wh).plantId,
        scheduledAt: at, status, lineCount: nLines, varianceCount: variances,
        accuracyPct: U.round(100 - (variances / Math.max(1, nLines)) * 100, 2),
        varianceValue: Math.round(absVal),
        countedBy: R.pick(['USR-015', 'USR-016']), approvedBy: status === 'POSTED' ? 'USR-015' : null,
        method: R.pickw([['ABC_CYCLE', 70], ['SPOT', 20], ['FULL', 10]])
      });
    }

    /* -------------------------------------------- material issues / picks -- */
    const activeWos = DB.all('workOrders').filter((w) => ['RELEASED', 'IN_PROGRESS', 'COMPLETED'].indexOf(w.status) >= 0 && w.dayOffset >= -12);
    for (const wo of activeWos) {
      const bom = wo.bomId ? DB.get('boms', wo.bomId) : null;
      if (!bom) continue;
      const bls = DB.where('bomLines', { bomId: bom.id });
      const plId = 'PL-' + U.pad(++plSeq, 5);
      DB.insert('pickLists', {
        id: plId, number: 'PICK-26' + U.pad(plSeq, 4), woId: wo.id, woNumber: wo.number,
        lineId: wo.lineId, plantId: wo.plantId,
        createdAt: wo.releasedAt || wo.createdAt, status: wo.status === 'COMPLETED' ? 'PICKED' : R.pickw([['PICKED', 70], ['PARTIAL', 20], ['OPEN', 10]]),
        pickedBy: R.pick(['USR-015', 'USR-016']), lineCount: bls.length
      });
      for (const bl of bls) {
        const need = Math.ceil(wo.qty * bl.qtyPer * (1 + bl.scrapPct / 100));
        const lot = DB.all('lots').filter((l) => l.itemId === bl.itemId && l.warehouseId === 'WH-NOI-RM')[0];
        DB.insert('pickListLines', {
          id: 'PLL-' + U.pad(++pllSeq, 6), pickListId: plId, woId: wo.id,
          itemId: bl.itemId, itemCode: bl.itemCode, requiredQty: need,
          pickedQty: wo.status === 'COMPLETED' ? need : Math.round(need * (0.6 + R() * 0.4)),
          lotId: lot ? lot.id : null, fromLoc: lot ? lot.locationId : null,
          toLoc: 'WH-NOI-WIP', status: wo.status === 'COMPLETED' ? 'PICKED' : 'OPEN', uom: bl.uom
        });
        if (wo.status === 'COMPLETED' && lot) {
          DB.insert('issues', {
            id: 'ISS-' + U.pad(++issSeq, 6), woId: wo.id, woNumber: wo.number,
            itemId: bl.itemId, itemCode: bl.itemCode, lotId: lot.id, qty: need,
            at: wo.actualStart || wo.plannedStart, method: bl.issueMethod,
            issuedBy: bl.issueMethod === 'BACKFLUSH' ? 'SYSTEM' : R.pick(['USR-015', 'USR-016']),
            fromWh: 'WH-NOI-RM', toWh: 'WH-NOI-WIP', plantId: wo.plantId
          });
        }
      }
    }

    /* ------------------------------------------------ label master/prints -- */
    const LABELS = [
      ['LT-UNIT', 'Device IMEI label', 'UNIT', '40 × 20 mm', 'Code128 + human readable IMEI, model, colour, MAC'],
      ['LT-BOX', 'Retail box label', 'BOX', '70 × 40 mm', 'EAN-13 + IMEI1/IMEI2 + BIS + TEC + country of origin'],
      ['LT-CTN', 'Master carton label', 'CARTON', '148 × 105 mm', 'GS1-128 SSCC, model, qty, PO, gross weight'],
      ['LT-PLT', 'Pallet label', 'PALLET', '210 × 148 mm', 'GS1-128 SSCC pallet, carton count, destination'],
      ['LT-WIP', 'WIP travel card', 'WIP', '100 × 70 mm', 'WO number, item, qty, route, DataMatrix']
    ];
    for (const [id, name, level, size, content] of LABELS) {
      DB.insert('labelTemplates', {
        id, code: id, name, level, size, content,
        symbology: level === 'CARTON' || level === 'PALLET' ? 'GS1-128' : level === 'BOX' ? 'EAN-13' : 'Code128',
        rev: String(R.int(1, 5)), status: 'ACTIVE', printerModel: 'Zebra ZT411 300 dpi',
        approvedBy: 'USR-011'
      });
    }
    for (let i = 0; i < 160; i++) {
      const at = U.addHours(E, -R.int(1, 400));
      const t = R.pick(LABELS);
      DB.insert('labelPrints', {
        id: 'LP-' + U.pad(++lpSeq, 6), templateId: t[0], level: t[2],
        at, qty: R.int(1, 240), printer: 'PRN-' + R.pick(['PACK1', 'PACK2', 'ASSY1', 'ASSY2']),
        userId: R.pick(['USR-016', 'USR-010', 'SYSTEM']), refType: 'WO',
        refId: R.pick(DB.all('workOrders')).id, reprint: R() < 0.08,
        reason: R() < 0.08 ? R.pick(['Damaged in applicator', 'Barcode grade C', 'Wrong variant']) : ''
      });
    }

    /* --------------------------------------------------------- shift logs -- */
    for (let d = -30; d <= 0; d++) {
      for (const sh of ['A', 'B', 'C']) {
        for (const line of DB.all('lines').filter((l) => l.plantId === 'PL-NOI' && l.shifts.indexOf(sh) >= 0)) {
          const start = U.addHours(U.startOfDay(U.addDays(E, d)), sh === 'A' ? 6 : sh === 'B' ? 14 : 22);
          if (start > E) continue;
          const hours = DB.all('oeeHours').filter((h) => h.lineId === line.id && h.at >= start && h.at < start + 8 * 3600000);
          if (!hours.length) continue;
          DB.insert('shiftLogs', {
            id: 'SL-' + U.pad(++slSeq, 6), lineId: line.id, plantId: line.plantId,
            date: U.dayKey(start), shift: sh, startAt: start, endAt: U.addHours(start, 8),
            supervisorId: R.pick(['USR-006', 'USR-007', 'USR-008', 'USR-009', 'USR-010']),
            plannedQty: Math.round(U.sumBy(hours, 'idealCph') * 0.9),
            producedQty: U.sumBy(hours, 'producedQty'),
            goodQty: U.sumBy(hours, 'goodQty'), scrapQty: U.sumBy(hours, 'scrapQty'),
            downMin: U.sumBy(hours, 'downMin'),
            oee: U.round(U.stats.mean(hours.map((h) => h.oee)), 4),
            manpower: line.crewSize - R.int(0, 3), absentees: R.int(0, 3),
            handover: R.pick([
              'Line running to plan. Feeder bank B needs watch on slot 12.',
              'Changeover completed in 32 min; first article approved.',
              'Two andon calls for material; replenishment cycle tightened.',
              'Aging rack 2 offline — maintenance order raised.',
              'Cosmetic rejects trending up on back cover; QA informed.',
              'No abnormality. 5S completed at end of shift.'
            ]),
            closed: true
          });
        }
      }
    }

    /* ------------------------------------------------- ERP / integration -- */
    const MSG_TYPES = [
      ['SO_IMPORT', 'Sales order import', 'INBOUND'],
      ['ITEM_MASTER', 'Item master sync', 'INBOUND'],
      ['BOM_SYNC', 'Bill of material sync', 'INBOUND'],
      ['PO_IMPORT', 'Purchase order import', 'INBOUND'],
      ['GR_POST', 'Goods receipt posting', 'OUTBOUND'],
      ['GI_POST', 'Goods issue posting', 'OUTBOUND'],
      ['CONF_POST', 'Production confirmation posting', 'OUTBOUND'],
      ['FG_RECEIPT', 'Finished goods receipt', 'OUTBOUND'],
      ['SHIP_ASN', 'Advance shipping notice', 'OUTBOUND'],
      ['SERIAL_FILE', 'Serial / IMEI file to customer', 'OUTBOUND']
    ];
    for (let i = 0; i < 420; i++) {
      const [code, name, dir] = R.pick(MSG_TYPES);
      const at = U.addHours(E, -R.int(0, 720));
      const failed = R() < 0.035;
      DB.insert('erpMessages', {
        id: 'ERP-' + U.pad(++erpSeq, 6), type: code, name, direction: dir, at,
        status: failed ? (R() < 0.5 ? 'FAILED' : 'RETRY') : 'PROCESSED',
        payloadRef: code + '_' + U.pad(R.int(1, 999999), 6) + '.json',
        records: R.int(1, 800), durationMs: R.int(40, 4200),
        error: failed ? R.pick([
          'Mapping error: plant NOI not found for company code 1000',
          'Duplicate document number — idempotency key already processed',
          'HTTP 502 from ERP gateway',
          'Field MATNR exceeds 18 characters',
          'Posting period 08/2026 not open'
        ]) : null,
        retries: failed ? R.int(1, 4) : 0,
        endpoint: 'https://erp.nxtcell.in/api/v2/' + code.toLowerCase()
      });
    }
    for (let i = 0; i < 220; i++) {
      const at = U.addHours(E, -R.int(0, 400));
      DB.insert('interfaceLogs', {
        id: 'IFL-' + U.pad(++ifSeq, 6), at,
        system: R.pick(['ERP (SAP S/4HANA)', 'GSMA IMEI DB', 'DoT ICDR / Device Setu', 'WMS', 'SMT line PLC', 'Test station gateway', 'Label printer service']),
        direction: R.pick(['IN', 'OUT']),
        level: R.pickw([['INFO', 84], ['WARN', 12], ['ERROR', 4]]),
        message: R.pick([
          'Heartbeat OK', 'Batch processed successfully', 'Connection re-established after timeout',
          'Certificate expires in 21 days', 'Rate limit reached — backing off 30 s',
          'Schema version mismatch, applied compatibility mapping', 'Queue depth 128 messages'
        ]),
        durationMs: R.int(5, 3000), correlationId: U.hashStr('c' + i).toString(16)
      });
    }
    for (let i = 0; i < 40; i++) {
      const at = U.addDays(E, -R.int(0, 90));
      const kind = R.pick(['ICDR_IMEI', 'GS1_CATALOGUE', 'CUSTOMER_SERIAL', 'BIS_REPORT', 'GSMA_TAC']);
      DB.insert('exportJobs', {
        id: 'EXP-' + U.pad(++expSeq, 5), type: kind, at,
        status: R.pickw([['COMPLETED', 88], ['FAILED', 6], ['RUNNING', 6]]),
        records: R.int(200, 60000), fileName: kind.toLowerCase() + '_' + U.dayKey(at) + '.csv',
        sizeKb: R.int(40, 9000), destination: {
          ICDR_IMEI: 'https://icdr.gov.in/devicesetu/api/imei',
          GS1_CATALOGUE: 'GS1 India DataKart',
          CUSTOMER_SERIAL: 'SFTP customer drop',
          BIS_REPORT: 'BIS CRS portal',
          GSMA_TAC: 'GSMA IMEI database'
        }[kind],
        requestedBy: 'USR-021', checksum: U.hashStr(kind + i).toString(16)
      });
    }
    for (let i = 0; i < 6; i++) {
      DB.insert('apiKeys', {
        id: 'KEY-' + U.pad(i + 1, 3),
        name: ['ERP outbound connector', 'WMS bridge', 'Line PLC gateway', 'Test station gateway', 'Analytics read-only', 'Customer serial API'][i],
        prefix: 'nxt_' + U.hashStr('k' + i).toString(36).slice(0, 8),
        scopes: i === 4 ? ['read'] : ['read', 'write'],
        createdAt: U.addDays(E, -R.int(30, 400)), createdBy: 'USR-021',
        lastUsedAt: U.addHours(E, -R.int(0, 200)),
        expiresAt: U.addDays(E, R.int(30, 400)),
        status: R.pickw([['ACTIVE', 84], ['ROTATING', 16]]),
        rateLimit: 600
      });
    }

    /* ------------------------------------------- machine signals / energy -- */
    for (const line of DB.all('lines').filter((l) => l.plantId === 'PL-NOI')) {
      for (let h = 0; h < 48; h++) {
        const at = U.addHours(E, -h);
        DB.insert('machineSignals', {
          id: 'MSG-' + U.pad(++msSeq, 6), lineId: line.id, at,
          state: R.pickw([['RUN', 76], ['IDLE', 13], ['STOP', 8], ['SETUP', 3]]),
          cycleCount: R.int(200, 900), rejects: R.int(0, 14),
          temperatureC: U.round(R.norm(26, 2), 1), humidityPct: U.round(R.norm(48, 5), 1),
          esdOk: R() > 0.02, airPressureBar: U.round(R.norm(5.8, 0.2), 2)
        });
        DB.insert('energyReadings', {
          id: 'ENR-' + U.pad(++enSeq, 6), lineId: line.id, at,
          kwh: U.round(R.norm(line.id.indexOf('SMT') >= 0 ? 92 : 34, 8), 2),
          kwhPerUnit: U.round(R.norm(line.id.indexOf('SMT') >= 0 ? 0.11 : 0.05, 0.012), 4),
          powerFactor: U.round(R.norm(0.94, 0.02), 3)
        });
      }
    }

    /* ------------------------------------------------------ notifications -- */
    const notes = [
      ['warn', 'Material shortage risk', 'RM-ROXPRO-LCD coverage is 1.4 days against the released plan for Line 1.', '#/materials/shortages', 'high'],
      ['error', 'Line 2 andon — maintenance', 'RF test set on LN-ASSY-2 failed self-check. Maintenance order MO-26 raised.', '#/andon', 'high'],
      ['info', 'CAPA due in 3 days', 'CAPA-2604 effectiveness verification is due on Friday.', '#/quality/capa', 'normal'],
      ['warn', 'Calibration overdue', '3 torque fixtures are past their calibration due date.', '#/quality/calibration', 'high'],
      ['info', 'ICDR upload completed', '58,400 IMEIs uploaded to Device Setu and acknowledged.', '#/serialization/exports', 'normal'],
      ['warn', 'AQL rejection', 'OQA lot audit rejected on FG-NX-ROXPRO — 2 major defects against Ac 1.', '#/quality/inspections', 'high'],
      ['info', 'Shift A closed', 'Line 1 achieved 91.2% OEE against a target of 85%.', '#/oee', 'low'],
      ['error', 'ERP interface failure', 'CONF_POST failed 3 times — posting period not open.', '#/integration/erp', 'high']
    ];
    notes.forEach((n, i) => {
      DB.insert('notifications', {
        id: 'NTF-' + U.pad(i + 1, 4), at: U.addHours(E, -R.int(0, 40)),
        kind: n[0], title: n[1], body: n[2], link: n[3], priority: n[4],
        audience: 'ALL', plantId: 'PL-NOI', read: i > 4
      });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

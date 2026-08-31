/* ==========================================================================
 * Nxtcell MES — seed/20-resources.js
 * Work centres, production lines, stations, tools & fixtures, equipment assets.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.resources = function (ctx) {
    const R = ctx.rng;

    /* --------------------------------------------------- work centres ----- */
    const WCS = [
      ['WC-SMT', 'Surface Mount Technology', 'PL-NOI', 'SMT', 2, 1180, 'Automated placement, reflow and inspection of main boards'],
      ['WC-ASSY', 'Device Assembly', 'PL-NOI', 'ASSEMBLY', 4, 940, 'Manual + semi-automatic device build'],
      ['WC-TEST', 'Test & Calibration', 'PL-NOI', 'TEST', 3, 1620, 'IMEI write, RF calibration, functional and aging test'],
      ['WC-PACK', 'Packing & Aggregation', 'PL-NOI', 'PACK', 2, 610, 'Retail pack, label, carton and pallet aggregation'],
      ['WC-KIT', 'Accessory Kitting', 'PL-NOI', 'PACK', 1, 480, 'Audio and wearable kitting and packing'],
      ['WC-REP', 'Repair & Refurbishment', 'PL-FBD', 'REPAIR', 1, 720, 'Field return analysis, board-level repair, refurbishment']
    ];
    for (const [id, name, plantId, type, crewSize, ratePerHr, desc] of WCS) {
      DB.insert('workCenters', {
        id, code: id.replace('WC-', ''), name, plantId, type, description: desc,
        defaultCrewSize: crewSize, costRatePerHour: ratePerHr,
        efficiencyPct: U.round(R.norm(96, 2), 1), utilisationTargetPct: 85,
        capacityUnit: 'MIN', active: true
      });
    }

    /* ---------------------------------------------------------- lines ----- */
    const LINES = [
      ['LN-SMT-A', 'SMT Line A', 'WC-SMT', 'PL-NOI', ['A', 'B', 'C'], 2, 'Panasonic NPM-W2 ×3', 42000],
      ['LN-SMT-B', 'SMT Line B', 'WC-SMT', 'PL-NOI', ['A', 'B'], 2, 'Yamaha YSM20R ×2', 34000],
      ['LN-ASSY-1', 'Assembly Line 1', 'WC-ASSY', 'PL-NOI', ['A', 'B', 'C'], 26, 'Smartphone — high runner', 15000],
      ['LN-ASSY-2', 'Assembly Line 2', 'WC-ASSY', 'PL-NOI', ['A', 'B'], 26, 'Smartphone — 5G', 13000],
      ['LN-ASSY-3', 'Assembly Line 3', 'WC-ASSY', 'PL-NOI', ['A', 'B', 'C'], 22, 'Smartphone / tablet flex line', 11000],
      ['LN-ASSY-4', 'Assembly Line 4', 'WC-ASSY', 'PL-NOI', ['A', 'B'], 18, 'Feature phone SKD', 22000],
      ['LN-PACK-1', 'Packing Line 1', 'WC-PACK', 'PL-NOI', ['A', 'B', 'C'], 12, 'Smartphone retail pack', 20000],
      ['LN-PACK-2', 'Packing Line 2', 'WC-PACK', 'PL-NOI', ['A', 'B'], 10, 'Feature phone retail pack', 26000],
      ['LN-KIT-1', 'Kitting Line 1', 'WC-KIT', 'PL-NOI', ['A'], 8, 'Audio & wearable', 9000],
      ['LN-REP-1', 'Repair Cell', 'WC-REP', 'PL-FBD', ['A'], 6, 'Field return & rework', 600]
    ];
    for (const [id, name, wcId, plantId, shifts, crew, note, capDay] of LINES) {
      DB.insert('lines', {
        id, code: id.replace('LN-', ''), name, workCenterId: wcId, plantId,
        shifts, crewSize: crew, note, capacityPerDay: capDay,
        status: 'IDLE', currentWoId: null, currentItemId: null,
        oeeTargetPct: 85, taktSec: null, active: true,
        commissionedAt: U.addDays(ctx.epoch, -R.int(200, 800)),
        andonState: 'GREEN'
      });
    }

    /* -------------------------------------------------- routing templates -- */
    // [seq, code, name, workCentre, lineGroup, setupMin, cycleSecBase, flags]
    const T_SMT = [
      [10, 'PASTE', 'Solder paste printing', 'WC-SMT', 18, 3.1, { auto: true, spc: 'PASTE_HT' }],
      [20, 'SPI', 'Solder paste inspection', 'WC-SMT', 4, 2.4, { auto: true, insp: 'SPI' }],
      [30, 'PNP1', 'Chip placement (high speed)', 'WC-SMT', 22, 5.8, { auto: true }],
      [40, 'PNP2', 'Fine-pitch placement', 'WC-SMT', 22, 6.4, { auto: true }],
      [50, 'REFLOW', 'Reflow soldering', 'WC-SMT', 35, 3.0, { auto: true, spc: 'REFLOW_PEAK' }],
      [60, 'AOI', 'Automated optical inspection', 'WC-SMT', 6, 4.2, { auto: true, insp: 'AOI' }],
      [70, 'XRAY', 'X-ray inspection (BGA)', 'WC-SMT', 8, 9.0, { auto: true, sample: 0.05 }],
      [80, 'DEPANEL', 'Router depanel', 'WC-SMT', 6, 3.6, { auto: true }],
      [90, 'ICT', 'In-circuit test', 'WC-SMT', 12, 11.0, { test: true, insp: 'ICT' }],
      [100, 'SHIELD', 'Shield can attach', 'WC-SMT', 5, 6.5, {}]
    ];
    const T_ASSY = [
      [10, 'PREP', 'PCBA preparation & kitting', 'WC-ASSY', 8, 12, {}],
      [20, 'CAM', 'Camera module assembly', 'WC-ASSY', 6, 14, { spc: 'CAM_TORQUE' }],
      [30, 'LCD', 'Display bonding', 'WC-ASSY', 10, 18, { spc: 'LCD_PRESS' }],
      [40, 'BATT', 'Battery installation', 'WC-ASSY', 5, 11, {}],
      [50, 'CLOSE', 'Housing close & adhesive', 'WC-ASSY', 6, 15, {}],
      [60, 'SCREW', 'Automated screw fastening', 'WC-ASSY', 4, 9, { auto: true, spc: 'SCREW_TORQUE' }],
      [70, 'IMEI', 'IMEI write & software download', 'WC-TEST', 12, 42, { serial: true, test: true }],
      [80, 'RFCAL', 'RF calibration', 'WC-TEST', 16, 38, { test: true, spc: 'RF_TXPWR' }],
      [90, 'WLAN', 'Wi-Fi / BT / GNSS verification', 'WC-TEST', 6, 22, { test: true }],
      [100, 'FUNC', 'Functional test (touch, sensors, audio, camera)', 'WC-TEST', 6, 34, { test: true, insp: 'FUNC' }],
      [110, 'AGING', 'Aging / burn-in', 'WC-TEST', 0, 8, { auto: true, batch: 60 }],
      [120, 'COSM', 'Cosmetic inspection', 'WC-ASSY', 2, 9, { insp: 'COSM' }],
      [130, 'FQC', 'Final quality check', 'WC-ASSY', 2, 16, { insp: 'FQC', serial: true }]
    ];
    const T_ASSY_FEATURE = [
      [10, 'PREP', 'PCBA preparation & kitting', 'WC-ASSY', 6, 8, {}],
      [20, 'LCD', 'Display & keypad assembly', 'WC-ASSY', 8, 12, {}],
      [30, 'CLOSE', 'Housing close', 'WC-ASSY', 5, 9, {}],
      [40, 'SCREW', 'Screw fastening', 'WC-ASSY', 3, 6, { spc: 'SCREW_TORQUE' }],
      [50, 'IMEI', 'IMEI write & software load', 'WC-TEST', 8, 24, { serial: true, test: true }],
      [60, 'RFCAL', 'RF calibration (GSM)', 'WC-TEST', 10, 20, { test: true, spc: 'RF_TXPWR' }],
      [70, 'FUNC', 'Functional test', 'WC-TEST', 4, 18, { test: true, insp: 'FUNC' }],
      [80, 'BATT', 'Battery fit & charge check', 'WC-ASSY', 3, 8, {}],
      [90, 'FQC', 'Final quality check', 'WC-ASSY', 2, 11, { insp: 'FQC', serial: true }]
    ];
    const T_PACK = [
      [10, 'KIT', 'Accessory kitting', 'WC-PACK', 6, 9, {}],
      [20, 'LABEL', 'Label print & apply', 'WC-PACK', 4, 5, { serial: true, auto: true }],
      [30, 'BOXP', 'Box packing', 'WC-PACK', 3, 8, {}],
      [40, 'WEIGH', 'Check-weigh & seal', 'WC-PACK', 2, 4, { auto: true, spc: 'PACK_WT' }],
      [50, 'CARTON', 'Carton aggregation', 'WC-PACK', 2, 3, { serial: true, batch: 20 }],
      [60, 'PALLET', 'Palletise & wrap', 'WC-PACK', 4, 2, { batch: 800 }],
      [70, 'OQA', 'Outgoing quality audit (AQL)', 'WC-PACK', 0, 2, { insp: 'OQA', sample: 0.02 }]
    ];
    const T_KIT = [
      [10, 'INCOM', 'Module incoming verification', 'WC-KIT', 4, 6, { insp: 'IQC' }],
      [20, 'PAIR', 'Pairing & firmware check', 'WC-KIT', 6, 18, { test: true, serial: true }],
      [30, 'KIT', 'Kitting & insert', 'WC-KIT', 3, 8, {}],
      [40, 'BOXP', 'Box packing & seal', 'WC-KIT', 2, 6, {}],
      [50, 'CARTON', 'Carton aggregation', 'WC-KIT', 2, 3, { serial: true, batch: 50 }],
      [60, 'OQA', 'Outgoing quality audit (AQL)', 'WC-KIT', 0, 2, { insp: 'OQA', sample: 0.02 }]
    ];

    MES.seed.ROUTING_TEMPLATES = { T_SMT, T_ASSY, T_ASSY_FEATURE, T_PACK, T_KIT };

    /* ------------------------------------------------------- stations ----- */
    // Stations are physical positions on a line; each carries the operation it
    // performs, an IP-addressable terminal and (where relevant) a test asset.
    const stationLines = {
      'LN-SMT-A': T_SMT, 'LN-SMT-B': T_SMT,
      'LN-ASSY-1': T_ASSY, 'LN-ASSY-2': T_ASSY, 'LN-ASSY-3': T_ASSY,
      'LN-ASSY-4': T_ASSY_FEATURE,
      'LN-PACK-1': T_PACK, 'LN-PACK-2': T_PACK,
      'LN-KIT-1': T_KIT
    };
    let ipHost = 20;
    for (const lineId of Object.keys(stationLines)) {
      const tmpl = stationLines[lineId];
      const line = DB.get('lines', lineId);
      tmpl.forEach((op, i) => {
        const id = 'ST-' + lineId.replace('LN-', '') + '-' + U.pad(op[0], 3);
        DB.insert('stations', {
          id, code: id.replace('ST-', ''),
          name: line.name + ' · ' + op[2],
          lineId, plantId: line.plantId, workCenterId: op[3],
          opCode: op[1], seq: op[0], position: i + 1,
          terminalIp: '10.42.' + (lineId.indexOf('SMT') >= 0 ? 10 : lineId.indexOf('PACK') >= 0 ? 30 : 20) + '.' + (ipHost++),
          type: op[6].auto ? 'AUTOMATED' : op[6].test ? 'TEST' : 'MANUAL',
          serialCapture: !!op[6].serial,
          inspectionCode: op[6].insp || null,
          spcChar: op[6].spc || null,
          batchSize: op[6].batch || 1,
          samplePct: op[6].sample || null,
          status: 'IDLE', currentOperatorId: null, active: true,
          lastHeartbeat: ctx.epoch
        });
      });
    }
    // Repair cell single station
    DB.insert('stations', {
      id: 'ST-REP-1-010', code: 'REP-1-010', name: 'Repair Cell · Board-level repair',
      lineId: 'LN-REP-1', plantId: 'PL-FBD', workCenterId: 'WC-REP', opCode: 'REPAIR',
      seq: 10, position: 1, terminalIp: '10.42.60.11', type: 'MANUAL', serialCapture: true,
      inspectionCode: null, spcChar: null, batchSize: 1, samplePct: null,
      status: 'IDLE', currentOperatorId: null, active: true, lastHeartbeat: ctx.epoch
    });

    /* ------------------------------------------------------ tools/jigs ----- */
    const toolDefs = [];
    for (const p of MES.seed.PRODUCTS) {
      if (p.cls === 'ASSY') {
        toolDefs.push(['TL-STN-' + p.code, 'SMT stencil — ' + p.name, 'STENCIL', 'WC-SMT', 60000, 'shots']);
        toolDefs.push(['TL-ICT-' + p.code, 'ICT fixture — ' + p.name, 'FIXTURE', 'WC-SMT', 250000, 'cycles']);
      }
      if (p.cls !== 'KIT') {
        toolDefs.push(['TL-RF-' + p.code, 'RF cal fixture — ' + p.name, 'FIXTURE', 'WC-TEST', 400000, 'cycles']);
        toolDefs.push(['TL-JIG-' + p.code, 'Assembly jig set — ' + p.name, 'JIG', 'WC-ASSY', 500000, 'cycles']);
      }
    }
    for (const [id, name, type, wcId, life, unit] of toolDefs) {
      const used = R.int(0, Math.floor(life * 0.85));
      DB.insert('tools', {
        id, code: id.replace('TL-', ''), name, type, workCenterId: wcId,
        lifeLimit: life, lifeUsed: used, lifeUnit: unit,
        status: used / life > 0.9 ? 'DUE_REPLACEMENT' : 'AVAILABLE',
        location: 'Tool crib ' + (type === 'STENCIL' ? 'A' : 'B'),
        lastCalibratedAt: U.addDays(ctx.epoch, -R.int(5, 160)),
        calibrationDueAt: U.addDays(ctx.epoch, R.int(-10, 200)),
        ownerId: 'USR-018', cost: R.int(20000, 480000)
      });
    }

    /* --------------------------------------------------------- assets ----- */
    const ASSET_DEFS = [
      ['Solder paste printer', 'DEK NeoHorizon iX', 'LN-SMT-A', 'PASTE', 9400000, 720],
      ['Solder paste inspection', 'Koh Young KY8030-3', 'LN-SMT-A', 'SPI', 6200000, 900],
      ['Chip mounter (high speed)', 'Panasonic NPM-W2', 'LN-SMT-A', 'PNP1', 21000000, 640],
      ['Chip mounter (fine pitch)', 'Panasonic NPM-D3', 'LN-SMT-A', 'PNP2', 24000000, 610],
      ['Reflow oven', 'Heller 1913 MK5 (12-zone)', 'LN-SMT-A', 'REFLOW', 8600000, 800],
      ['AOI system', 'Omron VT-S730', 'LN-SMT-A', 'AOI', 5400000, 860],
      ['X-ray inspection', 'Nordson XD7600NT', 'LN-SMT-A', 'XRAY', 11800000, 1200],
      ['Router depanel', 'Getech GAM330AT', 'LN-SMT-A', 'DEPANEL', 2100000, 700],
      ['ICT tester', 'Keysight i3070', 'LN-SMT-A', 'ICT', 13200000, 980],
      ['Solder paste printer', 'DEK Horizon 03iX', 'LN-SMT-B', 'PASTE', 7200000, 640],
      ['Solder paste inspection', 'Koh Young KY8030-2', 'LN-SMT-B', 'SPI', 5100000, 840],
      ['Chip mounter', 'Yamaha YSM20R', 'LN-SMT-B', 'PNP1', 16500000, 590],
      ['Chip mounter', 'Yamaha YSM10', 'LN-SMT-B', 'PNP2', 12800000, 560],
      ['Reflow oven', 'Rehm VXP+ (10-zone)', 'LN-SMT-B', 'REFLOW', 6900000, 760],
      ['AOI system', 'Saki BF-3Di', 'LN-SMT-B', 'AOI', 4700000, 820],
      ['ICT tester', 'Takaya APT-1400F', 'LN-SMT-B', 'ICT', 9800000, 940],
      ['Automated screwdriver', 'Kolver K-Duo robotic cell', 'LN-ASSY-1', 'SCREW', 1900000, 420],
      ['IMEI programming station', 'Nxtcell IMEI-Writer v3', 'LN-ASSY-1', 'IMEI', 850000, 380],
      ['RF test set', 'Rohde & Schwarz CMW500', 'LN-ASSY-1', 'RFCAL', 7400000, 1150],
      ['Aging rack', 'Custom 240-slot burn-in rack', 'LN-ASSY-1', 'AGING', 1600000, 240],
      ['Automated screwdriver', 'Kolver K-Duo robotic cell', 'LN-ASSY-2', 'SCREW', 1900000, 420],
      ['IMEI programming station', 'Nxtcell IMEI-Writer v3', 'LN-ASSY-2', 'IMEI', 850000, 380],
      ['RF test set', 'Rohde & Schwarz CMW500', 'LN-ASSY-2', 'RFCAL', 7400000, 1150],
      ['5G NR test set', 'Keysight UXM 5G E7515B', 'LN-ASSY-2', 'RFCAL', 18900000, 1600],
      ['Aging rack', 'Custom 240-slot burn-in rack', 'LN-ASSY-2', 'AGING', 1600000, 240],
      ['IMEI programming station', 'Nxtcell IMEI-Writer v3', 'LN-ASSY-3', 'IMEI', 850000, 380],
      ['RF test set', 'Anritsu MT8821C', 'LN-ASSY-3', 'RFCAL', 6100000, 1050],
      ['Aging rack', 'Custom 160-slot burn-in rack', 'LN-ASSY-3', 'AGING', 1200000, 220],
      ['IMEI programming station', 'Nxtcell IMEI-Writer v2', 'LN-ASSY-4', 'IMEI', 620000, 320],
      ['GSM test set', 'Anritsu MT8815B', 'LN-ASSY-4', 'RFCAL', 2800000, 780],
      ['Label print & apply', 'Zebra ZE511 print engine', 'LN-PACK-1', 'LABEL', 1450000, 280],
      ['Check-weigher', 'Mettler-Toledo C33 PlusLine', 'LN-PACK-1', 'WEIGH', 2200000, 360],
      ['Carton sealer', 'Siat SM11', 'LN-PACK-1', 'CARTON', 780000, 220],
      ['Label print & apply', 'Zebra ZE511 print engine', 'LN-PACK-2', 'LABEL', 1450000, 280],
      ['Check-weigher', 'Mettler-Toledo C31', 'LN-PACK-2', 'WEIGH', 1600000, 340],
      ['Pallet wrapper', 'Robopac Rotoplat 508', 'LN-PACK-2', 'PALLET', 1100000, 260],
      ['TWS pairing bench', 'Nxtcell AudioTest v1', 'LN-KIT-1', 'PAIR', 460000, 240],
      ['Hot air rework station', 'JBC JTSE-2A', 'LN-REP-1', 'REPAIR', 320000, 180],
      ['Nitrogen generator', 'Atlas Copco NGP 7+', null, 'UTILITY', 4200000, 500],
      ['Air compressor', 'Atlas Copco GA30 VSD+', null, 'UTILITY', 3100000, 480],
      ['Chiller plant', 'Voltas 60 TR screw chiller', null, 'UTILITY', 5800000, 520],
      ['Diesel generator', 'Cummins 750 kVA', null, 'UTILITY', 6500000, 600],
      ['ESD ionising blower bank', 'Simco-Ion Aerostat', null, 'UTILITY', 240000, 120]
    ];
    let assetSeq = 0;
    for (const [name, model, lineId, opCode, capex, ratePerHr] of ASSET_DEFS) {
      const id = 'AST-' + U.pad(++assetSeq, 4);
      const criticality = capex > 10000000 ? 'A' : capex > 3000000 ? 'B' : 'C';
      DB.insert('assets', {
        id, code: id.replace('AST-', 'EQ'), name, model,
        lineId, opCode, plantId: lineId ? DB.get('lines', lineId).plantId : 'PL-NOI',
        serialNo: 'SN' + U.pad(R.int(100000, 999999), 6),
        manufacturer: model.split(' ')[0],
        installedAt: U.addDays(ctx.epoch, -R.int(120, 900)),
        capex, ratePerHour: ratePerHr, criticality,
        status: 'RUNNING', condition: R.pickw([['GOOD', 78], ['FAIR', 18], ['ATTENTION', 4]]),
        runningHours: R.int(1200, 9800),
        mtbfHours: U.round(R.norm(criticality === 'A' ? 260 : 400, 60), 0),
        mttrMin: U.round(R.norm(criticality === 'A' ? 52 : 34, 12), 0),
        lastServiceAt: U.addDays(ctx.epoch, -R.int(3, 90)),
        nextServiceAt: U.addDays(ctx.epoch, R.int(-6, 60)),
        warrantyTo: U.addDays(ctx.epoch, R.int(-200, 700)),
        supplierId: null, location: lineId || 'Utility block'
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

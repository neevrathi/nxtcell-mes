/* ==========================================================================
 * Nxtcell MES — seed/30-bom-routing.js
 * Multi-level bills of material (FG -> device -> PCBA) and product routings.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.bomRouting = function (ctx) {
    const R = ctx.rng;
    const P = MES.seed.PRODUCTS;
    const T = MES.seed.ROUTING_TEMPLATES;
    const has = (code) => !!DB.first('items', { code });

    let bomSeq = 0, lineSeq = 0, rtSeq = 0, opSeq = 0;

    function mkBom(parentCode, kind, lines, opts) {
      const parent = DB.first('items', { code: parentCode });
      if (!parent) return null;
      const id = 'BOM-' + U.pad(++bomSeq, 4);
      const bom = DB.insert('boms', Object.assign({
        id, code: parentCode + '/R' + (opts && opts.rev ? opts.rev : '01'),
        itemId: parent.id, itemCode: parentCode, kind,
        rev: (opts && opts.rev) || '01', status: 'ACTIVE',
        baseQty: 1, uom: parent.uom,
        validFrom: U.addDays(ctx.epoch, -R.int(90, 400)), validTo: null,
        approvedBy: 'USR-011', approvedAt: U.addDays(ctx.epoch, -R.int(60, 380)),
        ecn: null, notes: '', lineCount: lines.length,
        plantId: 'PL-NOI'
      }, opts || {}));
      for (const [childCode, qty, scrapPct, note, opSeqRef] of lines) {
        const child = DB.first('items', { code: childCode });
        if (!child) continue;
        DB.insert('bomLines', {
          id: 'BL-' + U.pad(++lineSeq, 5), bomId: id, parentItemId: parent.id,
          pos: (lineSeq % 1000) * 10,
          itemId: child.id, itemCode: childCode, itemName: child.name,
          qtyPer: qty, uom: child.uom, scrapPct: scrapPct || 0,
          issueMethod: child.type === 'PKG' || child.group === 'RM-PASS' ? 'BACKFLUSH' : 'PICK',
          opSeq: opSeqRef || 10, note: note || '',
          substitutable: child.group === 'RM-PASS' || child.group === 'ACC-INBOX',
          critical: ['RM-SEMI', 'RM-BATT', 'RM-DISP'].indexOf(child.group) >= 0
        });
      }
      return bom;
    }

    function mkRouting(itemCode, tmpl, lineIds, cph, opts) {
      const item = DB.first('items', { code: itemCode });
      if (!item) return null;
      const id = 'RT-' + U.pad(++rtSeq, 4);
      const rt = DB.insert('routings', Object.assign({
        id, code: itemCode + '/RT01', itemId: item.id, itemCode,
        rev: '01', status: 'ACTIVE', plantId: 'PL-NOI',
        allowedLines: lineIds, standardCph: cph,
        validFrom: U.addDays(ctx.epoch, -R.int(90, 400)),
        approvedBy: 'USR-006', approvedAt: U.addDays(ctx.epoch, -R.int(60, 380)),
        opCount: tmpl.length, notes: ''
      }, opts || {}));
      // scale the template cycle times so the line hits the product's target rate
      const baseSum = tmpl.reduce((a, o) => a + o[5], 0);
      const targetSum = 3600 / cph * tmpl.length * 0.92;
      const k = targetSum / baseSum;
      for (const [seq, code, name, wc, setup, cyc, flags] of tmpl) {
        DB.insert('routingOps', {
          id: 'RO-' + U.pad(++opSeq, 5), routingId: id, itemId: item.id,
          seq, opCode: code, name, workCenterId: wc,
          setupMin: setup, cycleSec: U.round(cyc * k, 2),
          labourStdSec: U.round(cyc * k * (flags.auto ? 0.15 : 0.93), 2),
          queueMin: flags.auto ? 2 : 4, moveMin: 1,
          crewSize: flags.auto ? 0.5 : 1,
          serialCapture: !!flags.serial, isTest: !!flags.test, isAuto: !!flags.auto,
          inspectionCode: flags.insp || null, spcChar: flags.spc || null,
          batchSize: flags.batch || 1, samplePct: flags.sample || null,
          milestone: seq === tmpl[tmpl.length - 1][0],
          backflush: true, sopId: null,
          yieldPct: U.round(100 - Math.abs(R.norm(flags.test ? 0.9 : flags.auto ? 0.35 : 0.28, 0.18)), 3)
        });
      }
      return rt;
    }

    /* ---------------------------------------------------------- per SKU --- */
    for (const p of P) {
      const fgCode = 'FG-' + p.brand.toUpperCase().slice(0, 3) + '-' + p.code;
      const devCode = 'SF-' + p.code + '-DEV';
      const pcbaCode = 'SF-' + p.code + '-PCBA';
      const boxItem = p.cls === 'KIT' ? 'PK-BOX-A'
        : p.code === 'FLEXPAD1' ? 'PK-BOX-L'
          : p.cls === 'FEATURE' ? 'PK-BOX-S' : 'PK-BOX-M';
      const ctnItem = 'PK-CTN-' + U.pad(p.pack, 2);

      /* ---- level 0 : retail pack ---- */
      if (p.cls === 'KIT') {
        mkBom(fgCode, 'PACK', [
          ['RM-' + p.code + '-MOD', 1, 0.15, 'Imported module'],
          ['RM-' + p.code + '-CBL', 1, 0.1, 'Charging cable'],
          [boxItem, 1, 0.4, 'Retail box'],
          ['PK-TRAY', 1, 0.3, ''],
          ['PK-MANUAL', 1, 0.2, ''],
          ['PK-LBL-IMEI', 1, 0.5, 'Serial / barcode label'],
          ['PK-LBL-SEAL', 2, 0.6, ''],
          [has(ctnItem) ? ctnItem : 'PK-CTN-50', 1 / p.pack, 0.2, 'Master carton']
        ]);
      } else {
        const packLines = [
          [devCode, 1, 0.05, 'Assembled device'],
          [boxItem, 1, 0.4, 'Retail box'],
          ['PK-TRAY', 1, 0.3, ''],
          ['PK-MANUAL', 1, 0.2, ''],
          ['PK-LBL-IMEI', 1, 0.5, 'IMEI / EAN label'],
          ['PK-LBL-SEAL', 2, 0.6, ''],
          ['ACC-SIMPIN', p.cls === 'FEATURE' ? 0 : 1, 0.3, ''],
          [p.extra.indexOf('18W') >= 0 ? 'ACC-CHG18W' : 'ACC-CHG10W', 1, 0.2, 'In-box charger'],
          [p.cls === 'FEATURE' ? 'ACC-CBL-MI' : 'ACC-CBL-C', 1, 0.2, ''],
          [p.cls === 'FEATURE' ? 'ACC-EARPH' : 'ACC-PROT', 1, 0.3, ''],
          [has(ctnItem) ? ctnItem : 'PK-CTN-20', 1 / p.pack, 0.2, 'Master carton']
        ].filter((l) => l[1] > 0);
        mkBom(fgCode, 'PACK', packLines);

        /* ---- level 1 : assembled device ---- */
        const devLines = [
          [p.cls === 'ASSY' ? pcbaCode : 'RM-' + p.code + '-PCBA', 1, 0.4, 'Main board'],
          ['RM-' + p.code + '-LCD', 1, 0.35, 'Display module', 30],
          ['RM-' + p.code + '-BAT', 1, 0.15, 'Battery pack', 40],
          ['RM-' + p.code + '-HSG', 1, 0.5, 'Housing kit', 50],
          ['RM-' + p.code + '-SPK', 1, 0.2, 'Acoustics', 20],
          ['RM-' + p.code + '-FPC', 1, 0.25, 'Charging FPC', 10],
          ['RM-MECH-SCRW', p.cls === 'FEATURE' ? 6 : 12, 1.2, '', 60],
          ['RM-MECH-ADHV', p.cls === 'FEATURE' ? 0 : 1, 0.8, 'Adhesive frame', 50],
          ['RM-CONN-SIM', 1, 0.3, '', 50],
          ['RM-MECH-VIB', p.cls === 'FEATURE' ? 0 : 1, 0.2, '', 20],
          ['RM-MECH-FP', p.extra.indexOf('fingerprint') >= 0 ? 1 : 0, 0.2, '', 20]
        ];
        if (p.cam !== '—') {
          devLines.push(['RM-' + p.code + '-CAMR', 1, 0.3, 'Rear camera', 20]);
          if (p.cls === 'ASSY') devLines.push(['RM-' + p.code + '-CAMF', 1, 0.3, 'Front camera', 20]);
        }
        mkBom(devCode, 'ASSEMBLY', devLines.filter((l) => l[1] > 0));

        /* ---- level 2 : PCBA ---- */
        if (p.cls === 'ASSY') {
          mkBom(pcbaCode, 'SMT', [
            ['RM-' + p.code + '-PCB', 1, 0.6, 'Bare board', 10],
            ['RM-' + p.code + '-SOC', 1, 0.12, 'Application processor', 40],
            ['RM-' + p.code + '-MEM', 1, 0.12, 'Memory stack', 40],
            ['RM-' + p.code + '-PMIC', 1, 0.2, '', 40],
            ['RM-' + p.code + '-RFPA', p.net === '5G' ? 2 : 1, 0.2, 'RF front end', 40],
            ['RM-' + p.code + '-SHLD', 1, 0.4, 'Shield cans', 100],
            ['RM-PASS-MLCC0402', p.net === '5G' ? 386 : 302, 2.0, '', 30],
            ['RM-PASS-MLCC0603', 54, 1.8, '', 30],
            ['RM-PASS-RES0402', p.net === '5G' ? 210 : 176, 2.0, '', 30],
            ['RM-PASS-IND', 14, 1.2, '', 30],
            ['RM-PASS-XTAL', 2, 0.6, '', 40],
            ['RM-PASS-FILT', p.net === '5G' ? 8 : 5, 0.8, '', 40],
            ['RM-CONN-USBC', 1, 0.5, '', 40],
            ['RM-CONN-BTB', 3, 0.5, '', 40],
            ['RM-ACOU-MIC', p.cls === 'FEATURE' ? 1 : 3, 0.7, '', 40],
            ['RM-CONS-PASTE', 0.0042, 3.0, 'Consumed g/board', 10]
          ]);
        }
      }

      /* ------------------------------------------------------- routings --- */
      if (p.cls === 'ASSY') {
        mkRouting(pcbaCode, T.T_SMT, ['LN-SMT-A', 'LN-SMT-B'], Math.round(p.cph * 1.45));
        mkRouting(devCode, T.T_ASSY, ['LN-ASSY-1', 'LN-ASSY-2', 'LN-ASSY-3'], p.cph);
        mkRouting(fgCode, T.T_PACK, ['LN-PACK-1'], Math.round(p.cph * 1.6));
      } else if (p.cls === 'FEATURE') {
        mkRouting(devCode, T.T_ASSY_FEATURE, ['LN-ASSY-4'], p.cph);
        mkRouting(fgCode, T.T_PACK, ['LN-PACK-2'], Math.round(p.cph * 1.4));
      } else {
        mkRouting(fgCode, T.T_KIT, ['LN-KIT-1'], p.cph);
      }
    }

    /* ------------------------------------------------- BOM substitutes ---- */
    const subs = [
      ['RM-PASS-MLCC0402', 'RM-PASS-MLCC0603', 'Uprated voltage, footprint compatible pads'],
      ['ACC-CHG10W', 'ACC-CHG18W', 'Approved uplift for stock-out cover — costed variance'],
      ['ACC-CBL-C', 'ACC-CBL-MI', 'Only for micro-USB SKUs']
    ];
    let ss = 0;
    for (const [a, b, note] of subs) {
      const ia = DB.first('items', { code: a }), ib = DB.first('items', { code: b });
      if (!ia || !ib) continue;
      DB.insert('bomSubstitutes', {
        id: 'SUB-' + U.pad(++ss, 3), itemId: ia.id, substituteId: ib.id,
        ratio: 1, note, approvedBy: 'USR-012', status: 'APPROVED',
        approvedAt: U.addDays(ctx.epoch, -R.int(30, 200))
      });
    }

    /* -------------------------------------------------- changeover matrix -- */
    // minutes lost when a line switches from family A to family B
    const fams = U.uniq(P.map((p) => p.family));
    let cm = 0;
    for (const a of fams) {
      for (const b of fams) {
        // same family = tool change only; different families need a full
        // fixture, feeder and test-program change, scaled by how far apart
        // the two families sit technologically
        const distance = Math.abs(fams.indexOf(a) - fams.indexOf(b));
        const minutes = a === b ? 8 + (U.hashStr(a) % 7)
          : 18 + distance * 7 + (U.hashStr(a + b) % 13);
        DB.insert('changeovers', {
          id: 'CO-' + U.pad(++cm, 3), fromFamily: a, toFamily: b,
          minutes, requiresValidation: a !== b
        });
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

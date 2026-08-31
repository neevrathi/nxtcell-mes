/* ==========================================================================
 * Nxtcell MES — seed/70-quality-maint.js
 * Inspections and AQL lot audits, SPC subgroups, NCR / MRB / CAPA (8D),
 * deviations, gauge calibration, customer complaints, and the maintenance
 * programme (PM plans, work orders, spares).
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  // ANSI/ASQ Z1.4 — general inspection level II sample-size code letters
  const Z14_CODE = [
    [2, 8, 'A'], [9, 15, 'B'], [16, 25, 'C'], [26, 50, 'D'], [51, 90, 'E'],
    [91, 150, 'F'], [151, 280, 'G'], [281, 500, 'H'], [501, 1200, 'J'],
    [1201, 3200, 'K'], [3201, 10000, 'L'], [10001, 35000, 'M'],
    [35001, 150000, 'N'], [150001, 500000, 'P'], [500001, Infinity, 'Q']
  ];
  const Z14_N = { A: 2, B: 3, C: 5, D: 8, E: 13, F: 20, G: 32, H: 50, J: 80, K: 125, L: 200, M: 315, N: 500, P: 800, Q: 1250 };
  // accept numbers for AQL 0.65 and 2.5
  const Z14_AC = {
    A: [0, 0], B: [0, 0], C: [0, 0], D: [0, 0], E: [0, 1], F: [0, 1], G: [0, 2],
    H: [1, 3], J: [1, 5], K: [2, 7], L: [3, 10], M: [5, 14], N: [7, 21], P: [10, 21], Q: [14, 21]
  };
  MES.aql = {
    codeLetter(lotSize) {
      for (const [lo, hi, c] of Z14_CODE) if (lotSize >= lo && lotSize <= hi) return c;
      return 'Q';
    },
    plan(lotSize) {
      const c = MES.aql.codeLetter(lotSize);
      return { code: c, sample: Z14_N[c], acMajor: Z14_AC[c][0], reMajor: Z14_AC[c][0] + 1, acMinor: Z14_AC[c][1], reMinor: Z14_AC[c][1] + 1 };
    }
  };

  MES.seed.qualityHistory = function (ctx) {
    const R = ctx.rng, E = ctx.epoch;
    const defectCodes = DB.all('defectCodes');
    const chars = DB.all('inspectionChars').filter((c) => c.kind === 'VARIABLE');
    const qEngineers = ['USR-012', 'USR-013', 'USR-014'];
    let inspSeq = 0, irSeq = 0, sgSeq = 0, ncrSeq = 0, capaSeq = 0, caSeq = 0,
      mrbSeq = 0, devSeq = 0, calSeq = 0, cmpSeq = 0;

    /* --------------------------------------------------- lot inspections -- */
    const doneWos = DB.all('workOrders').filter((w) => w.status === 'COMPLETED' || w.status === 'IN_PROGRESS');
    for (const wo of doneWos) {
      const plans = wo.type === 'PACK' ? ['OQA', 'FQC'] : wo.type === 'SMT' ? ['ICT'] : ['FQC', 'FUNC'];
      for (const pc of plans) {
        if (R() > (pc === 'OQA' ? 0.95 : 0.5)) continue;
        const plan = DB.get('inspectionPlans', 'IP-' + pc);
        const lotSize = wo.goodQty || wo.qty;
        const ap = MES.aql.plan(lotSize);
        const majors = Math.max(0, Math.round(R.norm(0.4, 0.9)));
        const minors = Math.max(0, Math.round(R.norm(1.6, 1.8)));
        const verdict = majors > ap.acMajor || minors > ap.acMinor ? 'REJECT' : 'ACCEPT';
        const at = U.addMinutes(wo.actualEnd || wo.plannedEnd, R.int(10, 180));
        const id = 'INSP-' + U.pad(++inspSeq, 6);
        DB.insert('inspections', {
          id, number: 'INSP-26' + U.pad(inspSeq, 5),
          planId: plan.id, planCode: pc, stage: plan.stage, mode: plan.mode,
          woId: wo.id, woNumber: wo.number, itemId: wo.itemId, itemCode: wo.itemCode,
          lineId: wo.lineId, plantId: wo.plantId,
          lotSize, sampleSize: plan.mode === 'AQL' ? ap.sample : lotSize,
          codeLetter: ap.code, acMajor: ap.acMajor, acMinor: ap.acMinor,
          majorDefects: majors, minorDefects: minors, criticalDefects: R() < 0.03 ? 1 : 0,
          verdict, at, inspectorId: R.pick(qEngineers),
          status: 'CLOSED', ncrId: null,
          remarks: verdict === 'REJECT' ? 'Lot rejected — routed to MRB for disposition.' : ''
        });
        // characteristic results
        for (const cc of plan.charCodes) {
          const ch = DB.get('inspectionChars', 'IC-' + cc);
          if (!ch) continue;
          const isVar = ch.kind === 'VARIABLE' && ch.target != null;
          const sd = isVar ? (ch.usl - ch.lsl) / 9 : 0;
          const val = isVar ? U.round(R.norm(ch.target, sd), 3) : null;
          DB.insert('inspectionResults', {
            id: 'IR-' + U.pad(++irSeq, 6), inspectionId: id, charCode: cc, charName: ch.name,
            kind: ch.kind, value: val, uom: ch.uom, lsl: ch.lsl, usl: ch.usl,
            verdict: isVar ? (val >= ch.lsl && val <= ch.usl ? 'PASS' : 'FAIL') : (R() < 0.985 ? 'PASS' : 'FAIL'),
            at, inspectorId: R.pick(qEngineers)
          });
        }
      }
    }

    /* -------------------------------------------------------- SPC data ---- */
    const spcLines = ['LN-SMT-A', 'LN-SMT-B', 'LN-ASSY-1', 'LN-ASSY-2', 'LN-ASSY-3', 'LN-ASSY-4', 'LN-PACK-1'];
    for (const ch of chars) {
      const lines = spcLines.filter((l) =>
        (ch.opCode === 'SPI' || ch.opCode === 'REFLOW') ? l.indexOf('SMT') >= 0
          : ch.opCode === 'WEIGH' ? l.indexOf('PACK') >= 0
            : l.indexOf('ASSY') >= 0);
      for (const lineId of lines) {
        // gentle process drift makes the control charts interesting, and the
        // spread varies by line so capability is a genuine mix
        const drift = R.norm(0, 0.11) * (ch.usl - ch.lsl) / 6;
        const shiftDay = R() < 0.35 ? R.int(-40, -6) : null;
        const spreadDiv = 7.6 + R() * 5.4;   // Cp lands roughly 1.27 – 2.17
        const bias = R.norm(0, 0.035) * (ch.usl - ch.lsl);
        for (let d = -45; d <= 0; d++) {
          const per = R.int(2, 5);
          for (let k = 0; k < per; k++) {
            const at = U.addMinutes(U.addHours(U.startOfDay(U.addDays(E, d)), 6), k * 200 + R.int(0, 120));
            if (at > E) continue;
            const sd = (ch.usl - ch.lsl) / spreadDiv;
            let mu = ch.target + bias + drift * (d + 45) / 45;
            if (shiftDay != null && d >= shiftDay) mu += sd * 1.15;
            const vals = [];
            for (let i = 0; i < ch.subgroupSize; i++) vals.push(U.round(R.norm(mu, sd), 3));
            const mean = U.stats.mean(vals);
            DB.insert('spcSubgroups', {
              id: 'SG-' + U.pad(++sgSeq, 7), charCode: ch.code, charName: ch.name,
              lineId, plantId: 'PL-NOI', at, shift: new Date(at).getHours() < 14 ? 'A' : new Date(at).getHours() < 22 ? 'B' : 'C',
              values: vals, mean: U.round(mean, 4), range: U.round(U.stats.range(vals), 4),
              stdev: U.round(U.stats.stdev(vals), 4),
              target: ch.target, lsl: ch.lsl, usl: ch.usl, uom: ch.uom,
              operatorId: null, woId: null
            });
          }
        }
      }
    }

    /* ------------------------------------------------------------- NCR ---- */
    const ncrSources = ['IN_PROCESS', 'INCOMING', 'FINAL', 'CUSTOMER', 'AUDIT'];
    for (let i = 0; i < 74; i++) {
      const d = -R.int(0, 88);
      const at = U.addHours(U.addDays(E, d), R.int(7, 20));
      const dc = R.pickw(defectCodes.map((x) => [x, x.weight]));
      const wo = R.pick(doneWos);
      const qty = R.int(12, 900);
      const age = -d;
      const status = age > 30 ? 'CLOSED' : age > 12 ? R.pickw([['CLOSED', 65], ['DISPOSITION', 25], ['OPEN', 10]])
        : R.pickw([['OPEN', 40], ['INVESTIGATION', 30], ['DISPOSITION', 20], ['CLOSED', 10]]);
      const id = 'NCR-' + U.pad(++ncrSeq, 4);
      const disposition = status === 'CLOSED' || status === 'DISPOSITION'
        ? R.pickw([['REWORK', 42], ['USE_AS_IS', 14], ['SCRAP', 22], ['RETURN_TO_SUPPLIER', 16], ['REGRADE', 6]]) : null;
      DB.insert('ncrs', {
        id, number: 'NCR-26' + U.pad(ncrSeq, 3),
        raisedAt: at, raisedBy: R.pick(qEngineers),
        source: R.pick(ncrSources),
        itemId: wo.itemId, itemCode: wo.itemCode, itemName: wo.itemName,
        woId: wo.id, woNumber: wo.number, lineId: wo.lineId, plantId: wo.plantId,
        defectCode: dc.code, defectName: dc.name, severity: dc.severity, category: dc.category,
        qtyAffected: qty, qtyDispositioned: status === 'CLOSED' ? qty : 0,
        description: `${dc.name} observed on ${wo.itemCode} at operation ${dc.opCode}. ${qty} units segregated and moved to quarantine.`,
        containment: R.pick([
          'Line stopped, last 2 hours of output segregated and 100% re-inspected.',
          'Suspect lot quarantined in WH-NOI-QA; supplier notified.',
          'Operation blocked in MES until fixture verification completed.',
          'Downstream stock at Faridabad placed on hold pending review.'
        ]),
        rootCause: status === 'CLOSED' ? R.pick([
          'Nozzle wear beyond limit caused intermittent placement offset.',
          'Incoming display lot outside supplier control limits (Cpk 0.87).',
          'Torque driver drifted after 180k cycles; calibration interval too long.',
          'Reflow zone 6 thermocouple drift not detected by daily profile check.',
          'Operator used superseded work instruction revision.'
        ]) : null,
        disposition,
        dispositionBy: disposition ? 'USR-011' : null,
        dispositionAt: disposition ? U.addDays(at, R.int(1, 6)) : null,
        costImpact: Math.round(qty * R.int(40, 900)),
        capaId: null, holdId: null,
        status, closedAt: status === 'CLOSED' ? U.addDays(at, R.int(4, 25)) : null,
        assignedTo: R.pick(qEngineers)
      });

      if (disposition) {
        DB.insert('mrb', {
          id: 'MRB-' + U.pad(++mrbSeq, 4), ncrId: id, at: U.addDays(at, R.int(1, 5)),
          board: ['USR-011', 'USR-012', 'USR-003'], decision: disposition,
          qty, itemCode: wo.itemCode,
          rationale: {
            REWORK: 'Defect is recoverable at the repair cell without functional risk.',
            USE_AS_IS: 'Deviation is cosmetic, below customer acceptance limit; concession recorded.',
            SCRAP: 'Functional failure, no economic rework route.',
            RETURN_TO_SUPPLIER: 'Supplier-caused defect within warranty; debit note raised.',
            REGRADE: 'Downgraded to service stock for spares fulfilment.'
          }[disposition],
          costRecovered: disposition === 'RETURN_TO_SUPPLIER' ? Math.round(qty * R.int(60, 700)) : 0,
          approvedBy: 'USR-011'
        });
      }
    }

    /* ------------------------------------------------------------- CAPA --- */
    const openNcrs = DB.all('ncrs');
    for (let i = 0; i < 18; i++) {
      const ncr = R.pick(openNcrs);
      const at = U.addDays(ncr.raisedAt, R.int(1, 5));
      const age = (E - at) / 86400000;
      const status = age > 60 ? 'CLOSED' : age > 25 ? R.pickw([['CLOSED', 50], ['VERIFICATION', 30], ['IMPLEMENTATION', 20]])
        : R.pickw([['ANALYSIS', 35], ['IMPLEMENTATION', 40], ['VERIFICATION', 25]]);
      const id = 'CAPA-' + U.pad(++capaSeq, 3);
      DB.insert('capas', {
        id, number: 'CAPA-26' + U.pad(capaSeq, 2),
        title: ncr.defectName + ' — ' + ncr.itemCode,
        ncrId: ncr.id, openedAt: at, openedBy: 'USR-011', ownerId: R.pick(qEngineers),
        type: R.pickw([['CORRECTIVE', 72], ['PREVENTIVE', 28]]),
        methodology: '8D',
        d1Team: ['USR-011', 'USR-012', 'USR-006', 'USR-018'],
        d2Problem: ncr.description,
        d3Containment: ncr.containment,
        d4RootCause: ncr.rootCause || 'Fishbone + 5-why in progress.',
        d5Corrective: R.pick([
          'Reduce nozzle change interval from 250k to 120k placements; add automatic counter alarm in MES.',
          'Tighten incoming AQL for display modules to 0.25 major and add Cpk gate on supplier data.',
          'Shorten torque-driver calibration interval to 30 days and add daily first-piece torque audit.',
          'Add reflow thermocouple verification to weekly PM and interlock oven start on profile validity.',
          'Lock superseded work instructions in the MES station terminal; only effective revision is displayed.'
        ]),
        d6Implemented: status === 'CLOSED' || status === 'VERIFICATION',
        d7Preventive: 'Roll the countermeasure across all lines running the same process family; update FMEA and control plan.',
        d8Closure: status === 'CLOSED' ? 'Effectiveness verified over 30 days — defect rate reduced below target. Team recognised.' : null,
        dueAt: U.addDays(at, 45), status,
        closedAt: status === 'CLOSED' ? U.addDays(at, R.int(30, 75)) : null,
        effectivenessPct: status === 'CLOSED' ? U.round(R.norm(78, 14), 0) : null,
        plantId: 'PL-NOI'
      });
      ncr.capaId = id;

      const acts = [
        ['Update control plan and PFMEA', 'USR-012'],
        ['Revise SOP and re-train affected operators', 'USR-011'],
        ['Modify MES interlock / alarm', 'USR-021'],
        ['Verify effectiveness over 30 days', 'USR-013']
      ];
      for (const [title, owner] of acts) {
        const due = U.addDays(at, R.int(10, 50));
        DB.insert('capaActions', {
          id: 'CAP-' + U.pad(++caSeq, 5), capaId: id, title, ownerId: owner,
          dueAt: due,
          status: status === 'CLOSED' ? 'DONE' : due < E ? R.pickw([['DONE', 60], ['OVERDUE', 40]]) : 'OPEN',
          completedAt: status === 'CLOSED' ? U.addDays(due, -R.int(0, 6)) : null,
          evidence: status === 'CLOSED' ? 'Attached: revised document + training record' : ''
        });
      }
    }

    /* -------------------------------------------------------- deviations -- */
    for (let i = 0; i < 14; i++) {
      const at = U.addDays(E, -R.int(1, 70));
      const id = 'DEV-' + U.pad(++devSeq, 3);
      DB.insert('deviations', {
        id, number: 'DEV-26' + U.pad(devSeq, 2), raisedAt: at, raisedBy: 'USR-006',
        title: R.pick([
          'Run ROX PRO with substitute MLCC 0603 for 2 shifts',
          'Extend stencil life by 8,000 shots pending replacement delivery',
          'Ship A62 lot with concession on housing gap 0.17 mm',
          'Temporarily reduce aging time from 8 to 5 minutes on Line 3',
          'Use alternate 18W charger vendor for export order'
        ]),
        reason: 'Supply interruption / equipment availability — production continuity.',
        riskAssessment: R.pick(['Low — no functional impact, cosmetic only.', 'Medium — monitored with 100% test coverage.', 'Low — validated by engineering trial of 300 units.']),
        validFrom: at, validTo: U.addDays(at, R.int(2, 20)),
        qtyLimit: R.int(500, 12000),
        status: R.pickw([['APPROVED', 62], ['CLOSED', 26], ['PENDING', 12]]),
        approvedBy: 'USR-011', approvedAt: U.addHours(at, R.int(2, 20)),
        plantId: 'PL-NOI'
      });
    }

    /* ------------------------------------------------------ calibrations -- */
    for (const tool of DB.all('tools')) {
      DB.insert('calibrations', {
        id: 'CAL-' + U.pad(++calSeq, 5), assetType: 'TOOL', assetId: tool.id, name: tool.name,
        lastAt: tool.lastCalibratedAt, dueAt: tool.calibrationDueAt,
        intervalDays: 180, result: R.pickw([['PASS', 94], ['PASS_WITH_ADJUSTMENT', 6]]),
        certificateNo: 'CAL/' + U.pad(calSeq, 5) + '/26', agency: R.pick(['NABL — Delta Calibration Labs', 'In-house (accredited)', 'Fluke India']),
        status: tool.calibrationDueAt < E ? 'OVERDUE' : 'VALID', plantId: 'PL-NOI'
      });
    }
    for (const asset of DB.all('assets').filter((a) => a.opCode === 'RFCAL' || a.opCode === 'ICT' || a.opCode === 'WEIGH' || a.opCode === 'SCREW')) {
      const last = U.addDays(E, -R.int(10, 200));
      DB.insert('calibrations', {
        id: 'CAL-' + U.pad(++calSeq, 5), assetType: 'ASSET', assetId: asset.id, name: asset.name,
        lastAt: last, dueAt: U.addDays(last, 365), intervalDays: 365,
        result: 'PASS', certificateNo: 'CAL/' + U.pad(calSeq, 5) + '/26',
        agency: 'NABL — Delta Calibration Labs',
        status: U.addDays(last, 365) < E ? 'OVERDUE' : 'VALID', plantId: asset.plantId
      });
    }

    /* -------------------------------------------------------- complaints -- */
    const custs = DB.all('customers');
    for (let i = 0; i < 26; i++) {
      const at = U.addDays(E, -R.int(2, 120));
      const dc = R.pickw(defectCodes.map((x) => [x, x.weight]));
      const c = R.pick(custs);
      DB.insert('complaints', {
        id: 'CMP-' + U.pad(++cmpSeq, 4), number: 'CC-26' + U.pad(cmpSeq, 3),
        customerId: c.id, customerName: c.name, receivedAt: at,
        itemCode: R.pick(DB.all('items').filter((it) => it.type === 'FG')).code,
        qty: R.int(1, 260), defectCode: dc.code, defectName: dc.name,
        description: 'Field return reported by ' + c.name + ': ' + dc.name.toLowerCase() + '.',
        ppm: U.round(R.norm(420, 260), 0),
        status: R.pickw([['CLOSED', 58], ['ANALYSIS', 22], ['OPEN', 20]]),
        ncrId: null, capaId: null, ownerId: R.pick(qEngineers),
        creditIssued: R() < 0.4 ? R.int(20000, 900000) : 0,
        closedAt: R() < 0.58 ? U.addDays(at, R.int(6, 40)) : null
      });
    }

    /* ------------------------------------------------------- maintenance -- */
    let pmSeq = 0, moSeq = 0, mtSeq = 0, spSeq = 0, siSeq = 0;
    const PM_TASKS = {
      PASTE: ['Clean squeegee blades and under-stencil wiper', 'Verify print pressure and separation speed', 'Check vision camera calibration'],
      PNP1: ['Nozzle inspection and vacuum check', 'Feeder bank calibration', 'Belt tension and rail cleaning'],
      PNP2: ['Fine-pitch nozzle replacement', 'Laser sensor cleaning', 'Placement accuracy verification (glass plate)'],
      REFLOW: ['Profile verification with reference board', 'Chain lubrication and flux collector clean', 'Thermocouple integrity check'],
      AOI: ['Lens and lighting cleaning', 'Golden board verification', 'False-call rate review'],
      ICT: ['Probe wear inspection and replacement', 'Fixture continuity check', 'Self-test and correlation'],
      RFCAL: ['Cable loss verification', 'Golden sample correlation', 'Chamber seal and RF leakage check'],
      IMEI: ['Programmer firmware verification', 'Security key rotation check', 'Connector wear inspection'],
      SCREW: ['Torque verification with reference transducer', 'Bit wear replacement', 'Feeder track cleaning'],
      WEIGH: ['Weight verification with E2 masses', 'Load cell zero check', 'Reject gate function test'],
      LABEL: ['Print head cleaning', 'Applicator vacuum test', 'Barcode grade verification (ANSI)'],
      UTILITY: ['Filter change and leak check', 'Vibration reading', 'Oil / coolant analysis']
    };
    for (const asset of DB.all('assets')) {
      const freq = asset.criticality === 'A' ? 30 : asset.criticality === 'B' ? 60 : 90;
      const id = 'PM-' + U.pad(++pmSeq, 4);
      DB.insert('pmPlans', {
        id, code: id, assetId: asset.id, assetName: asset.name,
        name: asset.name + ' — ' + freq + ' day preventive maintenance',
        frequencyDays: freq, estimatedMin: asset.criticality === 'A' ? 180 : 90,
        tasks: PM_TASKS[asset.opCode] || PM_TASKS.UTILITY,
        lastDoneAt: asset.lastServiceAt, nextDueAt: asset.nextServiceAt,
        assignedTo: R.pick(['USR-018', 'USR-019', 'USR-020']),
        active: true, plantId: asset.plantId,
        requiresShutdown: asset.criticality !== 'C',
        spareKit: 'KIT-' + asset.opCode
      });

      // history of executed PMs + breakdowns
      const nOrders = R.int(2, 6);
      for (let i = 0; i < nOrders; i++) {
        const isBreakdown = R() < 0.34;
        const at = U.addDays(E, -R.int(1, 88));
        const dur = isBreakdown ? Math.round(Math.abs(R.norm(asset.mttrMin, 22)) + 8) : R.int(45, 220);
        const status = at < U.addDays(E, -1) ? 'COMPLETED' : R.pickw([['IN_PROGRESS', 40], ['ASSIGNED', 60]]);
        const moId = 'MO-' + U.pad(++moSeq, 5);
        DB.insert('maintOrders', {
          id: moId, number: 'MO-26' + U.pad(moSeq, 4),
          assetId: asset.id, assetName: asset.name, lineId: asset.lineId, plantId: asset.plantId,
          type: isBreakdown ? 'BREAKDOWN' : 'PREVENTIVE', pmPlanId: isBreakdown ? null : id,
          priority: isBreakdown ? (asset.criticality === 'A' ? 'URGENT' : 'HIGH') : 'NORMAL',
          raisedAt: at, raisedBy: isBreakdown ? R.pick(DB.all('users').filter((u) => u.isOperator)).id : 'SYSTEM',
          assignedTo: R.pick(['USR-018', 'USR-019', 'USR-020']),
          startedAt: status === 'ASSIGNED' ? null : U.addMinutes(at, R.int(5, 90)),
          completedAt: status === 'COMPLETED' ? U.addMinutes(at, dur + R.int(10, 60)) : null,
          durationMin: status === 'COMPLETED' ? dur : null,
          downtimeMin: isBreakdown ? dur : (status === 'COMPLETED' ? Math.round(dur * 0.7) : 0),
          status,
          problem: isBreakdown ? R.pick([
            'Machine stopped with servo alarm 0421', 'Vacuum pressure below threshold', 'Repeated pick errors on feeder bank B',
            'Test set failing self-check on port 2', 'Conveyor drive tripping on overload',
            'Print offset drifting beyond tolerance', 'Unexpected halt — E-stop circuit fault'
          ]) : 'Scheduled preventive maintenance as per plan ' + id,
          workDone: status === 'COMPLETED' ? R.pick([
            'Replaced worn nozzle set and re-taught pick positions.', 'Cleaned and re-calibrated vision system.',
            'Replaced servo amplifier; verified with 200-board trial run.', 'Adjusted rail width and lubricated chain.',
            'Replaced probe card and verified correlation with golden board.', 'Completed checklist; no abnormality found.'
          ]) : '',
          sparesCost: status === 'COMPLETED' ? R.int(0, 62000) : 0,
          labourCost: status === 'COMPLETED' ? Math.round(dur * 6.5) : 0,
          plantIdRef: asset.plantId
        });
        if (status === 'COMPLETED') {
          for (const t of (PM_TASKS[asset.opCode] || PM_TASKS.UTILITY)) {
            DB.insert('maintTasks', {
              id: 'MT-' + U.pad(++mtSeq, 6), maintOrderId: moId, task: t,
              done: true, doneAt: U.addMinutes(at, R.int(10, dur)),
              doneBy: R.pick(['USR-018', 'USR-019', 'USR-020']),
              reading: R() < 0.4 ? U.round(R.norm(50, 12), 1) : null, note: ''
            });
          }
        }
      }
    }

    /* ------------------------------------------------------------ spares -- */
    const SPARES = [
      ['SPR-NOZ-505', 'Placement nozzle 505 (Panasonic NPM)', 4200, 40, 12],
      ['SPR-NOZ-110', 'Placement nozzle 110 fine pitch', 5100, 30, 10],
      ['SPR-FDR-8', '8 mm electric feeder', 68000, 14, 4],
      ['SPR-FDR-12', '12 mm electric feeder', 74000, 9, 3],
      ['SPR-SQG', 'Squeegee blade pair 400 mm', 9800, 12, 4],
      ['SPR-WIPE', 'Under-stencil wiper roll', 3400, 26, 8],
      ['SPR-TC', 'Reflow thermocouple K-type', 1900, 20, 6],
      ['SPR-BLT', 'Conveyor belt 1200 mm', 12500, 6, 2],
      ['SPR-PRB', 'ICT probe set (100 pcs)', 22000, 8, 2],
      ['SPR-BIT', 'Screwdriver bit PH00', 640, 60, 20],
      ['SPR-RFC', 'RF cable N-SMA 1 m low loss', 8600, 10, 4],
      ['SPR-PH', 'Zebra print head 300 dpi', 34000, 4, 2],
      ['SPR-LC', 'Load cell 6 kg C3', 18500, 3, 1],
      ['SPR-FLT', 'Compressor air filter element', 5600, 8, 3],
      ['SPR-VAC', 'Vacuum ejector cartridge', 7300, 7, 2]
    ];
    for (const [code, name, cost, qty, min] of SPARES) {
      DB.insert('spares', {
        id: code, code, name, unitCost: cost, qty, minQty: min,
        warehouseId: 'WH-FBD-SPR', location: 'SPR-A' + U.pad(R.int(1, 12), 2),
        leadTimeDays: R.int(7, 60), supplier: R.pick(DB.all('suppliers')).name,
        status: qty <= min ? 'REORDER' : 'OK', criticality: cost > 20000 ? 'A' : 'B'
      });
      const nIssues = R.int(1, 6);
      for (let i = 0; i < nIssues; i++) {
        DB.insert('spareIssues', {
          id: 'SI-' + U.pad(++siSeq, 5), spareId: code, spareName: name,
          qty: R.int(1, 4), at: U.addDays(E, -R.int(1, 80)),
          maintOrderId: R.pick(DB.all('maintOrders')).id,
          issuedBy: 'USR-017', issuedTo: R.pick(['USR-018', 'USR-019', 'USR-020']),
          cost: cost * R.int(1, 3)
        });
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

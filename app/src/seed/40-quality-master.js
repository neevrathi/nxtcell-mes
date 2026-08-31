/* ==========================================================================
 * Nxtcell MES — seed/40-quality-master.js
 * Defect / downtime / scrap catalogues, inspection plans and characteristics,
 * test programs, operator skills, SOP register, warehouse topology.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.qualityMaster = function (ctx) {
    const R = ctx.rng;

    /* ------------------------------------------------------ defect codes -- */
    // code, description, category, severity, typical operation, weight (relative frequency)
    const DEFECTS = [
      ['D-SLD-BRDG', 'Solder bridge', 'SMT', 'MAJOR', 'AOI', 9],
      ['D-SLD-INSF', 'Insufficient solder', 'SMT', 'MAJOR', 'AOI', 11],
      ['D-SLD-VOID', 'BGA void > 25%', 'SMT', 'CRITICAL', 'XRAY', 3],
      ['D-CMP-MISS', 'Missing component', 'SMT', 'CRITICAL', 'AOI', 6],
      ['D-CMP-SKEW', 'Component skew / offset', 'SMT', 'MINOR', 'AOI', 8],
      ['D-CMP-POL', 'Reversed polarity', 'SMT', 'CRITICAL', 'AOI', 2],
      ['D-CMP-TOMB', 'Tombstoning', 'SMT', 'MAJOR', 'AOI', 4],
      ['D-PST-SMEAR', 'Paste smear', 'SMT', 'MINOR', 'SPI', 7],
      ['D-ICT-OPEN', 'ICT open circuit', 'SMT', 'CRITICAL', 'ICT', 5],
      ['D-ICT-SHORT', 'ICT short circuit', 'SMT', 'CRITICAL', 'ICT', 4],
      ['D-LCD-DEAD', 'Dead pixel / line defect', 'DISPLAY', 'CRITICAL', 'FUNC', 6],
      ['D-LCD-BLEED', 'Backlight bleed', 'DISPLAY', 'MINOR', 'COSM', 9],
      ['D-LCD-GAP', 'Display gap / lifting', 'DISPLAY', 'MAJOR', 'COSM', 7],
      ['D-TCH-NOISE', 'Touch noise / ghost touch', 'DISPLAY', 'CRITICAL', 'FUNC', 4],
      ['D-CAM-BLUR', 'Camera focus fail', 'CAMERA', 'MAJOR', 'FUNC', 6],
      ['D-CAM-DUST', 'Particle under lens', 'CAMERA', 'MAJOR', 'FUNC', 8],
      ['D-CAM-FLKR', 'Flicker / banding', 'CAMERA', 'MINOR', 'FUNC', 3],
      ['D-RF-TXPWR', 'Tx power out of spec', 'RF', 'CRITICAL', 'RFCAL', 7],
      ['D-RF-SENS', 'Rx sensitivity fail', 'RF', 'CRITICAL', 'RFCAL', 5],
      ['D-RF-ANT', 'Antenna contact resistance', 'RF', 'MAJOR', 'RFCAL', 6],
      ['D-WL-BT', 'Bluetooth pairing fail', 'RF', 'MAJOR', 'WLAN', 4],
      ['D-WL-GNSS', 'GNSS fix timeout', 'RF', 'MINOR', 'WLAN', 3],
      ['D-BAT-CAP', 'Battery capacity low', 'POWER', 'CRITICAL', 'AGING', 3],
      ['D-BAT-SWELL', 'Cell swelling', 'POWER', 'CRITICAL', 'COSM', 1],
      ['D-CHG-SLOW', 'Charging rate below spec', 'POWER', 'MAJOR', 'FUNC', 4],
      ['D-AUD-SPK', 'Speaker distortion / low SPL', 'AUDIO', 'MAJOR', 'FUNC', 6],
      ['D-AUD-MIC', 'Microphone noise', 'AUDIO', 'MAJOR', 'FUNC', 5],
      ['D-MEC-SCRW', 'Screw torque out of range', 'MECHANICAL', 'MAJOR', 'SCREW', 8],
      ['D-MEC-SCRT', 'Cross-threaded screw', 'MECHANICAL', 'MAJOR', 'SCREW', 3],
      ['D-MEC-GAP', 'Housing gap > 0.15 mm', 'MECHANICAL', 'MINOR', 'COSM', 10],
      ['D-MEC-SCRA', 'Scratch on housing', 'COSMETIC', 'MINOR', 'COSM', 14],
      ['D-MEC-DENT', 'Dent / deformation', 'COSMETIC', 'MAJOR', 'COSM', 4],
      ['D-MEC-BTN', 'Side key sticking', 'MECHANICAL', 'MAJOR', 'FUNC', 5],
      ['D-SW-BOOT', 'Boot loop / software hang', 'SOFTWARE', 'CRITICAL', 'IMEI', 3],
      ['D-SW-VER', 'Wrong firmware version', 'SOFTWARE', 'MAJOR', 'IMEI', 2],
      ['D-SW-IMEI', 'IMEI write failure', 'SOFTWARE', 'CRITICAL', 'IMEI', 4],
      ['D-PK-LBL', 'Label misprint / unreadable', 'PACKING', 'MAJOR', 'LABEL', 6],
      ['D-PK-MISS', 'Missing in-box accessory', 'PACKING', 'MAJOR', 'WEIGH', 5],
      ['D-PK-SEAL', 'Seal not applied', 'PACKING', 'MINOR', 'BOXP', 4],
      ['D-PK-DMG', 'Damaged retail box', 'PACKING', 'MINOR', 'BOXP', 7]
    ];
    for (const [code, name, category, severity, opCode, weight] of DEFECTS) {
      DB.insert('defectCodes', {
        id: 'DC-' + code, code, name, category, severity, opCode, weight,
        reworkable: severity !== 'CRITICAL' || category === 'SOFTWARE' || category === 'MECHANICAL',
        active: true,
        targetPpm: severity === 'CRITICAL' ? 200 : severity === 'MAJOR' ? 900 : 2500
      });
    }

    /* --------------------------------------------------- downtime reasons -- */
    const DOWNTIME = [
      ['DT-CHG', 'Product changeover', 'PLANNED', 'CHANGEOVER', 18],
      ['DT-PM', 'Preventive maintenance', 'PLANNED', 'MAINTENANCE', 8],
      ['DT-BRK', 'Scheduled break', 'PLANNED', 'BREAK', 22],
      ['DT-TRIAL', 'Engineering trial / NPI', 'PLANNED', 'ENGINEERING', 3],
      ['DT-MECH', 'Mechanical breakdown', 'UNPLANNED', 'BREAKDOWN', 9],
      ['DT-ELEC', 'Electrical fault', 'UNPLANNED', 'BREAKDOWN', 5],
      ['DT-FEED', 'Feeder / nozzle error', 'UNPLANNED', 'BREAKDOWN', 14],
      ['DT-JAM', 'Conveyor / rail jam', 'UNPLANNED', 'BREAKDOWN', 7],
      ['DT-MAT', 'Material shortage at line', 'UNPLANNED', 'MATERIAL', 11],
      ['DT-QA', 'Quality hold / investigation', 'UNPLANNED', 'QUALITY', 6],
      ['DT-TEST', 'Test equipment failure', 'UNPLANNED', 'BREAKDOWN', 6],
      ['DT-CAL', 'Calibration overdue', 'UNPLANNED', 'QUALITY', 2],
      ['DT-MAN', 'Manpower shortage', 'UNPLANNED', 'LABOUR', 5],
      ['DT-POWER', 'Power / utility interruption', 'UNPLANNED', 'UTILITY', 3],
      ['DT-SW', 'MES / IT system unavailable', 'UNPLANNED', 'IT', 2],
      ['DT-NOORD', 'No work order / idle', 'UNPLANNED', 'PLANNING', 4]
    ];
    for (const [code, name, type, category, weight] of DOWNTIME) {
      DB.insert('downtimeReasons', {
        id: 'DR-' + code, code, name, type, category, weight,
        countsAgainstOee: type === 'UNPLANNED' || category === 'CHANGEOVER',
        requiresComment: type === 'UNPLANNED', active: true
      });
    }

    /* ------------------------------------------------------ scrap reasons -- */
    const SCRAP = [
      ['SC-BURN', 'Component burnt during rework', 'PROCESS'],
      ['SC-PAD', 'Pad lifted / track damaged', 'PROCESS'],
      ['SC-LCD', 'Display cracked in handling', 'HANDLING'],
      ['SC-HSG', 'Housing broken in handling', 'HANDLING'],
      ['SC-BAT', 'Battery damaged / swollen', 'SUPPLIER'],
      ['SC-RF', 'Unrecoverable RF failure', 'PROCESS'],
      ['SC-SUP', 'Supplier defect, no rework possible', 'SUPPLIER'],
      ['SC-TRIAL', 'Consumed in engineering trial', 'ENGINEERING'],
      ['SC-SAMP', 'Destructive test sample', 'QUALITY'],
      ['SC-EXP', 'Shelf-life expired', 'MATERIAL']
    ];
    for (const [code, name, category] of SCRAP) {
      DB.insert('scrapReasons', { id: 'SR-' + code, code, name, category, active: true, requiresApproval: category !== 'QUALITY' });
    }

    /* -------------------------------------------------------- inspection -- */
    // Characteristic definitions: variable (measured) and attribute (pass/fail)
    const CHARS = [
      ['PASTE_HT', 'Paste deposit height', 'VARIABLE', 'µm', 130, 100, 160, 'SPI'],
      ['PASTE_VOL', 'Paste deposit volume', 'VARIABLE', '%', 100, 80, 125, 'SPI'],
      ['REFLOW_PEAK', 'Reflow peak temperature', 'VARIABLE', '°C', 243, 235, 249, 'REFLOW'],
      ['REFLOW_TAL', 'Time above liquidus', 'VARIABLE', 's', 62, 45, 90, 'REFLOW'],
      ['SCREW_TORQUE', 'Screw fastening torque', 'VARIABLE', 'N·cm', 21, 18, 24, 'SCREW'],
      ['LCD_PRESS', 'Display bonding pressure', 'VARIABLE', 'N', 45, 38, 52, 'LCD'],
      ['CAM_TORQUE', 'Camera bracket torque', 'VARIABLE', 'N·cm', 13, 11, 15, 'CAM'],
      ['RF_TXPWR', 'GSM900 Tx power', 'VARIABLE', 'dBm', 32.5, 31.0, 34.0, 'RFCAL'],
      ['RF_LTE_EVM', 'LTE B3 EVM', 'VARIABLE', '%', 2.4, 0, 5.0, 'RFCAL'],
      ['RF_NR_EVM', '5G NR n78 EVM', 'VARIABLE', '%', 2.9, 0, 6.0, 'RFCAL'],
      ['RF_SENS', 'Rx sensitivity', 'VARIABLE', 'dBm', -104.5, -110, -102, 'RFCAL'],
      ['BAT_CAP', 'Battery discharge capacity', 'VARIABLE', 'mAh', 5010, 4750, 5300, 'AGING'],
      ['CHG_CUR', 'Charging current @ 50%', 'VARIABLE', 'A', 2.9, 2.4, 3.4, 'FUNC'],
      ['SPK_SPL', 'Speaker sound pressure', 'VARIABLE', 'dB', 88, 84, 94, 'FUNC'],
      ['MIC_SNR', 'Microphone SNR', 'VARIABLE', 'dB', 64, 58, 72, 'FUNC'],
      ['PACK_WT', 'Retail pack weight', 'VARIABLE', 'g', 412, 400, 424, 'WEIGH'],
      ['HSG_GAP', 'Housing gap', 'VARIABLE', 'mm', 0.08, 0, 0.15, 'COSM'],
      ['AOI_PASS', 'AOI verdict', 'ATTRIBUTE', '', null, null, null, 'AOI'],
      ['ICT_PASS', 'ICT verdict', 'ATTRIBUTE', '', null, null, null, 'ICT'],
      ['FUNC_PASS', 'Functional test verdict', 'ATTRIBUTE', '', null, null, null, 'FUNC'],
      ['COSM_PASS', 'Cosmetic verdict', 'ATTRIBUTE', '', null, null, null, 'COSM'],
      ['IMEI_MATCH', 'IMEI read-back matches label', 'ATTRIBUTE', '', null, null, null, 'FQC'],
      ['ACC_COUNT', 'In-box accessory count', 'ATTRIBUTE', '', null, null, null, 'OQA'],
      ['LBL_SCAN', 'Label scannability (grade ≥ B)', 'ATTRIBUTE', '', null, null, null, 'OQA']
    ];
    for (const [code, name, kind, uom, target, lsl, usl, opCode] of CHARS) {
      DB.insert('inspectionChars', {
        id: 'IC-' + code, code, name, kind, uom, target, lsl, usl, opCode,
        spcEnabled: kind === 'VARIABLE',
        subgroupSize: 5, cpkTarget: 1.33, gaugeRRPct: U.round(R.norm(7.5, 2.4), 1),
        method: kind === 'VARIABLE' ? 'Automatic instrument capture' : 'Visual / automatic verdict',
        active: true
      });
    }

    const PLANS = [
      ['IQC', 'Incoming quality control', 'INCOMING', 'AQL', ['LBL_SCAN', 'COSM_PASS'], 'ANSI/ASQ Z1.4 Level II, AQL 0.65 major / 2.5 minor'],
      ['SPI', 'Solder paste inspection', 'IN_PROCESS', '100%', ['PASTE_HT', 'PASTE_VOL'], 'Automatic 100% inspection with SPC capture'],
      ['AOI', 'Automated optical inspection', 'IN_PROCESS', '100%', ['AOI_PASS'], 'Automatic 100% inspection'],
      ['ICT', 'In-circuit test', 'IN_PROCESS', '100%', ['ICT_PASS'], 'Automatic 100% electrical test'],
      ['FUNC', 'Functional test', 'IN_PROCESS', '100%', ['FUNC_PASS', 'SPK_SPL', 'MIC_SNR', 'CHG_CUR'], 'Automatic 100% functional test'],
      ['COSM', 'Cosmetic inspection', 'IN_PROCESS', '100%', ['COSM_PASS', 'HSG_GAP'], 'Visual inspection under 800 lux, 30 cm, 10 s'],
      ['FQC', 'Final quality check', 'FINAL', '100%', ['IMEI_MATCH', 'FUNC_PASS', 'COSM_PASS'], 'Device-level final check before packing'],
      ['OQA', 'Outgoing quality audit', 'OUTGOING', 'AQL', ['ACC_COUNT', 'LBL_SCAN', 'PACK_WT', 'COSM_PASS'], 'Lot audit per ANSI/ASQ Z1.4, Level II']
    ];
    for (const [code, name, stage, mode, chars, method] of PLANS) {
      DB.insert('inspectionPlans', {
        id: 'IP-' + code, code, name, stage, mode,
        charCodes: chars, method, version: '3', status: 'ACTIVE',
        aqlMajor: 0.65, aqlMinor: 2.5, inspectionLevel: 'II',
        approvedBy: 'USR-011', approvedAt: U.addDays(ctx.epoch, -R.int(60, 300)),
        active: true
      });
    }

    /* ----------------------------------------------------- test programs -- */
    for (const p of MES.seed.PRODUCTS) {
      if (p.cls === 'KIT') continue;
      DB.insert('testPrograms', {
        id: 'TP-' + p.code, code: 'TP-' + p.code, model: p.code,
        name: p.name + ' — factory test suite',
        version: '2.' + R.int(1, 9),
        stations: ['IMEI', 'RFCAL', 'WLAN', 'FUNC'],
        bands: p.net === '5G' ? ['B1', 'B3', 'B5', 'B8', 'B40', 'B41', 'n78', 'n28']
          : p.net === '4G' ? ['B1', 'B3', 'B5', 'B8', 'B40', 'B41'] : ['GSM900', 'GSM1800'],
        firmware: 'NXT_' + p.code + '_' + U.pad(R.int(1, 40), 3) + '_REL',
        checksum: U.hashStr(p.code + 'fw').toString(16).toUpperCase(),
        durationSec: p.cls === 'FEATURE' ? 62 : 136,
        releasedAt: U.addDays(ctx.epoch, -R.int(10, 200)), active: true
      });
    }

    /* ------------------------------------------------------------ skills -- */
    const SKILLS = [
      ['SK-SMT', 'SMT machine operation', 'TECHNICAL', 180],
      ['SK-SOLD', 'Hand soldering (IPC-A-610 Class 2)', 'TECHNICAL', 365],
      ['SK-ASSY', 'Device assembly', 'TECHNICAL', 365],
      ['SK-TEST', 'RF test & calibration', 'TECHNICAL', 180],
      ['SK-IMEI', 'IMEI programming & security', 'REGULATORY', 180],
      ['SK-QC', 'Visual inspection standard', 'QUALITY', 365],
      ['SK-ESD', 'ESD handling', 'SAFETY', 365],
      ['SK-BAT', 'Lithium battery handling', 'SAFETY', 365],
      ['SK-MES', 'MES terminal operation', 'SYSTEM', 730],
      ['SK-5S', '5S and workplace discipline', 'QUALITY', 730]
    ];
    for (const [id, name, category, validityDays] of SKILLS) {
      DB.insert('skills', { id, code: id.replace('SK-', ''), name, category, validityDays, active: true });
    }
    const operators = DB.all('users').filter((u) => u.isOperator || u.roles.indexOf('SUPERVISOR') >= 0);
    let osSeq = 0;
    for (const u of operators) {
      const own = R.shuffle(SKILLS).slice(0, R.int(4, 8));
      for (const s of own) {
        const certAt = U.addDays(ctx.epoch, -R.int(10, 500));
        DB.insert('operatorSkills', {
          id: 'OS-' + U.pad(++osSeq, 5), userId: u.id, skillId: s[0],
          level: R.pickw([['TRAINEE', 12], ['QUALIFIED', 62], ['EXPERT', 26]]),
          certifiedAt: certAt, expiresAt: certAt + s[3] * 86400000,
          certifiedBy: 'USR-012', score: U.round(R.norm(87, 7), 0)
        });
        u.certifications.push(s[1]);
      }
    }
    // training records for the same certifications
    let trSeq = 0;
    for (const os of DB.all('operatorSkills')) {
      DB.insert('trainingRecords', {
        id: 'TR-' + U.pad(++trSeq, 5), userId: os.userId, skillId: os.skillId,
        completedAt: os.certifiedAt, trainer: 'USR-012',
        hours: R.int(2, 16), result: os.score >= 70 ? 'PASS' : 'FAIL',
        score: os.score, expiresAt: os.expiresAt
      });
    }

    /* -------------------------------------------------------------- SOPs -- */
    const SOPS = [
      ['SOP-SMT-001', 'SMT line start-up and first-article approval', 'SMT', 6],
      ['SOP-SMT-002', 'Solder paste management (thaw, stir, life)', 'SMT', 5],
      ['SOP-SMT-003', 'Reflow profile verification', 'SMT', 4],
      ['SOP-ASY-001', 'Device assembly standard work — smartphone', 'ASSEMBLY', 8],
      ['SOP-ASY-002', 'Torque tool verification and daily check', 'ASSEMBLY', 3],
      ['SOP-TST-001', 'IMEI allocation, writing and reconciliation', 'TEST', 7],
      ['SOP-TST-002', 'RF calibration and golden-sample correlation', 'TEST', 6],
      ['SOP-QC-001', 'Cosmetic inspection standard and limit samples', 'QUALITY', 9],
      ['SOP-QC-002', 'AQL sampling and lot disposition', 'QUALITY', 5],
      ['SOP-QC-003', 'Non-conforming material control', 'QUALITY', 6],
      ['SOP-QC-004', '8D problem solving', 'QUALITY', 11],
      ['SOP-WH-001', 'Goods receipt and incoming inspection', 'WAREHOUSE', 5],
      ['SOP-WH-002', 'Line feeding and kanban replenishment', 'WAREHOUSE', 4],
      ['SOP-WH-003', 'Cycle counting and inventory accuracy', 'WAREHOUSE', 4],
      ['SOP-PK-001', 'Serialisation, aggregation and pallet build', 'PACKING', 7],
      ['SOP-MT-001', 'Preventive maintenance execution', 'MAINTENANCE', 6],
      ['SOP-SF-001', 'ESD control programme', 'SAFETY', 8],
      ['SOP-SF-002', 'Lithium battery storage and incident response', 'SAFETY', 6],
      ['SOP-IT-001', 'MES access control and audit review', 'SYSTEM', 5]
    ];
    for (const [code, title, area, pages] of SOPS) {
      DB.insert('sops', {
        id: code, code, title, area, pages,
        rev: String(R.int(1, 6)), status: 'EFFECTIVE',
        effectiveFrom: U.addDays(ctx.epoch, -R.int(30, 500)),
        nextReviewAt: U.addDays(ctx.epoch, R.int(30, 400)),
        owner: 'USR-011', approvedBy: 'USR-003',
        linkedOps: []
      });
    }

    /* ------------------------------------------------- warehouse topology -- */
    const WHS = [
      ['WH-NOI-RM', 'Noida — Raw material store', 'PL-NOI', 'RAW', 1400],
      ['WH-NOI-WIP', 'Noida — Line-side WIP', 'PL-NOI', 'WIP', 220],
      ['WH-NOI-FG', 'Noida — Finished goods', 'PL-NOI', 'FINISHED', 900],
      ['WH-NOI-QA', 'Noida — Quarantine / hold', 'PL-NOI', 'QUARANTINE', 120],
      ['WH-NOI-SCR', 'Noida — Scrap & MRB', 'PL-NOI', 'SCRAP', 60],
      ['WH-FBD-FG', 'Faridabad — Central FG warehouse', 'PL-FBD', 'FINISHED', 2600],
      ['WH-FBD-SPR', 'Faridabad — Spares & service', 'PL-FBD', 'SPARES', 180]
    ];
    for (const [id, name, plantId, type, sqm] of WHS) {
      DB.insert('warehouses', {
        id, code: id.replace('WH-', ''), name, plantId, type, areaSqm: sqm,
        managerId: plantId === 'PL-NOI' ? 'USR-015' : 'USR-017',
        temperatureControlled: type === 'RAW', active: true
      });
    }
    let locSeq = 0;
    for (const wh of DB.all('warehouses')) {
      const aisles = wh.type === 'RAW' ? 8 : wh.type === 'FINISHED' ? 10 : 3;
      const racks = wh.type === 'WIP' ? 4 : 6;
      for (let a = 1; a <= aisles; a++) {
        for (let r = 1; r <= racks; r++) {
          for (let lvl = 1; lvl <= (wh.type === 'WIP' ? 2 : 4); lvl++) {
            DB.insert('locations', {
              id: 'LOC-' + U.pad(++locSeq, 5),
              code: wh.code + '-' + String.fromCharCode(64 + a) + U.pad(r, 2) + '-' + U.pad(lvl, 2),
              warehouseId: wh.id, plantId: wh.plantId,
              aisle: String.fromCharCode(64 + a), rack: r, level: lvl,
              type: wh.type, capacityUnits: wh.type === 'FINISHED' ? 1200 : 4000,
              pickSequence: locSeq, blocked: false, active: true
            });
          }
        }
      }
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

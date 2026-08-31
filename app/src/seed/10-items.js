/* ==========================================================================
 * Nxtcell MES — seed/10-items.js
 * Item master (finished goods, semi-finished, raw material, packaging),
 * units of measure, item groups, suppliers, customers, approved-vendor list.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  /* ------------------------------------------------------- product master -- */
  // brand, model code, marketing name, class, specs, commercial data
  const PRODUCTS = [
    { code: 'A62', brand: 'Alcatel', name: 'Alcatel A62 4G', family: 'A-series', cls: 'ASSY', net: '4G',
      mrp: 8999, fob: 52.4, tac: '35412907', colors: ['Midnight Blue', 'Titanium Grey', 'Sand Gold'],
      disp: '6.75" HD+ IPS 90Hz', soc: 'UNISOC T7200', mem: '4 GB + 128 GB', os: 'Android 15',
      cam: '13 MP + 5 MP', batt: '5010 mAh', extra: 'IP52, side fingerprint, 15W', weight: 0.412, pack: 20, cph: 640 },
    { code: 'A83', brand: 'Alcatel', name: 'Alcatel A83 5G', family: 'A-series', cls: 'ASSY', net: '5G',
      mrp: 11999, fob: 74.8, tac: '35412908', colors: ['Aurora Black', 'Ice Silver'],
      disp: '6.5" HD+ IPS', soc: 'UNISOC T8200', mem: '4 GB + 128 GB', os: 'Android 16',
      cam: '50 MP AI dual + 8 MP', batt: '5010 mAh', extra: 'IP52, 18W fast charge', weight: 0.425, pack: 20, cph: 560 },
    { code: 'A03', brand: 'Alcatel', name: 'Alcatel A03 4G Smart Feature', family: 'A-series', cls: 'ASSY', net: '4G',
      mrp: 3499, fob: 21.6, tac: '35412909', colors: ['Charcoal', 'Ocean Blue'],
      disp: '3.5" touch', soc: 'UNISOC T107', mem: '1 GB + 8 GB', os: 'AOSP Android',
      cam: '2 MP', batt: '2850 mAh', extra: 'Type-C, VoLTE, QWERTY-free UI', weight: 0.186, pack: 40, cph: 820 },
    { code: 'C3F', brand: 'Alcatel', name: 'Alcatel C3F 2G', family: 'Classic', cls: 'FEATURE', net: '2G',
      mrp: 1299, fob: 7.9, tac: '35412910', colors: ['Black', 'Blue'],
      disp: '2.4" QVGA', soc: 'RDA 8955', mem: '32 MB + 32 MB', os: 'Feature OS',
      cam: '0.3 MP', batt: '1500 mAh', extra: 'Dual SIM, FM, torch', weight: 0.118, pack: 60, cph: 1050 },
    { code: 'C3FSE', brand: 'Alcatel', name: 'Alcatel C3F SE 2G', family: 'Classic', cls: 'FEATURE', net: '2G',
      mrp: 1099, fob: 6.4, tac: '35412911', colors: ['Black'],
      disp: '1.8" TFT', soc: 'RDA 8851', mem: '24 MB + 24 MB', os: 'Feature OS',
      cam: '—', batt: '1030 mAh', extra: 'Single SIM, FM, torch', weight: 0.092, pack: 80, cph: 1200 },

    { code: 'ROXNEO', brand: 'NX', name: 'NX ROX NEO', family: 'ROX', cls: 'ASSY', net: '4G',
      mrp: 5999, fob: 36.2, tac: '35771201', colors: ['Nebula Black', 'Frost White'],
      disp: '6.56" qHD+', soc: 'UNISOC SC9863A', mem: '3 GB + 32 GB', os: 'Android 16 GO',
      cam: '8 MP + 5 MP', batt: '5000 mAh', extra: 'Face unlock, Solace UI', weight: 0.398, pack: 20, cph: 700 },
    { code: 'ROXPRO', brand: 'NX', name: 'NX ROX PRO 4G', family: 'ROX', cls: 'ASSY', net: '4G',
      mrp: 7999, fob: 48.9, tac: '35771202', colors: ['Graphite', 'Cobalt', 'Rose Mist'],
      disp: '6.74" HD+ 120Hz', soc: 'UNISOC T610', mem: '4 GB + 128 GB', os: 'Android 16 (Solace)',
      cam: '50 MP + 2 MP', batt: '6000 mAh', extra: '18W, side FP, IP54', weight: 0.441, pack: 20, cph: 620 },
    { code: 'FLEX1PRO', brand: 'NX', name: 'NX FLEX 1 PRO 5G', family: 'FLEX', cls: 'ASSY', net: '5G',
      mrp: 10999, fob: 68.5, tac: '35771203', colors: ['Obsidian', 'Lunar Silver'],
      disp: '6.67" HD 90Hz', soc: 'UNISOC T765', mem: '4 GB + 128 GB', os: 'Android 16 (Solace)',
      cam: '50 MP + 2 MP', batt: '5000 mAh', extra: 'IP54, 5G SA/NSA', weight: 0.418, pack: 20, cph: 540 },
    { code: 'FLEXPAD1', brand: 'NX', name: 'NX FLEX PAD 1 5G', family: 'FLEX', cls: 'ASSY', net: '5G',
      mrp: 15999, fob: 102.0, tac: '35771204', colors: ['Space Grey'],
      disp: '10.95" FHD+ 90Hz', soc: 'UNISOC T765', mem: '6 GB + 128 GB', os: 'Android 16 (Solace)',
      cam: '8 MP + 8 MP', batt: '8000 mAh', extra: 'POGO keyboard, quad speaker', weight: 0.980, pack: 8, cph: 220 },

    { code: 'STAR', brand: 'NX', name: 'NX STAR', family: 'Feature', cls: 'FEATURE', net: '2G',
      mrp: 1199, fob: 7.1, tac: '35771205', colors: ['Black', 'Red'],
      disp: '1.77" TFT', soc: 'RDA 8851', mem: '24 MB + 24 MB', os: 'Feature OS',
      cam: '—', batt: '1700 mAh', extra: 'Dual SIM, FM', weight: 0.086, pack: 80, cph: 1240 },
    { code: 'VIBE', brand: 'NX', name: 'NX VIBE', family: 'Feature', cls: 'FEATURE', net: '2G',
      mrp: 1399, fob: 8.3, tac: '35771206', colors: ['Black', 'Blue', 'Wine'],
      disp: '2.4" QVGA', soc: 'RDA 8955', mem: '32 MB + 32 MB', os: 'Feature OS',
      cam: '0.3 MP', batt: '1800 mAh', extra: 'Disco backlight, big speaker', weight: 0.121, pack: 60, cph: 1080 },
    { code: 'TORCH', brand: 'NX', name: 'NX TORCH+', family: 'Feature', cls: 'FEATURE', net: '2G',
      mrp: 1499, fob: 8.8, tac: '35771207', colors: ['Black', 'Army Green'],
      disp: '2.4" QVGA', soc: 'RDA 8955', mem: '32 MB + 32 MB', os: 'Feature OS',
      cam: '0.3 MP', batt: '1800 mAh', extra: 'Dual torch, wireless FM', weight: 0.126, pack: 60, cph: 1060 },

    { code: 'ROXBUDS', brand: 'NX', name: 'NX ROX BUDS', family: 'Audio', cls: 'KIT', net: '—',
      mrp: 1299, fob: 6.9, tac: null, colors: ['White', 'Black'],
      disp: '—', soc: 'BES2500', mem: '—', os: '—', cam: '—', batt: '36 h total',
      extra: '13 mm driver, BT 6.0', weight: 0.062, pack: 50, cph: 900 },
    { code: 'FLEXPODS', brand: 'NX', name: 'NX FLEX PODS', family: 'Audio', cls: 'KIT', net: '—',
      mrp: 2499, fob: 13.4, tac: null, colors: ['White', 'Midnight'],
      disp: '—', soc: 'BES2700', mem: '—', os: '—', cam: '—', batt: '60 h total',
      extra: 'Quad-mic ANC −35 dB, BT 5.4', weight: 0.058, pack: 50, cph: 780 },
    { code: 'FLEXOPEN', brand: 'NX', name: 'NX FLEX OPEN', family: 'Audio', cls: 'KIT', net: '—',
      mrp: 2999, fob: 16.2, tac: null, colors: ['Ivory'],
      disp: '—', soc: 'BES2600', mem: '—', os: '—', cam: '—', batt: '30 h total',
      extra: '12 mm open-ear driver', weight: 0.071, pack: 40, cph: 700 },
    { code: 'ROXWATCH', brand: 'NX', name: 'NX ROX WATCH PRO', family: 'Wearable', cls: 'KIT', net: '—',
      mrp: 2999, fob: 15.8, tac: null, colors: ['Black', 'Silver'],
      disp: '1.83" HD', soc: 'RTL8762', mem: '—', os: 'RTOS', cam: '—', batt: '7 days',
      extra: 'ChatGPT assistant, IP68', weight: 0.098, pack: 40, cph: 640 },
    { code: 'FLEXWATCH', brand: 'NX', name: 'NX FLEX WATCH PRO', family: 'Wearable', cls: 'KIT', net: '—',
      mrp: 4499, fob: 24.1, tac: null, colors: ['Gunmetal', 'Champagne'],
      disp: '1.32" AMOLED', soc: 'RTL8763', mem: '—', os: 'RTOS', cam: '—', batt: '10 days',
      extra: 'SpO2, zinc alloy body, ChatGPT', weight: 0.104, pack: 40, cph: 560 }
  ];
  MES.seed.PRODUCTS = PRODUCTS;

  /* ------------------------------------------------------------ suppliers -- */
  const SUPPLIERS = [
    ['SUP-RME', 'Realmobile Electronics (Hong Kong) Ltd', 'Hong Kong', 'ODM / CKD kit supplier', 'A', 96.4, 45, 'FOB Hong Kong', 'L/C 90d usance'],
    ['SUP-SSI', 'Sun Shine International (HK) Ltd', 'Hong Kong', 'Authorised purchasing party', 'A', 95.1, 45, 'FCA Hong Kong', 'L/C 90d usance'],
    ['SUP-ILJ', 'Iljin Electronics India Pvt Ltd', 'Noida, India', 'Contract manufacturer — CKD/SKD assembly', 'A', 97.8, 7, 'Ex-works Noida', 'Net 45'],
    ['SUP-PDG', 'Padget Electronics Pvt Ltd (Dixon)', 'Noida, India', 'Contract manufacturer — PCBA & assembly', 'B', 93.2, 10, 'Ex-works Noida', 'Net 30'],
    ['SUP-SLC', 'Salcomp Manufacturing India Pvt Ltd', 'Sriperumbudur, India', 'Chargers and cables', 'A', 98.2, 14, 'FOR Chennai', 'Net 45'],
    ['SUP-BOE', 'BOE Technology Group', 'Chengdu, China', 'LCD / display modules', 'A', 94.9, 32, 'FOB Shenzhen', 'L/C 60d'],
    ['SUP-TMA', 'Tianma Microelectronics', 'Wuhan, China', 'Display modules — feature phone', 'B', 92.4, 35, 'FOB Shenzhen', 'L/C 60d'],
    ['SUP-SNY', 'Sunny Optical Technology', 'Ningbo, China', 'Camera modules', 'A', 96.0, 30, 'FOB Ningbo', 'L/C 60d'],
    ['SUP-DSY', 'Desay Battery', 'Huizhou, China', 'Li-ion battery packs', 'A', 97.1, 28, 'FOB Shenzhen', 'L/C 60d'],
    ['SUP-GTK', 'Goertek Inc.', 'Weifang, China', 'Acoustics, TWS modules', 'A', 95.6, 30, 'FOB Qingdao', 'L/C 60d'],
    ['SUP-UNI', 'UNISOC (Shanghai) Technologies', 'Shanghai, China', 'Application processors', 'A', 98.9, 56, 'FOB Shanghai', 'L/C 90d'],
    ['SUP-MUR', 'Murata Manufacturing', 'Kyoto, Japan', 'Passives, RF filters', 'A', 99.1, 40, 'FOB Osaka', 'Net 60'],
    ['SUP-YGO', 'Yageo Corporation', 'Kaohsiung, Taiwan', 'Resistors, MLCC', 'A', 98.0, 35, 'FOB Kaohsiung', 'Net 60'],
    ['SUP-AMP', 'Amphenol Interconnect India', 'Pune, India', 'Connectors, FPC', 'B', 93.8, 12, 'FOR Pune', 'Net 45'],
    ['SUP-VNY', 'Vinyas Innovative Technologies', 'Mysuru, India', 'PCB fabrication', 'B', 91.7, 18, 'FOR Mysuru', 'Net 45'],
    ['SUP-ELN', 'Elin Electronics Ltd', 'Ghaziabad, India', 'Plastic housings, mechanicals', 'B', 90.2, 9, 'FOR Ghaziabad', 'Net 30'],
    ['SUP-TDK', 'TDK India', 'Gurugram, India', 'Inductors, EMI components', 'A', 97.4, 21, 'FOR Gurugram', 'Net 45'],
    ['SUP-PKG', 'Parksons Packaging Ltd', 'Daman, India', 'Retail cartons & inserts', 'A', 96.8, 8, 'FOR Daman', 'Net 30'],
    ['SUP-LBL', 'Avery Dennison India', 'Bengaluru, India', 'Labels, security seals', 'A', 98.5, 6, 'FOR Bengaluru', 'Net 30'],
    ['SUP-HQN', 'Huaqin Technology', 'Shanghai, China', 'ODM PCBA — feature phones', 'A', 95.3, 34, 'FOB Shanghai', 'L/C 90d']
  ];

  /* ------------------------------------------------------------ customers -- */
  const CUSTOMERS = [
    ['CUS-NDS', 'North India Distribution Services', 'Delhi NCR', 'DOMESTIC', 30, 'A'],
    ['CUS-WMD', 'Westline Mobile Distributors', 'Mumbai', 'DOMESTIC', 30, 'A'],
    ['CUS-SIT', 'Southern Infotel Traders', 'Chennai', 'DOMESTIC', 45, 'B'],
    ['CUS-EBM', 'Eastern Bengal Mobiles', 'Kolkata', 'DOMESTIC', 45, 'B'],
    ['CUS-GJT', 'Gujarat Telelink Pvt Ltd', 'Ahmedabad', 'DOMESTIC', 30, 'A'],
    ['CUS-RCM', 'Rajasthan Cellcom', 'Jaipur', 'DOMESTIC', 45, 'C'],
    ['CUS-AMZ', 'Amazon Seller Services (Retail)', 'Bengaluru', 'ECOM', 21, 'A'],
    ['CUS-FLK', 'Flipkart Internet Pvt Ltd', 'Bengaluru', 'ECOM', 21, 'A'],
    ['CUS-MRC', 'Distri Maroc Télécom SARL', 'Casablanca, Morocco', 'EXPORT', 60, 'A'],
    ['CUS-ZMB', 'Zambezi Mobile Ltd', 'Lusaka, Zambia', 'EXPORT', 60, 'B'],
    ['CUS-NGA', 'Lagos Telecom Traders Ltd', 'Lagos, Nigeria', 'EXPORT', 60, 'B'],
    ['CUS-KEN', 'Nairobi Handset Hub Ltd', 'Nairobi, Kenya', 'EXPORT', 60, 'C']
  ];

  MES.seed.items = function (ctx) {
    const R = ctx.rng;

    /* ------------------------------------------------------------- UoM --- */
    const uoms = [
      ['EA', 'Each', 0], ['PC', 'Piece', 0], ['SET', 'Set', 0], ['BOX', 'Box', 0],
      ['CTN', 'Carton', 0], ['PLT', 'Pallet', 0], ['KG', 'Kilogram', 3], ['G', 'Gram', 2],
      ['M', 'Metre', 2], ['L', 'Litre', 3], ['ML', 'Millilitre', 1], ['REEL', 'Reel', 0],
      ['TRAY', 'Tray', 0], ['ROLL', 'Roll', 0], ['SHT', 'Sheet', 0]
    ];
    for (const [code, name, dp] of uoms) DB.insert('uoms', { id: 'UOM-' + code, code, name, decimals: dp });

    /* ------------------------------------------------------ item groups --- */
    const groups = [
      ['FG-PHONE', 'Finished goods — smartphones', 'FG'],
      ['FG-FEATURE', 'Finished goods — feature phones', 'FG'],
      ['FG-TABLET', 'Finished goods — tablets', 'FG'],
      ['FG-ACC', 'Finished goods — audio & wearables', 'FG'],
      ['SF-DEVICE', 'Semi-finished — assembled device', 'SFG'],
      ['SF-PCBA', 'Semi-finished — populated board', 'SFG'],
      ['RM-SEMI', 'Semiconductors', 'RM'],
      ['RM-DISP', 'Display & touch', 'RM'],
      ['RM-CAM', 'Camera modules', 'RM'],
      ['RM-BATT', 'Battery & power', 'RM'],
      ['RM-MECH', 'Mechanicals & housing', 'RM'],
      ['RM-ACOU', 'Acoustics', 'RM'],
      ['RM-PASS', 'Passive components', 'RM'],
      ['RM-CONN', 'Connectors & FPC', 'RM'],
      ['RM-PCB', 'Bare boards', 'RM'],
      ['RM-CONS', 'Process consumables', 'CONS'],
      ['PK-RETAIL', 'Retail packaging', 'PKG'],
      ['PK-TRANS', 'Transport packaging', 'PKG'],
      ['ACC-INBOX', 'In-box accessories', 'RM']
    ];
    for (const [code, name, type] of groups) {
      DB.insert('itemGroups', { id: 'IG-' + code, code, name, type });
    }

    const famOf = (code) => {
      for (const pr of PRODUCTS) if (code.indexOf(pr.code) >= 0) return pr.family;
      if (code.indexOf('PK-') === 0) return 'Packaging';
      if (code.indexOf('ACC-') === 0) return 'Accessory';
      return 'Component';
    };
    const mkItem = (o) => DB.insert('items', Object.assign({
      id: 'ITM-' + o.code, family: famOf(o.code),
      uom: 'EA', abc: 'B', active: true, serialised: false, lotControlled: true,
      shelfLifeDays: null, leadTimeDays: 21, safetyStock: 0, moq: 0,
      stdCost: 0, hsn: '85171300', createdAt: U.addDays(ctx.epoch, -R.int(120, 700)),
      inspectionRequired: false, hazardous: false, rohs: true, spec: '', drawingRev: 'A'
    }, o));

    /* ---------------------------------------------------- finished goods -- */
    for (const p of PRODUCTS) {
      const grp = p.cls === 'KIT' ? 'FG-ACC' : p.code === 'FLEXPAD1' ? 'FG-TABLET'
        : p.cls === 'FEATURE' ? 'FG-FEATURE' : 'FG-PHONE';
      mkItem({
        code: 'FG-' + p.brand.toUpperCase().slice(0, 3) + '-' + p.code,
        name: p.name + ' — retail pack',
        description: [p.disp, p.soc, p.mem, p.cam, p.batt].filter((x) => x && x !== '—').join(' · '),
        group: grp, type: 'FG', brand: p.brand, model: p.code, productClass: p.cls,
        uom: 'EA', abc: 'A', serialised: p.tac != null, lotControlled: true,
        stdCost: Math.round(p.fob * 88.4 * 1.06), mrp: p.mrp, fobUsd: p.fob,
        netWeightKg: p.weight, packQty: p.pack, hsn: p.cls === 'KIT' ? '85183000' : '85171300',
        tac: p.tac, colors: p.colors, os: p.os, network: p.net, family: p.family,
        cyclePerHour: p.cph, inspectionRequired: true, leadTimeDays: 3,
        spec: p.extra, safetyStock: p.cls === 'KIT' ? 2000 : 5000,
        bisRegNo: 'R-4' + U.pad(R.int(1000000, 9999999), 7),
        tecMtcte: 'MTCTE/' + U.pad(R.int(10000, 99999), 5) + '/2026',
        eanBase: null
      });
    }

    /* -------------------------------------------------- semi-finished ----- */
    for (const p of PRODUCTS) {
      if (p.cls === 'KIT') continue;
      mkItem({
        code: 'SF-' + p.code + '-DEV',
        name: p.name + ' — assembled device (unpacked)',
        group: 'SF-DEVICE', type: 'SFG', brand: p.brand, model: p.code,
        uom: 'EA', abc: 'A', serialised: true, stdCost: Math.round(p.fob * 88.4 * 0.86),
        netWeightKg: p.weight * 0.78, inspectionRequired: true, leadTimeDays: 1,
        tac: p.tac, spec: 'Device complete, pre-pack. IMEI written and RF calibrated.'
      });
      if (p.cls === 'ASSY') {
        mkItem({
          code: 'SF-' + p.code + '-PCBA',
          name: p.name + ' — main PCBA',
          group: 'SF-PCBA', type: 'SFG', brand: p.brand, model: p.code,
          uom: 'EA', abc: 'A', serialised: true, stdCost: Math.round(p.fob * 88.4 * 0.42),
          netWeightKg: 0.028, inspectionRequired: true, leadTimeDays: 1,
          spec: 'SMT-populated, ICT passed, shielded.'
        });
      }
    }

    /* ------------------------------------------------ model-specific RM --- */
    const rmDefs = [];
    for (const p of PRODUCTS) {
      if (p.cls === 'KIT') {
        rmDefs.push(
          ['RM-' + p.code + '-MOD', p.name + ' — imported module (SKD)', 'RM-SEMI', p.fob * 88.4 * 0.62, 'SUP-GTK', 34],
          ['RM-' + p.code + '-CBL', p.name + ' — charging cable', 'RM-CONN', 22, 'SUP-SLC', 14]
        );
        continue;
      }
      const scale = p.fob;
      rmDefs.push(
        ['RM-' + p.code + '-LCD', p.name + ' — display module', 'RM-DISP', scale * 88.4 * 0.22, p.cls === 'FEATURE' ? 'SUP-TMA' : 'SUP-BOE', 32],
        ['RM-' + p.code + '-BAT', p.name + ' — battery pack ' + p.batt, 'RM-BATT', scale * 88.4 * 0.09, 'SUP-DSY', 28],
        ['RM-' + p.code + '-HSG', p.name + ' — housing kit (front+back+frame)', 'RM-MECH', scale * 88.4 * 0.075, 'SUP-ELN', 12],
        ['RM-' + p.code + '-SPK', p.name + ' — speaker + receiver set', 'RM-ACOU', scale * 88.4 * 0.028, 'SUP-GTK', 30],
        ['RM-' + p.code + '-FPC', p.name + ' — main FPC / charging board', 'RM-CONN', scale * 88.4 * 0.032, 'SUP-AMP', 18]
      );
      if (p.cam !== '—') {
        rmDefs.push(['RM-' + p.code + '-CAMR', p.name + ' — rear camera module', 'RM-CAM', scale * 88.4 * 0.085, 'SUP-SNY', 30]);
        if (p.cls === 'ASSY') rmDefs.push(['RM-' + p.code + '-CAMF', p.name + ' — front camera module', 'RM-CAM', scale * 88.4 * 0.035, 'SUP-SNY', 30]);
      }
      if (p.cls === 'ASSY') {
        rmDefs.push(
          ['RM-' + p.code + '-PCB', p.name + ' — bare PCB (8L HDI)', 'RM-PCB', scale * 88.4 * 0.045, 'SUP-VNY', 18],
          ['RM-' + p.code + '-SOC', p.soc + ' application processor', 'RM-SEMI', scale * 88.4 * 0.16, 'SUP-UNI', 56],
          ['RM-' + p.code + '-MEM', p.mem + ' LPDDR/eMMC stack', 'RM-SEMI', scale * 88.4 * 0.13, 'SUP-UNI', 49],
          ['RM-' + p.code + '-PMIC', p.code + ' power management IC', 'RM-SEMI', scale * 88.4 * 0.026, 'SUP-UNI', 42],
          ['RM-' + p.code + '-RFPA', p.code + ' RF front-end / PA module', 'RM-SEMI', scale * 88.4 * 0.048, 'SUP-MUR', 40],
          ['RM-' + p.code + '-SHLD', p.code + ' EMI shield can set', 'RM-MECH', scale * 88.4 * 0.008, 'SUP-ELN', 12]
        );
      } else {
        rmDefs.push(['RM-' + p.code + '-PCBA', p.name + ' — imported PCBA (SKD)', 'RM-SEMI', scale * 88.4 * 0.44, 'SUP-HQN', 34]);
      }
    }

    for (const [code, name, group, cost, sup, lt] of rmDefs) {
      mkItem({
        code, name, group, type: group === 'RM-CONS' ? 'CONS' : 'RM',
        uom: 'EA', abc: cost > 400 ? 'A' : cost > 80 ? 'B' : 'C',
        stdCost: U.round(cost, 2), primarySupplier: sup, leadTimeDays: lt,
        inspectionRequired: ['RM-DISP', 'RM-CAM', 'RM-BATT', 'RM-SEMI'].indexOf(group) >= 0,
        safetyStock: Math.round(R.int(3, 12) * 1000), moq: 5000,
        shelfLifeDays: group === 'RM-BATT' ? 365 : null,
        hazardous: group === 'RM-BATT',
        hsn: group === 'RM-BATT' ? '85076000' : '85177090'
      });
    }

    /* ----------------------------------------------------- generic RM ----- */
    const generic = [
      ['RM-PASS-MLCC0402', 'MLCC 0402 100nF X7R 16V', 'RM-PASS', 0.11, 'SUP-YGO', 'REEL'],
      ['RM-PASS-MLCC0603', 'MLCC 0603 10uF X5R 10V', 'RM-PASS', 0.26, 'SUP-MUR', 'REEL'],
      ['RM-PASS-RES0402', 'Chip resistor 0402 10k 1%', 'RM-PASS', 0.04, 'SUP-YGO', 'REEL'],
      ['RM-PASS-IND', 'Power inductor 2.2uH 3A', 'RM-PASS', 1.42, 'SUP-TDK', 'REEL'],
      ['RM-PASS-XTAL', 'Crystal 26 MHz ±10ppm', 'RM-PASS', 4.10, 'SUP-MUR', 'REEL'],
      ['RM-PASS-FILT', 'SAW filter B3/B40', 'RM-PASS', 9.80, 'SUP-MUR', 'REEL'],
      ['RM-CONN-USBC', 'USB Type-C receptacle 16P', 'RM-CONN', 5.60, 'SUP-AMP', 'TRAY'],
      ['RM-CONN-BTB', 'Board-to-board connector 0.35mm 40P', 'RM-CONN', 3.90, 'SUP-AMP', 'TRAY'],
      ['RM-CONN-SIM', 'SIM + microSD tray assembly', 'RM-MECH', 6.20, 'SUP-ELN', 'TRAY'],
      ['RM-MECH-SCRW', 'Screw M1.4×3.5 SS, black', 'RM-MECH', 0.18, 'SUP-ELN', 'EA'],
      ['RM-MECH-ADHV', 'Waterproof adhesive frame kit', 'RM-MECH', 3.10, 'SUP-ELN', 'SET'],
      ['RM-MECH-VIB', 'Linear vibration motor', 'RM-MECH', 12.40, 'SUP-GTK', 'TRAY'],
      ['RM-MECH-FP', 'Side-mounted fingerprint sensor', 'RM-SEMI', 38.20, 'SUP-GTK', 'TRAY'],
      ['RM-ACOU-MIC', 'MEMS microphone −38dB', 'RM-ACOU', 4.80, 'SUP-GTK', 'REEL'],
      ['RM-CONS-PASTE', 'Solder paste SAC305 Type 4 (500 g jar)', 'RM-CONS', 2450, 'SUP-MUR', 'EA'],
      ['RM-CONS-FLUX', 'No-clean flux, 1 L', 'RM-CONS', 1180, 'SUP-MUR', 'L'],
      ['RM-CONS-STNCL', 'SMT stencil (model-specific)', 'RM-CONS', 8600, 'SUP-VNY', 'EA'],
      ['RM-CONS-ESD', 'ESD wrist strap', 'RM-CONS', 145, 'SUP-ELN', 'EA'],
      ['RM-CONS-GLOVE', 'ESD gloves (pair)', 'RM-CONS', 22, 'SUP-ELN', 'EA'],
      ['ACC-CHG10W', '10W travel adapter (BIS)', 'ACC-INBOX', 118, 'SUP-SLC', 'EA'],
      ['ACC-CHG18W', '18W fast charger (BIS)', 'ACC-INBOX', 186, 'SUP-SLC', 'EA'],
      ['ACC-CBL-C', 'USB-A to Type-C cable 1 m', 'ACC-INBOX', 34, 'SUP-SLC', 'EA'],
      ['ACC-CBL-MI', 'USB-A to micro-USB cable 1 m', 'ACC-INBOX', 26, 'SUP-SLC', 'EA'],
      ['ACC-EARPH', 'Wired earphone 3.5 mm', 'ACC-INBOX', 42, 'SUP-GTK', 'EA'],
      ['ACC-SIMPIN', 'SIM ejector pin', 'ACC-INBOX', 1.80, 'SUP-ELN', 'EA'],
      ['ACC-PROT', 'Pre-applied screen protector', 'ACC-INBOX', 9.40, 'SUP-LBL', 'EA'],
      ['PK-BOX-S', 'Retail box — small (feature phone)', 'PK-RETAIL', 11.20, 'SUP-PKG', 'EA'],
      ['PK-BOX-M', 'Retail box — medium (smartphone)', 'PK-RETAIL', 18.60, 'SUP-PKG', 'EA'],
      ['PK-BOX-L', 'Retail box — large (tablet)', 'PK-RETAIL', 31.40, 'SUP-PKG', 'EA'],
      ['PK-BOX-A', 'Retail box — accessory', 'PK-RETAIL', 9.80, 'SUP-PKG', 'EA'],
      ['PK-TRAY', 'Moulded pulp insert tray', 'PK-RETAIL', 4.60, 'SUP-PKG', 'EA'],
      ['PK-MANUAL', 'User manual + warranty card (multi-lingual)', 'PK-RETAIL', 3.90, 'SUP-PKG', 'EA'],
      ['PK-LBL-IMEI', 'IMEI / barcode label set', 'PK-RETAIL', 1.40, 'SUP-LBL', 'EA'],
      ['PK-LBL-SEAL', 'Tamper-evident security seal', 'PK-RETAIL', 0.90, 'SUP-LBL', 'EA'],
      ['PK-CTN-20', 'Master carton — 20 units', 'PK-TRANS', 42.00, 'SUP-PKG', 'EA'],
      ['PK-CTN-40', 'Master carton — 40 units', 'PK-TRANS', 55.00, 'SUP-PKG', 'EA'],
      ['PK-CTN-60', 'Master carton — 60 units', 'PK-TRANS', 61.00, 'SUP-PKG', 'EA'],
      ['PK-CTN-80', 'Master carton — 80 units', 'PK-TRANS', 68.00, 'SUP-PKG', 'EA'],
      ['PK-CTN-08', 'Master carton — 8 units (tablet)', 'PK-TRANS', 48.00, 'SUP-PKG', 'EA'],
      ['PK-CTN-50', 'Master carton — 50 units (accessory)', 'PK-TRANS', 46.00, 'SUP-PKG', 'EA'],
      ['PK-PALLET', 'Export pallet, heat-treated', 'PK-TRANS', 420.00, 'SUP-PKG', 'EA'],
      ['PK-STRAP', 'PP strapping roll', 'PK-TRANS', 260.00, 'SUP-PKG', 'ROLL'],
      ['PK-WRAP', 'Stretch wrap film', 'PK-TRANS', 340.00, 'SUP-PKG', 'ROLL']
    ];
    for (const [code, name, group, cost, sup, uom] of generic) {
      mkItem({
        code, name, group,
        type: group.startsWith('PK') ? 'PKG' : group === 'RM-CONS' ? 'CONS' : 'RM',
        uom, stdCost: cost, primarySupplier: sup,
        abc: cost > 400 ? 'A' : cost > 40 ? 'B' : 'C',
        leadTimeDays: sup === 'SUP-PKG' || sup === 'SUP-LBL' ? 8 : 30,
        inspectionRequired: group === 'ACC-INBOX' || group === 'RM-SEMI',
        safetyStock: Math.round(R.int(10, 60) * 1000),
        moq: cost > 1000 ? 20 : cost > 100 ? 500 : cost > 10 ? 5000 : cost > 1 ? 25000 : 250000,
        hsn: group.startsWith('PK') ? '48191010' : '85177090'
      });
    }

    /* ------------------------------------------------------- suppliers ---- */
    for (const [id, name, loc, scope, grade, otd, lt, incoterm, terms] of SUPPLIERS) {
      DB.insert('suppliers', {
        id, code: id.replace('SUP-', ''), name, location: loc, scope,
        grade, otdPct: otd, leadTimeDays: lt, incoterm, paymentTerms: terms,
        active: true, qualityPpm: Math.round(R.int(120, 2600)),
        auditScore: U.round(R.norm(88, 6), 1), lastAuditAt: U.addDays(ctx.epoch, -R.int(20, 300)),
        contact: 'procurement@' + U.slug(name).slice(0, 14) + '.com',
        currency: loc.indexOf('India') >= 0 ? 'INR' : 'USD',
        isoCerts: grade === 'A' ? ['ISO 9001', 'ISO 14001'] : ['ISO 9001']
      });
    }

    /* -------------------------------------------------------- customers --- */
    for (const [id, name, loc, channel, terms, tier] of CUSTOMERS) {
      DB.insert('customers', {
        id, code: id.replace('CUS-', ''), name, location: loc, channel,
        paymentTermsDays: terms, tier, active: true,
        creditLimit: tier === 'A' ? 90000000 : tier === 'B' ? 45000000 : 18000000,
        currency: channel === 'EXPORT' ? 'USD' : 'INR',
        incoterm: channel === 'EXPORT' ? 'FOB Nhava Sheva' : 'FOR destination',
        requiresSerialFile: channel === 'EXPORT' || channel === 'ECOM',
        gstin: channel === 'EXPORT' ? null : U.pad(R.int(1, 37), 2) + 'AAB' + 'CS' + U.pad(R.int(1000, 9999), 4) + 'K1Z' + R.int(1, 9)
      });
    }

    /* ------------------------------------------- approved vendor list ----- */
    for (const it of DB.all('items')) {
      if (!it.primarySupplier) continue;
      DB.insert('approvedVendorList', {
        id: 'AVL-' + it.code, itemId: it.id, supplierId: it.primarySupplier,
        approvedAt: U.addDays(ctx.epoch, -R.int(60, 600)), status: 'APPROVED',
        ppapLevel: 3, price: it.stdCost, currency: 'INR',
        validTo: U.addDays(ctx.epoch, R.int(60, 500))
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

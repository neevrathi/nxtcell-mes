/* ==========================================================================
 * Nxtcell MES — seed/00-org.js
 * Organisation: legal entity, plants, shift calendar, users, roles, config.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  MES.seed = MES.seed || {};

  MES.seed.org = function (ctx) {
    const R = ctx.rng;

    /* ------------------------------------------------------------ plants -- */
    DB.insertMany('plants', [
      {
        id: 'PL-NOI', code: 'NOI', name: 'Noida Assembly Plant',
        legalEntity: 'Nxtcell Mobility Private Limited',
        operatedBy: 'Iljin Electronics India Pvt Ltd (contract manufacturer)',
        address: 'Plot 21-A, Sector 63, Noida, Gautam Buddha Nagar, Uttar Pradesh 201301',
        gstin: '09AAJCN4821K1Z6', tz: 'Asia/Kolkata', currency: 'INR',
        type: 'MANUFACTURING', capacityPerDay: 34000,
        certifications: ['ISO 9001:2015', 'ISO 14001:2015', 'ISO 45001', 'BIS CRS', 'TEC MTCTE'],
        goLive: U.addDays(ctx.epoch, -412), active: true,
        lat: 28.6265, lng: 77.3720
      },
      {
        id: 'PL-FBD', code: 'FBD', name: 'Faridabad HQ & Central Warehouse',
        legalEntity: 'Nxtcell Mobility Private Limited',
        operatedBy: 'Nxtcell Mobility Private Limited',
        address: 'Plot 44, Sector 27-C, Mathura Road, Faridabad, Haryana 121003',
        gstin: '06AAJCN4821K1ZB', tz: 'Asia/Kolkata', currency: 'INR',
        type: 'WAREHOUSE_REWORK', capacityPerDay: 4000,
        certifications: ['ISO 9001:2015'],
        goLive: U.addDays(ctx.epoch, -520), active: true,
        lat: 28.4089, lng: 77.3178
      }
    ]);

    /* ------------------------------------------------------------- roles -- */
    for (const r of MES.rbac.ROLE_DEFS) {
      DB.insert('roles', {
        id: r.id, code: r.code, name: r.name, description: r.desc,
        grants: r.grants, color: r.color, system: true,
        userCount: 0
      });
    }

    /* ------------------------------------------------------------ shifts -- */
    const shifts = [
      { id: 'SH-A', code: 'A', name: 'Shift A — Morning', startMin: 6 * 60, durationMin: 8 * 60, breakMin: 40, color: '#38bdf8' },
      { id: 'SH-B', code: 'B', name: 'Shift B — Evening', startMin: 14 * 60, durationMin: 8 * 60, breakMin: 40, color: '#a78bfa' },
      { id: 'SH-C', code: 'C', name: 'Shift C — Night', startMin: 22 * 60, durationMin: 8 * 60, breakMin: 40, color: '#f472b6' }
    ];
    DB.insertMany('shifts', shifts.map((s) => Object.assign({
      plantId: 'PL-NOI', workingDays: [1, 2, 3, 4, 5, 6], plannedMin: s.durationMin - s.breakMin
    }, s)));

    /* ------------------------------------------------------------- users -- */
    const PEOPLE = [
      ['Ansh Rathi', 'ansh.rathi', ['PLANT_MANAGER'], 'Head of Operations', 'PL-NOI', 'A'],
      ['Neev Rathi', 'neev.rathi', ['SYS_ADMIN', 'PLANT_MANAGER'], 'Director', 'PL-NOI', 'A'],
      ['Rakesh Menon', 'rakesh.menon', ['PLANT_MANAGER'], 'Plant Head — Noida', 'PL-NOI', 'A'],
      ['Sunita Deshpande', 'sunita.deshpande', ['PLANNER'], 'Senior Production Planner', 'PL-NOI', 'A'],
      ['Vikram Chauhan', 'vikram.chauhan', ['PLANNER'], 'Material Planner', 'PL-NOI', 'A'],
      ['Imran Sheikh', 'imran.sheikh', ['SUPERVISOR'], 'Line Supervisor — ASSY-1', 'PL-NOI', 'A'],
      ['Priya Nair', 'priya.nair', ['SUPERVISOR'], 'Line Supervisor — ASSY-2', 'PL-NOI', 'B'],
      ['Gurpreet Singh', 'gurpreet.singh', ['SUPERVISOR'], 'Line Supervisor — ASSY-3', 'PL-NOI', 'C'],
      ['Deepak Yadav', 'deepak.yadav', ['SUPERVISOR'], 'Line Supervisor — SMT', 'PL-NOI', 'A'],
      ['Fatima Qureshi', 'fatima.qureshi', ['SUPERVISOR'], 'Line Supervisor — Packing', 'PL-NOI', 'B'],
      ['Anjali Verma', 'anjali.verma', ['QUALITY_MANAGER'], 'Head of Quality', 'PL-NOI', 'A'],
      ['Sanjay Bhatt', 'sanjay.bhatt', ['QUALITY_ENGINEER'], 'Senior Quality Engineer', 'PL-NOI', 'A'],
      ['Meera Iyer', 'meera.iyer', ['QUALITY_ENGINEER'], 'Quality Engineer — SMT', 'PL-NOI', 'B'],
      ['Rohit Sharma', 'rohit.sharma', ['QUALITY_ENGINEER'], 'Quality Engineer — Incoming', 'PL-NOI', 'A'],
      ['Kavita Joshi', 'kavita.joshi', ['STORES'], 'Stores Manager', 'PL-NOI', 'A'],
      ['Ramesh Gupta', 'ramesh.gupta', ['STORES'], 'Warehouse Executive', 'PL-NOI', 'B'],
      ['Naveen Kumar', 'naveen.kumar', ['STORES'], 'Warehouse Executive — FBD', 'PL-FBD', 'A'],
      ['Arun Pillai', 'arun.pillai', ['MAINTENANCE'], 'Maintenance Manager', 'PL-NOI', 'A'],
      ['Salim Ansari', 'salim.ansari', ['MAINTENANCE'], 'Maintenance Technician', 'PL-NOI', 'B'],
      ['Jitendra Rawat', 'jitendra.rawat', ['MAINTENANCE'], 'SMT Equipment Engineer', 'PL-NOI', 'C'],
      ['Nikhil Bansal', 'nikhil.bansal', ['INTEGRATION'], 'IT / MES Administrator', 'PL-NOI', 'A'],
      ['Shubham Shetty', 'shubham.shetty', ['AUDITOR'], 'Internal Auditor', 'PL-FBD', 'A']
    ];

    const OPERATORS = [
      'Pooja Rani', 'Sandeep Tomar', 'Rekha Devi', 'Mohd Faisal', 'Sarita Kumari',
      'Ajay Prajapati', 'Nisha Bharti', 'Rajendra Pal', 'Kiran Bala', 'Shyam Sundar',
      'Anita Chauhan', 'Manoj Tiwari', 'Sunil Kashyap', 'Preeti Singh', 'Vinod Saini',
      'Lakshmi Devi', 'Rahul Kumar', 'Geeta Sharma', 'Amit Baisoya', 'Neha Gautam',
      'Suresh Rawat', 'Kamla Devi', 'Dinesh Nagar', 'Sapna Yadav', 'Bhupendra Negi',
      'Rani Kumari', 'Om Prakash', 'Jyoti Mishra', 'Vishal Solanki', 'Renu Bala',
      'Harish Chandra', 'Babita Devi', 'Ranjan Das', 'Seema Khatun', 'Pankaj Rathore',
      'Usha Rani', 'Tarun Vaid', 'Shabnam Bano', 'Devendra Singh', 'Poonam Kumari'
    ];

    let empSeq = 1000;
    const mkUser = (name, username, roles, title, plantId, shift, isOp) => {
      const id = 'USR-' + U.pad(++empSeq - 1000, 3);
      return DB.insert('users', {
        id,
        empCode: 'NX' + U.pad(empSeq, 5),
        name, username,
        email: username + '@nxtcell.in',
        roles, title,
        defaultPlantId: plantId,
        shiftCode: shift,
        active: true,
        isOperator: !!isOp,
        phone: '+91 9' + U.pad(R.int(100000000, 899999999), 9),
        joinedAt: U.addDays(ctx.epoch, -R.int(60, 900)),
        lastLoginAt: U.addHours(ctx.epoch, -R.int(1, 72)),
        badgeId: 'BDG' + U.pad(R.int(1, 99999), 5),
        certifications: [],
        avatarHue: U.hashStr(name) % 360,
        mfaEnabled: !isOp,
        failedLogins: 0
      });
    };

    for (const p of PEOPLE) mkUser(p[0], p[1], p[2], p[3], p[4], p[5], false);
    OPERATORS.forEach((n, i) => {
      const uname = U.slug(n).replace(/-/g, '.');
      mkUser(n, uname, ['OPERATOR'], 'Line Operator', 'PL-NOI', ['A', 'B', 'C'][i % 3], true);
    });

    // role user counts
    for (const r of DB.all('roles')) {
      r.userCount = DB.all('users').filter((u) => u.roles.indexOf(r.code) >= 0).length;
    }

    /* ------------------------------------------------------ number series -- */
    const series = [
      ['WO', 'WO-', 'Work order', '{prefix}{yy}{seq:5}'],
      ['SO', 'SO-', 'Sales order', '{prefix}{yy}{seq:5}'],
      ['GRN', 'GRN-', 'Goods receipt note', '{prefix}{yy}{mm}{seq:4}'],
      ['NCR', 'NCR-', 'Non-conformance report', '{prefix}{yy}{seq:4}'],
      ['CAPA', 'CAPA-', 'Corrective / preventive action', '{prefix}{yy}{seq:3}'],
      ['MO', 'MO-', 'Maintenance order', '{prefix}{yy}{seq:4}'],
      ['LOT', 'LOT-', 'Material lot', '{prefix}{yy}{mm}{seq:5}'],
      ['CTN', 'CTN-', 'Carton', '{prefix}{yy}{seq:6}'],
      ['PLT', 'PLT-', 'Pallet', '{prefix}{yy}{seq:5}'],
      ['SHP', 'SHP-', 'Shipment', '{prefix}{yy}{seq:4}'],
      ['INSP', 'INSP-', 'Inspection', '{prefix}{yy}{seq:5}'],
      ['CC', 'CC-', 'Cycle count', '{prefix}{yy}{seq:4}'],
      ['PO', 'PO-', 'Purchase order', '{prefix}{yy}{seq:4}'],
      ['RWK', 'RWK-', 'Rework order', '{prefix}{yy}{seq:4}'],
      ['AND', 'AND-', 'Andon call', '{prefix}{yy}{seq:5}'],
      ['DEV', 'DEV-', 'Deviation', '{prefix}{yy}{seq:3}'],
      ['ECN', 'ECN-', 'Engineering change note', '{prefix}{yy}{seq:3}']
    ];
    for (const [code, prefix, desc, pattern] of series) {
      DB.insert('numberSeries', {
        id: 'NS-' + code, code, prefix, description: desc, pattern,
        next: 1, resetPolicy: 'yearly', lastReset: ctx.epoch, editable: true
      });
    }

    /* ---------------------------------------------------------- settings -- */
    const set = (k, v, group, label, type, help) =>
      DB.insert('settings', { id: 'SET-' + k, key: k, value: v, group, label, type: type || 'text', help: help || '' });

    set('company.name', 'Nxtcell Mobility Private Limited', 'Company', 'Legal entity name');
    set('company.cin', 'U32201HR2023PTC112947', 'Company', 'Corporate identity number');
    set('company.gs1Prefix', '890' + U.pad(R.int(1000, 9999), 4), 'Company', 'GS1 India company prefix');
    set('mes.oee.targetPct', 85, 'KPI targets', 'OEE target (%)', 'number');
    set('mes.fpy.targetPct', 97.5, 'KPI targets', 'First-pass-yield target (%)', 'number');
    set('mes.dpmo.target', 3500, 'KPI targets', 'DPMO target', 'number');
    set('mes.otd.targetPct', 95, 'KPI targets', 'On-time delivery target (%)', 'number');
    set('mes.scrap.targetPct', 0.8, 'KPI targets', 'Scrap target (%)', 'number');
    set('mes.backflush', true, 'Execution', 'Backflush components on operation confirmation', 'bool',
      'When off, components must be scan-issued at the line.');
    set('mes.autoRelease', false, 'Execution', 'Auto-release work orders when material is available', 'bool');
    set('mes.serialMandatory', true, 'Serialisation', 'Serial scan mandatory at IMEI and FQC stations', 'bool');
    set('mes.imei.dualSim', true, 'Serialisation', 'Allocate two IMEIs per dual-SIM device', 'bool');
    set('mes.imei.checkDigit', 'luhn', 'Serialisation', 'IMEI check-digit algorithm');
    set('mes.aql.level', 'II', 'Quality', 'ANSI/ASQ Z1.4 general inspection level');
    set('mes.aql.major', 0.65, 'Quality', 'AQL — major defects', 'number');
    set('mes.aql.minor', 2.5, 'Quality', 'AQL — minor defects', 'number');
    set('mes.spc.subgroup', 5, 'Quality', 'SPC subgroup size', 'number');
    set('mes.hold.autoOnNcr', true, 'Quality', 'Auto-hold lot when an NCR is raised', 'bool');
    set('mes.esign.enabled', true, 'Compliance', 'Require electronic signature on critical actions', 'bool');
    set('mes.audit.retentionDays', 2555, 'Compliance', 'Audit trail retention (days)', 'number', '7 years.');
    set('erp.endpoint', 'https://erp.nxtcell.in/api/v2', 'Integration', 'ERP endpoint');
    set('erp.pollSeconds', 120, 'Integration', 'ERP polling interval (s)', 'number');
    set('dot.icdr.endpoint', 'https://icdr.gov.in/devicesetu/api/imei', 'Integration', 'DoT ICDR (Device Setu) endpoint');
    set('gsma.tacPortal', 'https://imeidb.gsma.com', 'Integration', 'GSMA IMEI database');

    /* ----------------------------------------------------- KPI targets ---- */
    const kt = (code, name, target, unit, dir, group) =>
      DB.insert('kpiTargets', { id: 'KPI-' + code, code, name, target, unit, direction: dir, group });
    kt('OEE', 'Overall Equipment Effectiveness', 85, '%', 'up', 'Productivity');
    kt('AVAIL', 'Availability', 92, '%', 'up', 'Productivity');
    kt('PERF', 'Performance', 95, '%', 'up', 'Productivity');
    kt('QUAL', 'Quality rate', 98.5, '%', 'up', 'Productivity');
    kt('FPY', 'First pass yield', 97.5, '%', 'up', 'Quality');
    kt('RTY', 'Rolled throughput yield', 94, '%', 'up', 'Quality');
    kt('DPMO', 'Defects per million opportunities', 3500, 'ppm', 'down', 'Quality');
    kt('SCRAP', 'Scrap rate', 0.8, '%', 'down', 'Quality');
    kt('OTD', 'On-time delivery', 95, '%', 'up', 'Delivery');
    kt('SCHADH', 'Schedule adherence', 95, '%', 'up', 'Delivery');
    kt('MTBF', 'Mean time between failures', 260, 'h', 'up', 'Maintenance');
    kt('MTTR', 'Mean time to repair', 45, 'min', 'down', 'Maintenance');
    kt('INVACC', 'Inventory accuracy', 99.5, '%', 'up', 'Materials');
    kt('UPH', 'Units per hour per line', 620, 'u/h', 'up', 'Productivity');
    kt('LABEFF', 'Labour efficiency', 92, '%', 'up', 'Productivity');
    kt('COPQ', 'Cost of poor quality', 2.5, '% rev', 'down', 'Quality');
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ==========================================================================
 * Nxtcell MES — core/db.js
 * In-memory document store with typed collections, lazy secondary indexes,
 * document number series and referential lookup helpers.
 * The same collection/field names are mirrored 1:1 by the FastAPI/Postgres
 * server in /server, so the browser engine is a faithful reference model.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util;

  const COLLECTIONS = [
    /* ---- platform ---- */
    'plants', 'users', 'roles', 'shifts', 'settings', 'numberSeries', 'auditLog',
    'eSignatures', 'notifications', 'sops', 'trainingRecords', 'sessions',
    /* ---- master data ---- */
    'uoms', 'itemGroups', 'items', 'boms', 'bomLines', 'routings', 'routingOps',
    'workCenters', 'lines', 'stations', 'tools', 'suppliers', 'customers',
    'defectCodes', 'downtimeReasons', 'scrapReasons', 'skills', 'operatorSkills',
    'changeovers', 'inspectionPlans', 'inspectionChars', 'testPrograms', 'kpiTargets',
    'bomSubstitutes', 'approvedVendorList',
    /* ---- planning ---- */
    'salesOrders', 'salesOrderLines', 'forecasts', 'mps', 'workOrders', 'workOrderOps',
    'scheduleBlocks', 'reservations', 'plannedOrders', 'capacityProfiles',
    /* ---- execution ---- */
    'confirmations', 'laborEntries', 'shiftLogs', 'units', 'unitEvents', 'unitDefects',
    'reworkOrders', 'holds', 'wipLocations', 'operatorSessions',
    /* ---- serialization ---- */
    'tacs', 'imeiPools', 'imeiAllocations', 'cartons', 'pallets', 'aggregations',
    'labelTemplates', 'labelPrints', 'shipments', 'shipmentLines',
    /* ---- materials ---- */
    'warehouses', 'locations', 'lots', 'stockMoves', 'grns', 'grnLines', 'pickLists',
    'pickListLines', 'kanbanCards', 'cycleCounts', 'cycleCountLines', 'issues',
    'purchaseOrders', 'purchaseOrderLines', 'stockBalances',
    /* ---- quality ---- */
    'inspections', 'inspectionResults', 'ncrs', 'capas', 'capaActions', 'mrb',
    'spcSubgroups', 'calibrations', 'deviations', 'complaints',
    /* ---- maintenance ---- */
    'assets', 'pmPlans', 'maintOrders', 'maintTasks', 'spares', 'spareIssues',
    /* ---- monitoring ---- */
    'downtimeEvents', 'oeeHours', 'andonCalls', 'machineSignals', 'energyReadings',
    /* ---- integration ---- */
    'erpMessages', 'interfaceLogs', 'exportJobs', 'apiKeys'
  ];

  const DB = (MES.db = {
    collections: COLLECTIONS,
    data: Object.create(null),
    _idx: Object.create(null),
    _pk: Object.create(null),
    _seq: Object.create(null),
    epoch: 0,
    version: '4.2.1'
  });

  DB.reset = function () {
    DB.data = Object.create(null);
    DB._idx = Object.create(null);
    DB._pk = Object.create(null);
    DB._seq = Object.create(null);
    for (const c of COLLECTIONS) { DB.data[c] = []; DB._pk[c] = new Map(); }
  };
  DB.reset();

  /* -------------------------------------------------------------- basics -- */
  DB.all = (c) => DB.data[c] || [];
  DB.count = (c) => (DB.data[c] || []).length;

  DB.get = function (c, id) {
    const m = DB._pk[c];
    return m ? m.get(id) : undefined;
  };

  DB.insert = function (c, doc) {
    if (!DB.data[c]) { DB.data[c] = []; DB._pk[c] = new Map(); }
    if (!doc.id) doc.id = DB.nextId(c);
    DB.data[c].push(doc);
    DB._pk[c].set(doc.id, doc);
    DB._idx[c] = undefined;
    return doc;
  };

  DB.insertMany = function (c, docs) { for (const d of docs) DB.insert(c, d); return docs; };

  DB.update = function (c, id, patch) {
    const doc = DB.get(c, id);
    if (!doc) return null;
    Object.assign(doc, patch);
    DB._idx[c] = undefined;
    return doc;
  };

  DB.remove = function (c, id) {
    const arr = DB.data[c]; if (!arr) return false;
    const i = arr.findIndex((d) => d.id === id);
    if (i < 0) return false;
    arr.splice(i, 1); DB._pk[c].delete(id); DB._idx[c] = undefined;
    return true;
  };

  DB.where = function (c, pred) {
    const arr = DB.data[c] || [];
    if (typeof pred === 'function') return arr.filter(pred);
    const keys = Object.keys(pred || {});
    if (keys.length === 1) {
      const k = keys[0];
      return DB.by(c, k, pred[k]);
    }
    return arr.filter((d) => keys.every((k) => d[k] === pred[k]));
  };

  DB.first = function (c, pred) {
    const r = DB.where(c, pred);
    return r.length ? r[0] : null;
  };

  /* ---------------------------------------------- lazy secondary indexes -- */
  DB.by = function (c, field, value) {
    let ix = DB._idx[c];
    if (!ix) { ix = DB._idx[c] = Object.create(null); }
    let m = ix[field];
    if (!m) {
      m = ix[field] = new Map();
      for (const d of DB.data[c] || []) {
        const v = d[field];
        let a = m.get(v); if (!a) { a = []; m.set(v, a); }
        a.push(d);
      }
    }
    return m.get(value) || [];
  };

  DB.invalidate = function (c) { DB._idx[c] = undefined; };

  /* ------------------------------------------------------ number series -- */
  // Series definitions live in the `numberSeries` collection so admins can edit
  // prefixes without code changes — exactly as in the server implementation.
  DB.nextId = function (c) {
    DB._seq[c] = (DB._seq[c] || 0) + 1;
    return c + '-' + DB._seq[c];
  };

  DB.nextNumber = function (seriesCode, ctx) {
    let s = DB.first('numberSeries', { code: seriesCode });
    if (!s) {
      s = DB.insert('numberSeries', {
        id: 'NS-' + seriesCode, code: seriesCode, prefix: seriesCode + '-',
        pattern: '{prefix}{yy}{seq:5}', next: 1, width: 5, resetPolicy: 'yearly', lastReset: null
      });
    }
    const d = new Date(ctx && ctx.date ? U.parse(ctx.date) : Date.now());
    const yy = String(d.getFullYear()).slice(2);
    const mm = U.pad(d.getMonth() + 1, 2);
    const seq = s.next++;
    return (s.pattern || '{prefix}{yy}{seq:5}')
      .replace('{prefix}', s.prefix)
      .replace('{yy}', yy)
      .replace('{mm}', mm)
      .replace(/\{seq:(\d+)\}/, (_, w) => U.pad(seq, Number(w)));
  };

  /* -------------------------------------------------------- convenience -- */
  // Common denormalised lookups used across views.
  DB.item = (id) => DB.get('items', id);
  DB.itemByCode = (code) => DB.first('items', { code });
  DB.wo = (id) => DB.get('workOrders', id);
  DB.user = (id) => DB.get('users', id);
  DB.line = (id) => DB.get('lines', id);
  DB.station = (id) => DB.get('stations', id);
  DB.wc = (id) => DB.get('workCenters', id);
  DB.plant = (id) => DB.get('plants', id);

  DB.label = function (c, id, field) {
    const d = DB.get(c, id);
    return d ? d[field || 'name'] || d.code || d.id : '—';
  };

  DB.stats = function () {
    const out = [];
    for (const c of COLLECTIONS) out.push({ collection: c, rows: (DB.data[c] || []).length });
    return U.sortBy(out, 'rows', 'desc');
  };

  DB.totalRows = function () {
    let n = 0; for (const c of COLLECTIONS) n += (DB.data[c] || []).length; return n;
  };
})(typeof window !== 'undefined' ? window : globalThis);

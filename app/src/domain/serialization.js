/* ==========================================================================
 * Nxtcell MES — domain/serialization.js
 * IMEI/TAC lifecycle, GS1 identifiers, unit → carton → pallet → shipment
 * aggregation, forward and backward genealogy, and regulatory export files.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;
  const SER = (MES.serial = {});

  /* --------------------------------------------------------------- IMEI --- */
  SER.buildImei = function (tac, serial) {
    const body = String(tac) + U.pad(serial, 6);
    return body + U.luhn(body);
  };
  SER.validateImei = function (imei) {
    if (!/^\d{15}$/.test(String(imei || ''))) return { valid: false, reason: 'IMEI must be exactly 15 digits' };
    if (!U.luhnValid(imei)) return { valid: false, reason: 'Luhn check digit does not match' };
    const tac = imei.slice(0, 8);
    const rec = DB.first('tacs', { tac });
    if (!rec) return { valid: false, reason: 'TAC ' + tac + ' is not registered to Nxtcell', tac };
    return { valid: true, tac, model: rec.model, brand: rec.brand, serial: imei.slice(8, 14) };
  };

  SER.poolUtilisation = function () {
    return DB.all('imeiPools').map((p) => ({
      id: p.id, tac: p.tac, model: p.model, brand: p.brand,
      capacity: p.capacity, allocated: p.allocated, consumed: p.consumed, voided: p.voided,
      remaining: p.capacity - p.allocated,
      utilPct: U.round((p.allocated / p.capacity) * 100, 2),
      dualSim: p.dualSim, status: p.status, gsmaRef: p.gsmaRef
    }));
  };

  /* ---------------------------------------------------------------- GS1 --- */
  SER.gtin = function (itemCode) {
    const prefix = (DB.first('settings', { key: 'company.gs1Prefix' }) || { value: '8901234' }).value;
    const base = String(prefix) + U.pad(U.hashStr(itemCode) % 100000, 5);
    const d12 = base.slice(0, 12);
    return d12 + U.ean13(d12);
  };
  SER.sscc = function (serial) {
    const prefix = (DB.first('settings', { key: 'company.gs1Prefix' }) || { value: '8901234' }).value;
    const base = '0' + prefix + U.pad(serial, 17 - 1 - String(prefix).length);
    return base + U.ean13(base.slice(0, 12));
  };

  /* ---------------------------------------------------------- genealogy --- */
  SER.unitByAny = function (key) {
    if (!key) return null;
    const k = String(key).trim();
    return DB.first('units', (u) => u.serialNo === k || u.imei === k || u.imei2 === k || u.id === k);
  };

  SER.trace = function (unitId) {
    const unit = DB.get('units', unitId);
    if (!unit) return null;
    const wo = DB.get('workOrders', unit.woId);
    const events = U.sortBy(DB.by('unitEvents', 'unitId', unitId), 'at');
    const defects = DB.by('unitDefects', 'unitId', unitId);
    const carton = unit.cartonId ? DB.get('cartons', unit.cartonId) : null;
    const pallet = carton && carton.palletId ? DB.get('pallets', carton.palletId) : null;
    const shipment = pallet && pallet.shipmentId ? DB.get('shipments', pallet.shipmentId)
      : (carton && carton.shipmentId ? DB.get('shipments', carton.shipmentId) : null);
    const components = (unit.bomLotIds || []).map((lid) => {
      const lot = DB.get('lots', lid);
      if (!lot) return null;
      const item = DB.get('items', lot.itemId);
      const supplier = lot.supplierId ? DB.get('suppliers', lot.supplierId) : null;
      const grn = lot.grnId ? DB.get('grns', lot.grnId) : null;
      return {
        lotId: lid, lotCode: lot.code, itemCode: lot.itemCode, itemName: lot.itemName,
        supplier: supplier ? supplier.name : '—', supplierLot: lot.supplierLot,
        receivedAt: lot.receivedAt, grn: grn ? grn.number : '—',
        group: item ? item.group : '', critical: item ? ['RM-SEMI', 'RM-BATT', 'RM-DISP'].indexOf(item.group) >= 0 : false
      };
    }).filter(Boolean);
    return { unit, wo, events, defects, carton, pallet, shipment, components };
  };

  // Backward trace: everything built from a given component lot.
  SER.traceFromLot = function (lotId) {
    const lot = DB.get('lots', lotId);
    if (!lot) return null;
    const units = DB.all('units').filter((u) => (u.bomLotIds || []).indexOf(lotId) >= 0);
    const wos = U.uniq(units.map((u) => u.woId)).map((id) => DB.get('workOrders', id)).filter(Boolean);
    const cartons = U.uniq(units.map((u) => u.cartonId).filter(Boolean)).map((id) => DB.get('cartons', id)).filter(Boolean);
    const shipments = U.uniq(cartons.map((c) => {
      const p = c.palletId ? DB.get('pallets', c.palletId) : null;
      return (p && p.shipmentId) || c.shipmentId;
    }).filter(Boolean)).map((id) => DB.get('shipments', id)).filter(Boolean);
    return { lot, units, wos, cartons, shipments, unitCount: units.length };
  };

  SER.cartonContents = function (cartonId) {
    return DB.all('units').filter((u) => u.cartonId === cartonId);
  };
  SER.palletContents = function (palletId) {
    return DB.all('cartons').filter((c) => c.palletId === palletId);
  };

  /* -------------------------------------------------- recall simulation --- */
  SER.recallScope = function (opts) {
    // opts: { lotId } or { model, fromTs, toTs }
    let units = [];
    if (opts.lotId) units = DB.all('units').filter((u) => (u.bomLotIds || []).indexOf(opts.lotId) >= 0);
    else units = DB.all('units').filter((u) =>
      (!opts.model || u.model === opts.model) &&
      (!opts.fromTs || u.startedAt >= opts.fromTs) &&
      (!opts.toTs || u.startedAt <= opts.toTs));
    const cartons = U.uniq(units.map((u) => u.cartonId).filter(Boolean));
    const shipped = units.filter((u) => {
      const c = u.cartonId ? DB.get('cartons', u.cartonId) : null;
      if (!c) return false;
      const p = c.palletId ? DB.get('pallets', c.palletId) : null;
      return !!(c.shipmentId || (p && p.shipmentId));
    });
    const customers = U.uniq(shipped.map((u) => {
      const c = DB.get('cartons', u.cartonId);
      const p = c && c.palletId ? DB.get('pallets', c.palletId) : null;
      const s = (p && p.shipmentId) ? DB.get('shipments', p.shipmentId) : (c && c.shipmentId ? DB.get('shipments', c.shipmentId) : null);
      return s ? s.customerName : null;
    }).filter(Boolean));
    return {
      units: units.length, cartons: cartons.length, shipped: shipped.length,
      inPlant: units.length - shipped.length, customers,
      sampleSerials: units.slice(0, 12).map((u) => u.serialNo),
      estimatedCost: units.length * 780
    };
  };

  /* --------------------------------------------------- regulatory export -- */
  SER.icdrPayload = function (limit) {
    const units = DB.all('units').filter((u) => u.imei).slice(0, limit || 200);
    return units.map((u) => ({
      imei: u.imei, imei2: u.imei2 || '', brand: u.brand, model: u.model,
      manufacturer: 'Nxtcell Mobility Private Limited',
      manufacturedAt: U.dayKey(u.startedAt),
      plant: 'Noida, Uttar Pradesh, India',
      importOrLocal: 'LOCAL', status: u.status
    }));
  };

  SER.icdrCsv = function (limit) {
    const rows = [['IMEI1', 'IMEI2', 'BRAND', 'MODEL', 'MANUFACTURER', 'MFG_DATE', 'PLANT', 'SOURCE', 'STATUS']];
    for (const r of SER.icdrPayload(limit)) {
      rows.push([r.imei, r.imei2, r.brand, r.model, r.manufacturer, r.manufacturedAt, r.plant, r.importOrLocal, r.status]);
    }
    return U.csv(rows);
  };

  SER.reconcile = function () {
    // Allocated vs consumed vs voided across every pool — the check a DoT or
    // GSMA audit actually asks for.
    return DB.all('imeiPools').map((p) => {
      const allocs = DB.by('imeiAllocations', 'poolId', p.id);
      const allocated = U.sumBy(allocs, 'qty');
      const consumed = U.sumBy(allocs, 'consumed');
      const voided = U.sumBy(allocs, 'voided');
      return {
        tac: p.tac, model: p.model, blocks: allocs.length,
        allocated, consumed, voided, unaccounted: allocated - consumed - voided,
        variancePct: allocated ? U.round(((allocated - consumed - voided) / allocated) * 100, 2) : 0,
        ok: allocated - consumed - voided >= 0
      };
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

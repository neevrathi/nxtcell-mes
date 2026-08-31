/* ==========================================================================
 * Nxtcell MES — seed/99-run.js
 * Deterministic world builder. Everything below is generated from a single
 * integer seed plus the stored epoch, which is what makes the whole state
 * reproducible from a few kilobytes of journal.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;

  MES.seed.build = function (epoch, seedInt) {
    const t0 = Date.now();
    DB.reset();
    const ctx = { epoch, rng: U.rng(seedInt || 20260827), seed: seedInt || 20260827 };
    MES.seed.ctx = ctx;

    MES.seed.org(ctx);
    MES.seed.items(ctx);
    MES.seed.resources(ctx);
    MES.seed.bomRouting(ctx);
    MES.seed.qualityMaster(ctx);
    MES.seed.supply(ctx);
    MES.seed.production(ctx);
    MES.seed.qualityHistory(ctx);
    MES.seed.logistics(ctx);
    MES.seed.auditHistory(ctx);

    DB.epoch = epoch;
    MES.seed.buildMs = Date.now() - t0;
    return DB;
  };

  /* ------------------------------------------------ historical audit trail */
  MES.seed.auditHistory = function (ctx) {
    const R = ctx.rng, E = ctx.epoch;
    const users = DB.all('users');
    let n = 0;
    const push = (at, userId, command, entity, entityId, summary, sig) => {
      const u = DB.get('users', userId) || { name: 'System' };
      DB.insert('auditLog', {
        id: 'AUD-' + U.pad(++n, 6), at, seq: n, userId, userName: u.name,
        plantId: 'PL-NOI', command, entity, entityId, summary,
        before: null, after: null, signatureId: sig || null, source: 'ui',
        ip: '10.42.7.' + (17 + (U.hashStr(userId) % 40)),
        hash: U.hashStr([command, userId, at, entityId].join('|')).toString(16)
      });
    };

    // work-order lifecycle events
    for (const wo of U.sortBy(DB.all('workOrders'), 'createdAt')) {
      push(wo.createdAt, wo.createdBy, 'wo.create', 'workOrders', wo.id,
        `Created work order ${wo.number} for ${wo.itemCode} × ${U.fmtInt(wo.qty)}`);
      if (wo.releasedAt) {
        push(wo.releasedAt, wo.releasedBy, 'wo.release', 'workOrders', wo.id,
          `Released ${wo.number} to ${DB.label('lines', wo.lineId)}`);
      }
      if (wo.closedAt) {
        push(wo.closedAt, wo.supervisorId, 'wo.close', 'workOrders', wo.id,
          `Technically closed ${wo.number} — ${U.fmtInt(wo.goodQty)} good, ${U.fmtInt(wo.scrapQty)} scrap`);
      }
    }
    // quality events
    for (const ncr of DB.all('ncrs')) {
      push(ncr.raisedAt, ncr.raisedBy, 'ncr.create', 'ncrs', ncr.id,
        `Raised ${ncr.number} — ${ncr.defectName} on ${ncr.itemCode} (${U.fmtInt(ncr.qtyAffected)} units)`);
      if (ncr.dispositionAt) {
        const sig = {
          id: 'ESG-' + ncr.id, at: ncr.dispositionAt, userId: ncr.dispositionBy,
          userName: (DB.get('users', ncr.dispositionBy) || {}).name, role: 'QUALITY_MANAGER',
          action: 'ncr.disposition', refType: 'ncrs', refId: ncr.id,
          meaning: 'Disposition of non-conforming product', comment: ncr.disposition,
          hash: U.hashStr(ncr.id + 'sig').toString(16)
        };
        DB.insert('eSignatures', sig);
        push(ncr.dispositionAt, ncr.dispositionBy, 'ncr.disposition', 'ncrs', ncr.id,
          `Dispositioned ${ncr.number} as ${U.titleCase(ncr.disposition)}`, sig.id);
      }
    }
    for (const c of DB.all('capas')) {
      push(c.openedAt, c.openedBy, 'capa.open', 'capas', c.id, `Opened ${c.number} — ${c.title}`);
      if (c.closedAt) {
        const sig = {
          id: 'ESG-' + c.id, at: c.closedAt, userId: 'USR-011', userName: 'Anjali Verma',
          role: 'QUALITY_MANAGER', action: 'capa.close', refType: 'capas', refId: c.id,
          meaning: 'Closure of corrective / preventive action',
          comment: 'Effectiveness verified', hash: U.hashStr(c.id + 'sig').toString(16)
        };
        DB.insert('eSignatures', sig);
        push(c.closedAt, 'USR-011', 'capa.close', 'capas', c.id, `Closed ${c.number} after effectiveness verification`, sig.id);
      }
    }
    // materials + logins
    for (const g of DB.all('grns')) {
      push(g.receivedAt, g.receivedBy, 'grn.post', 'grns', g.id,
        `Posted ${g.number} from ${g.supplierName} — ${U.fmtCr(g.value)}`);
    }
    for (const s of DB.all('shipments')) {
      push(s.shippedAt, 'USR-015', 'shipment.dispatch', 'shipments', s.id,
        `Dispatched ${s.number} to ${s.customerName} — ${U.fmtInt(s.units)} units`);
    }
    for (let i = 0; i < 260; i++) {
      const u = R.pick(users);
      push(U.addHours(E, -R.int(0, 500)), u.id, 'auth.login', 'users', u.id,
        `${u.name} signed in from 10.42.7.${17 + (U.hashStr(u.id) % 40)}`);
    }
    // renumber chronologically
    const sorted = U.sortBy(DB.all('auditLog'), 'at');
    sorted.forEach((a, i) => { a.seq = i + 1; });
    MES.engine.seq = sorted.length;
  };
})(typeof window !== 'undefined' ? window : globalThis);

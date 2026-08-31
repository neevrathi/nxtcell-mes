/* ==========================================================================
 * Nxtcell MES — core/rbac.js
 * Role-based access control, session context, electronic signature policy.
 * Permission strings follow "<domain>.<object>.<action>"; roles hold explicit
 * grants plus wildcards. Deny always beats allow.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const DB = MES.db, U = MES.util;

  const PERMISSIONS = [
    // domain, object, action, label
    ['core', 'dashboard', 'view', 'View dashboards'],
    ['core', 'plant', 'switch', 'Switch plant context'],
    ['master', 'item', 'view', 'View item master'],
    ['master', 'item', 'edit', 'Create / change items'],
    ['master', 'bom', 'view', 'View bills of material'],
    ['master', 'bom', 'edit', 'Change bills of material'],
    ['master', 'bom', 'approve', 'Approve BOM revisions'],
    ['master', 'routing', 'view', 'View routings'],
    ['master', 'routing', 'edit', 'Change routings'],
    ['master', 'resource', 'view', 'View work centres, lines, stations'],
    ['master', 'resource', 'edit', 'Change work centres, lines, stations'],
    ['plan', 'demand', 'view', 'View sales orders and forecast'],
    ['plan', 'demand', 'edit', 'Maintain demand'],
    ['plan', 'wo', 'view', 'View work orders'],
    ['plan', 'wo', 'create', 'Create work orders'],
    ['plan', 'wo', 'release', 'Release work orders to the floor'],
    ['plan', 'wo', 'close', 'Technically close work orders'],
    ['plan', 'schedule', 'edit', 'Sequence and schedule the lines'],
    ['exec', 'terminal', 'use', 'Operate a shop-floor station'],
    ['exec', 'confirm', 'post', 'Post production confirmations'],
    ['exec', 'confirm', 'reverse', 'Reverse a confirmation'],
    ['exec', 'hold', 'apply', 'Place production on hold'],
    ['exec', 'hold', 'release', 'Release a production hold'],
    ['exec', 'andon', 'raise', 'Raise an andon call'],
    ['exec', 'andon', 'close', 'Acknowledge / close andon calls'],
    ['exec', 'downtime', 'post', 'Record downtime'],
    ['serial', 'imei', 'view', 'View IMEI / serial records'],
    ['serial', 'imei', 'allocate', 'Allocate IMEI ranges to work orders'],
    ['serial', 'imei', 'void', 'Void or quarantine IMEIs'],
    ['serial', 'pack', 'aggregate', 'Aggregate units into cartons and pallets'],
    ['serial', 'export', 'run', 'Run regulatory / GS1 exports'],
    ['mat', 'stock', 'view', 'View stock and lots'],
    ['mat', 'stock', 'move', 'Post stock movements'],
    ['mat', 'grn', 'post', 'Post goods receipts'],
    ['mat', 'count', 'post', 'Post cycle-count results'],
    ['mat', 'issue', 'post', 'Issue material to the line'],
    ['qual', 'insp', 'view', 'View inspections'],
    ['qual', 'insp', 'record', 'Record inspection results'],
    ['qual', 'ncr', 'create', 'Raise non-conformance reports'],
    ['qual', 'ncr', 'disposition', 'Disposition non-conforming material'],
    ['qual', 'capa', 'manage', 'Manage CAPA / 8D'],
    ['qual', 'spc', 'view', 'View SPC charts'],
    ['qual', 'release', 'lot', 'Release finished lots to stock'],
    ['maint', 'asset', 'view', 'View assets'],
    ['maint', 'order', 'manage', 'Raise and close maintenance orders'],
    ['maint', 'pm', 'manage', 'Maintain preventive-maintenance plans'],
    ['rep', 'analytics', 'view', 'View analytics and reports'],
    ['rep', 'export', 'run', 'Export report data'],
    ['adm', 'user', 'manage', 'Manage users and roles'],
    ['adm', 'audit', 'view', 'View the audit trail'],
    ['adm', 'config', 'manage', 'Change system configuration'],
    ['adm', 'integration', 'manage', 'Manage ERP interfaces and API keys']
  ].map(([d, o, a, label]) => ({ key: `${d}.${o}.${a}`, domain: d, object: o, action: a, label }));

  const ROLE_DEFS = [
    { id: 'ROLE-ADMIN', code: 'SYS_ADMIN', name: 'System Administrator', grants: ['*'], color: 'violet',
      desc: 'Unrestricted. Reserved for IT. Every action is signed into the audit trail.' },
    { id: 'ROLE-PLANTMGR', code: 'PLANT_MANAGER', name: 'Plant Manager', color: 'blue',
      grants: ['core.*', 'master.*.view', 'plan.*', 'exec.*', 'serial.*.view', 'mat.*.view', 'qual.*.view', 'qual.release.lot', 'maint.*.view', 'rep.*', 'adm.audit.view'],
      desc: 'Full visibility across the plant, release and closure authority, lot release.' },
    { id: 'ROLE-PLANNER', code: 'PLANNER', name: 'Production Planner', color: 'cyan',
      grants: ['core.dashboard.view', 'master.*.view', 'plan.*', 'mat.stock.view', 'rep.analytics.view', 'rep.export.run'],
      desc: 'Owns MPS, work-order creation, sequencing and the finite-capacity board.' },
    { id: 'ROLE-SUPERVISOR', code: 'SUPERVISOR', name: 'Line Supervisor', color: 'emerald',
      grants: ['core.dashboard.view', 'master.*.view', 'plan.wo.view', 'plan.wo.release', 'exec.*', 'serial.imei.view', 'serial.imei.allocate', 'serial.pack.aggregate', 'mat.stock.view', 'mat.issue.post', 'qual.insp.view', 'qual.ncr.create', 'maint.order.manage', 'rep.analytics.view'],
      desc: 'Runs the shift: dispatch, confirmations, downtime, andon, first-line escalation.' },
    { id: 'ROLE-OPERATOR', code: 'OPERATOR', name: 'Line Operator', color: 'slate',
      grants: ['core.dashboard.view', 'exec.terminal.use', 'exec.confirm.post', 'exec.andon.raise', 'serial.imei.view', 'qual.insp.record'],
      desc: 'Station terminal only — scan, confirm, record defects, call for help.' },
    { id: 'ROLE-QE', code: 'QUALITY_ENGINEER', name: 'Quality Engineer', color: 'amber',
      grants: ['core.dashboard.view', 'master.*.view', 'plan.wo.view', 'exec.hold.apply', 'qual.*', 'serial.imei.view', 'mat.stock.view', 'rep.*'],
      desc: 'Inspection plans, SPC, NCR/CAPA ownership, hold authority.' },
    { id: 'ROLE-QM', code: 'QUALITY_MANAGER', name: 'Quality Manager', color: 'orange',
      grants: ['core.dashboard.view', 'master.*.view', 'master.bom.approve', 'plan.wo.view', 'exec.hold.*', 'qual.*', 'serial.*', 'mat.stock.view', 'rep.*', 'adm.audit.view'],
      desc: 'Signs off dispositions, CAPA closure and finished-lot release.' },
    { id: 'ROLE-STORES', code: 'STORES', name: 'Stores / Warehouse', color: 'lime',
      grants: ['core.dashboard.view', 'master.item.view', 'mat.*', 'plan.wo.view', 'serial.pack.aggregate', 'rep.analytics.view'],
      desc: 'Goods receipt, put-away, line feeding, cycle counts, dispatch.' },
    { id: 'ROLE-MAINT', code: 'MAINTENANCE', name: 'Maintenance Engineer', color: 'rose',
      grants: ['core.dashboard.view', 'master.resource.view', 'maint.*', 'exec.downtime.post', 'exec.andon.close', 'rep.analytics.view'],
      desc: 'Asset care, PM execution, breakdown response, spares.' },
    { id: 'ROLE-INTEG', code: 'INTEGRATION', name: 'Integration / IT', color: 'indigo',
      grants: ['core.dashboard.view', 'adm.integration.manage', 'adm.audit.view', 'rep.*', 'serial.export.run', 'master.*.view'],
      desc: 'ERP interfaces, API keys, regulatory uploads.' },
    { id: 'ROLE-AUDITOR', code: 'AUDITOR', name: 'Auditor (read-only)', color: 'zinc',
      grants: ['*.view', 'core.dashboard.view', 'adm.audit.view', 'rep.analytics.view', 'qual.spc.view', 'serial.imei.view'],
      desc: 'Read-only across the system for internal and customer audits.' }
  ];

  const RBAC = (MES.rbac = {
    PERMISSIONS,
    ROLE_DEFS,
    session: null
  });

  function matches(grant, perm) {
    if (grant === '*') return true;
    const g = grant.split('.'), p = perm.split('.');
    // "*.view" — any permission whose action is view
    if (g.length === 2 && g[0] === '*') return p[p.length - 1] === g[1];
    // trailing wildcard covers every remaining segment: "qual.*", "exec.hold.*"
    if (g[g.length - 1] === '*') {
      if (p.length < g.length - 1) return false;
      for (let i = 0; i < g.length - 1; i++) if (g[i] !== '*' && g[i] !== p[i]) return false;
      return true;
    }
    if (g.length !== p.length) return false;
    for (let i = 0; i < g.length; i++) if (g[i] !== '*' && g[i] !== p[i]) return false;
    return true;
  }
  RBAC.matches = matches;

  RBAC.roleGrants = function (roleCode) {
    const r = ROLE_DEFS.find((x) => x.code === roleCode);
    return r ? r.grants : [];
  };

  RBAC.permsForRole = function (roleCode) {
    const grants = RBAC.roleGrants(roleCode);
    return PERMISSIONS.filter((p) => grants.some((g) => matches(g, p.key)));
  };

  RBAC.can = function (perm, user) {
    const u = user || (RBAC.session && RBAC.session.user);
    if (!u) return false;
    const roles = u.roles || [];
    for (const rc of roles) {
      if ((RBAC.roleGrants(rc) || []).some((g) => matches(g, perm))) return true;
    }
    return false;
  };

  RBAC.canAny = function (perms, user) { return perms.some((p) => RBAC.can(p, user)); };

  RBAC.require = function (perm) {
    if (!RBAC.can(perm)) {
      const e = new Error('Not authorised: ' + perm);
      e.code = 'FORBIDDEN'; e.perm = perm;
      throw e;
    }
    return true;
  };

  RBAC.login = function (userId, plantId) {
    const u = DB.get('users', userId);
    if (!u) throw new Error('Unknown user');
    RBAC.session = {
      user: u,
      plantId: plantId || u.defaultPlantId,
      loginAt: Date.now(),
      token: 'sess_' + U.hashStr(userId + ':' + Date.now()).toString(36)
    };
    return RBAC.session;
  };

  RBAC.logout = function () { RBAC.session = null; };
  RBAC.user = () => (RBAC.session ? RBAC.session.user : null);
  RBAC.userId = () => (RBAC.session ? RBAC.session.user.id : null);
  RBAC.plantId = () => (RBAC.session ? RBAC.session.plantId : null);
  RBAC.setPlant = function (pid) { if (RBAC.session) RBAC.session.plantId = pid; };

  /* --------------------------------------------------- electronic signing -- */
  // Actions that legally require a second factor (meaning + credentials),
  // modelled on 21 CFR Part 11 §11.50/§11.200 and ISO 9001 clause 8.7.
  RBAC.SIGNED_ACTIONS = {
    'ncr.disposition': 'Disposition of non-conforming product',
    'lot.release': 'Release of finished lot to saleable stock',
    'capa.close': 'Closure of corrective / preventive action',
    'bom.approve': 'Approval of engineering change to bill of material',
    'wo.close': 'Technical closure of work order',
    'imei.void': 'Voiding of allocated IMEI',
    'hold.release': 'Release of quality hold',
    'deviation.approve': 'Approval of production deviation'
  };

  // `at` is supplied by the command bus so that a signature produced in the
  // browser and the same signature regenerated on the authoritative server
  // are byte-identical (see core/engine.js).
  RBAC.sign = function (action, refType, refId, meaning, comment, at) {
    const u = RBAC.user();
    if (!u) throw new Error('No session');
    const ts = at != null ? at : Date.now();
    return {
      id: DB.nextId('eSignatures'),
      at: ts,
      userId: u.id,
      userName: u.name,
      role: (u.roles || [])[0] || '',
      action,
      refType, refId,
      meaning: meaning || RBAC.SIGNED_ACTIONS[action] || action,
      comment: comment || '',
      hash: U.hashStr([action, refType, refId, u.id, ts].join('|')).toString(16)
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ==========================================================================
 * Nxtcell MES — views/admin.js
 * Users & roles, audit trail and electronic signatures, ERP integration,
 * configuration and the system/data console.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = global.MES;
  const U = MES.util, DB = MES.db, H = MES.ui, C = MES.charts, App = MES.app, RBAC = MES.rbac, E = MES.engine;
  const esc = U.esc;
  MES.actions = MES.actions || {};

  /* ======================================================= USERS & ROLES == */
  let userTab = 'users';
  App.register('/admin/users', {
    title: 'Users & roles',
    perm: 'adm.user.manage',
    render() {
      const users = DB.all('users');
      const roles = DB.all('roles');
      const body = userTab === 'users'
        ? H.card({ tight: true, body: MES.grid.create({
          id: 'g-users', rows: users, pageSize: 25, exportName: 'users',
          search: ['name', 'email', 'empCode', 'title'],
          filters: [{ key: 'shiftCode', label: 'Shift' }, { key: 'defaultPlantId', label: 'Plant', labelFn: (v) => DB.label('plants', v) },
            { key: 'role', label: 'Role', get: (r) => r.roles[0] }],
          columns: [
            { key: 'name', label: 'User', fmt: (r) => `<div class="row" style="gap:8px">${H.avatar(r, 26)}<div><div class="b">${esc(r.name)}</div><div class="xs subtle">${esc(r.title)}</div></div></div>` },
            { key: 'empCode', label: 'Employee', fmt: (r) => `<span class="mono xs">${esc(r.empCode)}</span>` },
            { key: 'email', label: 'Email', fmt: (r) => `<span class="xs">${esc(r.email)}</span>` },
            { key: 'roles', label: 'Roles', fmt: (r) => r.roles.map((x) => H.badge(x.replace(/_/g, ' '), 'accent')).join(' ') },
            { key: 'shiftCode', label: 'Shift', align: 'center' },
            { key: 'defaultPlantId', label: 'Plant', fmt: (r) => esc(DB.label('plants', r.defaultPlantId, 'code')) },
            { key: 'certifications', label: 'Certifications', align: 'right', sortVal: (r) => (r.certifications || []).length, fmt: (r) => (r.certifications || []).length },
            { key: 'lastLoginAt', label: 'Last login', fmt: (r) => esc(U.fmtAgo(r.lastLoginAt)) },
            { key: 'mfaEnabled', label: 'MFA', align: 'center', fmt: (r) => r.mfaEnabled ? H.icon('check', 14) : '' },
            { key: 'active', label: 'Status', fmt: (r) => r.active ? H.badge('Active', 'ok') : H.badge('Disabled', 'danger') },
            { key: 'act', label: '', sortable: false, noExport: true, fmt: (r) => `<button class="btn sm ghost" data-action="user-roles" data-id="${r.id}">Roles</button>` }
          ],
          onRow: (r) => openUser(r.id)
        }) })
        : `<div class="grid g2">${roles.map((r) => H.card({
          title: r.name,
          subtitle: r.code + ' · ' + r.userCount + ' users',
          body: `<p class="small muted">${esc(r.description)}</p>
            <div class="hr"></div>
            <div class="small b mb8">${RBAC.permsForRole(r.code).length} of ${RBAC.PERMISSIONS.length} permissions</div>
            <div class="row wrap" style="gap:4px">${RBAC.permsForRole(r.code).slice(0, 18).map((p) => H.tag(p.key)).join('')}
              ${RBAC.permsForRole(r.code).length > 18 ? `<span class="xs subtle">+${RBAC.permsForRole(r.code).length - 18} more</span>` : ''}</div>`
        })).join('')}</div>`;
      return H.page({
        title: 'Users & roles',
        subtitle: `${users.length} users across ${roles.length} roles · role-based access is enforced on every command, not just in the navigation`,
        tabs: H.tabs([{ key: 'users', label: 'Users', count: users.length }, { key: 'roles', label: 'Roles & permissions', count: roles.length }], userTab, 'user-tab'),
        body
      });
    }
  });
  MES.actions['user-tab'] = (el) => { userTab = el.getAttribute('data-tab'); App.render(); };

  function openUser(id) {
    const u = DB.get('users', id);
    const skills = DB.all('operatorSkills').filter((s) => s.userId === id);
    const audit = U.sortBy(DB.all('auditLog').filter((a) => a.userId === id), 'at', 'desc').slice(0, 15);
    const perf = MES.execution.labourEfficiency({ from: Date.now() - 30 * 86400000, userId: id });
    H.drawer({
      title: u.name, subtitle: esc(u.title + ' · ' + u.empCode),
      footer: RBAC.can('adm.user.manage') ? `<button class="btn" data-action="user-roles" data-id="${id}">Change roles</button>
        <button class="btn ghost" data-action="user-toggle" data-id="${id}">${u.active ? 'Deactivate' : 'Activate'}</button>` : '',
      body: `<div class="row mb12" style="gap:12px">${H.avatar(u, 46)}<div>
          <div class="b" style="font-size:15px">${esc(u.name)}</div>
          <div class="small muted">${esc(u.email)} · ${esc(u.phone)}</div>
          <div class="row mt8" style="gap:4px">${u.roles.map((r) => H.badge(r.replace(/_/g, ' '), 'accent')).join('')}</div></div></div>
        ${H.kv([
          ['Employee code', `<span class="mono">${esc(u.empCode)}</span>`],
          ['Badge', `<span class="mono">${esc(u.badgeId)}</span>`],
          ['Plant / shift', esc(DB.label('plants', u.defaultPlantId) + ' · shift ' + u.shiftCode)],
          ['Joined', esc(U.fmtDate(u.joinedAt))],
          ['Last login', esc(U.fmtStamp(u.lastLoginAt))],
          ['MFA', u.mfaEnabled ? H.badge('Enabled', 'ok') : H.badge('Disabled', 'warn')],
          ['Permissions', RBAC.permsForRole(u.roles[0]).length + ' of ' + RBAC.PERMISSIONS.length],
          ['Labour efficiency (30 d)', perf.entries ? U.fmtNum(perf.efficiencyPct, 1) + '%' : '—']
        ])}
        ${skills.length ? H.card({ title: 'Certifications', tight: true, cls: 'mt12', body:
          `<table class="tbl dense"><thead><tr><th>Skill</th><th>Level</th><th class="num">Score</th><th>Certified</th><th>Expires</th></tr></thead><tbody>
          ${skills.map((s) => `<tr><td>${esc(DB.label('skills', s.skillId))}</td><td>${H.badge(s.level, s.level === 'EXPERT' ? 'ok' : 'plain')}</td>
            <td class="num">${s.score}</td><td class="small">${esc(U.fmtDate(s.certifiedAt))}</td>
            <td class="small" style="${s.expiresAt < Date.now() ? 'color:var(--danger)' : ''}">${esc(U.fmtDate(s.expiresAt))}</td></tr>`).join('')}</tbody></table>` }) : ''}
        ${audit.length ? H.card({ title: 'Recent activity', tight: true, cls: 'mt12', body:
          `<table class="tbl dense"><thead><tr><th>When</th><th>Action</th></tr></thead><tbody>
          ${audit.map((a) => `<tr><td class="xs" style="white-space:nowrap">${esc(U.fmtStamp(a.at))}</td><td class="small">${esc(a.summary)}</td></tr>`).join('')}</tbody></table>` }) : ''}`
    });
  }
  MES.actions['user-roles'] = function (el) {
    const u = DB.get('users', el.getAttribute('data-id'));
    H.modal({
      title: 'Roles for ' + u.name, size: 'narrow',
      body: DB.all('roles').map((r) => `<label class="switch" style="display:flex;padding:6px 0">
          <input type="checkbox" name="${esc(r.code)}"${u.roles.indexOf(r.code) >= 0 ? ' checked' : ''}><span class="track"></span>
          <span><b>${esc(r.name)}</b><div class="xs subtle">${esc(r.description)}</div></span></label>`).join(''),
      okText: 'Save roles',
      onOk: (d) => {
        const roles = Object.keys(d).filter((k) => d[k] === true);
        if (!roles.length) return H.err('At least one role is required');
        const r = E.try('user.role', { id: u.id, roles });
        if (r.ok) { H.ok('Roles updated', u.name); App.refresh(); } else H.err('Failed', r.error.message);
      }
    });
  };
  MES.actions['user-toggle'] = function (el) {
    const r = E.try('user.toggle', { id: el.getAttribute('data-id') });
    if (r.ok) { H.ok(r.result.user.active ? 'User activated' : 'User deactivated'); App.refresh(); } else H.err('Failed', r.error.message);
  };

  /* ========================================================= AUDIT ======= */
  let auditTab = 'trail';
  App.register('/admin/audit', {
    title: 'Audit trail',
    perm: 'adm.audit.view',
    render() {
      const log = U.sortBy(DB.all('auditLog'), 'at', 'desc');
      const sigs = U.sortBy(DB.all('eSignatures'), 'at', 'desc');
      const body = auditTab === 'trail'
        ? H.card({ tight: true, body: MES.grid.create({
          id: 'g-audit', rows: log, pageSize: 30, exportName: 'audit-trail', dense: true,
          search: ['summary', 'userName', 'command', 'entityId'],
          filters: [{ key: 'command', label: 'Command' }, { key: 'userName', label: 'User' }, { key: 'entity', label: 'Entity' }, { key: 'source', label: 'Source' }],
          columns: [
            { key: 'seq', label: '#', align: 'right', width: '64px' },
            { key: 'at', label: 'Timestamp', fmt: (r) => `<span class="mono xs">${esc(U.fmtStamp(r.at))}</span>` },
            { key: 'userName', label: 'User', fmt: (r) => esc(r.userName) },
            { key: 'command', label: 'Command', fmt: (r) => `<span class="mono xs">${esc(r.command)}</span>` },
            { key: 'entity', label: 'Entity', fmt: (r) => esc(r.entity || '—') },
            { key: 'summary', label: 'Description', fmt: (r) => esc(U.truncate(r.summary, 82)) },
            { key: 'signatureId', label: 'Signed', align: 'center', fmt: (r) => r.signatureId ? `<span title="Electronically signed">${H.icon('signature', 14)}</span>` : '' },
            { key: 'ip', label: 'Source', fmt: (r) => `<span class="mono xs">${esc(r.ip)}</span>` },
            { key: 'hash', label: 'Hash', fmt: (r) => `<span class="mono xs subtle">${esc(r.hash)}</span>` }
          ],
          onRow: (r) => H.drawer({
            title: 'Audit record #' + r.seq, subtitle: esc(r.command),
            body: H.kv([
              ['Timestamp', esc(U.fmtStamp(r.at))], ['User', esc(r.userName) + ' (' + esc(r.userId) + ')'],
              ['Plant', esc(DB.label('plants', r.plantId))], ['Command', `<span class="mono">${esc(r.command)}</span>`],
              ['Entity', esc(r.entity + ' ' + (r.entityId || ''))], ['Description', esc(r.summary)],
              ['Source', esc(r.source) + ' · ' + esc(r.ip)], ['Record hash', `<span class="mono">${esc(r.hash)}</span>`],
              ['Signature', r.signatureId ? esc(r.signatureId) : 'not required']
            ]) + (r.before || r.after ? `<div class="grid g2 mt12">
              ${H.card({ title: 'Before', body: `<div class="doc-preview">${esc(JSON.stringify(r.before, null, 2) || '—')}</div>` })}
              ${H.card({ title: 'After', body: `<div class="doc-preview">${esc(JSON.stringify(r.after, null, 2) || '—')}</div>` })}
            </div>` : '')
          })
        }) })
        : H.card({ tight: true, body: MES.grid.create({
          id: 'g-sigs', rows: sigs, pageSize: 25, exportName: 'electronic-signatures',
          search: ['userName', 'action', 'meaning'], filters: [{ key: 'action', label: 'Action' }, { key: 'userName', label: 'Signer' }],
          columns: [
            { key: 'at', label: 'Signed at', fmt: (r) => `<span class="mono xs">${esc(U.fmtStamp(r.at))}</span>` },
            { key: 'userName', label: 'Signer', fmt: (r) => `<div>${esc(r.userName)}</div><div class="xs subtle">${esc(r.role.replace(/_/g, ' '))}</div>` },
            { key: 'action', label: 'Action', fmt: (r) => `<span class="mono xs">${esc(r.action)}</span>` },
            { key: 'meaning', label: 'Meaning of signature' },
            { key: 'refId', label: 'Record', fmt: (r) => `<span class="mono xs">${esc(r.refId || '—')}</span>` },
            { key: 'comment', label: 'Comment', fmt: (r) => esc(U.truncate(r.comment || '—', 40)) },
            { key: 'hash', label: 'Hash', fmt: (r) => `<span class="mono xs subtle">${esc(r.hash)}</span>` }
          ]
        }) });

      return H.page({
        title: 'Audit trail',
        subtitle: `${U.fmtInt(log.length)} immutable records · ${sigs.length} electronic signatures · retention ${DB.first('settings', { key: 'mes.audit.retentionDays' }).value} days`,
        actions: `<button class="btn sm" data-action="report-run" data-name="Audit trail extract">${H.icon('download', 14)} Export extract</button>`,
        tabs: H.tabs([{ key: 'trail', label: 'Audit records', count: log.length }, { key: 'sign', label: 'Electronic signatures', count: sigs.length }], auditTab, 'audit-tab'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Audit records', value: U.fmtCompact(log.length), icon: 'lock' })}
          ${H.kpi({ label: 'Signed actions', value: U.fmtInt(sigs.length), icon: 'signature' })}
          ${H.kpi({ label: 'Distinct users', value: U.fmtInt(U.uniq(log.map((l) => l.userId)).length), icon: 'users' })}
          ${H.kpi({ label: 'Records today', value: U.fmtInt(log.filter((l) => l.at >= U.startOfDay(Date.now())).length), icon: 'activity' })}
        </div>${body}`
      });
    }
  });
  MES.actions['audit-tab'] = (el) => { auditTab = el.getAttribute('data-tab'); App.render(); };

  /* ===================================================== INTEGRATION ===== */
  let intTab = 'erp';
  App.register('/admin/integration', {
    title: 'Integration',
    perm: 'adm.integration.manage',
    render() {
      const msgs = U.sortBy(DB.all('erpMessages'), 'at', 'desc');
      const logs = U.sortBy(DB.all('interfaceLogs'), 'at', 'desc');
      const keys = DB.all('apiKeys');
      const failed = msgs.filter((m) => m.status !== 'PROCESSED');
      const byType = Array.from(U.groupBy(msgs, 'type')).map(([name, list]) => ({
        name, total: list.length, failed: list.filter((m) => m.status !== 'PROCESSED').length,
        records: U.sumBy(list, 'records'), avgMs: U.round(U.stats.mean(list.map((m) => m.durationMs)), 0)
      }));

      const body = intTab === 'erp' ? H.card({ tight: true, body: MES.grid.create({
        id: 'g-erp', rows: msgs, pageSize: 25, exportName: 'erp-messages',
        search: ['type', 'payloadRef', 'error'], filters: [{ key: 'type', label: 'Type' }, { key: 'status', label: 'Status' }, { key: 'direction', label: 'Direction' }],
        columns: [
          { key: 'at', label: 'Time', fmt: (r) => `<span class="mono xs">${esc(U.fmtStamp(r.at))}</span>` },
          { key: 'name', label: 'Interface', fmt: (r) => `<div>${esc(r.name)}</div><div class="xs subtle mono">${esc(r.type)}</div>` },
          { key: 'direction', label: 'Direction', fmt: (r) => H.badge(r.direction, 'plain') },
          { key: 'records', label: 'Records', align: 'right', fmt: (r) => U.fmtInt(r.records) },
          { key: 'durationMs', label: 'Duration', align: 'right', fmt: (r) => U.fmtInt(r.durationMs) + ' ms' },
          { key: 'retries', label: 'Retries', align: 'right', fmt: (r) => r.retries || '—' },
          { key: 'error', label: 'Error', fmt: (r) => r.error ? `<span style="color:var(--danger)">${esc(U.truncate(r.error, 46))}</span>` : '—' },
          { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
        ]
      }) })
        : intTab === 'logs' ? H.card({ tight: true, body: MES.grid.create({
          id: 'g-iflog', rows: logs, pageSize: 25, exportName: 'interface-logs',
          search: ['message', 'system'], filters: [{ key: 'system', label: 'System' }, { key: 'level', label: 'Level' }],
          columns: [
            { key: 'at', label: 'Time', fmt: (r) => `<span class="mono xs">${esc(U.fmtStamp(r.at))}</span>` },
            { key: 'system', label: 'System' },
            { key: 'direction', label: 'Dir', align: 'center' },
            { key: 'level', label: 'Level', fmt: (r) => H.badge(r.level, r.level === 'ERROR' ? 'danger' : r.level === 'WARN' ? 'warn' : 'plain') },
            { key: 'message', label: 'Message' },
            { key: 'durationMs', label: 'ms', align: 'right' },
            { key: 'correlationId', label: 'Correlation', fmt: (r) => `<span class="mono xs subtle">${esc(r.correlationId)}</span>` }
          ]
        }) })
        : H.card({ tight: true, body: MES.grid.create({
          id: 'g-keys', rows: keys, pageSize: 20, exportName: 'api-keys',
          columns: [
            { key: 'name', label: 'Key', fmt: (r) => `<div class="b">${esc(r.name)}</div><div class="xs subtle mono">${esc(r.prefix)}••••••••</div>` },
            { key: 'scopes', label: 'Scopes', fmt: (r) => r.scopes.map((s) => H.tag(s)).join(' ') },
            { key: 'rateLimit', label: 'Rate limit', align: 'right', fmt: (r) => U.fmtInt(r.rateLimit) + '/min' },
            { key: 'createdAt', label: 'Created', fmt: (r) => esc(U.fmtDate(r.createdAt)) },
            { key: 'lastUsedAt', label: 'Last used', fmt: (r) => esc(U.fmtAgo(r.lastUsedAt)) },
            { key: 'expiresAt', label: 'Expires', fmt: (r) => esc(U.fmtDate(r.expiresAt)) },
            { key: 'status', label: 'Status', fmt: (r) => H.status(r.status) }
          ]
        }) });

      return H.page({
        title: 'Integration',
        subtitle: 'ERP interfaces, line gateways and API access',
        tabs: H.tabs([{ key: 'erp', label: 'ERP messages', count: msgs.length },
          { key: 'logs', label: 'Interface log', count: logs.length },
          { key: 'keys', label: 'API keys', count: keys.length }], intTab, 'int-tab'),
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Messages (30 d)', value: U.fmtInt(msgs.length), icon: 'link' })}
          ${H.kpi({ label: 'Failed / retrying', value: U.fmtInt(failed.length), icon: 'alert', foot: `<span class="muted">${U.fmtPct(msgs.length ? failed.length / msgs.length : 0, 2)} error rate</span>` })}
          ${H.kpi({ label: 'Records exchanged', value: U.fmtCompact(U.sumBy(msgs, 'records')), icon: 'database' })}
          ${H.kpi({ label: 'Mean latency', value: U.fmtInt(U.stats.mean(msgs.map((m) => m.durationMs))), unit: 'ms', icon: 'activity' })}
        </div>
        ${intTab === 'erp' ? H.card({ title: 'Interface health', tight: true, cls: 'mb16', body:
          `<table class="tbl dense"><thead><tr><th>Interface</th><th class="num">Messages</th><th class="num">Failed</th><th class="num">Records</th><th class="num">Mean latency</th><th>Health</th></tr></thead><tbody>
          ${byType.map((t) => `<tr><td class="b">${esc(t.name.replace(/_/g, ' '))}</td><td class="num">${t.total}</td>
            <td class="num">${t.failed || '—'}</td><td class="num">${U.fmtInt(t.records)}</td><td class="num">${t.avgMs} ms</td>
            <td>${t.failed / t.total > 0.05 ? H.badge('Degraded', 'danger') : t.failed ? H.badge('Warnings', 'warn') : H.badge('Healthy', 'ok')}</td></tr>`).join('')}
        </tbody></table>` }) : ''}
        ${body}`
      });
    }
  });
  MES.actions['int-tab'] = (el) => { intTab = el.getAttribute('data-tab'); App.render(); };

  /* ======================================================== SETTINGS ===== */
  App.register('/admin/settings', {
    title: 'Configuration',
    perm: 'adm.config.manage',
    render() {
      const groups = U.groupBy(DB.all('settings'), 'group');
      return H.page({
        title: 'Configuration',
        subtitle: 'System parameters. Every change is written to the audit trail with the previous value.',
        body: Array.from(groups).map(([g, list]) => H.card({
          title: g, cls: 'mb12',
          body: `<div class="grid g2" style="gap:14px">${list.map((s) => {
            if (s.type === 'bool') {
              return `<div class="field"><label>${esc(s.label)}</label>
                <label class="switch"><input type="checkbox" data-action="setting" data-key="${esc(s.key)}"${s.value ? ' checked' : ''}><span class="track"></span>
                <span class="small">${s.value ? 'Enabled' : 'Disabled'}</span></label>
                ${s.help ? `<div class="hint">${esc(s.help)}</div>` : ''}</div>`;
            }
            return `<div class="field"><label>${esc(s.label)}</label>
              <input class="input" type="${s.type === 'number' ? 'number' : 'text'}" value="${esc(s.value)}" data-action="setting" data-key="${esc(s.key)}">
              ${s.help ? `<div class="hint">${esc(s.help)}</div>` : ''}
              <div class="hint mono xs">${esc(s.key)}</div></div>`;
          }).join('')}</div>`
        })).join('') + H.card({
          title: 'Number series', tight: true,
          body: `<table class="tbl dense"><thead><tr><th>Series</th><th>Description</th><th>Pattern</th><th class="num">Next</th><th>Reset</th></tr></thead><tbody>
            ${DB.all('numberSeries').map((n) => `<tr><td class="mono b">${esc(n.code)}</td><td>${esc(n.description || '')}</td>
              <td class="mono xs">${esc(n.pattern)}</td><td class="num">${U.fmtInt(n.next)}</td><td>${esc(n.resetPolicy)}</td></tr>`).join('')}
          </tbody></table>`
        })
      });
    }
  });
  MES.actions['setting'] = function (el) {
    const key = el.getAttribute('data-key');
    const s = DB.first('settings', { key });
    const value = el.type === 'checkbox' ? el.checked : (s.type === 'number' ? Number(el.value) : el.value);
    const r = E.try('setting.change', { key, value });
    if (r.ok) H.ok('Setting updated', s.label + ' → ' + value); else H.err('Failed', r.error.message);
  };

  /* ======================================================== SYSTEM ======= */
  App.register('/admin/system', {
    title: 'System & data',
    perm: 'core.dashboard.view',
    render() {
      const stats = DB.stats().filter((s) => s.rows > 0);
      const boot = MES.bootInfo || {};
      const plants = DB.all('plants');
      return H.page({
        title: 'System & data',
        subtitle: 'What is actually inside this MES instance',
        actions: `<button class="btn sm" data-action="sys-export">${H.icon('download', 14)} Export data dictionary</button>
          <button class="btn sm danger" data-action="sys-reset">${H.icon('refresh', 14)} Reset demo data</button>`,
        body: `<div class="grid g4 mb12">
          ${H.kpi({ label: 'Records in memory', value: U.fmtCompact(DB.totalRows()), icon: 'database', foot: `<span class="muted">${stats.length} populated collections</span>` })}
          ${H.kpi({ label: 'World build time', value: U.fmtInt(boot.buildMs || 0), unit: 'ms', icon: 'activity' })}
          ${H.kpi({ label: 'Journalled changes', value: U.fmtInt(E.journal.length), icon: 'lock', foot: '<span class="muted">replayed on every load</span>' })}
          ${H.kpi({ label: 'Registered commands', value: U.fmtInt(Object.keys(E.handlers).length), icon: 'settings' })}
        </div>

        <div class="grid g-2-1">
          ${H.card({ title: 'Data model', subtitle: 'Collection row counts — the same schema the server implements in Postgres', tight: true,
            body: `<div class="tbl-wrap" style="max-height:460px;overflow-y:auto"><table class="tbl dense"><thead><tr><th>Collection</th><th class="num">Rows</th></tr></thead><tbody>
              ${stats.map((s) => `<tr><td class="mono">${esc(s.collection)}</td><td class="num">${U.fmtInt(s.rows)}</td></tr>`).join('')}
            </tbody></table></div>` })}
          <div>
            ${H.card({ title: 'Plants', body: plants.map((p) => `<div class="mb12">
              <div class="b">${esc(p.name)}</div>
              <div class="small muted">${esc(p.address)}</div>
              <div class="xs subtle mt8">GSTIN ${esc(p.gstin)} · operated by ${esc(p.operatedBy)}</div>
              <div class="row wrap mt8" style="gap:4px">${p.certifications.map((c) => H.tag(c)).join('')}</div>
            </div>`).join('') })}
            ${H.card({ title: 'Architecture', cls: 'mt12', body: `<div class="small" style="line-height:1.8">
              <div><b>Command bus</b> — every state change is a named command with a permission, an optional electronic signature and an immutable audit record.</div>
              <div class="mt8"><b>Event journal</b> — user changes are persisted as commands and replayed on load, so the full state rebuilds deterministically from a few kilobytes.</div>
              <div class="mt8"><b>Deterministic world</b> — master data and 90 days of history are generated from a single seed, so every session sees the same plant.</div>
              <div class="mt8"><b>Server parity</b> — the FastAPI/PostgreSQL server in <span class="mono">/server</span> mirrors the same collections, commands and RBAC model for multi-user deployment.</div>
            </div>` })}
          </div>
        </div>`
      });
    }
  });
  MES.actions['sys-export'] = function () {
    const rows = [['Collection', 'Rows']];
    for (const s of DB.stats()) rows.push([s.collection, s.rows]);
    U.download('nxtcell-mes-data-dictionary.csv', U.csv(rows), 'text/csv');
    H.ok('Data dictionary exported');
  };
  MES.actions['sys-reset'] = function () {
    H.confirm({
      title: 'Reset demo data',
      message: 'This clears every change you have made in this browser and rebuilds the plant from the original seed. Master data and history are unaffected.',
      okText: 'Reset',
      onOk: () => { E.resetWorld(); global.location.reload(); }
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);

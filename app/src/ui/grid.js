/* ==========================================================================
 * Nxtcell MES — ui/grid.js
 * Reusable data grid: search, faceted filters, multi-column sort, pagination,
 * aggregate footer, CSV export and row/cell actions. Renders to a string and
 * re-renders in place, so it works identically inside any view.
 * ========================================================================== */
(function (global) {
  'use strict';
  const MES = (global.MES = global.MES || {});
  const U = MES.util, H = MES.ui;
  const G = (MES.grid = {});
  const esc = U.esc;
  const registry = (G.registry = Object.create(null));

  /**
   * cfg = {
   *   id, columns:[{key,label,align,fmt(row),sortVal(row),width,cls,noExport,hidden}],
   *   rows, pageSize, search:[keys], filters:[{key,label,options|from}],
   *   onRow(row), rowCls(row), empty, dense, footer:[{key,agg}], exportName,
   *   toolbarExtra, defaultSort:{key,dir}
   * }
   */
  G.create = function (cfg) {
    const id = cfg.id || ('grid' + Math.random().toString(36).slice(2, 8));
    const prev = registry[id];
    const st = {
      cfg: Object.assign({ pageSize: 25 }, cfg, { id }),
      q: prev && prev.st ? prev.st.q : '',
      sort: (prev && prev.st && prev.st.sort) || cfg.defaultSort || null,
      page: prev && prev.st ? prev.st.page : 1,
      filters: (prev && prev.st && prev.st.filters) || {},
      pageSize: (prev && prev.st && prev.st.pageSize) || cfg.pageSize || 25
    };
    registry[id] = { st };
    return G.html(id);
  };

  function visibleCols(cfg) { return cfg.columns.filter((c) => !c.hidden); }

  function filterRows(st) {
    const cfg = st.cfg;
    let rows = cfg.rows || [];
    const q = st.q.trim().toLowerCase();
    if (q) {
      const keys = cfg.search || cfg.columns.map((c) => c.key);
      rows = rows.filter((r) => keys.some((k) => {
        const v = typeof k === 'function' ? k(r) : r[k];
        return v != null && String(v).toLowerCase().indexOf(q) >= 0;
      }));
    }
    for (const f of (cfg.filters || [])) {
      const val = st.filters[f.key];
      if (!val || val === '__all') continue;
      rows = rows.filter((r) => String(f.get ? f.get(r) : r[f.key]) === val);
    }
    if (st.sort) {
      const col = cfg.columns.find((c) => c.key === st.sort.key);
      if (col) {
        const fn = col.sortVal || ((r) => r[col.key]);
        rows = U.sortBy(rows, fn, st.sort.dir);
      }
    }
    return rows;
  }
  G.filteredRows = (id) => filterRows(registry[id].st);

  G.html = function (id) {
    const st = registry[id].st, cfg = st.cfg;
    const rows = filterRows(st);
    const total = rows.length;
    const pageSize = st.pageSize === 'all' ? total || 1 : st.pageSize;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (st.page > pages) st.page = pages;
    const slice = rows.slice((st.page - 1) * pageSize, st.page * pageSize);
    const cols = visibleCols(cfg);

    let toolbar = '';
    if (cfg.search !== false || (cfg.filters || []).length || cfg.toolbarExtra) {
      toolbar = `<div class="tbl-toolbar">
        ${cfg.search === false ? '' : `<div style="position:relative;min-width:200px;flex:0 1 260px">
          <input class="input sm" data-grid="${id}" data-gaction="search" placeholder="Search…" value="${esc(st.q)}" style="padding-left:26px">
          <span style="position:absolute;left:7px;top:5px;color:var(--fg-subtle)">${H.icon('search', 14)}</span>
        </div>`}
        ${(cfg.filters || []).map((f) => {
          const opts = f.options || U.uniq((cfg.rows || []).map((r) => f.get ? f.get(r) : r[f.key])).filter((v) => v != null && v !== '').sort().map((v) => ({ value: String(v), label: f.labelFn ? f.labelFn(v) : U.titleCase(String(v)) }));
          return `<select class="input sm" style="width:auto;min-width:130px" data-grid="${id}" data-gaction="filter" data-key="${esc(f.key)}">
            <option value="__all">${esc(f.label)}: all</option>
            ${opts.map((o) => `<option value="${esc(o.value)}"${st.filters[f.key] === String(o.value) ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select>`;
        }).join('')}
        ${cfg.toolbarExtra || ''}
        <div class="spacer"></div>
        ${cfg.exportName === false ? '' : `<button class="btn sm ghost" data-grid="${id}" data-gaction="export" title="Export the filtered rows to CSV">${H.icon('download', 14)} CSV</button>`}
      </div>`;
    }

    const head = `<tr>${cols.map((c) => {
      const active = st.sort && st.sort.key === c.key;
      return `<th class="${c.align === 'right' ? 'num' : c.align === 'center' ? 'mid' : ''} ${c.sortable === false ? '' : 'sortable'}"
        ${c.width ? `style="width:${c.width}"` : ''}
        ${c.sortable === false ? '' : `data-grid="${id}" data-gaction="sort" data-key="${esc(c.key)}"`}>${esc(c.label)}${active ? `<span class="arrow">${st.sort.dir === 'desc' ? '▾' : '▴'}</span>` : ''}</th>`;
    }).join('')}</tr>`;

    const body = slice.length ? slice.map((r, i) => {
      const rid = cfg.rowId ? cfg.rowId(r) : (r.id || i);
      return `<tr class="${cfg.onRow ? 'clickable' : ''} ${cfg.rowCls ? cfg.rowCls(r) : ''}" ${cfg.onRow ? `data-grid="${id}" data-gaction="row" data-rid="${esc(rid)}"` : ''}>${
        cols.map((c) => `<td class="${c.align === 'right' ? 'num' : c.align === 'center' ? 'mid' : ''} ${c.cls || ''}">${c.fmt ? c.fmt(r) : esc(r[c.key] == null ? '—' : r[c.key])}</td>`).join('')
      }</tr>`;
    }).join('') : `<tr><td colspan="${cols.length}"><div class="tbl-empty">${esc(cfg.empty || 'Nothing matches the current filter')}</div></td></tr>`;

    let foot = '';
    if (cfg.footer) {
      foot = `<tfoot><tr>${cols.map((c) => {
        const f = cfg.footer.find((x) => x.key === c.key);
        if (!f) return `<td class="${c.align === 'right' ? 'num' : ''}"></td>`;
        const val = f.agg === 'sum' ? U.sumBy(rows, (r) => Number(f.val ? f.val(r) : r[c.key]) || 0)
          : f.agg === 'avg' ? U.stats.mean(rows.map((r) => Number(f.val ? f.val(r) : r[c.key]) || 0))
            : f.agg === 'count' ? rows.length : '';
        return `<td class="${c.align === 'right' ? 'num' : ''}">${f.fmt ? f.fmt(val) : esc(U.fmtInt(val))}</td>`;
      }).join('')}</tr></tfoot>`;
    }

    const pager = total > 0 ? `<div class="tbl-foot">
      <span>${U.fmtInt((st.page - 1) * pageSize + 1)}–${U.fmtInt(Math.min(st.page * pageSize, total))} of ${U.fmtInt(total)}</span>
      <select class="input sm" style="width:auto" data-grid="${id}" data-gaction="size">
        ${[15, 25, 50, 100, 'all'].map((n) => `<option value="${n}"${String(st.pageSize) === String(n) ? ' selected' : ''}>${n === 'all' ? 'All' : n + ' / page'}</option>`).join('')}
      </select>
      <div class="spacer"></div>
      <button class="btn sm ghost" ${st.page <= 1 ? 'disabled' : ''} data-grid="${id}" data-gaction="page" data-page="${st.page - 1}">${H.icon('chevronL', 13)}</button>
      <span>Page ${st.page} of ${pages}</span>
      <button class="btn sm ghost" ${st.page >= pages ? 'disabled' : ''} data-grid="${id}" data-gaction="page" data-page="${st.page + 1}">${H.icon('chevronR', 13)}</button>
    </div>` : '';

    return `<div class="grid-root" id="${id}">${toolbar}
      <div class="tbl-wrap" ${cfg.maxHeight ? `style="max-height:${cfg.maxHeight};overflow-y:auto"` : ''}>
        <table class="tbl ${cfg.dense ? 'dense' : ''}"><thead>${head}</thead><tbody>${body}</tbody>${foot}</table>
      </div>${pager}</div>`;
  };

  G.rerender = function (id) {
    const el = document.getElementById(id);
    if (!el || !el.parentNode) return;
    const holder = document.createElement('div');
    holder.innerHTML = G.html(id);
    const next = holder.firstElementChild;
    if (next) el.parentNode.replaceChild(next, el);
  };

  G.handle = function (e) {
    const t = e.target.closest('[data-grid]');
    if (!t) return false;
    const id = t.getAttribute('data-grid');
    const entry = registry[id];
    if (!entry) return false;
    const st = entry.st, cfg = st.cfg;
    const action = t.getAttribute('data-gaction');

    if (action === 'sort') {
      const key = t.getAttribute('data-key');
      st.sort = st.sort && st.sort.key === key
        ? { key, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };
      G.rerender(id); return true;
    }
    if (action === 'page') { st.page = Number(t.getAttribute('data-page')); G.rerender(id); return true; }
    if (action === 'row') {
      if (!cfg.onRow) return true;
      const rid = t.getAttribute('data-rid');
      const row = (cfg.rows || []).find((r) => String(cfg.rowId ? cfg.rowId(r) : r.id) === rid);
      if (row) cfg.onRow(row, e);
      return true;
    }
    if (action === 'export') {
      const rows = filterRows(st);
      const cols = visibleCols(cfg).filter((c) => !c.noExport);
      const data = [cols.map((c) => c.label)];
      for (const r of rows) data.push(cols.map((c) => {
        const v = c.raw ? c.raw(r) : (c.fmt ? String(c.fmt(r)).replace(/<[^>]*>/g, '').trim() : r[c.key]);
        return v == null ? '' : v;
      }));
      U.download((cfg.exportName || 'nxtcell-export') + '-' + U.dayKey(Date.now()) + '.csv', U.csv(data), 'text/csv');
      H.ok('Export ready', rows.length + ' rows written to CSV');
      return true;
    }
    return false;
  };

  G.handleInput = function (e) {
    const t = e.target.closest('[data-grid]');
    if (!t) return false;
    const id = t.getAttribute('data-grid');
    const entry = registry[id]; if (!entry) return false;
    const st = entry.st;
    const action = t.getAttribute('data-gaction');
    // route each control to exactly one event type so a single keystroke or
    // selection never re-renders the grid twice
    if (action === 'search' && e.type !== 'input') return true;
    if ((action === 'filter' || action === 'size') && e.type !== 'change') return true;
    if (action === 'search') {
      st.q = t.value; st.page = 1;
      const pos = t.selectionStart;
      G.rerender(id);
      const el = document.querySelector('#' + id + ' [data-gaction="search"]');
      if (el) { try { el.focus(); el.setSelectionRange(pos, pos); } catch (err) { /* ignore */ } }
      return true;
    }
    if (action === 'filter') {
      st.filters[t.getAttribute('data-key')] = t.value; st.page = 1; G.rerender(id); return true;
    }
    if (action === 'size') {
      st.pageSize = t.value === 'all' ? 'all' : Number(t.value); st.page = 1; G.rerender(id); return true;
    }
    return false;
  };
})(typeof window !== 'undefined' ? window : globalThis);

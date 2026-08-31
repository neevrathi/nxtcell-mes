/* Interaction test: drives real workflows through the UI and checks state. */
const { chromium } = require('playwright');
const path = require('path');
const ROOT = path.join(__dirname, '..');

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await browser.newPage({ viewport: { width: 1680, height: 1050 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_TUNNEL|fonts/.test(m.text())) errors.push('[console] ' + m.text()); });
  await page.goto('file://' + path.join(ROOT, 'dist/nxtcell-mes.html'));
  await page.waitForSelector('#app .sidebar');

  let pass = 0, fail = 0;
  async function step(name, fn) {
    const before = errors.length;
    try {
      const r = await fn();
      if (errors.length > before) throw new Error(errors.slice(before).join(' | '));
      pass++; console.log('  ok  ' + name + (r ? '  → ' + r : ''));
    } catch (e) { fail++; console.log('  FAIL ' + name + ' :: ' + String(e.message).slice(0, 300)); }
  }
  const go = async (hash) => { await page.evaluate((h) => { window.location.hash = h; }, hash); await page.waitForTimeout(220); };
  const click = async (sel) => { await page.click(sel); await page.waitForTimeout(260); };

  console.log('\n== navigation & command palette ==');
  await step('command palette opens and filters', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.palette input');
    await page.fill('.palette input', 'ROXPRO');
    await page.waitForTimeout(200);
    const n = await page.evaluate(() => document.querySelectorAll('.palette-item').length);
    await page.keyboard.press('Escape');
    if (!n) throw new Error('no results');
    return n + ' matches';
  });
  await step('sidebar nav click routes', async () => {
    await click('.nav-item[data-path="/quality/ncr"]');
    return await page.evaluate(() => document.querySelector('#view h1').textContent);
  });

  console.log('\n== work order lifecycle ==');
  await go('/workorders');
  await step('create work order', async () => {
    await click('[data-action="wo-new"]');
    await page.waitForSelector('.modal');
    await page.selectOption('.modal [name="itemCode"]', 'FG-NX-ROXPRO');
    await page.fill('.modal [name="qty"]', '1500');
    await click('[data-ok]');
    return await page.evaluate(() => window.MES.db.all('workOrders').filter(w => w.id.startsWith('WO-N')).pop().number);
  });
  await step('drawer opened for new order', async () => {
    const t = await page.evaluate(() => (document.querySelector('.drawer h3') || {}).textContent || '');
    if (!t) throw new Error('no drawer'); return t;
  });
  await step('release with material override', async () => {
    const has = await page.evaluate(() => !!document.querySelector('[data-action="wo-release"]'));
    if (!has) throw new Error('no release button');
    await click('[data-action="wo-release"]');
    const modal = await page.evaluate(() => !!document.querySelector('.modal'));
    if (modal) await click('.modal [data-ok]');
    await page.waitForTimeout(200);
    return await page.evaluate(() => window.MES.db.all('workOrders').filter(w => w.id.startsWith('WO-N')).pop().status);
  });
  await step('start production', async () => {
    await go('/workorders');
    await page.evaluate(() => { const w = window.MES.db.all('workOrders').filter(x => x.id.startsWith('WO-N')).pop(); window.MES.openWorkOrder(w.id); });
    await page.waitForTimeout(250);
    await click('[data-action="wo-start"]');
    return await page.evaluate(() => window.MES.db.all('workOrders').filter(w => w.id.startsWith('WO-N')).pop().status);
  });
  await step('confirm an operation', async () => {
    await page.evaluate(() => { const w = window.MES.db.all('workOrders').filter(x => x.id.startsWith('WO-N')).pop(); window.MES.openWorkOrder(w.id); });
    await page.waitForTimeout(250);
    await click('[data-action="op-confirm"]');
    await page.waitForSelector('.modal');
    await click('.modal [data-ok]');
    return await page.evaluate(() => { const w = window.MES.db.all('workOrders').filter(x => x.id.startsWith('WO-N')).pop(); const ops = window.MES.execution.opsFor(w.id); return ops[0].opCode + ' good=' + ops[0].goodQty; });
  });

  console.log('\n== terminal ==');
  await go('/terminal');
  await step('next unit + pass + fail', async () => {
    await click('[data-action="term-next"]');
    await click('[data-action="term-pass"]');
    await click('[data-action="term-next"]');
    await click('[data-action="term-fail"]');
    await page.waitForSelector('.modal');
    await click('.modal [data-ok]');
    return await page.evaluate(() => JSON.stringify(window.MES.db.all('unitEvents').filter(e => e.id.startsWith('UEV-N')).map(e => e.result)));
  });

  console.log('\n== quality ==');
  await go('/quality/ncr');
  await step('raise NCR', async () => {
    await click('[data-action="ncr-new"]');
    await page.waitForSelector('.modal');
    await page.fill('.modal [name="qtyAffected"]', '75');
    await page.fill('.modal [name="description"]', 'Automated interaction test');
    await click('.modal [data-ok]');
    return await page.evaluate(() => window.MES.db.all('ncrs').filter(n => n.id.startsWith('NCR-N')).pop().number);
  });
  await step('disposition NCR with e-signature', async () => {
    await page.evaluate(() => { const n = window.MES.db.all('ncrs').filter(x => x.id.startsWith('NCR-N')).pop(); window.location.hash = '#/quality/ncr?id=' + n.id; });
    await page.waitForTimeout(400);
    await click('[data-action="ncr-disp"]');
    await page.waitForSelector('.modal');
    await page.fill('.modal [name="rootCause"]', 'Fixture wear');
    await click('.modal [data-ok]');
    return await page.evaluate(() => { const n = window.MES.db.all('ncrs').filter(x => x.id.startsWith('NCR-N')).pop(); return n.status + ' sigs=' + window.MES.db.all('eSignatures').filter(s => s.action === 'ncr.disposition' && s.refId === n.id).length; });
  });
  await go('/quality/inspections');
  await step('record AQL inspection', async () => {
    await click('[data-action="insp-new"]');
    await page.waitForSelector('.modal');
    await page.fill('.modal [name="majorDefects"]', '9');
    await click('.modal [data-ok]');
    return await page.evaluate(() => window.MES.db.all('inspections').filter(i => i.id.startsWith('INSP-N')).pop().verdict);
  });
  await go('/quality/spc');
  await step('SPC chart renders with limits', async () => {
    const n = await page.evaluate(() => document.querySelectorAll('.chart-spc circle').length);
    if (!n) throw new Error('no points'); return n + ' subgroup points';
  });

  console.log('\n== grid behaviour ==');
  await go('/materials/stock');
  await step('grid search filters rows', async () => {
    const before = await page.evaluate(() => document.querySelectorAll('#g-inv tbody tr').length);
    await page.fill('#g-inv [data-gaction="search"]', 'ROXPRO');
    await page.waitForTimeout(320);
    const after = await page.evaluate(() => document.querySelectorAll('#g-inv tbody tr').length);
    if (after >= before) throw new Error(`no filtering (${before} -> ${after})`);
    return before + ' → ' + after + ' rows';
  });
  await step('grid sort toggles', async () => {
    await click('#g-inv th[data-key="value"]');
    return await page.evaluate(() => (document.querySelector('#g-inv th[data-key="value"] .arrow') || {}).textContent || 'none');
  });
  await step('grid pagination', async () => {
    await page.fill('#g-inv [data-gaction="search"]', '');
    await page.waitForTimeout(300);
    await click('#g-inv [data-gaction="page"][data-page="2"]');
    return await page.evaluate(() => document.querySelector('#g-inv .tbl-foot span').textContent);
  });

  console.log('\n== maintenance & materials actions ==');
  await go('/maint/orders');
  await step('raise + complete maintenance order', async () => {
    await click('[data-action="maint-new"]');
    await page.waitForSelector('.modal');
    await page.fill('.modal [name="problem"]', 'Interaction test breakdown');
    await click('.modal [data-ok]');
    const id = await page.evaluate(() => window.MES.db.all('maintOrders').filter(m => m.id.startsWith('MO-N')).pop().id);
    await page.evaluate((i) => window.MES.engine.dispatch('maint.start', { id: i }), id);
    await page.evaluate((i) => window.MES.engine.dispatch('maint.complete', { id: i, workDone: 'replaced part', downtimeMin: 20 }), id);
    return await page.evaluate((i) => window.MES.db.get('maintOrders', i).status, id);
  });
  await go('/materials/counts');
  await step('post a cycle count', async () => {
    const btn = await page.evaluate(() => !!document.querySelector('[data-action="count-post"]'));
    if (!btn) return 'no open counts';
    await click('[data-action="count-post"]');
    return 'posted';
  });

  console.log('\n== serialisation ==');
  await go('/serial/trace');
  await step('trace an IMEI end to end', async () => {
    const imei = await page.evaluate(() => (window.MES.db.all('units').find(u => u.imei && u.cartonId) || {}).imei);
    await page.evaluate((q) => { window.location.hash = '#/serial/trace?q=' + q; }, imei);
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => ({
      events: document.querySelectorAll('.tbl tbody tr').length,
      comps: document.querySelectorAll('.gen-card').length
    }));
    if (!info.comps) throw new Error('no genealogy');
    return imei + ' → ' + info.comps + ' component lots';
  });
  await step('forward trace from a lot', async () => {
    await click('.gen-card [data-action="trace-lot"]');
    return await page.evaluate(() => (document.querySelector('.drawer h3') || {}).textContent);
  });
  await go('/serial/imei');
  await step('validate IMEI dialog', async () => {
    await click('[data-action="imei-check"]');
    await page.waitForSelector('.modal');
    const imei = await page.evaluate(() => (window.MES.db.all('units').find(u => u.imei) || {}).imei);
    await page.fill('.modal [name="imei"]', imei);
    await click('.modal [data-ok]');
    const txt = await page.evaluate(() => (document.querySelector('#imei-result') || {}).textContent || '');
    await page.keyboard.press('Escape');
    if (!/Valid/.test(txt)) throw new Error('validation failed: ' + txt);
    return 'valid';
  });

  console.log('\n== rbac ==');
  await step('operator sees restricted navigation', async () => {
    await page.evaluate(() => { window.MES.rbac.login('USR-023'); window.MES.app.boot(true); });
    await page.waitForTimeout(300);
    const items = await page.evaluate(() => document.querySelectorAll('.nav-item').length);
    await go('/admin/users');
    const denied = await page.evaluate(() => /Access restricted/.test(document.getElementById('view').innerHTML));
    if (!denied) throw new Error('operator could open admin');
    return items + ' nav items, admin blocked';
  });
  await step('switch back to administrator', async () => {
    await page.evaluate(() => { window.MES.rbac.login('USR-002'); window.MES.app.boot(true); });
    await page.waitForTimeout(300);
    return await page.evaluate(() => document.querySelectorAll('.nav-item').length + ' nav items');
  });

  console.log('\n== persistence ==');
  await step('journal survives reload and replays', async () => {
    const before = await page.evaluate(() => ({ j: window.MES.engine.journal.length, wo: window.MES.db.count('workOrders'), ncr: window.MES.db.count('ncrs') }));
    await page.reload();
    await page.waitForSelector('#app .sidebar');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ j: window.MES.engine.journal.length, wo: window.MES.db.count('workOrders'), ncr: window.MES.db.count('ncrs'), applied: window.MES.bootInfo.applied }));
    if (before.wo !== after.wo || before.ncr !== after.ncr) throw new Error(JSON.stringify(before) + ' vs ' + JSON.stringify(after));
    return after.applied + ' commands replayed, state identical';
  });

  console.log('\n== theme ==');
  await step('dark / light toggle', async () => {
    await click('[data-action="theme"]');
    const t1 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    await click('[data-action="theme"]');
    const t2 = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    return t1 + ' → ' + t2;
  });

  console.log(`\n${pass} passed, ${fail} failed, ${errors.length} runtime errors`);
  if (errors.length) console.log(errors.slice(0, 10).join('\n'));
  await browser.close();
  process.exit(fail || errors.length ? 1 : 0);
})().catch((e) => { console.log('HARNESS ERROR', e.message); process.exit(1); });

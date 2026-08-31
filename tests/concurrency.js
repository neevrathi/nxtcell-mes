/* Two independent browsers on one server: sign in, act, and verify that both
   replicas converge on an identical state fingerprint. */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8099';
const PW = process.env.DEMO_PASSWORD || 'Nxtcell@2026';

const log = (...a) => console.log(...a);
let failures = 0;
function check(name, cond, extra) {
  log(`  ${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!cond) failures++;
}

async function signIn(browser, userId, label) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login-user', { timeout: 30000 });
  await page.fill('#login-user', userId);
  await page.fill('#login-pass', PW);
  await page.click('#login-submit');
  await page.waitForSelector('.sidebar', { timeout: 60000 });
  await page.waitForFunction(() => window.MES && MES.net && MES.net.status === 'live', null, { timeout: 30000 });
  log(`  [${label}] signed in as ${userId}`);
  return { ctx, page, errors, label };
}

const state = (page) => page.evaluate(() => ({
  hash: MES.engine.stateHash(), seq: MES.net.seq, rows: MES.db.totalRows(),
  status: MES.net.status, pending: MES.net.pending.size, stats: MES.net.stats,
  presence: MES.net.presence.length
}));

async function settle(pages, ms) {
  await new Promise((r) => setTimeout(r, ms || 1200));
  for (const p of pages) {
    await p.waitForFunction(() => MES.net.pending.size === 0 && MES.net.status === 'live', null, { timeout: 30000 }).catch(() => {});
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const t0 = Date.now();

  log('\n== sign-in ==');
  const a = await signIn(browser, 'USR-002', 'A/admin');
  const b = await signIn(browser, 'USR-006', 'B/supervisor');
  await settle([a.page, b.page], 1500);

  const s0a = await state(a.page), s0b = await state(b.page);
  check('both replicas start identical', s0a.hash === s0b.hash, `${s0a.hash} / ${s0b.hash}`);
  check('presence sees both users', s0a.presence >= 2 && s0b.presence >= 2, `${s0a.presence}/${s0b.presence}`);

  log('\n== A creates a work order, B must see it ==');
  const beforeB = await b.page.evaluate(() => MES.db.count('workOrders'));
  const woNum = await a.page.evaluate(async () => {
    const item = MES.db.where('items', (d) => d.type === 'FG')[0];
    const r = MES.engine.try('wo.create', { itemCode: item.code, qty: 1234 });
    return r.ok ? r.result.wo.number : 'ERR:' + r.error.message;
  });
  await settle([a.page, b.page]);
  const afterB = await b.page.evaluate(() => MES.db.count('workOrders'));
  const seenByB = await b.page.evaluate((n) => !!MES.db.all('workOrders').find((w) => w.number === n), woNum);
  check('work order created on A', /^WO-/.test(woNum), woNum);
  check('B received it over the live stream', afterB === beforeB + 1 && seenByB);
  let sa = await state(a.page), sb = await state(b.page);
  check('replicas still identical', sa.hash === sb.hash, `${sa.hash} / ${sb.hash}`);

  log('\n== B acts, A must see it ==');
  const andon = await b.page.evaluate(() => {
    const line = MES.db.all('lines')[0];
    const r = MES.engine.try('andon.raise', { lineId: line.id, kind: 'QUALITY', note: 'concurrency probe' });
    return r.ok ? r.result.call.id : 'ERR:' + r.error.message;
  });
  await settle([a.page, b.page]);
  const seenByA = await a.page.evaluate((id) => !!MES.db.get('andonCalls', id), andon);
  check('andon raised on B', !/^ERR/.test(andon), andon);
  check('A received it', seenByA);
  sa = await state(a.page); sb = await state(b.page);
  check('replicas identical after two-way traffic', sa.hash === sb.hash, `${sa.hash} / ${sb.hash}`);

  log('\n== simultaneous writes from both tabs ==');
  await Promise.all([
    a.page.evaluate(() => {
      const item = MES.db.where('items', (d) => d.type === 'FG')[1];
      for (let i = 0; i < 5; i++) MES.engine.try('wo.create', { itemCode: item.code, qty: 100 + i });
    }),
    b.page.evaluate(() => {
      const line = MES.db.all('lines')[1];
      for (let i = 0; i < 5; i++) MES.engine.try('andon.raise', { lineId: line.id, kind: 'MATERIAL', note: 'burst ' + i });
    })
  ]);
  await settle([a.page, b.page], 3500);
  sa = await state(a.page); sb = await state(b.page);
  check('both converge after a simultaneous burst', sa.hash === sb.hash, `${sa.hash} / ${sb.hash}`);
  check('both reached the same sequence', sa.seq === sb.seq, `${sa.seq} / ${sb.seq}`);
  log(`  A rebuilds: ${sa.stats.resyncs}, B rebuilds: ${sb.stats.resyncs} (a rebuild is the designed response to interleaving)`);

  log('\n== server agrees with the browsers ==');
  const health = await (await fetch(BASE + '/api/health')).json();
  check('server sequence matches the clients', health.seq === sa.seq, `server ${health.seq} / client ${sa.seq}`);

  log('\n== permission enforcement is server-side ==');
  const denied = await b.page.evaluate(async () => {
    // The supervisor role cannot manage configuration; go straight at the API.
    const res = await fetch('/api/admin/config', { headers: { authorization: 'Bearer ' + MES.net.token } });
    return res.status;
  });
  check('supervisor is refused the admin API', denied === 403, 'HTTP ' + denied);

  const forged = await b.page.evaluate(async () => {
    const res = await fetch('/api/commands', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + MES.net.token },
      body: JSON.stringify({ n: 'bom.approve', p: { id: 'BOM-1' }, t: Date.now(), cid: 'forge-1' })
    });
    return { status: res.status, body: await res.json() };
  });
  check('a command outside the role is rejected by the server', forged.status === 403 || forged.body.code === 'FORBIDDEN',
    forged.status + ' ' + (forged.body.code || ''));

  log('\n== reconnect and catch up ==');
  await b.page.evaluate(() => MES.net.disconnect());
  await new Promise((r) => setTimeout(r, 400));
  const seqBefore = (await state(b.page)).seq;
  await a.page.evaluate(() => {
    const item = MES.db.where('items', (d) => d.type === 'FG')[2];
    for (let i = 0; i < 3; i++) MES.engine.try('wo.create', { itemCode: item.code, qty: 55 + i });
  });
  await new Promise((r) => setTimeout(r, 800));
  await b.page.evaluate(() => MES.net.connect());
  await settle([a.page, b.page], 3000);
  sa = await state(a.page); sb = await state(b.page);
  check('B caught up after reconnecting', sb.seq === sa.seq && sb.seq > seqBefore, `${seqBefore} → ${sb.seq}`);
  check('replicas identical after catch-up', sa.hash === sb.hash, `${sa.hash} / ${sb.hash}`);

  log('\n== background integrity check ==');
  const verified = await a.page.evaluate(async () => {
    MES.net.check();
    await new Promise((r) => setTimeout(r, 1200));
    return MES.net.verified;
  });
  check('server confirms this replica matches', verified === true, String(verified));

  log('\n== console cleanliness ==');
  // The forged-command probe above deliberately provokes a 403.
  const noise = [...a.errors, ...b.errors]
    .filter((e) => !/favicon|manifest|sw\.js|ServiceWorker/i.test(e))
    .filter((e) => !/403 \(Forbidden\)/.test(e));
  check('no console errors', noise.length === 0, noise.slice(0, 3).join(' | '));

  await browser.close();
  log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}  in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

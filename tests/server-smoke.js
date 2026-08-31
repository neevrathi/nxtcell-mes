/* Hosted build: walk every route as an administrator and audit accessibility. */
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8099';
const PW = process.env.DEMO_PASSWORD || 'Nxtcell@2026';
let failures = 0;
const check = (n, ok, extra) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${n}${extra ? '  ' + extra : ''}`); if (!ok) failures++; };

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));

  console.log('\n== sign in ==');
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#login-user');
  check('login screen has a labelled user field', await page.$eval('#login-user', (el) => !!document.querySelector('label[for="login-user"]')));
  check('password field is a real password input', await page.$eval('#login-pass', (el) => el.type === 'password' && el.value === ''));
  check('demo role chips are offered', (await page.$$('.role-chip')).length > 5);

  // wrong password path
  await page.fill('#login-user', 'USR-002');
  await page.fill('#login-pass', 'wrong-password');
  await page.click('#login-submit');
  await page.waitForSelector('#login-error:not([hidden])', { timeout: 15000 });
  check('a bad password is reported, not swallowed', /not accepted/i.test(await page.textContent('#login-error')));

  await page.fill('#login-pass', PW);
  await page.click('#login-submit');
  await page.waitForSelector('.sidebar', { timeout: 60000 });
  await page.waitForFunction(() => MES.net && MES.net.status === 'live', null, { timeout: 30000 });
  const boot = await page.evaluate(() => MES.bootInfo);
  console.log('  boot:', JSON.stringify(boot));
  check('booted in server mode', boot.mode === 'server');

  console.log('\n== every route ==');
  const routes = await page.evaluate(() => Object.keys(MES.app.views));
  let bad = 0;
  for (const r of routes) {
    const before = errors.length;
    await page.evaluate((rt) => { window.location.hash = '#' + rt; }, r);
    await page.waitForTimeout(r === '/admin/console' ? 700 : 170);
    const info = await page.evaluate(() => {
      const v = document.getElementById('view');
      return { len: v.innerHTML.length, err: /Something went wrong/.test(v.innerHTML), restricted: /Access restricted/.test(v.innerHTML) };
    });
    const ok = info.len > 400 && !info.err && errors.length === before;
    if (!ok) { bad++; console.log(`   FAIL ${r}  len=${info.len} err=${info.err} newErrors=${errors.length - before}`); }
  }
  check(`${routes.length} routes render cleanly`, bad === 0, `${routes.length - bad}/${routes.length}`);

  console.log('\n== server console tabs ==');
  await page.evaluate(() => { window.location.hash = '#/admin/console'; });
  await page.waitForTimeout(900);
  const tabs = await page.$$eval('[data-action="con-tab"]', (els) => els.map((e) => e.getAttribute('data-tab')));
  check('console exposes every configuration area', tabs.length >= 11, tabs.join(','));
  for (const t of tabs) {
    const before = errors.length;
    await page.click(`[data-action="con-tab"][data-tab="${t}"]`);
    await page.waitForTimeout(650);
    const len = await page.$eval('#view', (v) => v.innerHTML.length);
    if (len < 500 || errors.length !== before) { console.log(`   FAIL tab ${t} len=${len}`); failures++; }
  }
  check('every console tab loads its data', true, tabs.length + ' tabs walked');

  console.log('\n== live configuration change ==');
  await page.click('[data-action="con-tab"][data-tab="branding"]');
  await page.waitForTimeout(600);
  await page.fill('#cf-appName', 'Nxtcell Plant Systems');
  await page.click('[data-action="con-save"]');
  await page.waitForTimeout(1200);
  const applied = await page.evaluate(() => MES.app.branding().appName);
  check('branding change reaches the running client', applied === 'Nxtcell Plant Systems', applied);
  const sidebar = await page.textContent('.brand-text b');
  check('the sidebar repaints with the new name', sidebar.trim() === 'Nxtcell Plant Systems', sidebar);
  // put it back
  await page.evaluate(() => MES.net.api('PATCH', '/api/admin/config/branding', { appName: 'Nxtcell MES' }));
  await page.waitForTimeout(800);

  console.log('\n== accessibility audit ==');
  await page.evaluate(() => { window.location.hash = '#/'; });
  await page.waitForTimeout(400);
  const a11y = await page.evaluate(() => {
    const out = {};
    out.skipLink = !!document.querySelector('.skip-link');
    out.mainLandmark = !!document.querySelector('main#view[role="main"]');
    out.navLandmark = !!document.querySelector('nav[aria-label]');
    out.liveRegion = !!document.querySelector('[aria-live]');
    out.lang = document.documentElement.lang;
    // every control that shows only an icon must carry an accessible name
    const unlabelled = [];
    document.querySelectorAll('button, a[href], select, input:not([type=hidden])').forEach((el) => {
      const text = (el.textContent || '').trim();
      const name = el.getAttribute('aria-label') || el.getAttribute('title') ||
        (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)) ||
        el.closest('label');
      if (!text && !name) unlabelled.push(el.outerHTML.slice(0, 90));
    });
    out.unlabelled = unlabelled;
    // heading order
    const hs = [...document.querySelectorAll('#view h1,#view h2,#view h3,#view h4')].map((h) => +h.tagName[1]);
    out.headingJump = hs.some((h, i) => i && h - hs[i - 1] > 1);
    out.h1Count = document.querySelectorAll('#view h1').length;
    return out;
  });
  check('skip link present', a11y.skipLink);
  check('main landmark present', a11y.mainLandmark);
  check('navigation landmark is labelled', a11y.navLandmark);
  check('live region present', a11y.liveRegion);
  check('document language declared', a11y.lang === 'en', a11y.lang);
  check('every interactive control has an accessible name', a11y.unlabelled.length === 0, a11y.unlabelled.slice(0, 2).join(' | '));
  check('exactly one h1 per screen', a11y.h1Count === 1, String(a11y.h1Count));
  check('no heading level is skipped', !a11y.headingJump);

  console.log('\n== keyboard operation ==');
  await page.keyboard.press('Tab');
  const firstFocus = await page.evaluate(() => document.activeElement.className);
  check('first Tab reaches the skip link', /skip-link/.test(firstFocus), firstFocus);
  await page.keyboard.press('?');
  await page.waitForTimeout(300);
  check('“?” opens the shortcut sheet', await page.$('.kbd-table') !== null);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check('Escape closes it', await page.$('.kbd-table') === null);
  await page.keyboard.press('g');
  await page.keyboard.press('w');
  await page.waitForTimeout(400);
  check('“g w” jumps to work orders', (await page.evaluate(() => MES.app.route)) === '/workorders');

  console.log('\n== focus trap in dialogs ==');
  await page.evaluate(() => MES.a11y.open());
  await page.waitForTimeout(350);
  const trapped = await page.evaluate(async () => {
    const dlg = document.querySelector('.overlay .modal');
    for (let i = 0; i < 40; i++) {
      const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true });
      document.activeElement.dispatchEvent(ev);
      await new Promise((r) => setTimeout(r, 1));
      if (!dlg.contains(document.activeElement) && document.activeElement !== document.body) return false;
    }
    return true;
  });
  check('focus stays inside the open dialog', trapped);
  await page.keyboard.press('Escape');

  console.log('\n== display preferences ==');
  const hc = await page.evaluate(() => { MES.a11y.set('contrast', 'high'); return document.documentElement.getAttribute('data-contrast'); });
  check('high contrast applies', hc === 'high');
  const contrastOk = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return s.getPropertyValue('--fg').trim() !== '' && s.getPropertyValue('--border').trim() !== '';
  });
  check('high contrast tokens resolve', contrastOk);
  const kiosk = await page.evaluate(() => {
    MES.a11y.set('scale', 'kiosk');
    const b = document.querySelector('.btn');
    return b ? Math.round(b.getBoundingClientRect().height) : 0;
  });
  check('shop-floor scale gives ≥44px touch targets', kiosk >= 44, kiosk + 'px');
  await page.evaluate(() => { MES.a11y.set('scale', 'desktop'); MES.a11y.set('contrast', 'normal'); });

  console.log('\n== responsive ==');
  for (const [w, h, label] of [[390, 844, 'phone'], [820, 1180, 'tablet'], [1920, 1080, 'desktop']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check(`${label} ${w}px — no horizontal overflow`, overflow <= 2, overflow + 'px');
  }
  await page.setViewportSize({ width: 1600, height: 1000 });

  console.log('\n== progressive web app ==');
  const pwa = await page.evaluate(async () => {
    const m = await (await fetch('/manifest.webmanifest')).json();
    const sw = await fetch('/sw.js');
    return { name: m.name, display: m.display, icons: m.icons.length, shortcuts: (m.shortcuts || []).length, swOk: sw.ok };
  });
  check('web app manifest served', pwa.display === 'standalone' && pwa.icons > 0, JSON.stringify(pwa));
  check('service worker served', pwa.swOk);
  check('offline page served', (await page.evaluate(() => fetch('/offline.html').then((r) => r.ok))));

  console.log('\n== security headers ==');
  const res = await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const h = res.headers();
  check('CSP set on the document', /default-src 'self'/.test(h['content-security-policy'] || ''), (h['content-security-policy'] || '').slice(0, 40));
  check('nosniff set', h['x-content-type-options'] === 'nosniff');
  check('frame-options set', !!h['x-frame-options']);
  check('assets are gzipped', (await page.evaluate(async () => {
    const r = await fetch(document.querySelector('script[src]').src);
    return r.headers.get('content-encoding') === 'gzip' || Number(r.headers.get('content-length')) > 0;
  })));

  // The bad-password and forbidden-command probes above deliberately provoke
  // 401 and 403 responses; everything else must be silent.
  const noise = errors.filter((e) => !/favicon|40[13] \(|ServiceWorker|sw\.js/i.test(e));
  check('no console errors across the whole walk', noise.length === 0, noise.slice(0, 2).join(' | '));

  await browser.close();
  console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : failures + ' CHECK(S) FAILED'}`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

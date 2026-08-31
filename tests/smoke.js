/* Headless smoke test: loads the built app, walks every route, captures errors. */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');

const ROUTES = process.env.ROUTES ? process.env.ROUTES.split(',') : null;

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message + '\n' + (e.stack||'').split('\n').slice(0,4).join('\n')));

  await page.goto('file://' + path.join(ROOT, 'dist/nxtcell-mes.html'));
  await page.waitForSelector('#app .sidebar', { timeout: 30000 });
  const boot = await page.evaluate(() => window.MES.bootInfo);
  console.log('boot:', JSON.stringify(boot));

  const routes = ROUTES || await page.evaluate(() => Object.keys(window.MES.app.views));
  let bad = 0;
  for (const r of routes) {
    const before = errors.length;
    await page.evaluate((rt) => { window.location.hash = '#' + rt; }, r);
    await page.waitForTimeout(160);
    const info = await page.evaluate(() => {
      const v = document.getElementById('view');
      return { len: v.innerHTML.length, h1: (v.querySelector('h1')||{}).textContent || '', err: /Something went wrong/.test(v.innerHTML) };
    });
    const newErrs = errors.slice(before);
    const status = info.err || newErrs.length ? 'FAIL' : info.len < 400 ? 'THIN' : ' ok ';
    if (status !== ' ok ') bad++;
    console.log(`  ${status} ${r.padEnd(26)} ${String(info.len).padStart(7)}b  ${info.h1}`);
    for (const e of newErrs) console.log('        ' + e.split('\n').join('\n        '));
    if (info.err) {
      const msg = await page.evaluate(() => (document.querySelector('#view pre')||{}).textContent||'');
      console.log('        ' + msg.split('\n').slice(0,6).join('\n        '));
    }
  }
  console.log(`\n${routes.length - bad}/${routes.length} routes clean; ${errors.length} total errors`);
  if (process.env.SHOT) {
    await page.evaluate((rt) => { window.location.hash = '#' + rt; }, process.env.SHOT);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(ROOT, 'dist/shot.png'), fullPage: true });
    console.log('screenshot → dist/shot.png');
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();

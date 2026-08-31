const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'dist/shots');
const routes = (process.env.R || '/,/shopfloor,/quality/spc,/serial/trace,/planning/board').split(',');
const theme = process.env.THEME || 'dark';
const full = process.env.FULL === '1';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const p = await b.newPage({ viewport: { width: 1680, height: 1050 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.join(ROOT, 'dist/nxtcell-mes.html'));
  await p.waitForSelector('#app .sidebar');
  await p.evaluate((t) => { window.MES.app.setTheme(t); }, theme);
  for (const r of routes) {
    await p.evaluate((h) => { window.location.hash = '#' + h; }, r);
    await p.waitForTimeout(600);
    if (process.env.PRE) await p.evaluate(process.env.PRE);
    await p.waitForTimeout(300);
    const name = (r === '/' ? 'home' : r.replace(/^\//, '').replace(/\//g, '-')) + '-' + theme + '.png';
    await p.screenshot({ path: path.join(OUT, name), fullPage: full });
    console.log(name);
  }
  await b.close();
})();

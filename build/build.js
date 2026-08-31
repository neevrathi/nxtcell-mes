#!/usr/bin/env node
/* ==========================================================================
 * Nxtcell MES — bundler
 *   node build/build.js standalone   → dist/nxtcell-mes.html   (single file)
 *   node build/build.js artifact     → dist/nxtcell-mes.artifact.html
 *   node build/build.js server       → server-node/public/*     (hosted app)
 * There is no transpiler and no dependency: the modules are plain browser
 * JavaScript, concatenated in manifest order.
 * ========================================================================== */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/manifest.json'), 'utf8'));
const mode = process.argv[2] || 'artifact';

function read(f) {
  const p = path.join(ROOT, f);
  if (!fs.existsSync(p)) { console.warn('  (missing) ' + f); return ''; }
  return fs.readFileSync(p, 'utf8');
}
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);

const css = manifest.css.map(read).join('\n');
const js = manifest.js.map((f) => `\n/* ===== ${f} ===== */\n` + read(f)).join('\n');

const SPLASH = `
<div id="splash" role="status" aria-live="polite">
  <div class="sp-inner">
    <div class="sp-mark">NX</div>
    <div class="sp-name">Nxtcell MES</div>
    <div class="sp-sub">Manufacturing Execution System</div>
    <div class="sp-track"><i id="splash-bar"></i></div>
    <div class="sp-msg" id="splash-msg">Initialising…</div>
  </div>
</div>
<div id="app"></div>`;

const SPLASH_CSS = `
#splash{position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:var(--bg)}
.sp-inner{text-align:center;width:280px}
.sp-mark{width:52px;height:52px;border-radius:14px;margin:0 auto 14px;background:linear-gradient(140deg,#2563eb,#7c3aed);display:grid;place-items:center;color:#fff;font-weight:700;font-size:19px;letter-spacing:-.04em}
.sp-name{font-size:17px;font-weight:600;letter-spacing:-.02em}
.sp-sub{font-size:12px;color:var(--fg-muted);margin-bottom:20px}
.sp-track{height:3px;border-radius:3px;background:var(--bg-sunken);overflow:hidden}
.sp-track>i{display:block;height:100%;width:5%;background:var(--accent);transition:width .3s ease}
.sp-msg{font-size:11.5px;color:var(--fg-subtle);margin-top:9px}`;

const HEAD = `<title>Nxtcell MES</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="Manufacturing Execution System for Nxtcell Mobility India">`;

function writeOut(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return (Buffer.byteLength(body) / 1024).toFixed(0);
}

/* ------------------------------------------------------------ single file */
if (mode === 'artifact' || mode === 'standalone') {
  let out;
  if (mode === 'artifact') {
    out = `${HEAD}\n<style>\n${css}\n${SPLASH_CSS}\n</style>\n${SPLASH}\n<script>\nwindow.__MES_STANDALONE__ = true;\n${js}\n</script>\n`;
  } else {
    out = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${HEAD}
<meta name="color-scheme" content="dark light">
<style>
${css}
${SPLASH_CSS}
</style>
</head>
<body>
${SPLASH}
<script>
window.__MES_STANDALONE__ = true;
${js}
</script>
</body>
</html>`;
  }
  const outFile = path.join(ROOT, mode === 'artifact' ? 'dist/nxtcell-mes.artifact.html' : 'dist/nxtcell-mes.html');
  console.log(`built ${path.relative(ROOT, outFile)}  ${writeOut(outFile, out)} KB  (${manifest.js.length} modules)`);
  process.exit(0);
}

/* --------------------------------------------------------- hosted server */
if (mode !== 'server') { console.error('unknown mode: ' + mode); process.exit(1); }

const PUB = path.join(ROOT, 'server-node/public');
fs.mkdirSync(PUB, { recursive: true });
for (const f of fs.readdirSync(PUB)) {
  if (/^app\.[0-9a-f]{10}\.(js|css)$/.test(f)) fs.unlinkSync(path.join(PUB, f));
}

const cssBody = css + '\n' + SPLASH_CSS;
const jsBody = js;
const cssName = `app.${hash(cssBody)}.css`;
const jsName = `app.${hash(jsBody)}.js`;
writeOut(path.join(PUB, cssName), cssBody);
writeOut(path.join(PUB, jsName), jsBody);

const ICON = (size, text) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#7c3aed"/></linearGradient></defs>
<rect width="512" height="512" rx="112" fill="url(#g)"/>
<text x="256" y="256" font-family="Inter,Segoe UI,Helvetica,Arial,sans-serif" font-size="210" font-weight="700"
 fill="#fff" text-anchor="middle" dominant-baseline="central" letter-spacing="-8">${text}</text></svg>`;

writeOut(path.join(PUB, 'icon.svg'), ICON(512, 'NX'));
writeOut(path.join(PUB, 'favicon.svg'), ICON(64, 'NX'));

writeOut(path.join(PUB, 'manifest.webmanifest'), JSON.stringify({
  name: 'Nxtcell MES',
  short_name: 'Nxtcell MES',
  description: 'Manufacturing Execution System for Nxtcell Mobility India',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'any',
  background_color: '#0b1017',
  theme_color: '#1d4ed8',
  categories: ['business', 'productivity'],
  icons: [
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' }
  ],
  shortcuts: [
    { name: 'Command centre', url: '/#/' },
    { name: 'Station terminal', url: '/#/terminal' },
    { name: 'Live shop floor', url: '/#/shopfloor' },
    { name: 'Work orders', url: '/#/workorders' }
  ]
}, null, 2));

/* The service worker caches the shell so a tablet that loses Wi-Fi still
   opens the app and shows a clear offline state instead of a browser error.
   API traffic is never cached — stale MES data would be worse than none. */
writeOut(path.join(PUB, 'sw.js'), `/* Nxtcell MES service worker */
const CACHE = 'nxtcell-mes-${hash(cssBody + jsBody)}';
const SHELL = ['/', '/index.html', '/${cssName}', '/${jsName}', '/icon.svg', '/favicon.svg', '/manifest.webmanifest', '/offline.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/ws') return;   // always live
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html').then((r) => r || caches.match('/offline.html'))));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok && /\\.(css|js|svg|webmanifest)$/.test(url.pathname)) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  }).catch(() => caches.match('/offline.html'))));
});
`);

writeOut(path.join(PUB, 'offline.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Nxtcell MES — offline</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1017;color:#e2e8f0;
font:15px/1.6 Inter,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;text-align:center;padding:24px}
.m{width:52px;height:52px;border-radius:14px;margin:0 auto 16px;background:linear-gradient(140deg,#2563eb,#7c3aed);
display:grid;place-items:center;font-weight:700;color:#fff}
h1{font-size:19px;margin:0 0 8px}p{color:#94a3b8;max-width:34ch;margin:0 auto 20px;font-size:13.5px}
button{font:inherit;font-weight:600;background:#1d4ed8;color:#fff;border:0;border-radius:7px;padding:10px 18px;cursor:pointer}
</style></head>
<body><div><div class="m">NX</div><h1>You are offline</h1>
<p>Nxtcell MES needs the plant server to show live production data. Reconnect and try again — nothing you had entered has been lost.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`);

writeOut(path.join(PUB, 'robots.txt'), 'User-agent: *\nDisallow: /\n');

const indexHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
${HEAD}
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#1d4ed8">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Nxtcell MES">
<meta name="mobile-web-app-capable" content="yes">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.svg">
<link rel="preload" href="/${jsName}" as="script">
<link rel="stylesheet" href="/${cssName}">
</head>
<body>
${SPLASH}
<noscript><div style="padding:40px;font-family:system-ui;text-align:center">
  <h1>JavaScript is required</h1>
  <p>Nxtcell MES runs its production model in the browser. Enable JavaScript to continue.</p>
</div></noscript>
<script src="/${jsName}"></script>
</body>
</html>`;
writeOut(path.join(PUB, 'index.html'), indexHtml);

console.log(`built server-node/public/  (${manifest.js.length} modules)`);
console.log(`  index.html   ${(Buffer.byteLength(indexHtml) / 1024).toFixed(1)} KB`);
console.log(`  ${cssName}   ${(Buffer.byteLength(cssBody) / 1024).toFixed(0)} KB`);
console.log(`  ${jsName}   ${(Buffer.byteLength(jsBody) / 1024).toFixed(0)} KB`);

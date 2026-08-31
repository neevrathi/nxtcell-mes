/* Node harness: loads the browser bundle files into a sandboxed global. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/manifest.json'), 'utf8'));

function makeSandbox() {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const sandbox = {
    console, localStorage,
    setTimeout, clearTimeout, setInterval, clearInterval,
    navigator: { clipboard: null },
    document: {
      createElement: () => ({ style: {}, appendChild(){}, setAttribute(){}, addEventListener(){}, querySelector: () => null, querySelectorAll: () => [] }),
      body: { appendChild(){}, removeChild(){} },
      documentElement: { setAttribute(){}, getAttribute: () => null },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener(){}, readyState: 'complete'
    },
    URL: { createObjectURL: () => 'blob:x', revokeObjectURL(){} },
    Blob: function () {},
    location: { hash: '' },
    requestAnimationFrame: (f) => setTimeout(f, 0)
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  return vm.createContext(sandbox);
}

function load(ctx, files) {
  for (const f of files) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    const code = fs.readFileSync(p, 'utf8');
    try { vm.runInContext(code, ctx, { filename: f }); }
    catch (e) { console.error('FAILED loading ' + f + ':\n', e.stack); throw e; }
  }
}

module.exports = { makeSandbox, load, manifest, ROOT };

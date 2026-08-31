/* ==========================================================================
 * Push this repository to GitHub, wire the deployment secrets and kick off
 * the Render provisioning workflow — then watch it until a URL comes back.
 *
 *   GITHUB_TOKEN=ghp_… RENDER_API_KEY=rnd_… node tools/publish-to-github.mjs
 *
 * Optional:
 *   REPO_NAME=nxtcell-mes  VISIBILITY=public  REGION=singapore
 *   DEMO_LOGINS=false      BOOTSTRAP_PASSWORD=…   WAIT=true
 * ========================================================================== */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import sodiumLib from 'libsodium-wrappers';

const TOKEN = process.env.GITHUB_TOKEN;
const RENDER_KEY = process.env.RENDER_API_KEY || '';
if (!TOKEN) { console.error('GITHUB_TOKEN is required.'); process.exit(1); }

const REPO_NAME = process.env.REPO_NAME || 'nxtcell-mes';
const PRIVATE = String(process.env.VISIBILITY || 'public') !== 'public';
const REGION = process.env.REGION || 'singapore';
const DEMO = String(process.env.DEMO_LOGINS || 'false') === 'true';
const BOOTSTRAP = process.env.BOOTSTRAP_PASSWORD ||
  'Nxtcell' + crypto.randomInt(1000, 9999) + '!' + crypto.randomBytes(3).toString('hex');
const WAIT = String(process.env.WAIT || 'true') === 'true';

const sh = (cmd, args, opts) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(method, path, body) {
  const res = await fetch('https://api.github.com' + path, {
    method,
    headers: {
      authorization: 'Bearer ' + TOKEN,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'nxtcell-mes-setup',
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) {
    const e = new Error(`${method} ${path} → ${res.status}: ${(json && json.message) || text.slice(0, 300)}`);
    e.status = res.status; e.body = json;
    throw e;
  }
  return json;
}

/* ------------------------------------------------------------- identity -- */
const me = await gh('GET', '/user');
console.log(`GitHub user: ${me.login}`);

/* ----------------------------------------------------------------- repo -- */
let repo;
try {
  repo = await gh('GET', `/repos/${me.login}/${REPO_NAME}`);
  console.log(`reusing repository ${repo.full_name}`);
} catch (e) {
  if (e.status !== 404) throw e;
  repo = await gh('POST', '/user/repos', {
    name: REPO_NAME,
    private: PRIVATE,
    description: 'Nxtcell Mobility India — Manufacturing Execution System. Multi-user, event-sourced, deterministic.',
    has_issues: true, has_wiki: false, has_projects: false,
    auto_init: false
  });
  console.log(`created repository ${repo.full_name} (${PRIVATE ? 'private' : 'public'})`);
}

/* ----------------------------------------------------------------- push -- */
const remote = `https://x-access-token:${TOKEN}@github.com/${repo.full_name}.git`;
try { sh('git', ['remote', 'remove', 'origin']); } catch { /* no remote yet */ }
sh('git', ['remote', 'add', 'origin', remote]);
try { sh('git', ['branch', '-M', 'main']); } catch { /* already main */ }
console.log('pushing …');
try {
  console.log(sh('git', ['push', '-u', 'origin', 'main', '--force']));
} catch (e) {
  console.log((e.stderr || e.stdout || String(e)).replace(new RegExp(TOKEN, 'g'), '***'));
}
sh('git', ['remote', 'set-url', 'origin', `https://github.com/${repo.full_name}.git`]);
console.log(`pushed → https://github.com/${repo.full_name}`);

/* -------------------------------------------------------------- secrets -- */
await sodiumLib.ready;
const sodium = sodiumLib;
const pk = await gh('GET', `/repos/${repo.full_name}/actions/secrets/public-key`);

async function putSecret(name, value) {
  if (!value) return false;
  const sealed = sodium.crypto_box_seal(
    sodium.from_string(value),
    sodium.from_base64(pk.key, sodium.base64_variants.ORIGINAL)
  );
  await gh('PUT', `/repos/${repo.full_name}/actions/secrets/${name}`, {
    encrypted_value: sodium.to_base64(sealed, sodium.base64_variants.ORIGINAL),
    key_id: pk.key_id
  });
  console.log(`secret ${name} set`);
  return true;
}

const haveRender = await putSecret('RENDER_API_KEY', RENDER_KEY);
await putSecret('BOOTSTRAP_PASSWORD', BOOTSTRAP);

if (!haveRender) {
  console.log('\nNo RENDER_API_KEY supplied — the repository is up, but nothing was deployed.');
  console.log(`Add the key at https://github.com/${repo.full_name}/settings/secrets/actions and re-run,`);
  console.log('or use Render → New → Blueprint and pick the repository.');
  process.exit(0);
}

/* ------------------------------------------------------------- dispatch -- */
const before = await gh('GET', `/repos/${repo.full_name}/actions/runs?per_page=1`).catch(() => ({ workflow_runs: [] }));
const lastId = before.workflow_runs?.[0]?.id || 0;

console.log('dispatching the provisioning workflow …');
for (let attempt = 0; attempt < 12; attempt++) {
  try {
    await gh('POST', `/repos/${repo.full_name}/actions/workflows/provision-render.yml/dispatches`, {
      ref: 'main',
      inputs: {
        service_name: REPO_NAME,
        region: REGION,
        database: 'true',
        demo_logins: String(DEMO)
      }
    });
    break;
  } catch (e) {
    // GitHub needs a moment to register a workflow file that has just landed.
    if (attempt === 11) throw e;
    process.stdout.write('.');
    await sleep(5000);
  }
}
console.log('\ndispatched');

if (!WAIT) process.exit(0);

/* ---------------------------------------------------------------- watch -- */
let run = null;
for (let i = 0; i < 24 && !run; i++) {
  await sleep(5000);
  const runs = await gh('GET', `/repos/${repo.full_name}/actions/runs?per_page=5`);
  run = (runs.workflow_runs || []).find((r) => r.id !== lastId && r.name === 'Provision Render');
}
if (!run) { console.error('The workflow did not start. Check the Actions tab.'); process.exit(1); }
console.log(`run: ${run.html_url}`);

let status = '';
for (let i = 0; i < 180; i++) {          // up to 30 minutes
  await sleep(10000);
  const r = await gh('GET', `/repos/${repo.full_name}/actions/runs/${run.id}`);
  if (r.status !== status) { status = r.status; console.log(`  ${status}${r.conclusion ? ' · ' + r.conclusion : ''}`); }
  if (r.status === 'completed') {
    const jobs = await gh('GET', `/repos/${repo.full_name}/actions/runs/${run.id}/jobs`);
    console.log('\n--- job steps ---');
    for (const j of jobs.jobs) for (const s of j.steps || []) console.log(`  ${s.conclusion === 'success' ? 'ok  ' : s.conclusion + ' '} ${s.name}`);
    console.log('\nBootstrap password for USR-001:', BOOTSTRAP);
    console.log('Run log:', run.html_url);
    process.exit(r.conclusion === 'success' ? 0 : 1);
  }
}
console.error('Timed out watching the run:', run.html_url);
process.exit(1);

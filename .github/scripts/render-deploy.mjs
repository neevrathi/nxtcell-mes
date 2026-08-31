/* ==========================================================================
 * Provision the Nxtcell MES service on Render and deploy it.
 * Find-or-create throughout, so re-running is a redeploy rather than a mess.
 * ========================================================================== */
import { appendFileSync } from 'node:fs';
import crypto from 'node:crypto';

const KEY = process.env.RENDER_API_KEY;
if (!KEY) { console.error('RENDER_API_KEY is not set on this repository.'); process.exit(1); }

const NAME = process.env.SERVICE_NAME || 'nxtcell-mes';
const REGION = process.env.REGION || 'singapore';
const WANT_DB = String(process.env.WANT_DB) === 'true';
const DEMO = String(process.env.DEMO) === 'true';
const REPO = process.env.REPO_URL;
const BRANCH = process.env.BRANCH || 'main';
const API = 'https://api.render.com/v1';

const out = (k, v) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: {
      authorization: 'Bearer ' + KEY,
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!res.ok) {
    const err = new Error(`${method} ${path} → ${res.status} ${text.slice(0, 500)}`);
    err.status = res.status; err.body = json;
    throw err;
  }
  return json;
}

/* --------------------------------------------------------------- owner --- */
const owners = await api('GET', '/owners?limit=20');
console.log('owners payload:', JSON.stringify(owners).slice(0, 400));
const ownerId = owners[0]?.owner?.id;
if (!ownerId) { console.error('No Render owner is visible to this API key.'); process.exit(1); }
console.log(`owner ${owners[0].owner.name} (${ownerId})`);

/* ------------------------------------------------------------ database --- */
let databaseUrl = '';
let dbLabel = 'SQLite on the instance disk (ephemeral on the free plan)';

if (WANT_DB) {
  // A managed database is preferred but never fatal: without one the server
  // falls back to SQLite, which still runs — it just does not survive a
  // restart on an ephemeral free disk.
  try {
    const dbName = NAME + '-db';
    let db = (await api('GET', `/postgres?name=${encodeURIComponent(dbName)}&limit=20`))
      .map((r) => r.postgres).find((p) => p && p.name === dbName);

    if (!db) {
      console.log(`creating PostgreSQL "${dbName}" …`);
      // Plan names have changed over time; try the free tier, then the
      // cheapest paid-equivalent names Render currently accepts.
      let created = null, lastErr = null;
      for (const plan of ['free', 'basic_256mb', 'starter']) {
        try {
          created = await api('POST', '/postgres', {
            name: dbName, ownerId, region: REGION, plan,
            version: '16', databaseName: 'mes', databaseUser: 'mes'
          });
          console.log(`  created on plan "${plan}"`);
          break;
        } catch (e) {
          lastErr = e;
          console.log(`  plan "${plan}" refused: ${e.message.slice(0, 200)}`);
        }
      }
      if (!created) throw lastErr || new Error('no database plan was accepted');
      db = created;
    } else {
      console.log(`reusing PostgreSQL "${dbName}" (${db.id})`);
    }

    // Wait for it to accept connections before handing the URL to the service.
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const cur = await api('GET', `/postgres/${db.id}`);
      const st = cur.status || (cur.postgres && cur.postgres.status);
      if (st === 'available') { ready = true; break; }
      if (i === 0) console.log(`waiting for the database (status ${st}) …`);
      await sleep(6000);
    }
    if (!ready) console.log('database did not report available in time — continuing anyway');

    const conn = await api('GET', `/postgres/${db.id}/connection-info`);
    // The service runs inside Render, so the internal address is the right
    // one: it stays on the private network, needs no TLS handshake, and is
    // not subject to the external connection limits that were dropping us.
    databaseUrl = conn.internalConnectionString || conn.externalConnectionString || '';
    console.log(`  using the ${conn.internalConnectionString ? 'internal' : 'external'} connection string`);
    dbLabel = databaseUrl ? `Render PostgreSQL \`${dbName}\`` : 'created, but no connection string was returned';
    console.log(databaseUrl ? 'database ready' : 'WARNING: no connection string returned');
  } catch (e) {
    console.log(`\nCould not provision a managed database: ${e.message}`);
    console.log('Falling back to SQLite. Add a DATABASE_URL (Neon, Supabase, or a Render');
    console.log('database created by hand) in the Render dashboard for durable state.\n');
    databaseUrl = '';
    dbLabel = 'SQLite fallback — no managed database was created';
  }
}

/* ------------------------------------------------------------- service --- */
const envVars = [
  { key: 'NODE_ENV', value: 'production' },
  { key: 'NODE_VERSION', value: '22.11.0' },
  { key: 'SESSION_SECRET', value: crypto.randomBytes(32).toString('hex') },
  { key: 'BOOTSTRAP_PASSWORD', value: process.env.BOOTSTRAP_PASSWORD || crypto.randomBytes(9).toString('base64url') + 'Aa1' },
  { key: 'DEMO_PASSWORD', value: crypto.randomBytes(9).toString('base64url') + 'Aa1' },
  { key: 'ALLOW_DEMO_LOGIN', value: DEMO ? 'true' : 'false' },
  { key: 'WORLD_SEED', value: '20260827' },
  { key: 'TRUST_PROXY', value: 'true' },
  { key: 'LOG_LEVEL', value: 'info' }
];
if (databaseUrl) envVars.push({ key: 'DATABASE_URL', value: databaseUrl });

const found = await api('GET', `/services?name=${encodeURIComponent(NAME)}&limit=20`);
console.log(`existing services matching "${NAME}": ${found.length}`);
let service = found.map((r) => r.service).find((s) => s && s.name === NAME);

if (!service) {
  console.log(`creating web service "${NAME}" …`);
  service = await api('POST', '/services', {
    type: 'web_service',
    name: NAME,
    ownerId,
    repo: REPO,
    branch: BRANCH,
    autoDeploy: 'yes',
    rootDir: '',
    envVars,
    serviceDetails: {
      env: 'node',
      region: REGION,
      plan: 'free',
      healthCheckPath: '/api/health',
      envSpecificDetails: {
        buildCommand: 'npm install --omit=dev && node build/build.js server',
        startCommand: 'node server-node/src/index.js'
      }
    }
  });
  service = service.service || service;
} else {
  console.log(`reusing service "${NAME}" (${service.id}) — updating environment`);
  // Keep the existing SESSION_SECRET so live sessions survive a redeploy.
  const existing = await api('GET', `/services/${service.id}/env-vars?limit=50`);
  const keep = new Map(existing.map((r) => [r.envVar.key, r.envVar.value]));
  for (const v of envVars) {
    if (['SESSION_SECRET', 'BOOTSTRAP_PASSWORD', 'DEMO_PASSWORD'].includes(v.key) && keep.has(v.key)) {
      v.value = keep.get(v.key);
    }
  }
  await api('PUT', `/services/${service.id}/env-vars`, envVars);
}

const serviceId = service.id;
out('service_id', serviceId);
out('database', dbLabel);
console.log(`service ${serviceId}`);

/* -------------------------------------------------------------- deploy --- */
console.log('triggering a deploy …');
const deploy = await api('POST', `/services/${serviceId}/deploys`, { clearCache: 'do_not_clear' });
const deployId = (deploy.deploy || deploy).id;

let status = 'created';
for (let i = 0; i < 100; i++) {           // up to ~17 minutes
  await sleep(10000);
  const d = await api('GET', `/services/${serviceId}/deploys/${deployId}`);
  const cur = (d.deploy || d).status;
  if (cur !== status) { status = cur; console.log(`  deploy: ${status}`); }
  if (['live', 'build_failed', 'update_failed', 'canceled', 'pre_deploy_failed'].includes(status)) break;
}

const detail = await api('GET', `/services/${serviceId}`);
const url = (detail.service || detail).serviceDetails?.url || '';
out('url', url);

if (status !== 'live') {
  console.error(`Deploy finished with status "${status}". Open the Render dashboard for the build log.`);
  out('health', 'deploy ' + status);
  process.exit(1);
}

/* -------------------------------------------------------------- verify --- */
console.log(`live at ${url} — waiting for the health check …`);
let health = 'unreachable';
for (let i = 0; i < 30; i++) {
  try {
    const res = await fetch(url + '/api/health', { signal: AbortSignal.timeout(20000) });
    if (res.ok) {
      const h = await res.json();
      health = `ok · ${h.rows.toLocaleString()} records · ${h.driver} · v${h.version}`;
      console.log('health:', JSON.stringify(h));
      break;
    }
  } catch { /* the free instance may still be waking */ }
  await sleep(8000);
}
out('health', health);

console.log('\n=========================================================');
console.log(` Nxtcell MES is live`);
console.log(` URL       ${url}`);
console.log(` Sign in   USR-001`);
console.log(` Password  set in the BOOTSTRAP_PASSWORD environment variable`);
console.log(` Database  ${dbLabel}`);
console.log('=========================================================\n');
if (health === 'unreachable') {
  console.error('The service deployed but did not answer the health check in time.');
  process.exit(1);
}

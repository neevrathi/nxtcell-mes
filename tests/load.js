/* Load probe: many signed-in users issuing commands at once. Measures command
   latency and confirms the journal ends up with exactly what was accepted. */
const BASE = process.env.BASE || 'http://localhost:8099';
const PW = process.env.DEMO_PASSWORD || 'Nxtcell@2026';
const USERS = Number(process.env.USERS || 12);
const PER_USER = Number(process.env.PER_USER || 25);

const j = async (m, p, body, token) => {
  const res = await fetch(BASE + p, {
    method: m,
    headers: Object.assign({ 'content-type': 'application/json' }, token ? { authorization: 'Bearer ' + token } : {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};

const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;

(async () => {
  const health0 = (await j('GET', '/api/health')).body;
  const dir = (await j('GET', '/api/directory')).body;
  const writers = dir.users.filter((u) => ['SYS_ADMIN', 'PLANT_MANAGER', 'SUPERVISOR', 'PLANNER'].includes(u.role));
  console.log(`base ${BASE} · starting seq ${health0.seq} · ${writers.length} writer roles available`);

  // Resolve a real line so the supervisor commands are valid.
  const sessions = [];
  for (let i = 0; i < USERS; i++) {
    const u = writers[i % writers.length];
    const r = await j('POST', '/api/auth/login', { userId: u.id, password: PW });
    if (r.status !== 200) { console.error('login failed', u.id, r.status, r.body); process.exit(1); }
    sessions.push({ id: u.id, role: u.role, token: r.body.token });
  }
  const lines = (await j('GET', '/api/v1/data/lines?limit=1', undefined, sessions[0].token)).body.rows || [];
  const lineId = lines.length ? lines[0].id : null;
  console.log(`${sessions.length} sessions established · line ${lineId}`);

  const lat = [], accepted = [], rejected = [];
  const t0 = Date.now();
  await Promise.all(sessions.map(async (s, si) => {
    for (let k = 0; k < PER_USER; k++) {
      const t = Date.now();
      const env = s.role === 'SUPERVISOR'
        ? { n: 'andon.raise', p: { lineId, kind: 'MATERIAL', note: `load ${si}-${k}` }, t, cid: `L${si}-${k}` }
        : { n: 'wo.create', p: { itemCode: 'FG-ALC-A62', qty: 100 + k }, t, cid: `L${si}-${k}` };
      const r = await j('POST', '/api/commands', env, s.token);
      lat.push(Date.now() - t);
      (r.body.ok ? accepted : rejected).push(r.body);
    }
  }));
  const ms = Date.now() - t0;

  const health1 = (await j('GET', '/api/health')).body;
  const stats = (await j('GET', '/api/stats', undefined, sessions[0].token)).body;

  console.log(`
  users                 ${USERS}
  commands issued       ${USERS * PER_USER}
  accepted              ${accepted.length}
  rejected              ${rejected.length}${rejected.length ? '  e.g. ' + (rejected[0].code + ': ' + rejected[0].message) : ''}
  wall clock            ${(ms / 1000).toFixed(2)} s
  throughput            ${(accepted.length / (ms / 1000)).toFixed(1)} commands/s
  latency p50 / p95     ${pct(lat, 0.5)} ms / ${pct(lat, 0.95)} ms
  latency max           ${Math.max(...lat)} ms
  server seq            ${health0.seq} → ${health1.seq}  (Δ ${health1.seq - health0.seq})
  journal rows          ${stats.journalEntries}
  server memory         ${stats.memoryMB} MB
  records held          ${stats.rows.toLocaleString()}`);

  const seqOk = health1.seq - health0.seq === accepted.length;
  const dupes = new Set(accepted.map((a) => a.seq)).size === accepted.length;
  console.log(`
  ${seqOk ? 'PASS' : 'FAIL'}  every accepted command took exactly one sequence slot
  ${dupes ? 'PASS' : 'FAIL'}  no sequence number was issued twice`);
  process.exit(seqOk && dupes ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });

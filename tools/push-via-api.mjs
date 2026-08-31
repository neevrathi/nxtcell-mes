/* ==========================================================================
 * Push the working tree to GitHub through the Git Data API.
 * Used when the environment's git proxy will not carry an HTTPS push:
 * blobs → tree → commit → ref, which is exactly what `git push` does, only
 * over the REST API this sandbox is allowed to reach.
 * ========================================================================== */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const TOKEN = process.env.GITHUB_TOKEN;
const SLUG = process.env.REPO_SLUG;
const BRANCH = process.env.BRANCH || 'main';
const MESSAGE = process.env.MESSAGE || 'Nxtcell MES — multi-user server, admin console, accessibility, deployment';
if (!TOKEN || !SLUG) { console.error('GITHUB_TOKEN and REPO_SLUG are required.'); process.exit(1); }

async function gh(method, path, body) {
  for (let attempt = 0; attempt < 4; attempt++) {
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
    if (res.ok) return json;
    // Secondary rate limits and transient 5xx are worth one more try.
    if ((res.status === 403 && /rate limit|secondary/i.test(text)) || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      continue;
    }
    const e = new Error(`${method} ${path} → ${res.status}: ${(json && json.message) || text.slice(0, 300)}`);
    e.status = res.status; e.body = json;
    throw e;
  }
  throw new Error(`${method} ${path} kept failing`);
}

/* ------------------------------------------------ files, straight from git */
const listed = execFileSync('git', ['ls-files', '-s'], { encoding: 'utf8' }).trim().split('\n');
const files = listed.map((line) => {
  const [meta, path] = line.split('\t');
  const mode = meta.split(' ')[0];
  return { path, mode: mode === '100755' ? '100755' : '100644' };
});
console.log(`${files.length} tracked files`);

/* A brand-new repository has no git objects at all, and the blob endpoint
   refuses to work on one. The Contents API does, so seed a first commit. */
try {
  await gh('GET', `/repos/${SLUG}/git/ref/heads/${BRANCH}`);
} catch (e) {
  if (e.status !== 404 && e.status !== 409) throw e;
  console.log('repository is empty — seeding the first commit');
  await gh('PUT', `/repos/${SLUG}/contents/README.md`, {
    message: 'Initial commit',
    content: Buffer.from(readFileSync('README.md')).toString('base64'),
    branch: BRANCH
  });
}

/* ----------------------------------------------------------------- blobs */
const tree = [];
let done = 0;
for (const f of files) {
  const content = readFileSync(f.path);
  const blob = await gh('POST', `/repos/${SLUG}/git/blobs`, {
    content: content.toString('base64'),
    encoding: 'base64'
  });
  tree.push({ path: f.path, mode: f.mode, type: 'blob', sha: blob.sha });
  done++;
  if (done % 25 === 0 || done === files.length) console.log(`  blobs ${done}/${files.length}`);
}

/* ------------------------------------------------------ tree, commit, ref */
console.log('creating tree …');
const treeObj = await gh('POST', `/repos/${SLUG}/git/trees`, { tree });

let parents = [];
try {
  const ref = await gh('GET', `/repos/${SLUG}/git/ref/heads/${BRANCH}`);
  parents = [ref.object.sha];
  console.log(`branch ${BRANCH} exists at ${ref.object.sha.slice(0, 7)} — committing on top`);
} catch (e) {
  if (e.status !== 404 && e.status !== 409) throw e;
  console.log(`branch ${BRANCH} does not exist yet — creating it`);
}

const commit = await gh('POST', `/repos/${SLUG}/git/commits`, {
  message: MESSAGE,
  tree: treeObj.sha,
  parents
});
console.log(`commit ${commit.sha.slice(0, 7)}`);

if (parents.length) {
  await gh('PATCH', `/repos/${SLUG}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: true });
} else {
  await gh('POST', `/repos/${SLUG}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha });
}
console.log(`\npushed → https://github.com/${SLUG}/tree/${BRANCH}`);

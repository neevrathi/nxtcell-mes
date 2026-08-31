/* ==========================================================================
 * Nxtcell MES server — http.js
 * Minimal router, body parsing, static file serving and security headers.
 * ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const config = require('./config');
const log = require('./log');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8', '.csv': 'text/csv; charset=utf-8'
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=()',
  'cross-origin-opener-policy': 'same-origin'
};

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

/* --------------------------------------------------------------- router -- */
class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handler) {
    const keys = [];
    const rx = new RegExp('^' + pattern.replace(/\/:([A-Za-z0-9_]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '$');
    this.routes.push({ method, rx, keys, handler, pattern });
    return this;
  }
  get(p, h) { return this.add('GET', p, h); }
  post(p, h) { return this.add('POST', p, h); }
  patch(p, h) { return this.add('PATCH', p, h); }
  put(p, h) { return this.add('PUT', p, h); }
  delete(p, h) { return this.add('DELETE', p, h); }
  match(method, pathname) {
    let methodMismatch = false;
    for (const r of this.routes) {
      const m = r.rx.exec(pathname);
      if (!m) continue;
      if (r.method !== method) { methodMismatch = true; continue; }
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { handler: r.handler, params };
    }
    return methodMismatch ? { methodMismatch: true } : null;
  }
}

/* ---------------------------------------------------------------- utils -- */
function send(res, status, body, headers) {
  if (res.writableEnded) return;
  const h = Object.assign({}, SECURITY_HEADERS, headers || {});
  res.writeHead(status, h);
  res.end(body);
}

function json(res, status, obj, headers) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  send(res, status, body, Object.assign({
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store'
  }, headers || {}));
}

function fail(res, status, code, message, extra) {
  json(res, status, Object.assign({ error: code || 'ERROR', message: message || 'Request failed' }, extra || {}));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > (limit || config.maxBodyBytes)) {
        reject(Object.assign(new Error('Payload too large'), { status: 413, code: 'TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req, limit) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); }
  catch (e) { throw Object.assign(new Error('Body is not valid JSON'), { status: 400, code: 'BAD_JSON' }); }
}

/* ---------------------------------------------------------------- static -- */
const fileCache = new Map();
const COMPRESSIBLE = /\.(html|js|css|json|svg|txt|webmanifest|csv|map)$/;

function serveStatic(req, res, urlPath, dir) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel.endsWith('/')) rel += 'index.html';
  const full = path.normalize(path.join(dir, rel));
  if (!full.startsWith(path.normalize(dir))) { fail(res, 403, 'FORBIDDEN', 'Path traversal blocked'); return true; }
  let stat;
  try { stat = fs.statSync(full); } catch (e) { return false; }
  if (!stat.isFile()) return false;

  const ext = path.extname(full).toLowerCase();
  const key = full + ':' + stat.mtimeMs + ':' + stat.size;
  let entry = fileCache.get(key);
  if (!entry) {
    const raw = fs.readFileSync(full);
    entry = {
      raw,
      gz: COMPRESSIBLE.test(full) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null,
      etag: '"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 24) + '"',
      type: MIME[ext] || 'application/octet-stream'
    };
    if (fileCache.size > 300) fileCache.clear();
    fileCache.set(key, entry);
  }

  if (req.headers['if-none-match'] === entry.etag) { send(res, 304, ''); return true; }

  const immutable = /\.[0-9a-f]{8,}\.(js|css)$/.test(full);
  const cache = ext === '.html' || rel === '/sw.js'
    ? 'no-cache'
    : immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';

  const headers = {
    'content-type': entry.type,
    'etag': entry.etag,
    'cache-control': cache,
    'last-modified': new Date(stat.mtimeMs).toUTCString()
  };
  if (ext === '.html') headers['content-security-policy'] = CSP;

  const acceptsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (entry.gz && acceptsGzip) {
    headers['content-encoding'] = 'gzip';
    headers['vary'] = 'accept-encoding';
    headers['content-length'] = entry.gz.length;
    send(res, 200, req.method === 'HEAD' ? '' : entry.gz, headers);
  } else {
    headers['content-length'] = entry.raw.length;
    send(res, 200, req.method === 'HEAD' ? '' : entry.raw, headers);
  }
  return true;
}

function bearer(req) {
  const h = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m) return m[1].trim();
  if (req.headers['x-mes-token']) return String(req.headers['x-mes-token']).trim();
  return null;
}

function cors(req, res) {
  if (!config.corsOrigin) return false;
  const origin = req.headers.origin;
  const allowed = config.corsOrigin === '*' ? origin : config.corsOrigin.split(',').map((s) => s.trim());
  const ok = config.corsOrigin === '*' || (origin && allowed.indexOf(origin) >= 0);
  if (ok && origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('vary', 'origin');
    res.setHeader('access-control-allow-headers', 'authorization, content-type, x-mes-token');
    res.setHeader('access-control-allow-methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
  }
  if (req.method === 'OPTIONS') { send(res, 204, ''); return true; }
  return false;
}

module.exports = { Router, send, json, fail, readBody, readJson, serveStatic, bearer, cors, MIME, CSP, SECURITY_HEADERS };

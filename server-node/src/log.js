/* Structured, single-line logging. Cheap enough to leave on in production. */
'use strict';
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const min = LEVELS[process.env.LOG_LEVEL] || LEVELS.info;

function emit(level, msg, fields) {
  if (LEVELS[level] < min) return;
  const rec = Object.assign({ ts: new Date().toISOString(), level, msg }, fields || {});
  const line = Object.entries(rec)
    .map(([k, v]) => `${k}=${typeof v === 'string' && /[\s"]/.test(v) ? JSON.stringify(v) : v}`)
    .join(' ');
  (level === 'error' || level === 'warn' ? process.stderr : process.stdout).write(line + '\n');
}

module.exports = {
  debug: (m, f) => emit('debug', m, f),
  info: (m, f) => emit('info', m, f),
  warn: (m, f) => emit('warn', m, f),
  error: (m, f) => emit('error', m, f)
};

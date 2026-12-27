// What lets a shift survive a night: telling a lost connection from a real failure, how long to wait before the next
// try, and whether Claude can be reached at all. Pure apart from `reachable`.
const net = require('net');

// What Claude Code (or Node under it) says when the network or the service was the problem, not the work.
const TROUBLE_RE = new RegExp([
  "could(?:n't| not) (?:reach|connect)", 'still loading your organization', 'connection (?:error|refused|reset|closed|timed out|lost)', 'unable to connect', 'network (?:error|connection|is unreachable)',
  'fetch failed', 'socket hang up', 'request timed out', 'ECONN(?:REFUSED|RESET|ABORTED)', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH',
  'API Error:? \\(?5\\d\\d', 'overloaded', 'internal server error', 'service unavailable',
].join('|'), 'i');
const isConnectionTrouble = (text) => TROUBLE_RE.test(String(text || ''));

// Tries after a lost connection: 1, 2, 5, 10, then every 15 minutes. Waiting while offline costs no try (index.js).
const STEPS_MIN = [1, 2, 5, 10, 15];
const retryDelay = (attempt, unit = 60000) => STEPS_MIN[Math.min(Math.max(0, attempt), STEPS_MIN.length - 1)] * unit;

// Where Claude Code connects: the proxy or gateway when one is set, else the API. 'off' skips the check (tests).
function target(env = process.env) {
  if (env.FACTORY_ONLINE_HOST === 'off') return null;
  const at = env.FACTORY_ONLINE_HOST || env.HTTPS_PROXY || env.https_proxy || env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(at) ? at : `http://${at}`);
    return { host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80) };
  } catch { return null; }
}
// Can a connection be opened? Nothing is sent.
function reachable(env = process.env, timeout = 5000) {
  const t = target(env);
  if (!t) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = net.connect(t);
    const end = (ok) => { clearTimeout(timer); s.destroy(); resolve(ok); };
    const timer = setTimeout(() => end(false), timeout);
    s.once('connect', () => end(true));
    s.once('error', () => end(false));
  });
}

// Shifts the server left in the middle of their work (a restart, a crash, a flat battery): the ones to carry on by
// themselves. A shift that had finished and only waited for an order is not one of them, nor is an old one.
const RESTART_MAX_AGE = 24 * 3600e3;
const RESTART_MAX = 3; // restarts in a row without one finished turn
function cutOff(jobs, schedule, lastSeen, now = Date.now()) {
  const planned = new Set(schedule.map((s) => s.jobId));
  return jobs.filter((j) => j.status === 'running' && !j.demo && j.autoResume !== false && !planned.has(j.id)
    && (j.sessionId || j.resumeFrom) && (j.restarts || 0) < RESTART_MAX && now - lastSeen(j) < RESTART_MAX_AGE);
}

// A clock (ms) that stands still while the computer sleeps, so a night's sleep is not taken for a shift's silence. It has to be
// read at least once per `beat`; a longer gap between two readings was sleep. A clock that was set back counts as no time.
function awakeClock(beat = 60000, now = Date.now) {
  let last = now(), asleep = 0;
  return () => {
    const t = now(), gap = t - last;
    last = t;
    if (gap < 0 || gap > 2 * beat) asleep += gap;
    return t - asleep;
  };
}

module.exports = { awakeClock, isConnectionTrouble, retryDelay, target, reachable, cutOff, RESTART_MAX, RESTART_MAX_AGE };

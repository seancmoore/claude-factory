#!/usr/bin/env node
// Starts the Lotlworks server and opens it in your browser.
//   lotlworks [--port 8795] [--no-open]

const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const { endLeftovers } = require('../server/leftovers');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
if (portIdx !== -1 && args[portIdx + 1]) process.env.FACTORY_PORT = args[portIdx + 1];
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: lotlworks [--port 8795] [--no-open]\n\nEnv: FACTORY_PORT, FACTORY_WORKSPACE (default working folder), FACTORY_DATA (where shifts are saved), CLAUDE_BIN (path to the claude binary)');
  process.exit(0);
}

// The server is a process of its own, so that it can hand over to a new version of itself (POST /api/restart): it asks for the
// new one ({ start }), waits until that answers, and ends with RESTART_CODE (server/index.js). The new one does nothing until
// the old one (FACTORY_AFTER) has ended; if it does not come up, the old one is still there and carries on.
const RESTART_CODE = 85;
// A server that ran into an error of its own (CRASH_CODE), or that the system ended for want of memory or worse, is started
// again, or the orders would rest until somebody looks. Not one that was closed or ended from outside, and not for ever: each
// time cuts work off that has been paid for.
const CRASH_CODE = 70, WAIT_MS = 2000, LIMITS = [[3, 30 * 60000, 'half an hour'], [10, 24 * 3600000, 'a day']];
const BAD_SIGNALS = ['SIGABRT', 'SIGSEGV', 'SIGBUS', 'SIGILL', 'SIGTRAP', 'SIGFPE'];
const crashed = (code, signal) => BAD_SIGNALS.includes(signal) || code === CRASH_CODE || code === 134 || (code >= 0xC0000005 && code < 0xFFFFFFFF && code !== 0xC000013A); // (the last one is Ctrl+C)
// Started from the shortcut nobody sees what is printed: it is kept beside the shifts too.
const LOG = path.join(process.env.FACTORY_DATA || path.join(__dirname, '../data'), 'crash.log');
function say(text) { console.error(text); try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${text}\n`); } catch { /* printed at least */ } }
let crashes = [], closing = false;
let server = null, opened = args.includes('--no-open');
// The server failed: end what it left, then start another one, unless that happens too often.
function again(why, code, sessions = []) {
  const now = Date.now(), clear = (then) => endLeftovers(sessions, now, { say, stopped: () => closing }, then);
  crashes = [...crashes.filter((at) => now - at < 24 * 3600000), now];
  for (const [n, ms, name] of LIMITS) {
    const times = crashes.filter((at) => now - at < ms).length;
    if (times > n) { say(`The server failed ${times} times in ${name}, the last time with ${why}. It stays closed.`); return clear(() => process.exit(code)); }
  }
  say(`The server failed (${why}) and is started again.`);
  clear(() => setTimeout(() => (closing ? process.exit(code) : start(null)), WAIT_MS));
}
function start(old) {
  const tell = (m) => { if (old && old.connected) old.send(m, () => {}); };
  let next = null, p, up = false, sessions = []; // sessions: what it has running, as it tells us
  const failed = (why) => { if (old && p !== server) return tell({ gone: why }); if (crashes.length) return again(why, 1); console.error(`Could not start the server: ${why}`); process.exit(1); };
  try { p = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, FACTORY_LAUNCHER: '1', ...(old ? { FACTORY_AFTER: String(old.pid) } : {}) } }); } catch (e) { return failed(e.message); }
  if (!old) server = p;
  p.on('message', (m) => {
    if (m === 'listening') { up = true; if (!opened) { opened = true; openPage(); } }
    if (m && m.sessions) sessions = m.sessions;
    if (m && m.start) next = start(p);
  });
  p.on('error', (e) => failed(e.message));
  p.on('exit', (code, signal) => {
    if (p !== server) return tell({ gone: `it ended with code ${code ?? signal}` });
    const heir = next && next.exitCode == null && !next.signalCode; // in the middle of a hand-over the new one is there already
    const bad = crashed(code, signal) || (crashes.length > 0 && !up && code !== 0); // or it did not come up after a crash
    if (bad && !heir && !closing) {
      return again(signal || `code ${code}`, code || 1, sessions);
    }
    if ((code !== RESTART_CODE && !bad) || !next) process.exit(code ?? 1);
    server = next;
    next.send('alone', () => {});
    if (next.exitCode != null || next.signalCode) process.exit(next.exitCode ?? 1); // gone in the same moment
  });
  tell({ next: p.pid });
  return p;
}
process.on('SIGINT', () => { closing = true; }); // Ctrl+C reaches the server too: it saves and ends, and then so does this
process.on('SIGTERM', () => { closing = true; server.kill('SIGTERM'); });
start(null);

function openPage() {
  const url = `http://127.0.0.1:${process.env.FACTORY_PORT || 8795}`;
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => { /* no browser available: the URL is printed above */ });
}

#!/usr/bin/env node
// Starts the Lotlworks server and opens it in your browser.
//   lotlworks [--port 8795] [--no-open]

const fs = require('fs');
const http = require('http');
const path = require('path');
const { exec, spawn } = require('child_process');
const { endLeftovers, leftOpen } = require('../server/leftovers');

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
const LOG = path.join(process.env.FACTORY_DATA || path.join(__dirname, '../data'), 'crash.log'), LEFT = path.join(path.dirname(LOG), 'leftovers.json');
function say(text) { said++; told.push(text); console.error(text); try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${text}\n`); } catch { /* printed at least */ } }
let crashes = [], closing = false, said = 0, told = []; // told: since the last failure, for the page below

// While no server runs after a failure the launcher holds the factory's port itself: whoever opens the factory reads why it is not
// there, and a second start sees that one is on its way (a second server would work beside the old sessions). A lock file would do
// the latter too, but stay after a power cut.
const PORT = Number(process.env.FACTORY_PORT) || 8795, ADDRESS = `http://127.0.0.1:${PORT}`, SIGN = 'x-lotlworks-waiting'; // (scripts/launch-windows.ps1 looks for it too)
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, ...(process.env.FACTORY_ALLOWED_HOSTS || '').split(',').filter(Boolean)]);
let held = null, final = false; // final: it does not start again
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (sign) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Lotlworks</title>
<style>:root{color-scheme:light dark}body{margin:0;background:#ece5d8;color:#2c2532;font:1rem/1.55 Inter,system-ui,sans-serif;overflow-wrap:anywhere}main{max-width:36rem;margin:12vh auto 2rem;padding:0 1.25rem}h1{font-size:1.5rem;line-height:1.25}li{margin:.5rem 0}ul{padding-left:1.25rem}
@media(prefers-color-scheme:dark){body{background:#1b1530;color:#f7f1e8}}</style>
<main><h1>${final ? 'Lotlworks stays closed' : 'Lotlworks is waiting to start again'}</h1>
<p>The server stopped because of an error. The sessions it left behind have to end first, or two of them could do the same work.</p>
<ul>${told.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
<p>${final ? 'It does not start again by itself. Once the old sessions have ended, which takes a minute as a rule, you can start it yourself.' : 'Starting it a second time does not help. The factory opens here by itself when it is ready.'}</p></main>
<script>setInterval(() => fetch('/', { cache: 'no-store' }).then((r) => { if (r.headers.get('${SIGN}') !== '${sign}') location.reload(); }, () => {}), 2000)</script></html>`;
function hold() {
  if (held) return;
  const s = held = http.createServer((req, res) => {
    if (!HOSTS.has((req.headers.host || '').toLowerCase())) { res.writeHead(403); return res.end('forbidden'); }
    // A factory page that is still open asks for its data: as if nobody were there, or its stream would never try again.
    if (req.method !== 'GET' || req.url.split('?')[0] !== '/') return req.socket.destroy();
    const sign = `${process.pid}-${said}`;
    res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close', [SIGN]: sign });
    res.end(page(sign));
  });
  const listen = () => { if (held === s) s.listen(PORT, '127.0.0.1'); };
  s.on('error', () => setTimeout(listen, 1000)); // another program has it, or the old server still does: the wait goes on without a page
  s.on('listening', () => { if (held !== s) s.close(); });
  listen();
}
function release(then) {
  const s = held;
  held = null;
  if (!s || !s.listening) return then();
  s.close(then);
  if (s.closeAllConnections) s.closeAllConnections(); // (Node 18.2)
}
// Does another launcher hold the port like that? Taking the port for a moment costs nothing; only when it is taken we ask who has it.
function ifFree(then) {
  const s = http.createServer(), ask = () => {
    const q = http.get(`${ADDRESS}/`, { timeout: 2000 }, (res) => {
      res.destroy();
      if (!res.headers[SIGN]) return then(); // the server says that the port is busy
      console.error(`Lotlworks stopped because of an error and still waits for its old sessions to end, so no second one is started. Look at ${ADDRESS}`);
      process.exitCode = 1;
      if (!args.includes('--no-open')) openPage();
    });
    q.on('timeout', () => q.destroy(new Error('no answer')));
    q.on('error', () => { if (!q.res) then(); });
  };
  try { s.once('error', ask).listen(PORT, '127.0.0.1', () => s.close(then)); } catch { then(); } // (not a port number)
}
let refused = '', refusedAt = 0; // why a note about old sessions was not followed (leftOpen), and since when: every server from here on says it on the page too
let server = null, opened = args.includes('--no-open');
// The server failed: end what it left, then start another one, unless that happens too often.
function again(why, code, sessions = []) {
  const now = Date.now(), clear = (then) => endLeftovers(sessions, now, { say, stopped: () => closing, file: LEFT }, then);
  crashes = [...crashes.filter((at) => now - at < 24 * 3600000), now];
  told = [];
  hold();
  for (const [n, ms, name] of LIMITS) {
    const times = crashes.filter((at) => now - at < ms).length;
    if (times > n) { final = true; say(`The server failed ${times} times in ${name}, the last time with ${why}. It stays closed.`); return clear(() => process.exit(code)); }
  }
  say(`The server failed (${why}) and is started again.`);
  const next = () => (closing ? process.exit(code) : release(() => start(null)));
  clear(() => (closing ? next() : setTimeout(next, WAIT_MS)));
}
function start(old) {
  const tell = (m) => { if (old && old.connected) old.send(m, () => {}); };
  let next = null, p, up = false, sessions = []; // sessions: what it has running, as it tells us
  const failed = (why) => { if (old && p !== server) return tell({ gone: why }); if (crashes.length) return again(why, 1); console.error(`Could not start the server: ${why}`); process.exit(1); };
  try { p = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, FACTORY_LAUNCHER: '1', FACTORY_START_NOTE: refused, FACTORY_START_NOTE_AT: String(refusedAt), ...(old ? { FACTORY_AFTER: String(old.pid) } : {}) } }); } catch (e) { return failed(e.message); }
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
process.on('SIGTERM', () => { closing = true; if (server) server.kill('SIGTERM'); });
ifFree(() => {
  const left = leftOpen(LEFT, (text) => { say(text); refused = refused ? `${refused} ${text}` : text; refusedAt ||= Date.now(); }), first = () => (closing ? process.exit(1) : release(() => start(null)));
  if (!left) return first();
  hold();
  say('Lotlworks was closed before the sessions of its last server had ended for certain. It looks for them now, ends what is left and then starts.');
  endLeftovers(left.sessions, left.until, { say, stopped: () => closing, file: LEFT }, first);
});

function openPage() {
  const cmd = process.platform === 'win32' ? `start "" "${ADDRESS}"` : process.platform === 'darwin' ? `open "${ADDRESS}"` : `xdg-open "${ADDRESS}"`;
  exec(cmd, () => { /* no browser available: the URL is printed above */ });
}

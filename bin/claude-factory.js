#!/usr/bin/env node
// Starts the Claude Factory server and opens it in your browser.
//   claude-factory [--port 8795] [--no-open]

const path = require('path');
const { exec, spawn } = require('child_process');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
if (portIdx !== -1 && args[portIdx + 1]) process.env.FACTORY_PORT = args[portIdx + 1];
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: claude-factory [--port 8795] [--no-open]\n\nEnv: FACTORY_PORT, FACTORY_WORKSPACE (default working folder), FACTORY_DATA (where shifts are saved), CLAUDE_BIN (path to the claude binary)');
  process.exit(0);
}

// The server is a process of its own, so that it can hand over to a new version of itself (POST /api/restart): it asks for the
// new one ({ start }), waits until that answers, and ends with RESTART_CODE (server/index.js). The new one does nothing until
// the old one (FACTORY_AFTER) has ended; if it does not come up, the old one is still there and carries on.
const RESTART_CODE = 85;
// A server that ran into an error of its own (CRASH_CODE), or that the system ended for want of memory or worse, is started
// again, or the orders would rest until somebody looks. Not one that was closed or killed, and not a fourth time in half an hour.
const CRASH_CODE = 70, TRIES = 3, WITHIN_MS = 30 * 60000;
const crashed = (code) => code === CRASH_CODE || code === 134 || (code >= 0xC0000005 && code < 0xFFFFFFFF && code !== 0xC000013A); // (the last one is Ctrl+C)
let crashes = [], closing = false;
let server = null, opened = args.includes('--no-open');
function start(old) {
  const tell = (m) => { if (old && old.connected) old.send(m, () => {}); };
  let next = null, p;
  const failed = (why) => { if (old && p !== server) return tell({ gone: why }); console.error(`Could not start the server: ${why}`); process.exit(1); };
  try { p = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, FACTORY_LAUNCHER: '1', ...(old ? { FACTORY_AFTER: String(old.pid) } : {}) } }); } catch (e) { return failed(e.message); }
  if (!old) server = p;
  p.on('message', (m) => {
    if (m === 'listening' && !opened) { opened = true; openPage(); }
    if (m && m.start) next = start(p);
  });
  p.on('error', (e) => failed(e.message));
  p.on('exit', (code) => {
    if (p !== server) return tell({ gone: `it ended with code ${code}` });
    if (crashed(code) && !closing && !(next && next.exitCode == null && !next.signalCode)) {
      crashes = [...crashes.filter((at) => Date.now() - at < WITHIN_MS), Date.now()];
      if (crashes.length > TRIES) { console.error(`The server failed ${crashes.length} times in half an hour. It stays closed.`); process.exit(code); }
      console.error('The server failed and is started again.');
      return setTimeout(() => (closing ? process.exit(code) : start(null)), 2000);
    }
    if ((code !== RESTART_CODE && !crashed(code)) || !next) process.exit(code ?? 1);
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

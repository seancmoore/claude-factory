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

// The server is a process of its own, so that it can hand over to a new version of itself (POST /api/restart): it ends with
// this code (RESTART_CODE in server/index.js) and is started again here.
const RESTART_CODE = 85;
let server = null, opened = args.includes('--no-open');
function start() {
  server = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, FACTORY_LAUNCHER: '1' } });
  server.on('message', (m) => { if (m === 'listening' && !opened) { opened = true; openPage(); } });
  server.on('error', (e) => { console.error(`Could not start the server: ${e.message}`); process.exit(1); });
  server.on('exit', (code) => { if (code === RESTART_CODE) start(); else process.exit(code ?? 1); });
}
process.on('SIGINT', () => {}); // Ctrl+C reaches the server too: it saves and ends, and then so does this
process.on('SIGTERM', () => server.kill('SIGTERM'));
start();

function openPage() {
  const url = `http://127.0.0.1:${process.env.FACTORY_PORT || 8795}`;
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => { /* no browser available: the URL is printed above */ });
}

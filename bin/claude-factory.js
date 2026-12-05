#!/usr/bin/env node
// Starts the Claude Factory server and opens it in your browser.
//   claude-factory [--port 8795] [--no-open]

const { exec } = require('child_process');

const args = process.argv.slice(2);
const portIdx = args.indexOf('--port');
if (portIdx !== -1 && args[portIdx + 1]) process.env.FACTORY_PORT = args[portIdx + 1];
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: claude-factory [--port 8795] [--no-open]\n\nEnv: FACTORY_PORT, FACTORY_WORKSPACE (default working folder), FACTORY_DATA (where shifts are saved), CLAUDE_BIN (path to the claude binary)');
  process.exit(0);
}

const { server } = require('../server/index.js');

server.on('listening', () => {
  if (args.includes('--no-open')) return;
  const url = `http://127.0.0.1:${server.address().port}`;
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => { /* no browser available: the URL is printed above */ });
});

'use strict';
// A server that fails leaves its sessions behind (bin/claude-factory.js starts the next one). The next server starts the orders
// again, so they have to be gone for certain first, or two sessions would do the same work.
const { execFile } = require('child_process');
const IS_WIN = process.platform === 'win32';

// Windows ends the process a server started itself, but not what that one started: under claude.cmd that is Claude Code. So they
// are looked up by their parent's number. Numbers are used again: of a parent that is gone, only what was born while the session
// was running counts.
// table: [{ pid, parent, born }], sessions: [{ pid, at }], until: when the server failed (ms).
function family(table, sessions, until) {
  const found = new Map(), slack = 1000;
  const add = (pid, from) => {
    const last = found.has(pid) ? Infinity : until + slack;
    for (const p of table) if (p.parent === pid && p.pid !== pid && !found.has(p.pid) && p.born >= from - slack && p.born <= last) { found.set(p.pid, p); add(p.pid, p.born); }
  };
  for (const s of sessions) {
    const own = table.find((p) => p.pid === s.pid && Math.abs(p.born - s.at) < 5000);
    if (own) found.set(own.pid, own);
    add(s.pid, s.at);
  }
  return [...found.keys()];
}
const LIST = "Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }";
function processes(then) {
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', LIST], { windowsHide: true, timeout: 30000, maxBuffer: 1 << 24 }, (e, out) => {
    const table = String(out || '').split(/\r?\n/).map((l) => l.trim().split(' ').map(Number)).filter((n) => n.length === 3 && n.every(Number.isFinite)).map(([pid, parent, born]) => ({ pid, parent, born }));
    then(e || !table.length ? null : table);
  });
}
const groupLives = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Ends them and calls then() once a look finds none of them. stopped(): the owner is closing everything, do not wait.
function endLeftovers(sessions, until, { say = () => {}, stopped = () => false } = {}, then) {
  const again = (round, n) => {
    if (round === 30) say(`Still waiting for ${n || 'the'} sessions of the last server to end.`);
    setTimeout(look, 1000, round + 1);
  };
  function look(round) {
    if (!sessions.length || stopped()) return then();
    if (!IS_WIN) { // each session is a group of its own
      const left = sessions.filter((s) => groupLives(s.pid));
      if (!left.length) return then();
      for (const s of left) { try { process.kill(-s.pid, 'SIGKILL'); } catch { /* gone */ } }
      return again(round, left.length);
    }
    processes((table) => {
      if (!table) return again(round); // no list, no certainty
      const left = family(table, sessions, until);
      if (!left.length) return then();
      execFile('taskkill', [...left.flatMap((pid) => ['/PID', String(pid)]), '/F'], { windowsHide: true, timeout: 20000 }, () => again(round, left.length));
    });
  }
  look(0);
}

module.exports = { family, endLeftovers };

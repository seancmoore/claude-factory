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
  return [...found.values()];
}
const LIST = "Get-CimInstance Win32_Process | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }";
function processes(then) {
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', LIST], { windowsHide: true, timeout: 20000, maxBuffer: 1 << 24 }, (e, out) => {
    const table = String(out || '').split(/\r?\n/).map((l) => l.trim().split(' ').map(Number)).filter((n) => n.length === 3 && n.every(Number.isFinite)).map(([pid, parent, born]) => ({ pid, parent, born }));
    then(e || !table.length ? null : table);
  });
}
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const groupLives = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Ends them and calls then() once a look finds none of them. stopped(): the owner is closing everything, do not wait.
// list: tests put their own in the place of the process list.
function endLeftovers(sessions, until, { say = () => {}, stopped = () => false, list = processes } = {}, then) {
  const seen = new Map(); // all found so far: one can outlive the parent it was found by
  let blind = 0;
  const end = (pids, flags, round) => execFile('taskkill', [...pids.flatMap((pid) => ['/PID', String(pid)]), ...flags], { windowsHide: true, timeout: 20000 }, () => again(round, pids.length));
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
    list((table) => {
      if (!table) { // no list, no certainty: tried three times, then the sessions' own numbers have to do
        if (++blind < 3) return again(round);
        const left = sessions.map((s) => s.pid).filter(lives);
        return left.length ? end(left, ['/T', '/F'], round) : then();
      }
      blind = 0;
      const left = family(table, [...sessions, ...[...seen].map(([pid, at]) => ({ pid, at }))], until);
      if (!left.length) return then();
      for (const p of left) seen.set(p.pid, p.born);
      end(left.map((p) => p.pid), ['/F'], round);
    });
  }
  look(0);
}

module.exports = { family, endLeftovers };

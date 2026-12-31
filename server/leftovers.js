'use strict';
// A server that fails leaves its sessions behind (bin/lotlworks.js starts the next one). The next server starts the orders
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
const LIST = "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate | ForEach-Object { if ($_.CreationDate) { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } }";
function processes(then, timeout = 20000) {
  execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', LIST], { windowsHide: true, timeout, maxBuffer: 1 << 24 }, (e, out) => {
    const table = String(out || '').split(/\r?\n/).map((l) => l.trim().split(' ').map(Number)).filter((n) => n.length === 3 && n.every(Number.isFinite)).map(([pid, parent, born]) => ({ pid, parent, born }));
    then(e || !table.length ? null : table);
  });
}
// The list can be old by the time it is here, and a number in it be another program's: only one born at the same moment is ended.
// (.Handle is asked for first: as long as it is held, Windows does not give the number away.)
const endAll = (list) => `foreach ($x in '${list.map((p) => `${p.pid} ${p.born}`).join(',')}'.Split(',')) { $id, $born = $x.Split(' '); try { $p = Get-Process -Id $id -ErrorAction Stop; $null = $p.Handle; if ([Math]::Abs(([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() - [long]$born) -lt 1000) { $p.Kill() } } catch { } }`;
const groupLives = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Ends them and calls then() once a look finds none of them. stopped(): the owner is closing everything, do not wait.
// Without a list nothing is ended and nothing goes on: the number of a session says too little. It can be gone while Claude Code,
// which it started, works on, and it can be another program's by now. So it says so, and asks again until there is one.
// list: tests put their own in the place of the process list.
function endLeftovers(sessions, until, { say = () => {}, stopped = () => false, list = processes } = {}, then) {
  const seen = new Map(); // all found so far: one can outlive the parent it was found by
  let blind = 0, over = false; // blind: how many times in a row there was no list
  if (!sessions.length) return then();
  const finish = () => { if (over) return; over = true; clearInterval(watch); then(); };
  const watch = setInterval(() => { if (stopped()) finish(); }, 500); // a list can take a minute
  const end = (left, round) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', endAll(left)], { windowsHide: true, timeout: 60000 }, () => again(round, left.length));
  const again = (round, n) => {
    if (round === 30) say(`Still waiting for ${n || 'the'} sessions of the last server to end.`);
    setTimeout(look, blind > 3 ? 10000 : 1000, round + 1);
  };
  function look(round) {
    if (over) return;
    if (stopped()) return finish();
    if (!IS_WIN) { // each session is a group of its own
      const left = sessions.filter((s) => groupLives(s.pid));
      if (!left.length) return finish();
      for (const s of left) { try { process.kill(-s.pid, 'SIGKILL'); } catch { /* gone */ } }
      return again(round, left.length);
    }
    list((table) => {
      if (over) return;
      if (!table) {
        if (++blind === 1) say('Windows does not say which programs are running, so a session of the last server may still be at work. The next server waits until that is known. If it takes long: restart the computer, then start Lotlworks again.');
        return again(round);
      }
      blind = 0;
      const left = family(table, [...sessions, ...[...seen].map(([pid, at]) => ({ pid, at }))], until);
      if (!left.length) return finish();
      for (const p of left) seen.set(p.pid, p.born);
      end(left, round);
    }, Math.min(20000 * (blind + 1), 60000)); // a busy computer gets more time
  }
  look(0);
}

module.exports = { family, endLeftovers };

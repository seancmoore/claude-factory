'use strict';
// A server that fails leaves its sessions behind (bin/lotlworks.js starts the next one). The next server starts the orders
// again, so they have to be gone for certain first, or two sessions would do the same work.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const IS_WIN = process.platform === 'win32';

// Windows ends the process a server started itself, but not what that one started: under claude.cmd that is Claude Code. So they
// are looked up by their parent's number. Numbers are used again: of a parent that is gone, only what was born while the session
// was running counts.
// table: [{ pid, parent, born }], sessions: [{ pid, at, till }], until: when the server failed (ms), till: up to then the number was
// certainly its own, because we ended it ourselves (endAll).
function family(table, sessions, until) {
  const found = new Map(), slack = 1000;
  const add = (pid, from, till = 0) => {
    const last = found.has(pid) ? Infinity : Math.max(until + slack, till);
    for (const p of table) if (p.parent === pid && p.pid !== pid && !found.has(p.pid) && p.born >= from - slack && p.born <= last) { found.set(p.pid, p); add(p.pid, p.born); }
  };
  for (const s of sessions) {
    const own = table.find((p) => p.pid === s.pid && Math.abs(p.born - s.at) < 5000);
    if (own) found.set(own.pid, own);
    add(s.pid, s.at, s.till);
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
// (.Handle is asked for first: as long as it is held, Windows does not give the number away.) It prints the number and the moment it
// had ended, or when waiting for that ran out, still held: what it started up to then, also after the list was made, is its own.
const endAll = (list) => `foreach ($x in '${list.map((p) => `${p.pid} ${p.born}`).join(',')}'.Split(',')) { $id, $born = $x.Split(' '); try { $p = Get-Process -Id $id -ErrorAction Stop; $null = $p.Handle; if ([Math]::Abs(([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() - [long]$born) -lt 1000) { try { $p.Kill() } catch { }; $null = $p.WaitForExit(2000); '{0} {1}' -f $id, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } } catch { } }`;
const groupLives = (pid) => { try { process.kill(-pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// What still has to end is kept in a file until it has: a launcher that is closed in the middle (its window, the Task Manager) cannot
// say so any more, and the next one goes on from there. Only on Windows, where each program is known by its number and the moment it
// was born. Elsewhere there is only the number, and all of them are told to end at once. Says whether the file is there.
// (Closed while PowerShell ends them, the moment they ended is not in it.)
function keep(file, until, sessions) {
  if (!file || !IS_WIN) return false;
  try {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ host: os.hostname(), uptime: os.uptime(), saved: Date.now(), until, sessions }));
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch { return false; /* the wait itself goes on */ }
}
const drop = (file) => { try { fs.rmSync(file, { force: true }); } catch { /* looked at again at the next start */ } };
// Number and birth only say enough on the same computer, not restarted since (then nothing is left anyway) and with a steady clock:
// the computer's start, counted back from now, has to be where it was. When in doubt there is nothing to go on from.
function leftOpen(file, say = () => {}) {
  let text, f;
  try { text = IS_WIN && fs.readFileSync(file, 'utf8'); } catch { /* none, as a rule */ }
  if (typeof text !== 'string') return null;
  try { f = JSON.parse(text); } catch { /* damaged */ }
  const { host, uptime, saved, until, sessions } = f || {}, now = Date.now(), up = os.uptime(), here = host === os.hostname();
  const time = (n, from) => Number.isFinite(n) && n >= from && n <= saved;
  if (here && up >= uptime && saved <= now && Math.abs((now - up * 1000) - (saved - uptime * 1000)) < 10000 && time(until, 0) && Array.isArray(sessions) && sessions.length
    && sessions.every((s) => s && Number.isInteger(s.pid) && time(s.at, 0) && (s.till === undefined || time(s.till, until)))) return { until, sessions };
  if (!here || !(up < uptime)) say('The note about old sessions (leftovers.json) is damaged, from another computer, or from before a restart or a change of the clock. Nothing is ended by it. If old sessions may still be running, restart the computer.');
  if (here || !host) drop(file); // another computer may still need its own
  return null;
}

// Ends them and calls then() once a look finds none of them. stopped(): the owner is closing everything, do not wait.
// Without a list nothing is ended and nothing goes on: the number of a session says too little. It can be gone while Claude Code,
// which it started, works on, and it can be another program's by now. So it says so, and asks again until there is one.
// file: where keep() writes. list: tests put their own in the place of the process list.
function endLeftovers(sessions, until, { say = () => {}, stopped = () => false, list = processes, file } = {}, then) {
  const seen = new Map(); // all found so far, number: { at, till }: one can outlive the parent it was found by
  let blind = 0, over = false, kept = false; // blind: how many times in a row there was no list
  if (!sessions.length) return then();
  const all = () => [...sessions, ...[...seen].map(([pid, s]) => ({ pid, ...s }))];
  const save = () => { kept = keep(file, until, all()) || kept; };
  const finish = () => { if (over) return; over = true; clearInterval(watch); then(); };
  const close = () => { // the owner closes everything: nobody looks any more
    if (!over) say(`Closed before the sessions of the last server had ended for certain: they may still be running. ${kept ? 'The next start of Lotlworks looks for them and ends them first. A restart of the computer ends them too.' : 'To be sure, restart the computer before you start Lotlworks again.'}`);
    finish();
  };
  const watch = setInterval(() => { if (stopped()) close(); }, 500); // a list can take a minute
  const end = (left, round) => execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', endAll(left)], { windowsHide: true, timeout: 60000 }, (e, out) => {
    for (const [pid, till] of String(out || '').split(/\r?\n/).map((l) => l.trim().split(' ').map(Number))) if (seen.has(pid) && till) seen.get(pid).till = till;
    if (!over) save();
    again(round, left.length);
  });
  const again = (round, n) => {
    if (round === 30) say(`Still waiting for ${n || 'the'} sessions of the last server to end. If it goes on: a restart of the computer ends them.`);
    setTimeout(look, blind > 3 ? 10000 : 1000, round + 1);
  };
  function look(round) {
    if (over) return;
    save(); // at every look: a write that failed is made good by the next one
    if (stopped()) return close();
    if (!IS_WIN) { // each session is a group of its own
      const left = sessions.filter((s) => groupLives(s.pid));
      if (!left.length) return finish();
      for (const s of left) { try { process.kill(-s.pid, 'SIGKILL'); } catch { /* gone */ } }
      return again(round, left.length);
    }
    list((table) => {
      if (over) return;
      if (!table) {
        if (++blind === 1) say('Windows does not say which programs are running, so a session of the last server may still be at work. The next server waits until that is known. If it takes long: restart the computer (Restart, not Shut down), then start Lotlworks again. If it still waits after that: close it, delete leftovers.json in its data folder and start it again.');
        return again(round);
      }
      blind = 0;
      const left = family(table, all(), until);
      if (!left.length) { if (file) drop(file); return finish(); }
      for (const p of left) seen.set(p.pid, { at: p.born });
      save(); // before their parents end: by those they were found
      end(left, round);
    }, Math.min(20000 * (blind + 1), 60000)); // a busy computer gets more time
  }
  look(0);
}

module.exports = { family, endLeftovers, leftOpen };

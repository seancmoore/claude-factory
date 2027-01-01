'use strict';
// A server that fails leaves its sessions behind (bin/lotlworks.js starts the next one). The next server starts the orders
// again, so they have to be gone for certain first, or two sessions would do the same work.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { execFile, spawn } = require('child_process');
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
  file = mine(file);
  try {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ host: os.hostname(), uptime: os.uptime(), saved: Date.now(), until, sessions }));
    fs.renameSync(`${file}.tmp`, file);
    return true;
  } catch { return false; /* the wait itself goes on */ }
}
const remove = (file) => { try { fs.rmSync(file, { force: true }); } catch { /* looked at again at the next start */ } };
// Two computers can share the data folder. While the note there is another one's (or cannot be read, so it may be), ours goes into
// a file of its own beside it. Theirs is never written over and never deleted: only they can end what is in it.
const beside = (file) => file.replace(/(\.json)?$/, `-${createHash('sha1').update(os.hostname()).digest('hex').slice(0, 8)}.json`);
function theirs(file) {
  try { const { host } = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; return !!host && host !== os.hostname(); } catch (e) { return !!e.code && e.code !== 'ENOENT'; /* damaged: nobody's */ }
}
const mine = (file) => (theirs(file) ? beside(file) : file);
function drop(file) {
  if (!theirs(file)) remove(file);
  remove(beside(file));
}
// Number and birth only say enough on the same computer, not restarted since (then nothing is left anyway) and with a steady clock:
// the computer's start, counted back from now, has to be where it was. When in doubt there is nothing to go on from.
// Over days clock and uptime drift apart by themselves, a few seconds a day (DRIFT: nearly nine). A clock put back by as much looks
// the same, and then a program born after the failure can seem to be up to that much older. So that much before the failure counts
// as after it, and a session that was not clearly older than that is left alone.
const STEADY = 10000, DRIFT = 1e-4;
// (The one in the usual place is newer than the one beside it, and has all of it: endLeftovers.)
const leftOpen = (file, say = () => {}) => readNote(file, say) || readNote(beside(file), say);
function readNote(file, say) {
  const name = path.basename(file);
  let text, f;
  try { text = IS_WIN && fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') say(`The note about old sessions (${name}) could not be read (${e.code}). Nothing is ended by it. If old sessions may still be running, restart the computer.`);
  }
  if (typeof text !== 'string') return null;
  try { f = JSON.parse(text); } catch { /* damaged */ }
  const { host, uptime, saved, until, sessions } = f || {}, now = Date.now(), up = os.uptime(), here = host === os.hostname();
  const time = (n, from) => Number.isFinite(n) && n >= from && n <= saved;
  const moved = Math.abs((now - up * 1000) - (saved - uptime * 1000)), less = moved + 2000; // less: with the second family() allows, and one more
  if (here && up >= uptime && saved <= now && time(until, 0) && Array.isArray(sessions) && sessions.length
    && sessions.every((s) => s && Number.isInteger(s.pid) && time(s.at, 0) && (s.till === undefined || time(s.till, until)))) {
    if (moved < STEADY) return { until, sessions };
    if (moved < Math.min(STEADY + (now - saved) * DRIFT, uptime * 1000) && sessions.every((s) => s.at + 5000 < until - less)) { // (a restart moves it by the uptime at least)
      say(`The clock has drifted by ${Math.round(moved / 1000)} seconds since the note about old sessions (${name}) was written. What they started in the last moments before that may be left alone. To be sure that nothing of it runs, restart the computer.`);
      return { until: until - less, sessions: sessions.map(({ till, ...s }) => (till ? { ...s, till: till - less } : s)) };
    }
  }
  if (host && !here) say(`The note about old sessions (${name} in the data folder) is from another computer. Nothing is ended by it, and it stays for that computer. If it is not needed there any more, delete the file, and this is not said again.`);
  else if (!here || !(up < uptime)) say(`The note about old sessions (${name}) is damaged, or from before a restart or a change of the clock. Nothing is ended by it. If old sessions may still be running, restart the computer.`);
  if (here || !host) remove(file); // another computer may still need its own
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
        if (++blind === 1) say('Windows does not say which programs are running, so a session of the last server may still be at work. The next server waits until that is known. If it takes long: restart the computer (Restart, not Shut down), then start Lotlworks again. If it still waits after that: close it, delete ' + path.basename(file ? mine(file) : 'leftovers.json') + ' in its data folder and start it again.');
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

// A server that has to leave before its sessions have ended: taskkill ends with it, and under claude.cmd Claude Code would work on
// unseen until the next start, if there is one. So a program of its own, outside the window, ends them as the next start would. It
// leaves the note alone: by then it can be another server's. After ten minutes it gives up, and the note is there for the next start.
const GIVE_UP_MS = 10 * 60000;
function handOver(sessions, until) {
  try { spawn(process.execPath, [__filename, JSON.stringify({ sessions, until })], { detached: true, stdio: 'ignore', windowsHide: true, cwd: os.tmpdir() }).on('error', () => { /* the next start does it */ }).unref(); } catch { /* same */ }
}

module.exports = { family, endLeftovers, leftOpen, keep, drop, handOver };

if (require.main === module) {
  const { sessions, until } = JSON.parse(process.argv[2]), by = Date.now() + GIVE_UP_MS;
  endLeftovers(sessions, until, { stopped: () => Date.now() > by }, () => process.exit(0));
}

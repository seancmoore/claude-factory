'use strict';
// The harbor: ideas from videos, fetched by a program of the owner's own (docs/HARBOR.md is its contract). This runs that
// program at the start, every so many minutes and on request, and keeps its checks and what the owner did with each idea. The program comes
// from data/harbor.json only: no request sets or sees it. What it prints comes from strangers' videos, so it is only text
// here: checked, cut to length, never run and never obeyed.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { lineSplitter } = require('./lines');

const IS_WIN = process.platform === 'win32';
const CHECK_MAX = 1e6, LINE_MAX = 64000, LIST_MAX = 4e6; // characters
const IDEAS_MAX = 300, STATES_MAX = 2000, CHECKS_MAX = 60, MOVES_MAX = 20;
const STATES = ['new', 'sent', 'dismissed'];
const COUNTS = ['newVideos', 'newIdeas', 'later', 'failed'];
const FAILED = {
  missing: 'The inbox program could not be started. Check "command" in data/harbor.json.',
  big: 'The inbox program was stopped: it printed far too much.',
  late: 'The inbox program was stopped: it took too long.',
  silent: 'The inbox program ended without saying that it was done.',
  unread: 'The inbox program gave no list of ideas that can be read.',
};

// One line of plain text: no control characters, nothing that turns the reading direction, never half an emoji.
const clean = (s, max) => (typeof s !== 'string' ? '' : s.slice(0, max * 4).replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, ''));

function readSetup(file, parse) {
  const wrong = (why) => ({ setup: null, why: `data/harbor.json ${why}` });
  let text, c;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return e.code === 'ENOENT' ? { setup: null, why: '' } : wrong('cannot be read.'); }
  try { c = parse(text); } catch { return wrong('is not valid JSON.'); }
  if (!c || typeof c !== 'object' || Array.isArray(c)) return wrong('must hold one object with "command".');
  const { command, cwd = path.dirname(path.resolve(file)), everyMinutes = 15 } = c;
  if (!Array.isArray(command) || !command.length || !command.every((a) => typeof a === 'string' && a.trim() && !a.includes('\0'))) return wrong('needs "command": a list of texts, first the program, then its arguments.');
  let folder = false;
  try { folder = path.isAbsolute(cwd) && fs.statSync(cwd).isDirectory(); } catch { /* not there, or not even a text */ }
  if (!folder) return wrong('has a "cwd" that is not the full path of a folder.');
  if (!Number.isInteger(everyMinutes) || (everyMinutes !== 0 && (everyMinutes < 5 || everyMinutes > 1440))) return wrong('needs "everyMinutes" to be a whole number from 5 to 1440, or 0 for no timer.');
  return { setup: { command, cwd, everyMinutes }, why: '' };
}

function cleanIdeas(list) {
  const ideas = new Map();
  for (const i of Array.isArray(list) ? list : []) {
    const text = clean(i?.text, 1000);
    if (!text || !/^\w[\w.-]{0,79}$/.test(typeof i.id === 'string' ? i.id : '') || ideas.has(i.id)) continue;
    ideas.set(i.id, {
      id: i.id, text, change: clean(i.change, 1000), confidence: ['low', 'medium', 'high'].includes(i.confidence) ? i.confidence : 'low',
      at: clean(i.at, 20), video: clean(i.video, 80), sent: Number.isNaN(Date.parse(i.sent)) ? '' : clean(i.sent, 40),
      warnings: (Array.isArray(i.warnings) ? i.warnings : []).slice(0, 10).map((w) => clean(w, 300)).filter(Boolean),
    });
  }
  // Newest first, whatever order the program has: past the limit it is the oldest that go.
  const at = (i) => Date.parse(i.sent) || 0;
  return new Map([...ideas].sort((a, b) => at(b[1]) - at(a[1])).slice(0, IDEAS_MAX));
}
function countVideos(list) { // numbers only: a video's `reason` may hold an error text with a path, and goes nowhere
  const n = (...states) => list.filter((v) => states.includes(v?.state)).length;
  return { total: list.length, read: n('ideas', 'no-idea'), waiting: n('waiting'), failed: n('failed'), needsFile: n('needs-file') };
}

const whole = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
// An entry of the log of checks, new or from the saved file. A count the program did not give, or gave wrong, is null.
const cleanCheck = (c) => ({
  first: whole(c.first) || c.at, at: c.at, times: whole(c.times) || 1, ms: whole(c.ms) || 0,
  ...Object.fromEntries(COUNTS.map((k) => [k, whole(c[k])])), problem: clean(c.problem, 600),
});
const cleanMoves = (list) => (Array.isArray(list) ? list : []).filter((m) => STATES.includes(m?.state) && whole(m.at))
  .slice(-MOVES_MAX).map((m) => ({ state: m.state, at: m.at, jobId: clean(m.jobId, 80) || null }));

// saved: what toSave() gave last time. parse: reads JSON, also behind a byte order mark. kill(pid): ends a process tree.
// changed(view): something is new. said(line): only the line of a check under way is.
// running(pid, over): a program of ours has started or ended. hold(): no check by itself just now.
function createHarbor({ file, saved, parse = JSON.parse, save = () => {}, changed = () => {}, said = () => {}, kill, running = () => {}, hold = () => false, firstMs = 5000, maxMs = 30 * 60000, listMs = 60000, leaveMs = 10000, minute = 60000 }) {
  const old = saved && typeof saved === 'object' ? saved : {};
  let { setup, why } = readSetup(file, parse);
  let ideas = cleanIdeas(old.ideas);
  let lastCheck = Number(old.lastCheck) || null;
  const states = new Map(Object.entries(old.states || {}).filter(([, s]) => STATES.includes(s?.state)).map(([id, s]) => [id, { state: s.state, jobId: clean(s.jobId, 80) || null, stateAt: Number(s.stateAt) || (s.state === 'new' ? null : 0), moves: cleanMoves(s.moves) }]));
  let checks = (Array.isArray(old.checks) ? old.checks : []).filter((c) => whole(c?.at)).slice(0, CHECKS_MAX).map(cleanCheck); // newest first
  // null until a good list has told of its videos. A file without `listed` is an older one: it says 0 then too, so there only
  // a count above 0 proves such a list, or a check that went well (but not next to ideas: those came from some video).
  const listed = old.listed ?? (whole(old.videos?.total) > 0 || (!ideas.size && checks.some((c) => !c.problem)));
  let videos = listed && whole(old.videos?.total) != null ? Object.fromEntries(Object.keys(countVideos([])).map((k) => [k, whole(old.videos[k])])) : null;
  let line = '', problem = checks[0]?.problem || '', nextCheck = null, timer = null, soon = null, pass = null, dirty = false;

  const view = () => (!setup ? { setUp: false, problem: why } : {
    setUp: true, checking: !!pass && !pass.stopped, line, lastCheck, nextCheck, problem, everyMinutes: setup.everyMinutes, videos, checks,
    ideas: [...ideas.values()].map((i) => ({ ...i, ...(states.get(i.id) || { state: 'new', jobId: null, stateAt: null, moves: [] }) })),
  });
  const tell = () => { clearTimeout(soon); soon = null; changed(view()); };
  const toSave = () => (dirty ? { states: Object.fromEntries(states), ideas: [...ideas.values()], videos, listed: !!videos, lastCheck, checks } : null);
  function keep() {
    // What was done with an idea is remembered while the idea is not in the list, but not for ever: the oldest go first.
    const gone = [...states].filter(([id]) => !ideas.has(id)).sort((a, b) => a[1].stateAt - b[1].stateAt);
    for (const [id] of gone.slice(0, Math.max(0, states.size - STATES_MAX))) states.delete(id);
    dirty = true;
    save();
  }
  // A check that brought nothing and ended like the one before it only counts that one up: every 15 minutes is a lot of lines.
  function logCheck(c) {
    const [last] = checks;
    const same = last && !c.newVideos && !c.newIdeas && [...COUNTS, 'problem'].every((k) => c[k] === last[k]);
    checks = same ? [{ ...c, first: last.first, times: last.times + 1 }, ...checks.slice(1)] : [c, ...checks].slice(0, CHECKS_MAX);
  }
  function arm(ms) {
    clearTimeout(timer);
    nextCheck = ms == null ? null : Date.now() + ms;
    if (ms != null) timer = setTimeout(() => (hold() ? arm(minute) : check()), ms).unref();
  }

  // Runs the program with one more word. Resolves, whatever happens, with { code, bad }: bad is a key of FAILED or ''.
  function run(p, word, ms, max, onText) {
    return new Promise((resolve) => {
      let proc, clock, bad = '', size = 0, over = false, killed = false;
      const end = (code) => {
        if (over) return;
        over = true;
        clearTimeout(clock);
        p.stop = null;
        proc?.stdout?.destroy(); // something it left behind may still hold it
        if (proc?.pid) running(proc.pid, true);
        resolve({ code: killed ? null : code, bad }); // the code of one we ended says nothing
      };
      const within = (t, then) => { clearTimeout(clock); clock = setTimeout(then, t).unref(); };
      const stop = (reason) => {
        bad ||= reason;
        killed = true;
        if (proc.exitCode == null && !proc.signalCode) kill(proc.pid); // else its number may be another program's by now
        within(4000, () => { proc.kill('SIGKILL'); end(null); });
      };
      const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' }; // Python would write the Windows code page, and late
      delete env.CLAUDECODE;
      delete env.CLAUDE_CODE_ENTRYPOINT;
      const [cmd, ...args] = setup.command;
      try { proc = spawn(cmd, [...args, word], { cwd: setup.cwd, env, windowsHide: true, detached: !IS_WIN, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { bad = 'missing'; return end(null); }
      proc.on('error', () => { bad ||= 'missing'; end(null); });
      if (!proc.pid) return;
      running(proc.pid);
      p.stop = () => stop('');
      within(ms, () => stop('late'));
      proc.stdout.setEncoding('utf8'); // a character split over two chunks stays whole
      proc.stdout.on('data', (d) => {
        if (bad || over) return;
        size += d.length;
        if (size > max) stop('big'); else onText(d, () => within(leaveMs, () => stop('')));
      });
      proc.stdout.on('error', () => {});
      proc.on('exit', (code) => {
        // What it left behind goes too: here it is the rest of its own process group. Windows has no such thing (docs/HARBOR.md).
        if (!IS_WIN) try { process.kill(-proc.pid, 'SIGTERM'); } catch { /* nothing left */ }
        within(2000, () => end(code));
      });
      proc.on('close', end);
    });
  }

  async function runCheck(p) {
    let done = null, leave = () => {};
    const split = lineSplitter((text) => {
      let m = null;
      if (done || text.length > LINE_MAX) return;
      try { m = parse(text); } catch { return; /* not for us */ }
      if (m?.type === 'done') { done = m; leave(); }
      if (m?.type !== 'progress') return;
      line = clean(m.text, 200);
      soon ||= setTimeout(() => { soon = null; said(line); }, 300).unref(); // a program that counts aloud does not flood the page
    });
    const { code, bad } = await run(p, 'check', maxMs, CHECK_MAX, (d, l) => { leave = l; split(d); });
    split('\n'); // the last line may have no end
    if (done) return { done, problem: clean(done.problem, 600) || (code ? 'The inbox program ended with an error.' : '') };
    return { problem: FAILED[bad || 'silent'], missing: bad === 'missing' };
  }
  async function runList(p) {
    const parts = [];
    const { bad } = await run(p, 'list', listMs, LIST_MAX, (d) => parts.push(d));
    let v = null;
    if (!bad) try { v = parse(parts.join('')); } catch { /* told below */ }
    if (p.stopped) return '';
    if (!Array.isArray(v?.ideas)) return FAILED[bad || 'unread']; // the ideas of the last good list stay
    ideas = cleanIdeas(v.ideas);
    videos = Array.isArray(v.videos) ? countVideos(v.videos) : null;
    return '';
  }
  async function start() {
    const p = pass = { stopped: false, again: false, stop: null }, began = Date.now();
    line = problem = '';
    arm(null);
    tell();
    let r = { problem: '' };
    try {
      r = await runCheck(p);
      // Also after a check that failed: it may have saved some ideas before.
      if (!p.stopped && !r.missing) r.problem = await runList(p).then((bad) => r.problem || bad);
    } catch (e) { console.error('Harbor:', e.message); r.problem = FAILED.silent; }
    pass = null;
    line = '';
    if (p.stopped) { if (p.again) { begin(); tell(); } return; }
    problem = r.problem;
    lastCheck = Date.now();
    logCheck(cleanCheck({ ...r.done, first: lastCheck, at: lastCheck, times: 1, ms: lastCheck - began, problem }));
    arm(setup.everyMinutes ? setup.everyMinutes * minute : null);
    keep();
    tell();
  }

  // After a restart that failed the check it ended may still be on its way out: then the next one waits for that.
  function begin() {
    if (pass) pass.again = true; else if (setup) arm(firstMs);
  }

  // Starts a check. Answers 202, 409 (one is under way) or 404 (not set up). A harbor that is set up reads its file again
  // before every check, so taking the file away turns it off; one that is not looks again only with `reload`.
  function check(reload = false) {
    if (pass) return 409;
    const had = setup;
    if (setup || reload) ({ setup, why } = readSetup(file, parse));
    if (setup) { start(); return 202; }
    arm(null);
    if (had || reload) tell();
    return 404;
  }
  return {
    view, toSave, check, begin,
    save: () => { if (dirty) save(); },
    // Ends a check with all it started. Nothing starts by itself until begin().
    stop() {
      arm(null);
      clearTimeout(soon);
      if (!pass) return;
      pass.stopped = true;
      pass.again = false;
      pass.stop?.();
    },
    setState(id, state, jobId) {
      if (!setup || !ideas.has(id)) return 404;
      if (!STATES.includes(state) || (jobId != null && !/^[\w-]{1,80}$/.test(typeof jobId === 'string' ? jobId : ''))) return 400;
      const was = states.get(id), at = Date.now(), job = state === 'new' ? null : jobId ?? null;
      if (state === (was?.state || 'new') && job === (was?.jobId ?? null)) return 200; // said twice: nothing moved
      states.set(id, { state, jobId: job, stateAt: state === 'new' ? null : at, moves: [...(was?.moves || []), { state, at, jobId: job }].slice(-MOVES_MAX) });
      keep();
      tell();
      return 200;
    },
  };
}

module.exports = { createHarbor, readSetup, clean };

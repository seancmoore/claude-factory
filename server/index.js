#!/usr/bin/env node
// Lotlworks server. Zero dependencies.
// Runs `claude -p --input-format stream-json --output-format stream-json --verbose` sessions ("shifts"), keeps
// stdin open so you can send follow-up orders, normalizes the stream into factory events, fans them out over SSE,
// and persists every shift to data/jobs for replay. Any number of shifts can run at the same time.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');
const { spawn, execFile } = require('child_process');
const { Normalizer } = require('./normalize');
const { lineSplitter, dropPictures } = require('./lines');
const { buildTimeline } = require('./demo');
const crewLib = require('./crew');
const { buildTranscript, listWorkers } = require('./transcript');
const { parseReset } = require('./limits');
const overnight = require('./overnight');
const standingLib = require('./standing');
const namesLib = require('./names');
const buildingsLib = require('./buildings');
const { buildMarkdown, KINDS: EXPORT_KINDS } = require('./export');
const history = require('./history');
const { openLog, packLog, openPacked } = require('./log');
const guardLib = require('./guard');
const staffLib = require('./staff');
const frontDeskLib = require('./front-desk');
const labelLib = require('./label');
const leftovers = require('./leftovers');
const outputLib = require('./output');
const usageLib = require('./usage');
const { createHarbor } = require('./harbor');

if (process.env.FACTORY_CHECK) process.exit(0); // every file loads: all that tryRestart() wants to know
const LAUNCHED = process.env.FACTORY_LAUNCHER === '1';
let after = Number(process.env.FACTORY_AFTER) || 0; // the server this one takes over from (its process number)
const startNote = process.env.FACTORY_START_NOTE ? { text: process.env.FACTORY_START_NOTE, at: Number(process.env.FACTORY_START_NOTE_AT) || Date.now() } : null; // what the launcher has to say on the page, and since when
for (const k of ['FACTORY_LAUNCHER', 'FACTORY_AFTER', 'FACTORY_START_NOTE', 'FACTORY_START_NOTE_AT']) delete process.env[k]; // not for the shifts: one may start a factory of its own
// One server at a time owns the data and the orders: it alone writes the shared files, starts plans and takes orders. This
// one does once it has its port and the server before it has ended (ownWhenAlone), and no longer once it hands over.
let owner = false;

const PORT = Number(process.env.FACTORY_PORT || 8795);
const HOST = process.env.FACTORY_HOST || '127.0.0.1';
const OWN_HOST = { '0.0.0.0': '127.0.0.1', '::': '::1' }[HOST] || HOST; // where this computer reaches us
const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const DATA = process.env.FACTORY_DATA || path.join(ROOT, 'data');
const JOBS = path.join(DATA, 'jobs');
const RUNS = path.join(DATA, 'runs');
const INDEX = path.join(JOBS, 'index.json');
const CONFIG = path.join(DATA, 'config.json');
const CREW = path.join(DATA, 'crew.json');
const SCHEDULE = path.join(DATA, 'schedule.json');
const STANDING = path.join(DATA, 'standing.json');
const USAGE = path.join(DATA, 'usage.json');
const HARBOR_STATE = path.join(DATA, 'harbor-state.json');
const DEFAULT_CWD = process.env.FACTORY_WORKSPACE || path.join(ROOT, 'workspace');
const KEEP_JOBS = Number(process.env.FACTORY_KEEP_SHIFTS || 200);
const IS_WIN = process.platform === 'win32';
const TICK_MS = Number(process.env.FACTORY_TICK_MS || 60000);
const awake = overnight.awakeClock(TICK_MS); // how long shifts are silent is measured with this one
const SETTLE_MS = Number(process.env.FACTORY_SETTLE_MS || 20000);

for (const d of [JOBS, RUNS, DEFAULT_CWD]) fs.mkdirSync(d, { recursive: true });

// ---------- claude binary ----------
function onPath(name) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const ext of IS_WIN ? ['.exe', '.cmd', '.bat', ''] : ['']) {
      const f = path.join(dir, name + ext);
      try { if (fs.statSync(f).isFile()) return f; } catch { /* keep looking */ }
    }
  }
  return null;
}
function findClaude() {
  if (process.env.CLAUDE_BIN && fs.existsSync(process.env.CLAUDE_BIN)) return process.env.CLAUDE_BIN;
  const home = os.homedir();
  const candidates = IS_WIN
    ? [path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'), path.join(home, '.local', 'bin', 'claude.exe')]
    : [path.join(home, '.local', 'bin', 'claude'), path.join(home, '.claude', 'local', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return onPath('claude') || 'claude';
}
const CLAUDE = findClaude();
// .cmd/.bat shims need a shell on Windows; native binaries do not.
const CLAUDE_SHELL = IS_WIN && /\.(cmd|bat)$/i.test(CLAUDE);
const shellQuote = (a) => (!a ? '""' : /[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
// With shell:true Node joins command and args with plain spaces, so the shim path itself must be quoted too
// (a profile such as C:\Users\First Last would otherwise split it).
const CLAUDE_CMD = CLAUDE_SHELL ? `"${CLAUDE}"` : CLAUDE;

// ---------- persistence ----------
// Windows PowerShell and some editors put a byte order mark in front, which JSON.parse refuses.
const parseFile = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));
// A missing file gives the default. A file that is there but does not parse is kept as <file>.bak (with a warning)
// instead of being silently replaced by the default on the next save.
const readJSON = (f, d) => {
  let text;
  try { text = fs.readFileSync(f, 'utf8'); } catch { return d; }
  try { return parseFile(text); } catch (e) {
    try { fs.copyFileSync(f, f + '.bak'); } catch { /* best effort */ }
    console.error(`Could not read ${f} (${e.message}); kept a copy at ${f}.bak`);
    return d;
  }
};
// Windows refuses to rename over a file that another process (a reader, antivirus, the search indexer) has open at
// that instant (EPERM / EBUSY / EACCES). Those clear within milliseconds, so retry a few times before giving up.
const RENAME_RETRY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_TRIES = 8;
const renameSyncRetry = (a, b) => {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(a, b); } catch (e) {
      if (!RENAME_RETRY.has(e.code) || i >= RENAME_TRIES) throw e;
      const until = Date.now() + 15 * (i + 1); while (Date.now() < until) { /* brief wait, sync path only */ }
    }
  }
};
// Only the waiting is in the background, not the rename: one already handed to the system could land after the last save.
const renameRetry = (a, b, late, cb, i = 0) => {
  if (late()) return cb();
  try { fs.renameSync(a, b); } catch (e) {
    if (RENAME_RETRY.has(e.code) && i < RENAME_TRIES) return setTimeout(() => renameRetry(a, b, late, cb, i + 1), 15 * (i + 1));
    return cb(e);
  }
  cb();
};
const writers = new Map();
const dropTmp = (f) => { try { fs.rmSync(f + '.tmp', { force: true }); } catch { /* held by somebody: nothing reads it */ } };
// The last save can come while an ordinary one is being written. It has a .tmp of its own, and that one then leaves the file alone (late).
// What the ordinary one has written goes: here while it waits to rename it, else once it is written.
const writeJSONSync = (f, v) => {
  fs.writeFileSync(f + '.last.tmp', JSON.stringify(v, null, 1));
  renameSyncRetry(f + '.last.tmp', f);
  const w = writers.get(f);
  if (w) w.late = true;
  if (w?.busy) dropTmp(f);
};
// Async atomic write (tmp + rename), one write in flight per file; a save asked for meanwhile writes the newest value after.
// A save that failed is tried again a second later, a few times: nothing else would write the change before a restart.
const SAVE_AGAIN = 10;
function writeJSONAtomic(f, get) {
  if (!owner || shuttingDown) return; // a save that comes late must not overwrite the next server's files, or the last save (saveAll)
  let w = writers.get(f);
  if (!w) writers.set(f, (w = { busy: false, again: false, late: false, fails: 0 }));
  if (w.busy) { w.again = true; return; }
  w.busy = true;
  w.late = false;
  const tmp = f + '.tmp';
  fs.writeFile(tmp, JSON.stringify(get(), null, 1), (err) => {
    const done = (e) => {
      w.busy = false;
      if (e) console.error(`Could not save ${f}: ${e.message}`);
      w.fails = e ? w.fails + 1 : 0;
      if (w.again) { w.again = false; writeJSONAtomic(f, get); } else if (e && w.fails <= SAVE_AGAIN) setTimeout(() => { if (!w.busy) writeJSONAtomic(f, get); }, 1000).unref();
    };
    if (w.late) dropTmp(f);
    if (err) return done(err);
    renameRetry(tmp, f, () => w.late, done);
  });
}
const flushSync = (f, v) => { try { writeJSONSync(f, v); return true; } catch (e) { console.error(`Could not save ${f}: ${e.message}`); return false; } };
let jobs = readJSON(INDEX, []);
// What a new shift may use unless the owner says otherwise (docs/NOTES.md, "Cheaper by default").
const THRIFTY = { effort: 'medium', maxWorkers: 0, workerCache: '5m' };
const savedConfig = readJSON(CONFIG, {}) || {};
if (savedConfig.guardSeen) { // from the one version that set 3 workers and $25 by itself: a 3 and a $25 go, once
  if (savedConfig.maxWorkers === 3) savedConfig.maxWorkers = 0;
  if (savedConfig.guard?.maxCostUsd === 25) savedConfig.guard.maxCostUsd = 0;
  for (const k of ['guardSeen', 'lightModel']) delete savedConfig[k];
}
let config = { recentCwds: [DEFAULT_CWD], idleMinutes: 10, autoResume: true, ...THRIFTY, ...savedConfig };
config.guard = guardLib.normalizeGuard(config.guard); // shift limits for new shifts (all 0 = off)
config.staff = staffLib.normalizeStaff(config.staff); // the built-in staff's names and looks (Staff tab)
config.factories = staffLib.withForemen(namesLib.normalizeFactories(config.factories), config.staff.foreman); // the three buildings: names (names.js), Foremen
// One model for the whole crew ('' = off: the Foreman picks for each hire). A model id or alias; anything else reads as off.
const cleanModel = (m) => (/^[\w.:-]{1,80}(\[1m\])?$/.test(String(m || '')) && !/^-/.test(String(m)) ? String(m) : '');
const cleanCap = (n) => Math.ceil(Math.max(0, Math.min(64, Number(n) || 0))); // workers at once, 0 = no cap
const CLEAN = { crewModel: cleanModel, maxWorkers: cleanCap, effort: crewLib.cleanEffort, workerCache: (v) => (v === '1h' ? '1h' : '5m') };
for (const [k, clean] of Object.entries(CLEAN)) config[k] = clean(config[k]);
const publicSettings = () => ({ idleMinutes: config.idleMinutes, autoResume: config.autoResume, guard: config.guard, ...Object.fromEntries(Object.keys(CLEAN).map((k) => [k, config[k]])) });
let crew = crewLib.loadCrew(CREW);
let schedule = readJSON(SCHEDULE, []);
let standing = standingLib.load(readJSON(STANDING, [])); // orders that repeat until the owner stops them (standing.js)
// Shifts the last server was still running. The ones cut off in the middle of their work carry on (see carryOn below).
const lastSeen = (j) => { try { return fs.statSync(path.join(JOBS, j.id + '.events.jsonl')).mtimeMs; } catch { return j.createdAt || 0; } };
const interrupted = config.autoResume ? overnight.cutOff(jobs, schedule, lastSeen) : [];
for (const j of jobs) if (j.status === 'running' || j.status === 'waiting') j.status = 'interrupted';

let saveTimer = null;
function saveIndex() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writeJSONAtomic(INDEX, () => jobs), 300);
}
const saveConfig = () => writeJSONAtomic(CONFIG, () => config);
// Async and non-throwing: on Windows the rename fails with EPERM while anything else holds crew.json open
// (Defender, an indexer, an editor). A sync throw here once skipped the turn's state change or, from a process
// 'close' listener, took the whole server down. A failed save is logged and retried on the next save.
const saveCrew = () => writeJSONAtomic(CREW, () => crew);
const saveSchedule = () => writeJSONAtomic(SCHEDULE, () => schedule);
const saveStanding = () => writeJSONAtomic(STANDING, () => standing);
const saveUsage = () => writeJSONAtomic(USAGE, () => usage);
const usage = usageLib.load(readJSON(USAGE, null)); // what all factories together have used (usage.js)
usageLib.catchUp(usage, jobs);

const eventsFile = (id) => path.join(JOBS, id + '.events.jsonl');
const rawFile = (id) => path.join(JOBS, id + '.raw.jsonl');
// Resolves when the shift's files are gone (errors such as a file still open on Windows are ignored).
async function removeShiftFiles(id) {
  const p = packing.get(id);
  if (p) { p.stop.abort(); await p.done; } // or it would put its file there afterwards
  history.forget(rawFile(id));
  const rm = (f, o) => fs.promises.rm(f, { force: true, ...o }).catch(() => {});
  return Promise.all([
    ...['.events.jsonl', '.raw.jsonl', '.raw.jsonl.gz', '.raw.jsonl.gz.tmp'].map((ext) => rm(path.join(JOBS, id + ext))),
    rm(path.join(RUNS, id), { recursive: true }),
  ]);
}

// Drop the oldest finished shifts past KEEP_JOBS (a live shift is never pruned: its streams are still open).
function pruneJobs() {
  let extra = jobs.length - KEEP_JOBS;
  for (let i = jobs.length - 1; i >= 0 && extra > 0; i--) {
    const old = jobs[i];
    if (live.has(old.id)) continue;
    jobs.splice(i, 1);
    extra--;
    removeShiftFiles(old.id);
  }
}

// ---------- SSE ----------
const clients = new Set(); // res.rows: this page takes the shift list as its changed rows (?rows=1)
const CLIENT_MAX = 8e6; // a page that stopped reading (a sleeping tab) is let go at this many unsent bytes; it reconnects and catches up
function tell(json, which = () => true) {
  const data = `data: ${json}\n\n`;
  for (const res of clients) {
    if (!which(res)) continue;
    if (res.writableLength > CLIENT_MAX) { clients.delete(res); res.destroy(); } else res.write(data);
  }
}
function broadcast(obj) {
  sendJobs(); // messages arrive in the order things happened
  if (clients.size) tell(JSON.stringify(obj));
}
const BEAT_MS = 20000; // a word for every open page this often, so it notices a server that hangs; hello says that it comes (public/link.js)
setInterval(() => tell('{"type":"beat"}'), BEAT_MS);
const publicState = () => ({ jobs, live: [...live.keys()], schedule, standing: standing.map(standingLib.publicOrder), ...(draining || !owner ? { restarting: true } : {}), ...(restartNote ? { restartNote } : {}), ...(startNote ? { startNote } : {}) });
// The shift list is a megabyte after some weeks, and one step of a shift changes it several times: so changes that follow
// each other go out as one, and only the rows that can have changed: the live shifts, and each ended one once.
const settled = new WeakSet(jobs); // rows every page has in their last form (a page starts with the whole list)
let jobsDue = null;
function pushJobs() { jobsDue ||= setImmediate(sendJobs); }
function sendJobs() {
  if (!jobsDue) return;
  clearImmediate(jobsDue);
  jobsDue = null;
  const rows = jobs.filter((j) => live.has(j.id) || !settled.has(j));
  for (const j of rows) if (!live.has(j.id)) settled.add(j);
  if (!clients.size) return;
  const all = [...clients], { jobs: list, ...rest } = publicState();
  if (all.some((c) => c.rows)) tell(JSON.stringify({ type: 'jobs', rows, ids: list.map((j) => j.id), ...rest }), (c) => c.rows);
  if (all.some((c) => !c.rows)) tell(JSON.stringify({ type: 'jobs', jobs: list, ...rest }), (c) => !c.rows);
}

// ---------- running shifts ----------
const live = new Map(); // jobId -> run
// The numbers of the whole town, for the bar at the top. They go out when they change, a second and a half apart at most;
// the clock changes them too (midnight, a usage window that starts again).
const usageView = () => usageLib.view(usage, [...live.values()].reduce((n, r) => (r.meta.demo ? n : n + r.guardTally.estimate), 0), Date.now());
let usageTold = '', usageTimer = null;
function tellUsage() {
  usageTimer ||= setTimeout(() => {
    usageTimer = null;
    const msg = JSON.stringify({ type: 'usage', usage: usageView() });
    if (msg !== usageTold) { usageTold = msg; tell(msg); }
  }, 1500).unref();
}
setInterval(tellUsage, 30000).unref();
const packing = new Map(); // jobId -> { stop, done } while an ended shift's raw stream is being packed
function pack(id, ready = Promise.resolve()) {
  const stop = new AbortController();
  const done = ready.then(() => packLog(rawFile(id), stop.signal)).then(() => { packing.delete(id); });
  packing.set(id, { stop, done });
  return done;
}
// What a restart, a shutdown or a crash left unpacked, one at a time. Only shifts that began since logs are packed
// (`packs`): the older ones keep their plain files.
async function packRest() {
  const files = new Set(await fs.promises.readdir(JOBS)), end = '.raw.jsonl.gz.tmp';
  for (const f of files) if (f.endsWith(end) && !packing.has(f.slice(0, -end.length))) await fs.promises.rm(path.join(JOBS, f), { force: true }).catch(() => {});
  for (const { id, packs } of [...jobs]) {
    if (!owner || shuttingDown) return;
    if (packs && files.has(id + '.raw.jsonl') && !live.has(id) && !packing.has(id)) await pack(id);
  }
}
const flushing = new Map(); // jobId -> promise for an ended shift whose events file is still being flushed
// Resolves once every event emitted so far is on disk.
function eventsOnDisk(id) {
  const run = live.get(id);
  if (run && !run.ended) return new Promise((r) => run.eventsStream.synced(r));
  return flushing.get(id) || Promise.resolve();
}
let shuttingDown = false;
let draining = null; // a restart was asked for: { since, alone, trying } (see "restart when idle")
let restartNote = null; // why the last one was given up: { text, at }

function emit(run, ev) {
  ev.seq = ++run.seq;
  ev.t = Date.now() - run.t0;
  ev.job = run.meta.id;
  const line = JSON.stringify(ev);
  run.eventsStream.write(line + '\n');
  tally(run, ev);
  sendJobs();
  if (clients.size) tell(`{"type":"event","event":${line}}`);
  if (ev.kind === 'worker.usage' || ev.kind === 'foreman.usage' || ev.kind === 'job.result') { guardTick(run, ev); if (!run.meta.demo) tellUsage(); }
}

// ---------- shift limits (logic in guard.js) ----------
// Time only counts while the shift works: always for a demo, for a real shift while a turn is active.
function guardElapsed(run, now = Date.now()) {
  return run.guardMs + (run.meta.demo || run.turnActive ? now - run.guardAt : 0);
}
function guardTick(run, ev) {
  if (!run.meta.guard || run.guardStopped || run.ended) return;
  if (ev) guardLib.addEvent(run.guardTally, ev);
  const hit = guardLib.check(run.meta.guard, run.guardTally, guardElapsed(run));
  if (!hit) return;
  const { level, limit, value, cap } = hit;
  if (level === 'warn') {
    emit(run, { kind: 'job.guard', level, limit, value, cap });
    emit(run, { kind: 'job.stderr', text: guardLib.warnText(hit) });
    return;
  }
  // Stop: nothing more from this shift reaches the floor (handleRaw drops it), and the stop itself runs once the
  // current event is handled, so a half-handled stream line never writes after job.end.
  run.guardStopped = true;
  run.meta.stopReason = 'guard';
  emit(run, { kind: 'job.guard', level, limit, value, cap });
  emit(run, { kind: 'job.stderr', text: guardLib.stopText(hit, !!run.meta.standing) });
  queueMicrotask(() => stopRun(run.meta.id));
}
function armGuardClock(run) {
  clearInterval(run.guardTimer);
  run.guardTimer = setInterval(() => {
    const now = Date.now();
    run.guardMs = guardElapsed(run, now);
    run.guardAt = now;
    guardTick(run, null);
  }, 5000);
  run.guardTimer.unref?.();
}

function tally(run, ev) {
  const meta = run.meta;
  switch (ev.kind) {
    case 'worker.spawn': {
      meta.workers = (meta.workers || 0) + 1;
      const h = !meta.demo && !ev.woken && crew.hires.find((x) => x.id === ev.type); // woken: hired before, not again
      if (h) {
        h.stats.hires++;
        h.stats.lastAt = Date.now();
        if (!run.hiresSeen.has(h.id)) { run.hiresSeen.add(h.id); h.stats.shifts++; }
        run.crewDirty = true;
      }
      break;
    }
    case 'worker.tool': case 'foreman.tool': meta.tools = (meta.tools || 0) + 1; break;
    case 'job.init': meta.sessionId = ev.sessionId; meta.modelName = ev.model; saveIndex(); break; // on disk at once: a restart needs it
    case 'job.result':
      meta.costUsd = ev.costUsd; meta.sessionId = ev.sessionId || meta.sessionId;
      meta.resultPreview = String(ev.result || '').slice(0, 280); meta.isError = ev.isError;
      meta.turns = (meta.turns || 0) + 1;
      if (!meta.demo && !run.usageClosed) { usageLib.book(usage, meta.id, meta.sessionId, ev.costUsd, Date.now()); saveUsage(); }
      break;
    case 'job.rate': if (!meta.demo) { usageLib.setRate(usage, ev, Date.now()); saveUsage(); tellUsage(); } break;
    default: break;
  }
}

function newId() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + crypto.randomBytes(2).toString('hex');
}

// "auto" (the default) means no fixed factory: every saved worker is on call and the foreman picks.
function profileById(id) {
  if (!id || id === 'auto') return null;
  return crew.profiles.find((p) => p.id === id) || null;
}

// Snapshot of the hires a shift used, so replays keep their names and looks after the roster changes.
function crewSnapshot(profile) {
  return crew.hires.map((h) => ({ id: h.id, name: h.name, title: h.title, color: h.color, hat: h.hat, model: h.model, onProfile: profile ? profile.crew.includes(h.id) : true }));
}

function newMeta(body, demo) {
  const prompt = String(body.prompt || '').trim();
  const profile = profileById(body.profileId);
  return {
    id: newId(),
    prompt,
    title: demo ? prompt.replace(/\s+/g, ' ').slice(0, 90) : labelLib.shortTitle(prompt), // until the Secretary has named it
    createdAt: Date.now(),
    status: 'running',
    demo: !!demo,
    mode: demo ? 'demo' : ['readonly', 'edits', 'full'].includes(body.mode) ? body.mode : 'readonly',
    model: demo ? '' : String(body.model || ''),
    cwd: demo ? 'demo' : body.cwd || DEFAULT_CWD,
    resumeFrom: body.resumeSessionId || null,
    sessionId: body.resumeSessionId || null, // until its own init says otherwise
    profileId: profile ? profile.id : 'auto',
    profileName: profile ? profile.name : 'Auto',
    maxWorkers: cleanCap(body.maxWorkers ?? (demo ? 0 : config.maxWorkers)),
    delegate: body.delegate !== false,
    autoResume: body.autoResume ?? config.autoResume,
    // Shift limits: a real shift gets the request's or the saved ones; a demo none unless the request sets them.
    guard: demo && body.guard == null ? null : guardLib.normalizeGuard(body.guard ?? config.guard),
    workers: 0, tools: 0, turns: 0,
    packs: true, // its raw log is packed once it has ended (packRest)
  };
}

const READ_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'TodoWrite', 'ToolSearch'];
const SHELL_TOOLS = ['Bash', 'PowerShell'];
function modeArgs(mode) {
  // dontAsk denies anything not allowed. Shell tools are disallowed outright in read-only mode, because Claude Code
  // otherwise auto-approves "read-only looking" commands such as ls or grep.
  if (mode === 'readonly') return ['--permission-mode', 'dontAsk', '--allowedTools', ...READ_TOOLS, '--disallowedTools', ...SHELL_TOOLS];
  if (mode === 'edits') return ['--permission-mode', 'dontAsk', '--allowedTools', ...READ_TOOLS, 'Edit', 'Write', 'NotebookEdit', '--disallowedTools', ...SHELL_TOOLS];
  return ['--dangerously-skip-permissions'];
}

const liveMetas = () => [...live.values()].map((r) => r.meta);
// The staff a shift works with: the Foreman is the one of its building.
const staffFor = (meta) => ({ ...config.staff, foreman: config.factories[meta.building]?.foreman || config.staff.foreman });

function startRun(meta, extraCreated = {}) {
  const logTrouble = (e) => console.error(`shift ${meta.id} log write failed:`, e.message);
  const run = {
    meta, seq: 0, t0: Date.now(), timers: [], proc: null, norm: new Normalizer(), hiresSeen: new Set(),
    eventsStream: openLog(eventsFile(meta.id), { onError: logTrouble }),
    rawStream: openLog(rawFile(meta.id), { onError: logTrouble }),
    turnActive: true, idleTimer: null, quietFrom: awake(),
    pendingTurns: 0, // user lines written whose `result` has not come back yet
    guardTally: guardLib.createTally(), guardMs: 0, guardAt: Date.now(), guardTimer: null, guardStopped: false,
  };
  if (meta.guard) armGuardClock(run);
  live.set(meta.id, run);
  jobs.unshift(meta);
  pruneJobs();
  saveIndex();
  pushJobs();
  const profile = profileById(meta.profileId);
  emit(run, {
    kind: 'job.created', prompt: meta.prompt, building: meta.building, mode: meta.mode, model: meta.model, cwd: meta.cwd, demo: meta.demo,
    resumed: !!meta.resumeFrom, profileId: meta.profileId, profileName: meta.profileName, profileIcon: profile ? profile.icon : '✨',
    crew: crewSnapshot(profile), maxWorkers: meta.maxWorkers, ...extraCreated,
  });
  return run;
}

// `line` is the same message as text, when it came from Claude (a demo has none).
function handleRaw(run, raw, line = JSON.stringify(raw)) {
  run.rawStream.write(line + '\n');
  if (raw.type === 'control_response') return startCount(run, raw.response); // before the next line: it is no answer to a message, and no sign of life in the turn
  run.quietFrom = run.lastRawAt = awake();
  if (!run.held) run.unsent = null; // the new process speaks: it has what was held for it
  if (run.guardStopped || run.ended) return; // stopped by its limit: kept in the raw log, never shown
  // A turn Claude starts by itself (a background worker finished) shows up as new output while we are waiting.
  // Also after a clock out: it may finish that turn like any other.
  if (run.proc && run.meta.status === 'waiting' && (raw.type === 'assistant' || (raw.type === 'system' && raw.subtype === 'init'))) {
    clearTimeout(run.idleTimer);
    run.turnActive = true;
    setStatus(run, 'running');
  }
  if (run.held && (raw.type === 'assistant' || raw.subtype === 'init')) run.held.busy = true;
  if (raw.type === 'system' && raw.subtype === 'background_tasks_changed' && Array.isArray(raw.tasks)) noteBackground(run, raw.tasks);
  for (const ev of run.norm.feed(raw, run.turnErr)) {
    if (run.guardStopped) break;
    if (ev.kind === 'job.result' && ev.costUsd > 0) ev.costUsd = countOn(run, ev.costUsd);
    if (ev.kind === 'job.result' && run.meta.resumeFrom && ev.costUsd > 0) {
      // The cost counts from the session's first day. What earlier shifts ran up in it is no part of this one's limit;
      // where the ledger does not know it, it is all but our own estimate of this shift.
      run.costBefore ??= usageLib.before(usage, run.meta.resumeFrom, ev.costUsd) ?? Math.max(0, ev.costUsd - run.guardTally.estimate);
      ev.costBefore = run.costBefore;
    }
    // job.paused comes right after it and says what happened, unless this very result is what brings the shift to its limit
    // (asked after costBefore is known: an earlier shift's cost stops nothing)
    if (ev.kind === 'job.result' && lostConnection(run, ev) && canRetry(run) && !guardLib.wouldStop(run.meta.guard, run.guardTally, ev, guardElapsed(run))) ev.cut = true;
    emit(run, ev);
    if (ev.kind === 'foreman.text' && !run.meta.demo && ev.text.includes(crewLib.SAVE_LANG)) handleSaves(run, ev.text);
    if (ev.kind === 'worker.done' && ev.reason && !run.meta.pausedUntil) (run.cutNews ||= []).push(ev);
    if (ev.kind === 'job.result') onTurnEnd(run, ev);
  }
  noteBehind(run); // a helper or command may just have started or ended behind the answer
  noteCut(run);
}

// The foreman can build reusable workers and factories by writing a factory-save block (see crew.js).
function handleSaves(run, text) {
  for (const block of crewLib.extractSaves(text)) {
    let err = block.error;
    if (!err) {
      try {
        const r = crewLib.applySave(crew, block.data, { maxMode: run.meta.mode });
        crew = r.crew;
        saveCrew();
        broadcast({ type: 'crew', crew });
        const f = r.factory && crew.profiles.find((p) => p.id === r.factory);
        emit(run, {
          kind: 'crew.saved',
          hires: r.hires.map((id) => crew.hires.find((h) => h.id === id)).filter(Boolean).map((h) => ({ id: h.id, name: h.name, title: h.title, color: h.color, hat: h.hat })),
          factory: f ? { id: f.id, name: f.name, icon: f.icon, crew: f.crew.length } : null,
        });
        const ids = r.hires.filter((id) => crew.hires.some((h) => h.id === id));
        if (run.proc && ids.length) {
          run.meta.saved = [...new Set([...(run.meta.saved || []), ...ids])];
          run.newHires = new Set([...(run.newHires || []), ...ids]);
          if (block.data.hireNow === true) run.goOn = true;
        }
        continue;
      } catch (e) { err = e.message; }
    }
    emit(run, { kind: 'crew.saveError', error: err });
    // Give the foreman one chance to fix a bad block.
    if (canWrite(run) && !run.saveRetried) {
      run.saveRetried = true;
      const msg = `[Lotlworks] Your ${crewLib.SAVE_LANG} block was not saved: ${err}. Reply with a corrected ${crewLib.SAVE_LANG} block.`;
      writeTurn(run, msg);
      emit(run, { kind: 'job.message', text: msg, auto: true });
    }
  }
}

// ---------- a worker saved in a shift works in that shift ----------
// Claude Code reads --agents only when it starts. So with new workers the session goes on in a new process (--resume, and the
// workers as they are now) once nothing runs in it: before the owner's next message, or by itself when the Foreman has asked
// for that with "hireNow" because the order still has a job for them. Each of those is a turn that costs, so only a few
// without a word from the owner.
const GO_ON_MAX = 3;
const canWrite = (run) => !!run.proc && !run.closing && (!!run.held || run.proc.stdin.writable);
const canReopen = (run) => !!(run.proc && run.newHires && run.norm.sessionId) && !run.held && !run.closing && !run.stopping && !run.stuck && !run.guardStopped && !run.meta.pausedUntil && !run.turnActive && !run.pendingTurns && !openWork(run);
function goOn(run) {
  if (!run.goOn || run.last?.isError || (run.goOns || 0) >= GO_ON_MAX || !canReopen(run)) return false;
  run.goOns = (run.goOns || 0) + 1;
  const ids = [...run.newHires].join(', ');
  reopen(run);
  const msg = `[Lotlworks] Saved, and ready to hire (subagent_type): ${ids}. Go on with what the order still needs from them.`;
  writeTurn(run, msg);
  emit(run, { kind: 'job.message', text: msg, auto: true });
  setStatus(run, 'running');
  return true;
}
// Lines written from now on are held for the new process (writeTurn). The old one is told to end and not hurried: if a helper
// has just reported, it answers that first (held.busy).
function reopen(run) {
  const old = run.proc;
  run.held = { lines: [], busy: false };
  try { old.stdin.end(); } catch { /* already closed */ }
  (function check() {
    run.timers.push(setTimeout(() => {
      if (run.ended || run.proc !== old || gone(old)) return; // ended: over() goes on, also when something holds its output
      if (run.held.busy || openWork(run)) return check();
      run.held.killed = true;
      killTree(old.pid); // it has nothing to do, and does not go
    }, EXIT_WAIT_MS));
  })();
}
function reopened(run) {
  const { lines } = run.held, ids = run.newHires;
  run.held = run.newHires = null;
  run.goOn = false;
  noteBackground(run, []); // what was still open has ended with the old process
  for (const ev of run.norm.finish('failed', !!run.meta.pausedUntil)) emit(run, ev); // paused: its last turn hit the limit
  if (!openSession(run, run.norm.sessionId)) return;
  if (run.switched?.killed) askCount(run); // before the messages: they add to it
  emit(run, { kind: 'crew.ready', hires: crewSnapshot(null).filter((h) => ids.has(h.id)) });
  for (const text of lines) writeTurn(run, text);
  if (run.closing) run.proc.stdin.end(); // clocked out meanwhile: what was written is still answered
  saveIndex();
  pushJobs();
}
// Claude Code saves what a session has cost only when it ends by itself. After one that was killed the next counts on from the
// last saved count, so what is missing (run.lost) is added to all it reports. One that is being killed may still save its count
// (SIGTERM), and one that ends by itself may crash before it does, so every process that goes on with a session we have a count of
// is asked what it starts from: after a switch, and when a shift continues an earlier one, which may have been stopped.
// An older version does not say: then the last saved count it is.
function askCount(run) {
  run.proc.stdin.write(JSON.stringify({ type: 'control_request', request_id: 'start-count', request: { subtype: 'get_session_cost' } }) + '\n');
}
function switchedFrom(run, killed) {
  const cost = run.meta.costUsd, own = cost - (run.lost || 0); // own: as the old process counted it
  if (!(cost > 0)) return;
  run.switched = { killed, cost, own, tail: run.guardTally.estimate, from: run.savedCost ?? run.costBefore ?? 0 };
  if (!killed) keepCount(run, own, run.switched.tail); // at once: the shift can be stopped before the new process reports
}
function startCount(run, answer) {
  const s = run.switched, said = Number(/cost:\s*\$([\d.,]+)/i.exec(answer?.response?.text)?.[1].replaceAll(',', ''));
  if (!(said >= 0) || (!s && (!run.firstProc || run.costBefore != null))) return;
  const session = run.meta.resumeFrom, off = (n) => Math.abs(n - said);
  const known = s ? [s.own, s.from] : [usage.sessions[session]?.usd, ...jobs.filter((j) => j.sessionId === session).map((j) => j.costUsd)];
  // It is rounded to a cent. One we do not know is taken as low as it can be: above the next report it would look like a count that began again.
  const start = known.filter((n) => n != null && off(n) < 0.0051).sort((a, b) => off(a) - off(b))[0] ?? Math.max(0, said - 0.005);
  if (!s) return keepCount(run, start); // what the session had cost before this shift
  run.switched = null;
  run.lost = Math.max(0, s.cost + s.tail - start);
  keepCount(run, start);
}
function keepCount(run, usd, tail) {
  run.savedCost = usd;
  usageLib.saved(usage, run.meta.sessionId, usd, tail, Date.now());
  saveUsage();
}
function countOn(run, usd) {
  const s = run.switched;
  run.switched = null;
  if (s && (s.killed || usd + (run.lost || 0) < s.cost)) {
    const start = usd >= s.from ? s.from : 0;
    run.lost = s.cost + s.tail - start;
    if (!s.killed) keepCount(run, start); // it had not saved its count after all
  }
  return usd + (run.lost || 0);
}

function setStatus(run, status) {
  if (run.meta.status === status) return;
  run.meta.status = status;
  clearTimeout(run.freeTimer);
  noteBehind(run); // before the event: the inbox reads the row to say what kind of answer this is
  emit(run, { kind: 'job.status', status, ...(status === 'waiting' && run.cut ? { cut: true } : {}) });
  saveIndex();
  pushJobs();
}

// Write a user line to a live shift: each one is answered by one `result`.
function writeTurn(run, text) {
  clearTimeout(run.idleTimer);
  clearTimeout(run.settleTimer);
  if (run.held) run.held.lines.push(text);
  else { run.proc.stdin.write(userLine(text)); run.pendingTurns = (run.pendingTurns || 0) + 1; }
  run.turnActive = true;
  run.quietFrom = awake();
  run.turnErr = '';
}

function flushCrewStats(run) {
  if (run.crewDirty) { run.crewDirty = false; saveCrew(); broadcast({ type: 'crew', crew }); }
}

function onTurnEnd(run, ev) {
  try { turnEnd(run, ev); } finally { flushCrewStats(run); }
}
function turnEnd(run, ev) {
  run.last = { isError: !!ev.isError, result: ev.result };
  run.cut = false; // plan() says it when this turn was cut off: then the wait that follows is no answer (the inbox reads it)
  if (ev.limitHit && ev.resetAt && run.meta.autoResume && !run.meta.demo) scheduleResume(run, ev.resetAt, ev.result);
  else if (lostConnection(run, ev)) scheduleRetry(run);
  else if (!ev.limitHit) {
    run.meta.resumeAttempt = 0;
    if (!ev.isError) { run.meta.netAttempt = 0; run.meta.restarts = 0; }
    // Not while a message waits behind this turn (held for a new process, or queued): it may be the one that names them.
    if (!ev.isError && !run.meta.pausedUntil && !run.held && !(run.pendingTurns > 1)) { run.cutBefore = null; run.norm.settle(); }
  }
  tellCut(run);
  if (!run.proc) { run.turnActive = false; return; } // demo
  if (run.held) { run.held.busy = false; return; } // the old process's last word: what was written since is still to be answered
  run.pendingTurns = Math.max(0, (run.pendingTurns || 0) - 1);
  // A queued follow-up (or the save-fix message) is still to be answered: the shift is still working.
  // In case Claude folds queued lines into one turn, settle to waiting if no new output arrives for a while.
  if (run.pendingTurns > 0 && !ev.limitHit) {
    const since = awake();
    clearTimeout(run.settleTimer);
    run.settleTimer = setTimeout(function check() {
      if (run.ended || run.pendingTurns <= 0) return;
      if ((run.lastRawAt || 0) > since) return; // output is flowing: a real turn is under way
      run.pendingTurns = 0;
      toWaiting(run);
    }, SETTLE_MS);
    return;
  }
  run.pendingTurns = 0;
  toWaiting(run);
}

function toWaiting(run) {
  run.turnActive = false;
  if (goOn(run)) return;
  setStatus(run, 'waiting');
  armIdle(run);
}

// Claude Code says which background tasks (workers, commands) are open every time that changes. A shift that has answered
// is only finished once there are none, so the idle close waits for them; the page is told about the commands (it knows
// the workers already).
function noteBackground(run, tasks) {
  run.bgTasks = tasks.length;
  const commands = tasks.filter((t) => t && !/_agent$/.test(t.task_type || '')).length;
  if (commands === (run.bgCommands || 0)) return;
  run.bgCommands = commands;
  emit(run, { kind: 'job.background', commands });
}

// What still works behind an answered shift, on its row: the Shift log, the Harbor and the inbox say it from there
// (shiftWait). Counted like the page counts for its panels (waitState). Only a shift that waits has it.
const FREE_MS = 3000;
function noteBehind(run) {
  const { meta } = run, waits = meta.status === 'waiting';
  if (!waits && !meta.behind) return;
  const workers = waits ? [...run.norm.workers.values()].filter((w) => !w.done).length : 0, commands = waits ? run.bgCommands || 0 : 0;
  const was = meta.behind;
  if (workers === (was?.workers || 0) && commands === (was?.commands || 0)) return;
  if (workers + commands) meta.behind = { workers, commands }; else delete meta.behind;
  saveIndex();
  pushJobs();
  // Mostly the Foreman goes on by itself now, with an answer of its own. If not, the inbox hears that it is the owner's turn.
  clearTimeout(run.freeTimer);
  if (waits && !meta.behind) run.timers.push(run.freeTimer = setTimeout(() => { if (!run.ended && !run.closing && !meta.pausedUntil && !goOn(run)) emit(run, { kind: 'job.free' }); }, FREE_MS));
}

// A background task may be silent for long (a render, a download, a sleep), but one that says nothing for this long is
// taken for forgotten, such as a dev server nobody stopped, and no longer holds the shift open.
const BG_QUIET_MS = Number(process.env.FACTORY_BG_QUIET_MS || 45 * 60000);
const ROUND_CLOSE_MS = Number(process.env.FACTORY_ROUND_CLOSE_MS || 5000); // a finished round makes room for the next one
function armIdle(run) {
  clearTimeout(run.idleTimer);
  const round = !!run.meta.standing && !run.meta.pausedUntil;
  const set = Number(config.idleMinutes) || (run.meta.standing || draining ? 10 : 0), mins = draining ? Math.min(set, 10) : set;
  if (mins <= 0) return;
  // A limit-paused shift closes sooner; the scheduled resume reopens it with --resume.
  const ms = (run.meta.pausedUntil ? Math.min(mins, 5) : mins) * 60000;
  run.idleTimer = setTimeout(() => {
    if (run.turnActive) return;
    // Background workers outlive the answer: closing now would cut them off. While one is open and the shift still
    // produces output, wait another round (a worker whose end was lost goes quiet, and then the shift closes).
    const quiet = awake() - (run.lastRawAt || 0);
    const open = !run.meta.pausedUntil && [...run.norm.workers.values()].some((w) => !w.done);
    if (open && quiet < ms) return armIdle(run);
    if (run.bgTasks > 0 && !run.meta.pausedUntil && quiet < Math.max(ms, BG_QUIET_MS)) return armIdle(run);
    endShift(run.meta.id, round ? 'round' : 'idle');
  }, round ? Math.min(ms, ROUND_CLOSE_MS) : ms);
}

function closeUsage(run, clean) {
  if (run.meta.demo || run.usageClosed) return;
  run.usageClosed = true;
  usageLib.close(usage, run.meta.id, run.meta.sessionId, { tail: run.guardTally.estimate, clean, lost: run.lost }, Date.now());
  run.guardTally.estimate = 0;
  saveUsage();
  tellUsage();
}
function endRun(run, status, extra = {}) {
  if (run.ended) return;
  run.ended = true;
  clearTimeout(run.idleTimer);
  clearTimeout(run.settleTimer);
  clearInterval(run.guardTimer);
  // A shift the owner stopped stays stopped. (Server shutdown also stops shifts, but keeps their pending resumes.)
  if (status === 'stopped' && !shuttingDown) cancelSchedule(run.meta.id);
  run.timers.forEach(clearTimeout);
  for (const text of run.unsent || []) emit(run, { kind: 'job.stderr', text: `Not delivered, the session ended first. Send it again: ${text.slice(0, 600)}` });
  noteCut(run);
  tellCut(run);
  for (const ev of run.norm.finish(status, !!run.meta.pausedUntil)) emit(run, ev);
  run.meta.status = status;
  run.meta.endedAt = Date.now();
  run.meta.durationMs = run.meta.endedAt - run.meta.createdAt;
  emit(run, { kind: 'job.end', status, ...extra });
  // Ended by itself, whatever its exit code: after a usage limit the session's count is saved like any other time.
  closeUsage(run, extra.code != null && !run.stopping && !run.stuck && !run.turnActive);
  // Until the file is flushed, a read of its history waits for it (so it ends with job.end).
  const id = run.meta.id;
  const flushed = Promise.all([run.eventsStream, run.rawStream].map((log) => new Promise((r) => log.end(r))));
  flushing.set(id, flushed);
  flushed.then(() => { if (flushing.get(id) === flushed) flushing.delete(id); });
  if (!shuttingDown) pack(id, flushed);
  live.delete(run.meta.id);
  buildingsLib.moveIn(liveMetas(), jobs);
  saveIndex();
  pushJobs();
  flushCrewStats(run);
  if (run.meta.standing && !shuttingDown) roundEnded(run, status);
  if (draining) setImmediate(tryRestart);
}

const EXIT_WAIT_MS = Number(process.env.FACTORY_EXIT_WAIT_MS || 10000);

function userLine(text) {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n';
}

const claudeDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
function readSettings(dir, name = 'settings.json') {
  try { return parseFile(fs.readFileSync(path.join(dir, name), 'utf8')) || {}; } catch { return {}; }
}
// The "model" in the user's Claude Code settings (what /model saves), or '' when unset or unreadable.
const defaultModel = () => String(readSettings(claudeDir()).model || '');
// What the owner chose for a shift in this folder: the settings files, and their `env` over this server's environment, as
// Claude Code itself does it.
function ownSettings(cwd) {
  const files = [readSettings(claudeDir()), readSettings(path.join(cwd, '.claude')), readSettings(path.join(cwd, '.claude'), 'settings.local.json')];
  return { ...Object.assign({}, ...files), env: Object.assign({}, process.env, ...files.map((f) => f.env)) };
}

// `extra` is for the server's own callers (auto-resume): { title, resumedFromJob }.
function runReal(body, extra = {}) {
  const meta = newMeta(body, false);
  if (config.crewModel) meta.model = config.crewModel;
  if (extra.title) meta.title = String(extra.title).slice(0, 90);
  if (extra.standing) meta.standing = extra.standing;
  meta.effort = extra.effort || config.effort;
  if (extra.resumedFromJob) meta.resumedFromJob = extra.resumedFromJob;
  for (const k of ['resumeAttempt', 'netAttempt', 'restarts']) if (extra[k]) meta[k] = extra[k];
  const cwd = meta.cwd;
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw Object.assign(new Error(`Folder not found: ${cwd}`), { status: 400 });
  meta.building = buildingsLib.pick(meta, body.building, liveMetas(), jobs);
  const staff = staffFor(meta);
  const profile = profileById(meta.profileId);
  const runDir = path.join(RUNS, meta.id);
  fs.mkdirSync(runDir, { recursive: true });

  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...modeArgs(meta.mode)];
  // --resume keeps the model the session started on, so a shift that hit that model's usage limit would resume on it
  // again. With no model picked, resume on the user's current default model instead.
  const model = meta.model || (meta.resumeFrom ? defaultModel() : '');
  if (model) args.push('--model', model);
  const haiku = /haiku/i.test(model || defaultModel()); // then nobody gets a dearer model than the Foreman's
  if (meta.effort) args.push('--effort', meta.effort);
  if (extra.lean) args.push(...standingLib.LEAN_ARGS);
  if (meta.delegate) {
    const sp = path.join(runDir, 'foreman.md');
    fs.writeFileSync(sp, crewLib.foremanPrompt({ maxWorkers: meta.maxWorkers, profile, crew, staff, round: !!meta.standing, readonly: meta.mode === 'readonly', oneModel: !!config.crewModel, haiku }));
    args.push('--append-system-prompt-file', sp);
  }
  // Auto (no profile) puts every saved worker on call, as its foreman prompt says. The front desk is always on call,
  // with the owner's private house notes (<data>/front-desk.md) if there are any.
  // So is every worker saved in this session, also one that is on no factory. Written again when the session is opened again.
  const saved = jobs.filter((j) => meta.resumeFrom && j.sessionId === meta.resumeFrom).flatMap((j) => j.saved || []);
  if (saved.length) meta.saved = [...new Set(saved)];
  const agentsNow = () => crewLib.agentsFor(profileById(meta.profileId), crew, { staff, notes: frontDeskLib.readNotes(DATA), round: !!meta.standing, haiku, also: meta.saved });
  const agents = agentsNow();
  const agentArgs = (list = agentsNow()) => {
    if (!Object.keys(list).length) return [];
    const ap = path.join(runDir, 'agents.json');
    fs.writeFileSync(ap, JSON.stringify(list, null, 1));
    return ['--agents', ap];
  };
  const own = ownSettings(cwd);
  if (!own.env.BASH_MAX_OUTPUT_LENGTH && !own.bashOutputMaxChars) { // the owner's own limit wins
    const hp = path.join(runDir, 'hooks.json');
    fs.writeFileSync(hp, JSON.stringify(outputLib.hookSettings(`http://${OWN_HOST.includes(':') ? `[${OWN_HOST}]` : OWN_HOST}:${PORT}/api/jobs/${meta.id}/output`)));
    args.push('--settings', hp);
  }
  // Every worker gets the working rules, built-in ones too. Older than --agents with a file, so it asks for no newer Claude Code.
  const wp = path.join(runDir, 'workers.md');
  fs.writeFileSync(wp, crewLib.workerRules());
  args.push('--append-subagent-system-prompt-file', wp);

  const run = startRun(meta, { hires: Object.keys(agents), ...(meta.resumedFromJob ? { resumedFromJob: meta.resumedFromJob } : {}) });
  const env = { ...process.env };
  // Started from inside a shift, the server has that shift's own cap and effort: not the owner's choice, so not for this one.
  if (env.CLAUDECODE) for (const k of ['MAX_CONCURRENT_SUBAGENTS', 'SUBAGENT_EFFORT']) delete env['CLAUDE_CODE_' + k];
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;
  const thrifty = { // what the owner has set in the environment wins; an older Claude Code ignores what it does not know
    CLAUDE_CODE_SUBAGENT_EFFORT: meta.effort,
    CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS: meta.maxWorkers ? String(meta.maxWorkers) : '',
    CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL: config.workerCache,
  };
  for (const [k, v] of Object.entries({ ...thrifty, ...standingLib.shiftEnv(own.env), ...(meta.standing ? standingLib.ROUND_ENV : {}), ...(extra.lean ? standingLib.LEAN_ENV : {}) })) if (v) env[k] ||= v;
  // FORCE (Claude Code 2.1.257+) also covers workers with their own model, built-in ones such as Explore and web-fetch,
  // and a model the Foreman asks for on a hire. Off, the Foreman's choice counts, so what this server has inherited (started
  // from inside a shift, say) must not reach the shift; the last one would beat every effort too.
  for (const k of ['SUBAGENT_MODEL', 'SUBAGENT_MODEL_FORCE', 'EFFORT_LEVEL']) delete env['CLAUDE_CODE_' + k];
  if (config.crewModel) Object.assign(env, { CLAUDE_CODE_SUBAGENT_MODEL: config.crewModel, CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' });

  run.start = { args, agentArgs, cwd, env };
  if (!openSession(run, meta.resumeFrom)) return meta;
  writeTurn(run, meta.prompt);
  if (!extra.title) nameJob(run, meta.prompt);

  config.recentCwds = [cwd, ...(config.recentCwds || []).filter((c) => c.toLowerCase() !== cwd.toLowerCase())].slice(0, 10);
  saveConfig();
  return meta;
}

// Starts Claude Code for a shift, in the session with this id if there is one. false: it could not, and the shift has ended.
function openSession(run, session) {
  const { meta } = run, { cwd, env } = run.start;
  let proc;
  try {
    const args = [...run.start.args, ...run.start.agentArgs(), ...(session ? ['--resume', session] : [])];
    proc = spawn(CLAUDE_CMD, CLAUDE_SHELL ? args.map(shellQuote) : args, { cwd, env, shell: CLAUDE_SHELL, windowsHide: true, detached: !IS_WIN });
  } catch (e) {
    // Out of memory, or refused by the system: the shift is on the list already, so it ends there (and a round is planned again).
    endRun(run, 'failed', { error: `Could not start Claude Code (${CLAUDE}): ${e.message}` });
    return false;
  }
  run.firstProc = !run.proc;
  run.proc = proc;
  meta.pid = proc.pid;
  tellSessions(proc.pid);
  proc.on('exit', () => tellSessions(proc.pid, true));

  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', lineSplitter((full) => {
    const line = dropPictures(full);
    let raw;
    try { raw = JSON.parse(line); } catch { emit(run, { kind: 'job.stderr', text: line.slice(0, 500) }); return; }
    try { handleRaw(run, raw, line); } catch (e) { emit(run, { kind: 'job.stderr', text: 'normalize error: ' + e.message }); }
  }));
  let errBuf = '';
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => {
    errBuf += d;
    if (errBuf.length > 4000) errBuf = errBuf.slice(-4000);
    run.turnErr = ((run.turnErr || '') + d).slice(-4000);
    emit(run, { kind: 'job.stderr', text: String(d).slice(0, 800) });
  });
  proc.on('error', (e) => endRun(run, 'failed', { error: `Could not start Claude Code (${CLAUDE}): ${e.message}` }));
  run.finish = (code) => {
    if (run.ended) return;
    // A shift closed while it waits out a usage limit is not a failure: its scheduled resume picks it back up.
    // Clock out during a pause keeps the resume too (by design, see server-fixes-1); Stop is what cancels it.
    // The same goes for one that lost its connection, also when Claude Code went down without a last word.
    if (code && run.turnActive && !run.stopping && !run.stuck && !run.closing && !run.meta.pausedUntil && overnight.isConnectionTrouble(run.turnErr)) scheduleRetry(run);
    const limitPause = !!run.meta.pausedUntil && !run.stopping;
    // Cut off in the middle of its turn by the factory: that is no clean end, whoever had clocked it out.
    const cut = !run.stopping && run.stuck && run.stuck !== 'unclosed';
    const status = run.stopping ? 'stopped' : cut ? 'failed' : limitPause ? 'done' : run.closing ? (run.meta.isError ? 'failed' : 'done') : code === 0 && !run.meta.isError ? 'done' : 'failed';
    const reason = cut ? 'stuck' : limitPause ? (run.meta.pausedFor === 'network' ? 'network' : 'limit') : run.closing || undefined;
    endRun(run, status, { code, reason, error: cut ? standingLib.STUCK_TEXT[run.stuck] : code && !run.stopping && !limitPause && !run.stuck ? errBuf.trim().slice(-600) : undefined });
    for (const s of [proc.stdout, proc.stderr]) s.destroy(); // a program it left behind may still hold them
  };
  const over = (code) => {
    if (run.proc !== proc) return; // the session goes on in another process
    if (!run.held || run.stopping || run.stuck || run.ended || shuttingDown) return run.finish(code);
    for (const s of [proc.stdout, proc.stderr]) s.destroy();
    switchedFrom(run, run.held.killed && code !== 0);
    reopened(run);
  };
  proc.on('close', over);
  // 'close' waits until nobody holds the output any more, and a program the shift left running can hold it for days.
  proc.on('exit', (code) => setTimeout(() => {
    over(code);
  }, EXIT_WAIT_MS).unref());
  proc.stdin.on('error', () => {});
  // (after a kill reopened() asks)
  if (session && (run.firstProc ? usage.sessions[session] || jobs.some((j) => j.sessionId === session && j.costUsd > 0) : !run.switched?.killed)) askCount(run);
  return true;
}

// ---------- names for the jobs (label.js) ----------
// The name a session has: the newest shift of it that was given one.
const labelOf = (meta) => (meta.named ? meta : jobs.find((j) => j.named && meta.sessionId && j.sessionId === meta.sessionId))?.title || '';
const toName = new Map(); // shift id -> { run, text }: the newest order of each shift that waits for its name
let naming = '', namer = null; // one call at a time: its shift, and its process
function nameJob(run, text) {
  const { meta } = run;
  if (process.env.FACTORY_NAMING === 'off' || meta.demo || meta.standing) return; // a standing order has its own title
  const had = labelOf(meta);
  if (had && !labelLib.says(text)) return;
  // Without a name so far ("yes, do it" carries on a shift from before there were names) the first order says what it is about.
  const first = had ? meta : jobs.filter((j) => meta.sessionId && j.sessionId === meta.sessionId).at(-1) || meta;
  toName.set(meta.id, { run, text: had || first.prompt === text ? text : `${first.prompt}\n\nLater:\n${text}` });
  nextName();
}
// At the start: the shifts of the last days that have none yet (from an older version), the newest of each session.
function nameRecent() {
  const seen = new Set();
  for (const j of jobs) {
    if (seen.size >= 12 || j.createdAt < Date.now() - 3 * 864e5) break;
    if (j.demo || j.standing || !j.sessionId || !j.prompt || seen.has(j.sessionId)) continue;
    seen.add(j.sessionId);
    if (!labelOf(j) && naming !== j.id && !toName.has(j.id)) nameJob({ meta: j }, j.prompt); // (not one that is being asked for)
  }
}
function nextName() {
  if (naming || shuttingDown || !toName.size) return;
  const [id, { run: { meta }, text }] = toName.entries().next().value;
  toName.delete(id);
  naming = id;
  const had = labelOf(meta);
  let out = '', proc = null, done = false;
  const finish = (code) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    naming = '';
    namer = null;
    const label = code === 0 ? labelLib.cleanLabel(out) : '';
    if (label && owner && !toName.has(id) && jobs.includes(meta)) {
      meta.title = label;
      meta.named = true;
      settled.delete(meta); // also when the shift is over by now
      saveIndex();
      pushJobs();
    }
    nextName();
  };
  const timer = setTimeout(() => { if (proc?.pid) killTree(proc.pid); finish(1); }, NAMING_MS);
  try {
    const file = path.join(RUNS, id, 'name.md');
    fs.writeFileSync(file, labelLib.PROMPT);
    const args = [...labelLib.ARGS, '--system-prompt-file', file];
    const env = { ...process.env };
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;
    proc = spawn(CLAUDE_CMD, CLAUDE_SHELL ? args.map(shellQuote) : args, { cwd: RUNS, env, shell: CLAUDE_SHELL, windowsHide: true, detached: !IS_WIN, stdio: ['pipe', 'pipe', 'ignore'] });
    namer = proc;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => { if (out.length < 4000) out += d; });
    proc.on('error', () => finish(1));
    proc.on('close', finish);
    proc.stdin.on('error', () => {});
    proc.stdin.end(labelLib.request(text, had));
  } catch (e) { console.error('Could not name a shift:', e.message); finish(1); }
}
const NAMING_MS = 60000;

function sendMessage(id, text, opts = {}) {
  const run = live.get(id);
  if (!run) throw Object.assign(new Error('That shift is not running any more. Start a new one or continue the session.'), { status: 409 });
  text = String(text || '').trim();
  if (!text) throw Object.assign(new Error('Message is empty'), { status: 400 });
  if (run.meta.demo) {
    emit(run, { kind: 'job.message', text });
    return;
  }
  if (!canWrite(run)) throw Object.assign(new Error('This shift is closing'), { status: 409 });
  // A manual follow-up replaces the automatic one.
  if (!opts.auto) { cancelSchedule(id); run.meta.resumeAttempt = 0; run.meta.netAttempt = 0; run.goOns = 0; }
  run.meta.pausedUntil = null;
  if (canReopen(run)) reopen(run); // while something still runs, it goes to the session as it is
  if (run.held) (run.unsent ||= []).push(text);
  writeTurn(run, text);
  emit(run, { kind: 'job.message', text, queued: run.meta.status === 'running', ...(opts.auto ? { auto: true } : {}) });
  setStatus(run, 'running');
  if (!opts.auto) nameJob(run, text);
}

// Close stdin: Claude finishes the current turn and exits on its own.
function endShift(id, reason = 'user') {
  const run = live.get(id);
  if (!run) return false;
  if (!run.proc) return stopRun(id);
  const o = reason === 'user' && run.meta.standing && standing.find((x) => x.id === run.meta.standing.id);
  if (o && o.on) {
    // Clocking out a round is the owner's word: the order rests from now on, and the plan of a limit pause goes with it.
    setStanding(o, false);
    if (run.meta.pausedUntil) { run.meta.pausedUntil = null; emit(run, { kind: 'job.resumeCancelled' }); }
  }
  if (run.closing && reason !== 'user') return true; // told already: an idle close does not take the owner's place
  run.closing = reason;
  run.quietFrom = awake();
  clearTimeout(run.idleTimer);
  emit(run, { kind: 'job.closing', reason });
  try { run.proc.stdin.end(); } catch { /* already closed */ }
  return true;
}

const DEMO_MAX_SPEED = Number(process.env.FACTORY_DEMO_MAX_SPEED) || 4; // tests run a whole demo in seconds
function runDemo(body) {
  // The scenario decides the factory label: scripted workers do not come from whatever factory is selected.
  // body.seed (optional) makes the run repeatable: same prompt and seed, same shift.
  const { prompt, timeline, scenario, profileId, seed } = buildTimeline(body.prompt, body.seed);
  const meta = newMeta({ ...body, prompt, profileId }, true);
  meta.building = buildingsLib.pick(meta, body.building, liveMetas(), jobs);
  meta.scenario = scenario;
  meta.seed = seed;
  const run = startRun(meta);
  const speed = Math.max(0.25, Math.min(DEMO_MAX_SPEED, Number(body.speed) || 1));
  // A scenario with background workers has more than one `result`; the shift ends after the last one.
  const lastResult = timeline.reduce((n, e, i) => (e.raw.type === 'result' ? i : n), -1);
  timeline.forEach(({ at, raw }, i) => {
    run.timers.push(setTimeout(() => {
      if (run.ended) return;
      handleRaw(run, raw);
      if (i === lastResult) run.timers.push(setTimeout(() => endRun(run, 'done'), 400));
    }, at / speed));
  });
  return meta;
}

// The launcher ends these before it starts another server, should this one fail.
const sessions = new Map(); // process number -> when it was started
function tellSessions(pid, over) {
  if (!pid) return;
  if (over) sessions.delete(pid); else sessions.set(pid, Date.now());
  if (LAUNCHED && process.connected) process.send({ sessions: [...sessions].map(([p, at]) => ({ pid: p, at })) }, () => {});
}

const killing = new Set(); // Windows: what taskkill still works on. It ends with this server (shutdown)
let killFailed = false;
function killTree(pid) {
  if (IS_WIN) { const k = execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (e) => { killing.delete(k); if (e) killFailed = true; }); killing.add(k); }
  else { try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } } }
}

function stopRun(id) {
  const run = live.get(id);
  if (!run) return false;
  run.stopping = true;
  run.timers.forEach(clearTimeout);
  if (run.proc && run.proc.pid) {
    killTree(run.proc.pid); // only our own child process tree
    run.timers.push(setTimeout(() => { if (!run.ended) endRun(run, 'stopped'); }, 4000));
  } else {
    endRun(run, 'stopped');
  }
  return true;
}

// ---------- auto-resume after usage limits ----------
const scheduleTimers = new Map();
// Forget any pending auto-resume for a shift (stopped, deleted, or continued by hand).
function cancelSchedule(jobId) {
  const gone = schedule.filter((s) => s.jobId === jobId && s.kind !== 'round'); // a planned round belongs to its order, not to the last shift
  if (!gone.length) return false;
  for (const s of gone) { clearTimeout(scheduleTimers.get(s.id)); scheduleTimers.delete(s.id); }
  schedule = schedule.filter((s) => !gone.includes(s));
  saveSchedule();
  pushJobs();
  return true;
}
// Auto-resume never fires sooner than RESUME_MIN_MS, doubling with every consecutive auto-resume that hit the limit
// again, and gives up after RESUME_MAX_TRIES. (A reset time already in the past, such as the old "limit reached|<epoch>"
// form or "resets in 0m", once made it send a real Claude turn about every second.)
const RESUME_MIN_MS = Number(process.env.FACTORY_RESUME_MIN_MS || 5 * 60000);
const RESUME_MAX_TRIES = 6;
const RESUME_RETRY_MS = 10 * 60000; // a resume that could not start (folder gone, shift closing) tries again this much later
const RESUME_MAX_FAILS = 3;
function scheduleResume(run, resetAt, text) {
  const now = Date.now();
  const attempt = run.meta.resumeAttempt || 0;
  if (attempt >= RESUME_MAX_TRIES) {
    run.meta.pausedUntil = null;
    cancelSchedule(run.meta.id);
    emit(run, { kind: 'job.stderr', text: `Auto-resume failed: the usage limit was still in place after ${attempt} tries, so the factory stopped trying. Continue this shift by hand once the limit resets.` });
    return;
  }
  // "resets 2:30am" read just after 2:30 (clock skew with the server) rolls to tomorrow; treat it as resetting now.
  if (text && resetAt - now > 23 * 3600e3) {
    const fromHourAgo = parseReset(text, now - 3600e3);
    if (fromHourAgo != null && fromHourAgo <= now) resetAt = now;
  }
  const at = Math.max(resetAt + 90 * 1000, now + RESUME_MIN_MS * 2 ** attempt); // give the window a moment to actually reset
  plan(run, { ...entryFor(run.meta, 'limit', at), attempt });
}
// Everything a resume needs to know about its shift. kind: 'limit' (a usage limit), 'network' (the connection was
// lost) or 'restart' (the server went away under it).
function entryFor(meta, kind, at) {
  return {
    id: 'r-' + crypto.randomBytes(3).toString('hex'), kind, at, jobId: meta.id, sessionId: meta.sessionId,
    title: meta.title, cwd: meta.cwd, mode: meta.mode, model: meta.model, profileId: meta.profileId,
    maxWorkers: meta.maxWorkers, delegate: meta.delegate, guard: meta.guard,
    netAttempt: meta.netAttempt || 0, restarts: meta.restarts || 0, ...(meta.standing ? { standing: meta.standing.id } : {}),
  };
}
// A turn lost to the connection: try again soon, and later each time. fireSchedule waits until Claude can be reached, so a
// night offline costs one try, not all of them.
const NET_MAX_TRIES = 12;
const NET_UNIT_MS = Number(process.env.FACTORY_NET_RETRY_MS || 60000);
const lostConnection = (run, ev) => !!ev.isError && !ev.limitHit && overnight.isConnectionTrouble(ev.result || run.turnErr);
const mayRetry = (run) => !!run.meta.autoResume && !run.meta.demo && !run.stopping && !run.guardStopped;
const canRetry = (run) => mayRetry(run) && (run.meta.netAttempt || 0) < NET_MAX_TRIES;
function scheduleRetry(run) {
  if (!mayRetry(run)) return;
  const n = run.meta.netAttempt || 0;
  if (!canRetry(run)) {
    run.meta.pausedUntil = null;
    cancelSchedule(run.meta.id);
    emit(run, { kind: 'job.stderr', text: `Auto-resume failed: Claude could not be reached after ${n} tries, so the factory stopped trying. Continue this shift by hand once the connection is back.` });
    return;
  }
  const entry = entryFor(run.meta, 'network', Date.now() + overnight.retryDelay(n, NET_UNIT_MS));
  // Lost before the session even opened: a new order is sent again as it was written, there is nothing to go back to.
  if (!run.norm.sessionId) entry.prompt = run.meta.prompt;
  entry.attempt = run.meta.resumeAttempt || 0;
  entry.netAttempt = n + 1;
  plan(run, entry);
}
function plan(run, entry) {
  run.meta.pausedUntil = entry.at;
  run.meta.pausedFor = entry.kind;
  run.cut = true;
  // One resume per shift: a second limit notice replaces the first one's entry, and its timer goes too (it used to stay
  // armed, so the same shift was resumed twice into the same folder).
  for (const s of schedule) if (s.jobId === run.meta.id) { clearTimeout(scheduleTimers.get(s.id)); scheduleTimers.delete(s.id); }
  schedule = schedule.filter((s) => s.jobId !== run.meta.id);
  schedule.push(entry);
  saveSchedule();
  armSchedule(entry);
  emit(run, { kind: 'job.paused', resumeAt: entry.at, why: entry.kind });
  pushJobs();
}
// The helpers a pause cut off, for the message that ends it. run.cutBefore: those of the shift this one resumes, until the
// Foreman has had a turn to act on them.
function cutHelpers(run, open) {
  const known = new Set([...run.norm.workers.values()].map((w) => w.taskId));
  return [...(run.cutBefore || []).filter((h) => !h.id || !known.has(h.id)), ...run.norm.unfinished(open)];
}
// They are kept in the plan, which is saved, and followed while the shift waits: a helper may end after the Foreman did.
function noteCut(run) {
  const entry = run.meta.pausedUntil && schedule.find((s) => s.jobId === run.meta.id);
  if (!entry) return;
  const helpers = cutHelpers(run);
  if (JSON.stringify(helpers) === JSON.stringify(entry.helpers || [])) return;
  entry.helpers = helpers;
  saveSchedule();
}
// A helper died on the limit or the network. Only the end of the turn shows if that pauses the shift too: then job.paused
// says it. If not, this tells the inbox why the helper stopped.
function tellCut(run) {
  const news = run.cutNews || [];
  run.cutNews = [];
  if (!run.meta.pausedUntil) for (const { workerId, reason } of news) emit(run, { kind: 'worker.cut', workerId, reason });
}
const PLAN_MIN_MS = Number(process.env.FACTORY_PLAN_MIN_MS) || 1000;
function armSchedule(entry) {
  clearTimeout(scheduleTimers.get(entry.id));
  const ms = Math.max(PLAN_MIN_MS, entry.at - Date.now());
  // setTimeout caps near 24.8 days; re-arm in chunks for long waits.
  scheduleTimers.set(entry.id, setTimeout(() => {
    if (!schedule.includes(entry)) { scheduleTimers.delete(entry.id); return; } // replaced or cancelled meanwhile
    if (entry.at - Date.now() > 2000) return armSchedule(entry);
    fireWhenOnline(entry);
  }, Math.min(ms, 2 ** 31 - 1)));
}
// Timers fire the moment a laptop wakes up, often before its Wi-Fi is back, and a shift started then fails at once. So a
// resume waits until Claude can be reached, and until the shift's old process is really gone (a restarted server).
const ONLINE_EVERY_MS = Number(process.env.FACTORY_ONLINE_EVERY_MS || 20000);
const ORPHAN_WAIT_MS = Number(process.env.FACTORY_ORPHAN_WAIT_MS || 3 * 60000); // not for ever: the number may belong to another program by now
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
async function fireWhenOnline(entry) {
  if (draining) return; // the entry is saved: the next server starts it
  const waiting = entry.pid && Date.now() - entry.at < ORPHAN_WAIT_MS && alive(entry.pid);
  const ready = !waiting && await overnight.reachable();
  if (!schedule.includes(entry) || shuttingDown || !owner || draining) return; // fired by hand or cancelled meanwhile
  if (!ready) {
    if (!waiting && !entry.offline) { entry.offline = true; console.log(`"${entry.title}" waits for the connection to come back`); pushJobs(); }
    clearTimeout(scheduleTimers.get(entry.id));
    scheduleTimers.set(entry.id, setTimeout(() => fireWhenOnline(entry), ONLINE_EVERY_MS));
    return;
  }
  entry.offline = false;
  fireOrRetry(entry);
}
function fireOrRetry(entry) {
  try { fireSchedule(entry); } catch (e) {
    // The entry is kept: try again later, and give up (visibly) after a few failures.
    entry.fails = (entry.fails || 0) + 1;
    entry.error = e.message;
    console.error('auto-resume failed:', e.message);
    if (entry.fails >= RESUME_MAX_FAILS) dropEntry(entry);
    else { entry.at = Date.now() + RESUME_RETRY_MS; armSchedule(entry); saveSchedule(); }
    broadcast({ type: 'schedule.failed', id: entry.id, jobId: entry.jobId, title: entry.title, error: e.message, gaveUp: entry.fails >= RESUME_MAX_FAILS });
    const run = live.get(entry.jobId);
    if (run) emit(run, { kind: 'job.stderr', text: `Auto-resume failed: ${e.message}` });
    pushJobs();
  }
}
function dropEntry(entry) {
  clearTimeout(scheduleTimers.get(entry.id));
  scheduleTimers.delete(entry.id);
  schedule = schedule.filter((s) => s.id !== entry.id);
  saveSchedule();
}
const RESUME_WHY = {
  limit: 'Your usage limit has reset.',
  network: 'The connection was lost for a while and is back.',
  restart: 'The factory was restarted while you were working: helpers and background commands that were running are gone, so check what they finished.',
};
const cutText = (helpers) => (helpers.length ? ` These helpers were cut off before they finished: ${helpers.map((h) => `"${h.job}" (${h.type}${h.id ? `, id ${h.id}` : ''})`).join('; ')}. First look at what they finished, and check whether someone else has done the job since. Then continue each one that is still needed with SendMessage to its id where that is possible, and hire a new one only if that fails.` : '');
let firing = null; // the plan that is being carried out: if its round fails at once, roundEnded() plans the next one
// Starts the resume. Throws (and keeps the entry) if it could not start, so "Resume now" can say why.
function fireSchedule(entry) {
  clearTimeout(scheduleTimers.get(entry.id));
  scheduleTimers.delete(entry.id);
  const run = live.get(entry.jobId), here = run && run.proc && !run.closing;
  const helpers = here ? cutHelpers(run, false) : entry.helpers || []; // in a session that is still open, a helper at work goes on by itself
  const msg = entry.prompt || `${RESUME_WHY[entry.kind] || RESUME_WHY.limit}${cutText(helpers)} Continue exactly where you left off and finish the original order.`;
  const attempt = (entry.attempt || 0) + (entry.kind === 'limit' || !entry.kind ? 1 : 0);
  if (here) {
    sendMessage(entry.jobId, msg, { auto: true });
    for (const w of run.norm.workers.values()) w.told = !!w.cut;
    run.meta.resumeAttempt = attempt;
    run.meta.netAttempt = entry.netAttempt || 0;
  } else if (entry.standing) {
    // A round cut off by a limit, the network or a restart is not resumed: a new session reads the state file instead.
    const o = standing.find((x) => x.id === entry.standing);
    const old = o && o.on && roundOf(o);
    if (old) {
      // The last round is still there: told to end, but held open by something it had started, or back at work by itself. The
      // plan stays, and a round that has nothing open goes now.
      const busy = old.turnActive || openWork(old);
      if (old.closing && !busy && !old.stuck) killStuck(old, 'unclosed');
      entry.at = Date.now() + (busy ? 60000 : 5000);
      armSchedule(entry);
      saveSchedule();
      return pushJobs();
    }
    firing = entry;
    try { if (o && o.on) startRound(o, { resumeAttempt: attempt, netAttempt: entry.netAttempt, restarts: entry.restarts }); } finally { firing = null; }
  } else {
    const base = String(entry.title || '').replace(/\s*\(resumed\)$/, '');
    const meta = runReal(
      { prompt: msg, cwd: entry.cwd, mode: entry.mode, model: entry.model, profileId: entry.profileId, maxWorkers: entry.maxWorkers, delegate: entry.delegate, guard: entry.guard ?? undefined, resumeSessionId: entry.sessionId, autoResume: true },
      { title: base ? `${base.slice(0, 80)} (resumed)` : '', resumedFromJob: entry.jobId, resumeAttempt: attempt, netAttempt: entry.netAttempt, restarts: entry.restarts },
    );
    const next = live.get(meta.id); // gone already if Claude Code could not be started
    if (next) next.cutBefore = helpers;
  }
  dropEntry(entry);
  pushJobs();
}
// After a restart, the shifts that were cut off carry on by themselves, a little apart from each other.
const RESTART_WAIT_MS = Number(process.env.FACTORY_RESTART_WAIT_MS || 15000);
interrupted.forEach((j, i) => {
  const e = { ...entryFor(j, 'restart', Date.now() + RESTART_WAIT_MS * (i + 1)), sessionId: j.sessionId || j.resumeFrom, pid: j.pid, attempt: j.resumeAttempt || 0, restarts: (j.restarts || 0) + 1 };
  schedule.push(e); // ownWhenAlone() saves and arms it
});

// ---------- standing orders (logic in standing.js) ----------
const roundOf = (o) => [...live.values()].find((r) => r.meta.standing?.id === o.id);
function startRound(o, extra = {}) {
  if (roundOf(o)) return;
  const meta = runReal(
    { prompt: standingLib.roundPrompt(o, o.round + 1), cwd: o.cwd, mode: o.mode, profileId: o.profileId, maxWorkers: o.maxWorkers || undefined, delegate: true, autoResume: true },
    { ...extra, title: `${o.title} · round ${o.round + 1}`, standing: { id: o.id, round: o.round + 1 }, effort: o.effort, lean: !o.allTools },
  );
  o.round += 1;
  o.lastJobId = meta.id;
  saveStanding();
  pushJobs();
}
function planRound(o, wait) {
  dropRounds(o);
  const entry = { id: 'r-' + crypto.randomBytes(3).toString('hex'), kind: 'round', at: Date.now() + wait, jobId: o.lastJobId, title: o.title, standing: o.id };
  schedule.push(entry);
  saveSchedule();
  armSchedule(entry);
}
function dropRounds(o) { for (const s of schedule.filter((x) => x.standing === o.id)) dropEntry(s); }
function setStanding(o, on) {
  o.on = on;
  dropRounds(o);
  if (on) { o.weak = 0; o.idle = 0; if (!roundOf(o)) planRound(o, 0); }
  saveStanding();
  pushJobs();
}
function roundEnded(run, status) {
  const o = standing.find((x) => x.id === run.meta.standing.id);
  if (!o || !o.on) return;
  // Stop is the owner's word: the order rests until it is started again. (Clock out: endShift() has seen to it.)
  if (status === 'stopped' && !run.guardStopped) return setStanding(o, false);
  if (schedule.some((s) => s.standing === o.id && s !== firing)) return; // paused by a limit or the network: that entry starts the next one
  const last = run.last || { isError: true };
  const n = standingLib.next(o, { ...last, isError: last.isError || status === 'failed', ms: run.meta.durationMs });
  o.weak = n.weak; o.idle = n.idle;
  planRound(o, Math.max(n.wait * ROUND_GAP, 0));
  saveStanding();
  pushJobs();
}
const ROUND_GAP = Number(process.env.FACTORY_ROUND_GAP || 1); // tests shrink every wait
// After a restart, and as a safety net: an order that is on always has a round working or planned.
function keepStanding(wait) { for (const o of standing) if (o.on && !roundOf(o) && !schedule.some((s) => s.standing === o.id)) { planRound(o, wait); pushJobs(); } }
// A session that hangs, or does not go when it is told to, would hold its order up for ever (standing.js stuck()).
const gone = (proc) => proc.exitCode != null || !!proc.signalCode; // ended by itself: its number may be another program's now
const openWork = (run) => run.bgTasks > 0 || [...run.norm.workers.values()].some((w) => !w.done);
function endStuck() {
  for (const run of live.values()) {
    if (!run.proc || run.stopping || run.stuck) continue;
    const why = standingLib.stuck({ round: !!run.meta.standing, turn: run.turnActive, spoke: !!run.lastRawAt, closing: !!run.closing, open: openWork(run), quiet: awake() - run.quietFrom });
    if (why) killStuck(run, why);
  }
}
function killStuck(run, why) {
  if (gone(run.proc)) return;
  run.stuck = why;
  emit(run, { kind: 'job.stderr', text: standingLib.STUCK_TEXT[why] });
  killTree(run.proc.pid);
  run.timers.push(setTimeout(() => run.finish(1), 4000));
}
setInterval(() => {
  awake();
  if (shuttingDown || !owner) return;
  endStuck();
  keepStanding(60000);
  tryRestart();
}, TICK_MS).unref();
// Called whenever this server has got its port. All it does by itself starts here.
function ownWhenAlone() {
  if (after && alive(after)) return setTimeout(ownWhenAlone, 100);
  after = 0;
  owner = true;
  if (!fs.existsSync(CREW)) flushSync(CREW, crew);
  if (interrupted.length) saveSchedule();
  setTimeout(() => packRest().catch((e) => console.error('Shift logs left unpacked:', e.message)), 5000).unref();
  for (const e of schedule) armSchedule(e);
  keepStanding(RESTART_WAIT_MS);
  pushJobs();
  harbor.begin();
  setTimeout(nameRecent, Number(process.env.FACTORY_NAME_RECENT_MS || 3000)).unref();
}
// Its number alone does not tell: Windows gives the number of an ended process to another program within seconds. So the
// launcher says when the old server has ended, and without one the old server's line to this one closes.
if (after) process.on(LAUNCHED ? 'message' : 'disconnect', (m) => { if (!LAUNCHED || m === 'alone') after = 0; });

// ---------- the harbor ----------
// Ideas from videos, by the owner's own program (harbor.js, docs/HARBOR.md). Without data/harbor.json it does nothing. A
// check is no shift: a restart does not wait for it but ends it, and the next server makes a new one.
const harbor = createHarbor({
  file: path.join(DATA, 'harbor.json'), saved: readJSON(HARBOR_STATE, null), parse: parseFile, kill: killTree, running: tellSessions, hold: () => !!draining,
  save: () => writeJSONAtomic(HARBOR_STATE, () => harbor.toSave()), changed: (view) => broadcast({ type: 'harbor', harbor: view }), said: (line) => broadcast({ type: 'harbor', line }),
  firstMs: Number(process.env.FACTORY_HARBOR_FIRST_MS || 5000),
});

// ---------- restart when idle ----------
// For an update: what is running finishes, nothing starts by itself meanwhile, then a new server takes over and goes on with
// the plans. Shifts that only wait for an order are clocked out after 10 minutes at most (Continue picks them up again). An
// order given by hand still starts, and the restart waits for it, but not for ever: planned rounds stand still meanwhile.
// This server stops owning, starts the new one and ends when that answers; only then does the new one own. If it fails, this one
// makes sure that it is gone, takes the port back and carries on.
const RESTART_CODE = 85; // tells the launcher (bin/lotlworks.js) that the new server has taken over
const HANDOVER_MS = Number(process.env.FACTORY_HANDOVER_MS || 30000);
const RESTART_LOG = path.join(DATA, 'restart.log'); // what a server that was started by its predecessor prints
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function askRestart(on) {
  if (on === !!draining) return; // asking again and again must not start the waits again
  draining = on ? { since: awake(), alone: 0, trying: false } : null;
  if (on) restartNote = null;
  for (const r of live.values()) if (r.proc && !r.turnActive && !r.closing) armIdle(r);
  if (on) setImmediate(tryRestart); else for (const e of schedule) armSchedule(e);
  pushJobs();
}
async function giveUpRestart(why, details = '') {
  console.error(`Restart given up: ${why}.`, details);
  if (!owner) {
    listenTries = 120;
    server.listen(PORT, HOST);
    await new Promise((r) => server.once('listening', r));
  }
  askRestart(false);
  restartNote = { text: why, at: Date.now() };
  pushJobs();
}
async function tryRestart() {
  const d = draining;
  if (!d || d.trying || shuttingDown || !owner) return;
  if (live.size) {
    const now = awake();
    const runs = [...live.values()];
    d.alone = runs.some((r) => r.meta.standing) ? 0 : d.alone || now;
    const why = standingLib.restartGivenUp({ waited: now - d.since, alone: d.alone && now - d.alone, titles: runs.map((r) => r.meta.title) });
    if (why) giveUpRestart(why);
    return;
  }
  d.trying = true;
  try { await handOver(d); } catch (e) { if (draining === d) await giveUpRestart(e.message, e.details); }
  d.trying = false;
}
const trouble = (message, details) => Object.assign(new Error(message), { details });
async function handOver(d) {
  // An update that does not even load costs no closed port: the files are tried first.
  const bad = await new Promise((r) => execFile(process.execPath, [__filename], { env: { ...process.env, FACTORY_CHECK: '1' }, windowsHide: true, timeout: 60000 }, (e, out, err) => r(e && (err || e.message))));
  if (draining !== d || live.size) return; // taken back, or an order by hand came first
  if (bad) throw trouble('the new version does not load', bad);
  owner = false; // nothing starts and nothing is written any more, but for the one last save
  await Promise.all(flushing.values());
  const saving = () => [...writers.values()].some((w) => w.busy);
  for (let i = 0; i < 100 && saving(); i++) await pause(50);
  if (saving() || !saveAll()) {
    owner = true;
    for (const save of [saveIndex, saveSchedule, saveStanding, saveCrew, saveConfig, saveUsage, harbor.save]) save();
    throw trouble('the lists could not be saved');
  }
  harbor.stop();
  for (const res of clients) res.end();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections?.();
  await Promise.race([closed, pause(3000)]);
  const from = fs.existsSync(RESTART_LOG) ? fs.statSync(RESTART_LOG).size : 0;
  const next = startNext();
  try { await answering(next); } catch (e) {
    // Ours again only once it is gone for certain: two servers would start every round twice.
    for (let i = 0; !next.gone; i++) {
      if (next.pid && i % 100 === 0) killTree(next.pid);
      if (i === 100) console.error(`${e.message}, and it (process ${next.pid || 'unknown'}) has not ended yet. No round starts until it has.`);
      await pause(100);
    }
    if (!LAUNCHED) e.details = fs.readFileSync(RESTART_LOG).subarray(from).toString('utf8').trim().slice(-2000);
    throw e;
  }
  process.exit(LAUNCHED ? RESTART_CODE : 0);
}
// The new server: { pid, gone }, gone says that it has ended. The launcher starts it if there is one, so that it stays the parent.
function startNext() {
  const next = { pid: 0, gone: '' };
  if (LAUNCHED) {
    process.removeAllListeners('message');
    process.on('message', (m) => { if (m?.next) next.pid = m.next; if (m?.gone) next.gone = m.gone; });
    process.send({ start: true });
    return next;
  }
  const log = fs.openSync(RESTART_LOG, 'a');
  try {
    const p = spawn(process.execPath, [...process.execArgv, __filename], { detached: true, stdio: ['ignore', log, log, 'ipc'], windowsHide: true, env: { ...process.env, FACTORY_AFTER: String(process.pid) } });
    next.pid = p.pid || 0;
    p.on('error', (e) => { next.gone = e.message; });
    p.on('exit', (code) => { next.gone = `it ended with code ${code}`; });
    p.unref();
  } finally { fs.closeSync(log); }
  return next;
}
// Waits until the new server answers on our port, and still does 2 seconds later: one that falls over at once is caught while
// it owns nothing yet.
async function answering(next) {
  const pidOnPort = () => new Promise((r) => {
    http.get({ host: OWN_HOST, port: PORT, path: '/api/pid', headers: { host: `127.0.0.1:${PORT}` }, agent: false, timeout: 2000 }, (res) => {
      let s = '';
      res.on('data', (c) => { s += c; }).on('end', () => { try { r(JSON.parse(s).pid); } catch { r(0); } });
    }).on('timeout', function late() { this.destroy(); }).on('error', () => r(0));
  });
  for (let since = 0, end = Date.now() + HANDOVER_MS; ; await pause(200)) {
    if (next.gone) throw trouble(`the new version did not start: ${next.gone}`);
    if (next.pid && await pidOnPort() === next.pid) {
      if (since && Date.now() - since >= 2000) return;
      since ||= Date.now();
    } else if (Date.now() > end) throw trouble(`the new version did not answer within ${Math.round(HANDOVER_MS / 1000)} seconds`);
  }
}

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webp': 'image/webp', '.gif': 'image/gif' };

function send(res, status, obj) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(obj));
}
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`, `[::1]:${PORT}`, ...(process.env.FACTORY_ALLOWED_HOSTS || '').split(',').filter(Boolean)]);
function okHost(req) { return ALLOWED_HOSTS.has((req.headers.host || '').toLowerCase()); }
// Mutations need our custom header (forces a CORS preflight we never answer) and a same-origin Origin.
function okMutation(req) {
  if (req.headers['x-factory'] !== '1') return false;
  const o = req.headers.origin;
  if (!o) return true;
  try { return ALLOWED_HOSTS.has(new URL(o).host.toLowerCase()); } catch { return false; }
}
const RESTARTING = () => Object.assign(new Error('The factory is restarting. Try again in a moment.'), { status: 503 });
const BODY_MAX = 2000000; // bytes (a 500k-character prompt of non-ASCII text still fits)
function readBody(req) {
  return new Promise((resolve, reject) => {
    // Buffers are joined before decoding, so a UTF-8 character split across two chunks survives.
    const chunks = [];
    let bytes = 0;
    let tooBig = false;
    req.on('data', (d) => {
      if (tooBig) return;
      bytes += d.length;
      if (bytes > BODY_MAX) { tooBig = true; reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(d);
    });
    req.on('end', () => {
      if (tooBig) return;
      if (!owner) return reject(RESTARTING()); // the hand-over began while this was on its way
      const s = Buffer.concat(chunks).toString('utf8');
      let v;
      try { v = s ? JSON.parse(s) : {}; } catch (e) { return reject(Object.assign(e, { status: 400 })); }
      if (!v || typeof v !== 'object' || Array.isArray(v)) return reject(Object.assign(new Error('Body must be a JSON object'), { status: 400 }));
      resolve(v);
    });
  });
}

const server = http.createServer(async (req, res) => {
  if (!okHost(req)) { res.writeHead(403); return res.end('forbidden'); }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    if (p === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'hello', beat: BEAT_MS, usage: usageView(), ...publicState(), factories: namesLib.publicFactories(config.factories) })}\n\n`);
      res.rows = url.searchParams.has('rows');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/harbor' && req.method === 'GET') return send(res, 200, harbor.view());
    if (p === '/api/pid' && req.method === 'GET') return send(res, 200, { pid: process.pid });
    if (p === '/api/state' && req.method === 'GET') {
      return send(res, 200, {
        ...publicState(), usage: usageView(), defaultCwd: DEFAULT_CWD, recentCwds: config.recentCwds || [], claude: CLAUDE, crew,
        settings: publicSettings(),
        staff: config.staff, staffDefaults: staffLib.STAFF_DEFAULTS, factories: namesLib.publicFactories(config.factories),
        options: { morphs: crewLib.MORPHS, hats: crewLib.HATS, staffHats: staffLib.STAFF_HATS, toolsets: Object.keys(crewLib.TOOLSETS), models: crewLib.MODELS },
        platform: process.platform, pid: process.pid,
      });
    }
    let m;
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/events$/)) && req.method === 'GET') {
      // ?after=<seq>: only what came after it. ?kinds=a,b: only those events (the Shift log's crew portraits need two kinds
      // out of a history of megabytes, the Reports four).
      await eventsOnDisk(m[1]);
      const after = Number(url.searchParams.get('after')) || 0;
      const kinds = (url.searchParams.get('kinds') || '').split(',').filter((k) => /^[\w.]+$/.test(k));
      return await history.sendEvents(res, eventsFile(m[1]), m[1], { after, kinds });
    }
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/raw$/)) && req.method === 'GET') {
      const f = path.join(JOBS, m[1] + '.raw.jsonl');
      const file = await openPacked(f).catch(() => fs.promises.open(f, 'r').then((fh) => fh.createReadStream())).catch(() => openPacked(f)).catch(() => null); // the plain one can go between two looks
      if (!file) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'content-disposition': `attachment; filename="${m[1]}.raw.jsonl"` });
      return pipeline(file, res, () => {}); // a reader that goes away closes the file too
    }
    // One worker's full conversation (or the foreman's), read from the raw stream. A live shift's last line may be
    // half written: buildTranscript skips anything that does not parse.
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/transcript$/)) && req.method === 'GET') {
      const worker = url.searchParams.get('worker') || '';
      if (!/^[\w-]+$/.test(worker)) return send(res, 400, { error: 'worker must be a tool use id or foreman' });
      const lines = await history.rawLines(rawFile(m[1]));
      const t = buildTranscript(lines, { worker });
      if (lines.damaged) t.items.push({ kind: 'text', text: '[Lotlworks] The stored log of this shift is damaged. This is what could still be read: the rest is missing, and the last lines may be wrong.' });
      // ?from=<n>: the page has the first n items already (it asks a live shift every few seconds)
      const n = Number(url.searchParams.get('from')) || 0, from = n > 0 && n <= t.items.length ? n : 0;
      return await history.sendList(res, { worker: t.worker, from, workers: listWorkers(lines) }, 'items', from ? t.items.slice(from) : t.items);
    }
    // The whole shift as a readable dossier (md) or as data (json). Live shifts export what exists so far.
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/export$/)) && req.method === 'GET') {
      const format = url.searchParams.get('format') || 'md';
      if (format !== 'md' && format !== 'json') return send(res, 400, { error: 'format must be md or json' });
      const meta = jobs.find((j) => j.id === m[1]);
      if (!meta) return send(res, 404, { error: 'not found' });
      await eventsOnDisk(m[1]);
      const events = await history.readEvents(eventsFile(m[1]), m[1], format === 'md' ? EXPORT_KINDS : []).catch(() => []); // no events yet
      const name = `lotlworks-${m[1]}.${format}`;
      const body = format === 'md' ? buildMarkdown(meta, events) : JSON.stringify({ meta, events }, null, 1);
      res.writeHead(200, { 'content-type': format === 'md' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' });
      return res.end(body);
    }
    if (p === '/api/crew' && req.method === 'GET') return send(res, 200, { crew });
    if (p === '/api/staff' && req.method === 'GET') return send(res, 200, { staff: config.staff, defaults: staffLib.STAFF_DEFAULTS });

    if (req.method === 'POST' || req.method === 'DELETE' || req.method === 'PUT') {
      if (!okMutation(req)) return send(res, 403, { error: 'forbidden' });
      if (shuttingDown || !owner) throw RESTARTING();
      // Restart once nothing is running (POST), or take that back (DELETE). From this computer only.
      if (p === '/api/restart' && (req.method === 'POST' || req.method === 'DELETE')) {
        if (!/^(::1$|(::ffff:)?127\.)/.test(req.socket.remoteAddress || '')) return send(res, 403, { error: 'forbidden' });
        askRestart(req.method === 'POST');
        return send(res, 200, { restarting: !!draining, live: [...live.keys()] });
      }
      if (p === '/api/jobs' && req.method === 'POST') {
        const body = await readBody(req);
        if (!body.demo && !String(body.prompt || '').trim()) return send(res, 400, { error: 'Prompt is empty' });
        const meta = body.demo ? runDemo(body) : runReal(body);
        // Continued by hand while an automatic resume of the same session was still planned: one of them is enough.
        if (meta.resumeFrom) for (const s of schedule.filter((x) => x.sessionId === meta.resumeFrom)) cancelSchedule(s.jobId);
        return send(res, 200, { job: meta });
      }
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/message$/)) && req.method === 'POST') {
        const body = await readBody(req);
        sendMessage(m[1], body.text);
        return send(res, 200, { ok: true });
      }
      // From the shift itself, after each command (see output.js).
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/output$/)) && req.method === 'POST') {
        if (!outputLib.fromHere(req.socket) || !live.has(m[1])) return send(res, 403, { error: 'forbidden' });
        return send(res, 200, await outputLib.shorten(await readBody(req), path.join(claudeDir(), 'projects')));
      }
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/end$/)) && req.method === 'POST') return send(res, 200, { ended: endShift(m[1]) });
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/stop$/)) && req.method === 'POST') return send(res, 200, { stopped: stopRun(m[1]) });
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)$/)) && req.method === 'DELETE') {
        if (live.has(m[1])) return send(res, 409, { error: 'Shift is still running' });
        jobs = jobs.filter((j) => j.id !== m[1]);
        cancelSchedule(m[1]);
        await removeShiftFiles(m[1]);
        saveIndex();
        pushJobs();
        return send(res, 200, { ok: true });
      }
      // The harbor: check for new videos now, and what the owner did with an idea.
      if (p === '/api/harbor/check' && req.method === 'POST') {
        const status = harbor.check((await readBody(req)).reload === true);
        return send(res, status, status === 202 ? { ok: true } : { error: status === 409 ? 'A check is already under way.' : harbor.view().problem || 'The harbor is not set up.' });
      }
      if ((m = p.match(/^\/api\/harbor\/ideas\/([\w.-]+)$/)) && req.method === 'POST') {
        const body = await readBody(req), status = harbor.setState(m[1], body.state, body.jobId);
        return send(res, status, status === 200 ? { ok: true } : { error: status === 404 ? 'not found' : 'state must be new, sent or dismissed, and jobId the id of a shift' });
      }
      // Standing orders: create, change, start, stop ({ now: true } also stops the round that is working), delete.
      if (p === '/api/standing' && req.method === 'POST') {
        const o = standingLib.clean(await readBody(req));
        if (!fs.existsSync(o.cwd) || !fs.statSync(o.cwd).isDirectory()) return send(res, 400, { error: `Folder not found: ${o.cwd}` });
        standing.push(o);
        setStanding(o, true);
        return send(res, 200, { order: o });
      }
      if ((m = p.match(/^\/api\/standing\/([\w-]+)(?:\/(start|stop))?$/))) {
        const o = standing.find((x) => x.id === m[1]);
        if (!o) return send(res, 404, { error: 'not found' });
        const body = await readBody(req);
        if (m[2] && req.method === 'POST') {
          setStanding(o, m[2] === 'start');
          if (m[2] === 'stop' && body.now) for (const r of [...live.values()]) if (r.meta.standing?.id === o.id) stopRun(r.meta.id);
          return send(res, 200, { order: o });
        }
        if (!m[2] && req.method === 'PUT') { Object.assign(o, standingLib.clean(body, o)); saveStanding(); pushJobs(); return send(res, 200, { order: o }); }
        if (!m[2] && req.method === 'DELETE') { setStanding(o, false); standing = standing.filter((x) => x !== o); saveStanding(); pushJobs(); return send(res, 200, { ok: true }); }
      }
      if (p === '/api/crew' && req.method === 'PUT') {
        const body = await readBody(req);
        // Keep server-side stats; the client never edits them.
        const stats = new Map(crew.hires.map((h) => [h.id, h.stats]));
        const next = crewLib.cleanCrew(body.crew || {});
        for (const h of next.hires) h.stats = stats.get(h.id) || h.stats;
        crew = next;
        saveCrew();
        broadcast({ type: 'crew', crew });
        return send(res, 200, { crew });
      }
      if (p === '/api/crew/reset' && req.method === 'POST') {
        crew = crewLib.seedCrew();
        saveCrew();
        broadcast({ type: 'crew', crew });
        return send(res, 200, { crew });
      }
      if (p === '/api/settings' && req.method === 'PUT') {
        const body = await readBody(req);
        if (body.idleMinutes != null) config.idleMinutes = Math.max(0, Math.min(1440, Number(body.idleMinutes) || 0));
        if (body.autoResume != null) config.autoResume = !!body.autoResume;
        if (body.guard != null) config.guard = guardLib.normalizeGuard(body.guard);
        for (const [k, clean] of Object.entries(CLEAN)) if (body[k] != null) config[k] = clean(body[k]);
        saveConfig();
        // Re-arm the idle close of shifts that are already waiting, so the new setting applies to them too.
        if (body.idleMinutes != null) for (const r of live.values()) if (r.proc && !r.turnActive && !r.closing && !r.ended) armIdle(r);
        return send(res, 200, { settings: publicSettings() });
      }
      // Rename or restyle the built-in staff: { foreman?: { name?, morph?, hat? } | null, secretary?: ..., harborer?: ... }
      // (null = back to the default). Their instructions cannot be changed; any other field is refused (400).
      if (p === '/api/staff' && req.method === 'PUT') {
        const body = await readBody(req);
        const patch = body.staff ?? body;
        config.staff = staffLib.applyStaffPatch(config.staff, patch);
        // the shared Foreman is every factory's; one factory's own is set with PUT /api/factories/<i>
        if (patch.foreman !== undefined) for (const f of config.factories) f.foreman = staffLib.applyForemanPatch(f.foreman, patch.foreman);
        saveConfig();
        broadcast({ type: 'staff', staff: config.staff });
        if (patch.foreman !== undefined) broadcast({ type: 'factories', factories: namesLib.publicFactories(config.factories) });
        return send(res, 200, { staff: config.staff });
      }
      // Set up a building: 0, 1 or 2, { name?, foreman?: { name?, morph?, hat? } | null }. An empty name and a null Foreman
      // go back to the default.
      if ((m = p.match(/^\/api\/factories\/([0-2])$/)) && req.method === 'PUT') {
        const body = await readBody(req);
        const i = Number(m[1]), f = config.factories[i];
        if (body.name !== undefined ? typeof body.name !== 'string' : body.foreman === undefined) return send(res, 400, { error: 'Name must be text' });
        const foreman = body.foreman === undefined ? f.foreman : staffLib.applyForemanPatch(f.foreman, body.foreman);
        if (body.name !== undefined) f.name = namesLib.cleanName(body.name, i);
        f.foreman = foreman;
        saveConfig();
        const factories = namesLib.publicFactories(config.factories);
        broadcast({ type: 'factories', factories });
        return send(res, 200, { factories });
      }
      // Change a live shift's limits (raise them after a warning, say). Warnings re-arm for raised limits.
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/guard$/)) && req.method === 'PUT') {
        const run = live.get(m[1]);
        if (!run || run.ended || run.guardStopped) return send(res, 404, { error: 'That shift is not running' });
        const body = await readBody(req);
        const next = guardLib.normalizeGuard(body.guard ?? body);
        guardLib.updateGuard(run.guardTally, run.meta.guard, next);
        run.meta.guard = next;
        if (!run.guardTimer) armGuardClock(run);
        emit(run, { kind: 'job.guardSet', guard: next });
        saveIndex();
        pushJobs();
        guardTick(run, null); // a lowered cap can trip at once
        return send(res, 200, { guard: next });
      }
      if ((m = p.match(/^\/api\/schedule\/([\w-]+)$/)) && req.method === 'DELETE') {
        const e = schedule.find((s) => s.id === m[1]);
        const so = e && e.standing && standing.find((x) => x.id === e.standing);
        if (so) setStanding(so, false); // cancelling the next round stops the order
        clearTimeout(scheduleTimers.get(m[1]));
        scheduleTimers.delete(m[1]);
        schedule = schedule.filter((s) => s.id !== m[1]);
        saveSchedule();
        // The shift is no longer waiting out the limit: the normal idle close applies again, and it ends as a
        // plain idle close, not as a limit pause.
        const run = e && live.get(e.jobId);
        if (run && run.meta.pausedUntil) {
          run.meta.pausedUntil = null;
          emit(run, { kind: 'job.resumeCancelled' });
          if (run.proc && !run.turnActive && !run.closing && !run.ended) armIdle(run);
        }
        pushJobs();
        return send(res, 200, { ok: true });
      }
      if ((m = p.match(/^\/api\/schedule\/([\w-]+)\/now$/)) && req.method === 'POST') {
        const e = schedule.find((s) => s.id === m[1]);
        if (!e) return send(res, 404, { error: 'not found' });
        try { fireSchedule(e); } catch (err) {
          armSchedule(e); // keep the pending resume
          throw err;
        }
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not found' });
    }

    // static
    let rel;
    try { rel = p === '/' ? 'index.html' : decodeURIComponent(p); } catch { res.writeHead(400); return res.end('bad request'); }
    const file = path.normalize(path.join(PUB, rel));
    if (!file.startsWith(PUB + path.sep) && file !== PUB) { res.writeHead(403); return res.end(); }
    // no-cache: the page always asks, and gets a 304 without the bytes while the file is the same.
    fs.stat(file, (e1, st) => {
      if (e1 || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
      const head = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', etag: `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"` };
      if (req.headers['if-none-match'] === head.etag) { res.writeHead(304, head); return res.end(); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404); return res.end('not found'); }
        res.writeHead(200, head);
        res.end(buf);
      });
    });
  } catch (e) {
    if (res.headersSent) return res.destroy(); // half an answer: the page sees a failed request, not a short history
    if (e.code === 'ENOENT' && p.startsWith('/api/jobs/')) return send(res, 404, { error: 'not found' });
    send(res, e.status || 500, { error: e.message });
  }
});

let listenTries = 0; // taking the port back after a restart that failed: it may take a moment to be free
server.on('error', (e) => {
  if (listenTries-- > 0) return setTimeout(() => server.listen(PORT, HOST), 500);
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Is Lotlworks already running? Set FACTORY_PORT to use another port.`);
  else console.error(e);
  process.exit(1);
});
server.on('listening', () => {
  console.log(`Lotlworks is open at http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
  console.log(`Using Claude Code at: ${CLAUDE}`);
  if (LAUNCHED) process.send('listening', () => {});
  ownWhenAlone();
});
server.listen(PORT, HOST);

function saveAll() {
  clearTimeout(saveTimer);
  const ideas = harbor.toSave(); // null: nothing to save
  return [...(ideas ? [[HARBOR_STATE, ideas]] : []), [INDEX, jobs], [SCHEDULE, schedule], [STANDING, standing], [CREW, crew], [CONFIG, config], [USAGE, usage]].map(([f, v]) => flushSync(f, v)).every(Boolean);
}
// A closed terminal window (SIGHUP) leaves about 5 seconds on Windows. Ending the sessions can take longer, so what has to end is
// written down first, and the next start ends what is left of it (leftovers.js).
const LEFT = path.join(DATA, 'leftovers.json');
const LEAVE_MS = 4000;
function shutdown() {
  if (shuttingDown) return; // the window's close, and then the launcher that is gone
  shuttingDown = true;
  const by = Date.now() + LEAVE_MS, open = [...sessions].map(([pid, at]) => ({ pid, at }));
  killFailed = false;
  const noted = open.length > 0 && leftovers.keep(LEFT, Date.now(), open);
  if (namer?.pid) killTree(namer.pid);
  harbor.stop();
  for (const run of live.values()) closeUsage(run, false); // before the last save: they end too late for it
  for (const id of live.keys()) stopRun(id);
  if (owner) saveAll();
  const leave = () => {
    const busy = IS_WIN && (killing.size > 0 || sessions.size > 0);
    if (busy && Date.now() < by) return setTimeout(leave, 50);
    if (noted && !busy && !killFailed) leftovers.drop(LEFT);
    process.exit(0);
  };
  setTimeout(leave, 300);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGHUP', shutdown);
if (LAUNCHED) process.on('disconnect', shutdown); // the launcher is gone
// An error nobody caught: what is in memory can no longer be trusted, so nothing more is written. The launcher ends the
// sessions and starts the next server, which goes on from the lists on the disk.
const CRASH_CODE = 70;
process.on('uncaughtException', (e) => {
  const text = `${new Date().toISOString()} The server stops: ${(e && e.stack) || e}\n`;
  try { fs.appendFileSync(path.join(DATA, 'crash.log'), text); } catch { /* it ends all the same */ }
  try { console.error(text); } catch { /* nobody listens */ }
  process.exit(CRASH_CODE);
});

module.exports = { server };

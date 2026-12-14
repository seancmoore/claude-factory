#!/usr/bin/env node
// Claude Factory server. Zero dependencies.
// Runs `claude -p --input-format stream-json --output-format stream-json --verbose` sessions ("shifts"), keeps
// stdin open so you can send follow-up orders, normalizes the stream into factory events, fans them out over SSE,
// and persists every shift to data/jobs for replay. Any number of shifts can run at the same time.

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { Normalizer } = require('./normalize');
const { buildTimeline } = require('./demo');
const crewLib = require('./crew');

const PORT = Number(process.env.FACTORY_PORT || 8795);
const HOST = process.env.FACTORY_HOST || '127.0.0.1';
const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const DATA = process.env.FACTORY_DATA || path.join(ROOT, 'data');
const JOBS = path.join(DATA, 'jobs');
const RUNS = path.join(DATA, 'runs');
const INDEX = path.join(JOBS, 'index.json');
const CONFIG = path.join(DATA, 'config.json');
const CREW = path.join(DATA, 'crew.json');
const SCHEDULE = path.join(DATA, 'schedule.json');
const DEFAULT_CWD = process.env.FACTORY_WORKSPACE || path.join(ROOT, 'workspace');
const KEEP_JOBS = Number(process.env.FACTORY_KEEP_SHIFTS || 200);
const IS_WIN = process.platform === 'win32';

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
const shellQuote = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

// ---------- persistence ----------
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSONSync = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };
let jobs = readJSON(INDEX, []);
for (const j of jobs) if (j.status === 'running' || j.status === 'waiting') j.status = 'interrupted';
let config = { recentCwds: [DEFAULT_CWD], idleMinutes: 30, autoResume: true, ...readJSON(CONFIG, {}) };
let crew = crewLib.loadCrew(CREW);
if (!fs.existsSync(CREW)) writeJSONSync(CREW, crew);
let schedule = readJSON(SCHEDULE, []);

let saveTimer = null;
function saveIndex() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => fs.writeFile(INDEX, JSON.stringify(jobs, null, 1), () => {}), 300);
}
const saveConfig = () => fs.writeFile(CONFIG, JSON.stringify(config, null, 1), () => {});
const saveCrew = () => writeJSONSync(CREW, crew);
const saveSchedule = () => fs.writeFile(SCHEDULE, JSON.stringify(schedule, null, 1), () => {});

function pruneJobs() {
  while (jobs.length > KEEP_JOBS) {
    const old = jobs.pop();
    for (const ext of ['.events.jsonl', '.raw.jsonl']) fs.rm(path.join(JOBS, old.id + ext), { force: true }, () => {});
  }
}

// ---------- SSE ----------
const clients = new Set();
function broadcast(obj) {
  const data = `data: ${JSON.stringify(obj)}\n\n`;
  for (const res of clients) res.write(data);
}
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);
const publicState = () => ({ jobs, live: [...live.keys()], schedule });
const pushJobs = () => broadcast({ type: 'jobs', ...publicState() });

// ---------- running shifts ----------
const live = new Map(); // jobId -> run

function emit(run, ev) {
  ev.seq = ++run.seq;
  ev.t = Date.now() - run.t0;
  ev.job = run.meta.id;
  run.eventsStream.write(JSON.stringify(ev) + '\n');
  tally(run, ev);
  broadcast({ type: 'event', event: ev });
}

function tally(run, ev) {
  const meta = run.meta;
  switch (ev.kind) {
    case 'worker.spawn': {
      meta.workers = (meta.workers || 0) + 1;
      const h = !meta.demo && crew.hires.find((x) => x.id === ev.type);
      if (h) {
        h.stats.hires++;
        h.stats.lastAt = Date.now();
        if (!run.hiresSeen.has(h.id)) { run.hiresSeen.add(h.id); h.stats.shifts++; }
        run.crewDirty = true;
      }
      break;
    }
    case 'worker.tool': case 'foreman.tool': meta.tools = (meta.tools || 0) + 1; break;
    case 'job.init': meta.sessionId = ev.sessionId; meta.modelName = ev.model; break;
    case 'job.result':
      meta.costUsd = ev.costUsd; meta.sessionId = ev.sessionId || meta.sessionId;
      meta.resultPreview = String(ev.result || '').slice(0, 280); meta.isError = ev.isError;
      meta.turns = (meta.turns || 0) + 1;
      break;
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
    title: prompt.replace(/\s+/g, ' ').slice(0, 90),
    createdAt: Date.now(),
    status: 'running',
    demo: !!demo,
    mode: demo ? 'demo' : ['readonly', 'edits', 'full'].includes(body.mode) ? body.mode : 'readonly',
    model: demo ? '' : String(body.model || ''),
    cwd: demo ? 'demo' : body.cwd || DEFAULT_CWD,
    resumeFrom: body.resumeSessionId || null,
    profileId: profile ? profile.id : 'auto',
    profileName: profile ? profile.name : 'Auto',
    maxWorkers: Math.max(0, Math.min(64, Number(body.maxWorkers) || 0)),
    delegate: body.delegate !== false,
    autoResume: body.autoResume ?? config.autoResume,
    workers: 0, tools: 0, turns: 0,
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

function startRun(meta, extraCreated = {}) {
  const run = {
    meta, seq: 0, t0: Date.now(), timers: [], proc: null, norm: new Normalizer(), hiresSeen: new Set(),
    eventsStream: fs.createWriteStream(path.join(JOBS, meta.id + '.events.jsonl')),
    rawStream: fs.createWriteStream(path.join(JOBS, meta.id + '.raw.jsonl')),
    turnActive: true, idleTimer: null,
  };
  live.set(meta.id, run);
  jobs.unshift(meta);
  pruneJobs();
  saveIndex();
  pushJobs();
  const profile = profileById(meta.profileId);
  emit(run, {
    kind: 'job.created', prompt: meta.prompt, mode: meta.mode, model: meta.model, cwd: meta.cwd, demo: meta.demo,
    resumed: !!meta.resumeFrom, profileId: meta.profileId, profileName: meta.profileName, profileIcon: profile ? profile.icon : '✨',
    crew: crewSnapshot(profile), maxWorkers: meta.maxWorkers, ...extraCreated,
  });
  return run;
}

function handleRaw(run, raw) {
  run.rawStream.write(JSON.stringify(raw) + '\n');
  for (const ev of run.norm.feed(raw)) {
    emit(run, ev);
    if (ev.kind === 'foreman.text' && !run.meta.demo && ev.text.includes(crewLib.SAVE_LANG)) handleSaves(run, ev.text);
    if (ev.kind === 'job.result') onTurnEnd(run, ev);
  }
}

// The foreman can build reusable workers and factories by writing a factory-save block (see crew.js).
function handleSaves(run, text) {
  for (const block of crewLib.extractSaves(text)) {
    let err = block.error;
    if (!err) {
      try {
        const r = crewLib.applySave(crew, block.data);
        crew = r.crew;
        saveCrew();
        broadcast({ type: 'crew', crew });
        const f = r.factory && crew.profiles.find((p) => p.id === r.factory);
        emit(run, {
          kind: 'crew.saved',
          hires: r.hires.map((id) => crew.hires.find((h) => h.id === id)).filter(Boolean).map((h) => ({ id: h.id, name: h.name, title: h.title, color: h.color, hat: h.hat })),
          factory: f ? { id: f.id, name: f.name, icon: f.icon, crew: f.crew.length } : null,
        });
        continue;
      } catch (e) { err = e.message; }
    }
    emit(run, { kind: 'crew.saveError', error: err });
    // Give the foreman one chance to fix a bad block.
    if (run.proc && !run.closing && !run.saveRetried && run.proc.stdin.writable) {
      run.saveRetried = true;
      const msg = `[Claude Factory] Your ${crewLib.SAVE_LANG} block was not saved: ${err}. Reply with a corrected ${crewLib.SAVE_LANG} block.`;
      run.proc.stdin.write(userLine(msg));
      run.turnActive = true;
      emit(run, { kind: 'job.message', text: msg, auto: true });
    }
  }
}

function setStatus(run, status) {
  if (run.meta.status === status) return;
  run.meta.status = status;
  emit(run, { kind: 'job.status', status });
  saveIndex();
  pushJobs();
}

function onTurnEnd(run, ev) {
  run.turnActive = false;
  if (run.crewDirty) { run.crewDirty = false; saveCrew(); broadcast({ type: 'crew', crew }); }
  if (ev.limitHit && ev.resetAt && run.meta.autoResume && !run.meta.demo) scheduleResume(run, ev.resetAt);
  if (!run.proc) return; // demo
  setStatus(run, 'waiting');
  armIdle(run);
}

function armIdle(run) {
  clearTimeout(run.idleTimer);
  const mins = Number(config.idleMinutes) || 0;
  if (mins <= 0) return;
  // A limit-paused shift closes sooner; the scheduled resume reopens it with --resume.
  const ms = (run.meta.pausedUntil ? Math.min(mins, 5) : mins) * 60000;
  run.idleTimer = setTimeout(() => { if (!run.turnActive) endShift(run.meta.id, 'idle'); }, ms);
}

function endRun(run, status, extra = {}) {
  if (run.ended) return;
  run.ended = true;
  clearTimeout(run.idleTimer);
  run.timers.forEach(clearTimeout);
  for (const ev of run.norm.finish(status)) emit(run, ev);
  run.meta.status = status;
  run.meta.endedAt = Date.now();
  run.meta.durationMs = run.meta.endedAt - run.meta.createdAt;
  emit(run, { kind: 'job.end', status, ...extra });
  run.eventsStream.end();
  run.rawStream.end();
  live.delete(run.meta.id);
  if (run.crewDirty) { run.crewDirty = false; saveCrew(); broadcast({ type: 'crew', crew }); }
  saveIndex();
  pushJobs();
}

function userLine(text) {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n';
}

// The "model" in the user's Claude Code settings (what /model saves), or '' when unset or unreadable.
function defaultModel() {
  const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')).model || ''); } catch { return ''; }
}

function runReal(body) {
  const meta = newMeta(body, false);
  const cwd = meta.cwd;
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw Object.assign(new Error(`Folder not found: ${cwd}`), { status: 400 });
  const profile = profileById(meta.profileId);
  const runDir = path.join(RUNS, meta.id);
  fs.mkdirSync(runDir, { recursive: true });

  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', ...modeArgs(meta.mode)];
  // --resume keeps the model the session started on, so a shift that hit that model's usage limit would resume on it
  // again. With no model picked, resume on the user's current default model instead.
  const model = meta.model || (meta.resumeFrom ? defaultModel() : '');
  if (model) args.push('--model', model);
  if (meta.delegate) {
    const sp = path.join(runDir, 'foreman.md');
    fs.writeFileSync(sp, crewLib.foremanPrompt({ maxWorkers: meta.maxWorkers, profile, crew }));
    args.push('--append-system-prompt-file', sp);
  }
  const agents = profile ? crewLib.agentsFor(profile, crew) : {};
  if (Object.keys(agents).length) {
    const ap = path.join(runDir, 'agents.json');
    fs.writeFileSync(ap, JSON.stringify(agents, null, 1));
    args.push('--agents', ap);
  }
  if (meta.resumeFrom) args.push('--resume', meta.resumeFrom);

  const run = startRun(meta, { hires: Object.keys(agents) });
  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_ENTRYPOINT;

  const proc = spawn(CLAUDE, CLAUDE_SHELL ? args.map(shellQuote) : args, { cwd, env, shell: CLAUDE_SHELL, windowsHide: true, detached: !IS_WIN });
  run.proc = proc;
  meta.pid = proc.pid;

  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let raw;
      try { raw = JSON.parse(line); } catch { emit(run, { kind: 'job.stderr', text: line.slice(0, 500) }); continue; }
      try { handleRaw(run, raw); } catch (e) { emit(run, { kind: 'job.stderr', text: 'normalize error: ' + e.message }); }
    }
  });
  let errBuf = '';
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => {
    errBuf += d;
    if (errBuf.length > 4000) errBuf = errBuf.slice(-4000);
    emit(run, { kind: 'job.stderr', text: String(d).slice(0, 800) });
  });
  proc.on('error', (e) => endRun(run, 'failed', { error: `Could not start Claude Code (${CLAUDE}): ${e.message}` }));
  proc.on('close', (code) => {
    const status = run.stopping ? 'stopped' : run.closing ? (run.meta.isError ? 'failed' : 'done') : code === 0 && !run.meta.isError ? 'done' : 'failed';
    endRun(run, status, { code, reason: run.closing || undefined, error: code && !run.stopping ? errBuf.trim().slice(-600) : undefined });
  });
  proc.stdin.on('error', () => {});
  proc.stdin.write(userLine(meta.prompt));

  config.recentCwds = [cwd, ...(config.recentCwds || []).filter((c) => c.toLowerCase() !== cwd.toLowerCase())].slice(0, 10);
  saveConfig();
  return meta;
}

function sendMessage(id, text) {
  const run = live.get(id);
  if (!run) throw Object.assign(new Error('That shift is not running any more. Start a new one or continue the session.'), { status: 409 });
  text = String(text || '').trim();
  if (!text) throw Object.assign(new Error('Message is empty'), { status: 400 });
  if (run.meta.demo) {
    emit(run, { kind: 'job.message', text });
    return;
  }
  if (!run.proc || run.closing || !run.proc.stdin.writable) throw Object.assign(new Error('This shift is closing'), { status: 409 });
  clearTimeout(run.idleTimer);
  run.meta.pausedUntil = null;
  run.proc.stdin.write(userLine(text));
  run.turnActive = true;
  emit(run, { kind: 'job.message', text, queued: run.meta.status === 'running' });
  setStatus(run, 'running');
}

// Close stdin: Claude finishes the current turn and exits on its own.
function endShift(id, reason = 'user') {
  const run = live.get(id);
  if (!run) return false;
  if (!run.proc) return stopRun(id);
  run.closing = reason;
  clearTimeout(run.idleTimer);
  emit(run, { kind: 'job.closing', reason });
  try { run.proc.stdin.end(); } catch { /* already closed */ }
  return true;
}

function runDemo(body) {
  // The scenario decides the factory label: scripted workers do not come from whatever factory is selected.
  // body.seed (optional) makes the run repeatable: same prompt and seed, same shift.
  const { prompt, timeline, scenario, profileId, seed } = buildTimeline(body.prompt, body.seed);
  const meta = newMeta({ ...body, prompt, profileId }, true);
  meta.scenario = scenario;
  meta.seed = seed;
  const run = startRun(meta);
  const speed = Math.max(0.25, Math.min(4, Number(body.speed) || 1));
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

function killTree(pid) {
  if (IS_WIN) execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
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
function scheduleResume(run, resetAt) {
  const at = resetAt + 90 * 1000; // give the window a moment to actually reset
  run.meta.pausedUntil = at;
  const entry = {
    id: 'r-' + crypto.randomBytes(3).toString('hex'), at, jobId: run.meta.id, sessionId: run.meta.sessionId,
    title: run.meta.title, cwd: run.meta.cwd, mode: run.meta.mode, model: run.meta.model, profileId: run.meta.profileId,
    maxWorkers: run.meta.maxWorkers, delegate: run.meta.delegate,
  };
  schedule = schedule.filter((s) => s.jobId !== run.meta.id);
  schedule.push(entry);
  saveSchedule();
  armSchedule(entry);
  emit(run, { kind: 'job.paused', resumeAt: at });
  pushJobs();
}
function armSchedule(entry) {
  clearTimeout(scheduleTimers.get(entry.id));
  const ms = Math.max(1000, entry.at - Date.now());
  // setTimeout caps near 24.8 days; re-arm in chunks for long waits.
  scheduleTimers.set(entry.id, setTimeout(() => (entry.at - Date.now() > 2000 ? armSchedule(entry) : fireSchedule(entry)), Math.min(ms, 2 ** 31 - 1)));
}
function fireSchedule(entry) {
  scheduleTimers.delete(entry.id);
  schedule = schedule.filter((s) => s.id !== entry.id);
  saveSchedule();
  const msg = 'Your usage limit has reset. Continue exactly where you left off and finish the original order.';
  const run = live.get(entry.jobId);
  try {
    if (run && run.proc && !run.closing) sendMessage(entry.jobId, msg);
    else runReal({ prompt: msg, cwd: entry.cwd, mode: entry.mode, model: entry.model, profileId: entry.profileId, maxWorkers: entry.maxWorkers, delegate: entry.delegate, resumeSessionId: entry.sessionId });
  } catch (e) {
    console.error('auto-resume failed:', e.message);
  }
  pushJobs();
}
for (const e of schedule) armSchedule(e);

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
function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 500000) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(Object.assign(e, { status: 400 })); } });
  });
}

const server = http.createServer(async (req, res) => {
  if (!okHost(req)) { res.writeHead(403); return res.end('forbidden'); }
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    if (p === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'hello', ...publicState() })}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/state' && req.method === 'GET') {
      return send(res, 200, {
        ...publicState(), defaultCwd: DEFAULT_CWD, recentCwds: config.recentCwds || [], claude: CLAUDE, crew,
        settings: { idleMinutes: config.idleMinutes, autoResume: config.autoResume },
        options: { morphs: crewLib.MORPHS, hats: crewLib.HATS, toolsets: Object.keys(crewLib.TOOLSETS), models: crewLib.MODELS },
        platform: process.platform,
      });
    }
    let m;
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/events$/)) && req.method === 'GET') {
      const f = path.join(JOBS, m[1] + '.events.jsonl');
      if (!fs.existsSync(f)) return send(res, 404, { error: 'not found' });
      const events = [];
      for (const l of fs.readFileSync(f, 'utf8').split('\n')) { if (!l) continue; try { events.push(JSON.parse(l)); } catch { /* partial line while live */ } }
      return send(res, 200, { events });
    }
    if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/raw$/)) && req.method === 'GET') {
      const f = path.join(JOBS, m[1] + '.raw.jsonl');
      if (!fs.existsSync(f)) return send(res, 404, { error: 'not found' });
      res.writeHead(200, { 'content-type': 'application/x-ndjson', 'content-disposition': `attachment; filename="${m[1]}.raw.jsonl"` });
      return fs.createReadStream(f).pipe(res);
    }
    if (p === '/api/crew' && req.method === 'GET') return send(res, 200, { crew });

    if (req.method === 'POST' || req.method === 'DELETE' || req.method === 'PUT') {
      if (!okMutation(req)) return send(res, 403, { error: 'forbidden' });
      if (p === '/api/jobs' && req.method === 'POST') {
        const body = await readBody(req);
        if (!body.demo && !String(body.prompt || '').trim()) return send(res, 400, { error: 'Prompt is empty' });
        const meta = body.demo ? runDemo(body) : runReal(body);
        return send(res, 200, { job: meta });
      }
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/message$/)) && req.method === 'POST') {
        const body = await readBody(req);
        sendMessage(m[1], body.text);
        return send(res, 200, { ok: true });
      }
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/end$/)) && req.method === 'POST') return send(res, 200, { ended: endShift(m[1]) });
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)\/stop$/)) && req.method === 'POST') return send(res, 200, { stopped: stopRun(m[1]) });
      if ((m = p.match(/^\/api\/jobs\/([\w-]+)$/)) && req.method === 'DELETE') {
        if (live.has(m[1])) return send(res, 409, { error: 'Shift is still running' });
        jobs = jobs.filter((j) => j.id !== m[1]);
        for (const ext of ['.events.jsonl', '.raw.jsonl']) fs.rm(path.join(JOBS, m[1] + ext), { force: true }, () => {});
        fs.rm(path.join(RUNS, m[1]), { recursive: true, force: true }, () => {});
        saveIndex();
        pushJobs();
        return send(res, 200, { ok: true });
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
        saveConfig();
        return send(res, 200, { settings: { idleMinutes: config.idleMinutes, autoResume: config.autoResume } });
      }
      if ((m = p.match(/^\/api\/schedule\/([\w-]+)$/)) && req.method === 'DELETE') {
        clearTimeout(scheduleTimers.get(m[1]));
        scheduleTimers.delete(m[1]);
        schedule = schedule.filter((s) => s.id !== m[1]);
        saveSchedule();
        pushJobs();
        return send(res, 200, { ok: true });
      }
      if ((m = p.match(/^\/api\/schedule\/([\w-]+)\/now$/)) && req.method === 'POST') {
        const e = schedule.find((s) => s.id === m[1]);
        if (!e) return send(res, 404, { error: 'not found' });
        clearTimeout(scheduleTimers.get(e.id));
        fireSchedule(e);
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'not found' });
    }

    // static
    const file = path.normalize(path.join(PUB, p === '/' ? 'index.html' : decodeURIComponent(p)));
    if (!file.startsWith(PUB + path.sep) && file !== PUB) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(buf);
    });
  } catch (e) {
    send(res, e.status || 500, { error: e.message });
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`Port ${PORT} is busy. Is Claude Factory already running? Set FACTORY_PORT to use another port.`);
  else console.error(e);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  console.log(`Claude Factory is open at http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
  console.log(`Using Claude Code at: ${CLAUDE}`);
});

function shutdown() {
  for (const id of live.keys()) stopRun(id);
  writeJSONSync(INDEX, jobs);
  setTimeout(() => process.exit(0), 300);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { server };

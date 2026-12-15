import { STATIONS, MORPHS, crewIdentity, morphOf, HAT_OF_TYPE } from './sim.js';
import { Scene2D, drawAxoPreview } from './scene2d.js';
import { renderPortrait } from './axo3d.js';
import { md, esc } from './md.js';
import { openTranscript } from './transcript.js';
import { createSound } from './sound.js';
import { BUILDINGS, createBlock, assign, finish, release, buildingOf, jobIn, startOrder } from './block.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('factory.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('factory.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- state ----------
// One order in flight at a time: requestSubmit() ignores a disabled button, and a quick double Enter (or key
// repeat) would otherwise start two shifts or send a follow-up twice.
let sending = false;
const S = {
  jobs: [], live: new Set(), schedule: [], defaultCwd: '', recentCwds: [], crew: null, settings: {}, options: {},
  viewing: null, meta: null, mode: 'idle', // idle | live | replay
  workers: new Map(), order: [], selected: null, crewSnap: [],
  stats: null, rate: null, finalText: '', ended: false,
  replay: null, mine: new Set(), starting: 0, // starting: this page's POST /api/jobs calls still in flight
};
// What the foreman himself did this shift, for his panel: tool calls, messages and hires in order.
function freshForeman() { return { model: '', orders: 0, numTurns: null, items: [] }; }
function freshStats() {
  return { tools: 0, tokensOut: 0, tokensIn: 0, cost: null, costTail: false, startAt: Date.now(), endAt: null, durationMs: null, byStation: {}, foremanTools: 0, foremanUsage: [], factor: {} };
}

// ---------- cost estimates ----------
// Relative list prices per million tokens; calibrated against Claude Code's reported cost at the end of every turn.
const RATES = [[/opus/i, 5, 25], [/sonnet/i, 3, 15], [/haiku/i, 1, 5], [/.*/, 3, 15]];
function rateOf(model) { return RATES.find(([re]) => re.test(model || '')) || RATES[3]; }
function usageCost(u, factor = {}) {
  const [, i, o] = rateOf(u.model);
  const raw = ((u.inputRaw ?? 0) * i + (u.cacheWrite || 0) * i * 1.25 + (u.cacheRead || 0) * i * 0.1 + (u.output || 0) * o) / 1e6;
  return raw * (factor[familyKey(u.model)] ?? 1);
}
function familyKey(model) { const m = String(model || ''); return /opus/i.test(m) ? 'opus' : /sonnet/i.test(m) ? 'sonnet' : /haiku/i.test(m) ? 'haiku' : m; }
function workerCost(w) { return w.usage.reduce((a, u) => a + usageCost(u, S.stats.factor), 0); }
function liveCostEstimate() {
  let n = S.stats.foremanUsage.reduce((a, u) => a + usageCost(u, S.stats.factor), 0);
  for (const w of S.workers.values()) n += workerCost(w);
  return n;
}

// ---------- scenes: 3D (default) + 2D blueprint, both fed the same events ----------
// Each scene holds one floor simulation per building (scene.sims[b]) and draws building scene.focus in full.
const sceneOpts = {
  onPick: (id) => {
    // A click inside a building whose shift is not the one in the panels views that shift first.
    const tr = trackIn(S.focus);
    if (id && tr && !viewed(tr)) viewShift(tr.job);
    selectWorker(id && tr && viewed(tr) ? id : null);
  },
  onHover: (id, x, y) => showTooltip(viewedBuilding() === S.focus ? id : null, x, y),
  onGone: () => markDirty(),
  onBuilding: (b) => openBuilding(b),
  onBlock: () => showBlock(),
  onQuality: (q) => { if (store.get('quality', 'auto') === 'auto') logSys(`3D quality lowered to keep things smooth (${q}). Change it in Hiring hall → Settings.`); },
};
const scenes = [];
let scene3d = null;
const scene2d = new Scene2D($('canvas2d'), sceneOpts);
scenes.push(scene2d);
async function load3D() {
  try {
    const mod = await import('./scene3d.js');
    if (!mod.webglAvailable()) throw new Error('WebGL is not available');
    const q = store.get('quality', 'auto');
    const s3 = new mod.Scene3D($('canvas3d'), $('overlay3d'), { ...sceneOpts, quality: q === 'low' ? 'low' : 'high' });
    if (!Array.isArray(s3.sims) || s3.sims.length < BUILDINGS) { s3.setActive && s3.setActive(false); throw new Error('this 3D floor has no buildings to feed (scene.sims)'); }
    scene3d = s3;
    if (q !== 'auto') scene3d.perfChecked = true;
    scenes.unshift(scene3d);
    return true;
  } catch (e) {
    console.warn('3D floor unavailable, using the blueprint view:', e);
    $('canvas3d').style.display = 'none';
    $('viewSeg').querySelector('[data-v="3d"]').disabled = true;
    return false;
  }
}
// Every call goes to every scene, so switching between 3D and blueprint is instant.
// floor(b, ...): the event API of building b's simulation. b < 0 (a shift without a building) is a no-op.
function floor(b, method, ...args) { if (b >= 0) for (const s of scenes) s.sims[b][method](...args); }
function floorSet(b, key, value) { if (b >= 0) for (const s of scenes) s.sims[b][key] = value; }
// views.*: scene-level calls and properties (theme, focus, selection); they act on the focused building.
const views = {
  call(method, ...args) { for (const s of scenes) if (typeof s[method] === 'function') s[method](...args); },
  set(key, value) { for (const s of scenes) s[key] = value; },
};
// Who is on building b's floor right now (walked in, not yet left).
function onFloor(b) { let n = 0; for (const w of scenes[0].sims[b].workers.values()) if (!w.gone && w.state !== 'hidden') n++; return n; }
let view = store.get('view', '3d');
function setView(v) {
  if (v === '3d' && !scene3d) v = '2d';
  view = v;
  store.set('view', v);
  if (scene3d) scene3d.setActive(v === '3d');
  scene2d.setActive(v === '2d');
  for (const b of $('viewSeg').children) b.classList.toggle('on', b.dataset.v === v);
  $('rotL').classList.toggle('hidden', v !== '3d');
  $('rotR').classList.toggle('hidden', v !== '3d');
}
const activeScene = () => (view === '3d' && scene3d ? scene3d : scene2d);

// ---------- sound (off by default; the synth and its tuning tables live in sound.js) ----------
const sound = createSound({ on: store.get('sound', false), volume: store.get('volume', 0.5) });
// Nothing plays while history is being fast-forwarded.
function cue(name) { if (!S.instant) sound.cue(name); }
function stationCue(station) { if (!S.instant) sound.station(station); }
function setSound(on) { sound.setOn(on); store.set('sound', sound.on); paintSound(); }

// ---------- panels reset (log, roster, stats, detail). The floors are not touched: see tracks below. ----------
function resetPanels() {
  S.workers = new Map();
  S.order = [];
  S.selected = null;
  S.stats = freshStats();
  S.finalText = '';
  S.ended = false;
  S.foreman = freshForeman();
  S.thinkEntry = null;
  S.lastForeman = null;
  S.toolChips = new Map();
  S.chipRow = null;
  S.crewSnap = [];
  S.hireCount = {};
  S.paused = null;
  $('log').innerHTML = '';
  $('ticker').innerHTML = '';
  $('detail').classList.add('hidden');
  $('btnCopyResult').disabled = true;
  $('sessionLabel').textContent = 'Foreman · no session yet';
  showTooltip(null);
  views.set('selected', null);
  views.set('followMode', false);
  markDirty();
}

// ---------- tracks: one per shift that is on the block (or waiting for a building) ----------
// A track is everything the floor needs to know about a shift, viewed or not: its events so far (in seq order,
// each exactly once), who its workers are, and which building it has. Every event of a tracked shift goes through
// deliver(): note() keeps the track's own bookkeeping, feed() moves the crew in its building, and panelApply()
// runs only when the shift is the one in the panels. Switching the viewed shift re-reads the track's events into
// the panels (attachPanels) and never touches a building's simulation.
const block = createBlock();
const tracks = new Map(); // job id -> track
function newTrack(job, o = {}) {
  return { job, b: -1, replay: !!o.replay, events: [], lastSeq: 0, attaching: false, pending: [], token: null, loading: null, closed: false, ...freshTrackState() };
}
function freshTrackState() {
  return { crewSnap: [], hireCount: {}, idents: new Map(), working: new Set(), title: '', demo: false, status: 'running', ended: false, startAt: null, endAt: null, lastT: 0 };
}
const viewed = (tr) => !!tr && S.mode !== 'idle' && S.viewing === tr.job && tracks.get(tr.job) === tr;
const viewedTrack = () => (S.mode !== 'idle' && S.viewing ? tracks.get(S.viewing) || null : null);
const viewedBuilding = () => { const tr = viewedTrack(); return tr ? tr.b : -1; };
const trackIn = (b) => { const id = jobIn(block, b); return id ? tracks.get(id) || null : null; };

// Name, color, morph and hat of a worker: decided once per track, so a crew looks the same whether its shift
// was in the panels or in the background when they were hired.
function identify(tr, ev) {
  let id = tr.idents.get(ev.workerId);
  if (id) return id;
  const hire = tr.crewSnap.find((c) => c.id === ev.type);
  if (hire) {
    const n = (tr.hireCount[hire.id] = (tr.hireCount[hire.id] || 0) + 1);
    id = { name: hire.name + (n > 1 ? ' ' + n : ''), morph: hire.color, color: morphOf(hire.color).ui, hat: hire.hat, title: hire.title, hire: true, hireTitle: hire.title };
  } else id = { ...crewIdentity(tr.idents.size), hire: false };
  tr.idents.set(ev.workerId, id);
  return id;
}

// Track bookkeeping. Runs once per event, with or without a building.
function note(tr, ev) {
  if (ev.t != null) tr.lastT = ev.t;
  switch (ev.kind) {
    case 'job.created':
      tr.crewSnap = ev.crew || [];
      tr.title = ev.prompt || '';
      tr.demo = !!ev.demo;
      tr.status = 'running';
      if (tr.startAt == null) tr.startAt = Date.now() - (ev.t || 0);
      break;
    case 'job.message': if (!ev.auto) tr.status = 'running'; break;
    case 'job.status': tr.status = ev.status; break;
    case 'worker.spawn': identify(tr, ev); tr.working.add(ev.workerId); break;
    case 'worker.done': tr.working.delete(ev.workerId); break;
    case 'job.end': tr.status = ev.status; tr.ended = true; tr.endAt = Date.now(); break;
    default: break;
  }
}

// The floor part of an event: what the crew in the track's building does. Unknown worker ids and repeats are
// ignored by the simulation itself.
function feed(tr, ev) {
  const b = tr.b;
  if (b < 0) return;
  switch (ev.kind) {
    case 'job.created': floor(b, 'prompt', ev.prompt); break;
    case 'job.message': if (!ev.auto) floor(b, 'prompt', ev.text, true); break;
    case 'job.status': if (ev.status === 'waiting') floor(b, 'waiting'); break;
    case 'foreman.thinking': floor(b, 'foremanThinking', ev.tokens); break;
    case 'foreman.text': floor(b, 'foremanText', ev.text); break;
    case 'foreman.tool': floor(b, 'foremanTool', ev.summary, ev.station); break;
    case 'foreman.toolResult': floor(b, 'foremanToolResult', ev.isError); break;
    case 'worker.spawn': {
      const id = identify(tr, ev);
      floor(b, 'spawn', { id: ev.workerId, name: id.name, color: id.color, morph: id.morph, hat: id.hat, hire: id.hire, type: ev.type, description: ev.description, parentWorker: ev.parentWorker });
      break;
    }
    case 'worker.tool': floor(b, 'tool', ev.workerId, ev); break;
    case 'worker.toolResult': floor(b, 'toolResult', ev.workerId, ev.toolId, ev.isError); break;
    case 'worker.thinking': floor(b, 'thinking', ev.workerId); break;
    case 'worker.text': floor(b, 'text', ev.workerId, ev.text); break;
    case 'worker.done': floor(b, 'done', ev.workerId, ev.status || 'completed'); break;
    case 'job.result': floor(b, 'result', !ev.isError, ev.limitHit); break;
    case 'job.end': floor(b, 'end', ev.status); break;
    default: break;
  }
}

// One event of a tracked shift, live: bookkeeping, floor, and the panels if it is the viewed shift.
function deliver(tr, ev) {
  if (ev.seq) tr.lastSeq = ev.seq;
  tr.events.push(ev);
  note(tr, ev);
  feed(tr, ev);
  if (viewed(tr)) panelApply(tr, ev);
  if (tr.ended && !tr.closed && !tr.replay) closeTrack(tr);
  markDirty();
}

// Put the track's whole history on its building's floor at once: everybody ends up where their latest action
// leaves them. Used when a building is first given to a shift that already has history, and after a reload.
function rebuild(tr) {
  const b = tr.b;
  if (b < 0) return;
  floor(b, 'reset');
  floorSet(b, 'instant', true);
  for (const ev of tr.events) feed(tr, ev);
  floor(b, 'settle');
  floorSet(b, 'instant', false);
  floor(b, 'setSpeed', tr.replay ? S.replay?.speed || 1 : 1);
  if (viewed(tr)) { views.set('selected', S.selected = null); $('detail').classList.add('hidden'); }
}
function clearFloor(b) { floor(b, 'reset'); floor(b, 'setSpeed', 1); }

// Replace what a track knows with this history (from the server, or a replay scrub) and show it.
function loadTrack(tr, events) {
  Object.assign(tr, freshTrackState());
  tr.events = [...events];
  for (const ev of events) note(tr, ev);
  const last = events[events.length - 1];
  tr.lastSeq = (last && last.seq) || 0;
  // A running shift's age is since it was created, not since its newest event (it may have been waiting for an
  // hour). Replays and finished shifts count from their history.
  const head = Date.now() - (last ? last.t || 0 : 0);
  const created = !tr.replay && !tr.ended ? S.jobs.find((j) => j.id === tr.job)?.createdAt : null;
  tr.startAt = Number.isFinite(created) ? Math.min(created, head) : head;
  rebuild(tr);
  if (viewed(tr)) attachPanels(tr);
  if (tr.ended && !tr.closed && !tr.replay) closeTrack(tr);
}

// Start tracking a shift and seat it. fresh: its first event is the one in hand, so there is nothing to fetch;
// otherwise its history is loaded (tr.loading) while its live events wait in tr.pending.
function openTrack(id, { fresh } = {}) {
  let tr = tracks.get(id);
  if (tr) return tr;
  tr = newTrack(id);
  tracks.set(id, tr);
  seat(tr);
  if (!fresh) tr.loading = attachTrack(tr).catch((e) => console.warn('could not load shift', id, e));
  return tr;
}
// Give the track a building if one can be had. A finished shift whose floor is cleared for it stops being tracked.
function seat(tr) {
  // A free building the owner is standing in goes only to the owner's own new order, not to whatever shows up first
  // (another tab's shift, an auto-resume, a replay).
  const own = S.mine.has(tr.job) || S.starting > 0;
  const prefer = S.target != null && own ? S.target : -1;
  const avoid = S.target != null && !own ? S.target : -1;
  const { building, evicted } = assignAvoiding(block, tr.job, prefer, avoid);
  if (evicted) dropTrack(evicted);
  tr.b = building;
  if (building >= 0) clearFloor(building);
  syncBuildings();
}
// assign(), except that a free building `avoid` (the one the owner picked) is held back while any other free or
// reusable building exists; it is handed over only when it is the last one left. Pure: test/app-fixes-2.test.js
// runs this exact source against block.js.
function assignAvoiding(block, job, prefer, avoid) {
  if (avoid < 0 || avoid >= block.slots.length || block.slots[avoid] !== null) return assign(block, job, prefer);
  block.slots[avoid] = { job: null, busy: true, at: 0 }; // held while the other buildings are tried
  let res;
  try { res = assign(block, job, prefer); } finally { block.slots[avoid] = null; }
  return res.building >= 0 ? res : assign(block, job, avoid); // only the held one was left: it is in line alone, so it gets it
}
function dropTrack(id) {
  const old = tracks.get(id);
  if (!old) return;
  tracks.delete(id);
  old.b = -1;
  old.token = null; // a load still in flight for it is abandoned
}
// Shifts that were waiting in line and now have a building: bring their floors up to date.
function moveIn(moves) {
  for (const m of moves) {
    if (m.evicted) dropTrack(m.evicted);
    const tr = tracks.get(m.job);
    if (!tr) { moveIn(release(block, m.job)); continue; }
    tr.b = m.building;
    if (tr.attaching) clearFloor(tr.b); else rebuild(tr); // a load in flight rebuilds when it lands
    if (viewed(tr)) focusBuilding(tr.b);
    else ticker(`Building ${tr.b + 1} is free: “${clip(titleOf(tr), 40)}” moved in`, '#e2bd6a');
  }
  syncBuildings();
  markDirty();
}
// The shift ended. It keeps its building until one is needed; if it never had one it is simply forgotten.
function closeTrack(tr) {
  tr.closed = true;
  const had = tr.b >= 0;
  const moves = finish(block, tr.job);
  if (!had) tracks.delete(tr.job);
  moveIn(moves);
  syncBuildings();
}

// While a track's history loads, its live events are parked in tr.pending. Only the newest holder may release
// them, so a load and a resync that overlap cannot switch each other off.
function holdTrack(tr) {
  const token = (tr.token = {});
  tr.attaching = true; tr.pending = [];
  const mine = () => tr.token === token;
  return {
    mine,
    release() {
      if (!mine()) return;
      tr.attaching = false;
      for (const ev of tr.pending.splice(0)) if (tracks.get(tr.job) === tr && ev.seq > tr.lastSeq) deliver(tr, ev);
    },
  };
}
async function attachTrack(tr) {
  const hold = holdTrack(tr);
  try {
    const { events } = await api(`/api/jobs/${tr.job}/events`);
    if (!hold.mine() || tracks.get(tr.job) !== tr) return; // a newer load took over, or the track is gone
    loadTrack(tr, events);
  } finally {
    hold.release();
  }
}

// ---------- which shift the panels show, which building the floor shows ----------
function titleOf(tr) { const j = S.jobs.find((x) => x.id === tr.job); return (j && j.title) || tr.title || 'shift'; }
// Status of a building for its chip and for the scenes' status lights.
function buildingInfo(b) {
  const tr = trackIn(b);
  if (!tr) return { status: 'free', title: '' };
  const s = tr.status; // a replay shows the status it has reached at the playhead
  // a shift the owner stopped is finished, not failed
  const status = s === 'running' || s === 'waiting' || s === 'done' ? s : s === 'stopped' ? 'done' : 'failed';
  return { status, title: clip(titleOf(tr).replace(/\s+/g, ' '), 28), replay: tr.replay };
}
const lastInfo = [];
function syncBuildings() {
  for (let b = 0; b < BUILDINGS; b++) {
    const info = buildingInfo(b), key = info.status + '|' + info.title;
    if (lastInfo[b] === key) continue;
    lastInfo[b] = key;
    views.call('setBuildingInfo', b, { status: info.status, title: info.title });
  }
}
S.focus = 0; S.block = false;
S.target = null; // a free building picked for the next shift: the composer starts a new shift there
function focusBuilding(b, o = {}) {
  if (b < 0) return;
  const moved = b !== S.focus || S.block;
  S.focus = b; S.block = false;
  if (moved && viewedBuilding() !== b) { views.set('selected', S.selected = null); $('detail').classList.add('hidden'); }
  views.call('setFocus', b, o);
  if (moved) showTooltip(null);
  markDirty();
}
function showBlock(o = {}) {
  S.block = true;
  for (const s of scenes) if (!s.blockView) s.showBlock(o);
  showTooltip(null);
  markDirty();
}
// A building was picked (its chip, or a click on it in a scene): view its shift and go there.
// A free building has no shift to view: the panels go quiet and the composer starts a new shift in it, while
// the shifts in the other buildings keep running.
function openBuilding(b) {
  const tr = trackIn(b);
  if (tr) { if (!viewed(tr)) viewShift(tr.job); else S.target = null; }
  else {
    exitReplay(true);
    S.viewing = null; S.mode = 'idle'; S.meta = null;
    resetPanels();
    S.target = b;
  }
  focusBuilding(b);
  renderStatus();
}
// Point the panels at a tracked shift and fly to its building. No simulation is reset or re-settled.
function viewShift(id, o = {}) {
  const tr = tracks.get(id);
  if (!tr) return false;
  S.target = null;
  if (!viewed(tr)) {
    if (!tr.replay) exitReplay(true); // leaving a replay closes it and frees its building
    S.viewing = id;
    S.mode = tr.replay ? 'replay' : 'live';
    attachPanels(tr);
  }
  if (tr.b >= 0) focusBuilding(tr.b, o);
  markDirty();
  return true;
}
// Rebuild the panels from the track's events, silently (no ticker lines, no sound).
function attachPanels(tr) {
  S.initLogged = false;
  S.meta = null;
  resetPanels();
  S.instant = true;
  try { for (const ev of tr.events) panelApply(tr, ev); } finally { S.instant = false; }
  $('log').scrollTop = $('log').scrollHeight;
  if (tr.startAt != null) S.stats.startAt = tr.startAt;
  markDirty();
}
// Nothing viewed any more: show the first live shift, else whatever finished floor is still on the block.
function viewSomething(o = {}) {
  const next = startOrder([...S.live].filter((id) => tracks.has(id)), S.jobs)[0] || [...Array(BUILDINGS).keys()].map((b) => jobIn(block, b)).find((id) => id && tracks.has(id));
  if (next && viewShift(next, o)) return;
  S.viewing = null; S.mode = 'idle'; S.meta = null;
  resetPanels();
}

// ---------- event reducer: the panel part (log, roster, stats, Foreman panel, sound) for the viewed shift ----------
function panelApply(tr, ev) {
  const st = S.stats;
  switch (ev.kind) {
    case 'job.created':
      S.meta = { ...(S.jobs.find((j) => j.id === ev.job) || {}), id: ev.job, prompt: ev.prompt, mode: ev.mode, demo: ev.demo, cwd: ev.cwd, status: 'running', profileName: ev.profileName, profileIcon: ev.profileIcon };
      S.crewSnap = ev.crew || [];
      S.stats.startAt = tr.startAt ?? Date.now() - (ev.t || 0);
      logEntry('user', `<div class="who">You${ev.resumed ? ' · continuing session' : ''}${ev.profileName ? ` · <span class="fac">${esc(ev.profileIcon || '')} ${esc(ev.profileName)}</span>` : ''}</div><div class="body">${esc(ev.prompt)}</div>`);
      if (ev.demo) logSys('Demo shift: scripted events, no tokens used.');
      if (ev.hires && ev.hires.length) logSys(`Saved crew on call: ${ev.hires.map((id) => (S.crewSnap.find((c) => c.id === id) || { name: id }).name).join(', ')}`);
      S.foreman.orders++;
      cue('order'); cue('whoosh');
      break;
    case 'job.message':
      endThinking();
      S.chipRow = null;
      S.lastForeman = null;
      if (ev.auto) { logSys('The save block had a problem, so the factory asked the foreman to fix it.'); break; }
      logEntry('user', `<div class="who">You · follow-up${ev.queued ? ' <span class="muted">(queued until the current turn ends)</span>' : ''}</div><div class="body">${esc(ev.text)}</div>`);
      if (S.meta) S.meta.status = 'running';
      S.paused = null;
      S.foreman.orders++;
      cue('order'); cue('whoosh');
      break;
    case 'job.status':
      if (S.meta) S.meta.status = ev.status;
      break;
    case 'job.init':
      if (S.meta) S.meta.sessionId = ev.sessionId;
      if (ev.model) S.foreman.model = ev.model;
      $('sessionLabel').textContent = `Foreman · ${ev.model}${ev.permissionMode && ev.permissionMode !== 'demo' ? ' · ' + ev.permissionMode : ''}`;
      if (!S.initLogged) logSys(`Shift started · ${ev.model} · ${ev.toolCount} tools available`);
      S.initLogged = true;
      break;
    case 'foreman.thinking':
      if (!S.thinkEntry) S.thinkEntry = logEntry('think', `<span class="dots"><i></i><i></i><i></i></span><span>Foreman is thinking</span><span class="muted tk"></span>`);
      if (ev.tokens) S.thinkEntry.querySelector('.tk').textContent = `${fmtNum(ev.tokens)} tokens`;
      break;
    case 'foreman.text': {
      endThinking();
      S.chipRow = null;
      const text = stripSaves(ev.text);
      // Remembered so job.result can turn this entry into the answer card when it carries the same text.
      S.lastForeman = text ? { text, el: logEntry('', `<div class="who">Foreman</div><div class="mdx">${md(text)}</div>`) } : null;
      S.finalText = text;
      if (text) S.foreman.items.push({ kind: 'note', text, t: ev.t });
      break;
    }
    case 'foreman.tool':
      endThinking();
      st.tools++; st.foremanTools++;
      st.byStation[ev.station] = (st.byStation[ev.station] || 0) + 1;
      addChip(ev);
      S.foreman.items.push({ kind: 'tool', id: ev.toolId, name: ev.name, summary: ev.summary, station: ev.station, input: ev.input, status: 'running', t: ev.t });
      stationCue(ev.station);
      ticker(`Foreman · ${ev.summary}`, '#e2bd6a');
      break;
    case 'foreman.toolResult': {
      const c = S.toolChips.get(ev.toolId);
      if (c && ev.isError) c.classList.add('err');
      const ft = S.foreman.items.find((x) => x.id === ev.toolId);
      if (ft) { ft.status = ev.isError ? 'error' : 'ok'; ft.preview = ev.preview; ft.endT = ev.t; }
      if (ev.isError) cue('error');
      break;
    }
    case 'foreman.usage':
      st.costTail = true; // spent after the last reported cost (a stopped turn never reports its own)
      st.tokensOut += ev.output || 0;
      st.foremanUsage.push(ev);
      if (ev.model && !S.foreman.model) S.foreman.model = ev.model;
      break;
    case 'worker.spawn': {
      endThinking();
      S.chipRow = null;
      if (S.workers.has(ev.workerId)) break;
      const id = identify(tr, ev), hire = id.hire ? { title: id.hireTitle } : null;
      const w = {
        id: ev.workerId, name: id.name, color: id.color, morph: id.morph, hat: id.hat, title: id.title, hire: !!hire, type: ev.type, description: ev.description, prompt: ev.prompt, background: ev.background,
        parent: ev.parentWorker, status: 'working', activity: 'Clocking in', tools: [], notes: [], report: '', summary: '',
        tokens: 0, toolUses: 0, startT: ev.t, endT: null, byStation: {}, model: ev.model, usage: [],
      };
      S.workers.set(w.id, w);
      S.order.push(w.id);
      const parent = w.parent && S.workers.get(w.parent);
      const role = hire ? `${esc(hire.title || 'saved worker')} <span class="star" title="Saved worker">★</span>` : esc(w.type);
      logEntry('hire', `${avatarHtml(w)}<div class="line"><b>${parent ? esc(parent.name) + ' hired' : hire ? 'Rehired' : 'Hired'} ${esc(w.name)}</b> <span class="muted">· ${role}</span><span class="sub">${esc(w.description)}</span></div>`, () => selectWorker(w.id));
      if (!w.parent) S.foreman.items.push({ kind: 'hire', workerId: w.id, t: ev.t });
      ticker(`${hire ? 'Rehired' : 'Hired'} ${w.name}: ${w.description}`, w.color);
      cue('hire');
      break;
    }
    case 'worker.started': {
      const w = S.workers.get(ev.workerId);
      if (w) w.background = ev.background;
      break;
    }
    case 'worker.backgrounded': {
      const w = S.workers.get(ev.workerId);
      if (w) w.background = true;
      break;
    }
    case 'worker.progress': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      if (ev.activity) w.activity = ev.activity;
      if (ev.tokens != null) w.tokens = ev.tokens;
      if (ev.toolUses != null) w.toolUses = ev.toolUses;
      break;
    }
    case 'worker.usage': {
      const w = S.workers.get(ev.workerId);
      if (w) { w.usage.push(ev); if (ev.model && !w.model) w.model = ev.model; }
      st.costTail = true;
      break;
    }
    case 'worker.tool': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      st.tools++;
      st.byStation[ev.station] = (st.byStation[ev.station] || 0) + 1;
      w.byStation[ev.station] = (w.byStation[ev.station] || 0) + 1;
      w.tools.push({ kind: 'tool', id: ev.toolId, name: ev.name, summary: ev.summary, station: ev.station, input: ev.input, status: 'running', t: ev.t });
      w.activity = ev.summary;
      ticker(`${w.name} · ${ev.summary}`, w.color);
      stationCue(ev.station);
      break;
    }
    case 'worker.toolResult': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      const t = w.tools.find((x) => x.id === ev.toolId);
      if (t) { t.status = ev.isError ? 'error' : 'ok'; t.preview = ev.preview; t.endT = ev.t; }
      if (ev.isError) cue('error');
      break;
    }
    case 'worker.text': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      w.tools.push({ kind: 'note', text: ev.text, t: ev.t });
      break;
    }
    case 'worker.done': {
      const w = S.workers.get(ev.workerId);
      if (!w || w.endT != null) break;
      w.status = ev.status || 'completed';
      w.endT = ev.t;
      if (ev.summary) w.summary = ev.summary;
      if (ev.tokens != null) w.tokens = ev.tokens;
      if (ev.toolUses != null) w.toolUses = ev.toolUses;
      w.activity = w.status === 'completed' ? 'Report delivered' : `Ended: ${w.status}`;
      for (const t of w.tools) if (t.status === 'running') t.status = 'ok';
      logEntry('ret', `${avatarHtml(w)}<div class="line"><b>${esc(w.name)} ${w.status === 'completed' ? 'delivered a report' : 'stopped (' + esc(w.status) + ')'}</b><span class="sub">${esc(firstLine(w.summary) || w.description)}</span></div>`, () => selectWorker(w.id));
      ticker(`${w.name} ${w.status === 'completed' ? 'finished' : w.status}`, w.color);
      cue(w.status === 'completed' ? 'report' : 'error');
      break;
    }
    case 'worker.handback': {
      const w = S.workers.get(ev.workerId);
      if (w) w.report = ev.report;
      break;
    }
    case 'job.rate':
      S.rate = ev;
      break;
    case 'job.result': {
      endThinking();
      st.cost = ev.costUsd;
      st.costTail = false;
      st.durationMs = ev.durationMs;
      // Calibrate per-model cost factors so worker costs add up to what Claude Code reports.
      if (ev.modelUsage) {
        for (const [model, mu] of Object.entries(ev.modelUsage)) {
          if (mu.costUSD == null) continue;
          const est = usageCost({ model, inputRaw: mu.input, cacheRead: mu.cacheRead, cacheWrite: mu.cacheWrite, output: mu.output });
          if (est > 0) st.factor[familyKey(model)] = mu.costUSD / est;
        }
      }
      if (ev.tokens) { st.tokensIn = ev.tokens.input + ev.tokens.cacheRead + ev.tokens.cacheWrite; }
      if (S.meta) S.meta.sessionId = ev.sessionId || S.meta.sessionId;
      if (ev.numTurns != null) S.foreman.numTurns = ev.numTurns;
      for (const x of S.foreman.items) if (x.status === 'running') x.status = 'ok';
      S.finalText = stripSaves(ev.result) || S.finalText;
      const denied = ev.permissionDenials && ev.permissionDenials.length ? `<span>blocked: ${esc([...new Set(ev.permissionDenials)].join(', '))}</span>` : '';
      const title = ev.limitHit ? 'Usage limit hit' : ev.isError ? 'Turn ended with an error' : 'Answer';
      const resText = stripSaves(ev.result);
      const showCost = ev.costUsd != null && !S.meta?.demo;
      const metaRow = `<div class="result-meta"><span>${fmtDur(ev.durationMs)}</span><span>${ev.numTurns ?? '?'} turns</span><span>${S.order.length} workers</span><span>${st.tools} tool calls</span>${showCost ? `<span>$${ev.costUsd.toFixed(3)} equiv. so far</span>` : ''}${denied}</div>${S.viewing ? `<div class="result-meta"><a href="${exportHref(S.viewing)}" title="Download a readable dossier of this shift (markdown)" style="color:var(--gold);text-decoration:none;font-family:var(--sans);font-weight:600">Export shift</a></div>` : ''}`;
      const prev = S.lastForeman;
      S.lastForeman = null;
      if (prev && resText && prev.text === resText && prev.el.isConnected) {
        // The foreman's last message is the answer: promote that entry instead of printing the text twice.
        prev.el.classList.add('result');
        if (ev.isError) prev.el.classList.add('bad');
        prev.el.querySelector('.who').textContent = title;
        prev.el.insertAdjacentHTML('beforeend', metaRow);
        const log = $('log');
        if (!S.instant && log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
      } else {
        logEntry('result' + (ev.isError ? ' bad' : ''), `<div class="who">${title}</div><div class="mdx">${md(resText || '(no text)')}</div>${metaRow}`);
      }
      $('btnCopyResult').disabled = !S.finalText;
      if (ev.isError) cue('error'); else if (!ev.limitHit) { cue('whoosh'); cue('chord'); }
      break;
    }
    case 'crew.saved': {
      const hires = ev.hires || [];
      const f = ev.factory;
      const el = logEntry('saved', `<div class="who">★ Saved to the Hiring hall</div>
        ${f ? `<div class="sv-f"><span>${esc(f.icon || '🏭')}</span><b>${esc(f.name)}</b><span class="muted">factory · ${f.crew} workers</span></div>` : ''}
        <div class="sv-row">${hires.map((h) => `<div class="sv-h"><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}</small></span></div>`).join('')}</div>
        <div class="sv-a"><button class="ghost small" data-open="${esc(f ? 'factories' : 'crew')}">Open Hiring hall</button>${f ? `<button class="primary small" data-use="${esc(f.id)}">Use this factory</button>` : ''}</div>`);
      paintAvatars(el);
      el.querySelector('[data-open]').onclick = () => { if (f) hall.profileId = f.id; else if (hires[0]) hall.hireId = hires[0].id; openHall(el.querySelector('[data-open]').dataset.open); };
      const use = el.querySelector('[data-use]');
      if (use) use.onclick = () => { opt.profile.value = f.id; store.set('profile', f.id); applyProfileDefaults(); use.textContent = 'In use'; use.disabled = true; };
      ticker(`Saved ${f ? f.name + ' with ' : ''}${hires.map((h) => h.name).join(', ')}`, '#e2bd6a');
      cue('saved');
      break;
    }
    case 'crew.saveError':
      logEntry('err', 'Could not save the crew: ' + esc(ev.error));
      break;
    case 'job.paused':
      S.paused = ev.resumeAt;
      logEntry('sys pause', `⏸ Paused for the usage limit. The crew picks this back up automatically at <b>${fmtClock(ev.resumeAt)}</b>.`);
      break;
    case 'job.closing':
      logSys(ev.reason === 'idle' ? 'No new orders for a while, so the foreman clocked out. Use "Continue this session" to pick it back up.' : 'Clocking out after this turn…');
      break;
    case 'job.stderr':
      if (/error|fail|denied|not found|invalid/i.test(ev.text)) logEntry('err', esc(ev.text.slice(0, 600)));
      break;
    case 'job.end':
      endThinking();
      S.ended = true;
      st.endAt = tr.endAt ?? Date.now();
      if (S.meta) S.meta.status = ev.status;
      if (ev.status === 'failed' && ev.error) logEntry('err', esc(ev.error));
      if (ev.status === 'stopped') logSys('Shift stopped by you.');
      if (ev.status === 'interrupted') logSys('Shift was interrupted.');
      if (ev.status === 'done') logSys('Shift closed.');
      break;
    default:
      break;
  }
  markDirty();
}

const SAVE_BLOCK = /```factory-save[^\n]*\n[\s\S]*?```\n?/g;
const stripSaves = (t) => String(t || '').replace(SAVE_BLOCK, '').trim();

function endThinking() {
  if (S.thinkEntry) { S.thinkEntry.remove(); S.thinkEntry = null; }
}

// ---------- terminal log ----------
function logEntry(cls, html, onClick) {
  const el = document.createElement('div');
  el.className = 'entry ' + cls;
  el.innerHTML = html;
  if (onClick) el.addEventListener('click', onClick);
  const log = $('log');
  // While attachPanels replays a history (S.instant) nothing is measured or scrolled per entry: that forced a layout
  // for every line. It scrolls once at the end.
  const stick = !S.instant && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.appendChild(el);
  if (el.querySelector('canvas.av')) paintAvatars(el);
  if (stick) log.scrollTop = log.scrollHeight;
  return el;
}
function logSys(text) { return logEntry('sys', esc(text)); }
function addChip(ev) {
  if (!S.chipRow) S.chipRow = logEntry('sys', '<div class="chip-row"></div>').firstChild;
  const c = document.createElement('span');
  c.className = 'chip';
  c.innerHTML = `<span class="tn">${esc(ev.name.replace(/^mcp__/, ''))}</span>${esc(ev.summary.length > 46 ? ev.summary.slice(0, 45) + '…' : ev.summary)}`;
  c.title = JSON.stringify(ev.input || {}, null, 1).slice(0, 800);
  S.chipRow.appendChild(c);
  S.toolChips.set(ev.toolId, c);
  if (S.instant) return;
  const log = $('log');
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight; // not while reading back
}
function flash(el) { el.animate([{ boxShadow: '0 0 0 3px var(--gold)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 700 }); }

// ---------- ticker ----------
function ticker(text, color) {
  if (S.instant) return;
  const t = $('ticker');
  const el = document.createElement('div');
  el.className = 'tick';
  el.innerHTML = `<i style="background:${color}"></i>${esc(text)}`;
  t.prepend(el);
  while (t.children.length > 4) t.lastChild.remove();
  setTimeout(() => el.classList.add('fade'), 5200);
  setTimeout(() => el.remove(), 6000);
}

// ---------- tooltip ----------
function showTooltip(id, x, y) {
  const tt = $('tooltip');
  if (!id) { tt.classList.add('hidden'); return; }
  if (id === 'foreman') {
    tt.innerHTML = `<b>Foreman</b><span class="muted">The main agent. Plans the order, hires workers, writes the final answer. Click to open his panel.</span>`;
  } else {
    const w = S.workers.get(id);
    if (!w) { tt.classList.add('hidden'); return; }
    tt.innerHTML = `<b style="color:${w.color}">${esc(w.name)}</b> <span class="muted" style="display:inline">· ${esc(w.hire ? w.title || w.type : w.type)}</span><span class="muted">${esc(w.description)}</span><div style="margin-top:4px;font-family:var(--mono);font-size:11.5px">${esc(w.activity || '')}</div>`;
  }
  tt.classList.remove('hidden');
  const fw = $('floor').clientWidth;
  tt.style.left = Math.min(x + 16, fw - 290) + 'px';
  tt.style.top = y + 16 + 'px';
}

// ---------- panels (throttled) ----------
let dirty = false;
function markDirty() {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => { dirty = false; renderPanels(); });
}

function renderPanels() {
  const working = S.order.filter((id) => S.workers.get(id).status === 'working').length;
  $('stWorkers').textContent = S.order.length ? `${working}/${S.order.length}` : '0';
  const st = S.stats || freshStats();
  $('stTools').textContent = fmtNum(st.tools);
  $('stTokens').textContent = fmtNum(st.tokensOut + sumWorkerTokens());
  const live = S.meta && !S.ended && S.meta.status === 'running';
  if (S.meta?.demo) $('stCost').textContent = 'demo';
  else if (st.cost != null && !live && !st.costTail) $('stCost').textContent = '$' + st.cost.toFixed(2);
  else if (S.meta) { const est = Math.max(st.cost || 0, liveCostEstimate()); $('stCost').textContent = est ? '≈$' + est.toFixed(2) : '…'; }
  else $('stCost').textContent = '$0.00';
  if (S.rate && S.rate.fiveHour != null) {
    $('stLimit').textContent = Math.round(S.rate.fiveHour * 100) + '%';
    $('stLimitBar').style.width = Math.round(S.rate.fiveHour * 100) + '%';
  }
  renderStatus();
  const total = Object.values(st.byStation).reduce((a, b) => a + b, 0);
  setHTML($('stationBar'), total ? Object.entries(st.byStation).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<i style="width:${(v / total) * 100}%;background:${(STATIONS[k] || STATIONS.switchboard).tint}" title="${esc((STATIONS[k] || STATIONS.switchboard).label)}: ${v}"></i>`).join('') : '');
  sound.setBusy(working, S.mode === 'replay' ? !!S.replay?.playing : !!S.meta && !S.ended);
  const done = S.order.length - working;
  $('crewCount').textContent = S.order.length ? `${working} on the floor · ${done} clocked out` : 'Nobody hired yet';
  renderRoster(working, st);
  if (S.selected) renderDetail();
  const n = [...S.live].length;
  document.title = (n ? `● ${n} live · ` : '') + 'Claude Factory';
  $('empty').classList.toggle('hidden', !!S.meta);
  renderLiveTabs();
  renderBuildings();
}

// The building switch: one chip per building (status light, shift, how many are on its floor) and the block
// view. Shown over both the 3D floor and the blueprint.
function renderBuildings() {
  syncBuildings();
  const vb = viewedBuilding();
  let html = '';
  for (let b = 0; b < BUILDINGS; b++) {
    const info = buildingInfo(b), free = info.status === 'free';
    const tip = free ? `Building ${b + 1} is free. Click to start a new shift here.` : `Building ${b + 1}: ${info.title}${info.replay ? ' (replay)' : ''}`;
    html += `<button class="bc ${!S.block && b === S.focus ? 'on' : ''} ${b === vb ? 'view' : ''} ${free ? 'free' : ''}" data-b="${b}" title="${esc(tip)}"><i class="${info.status}"></i><b>${b + 1}</b><span>${free ? 'Free' : esc(info.title) + (info.replay ? ' · replay' : '')}</span>${free ? '' : `<em title="On the floor">${onFloor(b)}</em>`}</button>`;
  }
  html += `<button class="bc blk ${S.block ? 'on' : ''}" data-block title="Zoom out to the whole block (B)">Block</button>`;
  setHTML($('bldgBar'), html);
  // A viewed shift without a building: say why the floor is not showing it.
  const tr = viewedTrack();
  let note = '';
  if (tr && tr.b < 0) note = tr.replay ? '<b>Waiting for a building.</b> All three are busy. This replay moves in when one finishes; its log plays meanwhile.' : '<b>Waiting for a building.</b> All three are busy. This shift is running and moves in as soon as one finishes.';
  else if (!tr && S.mode === 'live' && S.viewing && S.meta) note = 'This shift is finished and is not on the block any more. Its log and answer are still here.';
  const box = $('floorNote');
  if (setHTML(box, note)) box.classList.toggle('hidden', !note);
}
$('bldgBar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.block != null) { if (S.block) focusBuilding(S.focus); else showBlock(); }
  else openBuilding(+b.dataset.b);
});
// Crews walk in and out between events, so the chip counts get their own slow tick.
setInterval(() => { if (!document.hidden) renderBuildings(); }, 500);

// Write innerHTML only when it changed. The panels re-render on every event and once a second, and most of
// those passes change nothing; rebuilding the DOM anyway was the main cost on the frame rate.
const lastHTML = new WeakMap();
function setHTML(el, html) {
  if (lastHTML.get(el) === html) return false;
  lastHTML.set(el, html);
  el.innerHTML = html;
  return true;
}

// The roster keeps one element per worker. A card's head (portrait, name, status) and body (task, activity,
// tool strip, numbers) are rebuilt only when their own HTML changes, the clock is a text node of its own, and
// cards are moved only when the order changes.
const rosterCards = new Map(); // worker id -> { el, head, body, time, cls }
function renderRoster(working, st) {
  const roster = $('roster');
  if (!S.order.length) {
    for (const c of rosterCards.values()) c.el.remove();
    rosterCards.clear();
    setHTML(roster, `<div class="none">${S.meta ? 'The foreman has not hired anyone yet.<br>Small orders get handled solo.' : 'Workers show up here when the foreman hires them.'}</div>`);
    return;
  }
  if (!rosterCards.size) setHTML(roster, '');
  for (const [id, c] of rosterCards) if (!S.workers.has(id)) { c.el.remove(); rosterCards.delete(id); }
  const showCost = !S.meta?.demo;
  const rank = (id) => (S.workers.get(id).status === 'working' ? 0 : 1);
  const sorted = [...S.order].sort((a, b) => rank(a) - rank(b) || (rank(a) ? (S.workers.get(b).endT ?? 0) - (S.workers.get(a).endT ?? 0) : 0));
  let prev = null;
  for (const id of sorted) {
    const w = S.workers.get(id);
    let c = rosterCards.get(id);
    if (!c) {
      const el = document.createElement('div');
      el.dataset.id = id;
      el.style.setProperty('--wc', w.color);
      el.innerHTML = '<div style="display:contents"></div><div style="display:contents"></div>';
      c = { el, headEl: el.children[0], bodyEl: el.children[1], timeEl: null, time: null, cls: null };
      rosterCards.set(id, c);
    }
    const cls = `wcard ${w.status !== 'working' ? 'done' : ''} ${S.selected === id ? 'sel' : ''} ${w.hire ? 'hire' : ''}`;
    if (c.cls !== cls) { c.el.className = cls; c.cls = cls; }
    const head = `<div class="row1"><canvas class="av" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas><div class="who"><div class="nm">${esc(w.name)}${w.hire ? ' <span class="star" title="Saved worker">★</span>' : ''}</div><div class="ty">${esc(w.hire ? w.title || w.type : w.type)}${w.background ? ' · background' : ''}${w.parent ? ' · sub-hire' : ''}</div></div><span class="st ${esc(w.status)}">${w.status === 'working' ? 'working' : w.status === 'completed' ? 'done' : esc(w.status)}</span></div>`;
    if (setHTML(c.headEl, head)) paintAvatars(c.headEl);
    const tools = w.tools.filter((t) => t.kind === 'tool');
    const mini = tools.slice(-24).map((t) => `<i style="flex:1;background:${(STATIONS[t.station] || STATIONS.switchboard).tint};opacity:${t.status === 'error' ? 0.35 : 0.9}"></i>`).join('');
    const cost = showCost && w.usage.length ? workerCost(w) : null;
    const body = `<div class="task">${esc(w.description)}</div>
        <div class="now">${esc(w.activity || '')}</div>
        ${mini ? `<div class="mini">${mini}</div>` : ''}
        <div class="meta"><span>${tools.length} tools</span><span>${w.tokens ? fmtNum(w.tokens) + ' tok' : ''}</span>${cost != null ? `<span title="Estimated share of the shift cost">${(S.ended || st.cost != null) && !st.costTail ? '' : '≈'}$${cost.toFixed(cost < 0.1 ? 3 : 2)}</span>` : ''}<span class="el"></span></div>`;
    if (setHTML(c.bodyEl, body)) { c.timeEl = c.bodyEl.querySelector('.el'); c.time = null; }
    const time = elapsed(w);
    if (c.time !== time && c.timeEl) { c.timeEl.textContent = time; c.time = time; }
    const want = prev ? prev.nextSibling : roster.firstChild;
    if (want !== c.el) roster.insertBefore(c.el, want);
    prev = c.el;
  }
}

// Crew pictures are renders of the 3D model (axo3d.js); the 2D drawing is the fallback without WebGL.
function portrait(c, morph, hat, o = {}) {
  if (renderPortrait(c, morph, hat || 'hardhat', o)) return;
  drawAxoPreview(c, morph, hat || 'hardhat', o.mode === 'head' ? { zoom: 1.45 } : { zoom: 1, wave: o.wave });
}
function paintAvatars(root) {
  for (const c of root.querySelectorAll('canvas.av')) {
    if (c.dataset.painted === c.dataset.morph + '|' + c.dataset.hat) continue;
    portrait(c, c.dataset.morph, c.dataset.hat, { mode: 'head' });
    c.dataset.painted = c.dataset.morph + '|' + c.dataset.hat;
  }
}
const hatOf = (w) => w.hat || HAT_OF_TYPE[w.type] || 'hardhat';
const avatarHtml = (w) => `<canvas class="av log" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas>`;

function renderStatus() {
  const pill = $('statusPill');
  let cls = 'idle', text = 'Floor is quiet';
  const m = S.meta;
  if (S.mode === 'replay') { cls = 'replaying'; text = 'Replay'; }
  else if (m && !S.ended) {
    if (S.paused) { cls = 'paused'; text = `Paused until ${fmtClock(S.paused)}`; }
    else if (m.status === 'waiting') { cls = 'waiting'; text = 'Waiting for orders'; }
    else { cls = 'running'; text = m.demo ? 'Demo shift running' : 'Shift running'; }
  } else if (m && S.ended) {
    const s = m.status;
    cls = s === 'done' ? 'done' : s;
    text = s === 'done' ? 'Shift complete' : s === 'stopped' ? 'Shift stopped' : s === 'interrupted' ? 'Interrupted' : 'Shift failed';
  }
  pill.className = 'pill ' + cls;
  pill.querySelector('b').textContent = text;
  $('shiftTitle').textContent = m ? m.prompt.replace(/\s+/g, ' ') : '';
  const open = S.mode === 'live' && m && !S.ended;
  const realOpen = open && !m.demo;
  $('btnStop').classList.toggle('hidden', !open);
  $('btnEnd').classList.toggle('hidden', !realOpen);
  $('btnNew').classList.toggle('hidden', !realOpen);
  $('btnDemo').classList.toggle('hidden', !!open);
  $('btnSend').textContent = S.armedDemo ? 'Run demo' : realOpen ? 'Send' : 'Start shift';
  $('btnSend').disabled = sending;
  $('setupBox').classList.toggle('collapsed', !!realOpen);
  $('liveHint').classList.toggle('hidden', !realOpen);
  const target = S.target != null && S.mode === 'idle' && !trackIn(S.target) ? S.target : null;
  if (target == null && S.mode === 'idle') S.target = null;
  $('liveHint').classList.toggle('hidden', !realOpen && target == null);
  if (realOpen) $('liveHint').innerHTML = `Messages go straight to the running foreman${m.status === 'running' ? ' (it reads them when the current turn ends)' : ''}. For a separate shift alongside it, click a <b>free building</b> or press <b>New shift</b>.`;
  else if (target != null) {
    const others = [...tracks.values()].filter((t) => !t.ended && !t.replay).length;
    $('liveHint').innerHTML = `<b>Building ${target + 1} is free.</b> Your order starts a new shift here${others ? `, alongside the ${others === 1 ? 'one' : others} already running` : ''}.`;
    if (cls === 'idle') pill.querySelector('b').textContent = `Building ${target + 1} is free`;
    if (!S.armedDemo) $('btnSend').textContent = `Start shift in building ${target + 1}`;
  }
  const canResume = S.mode !== 'replay' && m && S.ended && !m.demo && m.sessionId;
  $('resumeRow').classList.toggle('hidden', !canResume);
  if (canResume) $('resumeHint').textContent = `(${shortPath(m.cwd)})`;
  // An ended shift's Time is its wall-clock length, like the shift log: a result's duration_ms covers one turn only.
  const ms = S.mode === 'replay' ? S.replay?.head || 0 : m ? (S.ended ? (st().endAt || Date.now()) : Date.now()) - st().startAt : 0;
  $('stTime').textContent = fmtDur(ms);
}
const st = () => S.stats || freshStats();
setInterval(() => { if (S.meta && !S.ended && S.mode === 'live') { renderStatus(); markDirty(); } }, 1000);

function renderLiveTabs() {
  const box = $('liveTabs');
  const ids = [...S.live];
  if (!ids.length || (ids.length === 1 && ids[0] === S.viewing && S.mode === 'live')) { setHTML(box, ''); return; }
  setHTML(box, '<span class="lt-h">Live shifts</span>' + ids.map((id) => {
    const j = S.jobs.find((x) => x.id === id) || { title: id };
    const on = id === S.viewing && S.mode === 'live';
    const tr = tracks.get(id), b = tr ? tr.b : -1; // no track yet: the page just loaded and has not seated it
    return `<button class="lt ${on ? 'on' : ''}" data-id="${esc(id)}" title="${esc(j.title)}${b >= 0 ? ' · building ' + (b + 1) : tr ? ' · waiting for a building' : ''}"><i class="${esc(j.status || 'running')}"></i><span>${esc(clip(j.title || 'shift', 28))}</span><em>${b >= 0 ? b + 1 : tr ? 'waiting' : ''}</em></button>`;
  }).join(''));
}
$('liveTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  watch(b.dataset.id); // same as its building chip: the panels switch, the camera flies there
});

function sumWorkerTokens() { let n = 0; for (const w of S.workers.values()) n += w.tokens || 0; return n; }
function elapsed(w) {
  if (S.mode === 'replay') { const end = w.endT ?? S.replay?.head ?? w.startT; return fmtDur(end - w.startT); }
  const end = w.endT ?? (Date.now() - st().startAt);
  return fmtDur(end - w.startT);
}

// ---------- worker detail ----------
function selectWorker(id) {
  S.selected = id;
  views.set('selected', id);
  // Selection and follow belong to the viewed shift's building; go there if the floor is showing another one.
  const b = viewedBuilding();
  if (id && b >= 0) { if (b !== S.focus || S.block) focusBuilding(b); views.call('focusOn', id); }
  else views.set('followMode', false);
  $('detail').classList.toggle('hidden', !id);
  markDirty();
}

// Activity list shared by the worker panel and the foreman panel. Items: tool calls, notes, and (foreman) hires.
function timelineHtml(items, openIds) {
  return items.map((t, i) => {
    if (t.kind === 'note') return `<div class="tl note">“${esc(t.text.slice(0, 240))}${t.text.length > 240 ? '…' : ''}”</div>`;
    if (t.kind === 'hire') {
      const h = S.workers.get(t.workerId);
      return h ? `<div class="tl" data-w="${esc(h.id)}" style="cursor:pointer"><summary><i class="dot" style="background:${h.color}"></i><span class="nm">Hired</span><span class="sm">${esc(h.name)} · ${esc(h.description)}</span></summary></div>` : '';
    }
    // A tool row only changes with its status, result preview, open state or position: reuse its HTML (no
    // JSON.stringify of every input on every frame while a panel is open).
    const open = openIds.has(String(i));
    if (t._h && t._hs === t.status && t._hp === t.preview && t._ho === open && t._hi === i) return t._h;
    const stc = (STATIONS[t.station] || STATIONS.switchboard);
    const stIcon = t.status === 'ok' ? '<span class="ok">✓</span>' : t.status === 'error' ? '<span class="bad">✕</span>' : '<span class="run">…</span>';
    t._hs = t.status; t._hp = t.preview; t._ho = open; t._hi = i;
    return (t._h = `<details class="tl" data-k="${i}" ${open ? 'open' : ''}><summary><i class="dot" style="background:${stc.tint}"></i><span class="nm">${esc(t.name.replace(/^mcp__/, ''))}</span><span class="sm">${esc(t.summary)}</span>${stIcon}</summary>
      <pre>${esc(JSON.stringify(t.input || {}, null, 1))}</pre>${t.preview ? `<pre>${esc(t.preview)}</pre>` : ''}</details>`);
  }).join('');
}

function renderDetail() {
  const box = $('detail');
  const openIds = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.k));
  const scrollTop = box.querySelector('.dbody')?.scrollTop || 0;
  let changed;
  if (S.selected === 'foreman') changed = renderForemanDetail(box, openIds);
  else {
    const w = S.workers.get(S.selected);
    if (!w) { box.classList.add('hidden'); return; }
    changed = renderWorkerDetail(box, w, openIds);
  }
  if (!changed) return; // same HTML as last time: leave the panel (and its open rows and scroll) alone
  box.querySelector('#detailClose').onclick = () => selectWorker(null);
  paintAvatars(box);
  box.querySelector('.dbody').scrollTop = scrollTop;
}

// "Full transcript": everything the worker (or the foreman) saw and said, from the raw stream (public/transcript.js).
const txButton = () => (S.viewing ? '<button class="ghost small" data-tx style="padding:3px 11px;font-size:11.5px" title="Every message, tool call and full result">Full transcript</button>' : '');
function wireTranscript(box, o) {
  const b = box.querySelector('[data-tx]');
  if (b) b.onclick = () => openTranscript({
    job: viewedTrack()?.job || S.viewing, live: S.mode === 'live' && !S.ended, ...o,
    names: Object.fromEntries(S.order.map((id) => { const w = S.workers.get(id); return [id, { name: w.name, color: w.color }]; })),
  });
}
const exportHref = (id) => `/api/jobs/${encodeURIComponent(id)}/export?format=md`;

function renderWorkerDetail(box, w, openIds) {
  const tools = w.tools.filter((t) => t.kind === 'tool');
  const tl = timelineHtml(w.tools, openIds);
  const report = w.report || w.summary;
  const cost = !S.meta?.demo && w.usage.length ? workerCost(w) : null;
  const html = `
    <div class="dh"><canvas class="av big" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas>
      <div style="flex:1;min-width:0"><h2>${esc(w.name)}${w.hire ? ' <span class="star">★</span>' : ''}</h2><span class="muted">${esc(w.hire ? (w.title || w.type) + ' · saved worker' : w.type)} · ${w.status === 'working' ? 'on the floor' : w.status === 'completed' ? 'clocked out' : esc(w.status)}</span></div>
      <button class="icon" id="detailClose" title="Close (Esc)">✕</button></div>
    <div class="dbody">
      <div class="kv"><div><span>Tools</span><b data-kv="0"></b></div><div><span>Tokens</span><b data-kv="1"></b></div><div><span>Cost</span><b data-kv="2"></b></div><div><span>Time</span><b data-kv="3"></b></div></div>
      <div class="sec"><h4>Job ticket</h4><div class="ticket"><b style="color:var(--text)">${esc(w.description)}</b>\n\n${esc(w.prompt || '')}</div></div>
      <div class="sec"><div class="sec-h tx-sec"><h4>Activity</h4>${txButton()}</div><div class="timeline">${tl || '<div class="muted tiny">Nothing yet. Walking in from the lobby.</div>'}</div></div>
      ${report ? `<div class="sec"><h4>Report</h4><div class="report mdx">${md(report)}</div></div>` : ''}
      ${!w.hire && !S.meta?.demo ? `<div class="sec"><button class="ghost small" id="btnSaveHire">★ Save ${esc(w.name)} as a rehire</button></div>` : ''}
    </div>`;
  // The numbers (the clock ticks every second) are text of their own, so the panel is rebuilt only when the worker's
  // activity changes: a selection in a tool's output or a click on a row survives the ticking.
  const changed = setHTML(box, html);
  const nums = [String(tools.length), w.tokens ? fmtNum(w.tokens) : '…', cost != null ? '$' + cost.toFixed(3) : '–', elapsed(w)];
  box.querySelectorAll('.kv b[data-kv]').forEach((b) => { const t = nums[+b.dataset.kv]; if (b.textContent !== t) b.textContent = t; });
  if (!changed) return false;
  wireTranscript(box, { worker: w.id, title: w.name, color: w.color });
  const sv = box.querySelector('#btnSaveHire');
  if (sv) sv.onclick = () => openHall('crew', { draft: { name: w.name, title: w.description, color: w.morph, hat: w.hat || 'hardhat', when: w.description, style: w.prompt ? w.prompt.slice(0, 1500) : '' } });
  return true;
}

// The foreman's own panel: what the main agent did, who he hired and his latest answer.
function foremanSummary() {
  const f = S.foreman, stt = st();
  const tools = f.items.filter((t) => t.kind === 'tool');
  const hired = S.order.map((id) => S.workers.get(id)).filter((w) => !w.parent);
  const tokens = stt.foremanUsage.reduce((a, u) => a + (u.output || 0), 0);
  let cost = null, share = null;
  if (!S.meta?.demo && stt.foremanUsage.length) {
    cost = stt.foremanUsage.reduce((a, u) => a + usageCost(u, stt.factor), 0);
    const total = liveCostEstimate();
    share = total > 0 ? cost / total : null;
  }
  const m = S.meta;
  const status = !m ? 'no shift yet' : S.ended ? 'clocked out' : S.paused ? 'paused for the usage limit' : m.status === 'waiting' ? 'waiting for orders' : 'running the shift';
  return { model: f.model || m?.model || '', turns: f.numTurns ?? f.orders, tools, hired, tokens, cost, share, status, answer: S.finalText };
}
function renderForemanDetail(box, openIds) {
  const f = foremanSummary();
  const tl = timelineHtml(S.foreman.items, openIds);
  const costText = f.cost == null ? '–' : `$${f.cost.toFixed(f.cost < 0.1 ? 3 : 2)}${f.share != null ? ' · ' + Math.round(f.share * 100) + '%' : ''}`;
  const html = `
    <div class="dh"><canvas class="av big" data-morph="gold" data-hat="crown"></canvas>
      <div style="flex:1;min-width:0"><h2>Foreman</h2><span class="muted">Main agent${f.model ? ' · ' + esc(f.model) : ''} · ${esc(f.status)}</span></div>
      <button class="icon" id="detailClose" title="Close (Esc)">✕</button></div>
    <div class="dbody">
      <div class="kv"><div><span>Turns</span><b>${f.turns || 0}</b></div><div><span>Tools</span><b>${f.tools.length}</b></div><div><span>Tokens</span><b>${f.tokens ? fmtNum(f.tokens) : '…'}</b></div><div title="His own share of the shift cost; the rest went to the crew"><span>Cost share</span><b>${costText}</b></div></div>
      <div class="sec"><h4>Hired ${f.hired.length ? f.hired.length + (f.hired.length === 1 ? ' worker' : ' workers') : ''}</h4>${f.hired.length ? `<div class="sv-row">${f.hired.map((w) => `<div class="sv-h" data-w="${esc(w.id)}" style="cursor:pointer" title="Open ${esc(w.name)}"><canvas class="av" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas><span><b>${esc(w.name)}</b><small>${esc(w.status === 'working' ? w.description : w.status === 'completed' ? 'done · ' + w.description : w.status + ' · ' + w.description)}</small></span></div>`).join('')}</div>` : '<div class="muted tiny">Nobody yet. Small orders get handled solo.</div>'}</div>
      <div class="sec"><div class="sec-h tx-sec"><h4>Activity</h4>${txButton()}</div><div class="timeline">${tl || '<div class="muted tiny">Nothing yet. He is waiting for an order.</div>'}</div></div>
      ${f.answer ? `<div class="sec"><h4>Latest answer</h4><div class="report mdx">${md(f.answer)}</div></div>` : ''}
    </div>`;
  if (!setHTML(box, html)) return false;
  wireTranscript(box, { worker: 'foreman', title: 'Foreman', color: '#e2bd6a' });
  box.querySelectorAll('[data-w]').forEach((el) => (el.onclick = () => selectWorker(el.dataset.w)));
  return true;
}

$('roster').addEventListener('click', (e) => {
  const c = e.target.closest('.wcard');
  if (c) selectWorker(c.dataset.id);
});

// ---------- legend ----------
$('legend').innerHTML = Object.entries(STATIONS).filter(([k]) => !['pods', 'lobby'].includes(k)).map(([, s]) => `<div><i style="background:${s.tint}"></i><div><b>${esc(s.label)}</b><span>${esc(s.sub)}</span></div></div>`).join('')
  + '<div><i style="background:transparent"></i><div><span>Drag to pan · right-drag to orbit · scroll to zoom · double-click to fit · click a worker to follow</span></div></div>';
$('btnLegend').onclick = () => $('legend').classList.toggle('hidden');

// ---------- network ----------
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-factory': '1', ...(opts.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function onJobs(msg) {
  S.jobs = msg.jobs;
  S.live = new Set(msg.live);
  S.schedule = msg.schedule || [];
  renderShifts();
  markDirty();
}
let helloSeen = false;
function connect() {
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type === 'hello' || msg.type === 'jobs') onJobs(msg);
    // The first hello seats the shifts that are already running (their history is fetched only now, with the
    // stream open, so nothing falls between the two). A later hello means the stream dropped and came back.
    if (msg.type === 'hello') { resync({ first: !helloSeen }).catch((e) => console.warn('resync failed:', e)); helloSeen = true; }
    if (msg.type === 'crew') { S.crew = msg.crew; renderProfiles(); refreshHall(); }
    if (msg.type === 'event') onLiveEvent(msg.event);
  };
  es.onerror = () => { /* EventSource retries on its own */ };
}

function onLiveEvent(ev) {
  let tr = tracks.get(ev.job);
  if (ev.kind === 'job.created') {
    S.live.add(ev.job);
    if (!tr) tr = openTrack(ev.job, { fresh: ev.seq === 1 }); // first free building, or the line
    const mine = S.mine.has(ev.job) || S.starting > 0;
    const busyElsewhere = S.mode === 'replay' || (S.mode === 'live' && S.meta && !S.ended && S.viewing !== ev.job && !mine)
      || (S.mode === 'idle' && S.target != null && !mine) // the owner picked a free building and is writing an order
      || (!mine && $('prompt').value.trim() !== ''); // the owner is writing an order: it must not turn into a follow-up to this shift
    if (!busyElsewhere) viewShift(ev.job);
    else ticker(`New shift started${tr.b >= 0 ? ' in building ' + (tr.b + 1) : ', waiting for a building'}: ${ev.prompt.slice(0, 60)}`, '#e2bd6a');
  }
  if (ev.kind === 'job.end') S.live.delete(ev.job);
  if (!tr && S.live.has(ev.job)) tr = openTrack(ev.job); // a running shift this page had not heard of: load it
  if (!tr || tr.replay) { markDirty(); return; }
  if (tr.attaching) { tr.pending.push(ev); return; }
  if (ev.seq <= tr.lastSeq) return;
  // A hole in the numbering means an event never reached this page: load the history again rather than guess.
  if (ev.seq > tr.lastSeq + 1) { tr.loading = attachTrack(tr).catch((e) => console.warn('could not reload shift', ev.job, e)); tr.pending.push(ev); return; }
  deliver(tr, ev);
}

// Watch a running shift: track it if it is not on the block yet, and point the panels at it.
async function watch(id) {
  const tr = tracks.get(id) || openTrack(id);
  viewShift(id);
  await tr.loading;
}

// The event stream (re)connected. first: the page just loaded, so seat every running shift, in start order, and
// fast-forward each building. Later: the laptop slept, the network blinked or the server restarted, so every
// tracked shift catches up on what it missed, or is closed out if it is no longer running.
const RESYNC_REPLAY_MAX = 80; // more missed events than this and the floor jumps to the current state
async function resync({ first } = {}) {
  const stale = [...tracks.values()].filter((tr) => !tr.replay && !tr.ended && !tr.attaching);
  for (const id of startOrder(S.live, S.jobs)) if (!tracks.has(id)) openTrack(id);
  if (S.mode === 'idle' && !S.meta && tracks.size && S.target == null) viewSomething({ snap: first });
  const jobs = stale.map((tr) => resyncTrack(tr).catch((e) => console.warn('resync failed:', tr.job, e)));
  await Promise.all([...jobs, ...[...tracks.values()].map((tr) => tr.loading)]);
}
async function resyncTrack(tr) {
  const id = tr.job;
  const alive = () => tracks.get(id) === tr;
  if (S.live.has(id)) {
    const hold = holdTrack(tr), b0 = tr.b;
    try {
      const { events } = await api(`/api/jobs/${id}/events`);
      if (!hold.mine() || !alive()) return;
      const missed = events.filter((e) => e.seq > tr.lastSeq);
      // moved into a building while this was loading (moveIn only cleared the floor): it needs the whole history
      if (missed.length > RESYNC_REPLAY_MAX || tr.b !== b0) loadTrack(tr, events);
      else for (const ev of missed) deliver(tr, ev);
    } finally {
      hold.release();
    }
    return;
  }
  // Not running any more. Its saved history has the real ending unless the server died mid-shift.
  try { await attachTrack(tr); } catch { /* history is gone; close out what is on the floor */ }
  if (!alive() || tr.ended) return;
  for (const wid of [...tr.working]) deliver(tr, { kind: 'worker.done', job: id, workerId: wid, status: 'interrupted', summary: '', t: tr.lastT });
  const job = S.jobs.find((j) => j.id === id);
  deliver(tr, { kind: 'job.end', job: id, status: job && !['running', 'waiting'].includes(job.status) ? job.status : 'interrupted', t: tr.lastT });
}

// ---------- composer ----------
const opt = {
  cwd: $('optCwd'), model: $('optModel'), mode: $('optMode'), workers: $('optWorkers'), delegate: $('optDelegate'), profile: $('optProfile'),
};
const crewLabel = (v) => (+v >= 33 ? '∞' : String(v));
// The slider runs 1..32 with 33 meaning no cap. A saved cap above 32 (older factories allowed 64) becomes 32, never
// the 33 the browser would clamp it to, which would send 0 = no cap at all.
const crewSlider = (n) => (+n > 0 ? Math.min(32, Math.round(+n)) : 33);
opt.model.value = store.get('model', '');
opt.mode.value = store.get('mode', 'readonly');
opt.workers.value = store.get('workers', 4);
opt.delegate.checked = store.get('delegate', true);
$('crewVal').textContent = crewLabel(opt.workers.value);
opt.workers.oninput = () => { $('crewVal').textContent = crewLabel(opt.workers.value); store.set('workers', +opt.workers.value); };
opt.model.onchange = () => store.set('model', opt.model.value);
opt.mode.onchange = () => store.set('mode', opt.mode.value);
opt.delegate.onchange = () => store.set('delegate', opt.delegate.checked);
opt.cwd.onchange = () => store.set('cwd', opt.cwd.value);
opt.profile.onchange = () => { store.set('profile', opt.profile.value); applyProfileDefaults(); };

function renderProfiles() {
  if (!S.crew) return;
  const cur = opt.profile.value || store.get('profile', 'auto');
  opt.profile.innerHTML = `<option value="auto">✨ Auto (foreman picks the crew)</option>` + S.crew.profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.icon)} ${esc(p.name)}${p.crew.length ? ` (${p.crew.length} saved)` : ''}</option>`).join('');
  opt.profile.value = S.crew.profiles.some((p) => p.id === cur) ? cur : 'auto';
}
function applyProfileDefaults() {
  const p = S.crew && S.crew.profiles.find((x) => x.id === opt.profile.value);
  if (!p) return;
  opt.mode.value = p.mode; store.set('mode', p.mode);
  if (p.model !== undefined) { opt.model.value = [...opt.model.options].some((o) => o.value === p.model) ? p.model : ''; store.set('model', opt.model.value); }
  if (p.maxWorkers != null) { opt.workers.value = crewSlider(p.maxWorkers); opt.workers.oninput(); }
  if (p.cwd) { opt.cwd.value = p.cwd; store.set('cwd', p.cwd); }
}

$('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!sending) $('composer').requestSubmit(); }
});

function liveShiftOpen() { return S.mode === 'live' && S.meta && !S.ended && !S.meta.demo; }
async function startShift(prompt, { forceNew } = {}) {
  if (S.mode === 'replay') exitReplay(true);
  if (!forceNew && liveShiftOpen()) {
    await api(`/api/jobs/${S.viewing}/message`, { method: 'POST', body: JSON.stringify({ text: prompt }) });
    return;
  }
  const resume = !forceNew && !$('resumeRow').classList.contains('hidden') && $('optResume').checked && S.meta?.sessionId;
  const w = +opt.workers.value;
  const body = {
    prompt, model: opt.model.value, mode: opt.mode.value, maxWorkers: w >= 33 ? 0 : w, delegate: opt.delegate.checked, profileId: opt.profile.value,
    cwd: resume ? S.meta.cwd : opt.cwd.value.trim() || S.defaultCwd,
    resumeSessionId: resume ? S.meta.sessionId : undefined,
  };
  // The panels let go of the viewed shift so the new one's job.created can take them; a failed start gives them back.
  const was = forceNew ? { mode: S.mode, meta: S.meta, ended: S.ended } : null;
  if (forceNew) { S.mode = 'idle'; S.meta = null; S.ended = true; }
  let job;
  try {
    S.starting++;
    ({ job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(body) }));
  } catch (e) {
    // viewShift re-reads the shift's events, so whatever arrived while the panels were let go shows up too
    if (was && S.mode === 'idle' && !S.meta && !(S.viewing && viewShift(S.viewing))) Object.assign(S, was);
    renderStatus();
    throw e;
  } finally {
    S.starting--;
  }
  S.mine.add(job.id);
  if (forceNew || !viewed(tracks.get(job.id))) await watch(job.id);
}
$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (sending) return;
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); return; }
  sending = true;
  $('btnSend').disabled = true;
  try {
    if (S.armedDemo && S.armedDemo.prompt === prompt) { await startDemo(); return; } // a reloaded demo never becomes a real shift
    await startShift(prompt);
    $('prompt').value = '';
    $('optResume').checked = false;
  } catch (err) {
    logEntry('err', esc(err.message));
  } finally {
    sending = false;
    $('btnSend').disabled = false;
    renderStatus();
  }
});
$('btnNew').onclick = async () => {
  if (sending) return;
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); $('prompt').placeholder = 'Write the order for the new shift, then press New shift'; return; }
  sending = true;
  $('btnSend').disabled = true;
  try { await startShift(prompt, { forceNew: true }); $('prompt').value = ''; } catch (err) { logEntry('err', esc(err.message)); } finally { sending = false; $('btnSend').disabled = false; renderStatus(); }
};
// ?seed=123 in the address bar makes every demo started from this tab repeatable.
const urlSeed = new URLSearchParams(location.search).get('seed');
// demoStarting: a double click on a demo button (or the button plus Enter) must not start two demo shifts.
let demoStarting = false;
async function startDemo(o = {}) {
  if (demoStarting) return;
  demoStarting = true;
  for (const id of ['btnDemo', 'btnDemo2']) $(id).disabled = true;
  try { await startDemoOnce(o); } finally {
    demoStarting = false;
    for (const id of ['btnDemo', 'btnDemo2']) $(id).disabled = false;
  }
}
async function startDemoOnce(o) {
  if (S.mode === 'replay') exitReplay(true);
  const prompt = $('prompt').value.trim();
  const armed = S.armedDemo && S.armedDemo.prompt === prompt ? S.armedDemo : null;
  const seed = o.seed ?? armed?.seed ?? urlSeed ?? undefined;
  try {
    let job;
    S.starting++;
    try { ({ job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ demo: true, prompt: prompt || undefined, profileId: opt.profile.value, seed }) })); } finally { S.starting--; }
    S.mine.add(job.id);
    S.armedDemo = null;
    $('prompt').value = '';
    if (!viewed(tracks.get(job.id))) await watch(job.id);
  } catch (err) { logEntry('err', esc(err.message)); }
  renderStatus();
}
$('btnDemo').onclick = () => startDemo();
$('btnDemo2').onclick = () => startDemo();
// "Run again" from the shift log: put that shift's order and settings back in the composer. Nothing is sent.
// A demo stays a demo: the send button becomes "Run demo" until the text is changed.
function runAgain(j) {
  closeShifts();
  const p = $('prompt');
  p.value = j.prompt || j.title || '';
  if (j.demo) {
    S.armedDemo = { prompt: p.value.trim(), seed: j.seed };
    ticker('Demo order loaded. Press Run demo to play it again. No tokens used.', '#e2bd6a');
  } else {
    S.armedDemo = null;
    const has = (sel, v) => [...sel.options].some((x) => x.value === v);
    opt.profile.value = has(opt.profile, j.profileId) ? j.profileId : 'auto'; store.set('profile', opt.profile.value);
    if (has(opt.mode, j.mode)) { opt.mode.value = j.mode; store.set('mode', j.mode); }
    opt.model.value = has(opt.model, j.model || '') ? j.model || '' : ''; store.set('model', opt.model.value);
    if (j.cwd) { opt.cwd.value = j.cwd; store.set('cwd', j.cwd); }
    if (j.maxWorkers != null) { opt.workers.value = crewSlider(j.maxWorkers); opt.workers.oninput(); }
    if (j.delegate != null) { opt.delegate.checked = !!j.delegate; store.set('delegate', opt.delegate.checked); }
    ticker(liveShiftOpen() ? 'Order loaded. Send adds it to the open shift; New shift runs it on its own.' : 'Order and settings loaded. Nothing was sent.', '#e2bd6a');
  }
  renderStatus();
  p.focus();
}
$('prompt').addEventListener('input', () => { if (S.armedDemo && $('prompt').value.trim() !== S.armedDemo.prompt) { S.armedDemo = null; renderStatus(); } });
$('btnFocusPrompt').onclick = () => $('prompt').focus();
$('btnStop').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/stop`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnEnd').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/end`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnCopyResult').onclick = async () => {
  try { await navigator.clipboard.writeText(S.finalText); $('btnCopyResult').textContent = 'Copied'; setTimeout(() => ($('btnCopyResult').textContent = 'Copy answer'), 1400); } catch { /* clipboard blocked */ }
};

// ---------- shift log + replay ----------
function renderShifts() {
  const list = $('shiftList');
  const sch = $('schedList');
  sch.classList.toggle('hidden', !S.schedule.length);
  sch.innerHTML = S.schedule.map((s) => `<div class="srow sched-row"><div class="tt"><b>⏸ Auto-resume at ${esc(fmtClock(s.at))}</b><span>${esc(s.title || '')} · waiting for the usage limit to reset</span></div><div class="acts"><button class="ghost small" data-s="now" data-id="${esc(s.id)}">Resume now</button><button class="icon" data-s="del" data-id="${esc(s.id)}" title="Cancel">✕</button></div></div>`).join('');
  if (!S.jobs.length) { list.innerHTML = '<div class="muted" style="padding:20px;text-align:center">No shifts yet.</div>'; return; }
  const shown = S.jobs.filter(shiftMatches);
  if (!shown.length) { list.innerHTML = '<div class="muted" style="padding:20px;text-align:center">No shifts match. Clear the search or pick All.</div>'; return; }
  list.innerHTML = shown.map((j) => {
    const live = S.live.has(j.id);
    const when = new Date(j.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
    return `<div class="srow"><div class="tt"><b>${esc(j.title || '(empty)')}${j.demo ? '<span class="tag">demo</span>' : ''}${live ? `<span class="tag" style="color:var(--gold)">${j.status === 'waiting' ? 'open' : 'live'}</span>` : ''}${j.profileName && j.profileId !== 'general' ? `<span class="tag">${esc(j.profileName)}</span>` : ''}</b>
      <span>${when} · ${esc(j.status)} · ${j.workers || 0} workers · ${j.tools || 0} tools${j.turns > 1 ? ` · ${j.turns} turns` : ''}${j.durationMs ? ' · ' + fmtDur(j.durationMs) : ''}${j.costUsd ? ' · $' + j.costUsd.toFixed(2) : ''}${j.cwd && j.cwd !== 'demo' ? ' · ' + esc(shortPath(j.cwd)) : ''}</span></div>
      <div class="acts">${live ? `<button class="primary small" data-a="watch" data-id="${j.id}">Watch</button>` : `<button class="primary small" data-a="replay" data-id="${j.id}">Replay</button><button class="ghost small" data-a="open" data-id="${j.id}" title="Jump to the end">Open</button>`}
      <button class="ghost small" data-a="again" data-id="${j.id}" title="${j.demo ? 'Load this demo into the terminal' : 'Copy this order, factory, access, model and folder into the terminal. Nothing is sent.'}">Run again</button>
      <a class="ghost small" style="text-decoration:none;border-radius:999px;padding:5px 12px" href="${exportHref(j.id)}" title="Download a readable dossier: order, crew, answer and problems (markdown)">Export</a>
      ${j.demo ? '' : `<a class="ghost small" style="text-decoration:none;border-radius:999px;padding:5px 12px" href="/api/jobs/${j.id}/raw" title="Raw Claude stream (jsonl)">Raw</a>`}
      ${live ? '' : `<button class="icon" data-a="del" data-id="${j.id}" title="Delete">🗑</button>`}</div></div>`;
  }).join('');
}
// Shift log filter: a status chip (all, live, done, failed) plus free text over title, factory and status.
const shiftFilter = { q: '', status: 'all' };
function shiftMatches(j) {
  const live = S.live.has(j.id);
  const f = shiftFilter.status;
  if (f === 'live' && !live) return false;
  if (f === 'done' && (live || j.status !== 'done')) return false;
  if (f === 'failed' && (live || j.status === 'done')) return false;
  const q = shiftFilter.q.trim().toLowerCase();
  if (!q) return true;
  const hay = [j.title, j.prompt, j.profileName, j.status, live ? 'live open' : '', j.demo ? 'demo' : ''].join(' ').toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}
$('shiftSearch').addEventListener('input', () => { shiftFilter.q = $('shiftSearch').value; renderShifts(); });
$('shiftChips').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  shiftFilter.status = b.dataset.f;
  for (const c of $('shiftChips').children) c.classList.toggle('on', c === b);
  renderShifts();
});
$('schedList').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-s]');
  if (!b) return;
  try {
    if (b.dataset.s === 'del') await api(`/api/schedule/${b.dataset.id}`, { method: 'DELETE' });
    else { await api(`/api/schedule/${b.dataset.id}/now`, { method: 'POST' }); closeShifts(); }
  } catch (err) { alertInline(err); }
});
$('shiftList').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.a === 'del') { await api(`/api/jobs/${id}`, { method: 'DELETE' }).catch((err) => alertInline(err)); return; }
  if (b.dataset.a === 'again') { const j = S.jobs.find((x) => x.id === id); if (j) runAgain(j); return; }
  closeShifts();
  if (b.dataset.a === 'watch') await watch(id);
  if (b.dataset.a === 'replay') await startReplay(id, false);
  if (b.dataset.a === 'open') await startReplay(id, true);
});
function alertInline(err) { logEntry('err', esc(err.message)); }
function openShifts() { renderShifts(); $('shifts').classList.remove('hidden'); }
function closeShifts() { $('shifts').classList.add('hidden'); }
$('btnShifts').onclick = openShifts;
$('shiftsClose').onclick = closeShifts;
$('shifts').addEventListener('click', (e) => { if (e.target.id === 'shifts') closeShifts(); });

// A replay is a track of its own (tr.replay) fed from the saved events by replayTick. It takes a free or finished
// building like a live shift does and holds it until the replay is closed; then the building is cleared and free.
async function startReplay(id, toEnd) {
  if (S.live.has(id)) { await watch(id); return; }
  const { events } = await api(`/api/jobs/${id}/events`);
  if (!events.length) return;
  const speed = S.replay?.speed || 1;
  exitReplay(true); // one replay at a time
  dropTrack(id); // a finished shift still on the block is replayed in its own building
  const tr = newTrack(id, { replay: true });
  tracks.set(id, tr);
  S.replay = { events, i: 0, head: 0, dur: events[events.length - 1].t + 1500, playing: !toEnd, speed, track: tr };
  seat(tr);
  S.mode = 'idle'; // so viewShift attaches the panels afresh
  viewShift(id);
  $('replay').classList.remove('hidden');
  $('rpDur').textContent = fmtDur(S.replay.dur);
  setReplaySpeed(speed);
  if (toEnd) seek(S.replay.dur);
  updateReplayUI();
}
function exitReplay(silent) {
  if (S.mode !== 'replay') return;
  const tr = S.replay?.track;
  S.replay = { speed: S.replay?.speed || 1 };
  S.mode = 'idle';
  $('replay').classList.add('hidden');
  if (tr && tracks.get(tr.job) === tr) {
    const b = tr.b;
    tracks.delete(tr.job);
    tr.b = -1;
    if (b >= 0) clearFloor(b);
    moveIn(release(block, tr.job));
    syncBuildings();
  }
  if (!silent) viewSomething();
  markDirty();
}
function seek(ms) {
  const R = S.replay;
  const upto = R.events.filter((e) => e.t <= ms);
  // The rebuild drops the selection and follow; a chapter jump keeps the worker you were watching (if hired by then).
  const prev = S.selected, wasFollow = scenes.some((s) => s.followMode);
  loadTrack(R.track, upto); // floor: reset, fast-forward, settle. Panels: rebuilt.
  R.i = upto.length;
  R.head = ms;
  S.stats.startAt = Date.now() - ms;
  if (prev && viewed(R.track) && (prev === 'foreman' || S.workers.has(prev))) {
    if (wasFollow) selectWorker(prev);
    else { S.selected = prev; views.set('selected', prev); $('detail').classList.remove('hidden'); markDirty(); }
  }
  updateReplayUI();
}
function setReplaySpeed(s) {
  S.replay.speed = s;
  if (S.replay.track) floor(S.replay.track.b, 'setSpeed', s);
  for (const b of $('rpSpeed').children) b.classList.toggle('on', +b.dataset.s === s);
}
function updateReplayUI() {
  const R = S.replay;
  if (!R || !R.events) return;
  $('rpTime').textContent = fmtDur(R.head);
  if (!S.scrubbing) $('rpScrub').value = Math.round((R.head / R.dur) * 1000);
  $('rpPlay').textContent = R.playing ? '❚❚' : '▶';
}
let lastTick = performance.now();
function replayTick(now) {
  // Clamped: rAF stops in a hidden tab, and the first frame back must not dump minutes of replay (every log line,
  // ticker and cue at once). A hidden replay simply pauses where it was.
  const dt = Math.min(250, Math.max(0, now - lastTick));
  lastTick = now;
  const R = S.replay;
  if (S.mode === 'replay' && R && R.events && R.playing && !S.scrubbing) {
    R.head += dt * R.speed;
    while (R.i < R.events.length && R.events[R.i].t <= R.head) deliver(R.track, R.events[R.i++]);
    if (R.head >= R.dur) { R.head = R.dur; R.playing = false; }
    updateReplayUI();
  }
  requestAnimationFrame(replayTick);
}
requestAnimationFrame(replayTick);
$('rpPlay').onclick = () => { const R = S.replay; if (!R?.events) return; if (R.head >= R.dur) seek(0); R.playing = !R.playing; updateReplayUI(); markDirty(); };
$('rpSpeed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setReplaySpeed(+b.dataset.s); });
$('rpScrub').addEventListener('input', () => { S.scrubbing = true; $('rpTime').textContent = fmtDur((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpScrub').addEventListener('change', () => { S.scrubbing = false; seek((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpClose').onclick = () => exitReplay();

// ---------- Hiring hall ----------
const TOOLSET_LABEL = { read: 'Read files only', research: 'Research (read + web)', edit: 'Research + edit files', all: 'Everything the shift allows' };
const MODEL_LABEL = { '': 'Same as shift', haiku: 'Haiku (fast, cheap)', sonnet: 'Sonnet', opus: 'Opus (smartest)' };
const HAT_LABEL = { hardhat: 'Hard hat', explorer: 'Explorer', beret: 'Beret', antenna: 'Antenna', beanie: 'Beanie', cap: 'Cap', tophat: 'Top hat', chef: 'Chef', visor: 'Visor', bucket: 'Bucket hat', flower: 'Flower crown', party: 'Party hat', none: 'No hat' };
const TEMPLATES = [
  { name: 'Penny', title: 'Stingy shopper', color: 'gold', hat: 'visor', tools: 'research', when: 'Finding the lowest real price for something.', style: 'You are extremely frugal. Hunt for coupon codes, cashback, refurbished options and cheaper equivalents. Always report the out-the-door price with shipping and tax, and link the exact listing.' },
  { name: 'Clio', title: 'Fact checker', color: 'sky', hat: 'explorer', tools: 'research', when: 'Verifying claims, numbers and quotes against primary sources.', style: 'You verify everything against primary sources. Mark each claim as confirmed, disputed or unverifiable, with a link for each.' },
  { name: 'Brutus', title: 'Brutal critic', color: 'melanoid', hat: 'beret', tools: 'read', when: 'Tearing apart a plan, draft or design to find weaknesses.', style: 'You are blunt and specific. List the biggest problems first, explain why each matters, and suggest a fix. No compliments.' },
  { name: 'Sunny', title: 'Optimist planner', color: 'peach', hat: 'cap', tools: 'research', when: 'Brainstorming ideas and turning them into a simple plan.', style: 'You are upbeat and practical. Generate options, pick the most promising, and turn it into clear steps.' },
  { name: 'Ledger', title: 'Number cruncher', color: 'mint', hat: 'tophat', tools: 'all', when: 'Spreadsheets, totals, comparisons and data cleanup.', style: 'You are precise with numbers. Show your math, double check totals, and present results in a table.' },
];
const hall = { tab: 'factories', profileId: null, hireId: null, draft: null, dirty: false };

function openHall(tab, o = {}) {
  hall.tab = tab || hall.tab;
  if (o.draft) { hall.hireId = '__new'; hall.draft = blankHire(o.draft); hall.dirty = true; }
  $('hall').classList.remove('hidden');
  renderHall();
}
// Every way out of the Hiring hall (✕, Esc, backdrop) comes through here. Switching tabs and picking another row
// in a list ask confirmDiscard() the same way.
function closeHall() {
  if (hall.dirty && !confirmDiscard('close')) return;
  hall.dirty = false; hall.draft = null; hall.draftProfile = null; hall.warned = false;
  $('hall').classList.add('hidden');
}
// First attempt with unsaved edits shows a warning and stays open; a second attempt discards them.
function confirmDiscard(how) {
  if (hall.warned) return true;
  const m = $('hallBody').querySelector('.hall-msg');
  if (!m) return true;
  hall.warned = true;
  m.classList.remove('ok');
  m.classList.add('warn');
  m.textContent = how === 'tab' ? 'Unsaved changes. Click the tab again to discard them.' : how === 'row' ? 'Unsaved changes. Click again to discard them.' : 'Unsaved changes. Close again to discard them.';
  m.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 200 });
  return false;
}
// The crew changed elsewhere (a foreman saved a hire, another tab, a turn end). Rebuilding the hall under a field
// the owner is in would drop their focus to <body> (the next letter then fires an app shortcut), so wait until
// focus leaves the field.
function refreshHall() {
  if ($('hall').classList.contains('hidden') || hall.dirty) return;
  if (hallFieldFocused()) { hall.stale = true; return; }
  renderHall();
}
function hallFieldFocused() {
  const a = document.activeElement;
  return !!a && $('hall').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
}
$('hall').addEventListener('focusout', () => setTimeout(() => { if (hall.stale && !hallFieldFocused()) refreshHall(); }, 0));
function markHallDirty() { hall.dirty = true; hall.warned = false; }
$('btnHall').onclick = () => openHall();
$('hallClose').onclick = closeHall;
$('hall').addEventListener('click', (e) => { if (e.target.id === 'hall') closeHall(); });
$('hallTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.dataset.t === hall.tab) return;
  if (hall.dirty && !confirmDiscard('tab')) return;
  hall.tab = b.dataset.t; hall.dirty = false; hall.draft = null; hall.draftProfile = null; renderHall();
});

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'w-$1').slice(0, 40) || 'worker'; }
function uniqueId(base, taken) { let id = base.length < 2 ? base + '-1' : base; let n = 2; while (taken.has(id)) id = `${base}-${n++}`; return id; }
function blankHire(seed = {}) {
  const taken = new Set(S.crew.hires.map((h) => h.id));
  const name = seed.name || 'New worker';
  return { id: uniqueId(slugify(seed.title || name), taken), name, title: seed.title || '', color: seed.color || 'pink', hat: seed.hat || 'hardhat', model: seed.model || '', tools: seed.tools || 'research', when: seed.when || '', style: seed.style || '', stats: { shifts: 0, hires: 0 } };
}

async function saveCrew(next) {
  const { crew } = await api('/api/crew', { method: 'PUT', body: JSON.stringify({ crew: next }) });
  S.crew = crew;
  renderProfiles();
  return crew;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

function renderHall() {
  hall.warned = false; hall.stale = false;
  for (const b of $('hallTabs').children) b.classList.toggle('on', b.dataset.t === hall.tab);
  const body = $('hallBody');
  if (!S.crew) { body.innerHTML = '<div class="muted">Loading…</div>'; return; }
  // With nothing unsaved, editors start from the current crew (a foreman may have saved a worker meanwhile); a
  // new, unsaved hire keeps its draft.
  if (!hall.dirty) { hall.draftProfile = null; if (hall.hireId !== '__new') hall.draft = null; }
  if (hall.tab === 'factories') renderFactories(body);
  else if (hall.tab === 'crew') renderCrewTab(body);
  else renderSettings(body);
  paintPreviews(body);
}
function paintPreviews(root) {
  for (const c of root.querySelectorAll('canvas.pv')) portrait(c, c.dataset.morph, c.dataset.hat, { mode: c.clientWidth >= 90 ? 'full' : 'head', wave: c.dataset.wave === '1' });
  paintAvatars(root);
}

function renderFactories(body) {
  const C = S.crew;
  if (hall.profileId !== '__new' && (!hall.profileId || !C.profiles.some((p) => p.id === hall.profileId))) hall.profileId = C.profiles.some((p) => p.id === opt.profile.value) ? opt.profile.value : C.profiles[0].id;
  const p = hall.profileId === '__new' ? null : C.profiles.find((x) => x.id === hall.profileId);
  const d = hall.draftProfile && hall.draftProfile.__for === hall.profileId ? hall.draftProfile : (hall.draftProfile = { ...(p ? clone(p) : { id: '', name: 'New factory', icon: '🏭', brief: '', crew: [], onlyCrew: false, mode: 'readonly', model: '', maxWorkers: 6, cwd: '' }), __for: hall.profileId });
  body.innerHTML = `
    <div class="hall-split">
      <div class="hall-list">
        ${C.profiles.map((x) => `<button class="hl-item ${x.id === hall.profileId ? 'on' : ''}" data-p="${esc(x.id)}"><span class="ic">${esc(x.icon)}</span><span><b>${esc(x.name)}</b><small>${x.crew.length ? `${x.crew.length} saved workers` : 'Built-in workers only'}${x.id === opt.profile.value ? ' · in use' : ''}</small></span></button>`).join('')}
        <button class="hl-item add" data-p="__new"><span class="ic">＋</span><span><b>New factory</b><small>e.g. Personal shopping, Research desk</small></span></button>
        <button class="hl-item add ask" data-ask="factory"><span class="ic">✨</span><span><b>Ask the foreman to build one</b><small>Describe the job, it designs the crew</small></span></button>
        <div class="hall-note">With <b>✨ Auto</b> selected in the terminal, every saved worker is on call and the foreman picks the right factory for each order.</div>
      </div>
      <div class="hall-edit">
        <div class="frow"><label class="field" style="width:84px"><span>Icon</span><input id="pfIcon" value="${esc(d.icon)}" maxlength="4"></label><label class="field grow"><span>Factory name</span><input id="pfName" value="${esc(d.name)}" maxlength="40"></label></div>
        <label class="field"><span>What this factory is for <em class="muted">· the foreman reads this before every shift</em></span><textarea id="pfBrief" rows="3" placeholder="e.g. This factory handles my personal shopping. Budget matters. Always include links and final prices.">${esc(d.brief)}</textarea></label>
        <div class="frow">
          <label class="field"><span>Default access</span><select id="pfMode">${['readonly', 'edits', 'full'].map((m) => `<option value="${m}" ${d.mode === m ? 'selected' : ''}>${{ readonly: 'Read only', edits: 'Read + edit files', full: 'Full (commands too)' }[m]}</option>`).join('')}</select></label>
          <label class="field"><span>Default model</span><select id="pfModel">${['', 'opus', 'sonnet', 'haiku'].map((m) => `<option value="${m}" ${d.model === m ? 'selected' : ''}>${m ? m[0].toUpperCase() + m.slice(1) : 'Default'}</option>`).join('')}</select></label>
          <label class="field" style="width:110px"><span>Crew cap</span><input id="pfMax" type="number" min="0" max="32" value="${d.maxWorkers}" title="0 = no cap"></label>
        </div>
        <label class="field"><span>Default folder <em class="muted">· optional</em></span><input id="pfCwd" value="${esc(d.cwd)}" placeholder="${esc(S.defaultCwd)}" spellcheck="false"></label>
        <div class="sec-h"><b>Saved crew on call</b><label class="toggle small"><input type="checkbox" id="pfOnly" ${d.onlyCrew ? 'checked' : ''}><span>Only hire these</span></label></div>
        <div class="crew-pick">
          ${C.hires.length ? C.hires.map((h) => `<label class="cp ${d.crew.includes(h.id) ? 'on' : ''}"><input type="checkbox" data-h="${esc(h.id)}" ${d.crew.includes(h.id) ? 'checked' : ''}><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}</small></span></label>`).join('') : '<div class="muted tiny">No saved workers yet. Make some in the Saved crew tab.</div>'}
        </div>
        <div class="hall-actions">
          ${p && C.profiles.length > 1 ? '<button class="ghost danger-text" id="pfDel">Delete factory</button>' : ''}
          <span class="spacer"></span>
          <span class="hall-msg" id="pfMsg"></span>
          ${p ? `<button class="ghost" id="pfUse" ${p.id === opt.profile.value ? 'disabled' : ''}>${p.id === opt.profile.value ? 'In use' : 'Use for next shift'}</button>` : ''}
          <button class="primary" id="pfSave">${p ? 'Save factory' : 'Create factory'}</button>
        </div>
      </div>
    </div>`;
  body.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
    if (hall.dirty && b.dataset.p !== hall.profileId && !confirmDiscard('row')) return;
    hall.profileId = b.dataset.p; hall.draftProfile = null; hall.dirty = false; hall.warned = false; renderHall();
  }));
  const read = () => {
    markHallDirty();
    d.icon = $('pfIcon').value.trim() || '🏭'; d.name = $('pfName').value.trim(); d.brief = $('pfBrief').value; d.mode = $('pfMode').value; d.model = $('pfModel').value;
    d.maxWorkers = Math.max(0, Math.min(32, +$('pfMax').value || 0)); d.cwd = $('pfCwd').value.trim(); d.onlyCrew = $('pfOnly').checked;
    d.crew = [...body.querySelectorAll('.crew-pick input:checked')].map((i) => i.dataset.h);
  };
  body.querySelectorAll('.crew-pick input').forEach((i) => (i.onchange = () => { i.closest('.cp').classList.toggle('on', i.checked); read(); }));
  for (const id of ['pfIcon', 'pfName', 'pfBrief', 'pfMode', 'pfModel', 'pfMax', 'pfCwd', 'pfOnly']) $(id).addEventListener('input', read);
  $('pfSave').onclick = async () => {
    read();
    if (!d.name) { $('pfMsg').textContent = 'Give it a name'; return; }
    const next = clone(S.crew); // the crew as it is now, not as it was when the form was drawn
    const { __for, ...clean } = d;
    if (!p) { clean.id = uniqueId(slugify(d.name), new Set(next.profiles.map((x) => x.id))); next.profiles.push(clean); }
    else next.profiles = next.profiles.map((x) => (x.id === p.id ? { ...clean, id: p.id } : x));
    try { await saveCrew(next); hall.profileId = clean.id || p.id; hall.draftProfile = null; hall.dirty = false; renderHall(); flashMsg('Saved'); } catch (e) { $('pfMsg').textContent = e.message; }
  };
  if ($('pfUse')) $('pfUse').onclick = () => { opt.profile.value = p.id; store.set('profile', p.id); applyProfileDefaults(); renderHall(); flashMsg(`${p.name} will run your next shift`); };
  if ($('pfDel')) $('pfDel').onclick = async () => {
    const b = $('pfDel');
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Click again to delete'; return; }
    const next = clone(S.crew);
    next.profiles = next.profiles.filter((x) => x.id !== p.id);
    if (next.active === p.id) next.active = next.profiles[0].id;
    try { await saveCrew(next); hall.profileId = null; hall.draftProfile = null; hall.dirty = false; renderHall(); } catch (e) { $('pfMsg').textContent = e.message; }
  };
}
function askForemanToBuild(kind) {
  if (hall.dirty && !confirmDiscard('row')) return;
  hall.dirty = false; hall.draft = null; hall.draftProfile = null; hall.warned = false;
  $('hall').classList.add('hidden');
  const p = $('prompt');
  const lead = kind === 'worker'
    ? 'Build me a reusable worker I can rehire for: '
    : 'Set up a reusable factory with its own saved crew for: ';
  // whatever the owner had already written stays, as the description of the job
  const had = p.value.trim();
  const isLead = (t) => /^(Build me a reusable worker I can rehire for|Set up a reusable factory with its own saved crew for):/.test(t);
  p.value = !had ? lead : isLead(had) ? lead + had.replace(/^[^:]*:\s*/, '') : lead + had;
  p.focus();
  p.setSelectionRange(p.value.length, p.value.length);
  ticker('Describe the recurring job, then press Start shift. The foreman designs and saves the crew.', '#e2bd6a');
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ask]'); if (b) askForemanToBuild(b.dataset.ask); });

function flashMsg(t) { const m = document.querySelector('.hall-msg'); if (m) { m.textContent = t; m.classList.remove('warn'); m.classList.add('ok'); setTimeout(() => m && (m.textContent = ''), 2200); } }

function renderCrewTab(body) {
  const C = S.crew;
  if (hall.hireId && hall.hireId !== '__new' && !C.hires.some((h) => h.id === hall.hireId)) hall.hireId = null;
  const editing = hall.hireId === '__new' ? hall.draft : hall.hireId ? (hall.draft && hall.draft.__for === hall.hireId ? hall.draft : (hall.draft = { ...clone(C.hires.find((h) => h.id === hall.hireId)), __for: hall.hireId })) : null;
  const inFactories = (id) => C.profiles.filter((p) => p.crew.includes(id)).map((p) => p.icon + ' ' + p.name);
  body.innerHTML = `
    <div class="hall-split">
      <div class="hall-list crew-list">
        ${C.hires.map((h) => `<button class="hl-item ${h.id === hall.hireId ? 'on' : ''}" data-h="${esc(h.id)}"><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}${h.stats && h.stats.hires ? ` · hired ${h.stats.hires}×` : ''}</small></span></button>`).join('')}
        <button class="hl-item add" data-h="__new"><span class="ic">＋</span><span><b>New worker</b><small>Give them a name and a style</small></span></button>
        <button class="hl-item add ask" data-ask="worker"><span class="ic">✨</span><span><b>Ask the foreman to build one</b><small>Describe the job, it designs the worker</small></span></button>
      </div>
      <div class="hall-edit">${editing ? hireEditor(editing, inFactories(editing.id)) : crewIntro()}</div>
    </div>`;
  body.querySelectorAll('.hl-item[data-h]').forEach((b) => (b.onclick = () => {
    if (hall.dirty && !confirmDiscard('row')) return;
    hall.warned = false;
    hall.hireId = b.dataset.h;
    hall.draft = b.dataset.h === '__new' ? blankHire() : null;
    hall.dirty = false;
    renderHall();
  }));
  body.querySelectorAll('[data-tpl]').forEach((b) => (b.onclick = () => { if (hall.dirty && !confirmDiscard('row')) return; hall.warned = false; hall.hireId = '__new'; hall.draft = blankHire(TEMPLATES[+b.dataset.tpl]); hall.dirty = false; renderHall(); }));
  if (editing) bindHireEditor(editing);
}
function crewIntro() {
  return `<div class="crew-intro">
    <canvas class="pv" data-morph="blue" data-hat="hardhat" data-zoom="1" data-wave="1" style="width:120px;height:120px"></canvas>
    <h3>Workers for rehire</h3>
    <p>A saved worker keeps their name, look and working style between shifts. Add them to a factory and the foreman rehires them whenever their specialty fits. For example, a personal shopping factory can always send <b>Penny the stingy shopper</b> to find the lowest price.</p>
    <div class="tpl-row">${TEMPLATES.map((t, i) => `<button class="tpl" data-tpl="${i}"><canvas class="pv" data-morph="${t.color}" data-hat="${t.hat}" style="width:44px;height:44px"></canvas><span><b>${esc(t.name)}</b><small>${esc(t.title)}</small></span></button>`).join('')}</div>
  </div>`;
}
function hireEditor(h, factories) {
  const morphs = Object.keys(MORPHS);
  const isNew = hall.hireId === '__new';
  return `
    <div class="hire-top">
      <canvas class="pv" id="hePreview" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}" data-zoom="1" data-wave="1" style="width:120px;height:120px"></canvas>
      <div class="grow">
        <div class="frow"><label class="field grow"><span>Name</span><input id="heName" value="${esc(h.name)}" maxlength="30"></label><label class="field grow"><span>Role</span><input id="heTitle" value="${esc(h.title)}" maxlength="60" placeholder="e.g. Stingy shopper"></label></div>
        <div class="field"><span>Color</span><div class="swatches">${morphs.map((m) => `<button class="sw ${h.color === m ? 'on' : ''}" data-m="${m}" title="${m}" style="--a:${MORPHS[m].body};--b:${MORPHS[m].gill}"></button>`).join('')}</div></div>
        <div class="field"><span>Hat</span><div class="chips">${Object.entries(HAT_LABEL).map(([k, v]) => `<button class="chipb ${h.hat === k ? 'on' : ''}" data-hat="${k}">${v}</button>`).join('')}</div></div>
      </div>
    </div>
    <label class="field"><span>Hire them for <em class="muted">· the foreman reads this to decide when to rehire</em></span><textarea id="heWhen" rows="2" placeholder="e.g. Finding the lowest real price for something.">${esc(h.when)}</textarea></label>
    <label class="field"><span>Working style <em class="muted">· their personality and rules</em></span><textarea id="heStyle" rows="5" placeholder="e.g. You are extremely frugal. Always check coupon codes and refurbished options. Report the price with shipping and tax.">${esc(h.style)}</textarea></label>
    <div class="frow">
      <label class="field"><span>Tools</span><select id="heTools">${Object.entries(TOOLSET_LABEL).map(([k, v]) => `<option value="${k}" ${h.tools === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Model</span><select id="heModel">${Object.entries(MODEL_LABEL).map(([k, v]) => `<option value="${k}" ${h.model === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field" style="width:170px"><span>Worker id</span><input id="heId" value="${esc(h.id)}" ${isNew ? '' : 'disabled'} spellcheck="false" title="Used as the subagent type. Lowercase letters, numbers and dashes."></label>
    </div>
    <div class="muted tiny">${isNew ? 'Not on any factory yet. You can add them right after saving.' : factories.length ? 'On: ' + factories.map(esc).join(', ') : 'Not on any factory yet. Add them in the Factories tab.'}${h.stats && h.stats.hires ? ` · Hired ${h.stats.hires} time${h.stats.hires === 1 ? "" : "s"} across ${h.stats.shifts} shift${h.stats.shifts === 1 ? "" : "s"}` : ''}</div>
    <div class="hall-actions">
      ${isNew ? '' : '<button class="ghost danger-text" id="heDel">Let go</button>'}
      <span class="spacer"></span>
      <span class="hall-msg" id="heMsg"></span>
      ${isNew && opt.profile.value !== 'auto' ? `<label class="toggle small"><input type="checkbox" id="heAddTo" checked><span>Add to ${esc((S.crew.profiles.find((p) => p.id === opt.profile.value) || {}).name || 'current factory')}</span></label>` : ''}
      <button class="primary" id="heSave">${isNew ? 'Hire' : 'Save'}</button>
    </div>`;
}
function bindHireEditor(h) {
  const isNew = hall.hireId === '__new';
  const repaint = () => { const c = $('hePreview'); c.dataset.morph = h.color; c.dataset.hat = h.hat; portrait(c, h.color, h.hat, { mode: 'full', wave: true }); };
  const mark = markHallDirty;
  $('heName').oninput = () => { h.name = $('heName').value; if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify($('heTitle').value || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heTitle').oninput = () => { h.title = $('heTitle').value; if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify(h.title || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heId').oninput = () => { $('heId').dataset.touched = '1'; h.id = slugify($('heId').value); mark(); };
  $('heWhen').oninput = () => { h.when = $('heWhen').value; mark(); };
  $('heStyle').oninput = () => { h.style = $('heStyle').value; mark(); };
  $('heTools').onchange = () => { h.tools = $('heTools').value; mark(); };
  $('heModel').onchange = () => { h.model = $('heModel').value; mark(); };
  // Scoped to the editor: the Shift log's filter chips are also .chips .chipb.
  const root = $('hallBody');
  const sws = root.querySelectorAll('.swatches .sw'), hats = root.querySelectorAll('.chips .chipb[data-hat]');
  sws.forEach((b) => (b.onclick = () => { h.color = b.dataset.m; sws.forEach((x) => x.classList.toggle('on', x === b)); repaint(); mark(); }));
  hats.forEach((b) => (b.onclick = () => { h.hat = b.dataset.hat; hats.forEach((x) => x.classList.toggle('on', x === b)); repaint(); mark(); }));
  $('heSave').onclick = async () => {
    if (!h.name.trim()) { $('heMsg').textContent = 'Every worker needs a name'; return; }
    const next = clone(S.crew);
    const { __for, ...clean } = h;
    clean.name = clean.name.trim();
    if (isNew) {
      next.hires.push(clean);
      const pid = opt.profile.value;
      if ($('heAddTo') && $('heAddTo').checked) next.profiles = next.profiles.map((p) => (p.id === pid && !p.crew.includes(clean.id) ? { ...p, crew: [...p.crew, clean.id] } : p));
    } else next.hires = next.hires.map((x) => (x.id === hall.hireId ? clean : x));
    try {
      await saveCrew(next);
      hall.hireId = clean.id; hall.draft = null; hall.dirty = false;
      renderHall();
      flashMsg(isNew ? `${clean.name} is on the crew` : 'Saved');
    } catch (e) { $('heMsg').textContent = e.message; }
  };
  if ($('heDel')) $('heDel').onclick = async () => {
    const b = $('heDel');
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Click again to let ${h.name} go`; return; }
    const next = clone(S.crew);
    next.hires = next.hires.filter((x) => x.id !== hall.hireId);
    next.profiles = next.profiles.map((p) => ({ ...p, crew: p.crew.filter((c) => c !== hall.hireId) }));
    try { await saveCrew(next); hall.hireId = null; hall.draft = null; hall.dirty = false; renderHall(); } catch (e) { $('heMsg').textContent = e.message; }
  };
}

function renderSettings(body) {
  const s = S.settings;
  const q = store.get('quality', 'auto');
  body.innerHTML = `
    <div class="settings">
      <div class="set-row"><div><b>Keep shifts open for follow-ups</b><span>After the foreman answers, the session stays open so you can send more orders. It clocks out after this many idle minutes (0 = close right after each answer).</span></div><input id="setIdle" type="number" min="0" max="1440" value="${s.idleMinutes ?? 30}"></div>
      <div class="set-row"><div><b>Auto-resume after usage limits</b><span>If a shift hits your Claude usage limit, the factory pauses and picks it back up on its own when the limit resets.</span></div><label class="switch"><input type="checkbox" id="setResume" ${s.autoResume !== false ? 'checked' : ''}><i></i></label></div>
      <div class="set-row"><div><b>3D quality</b><span>Auto turns shadows off if the floor runs slowly on this computer.</span></div><select id="setQuality"><option value="auto">Auto</option><option value="high">High</option><option value="low">Low</option></select></div>
      <div class="set-row"><div><b>Sound</b><span>A soft factory hum that rises as the floor gets busy, plus a short cue for each station, hire, report and the final answer. Off until you turn it on.</span></div><label class="switch"><input type="checkbox" id="setSound" ${sound.on ? 'checked' : ''}><i></i></label></div>
      <div class="set-row"><div><b>Volume</b><span id="setVolLabel">${Math.round(sound.volume * 100)}%</span></div><input id="setVolume" type="range" min="0" max="100" step="1" value="${Math.round(sound.volume * 100)}" style="width:160px;accent-color:var(--gold)" aria-label="Sound volume"></div>
      <div class="set-row"><div><b>Reset saved crew</b><span>Put the example factories and workers back. Your shift history is not touched.</span></div><button class="ghost" id="setReset">Reset crew</button></div>
      <div class="set-row"><div><b>Claude Code</b><span class="mono">${esc(S.claude || '')}</span></div></div>
      <div class="hall-actions"><span class="spacer"></span><span class="hall-msg" id="setMsg"></span></div>
    </div>`;
  $('setQuality').value = q;
  const saveSettings = async () => {
    try {
      const { settings } = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ idleMinutes: +$('setIdle').value, autoResume: $('setResume').checked }) });
      S.settings = settings;
      flashMsg('Saved');
    } catch (e) { $('setMsg').textContent = e.message; }
  };
  $('setIdle').onchange = saveSettings;
  $('setResume').onchange = saveSettings;
  $('setQuality').onchange = () => { const v = $('setQuality').value; store.set('quality', v); if (scene3d) { scene3d.perfChecked = v !== 'auto'; scene3d.setQuality(v === 'low' ? 'low' : 'high'); } flashMsg('Saved'); };
  $('setSound').onchange = () => { setSound($('setSound').checked); cue('toggle'); };
  $('setVolume').oninput = () => { sound.setVolume(+$('setVolume').value / 100); store.set('volume', sound.volume); $('setVolLabel').textContent = Math.round(sound.volume * 100) + '%'; };
  $('setVolume').onchange = () => cue('report'); // a sample at the new level once the slider is let go
  $('setReset').onclick = async () => {
    const b = $('setReset');
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Click again to reset'; return; }
    try { const { crew } = await api('/api/crew/reset', { method: 'POST' }); S.crew = crew; renderProfiles(); flashMsg('Crew reset'); b.textContent = 'Reset crew'; delete b.dataset.sure; } catch (e) { $('setMsg').textContent = e.message; }
  };
}

// ---------- camera buttons, theme, sound, keys ----------
$('zIn').onclick = () => activeScene().zoomBy(1.25);
$('zOut').onclick = () => activeScene().zoomBy(0.8);
$('zFit').onclick = () => activeScene().fit();
$('rotL').onclick = () => scene3d && scene3d.rotateBy(Math.PI / 4);
$('rotR').onclick = () => scene3d && scene3d.rotateBy(-Math.PI / 4);
$('viewSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) setView(b.dataset.v); });
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  views.call('setTheme', t);
  $('btnTheme').textContent = t === 'night' ? '☾' : '☀';
  store.set('theme', t);
}
$('btnTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
function paintSound() { $('btnSound').textContent = sound.on ? '🔊' : '🔇'; $('btnSound').title = sound.on ? 'Sound is on (volume is in Hiring hall, Settings)' : 'Sound is off'; const sw = $('setSound'); if (sw) sw.checked = sound.on; }
paintSound();
$('btnSound').onclick = () => { setSound(!sound.on); cue('toggle'); };
// Browsers hold audio until the first click or key press; this wakes it if sound was left on last time.
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => sound.unlock(), { passive: true });

// ---------- perf readout (P) ----------
// One shared number for tuning: frames per second, plus draw calls and triangles when the 3D floor is showing.
// The latest sample is also on window.factory.perf for scripts.
const perf = { on: false, frames: 0, since: 0, worst: 0, last: 0, sample: null };
function perfLine(s) {
  const head = `${s.fps.toFixed(0)} fps · worst frame ${s.worstMs.toFixed(0)} ms · ${s.workers} on floor`;
  return s.calls == null ? `${head}\n${s.view}` : `${head}\n${s.view} · ${s.calls} draw calls · ${fmtNum(s.triangles)} triangles`;
}
function perfTick(now) {
  if (!perf.on) return;
  if (perf.last) perf.worst = Math.max(perf.worst, now - perf.last);
  perf.last = now;
  perf.frames++;
  if (now - perf.since >= 500) {
    const info = view === '3d' && scene3d && scene3d.renderer ? scene3d.renderer.info.render : null;
    let onFloor = 0;
    for (const w of activeScene().sims[S.focus].workers.values()) if (!w.gone) onFloor++;
    perf.sample = {
      fps: (perf.frames * 1000) / (now - perf.since), worstMs: perf.worst, workers: onFloor, view: view === '3d' ? '3D' : 'Blueprint',
      calls: info ? info.calls : null, triangles: info ? info.triangles : null,
    };
    $('perf').textContent = perfLine(perf.sample);
    perf.frames = 0; perf.worst = 0; perf.since = now;
  }
  requestAnimationFrame(perfTick);
}
function togglePerf() {
  perf.on = !perf.on;
  store.set('perf', perf.on);
  $('perf').classList.toggle('hidden', !perf.on);
  if (perf.on) { perf.frames = 0; perf.worst = 0; perf.last = 0; perf.since = performance.now(); $('perf').textContent = 'measuring…'; requestAnimationFrame(perfTick); }
}

document.addEventListener('keydown', (e) => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if (e.key === 'Escape') {
    if (!$('hall').classList.contains('hidden')) closeHall();
    else if (!$('shifts').classList.contains('hidden')) closeShifts();
    else selectWorker(null);
  }
  if (typing) return;
  // Browser and OS shortcuts (Ctrl+F, Ctrl+1..9, Ctrl+V...) are not app shortcuts; neither is anything typed
  // while the Hiring hall is open over the floor.
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (!$('hall').classList.contains('hidden')) return;
  if (e.key === 'f' || e.key === 'F') activeScene().fit();
  if (e.key === 'h' || e.key === 'H') openShifts();
  if (e.key === 'r' || e.key === 'R') openHall();
  if (e.key === 'v' || e.key === 'V') setView(view === '3d' ? '2d' : '3d');
  if (e.key === 'b' || e.key === 'B') { if (S.block) focusBuilding(S.focus); else showBlock(); }
  if (e.key === 'p' || e.key === 'P') togglePerf();
  if ((e.key === 'q' || e.key === 'Q') && scene3d) scene3d.rotateBy(Math.PI / 4);
  if ((e.key === 'e' || e.key === 'E') && scene3d) scene3d.rotateBy(-Math.PI / 4);
  if (e.key === ' ' && S.mode === 'replay') { e.preventDefault(); $('rpPlay').click(); }
  if (/^[1-9]$/.test(e.key)) { const id = S.order[+e.key - 1]; if (id) selectWorker(id); }
});

// ---------- helpers ----------
function fmtNum(n) { n = n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n); }
function fmtDur(ms) { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; }
function fmtClock(ms) { const d = new Date(ms); const today = new Date().toDateString() === d.toDateString(); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) + (today ? '' : ' ' + d.toLocaleDateString([], { weekday: 'short' })); }
function firstLine(s) { return String(s || '').replace(/[#*`>]/g, '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('[harness:')) || ''; }
function shortPath(p) { p = String(p || ''); const parts = p.split(/[\\/]/).filter(Boolean); return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : p; }
function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// Handy for poking at the floor from the browser console.
window.factory = { S, tracks, block, get scene3d() { return scene3d; }, scene2d, get perf() { return perf.sample; }, togglePerf, sound };

// ---------- boot ----------
(async function boot() {
  await load3D();
  views.call('setFocus', S.focus, { snap: true }); // both scenes start on building 1, not on the block
  setView(view);
  setTheme(store.get('theme', 'night'));
  try {
    const s = await api('/api/state');
    S.jobs = s.jobs; S.live = new Set(s.live); S.schedule = s.schedule || []; S.defaultCwd = s.defaultCwd; S.recentCwds = s.recentCwds;
    S.crew = s.crew; S.settings = s.settings || {}; S.options = s.options || {}; S.claude = s.claude;
    renderProfiles();
    opt.cwd.value = store.get('cwd', '') || s.defaultCwd;
    $('cwdList').innerHTML = [s.defaultCwd, ...s.recentCwds].filter((v, i, a) => a.indexOf(v) === i).map((c) => `<option value="${esc(c)}">`).join('');
    resetPanels();
    S.meta = null;
    syncBuildings();
  } catch (e) {
    logEntry('err', 'Could not reach the factory server: ' + esc(e.message));
  }
  connect(); // its hello seats the running shifts (see resync)
  markDirty();
  if (store.get('perf', false)) togglePerf();
})();

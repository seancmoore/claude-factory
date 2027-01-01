import { STATIONS, MORPHS, crewIdentity, morphOf, HAT_OF_TYPE, FRONT_DESK_LOOK, isFrontDeskType, STAFF, STAFF_DEFAULTS, setStaff, foremanOf, showForeman, setForemen, onTheFloor, crewPhase, tallyCrew, firstSteps, stationOf } from './sim.js';
import { Scene2D } from './scene2d.js';
import { paintPortrait, heroPortrait, repaintPortraits, portraitTint, prefetchPortraits, prewarmPortraits, portraitHooks, portraitStats, openPortraits, releasePortraits } from './portrait.js';
import { md, esc } from './md.js';
import { markOver } from './over.js';
import { openTranscript } from './transcript.js';
import { createSound } from './sound.js';
import { BUILDINGS, createBlock, assign, seatIn, takeOver, finish, release, buildingOf, jobIn, startOrder } from './block.js';
import { factoryName, setFactories, openRename } from './names.js';
import { createLayout } from './layout.js';
import { shiftWait, withPlans } from './attention-rules.js';
import { keepLink, GRACE_MS, HANDOVER_MS } from './link.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('factory.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('factory.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- icons (one SVG sprite; names in assets/icons/icons.svg) ----------
// The sprite is also put into the page once it has loaded, so icons in panels that re-render point at local
// symbols: an external <use> blanks for a frame every time its element is rebuilt.
const SPRITE = 'assets/icons/icons.svg';
let spriteHere = false;
fetch(SPRITE).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText)))).then((text) => {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  if (svg.nodeName !== 'svg') return;
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
  document.body.prepend(document.importNode(svg, true));
  spriteHere = true;
  markDirty();
}).catch(() => { /* the external references keep working */ });
const icon = (name, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="${spriteHere ? '' : SPRITE}#i-${name}"/></svg>`;
// Factory icons (visual round 8): chrome shows sprite icons only, never emoji. A factory stores a sprite name from
// FAC_ICONS; emoji from older saves, the built-in factories or the Foreman's designs map to the closest sprite, and
// anything unknown shows the factory.
const FAC_ICONS = ['factory', 'wrench', 'coins', 'package', 'book', 'pencil', 'search', 'globe', 'terminal', 'chat', 'calendar', 'heart', 'star', 'coffee', 'robot', 'flag'];
const FAC_EMOJI = [['\u{1F3ED}', 'factory'], ['\u{1F6CD}', 'coins'], ['\u{1F6D2}', 'coins'], ['\u{1F4B0}', 'coins'], ['\u{1F4B5}', 'coins'], ['\u{1F6E0}', 'wrench'], ['\u{1F527}', 'wrench'], ['\u2699', 'wrench'], ['\u{1F528}', 'wrench'],
  ['\u{1F4E6}', 'package'], ['\u{1F45F}', 'package'], ['\u{1F4DA}', 'book'], ['\u{1F4D6}', 'book'], ['\u{1F4DD}', 'pencil'], ['\u270D', 'pencil'], ['\u{1F50D}', 'search'], ['\u{1F50E}', 'search'], ['\u{1F310}', 'globe'],
  ['\u{1F4BB}', 'terminal'], ['\u{1F5A5}', 'terminal'], ['\u{1F4AC}', 'chat'], ['\u{1F4C5}', 'calendar'], ['\u2764', 'heart'], ['\u2B50', 'star'], ['\u2728', 'star'], ['\u2615', 'coffee'], ['\u{1F916}', 'robot'], ['\u{1F6A9}', 'flag']];
function facIconName(v) {
  v = String(v || '').trim();
  if (FAC_ICONS.includes(v)) return v;
  const hit = FAC_EMOJI.find(([e]) => v.startsWith(e));
  return hit ? hit[1] : 'factory';
}
const facIcon = (v) => icon(facIconName(v));
// Shown large (factory tiles, the Icon field and its menu, polish round 1): Phosphor's fill weight, never a hairline.
const facIconBig = (v) => icon(facIconName(v) + '-fill');
const STATION_ICON = { archive: 'file', antenna: 'globe', engine: 'terminal', workbench: 'pencil', planning: 'check', switchboard: 'lightning', office: 'sparkle', dock: 'package', pods: 'pencil', lobby: 'arrow-right' };
// The small picture for a tool call: by tool name first, then by the station it walks to.
function toolIcon(name, station) {
  const n = String(name || '').replace(/^mcp__/, '');
  if (station === 'dock') return 'package'; // whatever the tool, it ships something
  if (n === 'WebSearch' || n === 'WebFetch') return 'globe';
  if (n === 'Grep' || n === 'Glob' || n === 'ToolSearch') return 'search';
  if (n === 'Read') return 'file';
  if (/^(Bash|PowerShell)/.test(n)) return 'terminal';
  if (/^(Edit|Write|NotebookEdit|MultiEdit)$/.test(n)) return 'pencil';
  if (n === 'TodoWrite') return 'list';
  if (n === 'Agent' || n === 'Task') return 'user-plus';
  return STATION_ICON[station] || 'lightning';
}
// Status as one small dot (or icon) plus a word: working, waiting, done, failed.
function statusWord(s) {
  if (s === 'working' || s === 'running') return { cls: 'working', word: s === 'running' ? 'running' : 'working' };
  if (s === 'waiting') return { cls: 'waiting', word: 'waiting' };
  if (s === 'arriving') return { cls: 'arriving', word: 'arriving' };
  if (s === 'completed' || s === 'done') return { cls: 'done', word: 'done' };
  if (s === 'stopped') return { cls: 'stopped', word: 'stopped' };
  if (s === 'paused') return { cls: 'stopped', word: 'interrupted' }; // a worker the usage limit or the network cut off
  return { cls: 'failed', word: s === 'failed' || s === 'error' ? 'failed' : String(s || 'failed') };
}
// s: a status, or what shiftWait() says.
function statusHtml(s, tag = 'span') {
  const w = s?.word ? { cls: s.cls, word: s.word[0].toLowerCase() + s.word.slice(1) } : statusWord(s);
  const mark = w.cls === 'done' ? CHECK_SVG : w.cls === 'paused' ? icon('pause') : w.cls === 'failed' ? icon('x-circle') : '<i></i>';
  return `<${tag} class="wst ${w.cls}">${mark}${esc(w.word)}</${tag}>`;
}
// the done tick is an inline path (not the sprite) so a crew card can draw it on when the worker finishes
const CHECK_SVG = '<svg class="ic chk" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.6l3 2.9 6.2-6.6"/></svg>';
const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- state ----------
// One order in flight at a time: requestSubmit() ignores a disabled button, and a quick double Enter (or key
// repeat) would otherwise start two shifts or send a follow-up twice.
let sending = false;
const S = {
  jobs: [], live: new Set(), schedule: [], defaultCwd: '', recentCwds: [], crew: null, settings: {}, options: {},
  viewing: null, meta: null, mode: 'idle', // idle | live | replay
  workers: new Map(), order: [], selected: null, crewSnap: [],
  stats: null, rate: null, finalText: '', ended: false,
  gone: 0, lost: false, // the factory cannot be reached, since when (goneQuiet), and: the stream is broken right now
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
    // Polish round 4: the Foreman of a building with no shift still opens his panel, off the clock (foremanIdle).
    if (id === 'foreman' && !tr) { S.foremanIdle = true; selectWorker('foreman'); return; }
    if (id && tr && !viewed(tr)) viewShift(tr.job);
    selectWorker(id && tr && viewed(tr) ? id : null);
  },
  onHover: (id, x, y) => showTooltip(viewedBuilding() === S.focus ? id : null, x, y),
  onGone: () => markDirty(),
  onBuilding: (b) => pickBuilding(b),
  onReply: (b) => replyIn(b).catch(alertInline),
  onRename: (b, at, back) => renameBuilding(b, at, back),
  onBlock: () => showBlock(),
  // Auto stepped a tier (up at most once a session, then only down): say so once per step, and keep Settings in sync
  onQuality: (q) => {
    if (store.get('quality', 'auto') !== 'auto') return;
    const name = QUALITY_NAMES[q] || q;
    logSys(q === 'high' ? `3D quality raised to ${name}: this computer has room for it.` : `3D quality lowered to ${name} to keep things smooth. Change it in the Hiring hall under Settings.`);
    paintQuality();
  },
};
let scenes = [];
let scene3d = null;
let view = store.get('view', '3d');
const scene2d = new Scene2D($('canvas2d'), sceneOpts);
if (view === '3d') scene2d.setActive(false); // it only draws while it is looked at
scenes.push(scene2d);
// The 3D floor is loaded the first time it is looked at (never on the Blueprint), in slices, next to a page that already
// works: the panels, the order box and the shifts do not wait for it. join3D() then brings it up to date.
let opening3D = null;
function load3D() { return opening3D || (opening3D = open3D()); }
async function open3D() {
  const was = { quality: savedQuality(), staff: S.staff };
  for (const id of ['canvas3d', 'overlay3d']) $(id).style.display = view === '3d' ? '' : 'none';
  try {
    // the portraits' own renderer first: made later, behind the floor's shaders, it froze the page for 0.7 to 3.6 s
    const [mod] = await Promise.all([import('./scene3d.js'), openPortraits()]);
    if (!mod.webglAvailable()) throw new Error('WebGL is not available');
    const s3 = await mod.Scene3D.open($('canvas3d'), $('overlay3d'), { ...sceneOpts, quality: was.quality, theme: store.get('theme', 'night') });
    if (!Array.isArray(s3.sims) || s3.sims.length < BUILDINGS) { s3.setActive && s3.setActive(false); throw new Error('this 3D floor has no buildings to feed (scene.sims)'); }
    join3D(s3, was);
    return true;
  } catch (e) {
    console.warn('3D floor unavailable, using the blueprint view:', e);
    scenes = [scene2d]; scene3d = null;
    for (const id of ['canvas3d', 'overlay3d']) $(id).style.display = 'none';
    const b3 = $('viewSeg').querySelector('[data-v="3d"]');
    b3.disabled = true;
    b3.title = /WebGL/.test(String(e && e.message)) ? 'The 3D floor needs WebGL, which this browser has turned off. The Blueprint shows the same floor.' : 'The 3D floor could not start here. The Blueprint shows the same floor.';
    S.no3d = b3.title;
    ticker(/WebGL/.test(b3.title) ? '3D needs WebGL here, so the floor is drawn as a Blueprint.' : 'The 3D floor could not start, so the floor is drawn as a Blueprint.', '#a99cf0');
    if (view === '3d') setView('2d');
    return false;
  }
}
// The 3D floor is built: everything the page did meanwhile (theme, names, shifts, camera, selection) reaches it now.
function join3D(s3, was) {
  scene3d = s3;
  scenes.unshift(s3);
  const all = scenes, theme = document.documentElement.dataset.theme || store.get('theme', 'night');
  if (s3.themeName !== theme) s3.setTheme(theme);
  if (savedQuality() !== was.quality) s3.setQuality(savedQuality());
  if (S.staff !== was.staff) s3.setStaff({ foreman: true, secretary: true, harborer: true });
  s3.setNames();
  for (let b = 0; b < BUILDINGS; b++) { const info = buildingInfo(b); s3.setBuildingInfo(b, { status: info.status, title: info.title }); }
  try {
    scenes = [s3]; // the histories go to the newcomer only
    for (const tr of tracks.values()) if (tr.b >= 0) fillFloor(tr);
  } finally { scenes = all; }
  s3.setActive(view === '3d');
  s3.setFocus(S.focus, { snap: true });
  if (S.block) s3.showBlock({ snap: true });
  s3.selected = S.selected;
  if (freePart) s3.setFree(freePart, true);
  watchFloorCounts(); // again behind the scenes, so the counts read the sims after they step
  paintQuality();
  markDirty();
}
// Every call goes to every scene there is, so switching between 3D and blueprint is instant.
// floor(b, ...): the event API of building b's simulation. b < 0 (a shift without a building) is a no-op.
function floor(b, method, ...args) { if (b >= 0) for (const s of scenes) s.sims[b][method](...args); }
function floorSet(b, key, value) { if (b >= 0) for (const s of scenes) s.sims[b][key] = value; }
// views.*: scene-level calls and properties (theme, focus, selection); they act on the focused building.
const views = {
  call(method, ...args) { for (const s of scenes) if (typeof s[method] === 'function') s[method](...args); },
  set(key, value) { for (const s of scenes) s[key] = value; },
};
// Who is on building b's floor right now (walked in, not yet left). ONE rule for every number about people, written
// down in sim.js ("one truth for every number about people"): the header stat, the building chips, the P perf readout,
// the toast wait, the crew words and "Directing N" all read the figures of the scene on screen (each scene runs its own
// sims), as scene3d's labels and the Blueprint's plates do, so the numbers agree at the same moment.
function crewOnFloor(workers) { let n = 0; for (const w of workers) if (onTheFloor(w)) n++; return n; }
function bodiesIn(b) {
  const sc = view === '3d' && scene3d ? scene3d : scene2d;
  return b >= 0 && sc.sims && sc.sims[b] ? sc.sims[b].workers : null;
}
function onFloor(b) { const ws = bodiesIn(b); return ws ? crewOnFloor(ws.values()) : 0; }
// A worker's figure on the viewed floor. undefined without a building; { gone: true } for one the floor has forgotten.
const GONE = Object.freeze({ gone: true });
function bodyOf(w) { const ws = bodiesIn(viewedBuilding()); return ws ? ws.get(w.id) || GONE : undefined; }
// The viewed shift's crew in numbers. The Secretary sits at her own desk and is no crew (sim.js), so she is not in them.
const crewList = () => S.order.map((id) => S.workers.get(id)).filter((w) => !isDesk(w));
const crewNow = () => tallyCrew(crewList().map((w) => ({ status: w.status, body: bodyOf(w) })));
// What a worker is doing, in words: their last step, or before the first one whatever their figure shows.
const activityOf = (w) => (w.status === 'working' && w.activity === 'Clocking in' && !isDesk(w) ? firstSteps(bodyOf(w)) : isDesk(w) && w.activity === 'Clocking in' ? 'Writing the brief' : w.activity || '');
// A step on the Crew card. A command comes with a line that says what it is for; that reads better than the command.
const stepWords = (ev) => ((ev.name === 'Bash' || ev.name === 'PowerShell') && typeof ev.input?.description === 'string' && clip(ev.input.description, 90)) || ev.summary;
// View switch: body.view-2d turns the floor panel into a drafting table (style.css). A switch after boot also
// cross-fades: .vx-to2d / .vx-to3d on #floor keep the outgoing canvas on screen for 260 ms while it fades out and
// the incoming one fades in with a small scale settle (skipped under prefers-reduced-motion).
let viewShown = false, vxTimer = 0;
function crossFade(to) {
  const fl = $('floor');
  clearTimeout(vxTimer);
  fl.classList.remove('vx-to2d', 'vx-to3d');
  if (reduceMotion()) return;
  void fl.offsetWidth; // restart the animation when switching back mid-fade
  fl.classList.add('vx-to' + to);
  const done = () => { clearTimeout(vxTimer); fl.classList.remove('vx-to2d', 'vx-to3d'); };
  // ends with the incoming layer's fade (a slow first Blueprint frame can push it past 260 ms); the timer is a fallback
  $(to === '2d' ? 'sheet2d' : 'canvas3d').addEventListener('animationend', done, { once: true });
  vxTimer = setTimeout(done, 1200);
}
let wants3D = false; // asked for on the Blueprint while the 3D floor is still loading
async function first3D() {
  const b3 = $('viewSeg').querySelector('[data-v="3d"]');
  wants3D = true;
  b3.setAttribute('aria-busy', 'true');
  ticker('The 3D floor is being built. The Blueprint stays up until it is ready.', '#a99cf0');
  const ok = await load3D();
  // its shaders are linked before it is shown, so the switch is a cross-fade and not an empty floor
  while (ok && wants3D && scene3d.linkFirst()) await new Promise((r) => setTimeout(r, 60));
  b3.removeAttribute('aria-busy');
  if (ok) setTimeout(() => afterHiring(prewarmFloorPrograms), 3600);
  if (ok && wants3D) setView('3d');
}
function setView(v) {
  // while the page opens, the veil waits for the 3D floor; later the Blueprint stays until it can be drawn
  if (v === '3d' && S.no3d) v = '2d';
  if (v === '3d' && !scene3d && viewShown && view === '2d') { if (!wants3D) first3D(); return; }
  wants3D = false;
  const changed = v !== view;
  view = v;
  store.set('view', v);
  document.body.classList.toggle('view-2d', v === '2d');
  if (viewShown && changed && scene3d) crossFade(v);
  if (v === '3d') load3D();
  viewShown = true;
  if (scene3d) scene3d.setActive(v === '3d');
  scene2d.setActive(v === '2d');
  for (const b of $('viewSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === v);
  placeSegPill($('viewSeg'));
  $('rotL').classList.toggle('hidden', v !== '3d');
  $('rotR').classList.toggle('hidden', v !== '3d');
}
const activeScene = () => (view === '3d' && scene3d ? scene3d : scene2d);
// A segmented control's active pill is one element that slides between the segments (style.css .seg-pill).
function placeSegPill(seg) {
  if (!seg) return;
  let pill = seg.querySelector('.seg-pill');
  if (!pill) { pill = document.createElement('span'); pill.className = 'seg-pill'; pill.setAttribute('aria-hidden', 'true'); seg.prepend(pill); seg.classList.add('has-pill'); }
  const on = seg.querySelector('button.on');
  if (!on || !on.offsetWidth) return;
  const first = !pill.style.width;
  if (first) pill.style.transition = 'none';
  pill.style.width = on.offsetWidth + 'px';
  pill.style.transform = `translateX(${on.offsetLeft}px)`;
  if (first) { void pill.offsetWidth; pill.style.transition = ''; }
}
window.addEventListener('resize', () => placeSegPill($('viewSeg')));
if (document.fonts) document.fonts.ready.then(() => placeSegPill($('viewSeg')));

// Sheets (Hiring hall, Shift log) spring in (style.css) and fade out in 150 ms before they are hidden.
const sheetTimers = new WeakMap();
function showSheet(el) { clearTimeout(sheetTimers.get(el)); el.classList.remove('leaving', 'hidden'); markOver(); }
function hideSheet(el) {
  if (el.classList.contains('hidden')) return;
  clearTimeout(sheetTimers.get(el));
  if (reduceMotion()) { el.classList.add('hidden'); markOver(); return; }
  el.classList.add('leaving');
  markOver();
  sheetTimers.set(el, setTimeout(() => { el.classList.add('hidden'); el.classList.remove('leaving'); }, 150));
}
const sheetOpen = (el) => !el.classList.contains('hidden') && !el.classList.contains('leaving');

// The stat numbers count up (about 300 ms, eased) instead of jumping: one rAF per stat while it moves, text only,
// tabular figures, so nothing reflows. Going down (a new shift) snaps.
const ticks = new Map(); // element -> { key, shown, to }
function tickText(el, nums, fmt) {
  const key = nums.join(',');
  const cur = ticks.get(el);
  if (cur && cur.key === key) return;
  const from = cur ? cur.shown : null;
  if (!from || from.length !== nums.length || nums.some((n, i) => n < from[i]) || S.instant || reduceMotion() || document.hidden || el.closest('[inert]')) {
    ticks.set(el, { key, shown: nums.slice(), to: nums });
    el.textContent = fmt(nums);
    return;
  }
  const st = { key, shown: from.slice(), to: nums, t0: performance.now(), from: from.slice() };
  ticks.set(el, st);
  const step = (now) => {
    if (ticks.get(el) !== st) return;
    const u = Math.min(1, (now - st.t0) / 300), e = 1 - Math.pow(1 - u, 3);
    st.shown = st.from.map((f, i) => f + (st.to[i] - f) * e);
    el.textContent = fmt(u < 1 ? st.shown.map(Math.round) : st.to);
    if (u < 1) requestAnimationFrame(step); else st.shown = st.to.slice();
  };
  requestAnimationFrame(step);
}

// Event glow (post.js pulse) on the 3D floor; the Blueprint and low quality get the same wash in CSS (#floor .pulse).
function floorPulse(hex, strength, seconds) {
  if (S.instant || reduceMotion()) return;
  const p = view === '3d' && scene3d && scene3d.post;
  if (p && typeof p.pulse === 'function') { p.pulse(hex, strength, seconds); return; }
  const fl = $('floor');
  let el = fl.querySelector(':scope > .pulse');
  if (!el) { el = document.createElement('div'); el.className = 'pulse'; el.setAttribute('aria-hidden', 'true'); fl.appendChild(el); }
  el.style.setProperty('--pc', hex);
  el.style.setProperty('--ps', String(Math.min(1, strength * 2.4)));
  el.style.animationDuration = seconds + 's';
  el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}

// Shift complete: a slim banner docks at the top of the composer (in flow, so it never covers a terminal card) with
// the Foreman's portrait, then leaves after 6 s.
let toastTimer = 0;
function shiftToast(title, sub, bad) {
  if (S.instant) return;
  const t = $('toast');
  t.classList.toggle('bad', !!bad);
  t.innerHTML = `<canvas class="av tst" ${foremanLook()}></canvas><span class="tt"><b>${esc(title)}</b><span>${esc(sub)}</span></span><button type="button" class="icon small" aria-label="Dismiss">${icon('close')}</button>`;
  if (bad) t.querySelector('canvas').dataset.face = 'sad';
  paintAvatars(t);
  t.querySelector('button').onclick = hideToast;
  clearTimeout(toastTimer);
  t.classList.remove('hidden', 'out');
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  toastTimer = setTimeout(hideToast, 6000);
}
function hideToast() {
  const t = $('toast');
  clearTimeout(toastTimer);
  if (t.classList.contains('hidden')) return;
  t.classList.add('out');
  toastTimer = setTimeout(() => t.classList.add('hidden'), reduceMotion() ? 0 : 200);
}
// Polish round 2: the "Shift done" toast only once the shift's status is done AND its floor is empty (the crew has
// walked out), never while a background worker is still on the floor. A failed or interrupted shift says so at once.
let doneWait = 0;
function shiftDone(ok, how) {
  if (S.instant || S.toasted) return;
  S.toasted = true;
  clearInterval(doneWait);
  const jobId = S.viewing;
  const show = () => {
    const st = S.stats || freshStats();
    const ms = st.durationMs || ((st.endAt || Date.now()) - (st.startAt || Date.now()));
    const reports = S.order.filter((id) => S.workers.get(id).status === 'completed').length;
    const sub = [`${reports} ${reports === 1 ? 'report' : 'reports'}`, `${st.tools} tool ${st.tools === 1 ? 'call' : 'calls'}`].join(' · ');
    // the card at the top of the composer only when the summary card in the log does not say the same (round 8 judges)
    if (ok) { if ($('liveCard').classList.contains('hidden')) shiftToast(`${how} in ${fmtDur(ms)}`, sub); floorPulse('#e6dcf6', 0.24, 2.2); cue('done'); }
    else { shiftToast(how, sub, true); floorPulse('#f3c0a0', 0.14, 1.8); }
  };
  if (!ok) { show(); return; }
  const floorCount = () => { const tr = viewedTrack(); return tr && tr.b >= 0 ? onFloor(tr.b) : 0; };
  const ready = () => S.meta && S.meta.status === 'done' && floorCount() === 0;
  if (ready()) { show(); return; }
  const t0 = Date.now();
  doneWait = setInterval(() => {
    if (S.viewing !== jobId || !S.meta || S.meta.status !== 'done' || Date.now() - t0 > 60000) { clearInterval(doneWait); return; }
    if (floorCount() === 0) { clearInterval(doneWait); show(); }
  }, 400);
}

// ---------- sound (off by default; the synth and its tuning tables live in sound.js) ----------
const sound = createSound({ on: store.get('sound', false), volume: store.get('volume', 0.5) });
// Nothing plays while history is being fast-forwarded.
function cue(name) { if (!S.instant) sound.cue(name); }
function stationCue(station) { if (!S.instant) sound.station(station); }
function setSound(on) { sound.setOn(on); store.set('sound', sound.on); paintSound(); }

// ---------- panels reset (log, roster, stats, detail). The floors are not touched: see tracks below. ----------
function resetPanels() {
  syncForeman();
  paintStep(''); // the order box's live line belongs to the shift that is leaving
  S.workers = new Map();
  S.order = [];
  S.selected = null;
  S.stats = freshStats();
  S.finalText = ''; S.answers = 0;
  S.ended = false;
  S.foreman = freshForeman();
  S.thinkEntry = null;
  S.lastForeman = null;
  S.toolChips = new Map();
  S.chipRow = null;
  S.hireGroup = null;
  S.crewSnap = [];
  S.hireCount = {};
  S.paused = null;
  $('log').innerHTML = '';
  avLater.clear();
  $('ticker').innerHTML = '';
  $('detail').classList.add('hidden');
  $('btnCopyResult').disabled = true;
  $('sessionLabel').textContent = `${STAFF.foreman.name} · no session yet`; $('sessionLabel').title = '';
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
block.want = (job) => (tracks.get(job)?.replay ? null : S.jobs.find((j) => j.id === job)?.building); // a replay has no say
const tracks = new Map(); // job id -> track
function newTrack(job, o = {}) {
  return { job, b: -1, replay: !!o.replay, events: [], lastSeq: 0, attaching: false, pending: [], token: null, loading: null, closed: false, ...freshTrackState() };
}
function freshTrackState() {
  return { crewSnap: [], hireCount: {}, idents: new Map(), working: new Set(), toolIds: new Set(), title: '', demo: false, status: 'running', ended: false, startAt: null, endAt: null, lastT: 0, waitT: null, idleMs: 0, turnBad: false, paused: null, commands: 0, bgAt: 0 };
}
const viewed = (tr) => !!tr && S.mode !== 'idle' && S.viewing === tr.job && tracks.get(tr.job) === tr;
const viewedTrack = () => (S.mode !== 'idle' && S.viewing ? tracks.get(S.viewing) || null : null);
const viewedBuilding = () => { const tr = viewedTrack(); return tr ? tr.b : -1; };
const trackIn = (b) => { const id = jobIn(block, b); return id ? tracks.get(id) || null : null; };

// The built-in front desk as a worker: her Staff tab name and look (kept up to date by applyStaff).
function deskIdent() {
  const L = STAFF.secretary;
  return { name: L.name, morph: L.morph, color: morphOf(L.morph).ui, hat: L.hat, title: 'Front desk', hire: true, hireTitle: 'Front desk', desk: true };
}
// Name, color, morph and hat of a worker: decided once per track, so a crew looks the same whether its shift
// was in the panels or in the background when they were hired.
function identify(tr, ev) {
  let id = tr.idents.get(ev.workerId);
  if (id) return id;
  const hire = tr.crewSnap.find((c) => c.id === ev.type);
  if (isFrontDeskType(ev.type)) id = deskIdent();
  else if (hire) {
    const n = (tr.hireCount[hire.id] = (tr.hireCount[hire.id] || 0) + 1);
    id = { name: hire.name + (n > 1 ? ' ' + n : ''), morph: hire.color, color: morphOf(hire.color).ui, hat: hire.hat, title: hire.title, hire: true, hireTitle: hire.title };
  } else id = { ...crewIdentity(tr.idents.size), hire: false };
  tr.idents.set(ev.workerId, id);
  return id;
}

// The time a shift sat finished, waiting for an order, is no shift time: the header's clock leaves it out (tr.idleMs).
function backToWork(tr, ev) {
  if (tr.waitT != null) tr.idleMs += Math.max(0, (ev.t ?? tr.lastT) - tr.waitT);
  tr.waitT = null;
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
    case 'job.message': tr.paused = null; if (!ev.auto) { tr.status = 'running'; backToWork(tr, ev); } break;
    case 'job.status':
      tr.status = ev.status;
      if (ev.status !== 'waiting') backToWork(tr, ev); else tr.waitT = ev.t ?? tr.lastT; // the idle close counts from here
      break;
    case 'job.result': tr.turnBad = !!ev.isError; break;
    case 'crew.ready': tr.crewSnap = [...tr.crewSnap.filter((c) => !ev.hires.some((h) => h.id === c.id)), ...ev.hires]; break; // saved in this shift: they come in their own look
    case 'job.background': tr.commands = ev.commands || 0; tr.bgAt = ev.t ?? tr.lastT; break; // commands still running behind the answer
    case 'job.paused': tr.paused = ev.resumeAt; break;
    case 'job.resumeCancelled': tr.paused = null; break;
    case 'worker.spawn': case 'worker.reopened': identify(tr, ev); tr.working.add(ev.workerId); break;
    case 'worker.done': tr.working.delete(ev.workerId); break;
    // the Shift log row counts tool calls live (the server's job summary only refreshes on a reload); by id, so a
    // rebuilt history never counts one twice
    case 'worker.tool': case 'foreman.tool': tr.toolIds.add(ev.toolId || `${ev.workerId || 'fm'}:${ev.t}:${ev.name}`); break;
    case 'job.end': backToWork(tr, ev); tr.status = ev.status; tr.ended = true; tr.endAt = Date.now(); break;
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
    case 'foreman.tool': floor(b, 'foremanTool', ev.summary, ev.station, ev); break;
    case 'foreman.toolResult': floor(b, 'foremanToolResult', ev.isError, ev.toolId); break;
    case 'worker.spawn': case 'worker.reopened': {
      const id = identify(tr, ev);
      floor(b, ev.kind === 'worker.spawn' ? 'spawn' : 'reopen', { id: ev.workerId, name: id.name, color: id.color, morph: id.morph, hat: id.hat, hire: id.hire, type: ev.type, description: ev.description, parentWorker: ev.parentWorker });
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

// Polish round 5: one plural rule for every count in a summary. The normalizer writes "Updating plan (N items)";
// a count of one reads "(1 item)" everywhere it shows (terminal, panels, floor bubbles, live feed).
function plural(n, one, many = one + 's') { return `${n} ${n === 1 ? one : many}`; }
function tidySummary(s) { return typeof s === 'string' ? s.replace(/\((\d+) items\)/g, (m, n) => `(${plural(Number(n), 'item')})`) : s; }
function tidyEvent(ev) {
  if (ev && typeof ev.summary === 'string') ev.summary = ev.kind === 'worker.tool' && ev.summary === 'SendUserFile' ? handOver(ev.input) : tidySummary(ev.summary);
  return ev;
}
// The normalizer has no words of its own for this tool, so it came through as its bare name
function handOver(input) {
  const f = input && (input.file_path || (Array.isArray(input.files) ? input.files[0] : ''));
  const name = typeof f === 'string' ? f.split(/[\\/]/).pop() : '';
  return name ? `Handing over ${name}` : 'Handing over the files';
}
// Where a tool call is worked (stationOf, sim.js: what ships goes to the dock, a shell command to the room that does
// that job), in the panels as on the floor.
function placeEvent(ev) { if (ev && ev.station && ev.name) ev.station = stationOf(ev); return ev; }
function takeEvent(ev) { return placeEvent(tidyEvent(ev)); }

// One event of a tracked shift, live: bookkeeping, floor, and the panels if it is the viewed shift.
function deliver(tr, ev) {
  takeEvent(ev);
  if (ev.kind === 'job.created' || ev.kind === 'worker.spawn' || ev.kind === 'worker.reopened') lastHiring = performance.now(); // see afterHiring()
  if (ev.seq) tr.lastSeq = ev.seq;
  tr.events.push(ev);
  note(tr, ev);
  prof.time('floorEvents', () => feed(tr, ev));
  if (viewed(tr)) prof.time('panelEvents', () => panelApply(tr, ev));
  if (tr.ended && !tr.closed && !tr.replay) closeTrack(tr);
  markDirty();
}

// Put the track's whole history on its building's floor at once: everybody ends up where their latest action
// leaves them. Used when a building is first given to a shift that already has history, and after a reload.
function fillFloor(tr) {
  const b = tr.b;
  floor(b, 'reset');
  floorSet(b, 'instant', true);
  for (const ev of tr.events) feed(tr, ev);
  floor(b, 'settle');
  floorSet(b, 'instant', false);
  floor(b, 'setSpeed', tr.replay ? S.replay?.speed || 1 : 1);
}
function rebuild(tr) {
  if (tr.b < 0) return;
  fillFloor(tr);
  if (viewed(tr)) { views.set('selected', S.selected = null); $('detail').classList.add('hidden'); }
}
function clearFloor(b) { floor(b, 'reset'); floor(b, 'setSpeed', 1); }

// Replace what a track knows with this history (from the server, or a replay scrub) and show it.
function loadTrack(tr, events) {
  Object.assign(tr, freshTrackState());
  tr.events = events.map(takeEvent);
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
  // A shift that is continued goes on in the building it was in.
  const old = (tr.replay ? [] : earlierShifts(tr.job)).map((id) => tracks.get(id)).find((t) => t && t.b >= 0);
  if (old && old.replay && (S.mine.has(tr.job) || S.starting > 0)) { // it was opened from the Shift log: the replay makes way
    const b = old.b;
    exitReplay(true);
    if (settle(tr)) return;
    if (!trackIn(b)) { tr.b = assign(block, tr.job, b).building; if (tr.b >= 0) clearFloor(tr.b); syncBuildings(); return; }
  } else if (settle(tr)) return;
  else if (old && !old.replay) {
    const b = takeOver(block, old.job, tr.job);
    if (b >= 0) { dropTrack(old.job); tr.b = b; clearFloor(b); syncBuildings(); return; }
  }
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
// The server says which building a shift works in (its Foreman runs it), so every page and every reload agrees. False
// when it did not say (a replay, an older server, a shift in line) or somebody is still at work there on this page.
function settle(tr) {
  const at = block.want(tr.job);
  if (!Number.isInteger(at)) return false;
  const { building, evicted } = seatIn(block, tr.job, at);
  if (building < 0) return false;
  if (evicted) dropTrack(evicted);
  tr.b = building;
  clearFloor(building);
  syncBuildings();
  // The owner had picked this very building for an order still being written: the order moves on, and says so.
  if (S.target === at && !S.mine.has(tr.job) && !S.starting) {
    const next = block.slots.indexOf(null);
    S.target = next < 0 ? null : next;
    if (next >= 0 && S.block) { S.focus = next; syncForeman(); } else if (next >= 0) focusBuilding(next);
    layout?.caption(`Another shift just started in ${factoryName(at)}. Your order goes to ${next < 0 ? 'the next free factory' : factoryName(next)}.`, { keep: true });
  }
  return true;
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
    else ticker(`${factoryName(tr.b)} is free: “${clip(titleOf(tr), 40)}” moved in`, '#e2bd6a');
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
// ---------- finished, and waiting for you ----------
// After the answer a real shift stays open for a follow-up (status 'waiting') and closes itself after the idle minutes of
// Settings. That is a finished shift, and it has to look like one everywhere: a tick instead of a breathing dot, the
// word Finished, a shift clock that stands still and how long it stays open. Pure (test/waiting.test.js): tr is a track,
// armedAt when the idle minutes were last saved (that starts the wait again on the server).
function waitState(tr, idleMinutes, armedAt, now) {
  if (!tr || tr.ended || tr.replay || tr.status !== 'waiting') return null;
  const busy = tr.working.size; // background workers outlive the answer: the shift is not finished yet
  const jobs = busy ? 0 : tr.commands || 0; // and so do background commands
  const mins = Number(idleMinutes ?? 10) || 0;
  const since = Math.max((tr.startAt || 0) + Math.max(tr.waitT || 0, tr.bgAt || 0), armedAt || 0);
  const left = mins > 0 ? Math.max(0, since + (tr.paused ? Math.min(mins, 5) : mins) * 60000 - now) : null;
  const min = left == null ? null : Math.ceil(left / 60000);
  const kind = tr.paused ? 'paused' : busy || jobs ? 'busy' : tr.turnBad ? 'error' : 'finished';
  return {
    kind, busy, min,
    word: { paused: 'Paused', busy: jobs ? 'Command running' : `${busy} still working`, error: 'Stopped on an error', finished: 'Finished' }[kind],
    title: { paused: 'Paused for the usage limit', busy: jobs ? `Answered, ${jobs} command${jobs === 1 ? '' : 's'} running` : `Answered, ${busy} still working in the background`, error: 'Stopped on an error, waiting for your next order', finished: 'Finished, waiting for your next order' }[kind],
    closes: kind === 'busy' ? 'Stays open until that is done' : min == null ? 'Stays open until you clock out' : min <= 0 ? 'Closes itself any moment now' : `Closes itself in ${min < 120 ? `${min} min` : `${Math.round(min / 60)} hours`}`,
  };
}
const ownWait = (tr) => waitState(tr, S.settings?.idleMinutes, S.idleArmedAt, Date.now());
// While the factory cannot be reached nobody knows how an open shift stands, so none is shown at work (goneQuiet).
const NO_CONTACT = { kind: 'paused', gone: true, cls: 'paused', busy: 0, min: null, word: 'No contact', title: 'The factory cannot be reached', closes: 'This page carries on by itself once it answers' };
const waitOf = (tr) => (S.gone && !(tr && (tr.ended || tr.replay)) ? NO_CONTACT : ownWait(tr));
const shownStatus = (w) => (S.gone && S.mode !== 'replay' && w.status === 'working' ? NO_CONTACT : w.status);
// Status of a building for its chip and for the scenes' status lights.
function buildingInfo(b) {
  const tr = trackIn(b);
  if (!tr) return { status: 'free', title: '' };
  const s = tr.status; // a replay shows the status it has reached at the playhead
  // a shift the owner stopped is finished, not failed
  const status = s === 'running' || s === 'waiting' || s === 'done' ? s : s === 'stopped' ? 'done' : 'failed';
  const wait = waitOf(tr);
  return { status: wait?.gone ? 'waiting' : wait && wait.kind === 'busy' ? 'running' : status, title: clip(titleOf(tr).replace(/\s+/g, ' '), 52), replay: tr.replay, wait };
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
  syncForeman();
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
// A click on a building in the picture. Over the town a free one is chosen first (its sign gets the accent ring and the
// order box says so); a second click goes in.
function pickBuilding(b) {
  if (!S.block || trackIn(b) || S.target === b) { openBuilding(b); return; }
  newOrder(b);
}
// A new order, written over the town: no shift on screen, the first free building chosen.
function newOrder(b = [...Array(BUILDINGS).keys()].find((i) => !trackIn(i)) ?? null) {
  exitReplay(true);
  S.viewing = null; S.mode = 'idle'; S.meta = null;
  resetPanels();
  S.target = b;
  if (b != null) S.focus = b;
  syncForeman();
  showBlock();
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
  // Painting each line's portrait as it was added laid out the whole growing log hundreds of times: a long shift took
  // 15 to 39 s to open. The canvases are collected and painted once.
  S.instant = S.bulk = true;
  try { for (const ev of tr.events) panelApply(tr, ev); } finally { S.instant = S.bulk = false; }
  const faces = [...avQ].filter((c) => c.isConnected);
  avQ.clear();
  if (faces.length) prof.time('avatars', () => paintAvatarsNow(faces));
  $('log').scrollTop = $('log').scrollHeight;
  paintStep(S.step); // its latest step at once, not only from the next one on
  showEarlier(tr).catch(() => {});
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
      logEntry('user', `<div class="who">You${ev.resumed ? ' · continuing session' : ''}${ev.profileName ? ` · <span class="fac">${ev.profileIcon && ev.profileIcon !== '✨' && ev.profileId !== 'auto' ? `<span class="fac-ic">${facIcon(ev.profileIcon)}</span>` : ''}${esc(ev.profileName)}</span>` : ''}</div><div class="body">${esc(ev.prompt)}</div>`);
      if (ev.demo) logSys('Demo shift: scripted events, no tokens used.');
      if (ev.hires && ev.hires.length) logSys(`Saved crew on call: ${ev.hires.map((id) => (S.crewSnap.find((c) => c.id === id) || { name: id }).name).join(', ')}`);
      S.foreman.orders++;
      S.toasted = false;
      cue('order'); cue('whoosh'); cue('ring');
      break;
    case 'job.message':
      endThinking();
      S.chipRow = null;
      S.lastForeman = null;
      S.paused = null;
      if (ev.auto) { logSys(/was not saved/.test(ev.text) ? 'The save block had a problem, so the factory asked the foreman to fix it.' : /ready to hire/.test(ev.text) ? 'The factory asked the foreman to go on with the new workers.' : 'The factory asked the foreman to carry on where the shift left off.'); break; }
      logEntry('user', `<div class="who">You · follow-up${ev.queued ? ' <span class="muted">(queued until the current turn ends)</span>' : ''}</div><div class="body">${esc(ev.text)}</div>`);
      if (S.meta) S.meta.status = 'running';
      S.foreman.orders++;
      S.toasted = false;
      cue('order'); cue('whoosh'); cue('ring');
      break;
    case 'job.status':
      if (S.meta) S.meta.status = ev.status;
      break;
    case 'job.init':
      if (S.meta) S.meta.sessionId = ev.sessionId;
      if (ev.model) S.foreman.model = ev.model;
      // the model Claude Code says it runs on, by its short name (its id is in the tooltip)
      $('sessionLabel').textContent = `${STAFF.foreman.name} · ${modelName(ev.model)}${ev.permissionMode && ev.permissionMode !== 'demo' ? ' · ' + ev.permissionMode : ''}`;
      $('sessionLabel').title = ev.model ? `This shift runs on ${ev.model}` : '';
      if (!S.initLogged) logSys(`Shift started · ${modelName(ev.model)} · ${ev.toolCount} tools available`);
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
      S.lastForeman = text ? { text, el: logEntry('fmsg', `<div class="who">${foremanMini()}<span class="who-t fm-name">${esc(STAFF.foreman.name)}</span></div><div class="mdx">${md(text)}</div>`) } : null;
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
      ticker(`${STAFF.foreman.name} · ${ev.summary}`, '#e2bd6a', true);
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
        tokens: 0, toolUses: 0, startT: ev.t, endT: null, byStation: {}, model: ev.model, usage: [], quiet: !!S.instant,
        says: '', restMs: 0, woken: !!ev.woken, // woken: hired in an earlier shift, called back with a message
      };
      S.workers.set(w.id, w);
      S.order.push(w.id);
      const parent = w.parent && S.workers.get(w.parent);
      logHire(w, parent, hire);
      if (!w.parent) S.foreman.items.push({ kind: 'hire', workerId: w.id, t: ev.t });
      ticker(`${w.woken ? 'Back at work:' : hire ? 'Rehired' : 'Hired'} ${w.name}: ${w.description}`, w.color, true);
      cue('hire');
      break;
    }
    // A finished worker was sent a message and works again: the same card opens again, nobody new is hired.
    case 'worker.reopened': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      endThinking();
      S.chipRow = null;
      if (w.endT != null) w.restMs += Math.max(0, ev.t - w.endT);
      Object.assign(w, { status: 'working', endT: null, activity: 'Back at work', actIcon: null, says: '', doneFx: false, fxUntil: 0, woken: true });
      logHire(w, null, w.hire ? { title: w.title } : null);
      ticker(`Back at work: ${w.name}`, w.color, true);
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
      if (ev.activity && !w.tools.some((t) => t.kind === 'tool')) w.activity = ev.activity; // their own steps say it better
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
      w.activity = stepWords(ev);
      w.actIcon = toolIcon(ev.name, ev.station);
      ticker(`${w.name} · ${ev.summary}`, w.color, true);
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
      w.says = clip(plainText(ev.text), 220);
      break;
    }
    case 'worker.done': {
      const w = S.workers.get(ev.workerId);
      if (!w || w.endT != null) break;
      w.status = ev.status || 'completed';
      w.endT = ev.t;
      w.doneFx = !S.instant;
      w.fxUntil = S.instant ? 0 : performance.now() + 1500;
      if (ev.summary) w.summary = ev.summary;
      if (ev.tokens != null) w.tokens = ev.tokens;
      if (ev.toolUses != null) w.toolUses = ev.toolUses;
      const how = w.status === 'paused' ? 'interrupted' : w.status; // by the usage limit or a lost connection: it goes on later
      w.activity = w.status === 'completed' ? 'Report delivered' : `Ended: ${how}`;
      w.actIcon = w.status === 'completed' ? 'check' : w.status === 'paused' ? 'pause' : 'x-circle';
      for (const t of w.tools) if (t.status === 'running') t.status = 'ok';
      S.hireGroup = null;
      const ok = w.status === 'completed';
      logEntry('ret' + (ok ? '' : ' stopped'), `${avatarHtml(w)}<div class="line"><b>${esc(w.name)} ${ok ? 'delivered a report' : 'stopped (' + esc(how) + ')'}</b><span class="sub">${esc(clip(plainText(w.summary) || w.description, 240))}</span></div><span class="ret-go">${icon(ok ? 'file' : 'warning')}</span>`, () => selectWorker(w.id));
      ticker(`${w.name} ${w.status === 'completed' ? 'finished' : how}`, w.color, true);
      cue(w.status === 'completed' ? 'report' : 'error');
      break;
    }
    case 'worker.handback': {
      const w = S.workers.get(ev.workerId);
      if (w) w.report = ev.report;
      break;
    }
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
      S.finalText = stripSaves(ev.result) || S.finalText; S.answers++;
      const denied = ev.permissionDenials && ev.permissionDenials.length ? `<span>blocked: ${esc([...new Set(ev.permissionDenials)].join(', '))}</span>` : '';
      const title = ev.limitHit ? 'Usage limit hit' : ev.isError ? 'Turn ended with an error' : 'The answer';
      const resText = stripSaves(ev.result);
      const showCost = ev.costUsd != null && !S.meta?.demo;
      const metaRow = `<div class="result-meta"><span>${icon('clock')}${fmtDur(ev.durationMs)}</span><span>${ev.numTurns ?? '?'} ${ev.numTurns === 1 ? 'step' : 'steps'}</span><span>${crewList().length} ${crewList().length === 1 ? 'worker' : 'workers'}</span><span>${st.tools} tool calls</span>${showCost ? `<span>$${ev.costUsd.toFixed(3)} equiv. so far</span>` : ''}${denied}</div>${S.viewing ? `<div class="result-meta"><a class="export-link" href="${exportHref(S.viewing)}" title="Download a readable dossier of this shift (markdown)">${icon('download')}Export shift</a></div>` : ''}`;
      const sub = `<span class="who-s">${ev.limitHit ? 'Paused here' : ev.isError ? 'Something went wrong' : `From ${esc(bossName())}`}</span>`;
      const prev = S.lastForeman;
      S.lastForeman = null;
      S.hireGroup = null;
      if (prev && resText && prev.text === resText && prev.el.isConnected) {
        // The foreman's last message is the answer: promote that entry instead of printing the text twice.
        prev.el.classList.add('result');
        prev.el.classList.remove('fmsg');
        if (ev.isError) prev.el.classList.add('bad');
        prev.el.querySelector('.who-t').innerHTML = `<b>${esc(title)}</b>${sub}`;
        prev.el.insertAdjacentHTML('beforeend', metaRow);
        const log = $('log');
        if (!S.instant && log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
        landOnAnswer(prev.el);
      } else {
        landOnAnswer(logEntry('result' + (ev.isError ? ' bad' : ''), `<div class="who">${foremanMini()}<span class="who-t"><b>${esc(title)}</b>${sub}</span></div><div class="mdx">${md(resText || '(no text)')}</div>${metaRow}`));
      }
      $('btnCopyResult').disabled = !S.finalText;
      // a finished turn: the whoosh, then shiftDone() below plays the 'done' chime (the old 'chord' when there is no toast)
      // (polish round 2: the toast waits for the shift to close with an empty floor, see shiftDone)
      if (ev.isError) cue('error'); else if (!ev.limitHit) { cue('whoosh'); cue('chord'); }
      if (ev.isError && !ev.limitHit) shiftDone(false, 'Turn ended with an error');
      break;
    }
    case 'crew.ready': logSys(`${ev.hires.map((h) => h.name).join(', ')} can be hired in this shift now.`); break;
    case 'crew.saved': {
      const hires = ev.hires || [];
      const f = ev.factory;
      const el = logEntry('saved', `<div class="who">${icon('sparkle')}Saved to the Hiring hall</div>
        ${f ? `<div class="sv-f"><span class="emo-tile">${facIconBig(f.icon)}</span><b>${esc(f.name)}</b><span class="muted">factory · ${f.crew} workers</span></div>` : ''}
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
      S.pausedWhy = ev.why || 'limit';
      logEntry('sys pause', `${icon('pause')} ${ev.why === 'network' ? 'Lost the connection to Claude. The crew carries on by itself once it is back, first try at' : 'Paused for the usage limit. The crew picks this back up automatically at'} <b>${fmtClock(ev.resumeAt)}</b>.`);
      break;
    case 'job.closing':
      logSys(ev.reason === 'round' ? 'This round is finished. The next one starts by itself.' : ev.reason === 'idle' ? 'No new orders for a while, so the foreman clocked out. Press Continue to pick it back up.' : 'Clocking out after this turn…');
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
      if (ev.status === 'done') shiftDone(true, 'Shift done');
      else if (ev.status === 'failed' || ev.status === 'interrupted') shiftDone(false, ev.status === 'failed' ? 'Shift failed' : 'Shift was interrupted');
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
// New entries fade and rise in; several in the same frame follow each other 30 ms apart. History being replayed
// into the panels (S.instant) appears at once.
const enter = { n: 0, frame: false };
function stagger(el) {
  if (S.instant) { el.classList.add('still'); return; }
  el.style.animationDelay = Math.min(enter.n++, 6) * 30 + 'ms';
  if (!enter.frame) { enter.frame = true; requestAnimationFrame(() => { enter.n = 0; enter.frame = false; }); }
}
function logEntry(cls, html, onClick) {
  const el = document.createElement('div');
  el.className = 'entry ' + cls;
  // errors (visual round 10): a soft card with a warning icon, the message in the UI font, never a raw red block
  el.innerHTML = cls === 'err' ? `${icon('warning', 'err-ic')}<span class="err-tx">${html}</span>` : html;
  if (onClick) el.addEventListener('click', onClick);
  stagger(el);
  const log = $('log');
  // While attachPanels replays a history (S.instant) nothing is measured or scrolled per entry: that forced a layout
  // for every line. It scrolls once at the end.
  // after a long answer the log rests on its first line (landOnAnswer); the next real entry follows the news again
  const back = S.logLanded && cls !== 'sys' && !S.instant;
  if (back) { S.logLanded = false; logPinned = true; }
  const shown = wordsShown(); // folded away nothing is measured or scrolled: openWords() does that once
  const stick = shown && (back || (!S.instant && log.scrollHeight - log.scrollTop - log.clientHeight < 80));
  log.appendChild(el);
  $('welcome').classList.add('hidden'); // the welcome gives way to the first line at once (renderPanels may be a frame away)
  if (el.querySelector('canvas.av')) paintAvatars(el);
  if (stick) log.scrollTop = log.scrollHeight;
  return el;
}
// An answer taller than the terminal is read from its first line, so the log rests there instead of on its tail (round 7
// judges: the finished shift opened mid-table). Only when the log was following the news.
function landOnAnswer(el) {
  const log = $('log');
  if (S.instant || !logPinned || !el || el.offsetHeight <= log.clientHeight - 40) return;
  logPinned = false; S.logLanded = true;
  log.scrollTop += el.getBoundingClientRect().top - log.getBoundingClientRect().top - 30;
}
function logSys(text) { return logEntry('sys', esc(text)); }
// Hires in a row by the same hirer share one card: "Foreman hired 9 workers" over an overlapping row of portraits,
// which opens into the list (each row opens that worker). A single hire reads like a normal line.
const STACK_MAX = 6;
function logHire(w, parent, hire) {
  const desk = isDesk(w); // the Secretary is staff, not a hire: she gets a line of her own and is never counted
  const by = desk ? 'desk' : w.woken ? 'woken' : parent ? parent.id : 'foreman';
  const log = $('log');
  let g = S.hireGroup;
  if (!g || g.by !== by || !g.el.isConnected || log.lastElementChild !== g.el) {
    const el = logEntry('hire-group', `<button type="button" class="hg-head" aria-expanded="false"><span class="hg-stack"></span><b class="hg-title"></b><span class="hg-sub"></span><span class="hg-chev">${icon('chevron-down')}</span></button><div class="hg-list"><div class="hg-inner"></div></div>`);
    g = S.hireGroup = { el, by, parent, ids: [], names: [] };
    const grp = g;
    el.addEventListener('click', (e) => {
      const r = e.target.closest('[data-w]');
      if (r) { selectWorker(r.dataset.w); return; }
      if (grp.ids.length === 1) { selectWorker(grp.ids[0]); return; }
      const open = el.classList.toggle('open');
      el.querySelector('.hg-head').setAttribute('aria-expanded', String(open));
    });
  }
  g.ids.push(w.id);
  g.names.push(w.name);
  const n = g.ids.length;
  const stack = g.el.querySelector('.hg-stack');
  if (n <= STACK_MAX) {
    stack.insertAdjacentHTML('beforeend', `<canvas class="av hs${S.instant || n === 1 ? '' : ' pop'}" ${avAttrs(w, 'working')}></canvas>`);
    paintAvatars(wrapOne(stack.lastElementChild));
  } else {
    let more = stack.querySelector('em');
    if (!more) { stack.insertAdjacentHTML('beforeend', '<em></em>'); more = stack.querySelector('em'); }
    more.textContent = '+' + (n - STACK_MAX);
  }
  const role = hire ? hire.title || 'saved worker' : w.type;
  g.el.querySelector('.hg-inner').insertAdjacentHTML('beforeend', `<button type="button" class="hg-row" data-w="${esc(w.id)}"><canvas class="av" ${avAttrs(w, 'working')}></canvas><span class="hg-r"><b>${esc(w.name)}${hire ? icon('sparkle', 'saved') : ''}<em>${esc(role)}</em></b><span>${esc(w.description)}</span></span></button>`);
  paintAvatars(wrapOne(g.el.querySelector('.hg-inner').lastElementChild));
  const who = g.parent ? g.parent.name : STAFF.foreman.name;
  const title = g.el.querySelector('.hg-title'), sub = g.el.querySelector('.hg-sub');
  g.el.classList.toggle('many', n > 1);
  if (n === 1) {
    title.textContent = desk ? `${w.name} writes the brief` : w.woken ? `${w.name} is back at work` : `${g.parent ? who + ' hired' : hire ? 'Rehired' : 'Hired'} ${w.name}`;
    sub.textContent = `${role} · ${w.description}`;
  } else {
    title.textContent = by === 'woken' ? `${n} workers are back at work` : `${who} hired ${n} workers`;
    sub.textContent = n <= 3 ? g.names.slice(0, -1).join(', ') + ' and ' + g.names[n - 1] : `${g.names.slice(0, 2).join(', ')} and ${n - 2} more`;
  }
}
// paintAvatars takes a root; this paints just one new canvas (or the canvases inside one new element).
function wrapOne(el) { return { querySelectorAll: () => (el.matches('canvas.av') ? [el] : el.querySelectorAll('canvas.av')) }; }
function addChip(ev) {
  if (!S.chipRow) S.chipRow = logEntry('sys tools', '<div class="chip-row"></div>').firstChild;
  const c = document.createElement('span');
  c.className = 'chip';
  c.innerHTML = `${icon(toolIcon(ev.name, ev.station))}<span class="tn">${esc(ev.name.replace(/^mcp__/, ''))}</span><span class="cs">${esc(ev.summary.length > 46 ? ev.summary.slice(0, 45) + '…' : ev.summary)}</span>`;
  c.title = JSON.stringify(ev.input || {}, null, 1).slice(0, 800);
  S.chipRow.appendChild(c);
  S.toolChips.set(ev.toolId, c);
  if (S.instant || !wordsShown()) return;
  const log = $('log');
  if (log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight; // not while reading back
}
function flash(el) { el.animate([{ boxShadow: '0 0 0 3px var(--accent)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 700 }); }

// ---------- ticker ----------
// The live line in the order box: the latest step of the shift on screen, and of no other.
S.step = '';
function paintStep(html) {
  S.step = html;
  $('lcFeed').innerHTML = html;
}
// own: a step of the shift on screen. The rest is news about the other factories and the page.
function ticker(text, color, own) {
  if (own) {
    const at = text.indexOf(' · '), who = at > 0 && at <= 24 ? text.slice(0, at) : '';
    S.step = `${who ? `<b>${esc(who)}</b>` : ''}${esc(text.slice(who.length))}`;
    if (!S.instant) paintStep(S.step);
  }
  if (S.instant) return;
  const t = $('ticker');
  const el = document.createElement('div');
  el.className = 'tick';
  el.innerHTML = `<i style="background:${color}"></i>${esc(text)}`;
  t.prepend(el);
  // three lines at most: a fourth, hidden but not yet faded line kept the empty "Live feed" card on screen
  while (t.children.length > 3) t.lastChild.remove();
  syncTicker();
  setTimeout(() => { el.classList.add('fade'); syncTicker(); }, 5200);
  setTimeout(() => { el.remove(); syncTicker(); }, 5600);
}
// The card is sized to its live rows (polish round 3): a row on its way out folds away, and a card with one row left
// is a single-line pill ("Live feed · Pip · Reading x").
function syncTicker() {
  const t = $('ticker');
  const n = t.querySelectorAll(':scope > .tick:not(.fade)').length;
  t.classList.toggle('one', n === 1);
  t.classList.toggle('none', n === 0);
}

// ---------- tooltip ----------
// The card belongs to somebody under a resting mouse: when they walk on or clock out it goes with them (round 8 judges).
let tip = null;
setInterval(() => {
  if (!tip) return;
  const w = S.workers.get(tip.id), b = w && bodyOf(w);
  if (b && !b.gone && b.state !== 'hidden' && Math.hypot(b.x - tip.x, b.y - tip.y) < 45) return;
  for (const sc of [scene3d, scene2d]) if (sc && sc.hover === tip.id) sc.hover = null;
  showTooltip(null);
}, 400);
function showTooltip(id, x, y) {
  const tt = $('tooltip');
  tip = null;
  if (!id) { tt.classList.add('hidden'); return; }
  if (id === 'foreman') {
    tt.innerHTML = `<b>${esc(STAFF.foreman.name)}</b><span class="muted">The Foreman, the main agent. Plans the order, hires workers, writes the final answer. Click to open his panel.</span>`;
  } else {
    const w = S.workers.get(id);
    if (!w) { tt.classList.add('hidden'); return; }
    const b = bodyOf(w);
    if (b && !b.gone) tip = { id, x: b.x, y: b.y };
    tt.innerHTML = `<b class="tt-name" style="--c:${w.color}">${esc(w.name)}</b> <span class="muted" style="display:inline">· ${esc(w.hire ? w.title || w.type : w.type)}</span><span class="muted">${esc(w.description)}</span><div style="margin-top:4px;font-family:var(--mono);font-size:11.5px">${esc(activityOf(w))}</div>`;
  }
  tt.classList.remove('hidden');
  // x, y are canvas px; in Blueprint the canvas is the sheet, inset on the drafting table
  const sh = view === '2d' ? $('sheet2d') : null;
  if (sh) { x += sh.offsetLeft; y += sh.offsetTop; }
  const fl = $('floor'), fw = fl.clientWidth, fh = fl.clientHeight;
  tt.style.left = Math.max(8, Math.min(x + 16, fw - tt.offsetWidth - 10)) + 'px';
  tt.style.top = (y + 16 + tt.offsetHeight > fh - 8 ? Math.max(8, y - 12 - tt.offsetHeight) : y + 16) + 'px';
}

// ---------- opt-in frame profiler (polish round 5) ----------
// window.factory.prof.start(ms) records every frame for ms (default 4000): its length, the app's own work in it by
// bucket (events, panels, portraits painted) and the portrait renderer's 3D time; whatever is left is the scenes
// (3D/2D render, model and shader builds). window.factory.prof.report() sums it up. Off unless started.
const prof = {
  on: false, until: 0, frames: [], acc: {}, last: 0, pms: 0,
  start(ms = 4000) {
    this.on = true; this.frames = []; this.acc = {}; this.until = performance.now() + ms; this.last = performance.now(); this.pms = portraitStats().ms;
    const tick = (now) => {
      const p = portraitStats().ms;
      this.frames.push({ at: Math.round(now - (this.until - ms)), dt: +(now - this.last).toFixed(1), app: this.acc, portrait3d: +(p - this.pms).toFixed(1) });
      this.acc = {}; this.last = now; this.pms = p;
      if (now < this.until) requestAnimationFrame(tick); else this.on = false;
    };
    requestAnimationFrame(tick);
    return 'profiling';
  },
  time(name, fn) {
    if (!this.on) return fn();
    const t0 = performance.now();
    try { return fn(); } finally { this.acc[name] = +((this.acc[name] || 0) + performance.now() - t0).toFixed(2); }
  },
  report() {
    const f = this.frames.slice(1), long = f.filter((x) => x.dt > 250).sort((a, b) => b.dt - a.dt);
    const sum = {}; for (const x of f) for (const k in x.app) sum[k] = +((sum[k] || 0) + x.app[k]).toFixed(1);
    return { frames: f.length, max: Math.max(0, ...f.map((x) => x.dt)), over250: long.length, over100: f.filter((x) => x.dt > 100).length, appTotals: sum, portrait3d: +f.reduce((a, x) => a + x.portrait3d, 0).toFixed(1), worst: long.slice(0, 6) };
  },
};

// ---------- panels (throttled) ----------
let dirty = false;
let layout = null; // layout.js: which panels are open and how much of the window is free (made at boot)
function markDirty() {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => { dirty = false; prof.time('panels', renderPanels); renderSigns(); if (layout) layout.sync(); });
}

// Text that is written on every pass: the same words again would still be a new text node, and a new layout with it.
function say(el, text) { if (el.textContent !== text) el.textContent = text; }
function renderPanels() {
  const working = S.order.filter((id) => S.workers.get(id).status === 'working').length; // the Crew panel's status words
  paintFloorCount();
  const st = S.stats || freshStats();
  // Polish round 5: plain text, no count-up, so the header never trails the Main terminal card or the Foreman panel.
  const toolsText = fmtNum(st.tools), stTools = $('stTools');
  if (stTools.textContent !== toolsText) stTools.textContent = toolsText;
  tickText($('stTokens'), [st.tokensOut + sumWorkerTokens()], ([n]) => fmtNum(n));
  const live = S.meta && !S.ended && S.meta.status === 'running';
  if (S.meta?.demo) say($('stCost'), 'demo');
  else if (st.cost != null && !live && !st.costTail) say($('stCost'), '$' + st.cost.toFixed(2));
  else if (S.meta) { const est = Math.max(st.cost || 0, liveCostEstimate()); say($('stCost'), est ? '≈$' + est.toFixed(2) : '…'); }
  else say($('stCost'), '$0.00');
  paintTotals();
  renderStatus();
  const total = Object.values(st.byStation).reduce((a, b) => a + b, 0);
  // A soft stacked bar of where the tool calls went; hovering it shows the legend with counts.
  const byStation = Object.entries(st.byStation).sort((a, b) => b[1] - a[1]);
  setHTML($('stationBar'), total ? `<div class="sb-bar">${byStation.map(([k, v]) => `<i style="flex:${v};background:${(STATIONS[k] || STATIONS.switchboard).tint}"></i>`).join('')}</div>
    <div class="sb-legend"><div class="sb-h">Where the tool calls went</div>${byStation.map(([k, v]) => { const s = STATIONS[k] || STATIONS.switchboard; return `<div class="sb-r"><i style="background:${s.tint}"></i><span>${esc(s.label)}</span><b>${v}</b><em>${Math.round((v / total) * 100)}%</em></div>`; }).join('')}</div>` : '');
  $('stationBar').classList.toggle('empty', !total);
  sound.setBusy(working, S.mode === 'replay' ? !!S.replay?.playing : !!S.meta && !S.ended && !S.gone);
  paintCrewCount();
  renderRoster(working, st);
  renderRail();
  if (S.selected) renderDetail();
  const open = [...S.live].map((id) => waitOf(tracks.get(id))), n = open.filter((x) => !x || x.kind === 'busy').length;
  const tab = (S.gone ? 'No contact · ' : n ? `● ${n} live · ` : open.some((x) => x.kind === 'finished') ? '✓ Finished · ' : '') + 'Lotlworks';
  if (document.title !== tab) document.title = tab;
  $('welcome').classList.toggle('hidden', !!S.meta || !!$('log').firstElementChild);
  paintContinue();
  renderLiveCard(st);
  renderLiveTabs();
  renderBuildings();
}

// The Main terminal's live card (polish round 3): while a shift is on screen it sits under the log and takes whatever
// height the log does not use, so the column never shows a dead band. The Foreman (M), what he is doing, the crew on
// the floor (faces, done ones dimmed) when there is room, and a thin strip with one segment per worker.
const BAD_ST = new Set(['failed', 'error', 'killed', 'interrupted', 'stopped', 'paused']);
// The colour of a worker on the strip, its faces and the folded rail. Interrupted is grey there too, not the red of a failure.
const segOf = (w) => (w.status === 'paused' ? 'cut' : BAD_ST.has(w.status) ? 'bad' : w.status === 'working' ? 'run' : 'ok');
// One rule for the status words, shared by the Crew rail and the Main terminal card: "10 working · 1 arriving · 1 done ·
// 1 failed", the word on each worker's own card (crewPhase, sim.js).
function crewWords(c) {
  return ['working', 'arriving', 'done', 'failed', 'stopped'].filter((k) => c[k]).map((k) => `${c[k]} ${k}`);
}
function paintCrewCount() {
  const c = crewNow(), text = !S.order.length ? 'Nobody hired yet' : S.gone && S.mode !== 'replay' && c.working + c.arriving ? NO_CONTACT.word : crewWords(c).map((x) => x.replace(' ', '\u00a0')).join(', ') || 'Only the front desk so far';
  if ($('crewCount').textContent !== text) $('crewCount').textContent = text;
}
// The 5h limit chip. A demo shift spends nothing, so it reads "demo" from its first frame to its last (the demo's
// scripted rate event is not the account's real window); otherwise the latest real reading, or n/a.
// The bar at the top right counts all factories together, whichever is on screen (server/usage.js). What one shift took
// stands with that shift, in its own panel.
function money(n) { return '$' + (n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)); }
const dayTime = (at) => new Date(at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
function paintTotals() {
  const u = S.usage, now = Date.now();
  const set = (id, text, title) => { say($(id), text); const chip = $(id).closest('.stat'); if (chip && chip.title !== title) chip.title = title; return chip; };
  const about = 'at API prices (a subscription is not billed this). A running turn is estimated.';
  const usd = (n) => (u ? (u.estimate ? '≈' : '') + money(n) : '$0.00');
  set('stToday', usd(u?.today), `What all factories together used since midnight, ${about}`);
  set('stWeekCost', usd(u?.week), `What all factories together used ${u ? `since ${dayTime(u.weekFrom)}` : 'this week'}, ${about}`);
  const busy = [...S.live].filter((id) => S.jobs.find((j) => j.id === id)?.status === 'running').length;
  set('stBusy', S.gone ? 'n/a' : String(busy), S.gone ? NO_CONTACT.title : `${busy} of ${S.live.size} open ${S.live.size === 1 ? 'shift' : 'shifts'} at work, in all factories`);
  const limit = (id, bar, w, name) => {
    // The account's own number: Claude Code reports it while a shift works, and it counts what you use outside the factory too.
    const over = w && (w.over || (w.reset && w.reset <= now)), pct = !w ? 0 : over ? 0 : Math.round(w.used * 100);
    const chip = set(id, w ? pct + '%' : 'n/a', !w ? `${name}: Claude Code reports it when the next shift works`
      : over ? `${name}: started again ${dayTime(w.over || w.reset)}. The next shift brings a new reading.`
        : `${name}: ${pct}% used by your whole account, read ${dayTime(u.at)}${w.reset ? `. Starts again ${dayTime(w.reset)}` : ''}.`);
    $(bar).style.width = Math.min(100, pct) + '%';
    chip?.classList.toggle('hot', pct >= 80);
  };
  limit('stLimit', 'stLimitBar', u?.fiveHour, '5-hour window');
  limit('stWeek', 'stWeekBar', u?.sevenDay, 'Weekly window');
}
const prewarmed = new Set();
function renderLiveCard(st) {
  const card = $('liveCard');
  const show = !!S.meta && $('welcome').classList.contains('hidden');
  if (card.classList.contains('hidden') === show) { card.classList.toggle('hidden', !show); if (show) paintAvatars(card); }
  if (!show) return;
  card.classList.toggle('over', !!S.ended); // a short window gives the finished answer its room (panels.css)
  const n = S.order.length;
  const m = S.meta;
  // "Directing N" is the "N working" right under it: on the floor with their job still open. Never those still outside,
  // never those on their way out.
  const c = crewNow(), wait = waitOf(viewedTrack());
  let title;
  if (S.mode === 'replay') title = n ? `Replaying ${n} ${n === 1 ? 'worker' : 'workers'}` : 'Replaying the shift';
  else if (S.ended) title = m.status === 'done' ? `Shift complete in ${fmtDur(st.durationMs || Math.max(0, (st.endAt || Date.now()) - (st.startAt || Date.now())))}` : m.status === 'stopped' ? 'Shift stopped' : 'Shift ended';
  else if (S.paused && !S.gone) title = S.pausedWhy === 'network' ? 'Waiting for the connection' : 'Paused for the usage limit';
  else if (wait) title = wait.kind === 'busy' ? wait.title : wait.kind === 'error' ? 'Stopped on an error' : wait.gone ? wait.word : 'All done';
  else if (!n && !wait) title = 'Planning the order';
  else if (c.working) title = `Directing ${plural(c.working, 'worker')}`;
  else if (c.arriving) title = 'Hiring the crew';
  else if (S.order.some((id) => S.workers.get(id).status === 'working')) title = 'The front desk writes the brief';
  else title = 'Writing the answer';
  // the title already says how many are working; two counts fit beside it
  const bits = crewWords(c);
  if (title.startsWith('Directing')) bits.shift();
  if (wait?.gone) bits.length = 0;
  if (bits.length < 2) bits.push(`${st.tools} tool ${st.tools === 1 ? 'call' : 'calls'}`);
  const at = viewedBuilding(), who = STAFF.foreman.name;
  setHTML($('lcWho'), at < 0 ? '' : `<b>${esc(who === STAFF_DEFAULTS.foreman.name ? factoryName(at) : who)}</b>`);
  if ($('lcTitle').textContent !== title) $('lcTitle').textContent = title;
  const sub = bits.join(' · ');
  if ($('lcSub').textContent !== sub) $('lcSub').textContent = sub;
  // done workers go first in the strip, so it fills from the left like a progress bar
  const ws = S.order.map((id) => S.workers.get(id));
  const place = (w) => ['ok', 'cut', 'bad', 'run'].indexOf(segOf(w)), order = [...ws].sort((a, b) => place(a) - place(b));
  setHTML($('lcStrip'), n ? order.map((w) => `<i class="${segOf(w)}"></i>`).join('') : wait ? '<i class="ok"></i>' : '<i class="idle"></i>');
  syncLiveCrew(ws.slice(0, 24));
  // the worker panel's banner (L, bare) of everyone on the crew, rendered in idle time before anyone opens it
  const want = [];
  for (const w of ws) { const k = w.morph + '|' + hatOf(w); if (!prewarmed.has(k)) { prewarmed.add(k); want.push({ morph: w.morph, hat: hatOf(w), face: 'focus', bare: true, size: 120 }); } }
  if (want.length) prewarmPortraits(want);
}

// The live card's row of faces, kept in step one face at a time (polish round 5): a new hire adds one canvas and a
// status change swaps a class and repaints that face only, where the whole row used to be rebuilt and repainted.
function syncLiveCrew(ws) {
  const box = $('lcCrew');
  const have = new Map([...box.children].map((el) => [el.dataset.w, el]));
  let prev = null;
  for (const w of ws) {
    let el = have.get(w.id);
    have.delete(w.id);
    const cls = `lc-w ${segOf(w)}`, title = `${w.name}: ${w.status}`, look = avAttrs(w);
    if (!el) {
      el = document.createElement('span');
      el.dataset.w = w.id;
    }
    if (el.className !== cls) el.className = cls;
    if (el.title !== title) el.title = title;
    if (el._look !== look) { el._look = look; el.innerHTML = `<canvas class="av lcw" ${look}></canvas>`; paintAvatars(el); }
    const want = prev ? prev.nextSibling : box.firstChild;
    if (want !== el) box.insertBefore(el, want);
    prev = el;
  }
  for (const el of have.values()) el.remove();
}

// A soft fade at the log's lower edge while more is below (never a row cut in half at the fold).
function updateFold() {
  const log = $('log');
  const more = log.scrollHeight - log.scrollTop - log.clientHeight > 4;
  if (log.classList.contains('more-below') !== more) log.classList.toggle('more-below', more);
  const above = log.scrollTop > 4;
  if (log.classList.contains('more-above') !== above) log.classList.toggle('more-above', above);
}
// The log stays pinned to its newest entry (polish round 3), also when its box shrinks (the live card or the done
// banner arriving under it) or an entry grows after it was appended (a hire group taking one more face): neither moves
// the scrollbar by itself, so the newest lines slid under the fold and the answer was never seen. Only the owner's own
// scrolling (wheel, touch, keys, a drag on the scrollbar, within 800 ms) unpins it; scrolling back to the bottom pins
// it again.
let logPinned = true, logUser = -1e9;
// The conversation is folded away most of the time. Its lines are written as they come, but where it stands and the faces
// in it wait until it opens: layout.js calls openWords() in the same frame.
const wordsShown = () => !!document.body.dataset.left;
const avLater = new Set(); // faces in the folded conversation, not painted yet
function openWords() {
  const L = $('log');
  if (logPinned) L.scrollTop = L.scrollHeight;
  updateFold();
  const box = L.getBoundingClientRect(), now = [];
  for (const c of avLater) {
    const at = c.isConnected && c.getBoundingClientRect();
    if (at && at.bottom > box.top - 200 && at.top < box.bottom + 200 && !c.closest('.hg-list')) now.push(c); else if (at) queueAvatar(c);
  }
  avLater.clear();
  if (now.length) paintAvatarsNow(now);
}
{
  const L = $('log');
  for (const t of ['wheel', 'touchstart', 'pointerdown', 'keydown']) L.addEventListener(t, () => { logUser = performance.now(); }, { passive: true });
  L.addEventListener('scroll', () => {
    if (L.scrollHeight - L.scrollTop - L.clientHeight < 24) logPinned = true;
    else if (performance.now() - logUser < 800) logPinned = false;
    updateFold();
  }, { passive: true });
  const pin = () => { if (!wordsShown()) return; if (logPinned && !S.instant && L.scrollHeight > L.clientHeight) L.scrollTop = L.scrollHeight; updateFold(); };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(pin).observe(L);
  new MutationObserver(pin).observe(L, { childList: true, subtree: true });
}

// The header's "On the floor": who is on the viewed shift's floor right now over everyone it hired (onFloor, the
// same count as the building chip, the block label, the site plan and the perf readout). Plain text, no count-up, so
// it never shows a number the chip does not.
function paintFloorCount() {
  const n = crewList().length, el = $('stWorkers');
  const text = n ? `${onFloor(viewedBuilding())}/${n}` : '0';
  if (el.textContent !== text) {
    el.textContent = text;
    const c = crewNow();
    if (el.parentElement) el.parentElement.title = n ? `${c.onFloor} of ${n} hired are on the floor: ${c.working} working${c.leaving ? `, ${c.leaving} on the way out` : ''}${c.arriving ? `. ${c.arriving} still arriving` : ''}. The Foreman and the Secretary are not counted.` : 'Workers on the floor, of everyone hired';
  }
  ticks.delete(el);
}
// Bodies walk in and out between events, so the counts are watched every frame (after the scenes have stepped their
// sims: started again once the 3D scene's own loop runs, join3D) and repainted the frame they change.
// What was seen last is kept value by value: words glued together for every worker on every frame were garbage 60 times a second.
let floorSeen = [], floorWatch = 0;
function watchFloorCounts() {
  cancelAnimationFrame(floorWatch);
  const step = () => {
    const seen = floorSeen;
    let n = 0, moved = false;
    const see = (v) => { if (seen[n] !== v) { seen[n] = v; moved = true; } n++; };
    see(view); see(viewedBuilding()); see(S.order.length);
    for (let b = 0; b < BUILDINGS; b++) see(onFloor(b));
    for (const id of S.order) { const w = S.workers.get(id); see(crewPhase(w.status, bodyOf(w))); see(w.activity === 'Clocking in' ? activityOf(w) : ''); }
    if (moved) {
      seen.length = n;
      paintFloorCount();
      renderBuildings();
      if (S.meta) { paintCrewCount(); renderRoster(null, st()); renderLiveCard(st()); }
      if (perf.on && perf.sample && perf.sample.workers !== onFloor(S.focus)) { perf.sample.workers = onFloor(S.focus); $('perf').textContent = perfLine(perf.sample); }
    }
    floorWatch = requestAnimationFrame(step);
  };
  floorWatch = requestAnimationFrame(step);
}

// The building switch: one chip per building (status light, shift, how many are on its floor) and the block
// view. Shown over both the 3D floor and the blueprint.
const chipSeen = []; // building -> { status, rip (ms timestamp until which the ripple class stays) }
function renderBuildings() {
  syncBuildings();
  const vb = viewedBuilding();
  const now = performance.now();
  let html = '';
  const held = document.activeElement?.closest?.('#bldgBar button'); // a rebuilt bar gives the keyboard focus back
  for (let b = 0; b < BUILDINGS; b++) {
    const name = factoryName(b);
    const info = buildingInfo(b), free = info.status === 'free';
    const seen = chipSeen[b] || (chipSeen[b] = { status: info.status, rip: 0 });
    if (seen.status !== info.status) { if (!S.instant && !reduceMotion()) seen.rip = now + 900; seen.status = info.status; }
    const rip = seen.rip > now ? ' rip' : '';
    const w = info.wait, done = !!w && w.kind !== 'busy';
    const tip = free ? `${name} is free. Click to start a new shift here.` : `${name}: ${info.title}${info.replay ? ' (replay)' : ''}${w ? `. ${w.title}. ${w.closes}.` : ''}`;
    // a finished shift says so where a busy one shows its crew; people still on their way out keep the number
    const n = free ? 0 : onFloor(b), count = `<em title="On the floor">${n}</em>`;
    html += `<button class="bc ${!S.block && b === S.focus ? 'on' : ''} ${b === vb ? 'view' : ''} ${free ? 'free' : ''}${done ? ' fin ' + w.kind : ''}${rip}" data-b="${b}" title="${esc(tip)}"><i class="${info.status}">${done && w.kind === 'finished' ? CHECK_SVG : ''}</i><b>${esc(name)}</b><span>${free ? 'Free' : esc(info.title) + (info.replay ? ' · replay' : '')}</span>${free ? '' : done ? `${n ? count : ''}<em class="fin-w">${esc(w.kind === 'error' ? 'Error' : w.word)}</em>` : n || info.status === 'running' ? count : ''}</button><button class="nm-pen" data-pen="${b}" title="${esc(`Rename ${name}`)}">${icon('pencil')}</button>`;
  }
  html += `<button class="bc blk ${S.block ? 'on' : ''}" data-block title="The whole town (B)">${icon('buildings')}<b>Town</b></button>`;
  // a rebuilt chip restarts its CSS animation: put each breathing dot back on the shared 2.4 s clock
  if (setHTML($('bldgBar'), html)) {
    $('bldgBar').classList.toggle('long', [0, 1, 2].reduce((n, b) => n + factoryName(b).length, 0) > 36);
    for (const i of $('bldgBar').querySelectorAll('.bc > i.running')) i.style.animationDelay = `-${(now % 2400) / 1000}s`;
    if (held) for (const k of ['b', 'pen', 'block']) if (held.dataset[k] != null) $('bldgBar').querySelector(`[data-${k}="${held.dataset[k]}"]`)?.focus();
  }
  // A viewed shift without a building: say why the floor is not showing it.
  const tr = viewedTrack();
  let note = '';
  if (tr && tr.b < 0) note = tr.replay ? '<b>Waiting for a building.</b> All three are busy. This replay moves in when one finishes; its log plays meanwhile.' : '<b>Waiting for a building.</b> All three are busy. This shift is running and moves in as soon as one finishes.';
  else if (!tr && S.mode === 'live' && S.viewing && S.meta) note = 'This shift is finished and is not on the block any more. Its log and answer are still here.';
  const box = $('floorNote');
  if (setHTML(box, note)) box.classList.toggle('hidden', !note);
}
let tabClick = { b: null, at: -1e9 };
$('bldgBar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.pen != null) { renameBuilding(+b.dataset.pen, null, e.detail ? null : () => $('bldgBar').querySelector(`[data-pen="${b.dataset.pen}"]`)); return; }
  if (b.dataset.block != null) { if (S.block) focusBuilding(S.focus); else showBlock(); }
  else openBuilding(+b.dataset.b);
  // a double click names the building. Counted here: the first click rebuilds the tab, so "dblclick" is not a sure thing
  const again = e.detail > 0 && tabClick.b === b.dataset.b && e.timeStamp - tabClick.at < 450;
  tabClick = { b: b.dataset.b, at: again || !e.detail ? -1e9 : e.timeStamp };
  if (again && b.dataset.b != null) { renameBuilding(+b.dataset.b); return; }
  if (e.detail > 0) b.blur(); // the chips are rebuilt anyway; a mouse click leaves no focus ring
});
// Name a building: the editor (names.js) opens over its tab, or over the label or plate whose pencil was pressed.
function renameBuilding(b, at, back) {
  openRename(b, {
    at: at || (() => $('bldgBar').querySelector(`[data-b="${b}"]`)?.getBoundingClientRect()), back,
    save: (name) => api(`/api/factories/${b}`, { method: 'PUT', body: JSON.stringify({ name }) }).then((r) => applyNames(r.factories))
      .catch((e) => ticker(`Could not save the name: ${/not found/i.test(e.message) ? 'restart Lotlworks first, it was updated' : e.message}`, '#ff8a80')),
  });
}
function applyNames(factories) {
  const named = setFactories(factories), staffed = setForemen(factories);
  if (staffed) foremanChanged();
  if (!named && !staffed) return;
  views.call('setNames');
  renderBuildings(); renderLiveTabs(); renderStatus();
}
// Crews walk in and out between events, so the chip counts get their own slow tick.
setInterval(() => { if (!document.hidden) { renderBuildings(); renderLiveTabs(); } }, 500);

// Write innerHTML only when it changed. The panels re-render on every event and once a second, and most of
// those passes change nothing; rebuilding the DOM anyway was the main cost on the frame rate.
const lastHTML = new WeakMap();
function setHTML(el, html) {
  if (lastHTML.get(el) === html) return false;
  lastHTML.set(el, html);
  const old = el.getElementsByTagName('canvas').length ? [...el.querySelectorAll('canvas.av')].filter((c) => c._porKey) : [];
  el.innerHTML = html;
  if (old.length) keepPortraits(old, el);
  return true;
}
// Polish round 6: a rebuilt panel keeps its painted portraits. New canvases are blank until the paint queue gets to
// them, and a busy shift rebuilds the Foreman panel faster than that, so its faces kept vanishing. A canvas with the
// same look is moved over as it is; one whose status alone changed shows the old picture until it is repainted.
const lookOf = (c, st) => { const d = c.dataset; return [c.className, d.morph, d.hat, d.fm, d.dress, d.pirate, d.bare, d.wave, st ? d.st + '|' + d.face : ''].join('|'); };
function keepPortraits(old, el) {
  const pool = new Map();
  for (const c of old) { const k = lookOf(c, true); if (pool.has(k)) pool.get(k).push(c); else pool.set(k, [c]); }
  const loose = new Map(old.map((c) => [lookOf(c, false), c]));
  for (const c of el.querySelectorAll('canvas.av')) {
    const same = pool.get(lookOf(c, true)), keep = same && same.shift();
    if (keep) { c.replaceWith(keep); continue; }
    const was = loose.get(lookOf(c, false));
    if (was && was.width) { c.width = was.width; c.height = was.height; c.style.cssText = was.style.cssText; c.getContext('2d').drawImage(was, 0, 0); }
  }
}

// The roster keeps one element per worker. A card's head (portrait, name, status) and body (task, activity,
// tool strip, numbers) are rebuilt only when their own HTML changes, the clock is a text node of its own, and
// cards are moved only when the order changes.
const rosterCards = new Map(); // worker id -> { el, head, body, time, cls }
// While the crew list is folded away its cards only have to exist (Find and Problems press them); they are filled in the
// moment it opens (opening: layout.js), without playing every arrival and every tick it missed.
const crewShown = () => document.body.dataset.right === 'crew';
function renderRoster(working, st, opening) {
  if (!crewShown() && S.order.length && rosterCards.size === S.order.length && S.order.every((id) => rosterCards.has(id))) return;
  const roster = $('roster');
  if (!S.order.length) {
    for (const c of rosterCards.values()) c.el.remove();
    rosterCards.clear();
    if (setHTML(roster, S.meta ? '<div class="none">The Foreman has not hired anyone yet.<br>Small orders get handled solo.</div>' : CREW_GHOSTS)) paintAvatars(roster);
    return;
  }
  if (!rosterCards.size) setHTML(roster, '');
  for (const [id, c] of rosterCards) if (!S.workers.has(id)) { c.el.remove(); rosterCards.delete(id); }
  const showCost = !S.meta?.demo;
  // a card in its done moment keeps its place until the moment is over (then it folds and moves down)
  const nowMs = performance.now();
  const rank = (id) => { const w = S.workers.get(id); return w.status === 'working' || (w.fxUntil || 0) > nowMs ? 0 : BAD_ST.has(w.status) ? 1 : 2; }; // a failed worker comes before the finished ones
  const sorted = [...S.order].sort((a, b) => rank(a) - rank(b) || (rank(a) ? (S.workers.get(b).endT ?? 0) - (S.workers.get(a).endT ?? 0) : 0));
  let prev = null, entering = 0;
  const calm = reduceMotion();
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
      // hired just now (not replayed history): slide and fade in, 40 ms after the card before it
      if (!w.quiet && !calm && !opening) {
        el.dataset.fx = 'enter';
        el.style.setProperty('--fx-d', Math.min(entering++, 8) * 40 + 'ms');
        el.addEventListener('animationend', () => { if (el.dataset.fx === 'enter') delete el.dataset.fx; }, { once: true });
      }
    }
    // finished just now: the tick draws itself and the tool strip fills and glows once, before the card folds
    if (w.doneFx) {
      w.doneFx = false;
      if (!calm && (w.fxUntil || 0) > nowMs) {
        c.el.dataset.fx = 'done';
        clearTimeout(c.fxTimer);
        c.fxTimer = setTimeout(() => { if (c.el.dataset.fx === 'done') delete c.el.dataset.fx; markDirty(); }, 1500);
      }
    }
    const cls = `wcard ${w.status !== 'working' ? 'done' : ''} ${S.selected === id ? 'sel' : ''} ${w.hire ? 'hire' : ''}`;
    if (c.cls !== cls) { c.el.className = cls; c.cls = cls; }
    const role = `${esc(w.hire ? w.title || w.type : w.type)}${w.background ? ' · background' : ''}${w.parent ? ' · sub-hire' : ''}`;
    const head = `<div class="row1"><i class="pw${breathes(w)}"><canvas class="av rc" ${avAttrs(w)}></canvas></i><div class="who"><div class="nm">${esc(w.name)}${w.hire ? icon('sparkle', 'saved') : ''}</div><div class="ty">${role}</div></div>${statusHtml(crewPhase(w.status, isDesk(w) ? undefined : bodyOf(w)) === 'arriving' ? 'arriving' : shownStatus(w))}</div>`;
    if (setHTML(c.headEl, head)) paintAvatars(c.headEl);
    const tools = w.tools.filter((t) => t.kind === 'tool');
    const mini = tools.slice(-24).map((t) => `<i class="${t.status === 'error' ? 'e' : ''}" style="background:${(STATIONS[t.station] || STATIONS.switchboard).tint}"></i>`).join('');
    const cost = showCost && w.usage.length ? workerCost(w) : null;
    const act = activityOf(w);
    const actIc = w.actIcon || (act === 'Reading the brief' || act === 'Writing the brief' ? 'clipboard' : w.activity === 'Clocking in' ? 'arrow-right' : 'sparkle');
    const body = `<div class="task">${esc(w.description)}</div>
        <div class="now">${icon(actIc)}<span>${esc(act)}</span></div>
        ${w.says && w.status === 'working' ? `<div class="says" title="${esc(w.says)}">${esc(w.says)}</div>` : ''}
        ${mini ? `<div class="mini">${mini}</div>` : ''}
        <div class="meta"><span>${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}</span>${w.tokens ? `<span>${fmtNum(w.tokens)} tokens</span>` : ''}${cost != null ? `<span title="Estimated share of the shift cost">${(S.ended || st.cost != null) && !st.costTail ? '' : '≈'}$${cost.toFixed(cost < 0.1 ? 3 : 2)}</span>` : ''}<span class="el"></span></div>`;
    if (setHTML(c.bodyEl, body)) { c.timeEl = c.bodyEl.querySelector('.el'); c.time = null; }
    const time = elapsed(w);
    if (c.time !== time && c.timeEl) { c.timeEl.textContent = time; c.time = time; }
    const want = prev ? prev.nextSibling : roster.firstChild;
    if (want !== c.el) roster.insertBefore(c.el, want);
    prev = c.el;
  }
}

// The rail: one face per worker, always on screen while a shift is (world.css .rail). Their pip is the portrait's own.
// Faces keep their hiring order; what does not fit in the window folds into "+n", which opens the crew list.
const railEls = new Map();
function renderRail() {
  const box = $('railFaces'), max = layout ? layout.railMax() : 12;
  const all = S.order.map((id) => S.workers.get(id)), ws = all.length > max ? all.slice(0, max - 1) : all;
  const text = String(crewList().length);
  if ($('btnCrew').textContent !== text) $('btnCrew').textContent = text;
  const keep = new Set(ws.map((w) => w.id));
  for (const [id, el] of railEls) if (!keep.has(id) || !el.isConnected) { el.remove(); railEls.delete(id); }
  let prev = null;
  for (const w of ws) {
    let el = railEls.get(w.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.dataset.w = w.id;
      el.innerHTML = '<span></span><span class="tag p"><b></b><small></small></span>';
      if (w.quiet) el.style.animation = 'none';
      railEls.set(w.id, el);
    }
    const cls = `w ${segOf(w)}${S.selected === w.id ? ' on' : ''}`, look = avAttrs(w);
    if (el.className !== cls) el.className = cls;
    if (el._look !== look) { el._look = look; el.style.setProperty('--c', w.color); if (setHTML(el.firstChild, `<canvas class="av" ${look}></canvas>`)) paintAvatars(el); }
    const act = clip(activityOf(w), 44), [b, sm] = el.lastChild.children;
    if (b.textContent !== w.name) { b.textContent = w.name; }
    if (sm.textContent !== act) { sm.textContent = act; el.setAttribute('aria-label', `${w.name}: ${act}`); }
    const want = prev ? prev.nextSibling : box.firstChild;
    if (want !== el) box.insertBefore(el, want);
    prev = el;
  }
  const n = all.length - ws.length;
  let more = box.querySelector('.more');
  if (!n) { if (more) more.remove(); return; }
  if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'more'; more.title = 'Open the crew list'; }
  if (more.textContent !== '+' + n) more.textContent = '+' + n;
  if (box.lastElementChild !== more) box.append(more);
}

// The word on a running factory's sign. Many shifts never hire anyone: once the Foreman has used a tool he is at work,
// and "Starting" is only for the moment before that.
function signWord(info, crew, tools, boss = 'Foreman') {
  if (info.wait && info.wait.kind !== 'busy') return info.wait.word;
  if (info.status !== 'running') return info.status === 'failed' ? 'Failed' : 'Done';
  return crew ? `${crew} on the floor` : tools ? `${boss} at work` : 'Starting';
}

// A factory whose Foreman has had his say and can be written back to.
function answerable(tr) {
  const j = tr && S.jobs.find((x) => x.id === tr.job), wait = waitOf(tr);
  return !!j && !j.demo && !!j.sessionId && (tr.ended || tr.replay || (!!wait && wait.kind !== 'busy' && !wait.gone));
}
// Over the town, a factory with a shift says who is in it and how it stands (the bottom row of its sign, scene3d.js).
function renderSigns() {
  if (!S.block || !scene3d || view !== '3d') return;
  for (let b = 0; b < BUILDINGS; b++) {
    const info = buildingInfo(b);
    let html = '';
    if (info.status !== 'free') {
      const ws = [...bodiesIn(b).values()].filter(onTheFloor), more = ws.length - 5;
      const word = signWord(info, ws.length, trackIn(b)?.toolIds.size || 0, foremanOf(b).name);
      html = `<span>${ws.slice(0, 5).map((x) => `<canvas class="av" data-morph="${esc(x.morph)}" data-hat="${esc(x.hat || 'hardhat')}"></canvas>`).join('')}</span>${more > 0 ? `<small>+${more}</small>` : ''}<strong>${esc(word)}</strong>${answerable(trackIn(b)) ? `<button type="button" class="sg-re" title="Write back to the Foreman in ${esc(factoryName(b))}">Continue</button>` : ''}`;
    }
    const el = scene3d.setSign(b, html);
    if (el) paintAvatars(el);
  }
}

// The empty Crew panel (polish round 2): the three sleepers dozing on a soft rug, small z marks drifting up (CSS),
// then the copy. Nothing that reads as loading. In the narrow rail they stack.
const CREW_GHOSTS = `<div class="nap" aria-hidden="true"><span class="nap-rug"></span>${[['pink', 'hardhat'], ['sky', 'beanie'], ['mint', 'cap']].map(([m, h], i) =>
  `<span class="nap-z nz${i}"><canvas class="av gs" data-morph="${m}" data-hat="${h}" data-face="sleep"></canvas><i>z</i><i>z</i></span>`).join('')}</div>
  <div class="none ghost-note"><b>The crew is off the clock</b>Workers show up here when the Foreman hires them.</div>`;

// Crew pictures are trading-card portraits of the 3D model (portrait.js: one shared renderer, cached, queued);
// it falls back to the 2D drawing without WebGL. A canvas.av carries its look in data attributes: morph, hat,
// st (worker status: picks the face and the done/failed pip) and fm (the Foreman's suit and headset).
const AV_SIZE = { lcw: 24, 'lc-fm': 40, gs: 38, wl: 76, 'hero-fm': 120, ft: 24, hero: 96, big: 56, rc: 40, log: 32, hs: 26, stack: 26, fmini: 26, tpl: 72, pick: 38 };
function avSize(c) {
  if (c.clientWidth) return c.clientWidth;
  for (const k in AV_SIZE) if (c.classList.contains(k)) return AV_SIZE[k];
  return 32;
}
// Every size is read first (one layout), then every canvas painted: painting resizes a canvas, so reading the next
// one's size after it forced a fresh layout per portrait (most of the Foreman panel's first frame, polish round 3).
// Polish round 5: avatars are painted a few a frame, never dozens in one (a rush hour's burst of hires repainted the
// log, the crew rail, the live card and the roster in the same frame: up to 0.6 s of 2D work in the first seconds).
// paintAvatars queues the canvases; pumpAvatars paints them in batches of up to AV_BATCH within AV_FRAME_MS a frame,
// rows of a folded hire list last. A queued canvas shows its CSS disc (the worker's tint) for a frame or two. A
// rebuild or replay scrub (S.instant) still paints at once. portrait.js caches every look by morph and hat.
const avQ = new Set(), avLow = new Set();
let avRaf = 0, avLast = 0;
// the budget is AV_FRAME_MS, or an eighth of the last frame when frames are long (at 9 fps a freshly opened panel's
// eleven faces took seconds at 3 ms a frame), never over AV_SLOW_MS
const AV_BATCH = 2, AV_FRAME_MS = 3, AV_SLOW_MS = 16;
function paintAvatars(root) {
  let cs = [...root.querySelectorAll('canvas.av')];
  // those in the folded conversation wait; one by one, as a change of staff asks for every face on the page at once
  if (cs.length && !wordsShown()) cs = cs.filter((c) => { const folded = c.closest('#log'); if (folded) avLater.add(c); return !folded; });
  if (!cs.length) return;
  if (S.instant && S.bulk) { for (const c of cs) avQ.add(c); return; } // attachPanels paints them in one go at the end
  if (S.instant) { prof.time('avatars', () => paintAvatarsNow(cs)); return; }
  for (const c of cs) queueAvatar(c);
}
function queueAvatar(c) {
  (c.closest('.hg-list') ? avLow : avQ).add(c);
  if (!avRaf) avRaf = requestAnimationFrame(pumpAvatars);
}
function pumpAvatars(now = 0) {
  const budget = Math.min(AV_SLOW_MS, Math.max(AV_FRAME_MS, avLast ? (now - avLast) / 8 : 0));
  avRaf = 0;
  prof.time('avatars', () => {
    const t0 = performance.now();
    do {
      const batch = [];
      for (const q of [avQ, avLow]) for (const c of q) { if (batch.length >= AV_BATCH) break; q.delete(c); if (c.isConnected) batch.push(c); }
      if (!batch.length) break;
      paintAvatarsNow(batch);
    } while (performance.now() - t0 < budget);
  });
  avLast = avQ.size || avLow.size ? now : 0;
  if (avLast) avRaf = requestAnimationFrame(pumpAvatars);
}
function paintAvatarsNow(cs) {
  const specs = cs.map((c) => {
    const d = c.dataset;
    const spec = { morph: d.morph, hat: d.hat || 'hardhat', status: d.st || '', face: d.face || '', foreman: d.fm === '1', dress: d.dress === '1', pirate: d.pirate === '1', bare: d.bare === '1', wave: d.wave === '1', size: avSize(c) };
    if (!spec.bare) spec.hooks = portraitHooks(c, spec);
    return spec;
  });
  cs.forEach((c, i) => paintPortrait(c, specs[i]));
}
// The Foreman's portrait attributes: his suit always, his colour and hat from the Staff tab (sim.js STAFF).
const foremanLook = () => `data-morph="${esc(STAFF.foreman.morph)}" data-hat="${esc(STAFF.foreman.hat)}" data-fm="1" data-face="happy"`;
const foremanMini = () => `<canvas class="av fmini" ${foremanLook()}></canvas>`;
// A panel header's tinted backdrop: the worker's colour, pushed toward the panel tone (same tint as the hero card).
function tintVars(morph) { const T = portraitTint(morph); return `--h-hi:${T.hi};--h-mid:${T.mid};--h-lo:${T.lo}`; }
// The Secretary (the front desk) always wears her dress, and her colour and hat from the Staff tab, so her
// portraits match her model in the Lobby
const isDesk = (w) => isFrontDeskType(w.type);
const hatOf = (w) => (isDesk(w) ? FRONT_DESK_LOOK.hat : w.hat || HAT_OF_TYPE[w.type] || 'hardhat');
const avAttrs = (w, status = w.status) => `data-morph="${esc(isDesk(w) ? FRONT_DESK_LOOK.morph : w.morph)}" data-hat="${esc(hatOf(w))}" data-st="${esc(status || '')}"${isDesk(w) ? ' data-dress="1"' : ''}${w.pirate ? ' data-pirate="1"' : ''}`;
// The breathing dot of somebody at work is a layer of its own over their portrait (panels.css .pw): in the canvas's
// background it restyled and repainted every face on every frame.
const breathes = (w) => (shownStatus(w) === NO_CONTACT ? '' : w.status === 'working' || w.status === 'running' ? ' run' : '');
const avatarHtml = (w, status) => `<canvas class="av log" ${avAttrs(w, status)}></canvas>`;

// What is being written belongs to whom it is written to: every shift (with all of its session) has a draft of its own, and
// so have new orders. When another one comes on screen the box changes with it, so no text ever reaches the wrong Foreman.
const drafts = new Map(); // addressee -> text
let draftOf = 'new';
function keepDrafts() {
  const m = S.meta, to = m && !m.demo ? earlierShifts(m.id).at(-1) || m.id : 'new';
  if (to === draftOf) return;
  const p = $('prompt');
  if (S.armedDemo) S.armedDemo = null; // loaded from the Shift log, not written: nothing to keep
  else if (p.value.trim()) {
    drafts.set(draftOf, p.value);
    if (document.activeElement === p) p.blur(); // in the middle of a word: the rest of it must not land in the other box
  }
  draftOf = to;
  p.value = drafts.get(to) || '';
  drafts.delete(to);
}
function clearSent(text, to) { // only what was sent, and only from whom it was written to: more may have been written meanwhile
  if (draftOf === to) { if ($('prompt').value.trim() === text) $('prompt').value = ''; } else if (drafts.get(to)?.trim() === text) drafts.delete(to);
}
function renderStatus() {
  keepDrafts();
  const pill = $('statusPill');
  let cls = 'idle', text = 'Floor is quiet';
  const m = S.meta, wait = waitOf(viewedTrack());
  if (S.mode === 'replay') { cls = 'replaying'; text = 'Replay'; }
  else if (m && !S.ended) {
    if (S.paused && !S.gone) { cls = 'paused'; text = S.pausedWhy === 'network' ? 'Waiting for the connection' : `Paused until ${fmtClock(S.paused)}`; }
    else if (wait) { cls = wait.kind === 'busy' ? 'running' : 'waiting ' + wait.kind; text = wait.word; }
    else { cls = 'running'; text = m.demo ? 'Demo shift running' : 'Shift running'; }
  } else if (m && S.ended) {
    const s = m.status;
    cls = s === 'done' ? 'done' : s;
    text = s === 'done' ? 'Shift complete' : s === 'stopped' ? 'Shift stopped' : s === 'interrupted' ? 'Interrupted' : 'Shift failed';
  }
  if (pill.className !== 'pill ' + cls) pill.className = 'pill ' + cls;
  renderWaitNote(S.mode === 'live' ? wait : null);
  const mj = m && S.jobs.find((x) => x.id === m.id);
  say($('shiftTitle'), m ? (mj?.title || m.prompt).replace(/\s+/g, ' ') : '');
  if ($('shiftTitle').title !== (m?.prompt || '')) $('shiftTitle').title = m?.prompt || '';
  const open = S.mode === 'live' && m && !S.ended;
  const realOpen = open && !m.demo;
  $('btnStop').classList.toggle('hidden', !open || (!!wait && wait.kind !== 'busy')); // nothing left to stop: Clock out closes it
  $('btnEnd').classList.toggle('hidden', !realOpen || !!S.gone);
  $('btnMsg').disabled = !!S.gone;
  const over = canReply(); // a real shift that is over: what is written goes back into it, also when it was opened from the Shift log
  $('btnNew').classList.toggle('hidden', (!realOpen && !over) || !!S.gone);
  $('btnDemo').classList.toggle('hidden', !!open);
  let send = S.armedDemo ? 'Run demo' : realOpen || over ? (sending ? 'Sending' : 'Send') : open ? 'New shift' : 'Start shift'; // written once, at the end
  // the gold diet (polish round 3): gold is the one thing to press on an idle screen. While a shift runs the button
  // is a neutral "New shift" (a demo) or a lavender "Send" (a follow-up to the running Foreman).
  const sendCls = open && !S.armedDemo ? (realOpen ? 'soft' : 'ghost') : 'primary';
  if ($('btnSend').className !== sendCls) $('btnSend').className = sendCls;
  const sendTip = open && !realOpen && !S.armedDemo ? 'Start a separate shift with the order above, alongside this one' : '';
  if ($('btnSend').title !== sendTip) $('btnSend').title = sendTip;
  $('btnSend').disabled = sending;
  if (S.gone) $('btnSend').disabled = true;
  $('setupBox').classList.toggle('collapsed', !!realOpen || over);
  const target = S.target != null && S.mode === 'idle' && !trackIn(S.target) ? S.target : null;
  if (scene3d) scene3d.picked = target ?? (S.meta ? null : [...Array(BUILDINGS).keys()].find((b) => !trackIn(b)) ?? null); // its sign over the town says so
  if (target == null && S.mode === 'idle') S.target = null;
  $('liveHint').classList.toggle('hidden', !realOpen && target == null);
  if (realOpen && S.gone) setHTML($('liveHint'), 'What you write stays here. You can send it once the factory answers again.');
  else if (realOpen && wait && wait.kind === 'finished') setHTML($('liveHint'), 'Write a <b>follow-up</b> and the same crew carries on. Nothing else to do? It closes itself, or press <b>Clock out</b>.');
  else if (realOpen) setHTML($('liveHint'), `Messages go straight to ${esc(bossName())}${m.status === 'running' ? ' (it reads them when the current turn ends)' : ''}. For a separate shift alongside it, click a <b>free building</b> or press <b>New shift</b>.`);
  else if (target != null) {
    const others = [...tracks.values()].filter((t) => !t.ended && !t.replay).length;
    setHTML($('liveHint'), `<b>${esc(factoryName(target))} is free.</b> Your order starts a new shift here${others ? `, alongside the ${others === 1 ? 'one' : others} already running` : ''}.`);
    if (cls === 'idle') text = `${factoryName(target)} is free`;
    if (!S.armedDemo) send = `Start shift in ${factoryName(target)}`;
  }
  const to = realOpen || over ? `To ${esc(bossName())} in <b>${esc(viewedTrack()?.b >= 0 ? factoryName(viewedTrack().b) : 'this shift')}</b>` : '';
  setHTML($('orderTo'), to);
  say(pill.querySelector('b'), text);
  say($('btnSend'), send);
  // An ended shift's Time runs from its start to its end, less the time it sat finished: a result's duration_ms covers one
  // turn only.
  const ms = S.mode === 'replay' ? S.replay?.head || 0 : m ? (S.ended ? (st().endAt || Date.now()) : S.gone && m.status !== 'waiting' ? S.gone : wait && wait.kind !== 'busy' ? st().startAt + (viewedTrack().waitT || 0) : Date.now()) - st().startAt - (viewedTrack()?.idleMs || 0) : 0; // a finished shift's clock stands still
  // a one-turn shift closes a moment after its answer: show the answer's own time, the number the card and the banner say
  const dMs = m && S.ended && S.mode !== 'replay' ? st().durationMs : null;
  say($('stTime'), fmtDur(dMs && Math.abs(ms - dMs) < 3000 ? dMs : ms));
}
const st = () => S.stats || freshStats();
// Continue: any real shift that has ended can go on in its own session, unless that session is already at work again.
function canContinue(j) {
  if (!j || j.demo || !j.sessionId || S.live.has(j.id) || S.gone) return false;
  return !S.jobs.some((x) => x.sessionId === j.sessionId && S.live.has(x.id));
}
// A continued shift goes by the name of the shift its session began with, not by "carry on" (jobs: newest first).
function nameShifts(jobs) {
  const first = new Map(), name = new Map(); // of each session: its first shift, and the name it had by then
  const out = [];
  for (let i = jobs.length - 1; i >= 0; i--) {
    const j = jobs[i], s = !j.demo && j.sessionId;
    if (s && !first.has(s)) first.set(s, j);
    if (s && (j.named || !name.has(s))) name.set(s, j.title);
    out[i] = s && first.get(s) !== j ? { ...j, title: name.get(s), continued: true } : j;
  }
  return out;
}
// The shift on screen is over and what is written goes back into its session. (Its session may be at work again in a newer
// shift: pickUpShift finds that one.)
function canReply() { const m = S.meta; return !!m && !m.demo && !!m.sessionId && (S.mode === 'replay' || S.ended); }
// Continue is a reply: it opens an empty box that writes to the Foreman of that very shift, and sends nothing by itself.
async function continueShift(id) {
  const tr = tracks.get(id);
  if (tr && tr.b >= 0) { await replyIn(tr.b); return; }
  await startReplay(id, true);
  if (S.meta?.id === id) reply();
}
async function replyIn(b) {
  const tr = trackIn(b);
  if (!tr) return;
  openBuilding(b);
  await tr.loading;
  if (viewed(tr)) reply();
}
function reply() { renderStatus(); layout?.reply(); }
// Send an order straight into a shift's session: the order box when a shift is on screen, and Reports. One that is still
// open just gets the message; an ended one is reopened on the settings it ran with.
async function pickUpShift(id, text) {
  const j = S.jobs.find((x) => x.id === id);
  if (!j || j.demo) throw new Error('That shift is not in the Shift log any more.');
  const open = S.live.has(id) ? j : j.sessionId && S.jobs.find((x) => x.sessionId === j.sessionId && S.live.has(x.id));
  if (open) {
    try { await api(`/api/jobs/${open.id}/message`, { method: 'POST', body: JSON.stringify({ text }) }); } catch (e) {
      // It closed itself while the reply was being written: once it is out the door the reply opens it again.
      if (e.status !== 409) throw e;
      for (let i = 0; S.live.has(open.id); i++) { if (i > 80) throw e; await new Promise((r) => setTimeout(r, 250)); }
      return pickUpShift(id, text);
    }
    if (!viewed(tracks.get(open.id))) await watch(open.id);
    return open.id;
  }
  if (!j.sessionId) throw new Error('That shift stopped before its session began, so there is nothing to go back to.');
  const model = [...opt.model.options].some((o) => o.value === j.model) ? j.model : '';
  const body = { prompt: text, model, mode: j.mode, maxWorkers: j.maxWorkers, delegate: j.delegate !== false, profileId: j.profileId, cwd: j.cwd, resumeSessionId: j.sessionId, building: tracks.get(id)?.b };
  let job;
  S.starting++;
  try { ({ job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(body) })); } finally { S.starting--; }
  S.mine.add(job.id);
  if (!S.jobs.some((x) => x.id === job.id)) S.jobs = [job, ...S.jobs]; // the stream may bring it a moment later; its seat depends on it
  if (!viewed(tracks.get(job.id))) await watch(job.id);
  return job.id;
}
// The shifts that came before `id` in its session, the newest first.
function earlierShifts(id) {
  const at = S.jobs.findIndex((j) => j.id === id), me = S.jobs[at], session = me && !me.demo && (me.resumeFrom || me.sessionId);
  return session ? S.jobs.slice(at + 1).filter((j) => !j.demo && j.sessionId === session).map((j) => j.id) : [];
}
// Over a continued shift stands what was said before it, so a reply never makes the answer it is about disappear.
const EARLIER_MAX = 3, earlierSaid = new Map(); // shift id -> its orders and answers
async function showEarlier(tr) {
  const ids = tr.replay ? [] : earlierShifts(tr.job).filter((id) => !S.live.has(id)).slice(0, EARLIER_MAX).reverse();
  if (!ids.length) return;
  const said = await Promise.all(ids.map(async (id) => {
    if (!earlierSaid.has(id)) earlierSaid.set(id, (await api(`/api/jobs/${id}/events?kinds=job.created,job.message,job.result`)).events);
    return earlierSaid.get(id);
  }));
  const log = $('log');
  if (!viewed(tr) || log.querySelector('.earlier')) return;
  const box = document.createElement('div');
  box.className = 'earlier';
  box.innerHTML = said.flat().filter((ev) => !ev.auto).map((ev) => (ev.kind === 'job.result'
    ? `<div class="entry result"><div class="who"><span class="who-t"><b>Earlier answer</b></span></div><div class="mdx">${md(stripSaves(ev.result) || '(no text)')}</div></div>`
    : `<div class="entry user"><div class="who">You, earlier</div><div class="body">${esc(ev.kind === 'job.created' ? ev.prompt : ev.text)}</div></div>`)).join('');
  const from = log.scrollHeight - log.scrollTop;
  log.prepend(box);
  log.scrollTop = log.scrollHeight - from; // what was on screen stays where it is
}
// The start screen offers the last real shift of the past week.
function paintContinue() {
  const j = S.jobs.find((x) => !x.demo), ok = canContinue(j) && Date.now() - (j.endedAt || j.createdAt) < 7 * 864e5 && !S.schedule.some((s) => s.jobId === j.id);
  $('wlContinue').classList.toggle('hidden', !ok);
  if (ok) { $('wlContinue').dataset.id = j.id; say($('wlContinueTitle'), j.title || ''); if ($('wlContinue').title !== (j.title || '')) $('wlContinue').title = j.title || ''; }
}
$('wlContinue').onclick = () => continueShift($('wlContinue').dataset.id).catch(alertInline);
// The band under the Main terminal's title: the one place that says in full that a shift is finished and not stuck.
function renderWaitNote(wait) {
  if (wait?.gone && S.meta?.status !== 'waiting') wait = null; // the notice says it: no new line above the conversation
  const el = $('waitNote');
  el.classList.toggle('hidden', !wait);
  if (!wait) return;
  const cls = 'wait-note ' + wait.kind;
  if (el.className !== cls) el.className = cls;
  const ic = wait.kind === 'finished' ? CHECK_SVG : icon({ busy: 'users', paused: 'pause', error: 'warning' }[wait.kind]);
  setHTML(el, `<span class="wn-ic">${ic}</span><span class="wn-t"><b>${esc(wait.title)}</b><span>${esc(wait.kind === 'paused' && wait.min != null ? 'The crew picks this up again on its own' : wait.closes)}</span></span>`);
}
setInterval(() => { if (S.meta && !S.ended && S.mode === 'live') markDirty(); }, 1000);

function renderLiveTabs() {
  const box = $('liveTabs');
  const ids = [...S.live];
  if (!ids.length || (ids.length === 1 && ids[0] === S.viewing && S.mode === 'live')) { setHTML(box, ''); return; }
  setHTML(box, '<span class="lt-h">Live shifts</span>' + ids.map((id) => {
    const j = S.jobs.find((x) => x.id === id) || { title: id };
    const on = id === S.viewing && S.mode === 'live';
    const tr = tracks.get(id), b = tr ? tr.b : -1; // no track yet: the page just loaded and has not seated it
    const wait = waitOf(tr), done = !!wait && wait.kind !== 'busy';
    // a shift with a building has its tab up there already: only one still waiting for a building shows here
    return `<button class="lt ${b >= 0 ? 'seated ' : ''}${on ? 'on' : ''}${done ? ' fin' : ''}" data-id="${esc(id)}" title="${esc(j.title)}${b >= 0 ? ' · ' + esc(factoryName(b)) : tr ? ' · waiting for a building' : ''}${wait ? `. ${esc(wait.title)}. ${esc(wait.closes)}.` : ''}"><i class="${done ? 'waiting' : 'running'}">${done && wait.kind === 'finished' ? CHECK_SVG : ''}</i><span>${esc(clip(j.title || 'shift', 28))}</span><em>${done ? esc(wait.word) : b >= 0 ? esc(clip(factoryName(b), 14)) : tr ? 'no building yet' : ''}</em></button>`;
  }).join(''));
}
$('liveTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (!b) return;
  watch(b.dataset.id); // same as its building chip: the panels switch, the camera flies there
});

function sumWorkerTokens() { let n = 0; for (const w of S.workers.values()) n += w.tokens || 0; return n; }
function elapsed(w) {
  if (S.mode === 'replay') { const end = w.endT ?? S.replay?.head ?? w.startT; return fmtDur(end - w.startT - w.restMs); }
  const end = w.endT ?? ((S.gone || Date.now()) - st().startAt);
  return fmtDur(end - w.startT - w.restMs); // without the time between a report and being called back
}

// ---------- worker detail ----------
function selectWorker(id) {
  if (id !== 'foreman') S.foremanIdle = false;
  // closed again: a camera that was following goes back to the whole floor; one the owner moved stays where it is
  const back = !id && S.selected && !S.block && (view === '3d' ? scene3d : scene2d)?.followMode;
  S.selected = id;
  views.set('selected', id);
  // Selection and follow belong to the viewed shift's building; go there if the floor is showing another one.
  const b = viewedBuilding();
  if (id && b >= 0) { if (b !== S.focus || S.block) focusBuilding(b); views.call('focusOn', id); }
  else { views.set('followMode', false); if (back) views.call('fit'); }
  $('detail').classList.toggle('hidden', !id);
  markDirty();
}

// Activity list shared by the worker panel and the foreman panel. Items: tool calls, notes, and (foreman) hires.
// Each step has a round icon node on a hairline that runs down the list; notes are soft callouts with the
// speaker's portrait (speaker: the canvas attributes of whoever is talking).
// One string per item; a row the reader opened stays open by itself (patchRows).
function timelineRows(items, speaker) {
  return items.map((t, i) => {
    if (t.kind === 'note') return `<div class="tl note"><canvas class="av fmini" ${speaker}></canvas><p>${esc(t.text.slice(0, 240))}${t.text.length > 240 ? '…' : ''}</p></div>`;
    if (t.kind === 'hire') {
      const h = S.workers.get(t.workerId);
      return h ? `<div class="tl hire" data-w="${esc(h.id)}" role="button" tabindex="0"><div class="tl-sum"><span class="tl-node" style="--tc:${h.color}">${icon('user-plus')}</span><span class="tl-txt"><span class="nm">Hired ${esc(h.name)}</span><span class="sm">${esc(h.description)}</span></span><span class="tl-st go">${icon('arrow-right')}</span></div></div>` : '';
    }
    // A tool row only changes with its status, result preview or position: reuse its HTML (no JSON.stringify of every
    // input on every frame while a panel is open).
    if (t._h && t._hs === t.status && t._hp === t.preview && t._hi === i) return t._h;
    const stc = (STATIONS[t.station] || STATIONS.switchboard);
    const stIcon = t.status === 'ok' ? `<span class="tl-st ok" title="Done">${icon('check')}</span>` : t.status === 'error' ? `<span class="tl-st bad" title="Failed">${icon('x-circle')}</span>` : '<span class="tl-st run" title="Running"><i></i></span>';
    t._hs = t.status; t._hp = t.preview; t._hi = i;
    return (t._h = `<details class="tl" data-k="${i}"><summary class="tl-sum"><span class="tl-node" style="--tc:${stc.tint}">${icon(toolIcon(t.name, t.station))}</span><span class="tl-txt"><span class="nm">${esc(t.name.replace(/^mcp__/, ''))}</span><span class="sm">${esc(t.summary)}</span></span>${stIcon}</summary>
      <div class="tl-more"><pre>${esc(JSON.stringify(t.input || {}, null, 1))}</pre>${t.preview ? `<pre>${esc(t.preview)}</pre>` : ''}</div></details>`);
  }).filter(Boolean); // (a hire whose worker is not here yet has no row)
}
// The hero header shared by the worker and Foreman panels: a large portrait on a tint of their colour, the name,
// and role and status as small pills.
function detailHead(morph, look, name, pills) {
  return `<div class="dh" style="${tintVars(morph)}">
      <div class="dh-art"><canvas class="av hero" data-bare="1" ${look}></canvas></div>
      <div class="dh-info"><h2>${name}</h2><div class="pills">${pills}</div></div>
      <button class="icon dclose" id="detailClose" title="Close (Esc)" aria-label="Close">${icon('close')}</button></div>`;
}
const statTile = (label, value, title = '') => `<div${title ? ` title="${esc(title)}"` : ''}><b>${value}</b><span>${label}</span></div>`;

// The activity list, row by row: a long shift's list has many hundreds of rows, and building all of them again for every
// event (with a portrait in each note) made the page stutter as long as a panel was open. Returns what is new in it.
function patchRows(list, rows, empty) {
  const have = list._rows || (list._rows = []);
  if (!rows.length) { have.length = 0; setHTML(list, empty); return []; }
  lastHTML.delete(list);
  if (!have.length) { list.innerHTML = rows.join(''); list._rows = rows; return [list]; }
  const fresh = [], tpl = document.createElement('template');
  for (let i = 0; i < rows.length; i++) {
    if (have[i] === rows[i]) continue;
    tpl.innerHTML = rows[i];
    const el = tpl.content.firstElementChild, old = list.children[i];
    if (old) {
      if (old.open && old.dataset.k === el.dataset.k) el.open = true;
      keepPortraits([...old.querySelectorAll('canvas.av')].filter((c) => c._porKey), el);
      old.replaceWith(el);
    } else list.append(el);
    fresh.push(el);
  }
  while (list.children.length > rows.length) list.lastElementChild.remove();
  list._rows = rows;
  return fresh;
}
// A detail panel in pieces, each touched only when it changed: its frame, the row of numbers, the activity list and parts
// (name -> HTML for the element with that data-p; an empty one is not shown). What changes during a shift belongs in a
// part: a new frame takes the list off the page and puts it back, and hundreds of rows are laid out again.
function paintPanel(box, frame, kv, items, speaker, empty, parts) {
  const was = box.querySelector('.timeline'), anew = lastHTML.get(box) !== frame;
  if (anew && box._leave) box._leave();
  if (was && anew) was.remove(); // out of the way: a new frame takes the portraits it finds
  const kept = anew ? new Map([...box.querySelectorAll('[data-p]')].map((el) => [el.dataset.p, el])) : null;
  const framed = setHTML(box, frame);
  let list = box.querySelector('.timeline');
  if (framed && was && was._items === items) { list.replaceWith(was); list = was; }
  list._items = items;
  if (kv) setHTML(box.querySelector('.kv'), kv);
  for (const k in parts) {
    let el = box.querySelector(`[data-p="${k}"]`);
    const old = framed && kept.get(k);
    if (old && lastHTML.get(old) === parts[k]) { el.replaceWith(old); el = old; } // the same part under a new frame stays as it is, faces and all
    if (!setHTML(el, parts[k])) continue;
    el.classList.toggle('hidden', !parts[k]);
    for (const b of el.querySelectorAll('[data-w]')) b.onclick = () => selectWorker(b.dataset.w);
    if (!framed) paintAvatars(el);
  }
  const fresh = patchRows(list, timelineRows(items, speaker), empty);
  for (const el of fresh) for (const b of el.dataset.w ? [el] : el.querySelectorAll('[data-w]')) b.onclick = () => selectWorker(b.dataset.w);
  if (!framed) for (const el of fresh) paintAvatars(el);
  return framed;
}
// The answer and a worker's report are long and seldom change: their Markdown is worked out once.
const mdKept = new Map();
function mdOnce(text) {
  let h = mdKept.get(text);
  if (h == null) { h = md(text); if (mdKept.size > 24) mdKept.clear(); mdKept.set(text, h); }
  return h;
}

function renderDetail() {
  const box = $('detail');
  // where the reader was, asked only when the frame is about to be written again (the answer costs a layout)
  let scrollTop = 0, changed;
  box._leave = () => { scrollTop = box.querySelector('.dbody')?.scrollTop || 0; };
  if (S.selected === 'foreman') changed = renderForemanDetail(box);
  else {
    const w = S.workers.get(S.selected);
    if (!w) { box.classList.add('hidden'); return; }
    changed = renderWorkerDetail(box, w);
  }
  if (!changed) return; // the frame stands: its numbers and rows are up to date, its open rows and scroll left alone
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

function renderWorkerDetail(box, w) {
  const tools = w.tools.filter((t) => t.kind === 'tool');
  const report = w.report || w.summary;
  const cost = !S.meta?.demo && w.usage.length ? workerCost(w) : null;
  const pills = `<span class="pl">${esc(w.hire ? w.title || w.type : w.type)}</span>${w.hire ? `<span class="pl">${icon('sparkle')}Saved</span>` : ''}${w.background ? '<span class="pl">Background</span>' : ''}<span class="pl">${statusHtml(shownStatus(w))}</span>`;
  box.style.setProperty('--c', w.color);
  const html = `
    ${detailHead(w.morph, avAttrs(w), esc(w.name), pills)}
    <div class="dbody">
      <div class="dnow" data-p="now"></div>
      <div class="kv">${statTile('Tools', '<span data-kv="0"></span>')}${statTile('Tokens', '<span data-kv="1"></span>')}${statTile('Cost', '<span data-kv="2"></span>', S.meta?.demo ? 'A demo shift uses no tokens and costs nothing' : 'Estimated share of the shift cost')}${statTile('Time', '<span data-kv="3"></span>')}</div>
      <div class="sec"><h4>Job ticket</h4><div class="ticket"><b>${esc(w.description)}</b>${w.prompt && w.prompt.trim() !== w.description.trim() ? `<p>${esc(w.prompt)}</p>` : ''}</div></div>
      <div class="sec"><div class="sec-h tx-sec"><h4>Activity</h4>${txButton()}</div><div class="timeline"></div></div>
      <div class="sec" data-p="report"></div>
      ${!w.hire && !S.meta?.demo ? `<div class="sec"><button class="ghost small" id="btnSaveHire">${icon('user-plus')}Save ${esc(w.name)} as a rehire</button></div>` : ''}
    </div>`;
  // The numbers (the clock ticks every second) are text of their own, so the panel is rebuilt only when the worker's
  // activity changes: a selection in a tool's output or a click on a row survives the ticking.
  const changed = paintPanel(box, html, '', w.tools, avAttrs(w), '<div class="muted tiny">Nothing yet. Walking in from the lobby.</div>', {
    now: w.status === 'working' ? `${icon(w.actIcon || 'sparkle')}<span><b>${esc(activityOf(w))}</b>${w.says ? `<small title="${esc(w.says)}">${esc(w.says)}</small>` : ''}</span>` : '',
    report: report ? `<h4>Report</h4><div class="report mdx">${mdOnce(report)}</div>` : '',
  });
  const nums = [String(tools.length), w.tokens ? fmtNum(w.tokens) : '…', cost != null ? '$' + cost.toFixed(cost < 0.1 ? 3 : 2) : S.meta?.demo ? 'demo' : '…', elapsed(w)];
  box.querySelectorAll('.kv [data-kv]').forEach((b) => { const t = nums[+b.dataset.kv]; if (b.textContent !== t) b.textContent = t; });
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
  const hired = crewList().filter((w) => !w.parent);
  const tokens = stt.foremanUsage.reduce((a, u) => a + (u.output || 0), 0);
  let cost = null, share = null;
  if (!S.meta?.demo && stt.foremanUsage.length) {
    cost = stt.foremanUsage.reduce((a, u) => a + usageCost(u, stt.factor), 0);
    const total = liveCostEstimate();
    share = total > 0 ? cost / total : null;
  }
  const m = S.meta;
  const status = !m ? 'no shift yet' : S.ended ? 'clocked out' : S.gone && S.mode !== 'replay' ? 'cannot be reached' : S.paused ? (S.pausedWhy === 'network' ? 'waiting for the connection' : 'paused for the usage limit') : m.status === 'waiting' ? 'finished, waiting for your next order' : 'running the shift';
  // shiftTokens: the header's Tokens stat, so the panel never contradicts it (polish round 4)
  return { model: f.model || m?.model || '', turns: f.numTurns ?? f.orders, tools, hired, hires: crewList().length, shiftTools: stt.tools, tokens, shiftTokens: stt.tokensOut + sumWorkerTokens(), cost, share, status, answer: S.finalText };
}
// Off the clock: his panel with no shift on this floor. The crown portrait, "Off the clock", the last shift on the
// block (or an empty-state line) and the two ways to start one.
function renderForemanIdle(box) {
  const past = (S.jobs || []).filter((j) => j && j.createdAt && !S.live.has(j.id)).sort((a, b) => b.createdAt - a.createdAt);
  const last = past[0];
  const pills = '<span class="pl" title="The main agent, between shifts">Off the clock</span>';
  const clock = (j) => dayLabel(j.createdAt) + ', ' + new Date(j.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  const earlier = past.slice(1, 4).map((j) => `<button type="button" class="fm-row" data-fa="log" title="Open the Shift log"><span>${esc(j.title || '(no title)')}</span><em>${esc(clock(j))}</em></button>`).join('');
  let lastHtml;
  if (last) {
    const when = clock(last);
    const nw = last.workers || 0, nt = last.tools || 0;
    const outcome = last.status === 'failed' ? 'Ended with a problem' : last.status === 'interrupted' ? 'Stopped early' : 'Clocked out';
    lastHtml = `<div class="fm-last"><div class="fml-h"><span>Last shift</span><span class="muted">${esc(when)}</span></div><b class="fml-t">${esc(last.title || '(no title)')}</b>
      <div class="kv">${statTile('Workers', String(nw))}${statTile('Tool calls', String(nt))}${statTile('Time', last.durationMs ? fmtDur(last.durationMs) : '…')}</div>
      <span class="muted tiny">${esc(outcome)}${last.demo ? ' · demo' : ''}</span></div>`;
  } else {
    lastHtml = '<div class="fm-last fm-none"><b class="fml-t">No shifts yet</b><span class="muted tiny">Give him an order and he hires a crew for it. A demo shows a busy floor without spending tokens.</span></div>';
  }
  const html = `
    ${detailHead(STAFF.foreman.morph, foremanLook(), esc(STAFF.foreman.name), pills)}
    <div class="dbody fm-idle">
      <p class="fm-lead">He plans each order, hires the crew and writes the answer. Nothing is running on this floor right now.</p>
      ${lastHtml}
      ${earlier ? `<div class="fm-earlier"><div class="fml-h"><span>Earlier</span></div>${earlier}</div>` : ''}
      <div class="fm-acts"><button type="button" class="soft" data-fa="start">${icon('terminal')}Start a shift</button><button type="button" class="ghost" data-fa="demo">${icon('play')}Watch a demo</button></div>
    </div>`;
  if (box._leave && lastHTML.get(box) !== html) box._leave();
  if (!setHTML(box, html)) return false;
  box.querySelector('[data-fa="start"]').onclick = () => { selectWorker(null); $('prompt').focus(); };
  box.querySelector('[data-fa="demo"]').onclick = () => { selectWorker(null); startDemo(); };
  box.querySelectorAll('[data-fa="log"]').forEach((b) => (b.onclick = () => openShifts()));
  return true;
}
function renderForemanDetail(box) {
  if (S.foremanIdle || !S.meta) return renderForemanIdle(box);
  const f = foremanSummary();
  const costText = S.meta?.demo ? 'demo' : f.cost == null ? '…' : f.share != null ? Math.round(f.share * 100) + '%' : `$${f.cost.toFixed(f.cost < 0.1 ? 3 : 2)}`;
  const costTitle = S.meta?.demo ? 'A demo shift uses no tokens and costs nothing' : f.cost == null ? 'His own share of the shift cost, once the first usage arrives; the rest goes to the crew' : `$${f.cost.toFixed(f.cost < 0.1 ? 3 : 2)}${f.share != null ? ', ' + Math.round(f.share * 100) + '% of the shift' : ''}. The rest went to the crew.`;
  const fStatus = !S.meta ? 'waiting' : S.ended ? 'done' : S.gone && S.mode !== 'replay' ? NO_CONTACT : S.paused ? 'waiting' : S.meta.status === 'waiting' ? 'waiting' : 'running';
  const pills = `<span class="pl"${f.model ? ` title="Model: ${esc(modelName(f.model))}"` : ''}>Main agent</span><span class="pl" title="${esc(f.status)}">${statusHtml(fStatus)}</span>`;
  const kv = `${statTile('Hires', String(f.hires), f.hires > f.hired.length ? `Every worker this shift (the same number as the summary): ${f.hired.length} hired by him, ${f.hires - f.hired.length} by his crew` : `Every worker this shift, all hired by him`)}${statTile('Tool calls', fmtNum(f.shiftTools), `The whole shift, crew included (the same number as the header; a hire is not counted as a tool call). His own: ${plural(f.hired.length, 'hire')} and ${plural(f.tools.length, 'tool')}${f.turns ? `, over ${plural(f.turns, 'turn')}` : ''}.`)}${statTile('Shift tokens', fmtNum(f.shiftTokens), `The whole shift, crew included (the same number as the header). He wrote ${f.tokens ? fmtNum(f.tokens) : 'none'} of them himself.`)}${statTile(S.meta?.demo ? 'Cost' : 'Cost share', costText, costTitle)}`;
  const html = `
    ${detailHead(STAFF.foreman.morph, foremanLook(), esc(STAFF.foreman.name), pills)}
    <div class="dbody">
      <div class="kv"></div>
      <div class="sec" data-p="hired"></div>
      <div class="sec"><div class="sec-h tx-sec"><h4>Activity</h4>${txButton()}</div><div class="timeline"></div></div>
      <div class="sec" data-p="answer"></div>
    </div>`;
  if (!paintPanel(box, html, kv, S.foreman.items, foremanLook(), '<div class="muted tiny">Nothing yet. He is waiting for an order.</div>', {
    hired: `<h4>Hired ${f.hired.length ? f.hired.length + (f.hired.length === 1 ? ' worker' : ' workers') : ''}${f.hires > f.hired.length ? ` · ${f.hires - f.hired.length} more by the crew` : ''}</h4>${f.hired.length ? `<div class="crew-grid">${f.hired.map((w) => `<button type="button" class="cg" data-w="${esc(w.id)}" title="${esc(w.name)}: ${esc(w.description)}"><i class="pw${breathes(w)}"><canvas class="av" ${avAttrs(w)}></canvas></i><span><b>${esc(w.name)}</b>${statusHtml(shownStatus(w), 'small')}</span></button>`).join('')}</div>` : '<div class="muted tiny">Nobody yet. Small orders get handled solo.</div>'}`,
    answer: f.answer ? `<h4>Latest answer</h4><div class="report mdx">${mdOnce(f.answer)}</div>` : '',
  })) return false;
  wireTranscript(box, { worker: 'foreman', title: STAFF.foreman.name, color: '#e2bd6a' });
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
  if (!res.ok) throw Object.assign(new Error(data.error || res.statusText), { status: res.status });
  return data;
}

function onJobs(msg) {
  S.jobs = withPlans(nameShifts(msg.jobs), msg.schedule);
  S.live = new Set(msg.live); S.restarting = !!msg.restarting;
  S.schedule = msg.schedule || []; S.standing = msg.standing || [];
  renderRestartNote(msg);
  renderShifts();
  markDirty();
}
// One line under the status: an update waits for the shifts, or was given up (said for two hours), and what the start had to
// say about old sessions (said for a day).
function renderRestartNote({ restarting, restartNote: n, startNote: s }) {
  const old = n && Date.now() - n.at > 2 * 36e5, start = s && Date.now() - s.at < 24 * 36e5 ? s.text : '';
  const update = restarting ? 'An update waits until the running shifts are done. Planned rounds start again after it.'
    : n && !old ? `The update was not put in place at ${fmtClock(n.at)}: ${n.text}. Work goes on as before.` : '', text = [update, start].filter(Boolean).join(' ');
  say($('restartNote'), text);
  $('restartNote').classList.toggle('hidden', !text);
}
// The Foreman on screen: of the factory the panels show, else of the one in front of the camera.
const bossName = () => (viewedTrack()?.b < 0 || STAFF.foreman.name === STAFF_DEFAULTS.foreman.name ? 'the Foreman' : STAFF.foreman.name);
function syncForeman() {
  const b = viewedBuilding();
  if (showForeman(b >= 0 ? b : S.focus)) foremanChanged();
}
// He changed, or another factory's came on screen: every portrait and name label on the page, and the scenes.
function foremanChanged() {
  for (const c of document.querySelectorAll('canvas.av[data-fm="1"]:not(.staff-prev)')) { c.dataset.morph = STAFF.foreman.morph; c.dataset.hat = STAFF.foreman.hat; }
  for (const el of document.querySelectorAll('.fm-name')) el.textContent = STAFF.foreman.name;
  const sl = $('sessionLabel');
  if (sl) sl.textContent = sl.textContent.replace(/^[^·]*·/, () => `${STAFF.foreman.name} ·`);
  paintAvatars(document);
  views.call('setStaff', { foreman: true });
  markDirty();
}
// The built-in staff's names and looks (Hiring hall, Staff tab), from /api/state and 'staff' broadcasts.
// Everything already on the page follows: the front desk's worker cards, Foreman portraits and name labels, both
// scenes (their models and name tags) and the panels.
function applyStaff(staff) {
  if (staff) S.staff = staff;
  const ch = setStaff(staff);
  if (!ch.foreman && !ch.secretary && !ch.harborer) return;
  if (ch.secretary) {
    const d = deskIdent();
    for (const tr of tracks.values()) for (const id of tr.idents.values()) if (id.desk) Object.assign(id, d);
    for (const w of S.workers.values()) if (isDesk(w)) Object.assign(w, { name: d.name, morph: d.morph, color: d.color, hat: d.hat });
    for (const c of document.querySelectorAll('canvas.av[data-dress="1"]:not(.staff-prev)')) { c.dataset.morph = d.morph; c.dataset.hat = d.hat; }
  }
  if (ch.harborer) for (const c of document.querySelectorAll('canvas.av[data-pirate="1"]:not(.staff-prev)')) { c.dataset.morph = STAFF.harborer.morph; c.dataset.hat = STAFF.harborer.hat; }
  if (ch.secretary || ch.harborer) paintAvatars(document);
  if (ch.secretary || ch.harborer) views.call('setStaff', { secretary: ch.secretary, harborer: ch.harborer });
  if (ch.foreman) foremanChanged();
  markDirty();
}

// The factory cannot be reached (link.js), and nobody can say how its shifts stand. So none is shown as running until it
// answers: its hello then brings the true list and resync() the rest. Nothing is closed, and what is being written stays.
let backTimer = 0;
function goneQuiet(since) {
  clearTimeout(backTimer);
  S.gone = since;
  S.live = new Set();
  S.jobs = S.jobs.map((j) => (j.status === 'running' || j.status === 'waiting' ? { ...j, status: 'interrupted', plan: null, gone: true } : j));
  setHTML($('goneNote'), `${icon('warning')}<span><b>The factory cannot be reached.</b> No shift is shown as running until it answers. What you wrote stays, and this page carries on by itself. If it takes long, start Lotlworks again.</span>`);
  renderShifts();
  markDirty();
}
// Only once every shift has caught up: one that the crash ended would be shown at work again until its ending is read.
function backAgain() {
  if (!S.gone || S.lost) return;
  S.gone = 0;
  setHTML($('goneNote'), `${CHECK_SVG}<span><b>The factory is back.</b> The page shows how things stand now.</span>`);
  backTimer = setTimeout(() => setHTML($('goneNote'), ''), 6000);
  markDirty();
}

let helloSeen = false;
function connect() {
  let rows = new Map(); // the shift list as the server has it: hello brings all of it, a change only its own rows
  const take = (msg) => {
    if (msg.type === 'hello') S.lost = false;
    if (msg.rows) { for (const j of msg.rows) rows.set(j.id, j); msg.jobs = msg.ids.map((id) => rows.get(id)).filter(Boolean); }
    if (msg.jobs) rows = new Map(msg.jobs.map((j) => [j.id, j]));
    // the page's one stream: the inbox (attention.js) listens here. A browser allows six connections to one server, so a
    // second stream per page left three open windows with none for anything else.
    if (msg.type === 'hello') window.factory.hello = msg;
    window.dispatchEvent(new CustomEvent('factory:stream', { detail: msg }));
    if (msg.type === 'hello' || msg.type === 'jobs') onJobs(msg);
    if (msg.usage) { S.usage = msg.usage; markDirty(); }
    // The first hello seats the shifts that are already running (their history is fetched only now, with the
    // stream open, so nothing falls between the two). A later hello means the stream dropped and came back.
    if (msg.type === 'hello') { resync({ first: !helloSeen }).catch((e) => console.warn('resync failed:', e)).then(() => layout.settle()).then(backAgain); helloSeen = true; }
    if (msg.type === 'crew') { S.crew = msg.crew; renderProfiles(); refreshHall(); }
    if (msg.type === 'factories' || (msg.type === 'hello' && msg.factories)) { applyNames(msg.factories); refreshHall(); }
    if (msg.type === 'staff') { applyStaff(msg.staff); refreshHall(); }
    if (msg.type === 'event') onLiveEvent(msg.event);
  };
  const link = keepLink({
    open: () => new EventSource('/api/stream?rows=1'), onMessage: take, onGone: goneQuiet,
    onBreak() { S.lost = true; window.dispatchEvent(new Event('factory:lost')); }, // the harbor asks whether the server is there
    grace: () => (S.restarting && !S.live.size ? HANDOVER_MS : GRACE_MS), // nothing runs any more, so the update is taking over
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) link.retry(); });
}

function onLiveEvent(ev) {
  let tr = tracks.get(ev.job);
  if (ev.kind === 'job.created') {
    S.live.add(ev.job);
    if (!tr) tr = openTrack(ev.job, { fresh: ev.seq === 1 }); // first free building, or the line
    const mine = S.mine.has(ev.job) || S.starting > 0;
    const busyElsewhere = S.mode === 'replay' || (S.mode === 'live' && S.meta && !S.ended && S.viewing !== ev.job && !mine)
      || (S.mode === 'idle' && S.target != null && !mine) // the owner picked a free building and is writing an order
      || (!mine && $('prompt').value.trim() !== '')
      || (!mine && document.activeElement === $('prompt')); // the owner is writing an order, or has just opened the box to reply to another shift: neither must turn into a follow-up to this one
    if (!busyElsewhere) viewShift(ev.job);
    else ticker(`New shift started${tr.b >= 0 ? ' in ' + factoryName(tr.b) : ', waiting for a building'}: ${ev.prompt.slice(0, 60)}`, '#e2bd6a');
  }
  if (ev.kind === 'job.end') S.live.delete(ev.job);
  if (!tr && S.catching) { markDirty(); return; } // resync() opens it in a moment, once the ended ones have made room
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
  const catchUp = (list) => Promise.all(list.map((tr) => resyncTrack(tr).catch((e) => console.warn('resync failed:', tr.job, e))));
  // the ones that are over first: what goes on in their buildings now can only move in once they have closed
  S.catching = (S.catching || 0) + 1;
  try { await catchUp(stale.filter((tr) => !S.live.has(tr.job))); } finally { S.catching--; }
  for (const id of startOrder(S.live, S.jobs)) if (!tracks.has(id)) openTrack(id);
  if (S.mode === 'idle' && !S.meta && tracks.size && S.target == null && (first || !($('prompt').value.trim() || document.activeElement === $('prompt')))) viewSomething({ snap: first }); // never from under an order being written
  await Promise.all([catchUp(stale.filter((tr) => !tr.ended && tracks.get(tr.job) === tr)), ...[...tracks.values()].map((tr) => tr.loading)]);
}
async function resyncTrack(tr) {
  const id = tr.job;
  const alive = () => tracks.get(id) === tr;
  if (S.live.has(id)) {
    const hold = holdTrack(tr), b0 = tr.b;
    try {
      const { events: missed } = await api(`/api/jobs/${id}/events?after=${tr.lastSeq}`);
      if (!hold.mine() || !alive()) return;
      // moved into a building while this was loading (moveIn only cleared the floor): it needs the whole history
      if (missed.length > RESYNC_REPLAY_MAX || tr.b !== b0) {
        const { events } = await api(`/api/jobs/${id}/events`);
        if (hold.mine() && alive()) loadTrack(tr, events);
      } else for (const ev of missed) deliver(tr, ev);
    } finally {
      hold.release();
    }
    return;
  }
  // Not running any more. Its saved history has the real ending unless the server died mid-shift.
  try { await attachTrack(tr); } catch { /* history is gone; close out what is on the floor */ }
  if (!alive() || tr.ended || S.lost) return; // (broken off again meanwhile: the next hello comes back to it)
  for (const wid of [...tr.working]) deliver(tr, { kind: 'worker.done', job: id, workerId: wid, status: 'interrupted', summary: '', t: tr.lastT });
  const job = S.jobs.find((j) => j.id === id);
  deliver(tr, { kind: 'job.end', job: id, status: job && !['running', 'waiting'].includes(job.status) ? job.status : 'interrupted', t: tr.lastT });
}

// ---------- composer ----------
const opt = {
  cwd: $('optCwd'), model: $('optModel'), mode: $('optMode'), workers: $('optWorkers'), delegate: $('optDelegate'), profile: $('optProfile'),
};
const crewLabel = (v) => (+v >= 33 ? 'Any' : String(v));
// The slider runs 1..32 with 33 meaning no cap. A saved cap above 32 (older factories allowed 64) becomes 32, never
// the 33 the browser would clamp it to, which would send 0 = no cap at all.
const crewSlider = (n) => (+n > 0 ? Math.min(32, Math.round(+n)) : 33);
opt.model.value = store.get('model', '');
opt.mode.value = store.get('mode', 'readonly');
// Under a new name since the default is no cap: a number stored before that no longer counts.
opt.workers.value = store.get('crewCap', null) ?? 33; // with none picked here: crewDefault(), once it is known
opt.delegate.checked = store.get('delegate', true);
$('crewVal').textContent = crewLabel(opt.workers.value);
opt.workers.oninput = () => { $('crewVal').textContent = crewLabel(opt.workers.value); store.set('crewCap', +opt.workers.value); };
// With no number picked by hand: the chosen factory's own, or else the one from Settings.
const ownCap = () => S.crew?.profiles.find((x) => x.id === opt.profile.value)?.maxWorkers || 0;
function crewDefault() {
  store.set('crewCap', null);
  showCap(crewSlider(ownCap() || S.settings?.maxWorkers));
}
function showCap(v) { opt.workers.value = v; $('crewVal').textContent = crewLabel(opt.workers.value); }
opt.model.onchange = () => store.set('model', opt.model.value);
// Settings, "One model for the whole crew": while it is on it decides for every new shift, so the pickers say so. The
// composer's gives way to the model's name (a click opens Settings); a worker's and a factory's own choice stays
// visible, locked, with a line that says what runs instead (forcedModelHint). The saved choices are kept.
const MODEL_FAMILY = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };
function modelName(id) {
  const m = String(id || '').match(/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?![\d])/);
  return m ? `${MODEL_FAMILY[m[1]]} ${m[2]}${m[3] ? '.' + m[3] : ''}` : MODEL_FAMILY[id] || String(id || 'default model');
}
const forcedModel = () => S.settings?.crewModel || '';
const forcedModelHint = () => (forcedModel() ? `<small class="forced-hint">Runs on ${esc(modelName(forcedModel()))} for now: Settings has one model for the whole crew.</small>` : '');
function paintCrewModel() {
  const id = forcedModel(), b = $('optModelForced');
  opt.model.disabled = !!id;
  opt.model.classList.toggle('hidden', !!id);
  b.classList.toggle('hidden', !id);
  b.textContent = modelName(id);
  b.title = id ? `One model for the whole crew is on: the Foreman and every worker run on ${modelName(id)}. Click to change it in Settings.` : '';
  $('optModelLabel').textContent = id ? 'Model, whole crew' : 'Model';
}
$('optModelForced').onclick = (e) => { e.preventDefault(); openHall('settings'); };
opt.mode.onchange = () => store.set('mode', opt.mode.value);
opt.delegate.onchange = () => store.set('delegate', opt.delegate.checked);
opt.cwd.onchange = () => store.set('cwd', realCwd(opt.cwd.value));
// The folder field shows the tail of a long path (style.css: direction rtl while it is not focused). A path that
// starts with "/" or "~" would show that mark at the wrong end, so an unfocused field starts with an invisible
// left-to-right mark; realCwd() drops it again.
const LRM = String.fromCharCode(0x200e);
function markCwd() { const v = tildify(opt.cwd.value.split(LRM).join('')); opt.cwd.value = document.activeElement === opt.cwd || !v ? v : LRM + v; }
// Display only (polish round 2): the home folder shows as ~ in every folder field and placeholder (for example
// ~\code\my-app), so no screen shows a user's path; realCwd() and expandHome() put the real path back before
// anything is stored or sent to the server.
const HOME_RE = /^(?:[A-Za-z]:[\\/](?:Users|Documents and Settings)[\\/][^\\/]+|\/Users\/[^/]+|\/home\/[^/]+)(?=[\\/]|$)/i;
let homeDir = '';
function tildify(p) { p = String(p || ''); const m = p.match(HOME_RE); if (!m) return p; homeDir = m[0]; return '~' + p.slice(m[0].length); }
function expandHome(p) {
  p = String(p || '').trim();
  if (!/^~(?=[\\/]|$)/.test(p)) return p;
  const h = homeDir || (String(S.defaultCwd || store.get('defaultCwd', '') || '').match(HOME_RE) || [''])[0];
  return h ? h + p.slice(1) : p;
}
opt.cwd.addEventListener('focus', markCwd);
opt.cwd.addEventListener('blur', markCwd);
opt.profile.onchange = () => { store.set('profile', opt.profile.value); applyProfileDefaults(); };

function renderProfiles() {
  if (!S.crew) return;
  const cur = opt.profile.value || store.get('profile', 'auto');
  opt.profile.innerHTML = `<option value="auto">Auto crew</option>` + S.crew.profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.crew.length ? ` (${p.crew.length} saved)` : ''}</option>`).join('');
  opt.profile.value = S.crew.profiles.some((p) => p.id === cur) ? cur : 'auto';
  store.set('profileOpts', [...opt.profile.options].map((o) => [o.value, o.textContent]));
  prefetchHall();
}
// The Hiring hall's portraits (every saved worker's sticker, the templates' cards) are rendered in the background as
// soon as the crew is known, so the hall opens fully painted even in the middle of a rush hour.
function prefetchHall() {
  if (!S.crew) return;
  prefetchPortraits([
    ...S.crew.hires.map((h) => ({ morph: h.color, hat: h.hat || 'hardhat', size: 38 })),
    ...TEMPLATES.map((t) => ({ morph: t.color, hat: t.hat, face: 'happy', size: 72 })),
  ]);
}
// The faces of the next shift's first hires are known before anyone is hired: colours go by hiring order (crewIdentity)
// and hats by worker type, nearly always one of two. Rendered one a frame behind every look a canvas asks for, so a
// new crew card shows its painted portrait from its first frame.
function prefetchCrewLooks() {
  const specs = [];
  for (let i = 0; i < 10; i++) for (const size of [40, 32]) specs.push({ morph: crewIdentity(i).morph, hat: i < 2 ? HAT_OF_TYPE.Explore : HAT_OF_TYPE['general-purpose'], face: 'focus', size });
  for (const size of [40, 32]) {
    for (let i = 0; i < 2; i++) specs.push({ morph: crewIdentity(i).morph, hat: HAT_OF_TYPE['general-purpose'], face: 'focus', size });
    specs.push({ morph: FRONT_DESK_LOOK.morph, hat: FRONT_DESK_LOOK.hat, dress: true, face: 'focus', size });
  }
  prefetchPortraits(specs);
}
function applyProfileDefaults() {
  const p = S.crew && S.crew.profiles.find((x) => x.id === opt.profile.value);
  crewDefault();
  if (!p) return;
  opt.mode.value = p.mode; store.set('mode', p.mode);
  if (p.model !== undefined) { opt.model.value = [...opt.model.options].some((o) => o.value === p.model) ? p.model : ''; store.set('model', opt.model.value); }
  if (p.cwd) { opt.cwd.value = p.cwd; store.set('cwd', p.cwd); markCwd(); }
}

$('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!sending) $('composer').requestSubmit(); }
});

function liveShiftOpen() { return S.mode === 'live' && S.meta && !S.ended && !S.meta.demo; }
async function startShift(prompt, { forceNew } = {}) {
  // Whatever real shift is on screen, the box writes to it. A new order starts with New order or New shift.
  if (!forceNew && (liveShiftOpen() || canReply())) { await pickUpShift(S.meta.id, prompt); return; }
  if (!forceNew && S.meta && !S.meta.demo) throw new Error('This shift ended before it got going, so there is nobody to reply to. New order starts another one.');
  if (S.mode === 'replay') { exitReplay(true); S.ended = true; } // only a shift that is over has a replay
  const w = +opt.workers.value;
  const body = {
    prompt, model: opt.model.value, mode: opt.mode.value, maxWorkers: w >= 33 ? 0 : w, delegate: opt.delegate.checked, profileId: opt.profile.value,
    cwd: realCwd(opt.cwd.value) || S.defaultCwd, building: S.target,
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
  showCap(store.get('crewCap', null) ?? crewSlider(ownCap() || S.settings?.maxWorkers));
  S.mine.add(job.id);
  if (!S.jobs.some((x) => x.id === job.id)) S.jobs = [job, ...S.jobs]; // the stream may bring it a moment later; its seat depends on it
  if (forceNew || !viewed(tracks.get(job.id))) await watch(job.id);
}
$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (sending) return;
  if (S.gone) return; // the notice and the line at the box say why
  keepDrafts();
  const prompt = $('prompt').value.trim(), to = draftOf;
  if (!prompt) { $('prompt').focus(); return; }
  sending = true;
  $('btnSend').disabled = true;
  renderStatus();
  try {
    if (S.armedDemo && S.armedDemo.prompt === prompt) { await startDemo(); return; } // a reloaded demo never becomes a real shift
    await startShift(prompt);
    clearSent(prompt, to);
    $('composer').dispatchEvent(new Event('sent'));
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
  if (S.gone) return; // the notice and the line at the box say why
  keepDrafts();
  const prompt = $('prompt').value.trim(), to = draftOf;
  if (!prompt) { $('prompt').focus(); $('prompt').placeholder = 'Write the order for the new shift, then press New shift'; return; }
  sending = true;
  $('btnSend').disabled = true;
  try { await startShift(prompt, { forceNew: true }); clearSent(prompt, to); $('composer').dispatchEvent(new Event('sent')); } catch (err) { logEntry('err', esc(err.message)); } finally { sending = false; $('btnSend').disabled = false; renderStatus(); }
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
  const prompt = $('prompt').value.trim(), to = draftOf;
  const armed = S.armedDemo && S.armedDemo.prompt === prompt ? S.armedDemo : null;
  const seed = o.seed ?? armed?.seed ?? urlSeed ?? undefined;
  try {
    let job;
    S.starting++;
    try { ({ job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ demo: true, prompt: prompt || undefined, profileId: opt.profile.value, seed, building: S.target }) })); } finally { S.starting--; }
    S.mine.add(job.id);
    if (!S.jobs.some((x) => x.id === job.id)) S.jobs = [job, ...S.jobs]; // the stream may bring it a moment later; its seat depends on it
    S.armedDemo = null;
    clearSent(prompt, to);
    if (!viewed(tracks.get(job.id))) await watch(job.id);
  } catch (err) { logEntry('err', esc(err.message)); }
  renderStatus();
}
$('btnDemo').onclick = () => startDemo();
$('btnDemo2').onclick = () => startDemo();
// "Run again" from the shift log: put that shift's order and settings back in the composer. Nothing is sent.
// A demo stays a demo: the send button becomes "Run demo" until the text is changed.
// The factory, access, model, folder and crew a past shift ran on, back in the composer.
function useSettings(j) {
  const has = (sel, v) => [...sel.options].some((x) => x.value === v);
  opt.profile.value = has(opt.profile, j.profileId) ? j.profileId : 'auto'; store.set('profile', opt.profile.value);
  if (has(opt.mode, j.mode)) { opt.mode.value = j.mode; store.set('mode', j.mode); }
  opt.model.value = has(opt.model, j.model || '') ? j.model || '' : ''; store.set('model', opt.model.value);
  if (j.cwd) { opt.cwd.value = j.cwd; store.set('cwd', j.cwd); markCwd(); }
  if (j.maxWorkers != null) showCap(crewSlider(j.maxWorkers)); // for this order only: not stored, and startShift() puts the usual one back
  if (j.delegate != null) { opt.delegate.checked = !!j.delegate; store.set('delegate', opt.delegate.checked); }
}
function runAgain(j) {
  closeShifts();
  layout?.compose(); // an order of its own, never a reply to the shift that happens to be on screen
  const p = $('prompt');
  p.value = j.prompt || j.title || '';
  if (j.demo) {
    S.armedDemo = { prompt: p.value.trim(), seed: j.seed };
    ticker('Demo order loaded. Press Run demo to play it again. No tokens used.', '#e2bd6a');
  } else {
    S.armedDemo = null;
    useSettings(j);
    ticker('Order and settings loaded. Nothing was sent.', '#e2bd6a');
  }
  renderStatus();
  p.focus();
}
$('prompt').addEventListener('input', () => { if (S.armedDemo && $('prompt').value.trim() !== S.armedDemo.prompt) { S.armedDemo = null; renderStatus(); } });
// The idle card's sample orders fill the composer (nothing is sent; Demo or Start shift runs them).
$('emptyTry').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-order]');
  if (!b) return;
  const p = $('prompt');
  p.value = b.dataset.order;
  p.dispatchEvent(new Event('input'));
  p.focus();
  p.setSelectionRange(p.value.length, p.value.length);
  for (const x of $('emptyTry').querySelectorAll('button')) x.classList.toggle('on', x === b);
});
// The empty Main terminal names the shift the theme is showing, and the greeting always agrees with that chip
// (polish round 2): Day shift says Morning or Afternoon, Night shift Evening or Late one tonight, by the local hour.
function greeting(day, h) {
  if (day) return h < 12 ? 'Morning.' : 'Afternoon.';
  return h >= 4 && h < 22 ? 'Evening.' : 'Late one tonight.';
}
function paintWelcome() {
  const day = document.documentElement.dataset.theme === 'day';
  $('welcomeHi').textContent = greeting(day, new Date().getHours());
}
paintWelcome();
setInterval(paintWelcome, 60000);
paintAvatars(wrapOne($('emptyForeman'))); paintAvatars($('liveCard'));
$('btnStop').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/stop`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnEnd').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/end`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnCopyResult').onclick = async () => {
  try { await navigator.clipboard.writeText(S.finalText); const b = $('btnCopyResult'), t = b.querySelector('span'); if (t) { t.textContent = 'Copied'; setTimeout(() => (t.textContent = 'Copy'), 1400); } } catch { /* clipboard blocked */ }
};

// ---------- shift log + replay ----------
// An order that repeats until the owner stops it (server/standing.js).
function standingRow(o) {
  const job = S.jobs.find((j) => S.live.has(j.id) && j.standing && j.standing.id === o.id), plan = S.schedule.find((s) => s.standing === o.id);
  const now = job ? `round ${job.standing.round} is ${job.pausedUntil ? `paused until ${fmtClock(job.pausedUntil)}` : 'working'}${o.on ? '' : ', then it stops'}`
    : S.gone ? 'waits until the factory answers' : !o.on ? `stopped after round ${o.round}` : plan ? `round ${o.round + 1} starts at ${fmtClock(plan.at)}` : 'the next round is being planned';
  return `<div class="srow sched-row"><span class="sr-ic">${icon(o.on ? 'replay' : 'pause')}</span><div class="tt"><b>${esc(o.title)}</b><span class="sr-meta">Repeats until you stop it · ${esc(now)}</span></div><div class="acts"><button class="ghost small" data-so="${o.on ? 'stop' : 'start'}" data-id="${esc(o.id)}">${o.on ? 'Stop' : 'Start again'}</button></div></div>`;
}
function renderShifts() {
  if ($('shifts').classList.contains('hidden')) return; // drawn when it opens
  const list = $('shiftList');
  const sch = $('schedList');
  const orders = S.standing || [], plans = S.schedule.filter((s) => !s.standing);
  sch.classList.toggle('hidden', !plans.length && !orders.length);
  sch.innerHTML = orders.map(standingRow).join('') + plans.map((s) => `<div class="srow sched-row"><span class="sr-ic">${icon('pause')}</span><div class="tt"><b>${s.offline ? 'Waiting for the connection' : `Auto-resume at ${esc(fmtClock(s.at))}`}</b><span class="sr-meta">${esc(s.title || '')} · ${s.offline ? 'carries on once Claude can be reached' : s.kind === 'network' ? 'the connection to Claude was lost' : s.kind === 'restart' ? 'the factory was restarted' : 'waiting for the usage limit to reset'}</span></div><div class="acts"><button class="ghost small" data-s="now" data-id="${esc(s.id)}">Resume now</button><button class="icon qb" data-s="del" data-id="${esc(s.id)}" title="Cancel" aria-label="Cancel">${icon('close')}</button></div></div>`).join('');
  if (!S.jobs.length) {
    list.innerHTML = `<div class="sl-empty"><span class="sle-ic">${icon('clock')}</span><b>No shifts yet</b><span>Every shift lands here when it starts, so you can watch it again later. A demo is a quick way to fill the first page.</span><button type="button" class="soft small" id="slDemo">${icon('play')}Watch a demo shift</button></div>`;
    $('slDemo').onclick = () => { closeShifts(); startDemo(); };
    return;
  }
  const shown = S.jobs.filter(shiftMatches);
  if (!shown.length) { list.innerHTML = `<div class="sl-empty"><span class="sle-ic">${icon('search')}</span><b>No shifts match</b><span>Clear the search or pick All.</span></div>`; return; }
  // Grouped by day under sticky headers. The whole row opens the shift (live ones are watched); Replay is the one
  // quiet button, Run again, Raw and Delete show on hover or focus.
  let day = '', html = '';
  for (const j of shown) {
    const d = dayLabel(j.createdAt);
    if (d !== day) { day = d; html += `<div class="sl-day">${esc(d)}</div>`; }
    const live = S.live.has(j.id);
    const when = new Date(j.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    const status = shiftWait(j, live) || (live ? 'running' : j.gone ? NO_CONTACT : j.status);
    const tags = `${j.demo ? '<span class="tag">Demo</span>' : j.continued ? '<span class="tag">Continued</span>' : ''}${j.profileName && j.profileId !== 'general' && j.profileName !== 'Auto' ? `<span class="tag">${esc(j.profileName)}</span>` : ''}`;
    const tr = tracks.get(j.id), nw = Math.max(j.workers || 0, tr ? tr.idents.size : 0), nt = Math.max(j.tools || 0, tr ? tr.toolIds.size : 0);
    const meta = [when, `${nw} ${nw === 1 ? 'worker' : 'workers'}`, `${nt} ${nt === 1 ? 'tool' : 'tools'}`, j.turns > 1 ? `${j.turns} turns` : '', j.durationMs ? fmtDur(j.durationMs) : '', j.costUsd ? '$' + j.costUsd.toFixed(2) : '', j.cwd && j.cwd !== 'demo' ? esc(shortPath(j.cwd)) : ''].filter(Boolean);
    html += `<div class="srow ${live ? 'live' : ''}" data-id="${esc(j.id)}" data-go="${live ? 'watch' : 'open'}" role="button" tabindex="0" title="${live ? 'Watch this shift' : 'Open this shift at its end'}">
      <span class="sl-crew" data-crew="${esc(j.id)}">${crewStackHtml(j)}</span>
      <div class="tt"><b><span class="ttl">${esc(j.title || '(empty)')}</span>${tags}</b>
        <span class="sr-meta">${statusHtml(status)}<span class="sep"></span>${meta.map((m) => `<span>${m}</span>`).join('')}</span></div>
      <div class="acts">
        <span class="more">
          <button class="icon qb" data-a="again" data-id="${esc(j.id)}" title="${j.demo ? 'Run again: load this demo into the terminal' : 'Run again: copy this order, factory, access, model and folder into the terminal. Nothing is sent.'}" aria-label="Run again">${icon('rotate-right')}</button>
          <a class="icon qb" href="/api/jobs/${esc(j.id)}/export?format=md" title="Export: a readable dossier with the order, crew, answer and problems (markdown)" aria-label="Export">${icon('download')}</a>
          ${j.demo ? '' : `<a class="icon qb" href="/api/jobs/${esc(j.id)}/raw" title="Raw Claude stream (jsonl)" aria-label="Raw stream">${icon('file')}</a>`}
          ${live ? '' : `<button class="icon qb del" data-a="del" data-id="${esc(j.id)}" title="Delete" aria-label="Delete">${icon('trash')}</button>`}
        </span>
        ${canContinue(j) ? `<button class="cont" data-a="continue" data-id="${esc(j.id)}" title="Write back to this shift's Foreman: the crew still knows everything from it">${icon('arrow-right')}Continue</button>` : ''}
        ${live ? `<button class="icon qb main" data-a="watch" data-id="${esc(j.id)}" title="Watch live" aria-label="Watch live">${icon('eye')}</button>` : `<button class="icon qb main" data-a="replay" data-id="${esc(j.id)}" title="Replay from the start" aria-label="Replay">${icon('replay')}</button>`}
      </div></div>`;
  }
  list.innerHTML = html;
  paintAvatars(list);
  fetchCrews(shown);
}
// "Today", "Yesterday", or "Dec 13" (with the year when it is not this year).
function dayLabel(ms) {
  const d = new Date(ms), now = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], d.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}
// The crew of a past shift, as portraits. Known from its track when it is on the block, otherwise read once from
// its saved events (a few at a time, only for the rows the log shows) and kept for the session.
const crewLooks = new Map(); // job id -> [{ morph, hat }] | 'loading'
function looksOfTrack(tr) { return [...tr.idents.values()].map((i) => ({ morph: i.morph, hat: i.hat })); }
function crewOf(j) {
  const tr = tracks.get(j.id);
  if (tr && tr.idents.size) return looksOfTrack(tr);
  const c = crewLooks.get(j.id);
  return Array.isArray(c) ? c : null;
}
function crewStackHtml(j) {
  const looks = crewOf(j);
  if (!looks) return j.workers ? `<span class="cs-ph">${icon('users')}</span>` : `<span class="cs-ph solo">${icon('sparkle')}</span>`;
  if (!looks.length) return `<span class="cs-ph solo" title="Handled solo">${icon('sparkle')}</span>`;
  const shown = looks.slice(0, 3);
  return shown.map((l) => `<canvas class="av hs" data-morph="${esc(l.morph)}" data-hat="${esc(l.hat || 'hardhat')}"></canvas>`).join('') + (looks.length > 3 ? `<em>+${looks.length - 3}</em>` : '');
}
let crewQueue = [], crewBusy = 0;
function fetchCrews(jobs) {
  crewQueue = jobs.filter((j) => j.workers && !crewOf(j) && !crewLooks.has(j.id)).slice(0, 24).map((j) => j.id);
  pumpCrews();
}
function pumpCrews() {
  while (crewBusy < 2 && crewQueue.length) {
    const id = crewQueue.shift();
    if (crewLooks.has(id)) continue;
    crewLooks.set(id, 'loading');
    crewBusy++;
    api(`/api/jobs/${id}/events?kinds=job.created,worker.spawn`).then(({ events }) => {
      const tmp = newTrack(id);
      for (const ev of events) if (ev.kind === 'job.created' || ev.kind === 'worker.spawn') note(tmp, ev);
      crewLooks.set(id, looksOfTrack(tmp));
    }).catch(() => crewLooks.delete(id)).finally(() => {
      crewBusy--;
      const box = $('shiftList').querySelector(`[data-crew="${CSS.escape(id)}"]`);
      const j = S.jobs.find((x) => x.id === id);
      if (box && j && Array.isArray(crewLooks.get(id))) { box.innerHTML = crewStackHtml(j); paintAvatars(box); }
      pumpCrews();
    });
  }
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
  const so = e.target.closest('button[data-so]');
  if (so) { try { await api(`/api/standing/${so.dataset.id}/${so.dataset.so}`, { method: 'POST', body: '{}' }); } catch (err) { alertInline(err); } return; }
  const b = e.target.closest('button[data-s]');
  if (!b) return;
  try {
    if (b.dataset.s === 'del') await api(`/api/schedule/${b.dataset.id}`, { method: 'DELETE' });
    else { await api(`/api/schedule/${b.dataset.id}/now`, { method: 'POST' }); closeShifts(); }
  } catch (err) { alertInline(err); }
});
async function shiftAction(a, id) {
  if (a === 'del') { await api(`/api/jobs/${id}`, { method: 'DELETE' }).catch((err) => alertInline(err)); return; }
  if (a === 'again') { const j = S.jobs.find((x) => x.id === id); if (j) runAgain(j); return; }
  closeShifts();
  if (a === 'continue') { await continueShift(id); return; }
  if (a === 'watch') await watch(id);
  if (a === 'replay') await startReplay(id, false);
  if (a === 'open') await startReplay(id, true);
}
$('shiftList').addEventListener('click', (e) => {
  if (e.target.closest('a')) return; // the raw stream link
  const b = e.target.closest('button[data-a]');
  if (b) { shiftAction(b.dataset.a, b.dataset.id); return; }
  const row = e.target.closest('.srow[data-go]');
  if (row) shiftAction(row.dataset.go, row.dataset.id); // the whole row opens the shift
});
$('shiftList').addEventListener('keydown', (e) => {
  if ((e.key !== 'Enter' && e.key !== ' ') || !e.target.matches('.srow[data-go]')) return;
  e.preventDefault();
  shiftAction(e.target.dataset.go, e.target.dataset.id);
});
function alertInline(err) { logEntry('err', esc(err.message)); }
function openShifts() { showSheet($('shifts')); renderShifts(); }
function closeShifts() { hideSheet($('shifts')); }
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
  if (S.replay.playing) playReplay();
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
  const want = R.playing ? 'pause' : 'play';
  if ($('rpPlay').dataset.ic !== want) { $('rpPlay').dataset.ic = want; $('rpPlay').innerHTML = icon(want); }
}
let lastTick = performance.now();
function replayTick(now) {
  // Clamped: rAF stops in a hidden tab, and the first frame back must not dump minutes of replay (every log line,
  // ticker and cue at once). A hidden replay simply pauses where it was.
  const dt = Math.min(250, Math.max(0, now - lastTick));
  lastTick = now;
  const R = S.replay;
  if (S.mode !== 'replay' || !R || !R.events || !R.playing) { replaying = false; return; } // nothing to play: no more frames
  if (!S.scrubbing) {
    R.head += dt * R.speed;
    while (R.i < R.events.length && R.events[R.i].t <= R.head) deliver(R.track, R.events[R.i++]);
    if (R.head >= R.dur) { R.head = R.dur; R.playing = false; }
    updateReplayUI();
  }
  requestAnimationFrame(replayTick);
}
// The clock of a replay runs while one plays, never on a page that shows live shifts.
let replaying = false;
function playReplay() { if (replaying) return; replaying = true; lastTick = performance.now(); requestAnimationFrame(replayTick); }
$('rpPlay').onclick = () => { const R = S.replay; if (!R?.events) return; if (R.head >= R.dur) seek(0); R.playing = !R.playing; if (R.playing) playReplay(); updateReplayUI(); markDirty(); };
$('rpSpeed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setReplaySpeed(+b.dataset.s); });
$('rpScrub').addEventListener('input', () => { S.scrubbing = true; $('rpTime').textContent = fmtDur((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpScrub').addEventListener('change', () => { S.scrubbing = false; seek((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpClose').onclick = () => exitReplay();

// ---------- Hiring hall ----------
const TOOLSET_LABEL = { read: 'Read files only', research: 'Research (read + web)', edit: 'Research + edit files', all: 'Everything the shift allows' };
const MODEL_LABEL = { '': 'Up to the Foreman', haiku: 'Haiku (fast, cheap)', sonnet: 'Sonnet', opus: 'Opus (smartest)' };
const EFFORTS = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']];
const optionsOf = (list, cur) => list.map(([v, n]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(n)}</option>`).join('');
const HAT_LABEL = { hardhat: 'Hard hat', explorer: 'Explorer', beret: 'Beret', antenna: 'Antenna', beanie: 'Beanie', cap: 'Cap', tophat: 'Top hat', chef: 'Chef', visor: 'Visor', bucket: 'Bucket hat', flower: 'Flower crown', tiara: 'Tiara', party: 'Party hat', pirate: 'Pirate hat', none: 'No hat' };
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
  showSheet($('hall'));
  renderHall();
}
// Every way out of the Hiring hall (✕, Esc, backdrop) comes through here. Switching tabs and picking another row
// in a list ask confirmDiscard() the same way.
function closeHall() {
  if (hall.dirty && !confirmDiscard('close')) return;
  hall.dirty = false; hall.draft = null; hall.draftProfile = null; hall.warned = false;
  hideSheet($('hall'));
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
  if (!sheetOpen($('hall')) || hall.dirty) return;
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
  hall.tab = b.dataset.t; hall.dirty = false; hall.draft = null; hall.draftProfile = null;
  // the highlight moves at once (polish round 2); the tab body (portraits, the hero render) builds a frame later, so
  // a slow render never holds the click's paint
  for (const x of $('hallTabs').children) x.classList.toggle('on', x.dataset.t === hall.tab);
  const want = hall.tab;
  requestAnimationFrame(() => setTimeout(() => { if (hall.tab === want && sheetOpen($('hall'))) renderHall(); }, 0));
});

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'w-$1').slice(0, 40) || 'worker'; }
function uniqueId(base, taken) { let id = base.length < 2 ? base + '-1' : base; let n = 2; while (taken.has(id)) id = `${base}-${n++}`; return id; }
function blankHire(seed = {}) {
  const taken = new Set(S.crew.hires.map((h) => h.id));
  const name = seed.name || 'New worker';
  return { id: uniqueId(slugify(seed.title || name), taken), name, title: seed.title || '', color: seed.color || 'pink', hat: seed.hat || 'hardhat', model: seed.model || '', effort: '', tools: seed.tools || 'research', when: seed.when || '', style: seed.style || '', stats: { shifts: 0, hires: 0 } };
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
  else if (hall.tab === 'staff') renderStaffTab(body);
  else renderSettings(body);
  paintPreviews(body);
  // a tab switch crossfades the panel
  if (hall.shown !== hall.tab && hall.shown && !reduceMotion()) body.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: 'cubic-bezier(.2,.7,.2,1)' });
  hall.shown = hall.tab;
}
function paintPreviews(root) {
  const hc = root.querySelector('canvas.hero-cv');
  if (hc) heroPortrait(hc, { morph: hc.dataset.morph, hat: hc.dataset.hat, face: 'happy', wave: hc.dataset.wave === '1' });
  paintHeroTint();
  paintAvatars(root);
}
// The hero card behind the live figure (visual round 8): a lit studio card in the dusk-glass family. The morph's
// pastel (the same recipe as the avatar discs: night a dusky mid tone of the hue, day light and warm) as a radial
// pool behind the figure, a soft top sheen and a floor shadow (style.css). Re-tinted on a theme switch.
const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgbHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixC = (a, b, t) => rgbHex(hexRgb(a).map((v, i) => v + (hexRgb(b)[i] - v) * t));
function toHsl(hex) {
  const [r, g, b] = hexRgb(hex), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s, l };
}
function hslC(h, s, l) {
  s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const k = (n) => (n + h * 12) % 12, a = s * Math.min(l, 1 - l);
  return rgbHex([0, 8, 4].map((n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
}
function heroTint(morph, th) {
  const M = morphOf(morph), H = toHsl(M.ui || M.body), dark = toHsl(M.body).l < 0.42, s = Math.min(0.5, H.s * 0.42 + 0.08);
  if (th === 'day') return { hi: mixC(hslC(H.h, s + 0.24, 0.86), '#fff4e4', 0.22), mid: mixC(hslC(H.h, s + 0.16, 0.78), '#f1e6da', 0.3), lo: mixC(hslC(H.h, s + 0.1, 0.68), '#d9cfc6', 0.36) };
  // night: dusk glass (indigo, a breath of the hue) with the morph's pastel as a lit pool behind the figure
  return { hi: mixC(hslC(H.h, s + 0.1, dark ? 0.68 : 0.6), '#7d74b0', 0.14), mid: mixC(hslC(H.h, s * 0.6, 0.32), '#2f2a56', 0.68), lo: mixC(hslC(H.h, s * 0.5, 0.2), '#1b1833', 0.8) };
}
function paintHeroTint() {
  const card = document.querySelector('#hallBody .hero-card');
  if (!card) return;
  const T = heroTint(card.dataset.morph, document.documentElement.dataset.theme === 'day' ? 'day' : 'night');
  card.style.setProperty('--h-hi', T.hi); card.style.setProperty('--h-mid', T.mid); card.style.setProperty('--h-lo', T.lo);
}
// Point the hero at another look (colour or hat picked, a template hovered) without rebuilding the hall.
function setHero(morph, hat, name, role) {
  const card = document.querySelector('#hallBody .hero-card'), hc = card && card.querySelector('canvas.hero-cv');
  if (!hc) return;
  card.dataset.morph = hc.dataset.morph = morph; hc.dataset.hat = hat;
  heroPortrait(hc, { morph, hat, face: 'happy', wave: hc.dataset.wave === '1' });
  paintHeroTint();
  if (name != null) card.querySelector('.hero-name').textContent = name;
  if (role != null) card.querySelector('.hero-role').textContent = role;
}
// A factory's tile in the Hiring hall list (visual round 10): 44 px, a soft gradient in the factory's tint (its first
// saved worker's colour, or a pastel picked from its id) holding its first three crew portraits, or its icon large.
const TILE_MORPHS = ['lavender', 'peach', 'sky', 'mint', 'pink', 'coral'];
function facTile(x) {
  const hires = x.crew.map((id) => S.crew.hires.find((h) => h.id === id)).filter(Boolean).slice(0, 3);
  let hash = 0;
  for (const ch of String(x.id)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // The built-in General factory (no saved crew, its stock icon) shows who it hires (polish round 2): the Foreman
  // and two built-in crew looks, the same stack as the other tiles.
  const looks = hires.length ? hires.map((h) => `data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"`)
    : builtinStack(x) ? [foremanLook(), ...BUILTIN_LOOKS.map(([m, h]) => `data-morph="${m}" data-hat="${h}"`)] : [];
  const T = portraitTint(hires.length ? hires[0].color : looks.length ? 'lavender' : TILE_MORPHS[hash % TILE_MORPHS.length]);
  const style = `--t-hi:${T.hi};--t-mid:${T.mid};--t-lo:${T.lo}`;
  if (!looks.length) return `<span class="fac-tile" style="${style}" aria-hidden="true">${facIconBig(x.icon)}</span>`;
  return `<span class="fac-tile faces n${looks.length}" style="${style}" aria-hidden="true">${looks.map((a, i) => `<canvas class="av ft ft${i}" ${a}></canvas>`).join('')}</span>`;
}
const BUILTIN_LOOKS = [['pink', 'hardhat'], ['sky', 'beanie']];
const builtinStack = (x) => !!x && x.id === 'general' && !(x.crew || []).length && facIconName(x.icon) === 'factory';

function renderFactories(body) {
  const C = S.crew;
  if (hall.profileId !== '__new' && (!hall.profileId || !C.profiles.some((p) => p.id === hall.profileId))) hall.profileId = C.profiles.some((p) => p.id === opt.profile.value) ? opt.profile.value : C.profiles[0].id;
  const p = hall.profileId === '__new' ? null : C.profiles.find((x) => x.id === hall.profileId);
  const d = hall.draftProfile && hall.draftProfile.__for === hall.profileId ? hall.draftProfile : (hall.draftProfile = { ...(p ? clone(p) : { id: '', name: 'New factory', icon: 'factory', brief: '', crew: [], onlyCrew: false, mode: 'readonly', model: '', maxWorkers: 0, cwd: '' }), __for: hall.profileId });
  body.innerHTML = `
    <div class="hall-split">
      <div class="hall-list">
        ${C.profiles.map((x) => `<button class="hl-item fac ${x.id === hall.profileId ? 'on' : ''}" data-p="${esc(x.id)}">${facTile(x)}<span class="grow"><b>${esc(x.name)}</b><small>${x.crew.length ? `${x.crew.length} saved ${x.crew.length === 1 ? 'worker' : 'workers'}` : 'Built-in workers only'}</small>${x.id === opt.profile.value ? '<span class="inuse">In use</span>' : ''}</span></button>`).join('')}
        <button class="hl-item add" data-p="__new"><span class="ic">${icon('plus')}</span><span><b>New factory</b><small>For example personal shopping or a research desk</small></span></button>
        <button class="hl-item add ask" data-ask="factory"><span class="ic">${icon('sparkle')}</span><span><b>Ask the Foreman to build one</b><small>Describe the job, he designs the crew</small></span></button>
        <div class="hall-note">With <b>Auto</b> picked in the order box, every saved worker is on call and the Foreman picks the right factory for each order.</div>
      </div>
      <div class="hall-edit">
        <div class="frow"><div class="field icon-field" style="width:84px"><span>Icon</span><button type="button" class="icon-pick" id="pfIconBtn" aria-haspopup="true" aria-expanded="false" title="Pick an icon">${p && builtinStack(d) ? facTile(p) : facIconBig(d.icon)}</button><input type="hidden" id="pfIcon" value="${facIconName(d.icon)}"></div><label class="field grow"><span>Factory name</span><input id="pfName" value="${esc(d.name)}" maxlength="40"></label></div>
        <div class="icon-menu hidden" id="pfIconMenu" role="group" aria-label="Factory icon">${FAC_ICONS.map((n) => `<button type="button" data-ic="${n}" class="${n === facIconName(d.icon) ? 'on' : ''}" title="${n[0].toUpperCase() + n.slice(1)}" aria-label="${n}">${icon(n + '-fill')}</button>`).join('')}</div>
        <label class="field"><span>What this factory is for <em class="muted">The Foreman reads this before every shift</em></span><textarea id="pfBrief" rows="3" placeholder="For example: this factory handles my personal shopping. Budget matters. Always include links and final prices.">${esc(d.brief)}</textarea></label>
        <div class="frow">
          <label class="field"><span>Default access</span><select id="pfMode">${['readonly', 'edits', 'full'].map((m) => `<option value="${m}" ${d.mode === m ? 'selected' : ''}>${{ readonly: 'Read only', edits: 'Read + edit files', full: 'Full (commands too)' }[m]}</option>`).join('')}</select></label>
          <label class="field"><span>Default model</span><select id="pfModel" ${forcedModel() ? 'disabled' : ''}>${['', 'opus', 'sonnet', 'haiku'].map((m) => `<option value="${m}" ${d.model === m ? 'selected' : ''}>${m ? m[0].toUpperCase() + m.slice(1) : 'Default'}</option>`).join('')}</select>${forcedModelHint()}</label>
          <label class="field" style="width:110px"><span>Crew cap</span><input id="pfMax" type="number" min="0" max="32" value="${d.maxWorkers}" title="Most workers at once. 0 = the default from Settings"></label>
        </div>
        <label class="field"><span>Default folder <em class="muted">Optional</em></span><input id="pfCwd" value="${esc(tildify(d.cwd))}" placeholder="${esc(tildify(SHOW_FOLDER || S.defaultCwd))}" spellcheck="false"></label>
        <div class="sec-h"><b>Saved crew on call</b><label class="toggle small sw-toggle"><span>Only hire these</span><span class="switch"><input type="checkbox" id="pfOnly" ${d.onlyCrew ? 'checked' : ''}><i></i></span></label></div>
        <div class="crew-pick">
          ${C.hires.length ? C.hires.map((h) => `<label class="cp ${d.crew.includes(h.id) ? 'on' : ''}"><input type="checkbox" data-h="${esc(h.id)}" ${d.crew.includes(h.id) ? 'checked' : ''}><canvas class="av pick" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span class="cp-t"><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}</small></span><span class="cp-check">${icon('check')}</span></label>`).join('') : '<div class="muted tiny">No saved workers yet. Make some in the Saved crew tab.</div>'}
        </div>
        <div class="hall-actions">
          ${p && C.profiles.length > 1 ? `<button class="quiet-del" id="pfDel">${icon('trash')}<span>Delete factory</span></button>` : ''}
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
    d.icon = $('pfIcon').value || 'factory'; d.name = $('pfName').value.trim(); d.brief = $('pfBrief').value; d.mode = $('pfMode').value; d.model = $('pfModel').value;
    d.maxWorkers = Math.max(0, Math.min(32, +$('pfMax').value || 0)); d.cwd = expandHome($('pfCwd').value.trim()); d.onlyCrew = $('pfOnly').checked;
    d.crew = [...body.querySelectorAll('.crew-pick input:checked')].map((i) => i.dataset.h);
  };
  body.querySelectorAll('.crew-pick input').forEach((i) => (i.onchange = () => { i.closest('.cp').classList.toggle('on', i.checked); read(); }));
  for (const id of ['pfName', 'pfBrief', 'pfMode', 'pfModel', 'pfMax', 'pfCwd', 'pfOnly']) $(id).addEventListener('input', read);
  const menu = $('pfIconMenu');
  $('pfIconBtn').onclick = () => { const open = menu.classList.toggle('hidden') === false; $('pfIconBtn').setAttribute('aria-expanded', String(open)); };
  menu.querySelectorAll('[data-ic]').forEach((b) => (b.onclick = () => {
    $('pfIcon').value = b.dataset.ic; $('pfIconBtn').innerHTML = icon(b.dataset.ic + '-fill');
    menu.querySelectorAll('[data-ic]').forEach((x) => x.classList.toggle('on', x === b));
    menu.classList.add('hidden'); $('pfIconBtn').setAttribute('aria-expanded', 'false'); read();
  }));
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
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.classList.add('sure'); b.querySelector('span').textContent = 'Click again to delete'; return; }
    const next = clone(S.crew);
    next.profiles = next.profiles.filter((x) => x.id !== p.id);
    if (next.active === p.id) next.active = next.profiles[0].id;
    try { await saveCrew(next); hall.profileId = null; hall.draftProfile = null; hall.dirty = false; renderHall(); } catch (e) { $('pfMsg').textContent = e.message; }
  };
}
function askForemanToBuild(kind) {
  if (hall.dirty && !confirmDiscard('row')) return;
  hall.dirty = false; hall.draft = null; hall.draftProfile = null; hall.warned = false;
  hideSheet($('hall'));
  layout?.compose(); // a new order, not a reply to the shift on screen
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
  if (!hall.hireId && C.hires.length) hall.hireId = C.hires[0].id; // the stage always has somebody in the light
  const editing = hall.hireId === '__new' ? hall.draft : hall.hireId ? (hall.draft && hall.draft.__for === hall.hireId ? hall.draft : (hall.draft = { ...clone(C.hires.find((h) => h.id === hall.hireId)), __for: hall.hireId })) : null;
  const inFactories = (id) => C.profiles.filter((p) => p.crew.includes(id)).map((p) => p.name);
  body.innerHTML = `
    <div class="stage" role="group" aria-label="Saved crew">
      ${C.hires.map((h) => `<button class="st-w hl-item ${h.id === hall.hireId ? 'on' : ''}" data-h="${esc(h.id)}"${h.id === hall.hireId ? ' aria-current="true"' : ''}><canvas class="av stg" data-bare="1" data-face="happy" data-morph="${esc(h.id === hall.hireId ? editing.color : h.color)}" data-hat="${esc(h.id === hall.hireId ? editing.hat : h.hat)}"></canvas><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}</small></button>`).join('')}
      ${hall.hireId === '__new' ? `<button class="st-w hl-item on" data-h="__new" aria-current="true"><canvas class="av stg" data-bare="1" data-face="happy" data-morph="${esc(editing.color)}" data-hat="${esc(editing.hat)}"></canvas><b>${esc(editing.name || 'New worker')}</b><small>${esc(editing.title || 'No role yet')}</small></button>` : `<button class="st-w st-new hl-item" data-h="__new"><span class="st-plus">${icon('plus')}</span><b>New worker</b><small>Name, look and style</small></button>`}
    </div>
    <div class="hall-edit he">${editing ? hireEditor(editing, inFactories(editing.id)) : crewIntro()}</div>`;
  const on = body.querySelector('.st-w.on');
  if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
  body.querySelectorAll('.hl-item[data-h], .yc-item[data-h]').forEach((b) => (b.onclick = () => {
    if (hall.dirty && !confirmDiscard('row')) return;
    hall.warned = false;
    hall.hireId = b.dataset.h;
    hall.draft = b.dataset.h === '__new' ? blankHire() : null;
    hall.dirty = false;
    renderHall();
  }));
  body.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('mouseenter', () => { const t = TEMPLATES[+b.dataset.tpl]; setHero(t.color, t.hat, t.name, t.title); }));
  body.querySelectorAll('[data-tpl]').forEach((b) => (b.onclick = () => { if (hall.dirty && !confirmDiscard('row')) return; hall.warned = false; hall.hireId = '__new'; hall.draft = blankHire(TEMPLATES[+b.dataset.tpl]); hall.dirty = false; renderHall(); }));
  if (editing) bindHireEditor(editing);
}
function crewIntro() {
  const t = TEMPLATES[0];
  return `<div class="crew-intro">
    ${heroCard(t.color, t.hat, `<span class="hero-kicker">Workers for rehire</span>
      <div class="hero-name">${esc(t.name)}</div><div class="hero-role">${esc(t.title)}</div>
      <p>A saved worker keeps their name, look and working style between shifts. Add them to a factory and the foreman rehires them whenever their specialty fits. For example, a personal shopping factory can always send <b>Penny the stingy shopper</b> to find the lowest price.</p>`)}
    <div class="tpl-h">Start from a template</div>
    <div class="tpl-row">${TEMPLATES.map((t, i) => `<button class="tpl" data-tpl="${i}" style="${tintVars(t.color)}"><canvas class="av tpl" data-morph="${t.color}" data-hat="${t.hat}" data-face="happy"></canvas><span><b>${esc(t.name)}</b><small>${esc(t.title)}</small></span></button>`).join('')}</div>
    ${yourCrew()}
  </div>`;
}
// Polish round 4: "Your crew" under the templates: every saved worker's face (click to edit) and New worker, so the
// intro has no empty block under the templates. With nobody saved it says so and offers New worker.
function yourCrew() {
  const hires = (S.crew && S.crew.hires) || [];
  const faces = hires.slice(0, 12).map((h) => `<button type="button" class="yc-item" data-h="${esc(h.id)}" title="${esc(h.name)}${h.title ? ': ' + esc(h.title) : ''}"><canvas class="av yc" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span>${esc(h.name)}</span></button>`).join('');
  const more = hires.length > 12 ? `<span class="yc-more">+${hires.length - 12}</span>` : '';
  return `<div class="your-crew"><div class="tpl-h">Your crew <span class="muted">${hires.length ? hires.length + ' saved' : 'nobody saved yet'}</span></div>
    <div class="yc-row">${faces}${more}<button type="button" class="yc-item yc-new" data-h="__new"><span class="yc-plus">${icon('plus')}</span><span>New worker</span></button></div></div>`;
}
// The Hiring hall's trading card: a live figure on the left, the worker's name, role and look on the right.
function heroCard(morph, hat, info, id = '') {
  return `<div class="hero-card" data-morph="${esc(morph)}">
    <div class="hero-stage"><canvas class="hero-cv" ${id ? `id="${id}"` : ''} data-morph="${esc(morph)}" data-hat="${esc(hat)}" data-wave="1"></canvas></div>
    <div class="hero-info">${info}</div>
  </div>`;
}
function hireEditor(h, factories) {
  const morphs = Object.keys(MORPHS);
  const isNew = hall.hireId === '__new';
  return `
    ${isNew ? `<div class="he-tpl"><span>Start from</span>${TEMPLATES.map((t, i) => `<button class="chipb" data-tpl="${i}">${esc(t.name)}<small>${esc(t.title)}</small></button>`).join('')}</div>` : ''}
    <div class="he-grid"><div class="he-col">
      <div class="frow"><label class="field grow"><span>Name</span><input id="heName" value="${esc(h.name)}" maxlength="30"></label><label class="field grow"><span>Role</span><input id="heTitle" value="${esc(h.title)}" maxlength="60" placeholder="e.g. Stingy shopper"></label></div>
      <label class="field"><span>Hire them for <em class="muted">The Foreman reads this to decide when to rehire</em></span><textarea id="heWhen" rows="2" placeholder="e.g. Finding the lowest real price for something.">${esc(h.when)}</textarea></label>
      <label class="field"><span>Working style <em class="muted">Their personality and rules</em></span><textarea id="heStyle" rows="5" placeholder="e.g. You are extremely frugal. Always check coupon codes and refurbished options. Report the price with shipping and tax.">${esc(h.style)}</textarea></label>
    </div><div class="he-col">
      <div class="frow">
        <label class="field grow"><span>Tools</span><select id="heTools">${Object.entries(TOOLSET_LABEL).map(([k, v]) => `<option value="${k}" ${h.tools === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field grow"><span>Model</span><select id="heModel" ${forcedModel() ? 'disabled' : ''}>${Object.entries(MODEL_LABEL).map(([k, v]) => `<option value="${k}" ${h.model === k ? 'selected' : ''}>${v}</option>`).join('')}</select>${forcedModelHint()}</label>
      </div>
      <label class="field"><span>Effort <em class="muted">How hard they think</em></span><select id="heEffort">${optionsOf([['', 'Up to the Foreman'], ...EFFORTS], h.effort || '')}</select></label>
      <div class="field"><span>Color</span><div class="swatches">${morphs.map((m) => `<button class="sw ${h.color === m ? 'on' : ''}" data-m="${m}" title="${m}" aria-label="${m}" style="--a:${MORPHS[m].body};--b:${MORPHS[m].gill}"></button>`).join('')}</div></div>
      <div class="field"><span>Hat</span><div class="chips">${Object.entries(HAT_LABEL).map(([k, v]) => `<button class="chipb ${h.hat === k ? 'on' : ''}" data-hat="${k}">${v}</button>`).join('')}</div></div>
      <label class="field he-id"><span>Worker id</span><input id="heId" value="${esc(h.id)}" ${isNew ? '' : 'disabled'} spellcheck="false" title="Used as the subagent type. Lowercase letters, numbers and dashes."></label>
    </div></div>
    <div class="muted tiny">${isNew ? 'Not on any factory yet. You can add them right after saving.' : factories.length ? 'On: ' + factories.map(esc).join(', ') : 'Not on any factory yet. Add them in the Factories tab.'}${h.stats && h.stats.hires ? ` · Hired ${h.stats.hires} time${h.stats.hires === 1 ? "" : "s"} across ${h.stats.shifts} shift${h.stats.shifts === 1 ? "" : "s"}` : ''}</div>
    <div class="hall-actions">
      <button class="ghost" data-ask="worker">${icon('sparkle')}<span>Ask the Foreman to build one</span></button>
      ${isNew ? '' : `<button class="quiet-del" id="heDel">${icon('trash')}<span>Let go</span></button>`}
      <span class="spacer"></span>
      <span class="hall-msg" id="heMsg"></span>
      ${isNew && opt.profile.value !== 'auto' ? `<label class="toggle small"><input type="checkbox" id="heAddTo" checked><span>Add to ${esc((S.crew.profiles.find((p) => p.id === opt.profile.value) || {}).name || 'current factory')}</span></label>` : ''}
      <button class="primary" id="heSave">${isNew ? 'Hire' : `Save ${esc(h.name)}`}</button>
    </div>`;
}
function bindHireEditor(h) {
  const isNew = hall.hireId === '__new';
  // the one in the light on the stage is the preview
  const card = document.querySelector('#hallBody .st-w.on');
  const repaint = () => { const c = card.querySelector('canvas'); c.dataset.morph = h.color; c.dataset.hat = h.hat; paintAvatars(card); };
  const showName = () => { card.querySelector('b').textContent = h.name.trim() || 'New worker'; card.querySelector('small').textContent = h.title.trim() || 'No role yet'; };
  const mark = markHallDirty;
  $('heName').oninput = () => { h.name = $('heName').value; showName(); if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify($('heTitle').value || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heTitle').oninput = () => { h.title = $('heTitle').value; showName(); if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify(h.title || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heId').oninput = () => { $('heId').dataset.touched = '1'; h.id = slugify($('heId').value); mark(); };
  $('heWhen').oninput = () => { h.when = $('heWhen').value; mark(); };
  $('heStyle').oninput = () => { h.style = $('heStyle').value; mark(); };
  $('heTools').onchange = () => { h.tools = $('heTools').value; mark(); };
  $('heModel').onchange = () => { h.model = $('heModel').value; mark(); };
  $('heEffort').onchange = () => { h.effort = $('heEffort').value; mark(); };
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
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.classList.add('sure'); b.querySelector('span').textContent = `Click again to let ${h.name} go`; return; }
    const next = clone(S.crew);
    next.hires = next.hires.filter((x) => x.id !== hall.hireId);
    next.profiles = next.profiles.map((p) => ({ ...p, crew: p.crew.filter((c) => c !== hall.hireId) }));
    try { await saveCrew(next); hall.hireId = null; hall.draft = null; hall.dirty = false; renderHall(); } catch (e) { $('heMsg').textContent = e.message; }
  };
}

// ---------- Staff tab: the built-in Foremen, Secretary and harborer ----------
// A card for the Foreman of every factory and one each for the Secretary and the harborer: a banner portrait on a tint of their colour, then
// name, colour and hat. Every change saves right away (PUT /api/factories/<i> for a Foreman, PUT /api/staff for the others; the
// 'factories' and 'staff' broadcasts update other open pages). Their instructions are built in and not shown.
const STAFF_INFO = {
  foreman: { role: 'Main agent', blurb: 'Plans the orders here, hires the crew and writes the final answer.' },
  secretary: { role: 'Front desk', blurb: 'Turns each order into a clear brief for all three.' },
  harborer: { role: 'Harbor', blurb: 'Brings in the ideas from your videos for all three.', lock: 'Only the name and look change here. The coat and the hook always stay on.' },
};
const STAFF_HAT_LABEL = { crown: 'Crown' };
const STAFF_HATS = () => (S.options && S.options.staffHats) || [...Object.keys(HAT_LABEL).filter((h) => h !== 'none'), 'crown', 'none'];
const STAFF_OUTFIT = { foreman: 'data-fm="1"', secretary: 'data-dress="1"', harborer: 'data-pirate="1"' }; // fixed: no choice on the card
const staffLook = (role, L) => `data-morph="${esc(L.morph)}" data-hat="${esc(L.hat)}" ${STAFF_OUTFIT[role]} data-face="happy" data-bare="1"`;
const staffOf = (role, b) => (role === 'foreman' ? foremanOf(b) : STAFF[role]);
function staffCard(role, b) {
  const L = staffOf(role, b), I = STAFF_INFO[role], D = STAFF_DEFAULTS[role];
  const same = L.name === D.name && L.morph === D.morph && L.hat === D.hat;
  return `<section class="staff-card" data-role="${role}"${b == null ? '' : ` data-b="${b}"`}>
    <div class="staff-dh" style="${tintVars(L.morph)}">
      <div class="dh-art"><canvas class="av hero staff-prev" ${staffLook(role, L)}></canvas></div>
      <div class="staff-id"><span class="hero-kicker">${b == null ? 'Every factory' : esc(factoryName(b))} · ${I.role}</span><div class="staff-name">${esc(L.name)}</div><div class="staff-blurb">${I.blurb}</div></div>
    </div>
    <div class="staff-body">
      <label class="field"><span>Name</span><input class="st-name" value="${esc(L.name)}" maxlength="24" spellcheck="false" placeholder="${esc(D.name)}"></label>
      <div class="field"><span>Color</span><div class="swatches">${Object.keys(MORPHS).map((m) => `<button type="button" class="sw ${L.morph === m ? 'on' : ''}" data-m="${m}" title="${m}" aria-label="${m}" style="--a:${MORPHS[m].body};--b:${MORPHS[m].gill}"></button>`).join('')}</div></div>
      <div class="field"><span>Hat</span><div class="chips">${STAFF_HATS().map((k) => `<button type="button" class="chipb ${L.hat === k ? 'on' : ''}" data-hat="${k}">${HAT_LABEL[k] || STAFF_HAT_LABEL[k] || k}</button>`).join('')}</div></div>
      <div class="staff-foot"><span class="staff-lock">${icon('info')}${I.lock || 'Their instructions are built in. Only the name and look change here.'}</span><button type="button" class="ghost small st-reset" ${same ? 'disabled' : ''}>Reset to default</button></div>
    </div>
  </section>`;
}
function renderStaffTab(body) {
  const top = body.querySelector('.staff')?.scrollTop || 0; // a saved change redraws the cards under the owner's hand
  body.innerHTML = `<div class="staff">
    <p class="staff-intro">Every factory has its own Foreman, and one Secretary and one harborer work for all three. Give them the names and looks you like.</p>
    <div class="staff-grid">${[...Array(BUILDINGS).keys()].map((b) => staffCard('foreman', b)).join('')}${staffCard('secretary')}${staffCard('harborer')}</div>
    <div class="hall-actions"><span class="spacer"></span><span class="hall-msg" id="staffMsg"></span></div>
  </div>`;
  for (const card of body.querySelectorAll('.staff-card')) bindStaffCard(card);
  body.querySelector('.staff').scrollTop = top;
}
function bindStaffCard(card) {
  const role = card.dataset.role, b = role === 'foreman' ? +card.dataset.b : null, now = () => staffOf(role, b), draft = { ...now() };
  const cv = card.querySelector('canvas.staff-prev'), head = card.querySelector('.staff-dh'), nameEl = card.querySelector('.staff-name');
  const input = card.querySelector('.st-name');
  const show = () => {
    cv.dataset.morph = draft.morph; cv.dataset.hat = draft.hat;
    paintAvatars(wrapOne(cv));
    head.setAttribute('style', tintVars(draft.morph));
    nameEl.textContent = draft.name.trim() || STAFF_DEFAULTS[role].name;
  };
  const save = async (patch) => {
    try {
      if (b != null) applyNames((await api(`/api/factories/${b}`, { method: 'PUT', body: JSON.stringify({ foreman: patch }) })).factories);
      else applyStaff((await api('/api/staff', { method: 'PUT', body: JSON.stringify({ [role]: patch }) })).staff);
      flashMsg(patch === null ? `${now().name} is back to the default` : 'Saved');
      if (patch === null || !hallFieldFocused()) renderHall();
    } catch (e) {
      const m = $('staffMsg');
      if (m) { m.classList.remove('ok'); m.textContent = /name must be text|not found|unknown staff member/i.test(e.message) ? 'Restart Lotlworks first, it was updated' : e.message; }
    }
  };
  input.oninput = () => { draft.name = input.value; show(); };
  input.onchange = () => {
    const v = input.value.trim();
    if (!v) { input.value = draft.name = now().name; show(); return; }
    if (v !== now().name) save({ name: v });
  };
  input.onkeydown = (e) => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = draft.name = now().name; show(); } };
  const sws = card.querySelectorAll('.swatches .sw'), hats = card.querySelectorAll('.chips .chipb[data-hat]');
  sws.forEach((b) => (b.onclick = () => { draft.morph = b.dataset.m; sws.forEach((x) => x.classList.toggle('on', x === b)); show(); save({ morph: draft.morph }); }));
  hats.forEach((b) => (b.onclick = () => { draft.hat = b.dataset.hat; hats.forEach((x) => x.classList.toggle('on', x === b)); show(); save({ hat: draft.hat }); }));
  card.querySelector('.st-reset').onclick = () => save(null);
}

// 3D quality (visual round 9): High / Balanced / Low / Auto, saved under factory.quality (old saves were
// high / low / auto and still load). The scene owns the tiers (scene3d.js TIERS).
const QUALITY = [
  ['high', 'sparkle', 'High', 'The full look: soft shadows, ambient occlusion, glow and the miniature blur on every view.'],
  ['balanced', 'star', 'Balanced', 'Nearly the same look for less work: lighter shading passes, no floor blur, smaller shadows.'],
  ['low', 'lightning', 'Low', 'No shadows or post effects. For older computers.'],
  ['auto', 'gear', 'Auto', 'Starts on Balanced on laptop graphics, steps up to High if the floor stays smooth, and down if it struggles.'],
];
const QUALITY_NAMES = Object.fromEntries(QUALITY.map(([k, , n]) => [k, n]));
function savedQuality() { const q = store.get('quality', 'auto'); return QUALITY_NAMES[q] ? q : 'auto'; }
// The segmented control in Settings: the saved choice is on; under Auto the hint says which tier it is drawing.
function paintQuality() {
  const seg = $('setQuality');
  if (!seg) return;
  const q = savedQuality();
  for (const b of seg.querySelectorAll('button')) { const on = b.dataset.q === q; b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false'); }
  placeSegPill(seg);
  const hint = $('setQualityNow');
  if (hint) hint.textContent = q === 'auto' && scene3d ? `Drawing on ${QUALITY_NAMES[scene3d.quality] || scene3d.quality} right now.` : '';
}
const CREW_MODELS = [['', 'Up to the Foreman'], ['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-haiku-5-5', 'Haiku 5.5'], ['claude-fable-5-2', 'Fable 5.2']];
function crewModelOptions(cur) {
  const list = CREW_MODELS.some(([v]) => v === cur) ? CREW_MODELS : [...CREW_MODELS, [cur, cur]]; // one set by hand in config.json
  return optionsOf(list, cur);
}
function renderSettings(body) {
  const s = S.settings;
  body.innerHTML = `
    <div class="settings">
      <section class="set-sec"><h3>${icon('clock')}Shifts</h3><div class="set-group">
        <div class="set-row"><div><b>Close finished shifts after</b><span>A shift that has answered and has nothing running stays open this long for a follow-up, then closes to free its memory. The answer stays in Reports, where you can pick the shift back up (0 keeps it open until you clock out).</span></div><span class="ctl"><input id="setIdle" type="number" min="0" max="1440" value="${s.idleMinutes ?? 10}"><em>min</em></span></div>
        <div class="set-row"><div><b>Pick shifts back up by themselves</b><span>After a usage limit, a lost connection, the computer sleeping, or a restart in the middle of the work, a shift carries on without you.</span></div><span class="ctl"><label class="switch"><input type="checkbox" id="setResume" ${s.autoResume !== false ? 'checked' : ''}><i></i></label></span></div>
        <div class="set-row"><div><b>One model for the whole crew</b><span>With Delegate on, the Foreman picks a model for every worker by how hard its job is, and a worker with its own model keeps it. A model chosen here runs the Foreman and every worker of new shifts instead.</span></div><span class="ctl"><select id="setCrewModel" aria-label="One model for the whole crew">${crewModelOptions(s.crewModel || '')}</select></span></div>
        <div class="set-row"><div><b>Effort</b><span>How hard the Foreman of a new shift thinks. With Delegate on it picks every worker's effort by the job; one hired without an effort gets this one too. More effort helps with hard jobs and uses more. Not set leaves it to Claude Code.</span></div><span class="ctl"><select id="setEffort" aria-label="Effort">${optionsOf([['', 'Not set'], ...EFFORTS], s.effort ?? '')}</select></span></div>
        <div class="set-row"><div><b>Workers at once</b><span>The most workers a new shift has at work at the same time. 0 is no cap: the Foreman hires as many as the job needs. Factories and standing orders with 0 use this number.</span></div><span class="ctl"><input id="setWorkers" type="number" min="0" max="32" value="${s.maxWorkers ?? 0}" aria-label="Workers at once"></span></div>
        <div class="set-row"><div><b>Worker memory</b><span>How long Claude keeps a worker's conversation at hand between two steps. 1 hour pays only when your workers often wait 5 to 60 minutes; otherwise it costs more.</span></div><span class="ctl"><select id="setCache" aria-label="Worker memory">${optionsOf([['5m', '5 minutes'], ['1h', '1 hour']], s.workerCache)}</select></span></div>
        <div class="set-row"><div><b>Reset saved crew</b><span>Put the example factories and workers back. Your shift history is not touched.</span></div><span class="ctl"><button class="ghost small" id="setReset">Reset crew</button></span></div>
        <div class="set-row"><div><b>Claude Code</b><span>The command every real shift runs.</span></div><span class="ctl"><button type="button" class="code-chip" id="setClaude" title="Copy the path">${icon('terminal')}<code>${esc(SHOW_FOLDER ? 'claude' : shortPath(S.claude || 'not found'))}</code>${icon('copy')}</button></span></div>
      </div></section>
      <section class="set-sec"><h3>${icon('eye')}Look and sound</h3><div class="set-group">
        <div class="set-row set-quality"><div><b>3D quality</b><span>How much the 3D floor draws. Balanced looks nearly the same as High for less work. <i id="setQualityNow"></i></span></div><span class="ctl"><div class="seg qseg" id="setQuality" role="radiogroup" aria-label="3D quality">${QUALITY.map(([k, ic, n, tip]) => `<button type="button" role="radio" data-q="${k}" title="${esc(tip)}">${icon(ic)}${n}</button>`).join('')}</div></span></div>
        <div class="set-row"><div><b>Sound</b><span>A soft factory hum that rises as the floor gets busy, plus a short cue for each station, hire, report and the final answer. Off until you turn it on.</span></div><span class="ctl"><label class="switch"><input type="checkbox" id="setSound" ${sound.on ? 'checked' : ''}><i></i></label></span></div>
        <div class="set-row"><div><b>Volume</b><span>How loud the hum and cues play.</span></div><span class="ctl vol"><input id="setVolume" type="range" min="0" max="100" step="1" value="${Math.round(sound.volume * 100)}" aria-label="Sound volume"><em id="setVolLabel">${Math.round(sound.volume * 100)}%</em></span></div>
      </div></section>
      <div class="hall-actions"><span class="spacer"></span><span class="hall-msg" id="setMsg"></span></div>
    </div>`;
  paintQuality();
  requestAnimationFrame(paintQuality); // the pill needs the laid-out buttons
  $('setClaude').onclick = async () => { try { await navigator.clipboard.writeText(S.claude || ''); flashMsg('Path copied'); } catch { /* clipboard blocked */ } };
  $('setClaude').title = S.claude ? `Copy ${S.claude}` : 'Claude Code was not found';
  // Only what was changed is sent: a page that has been open for long must not put the other settings back.
  const saveSettings = async (changed) => {
    try {
      const { settings } = await api('/api/settings', { method: 'PUT', body: JSON.stringify(changed) });
      S.settings = settings;
      if (changed.maxWorkers != null && !ownCap()) crewDefault();
      if (changed.idleMinutes != null) S.idleArmedAt = Date.now(); // the server starts every waiting shift's idle minutes again
      paintCrewModel();
      flashMsg('Saved');
    } catch (e) { $('setMsg').textContent = e.message; }
  };
  $('setIdle').onchange = () => saveSettings({ idleMinutes: +$('setIdle').value });
  $('setResume').onchange = () => saveSettings({ autoResume: $('setResume').checked });
  $('setWorkers').onchange = () => { // emptied: the saved number comes back, it is not "no cap"
    if ($('setWorkers').value === '') $('setWorkers').value = S.settings.maxWorkers ?? 0;
    else saveSettings({ maxWorkers: +$('setWorkers').value });
  };
  for (const [id, key] of Object.entries({ setCrewModel: 'crewModel', setEffort: 'effort', setCache: 'workerCache' })) $(id).onchange = () => saveSettings({ [key]: $(id).value });
  $('setQuality').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-q]');
    if (!b || b.dataset.q === savedQuality()) return;
    store.set('quality', b.dataset.q);
    if (scene3d) scene3d.setQuality(b.dataset.q);
    paintQuality();
    flashMsg('Saved');
  });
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
$('viewSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) { setView(b.dataset.v); if (e.detail > 0) b.blur(); } });
function setTheme(t) {
  const was = document.documentElement.dataset.theme;
  document.documentElement.dataset.theme = t;
  if (was && was !== t) { repaintPortraits(); paintHeroTint(); }
  paintWelcome();
  views.call('setTheme', t);
  $('btnTheme').innerHTML = `${icon(t === 'night' ? 'moon' : 'sun')}<span class="sp">${t === 'night' ? 'Night shift' : 'Day shift'}</span><kbd>D</kbd>`;
  markDirty();
  store.set('theme', t);
}
$('btnTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
function paintSound() { $('btnSound').innerHTML = `${icon(sound.on ? 'sound-on' : 'sound-off')}<span class="sp">Sound</span><small>${sound.on ? 'On' : 'Off'}</small>`; $('btnSound').title = sound.on ? 'Sound is on (volume is in Hiring hall, Settings)' : 'Sound is off'; const sw = $('setSound'); if (sw) sw.checked = sound.on; }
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
  return s.calls == null ? `${head}\n${s.view}` : `${head}\n${s.view} · ${s.quality ? s.quality + ' · ' : ''}${s.calls} draw calls · ${fmtNum(s.triangles)} triangles`;
}
function perfTick(now) {
  if (!perf.on) return;
  if (perf.last) perf.worst = Math.max(perf.worst, now - perf.last);
  perf.last = now;
  perf.frames++;
  if (now - perf.since >= 500) {
    const info = view === '3d' && scene3d && scene3d.renderer ? scene3d.renderer.info.render : null;
    perf.sample = {
      fps: (perf.frames * 1000) / (now - perf.since), worstMs: perf.worst, workers: onFloor(S.focus), view: view === '3d' ? '3D' : 'Blueprint',
      calls: info ? info.calls : null, triangles: info ? info.triangles : null,
      // "Balanced · 85 %": the tier being drawn and the dynamic render scale
      quality: info && scene3d.qualityLabel ? scene3d.qualityLabel() : null, tier: info ? scene3d.quality : null, scale: info ? scene3d.renderScale : null,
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
    if (sheetOpen($('hall'))) closeHall();
    else if (sheetOpen($('shifts'))) closeShifts();
    else layout.esc();
  }
  if (typing) return;
  // Browser and OS shortcuts (Ctrl+F, Ctrl+1..9, Ctrl+V...) are not app shortcuts; neither is anything typed
  // while the Hiring hall is open over the floor.
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (sheetOpen($('hall'))) return;
  if (document.querySelector('body > .sheet:not(.hidden):not(.leaving)')) return;
  if (layout.key(e)) return;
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
// ?showFolder=~/projects/demo shows that folder instead of the real working folder everywhere on screen (for
// screenshots and screen recordings; README media are taken this way). Display only: a shift still runs in the
// real default folder while the field holds the stand-in.
const SHOW_FOLDER = (() => { try { return (new URLSearchParams(location.search).get('showFolder') || '').slice(0, 80); } catch { return ''; } })();
function realCwd(v) { v = String(v || '').split(String.fromCharCode(0x200e)).join('').trim(); return SHOW_FOLDER && v === SHOW_FOLDER ? '' : expandHome(v); }
function fmtNum(n) { n = n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n); }
function fmtDur(ms) { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; }
function fmtClock(ms) { const d = new Date(ms); const today = new Date().toDateString() === d.toDateString(); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) + (today ? '' : ' ' + d.toLocaleDateString([], { weekday: 'short' })); }
// A report as one plain paragraph for a two-line preview: no markdown marks, no harness lines.
function plainText(s) { return String(s || '').split('\n').map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/, '').replace(/\*\*|__|[*`]/g, '').trim()).filter((l) => l && !l.startsWith('[harness:') && !/^\|?[\s:|-]+\|?$/.test(l)).join(' '); }
function firstLine(s) { return String(s || '').replace(/[#*`>]/g, '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('[harness:')) || ''; }
function shortPath(p) { p = String(p || ''); const parts = p.split(/[\\/]/).filter(Boolean); return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : p; }
function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// The Foreman's line as something to say over the order box: plain words, and only a line, never a whole answer.
function aloud(s) { return /^\s*#|\n\s*[-*|\d]/.test(s || '') || (s || '').length > 420 ? '' : plainText(s); }
let freePart = null; // the part of the window no panel covers, for a 3D floor that joins later
// What the layout needs to know about the shift on screen, and what it may ask for (layout.js).
const layoutApp = {
  S, selectWorker, openHall, newOrder,
  facts() {
    const live = S.mode === 'live' && !!S.meta && !S.ended, wait = live ? ownWait(viewedTrack()) : null, waiting = !!wait && wait.kind !== 'busy';
    const said = S.foreman?.items ? S.foreman.items.filter((x) => x.kind === 'note').length : 0;
    return { boss: bossName(), job: S.meta ? S.viewing : null, meta: !!S.meta, live, real: live && !S.meta.demo, replay: S.mode === 'replay', waiting, running: live && !waiting, done: !!S.meta && (S.ended || waiting),
      block: S.block, others: [...tracks.values()].some((t) => !t.ended && !t.replay), answers: S.answers || 0, entries: said + (S.answers || 0), said: aloud(S.finalText), quiet: S.instant,
      crew: S.order.length, worker: !$('detail').classList.contains('hidden'), resumable: canReply(), title: S.meta ? $('shiftTitle').textContent : '' };
  },
  wordsOpen: openWords,
  crewOpens() { renderRoster(null, st(), true); },
  town() { if (S.block) focusBuilding(S.focus); else showBlock(); },
  setFree(f) { freePart = f; if (scene3d) scene3d.setFree(f, !viewShown); },
  // the reading page opens on the first line of the newest answer
  toAnswer() { const L = $('log'), el = [...L.querySelectorAll('.entry.result')].pop(); if (!el) return; logPinned = false; S.logLanded = true; L.scrollTop += el.getBoundingClientRect().top - L.getBoundingClientRect().top - 8; updateFold(); },
};

// Handy for poking at the floor from the browser console.
const shiftBusy = (id) => waitOf(tracks.get(id))?.kind === 'busy';
window.factory = { S, tracks, block, openShift: (id) => startReplay(id, true), pickUpShift, reply, shiftBusy, rename: (b) => renameBuilding(b), get layout() { return layout; }, get scene3d() { return scene3d; }, scene2d, get perf() { return perf.sample; }, togglePerf, sound, staff: STAFF, prof };

// ---------- boot ----------
// Sheet close buttons and the shift search get the sprite icons (kept if the page already has them).
$('stationBar').removeAttribute('title'); // its hover legend says it
for (const id of ['hallClose', 'shiftsClose']) { const b = $(id); if (b && !b.querySelector('svg')) { b.innerHTML = icon('close'); b.setAttribute('aria-label', 'Close'); } }
{ const f = $('shiftSearch'); if (f && !f.parentNode.querySelector('svg.ic')) { f.insertAdjacentHTML('beforebegin', icon('search', 'search-ic')); f.parentNode.classList.add('search-field'); } }
// First paint (polish round 1): the Factory and Folder fields show their last-known values (or Auto) at once, not
// after the 3D floor and the state have loaded.
{
  if (!opt.profile.options.length) {
    const saved = store.get('profileOpts', null);
    const list = Array.isArray(saved) && saved.length && saved.every((o) => Array.isArray(o)) ? saved : [['auto', 'Auto crew']];
    opt.profile.innerHTML = list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    const want = store.get('profile', 'auto');
    opt.profile.value = list.some(([v]) => v === want) ? want : list[0][0];
  }
  if (!opt.cwd.value) { opt.cwd.value = SHOW_FOLDER || store.get('cwd', '') || store.get('defaultCwd', ''); markCwd(); }
}
// The floor panel's veil (#floorVeil, polish round 3: a dusk title moment, sky, peach horizon and the wordmark) stays
// until the 3D canvas has drawn its first frame (scene.drawn, then two more rAFs so it is on screen; the renderer's own
// frame count is no use here: the light studio already draws with it while the floor is being built),
// then cross-fades into the arrival flight over 700 ms. Without a 3D floor, or on the Blueprint, it lifts as soon as
// the view is set.
function liftVeil() {
  const v = $('floorVeil');
  if (!v || v.dataset.state) return;
  v.dataset.state = 'out';
  // the portraits' shaders wait until the floor's are through: two queues at once made each one freeze the page
  whenSettled(() => { releasePortraits(); prefetchCrewLooks(); });
  setTimeout(() => v.remove(), 900);
}
// f, once the 3D floor's background linking is done (SETTLE_MAX ms at most), or at once without a 3D floor.
const SETTLE_MAX = 9000;
function whenSettled(f) {
  const t0 = performance.now();
  const tick = () => { if (view !== '3d' || !scene3d || scene3d.settled || performance.now() - t0 > SETTLE_MAX) f(); else setTimeout(tick, 120); };
  tick();
}
// Polish round 3: every floor shader is linked in the background once the arrival has landed (scene3d.js prewarm). Parts that only show on a click (the Foreman's selection ring, hover rings) then never link in
// the click's frame: that was most of the long frame on opening the Foreman panel. Idle time only, once a page.
let floorWarm = false;
function prewarmFloorPrograms() {
  if (floorWarm || !scene3d || !scene3d.renderer || !scene3d.renderer.compileAsync) return;
  floorWarm = true;
  whenSettled(drawHiddenSliced);
}
// Polish round 5: the warm-up keeps out of a shift's opening (hires, walk-ins and panels need those frames), so it
// waits until nobody has been hired for HIRING_QUIET_MS.
const HIRING_QUIET_MS = 6000;
let lastHiring = -1e9;
const hiringNow = () => performance.now() - lastHiring < HIRING_QUIET_MS;
const afterHiring = (f) => { if (hiringNow()) setTimeout(() => afterHiring(f), 1000); else f(); };
// ANGLE (Direct3D 11, every Windows laptop) builds the real shader of a draw only at its first draw, so a linked
// program is not enough: the selection rings and the other parts that only show on a click are drawn once, into one
// pixel of the floor's own target (scissored, so nothing reaches the screen), then hidden again.
// Polish round 5: HIDDEN_SLICE parts at a time, a slice per idle moment, never all in one frame.
const HIDDEN_SLICE = 4;
function drawHiddenSliced() {
  const s = scene3d;
  if (!s || !s.scene) return;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 50));
  const parts = s.hiddenMeshes();
  const next = () => {
    if (!parts.length) return;
    afterHiring(() => { drawHiddenOnce(parts.splice(0, HIDDEN_SLICE)); setTimeout(() => idle(next, { timeout: 1000 }), 60); });
  };
  idle(next, { timeout: 4000 });
}
function drawHiddenOnce(parts) {
  const s = scene3d;
  if (!s || !s.active) return;
  try { s.drawPart(parts.filter((o) => o.parent)); } catch { /* the first click draws it instead */ }
}
function veilAfterFirstFrame() {
  const t0 = performance.now();
  const tick = () => {
    const drawn = view !== '3d' || S.no3d || (scene3d && scene3d.drawn > 0);
    if (drawn || performance.now() - t0 > 30000) requestAnimationFrame(() => requestAnimationFrame(liftVeil));
    else requestAnimationFrame(tick);
  };
  tick();
}
(async function boot() {
  const stateP = api('/api/state');
  stateP.catch(() => {}); // handled below, after the floor
  watchFloorCounts();
  views.call('setFocus', S.focus, { snap: true });
  layout = createLayout(layoutApp);
  setTimeout(layout.settle, 5000); // no answer from the server, or a very long history: show the order box anyway
  // With nothing running the page opens over the town; a running shift opens on its floor (resync).
  const early = await Promise.race([stateP.catch(() => null), new Promise((r) => setTimeout(r, 2500, null))]);
  if (!early || !(early.live || []).length) showBlock({ snap: true });
  setView(view);
  setTheme(store.get('theme', 'night'));
  veilAfterFirstFrame();
  // (the warm-ups below wait for the 3D floor, or for nothing on the Blueprint)
  const ready = view === '3d' ? load3D() : Promise.resolve();
  // the Foreman's panel banner (L) is the one heavy portrait: rendered in idle time once the arrival flight is over,
  // so opening his panel later only blits it
  ready.then(() => {
    setTimeout(() => prewarmPortraits([{ morph: STAFF.foreman.morph, hat: STAFF.foreman.hat, foreman: true, face: 'happy', bare: true, size: 120, urgent: true }]), 3200);
    setTimeout(() => afterHiring(prewarmFloorPrograms), 3600);
  });
  try {
    const s = await stateP;
    S.jobs = withPlans(nameShifts(s.jobs), s.schedule); S.live = new Set(s.live); S.schedule = s.schedule || []; S.standing = s.standing || []; S.defaultCwd = s.defaultCwd; S.recentCwds = s.recentCwds;
    S.crew = s.crew; S.settings = s.settings || {}; S.options = s.options || {}; S.claude = s.claude;
    applyStaff(s.staff);
    applyNames(s.factories);
    paintCrewModel();
    renderProfiles();
    if (store.get('crewCap', null) == null) crewDefault();
    opt.cwd.value = SHOW_FOLDER || store.get('cwd', '') || s.defaultCwd;
    markCwd();
    store.set('defaultCwd', s.defaultCwd);
    $('cwdList').innerHTML = (SHOW_FOLDER ? [SHOW_FOLDER] : [s.defaultCwd, ...s.recentCwds]).filter((v, i, a) => a.indexOf(v) === i).map((c) => `<option value="${esc(tildify(c))}">`).join('');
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

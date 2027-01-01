// Command palette (Ctrl+K / Cmd+K) and keyboard shortcut sheet (?).
//
// Self-contained: no imports from app.js. It drives the app only through the existing DOM controls (it clicks the
// same buttons a person would) and the read-only `window.factory` hooks, so app.js knows nothing about it.
// Commands are built fresh every time the palette opens; a control that is hidden or disabled right then is left
// out instead of shown broken.
//
// EXTENSION HOOK: any element with a `data-palette="Label"` attribute that is visible and enabled when the palette
// opens is listed as a command (group "More") that clicks that element. Other features (an inbox bell, an insights
// button, ...) can show up here just by adding the attribute, with no coupling to this file. Optional
// `data-palette-hint="X"` shows a key chip next to it.
//
// Recent commands: the last 5 run labels are kept in localStorage `factory.palette.recent` and shown first
// (group "Recent") while the query is empty.

import { rank, score } from './palette-match.js';

const $ = (id) => document.getElementById(id);
const RECENT_KEY = 'factory.palette.recent';
const RECENT_MAX = 5;
const SHIFTS_MAX = 30;

// What app.js binds (its document keydown handler and the composer), kept in the order a newcomer needs them.
const SHORTCUTS = [
  [['/'], 'Write an order, or message the Foreman'],
  [['Enter'], 'Send it'],
  [['Shift', 'Enter'], 'New line'],
  [['T'], 'Talk: open or fold the conversation'],
  [['W'], 'The crew list'],
  [['1', 'to', '9'], 'Follow worker 1 to 9'],
  [['Esc'], 'Fold what is on top'],
  [['.'], 'Just the world: hide every panel'],
  [['B'], 'The whole town, or back into the building'],
  [['F'], 'Fit the view'],
  [['V'], '3D floor or Blueprint'],
  [['Q', 'E'], 'Turn the view left, right'],
  [['M'], 'Menu'],
  [['N'], 'More numbers'],
  [['H'], 'Shift log'],
  [['R'], 'Hiring hall'],
  [['A'], 'Reports'],
  [['C'], 'Files changed'],
  [['X'], 'Problems'],
  [['I'], 'Insights'],
  [['D'], 'Day or night'],
  [['Space'], 'Play or pause a replay'],
  [['[', ']'], 'Chapter back, chapter on (replay)'],
  [['P'], 'Performance readout'],
  [['Ctrl', 'K'], 'Find anything'],
  [['?'], 'This shortcut sheet'],
];

const STYLE = `
.pal-back { position: fixed; inset: 0; z-index: 60; background: rgba(8, 10, 16, 0.42); animation: pal-fade .14s ease-out; }
[data-theme="day"] .pal-back { background: rgba(70, 58, 36, 0.16); }
.pal-card { position: absolute; left: 50%; top: 13vh; transform: translateX(-50%); width: min(38.75rem, 92vw); background: var(--panel); border-radius: 1.375rem;
  box-shadow: 0 1.75rem 5rem rgba(0, 0, 0, 0.42), 0 2px .5rem rgba(0, 0, 0, 0.18), inset 0 0 0 1px var(--ring-hi); overflow: hidden; animation: pal-rise .16s ease-out; font-family: var(--sans); }
[data-theme="day"] .pal-card { box-shadow: 0 1.75rem 5rem rgba(80, 60, 30, 0.18), 0 2px .5rem rgba(80, 60, 30, 0.08), inset 0 0 0 1px var(--ring-hi); }
.pal-field { display: flex; align-items: center; gap: .75rem; padding: 1rem 1.25rem .875rem; border-bottom: 1px solid var(--ring); }
.pal-field svg { flex: none; color: var(--faint); }
#palInput { flex: 1; min-width: 0; border: 0; border-radius: .25rem; outline-offset: .3125rem; background: transparent; color: var(--text); font: 500 1rem/1.4 var(--sans); padding: 2px 0; }
#palInput::placeholder { color: var(--faint); font-weight: 400; }
.pal-field .pal-kbd { opacity: 0.8; }
#palList { max-height: min(52vh, 28.75rem); overflow-y: auto; padding: .375rem .5rem .5rem; scroll-padding: .5rem; }
.pal-group { padding: .625rem .75rem 4px; font-size: .75rem; font-weight: 560; color: var(--faint); }
.pal-row { display: flex; align-items: center; gap: .75rem; padding: .5rem .75rem; border-radius: .75rem; cursor: pointer; color: var(--soft); position: relative; min-height: 2.25rem; }
.pal-row .pal-label { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--text); font-size: .9rem; }
.pal-row .pal-sub { color: var(--faint); font-size: .75rem; white-space: nowrap; flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; }
.pal-row .pal-tag { color: var(--faint); font-size: .75rem; flex: none; }
.pal-row.on { background: var(--hover); }
.pal-row.armed .pal-label { color: var(--bad); font-weight: 600; }
.pal-kbd { display: inline-flex; align-items: center; justify-content: center; min-width: 1.375rem; height: 1.375rem; padding: 0 .4375rem; border-radius: .4375rem; flex: none;
  background: var(--card); box-shadow: inset 0 0 0 1px var(--ring-hi), 0 1px 0 var(--ring-hi); color: var(--soft); font: 600 .75rem/1 var(--sans); white-space: nowrap; }
.pal-empty { padding: 1.625rem 1rem; text-align: center; color: var(--faint); font-size: .8125rem; }
.pal-foot { display: flex; gap: 1rem; align-items: center; padding: .5625rem 1.125rem; border-top: 1px solid var(--ring); color: var(--faint); font-size: .75rem; }
.pal-foot span { display: inline-flex; align-items: center; gap: .375rem; }
.pal-foot .pal-kbd { height: 1.1875rem; min-width: 1.1875rem; padding: 0 .3125rem; font-size: .75rem; }
.pal-foot .pal-grow { flex: 1; }
.pal-keys { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(42.5rem, 92vw); background: var(--panel); border-radius: 1.375rem;
  box-shadow: 0 1.75rem 5rem rgba(0, 0, 0, 0.42), inset 0 0 0 1px var(--ring-hi); padding: 1.25rem 1.5rem 1.125rem; max-height: 92vh; overflow-y: auto; box-sizing: border-box; animation: pal-rise .16s ease-out; font-family: var(--sans); }
[data-theme="day"] .pal-keys { box-shadow: 0 1.75rem 5rem rgba(80, 60, 30, 0.18), inset 0 0 0 1px var(--ring-hi); }
.pal-keys-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: .75rem; }
.pal-keys-head h2 { margin: 0; font-size: 1rem; font-weight: 650; color: var(--text); }
.pal-keys-head span { color: var(--faint); font-size: .75rem; }
.pal-keys-grid { display: grid; grid-template-columns: 1fr 1fr; column-gap: 1.625rem; }
.pal-key { display: flex; align-items: center; gap: .75rem; padding: .4375rem 0; border-top: 1px solid var(--ring); font-size: .7813rem; color: var(--soft); }
.pal-key:nth-child(-n+2) { border-top: 0; }
.pal-key .pal-keycaps { flex: none; width: 5.75rem; display: flex; gap: 4px; align-items: center; }
.pal-to { color: var(--faint); font-size: .75rem; }
@keyframes pal-fade { from { opacity: 0; } }
@keyframes pal-rise { from { opacity: 0; margin-top: -.375rem; } }
@media (max-width: 760px) { .pal-keys-grid { grid-template-columns: 1fr; } .pal-key:nth-child(2) { border-top: 1px solid var(--ring); } }
@media (prefers-reduced-motion: reduce) { .pal-back, .pal-card, .pal-keys { animation: none; } }
`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const factory = () => window.factory || {};
const typingIn = (el) => !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);

// Usable = in the document, rendered (not display:none anywhere up the tree), and not disabled.
function usable(el) {
  if (!el || !el.isConnected || el.disabled) return false;
  if (el.closest('.hidden')) return false;
  return el.getClientRects().length > 0;
}
// Offered right now, though the panel or box it lives in may be folded (public/layout.js).
function offered(el) { return !!el && el.isConnected && !el.disabled && !el.closest('.hidden'); }
// Like usable() but also fine inside a closed sheet (the Shift log / Hiring hall are display:none until opened).
function present(el) { return !!el && el.isConnected && !el.disabled; }

function loadRecent() {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, RECENT_MAX) : []; } catch { return []; }
}
function saveRecent(label) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([label, ...loadRecent().filter((l) => l !== label)].slice(0, RECENT_MAX))); } catch { /* storage full or blocked */ }
}
// Labels that carry live details ("Worker: Ada · reading") still find their command after the details change.
const stem = (label) => String(label).split(' · ')[0];

const whenOf = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function setPrompt(text) {
  const p = $('prompt');
  p.value = text;
  p.dispatchEvent(new Event('input', { bubbles: true }));
}
function demoButton() { return [$('btnDemo'), $('btnDemo2')].find(usable) || null; }

// Open the Shift log with nothing filtered out, then press a row's button (replay / open / watch).
function viaShiftLog(action, id) {
  $('btnShifts').click();
  const search = $('shiftSearch');
  if (search.value) { search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); }
  const all = document.querySelector('#shiftChips [data-f="all"]');
  if (all && !all.classList.contains('on')) all.click();
  const btn = document.querySelector(`#shiftList [data-a="${action}"][data-id="${CSS.escape(id)}"]`);
  if (btn) btn.click();
}
function openHallTab(tab) {
  if ($('hall').classList.contains('hidden')) $('btnHall').click();
  const b = document.querySelector(`#hallTabs [data-t="${tab}"]`);
  if (b && !b.classList.contains('on')) b.click();
}
function pickForeman() {
  const f = factory();
  const sc = f.scene3d || f.scene2d;
  if (sc && sc.opts && sc.opts.onPick) sc.opts.onPick('foreman');
}

// ---------- commands ----------
function buildCommands() {
  const f = factory();
  const S = f.S || {};
  const out = [];
  const add = (group, label, run, o = {}) => out.push({ group, label, run, hint: o.hint || '', sub: o.sub || '', keywords: o.keywords || '', confirm: o.confirm || '' });
  // One broken section (an app change this file did not expect) must not take the whole palette down.
  const section = (name, fn) => { try { fn(); } catch (err) { console.warn(`palette: skipped the ${name} commands:`, err); } };

  section('Shift', () => {
    const demo = (text) => { f.layout?.compose(); setPrompt(text); demoButton()?.click(); }; // never over a reply being written
    if (demoButton()) {
      add('Shift', 'Start rush hour demo', () => demo('rush hour'), { keywords: 'play scripted packed floor' });
      add('Shift', 'Start shopping demo', () => demo('find me a winter jacket'), { keywords: 'play scripted winter jacket' });
    }
    if (present($('btnCompose')) && f.layout) add('Shift', 'New order', () => f.layout.compose(), { keywords: 'start shift compose' });
    if (present($('prompt'))) add('Shift', 'Write to the Foreman', () => (f.layout ? f.layout.write() : $('prompt').focus()), { keywords: 'prompt composer type new' });
    if (offered($('btnStop'))) {
      const title = clip($('shiftTitle')?.textContent || S.meta?.prompt || 'this shift', 48);
      add('Shift', `Stop this shift: ${title}`, () => $('btnStop').click(), { confirm: 'Press Enter again to stop', keywords: 'kill end' });
    }
    if (offered($('btnEnd'))) add('Shift', 'Clock out', () => $('btnEnd').click(), { keywords: 'end finish close session' });
    if (offered($('btnCopyResult'))) add('Shift', 'Copy answer', () => $('btnCopyResult').click(), { keywords: 'result clipboard' });
  });

  const jobs = Array.isArray(S.jobs) ? S.jobs : [];
  const live = S.live instanceof Set ? S.live : new Set();
  section('Go to', () => {
    for (const b of document.querySelectorAll('#bldgBar [data-b]')) {
      if (!usable(b)) continue;
      const i = +b.dataset.b;
      const name = b.querySelector('b')?.textContent || `Factory ${i + 1}`;
      add('Go to', `${name}: ${clip(b.querySelector('span')?.textContent || '', 44)}`, () => document.querySelector(`#bldgBar [data-b="${i}"]`)?.click(), { keywords: `building factory ${i + 1}` });
      if (f.rename) add('Go to', `Rename ${name}`, () => f.rename(i), { keywords: `name building factory ${i + 1} billboard sign` });
    }
    const blk = document.querySelector('#bldgBar [data-block]');
    if (usable(blk)) add('Go to', 'The whole town', () => document.querySelector('#bldgBar [data-block]')?.click(), { hint: 'B', keywords: 'zoom out city block' });
    const titleOf = (j) => clip(j.title || j.prompt || '(empty)', 56);
    for (const id of live) {
      const j = jobs.find((x) => x.id === id) || { id, title: id };
      add('Go to', `Watch: ${titleOf(j)}`, () => {
        const tab = document.querySelector(`#liveTabs [data-id="${CSS.escape(id)}"]`);
        if (tab) tab.click(); else viaShiftLog('watch', id); // (a seated shift's tab is there but not shown)
      }, { keywords: 'live shift' });
    }
    const past = jobs.filter((j) => j && j.id && !live.has(j.id)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, SHIFTS_MAX);
    if (present(document.querySelector('#shiftList')) && usable($('btnShifts'))) {
      for (const j of past) {
        const when = j.createdAt ? whenOf(j.createdAt) : '';
        add('Go to', `Replay: ${titleOf(j)} · ${when} · ${j.status || 'done'}`, () => viaShiftLog('replay', j.id), { keywords: 'past shift log' });
      }
      for (const j of past) {
        add('Go to', `Open at end: ${titleOf(j)}`, () => viaShiftLog('open', j.id), { sub: j.createdAt ? whenOf(j.createdAt) : '', keywords: 'past shift log' });
      }
    }
  });

  section('Crew', () => {
    const order = Array.isArray(S.order) ? S.order : [];
    order.forEach((id, i) => {
      const w = S.workers && S.workers.get ? S.workers.get(id) : null;
      if (!w) return;
      const sel = `#roster .wcard[data-id="${CSS.escape(id)}"]`;
      if (!document.querySelector(sel)) return;
      const act = clip(w.activity || (w.status === 'working' ? 'working' : w.status === 'completed' ? 'done' : w.status) || '', 40);
      add('Crew', `Worker: ${w.name || id}${act ? ' · ' + act : ''}`, () => document.querySelector(sel)?.click(), { hint: i < 9 ? String(i + 1) : '', keywords: w.type || '' });
  });
  if (S.meta && (f.scene3d || f.scene2d)) add('Crew', 'Foreman panel', pickForeman, { keywords: 'boss main agent' });
  });

  section('View', () => {
    const lay = f.layout;
    if (lay) {
      if (S.meta) add('View', 'Conversation', () => lay.key({ key: 't', preventDefault() {} }), { hint: 'T', keywords: 'talk words log messages answer' });
      if (S.meta) add('View', 'Crew list', () => lay.key({ key: 'w', preventDefault() {} }), { hint: 'W', keywords: 'workers roster people' });
      add('View', 'More numbers', () => lay.key({ key: 'n', preventDefault() {} }), { hint: 'N', keywords: 'tokens tools cost limit stats' });
      add('View', 'Just the world', () => lay.setZen(true), { hint: '.', keywords: 'hide panels zen watch' });
    }
    for (const b of document.querySelectorAll('#viewSeg [data-v]')) {
      if (!usable(b) || b.classList.contains('on')) continue;
      add('View', b.dataset.v === '3d' ? '3D floor' : 'Blueprint', () => document.querySelector(`#viewSeg [data-v="${b.dataset.v}"]`)?.click(), { hint: 'V', keywords: b.dataset.v === '3d' ? 'three view' : '2d plan flat view' });
    }
    if (usable($('zFit'))) add('View', 'Fit floor', () => $('zFit').click(), { hint: 'F', keywords: 'zoom reset camera' });
    if (usable($('rotL'))) add('View', 'Rotate left', () => $('rotL').click(), { hint: 'Q', keywords: 'camera turn' });
    if (usable($('rotR'))) add('View', 'Rotate right', () => $('rotR').click(), { hint: 'E', keywords: 'camera turn' });
    if (usable($('btnTheme'))) add('View', 'Toggle day / night', () => $('btnTheme').click(), { hint: 'D', sub: document.documentElement.dataset.theme === 'day' ? 'now day' : 'now night', keywords: 'theme light dark' });
    if (usable($('btnSound'))) add('View', f.sound && f.sound.on ? 'Sound off' : 'Sound on', () => $('btnSound').click(), { keywords: 'audio mute volume' });
    if (typeof f.togglePerf === 'function') add('View', 'Performance readout', () => f.togglePerf(), { hint: 'P', keywords: 'fps perf' });
    if (usable($('btnLegend'))) add('View', 'Station legend', () => $('btnLegend').click(), { keywords: 'help colors' });
  });

  section('Hall', () => {
    if (usable($('btnHall'))) {
      for (const [t, name] of [['factories', 'Factories'], ['crew', 'Saved crew'], ['staff', 'Staff'], ['settings', 'Settings']]) {
        if (present(document.querySelector(`#hallTabs [data-t="${t}"]`))) add('Hall', `Hiring hall: ${name}`, () => openHallTab(t), { keywords: 'hire workers' });
      }
    }
    if (usable($('btnShifts'))) add('Hall', 'Shift log', () => $('btnShifts').click(), { hint: 'H', keywords: 'history past' });
    add('Hall', 'Keyboard shortcuts', () => openKeys(), { hint: '?', keywords: 'help keys' });
  });

  section('More', () => {
    for (const el of document.querySelectorAll('[data-palette]')) { // extras from other features, see the top
      if (!usable(el) || !el.dataset.palette) continue;
      add('More', el.dataset.palette, () => el.click(), { hint: el.dataset.paletteHint || '' });
    }
  });
  return out;
}

// ---------- palette UI ----------
const P = { el: null, input: null, list: null, all: [], rows: [], active: 0, armed: null, lastFocus: null };

function injectStyle() {
  if ($('palStyle')) return;
  const s = document.createElement('style');
  s.id = 'palStyle';
  s.textContent = STYLE;
  document.head.appendChild(s);
}

function ensurePalette() {
  if (P.el) return;
  injectStyle();
  const back = document.createElement('div');
  back.className = 'pal-back';
  back.id = 'palette';
  back.hidden = true;
  back.innerHTML = `<div class="pal-card" role="dialog" aria-modal="true" aria-label="Command palette">
    <div class="pal-field"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input id="palInput" type="text" placeholder="Type a command, a worker or a past shift" spellcheck="false" autocomplete="off" role="combobox" aria-controls="palList" aria-expanded="true"><span class="pal-kbd">Esc</span></div>
    <div id="palList" role="listbox"></div>
    <div class="pal-foot"><span><i class="pal-kbd">↑</i><i class="pal-kbd">↓</i> move</span><span><i class="pal-kbd">Enter</i> run</span><span class="pal-grow"></span><span><i class="pal-kbd">?</i> all shortcuts</span></div>
  </div>`;
  document.body.appendChild(back);
  P.el = back;
  P.input = back.querySelector('#palInput');
  P.list = back.querySelector('#palList');
  back.addEventListener('mousedown', (e) => { if (e.target === back) { e.preventDefault(); closePalette(); } });
  P.input.addEventListener('input', () => { P.armed = null; P.active = 0; render(); });
  P.input.addEventListener('keydown', onInputKey);
  P.list.addEventListener('mousemove', (e) => {
    const r = e.target.closest('.pal-row');
    if (!r) return;
    const i = +r.dataset.i;
    if (i !== P.active) { P.active = i; if (P.armed && P.rows[i] !== P.armed) P.armed = null; paintActive(); }
  });
  P.list.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
  P.list.addEventListener('click', (e) => {
    const r = e.target.closest('.pal-row');
    if (r) { P.active = +r.dataset.i; choose(); }
  });
}

function isOpen() { return !!P.el && !P.el.hidden; }

function openPalette() {
  ensurePalette();
  closeKeys();
  P.lastFocus = document.activeElement;
  P.all = buildCommands();
  P.armed = null;
  P.active = 0;
  P.input.value = '';
  P.el.hidden = false;
  render();
  P.input.focus();
}
function closePalette({ restore = true } = {}) {
  if (!isOpen()) return;
  P.el.hidden = true;
  P.armed = null;
  const back = P.lastFocus;
  P.lastFocus = null;
  if (restore && back && back.isConnected && back !== document.body && typeof back.focus === 'function') back.focus();
  else if (document.activeElement === P.input) P.input.blur();
}

function render() {
  const q = P.input.value;
  let rows, groups;
  if (!q.trim()) {
    const recent = loadRecent();
    const used = new Set();
    const rec = [];
    for (const label of recent) {
      const c = P.all.find((x) => !used.has(x) && x.label === label) || P.all.find((x) => !used.has(x) && stem(x.label) === stem(label) && x.group !== 'Go to');
      if (c) { used.add(c); rec.push(c); }
    }
    rows = [...rec, ...P.all.filter((c) => !used.has(c))];
    groups = rows.map((c, i) => (i < rec.length ? 'Recent' : c.group));
  } else {
    const key = (c) => c.label + (c.keywords ? ' ' + c.keywords : '');
    rows = rank(q, P.all, key);
    // Keep the list about the query: drop long-shot scatter matches far below the best one.
    if (rows.length > 1) { const top = score(q, key(rows[0])); rows = rows.filter((c) => score(q, key(c)) >= top * 0.3); }
    groups = null;
  }
  P.rows = rows;
  if (P.active >= rows.length) P.active = Math.max(0, rows.length - 1);
  if (!rows.length) { P.list.innerHTML = `<div class="pal-empty">Nothing matches "${esc(q.trim())}"</div>`; return; }
  let html = '', last = null;
  rows.forEach((c, i) => {
    if (groups && groups[i] !== last) { last = groups[i]; html += `<div class="pal-group" role="presentation">${esc(last)}</div>`; }
    const armed = P.armed === c;
    html += `<div class="pal-row${armed ? ' armed' : ''}" role="option" data-i="${i}" id="palRow${i}">`
      + `<span class="pal-label">${esc(armed ? c.confirm : c.label)}</span>`
      + (c.sub ? `<span class="pal-sub">${esc(c.sub)}</span>` : '')
      + (!groups ? `<span class="pal-tag">${esc(c.group)}</span>` : '')
      + (c.hint ? `<kbd class="pal-kbd">${esc(c.hint)}</kbd>` : '')
      + '</div>';
  });
  P.list.innerHTML = html;
  paintActive();
}
function paintActive() {
  for (const r of P.list.querySelectorAll('.pal-row')) {
    const on = +r.dataset.i === P.active;
    r.classList.toggle('on', on);
    r.setAttribute('aria-selected', on ? 'true' : 'false');
    const c = P.rows[+r.dataset.i];
    const armed = P.armed === c;
    if (r.classList.contains('armed') !== armed) {
      r.classList.toggle('armed', armed);
      r.querySelector('.pal-label').textContent = armed ? c.confirm : c.label;
    }
    if (on) r.scrollIntoView({ block: 'nearest' });
  }
  P.input.setAttribute('aria-activedescendant', P.rows.length ? 'palRow' + P.active : '');
}
function move(d) {
  if (!P.rows.length) return;
  P.active = (P.active + d + P.rows.length) % P.rows.length;
  P.armed = null;
  paintActive();
}
function onInputKey(e) {
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
  else if (e.key === 'PageDown') { e.preventDefault(); move(Math.min(8, P.rows.length - 1 - P.active) || 0); }
  else if (e.key === 'PageUp') { e.preventDefault(); move(-Math.min(8, P.active)); }
  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); choose(); }
  else if (e.key === 'Tab') { e.preventDefault(); move(e.shiftKey ? -1 : 1); }
}
function choose() {
  const c = P.rows[P.active];
  if (!c) return;
  if (c.confirm && P.armed !== c) { P.armed = c; paintActive(); return; }
  saveRecent(c.label);
  closePalette({ restore: false });
  try {
    const r = c.run();
    if (r && typeof r.catch === 'function') r.catch((err) => console.warn('palette command failed:', c.label, err));
  } catch (err) { console.warn('palette command failed:', c.label, err); }
}

// ---------- shortcut sheet ----------
const K = { el: null, lastFocus: null };
function ensureKeys() {
  if (K.el) return;
  injectStyle();
  const back = document.createElement('div');
  back.className = 'pal-back';
  back.id = 'keysBack';
  back.hidden = true;
  const caps = (keys) => keys.map((x) => (x === 'to' ? '<span class="pal-to">to</span>' : `<kbd class="pal-kbd">${esc(x)}</kbd>`)).join('');
  back.innerHTML = `<div class="pal-keys" id="keysSheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
    <div class="pal-keys-head"><h2>Keyboard shortcuts</h2><span>Press <kbd class="pal-kbd">?</kbd> or <kbd class="pal-kbd">Esc</kbd> to close</span></div>
    <div class="pal-keys-grid">${SHORTCUTS.map(([k, what]) => `<div class="pal-key" data-key="${esc(k.join(' '))}"><span class="pal-keycaps">${caps(k)}</span><span>${esc(what)}</span></div>`).join('')}</div>
  </div>`;
  document.body.appendChild(back);
  K.el = back;
  back.addEventListener('mousedown', (e) => { if (e.target === back) { e.preventDefault(); closeKeys(); } });
}
function keysOpen() { return !!K.el && !K.el.hidden; }
function openKeys() {
  ensureKeys();
  if (isOpen()) closePalette({ restore: false });
  K.el.hidden = false;
}
function closeKeys() { if (keysOpen()) K.el.hidden = true; }

// ---------- keys (capture phase, so this runs before app.js and even while the composer has focus) ----------
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
if (isMac) SHORTCUTS.find(([k]) => k[0] === 'Ctrl')[0][0] = '⌘';

window.addEventListener('keydown', (e) => {
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mod && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    e.stopPropagation();
    if (isOpen()) closePalette(); else openPalette();
    return;
  }
  if (e.key === 'Escape') {
    if (isOpen()) { e.preventDefault(); e.stopImmediatePropagation(); closePalette(); return; }
    if (keysOpen()) { e.preventDefault(); e.stopImmediatePropagation(); closeKeys(); return; }
    return;
  }
  if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (isOpen()) return; // a "?" typed into the palette search is just text
    if (keysOpen()) { e.preventDefault(); e.stopPropagation(); closeKeys(); return; }
    if (typingIn(e.target) || typingIn(document.activeElement)) return;
    e.preventDefault();
    e.stopPropagation();
    openKeys();
    return;
  }
  // While a palette or the sheet is up, keep the app's single-key shortcuts (F, B, 1-9...) from firing underneath.
  if (keysOpen() && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) { e.stopPropagation(); }
}, true);

// For scripts and the console, next to window.factory (not used by app.js).
window.factoryPalette = { open: openPalette, close: closePalette, openKeys, closeKeys, commands: buildCommands };

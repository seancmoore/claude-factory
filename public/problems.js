// Problems panel: every error, blocked tool and failed worker of the viewed shift in one popover, each with a plain
// fix. A small pill in the Crew panel header shows the count (hidden when there is nothing to report); key X or the
// pill opens the popover. Self-contained: no imports from app.js, no EventSource of its own. It reads
// window.factory (S.viewing, S.mode, S.replay, S.workers, S.meta, S.settings, tracks) lazily and clicks existing
// controls (roster cards, the detail panel's Full transcript button). The data side is public/problems-data.js.
import { collectProblems, clock, plainText } from './problems-data.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const factory = () => window.factory || {};

const GROUPS = [['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Notes']];

const css = `
#btnProblems { display: grid; grid-auto-flow: column; place-items: center; place-content: center; gap: .2rem; width: 2.6rem; height: 2.1rem; padding: 0; border-radius: 99rem;
  font: 650 .75rem/1 var(--sans); color: var(--bad); animation: pr-pop .3s ease-out; font-variant-numeric: tabular-nums; }
#btnProblems.pr-warn { color: var(--warn); }
#btnProblems:hover, #btnProblems.pr-on { background: var(--hover); }
#btnProblems.pr-none { position: absolute; width: 0; height: 0; padding: 0; margin: 0; overflow: hidden; visibility: hidden; animation: none; }
#btnProblems svg.ic { width: 1.05rem; height: 1.05rem; }
@keyframes pr-pop { 0% { transform: scale(.7); opacity: 0; } 70% { transform: scale(1.05); } 100% { transform: none; opacity: 1; } }
#problems { position: fixed; z-index: 30; width: 24.5rem; max-width: calc(100vw - 1.5rem); border-radius: 1.375rem; background: var(--panel);
  box-shadow: var(--shadow), inset 0 0 0 1px var(--ring-hi); color: var(--text); font: .8125rem/1.45 var(--sans);
  display: flex; flex-direction: column; overflow: hidden; animation: pr-in .18s ease-out; }
#problems.hidden { display: none; }
@keyframes pr-in { from { opacity: 0; transform: translateY(-.375rem); } to { opacity: 1; transform: none; } }
.pr-head { display: flex; align-items: baseline; gap: .625rem; padding: .9375rem 1.125rem .625rem; }
.pr-head h3 { margin: 0; font-size: .875rem; font-weight: 650; }
.pr-head .pr-sub { color: var(--faint); font-size: .75rem; }
.pr-head .pr-links { margin-left: auto; display: flex; gap: .75rem; }
.pr-link { background: none; border: 0; padding: 0; font: 600 .75rem var(--sans); color: var(--soft); cursor: pointer; border-radius: .375rem; }
.pr-link:hover { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
.pr-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pr-list { display: flex; flex-direction: column; gap: 4px; padding: 0 .625rem .75rem; max-height: min(35rem, 64vh); overflow-y: auto; }
.pr-group { margin: .5rem .5rem 2px; color: var(--faint); font: 600 .75rem var(--sans); letter-spacing: .4px; text-transform: uppercase; }
.pr-row { display: grid; grid-template-columns: .625rem 1fr; column-gap: .6875rem; padding: .6875rem .75rem .75rem; border-radius: 1rem; background: color-mix(in srgb, var(--card) 55%, transparent); }
.pr-row:hover { background: var(--card); }
.pr-row > .pr-d { width: .5rem; height: .5rem; border-radius: 50%; margin-top: .375rem; background: var(--faint); }
.pr-row > .pr-d.error { background: var(--bad); }
.pr-row > .pr-d.warn { background: var(--warn); }
.pr-body { min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.pr-title { display: flex; align-items: baseline; gap: .5rem; }
.pr-title b { font-weight: 600; font-size: .8125rem; }
.pr-n { padding: 0 .4375rem; border-radius: 999px; font: 600 .75rem/1.0625rem var(--sans); color: var(--soft); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.pr-when { margin-left: auto; color: var(--faint); font-size: .75rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pr-who { color: var(--soft); font-size: .75rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pr-who code { font-family: var(--mono); font-size: .75rem; color: var(--faint); }
.pr-detail { margin: 0; font: .75rem/1.5 var(--mono); color: var(--soft); white-space: pre-wrap; word-break: break-word;
  overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.pr-detail[data-act] { cursor: pointer; }
.pr-detail.pr-open { display: block; max-height: 16.25rem; overflow-y: auto; }
.pr-more { align-self: flex-start; }
.pr-hint { margin-top: 2px; padding: .5rem .6875rem; border-radius: .75rem; background: var(--term); box-shadow: inset 0 0 0 1px var(--ring); color: var(--text); font-size: .7813rem; }
.pr-hint span { display: block; color: var(--faint); font: 600 .75rem var(--sans); letter-spacing: .3px; text-transform: uppercase; margin-bottom: 2px; }
.pr-acts { display: flex; gap: .5rem; margin-top: 4px; }
.pr-btn { border: 0; cursor: pointer; font: 600 .75rem var(--sans); padding: .3125rem .75rem; border-radius: 999px; background: var(--card); color: var(--soft); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.pr-btn:hover { color: var(--text); background: var(--card-hi); }
.pr-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pr-empty { padding: 1.625rem 1.25rem 1.875rem; text-align: center; color: var(--faint); font-size: .7813rem; }
.pr-empty b { display: block; color: var(--soft); font-weight: 600; font-size: .8125rem; margin-bottom: 3px; }
`;

const state = { key: '', result: { items: [], counts: { error: 0, warn: 0 } }, open: false, expanded: new Set(), copied: 0 };
let pill, pop;

// ---------- data ----------
function source() {
  const { S, tracks } = factory();
  if (!S || !S.viewing) return { id: null, events: [], key: 'none' };
  if (S.mode === 'replay' && S.replay && Array.isArray(S.replay.events)) {
    const i = S.replay.i || 0;
    return { id: S.viewing, events: S.replay.events.slice(0, i), key: `r:${S.viewing}:${i}` };
  }
  if (S.mode === 'idle') return { id: null, events: [], key: 'idle' };
  const tr = tracks && tracks.get(S.viewing);
  const events = tr && Array.isArray(tr.events) ? tr.events : [];
  return { id: S.viewing, events, key: `l:${S.viewing}:${events.length}` };
}
function metaOf() {
  const S = factory().S || {};
  return { mode: S.meta?.mode, cwd: S.meta?.cwd, autoResume: S.settings ? S.settings.autoResume !== false : true };
}
function recount(force) {
  const src = source();
  const meta = metaOf();
  const key = `${src.key}|${meta.autoResume}`;
  if (!force && key === state.key) return false;
  state.key = key;
  state.result = src.id ? collectProblems(src.events, meta) : { items: [], counts: { error: 0, warn: 0 } };
  renderPill();
  if (state.open) renderPop();
  return true;
}
function nameOf(id) {
  const { S, tracks } = factory();
  const w = S && S.workers && S.workers.get && S.workers.get(id);
  if (w && w.name) return w.name;
  const tr = S && tracks && tracks.get(S.viewing);
  const ident = tr && tr.idents && tr.idents.get && tr.idents.get(id);
  return ident && ident.name ? ident.name : 'A worker';
}
const rowKey = (it) => `${it.kind}|${it.tool || ''}|${it.t}|${it.title}`;

// ---------- DOM ----------
function mount() {
  if (!$('prStyle')) {
    const style = document.createElement('style');
    style.id = 'prStyle';
    style.textContent = css;
    document.head.appendChild(style);
  }
  pill = document.createElement('button');
  pill.id = 'btnProblems';
  pill.type = 'button';
  pill.className = 'pr-none';
  pill.dataset.palette = 'Problems';
  pill.dataset.paletteHint = 'X';
  pill.title = 'Problems in this shift (X)';
  pill.setAttribute('aria-haspopup', 'dialog');
  pill.setAttribute('aria-expanded', 'false');
  pill.setAttribute('aria-hidden', 'true');
  pill.tabIndex = -1;
  pill.innerHTML = '<svg class="ic" aria-hidden="true"><use href="assets/icons/icons.svg#i-warning"/></svg><span></span>';
  const head = $('railFoot');
  if (head) head.appendChild(pill);
  else document.body.appendChild(pill);
  pill.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });

  pop = document.createElement('div');
  pop.id = 'problems';
  pop.className = 'hidden';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Problems');
  document.body.appendChild(pop);
  pop.addEventListener('click', onPopClick);

  window.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', (e) => {
    if (!state.open) return;
    if (pop.contains(e.target) || pill.contains(e.target)) return;
    close();
  }, true);
  window.addEventListener('resize', () => { if (state.open) place(); });
  setInterval(() => recount(false), 1000);
  recount(true);
}

function renderPill() {
  const { items, counts } = state.result;
  const n = items.length;
  pill.classList.toggle('pr-none', !n);
  pill.classList.toggle('pr-warn', !!n && !counts.error);
  pill.setAttribute('aria-hidden', n ? 'false' : 'true');
  pill.tabIndex = n ? 0 : -1;
  pill.querySelector('span').textContent = String(n);
  pill.setAttribute('aria-label', n ? `${n} problem${n === 1 ? '' : 's'} in this shift` : 'Problems');
}

function rowHtml(it) {
  const k = rowKey(it);
  const open = state.expanded.has(k);
  const who = it.workerId ? nameOf(it.workerId) : it.kind === 'tool' ? (factory().staff?.foreman?.name || 'Foreman') : '';
  const long = it.detail && (it.detail.length > 80 || it.detail.includes('\n'));
  const w = it.workerId && factory().S?.workers?.get?.(it.workerId);
  const sub = it.summary || (it.kind === 'worker' && w && w.description) || '';
  const acts = [];
  if (it.workerId) acts.push(`<button class="pr-btn" data-act="show" data-w="${esc(it.workerId)}">Show worker</button>`, `<button class="pr-btn" data-act="tx" data-w="${esc(it.workerId)}">Transcript</button>`);
  else if (it.kind === 'tool') acts.push('<button class="pr-btn" data-act="foreman">Show foreman</button>');
  return `<div class="pr-row" data-k="${esc(k)}"><i class="pr-d ${it.severity}"></i><div class="pr-body">
    <div class="pr-title"><b>${esc(it.title)}</b>${it.count > 1 ? `<span class="pr-n">x${it.count}</span>` : ''}<span class="pr-when">${clock(it.t)}</span></div>
    ${who || sub ? `<div class="pr-who" title="${esc(sub)}">${esc(who)}${who && sub ? ' · ' : ''}${sub ? (it.summary ? `<code>${esc(sub)}</code>` : esc(sub)) : ''}</div>` : ''}
    ${it.detail ? `<pre class="pr-detail${open ? ' pr-open' : ''}"${long ? ' data-act="more"' : ''}>${esc(it.detail)}</pre>` : ''}
    ${long ? `<button class="pr-link pr-more" data-act="more">${open ? 'Show less' : 'Show more'}</button>` : ''}
    ${it.hint ? `<div class="pr-hint"><span>Try this</span>${esc(it.hint)}</div>` : ''}
    ${acts.length ? `<div class="pr-acts">${acts.join('')}</div>` : ''}
  </div></div>`;
}

function renderPop() {
  const { items, counts } = state.result;
  const sub = items.length ? [counts.error ? `${counts.error} error${counts.error === 1 ? '' : 's'}` : '', counts.warn ? `${counts.warn} warning${counts.warn === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ') : '';
  let body = '';
  if (!items.length) body = '<div class="pr-empty"><b>No problems in this shift.</b>Errors, blocked tools and failed workers show up here.</div>';
  else {
    for (const [sev, label] of GROUPS) {
      const rows = items.filter((it) => it.severity === sev);
      if (!rows.length) continue;
      body += `<div class="pr-group">${label}</div>` + rows.map(rowHtml).join('');
    }
  }
  const scroll = pop.querySelector('.pr-list')?.scrollTop || 0;
  pop.innerHTML = `<div class="pr-head"><h3>Problems</h3><span class="pr-sub">${esc(sub)}</span>
    <span class="pr-links">${items.length ? `<button class="pr-link" data-act="copy">${state.copied && Date.now() - state.copied < 1800 ? 'Copied' : 'Copy all'}</button>` : ''}<button class="pr-link" data-act="close" aria-label="Close">Close</button></span></div>
    <div class="pr-list">${body}</div>`;
  const list = pop.querySelector('.pr-list');
  if (list) list.scrollTop = scroll;
}

function place() {
  const anchor = pill.classList.contains('pr-none') ? pill.parentNode : pill;
  const r = (anchor && anchor.getBoundingClientRect && anchor.getBoundingClientRect()) || { right: window.innerWidth - 16, bottom: 70 };
  const w = Math.min(392, window.innerWidth - 24);
  // beside the rail, its foot level with the pill's
  pop.style.left = `${Math.max(12, Math.min(window.innerWidth - w - 12, (r.left || window.innerWidth - 60) - w - 14))}px`;
  pop.style.top = `${Math.round(Math.max(76, Math.min(window.innerHeight - 24, r.bottom + 8) - pop.offsetHeight))}px`;
}

function open() {
  recount(true);
  state.open = true;
  renderPop();
  pop.classList.remove('hidden');
  place();
  pill.classList.add('pr-on');
  pill.setAttribute('aria-expanded', 'true');
}
function close() {
  if (!state.open) return;
  state.open = false;
  pop.classList.add('hidden');
  pill.classList.remove('pr-on');
  pill.setAttribute('aria-expanded', 'false');
}
const toggle = () => (state.open ? close() : open());

const hallOpen = () => { const h = $('hall'); return !!h && !h.classList.contains('hidden'); };
const sheetOpen = () => [...document.querySelectorAll('.sheet')].some((s) => !s.classList.contains('hidden'));
function onKey(e) {
  if (state.open && e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
  if (e.key !== 'x' && e.key !== 'X') return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  const a = document.activeElement;
  if (a && (/INPUT|TEXTAREA|SELECT/.test(a.tagName) || a.isContentEditable)) return;
  if (hallOpen() || (!state.open && sheetOpen())) return;
  e.stopPropagation();
  e.preventDefault();
  toggle();
}

function showWorker(id) {
  const card = document.querySelector(`#roster .wcard[data-id="${CSS.escape(id)}"]`);
  if (!card) return false;
  card.click();
  card.scrollIntoView({ block: 'nearest' });
  return true;
}
function whenTx(tries = 20) {
  const b = document.querySelector('#detail:not(.hidden) [data-tx]');
  if (b) { b.click(); return; }
  if (tries > 0) setTimeout(() => whenTx(tries - 1), 50);
}
async function copyAll() {
  const text = plainText(state.result.items, nameOf);
  try { await navigator.clipboard.writeText(text); } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* nothing else to try */ }
    ta.remove();
  }
  state.copied = Date.now();
  renderPop();
  setTimeout(() => { if (state.open) renderPop(); }, 1900);
}

function onPopClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'close') close();
  else if (act === 'copy') copyAll();
  else if (act === 'more') {
    const k = b.closest('.pr-row')?.dataset.k;
    if (k) { if (state.expanded.has(k)) state.expanded.delete(k); else state.expanded.add(k); renderPop(); }
  } else if (act === 'show') { if (showWorker(b.dataset.w)) close(); }
  else if (act === 'tx') { if (showWorker(b.dataset.w)) { close(); whenTx(); } }
  else if (act === 'foreman') {
    try { factory().scene3d?.opts?.onPick?.('foreman'); close(); } catch { /* scene not ready */ }
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
else mount();
window.factoryProblems = { open, close, recount: () => recount(true), get result() { return state.result; } };

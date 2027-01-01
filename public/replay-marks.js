// Replay chapters: ticks on the replay scrub bar for the moments that matter (hires, reports, a failure, answers,
// orders, problems), a Chapters list, and jump keys ([ and ] for the previous / next tick, Home and End).
// Add-on module like insights.js or palette.js: it never imports app.js. It reads window.factory lazily and seeks
// the way a person does, by setting #rpScrub and firing its input + change events (app.js seeks on change).
import { buildMarks, clusterMarks, nextMark, toScrub, fmtTime, inferNames } from './replay-marks-data.js';
import { crewIdentity } from './sim.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const THUMB = 16; // the range thumb's width: its centre travels from THUMB/2 to width - THUMB/2
const MIN_GAP = 8; // ticks closer than this (px) merge
const MAX_LINES = 4;

const st = {
  events: null, // the S.replay.events these marks were built from (identity)
  marks: [], // every mark, unclustered (the Chapters list)
  ticks: [], // clustered for the current width (the bar and the jump keys)
  dur: 0,
  width: 0,
  track: null, tip: null, btn: null, pop: null, ro: null,
};

injectStyle();

const R = () => {
  const f = window.factory;
  const S = f && f.S;
  return S && S.mode === 'replay' && S.replay && S.replay.events ? S.replay : null;
};
const barShown = () => { const bar = $('replay'); return !!bar && !bar.classList.contains('hidden'); };
const active = () => barShown() && !!R();

function sync() {
  if (!active()) { teardown(); return; }
  const rp = R();
  if (rp.events !== st.events) build(rp);
  mount();
  layout();
}

function build(rp) {
  st.events = rp.events;
  st.dur = rp.dur || (rp.events.length ? rp.events[rp.events.length - 1].t + 1500 : 0);
  st.marks = buildMarks(rp.events, { names: namesFor(rp) });
  st.width = 0; // force a re-cluster
  closePop();
}

// Names: what app.js would call each worker (worked out from the whole history, so a tick ahead of the playhead
// already knows Nova), overridden by the names the panels actually show.
function namesFor(rp) {
  const names = inferNames(rp.events, { identity: crewIdentity });
  const idents = rp.track && rp.track.idents;
  if (idents) for (const [id, v] of idents) if (v && v.name) names.set(id, v.name);
  const ws = window.factory?.S?.workers;
  if (ws) for (const [id, w] of ws) if (w && w.name) names.set(id, w.name);
  return names;
}

function mount() {
  const bar = $('replay');
  if (!bar.classList.contains('rpm-on')) bar.classList.add('rpm-on'); // wider, so the ticks have room (guarded: the observer watches class)
  if (!st.track) {
    st.track = document.createElement('div');
    st.track.id = 'rpMarks';
    st.track.setAttribute('aria-label', 'Replay chapters');
    st.track.addEventListener('mouseover', onOver);
    st.track.addEventListener('mouseout', onOut);
    st.track.addEventListener('click', onTickClick);
    bar.appendChild(st.track);
  }
  if (!st.tip) {
    st.tip = document.createElement('div');
    st.tip.className = 'rpm-tip';
    st.tip.hidden = true;
    bar.appendChild(st.tip);
  }
  if (!st.btn) {
    st.btn = document.createElement('button');
    st.btn.type = 'button';
    st.btn.id = 'rpChapters';
    st.btn.className = 'ghost small';
    st.btn.textContent = 'Chapters';
    st.btn.title = 'Jump to a moment of this shift ([ and ] step through them)';
    st.btn.setAttribute('aria-haspopup', 'listbox');
    st.btn.setAttribute('aria-expanded', 'false');
    st.btn.dataset.palette = 'Replay chapters';
    st.btn.addEventListener('click', () => (st.pop ? closePop() : openPop()));
    bar.insertBefore(st.btn, $('rpClose'));
  }
  if (!st.ro && window.ResizeObserver) {
    st.ro = new ResizeObserver(() => layout());
    st.ro.observe($('rpScrub'));
    st.ro.observe(bar);
  }
}

function teardown() {
  closePop();
  st.ro?.disconnect();
  st.ro = null;
  for (const k of ['track', 'tip', 'btn']) { st[k]?.remove(); st[k] = null; }
  if ($('replay')?.classList.contains('rpm-on')) $('replay').classList.remove('rpm-on');
  st.events = null; st.marks = []; st.ticks = []; st.width = 0;
}

function layout() {
  if (!st.track || !active()) return;
  const bar = $('replay');
  const scrub = $('rpScrub');
  const br = bar.getBoundingClientRect();
  bar.style.setProperty('--rp-h', `${br.height}px`); // the chapters list fits above it
  const sr = scrub.getBoundingClientRect();
  if (!sr.width) return;
  const width = Math.max(1, sr.width - THUMB);
  st.track.style.left = `${sr.left - br.left + THUMB / 2}px`;
  st.track.style.width = `${width}px`;
  st.track.style.top = `${sr.top - br.top - 9}px`;
  if (Math.abs(width - st.width) < 0.5 && st.ticks.length) return;
  st.width = width;
  st.ticks = clusterMarks(st.marks, st.dur, width, MIN_GAP);
  st.track.innerHTML = st.ticks.map((c, i) => {
    const x = (c.t / st.dur) * width;
    const w = Math.max(0, ((c.tEnd - c.t) / st.dur) * width);
    const label = `${fmtTime(c.t)} ${c.labels.join(', ')}`;
    return `<button type="button" tabindex="-1" class="rpm-tick rpm-k-${c.kind}" data-i="${i}" style="left:${x.toFixed(1)}px;width:${(w + 12).toFixed(1)}px" aria-label="${esc(label)}"></button>`;
  }).join('');
}

// ---------- hover + click ----------
function onOver(e) {
  const b = e.target.closest('.rpm-tick');
  if (!b) return;
  const c = st.ticks[+b.dataset.i];
  if (!c) return;
  const lines = c.labels.slice(0, MAX_LINES).map((l) => `<div>${esc(l)}</div>`).join('');
  const more = c.labels.length > MAX_LINES ? `<div class="more">+${c.labels.length - MAX_LINES} more</div>` : '';
  st.tip.innerHTML = `<b>${fmtTime(c.t)}</b>${lines}${more}`;
  st.tip.hidden = false;
  const bar = $('replay').getBoundingClientRect();
  const r = b.getBoundingClientRect();
  const tw = st.tip.offsetWidth;
  const x = Math.max(4, Math.min(bar.width - tw - 4, r.left - bar.left + Math.min(r.width, 12) / 2 - tw / 2));
  st.tip.style.left = `${x}px`;
  st.tip.style.bottom = `${bar.bottom - r.top + 4}px`;
}
function onOut(e) {
  if (e.relatedTarget && e.relatedTarget.closest?.('.rpm-tick')) return;
  if (st.tip) st.tip.hidden = true;
}
function onTickClick(e) {
  const b = e.target.closest('.rpm-tick');
  if (!b) return;
  const c = st.ticks[+b.dataset.i];
  // A merged tick seeks to its last mark, so everything it lists has happened ("Hired 11 workers" shows 11).
  if (c) jumpTo(c.tEnd);
}

// The seek app.js already understands: move the slider, then input + change. Play / pause is left as it was.
function jumpTo(t) {
  const rp = R();
  if (!rp) return;
  const scrub = $('rpScrub');
  scrub.value = String(toScrub(t, rp.dur));
  scrub.dispatchEvent(new Event('input', { bubbles: true }));
  scrub.dispatchEvent(new Event('change', { bubbles: true }));
}

// ---------- Chapters popover ----------
function openPop() {
  const rp = R();
  if (!rp || !st.btn) return;
  closePop();
  const head = rp.head || 0;
  let cur = -1;
  st.marks.forEach((m, i) => { if (m.t <= head) cur = i; });
  const pop = document.createElement('div');
  pop.id = 'rpChaptersPop';
  pop.setAttribute('role', 'listbox');
  pop.setAttribute('aria-label', 'Chapters');
  pop.innerHTML = `<div class="rpm-pop-head">Chapters <span>${st.marks.length}</span></div><div class="rpm-list">${st.marks.map((m, i) =>
    `<button type="button" role="option" class="rpm-row${i === cur ? ' cur' : ''}" data-i="${i}" aria-selected="${i === cur}"><i class="rpm-k-${m.kind}"></i><time>${fmtTime(m.t)}</time><span>${esc(m.label)}</span></button>`).join('')}</div>`;
  pop.addEventListener('click', (e) => {
    const row = e.target.closest('.rpm-row');
    if (!row) return;
    const m = st.marks[+row.dataset.i];
    closePop(true);
    if (m) jumpTo(m.t);
  });
  $('replay').appendChild(pop);
  st.pop = pop;
  st.btn.setAttribute('aria-expanded', 'true');
  st.btn.classList.add('on');
  const rows = pop.querySelectorAll('.rpm-row');
  const focus = rows[Math.max(0, cur)];
  if (focus) { focus.focus({ preventScroll: true }); focus.scrollIntoView({ block: 'center' }); }
  document.addEventListener('pointerdown', outside, true);
}
function closePop(refocus) {
  if (!st.pop) return;
  st.pop.remove();
  st.pop = null;
  document.removeEventListener('pointerdown', outside, true);
  if (st.btn) {
    st.btn.setAttribute('aria-expanded', 'false');
    st.btn.classList.remove('on');
    if (refocus) st.btn.focus({ preventScroll: true });
  }
}
function outside(e) {
  if (st.pop && !st.pop.contains(e.target) && e.target !== st.btn) closePop();
}

// ---------- keys ----------
function typing() {
  const a = document.activeElement;
  if (!a) return false;
  if (a.isContentEditable) return true;
  if (a.tagName === 'INPUT') return a.type !== 'range' && a.type !== 'checkbox' && a.type !== 'button';
  return a.tagName === 'TEXTAREA' || a.tagName === 'SELECT';
}
// Something over the floor (Hiring hall, Shift log, another add-on's sheet) owns the keys.
function covered() {
  for (const el of document.querySelectorAll('.sheet, [aria-modal="true"]')) {
    if (!el.classList.contains('hidden') && !el.hidden && el.offsetParent !== null) return true;
  }
  return false;
}

window.addEventListener('keydown', (e) => {
  if (!active() || e.ctrlKey || e.metaKey || e.altKey) return;
  if (st.pop) {
    const rows = [...st.pop.querySelectorAll('.rpm-row')];
    const i = rows.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(true); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault(); e.stopPropagation();
      const n = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, (i < 0 ? 0 : i + (e.key === 'ArrowDown' ? 1 : -1))));
      rows[n]?.focus();
      rows[n]?.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (e.key === 'Enter' && i >= 0) return; // the focused row's own click
    if (e.key === 'Tab') { closePop(); return; }
  }
  if (typing() || covered()) return;
  const rp = R();
  let t = null;
  if (e.key === ']' || e.key === '[') {
    const ticks = st.ticks.map((c) => ({ t: c.tEnd }));
    const m = nextMark(ticks, rp.head || 0, e.key === ']' ? 1 : -1);
    if (m) t = m.t;
    e.preventDefault(); e.stopPropagation();
  } else if (e.key === 'Home') t = 0;
  else if (e.key === 'End') t = rp.dur;
  else return;
  if (t == null) return;
  e.preventDefault(); e.stopPropagation();
  jumpTo(t);
}, true);

// ---------- watching for replays ----------
function watch() {
  const bar = $('replay');
  if (!bar) return;
  new MutationObserver(() => sync()).observe(bar, { attributes: true, attributeFilter: ['class'] });
  // A replay started while one is showing keeps the bar visible: the class flips hidden and back in one task and
  // the observer still fires, but rpDur changing is the surest sign of a new replay.
  new MutationObserver(() => sync()).observe($('rpDur'), { childList: true, characterData: true, subtree: true });
  window.addEventListener('resize', () => { if (st.track) layout(); });
  sync();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true });
else watch();

function injectStyle() {
  const css = `
#rpMarks { position: absolute; height: .75rem; pointer-events: none; z-index: 1; }
[data-theme="night"] #replay, :root:not([data-theme="day"]) #replay { --rpm-hire: #a3b4ff; }
[data-theme="day"] #replay { --rpm-hire: #5867c4; }
.rpm-tick { position: absolute; top: 0; height: .75rem; margin-left: -.375rem; padding: 0; border: 0; background: none; cursor: pointer; pointer-events: auto; }
.rpm-tick::before { content: ""; position: absolute; left: 3px; right: 3px; top: 4px; height: 4px; border-radius: 999px; background: var(--faint); opacity: .9; transition: transform .12s ease, opacity .12s ease; }
.rpm-tick:hover::before { transform: scaleY(1.6); opacity: 1; }
.rpm-k-hire::before, i.rpm-k-hire { background: var(--rpm-hire, #a3b4ff); }
.rpm-k-report::before, i.rpm-k-report { background: var(--ok); }
.rpm-k-failed::before, .rpm-k-error::before, .rpm-k-limit::before, .rpm-k-problem::before, i.rpm-k-failed, i.rpm-k-error, i.rpm-k-limit, i.rpm-k-problem { background: var(--bad); }
.rpm-k-answer::before, i.rpm-k-answer { background: var(--gold); box-shadow: 0 0 .5rem var(--gold-glow); }
.rpm-k-order::before, i.rpm-k-order { background: var(--text); }
.rpm-k-start::before, .rpm-k-end::before, i.rpm-k-start, i.rpm-k-end { background: var(--faint); }
.rpm-tip { position: absolute; z-index: 3; padding: .4375rem .625rem; border-radius: .75rem; background: var(--card); color: var(--text); font: .75rem/1.45 var(--sans); box-shadow: var(--shadow), inset 0 0 0 1px var(--ring-hi); pointer-events: none; white-space: nowrap; max-width: 20rem; }
.rpm-tip b { display: block; font: 600 .75rem var(--mono); color: var(--soft); margin-bottom: 1px; }
.rpm-tip div { overflow: hidden; text-overflow: ellipsis; }
.rpm-tip .more { color: var(--faint); }
#rpChapters.on { box-shadow: inset 0 0 0 1px var(--ring-hi); color: var(--text); }
#rpChaptersPop { position: absolute; right: .5rem; bottom: calc(100% + .625rem); z-index: 4; width: 20rem; border-radius: 1.125rem; background: var(--panel); box-shadow: var(--shadow), inset 0 0 0 1px var(--ring-hi); padding: .375rem; font-family: var(--sans);
  display: flex; flex-direction: column; box-sizing: border-box; max-height: calc(100vh - 2 * var(--gap) - var(--rp-h, 3.6rem) - .625rem); }
.replay:has(#rpChaptersPop) { z-index: 10; } /* in a low window the open list lies over the top bar, not under it */
.rpm-pop-head { padding: .5rem .625rem .375rem; font-size: .75rem; font-weight: 600; color: var(--soft); letter-spacing: .02em; }
.rpm-pop-head span { color: var(--faint); font-weight: 500; margin-left: 4px; }
.rpm-list { max-height: 20rem; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.rpm-row { display: flex; align-items: center; gap: .625rem; width: 100%; padding: .375rem .625rem; border: 0; border-radius: .6875rem; background: none; color: var(--text); font: .7813rem var(--sans); text-align: left; cursor: pointer; }
.rpm-row:hover, .rpm-row:focus-visible { background: var(--card-hi); }
.rpm-row:focus-visible { outline-offset: -2px; } /* inside the row: the list cuts off what sticks out */
.rpm-row.cur { background: var(--card); }
.rpm-row i { flex: none; width: .5rem; height: .5rem; border-radius: 999px; }
.rpm-row time { flex: none; min-width: 2.125rem; font: .75rem var(--mono); color: var(--faint); }
.rpm-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;
  const s = document.createElement('style');
  s.id = 'replay-marks-style';
  s.textContent = css;
  document.head.appendChild(s);
}

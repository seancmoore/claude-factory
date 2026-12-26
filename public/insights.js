// Shift insights sheet: cost, time and crew across every shift (header button "Insights", key I).
// Self-contained: no imports from app.js. It reads GET /api/state, summarizes it with insights-data.js and drives the
// Shift log's own buttons for Replay/Watch, so the replay path is exactly the one the Shift log uses.
import { summarize, dayLabel } from './insights-data.js';
import { esc } from './md.js';
import { markOver } from './over.js';
import { renderPortrait } from './axo3d.js';
import { drawAxoPreview } from './scene2d.js';

const KEY = 'factory.insights';
const REFRESH_MS = 5000;
const COST_TIP = 'Equivalent API cost reported by Claude Code (subscription plans are not billed this). While a turn is running this is an estimate.';
const RANGES = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['all', 'All']];
const METRICS = [['cost', 'Cost'], ['shifts', 'Shifts'], ['timeMs', 'Time']];
const $ = (id) => document.getElementById(id);

const prefs = (() => {
  const def = { range: '7d', includeDemos: false, metric: 'cost' };
  try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { ...def, ...(v && typeof v === 'object' ? v : {}) }; } catch { return def; }
})();
const savePrefs = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ } };

const state = { data: null, live: new Set(), timer: null, error: '', sum: null };

// ---------- formatting ----------
function fmtDur(ms) { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; }
function fmtLong(ms) { const m = Math.round(Math.max(0, ms || 0) / 60000); if (m < 60) return fmtDur(ms); const h = Math.floor(m / 60); return `${h} h ${String(m % 60).padStart(2, '0')} min`; }
function fmtMoney(v) { if (v == null) return 'n/a'; if (v > 0 && v < 0.01) return '<$0.01'; return '$' + (v >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(2)); }
function fmtNum(n) { n = n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : n.toLocaleString(); }
const fmtTime12 = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
const fmtWhen = (ms) => `${dayLabel(ms)}, ${fmtTime12(ms)}`;
const pct = (r) => (r == null ? 'n/a' : Math.round(r * 100) + '%');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const metricText = (k, v) => (k === 'cost' ? fmtMoney(v) : k === 'timeMs' ? fmtDur(v) : String(v));
const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// ---------- styles (ins- prefixed; the sheet itself reuses .sheet / .sheet-card / .panel-head) ----------
const STYLE = `
.ins-card { width: min(70rem, 95vw); max-height: 88vh; outline: none; }
.ins-zero { position: absolute; left: 3.125rem; right: .375rem; top: .625rem; bottom: 1.625rem; display: grid; place-items: center; font-size: .7813rem; color: var(--faint); pointer-events: none; }
.ins-zero span { background: var(--card); padding: 3px .75rem; border-radius: 99px; }
.ins-card .panel-head { padding: 1.25rem 1.5rem .375rem; align-items: flex-start; }
.ins-head-r { display: flex; align-items: center; gap: .875rem; flex-wrap: wrap; justify-content: flex-end; }
.ins-demos { display: inline-flex; align-items: center; gap: .5625rem; font-size: .7813rem; color: var(--soft); cursor: pointer; user-select: none; }
.ins-demos .switch { width: 2.375rem; height: 1.375rem; }
.ins-demos .switch i::after { width: 1rem; height: 1rem; }
.ins-demos .switch input:checked + i::after { transform: translateX(1rem); }
.ins-body { overflow-y: auto; padding: .5rem 1.5rem 1.375rem; display: flex; flex-direction: column; gap: 1.125rem; min-height: 0; overscroll-behavior: contain; }
.ins-kpis { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: .625rem; }
.ins-kpi { background: var(--card); border-radius: 1.125rem; padding: .8125rem .9375rem .75rem; box-shadow: inset 0 0 0 1px var(--ring); min-width: 0; }
.ins-kpi span { display: block; font-size: .75rem; color: var(--faint); letter-spacing: .01em; }
.ins-kpi b { display: block; margin-top: .3125rem; font-family: var(--mono); font-size: 1.3125rem; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-kpi small { display: block; margin-top: 3px; font-size: .75rem; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-box { background: var(--card); border-radius: 1.25rem; padding: .9375rem 1.125rem .875rem; box-shadow: inset 0 0 0 1px var(--ring); min-width: 0; }
.ins-box h3 { margin: 0; font-size: .8125rem; font-weight: 650; color: var(--text); }
.ins-box h3 small { font-weight: 500; color: var(--faint); margin-left: .375rem; font-size: .75rem; }
.ins-bh { display: flex; align-items: center; justify-content: space-between; gap: .625rem; margin-bottom: .625rem; }
.ins-chart { position: relative; height: 13.125rem; }
.ins-chart svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ins-chart .grid line { stroke: var(--ring-hi); stroke-width: 1; shape-rendering: crispEdges; }
.ins-chart .grid text, .ins-chart .xl text { fill: var(--faint); font: .75rem var(--mono); }
.ins-chart .xl text { font-family: var(--sans); font-size: .75rem; }
.ins-bar path { fill: color-mix(in srgb, var(--faint) 46%, var(--card)); transition: fill .15s; }
.ins-bar.zero path { fill: var(--ring-hi); }
.ins-bar.max path { fill: var(--gold); }
.ins-chart svg:hover .ins-bar.max path { fill: color-mix(in srgb, var(--faint) 46%, var(--card)); }
.ins-chart svg .ins-bar:hover path { fill: var(--gold); }
.ins-bar rect { fill: transparent; cursor: default; }
.ins-two { display: grid; grid-template-columns: 1fr 1fr; gap: .875rem; }
.ins-t { width: 100%; border-collapse: collapse; font-size: .7813rem; }
.ins-t th { text-align: right; font-weight: 500; font-size: .75rem; color: var(--faint); padding: 0 .5rem .4375rem; white-space: nowrap; }
.ins-t td { text-align: right; padding: .5rem; font-family: var(--mono); font-size: .75rem; color: var(--soft); border-top: 1px solid var(--ring); white-space: nowrap; }
.ins-t th:first-child, .ins-t td:first-child { text-align: left; padding-left: 0; }
.ins-t th:last-child, .ins-t td:last-child { padding-right: 0; }
.ins-t td:first-child { font-family: var(--sans); font-size: .7813rem; color: var(--text); white-space: normal; }
.ins-t td.bad { color: var(--bad); }
.ins-share { display: block; height: 3px; border-radius: 3px; margin-top: .3125rem; background: color-mix(in srgb, var(--faint) 46%, var(--card)); min-width: 3px; }
.ins-crew { display: grid; grid-template-columns: repeat(auto-fill, minmax(13.125rem, 1fr)); gap: .625rem; }
.ins-hire { display: flex; gap: .6875rem; align-items: center; padding: .5625rem .625rem; border-radius: 1rem; background: var(--panel); box-shadow: inset 0 0 0 1px var(--ring); min-width: 0; }
.ins-hire canvas.av { width: 2.875rem; height: 2.875rem; border-radius: .875rem; }
.ins-hire div { min-width: 0; }
.ins-hire b { display: block; font-size: .8125rem; font-weight: 650; color: var(--text); }
.ins-hire em { display: block; font-style: normal; font-size: .75rem; color: var(--soft); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-hire small { display: block; font-size: .75rem; color: var(--faint); margin-top: 2px; font-family: var(--mono); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-list { display: flex; flex-direction: column; }
.ins-row { display: flex; align-items: center; gap: .75rem; padding: .5625rem 0; border-top: 1px solid var(--ring); min-width: 0; }
.ins-row:first-child { border-top: none; padding-top: 2px; }
.ins-row .tt { flex: 1; min-width: 0; }
.ins-row .tt b { display: block; font-size: .7813rem; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-row .tt span { display: block; font-size: .75rem; color: var(--faint); font-family: var(--mono); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ins-row .v { font-family: var(--mono); font-size: .8125rem; color: var(--text); flex: none; min-width: 4rem; text-align: right; }
.ins-row .v.dim { color: var(--faint); }
.ins-row button { flex: none; }
.ins-none { color: var(--faint); font-size: .7813rem; padding: .375rem 0; }
.ins-empty { text-align: center; padding: 2.875rem 1.25rem 2.5rem; color: var(--soft); font-size: .875rem; background: var(--card); border-radius: 1.25rem; box-shadow: inset 0 0 0 1px var(--ring); }
.ins-empty b { display: block; font-size: .9375rem; color: var(--text); margin-bottom: .375rem; font-weight: 650; }
.ins-foot { font-size: .75rem; color: var(--faint); margin: 2px 2px 0; }
.ins-err { color: var(--bad); font-size: .7813rem; }
@media (max-width: 1100px) { .ins-kpis { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 820px) { .ins-two { grid-template-columns: 1fr; } .ins-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
`;

// ---------- DOM ----------
function mount() {
  const style = document.createElement('style');
  style.id = 'insightsStyle';
  style.textContent = STYLE;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.className = 'row';
  btn.id = 'btnInsights';
  btn.type = 'button';
  btn.title = 'Cost, time and crew across all shifts (I)';
  btn.dataset.palette = 'Open shift insights';
  btn.innerHTML = '<svg class="ic" aria-hidden="true"><use href="assets/icons/icons.svg#i-coins"/></svg><span class="sp">Insights</span><kbd>I</kbd>';
  $('btnShifts').after(btn);

  const sheet = document.createElement('div');
  sheet.className = 'sheet hidden';
  sheet.id = 'insights';
  sheet.innerHTML = `<div class="sheet-card ins-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="insTitle">
    <div class="panel-head">
      <div><h2 id="insTitle">Insights</h2><span class="muted">Cost, time and crew across every shift.</span></div>
      <div class="ins-head-r">
        <div class="chips" id="insRange">${RANGES.map(([k, l]) => `<button type="button" class="chipb" data-r="${k}">${l}</button>`).join('')}</div>
        <label class="ins-demos" title="Demo shifts are scripted and cost nothing"><span class="switch"><input type="checkbox" id="insDemos"><i></i></span>Include demos</label>
        <button class="icon" id="insClose" title="Close (Esc)" aria-label="Close"><svg class="ic"><use href="assets/icons/icons.svg#i-close"/></svg></button>
      </div>
    </div>
    <div class="ins-body" id="insBody"></div>
  </div>`;
  document.body.appendChild(sheet);

  btn.addEventListener('click', open);
  $('insClose').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  $('insRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-r]');
    if (!b) return;
    prefs.range = b.dataset.r; savePrefs(); render();
  });
  $('insDemos').addEventListener('change', (e) => { prefs.includeDemos = e.target.checked; savePrefs(); render(); });
  $('insBody').addEventListener('click', onBodyClick);

  // Esc closes this sheet before app.js sees it (capture on window runs first).
  window.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    // Keep the app's single-key shortcuts (H, R, B, 1-9...) from firing underneath the open sheet.
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) e.stopPropagation();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'i' && e.key !== 'I') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const a = document.activeElement;
    if (a && (/INPUT|TEXTAREA|SELECT/.test(a.tagName) || a.isContentEditable)) return;
    if ([...document.querySelectorAll('.sheet')].some((s) => !s.classList.contains('hidden'))) return;
    e.preventDefault();
    open();
  });
  let rz = 0;
  window.addEventListener('resize', () => { if (!isOpen()) return; cancelAnimationFrame(rz); rz = requestAnimationFrame(renderChart); });
}

const isOpen = () => !!$('insights') && !$('insights').classList.contains('hidden');

async function refresh() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error(res.statusText || 'HTTP ' + res.status);
    const s = await res.json();
    state.data = s;
    state.live = new Set(Array.isArray(s.live) ? s.live : []);
    state.error = '';
  } catch (e) {
    state.error = 'Could not reach the factory server: ' + (e && e.message ? e.message : 'unknown error');
  }
  if (isOpen()) render();
}

function open() {
  if (isOpen()) return;
  $('insights').classList.remove('hidden');
  markOver();
  render(); // last known numbers (or the loading note) at once, fresh ones a moment later
  refresh();
  clearInterval(state.timer);
  state.timer = setInterval(refresh, REFRESH_MS);
  document.querySelector('#insights .ins-card').focus({ preventScroll: true }); // keyboard users land in the sheet, no ring on ✕
}
function close() {
  clearInterval(state.timer);
  state.timer = null;
  $('insights').classList.add('hidden');
  markOver();
}

// ---------- render ----------
function render() {
  for (const b of $('insRange').children) b.classList.toggle('on', b.dataset.r === prefs.range);
  $('insDemos').checked = !!prefs.includeDemos;
  const body = $('insBody');
  if (!state.data) { setBody(body, state.error ? `<div class="ins-err">${esc(state.error)}</div>` : '<div class="ins-none">Loading shifts…</div>'); return; }
  const jobs = (state.data.jobs || []).map((j) => (j && state.live.has(j.id) && !['running', 'waiting'].includes(j.status) ? { ...j, status: 'running' } : j));
  const s = summarize(jobs, state.data.crew, { range: prefs.range, includeDemos: prefs.includeDemos, now: Date.now() });
  state.sum = s;
  const err = state.error ? `<div class="ins-err">${esc(state.error)}</div>` : '';
  const foot = '<p class="ins-foot">Cost is the equivalent API price Claude Code reports. Subscription plans are not billed this.</p>';
  if (!s.totals.shifts) {
    setBody(body, `${err}<div class="ins-empty"><b>Nothing to count yet</b>No shifts in this range yet. Run one, or include demos to see how this looks.</div>${crewHtml(s)}${foot}`);
    paintCrew(body);
    return;
  }
  setBody(body, `${err}${kpiHtml(s)}
    <section class="ins-box"><div class="ins-bh"><h3 id="insChartTitle"></h3>
      <div class="seg" id="insMetric">${METRICS.map(([k, l]) => `<button type="button" data-m="${k}" class="${prefs.metric === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="ins-chart" id="insChart"></div></section>
    <div class="ins-two">${tableHtml('By factory', s.byFactory, 'Factory')}${tableHtml('By model', s.byModel, 'Model')}</div>
    ${crewHtml(s)}
    <div class="ins-two">${listHtml('Costliest', s.top.costliest, 'cost')}${listHtml('Longest', s.top.longest, 'time')}</div>
    ${foot}`);
  renderChart();
  paintCrew(body);
}

// Only touch the DOM when the markup changed, so the 5 s refresh does not reset hover or repaint portraits.
function setBody(el, html) { if (el._html === html) return; el._html = html; const top = el.scrollTop; el.innerHTML = html; el.scrollTop = top; }

function kpiHtml(s) {
  const t = s.totals;
  const avg = t.shifts && t.priced ? `avg ${fmtMoney(t.cost / Math.max(1, t.priced))} a shift` : t.priced ? '' : 'no cost reported';
  const tiles = [
    ['Shifts', fmtNum(t.shifts), [t.live ? `${t.live} live` : '', t.turns ? plural(t.turns, 'turn') : ''].filter(Boolean).join(' · ')],
    ['Cost (equiv.)', fmtMoney(t.cost), avg, COST_TIP],
    ['Time on the clock', fmtLong(t.timeMs), t.shifts ? `avg ${fmtLong(t.timeMs / t.shifts)} a shift` : ''],
    ['Workers hired', fmtNum(t.workers), t.shifts ? `${(t.workers / t.shifts).toFixed(1)} a shift` : ''],
    ['Tool calls', fmtNum(t.tools), t.workers ? `${(t.tools / Math.max(1, t.workers)).toFixed(1)} per worker` : ''],
    ['Success rate', pct(t.successRate), `${t.done} done · ${t.failed} failed${t.stopped ? ` · ${t.stopped} stopped` : ''}`],
  ];
  return `<div class="ins-kpis">${tiles.map(([l, v, sub, tip]) => `<div class="ins-kpi"${tip ? ` title="${esc(tip)}"` : ''}><span>${esc(l)}</span><b>${esc(v)}</b><small>${esc(sub || ' ')}</small></div>`).join('')}</div>`;
}

function tableHtml(title, rows, first) {
  if (!rows.length) return `<section class="ins-box"><div class="ins-bh"><h3>${esc(title)}</h3></div><div class="ins-none">Nothing here yet.</div></section>`;
  const max = Math.max(...rows.map((r) => r.cost), 0);
  return `<section class="ins-box"><div class="ins-bh"><h3>${esc(title)}</h3></div><table class="ins-t">
    <thead><tr><th>${esc(first)}</th><th>Shifts</th><th title="${esc(COST_TIP)}">Cost</th><th>Avg time</th><th>Failed</th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${esc(clip(r.label, 34))}${max > 0 ? `<i class="ins-share" style="width:${Math.max(1, (r.cost / max) * 100).toFixed(1)}%"></i>` : ''}</td><td>${r.shifts}</td><td>${fmtMoney(r.cost)}</td><td>${fmtDur(r.avgTimeMs)}</td><td class="${r.failRate > 0 ? 'bad' : ''}">${pct(r.failRate)}</td></tr>`).join('')}</tbody></table></section>`;
}

function crewHtml(s) {
  if (!s.crew.length) return '';
  return `<section class="ins-box"><div class="ins-bh"><h3>Saved crew<small>all time, most hired first</small></h3></div><div class="ins-crew">${s.crew.map((h) => {
    const used = h.hires ? `hired ${h.hires}× over ${plural(h.shifts, 'shift')}` : 'not hired yet';
    const last = h.lastAt ? `last ${fmtTime12(h.lastAt)} ${dayLabel(h.lastAt)}` : '';
    return `<div class="ins-hire" title="${esc(h.name)}${h.title ? ', ' + esc(h.title) : ''}"><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><div><b>${esc(h.name)}</b><em>${esc(h.title || 'Saved worker')}</em><small>${esc(used)}${last ? '<br>' + esc(last) : ''}</small></div></div>`;
  }).join('')}</div></section>`;
}

function listHtml(title, rows, kind) {
  const body = rows.length ? rows.map((r) => {
    const v = kind === 'cost' ? (r.demo ? 'demo' : fmtMoney(r.cost)) : fmtDur(r.timeMs);
    const meta = [fmtWhen(r.createdAt), r.live ? 'live' : r.status, kind === 'cost' ? fmtDur(r.timeMs) : r.demo ? 'demo' : fmtMoney(r.cost)].filter(Boolean).join(' · ');
    const act = r.live ? 'watch' : 'replay';
    return `<div class="ins-row"><div class="tt"><b title="${esc(r.title)}">${esc(r.title || '(empty)')}</b><span>${esc(meta)}</span></div><span class="v${(kind === 'cost' && (r.demo || r.cost == null)) ? ' dim' : ''}">${esc(v)}</span><button type="button" class="ghost small" data-ins="${act}" data-id="${esc(r.id)}">${r.live ? 'Watch' : 'Replay'}</button></div>`;
  }).join('') : '<div class="ins-none">Nothing here yet.</div>';
  return `<section class="ins-box"><div class="ins-bh"><h3>${esc(title)}</h3></div><div class="ins-list">${body}</div></section>`;
}

function paintCrew(root) {
  for (const c of root.querySelectorAll('.ins-hire canvas.av')) {
    const k = c.dataset.morph + '|' + c.dataset.hat;
    if (c.dataset.painted === k) continue;
    try {
      if (!renderPortrait(c, c.dataset.morph, c.dataset.hat || 'hardhat', { mode: 'head' })) drawAxoPreview(c, c.dataset.morph, c.dataset.hat || 'hardhat', { zoom: 1.45 });
    } catch { /* a missing picture is fine */ }
    c.dataset.painted = k;
  }
}

// Bar chart in real pixels (measured), so text and rounded corners are not stretched.
function renderChart() {
  const box = $('insChart');
  const s = state.sum;
  if (!box || !s) return;
  const metric = METRICS.some(([k]) => k === prefs.metric) ? prefs.metric : 'cost';
  for (const b of $('insMetric').children) b.classList.toggle('on', b.dataset.m === metric);
  $('insChartTitle').innerHTML = `${{ cost: 'Cost per day', shifts: 'Shifts per day', timeMs: 'Time on the clock per day' }[metric]}<small>${esc({ today: 'today', '7d': 'last 7 days', '30d': 'last 30 days', all: 'most recent days with shifts' }[s.range])}</small>`;
  const days = s.byDay;
  const W = Math.max(280, box.clientWidth || 600), H = Math.max(140, box.clientHeight || 210);
  const L = 50, R = 6, T = 10, B = 26;
  const iw = W - L - R, ih = H - T - B;
  const vals = days.map((d) => d[metric] || 0);
  const peak = Math.max(0, ...vals);
  const top = niceMax(peak, metric);
  const n = Math.max(1, days.length);
  const slot = iw / n;
  const bw = Math.max(3, Math.min(46, slot * 0.62));
  let maxI = -1;
  if (peak > 0) for (let i = 0; i < vals.length; i++) if (vals[i] === peak) maxI = i;
  const y = (v) => T + ih - (top ? (v / top) * ih : 0);
  const grid = [0, 0.5, 1].map((f) => { const v = top * f; const yy = Math.round(y(v)) + 0.5; return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/><text x="${L - 8}" y="${yy + 3.5}" text-anchor="end">${esc(axisText(metric, v))}</text>`; }).join('');
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
  let bars = '', xl = '';
  days.forEach((d, i) => {
    const v = vals[i];
    const cx = L + slot * (i + 0.5);
    const x = cx - bw / 2;
    const h = v > 0 ? Math.max(3, (v / (top || 1)) * ih) : 2;
    const r = Math.min(6, bw / 2, h);
    const yb = T + ih;
    const p = `M${x},${yb}V${yb - h + r}Q${x},${yb - h} ${x + r},${yb - h}H${x + bw - r}Q${x + bw},${yb - h} ${x + bw},${yb - h + r}V${yb}Z`;
    const tip = `${d.label}: ${fmtMoney(d.cost)} · ${plural(d.shifts, 'shift')} · ${fmtDur(d.timeMs)}`;
    bars += `<g class="ins-bar${i === maxI ? ' max' : ''}${v > 0 ? '' : ' zero'}"><rect x="${(L + slot * i).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${ih}"/><path d="${p}"/><title>${esc(tip)}</title></g>`;
    if (i % every === 0) xl += `<text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc($('insChartTitle').textContent)}"><g class="grid">${grid}</g><g>${bars}</g><g class="xl">${xl}</g></svg>${peak > 0 ? '' : `<div class="ins-zero"><span>${esc(zeroNote(metric, s))}</span></div>`}`;
}
function zeroNote(metric, s) {
  if (metric !== 'cost') return 'Nothing on the clock in this range.';
  return s.top.costliest.length && s.top.costliest.every((r) => r.demo) ? 'Demo shifts are free, so there is no cost to chart.' : 'No cost reported in this range.';
}
function niceMax(v, metric) {
  if (!(v > 0)) return metric === 'cost' ? 1 : metric === 'timeMs' ? 60000 : 2;
  if (metric === 'timeMs') { const steps = [60e3, 2 * 60e3, 5 * 60e3, 10 * 60e3, 20 * 60e3, 30 * 60e3, 3600e3, 2 * 3600e3, 4 * 3600e3, 6 * 3600e3, 12 * 3600e3, 24 * 3600e3]; return steps.find((s) => s >= v) || Math.ceil(v / 3600e3) * 3600e3; }
  const mag = 10 ** Math.floor(Math.log10(v));
  const top = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= v);
  return metric === 'shifts' ? Math.max(2, Math.ceil(top / 2) * 2) : top;
}
function axisText(metric, v) {
  if (metric === 'cost') return v === 0 ? '$0' : v < 1 ? '$' + v.toFixed(2) : '$' + (Number.isInteger(v) ? v : v.toFixed(1));
  if (metric === 'timeMs') { const m = Math.round(v / 60000); return m >= 60 ? `${+(m / 60).toFixed(1)} h` : `${m} min`; }
  return String(Math.round(v));
}

// ---------- actions ----------
function onBodyClick(e) {
  const m = e.target.closest('#insMetric button[data-m]');
  if (m) { prefs.metric = m.dataset.m; savePrefs(); renderChart(); return; }
  const b = e.target.closest('button[data-ins]');
  if (b) openInShiftLog(b.dataset.id, b.dataset.ins);
}

// Replay/Watch go through the Shift log's own buttons, so app.js stays the only owner of replays.
function openInShiftLog(id, act) {
  close();
  const shiftsBtn = $('btnShifts');
  if (!shiftsBtn) return;
  shiftsBtn.click();
  const q = $('shiftSearch');
  if (q && q.value) { q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); }
  document.querySelector('#shiftChips [data-f="all"]')?.click();
  const sel = (a) => `#shiftList [data-a="${a}"][data-id="${CSS.escape(id)}"]`;
  const target = document.querySelector(sel(act)) || document.querySelector(sel(act === 'watch' ? 'replay' : 'watch'));
  if (target) target.click();
}

mount();

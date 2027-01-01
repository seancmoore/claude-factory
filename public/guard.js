// Shift limits UI: a "Limits" button in the composer (cost, token and time caps for new shifts, saved on the server),
// a slim meter above the order box while the viewed shift runs with limits, a "Raise 50%" after a warning, and a
// way to continue after a shift was stopped by its limit. The server enforces the caps (server/guard.js), even with
// this tab closed. Self-contained: no imports from app.js, no EventSource of its own. It reads window.factory
// (S.viewing, S.jobs, S.live, tracks) and polls at most once per second.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const factory = () => window.factory || {};
const OFF = { maxCostUsd: 0, maxTokens: 0, maxMinutes: 0 };
const KEY = { cost: 'maxCostUsd', tokens: 'maxTokens', minutes: 'maxMinutes' };
const WARN_AT = 0.8;

// Same relative prices as server/guard.js and app.js RATES.
const RATES = [[/opus/i, 5, 25], [/sonnet/i, 3, 15], [/haiku/i, 1, 5], [/.*/, 3, 15]];
function estimate(u) {
  const [, i, o] = RATES.find(([re]) => re.test(u.model || '')) || RATES[3];
  return ((u.inputRaw || 0) * i + (u.cacheWrite || 0) * i * 1.25 + (u.cacheRead || 0) * i * 0.1 + (u.output || 0) * o) / 1e6;
}

const css = `
#btnLimits { display: inline-flex; align-items: center; gap: .375rem; font-variant-numeric: tabular-nums; }
#btnLimits svg { width: .8125rem; height: .8125rem; flex: none; opacity: .8; }
#btnLimits.gd-set { color: var(--text); }
#btnLimits.gd-open { box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--text); }
#gdPop { position: fixed; z-index: 30; width: 18.75rem; border-radius: 1.375rem; background: var(--panel); color: var(--text);
  box-shadow: var(--shadow), inset 0 0 0 1px var(--ring-hi); font: .8125rem/1.45 var(--sans); padding: 1rem 1rem .875rem;
  animation: gd-in .18s ease-out; }
#gdPop.hidden { display: none; }
@keyframes gd-in { from { opacity: 0; transform: translateY(.375rem); } to { opacity: 1; transform: none; } }
.gd-head { display: flex; align-items: baseline; gap: .5rem; margin-bottom: 2px; }
.gd-head h3 { margin: 0; font-size: .875rem; font-weight: 650; }
.gd-sub { color: var(--faint); font-size: .75rem; margin: 0 0 .75rem; }
.gd-row { display: grid; grid-template-columns: 1fr 7rem; align-items: center; gap: .625rem; padding: .375rem 0; }
.gd-row b { display: block; font-weight: 600; font-size: .7813rem; }
.gd-row small { display: block; color: var(--faint); font-size: .75rem; }
.gd-in { position: relative; }
.gd-in input { width: 100%; border: 0; border-radius: .75rem; padding: .5rem .625rem; background: var(--term); color: var(--text);
  font: 600 .8125rem var(--sans); font-variant-numeric: tabular-nums; text-align: right; box-shadow: inset 0 0 0 1px var(--ring-hi); }
.gd-in input:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px var(--accent-glow); }
.gd-in input::placeholder { color: var(--faint); font-weight: 500; }
.gd-in .gd-pre { position: absolute; left: .625rem; top: 50%; transform: translateY(-50%); color: var(--faint); font-size: .75rem; pointer-events: none; }
.gd-note { color: var(--faint); font-size: .75rem; margin: .625rem 0 .75rem; line-height: 1.45; }
.gd-foot { display: flex; gap: .5rem; justify-content: flex-end; align-items: center; }
.gd-foot .gd-clear { margin-right: auto; background: none; border: 0; padding: 0; font: 600 .75rem var(--sans); color: var(--soft); cursor: pointer; }
.gd-foot .gd-clear:hover { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
.gd-saved { color: var(--ok); font-size: .75rem; }
#guardMeter { display: grid; grid-template-columns: auto 1fr auto; align-items: center; column-gap: .625rem; row-gap: .4375rem;
  padding: .5625rem .75rem .625rem; border-radius: .875rem; background: var(--term); box-shadow: inset 0 0 0 1px var(--ring);
  font-size: .75rem; color: var(--soft); font-variant-numeric: tabular-nums; }
#guardMeter.hidden { display: none; }
#guardMeter .gd-lbl { font-weight: 600; color: var(--soft); letter-spacing: .2px; white-space: nowrap; }
#guardMeter .gd-txt { white-space: nowrap; text-align: right; overflow: hidden; text-overflow: ellipsis; }
#guardMeter .gd-bar { grid-column: 1 / -1; grid-row: 2; height: .3125rem; border-radius: 999px; background: var(--ring-hi); overflow: hidden; }
#guardMeter .gd-bar i { display: block; height: 100%; width: 0; border-radius: inherit; background: color-mix(in srgb, var(--text) 42%, transparent);
  transition: width .6s ease, background .4s; }
#guardMeter .gd-act { padding: 3px .6875rem; font-size: .75rem; white-space: nowrap; }
#guardMeter.gd-warn { background: color-mix(in srgb, var(--warn) 7%, var(--term)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 28%, transparent); }
#guardMeter.gd-warn .gd-bar i { background: color-mix(in srgb, var(--warn) 80%, transparent); }
#guardMeter.gd-warn .gd-txt { color: var(--warn); }
#guardMeter.gd-stop { display: flex; flex-wrap: wrap; align-items: center; gap: 4px .625rem;
  background: color-mix(in srgb, var(--warn) 8%, var(--term)); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 30%, transparent); }
#guardMeter.gd-stop .gd-lbl { color: var(--warn); }
#guardMeter.gd-stop .gd-txt { flex: 1 1 auto; text-align: left; white-space: normal; color: var(--soft); }
#guardMeter.gd-stop .gd-act { flex: 0 0 auto; margin-top: 4px; }
#guardMeter .gd-err { grid-column: 1 / -1; flex: 1 0 100%; margin: 0; color: var(--bad); line-height: 1.4; overflow-wrap: anywhere; }
#guardMeter .gd-err:empty { display: none; }
#gdPop input[type=number]::-webkit-inner-spin-button, #gdPop input[type=number]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
#gdPop input[type=number] { -moz-appearance: textfield; }
.entry.gd-log { color: color-mix(in srgb, var(--warn) 85%, var(--soft)); }
.entry.gd-log::before { content: ""; display: inline-block; width: .375rem; height: .375rem; border-radius: 50%; margin: 0 .4375rem 1px 0; background: var(--warn); vertical-align: middle; }
`;

// ---------- formatting ----------
const trim = (n, d) => String(Number(n.toFixed(d)));
function fmtTokens(n) {
  n = Math.max(0, Number(n) || 0);
  if (n >= 1e6) return trim(n / 1e6, n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1000) return Math.floor(n / 1000) + 'k';
  return String(Math.round(n));
}
const money = (n) => '$' + (Number.isInteger(n) ? String(n) : n.toFixed(2));
const hasCaps = (g) => !!g && (g.maxCostUsd > 0 || g.maxTokens > 0 || g.maxMinutes > 0);
function summary(g) {
  if (!hasCaps(g)) return 'Limits off';
  const parts = [];
  if (g.maxCostUsd > 0) parts.push(money(g.maxCostUsd));
  if (g.maxTokens > 0) parts.push(fmtTokens(g.maxTokens) + ' tok');
  if (g.maxMinutes > 0) parts.push(trim(g.maxMinutes, 1) + ' min');
  return parts.join(' · ');
}
function capText(limit, cap) {
  if (limit === 'cost') return '$' + cap.toFixed(2);
  if (limit === 'tokens') return fmtTokens(cap) + ' tokens';
  return trim(cap, 1) + ' min';
}
// 50% more, rounded to something a person would type.
function raised(g) {
  const out = { ...OFF, ...g };
  if (out.maxCostUsd > 0) out.maxCostUsd = Math.ceil(out.maxCostUsd * 1.5 * 100) / 100;
  if (out.maxTokens > 0) out.maxTokens = Math.ceil(out.maxTokens * 1.5 / 1000) * 1000;
  if (out.maxMinutes > 0) out.maxMinutes = Math.ceil(out.maxMinutes * 1.5);
  return out;
}

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-factory': '1' }, body: body ? JSON.stringify(body) : undefined })
    .catch(() => { throw new Error('the factory server does not answer'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// ---------- state ----------
const state = { config: { ...OFF }, open: false, busy: false, lastKey: '' };

function readConfig() {
  const g = factory().S?.settings?.guard;
  if (g) state.config = { ...OFF, ...g };
  return state.config;
}

// ---------- button + popover ----------
const ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M2.5 11.5a5.5 5.5 0 1 1 11 0"/><path d="M8 11.5 10.6 7.4"/><circle cx="8" cy="11.5" r=".9" fill="currentColor" stroke="none"/></svg>';
let btn; let pop; let meter;

function renderButton() {
  if (!btn) return;
  const g = readConfig();
  const label = summary(g);
  if (btn.dataset.label === label) return;
  btn.dataset.label = label;
  btn.innerHTML = ICON + `<span>${esc(label)}</span>`;
  btn.classList.toggle('gd-set', hasCaps(g));
  btn.title = hasCaps(g) ? `Shift limits for new shifts: ${label}. Click to change.` : 'Set cost, token and time limits that stop a runaway shift';
}

function field(id, label, hint, value, pre, step) {
  return `<label class="gd-row" for="${id}"><span><b>${label}</b><small>${hint}</small></span>
    <span class="gd-in">${pre ? `<span class="gd-pre">${pre}</span>` : ''}<input id="${id}" type="number" min="0" step="${step}" inputmode="decimal" placeholder="Off" value="${value || ''}"></span></label>`;
}

function renderPop() {
  const g = readConfig();
  pop.innerHTML = `<div class="gd-head"><h3>Shift limits</h3></div>
    <p class="gd-sub">A shift warns at 80% and stops at 100% of any limit. Leave a box empty for no limit.</p>
    ${field('gdCost', 'Max cost', 'equiv. $', g.maxCostUsd, '$', '0.5')}
    ${field('gdTokens', 'Max tokens', 'thousands', g.maxTokens ? g.maxTokens / 1000 : 0, '', '10')}
    ${field('gdMinutes', 'Max minutes', 'while it works', g.maxMinutes, '', '5')}
    <p class="gd-note">Applies to new shifts. Cost is the equivalent API price, an estimate while a turn runs.</p>
    <div class="gd-foot"><button type="button" class="gd-clear" id="gdClear">Turn off</button><span class="gd-saved" id="gdMsg"></span>
      <button type="button" class="primary small" id="gdSave">Save</button></div>`;
  $('gdSave').onclick = () => save();
  $('gdClear').onclick = () => { for (const id of ['gdCost', 'gdTokens', 'gdMinutes']) $(id).value = ''; save(); };
  pop.querySelectorAll('input').forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }));
}

function place() {
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 300;
  const h = pop.offsetHeight || 300;
  const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left));
  const top = r.top - h - 10 > 12 ? r.top - h - 10 : Math.min(window.innerHeight - h - 12, r.bottom + 10);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

function openPop() {
  state.open = true;
  renderPop();
  pop.classList.remove('hidden');
  btn.classList.add('gd-open');
  btn.setAttribute('aria-expanded', 'true');
  place();
  setTimeout(() => $('gdCost')?.focus(), 0);
}
function closePop(refocus) {
  if (!state.open) return;
  state.open = false;
  pop.classList.add('hidden');
  btn.classList.remove('gd-open');
  btn.setAttribute('aria-expanded', 'false');
  if (refocus) btn.focus();
}

async function putSettings(guard) {
  const j = await api('PUT', '/api/settings', { guard });
  state.config = { ...OFF, ...j.settings.guard };
  const S = factory().S;
  if (S) S.settings = { ...(S.settings || {}), guard: state.config };
  renderButton();
  return state.config;
}

async function save() {
  if (state.busy) return;
  const n = (id) => { const v = parseFloat($(id).value); return Number.isFinite(v) && v > 0 ? v : 0; };
  const guard = { maxCostUsd: n('gdCost'), maxTokens: Math.round(n('gdTokens') * 1000), maxMinutes: n('gdMinutes') };
  state.busy = true;
  try {
    await putSettings(guard);
    closePop(true);
  } catch (e) {
    const m = $('gdMsg');
    if (m) { m.style.color = 'var(--bad)'; m.textContent = 'Could not save: ' + e.message; }
  } finally { state.busy = false; }
}

// ---------- meter ----------
// What the viewed shift has used, worked out from its events the same way the server does.
function usedOf(tr, row) {
  let tokens = 0; let est = 0; let reported = 0; let guard = row?.guard || null;
  let activeMs = 0; let runningSince = 0; let lastT = 0;
  const demo = !!row?.demo;
  let warned = false; let stop = null;
  for (const ev of tr.events) {
    lastT = ev.t || lastT;
    switch (ev.kind) {
      case 'worker.usage': case 'foreman.usage':
        tokens += (ev.inputRaw || 0) + (ev.cacheRead || 0) + (ev.cacheWrite || 0) + (ev.output || 0);
        est += estimate(ev);
        break;
      case 'job.result':
        if (typeof ev.costUsd === 'number' && ev.costUsd > 0) { reported = Math.max(reported, ev.costUsd - (ev.costBefore || 0)); est = 0; }
        break;
      case 'job.status':
        if (demo) break;
        if (ev.status === 'running' && runningSince == null) runningSince = ev.t || 0;
        else if (ev.status !== 'running' && runningSince != null) { activeMs += (ev.t || 0) - runningSince; runningSince = null; }
        break;
      case 'job.guard':
        if (ev.level === 'warn') warned = true; else stop = ev;
        break;
      case 'job.guardSet':
        guard = ev.guard; warned = false;
        break;
      default: break;
    }
  }
  const now = row?.createdAt ? Date.now() - row.createdAt : lastT;
  if (runningSince != null) activeMs += Math.max(lastT, now) - runningSince;
  return { tokens, cost: reported + est, minutes: activeMs / 60000, guard, warned, stop };
}

function worst(u) {
  let best = null;
  for (const limit of ['cost', 'tokens', 'minutes']) {
    const cap = u.guard?.[KEY[limit]];
    if (!(cap > 0)) continue;
    const ratio = u[limit] / cap;
    if (!best || ratio > best.ratio) best = { limit, cap, ratio };
  }
  return best;
}

function setMeter(key, cls, html, bind) {
  meter.className = cls;
  if (state.lastKey === key) return false;
  state.lastKey = key;
  meter.innerHTML = html;
  if (bind) bind();
  return true;
}

function hideMeter() {
  if (!meter.classList.contains('hidden')) meter.className = 'hidden';
  state.lastKey = '';
}

function tick() {
  const f = factory();
  const S = f.S;
  if (!S || !meter) return;
  if (!state.open) renderButton();
  const id = S.viewing;
  const tr = id && f.tracks?.get(id);
  const row = id && (S.jobs || []).find((j) => j.id === id);
  if (!tr || !row || tr.replay) { hideMeter(); return; }
  const u = usedOf(tr, row);
  syncLog(tr, id);
  const live = S.live?.has(id) && !tr.events.some((e) => e.kind === 'job.end');
  const stopped = !live && (row.stopReason === 'guard' || !!u.stop);
  if (stopped) {
    const s = u.stop;
    const detail = s ? `${s.limit === 'cost' ? '$' + s.value.toFixed(2) : s.limit === 'tokens' ? fmtTokens(s.value) : trim(s.value, 1)} of ${capText(s.limit, s.cap)}.` : '';
    setMeter(`stop:${id}`, 'gd-stop', `<span class="gd-lbl">Stopped by its limit</span><span class="gd-txt">${esc(detail)}</span>
      <button type="button" class="ghost small gd-act" id="gdContinue" data-palette="Continue with a higher limit">Continue with a higher limit</button>`,
    () => { $('gdContinue').onclick = () => continueHigher(u.guard); });
    return;
  }
  if (!live || !hasCaps(u.guard)) { hideMeter(); return; }
  const w = worst(u);
  const pct = Math.min(100, Math.round(w.ratio * 100));
  const warn = u.warned || w.ratio >= WARN_AT;
  const text = `${pct}% of ${capText(w.limit, w.cap)}`;
  const label = w.limit === 'cost' ? 'Cost limit' : w.limit === 'tokens' ? 'Token limit' : 'Time limit';
  const key = `live:${id}:${warn}:${JSON.stringify(u.guard)}`;
  const fresh = setMeter(key, warn ? 'gd-warn' : '', `<span class="gd-lbl"></span><span class="gd-txt"></span>${warn ? '<button type="button" class="ghost small gd-act" id="gdRaise" data-palette="Raise shift limit 50%">Raise 50%</button>' : '<span></span>'}<span class="gd-bar"><i></i></span>`,
    () => { const b = $('gdRaise'); if (b) b.onclick = () => raiseLive(id, u.guard); });
  meter.querySelector('.gd-lbl').textContent = label;
  meter.querySelector('.gd-txt').textContent = text;
  const bar = meter.querySelector('.gd-bar i');
  if (fresh) bar.style.transition = 'none';
  bar.style.width = pct + '%';
  if (fresh) requestAnimationFrame(() => { bar.style.transition = ''; });
  meter.title = `${label}: ${text}. The server stops this shift at 100%.`;
}

// Why a button did not work, in words under it. The meter is a status region, so it is read out too.
function meterError(text) {
  let p = meter.querySelector('.gd-err');
  if (!p) { p = document.createElement('p'); p.className = 'gd-err'; meter.append(p); }
  p.textContent = text;
}

async function raiseLive(id, guard) {
  const b = $('gdRaise');
  if (b) { b.disabled = true; b.textContent = 'Raising'; }
  meterError('');
  try {
    await api('PUT', `/api/jobs/${encodeURIComponent(id)}/guard`, { guard: raised(guard) });
  } catch (e) {
    if (!b?.isConnected) return; // the meter shows something else by now
    b.disabled = false; b.textContent = 'Raise 50%';
    meterError('Could not raise: ' + e.message);
    return;
  }
  state.lastKey = '';
  tick();
}

async function continueHigher(shiftGuard) {
  const cfg = readConfig();
  const up = raised(shiftGuard || cfg);
  const next = { ...cfg };
  for (const k of Object.values(KEY)) if (up[k] > 0) next[k] = Math.max(cfg[k] || 0, up[k]);
  const b = $('gdContinue');
  if (b) b.disabled = true;
  meterError('');
  try { await putSettings(next); } catch (e) {
    if (b?.isConnected) { b.disabled = false; meterError('Could not save: ' + e.message); }
    return;
  }
  window.factory?.reply?.(); // the order box, addressed to this shift
  if (b) { b.textContent = `New limits: ${summary(state.config)}`; }
}

// ---------- terminal log ----------
// The app's log only shows stderr lines that look like errors, so limit notes are added here (and added again if
// the log is rebuilt). "Shift stopped by you." under a limit stop is reworded.
function syncLog(tr, id) {
  const log = $('log');
  if (!log) return;
  const evs = tr.events;
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (ev.kind !== 'job.guard') continue;
    const key = `${id}:${ev.seq}`;
    if (log.querySelector(`[data-gd="${key}"]`)) continue;
    const line = evs.slice(i + 1, i + 3).find((e) => e.kind === 'job.stderr');
    const el = document.createElement('div');
    el.className = 'entry sys gd-log';
    el.dataset.gd = key;
    el.textContent = line ? line.text : ev.level === 'stop' ? 'Stopped by its limit.' : 'Heads up: this shift is close to its limit.';
    const stopLine = [...log.querySelectorAll('.entry.sys')].find((n) => /^Shift stopped by (you|its limit)\.$/.test(n.textContent));
    const later = [...log.querySelectorAll('[data-gd]')].find((n) => n.dataset.gd.startsWith(id + ':') && Number(n.dataset.gd.split(':')[1]) > ev.seq);
    const before = later || stopLine;
    const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    if (before) log.insertBefore(el, before); else log.appendChild(el);
    if (stick) log.scrollTop = log.scrollHeight;
  }
  if (evs.some((e) => e.kind === 'job.guard' && e.level === 'stop')) {
    for (const n of log.querySelectorAll('.entry.sys')) if (n.textContent === 'Shift stopped by you.') n.textContent = 'Shift stopped by its limit.';
  }
}

// ---------- boot ----------
function boot() {
  if (!$('guardStyle')) {
    const st = document.createElement('style');
    st.id = 'guardStyle';
    st.textContent = css;
    document.head.appendChild(st);
  }
  const demo = $('btnDemo');
  const composer = $('composer');
  const prompt = $('prompt');
  if (!demo || !composer || !prompt) return;
  btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btnLimits';
  btn.className = 'opt';
  btn.dataset.palette = 'Shift limits';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  ($('orderOpts') || demo.parentNode).append(btn);
  btn.addEventListener('click', (e) => { e.preventDefault(); if (state.open) closePop(); else openPop(); });

  pop = document.createElement('div');
  pop.id = 'gdPop';
  pop.className = 'hidden';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Shift limits');
  document.body.appendChild(pop);

  meter = document.createElement('div');
  meter.id = 'guardMeter';
  meter.className = 'hidden';
  meter.setAttribute('role', 'status');
  ($('orderMeter') || composer).append(meter);

  // Esc closes only the popover, and typing in it never reaches the app's single-key shortcuts.
  window.addEventListener('keydown', (e) => {
    if (!state.open) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); closePop(true); return; }
    if (pop.contains(e.target)) e.stopPropagation();
  }, true);
  document.addEventListener('pointerdown', (e) => { if (state.open && !pop.contains(e.target) && !btn.contains(e.target)) closePop(); });
  window.addEventListener('resize', () => { if (state.open) place(); });

  renderButton();
  // Settings come with the app's first /api/state; ask once in case that has not landed (or predates limits).
  if (!factory().S?.settings?.guard) {
    fetch('/api/state').then((r) => r.json()).then((s) => { if (s.settings?.guard) { state.config = { ...OFF, ...s.settings.guard }; const S = factory().S; if (S?.settings && !S.settings.guard) S.settings.guard = state.config; renderButton(); } }).catch(() => {});
  }
  setInterval(tick, 1000);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();

export { summary, raised, fmtTokens };

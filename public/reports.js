// Reports sheet: every answer the crew gave, kept after the shift has closed, with a box to pick the work back up
// (header button "Reports", key A). Rules live in reports-data.js. Like the other add-ons it never imports app.js: it
// reads window.factory (the shift list, openShift, pickUpShift) and /api/jobs/:id/events.
import { groupReports, answersOf, progressOf, firstLine, firstSeen, isNew, pruneSeen, matches } from './reports-data.js';
import { fmtClock12 } from './attention-rules.js';
import { md, esc } from './md.js';
import { markOver } from './over.js';

const SEEN = 'factory.reports.seen';
const CARRY_ON = 'Carry on where you left off and finish the order.';
const $ = (id) => document.getElementById(id);
const icon = (n) => `<svg class="ic" aria-hidden="true"><use href="assets/icons/icons.svg#i-${n}"/></svg>`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const dayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function dayLabel(ms) {
  const d = new Date(ms), now = new Date(), ago = Math.round((dayOf(now) - dayOf(d)) / 864e5);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
const when = (ms) => `${dayLabel(ms)}, ${fmtClock12(ms)}`;
const shortPath = (p) => { const a = String(p || '').split(/[\\/]/).filter(Boolean); return a.length > 2 ? '…/' + a.slice(-2).join('/') : p; };
const app = () => window.factory;

const STATE = { // word, icon, tone
  working: ['Working', 'hourglass', 'live'], open: ['Finished', 'check', 'ok'], finished: ['Finished', 'check', 'ok'],
  paused: ['Paused', 'pause', 'warn'], limit: ['Stopped by the usage limit', 'pause', 'warn'], stopped: ['Stopped', 'stop', 'dim'],
  failed: ['Failed', 'warning', 'bad'], interrupted: ['Cut off', 'warning', 'bad'],
};
const ACCESS = { readonly: 'read only', edits: 'read + edit files', full: 'full access' };

const st = {
  reports: [], seen: null, key: null, q: '', from: null, busy: '', said: '', // busy: the shifts still at work, as text, to notice a change
  answers: new Map(), // shift id -> { turns, list, error }
  more: new Map(), // report key -> how many of its shifts are shown
  drafts: new Map(), sending: false, note: '', shown: '',
};
try { st.seen = JSON.parse(localStorage.getItem(SEEN) || 'null'); } catch { /* first time */ }
const saveSeen = () => { try { localStorage.setItem(SEEN, JSON.stringify(st.seen)); } catch { /* private mode */ } };

const STYLE = `
.rep-n { display: inline-grid; place-items: center; min-width: 1.125rem; height: 1.125rem; padding: 0 .3125rem; margin-left: 2px; border-radius: 99px; background: var(--accent); color: var(--on-accent); font-size: .75rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.rep-n.hidden { display: none; }
.sheet-card.rep-card { width: min(73.75rem, 95vw); height: min(53.75rem, 88vh); max-height: none; outline: none; overflow: hidden; }
#repRead { margin-left: auto; margin-right: .75rem; }
.rep-main { flex: 1; min-height: 0; display: grid; grid-template-columns: 20.375rem minmax(0, 1fr); border-top: 1px solid var(--ring); }
.rep-side { min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--ring); }
.rep-find { padding: .75rem .875rem .5rem; }
.rep-find input, .rep-reply textarea { width: 100%; border: 0; border-radius: .875rem; padding: .625rem .8125rem; background: var(--card); color: var(--text); font: .875rem/1.5 var(--sans); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.rep-find input:focus, .rep-reply textarea:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--accent), 0 0 0 3px var(--accent-glow); }
.rep-find input::placeholder, .rep-reply textarea::placeholder { color: var(--faint); }
[data-theme="day"] .rep-find input, [data-theme="day"] .rep-reply textarea { background: #fff; }
.rep-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 .625rem .875rem; overscroll-behavior: contain; }
.rep-day { font-size: .75rem; font-weight: 600; color: var(--faint); padding: .75rem .5rem .375rem; }
.rep-row { display: block; width: 100%; text-align: left; border: 0; background: none; color: inherit; font: inherit; padding: .625rem .75rem; border-radius: 1rem; cursor: pointer; position: relative; }
.rep-row:hover { background: var(--card); }
.rep-row.on { background: var(--card); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 55%, transparent); }
.rep-row:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.rep-row b { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: .8438rem; font-weight: 550; line-height: 1.35; color: var(--soft); overflow-wrap: anywhere; }
.rep-row.new b { color: var(--text); font-weight: 650; padding-right: .875rem; }
.rep-row.new::after { content: ''; position: absolute; right: .75rem; top: 1rem; width: .5rem; height: .5rem; border-radius: 50%; background: var(--accent); }
.rep-row p { margin: 3px 0 0; font-size: .7813rem; color: var(--faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rep-row small { display: flex; gap: .5rem; align-items: center; margin-top: .3125rem; font-size: .75rem; color: var(--faint); }
.rep-st { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; white-space: nowrap; }
.rep-st .ic { width: .8125rem; height: .8125rem; }
.rep-st.ok { color: var(--ok); } .rep-st.live { color: var(--live); } .rep-st.warn { color: var(--warn); } .rep-st.bad { color: var(--bad); } .rep-st.dim { color: var(--faint); }
.rep-view { min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.rep-top { display: flex; gap: .875rem; align-items: flex-start; justify-content: space-between; padding: 1rem 1.5rem .75rem; }
.rep-top > div:first-child { min-width: 0; }
.rep-top h3 { margin: 0; font-size: 1.0313rem; font-weight: 650; line-height: 1.35; color: var(--text); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.rep-meta { display: flex; flex-wrap: wrap; gap: 3px .75rem; margin-top: .375rem; font-size: .75rem; color: var(--faint); }
.rep-acts { display: flex; gap: .5rem; flex: none; }
.rep-acts .ghost { text-decoration: none; white-space: nowrap; }
.rep-body { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 1.5rem 1.25rem; overscroll-behavior: contain; }
.rep-ask { margin: 0 0 .625rem; font-size: .8125rem; line-height: 1.5; color: var(--faint); }
.rep-ask b { font-weight: 600; color: var(--soft); }
.rep-ask span { white-space: pre-wrap; overflow-wrap: anywhere; }
.rep-ask.cut span { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.rep-ask button { border: 0; background: none; padding: 0; font: inherit; font-weight: 600; color: var(--accent); cursor: pointer; }
.rep-ans { background: var(--card); border-radius: 1.375rem; padding: 1.125rem 1.375rem 1rem; box-shadow: inset 0 0 0 1px var(--ring-hi); }
.rep-now { margin-bottom: 1.125rem; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--live) 45%, transparent); }
.rep-wait { margin-top: 0; }
.rep-ans.bad { background: color-mix(in srgb, var(--bad) 7%, var(--card)); }
.rep-ans > header { display: flex; justify-content: space-between; gap: .625rem; font-size: .75rem; color: var(--faint); margin-bottom: .625rem; }
.rep-ans > header b { color: var(--soft); font-weight: 650; }
.rep-ans .mdx, .rep-old .mdx { font-size: .9375rem; line-height: 1.62; color: var(--text); overflow-wrap: anywhere; }
.rep-ans .mdx > :first-child, .rep-old .mdx > :first-child { margin-top: 0; }
.rep-ans .mdx > :last-child, .rep-old .mdx > :last-child { margin-bottom: 0; }
.rep-h { margin: 1.375rem 2px .5rem; font-size: .7813rem; font-weight: 650; color: var(--soft); }
.rep-old { border-radius: 1rem; box-shadow: inset 0 0 0 1px var(--ring); margin-bottom: .5rem; }
.rep-old summary { list-style: none; cursor: pointer; display: flex; gap: .75rem; align-items: baseline; padding: .6875rem 1rem; font-size: .8438rem; color: var(--soft); border-radius: 1rem; }
.rep-old summary::-webkit-details-marker { display: none; }
.rep-old summary:hover { background: var(--card); }
.rep-old summary span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rep-old summary small { flex: none; font-size: .75rem; color: var(--faint); }
.rep-old > div { padding: 4px 1rem 1rem; }
.rep-none { display: grid; place-content: center; justify-items: center; text-align: center; height: 100%; min-height: 13.75rem; gap: .375rem; color: var(--faint); font-size: .8438rem; padding: 1.25rem; }
.rep-none b { color: var(--text); font-size: .9375rem; font-weight: 650; }
.rep-none span { max-width: 23.75rem; line-height: 1.5; }
.rep-reply { border-top: 1px solid var(--ring); padding: .75rem 1.5rem 1rem; }
.rep-reply label { display: block; font-size: .7813rem; color: var(--faint); margin-bottom: .4375rem; }
.rep-reply label b { color: var(--soft); font-weight: 650; }
.rep-reply > div { display: flex; gap: .625rem; align-items: flex-end; }
.rep-reply textarea { flex: 1; min-height: 2.875rem; max-height: 10rem; resize: vertical; }
.rep-reply .soft { flex: none; padding: .6875rem 1.125rem; }
.rep-err { color: var(--bad); font-size: .7813rem; margin: .5rem 0 0; }
.rep-err:empty { display: none; }
@media (max-width: 860px) { .rep-main { grid-template-columns: 1fr; grid-template-rows: 34% 1fr; } .rep-side { border-right: 0; border-bottom: 1px solid var(--ring); } }
`;

// ---------- DOM ----------
function mount() {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const sheet = document.createElement('div');
  sheet.className = 'sheet hidden';
  sheet.id = 'reports';
  sheet.innerHTML = `<div class="sheet-card rep-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="repTitle">
    <div class="panel-head"><div><h2 id="repTitle">Reports</h2><span class="muted">Every answer the crew gave you. They stay here after the shift closes.</span></div>
      <button class="ghost small hidden" id="repRead">Mark all read</button>
      <button class="icon" id="repClose" title="Close (Esc)" aria-label="Close">${icon('close')}</button></div>
    <div class="rep-main">
      <div class="rep-side"><div class="rep-find"><input id="repFind" type="search" placeholder="Search orders and answers" aria-label="Search reports" spellcheck="false" autocomplete="off"></div><div class="rep-list" id="repList"></div></div>
      <div class="rep-view"><div class="rep-top hidden" id="repTop"></div><div class="rep-body" id="repBody"></div>
        <form class="rep-reply hidden" id="repReply"><label for="repText" id="repHint"></label><div><textarea id="repText" rows="2" placeholder="What should the crew do next?"></textarea><button type="submit" class="soft" id="repSend"></button></div><p class="rep-err" id="repErr" role="alert"></p></form></div>
    </div></div>`;
  document.body.appendChild(sheet);

  $('btnReports').addEventListener('click', () => open());
  $('repClose').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  $('repRead').addEventListener('click', () => { for (const r of st.reports) if (r.over) st.seen[r.key] = r.sig; saveSeen(); paint(); });
  $('repFind').addEventListener('input', (e) => { st.q = e.target.value; paintList(); });
  $('repList').addEventListener('click', (e) => { const b = e.target.closest('.rep-row'); if (b) select(b.dataset.key); });
  $('repTop').addEventListener('click', onTop);
  $('repBody').addEventListener('click', onBody);
  $('repReply').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  const box = $('repText');
  box.addEventListener('input', () => { if (st.key) st.drafts.set(st.key, box.value); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); } });

  window.addEventListener('keydown', (e) => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (isOpen()) {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !typing && plain) { e.preventDefault(); step(e.key === 'ArrowDown' ? 1 : -1); return; }
      if (e.key.length === 1 && plain) e.stopPropagation(); // the floor's own keys stay quiet under the sheet
      return;
    }
    if ((e.key !== 'a' && e.key !== 'A') || !plain || e.repeat || typing) return;
    if (document.querySelector('.sheet:not(.hidden)')) return;
    e.preventDefault();
    open();
  }, true);
}
const isOpen = () => !$('reports').classList.contains('hidden');
const current = () => st.reports.find((r) => r.key === st.key) || null;

function open(key) {
  if (isOpen()) return;
  st.from = document.activeElement;
  st.q = $('repFind').value = '';
  $('reports').classList.remove('hidden');
  markOver();
  refresh();
  const first = st.reports.find((r) => r.key === key) || st.reports.find((r) => isNew(r, st.seen)) || current() || st.reports.find((r) => r.turns) || st.reports[0];
  st.key = null;
  if (first) select(first.key); else paint();
  document.querySelector('.rep-card').focus({ preventScroll: true });
}
function close() {
  $('reports').classList.add('hidden');
  markOver();
  if (st.from?.isConnected) st.from.focus({ preventScroll: true });
}

// ---------- data ----------
let lastJobs = null, lastLive = null, lastSch = null;
function refresh() {
  const S = app()?.S;
  if (!S || !Array.isArray(S.jobs)) return false;
  const busy = [...S.live].filter((id) => app().shiftBusy?.(id)).join();
  if (S.jobs === lastJobs && S.live === lastLive && S.schedule === lastSch && busy === st.busy) return false;
  lastJobs = S.jobs; lastLive = S.live; lastSch = S.schedule; st.busy = busy;
  st.reports = groupReports(S.jobs, S.live, S.schedule, (id) => !!app().shiftBusy?.(id));
  if (!st.seen && S.jobs.length) { st.seen = firstSeen(st.reports); saveSeen(); }
  st.seen ||= {};
  return true;
}
// The Foreman's latest words in a shift that is still working, straight from the events this page already has.
const progress = (r) => (r.state === 'working' ? progressOf(app()?.tracks?.get(r.id)?.events, r.jobs.find((j) => j.id === r.id)) : null);
const progressSig = () => st.reports.filter((r) => r.live).map((r) => progress(r)?.at || 0).join();
function tick() {
  if (document.hidden) return;
  if (!refresh()) {
    if (isOpen() && progressSig() !== st.said) { paintList(); paintBody(); }
    return;
  }
  if (isOpen()) { const r = current(); if (r) read(r); paint(); load(r); } else paintCount();
}
// The one on screen counts as read once it is over.
function read(r) {
  if (!r.over || st.seen[r.key] === r.sig) return;
  st.seen = { ...pruneSeen(st.seen, st.reports), [r.key]: r.sig };
  saveSeen();
}
function select(key) {
  if (key === st.key) return;
  st.key = key;
  const r = current();
  $('repErr').textContent = '';
  $('repText').value = st.drafts.get(key) || '';
  if (r) read(r);
  paint();
  $('repBody').scrollTop = 0;
  $('repList').querySelector('.rep-row.on')?.scrollIntoView({ block: 'nearest' });
  load(r);
}
function step(d) {
  const rows = [...$('repList').querySelectorAll('.rep-row')];
  const i = rows.findIndex((x) => x.dataset.key === st.key);
  const next = rows[Math.max(0, Math.min(rows.length - 1, i + d))];
  if (next) select(next.dataset.key);
}

// Newest shift first, and further back until there is a real answer to show (a shift may have ended on a limit notice).
// past: how many answers are on screen already, when older ones are asked for.
async function load(r, past = 0) {
  if (!r) return;
  const want = st.more.get(r.key) || 1;
  let n = 0;
  for (const j of r.jobs) {
    n++;
    await fetchAnswers(j);
    if (st.key !== r.key || !isOpen()) return;
    const got = st.answers.get(j.id);
    if (n >= want && r.jobs.slice(0, n).flatMap((x) => st.answers.get(x.id)?.list || []).filter((a) => !a.partial).length > past) break;
    if (n >= want && got?.error) break;
  }
  st.more.set(r.key, n);
  paintBody();
}
async function fetchAnswers(j) {
  const have = st.answers.get(j.id), stamp = `${j.turns || 0}:${j.status}`;
  if (have && have.stamp === stamp && !have.error) return;
  try {
    const res = await fetch(`/api/jobs/${encodeURIComponent(j.id)}/events?kinds=job.created,job.message,foreman.text,job.result`, { cache: 'no-store' }); // what answersOf() reads
    if (!res.ok) throw new Error(res.status === 404 ? 'This shift’s record is gone.' : `The factory answered ${res.status}.`);
    const { events } = await res.json();
    st.answers.set(j.id, { stamp, list: answersOf(events, j).reverse(), error: '' });
  } catch (e) {
    st.answers.set(j.id, { stamp, list: have ? have.list : [], error: e instanceof TypeError ? 'Could not reach the factory server.' : e.message });
  }
}
function shownAnswers(r) {
  return r.jobs.slice(0, st.more.get(r.key) || 1).flatMap((j) => st.answers.get(j.id)?.list || []);
}

// ---------- paint ----------
function setHTML(el, html) { if (el._html === html) return false; el._html = html; el.innerHTML = html; return true; }
function pill(r) { const [w, ic, tone] = STATE[r.state]; return `<span class="rep-st ${tone}">${icon(ic)}${esc(w)}</span>`; }

function paint() { paintCount(); paintList(); paintTop(); paintBody(); paintReply(); }
function paintCount() {
  const n = st.reports.filter((r) => isNew(r, st.seen)).length;
  $('repCount').textContent = n > 99 ? '99+' : n;
  $('repCount').classList.toggle('hidden', !n);
  $('btnReports').setAttribute('aria-label', n ? `Reports, ${n} new` : 'Reports');
  $('repRead').classList.toggle('hidden', !n);
}
const lineOf = (r) => firstLine(progress(r)?.text) || r.preview;
function paintList() {
  st.said = progressSig();
  const rows = st.reports.filter((r) => matches(r, st.q));
  let day = '', html = '';
  for (const r of rows) {
    const d = r.live ? 'On the floor now' : dayLabel(r.at);
    if (d !== day) { day = d; html += `<div class="rep-day">${esc(d)}</div>`; }
    html += `<button type="button" class="rep-row${r.key === st.key ? ' on' : ''}${isNew(r, st.seen) ? ' new' : ''}" data-key="${esc(r.key)}"${r.key === st.key ? ' aria-current="true"' : ''}><b>${esc(r.title)}</b>${lineOf(r) ? `<p>${esc(lineOf(r))}</p>` : ''}<small>${pill(r)}${r.live ? '' : `<span>${esc(fmtClock12(r.at))}</span>`}</small></button>`;
  }
  setHTML($('repList'), html || `<div class="rep-none"><span>${st.reports.length ? 'Nothing matches that search.' : 'No reports yet.'}</span></div>`);
}
function paintTop() {
  const r = current();
  $('repTop').classList.toggle('hidden', !r);
  if (!r) return;
  const meta = [pill(r), r.state === 'paused' && r.resumeAt ? `<span>Picks itself up at ${esc(fmtClock12(r.resumeAt))}</span>` : '', `<span>${esc(r.live ? `Started ${when(r.startedAt)}` : when(r.at))}</span>`,
    r.workers ? `<span>${plural(r.workers, 'worker')}</span>` : '', r.cwd ? `<span title="${esc(r.cwd)}">${esc(shortPath(r.cwd))}</span>` : ''].join('');
  setHTML($('repTop'), `<div><h3 title="${esc(r.title)}">${esc(r.title)}</h3><div class="rep-meta">${meta}</div></div>
    <div class="rep-acts"><button type="button" class="ghost small" data-a="copy">${icon('copy')}<span>Copy</span></button><a class="ghost small" href="/api/jobs/${encodeURIComponent(r.id)}/export?format=md" title="Save the order, crew and answers as a file">${icon('download')}Export</a><button type="button" class="ghost small" data-a="floor" title="${r.live ? 'Watch it on the floor' : 'Open the finished shift on the floor'}">${icon('eye')}${r.live ? 'Watch' : 'Open'}</button></div>`);
}
function askHtml(a) {
  if (!a.order) return '<p class="rep-ask"><b>Follow-up from the crew</b></p>';
  if (a.auto) return '<p class="rep-ask"><b>Picked back up by itself</b></p>';
  const long = a.order.length > 260 || a.order.split('\n').length > 3;
  return `<p class="rep-ask${long ? ' cut' : ''}"><b>You asked</b> <span>${esc(a.order)}</span>${long ? '<button type="button" data-a="all">Show all</button>' : ''}</p>`;
}
function paintBody() {
  const r = current(), el = $('repBody');
  if (!r) {
    setHTML(el, '<div class="rep-none"><b>No reports yet</b><span>When a shift answers, the answer lands here and stays, even after the shift has closed. Demo shifts are not kept as reports.</span></div>');
    return;
  }
  const now = progress(r);
  const list = shownAnswers(r).filter((a) => !(a.partial && r.live)), shown = st.more.get(r.key) || 1;
  const loading = !r.jobs.slice(0, shown).every((j) => st.answers.has(j.id));
  const err = r.jobs.slice(0, shown).map((j) => st.answers.get(j.id)?.error).find(Boolean);
  let html = err ? `<p class="rep-err">${esc(err)}</p>` : '';
  if (now) html += `<article class="rep-ans rep-now"><header><b>Latest update from the Foreman</b><span>${esc(when(now.at))}</span></header><div class="mdx">${md(now.text)}</div></article>`;
  if (!list.length && now) html += '<p class="rep-ask rep-wait">No answer yet. It shows up here as soon as it lands.</p>';
  else if (!list.length) {
    html += loading ? '<div class="rep-none"><span>Opening the report…</span></div>' : err ? '' : `<div class="rep-none"><b>${r.live ? 'No answer yet' : 'No answer in this one'}</b><span>${r.live ? 'The crew is still on it. The answer shows up here as soon as it lands.' : 'It ended before the Foreman answered. You can pick it back up below.'}</span></div>`;
  } else {
    const [a, ...old] = list;
    const name = a.partial ? 'Last words before it stopped' : a.error ? 'It ended with an error' : r.state === 'working' ? 'Latest answer so far' : 'The answer';
    html += `${askHtml(a)}<article class="rep-ans${a.error ? ' bad' : ''}"><header><b>${name}</b><span>${esc(when(a.at))}</span></header><div class="mdx">${md(a.text)}</div></article>`;
    if (old.length) html += `<h4 class="rep-h">Earlier answers</h4>${old.map((x) => `<details class="rep-old"><summary><span>${esc(firstLine(x.text) || 'Answer')}</span><small>${esc(when(x.at))}</small></summary><div>${askHtml(x)}<div class="mdx">${md(x.text)}</div></div></details>`).join('')}`;
    const left = r.jobs.length - shown;
    if (left > 0) html += `<button type="button" class="ghost small" data-a="more" style="margin-top:12px">${icon('clock')}Show older answers (${plural(left, 'earlier shift')})</button>`;
  }
  // a live report repaints under the reader: keep the place and whatever is unfolded
  const top = el.scrollTop, same = st.shown === r.key;
  const openAt = same ? new Set([...el.querySelectorAll('.rep-old[open] small')].map((x) => x.textContent)) : new Set();
  if (setHTML(el, html) && same) {
    for (const x of el.querySelectorAll('.rep-old')) if (openAt.has(x.querySelector('small').textContent)) x.open = true;
    el.scrollTop = top;
  }
  st.shown = r.key;
}
function paintReply() {
  const r = current();
  $('repReply').classList.toggle('hidden', !r || !r.canPickUp);
  if (!r) return;
  const j = r.jobs.find((x) => x.id === r.id) || r.jobs[0];
  const how = { open: '<b>This shift is still open.</b> Your message goes straight to the Foreman.', working: '<b>The crew is still working.</b> Your message waits until the current turn ends.' }[r.state]
    || `<b>Pick this shift back up.</b> The crew still knows everything from it${ACCESS[j.mode] ? ` and gets the same access (${ACCESS[j.mode]})` : ''}.`;
  setHTML($('repHint'), how);
  setHTML($('repSend'), `${icon(r.live ? 'paper-plane' : 'arrow-right')}${st.sending ? 'Sending…' : r.live ? 'Send' : 'Pick up'}`);
  $('repSend').disabled = st.sending;
}

// ---------- actions ----------
async function onTop(e) {
  const a = e.target.closest('[data-a]')?.dataset.a, r = current();
  if (!a || !r) return;
  if (a === 'copy') {
    const text = shownAnswers(r)[0]?.text;
    if (!text) return;
    const s = e.target.closest('button').querySelector('span');
    try { await navigator.clipboard.writeText(text); s.textContent = 'Copied'; } catch { s.textContent = 'Blocked'; }
    setTimeout(() => { s.textContent = 'Copy'; }, 1400);
  }
  if (a === 'floor') {
    try { await app().openShift(r.id); close(); } catch (err) { $('repErr').textContent = err.message; }
  }
}
function onBody(e) {
  const b = e.target.closest('[data-a]'), r = current();
  if (!b || !r) return;
  if (b.dataset.a === 'all') { b.closest('.rep-ask').classList.remove('cut'); b.remove(); }
  if (b.dataset.a === 'more') { b.disabled = true; const past = shownAnswers(r).filter((a) => !a.partial).length; st.more.set(r.key, (st.more.get(r.key) || 1) + 1); load(r, past); }
}
async function send() {
  const r = current(), box = $('repText');
  if (!r || st.sending) return;
  const text = box.value.trim();
  if (!text) { // never sends by itself: a ready order, selected, so Enter sends it and typing replaces it
    if (!r.live) { box.value = CARRY_ON; st.drafts.set(r.key, CARRY_ON); box.focus(); box.select(); } else box.focus();
    return;
  }
  st.sending = true;
  $('repErr').textContent = '';
  paintReply();
  try {
    await app().pickUpShift(r.id, text);
    st.drafts.delete(r.key);
    if (st.key === r.key) box.value = '';
    close();
  } catch (err) {
    $('repErr').textContent = err.message;
  } finally {
    st.sending = false;
    paintReply();
  }
}

mount();
tick();
setInterval(tick, 1000);
window.factoryReports = { open, close, get reports() { return st.reports; } };

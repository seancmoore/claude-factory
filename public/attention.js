// Attention inbox: a bell in the header that collects the moments a shift needs you (an answer is ready, it paused
// for the usage limit, it failed, tools were blocked, a worker stopped), plus optional desktop notifications and a
// favicon dot. Self-contained: its own SSE connection, its own <style>, and no imports from app.js. It reads
// window.factory.S (viewing, mode, live, jobs) only to know which shift is on screen and how to go back to it.
import {
  classify, dedupeKey, addItem, pruneItems, unreadCount, sanitize, suppressed, wantsNotify, relTime, MAX_ITEMS,
} from './attention-rules.js';

const KEY = 'factory.inbox';
const NOTIFY_KEY = 'factory.notify';
const TOLD_KEY = 'factory.inbox.told';
const SHOW = 8; // rows in the popover
const LOOK_MS = 10000, GIVE_UP_MS = 60000; // catchUp(): so long one look-up may keep the others waiting, and so long it is tried
const HOLD_MS = 1500; // summary-less worker stops wait this long in case the shift end explains them

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const factory = () => window.factory || {};
const appState = () => factory().S || null;

const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

const state = {
  items: sanitize(ls.get(KEY, [])),
  jobs: [], // /api/state job rows, for titles and pruning
  ready: false, // first hello seen: only events after it count
  seen: new Map(), // job id -> highest seq classified on this page
  told: {}, // open shift -> seq of the newest answer the inbox has had, also one that was cleared since (told())
  held: new Map(), // job id -> [{ item, ev, timer }] worker stops waiting on the shift end
  failed: new Map(), // job id -> the error its last turn ended with, if the inbox shows it
  open: false,
  notify: !!ls.get(NOTIFY_KEY, false),
};

// ---------- style ----------
const css = `
#btnInbox { position: relative; }
#btnInbox svg { width: 1.15rem; height: 1.15rem; display: block; }
#btnInbox.ib-on { color: var(--text); background: var(--hover); }
.ib-badge { position: absolute; top: .02rem; right: .02rem; min-width: 1.125rem; height: 1.125rem; padding: 0 .3125rem; border-radius: 999px;
  background: var(--accent); color: var(--on-accent); font: 700 .75rem/1.125rem var(--sans); text-align: center; font-variant-numeric: tabular-nums;
  box-shadow: 0 0 0 .14rem rgb(var(--s1)); pointer-events: none; animation: ib-pop .28s ease-out; }
@keyframes ib-pop { 0% { transform: scale(.4); opacity: 0; } 70% { transform: scale(1.12); } 100% { transform: scale(1); opacity: 1; } }
#inbox { position: fixed; z-index: 30; width: 22.5rem; max-width: calc(100vw - 1.5rem); border-radius: 1.375rem; background: var(--panel);
  box-shadow: var(--shadow), inset 0 0 0 1px var(--ring-hi); color: var(--text); font: .8125rem/1.45 var(--sans);
  display: flex; flex-direction: column; overflow: hidden; animation: ib-in .18s ease-out; }
#inbox.hidden { display: none; }
@keyframes ib-in { from { opacity: 0; transform: translateY(-.375rem); } to { opacity: 1; transform: none; } }
.ib-head { display: flex; align-items: baseline; gap: .625rem; padding: .875rem 1rem .625rem; }
.ib-head h3 { margin: 0; font-size: .875rem; font-weight: 650; letter-spacing: .1px; }
.ib-head .ib-sub { color: var(--faint); font-size: .75rem; }
.ib-head .ib-links { margin-left: auto; display: flex; gap: .75rem; }
.ib-link { background: none; border: 0; padding: 0; font: 600 .75rem var(--sans); color: var(--soft); cursor: pointer; border-radius: .375rem; }
.ib-link:hover:not(:disabled) { color: var(--text); text-decoration: underline; text-underline-offset: 3px; }
.ib-link:disabled { opacity: .4; cursor: default; }
.ib-list { display: flex; flex-direction: column; gap: 2px; padding: 0 .5rem .375rem; max-height: min(32.5rem, 62vh); overflow-y: auto; }
.ib-row { display: grid; grid-template-columns: .625rem 1fr auto; column-gap: .6875rem; row-gap: 2px; align-items: start;
  padding: .625rem .625rem .625rem .75rem; border-radius: 1rem; position: relative; }
.ib-row:hover { background: var(--card); }
.ib-row.ib-unread { background: color-mix(in srgb, var(--card) 70%, transparent); }
.ib-row.ib-unread:hover { background: var(--card); }
.ib-dot { width: .5rem; height: .5rem; border-radius: 50%; margin-top: .375rem; background: var(--faint); }
.ib-dot.info { background: var(--ok); }
.ib-dot.warn { background: var(--warn); }
.ib-dot.error { background: var(--bad); }
.ib-txt { min-width: 0; }
.ib-txt b { display: block; font-weight: 600; font-size: .8125rem; }
.ib-row:not(.ib-unread) .ib-txt b { font-weight: 500; color: var(--soft); }
.ib-txt span { display: block; color: var(--soft); font-size: .75rem; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.ib-txt small { display: block; color: var(--faint); font-size: .75rem; margin-top: 3px; }
.ib-tag { display: inline-block; margin-left: .375rem; padding: 0 .4375rem; border-radius: 999px; font: 600 .75rem/1rem var(--sans); color: var(--faint); box-shadow: inset 0 0 0 1px var(--ring-hi); vertical-align: 1px; }
.ib-go { align-self: center; white-space: nowrap; border: 0; cursor: pointer; font: 600 .75rem var(--sans); padding: .3125rem .6875rem; border-radius: 999px;
  background: var(--card); color: var(--soft); box-shadow: inset 0 0 0 1px var(--ring-hi); }
.ib-go:hover { color: var(--text); background: var(--card-hi); }
.ib-empty { padding: 1.625rem 1.25rem 1.875rem; text-align: center; color: var(--faint); font-size: .7813rem; }
.ib-empty b { display: block; color: var(--soft); font-weight: 600; font-size: .8125rem; margin-bottom: 3px; }
.ib-more { padding: 2px .75rem .5rem; color: var(--faint); font-size: .75rem; }
.ib-foot { display: flex; align-items: center; gap: .75rem; padding: .75rem 1rem .875rem; border-top: 1px solid var(--ring); }
.ib-foot .ib-ft { flex: 1; min-width: 0; }
.ib-foot .ib-ft b { display: block; font-weight: 600; font-size: .7813rem; }
.ib-foot .ib-ft span { display: block; color: var(--faint); font-size: .75rem; }
.ib-foot .ib-ft span.ib-blocked { color: var(--bad); }
.ib-sw { position: relative; width: 2.5rem; height: 1.375rem; flex: none; }
.ib-sw input { opacity: 0; width: 0; height: 0; position: absolute; }
.ib-sw i { position: absolute; inset: 0; border-radius: 99px; background: var(--card-hi); box-shadow: inset 0 0 0 1px var(--ring-hi); transition: background .2s; cursor: pointer; }
.ib-sw i::after { content: ""; position: absolute; top: 3px; left: 3px; width: 1rem; height: 1rem; border-radius: 50%; background: var(--soft); transition: transform .2s, background .2s; }
.ib-sw input:checked + i { background: var(--accent); }
.ib-sw input:checked + i::after { transform: translateX(1.125rem); background: var(--on-accent); }
.ib-sw input:focus-visible + i { outline: 2px solid var(--accent); outline-offset: 2px; }
`;

const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 10a6 6 0 0 1 12 0c0 4.2 1.4 5.9 2.2 6.7.3.3.1.8-.3.8H4.1c-.4 0-.6-.5-.3-.8C4.6 15.9 6 14.2 6 10z"/><path d="M10 20.2a2.2 2.2 0 0 0 4 0"/></svg>';

// ---------- DOM ----------
let btn, badge, pop;
function mount() {
  const style = document.createElement('style');
  style.id = 'attention-style';
  style.textContent = css;
  document.head.appendChild(style);

  btn = document.createElement('button');
  btn.className = 'ib';
  btn.id = 'btnInbox';
  btn.type = 'button';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = BELL;
  badge = document.createElement('span');
  badge.className = 'ib-badge';
  badge.hidden = true;
  btn.appendChild(badge);
  const actions = document.querySelector('header .top-actions');
  if (actions) actions.prepend(btn);

  pop = document.createElement('div');
  pop.id = 'inbox';
  pop.className = 'hidden';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Inbox');
  document.body.appendChild(pop);

  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  pop.addEventListener('click', onPopClick);
  pop.addEventListener('change', onPopChange);
  document.addEventListener('pointerdown', (e) => {
    if (state.open && !pop.contains(e.target) && !btn.contains(e.target)) toggle(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) { e.stopImmediatePropagation(); toggle(false); btn.focus(); }
  }, true);
  window.addEventListener('resize', () => { if (state.open) place(); });
}

function place() {
  const r = btn.getBoundingClientRect();
  const w = pop.offsetWidth || 360;
  pop.style.top = `${Math.round(r.bottom + 10)}px`;
  pop.style.left = `${Math.round(Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w + 8)))}px`;
}

function toggle(on = !state.open) {
  state.open = on;
  pop.classList.toggle('hidden', !on);
  btn.classList.toggle('ib-on', on);
  btn.setAttribute('aria-expanded', String(on));
  if (on) { renderPop(); place(); }
}

function title() {
  const n = unreadCount(state.items);
  return n ? `Inbox: ${n} new` : 'Inbox: shifts that need you';
}

function renderBadge() {
  const n = unreadCount(state.items);
  badge.hidden = n === 0;
  badge.textContent = n > 9 ? '9+' : String(n);
  btn.title = title();
  btn.setAttribute('aria-label', title());
  setFavicon(n > 0);
}

function notifyRow() {
  const hasApi = typeof Notification !== 'undefined';
  const perm = hasApi ? Notification.permission : 'unsupported';
  let sub = 'Off. Alerts stay in this inbox.';
  let cls = '';
  if (!hasApi) { sub = 'This browser cannot show desktop notifications.'; }
  else if (state.notify && perm === 'denied') { sub = 'Blocked by the browser. Allow notifications for this site to use this.'; cls = 'ib-blocked'; }
  else if (state.notify && perm === 'granted') sub = 'On for answers, pauses and failures while you are away.';
  else if (state.notify) sub = 'Waiting for the browser to allow it.';
  return `<div class="ib-foot"><div class="ib-ft"><b>Desktop notifications</b><span class="${cls}">${esc(sub)}</span></div>
    <label class="ib-sw" title="Desktop notifications"><input type="checkbox" id="ibNotify" ${state.notify ? 'checked' : ''} ${hasApi ? '' : 'disabled'} aria-label="Desktop notifications"><i></i></label></div>`;
}

function renderPop() {
  if (!state.open) return;
  const n = unreadCount(state.items);
  const rows = state.items.slice(0, SHOW).map((x) => `<div class="ib-row ${x.read ? '' : 'ib-unread'}" data-id="${esc(x.id)}">
      <i class="ib-dot ${esc(x.level)}"></i>
      <div class="ib-txt"><b>${esc(x.title)}${x.demo ? '<em class="ib-tag">demo</em>' : ''}</b><span>${esc(x.body)}</span><small>${esc(relTime(x.at))}${jobTitle(x.job) && x.kind !== 'answered' ? ' · ' + esc(clipTitle(jobTitle(x.job))) : ''}</small></div>
      <button class="ib-go" type="button" data-go="${esc(x.id)}">Go to shift</button></div>`).join('');
  const more = state.items.length > SHOW ? `<div class="ib-more">${state.items.length - SHOW} older ${state.items.length - SHOW === 1 ? 'item' : 'items'} kept (up to ${MAX_ITEMS}).</div>` : '';
  pop.innerHTML = `<div class="ib-head"><h3>Inbox</h3><span class="ib-sub">${n ? `${n} new` : 'All caught up'}</span>
      <span class="ib-links"><button class="ib-link" type="button" data-act="read" ${n ? '' : 'disabled'}>Mark all read</button><button class="ib-link" type="button" data-act="clear" ${state.items.length ? '' : 'disabled'}>Clear</button></span></div>
    ${state.items.length ? `<div class="ib-list">${rows}</div>${more}` : '<div class="ib-empty"><b>Nothing needs you</b>Answers, pauses, failures and blocked tools from every shift land here.</div>'}
    ${notifyRow()}`;
}

const jobTitle = (id) => { const j = state.jobs.find((x) => x.id === id); return j ? j.title || '' : ''; };
const clipTitle = (t) => (t.length > 40 ? t.slice(0, 39) + '…' : t);

function onPopClick(e) {
  const go = e.target.closest('[data-go]');
  if (go) {
    const it = state.items.find((x) => x.id === go.dataset.go);
    if (it) { it.read = true; save(); toggle(false); goToShift(it.job); }
    return;
  }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  if (act.dataset.act === 'read') for (const x of state.items) x.read = true;
  if (act.dataset.act === 'clear') state.items = [];
  save();
  renderPop();
}

async function onPopChange(e) {
  if (e.target.id !== 'ibNotify') return;
  state.notify = e.target.checked;
  ls.set(NOTIFY_KEY, state.notify);
  if (state.notify && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    renderPop();
    try { await Notification.requestPermission(); } catch { /* older API shape: ignore */ }
  }
  renderPop();
}

// ---------- go to shift ----------
async function goToShift(id) {
  const S = appState();
  if (S && S.viewing === id && S.mode !== 'idle') return;
  const tab = document.querySelector(`#liveTabs [data-id="${CSS.escape(id)}"]`);
  const isLive = S && S.live && typeof S.live.has === 'function' ? S.live.has(id) : false;
  if (isLive && tab) { tab.click(); return; }
  // Through the Shift log: clear its filters first so the row is there.
  const open = $('btnShifts');
  if (!open) return;
  open.click();
  const search = $('shiftSearch');
  if (search && search.value) { search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true })); }
  const all = document.querySelector('#shiftChips [data-f="all"]');
  if (all) all.click();
  const row = document.querySelector(`#shiftList [data-a="watch"][data-id="${CSS.escape(id)}"]`)
    || document.querySelector(`#shiftList [data-a="open"][data-id="${CSS.escape(id)}"]`);
  if (row) row.click();
}

// ---------- favicon ----------
const fav = { link: null, orig: null, dotted: null, building: null, on: false };
function setFavicon(on) {
  if (fav.on === on) return;
  fav.on = on;
  if (!fav.link) fav.link = document.querySelector('link[rel~="icon"]');
  if (!fav.link) return;
  if (fav.orig == null) fav.orig = fav.link.getAttribute('href');
  if (!on) { fav.link.setAttribute('href', fav.orig); fav.link.setAttribute('type', 'image/svg+xml'); return; }
  if (fav.dotted) { apply(); return; }
  if (!fav.building) {
    fav.building = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = c.height = 64;
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0, 64, 64);
          g.beginPath(); g.arc(50, 14, 13, 0, Math.PI * 2); g.fillStyle = '#1a1e2d'; g.fill();
          g.beginPath(); g.arc(50, 14, 9.5, 0, Math.PI * 2); g.fillStyle = '#e2bd6a'; g.fill();
          fav.dotted = c.toDataURL('image/png');
        } catch { fav.dotted = null; }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = new URL(fav.orig || 'logo.svg', location.href).href;
    });
  }
  fav.building.then(() => { if (fav.on && fav.dotted) apply(); });
  function apply() { fav.link.setAttribute('type', 'image/png'); fav.link.setAttribute('href', fav.dotted); }
}

// ---------- storage ----------
function save() {
  state.items = state.items.slice(0, MAX_ITEMS);
  ls.set(KEY, state.items);
  renderBadge();
  renderPop();
}
// Another tab of the factory changed the inbox: follow it.
window.addEventListener('storage', (e) => {
  if (e.key === KEY) { state.items = sanitize(ls.get(KEY, [])); renderBadge(); renderPop(); }
  if (e.key === NOTIFY_KEY) { state.notify = !!ls.get(NOTIFY_KEY, false); renderPop(); }
});

// ---------- events ----------
function viewNow() {
  const S = appState();
  return { viewing: S ? S.viewing : null, mode: S ? S.mode : 'idle', hidden: document.hidden };
}

function itemOf(ev, at = Date.now()) {
  const job = state.jobs.find((j) => j.id === ev.job), c = classify(ev, job);
  return c && { id: dedupeKey(c, ev), job: ev.job, ...c, at, read: false, demo: !!(job && job.demo) };
}

// The error that the turn up to this event ended with, if the inbox shows it. was: the same for the event before.
function errorOf(ev, was) {
  if (ev.kind === 'job.result') return ev.isError && itemOf(ev) ? ev : null;
  return ev.kind === 'job.end' || (ev.kind === 'job.status' && ev.status === 'running') ? null : was;
}

function onEvent(ev) {
  if (!state.ready || !ev || !ev.job || ev.seq == null) return;
  const last = state.seen.get(ev.job) || 0;
  if (ev.seq <= last) return;
  state.seen.set(ev.job, ev.seq);
  // The shift ended: a failure or a stop explains the worker stops it just closed out, so drop those.
  if (ev.kind === 'job.end') {
    const held = state.held.get(ev.job) || [];
    state.held.delete(ev.job);
    for (const h of held) { clearTimeout(h.timer); if (ev.status === 'done') land(h.item, h.ev); }
  }
  const item = itemOf(ev);
  // A turn that ended with an error the inbox shows has no answer, so the wait right behind it is no second item (but is told:
  // a reload does not look it up). A limit of the shift ends it only after that wait.
  const error = errorOf(ev, state.failed.get(ev.job));
  if (error) state.failed.set(ev.job, error); else state.failed.delete(ev.job);
  if (!item) return;
  if (ev.kind === 'job.status' && state.failed.has(ev.job)) { told([item]); return; }
  if (ev.kind === 'worker.done' && !ev.summary) {
    // finish() closes out every open worker with no summary right before job.end: wait to see why.
    const list = state.held.get(ev.job) || [];
    const h = { item, ev, timer: setTimeout(() => { const l = state.held.get(ev.job) || []; state.held.set(ev.job, l.filter((x) => x !== h)); land(item, ev); }, HOLD_MS) };
    list.push(h);
    state.held.set(ev.job, list);
    return;
  }
  land(item, ev);
}

// What the inbox has had, here or in another tab; with items: these too.
function told(items = []) {
  const all = state.told, top = (id, seq) => { all[id] = Math.max(all[id] || 0, Number(seq) || 0); };
  for (const [id, seq] of Object.entries({ ...ls.get(TOLD_KEY, {}) })) top(id, seq);
  for (const x of items) if (x.kind === 'answered') top(x.job, x.id.split(':').pop());
  if (items.length && state.jobs.length) { // an ended shift never asks again
    const keep = new Set([...state.jobs.filter((j) => j.status === 'running' || j.status === 'waiting'), ...items.map((x) => ({ id: x.job }))].map((j) => j.id));
    for (const id of Object.keys(all)) if (!keep.has(id)) delete all[id];
  }
  if (items.length) ls.set(TOLD_KEY, all);
  return all;
}

// A question asked while this page was loading or had no contact came as no event. So each hello looks up the newest one of
// every shift that waits, and it lands unless the inbox has had it: after a reload in silence, after an outage with one ping.
// An answer that is late lands by itself when it comes; of all the late ones only the first rings.
async function catchUp(ids, silent) {
  let timer;
  const late = {}, looks = ids.map(lookUp), limit = new Promise((r) => { timer = setTimeout(r, LOOK_MS, late); });
  const found = await Promise.all(looks.map((p) => Promise.race([p, limit])));
  clearTimeout(timer);
  landMissed(found.filter((ev) => ev !== late), silent);
  let quiet = silent;
  looks.forEach((p, i) => { if (found[i] === late) p.then((ev) => { if (landMissed([ev], quiet)) quiet = true; }); });
}
async function lookUp(id) {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), GIVE_UP_MS);
  try {
    const r = await fetch(`/api/jobs/${id}/events?kinds=job.status,job.free,job.result&after=${told()[id] || 0}`, { signal: stop.signal });
    const { events } = await r.json(), ev = events.findLast((e) => e.kind !== 'job.result');
    const error = ev && ev.kind === 'job.status' && ev.status === 'waiting' && events.reduce((was, e) => (e.seq > ev.seq ? was : errorOf(e, was)), null);
    return error ? { ...error, wait: ev.seq } : ev; // no answer: the error lands in its place
  } catch { return null; } finally { clearTimeout(timer); } // broken off again: the next hello looks again
}
function landMissed(found, silent) {
  const row = (id) => state.jobs.find((j) => j.id === id) || {};
  const missed = found.filter((ev) => ev && row(ev.job).status === 'waiting' && (ev.wait || ev.seq) > (told()[ev.job] || 0)) // not answered or told meanwhile
    .map((ev) => ({ ev, item: itemOf(ev, Math.min(Date.now(), row(ev.job).createdAt + ev.t || Infinity)) }))
    .filter((x) => x.item && !(x.ev.wait && state.seen.get(x.ev.job) >= x.ev.seq)) // an error that came as an event has landed
    .sort((a, b) => a.item.at - b.item.at);
  const loud = silent ? null : missed.filter((x) => !suppressed(x.ev, viewNow())).pop();
  for (const { item, ev } of missed) {
    if (ev.wait) told([{ kind: 'answered', job: ev.job, id: `${ev.job}:${ev.wait}` }]);
    land(item, ev, ev !== loud?.ev);
  }
  return !!loud;
}

function land(item, ev, silent = false) {
  if (state.items.some((x) => x.id === item.id)) return;
  const quiet = suppressed(ev, viewNow());
  if (quiet) item.read = true;
  state.items = addItem(state.items, item).sort((a, b) => b.at - a.at);
  told([item]);
  save();
  if (quiet || silent) return;
  const sound = factory().sound;
  if (sound && sound.on) {
    try {
      if (item.level === 'error') sound.cue('error');
      else if (item.kind === 'answered') sound.cue('chord');
    } catch { /* sound is optional */ }
  }
  if (wantsNotify(item, quiet)) desktop(item);
}

function desktop(item) {
  if (!state.notify || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(item.title, { body: (item.demo ? 'Demo: ' : '') + item.body, tag: item.job + item.kind, icon: 'logo.svg' });
    n.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      const it = state.items.find((x) => x.id === item.id);
      if (it) { it.read = true; save(); }
      goToShift(item.job);
      n.close();
    };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

function onJobs(msg) {
  state.jobs = Array.isArray(msg.jobs) ? msg.jobs : [];
  const before = state.items.length;
  state.items = pruneItems(state.items, state.jobs.map((j) => j.id));
  if (state.items.length !== before) save();
}

function connect() {
  // app.js holds the event stream and passes every message on, before it changes any of it
  const take = (msg) => {
    if (msg.type === 'hello' || msg.type === 'jobs') onJobs(msg);
    if (msg.type === 'hello') {
      const open = new Set(msg.live);
      catchUp(state.jobs.filter((j) => j.status === 'waiting' && open.has(j.id)).map((j) => j.id), !state.ready);
      state.ready = true;
    }
    if (msg.type === 'event') onEvent(msg.event);
  };
  window.addEventListener('factory:stream', (e) => take(e.detail));
  const S = appState(); // it greeted before this file was here, and app.js knows what has changed since
  if (S && window.factory.hello) take({ ...window.factory.hello, jobs: S.jobs, live: [...S.live] });
}

mount();
renderBadge();
told(state.items); // also the ones from before this list was kept
setInterval(() => { if (state.open) renderPop(); }, 30000);
connect();
// For scripts and the screenshot harness.
window.factoryInbox = { get items() { return state.items; }, get unread() { return unreadCount(state.items); }, goToShift, toggle };

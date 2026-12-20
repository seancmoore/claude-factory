// Files changed sheet: every file the viewed shift's workers edited, each op's diff, and a flag where two workers
// edited the same file. Button "Files changed" in the Main terminal head, key C, Ctrl+K "Files changed".
// Self-contained: no imports from app.js. It reads window.factory lazily (module scripts run before app.js sets it)
// and builds everything from GET /api/jobs/:id/transcript (foreman, then each worker, at most 4 requests at a time).
import { collectChanges, lineDiff, countEventPaths } from './changes-data.js';
import { openTranscript } from './transcript.js';
import { esc } from './md.js';

// The Foreman's display name (Hiring hall, Staff tab; app.js puts the live staff on window.factory).
const foremanName = () => window.factory?.staff?.foreman?.name || 'Foreman';

const factory = () => window.factory || {};
const appS = () => factory().S || null;
const $ = (id) => document.getElementById(id);
const IN_FLIGHT = 4;
const MIN_REFRESH_MS = 5000; // a live shift never refetches on its own faster than this
const POLL_MS = 1000;

const state = {
  job: null, // shift the sheet shows
  data: null, // collectChanges() result for `job`
  meta: null, // { mode, live }
  loading: false, error: '', token: 0,
  selected: null, // normalized path of the selected file
  lastFetch: 0, stale: false, timer: null,
  cache: new Map(), // job id -> { data, names } for ended shifts
  badge: { job: undefined, len: -1, seen: new Set() }, // live count from the track's events
};

// ---------- styles (ch- prefixed; the sheet itself reuses .sheet / .sheet-card / .panel-head) ----------
const STYLE = `
.ch-acts { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.ch-acts > button { white-space: nowrap; padding: 5px 11px; }
.terminal > .panel-head > div:first-child { min-width: 0; }
#btnChanges b { display: inline-block; min-width: 17px; margin-left: 6px; padding: 0 5px; border-radius: 99px; font-size: 11px; line-height: 17px; font-weight: 650; text-align: center; color: var(--text); background: var(--ring-hi); font-variant-numeric: tabular-nums; }
#btnChanges:disabled { opacity: .5; cursor: default; }
.ch-card { width: min(1180px, 95vw); height: min(780px, 86vh); max-height: 86vh; outline: none; }
.ch-card.short { height: auto; }
.ch-card > .panel-head { padding: 20px 24px 12px; align-items: flex-start; }
.ch-head-r { display: flex; align-items: center; gap: 8px; }
.ch-head-r .ghost { padding: 7px 15px; }
.ch-sum { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.ch-sum span { font-size: 11.5px; padding: 3px 10px; border-radius: 99px; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring); color: var(--soft); }
.ch-sum span.warn { color: var(--warn); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--warn) 35%, transparent); }
.ch-sum span.bad { color: var(--bad); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--bad) 35%, transparent); }
.ch-body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(250px, 330px) 1fr; gap: 14px; padding: 4px 24px 22px; }
.ch-list { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; gap: 6px; padding: 2px 4px 2px 2px; overscroll-behavior: contain; }
.ch-file { text-align: left; display: block; width: 100%; padding: 10px 13px 10px; border-radius: 16px; background: var(--card); box-shadow: inset 0 0 0 1px var(--ring); color: var(--soft); transition: background .15s, box-shadow .15s; }
.ch-file:hover { background: var(--card-hi); }
.ch-file.on { box-shadow: inset 0 0 0 1.5px var(--gold); background: var(--card-hi); }
.ch-file .p { display: flex; gap: 6px; align-items: baseline; min-width: 0; }
.ch-file .p b { font: 600 12.5px var(--mono); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; min-width: 0; flex: 1; }
.ch-file .p b bdi { direction: ltr; unicode-bidi: plaintext; }
.ch-file .m { display: flex; flex-wrap: wrap; gap: 5px 8px; align-items: center; margin-top: 5px; font-size: 11.5px; color: var(--faint); }
.ch-n { font-family: var(--mono); font-size: 11px; color: var(--faint); flex: none; }
.ch-pill { font-size: 10.5px; font-weight: 650; padding: 1px 8px; border-radius: 99px; color: var(--warn); background: color-mix(in srgb, var(--warn) 13%, transparent); }
.ch-fail { font-size: 10.5px; font-weight: 650; padding: 1px 8px; border-radius: 99px; color: var(--bad); background: color-mix(in srgb, var(--bad) 13%, transparent); }
.ch-pane { overflow-y: auto; min-height: 0; min-width: 0; padding-right: 4px; overscroll-behavior: contain; }
.ch-fh { position: sticky; top: 0; z-index: 1; background: var(--panel); padding: 2px 0 10px; }
.ch-fh h3 { margin: 0; font: 600 14px var(--mono); color: var(--text); word-break: break-all; }
.ch-fh p { margin: 4px 0 0; font-size: 12px; color: var(--faint); }
.ch-op { background: var(--card); border-radius: 18px; box-shadow: inset 0 0 0 1px var(--ring); margin-bottom: 12px; overflow: hidden; }
.ch-oh { display: flex; align-items: center; gap: 10px; padding: 10px 14px; }
.ch-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; background: var(--faint); }
.ch-oh .who { font-weight: 650; font-size: 12.5px; color: var(--text); }
.ch-oh .tool { font: 11.5px var(--mono); color: var(--faint); }
.ch-st { font-size: 11.5px; color: var(--soft); flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch-st.ok { color: var(--ok); }
.ch-st.bad { color: var(--bad); }
.ch-st.pend { color: var(--faint); }
.ch-oh .ghost { padding: 3px 11px; font-size: 11.5px; flex: none; }
.ch-diff { margin: 0; padding: 8px 0 10px; border-top: 1px solid var(--ring); font: 12px/1.55 var(--mono); overflow-x: auto; background: color-mix(in srgb, var(--term) 70%, var(--card)); }
.ch-diff div { padding: 0 14px 0 10px; white-space: pre; color: var(--faint); min-width: max-content; }
.ch-diff div i { display: inline-block; width: 16px; font-style: normal; opacity: .75; user-select: none; }
.ch-diff .a { background: color-mix(in srgb, var(--ok) 11%, transparent); color: color-mix(in srgb, var(--ok) 55%, var(--text)); }
.ch-diff .d { background: color-mix(in srgb, var(--bad) 11%, transparent); color: color-mix(in srgb, var(--bad) 55%, var(--text)); }
.ch-diff .gap { color: var(--faint); opacity: .6; padding-top: 3px; padding-bottom: 3px; }
.ch-diff .none { color: var(--faint); font-family: var(--sans); font-size: 12px; }
.ch-empty { grid-column: 1 / -1; align-self: start; text-align: center; padding: 56px 20px 50px; color: var(--soft); font-size: 14px; background: var(--card); border-radius: 22px; box-shadow: inset 0 0 0 1px var(--ring); }
.ch-empty b { display: block; font-size: 15px; color: var(--text); margin-bottom: 6px; font-weight: 650; }
.ch-err { color: var(--bad); font-size: 12.5px; grid-column: 1 / -1; }
`;

// ---------- DOM ----------
function mount() {
  const style = document.createElement('style');
  style.id = 'chStyle';
  style.textContent = STYLE;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.className = 'ghost small';
  btn.id = 'btnChanges';
  btn.type = 'button';
  btn.dataset.palette = 'Files changed';
  btn.disabled = true;
  btn.title = 'No shift on screen';
  btn.textContent = 'Files changed';
  // The Main terminal head is a two-item flex row (title, Copy answer): wrap the buttons so they stay together.
  const copy = $('btnCopyResult');
  if (copy && copy.parentNode) {
    const wrap = document.createElement('div');
    wrap.className = 'ch-acts';
    copy.parentNode.insertBefore(wrap, copy);
    wrap.append(btn, copy);
  }

  const sheet = document.createElement('div');
  sheet.className = 'sheet hidden';
  sheet.id = 'changesSheet';
  sheet.innerHTML = `<div class="sheet-card ch-card" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="chTitle">
    <div class="panel-head">
      <div><h2 id="chTitle">Files changed</h2><span class="muted" id="chSub"></span><div class="ch-sum" id="chSum"></div></div>
      <div class="ch-head-r">
        <button type="button" class="ghost small hidden" id="chRefresh" title="Fetch the latest edits">Refresh</button>
        <button type="button" class="ghost small" id="chCopy" title="Copy every changed path, one per line" disabled>Copy paths</button>
        <button class="icon" id="chClose" title="Close (Esc)" aria-label="Close"><svg class="ic"><use href="assets/icons/icons.svg#i-close"/></svg></button>
      </div>
    </div>
    <div class="ch-body" id="chBody"></div>
  </div>`;
  document.body.appendChild(sheet);

  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  $('chClose').addEventListener('click', close);
  $('chRefresh').addEventListener('click', () => load({ force: true }));
  $('chCopy').addEventListener('click', copyPaths);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  $('chBody').addEventListener('click', onBodyClick);

  // Capture on window runs before app.js's document listener: Esc closes only this sheet (not the worker panel
  // under it), and no app single-key shortcut fires while it is open.
  window.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.stopPropagation();
      if ((e.key === 'c' || e.key === 'C') && !typing()) { e.preventDefault(); close(); }
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !typing() && state.data?.files.length) {
      e.preventDefault(); e.stopPropagation();
      const fs = state.data.files;
      const i = Math.max(0, fs.findIndex((f) => f.path === state.selected));
      selectFile(fs[(i + (e.key === 'ArrowDown' ? 1 : fs.length - 1)) % fs.length].path, true);
    }
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'c' && e.key !== 'C') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing()) return;
    if ([...document.querySelectorAll('.sheet')].some((s) => !s.classList.contains('hidden'))) return; // hall, log...
    if (!appS()?.viewing) return;
    e.preventDefault();
    open();
  });

  setInterval(poll, POLL_MS);
}

const typing = () => { const a = document.activeElement; return !!a && (/INPUT|TEXTAREA|SELECT/.test(a.tagName) || a.isContentEditable); };
const isOpen = () => !!$('changesSheet') && !$('changesSheet').classList.contains('hidden');
const isLive = (id) => !!id && !!appS()?.live?.has?.(id);

// ---------- button badge (cheap: compares two numbers a second) ----------
function poll() {
  const S = appS();
  const btn = $('btnChanges');
  if (!S || !btn) return;
  const id = S.viewing || null;
  const tr = id ? factory().tracks?.get?.(id) : null;
  const len = tr && Array.isArray(tr.events) ? tr.events.length : -1;
  const b = state.badge;
  if (id !== b.job) { b.job = id; b.len = 0; b.seen = new Set(); paintButton(); }
  if (tr && len !== b.len) {
    if (len < b.len) { b.seen = new Set(); b.len = 0; } // history reloaded (replay scrub, resync)
    const added = countEventPaths(tr.events, b.seen, b.len);
    b.len = len;
    if (added) paintButton();
    // A live shift with the sheet open: new edits mark it stale; refetch no faster than every 5 s.
    if (added && isOpen() && state.job === id) state.stale = true;
  }
  if (isOpen() && state.job === id && state.stale && isLive(id) && !state.loading && Date.now() - state.lastFetch >= MIN_REFRESH_MS) load({ quiet: true });
  if (isOpen() && id && id !== state.job) { state.selected = null; load(); } // the viewed shift changed under the sheet
}

function paintButton() {
  const btn = $('btnChanges');
  const S = appS();
  const id = S?.viewing || null;
  if (!id) {
    btn.disabled = true; btn.title = 'No shift on screen'; btn.textContent = 'Files changed';
    if (isOpen()) close();
    return;
  }
  const cached = state.cache.get(id);
  const n = cached ? cached.data.totals.files : state.badge.job === id ? state.badge.seen.size : 0;
  btn.disabled = false;
  btn.title = n ? `${n} ${n === 1 ? 'file' : 'files'} changed in this shift (C)` : 'Files this shift changed (C)';
  btn.innerHTML = n ? `Files changed<b>${n}</b>` : 'Files changed';
}

// ---------- data ----------
async function getJSON(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(r.status === 404 ? 'This shift has no transcript on the server.' : 'HTTP ' + r.status);
  return r.json();
}

// Foreman first (it lists the workers), then every worker with at most IN_FLIGHT requests open.
async function fetchAll(job) {
  const base = `/api/jobs/${encodeURIComponent(job)}/transcript?worker=`;
  const fore = await getJSON(base + 'foreman');
  const workers = Array.isArray(fore.workers) ? fore.workers : [];
  const out = new Array(workers.length);
  let next = 0;
  const run = async () => {
    while (next < workers.length) {
      const i = next++;
      try { out[i] = await getJSON(base + encodeURIComponent(workers[i].id)); } catch { out[i] = { items: [] }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(IN_FLIGHT, workers.length) }, run));
  return { fore, workers, per: out };
}

function namesFor(job, workers) {
  const S = appS();
  const live = S && S.viewing === job && S.workers instanceof Map ? S.workers : null;
  const names = {};
  for (const w of workers) {
    const sw = live?.get(w.id);
    names[w.id] = { name: sw?.name || w.description || 'Worker', color: sw?.color || '' };
  }
  return names;
}

async function load({ force = false, quiet = false } = {}) {
  const S = appS();
  const job = S?.viewing || null;
  if (!job) { close(); return; }
  if (state.job !== job) { state.job = job; state.data = null; state.selected = null; state.error = ''; }
  state.meta = { mode: S.meta?.mode || '', live: isLive(job) };
  const cached = state.cache.get(job);
  if (cached && !force && !state.meta.live) { state.data = cached.data; state.names = cached.names; state.loading = false; render(); return; }
  const token = ++state.token;
  state.loading = true; state.stale = false; state.lastFetch = Date.now();
  if (!quiet) render();
  try {
    const { fore, workers, per } = await fetchAll(job);
    if (token !== state.token) return;
    const names = namesFor(job, workers);
    const data = collectChanges([
      { worker: 'foreman', name: foremanName(), items: fore.items },
      ...workers.map((w, i) => ({ worker: w.id, name: names[w.id].name, items: per[i]?.items })),
    ]);
    state.data = data; state.names = names; state.error = '';
    if (!isLive(job)) state.cache.set(job, { data, names });
    else state.cache.delete(job);
  } catch (e) {
    if (token !== state.token) return;
    state.error = 'Could not load the changes: ' + (e && e.message ? e.message : 'unknown error');
  }
  state.loading = false;
  state.lastFetch = Date.now();
  if (state.job === job) { render(); paintButton(); }
}

// ---------- open / close ----------
function open() {
  if (!appS()?.viewing) return;
  const sheet = $('changesSheet');
  if (isOpen()) return;
  state.returnFocus = document.activeElement;
  sheet.classList.remove('hidden');
  load(); // a live shift always refetches on open; an ended one comes from the cache
  document.querySelector('#changesSheet .ch-card').focus({ preventScroll: true });
}
function close() {
  const sheet = $('changesSheet');
  if (!sheet || sheet.classList.contains('hidden')) return;
  sheet.classList.add('hidden');
  state.token++; state.loading = false;
  const back = state.returnFocus;
  state.returnFocus = null;
  if (back && back.isConnected && back !== document.body) back.focus({ preventScroll: true });
}

// ---------- render ----------
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const OP_VERB = { edit: 'edit', write: 'write', notebook: 'notebook edit' };

function render() {
  const body = $('chBody');
  const d = state.data;
  const live = !!state.meta?.live;
  $('chRefresh').classList.toggle('hidden', !live);
  $('chRefresh').disabled = state.loading;
  $('chCopy').disabled = !d || !d.files.length;
  const S = appS();
  const title = S?.viewing === state.job ? (S.meta?.title || S.meta?.prompt || '') : '';
  $('chSub').textContent = (live ? 'Live shift' : 'Shift') + (title ? ': ' + clip(title, 70) : '');
  const sum = $('chSum');
  document.querySelector('#changesSheet .ch-card').classList.toggle('short', !d || !d.totals.files);
  if (!d) {
    sum.innerHTML = '';
    body.innerHTML = state.error ? `<div class="ch-err">${esc(state.error)}</div>` : '<div class="ch-empty"><b>Reading the transcripts</b>Looking for every edit in this shift.</div>';
    return;
  }
  const t = d.totals;
  const who = new Set(d.files.flatMap((f) => f.workers)).size;
  sum.innerHTML = t.files ? [
    `<span>${plural(t.files, 'file')}</span>`,
    `<span>${plural(t.ops, 'change')}</span>`,
    `<span>${plural(who, 'worker')}</span>`,
    t.conflicts ? `<span class="warn" title="Two or more workers edited the same file">${plural(t.conflicts, 'shared file')}</span>` : '',
    t.failed ? `<span class="bad">${t.failed} failed</span>` : '',
    state.loading ? '<span>Refreshing</span>' : '',
  ].join('') : '';
  const err = state.error ? `<div class="ch-err">${esc(state.error)}</div>` : '';
  if (!t.files) {
    const ro = state.meta?.mode === 'readonly' ? '<br>Access was Read only, so workers could not edit.' : '';
    const msg = live ? 'This shift has not changed any files yet. Edits show up here as workers make them.' : 'This shift has not changed any files.';
    body.innerHTML = `${err}<div class="ch-empty"><b>No files changed</b>${msg}${ro}</div>`;
    return;
  }
  if (!d.files.some((f) => f.path === state.selected)) state.selected = d.files[0].path;
  const listScroll = body.querySelector('.ch-list')?.scrollTop || 0;
  const pane0 = body.querySelector('.ch-pane');
  const keep = pane0 && pane0.dataset.path === state.selected ? pane0.scrollTop : 0;
  body.innerHTML = `${err}<div class="ch-list" id="chList" role="listbox" aria-label="Changed files">${d.files.map(fileRow).join('')}</div><div class="ch-pane" id="chPane"></div>`;
  body.querySelector('.ch-list').scrollTop = listScroll;
  renderPane(keep);
}

function fileRow(f) {
  const on = f.path === state.selected;
  const workers = f.workers.join(', ');
  return `<button type="button" class="ch-file${on ? ' on' : ''}" role="option" aria-selected="${on}" data-path="${esc(f.path)}" title="${esc(f.display)}">
    <span class="p"><b><bdi>${esc(f.display)}</bdi></b><span class="ch-n">${f.ops.length}</span></span>
    <span class="m"><span>${esc(workers)}</span>${f.conflict ? '<span class="ch-pill">both edited</span>' : ''}${f.failed ? `<span class="ch-fail">${f.failed} failed</span>` : ''}</span>
  </button>`;
}

function renderPane(scrollTop = 0) {
  const pane = $('chPane');
  const f = state.data?.files.find((x) => x.path === state.selected);
  if (!pane || !f) return;
  const by = f.workers.length > 1 ? `Edited by ${f.workers.slice(0, -1).join(', ')} and ${f.workers[f.workers.length - 1]}` : `Edited by ${f.workers[0]}`;
  const note = f.conflict ? '. More than one worker changed this file, so check the edits fit together.' : '';
  pane.innerHTML = `<div class="ch-fh"><h3>${esc(f.display)}</h3><p>${esc(by + note)}</p></div>${f.ops.map(opCard).join('')}`;
  pane.dataset.path = f.path;
  pane.scrollTop = scrollTop;
}

function opCard(o, i) {
  const st = o.ok === true ? ['ok', 'Applied'] : o.ok === false ? ['bad', 'Failed: ' + (o.error || 'unknown error')] : ['pend', 'Pending'];
  const color = state.names?.[o.worker]?.color || (o.worker === 'foreman' ? 'var(--gold)' : '');
  const canTx = !!state.job && (o.worker === 'foreman' || !!state.names?.[o.worker]);
  const extra = o.kind === 'notebook' && o.cell ? ` · cell ${o.cell}` : o.replaceAll ? ' · every match' : '';
  return `<section class="ch-op">
    <div class="ch-oh"><i class="ch-dot"${color ? ` style="background:${esc(color)}"` : ''}></i><span class="who">${esc(o.name)}</span><span class="tool">${esc(o.tool)}${esc(extra)}</span>
      <span class="ch-st ${st[0]}" title="${esc(st[1])}">${esc(st[1])}</span>
      ${canTx ? `<button type="button" class="ghost small" data-chtx="${i}" title="Open ${esc(o.name)}'s full transcript">Open transcript</button>` : ''}</div>
    ${diffHtml(o)}
  </section>`;
}

function diffHtml(o) {
  if (o.kind === 'notebook' && o.mode === 'delete') return '<pre class="ch-diff"><div class="none">Deleted a notebook cell.</div></pre>';
  const hunks = lineDiff(o.oldText, o.newText, { context: 3, maxLines: 400 });
  if (!hunks.length) return `<pre class="ch-diff"><div class="none">${o.oldText || o.newText ? 'No line changed.' : 'Nothing to show for this ' + OP_VERB[o.kind] + '.'}</div></pre>`;
  const rows = [];
  hunks.forEach((h, k) => {
    if (k) rows.push('<div class="gap">⋯</div>');
    for (const l of h.lines) rows.push(`<div class="${l.t === '+' ? 'a' : l.t === '-' ? 'd' : ''}"><i>${l.t === ' ' ? '' : l.t}</i>${esc(l.s) || ' '}</div>`);
    if (h.cut) rows.push(`<div class="gap">${plural(h.cut, 'more line')} not shown</div>`);
  });
  return `<pre class="ch-diff">${rows.join('')}</pre>`;
}

const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// ---------- actions ----------
function selectFile(path, focus = false) {
  state.selected = path;
  for (const b of document.querySelectorAll('#chList .ch-file')) {
    const on = b.dataset.path === path;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', String(on));
    if (on && focus) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: 'nearest' }); }
  }
  renderPane();
}

function onBodyClick(e) {
  const f = e.target.closest('.ch-file');
  if (f) { selectFile(f.dataset.path); return; }
  const t = e.target.closest('[data-chtx]');
  if (t) {
    const file = state.data?.files.find((x) => x.path === state.selected);
    const o = file?.ops[+t.dataset.chtx];
    if (!o) return;
    const job = state.job;
    const names = state.names || {};
    const nm = names[o.worker];
    close(); // one sheet at a time: the transcript's Esc then returns to the floor
    openTranscript({ job, worker: o.worker, title: o.worker === 'foreman' ? foremanName() : nm?.name || o.name, color: o.worker === 'foreman' ? '#e2bd6a' : nm?.color, live: isLive(job), names });
  }
}

async function copyPaths() {
  const files = state.data?.files || [];
  if (!files.length) return;
  const text = files.map((f) => f.display).join('\n');
  const b = $('chCopy');
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch {
    // Clipboard API blocked (not focused, or http on a LAN name): fall back to a hidden textarea.
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); b.textContent = 'Copied'; } catch { b.textContent = 'Copy failed'; }
    ta.remove();
  }
  setTimeout(() => { b.textContent = 'Copy paths'; }, 1400);
}

mount();

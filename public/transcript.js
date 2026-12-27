// Full transcript viewer: everything one worker (or the foreman) saw and said, read from the shift's raw stream.
// openTranscript({ job, worker, title, color }) opens a modal sheet over the app. Self-contained: it builds its own
// DOM once and injects its own <style id="txStyle"> (classes prefixed tx-), reusing .sheet/.sheet-card/.panel-head.

import { md, esc } from './md.js';
import { markOver } from './over.js';

const CLIP = 2000; // result characters shown before "Show all"
const FILTERS = [['all', 'All'], ['tools', 'Tools'], ['messages', 'Messages'], ['errors', 'Errors']];

const CSS = `
.tx-sec { margin: 0 0 .375rem; gap: .5rem; }
.tx-sec h4 { margin: 0 !important; }
.tx-card { width: min(56.25rem, 94vw); height: min(86vh, 61.25rem); max-height: none; overflow: hidden; }
.tx-card .panel-head { padding: 1.125rem 1.25rem .5rem; align-items: flex-start; }
.tx-who { display: flex; gap: .75rem; align-items: center; min-width: 0; }
.tx-dot { width: .75rem; height: .75rem; border-radius: 50%; flex: none; box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 18%, transparent); background: currentColor; }
.tx-who h2 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tx-who .muted { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tx-head-acts { display: flex; gap: .375rem; flex: none; align-items: center; }
.tx-bar { display: flex; align-items: center; gap: .75rem; padding: 4px 1.25rem .75rem; border-bottom: 1px solid var(--ring); }
.tx-search { flex: 1; min-width: 0; border: 0; border-radius: 999px; padding: .4375rem .875rem; background: var(--term); color: var(--text); font: .7813rem var(--sans); box-shadow: inset 0 0 0 1px var(--ring); }
.tx-search:focus { outline: none; box-shadow: inset 0 0 0 1.5px var(--gold), 0 0 0 4px var(--gold-glow); }
.tx-count { font-size: .75rem; color: var(--faint); white-space: nowrap; font-variant-numeric: tabular-nums; }
.tx-body { flex: 1; min-height: 0; overflow-y: auto; padding: 1rem 1.25rem 1.375rem; display: flex; flex-direction: column; gap: .625rem; }
.tx-state { margin: auto; color: var(--soft); font-size: .8125rem; text-align: center; max-width: 27.5rem; }
.tx-state.bad { color: var(--bad); }
.tx-item { border-radius: 1.125rem; padding: .6875rem .875rem; background: var(--term); box-shadow: inset 0 0 0 1px var(--ring); min-width: 0; }
.tx-lbl { display: flex; align-items: center; gap: .5rem; font-size: .75rem; text-transform: uppercase; letter-spacing: .6px; color: var(--faint); font-weight: 650; margin-bottom: .3125rem; }
.tx-lbl .tx-n { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: 500; font-variant-numeric: tabular-nums; }
.tx-prompt { background: color-mix(in srgb, var(--card) 70%, var(--term)); }
.tx-prompt .mdx, .tx-text .mdx { font-size: .8125rem; }
.tx-think { color: var(--soft); font-style: italic; white-space: pre-wrap; font-size: .7813rem; }
.tx-tool { padding: .5625rem .75rem .625rem; }
.tx-tool-h { display: flex; align-items: baseline; gap: .625rem; min-width: 0; }
.tx-tn { font-family: var(--mono); font-size: .75rem; color: var(--text); font-weight: 600; flex: none; }
.tx-ts { font-size: .75rem; color: var(--soft); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tx-open { margin-left: auto; flex: none; padding: 2px .625rem !important; font-size: .75rem !important; }
.tx-tool details { margin-top: .375rem; }
.tx-tool summary { cursor: pointer; font-size: .75rem; color: var(--faint); list-style: none; display: inline-flex; align-items: center; gap: .3125rem; border-radius: 999px; padding: 1px .5rem 1px .375rem; }
.tx-tool summary::-webkit-details-marker { display: none; }
.tx-tool summary::before { content: "\\25B8"; font-size: .75rem; transition: transform .15s; }
.tx-tool details[open] > summary::before { transform: rotate(90deg); }
.tx-tool summary:hover { color: var(--text); background: var(--card); }
.tx-pre { margin: .375rem 0 0; padding: .5625rem .6875rem; border-radius: .75rem; background: var(--bg0); box-shadow: inset 0 0 0 1px var(--ring); font: .75rem/1.55 var(--mono); color: var(--soft); white-space: pre-wrap; word-break: break-word; overflow-x: auto; max-height: 32.5rem; overflow-y: auto; }
.tx-res { margin-top: .5rem; }
.tx-res .tx-pre { color: var(--text); margin-top: 0; }
.tx-res-h { display: flex; align-items: center; gap: .5rem; font-size: .75rem; color: var(--faint); margin-bottom: 4px; }
.tx-err { box-shadow: inset 0 0 0 1px rgba(255, 138, 128, 0.35); background: color-mix(in srgb, var(--bad) 7%, var(--term)); }
.tx-err .tx-res-h { color: var(--bad); }
.tx-err .tx-res .tx-pre { color: var(--bad); box-shadow: inset 0 0 0 1px rgba(255, 138, 128, 0.25); }
.tx-more { margin-top: .375rem; }
.tx-note { font-size: .75rem; color: var(--faint); margin-top: .3125rem; font-style: italic; }
.tx-pending { font-size: .75rem; color: var(--faint); margin-top: .4375rem; }
.tx-hit { background: var(--gold-glow); color: inherit; border-radius: 4px; box-shadow: 0 0 0 1px var(--gold); padding: 0 1px; }
.tx-empty { color: var(--faint); font-size: .7813rem; text-align: center; padding: 1.875rem 0; }
`;

const st = { job: null, worker: null, title: '', color: '', data: null, filter: 'all', q: '', token: 0, timer: null, expanded: new Set() };
let sheet = null;
const $q = (sel) => sheet.querySelector(sel);

// The style goes in at import time: the worker panel's "Full transcript" header row uses .tx-sec before any sheet opens.
function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById('txStyle')) return;
  const s = document.createElement('style');
  s.id = 'txStyle';
  s.textContent = CSS;
  document.head.appendChild(s);
}
ensureStyle();

function build() {
  if (sheet) return;
  ensureStyle();
  sheet = document.createElement('div');
  sheet.className = 'sheet hidden';
  sheet.id = 'txSheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'txTitle');
  sheet.innerHTML = `
    <div class="sheet-card tx-card">
      <div class="panel-head">
        <div class="tx-who"><i class="tx-dot" id="txDot"></i><div style="min-width:0"><h2 id="txTitle">Transcript</h2><span class="muted" id="txSub"></span></div></div>
        <div class="tx-head-acts">
          <button class="ghost small" id="txReload" title="Fetch again (a live shift keeps growing)">Refresh</button>
          <button class="ghost small" id="txCopy" title="Copy the whole transcript as plain text">Copy all</button>
          <button class="icon" id="txClose" title="Close (Esc)" aria-label="Close"><svg class="ic"><use href="assets/icons/icons.svg#i-close"/></svg></button>
        </div>
      </div>
      <div class="tx-bar">
        <div class="chips" id="txChips">${FILTERS.map(([k, l]) => `<button class="chipb${k === 'all' ? ' on' : ''}" data-f="${k}">${l}</button>`).join('')}</div>
        <input class="tx-search" id="txSearch" type="search" placeholder="Search this transcript" spellcheck="false" autocomplete="off" aria-label="Search this transcript">
        <span class="tx-count" id="txCount"></span>
      </div>
      <div class="tx-body" id="txBody"></div>
    </div>`;
  document.body.appendChild(sheet);

  $q('#txClose').onclick = closeTranscript;
  $q('#txReload').onclick = () => load();
  $q('#txCopy').onclick = copyAll;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeTranscript(); });
  $q('#txChips').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-f]');
    if (!b) return;
    st.filter = b.dataset.f;
    for (const c of $q('#txChips').children) c.classList.toggle('on', c === b);
    render();
  });
  $q('#txSearch').addEventListener('input', () => {
    clearTimeout(st.timer);
    st.timer = setTimeout(() => { st.q = $q('#txSearch').value.trim(); render(); }, 140);
  });
  $q('#txBody').addEventListener('click', (e) => {
    const go = e.target.closest('button[data-open]');
    if (go) {
      const n = st.names[go.dataset.open] || {};
      openTranscript({ job: st.job, worker: go.dataset.open, title: n.name, color: n.color, live: st.live, names: st.names });
      return;
    }
    const b = e.target.closest('button[data-more]');
    if (!b) return;
    st.expanded.add(b.dataset.more);
    render({ keepScroll: true });
  });
  // Remember which inputs are open, so a refresh of a live transcript does not fold them back up.
  $q('#txBody').addEventListener('toggle', (e) => {
    const k = e.target.dataset && e.target.dataset.k;
    if (k) { if (e.target.open) st.opened.add(k); else st.opened.delete(k); }
  }, true);
  // Capture phase on window: runs before app.js's document listener. Esc closes only this sheet (the worker panel
  // behind it stays open), and no app shortcut (1 to 9, B, V, H...) fires while the transcript is up.
  window.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeTranscript(); }
  }, true);
}

const isOpen = () => !!sheet && !sheet.classList.contains('hidden');

export function closeTranscript() {
  if (!sheet) return;
  sheet.classList.add('hidden');
  markOver();
  st.token++;
  clearTimeout(st.poll); clearTimeout(st.timer);
  st.data = null; $q('#txBody').replaceChildren(); // read again on opening: a long one is thousands of elements nobody sees
  const back = st.returnFocus;
  st.returnFocus = null;
  if (back && back.isConnected) back.focus({ preventScroll: true });
}

// live: the shift is still running, so the transcript refreshes itself every few seconds while it is open.
// names: { [agentToolUseId]: { name, color } } so hiring calls read "Hired Pip" and open that worker's transcript.
// The Foreman's display name (Hiring hall, Staff tab; app.js puts the live staff on window.factory).
const foremanName = () => (typeof window !== 'undefined' && window.factory && window.factory.staff && window.factory.staff.foreman && window.factory.staff.foreman.name) || 'Foreman';
export function openTranscript({ job, worker, title, color, live = false, names = {} } = {}) {
  if (!job || !worker) return;
  build();
  if (!isOpen()) st.returnFocus = document.activeElement;
  clearTimeout(st.poll);
  Object.assign(st, { job, worker, title: title || (worker === 'foreman' ? foremanName() : 'Worker'), color: color || 'var(--gold)', live: !!live, names: names || {}, data: null, sig: '', filter: 'all', q: '', expanded: new Set(), opened: new Set() });
  $q('#txTitle').textContent = st.title;
  $q('#txDot').style.color = st.color;
  $q('#txSub').textContent = worker === 'foreman' ? 'Main agent · full transcript' : 'Full transcript';
  $q('#txSearch').value = '';
  for (const c of $q('#txChips').children) c.classList.toggle('on', c.dataset.f === 'all');
  sheet.classList.remove('hidden');
  markOver();
  load();
  $q('#txClose').focus({ preventScroll: true });
}

const POLL_MS = 3000;
// quiet: a background refresh of a live transcript. It redraws only when something new came in, keeps the scroll
// position, and never shows the loading or error text over what is already there.
async function load({ quiet = false } = {}) {
  const token = ++st.token;
  clearTimeout(st.poll);
  const body = $q('#txBody');
  if (!st.data) { body.innerHTML = '<div class="tx-state">Loading transcript…</div>'; $q('#txCount').textContent = ''; }
  try {
    const have = quiet && st.data?.items || []; // a refresh asks only for what is new
    const res = await fetch(`/api/jobs/${encodeURIComponent(st.job)}/transcript?worker=${encodeURIComponent(st.worker)}${have.length ? `&from=${have.length}` : ''}`);
    const data = await res.json().catch(() => ({}));
    if (data.from) data.items = have.concat(data.items);
    if (!res.ok) throw new Error(data.error || res.statusText || 'HTTP ' + res.status);
    if (token !== st.token) return;
    const items = data.items || [];
    const sig = items.length + ':' + items.reduce((n, it) => n + String(it.text ?? '').length, 0);
    const changed = sig !== st.sig;
    st.data = data;
    st.sig = sig;
    const me = (data.workers || []).find((w) => w.id === st.worker);
    if (me) $q('#txSub').textContent = `${me.subagentType} · ${me.description}`;
    if (!quiet || changed) render({ keepScroll: quiet });
  } catch (e) {
    if (token !== st.token) return;
    if (!quiet || !st.data) body.innerHTML = `<div class="tx-state bad">Could not load the transcript: ${esc(e.message)}</div>`;
  }
  if (token === st.token && st.live && isOpen()) st.poll = setTimeout(() => load({ quiet: true }), POLL_MS);
}

// ---------- model ----------
// Tool calls and their results become one entry; a result whose call is not in this transcript stands alone.
function entries() {
  const items = st.data?.items || [];
  const out = [];
  const byTool = new Map();
  items.forEach((it, i) => {
    if (it.kind === 'tool') {
      const e = { kind: 'tool', key: 't' + i, tool: it, result: null };
      if (it.id) byTool.set(it.id, e);
      out.push(e);
    } else if (it.kind === 'result') {
      const e = it.toolId && byTool.get(it.toolId);
      if (e && !e.result) e.result = it;
      else out.push({ kind: 'tool', key: 'r' + i, tool: null, result: it });
    } else out.push({ kind: it.kind, key: 'm' + i, text: it.text });
  });
  return out;
}
const isErr = (e) => e.kind === 'tool' && !!e.result?.isError;
const passes = (e) => (st.filter === 'all' ? true : st.filter === 'tools' ? e.kind === 'tool' : st.filter === 'errors' ? isErr(e) : e.kind !== 'tool');
const json = (v) => { try { return JSON.stringify(v, null, 2); } catch { return String(v); } };
function haystack(e) {
  if (e.kind !== 'tool') return e.text || '';
  return [e.tool?.name, e.tool ? json(e.tool.input) : '', e.result?.text].filter(Boolean).join('\n');
}

// One line saying what a call was for: the input field that matters most for common tools.
function gist(name, input = {}) {
  const pick = input.file_path || input.notebook_path || input.command || input.pattern || input.url || input.query || input.description || input.skill || input.path || input.prompt;
  if (pick) return String(pick).replace(/\s+/g, ' ').slice(0, 160);
  if (name === 'TodoWrite' && Array.isArray(input.todos)) return `${input.todos.length} items`;
  const k = Object.keys(input);
  return k.length ? k.join(', ') : '';
}

// ---------- view ----------
function render({ keepScroll = false } = {}) {
  const body = $q('#txBody');
  if (!st.data) return;
  const top = body.scrollTop;
  const all = entries();
  const q = st.q.toLowerCase();
  const shown = all.filter((e) => passes(e) && (!q || haystack(e).toLowerCase().includes(q)));
  const tools = all.filter((e) => e.kind === 'tool').length;
  const errs = all.filter(isErr).length;
  for (const c of $q('#txChips').children) {
    const n = c.dataset.f === 'errors' ? errs : c.dataset.f === 'tools' ? tools : null;
    c.textContent = FILTERS.find(([k]) => k === c.dataset.f)[1] + (n ? ` ${n}` : '');
  }
  if (!all.length) {
    body.innerHTML = '<div class="tx-state">Nothing in the transcript yet. A worker who just got hired is still walking in.</div>';
    $q('#txCount').textContent = '';
    return;
  }
  body.innerHTML = shown.length ? shown.map((e) => entryHtml(e, q)).join('') : `<div class="tx-empty">${q ? 'No matches. Try another word or pick All.' : 'Nothing of this kind here.'}</div>`;
  const hits = q ? highlight(body, q) : 0;
  $q('#txCount').textContent = q ? `${hits} ${hits === 1 ? 'match' : 'matches'}` : `${all.length} ${all.length === 1 ? 'entry' : 'entries'}`;
  const first = !keepScroll && body.querySelector('.tx-hit');
  if (first) first.scrollIntoView({ block: 'center' });
  else if (keepScroll) body.scrollTop = top;
}

function entryHtml(e, q) {
  if (e.kind === 'prompt') {
    const lbl = st.worker === 'foreman' ? 'Order' : 'Job ticket';
    return `<div class="tx-item tx-prompt"><div class="tx-lbl">${lbl}</div><div class="mdx">${md(e.text)}</div></div>`;
  }
  if (e.kind === 'text') return `<div class="tx-item tx-text"><div class="tx-lbl">${esc(st.title)} said</div><div class="mdx">${md(e.text)}</div></div>`;
  if (e.kind === 'thinking') return `<div class="tx-item"><div class="tx-lbl">Thinking</div><div class="tx-think">${esc(e.text)}</div></div>`;
  const t = e.tool, r = e.result;
  const open = st.opened.has(e.key) || (q && t && json(t.input).toLowerCase().includes(q));
  // A hiring call names who was hired and opens that worker's own transcript.
  const hired = t && (t.name === 'Agent' || t.name === 'Task') && t.id ? st.names[t.id] : null;
  const head = t
    ? `<div class="tx-tool-h"><span class="tx-tn">${esc(t.name)}</span><span class="tx-ts">${hired ? `Hired <b style="color:${esc(hired.color || 'inherit')}">${esc(hired.name)}</b>: ` : ''}${esc(gist(t.name, t.input))}</span>${hired ? `<button class="ghost small tx-open" data-open="${esc(t.id)}" title="Open ${esc(hired.name)}'s transcript">Open transcript</button>` : ''}</div>
       <details data-k="${e.key}"${open ? ' open' : ''}><summary>Input</summary><pre class="tx-pre">${esc(json(t.input))}</pre></details>`
    : '<div class="tx-tool-h"><span class="tx-tn">Result</span><span class="tx-ts">for a call made elsewhere</span></div>';
  let res = '<div class="tx-pending">No result yet.</div>';
  if (r) {
    const text = r.text || '';
    const full = st.expanded.has(e.key) || text.length <= CLIP || (q && text.toLowerCase().indexOf(q) >= CLIP);
    res = `<div class="tx-res"><div class="tx-res-h">${r.isError ? 'Error' : 'Result'} · ${text.length.toLocaleString('en-US')} characters</div>
      <pre class="tx-pre">${esc(full ? text : text.slice(0, CLIP))}${full ? '' : '\n…'}</pre>
      ${full ? '' : `<button class="ghost small tx-more" data-more="${e.key}">Show all</button>`}
      ${r.truncated ? '<div class="tx-note">(cut at 20,000 characters)</div>' : ''}</div>`;
  }
  return `<div class="tx-item tx-tool${isErr(e) ? ' tx-err' : ''}">${head}${res}</div>`;
}

// Wrap every case-insensitive match in the rendered text with <mark class="tx-hit">.
function highlight(root, q) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.nodeValue.toLowerCase().includes(q) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT) });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let hits = 0;
  for (const n of nodes) {
    const s = n.nodeValue, low = s.toLowerCase();
    const frag = document.createDocumentFragment();
    let i = 0, j;
    while ((j = low.indexOf(q, i)) !== -1) {
      if (j > i) frag.appendChild(document.createTextNode(s.slice(i, j)));
      const m = document.createElement('mark');
      m.className = 'tx-hit';
      m.textContent = s.slice(j, j + q.length);
      frag.appendChild(m);
      hits++;
      i = j + q.length;
    }
    if (i < s.length) frag.appendChild(document.createTextNode(s.slice(i)));
    n.parentNode.replaceChild(frag, n);
  }
  return hits;
}

function plainText() {
  const lines = [`${st.title}: full transcript`, ''];
  for (const e of entries()) {
    if (e.kind === 'prompt') lines.push(st.worker === 'foreman' ? 'ORDER' : 'JOB TICKET', e.text, '');
    else if (e.kind === 'text') lines.push('SAID', e.text, '');
    else if (e.kind === 'thinking') lines.push('THINKING', e.text, '');
    else {
      if (e.tool) lines.push(`TOOL ${e.tool.name}`, json(e.tool.input));
      if (e.result) lines.push(e.result.isError ? 'ERROR' : 'RESULT', e.result.text + (e.result.truncated ? '\n(cut at 20,000 characters)' : ''));
      lines.push('');
    }
  }
  return lines.join('\n');
}

async function copyAll() {
  const b = $q('#txCopy');
  try {
    await navigator.clipboard.writeText(plainText());
    b.textContent = 'Copied';
  } catch {
    b.textContent = 'Copy blocked';
  }
  setTimeout(() => (b.textContent = 'Copy all'), 1400);
}

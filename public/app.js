import { STATIONS, MORPHS, crewIdentity, morphOf, HAT_OF_TYPE } from './sim.js';
import { Scene2D, drawAxoPreview } from './scene2d.js';
import { renderPortrait } from './axo3d.js';
import { md, esc } from './md.js';
import { createSound } from './sound.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('factory.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('factory.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------- state ----------
const S = {
  jobs: [], live: new Set(), schedule: [], defaultCwd: '', recentCwds: [], crew: null, settings: {}, options: {},
  viewing: null, meta: null, mode: 'idle', // idle | live | replay
  workers: new Map(), order: [], selected: null, crewSnap: [],
  stats: null, rate: null, finalText: '', ended: false,
  replay: null, mine: new Set(),
};
// What the foreman himself did this shift, for his panel: tool calls, messages and hires in order.
function freshForeman() { return { model: '', orders: 0, numTurns: null, items: [] }; }
function freshStats() {
  return { tools: 0, tokensOut: 0, tokensIn: 0, cost: null, startAt: Date.now(), endAt: null, durationMs: null, byStation: {}, foremanTools: 0, foremanUsage: [], factor: {} };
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
const sceneOpts = {
  onPick: (id) => {
    if (!id) { selectWorker(null); return; }
    selectWorker(id);
  },
  onHover: (id, x, y) => showTooltip(id, x, y),
  onGone: () => markDirty(),
  onQuality: (q) => { if (store.get('quality', 'auto') === 'auto') logSys(`3D quality lowered to keep things smooth (${q}). Change it in Hiring hall → Settings.`); },
};
const scenes = [];
let scene3d = null;
const scene2d = new Scene2D($('canvas2d'), sceneOpts);
scenes.push(scene2d);
async function load3D() {
  try {
    const mod = await import('./scene3d.js');
    if (!mod.webglAvailable()) throw new Error('WebGL is not available');
    const q = store.get('quality', 'auto');
    scene3d = new mod.Scene3D($('canvas3d'), $('overlay3d'), { ...sceneOpts, quality: q === 'low' ? 'low' : 'high' });
    if (q !== 'auto') scene3d.perfChecked = true;
    scenes.unshift(scene3d);
    return true;
  } catch (e) {
    console.warn('3D floor unavailable, using the blueprint view:', e);
    $('viewSeg').querySelector('[data-v="3d"]').disabled = true;
    return false;
  }
}
// Proxy: calls and property writes go to every scene so switching views is instant.
const scene = new Proxy({}, {
  get(_, k) { const first = scenes[0]; const v = first[k]; return typeof v === 'function' ? (...a) => { let r; for (const s of scenes) r = typeof s[k] === 'function' ? s[k](...a) : undefined; return r; } : v; },
  set(_, k, v) { for (const s of scenes) s[k] = v; return true; },
});
let view = store.get('view', '3d');
function setView(v) {
  if (v === '3d' && !scene3d) v = '2d';
  view = v;
  store.set('view', v);
  if (scene3d) scene3d.setActive(v === '3d');
  scene2d.setActive(v === '2d');
  for (const b of $('viewSeg').children) b.classList.toggle('on', b.dataset.v === v);
  $('rotL').classList.toggle('hidden', v !== '3d');
  $('rotR').classList.toggle('hidden', v !== '3d');
}
const activeScene = () => (view === '3d' && scene3d ? scene3d : scene2d);

// ---------- sound (off by default; the synth and its tuning tables live in sound.js) ----------
const sound = createSound({ on: store.get('sound', false), volume: store.get('volume', 0.5) });
// Nothing plays while history is being fast-forwarded.
function cue(name) { if (!S.instant) sound.cue(name); }
function stationCue(station) { if (!S.instant) sound.station(station); }
function setSound(on) { sound.setOn(on); store.set('sound', sound.on); paintSound(); }

// ---------- view reset ----------
function resetView() {
  S.workers = new Map();
  S.order = [];
  S.selected = null;
  S.stats = freshStats();
  S.finalText = '';
  S.ended = false;
  S.foreman = freshForeman();
  S.thinkEntry = null;
  S.lastForeman = null;
  S.toolChips = new Map();
  S.chipRow = null;
  S.crewSnap = [];
  S.hireCount = {};
  S.paused = null;
  $('log').innerHTML = '';
  $('ticker').innerHTML = '';
  $('detail').classList.add('hidden');
  $('btnCopyResult').disabled = true;
  scene.reset();
  markDirty();
}

// ---------- event reducer ----------
function apply(ev) {
  const st = S.stats;
  switch (ev.kind) {
    case 'job.created':
      S.meta = { ...(S.jobs.find((j) => j.id === ev.job) || {}), id: ev.job, prompt: ev.prompt, mode: ev.mode, demo: ev.demo, cwd: ev.cwd, status: 'running', profileName: ev.profileName, profileIcon: ev.profileIcon };
      S.crewSnap = ev.crew || [];
      S.stats.startAt = Date.now() - (ev.t || 0);
      logEntry('user', `<div class="who">You${ev.resumed ? ' · continuing session' : ''}${ev.profileName ? ` · <span class="fac">${esc(ev.profileIcon || '')} ${esc(ev.profileName)}</span>` : ''}</div><div class="body">${esc(ev.prompt)}</div>`);
      if (ev.demo) logSys('Demo shift: scripted events, no tokens used.');
      if (ev.hires && ev.hires.length) logSys(`Saved crew on call: ${ev.hires.map((id) => (S.crewSnap.find((c) => c.id === id) || { name: id }).name).join(', ')}`);
      S.foreman.orders++;
      scene.prompt(ev.prompt);
      cue('order'); cue('whoosh');
      break;
    case 'job.message':
      endThinking();
      S.chipRow = null;
      S.lastForeman = null;
      if (ev.auto) { logSys('The save block had a problem, so the factory asked the foreman to fix it.'); break; }
      logEntry('user', `<div class="who">You · follow-up${ev.queued ? ' <span class="muted">(queued until the current turn ends)</span>' : ''}</div><div class="body">${esc(ev.text)}</div>`);
      if (S.meta) S.meta.status = 'running';
      S.paused = null;
      S.foreman.orders++;
      scene.prompt(ev.text, true);
      cue('order'); cue('whoosh');
      break;
    case 'job.status':
      if (S.meta) S.meta.status = ev.status;
      if (ev.status === 'waiting') scene.waiting();
      break;
    case 'job.init':
      if (S.meta) S.meta.sessionId = ev.sessionId;
      if (ev.model) S.foreman.model = ev.model;
      $('sessionLabel').textContent = `Foreman · ${ev.model}${ev.permissionMode && ev.permissionMode !== 'demo' ? ' · ' + ev.permissionMode : ''}`;
      if (!S.initLogged) logSys(`Shift started · ${ev.model} · ${ev.toolCount} tools available`);
      S.initLogged = true;
      break;
    case 'foreman.thinking':
      if (!S.thinkEntry) S.thinkEntry = logEntry('think', `<span class="dots"><i></i><i></i><i></i></span><span>Foreman is thinking</span><span class="muted tk"></span>`);
      if (ev.tokens) S.thinkEntry.querySelector('.tk').textContent = `${fmtNum(ev.tokens)} tokens`;
      scene.foremanThinking(ev.tokens);
      break;
    case 'foreman.text': {
      endThinking();
      S.chipRow = null;
      const text = stripSaves(ev.text);
      // Remembered so job.result can turn this entry into the answer card when it carries the same text.
      S.lastForeman = text ? { text, el: logEntry('', `<div class="who">Foreman</div><div class="mdx">${md(text)}</div>`) } : null;
      S.finalText = text;
      if (text) S.foreman.items.push({ kind: 'note', text, t: ev.t });
      scene.foremanText(ev.text);
      break;
    }
    case 'foreman.tool':
      endThinking();
      st.tools++; st.foremanTools++;
      st.byStation[ev.station] = (st.byStation[ev.station] || 0) + 1;
      addChip(ev);
      S.foreman.items.push({ kind: 'tool', id: ev.toolId, name: ev.name, summary: ev.summary, station: ev.station, input: ev.input, status: 'running', t: ev.t });
      scene.foremanTool(ev.summary, ev.station);
      stationCue(ev.station);
      ticker(`Foreman · ${ev.summary}`, '#e2bd6a');
      break;
    case 'foreman.toolResult': {
      const c = S.toolChips.get(ev.toolId);
      if (c && ev.isError) c.classList.add('err');
      const ft = S.foreman.items.find((x) => x.id === ev.toolId);
      if (ft) { ft.status = ev.isError ? 'error' : 'ok'; ft.preview = ev.preview; ft.endT = ev.t; }
      scene.foremanToolResult(ev.isError);
      if (ev.isError) cue('error');
      break;
    }
    case 'foreman.usage':
      st.tokensOut += ev.output || 0;
      st.foremanUsage.push(ev);
      if (ev.model && !S.foreman.model) S.foreman.model = ev.model;
      break;
    case 'worker.spawn': {
      endThinking();
      S.chipRow = null;
      const idx = S.order.length;
      const hire = S.crewSnap.find((c) => c.id === ev.type);
      let id;
      if (hire) {
        const n = (S.hireCount[hire.id] = (S.hireCount[hire.id] || 0) + 1);
        id = { name: hire.name + (n > 1 ? ' ' + n : ''), morph: hire.color, color: morphOf(hire.color).ui, hat: hire.hat, title: hire.title };
      } else id = crewIdentity(idx);
      const w = {
        id: ev.workerId, ...id, hire: !!hire, type: ev.type, description: ev.description, prompt: ev.prompt, background: ev.background,
        parent: ev.parentWorker, status: 'working', activity: 'Clocking in', tools: [], notes: [], report: '', summary: '',
        tokens: 0, toolUses: 0, startT: ev.t, endT: null, byStation: {}, model: ev.model, usage: [],
      };
      S.workers.set(w.id, w);
      S.order.push(w.id);
      const parent = w.parent && S.workers.get(w.parent);
      const role = hire ? `${esc(hire.title || 'saved worker')} <span class="star" title="Saved worker">★</span>` : esc(w.type);
      logEntry('hire', `${avatarHtml(w)}<div class="line"><b>${parent ? esc(parent.name) + ' hired' : hire ? 'Rehired' : 'Hired'} ${esc(w.name)}</b> <span class="muted">· ${role}</span><span class="sub">${esc(w.description)}</span></div>`, () => selectWorker(w.id));
      scene.spawn({ id: w.id, name: w.name, color: w.color, morph: w.morph, hat: w.hat, hire: w.hire, type: w.type, description: w.description, parentWorker: w.parent });
      if (!w.parent) S.foreman.items.push({ kind: 'hire', workerId: w.id, t: ev.t });
      ticker(`${hire ? 'Rehired' : 'Hired'} ${w.name}: ${w.description}`, w.color);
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
      if (ev.activity) w.activity = ev.activity;
      if (ev.tokens != null) w.tokens = ev.tokens;
      if (ev.toolUses != null) w.toolUses = ev.toolUses;
      break;
    }
    case 'worker.usage': {
      const w = S.workers.get(ev.workerId);
      if (w) { w.usage.push(ev); if (ev.model && !w.model) w.model = ev.model; }
      break;
    }
    case 'worker.tool': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      st.tools++;
      st.byStation[ev.station] = (st.byStation[ev.station] || 0) + 1;
      w.byStation[ev.station] = (w.byStation[ev.station] || 0) + 1;
      w.tools.push({ kind: 'tool', id: ev.toolId, name: ev.name, summary: ev.summary, station: ev.station, input: ev.input, status: 'running', t: ev.t });
      w.activity = ev.summary;
      scene.tool(w.id, ev);
      ticker(`${w.name} · ${ev.summary}`, w.color);
      stationCue(ev.station);
      break;
    }
    case 'worker.toolResult': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      const t = w.tools.find((x) => x.id === ev.toolId);
      if (t) { t.status = ev.isError ? 'error' : 'ok'; t.preview = ev.preview; t.endT = ev.t; }
      scene.toolResult(w.id, ev.toolId, ev.isError);
      if (ev.isError) cue('error');
      break;
    }
    case 'worker.thinking':
      scene.thinking(ev.workerId);
      break;
    case 'worker.text': {
      const w = S.workers.get(ev.workerId);
      if (!w) break;
      w.tools.push({ kind: 'note', text: ev.text, t: ev.t });
      scene.text(w.id, ev.text);
      break;
    }
    case 'worker.done': {
      const w = S.workers.get(ev.workerId);
      if (!w || w.endT != null) break;
      w.status = ev.status || 'completed';
      w.endT = ev.t;
      if (ev.summary) w.summary = ev.summary;
      if (ev.tokens != null) w.tokens = ev.tokens;
      if (ev.toolUses != null) w.toolUses = ev.toolUses;
      w.activity = w.status === 'completed' ? 'Report delivered' : `Ended: ${w.status}`;
      for (const t of w.tools) if (t.status === 'running') t.status = 'ok';
      logEntry('ret', `${avatarHtml(w)}<div class="line"><b>${esc(w.name)} ${w.status === 'completed' ? 'delivered a report' : 'stopped (' + esc(w.status) + ')'}</b><span class="sub">${esc(firstLine(w.summary) || w.description)}</span></div>`, () => selectWorker(w.id));
      scene.done(w.id, w.status);
      ticker(`${w.name} ${w.status === 'completed' ? 'finished' : w.status}`, w.color);
      cue(w.status === 'completed' ? 'report' : 'error');
      break;
    }
    case 'worker.handback': {
      const w = S.workers.get(ev.workerId);
      if (w) w.report = ev.report;
      break;
    }
    case 'job.rate':
      S.rate = ev;
      break;
    case 'job.result': {
      endThinking();
      st.cost = ev.costUsd;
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
      S.finalText = stripSaves(ev.result) || S.finalText;
      const denied = ev.permissionDenials && ev.permissionDenials.length ? `<span>blocked: ${esc([...new Set(ev.permissionDenials)].join(', '))}</span>` : '';
      const title = ev.limitHit ? 'Usage limit hit' : ev.isError ? 'Turn ended with an error' : 'Answer';
      const resText = stripSaves(ev.result);
      const showCost = ev.costUsd != null && !S.meta?.demo;
      const metaRow = `<div class="result-meta"><span>${fmtDur(ev.durationMs)}</span><span>${ev.numTurns ?? '?'} turns</span><span>${S.order.length} workers</span><span>${st.tools} tool calls</span>${showCost ? `<span>$${ev.costUsd.toFixed(3)} equiv. so far</span>` : ''}${denied}</div>`;
      const prev = S.lastForeman;
      S.lastForeman = null;
      if (prev && resText && prev.text === resText && prev.el.isConnected) {
        // The foreman's last message is the answer: promote that entry instead of printing the text twice.
        prev.el.classList.add('result');
        if (ev.isError) prev.el.classList.add('bad');
        prev.el.querySelector('.who').textContent = title;
        prev.el.insertAdjacentHTML('beforeend', metaRow);
        const log = $('log');
        if (S.instant || log.scrollHeight - log.scrollTop - log.clientHeight < 120) log.scrollTop = log.scrollHeight;
      } else {
        logEntry('result' + (ev.isError ? ' bad' : ''), `<div class="who">${title}</div><div class="mdx">${md(resText || '(no text)')}</div>${metaRow}`);
      }
      $('btnCopyResult').disabled = !S.finalText;
      scene.result(!ev.isError, ev.limitHit);
      if (ev.isError) cue('error'); else if (!ev.limitHit) { cue('whoosh'); cue('chord'); }
      break;
    }
    case 'crew.saved': {
      const hires = ev.hires || [];
      const f = ev.factory;
      const el = logEntry('saved', `<div class="who">★ Saved to the Hiring hall</div>
        ${f ? `<div class="sv-f"><span>${esc(f.icon || '🏭')}</span><b>${esc(f.name)}</b><span class="muted">factory · ${f.crew} workers</span></div>` : ''}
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
      logEntry('sys pause', `⏸ Paused for the usage limit. The crew picks this back up automatically at <b>${fmtClock(ev.resumeAt)}</b>.`);
      break;
    case 'job.closing':
      logSys(ev.reason === 'idle' ? 'No new orders for a while, so the foreman clocked out. Use "Continue this session" to pick it back up.' : 'Clocking out after this turn…');
      break;
    case 'job.stderr':
      if (/error|fail|denied|not found|invalid/i.test(ev.text)) logEntry('err', esc(ev.text.slice(0, 600)));
      break;
    case 'job.end':
      endThinking();
      S.ended = true;
      st.endAt = Date.now();
      if (S.meta) S.meta.status = ev.status;
      if (ev.status === 'failed' && ev.error) logEntry('err', esc(ev.error));
      if (ev.status === 'stopped') logSys('Shift stopped by you.');
      if (ev.status === 'interrupted') logSys('Shift was interrupted.');
      if (ev.status === 'done') logSys('Shift closed.');
      scene.end(ev.status);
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
function logEntry(cls, html, onClick) {
  const el = document.createElement('div');
  el.className = 'entry ' + cls;
  el.innerHTML = html;
  if (onClick) el.addEventListener('click', onClick);
  const log = $('log');
  const stick = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.appendChild(el);
  if (el.querySelector('canvas.av')) paintAvatars(el);
  if (stick || S.instant) log.scrollTop = log.scrollHeight;
  return el;
}
function logSys(text) { return logEntry('sys', esc(text)); }
function addChip(ev) {
  if (!S.chipRow) S.chipRow = logEntry('sys', '<div class="chip-row"></div>').firstChild;
  const c = document.createElement('span');
  c.className = 'chip';
  c.innerHTML = `<span class="tn">${esc(ev.name.replace(/^mcp__/, ''))}</span>${esc(ev.summary.length > 46 ? ev.summary.slice(0, 45) + '…' : ev.summary)}`;
  c.title = JSON.stringify(ev.input || {}, null, 1).slice(0, 800);
  S.chipRow.appendChild(c);
  S.toolChips.set(ev.toolId, c);
  const log = $('log');
  log.scrollTop = log.scrollHeight;
}
function flash(el) { el.animate([{ boxShadow: '0 0 0 3px var(--gold)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 700 }); }

// ---------- ticker ----------
function ticker(text, color) {
  if (S.instant) return;
  const t = $('ticker');
  const el = document.createElement('div');
  el.className = 'tick';
  el.innerHTML = `<i style="background:${color}"></i>${esc(text)}`;
  t.prepend(el);
  while (t.children.length > 4) t.lastChild.remove();
  setTimeout(() => el.classList.add('fade'), 5200);
  setTimeout(() => el.remove(), 6000);
}

// ---------- tooltip ----------
function showTooltip(id, x, y) {
  const tt = $('tooltip');
  if (!id) { tt.classList.add('hidden'); return; }
  if (id === 'foreman') {
    tt.innerHTML = `<b>Foreman</b><span class="muted">The main agent. Plans the order, hires workers, writes the final answer. Click to open his panel.</span>`;
  } else {
    const w = S.workers.get(id);
    if (!w) { tt.classList.add('hidden'); return; }
    tt.innerHTML = `<b style="color:${w.color}">${esc(w.name)}</b> <span class="muted" style="display:inline">· ${esc(w.hire ? w.title || w.type : w.type)}</span><span class="muted">${esc(w.description)}</span><div style="margin-top:4px;font-family:var(--mono);font-size:11.5px">${esc(w.activity || '')}</div>`;
  }
  tt.classList.remove('hidden');
  const fw = $('floor').clientWidth;
  tt.style.left = Math.min(x + 16, fw - 290) + 'px';
  tt.style.top = y + 16 + 'px';
}

// ---------- panels (throttled) ----------
let dirty = false;
function markDirty() {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => { dirty = false; renderPanels(); });
}

function renderPanels() {
  const working = S.order.filter((id) => S.workers.get(id).status === 'working').length;
  $('stWorkers').textContent = S.order.length ? `${working}/${S.order.length}` : '0';
  const st = S.stats || freshStats();
  $('stTools').textContent = fmtNum(st.tools);
  $('stTokens').textContent = fmtNum(st.tokensOut + sumWorkerTokens());
  const live = S.meta && !S.ended && S.meta.status === 'running';
  if (S.meta?.demo) $('stCost').textContent = 'demo';
  else if (st.cost != null && !live) $('stCost').textContent = '$' + st.cost.toFixed(2);
  else if (S.meta) { const est = Math.max(st.cost || 0, liveCostEstimate()); $('stCost').textContent = est ? '≈$' + est.toFixed(2) : '…'; }
  else $('stCost').textContent = '$0.00';
  if (S.rate && S.rate.fiveHour != null) {
    $('stLimit').textContent = Math.round(S.rate.fiveHour * 100) + '%';
    $('stLimitBar').style.width = Math.round(S.rate.fiveHour * 100) + '%';
  }
  renderStatus();
  const total = Object.values(st.byStation).reduce((a, b) => a + b, 0);
  setHTML($('stationBar'), total ? Object.entries(st.byStation).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<i style="width:${(v / total) * 100}%;background:${(STATIONS[k] || STATIONS.switchboard).tint}" title="${esc((STATIONS[k] || STATIONS.switchboard).label)}: ${v}"></i>`).join('') : '');
  sound.setBusy(working, S.mode === 'replay' ? !!S.replay?.playing : !!S.meta && !S.ended);
  const done = S.order.length - working;
  $('crewCount').textContent = S.order.length ? `${working} on the floor · ${done} clocked out` : 'Nobody hired yet';
  renderRoster(working, st);
  if (S.selected) renderDetail();
  const n = [...S.live].length;
  document.title = (n ? `● ${n} live · ` : '') + 'Claude Factory';
  $('empty').classList.toggle('hidden', !!S.meta);
  renderLiveTabs();
}

// Write innerHTML only when it changed. The panels re-render on every event and once a second, and most of
// those passes change nothing; rebuilding the DOM anyway was the main cost on the frame rate.
const lastHTML = new WeakMap();
function setHTML(el, html) {
  if (lastHTML.get(el) === html) return false;
  lastHTML.set(el, html);
  el.innerHTML = html;
  return true;
}

// The roster keeps one element per worker. A card's head (portrait, name, status) and body (task, activity,
// tool strip, numbers) are rebuilt only when their own HTML changes, the clock is a text node of its own, and
// cards are moved only when the order changes.
const rosterCards = new Map(); // worker id -> { el, head, body, time, cls }
function renderRoster(working, st) {
  const roster = $('roster');
  if (!S.order.length) {
    for (const c of rosterCards.values()) c.el.remove();
    rosterCards.clear();
    setHTML(roster, `<div class="none">${S.meta ? 'The foreman has not hired anyone yet.<br>Small orders get handled solo.' : 'Workers show up here when the foreman hires them.'}</div>`);
    return;
  }
  if (!rosterCards.size) setHTML(roster, '');
  for (const [id, c] of rosterCards) if (!S.workers.has(id)) { c.el.remove(); rosterCards.delete(id); }
  const showCost = !S.meta?.demo;
  const rank = (id) => (S.workers.get(id).status === 'working' ? 0 : 1);
  const sorted = [...S.order].sort((a, b) => rank(a) - rank(b) || (rank(a) ? (S.workers.get(b).endT ?? 0) - (S.workers.get(a).endT ?? 0) : 0));
  let prev = null;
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
    }
    const cls = `wcard ${w.status !== 'working' ? 'done' : ''} ${S.selected === id ? 'sel' : ''} ${w.hire ? 'hire' : ''}`;
    if (c.cls !== cls) { c.el.className = cls; c.cls = cls; }
    const head = `<div class="row1"><canvas class="av" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas><div class="who"><div class="nm">${esc(w.name)}${w.hire ? ' <span class="star" title="Saved worker">★</span>' : ''}</div><div class="ty">${esc(w.hire ? w.title || w.type : w.type)}${w.background ? ' · background' : ''}${w.parent ? ' · sub-hire' : ''}</div></div><span class="st ${esc(w.status)}">${w.status === 'working' ? 'working' : w.status === 'completed' ? 'done' : esc(w.status)}</span></div>`;
    if (setHTML(c.headEl, head)) paintAvatars(c.headEl);
    const tools = w.tools.filter((t) => t.kind === 'tool');
    const mini = tools.slice(-24).map((t) => `<i style="flex:1;background:${(STATIONS[t.station] || STATIONS.switchboard).tint};opacity:${t.status === 'error' ? 0.35 : 0.9}"></i>`).join('');
    const cost = showCost && w.usage.length ? workerCost(w) : null;
    const body = `<div class="task">${esc(w.description)}</div>
        <div class="now">${esc(w.activity || '')}</div>
        ${mini ? `<div class="mini">${mini}</div>` : ''}
        <div class="meta"><span>${tools.length} tools</span><span>${w.tokens ? fmtNum(w.tokens) + ' tok' : ''}</span>${cost != null ? `<span title="Estimated share of the shift cost">${S.ended || st.cost != null ? '' : '≈'}$${cost.toFixed(cost < 0.1 ? 3 : 2)}</span>` : ''}<span class="el"></span></div>`;
    if (setHTML(c.bodyEl, body)) { c.timeEl = c.bodyEl.querySelector('.el'); c.time = null; }
    const time = elapsed(w);
    if (c.time !== time && c.timeEl) { c.timeEl.textContent = time; c.time = time; }
    const want = prev ? prev.nextSibling : roster.firstChild;
    if (want !== c.el) roster.insertBefore(c.el, want);
    prev = c.el;
  }
}

// Crew pictures are renders of the 3D model (axo3d.js); the 2D drawing is the fallback without WebGL.
function portrait(c, morph, hat, o = {}) {
  if (renderPortrait(c, morph, hat || 'hardhat', o)) return;
  drawAxoPreview(c, morph, hat || 'hardhat', o.mode === 'head' ? { zoom: 1.45 } : { zoom: 1, wave: o.wave });
}
function paintAvatars(root) {
  for (const c of root.querySelectorAll('canvas.av')) {
    if (c.dataset.painted === c.dataset.morph + '|' + c.dataset.hat) continue;
    portrait(c, c.dataset.morph, c.dataset.hat, { mode: 'head' });
    c.dataset.painted = c.dataset.morph + '|' + c.dataset.hat;
  }
}
const hatOf = (w) => w.hat || HAT_OF_TYPE[w.type] || 'hardhat';
const avatarHtml = (w) => `<canvas class="av log" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas>`;

function renderStatus() {
  const pill = $('statusPill');
  let cls = 'idle', text = 'Floor is quiet';
  const m = S.meta;
  if (S.mode === 'replay') { cls = 'replaying'; text = 'Replay'; }
  else if (m && !S.ended) {
    if (S.paused) { cls = 'paused'; text = `Paused until ${fmtClock(S.paused)}`; }
    else if (m.status === 'waiting') { cls = 'waiting'; text = 'Waiting for orders'; }
    else { cls = 'running'; text = m.demo ? 'Demo shift running' : 'Shift running'; }
  } else if (m && S.ended) {
    const s = m.status;
    cls = s === 'done' ? 'done' : s;
    text = s === 'done' ? 'Shift complete' : s === 'stopped' ? 'Shift stopped' : s === 'interrupted' ? 'Interrupted' : 'Shift failed';
  }
  pill.className = 'pill ' + cls;
  pill.querySelector('b').textContent = text;
  $('shiftTitle').textContent = m ? m.prompt.replace(/\s+/g, ' ') : '';
  const open = S.mode === 'live' && m && !S.ended;
  const realOpen = open && !m.demo;
  $('btnStop').classList.toggle('hidden', !open);
  $('btnEnd').classList.toggle('hidden', !realOpen);
  $('btnNew').classList.toggle('hidden', !realOpen);
  $('btnDemo').classList.toggle('hidden', !!open);
  $('btnSend').textContent = S.armedDemo ? 'Run demo' : realOpen ? 'Send' : 'Start shift';
  $('btnSend').disabled = false;
  $('setupBox').classList.toggle('collapsed', !!realOpen);
  $('liveHint').classList.toggle('hidden', !realOpen);
  if (realOpen) $('liveHint').innerHTML = `Messages go straight to the running foreman${m.status === 'running' ? ' (it reads them when the current turn ends)' : ''}. <b>New shift</b> starts a separate one alongside it.`;
  const canResume = S.mode !== 'replay' && m && S.ended && !m.demo && m.sessionId;
  $('resumeRow').classList.toggle('hidden', !canResume);
  if (canResume) $('resumeHint').textContent = `(${shortPath(m.cwd)})`;
  const ms = S.mode === 'replay' ? S.replay?.head || 0 : st().durationMs != null && S.ended ? st().durationMs : m ? (S.ended ? (st().endAt || Date.now()) : Date.now()) - st().startAt : 0;
  $('stTime').textContent = fmtDur(ms);
}
const st = () => S.stats || freshStats();
setInterval(() => { if (S.meta && !S.ended && S.mode === 'live') { renderStatus(); markDirty(); } }, 1000);

function renderLiveTabs() {
  const box = $('liveTabs');
  const ids = [...S.live];
  if (!ids.length || (ids.length === 1 && ids[0] === S.viewing && S.mode === 'live')) { setHTML(box, ''); return; }
  setHTML(box, '<span class="lt-h">Live shifts</span>' + ids.map((id) => {
    const j = S.jobs.find((x) => x.id === id) || { title: id };
    const on = id === S.viewing && S.mode === 'live';
    return `<button class="lt ${on ? 'on' : ''}" data-id="${esc(id)}" title="${esc(j.title)}"><i class="${esc(j.status || 'running')}"></i>${esc(clip(j.title || 'shift', 28))}</button>`;
  }).join(''));
}
$('liveTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-id]');
  if (!b || (b.dataset.id === S.viewing && S.mode === 'live')) return;
  exitReplay(true);
  attachLive(b.dataset.id);
});

function sumWorkerTokens() { let n = 0; for (const w of S.workers.values()) n += w.tokens || 0; return n; }
function elapsed(w) {
  if (S.mode === 'replay') { const end = w.endT ?? S.replay?.head ?? w.startT; return fmtDur(end - w.startT); }
  const end = w.endT ?? (Date.now() - st().startAt);
  return fmtDur(end - w.startT);
}

// ---------- worker detail ----------
function selectWorker(id) {
  S.selected = id;
  scene.selected = id;
  if (id) scene.focusOn(id); else scene.followMode = false;
  $('detail').classList.toggle('hidden', !id);
  markDirty();
}

// Activity list shared by the worker panel and the foreman panel. Items: tool calls, notes, and (foreman) hires.
function timelineHtml(items, openIds) {
  return items.map((t, i) => {
    if (t.kind === 'note') return `<div class="tl note">“${esc(t.text.slice(0, 240))}${t.text.length > 240 ? '…' : ''}”</div>`;
    if (t.kind === 'hire') {
      const h = S.workers.get(t.workerId);
      return h ? `<div class="tl" data-w="${esc(h.id)}" style="cursor:pointer"><summary><i class="dot" style="background:${h.color}"></i><span class="nm">Hired</span><span class="sm">${esc(h.name)} · ${esc(h.description)}</span></summary></div>` : '';
    }
    const stc = (STATIONS[t.station] || STATIONS.switchboard);
    const stIcon = t.status === 'ok' ? '<span class="ok">✓</span>' : t.status === 'error' ? '<span class="bad">✕</span>' : '<span class="run">…</span>';
    return `<details class="tl" data-k="${i}" ${openIds.has(String(i)) ? 'open' : ''}><summary><i class="dot" style="background:${stc.tint}"></i><span class="nm">${esc(t.name.replace(/^mcp__/, ''))}</span><span class="sm">${esc(t.summary)}</span>${stIcon}</summary>
      <pre>${esc(JSON.stringify(t.input || {}, null, 1))}</pre>${t.preview ? `<pre>${esc(t.preview)}</pre>` : ''}</details>`;
  }).join('');
}

function renderDetail() {
  const box = $('detail');
  const openIds = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.k));
  const scrollTop = box.querySelector('.dbody')?.scrollTop || 0;
  let changed;
  if (S.selected === 'foreman') changed = renderForemanDetail(box, openIds);
  else {
    const w = S.workers.get(S.selected);
    if (!w) { box.classList.add('hidden'); return; }
    changed = renderWorkerDetail(box, w, openIds);
  }
  if (!changed) return; // same HTML as last time: leave the panel (and its open rows and scroll) alone
  box.querySelector('#detailClose').onclick = () => selectWorker(null);
  paintAvatars(box);
  box.querySelector('.dbody').scrollTop = scrollTop;
}

function renderWorkerDetail(box, w, openIds) {
  const tools = w.tools.filter((t) => t.kind === 'tool');
  const tl = timelineHtml(w.tools, openIds);
  const report = w.report || w.summary;
  const cost = !S.meta?.demo && w.usage.length ? workerCost(w) : null;
  const html = `
    <div class="dh"><canvas class="av big" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas>
      <div style="flex:1;min-width:0"><h2>${esc(w.name)}${w.hire ? ' <span class="star">★</span>' : ''}</h2><span class="muted">${esc(w.hire ? (w.title || w.type) + ' · saved worker' : w.type)} · ${w.status === 'working' ? 'on the floor' : w.status === 'completed' ? 'clocked out' : esc(w.status)}</span></div>
      <button class="icon" id="detailClose" title="Close (Esc)">✕</button></div>
    <div class="dbody">
      <div class="kv"><div><span>Tools</span><b>${tools.length}</b></div><div><span>Tokens</span><b>${w.tokens ? fmtNum(w.tokens) : '…'}</b></div><div><span>Cost</span><b>${cost != null ? '$' + cost.toFixed(3) : '–'}</b></div><div><span>Time</span><b>${elapsed(w)}</b></div></div>
      <div class="sec"><h4>Job ticket</h4><div class="ticket"><b style="color:var(--text)">${esc(w.description)}</b>\n\n${esc(w.prompt || '')}</div></div>
      <div class="sec"><h4>Activity</h4><div class="timeline">${tl || '<div class="muted tiny">Nothing yet. Walking in from the lobby.</div>'}</div></div>
      ${report ? `<div class="sec"><h4>Report</h4><div class="report mdx">${md(report)}</div></div>` : ''}
      ${!w.hire && !S.meta?.demo ? `<div class="sec"><button class="ghost small" id="btnSaveHire">★ Save ${esc(w.name)} as a rehire</button></div>` : ''}
    </div>`;
  if (!setHTML(box, html)) return false;
  const sv = box.querySelector('#btnSaveHire');
  if (sv) sv.onclick = () => openHall('crew', { draft: { name: w.name, title: w.description, color: w.morph, hat: w.hat || 'hardhat', when: w.description, style: w.prompt ? w.prompt.slice(0, 1500) : '' } });
  return true;
}

// The foreman's own panel: what the main agent did, who he hired and his latest answer.
function foremanSummary() {
  const f = S.foreman, stt = st();
  const tools = f.items.filter((t) => t.kind === 'tool');
  const hired = S.order.map((id) => S.workers.get(id)).filter((w) => !w.parent);
  const tokens = stt.foremanUsage.reduce((a, u) => a + (u.output || 0), 0);
  let cost = null, share = null;
  if (!S.meta?.demo && stt.foremanUsage.length) {
    cost = stt.foremanUsage.reduce((a, u) => a + usageCost(u, stt.factor), 0);
    const total = liveCostEstimate();
    share = total > 0 ? cost / total : null;
  }
  const m = S.meta;
  const status = !m ? 'no shift yet' : S.ended ? 'clocked out' : S.paused ? 'paused for the usage limit' : m.status === 'waiting' ? 'waiting for orders' : 'running the shift';
  return { model: f.model || m?.model || '', turns: f.numTurns ?? f.orders, tools, hired, tokens, cost, share, status, answer: S.finalText };
}
function renderForemanDetail(box, openIds) {
  const f = foremanSummary();
  const tl = timelineHtml(S.foreman.items, openIds);
  const costText = f.cost == null ? '–' : `$${f.cost.toFixed(f.cost < 0.1 ? 3 : 2)}${f.share != null ? ' · ' + Math.round(f.share * 100) + '%' : ''}`;
  const html = `
    <div class="dh"><canvas class="av big" data-morph="gold" data-hat="crown"></canvas>
      <div style="flex:1;min-width:0"><h2>Foreman</h2><span class="muted">Main agent${f.model ? ' · ' + esc(f.model) : ''} · ${esc(f.status)}</span></div>
      <button class="icon" id="detailClose" title="Close (Esc)">✕</button></div>
    <div class="dbody">
      <div class="kv"><div><span>Turns</span><b>${f.turns || 0}</b></div><div><span>Tools</span><b>${f.tools.length}</b></div><div><span>Tokens</span><b>${f.tokens ? fmtNum(f.tokens) : '…'}</b></div><div title="His own share of the shift cost; the rest went to the crew"><span>Cost share</span><b>${costText}</b></div></div>
      <div class="sec"><h4>Hired ${f.hired.length ? f.hired.length + (f.hired.length === 1 ? ' worker' : ' workers') : ''}</h4>${f.hired.length ? `<div class="sv-row">${f.hired.map((w) => `<div class="sv-h" data-w="${esc(w.id)}" style="cursor:pointer" title="Open ${esc(w.name)}"><canvas class="av" data-morph="${esc(w.morph)}" data-hat="${esc(hatOf(w))}"></canvas><span><b>${esc(w.name)}</b><small>${esc(w.status === 'working' ? w.description : w.status === 'completed' ? 'done · ' + w.description : w.status + ' · ' + w.description)}</small></span></div>`).join('')}</div>` : '<div class="muted tiny">Nobody yet. Small orders get handled solo.</div>'}</div>
      <div class="sec"><h4>Activity</h4><div class="timeline">${tl || '<div class="muted tiny">Nothing yet. He is waiting for an order.</div>'}</div></div>
      ${f.answer ? `<div class="sec"><h4>Latest answer</h4><div class="report mdx">${md(f.answer)}</div></div>` : ''}
    </div>`;
  if (!setHTML(box, html)) return false;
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
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function onJobs(msg) {
  S.jobs = msg.jobs;
  S.live = new Set(msg.live);
  S.schedule = msg.schedule || [];
  renderShifts();
  markDirty();
}
let helloSeen = false;
function connect() {
  const es = new EventSource('/api/stream');
  es.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.type === 'hello' || msg.type === 'jobs') onJobs(msg);
    // A second hello means the stream dropped and came back, so events may have been missed.
    if (msg.type === 'hello') { if (helloSeen) resync().catch((e) => console.warn('resync failed:', e)); helloSeen = true; }
    if (msg.type === 'crew') { S.crew = msg.crew; renderProfiles(); if (!$('hall').classList.contains('hidden') && !hall.dirty) renderHall(); }
    if (msg.type === 'event') onLiveEvent(msg.event);
  };
  es.onerror = () => { /* EventSource retries on its own */ };
}

function onLiveEvent(ev) {
  if (ev.kind === 'job.created') {
    S.live.add(ev.job);
    const busyElsewhere = S.mode === 'replay' || (S.mode === 'live' && S.meta && !S.ended && S.viewing !== ev.job && !S.mine.has(ev.job));
    if (!busyElsewhere) {
      S.viewing = ev.job;
      S.mode = 'live';
      S.lastSeq = 0;
      S.initLogged = false;
      resetView();
    } else {
      ticker(`New shift started: ${ev.prompt.slice(0, 60)}`, '#e2bd6a');
    }
  }
  if (ev.kind === 'job.end') S.live.delete(ev.job);
  if (S.mode !== 'live' || ev.job !== S.viewing) { markDirty(); return; }
  if (S.attaching) { S.pending.push(ev); return; }
  if (ev.seq <= (S.lastSeq || 0)) return;
  S.lastSeq = ev.seq;
  apply(ev);
}

// Open a running shift (e.g. after refresh): fast-forward its history, then follow live.
async function attachLive(id) {
  S.viewing = id; S.mode = 'live'; S.lastSeq = 0; S.initLogged = false;
  const hold = holdLive();
  resetView();
  try {
    const { events } = await api(`/api/jobs/${id}/events`);
    if (!hold.mine()) return; // a newer attach took over while this one was loading
    fastApply(events);
    S.lastSeq = events.length ? events[events.length - 1].seq : 0;
    S.stats.startAt = Date.now() - (events.length ? events[events.length - 1].t : 0);
  } finally {
    hold.release();
  }
}
// While history loads, live events for the viewed shift are parked in S.pending. Only the newest holder may
// release them, so an attach and a resync that overlap cannot switch each other off.
function holdLive() {
  const token = (S.attachToken = {});
  S.attaching = true; S.pending = [];
  const mine = () => S.attachToken === token;
  return {
    mine,
    release() {
      if (!mine()) return;
      S.attaching = false;
      for (const ev of S.pending.splice(0)) if (ev.job === S.viewing && ev.seq > (S.lastSeq || 0)) { S.lastSeq = ev.seq; apply(ev); }
    },
  };
}

// The event stream reconnected (the laptop slept, the network blinked, or the server restarted).
// Catch up on what the viewed shift did in the meantime, or close it out if it is no longer running.
const RESYNC_REPLAY_MAX = 80; // more missed events than this and the floor jumps to the current state
async function resync() {
  const id = S.viewing;
  if (S.mode !== 'live' || !id || !S.meta || S.ended || S.attaching) return;
  if (S.live.has(id)) {
    const hold = holdLive();
    let missed = [];
    try {
      const { events } = await api(`/api/jobs/${id}/events`);
      if (!hold.mine() || S.viewing !== id || S.mode !== 'live') return;
      missed = events.filter((e) => e.seq > (S.lastSeq || 0));
      if (missed.length && missed.length <= RESYNC_REPLAY_MAX) {
        for (const ev of missed) { S.lastSeq = ev.seq; apply(ev); }
        missed = [];
      }
    } finally {
      hold.release();
    }
    if (missed.length) await attachLive(id);
    return;
  }
  // Not running any more. Its saved history has the real ending unless the server died mid-shift.
  try { await attachLive(id); } catch { /* history is gone; close out what is on screen */ }
  if (S.viewing !== id || S.mode !== 'live' || S.ended) return;
  const last = Date.now() - S.stats.startAt;
  for (const wid of S.order) if (S.workers.get(wid).status === 'working') apply({ kind: 'worker.done', workerId: wid, status: 'interrupted', summary: '', t: last });
  const job = S.jobs.find((j) => j.id === id);
  apply({ kind: 'job.end', status: job && !['running', 'waiting'].includes(job.status) ? job.status : 'interrupted' });
}

function fastApply(events) {
  S.instant = true; scene.instant = true;
  for (const ev of events) apply(ev);
  scene.settle();
  S.instant = false; scene.instant = false;
}

// ---------- composer ----------
const opt = {
  cwd: $('optCwd'), model: $('optModel'), mode: $('optMode'), workers: $('optWorkers'), delegate: $('optDelegate'), profile: $('optProfile'),
};
const crewLabel = (v) => (+v >= 33 ? '∞' : String(v));
opt.model.value = store.get('model', '');
opt.mode.value = store.get('mode', 'readonly');
opt.workers.value = store.get('workers', 4);
opt.delegate.checked = store.get('delegate', true);
$('crewVal').textContent = crewLabel(opt.workers.value);
opt.workers.oninput = () => { $('crewVal').textContent = crewLabel(opt.workers.value); store.set('workers', +opt.workers.value); };
opt.model.onchange = () => store.set('model', opt.model.value);
opt.mode.onchange = () => store.set('mode', opt.mode.value);
opt.delegate.onchange = () => store.set('delegate', opt.delegate.checked);
opt.cwd.onchange = () => store.set('cwd', opt.cwd.value);
opt.profile.onchange = () => { store.set('profile', opt.profile.value); applyProfileDefaults(); };

function renderProfiles() {
  if (!S.crew) return;
  const cur = opt.profile.value || store.get('profile', 'auto');
  opt.profile.innerHTML = `<option value="auto">✨ Auto (foreman picks the crew)</option>` + S.crew.profiles.map((p) => `<option value="${esc(p.id)}">${esc(p.icon)} ${esc(p.name)}${p.crew.length ? ` (${p.crew.length} saved)` : ''}</option>`).join('');
  opt.profile.value = S.crew.profiles.some((p) => p.id === cur) ? cur : 'auto';
}
function applyProfileDefaults() {
  const p = S.crew && S.crew.profiles.find((x) => x.id === opt.profile.value);
  if (!p) return;
  opt.mode.value = p.mode; store.set('mode', p.mode);
  if (p.model !== undefined) { opt.model.value = [...opt.model.options].some((o) => o.value === p.model) ? p.model : ''; store.set('model', opt.model.value); }
  if (p.maxWorkers != null) { opt.workers.value = p.maxWorkers === 0 ? 33 : p.maxWorkers; opt.workers.oninput(); }
  if (p.cwd) { opt.cwd.value = p.cwd; store.set('cwd', p.cwd); }
}

$('prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('composer').requestSubmit(); }
});
function liveShiftOpen() { return S.mode === 'live' && S.meta && !S.ended && !S.meta.demo; }
async function startShift(prompt, { forceNew } = {}) {
  if (S.mode === 'replay') exitReplay(true);
  if (!forceNew && liveShiftOpen()) {
    await api(`/api/jobs/${S.viewing}/message`, { method: 'POST', body: JSON.stringify({ text: prompt }) });
    return;
  }
  const resume = !forceNew && !$('resumeRow').classList.contains('hidden') && $('optResume').checked && S.meta?.sessionId;
  const w = +opt.workers.value;
  const body = {
    prompt, model: opt.model.value, mode: opt.mode.value, maxWorkers: w >= 33 ? 0 : w, delegate: opt.delegate.checked, profileId: opt.profile.value,
    cwd: resume ? S.meta.cwd : opt.cwd.value.trim() || S.defaultCwd,
    resumeSessionId: resume ? S.meta.sessionId : undefined,
  };
  if (forceNew) { S.mode = 'idle'; S.meta = null; S.ended = true; }
  const { job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify(body) });
  S.mine.add(job.id);
  if (forceNew || S.viewing !== job.id) { exitReplay(true); await attachLive(job.id); }
}
$('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); return; }
  if (S.armedDemo && S.armedDemo.prompt === prompt) { await startDemo(); return; } // a reloaded demo never becomes a real shift
  $('btnSend').disabled = true;
  try {
    await startShift(prompt);
    $('prompt').value = '';
    $('optResume').checked = false;
  } catch (err) {
    logEntry('err', esc(err.message));
  } finally {
    $('btnSend').disabled = false;
    renderStatus();
  }
});
$('btnNew').onclick = async () => {
  const prompt = $('prompt').value.trim();
  if (!prompt) { $('prompt').focus(); $('prompt').placeholder = 'Write the order for the new shift, then press New shift'; return; }
  try { await startShift(prompt, { forceNew: true }); $('prompt').value = ''; } catch (err) { logEntry('err', esc(err.message)); }
};
// ?seed=123 in the address bar makes every demo started from this tab repeatable.
const urlSeed = new URLSearchParams(location.search).get('seed');
async function startDemo(o = {}) {
  if (S.mode === 'replay') exitReplay(true);
  const prompt = $('prompt').value.trim();
  const armed = S.armedDemo && S.armedDemo.prompt === prompt ? S.armedDemo : null;
  const seed = o.seed ?? armed?.seed ?? urlSeed ?? undefined;
  try {
    const { job } = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ demo: true, prompt: prompt || undefined, profileId: opt.profile.value, seed }) });
    S.mine.add(job.id);
    S.armedDemo = null;
    $('prompt').value = '';
    if (S.viewing !== job.id) await attachLive(job.id);
  } catch (err) { logEntry('err', esc(err.message)); }
  renderStatus();
}
$('btnDemo').onclick = () => startDemo();
$('btnDemo2').onclick = () => startDemo();
// "Run again" from the shift log: put that shift's order and settings back in the composer. Nothing is sent.
// A demo stays a demo: the send button becomes "Run demo" until the text is changed.
function runAgain(j) {
  closeShifts();
  const p = $('prompt');
  p.value = j.prompt || j.title || '';
  if (j.demo) {
    S.armedDemo = { prompt: p.value.trim(), seed: j.seed };
    ticker('Demo order loaded. Press Run demo to play it again. No tokens used.', '#e2bd6a');
  } else {
    S.armedDemo = null;
    const has = (sel, v) => [...sel.options].some((x) => x.value === v);
    opt.profile.value = has(opt.profile, j.profileId) ? j.profileId : 'auto'; store.set('profile', opt.profile.value);
    if (has(opt.mode, j.mode)) { opt.mode.value = j.mode; store.set('mode', j.mode); }
    opt.model.value = has(opt.model, j.model || '') ? j.model || '' : ''; store.set('model', opt.model.value);
    if (j.cwd) { opt.cwd.value = j.cwd; store.set('cwd', j.cwd); }
    if (j.maxWorkers != null) { opt.workers.value = j.maxWorkers === 0 ? 33 : j.maxWorkers; opt.workers.oninput(); }
    if (j.delegate != null) { opt.delegate.checked = !!j.delegate; store.set('delegate', opt.delegate.checked); }
    ticker(liveShiftOpen() ? 'Order loaded. Send adds it to the open shift; New shift runs it on its own.' : 'Order and settings loaded. Nothing was sent.', '#e2bd6a');
  }
  renderStatus();
  p.focus();
}
$('prompt').addEventListener('input', () => { if (S.armedDemo && $('prompt').value.trim() !== S.armedDemo.prompt) { S.armedDemo = null; renderStatus(); } });
$('btnFocusPrompt').onclick = () => $('prompt').focus();
$('btnStop').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/stop`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnEnd').onclick = async () => { if (S.viewing) await api(`/api/jobs/${S.viewing}/end`, { method: 'POST' }).catch((e) => logEntry('err', esc(e.message))); };
$('btnCopyResult').onclick = async () => {
  try { await navigator.clipboard.writeText(S.finalText); $('btnCopyResult').textContent = 'Copied'; setTimeout(() => ($('btnCopyResult').textContent = 'Copy answer'), 1400); } catch { /* clipboard blocked */ }
};

// ---------- shift log + replay ----------
function renderShifts() {
  const list = $('shiftList');
  const sch = $('schedList');
  sch.classList.toggle('hidden', !S.schedule.length);
  sch.innerHTML = S.schedule.map((s) => `<div class="srow sched-row"><div class="tt"><b>⏸ Auto-resume at ${esc(fmtClock(s.at))}</b><span>${esc(s.title || '')} · waiting for the usage limit to reset</span></div><div class="acts"><button class="ghost small" data-s="now" data-id="${esc(s.id)}">Resume now</button><button class="icon" data-s="del" data-id="${esc(s.id)}" title="Cancel">✕</button></div></div>`).join('');
  if (!S.jobs.length) { list.innerHTML = '<div class="muted" style="padding:20px;text-align:center">No shifts yet.</div>'; return; }
  const shown = S.jobs.filter(shiftMatches);
  if (!shown.length) { list.innerHTML = '<div class="muted" style="padding:20px;text-align:center">No shifts match. Clear the search or pick All.</div>'; return; }
  list.innerHTML = shown.map((j) => {
    const live = S.live.has(j.id);
    const when = new Date(j.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
    return `<div class="srow"><div class="tt"><b>${esc(j.title || '(empty)')}${j.demo ? '<span class="tag">demo</span>' : ''}${live ? `<span class="tag" style="color:var(--gold)">${j.status === 'waiting' ? 'open' : 'live'}</span>` : ''}${j.profileName && j.profileId !== 'general' ? `<span class="tag">${esc(j.profileName)}</span>` : ''}</b>
      <span>${when} · ${esc(j.status)} · ${j.workers || 0} workers · ${j.tools || 0} tools${j.turns > 1 ? ` · ${j.turns} turns` : ''}${j.durationMs ? ' · ' + fmtDur(j.durationMs) : ''}${j.costUsd ? ' · $' + j.costUsd.toFixed(2) : ''}${j.cwd && j.cwd !== 'demo' ? ' · ' + esc(shortPath(j.cwd)) : ''}</span></div>
      <div class="acts">${live ? `<button class="primary small" data-a="watch" data-id="${j.id}">Watch</button>` : `<button class="primary small" data-a="replay" data-id="${j.id}">Replay</button><button class="ghost small" data-a="open" data-id="${j.id}" title="Jump to the end">Open</button>`}
      <button class="ghost small" data-a="again" data-id="${j.id}" title="${j.demo ? 'Load this demo into the terminal' : 'Copy this order, factory, access, model and folder into the terminal. Nothing is sent.'}">Run again</button>
      ${j.demo ? '' : `<a class="ghost small" style="text-decoration:none;border-radius:999px;padding:5px 12px" href="/api/jobs/${j.id}/raw" title="Raw Claude stream (jsonl)">Raw</a>`}
      ${live ? '' : `<button class="icon" data-a="del" data-id="${j.id}" title="Delete">🗑</button>`}</div></div>`;
  }).join('');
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
  const b = e.target.closest('button[data-s]');
  if (!b) return;
  try {
    if (b.dataset.s === 'del') await api(`/api/schedule/${b.dataset.id}`, { method: 'DELETE' });
    else { await api(`/api/schedule/${b.dataset.id}/now`, { method: 'POST' }); closeShifts(); }
  } catch (err) { alertInline(err); }
});
$('shiftList').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-a]');
  if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.a === 'del') { await api(`/api/jobs/${id}`, { method: 'DELETE' }).catch((err) => alertInline(err)); return; }
  if (b.dataset.a === 'again') { const j = S.jobs.find((x) => x.id === id); if (j) runAgain(j); return; }
  closeShifts();
  if (b.dataset.a === 'watch') { exitReplay(true); await attachLive(id); }
  if (b.dataset.a === 'replay') await startReplay(id, false);
  if (b.dataset.a === 'open') await startReplay(id, true);
});
function alertInline(err) { logEntry('err', esc(err.message)); }
function openShifts() { renderShifts(); $('shifts').classList.remove('hidden'); }
function closeShifts() { $('shifts').classList.add('hidden'); }
$('btnShifts').onclick = openShifts;
$('shiftsClose').onclick = closeShifts;
$('shifts').addEventListener('click', (e) => { if (e.target.id === 'shifts') closeShifts(); });

async function startReplay(id, toEnd) {
  const { events } = await api(`/api/jobs/${id}/events`);
  if (!events.length) return;
  S.mode = 'replay';
  S.viewing = id;
  S.initLogged = false;
  S.replay = { events, i: 0, head: 0, dur: events[events.length - 1].t + 1500, playing: !toEnd, speed: S.replay?.speed || 1 };
  resetView();
  $('replay').classList.remove('hidden');
  $('rpDur').textContent = fmtDur(S.replay.dur);
  setReplaySpeed(S.replay.speed);
  if (toEnd) seek(S.replay.dur);
  updateReplayUI();
}
function exitReplay(silent) {
  if (S.mode !== 'replay') return;
  S.replay = { speed: S.replay?.speed || 1 };
  S.mode = 'idle';
  scene.setSpeed(1);
  $('replay').classList.add('hidden');
  if (!silent) {
    resetView();
    S.meta = null;
    const liveId = [...S.live][0];
    if (liveId) attachLive(liveId);
    markDirty();
  }
}
function seek(ms) {
  const R = S.replay;
  resetView();
  S.initLogged = false;
  const upto = R.events.filter((e) => e.t <= ms);
  fastApply(upto);
  R.i = upto.length;
  R.head = ms;
  S.stats.startAt = Date.now() - ms;
  updateReplayUI();
}
function setReplaySpeed(s) {
  S.replay.speed = s;
  scene.setSpeed(s);
  for (const b of $('rpSpeed').children) b.classList.toggle('on', +b.dataset.s === s);
}
function updateReplayUI() {
  const R = S.replay;
  if (!R || !R.events) return;
  $('rpTime').textContent = fmtDur(R.head);
  if (!S.scrubbing) $('rpScrub').value = Math.round((R.head / R.dur) * 1000);
  $('rpPlay').textContent = R.playing ? '❚❚' : '▶';
}
let lastTick = performance.now();
function replayTick(now) {
  const dt = now - lastTick;
  lastTick = now;
  const R = S.replay;
  if (S.mode === 'replay' && R && R.events && R.playing && !S.scrubbing) {
    R.head += dt * R.speed;
    while (R.i < R.events.length && R.events[R.i].t <= R.head) apply(R.events[R.i++]);
    if (R.head >= R.dur) { R.head = R.dur; R.playing = false; }
    updateReplayUI();
  }
  requestAnimationFrame(replayTick);
}
requestAnimationFrame(replayTick);
$('rpPlay').onclick = () => { const R = S.replay; if (!R?.events) return; if (R.head >= R.dur) seek(0); R.playing = !R.playing; updateReplayUI(); markDirty(); };
$('rpSpeed').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setReplaySpeed(+b.dataset.s); });
$('rpScrub').addEventListener('input', () => { S.scrubbing = true; $('rpTime').textContent = fmtDur((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpScrub').addEventListener('change', () => { S.scrubbing = false; seek((+$('rpScrub').value / 1000) * S.replay.dur); });
$('rpClose').onclick = () => exitReplay();

// ---------- Hiring hall ----------
const TOOLSET_LABEL = { read: 'Read files only', research: 'Research (read + web)', edit: 'Research + edit files', all: 'Everything the shift allows' };
const MODEL_LABEL = { '': 'Same as shift', haiku: 'Haiku (fast, cheap)', sonnet: 'Sonnet', opus: 'Opus (smartest)' };
const HAT_LABEL = { hardhat: 'Hard hat', explorer: 'Explorer', beret: 'Beret', antenna: 'Antenna', beanie: 'Beanie', cap: 'Cap', tophat: 'Top hat', chef: 'Chef', visor: 'Visor', bucket: 'Bucket hat', flower: 'Flower crown', party: 'Party hat', none: 'No hat' };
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
  $('hall').classList.remove('hidden');
  renderHall();
}
// Every way out of the Hiring hall (✕, Esc, backdrop) comes through here. Switching tabs and picking another row
// in a list ask confirmDiscard() the same way.
function closeHall() {
  if (hall.dirty && !confirmDiscard('close')) return;
  hall.dirty = false; hall.draft = null; hall.draftProfile = null; hall.warned = false;
  $('hall').classList.add('hidden');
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
function markHallDirty() { hall.dirty = true; hall.warned = false; }
$('btnHall').onclick = () => openHall();
$('hallClose').onclick = closeHall;
$('hall').addEventListener('click', (e) => { if (e.target.id === 'hall') closeHall(); });
$('hallTabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.dataset.t === hall.tab) return;
  if (hall.dirty && !confirmDiscard('tab')) return;
  hall.tab = b.dataset.t; hall.dirty = false; hall.draft = null; hall.draftProfile = null; renderHall();
});

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'w-$1').slice(0, 40) || 'worker'; }
function uniqueId(base, taken) { let id = base.length < 2 ? base + '-1' : base; let n = 2; while (taken.has(id)) id = `${base}-${n++}`; return id; }
function blankHire(seed = {}) {
  const taken = new Set(S.crew.hires.map((h) => h.id));
  const name = seed.name || 'New worker';
  return { id: uniqueId(slugify(seed.title || name), taken), name, title: seed.title || '', color: seed.color || 'pink', hat: seed.hat || 'hardhat', model: seed.model || '', tools: seed.tools || 'research', when: seed.when || '', style: seed.style || '', stats: { shifts: 0, hires: 0 } };
}

async function saveCrew(next) {
  const { crew } = await api('/api/crew', { method: 'PUT', body: JSON.stringify({ crew: next }) });
  S.crew = crew;
  renderProfiles();
  return crew;
}
const clone = (o) => JSON.parse(JSON.stringify(o));

function renderHall() {
  hall.warned = false;
  for (const b of $('hallTabs').children) b.classList.toggle('on', b.dataset.t === hall.tab);
  const body = $('hallBody');
  if (!S.crew) { body.innerHTML = '<div class="muted">Loading…</div>'; return; }
  if (hall.tab === 'factories') renderFactories(body);
  else if (hall.tab === 'crew') renderCrewTab(body);
  else renderSettings(body);
  paintPreviews(body);
}
function paintPreviews(root) {
  for (const c of root.querySelectorAll('canvas.pv')) portrait(c, c.dataset.morph, c.dataset.hat, { mode: c.clientWidth >= 90 ? 'full' : 'head', wave: c.dataset.wave === '1' });
  paintAvatars(root);
}

function renderFactories(body) {
  const C = S.crew;
  if (hall.profileId !== '__new' && (!hall.profileId || !C.profiles.some((p) => p.id === hall.profileId))) hall.profileId = C.profiles.some((p) => p.id === opt.profile.value) ? opt.profile.value : C.profiles[0].id;
  const p = hall.profileId === '__new' ? null : C.profiles.find((x) => x.id === hall.profileId);
  const d = hall.draftProfile && hall.draftProfile.__for === hall.profileId ? hall.draftProfile : (hall.draftProfile = { ...(p ? clone(p) : { id: '', name: 'New factory', icon: '🏭', brief: '', crew: [], onlyCrew: false, mode: 'readonly', model: '', maxWorkers: 6, cwd: '' }), __for: hall.profileId });
  body.innerHTML = `
    <div class="hall-split">
      <div class="hall-list">
        ${C.profiles.map((x) => `<button class="hl-item ${x.id === hall.profileId ? 'on' : ''}" data-p="${esc(x.id)}"><span class="ic">${esc(x.icon)}</span><span><b>${esc(x.name)}</b><small>${x.crew.length ? `${x.crew.length} saved workers` : 'Built-in workers only'}${x.id === opt.profile.value ? ' · in use' : ''}</small></span></button>`).join('')}
        <button class="hl-item add" data-p="__new"><span class="ic">＋</span><span><b>New factory</b><small>e.g. Personal shopping, Research desk</small></span></button>
        <button class="hl-item add ask" data-ask="factory"><span class="ic">✨</span><span><b>Ask the foreman to build one</b><small>Describe the job, it designs the crew</small></span></button>
        <div class="hall-note">With <b>✨ Auto</b> selected in the terminal, every saved worker is on call and the foreman picks the right factory for each order.</div>
      </div>
      <div class="hall-edit">
        <div class="frow"><label class="field" style="width:84px"><span>Icon</span><input id="pfIcon" value="${esc(d.icon)}" maxlength="4"></label><label class="field grow"><span>Factory name</span><input id="pfName" value="${esc(d.name)}" maxlength="40"></label></div>
        <label class="field"><span>What this factory is for <em class="muted">· the foreman reads this before every shift</em></span><textarea id="pfBrief" rows="3" placeholder="e.g. This factory handles my personal shopping. Budget matters. Always include links and final prices.">${esc(d.brief)}</textarea></label>
        <div class="frow">
          <label class="field"><span>Default access</span><select id="pfMode">${['readonly', 'edits', 'full'].map((m) => `<option value="${m}" ${d.mode === m ? 'selected' : ''}>${{ readonly: 'Read only', edits: 'Read + edit files', full: 'Full (commands too)' }[m]}</option>`).join('')}</select></label>
          <label class="field"><span>Default model</span><select id="pfModel">${['', 'opus', 'sonnet', 'haiku'].map((m) => `<option value="${m}" ${d.model === m ? 'selected' : ''}>${m ? m[0].toUpperCase() + m.slice(1) : 'Default'}</option>`).join('')}</select></label>
          <label class="field" style="width:110px"><span>Crew cap</span><input id="pfMax" type="number" min="0" max="64" value="${d.maxWorkers}" title="0 = no cap"></label>
        </div>
        <label class="field"><span>Default folder <em class="muted">· optional</em></span><input id="pfCwd" value="${esc(d.cwd)}" placeholder="${esc(S.defaultCwd)}" spellcheck="false"></label>
        <div class="sec-h"><b>Saved crew on call</b><label class="toggle small"><input type="checkbox" id="pfOnly" ${d.onlyCrew ? 'checked' : ''}><span>Only hire these</span></label></div>
        <div class="crew-pick">
          ${C.hires.length ? C.hires.map((h) => `<label class="cp ${d.crew.includes(h.id) ? 'on' : ''}"><input type="checkbox" data-h="${esc(h.id)}" ${d.crew.includes(h.id) ? 'checked' : ''}><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}</small></span></label>`).join('') : '<div class="muted tiny">No saved workers yet. Make some in the Saved crew tab.</div>'}
        </div>
        <div class="hall-actions">
          ${p && C.profiles.length > 1 ? '<button class="ghost danger-text" id="pfDel">Delete factory</button>' : ''}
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
    d.icon = $('pfIcon').value.trim() || '🏭'; d.name = $('pfName').value.trim(); d.brief = $('pfBrief').value; d.mode = $('pfMode').value; d.model = $('pfModel').value;
    d.maxWorkers = Math.max(0, Math.min(64, +$('pfMax').value || 0)); d.cwd = $('pfCwd').value.trim(); d.onlyCrew = $('pfOnly').checked;
    d.crew = [...body.querySelectorAll('.crew-pick input:checked')].map((i) => i.dataset.h);
  };
  body.querySelectorAll('.crew-pick input').forEach((i) => (i.onchange = () => { i.closest('.cp').classList.toggle('on', i.checked); read(); }));
  for (const id of ['pfIcon', 'pfName', 'pfBrief', 'pfMode', 'pfModel', 'pfMax', 'pfCwd', 'pfOnly']) $(id).addEventListener('input', read);
  $('pfSave').onclick = async () => {
    read();
    if (!d.name) { $('pfMsg').textContent = 'Give it a name'; return; }
    const next = clone(C);
    const { __for, ...clean } = d;
    if (!p) { clean.id = uniqueId(slugify(d.name), new Set(C.profiles.map((x) => x.id))); next.profiles.push(clean); }
    else next.profiles = next.profiles.map((x) => (x.id === p.id ? { ...clean, id: p.id } : x));
    try { await saveCrew(next); hall.profileId = clean.id || p.id; hall.draftProfile = null; hall.dirty = false; renderHall(); flashMsg('Saved'); } catch (e) { $('pfMsg').textContent = e.message; }
  };
  if ($('pfUse')) $('pfUse').onclick = () => { opt.profile.value = p.id; store.set('profile', p.id); applyProfileDefaults(); renderHall(); flashMsg(`${p.name} will run your next shift`); };
  if ($('pfDel')) $('pfDel').onclick = async () => {
    const b = $('pfDel');
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Click again to delete'; return; }
    const next = clone(C);
    next.profiles = next.profiles.filter((x) => x.id !== p.id);
    if (next.active === p.id) next.active = next.profiles[0].id;
    try { await saveCrew(next); hall.profileId = null; hall.draftProfile = null; hall.dirty = false; renderHall(); } catch (e) { $('pfMsg').textContent = e.message; }
  };
}
function askForemanToBuild(kind) {
  hall.dirty = false;
  $('hall').classList.add('hidden');
  const p = $('prompt');
  p.value = kind === 'worker'
    ? 'Build me a reusable worker I can rehire for: '
    : 'Set up a reusable factory with its own saved crew for: ';
  p.focus();
  p.setSelectionRange(p.value.length, p.value.length);
  ticker('Describe the recurring job, then press Start shift. The foreman designs and saves the crew.', '#e2bd6a');
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ask]'); if (b) askForemanToBuild(b.dataset.ask); });

function flashMsg(t) { const m = document.querySelector('.hall-msg'); if (m) { m.textContent = t; m.classList.remove('warn'); m.classList.add('ok'); setTimeout(() => m && (m.textContent = ''), 2200); } }

function renderCrewTab(body) {
  const C = S.crew;
  if (hall.hireId && hall.hireId !== '__new' && !C.hires.some((h) => h.id === hall.hireId)) hall.hireId = null;
  const editing = hall.hireId === '__new' ? hall.draft : hall.hireId ? (hall.draft && hall.draft.__for === hall.hireId ? hall.draft : (hall.draft = { ...clone(C.hires.find((h) => h.id === hall.hireId)), __for: hall.hireId })) : null;
  const inFactories = (id) => C.profiles.filter((p) => p.crew.includes(id)).map((p) => p.icon + ' ' + p.name);
  body.innerHTML = `
    <div class="hall-split">
      <div class="hall-list crew-list">
        ${C.hires.map((h) => `<button class="hl-item ${h.id === hall.hireId ? 'on' : ''}" data-h="${esc(h.id)}"><canvas class="av" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}"></canvas><span><b>${esc(h.name)}</b><small>${esc(h.title || h.id)}${h.stats && h.stats.hires ? ` · hired ${h.stats.hires}×` : ''}</small></span></button>`).join('')}
        <button class="hl-item add" data-h="__new"><span class="ic">＋</span><span><b>New worker</b><small>Give them a name and a style</small></span></button>
        <button class="hl-item add ask" data-ask="worker"><span class="ic">✨</span><span><b>Ask the foreman to build one</b><small>Describe the job, it designs the worker</small></span></button>
      </div>
      <div class="hall-edit">${editing ? hireEditor(editing, inFactories(editing.id)) : crewIntro()}</div>
    </div>`;
  body.querySelectorAll('.hl-item[data-h]').forEach((b) => (b.onclick = () => {
    if (hall.dirty && !confirmDiscard('row')) return;
    hall.warned = false;
    hall.hireId = b.dataset.h;
    hall.draft = b.dataset.h === '__new' ? blankHire() : null;
    hall.dirty = false;
    renderHall();
  }));
  body.querySelectorAll('[data-tpl]').forEach((b) => (b.onclick = () => { if (hall.dirty && !confirmDiscard('row')) return; hall.warned = false; hall.hireId = '__new'; hall.draft = blankHire(TEMPLATES[+b.dataset.tpl]); hall.dirty = false; renderHall(); }));
  if (editing) bindHireEditor(editing);
}
function crewIntro() {
  return `<div class="crew-intro">
    <canvas class="pv" data-morph="blue" data-hat="hardhat" data-zoom="1" data-wave="1" style="width:120px;height:120px"></canvas>
    <h3>Workers for rehire</h3>
    <p>A saved worker keeps their name, look and working style between shifts. Add them to a factory and the foreman rehires them whenever their specialty fits. For example, a personal shopping factory can always send <b>Penny the stingy shopper</b> to find the lowest price.</p>
    <div class="tpl-row">${TEMPLATES.map((t, i) => `<button class="tpl" data-tpl="${i}"><canvas class="pv" data-morph="${t.color}" data-hat="${t.hat}" style="width:44px;height:44px"></canvas><span><b>${esc(t.name)}</b><small>${esc(t.title)}</small></span></button>`).join('')}</div>
  </div>`;
}
function hireEditor(h, factories) {
  const morphs = Object.keys(MORPHS);
  const isNew = hall.hireId === '__new';
  return `
    <div class="hire-top">
      <canvas class="pv" id="hePreview" data-morph="${esc(h.color)}" data-hat="${esc(h.hat)}" data-zoom="1" data-wave="1" style="width:120px;height:120px"></canvas>
      <div class="grow">
        <div class="frow"><label class="field grow"><span>Name</span><input id="heName" value="${esc(h.name)}" maxlength="30"></label><label class="field grow"><span>Role</span><input id="heTitle" value="${esc(h.title)}" maxlength="60" placeholder="e.g. Stingy shopper"></label></div>
        <div class="field"><span>Color</span><div class="swatches">${morphs.map((m) => `<button class="sw ${h.color === m ? 'on' : ''}" data-m="${m}" title="${m}" style="--a:${MORPHS[m].body};--b:${MORPHS[m].gill}"></button>`).join('')}</div></div>
        <div class="field"><span>Hat</span><div class="chips">${Object.entries(HAT_LABEL).map(([k, v]) => `<button class="chipb ${h.hat === k ? 'on' : ''}" data-hat="${k}">${v}</button>`).join('')}</div></div>
      </div>
    </div>
    <label class="field"><span>Hire them for <em class="muted">· the foreman reads this to decide when to rehire</em></span><textarea id="heWhen" rows="2" placeholder="e.g. Finding the lowest real price for something.">${esc(h.when)}</textarea></label>
    <label class="field"><span>Working style <em class="muted">· their personality and rules</em></span><textarea id="heStyle" rows="5" placeholder="e.g. You are extremely frugal. Always check coupon codes and refurbished options. Report the price with shipping and tax.">${esc(h.style)}</textarea></label>
    <div class="frow">
      <label class="field"><span>Tools</span><select id="heTools">${Object.entries(TOOLSET_LABEL).map(([k, v]) => `<option value="${k}" ${h.tools === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field"><span>Model</span><select id="heModel">${Object.entries(MODEL_LABEL).map(([k, v]) => `<option value="${k}" ${h.model === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="field" style="width:170px"><span>Worker id</span><input id="heId" value="${esc(h.id)}" ${isNew ? '' : 'disabled'} spellcheck="false" title="Used as the subagent type. Lowercase letters, numbers and dashes."></label>
    </div>
    <div class="muted tiny">${isNew ? 'Not on any factory yet. You can add them right after saving.' : factories.length ? 'On: ' + factories.map(esc).join(', ') : 'Not on any factory yet. Add them in the Factories tab.'}${h.stats && h.stats.hires ? ` · Hired ${h.stats.hires} time${h.stats.hires === 1 ? "" : "s"} across ${h.stats.shifts} shift${h.stats.shifts === 1 ? "" : "s"}` : ''}</div>
    <div class="hall-actions">
      ${isNew ? '' : '<button class="ghost danger-text" id="heDel">Let go</button>'}
      <span class="spacer"></span>
      <span class="hall-msg" id="heMsg"></span>
      ${isNew && opt.profile.value !== 'auto' ? `<label class="toggle small"><input type="checkbox" id="heAddTo" checked><span>Add to ${esc((S.crew.profiles.find((p) => p.id === opt.profile.value) || {}).name || 'current factory')}</span></label>` : ''}
      <button class="primary" id="heSave">${isNew ? 'Hire' : 'Save'}</button>
    </div>`;
}
function bindHireEditor(h) {
  const isNew = hall.hireId === '__new';
  const repaint = () => { const c = $('hePreview'); c.dataset.morph = h.color; c.dataset.hat = h.hat; portrait(c, h.color, h.hat, { mode: 'full', wave: true }); };
  const mark = markHallDirty;
  $('heName').oninput = () => { h.name = $('heName').value; if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify($('heTitle').value || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heTitle').oninput = () => { h.title = $('heTitle').value; if (isNew && !$('heId').dataset.touched) { $('heId').value = uniqueId(slugify(h.title || h.name), new Set(S.crew.hires.map((x) => x.id))); h.id = $('heId').value; } mark(); };
  $('heId').oninput = () => { $('heId').dataset.touched = '1'; h.id = slugify($('heId').value); mark(); };
  $('heWhen').oninput = () => { h.when = $('heWhen').value; mark(); };
  $('heStyle').oninput = () => { h.style = $('heStyle').value; mark(); };
  $('heTools').onchange = () => { h.tools = $('heTools').value; mark(); };
  $('heModel').onchange = () => { h.model = $('heModel').value; mark(); };
  document.querySelectorAll('.swatches .sw').forEach((b) => (b.onclick = () => { h.color = b.dataset.m; document.querySelectorAll('.swatches .sw').forEach((x) => x.classList.toggle('on', x === b)); repaint(); mark(); }));
  document.querySelectorAll('.chips .chipb').forEach((b) => (b.onclick = () => { h.hat = b.dataset.hat; document.querySelectorAll('.chips .chipb').forEach((x) => x.classList.toggle('on', x === b)); repaint(); mark(); }));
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
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = `Click again to let ${h.name} go`; return; }
    const next = clone(S.crew);
    next.hires = next.hires.filter((x) => x.id !== hall.hireId);
    next.profiles = next.profiles.map((p) => ({ ...p, crew: p.crew.filter((c) => c !== hall.hireId) }));
    try { await saveCrew(next); hall.hireId = null; hall.draft = null; hall.dirty = false; renderHall(); } catch (e) { $('heMsg').textContent = e.message; }
  };
}

function renderSettings(body) {
  const s = S.settings;
  const q = store.get('quality', 'auto');
  body.innerHTML = `
    <div class="settings">
      <div class="set-row"><div><b>Keep shifts open for follow-ups</b><span>After the foreman answers, the session stays open so you can send more orders. It clocks out after this many idle minutes (0 = close right after each answer).</span></div><input id="setIdle" type="number" min="0" max="1440" value="${s.idleMinutes ?? 30}"></div>
      <div class="set-row"><div><b>Auto-resume after usage limits</b><span>If a shift hits your Claude usage limit, the factory pauses and picks it back up on its own when the limit resets.</span></div><label class="switch"><input type="checkbox" id="setResume" ${s.autoResume !== false ? 'checked' : ''}><i></i></label></div>
      <div class="set-row"><div><b>3D quality</b><span>Auto turns shadows off if the floor runs slowly on this computer.</span></div><select id="setQuality"><option value="auto">Auto</option><option value="high">High</option><option value="low">Low</option></select></div>
      <div class="set-row"><div><b>Sound</b><span>A soft factory hum that rises as the floor gets busy, plus a short cue for each station, hire, report and the final answer. Off until you turn it on.</span></div><label class="switch"><input type="checkbox" id="setSound" ${sound.on ? 'checked' : ''}><i></i></label></div>
      <div class="set-row"><div><b>Volume</b><span id="setVolLabel">${Math.round(sound.volume * 100)}%</span></div><input id="setVolume" type="range" min="0" max="100" step="1" value="${Math.round(sound.volume * 100)}" style="width:160px;accent-color:var(--gold)" aria-label="Sound volume"></div>
      <div class="set-row"><div><b>Reset saved crew</b><span>Put the example factories and workers back. Your shift history is not touched.</span></div><button class="ghost" id="setReset">Reset crew</button></div>
      <div class="set-row"><div><b>Claude Code</b><span class="mono">${esc(S.claude || '')}</span></div></div>
      <div class="hall-actions"><span class="spacer"></span><span class="hall-msg" id="setMsg"></span></div>
    </div>`;
  $('setQuality').value = q;
  const saveSettings = async () => {
    try {
      const { settings } = await api('/api/settings', { method: 'PUT', body: JSON.stringify({ idleMinutes: +$('setIdle').value, autoResume: $('setResume').checked }) });
      S.settings = settings;
      flashMsg('Saved');
    } catch (e) { $('setMsg').textContent = e.message; }
  };
  $('setIdle').onchange = saveSettings;
  $('setResume').onchange = saveSettings;
  $('setQuality').onchange = () => { const v = $('setQuality').value; store.set('quality', v); if (scene3d) { scene3d.perfChecked = v !== 'auto'; scene3d.setQuality(v === 'low' ? 'low' : 'high'); } flashMsg('Saved'); };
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
$('viewSeg').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) setView(b.dataset.v); });
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  scene.setTheme(t);
  $('btnTheme').textContent = t === 'night' ? '☾' : '☀';
  store.set('theme', t);
}
$('btnTheme').onclick = () => setTheme(document.documentElement.dataset.theme === 'night' ? 'day' : 'night');
function paintSound() { $('btnSound').textContent = sound.on ? '🔊' : '🔇'; $('btnSound').title = sound.on ? 'Sound is on (volume is in Hiring hall, Settings)' : 'Sound is off'; const sw = $('setSound'); if (sw) sw.checked = sound.on; }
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
  return s.calls == null ? `${head}\n${s.view}` : `${head}\n${s.view} · ${s.calls} draw calls · ${fmtNum(s.triangles)} triangles`;
}
function perfTick(now) {
  if (!perf.on) return;
  if (perf.last) perf.worst = Math.max(perf.worst, now - perf.last);
  perf.last = now;
  perf.frames++;
  if (now - perf.since >= 500) {
    const info = view === '3d' && scene3d && scene3d.renderer ? scene3d.renderer.info.render : null;
    let onFloor = 0;
    for (const w of activeScene().workers.values()) if (!w.gone) onFloor++;
    perf.sample = {
      fps: (perf.frames * 1000) / (now - perf.since), worstMs: perf.worst, workers: onFloor, view: view === '3d' ? '3D' : 'Blueprint',
      calls: info ? info.calls : null, triangles: info ? info.triangles : null,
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
    if (!$('hall').classList.contains('hidden')) closeHall();
    else if (!$('shifts').classList.contains('hidden')) closeShifts();
    else selectWorker(null);
  }
  if (typing) return;
  if (e.key === 'f' || e.key === 'F') activeScene().fit();
  if (e.key === 'h' || e.key === 'H') openShifts();
  if (e.key === 'r' || e.key === 'R') openHall();
  if (e.key === 'v' || e.key === 'V') setView(view === '3d' ? '2d' : '3d');
  if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey) togglePerf();
  if ((e.key === 'q' || e.key === 'Q') && scene3d) scene3d.rotateBy(Math.PI / 4);
  if ((e.key === 'e' || e.key === 'E') && scene3d) scene3d.rotateBy(-Math.PI / 4);
  if (e.key === ' ' && S.mode === 'replay') { e.preventDefault(); $('rpPlay').click(); }
  if (/^[1-9]$/.test(e.key)) { const id = S.order[+e.key - 1]; if (id) selectWorker(id); }
});

// ---------- helpers ----------
function fmtNum(n) { n = n || 0; return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n); }
function fmtDur(ms) { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`; }
function fmtClock(ms) { const d = new Date(ms); const today = new Date().toDateString() === d.toDateString(); return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }) + (today ? '' : ' ' + d.toLocaleDateString([], { weekday: 'short' })); }
function firstLine(s) { return String(s || '').replace(/[#*`>]/g, '').split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('[harness:')) || ''; }
function shortPath(p) { p = String(p || ''); const parts = p.split(/[\\/]/).filter(Boolean); return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : p; }
function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// Handy for poking at the floor from the browser console.
window.factory = { S, get scene3d() { return scene3d; }, scene2d, get perf() { return perf.sample; }, togglePerf, sound };

// ---------- boot ----------
(async function boot() {
  await load3D();
  setView(view);
  setTheme(store.get('theme', 'night'));
  try {
    const s = await api('/api/state');
    S.jobs = s.jobs; S.live = new Set(s.live); S.schedule = s.schedule || []; S.defaultCwd = s.defaultCwd; S.recentCwds = s.recentCwds;
    S.crew = s.crew; S.settings = s.settings || {}; S.options = s.options || {}; S.claude = s.claude;
    renderProfiles();
    opt.cwd.value = store.get('cwd', '') || s.defaultCwd;
    $('cwdList').innerHTML = [s.defaultCwd, ...s.recentCwds].filter((v, i, a) => a.indexOf(v) === i).map((c) => `<option value="${esc(c)}">`).join('');
    resetView();
    S.meta = null;
    const liveId = s.live[0];
    if (liveId) await attachLive(liveId);
  } catch (e) {
    logEntry('err', 'Could not reach the factory server: ' + esc(e.message));
  }
  connect();
  markDirty();
  if (store.get('perf', false)) togglePerf();
})();

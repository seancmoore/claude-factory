// Shift insights: totals, per-day series, per-factory and per-model tables, saved crew and top lists across shifts.
// Pure and DOM-free (no imports), so node tests can load it through a data: URL like block.js.
// Input is what GET /api/state returns: `jobs` (the shift index rows) and `crew` ({ hires: [{ stats }] }).

export const RANGES = ['today', '7d', '30d', 'all'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LIVE = new Set(['running', 'waiting']);
const ALL_DAYS = 30; // 'all' charts at most this many days

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pad = (n) => String(n).padStart(2, '0');

// Local calendar day helpers. setDate() steps calendar days, so DST changes do not shift the boundaries.
export function dayKey(ms) { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function dayLabel(ms) { const d = new Date(ms); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; }
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
function addDays(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); }

// First moment (local midnight) a range covers; -Infinity for 'all'.
export function rangeStart(range, now) {
  const today = startOfDay(now);
  if (range === 'today') return today;
  if (range === '7d') return addDays(today, -6);
  if (range === '30d') return addDays(today, -29);
  return -Infinity;
}

// "claude-opus-4-5-20251101" -> "Opus 4.5"; anything else is kept as given.
export function modelLabel(key) {
  const m = /^claude-(opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[.*\])?$/i.exec(String(key || ''));
  if (m) return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + m[2] + (m[3] ? '.' + m[3] : '');
  const short = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', 'demo-foreman': 'Demo' }[String(key || '').toLowerCase()];
  return short || String(key || 'Default');
}

export const isLive = (j) => LIVE.has(j && j.status);
export const isFailed = (j) => !!j && (j.status === 'failed' || j.status === 'interrupted' || !!j.isError);
export const isDone = (j) => !!j && j.status === 'done' && !j.isError;

// Time on the clock: a finished shift's duration, a live one counts up to `now`.
export function jobTime(j, now) {
  const created = num(j.createdAt);
  if (isLive(j) && created != null) return Math.max(0, now - created);
  const d = num(j.durationMs);
  if (d != null) return Math.max(0, d);
  const end = num(j.endedAt);
  return end != null && created != null ? Math.max(0, end - created) : 0;
}

function group(rows, keyOf, labelOf) {
  const map = new Map();
  for (const r of rows) {
    const key = keyOf(r.j);
    let g = map.get(key);
    if (!g) map.set(key, (g = { key, label: labelOf(r.j, key), shifts: 0, cost: 0, timeMs: 0, failed: 0 }));
    g.shifts++;
    g.cost += r.cost || 0;
    g.timeMs += r.timeMs;
    if (isFailed(r.j)) g.failed++;
  }
  return [...map.values()]
    .map((g) => ({ key: g.key, label: g.label, shifts: g.shifts, cost: g.cost, avgTimeMs: g.shifts ? g.timeMs / g.shifts : 0, failRate: g.shifts ? g.failed / g.shifts : 0 }))
    .sort((a, b) => b.cost - a.cost || b.shifts - a.shifts || String(a.label).localeCompare(String(b.label)));
}

function topRow(r) {
  const j = r.j;
  return { id: j.id, title: j.title || '', cost: num(j.costUsd), timeMs: r.timeMs, status: j.status || '', createdAt: j.createdAt, demo: !!j.demo, live: isLive(j) };
}

// summarize(jobs, crew, { range: 'today'|'7d'|'30d'|'all', includeDemos, now }). Never throws on missing fields.
export function summarize(jobs, crew, opts = {}) {
  const now = num(opts.now) ?? Date.now();
  const range = RANGES.includes(opts.range) ? opts.range : '7d';
  const start = rangeStart(range, now);
  const end = addDays(startOfDay(now), 1); // shifts stamped later than today (clock skew) are left out

  const rows = [];
  for (const j of Array.isArray(jobs) ? jobs : []) {
    if (!j || typeof j !== 'object') continue;
    const created = num(j.createdAt);
    if (created == null || created < start || created >= end) continue;
    if (j.demo && !opts.includeDemos) continue;
    rows.push({ j, created, day: dayKey(created), cost: num(j.costUsd), timeMs: jobTime(j, now) });
  }

  const totals = { shifts: rows.length, cost: 0, priced: 0, timeMs: 0, workers: 0, tools: 0, turns: 0, done: 0, failed: 0, stopped: 0, live: 0, successRate: null };
  for (const r of rows) {
    const j = r.j;
    if (r.cost != null) { totals.cost += r.cost; totals.priced++; }
    totals.timeMs += r.timeMs;
    totals.workers += num(j.workers) || 0;
    totals.tools += num(j.tools) || 0;
    totals.turns += num(j.turns) || 0;
    if (isFailed(j)) totals.failed++;
    else if (isDone(j)) totals.done++;
    else if (j.status === 'stopped') totals.stopped++;
    else if (isLive(j)) totals.live++;
  }
  if (totals.done + totals.failed) totals.successRate = totals.done / (totals.done + totals.failed);

  // Days: every calendar day of the range, zero-filled. 'all' charts the most recent ALL_DAYS days that have data,
  // zero-filled through today when they fit in ALL_DAYS calendar days, else just those days.
  const perDay = new Map();
  for (const r of rows) {
    let d = perDay.get(r.day);
    if (!d) perDay.set(r.day, (d = { shifts: 0, cost: 0, timeMs: 0, at: startOfDay(r.created) }));
    d.shifts++; d.cost += r.cost || 0; d.timeMs += r.timeMs;
  }
  let dayStarts = [];
  const today = startOfDay(now);
  if (range !== 'all') {
    for (let t = start; t <= today; t = addDays(t, 1)) dayStarts.push(t);
  } else if (perDay.size) {
    const recent = [...perDay.values()].map((d) => d.at).sort((a, b) => a - b).slice(-ALL_DAYS);
    if (recent[0] >= addDays(today, -(ALL_DAYS - 1))) for (let t = recent[0]; t <= today; t = addDays(t, 1)) dayStarts.push(t);
    else dayStarts = recent;
  }
  const byDay = dayStarts.map((t) => {
    const d = perDay.get(dayKey(t));
    return { day: dayKey(t), label: dayLabel(t), shifts: d ? d.shifts : 0, cost: d ? d.cost : 0, timeMs: d ? d.timeMs : 0 };
  });

  const byFactory = group(rows, (j) => j.profileId || 'auto', (j, key) => j.profileName || (key === 'auto' ? 'Auto' : key));
  const byModel = group(rows, (j) => j.modelName || j.model || 'Default', (j, key) => modelLabel(key));

  const hires = crew && Array.isArray(crew.hires) ? crew.hires : [];
  const crewRows = hires.filter((h) => h && typeof h === 'object' && h.id).map((h) => {
    const s = h.stats && typeof h.stats === 'object' ? h.stats : {};
    return { id: h.id, name: h.name || h.id, title: h.title || '', color: h.color || 'pink', hat: h.hat || 'hardhat', hires: num(s.hires) || 0, shifts: num(s.shifts) || 0, lastAt: num(s.lastAt) || 0 };
  }).sort((a, b) => b.hires - a.hires || b.shifts - a.shifts || b.lastAt - a.lastAt).slice(0, 8);

  const costliest = [...rows].sort((a, b) => (b.cost || 0) - (a.cost || 0) || b.created - a.created).slice(0, 5).map(topRow);
  const longest = [...rows].sort((a, b) => b.timeMs - a.timeMs || b.created - a.created).slice(0, 5).map(topRow);

  return { range, start: Number.isFinite(start) ? start : null, now, totals, byDay, byFactory, byModel, crew: crewRows, top: { costliest, longest } };
}

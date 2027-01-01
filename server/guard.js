// Shift limits: cost, token and time caps for one shift. Pure (no I/O); server/index.js feeds it events and acts on
// what check() returns. A cap of 0 is off. Each limit warns once at WARN_AT of its cap and stops the shift at 100%.

const WARN_AT = 0.8;
const LIMITS = ['cost', 'tokens', 'minutes'];
const KEY = { cost: 'maxCostUsd', tokens: 'maxTokens', minutes: 'maxMinutes' };
const RANGE = { maxCostUsd: 1000, maxTokens: 50e6, maxMinutes: 1440 };

// Same relative prices as app.js RATES (input, output per Mtok); cache writes cost 1.25x input, cache reads 0.1x.
const RATES = [[/opus/i, 5, 25], [/sonnet/i, 3, 15], [/haiku/i, 1, 5], [/.*/, 3, 15]];
const rateOf = (model) => RATES.find(([re]) => re.test(model || '')) || RATES[3];

const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);
function clampCap(v, max) {
  const n = num(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(max, n);
}

function normalizeGuard(g) {
  const src = g && typeof g === 'object' ? g : {};
  return {
    maxCostUsd: Math.round(clampCap(src.maxCostUsd, RANGE.maxCostUsd) * 100) / 100,
    maxTokens: Math.round(clampCap(src.maxTokens, RANGE.maxTokens)),
    maxMinutes: Math.round(clampCap(src.maxMinutes, RANGE.maxMinutes) * 10) / 10,
  };
}
const hasCaps = (g) => !!g && (g.maxCostUsd > 0 || g.maxTokens > 0 || g.maxMinutes > 0);

function tokensOf(u) {
  return (Number(u.inputRaw) || 0) + (Number(u.cacheRead) || 0) + (Number(u.cacheWrite) || 0) + (Number(u.output) || 0);
}
function estimateCost(u) {
  if (!u) return 0;
  const [, i, o] = rateOf(u.model);
  return ((Number(u.inputRaw) || 0) * i + (Number(u.cacheWrite) || 0) * i * 1.25 + (Number(u.cacheRead) || 0) * i * 0.1 + (Number(u.output) || 0) * o) / 1e6;
}

function createTally() {
  return { tokens: 0, reportedCost: 0, estimate: 0, warned: {}, stopped: false };
}
// The cost the shift has run up: what Claude Code last reported (total_cost_usd is cumulative per session; costBefore
// is what earlier shifts of the session had run up, index.js handleRaw) plus the
// estimate of everything used since that report.
const costOf = (t) => t.reportedCost + t.estimate;

function addEvent(t, ev) {
  if (!ev) return t;
  if (ev.kind === 'worker.usage' || ev.kind === 'foreman.usage') {
    t.tokens += tokensOf(ev);
    t.estimate += estimateCost(ev);
  } else if (ev.kind === 'job.result' && typeof ev.costUsd === 'number' && Number.isFinite(ev.costUsd) && ev.costUsd > 0) {
    // A cost of 0 is "not reported" (demos send 0); a real session's cumulative cost after a turn is never 0.
    t.reportedCost = Math.max(t.reportedCost, ev.costUsd - (ev.costBefore || 0));
    t.estimate = 0;
  }
  return t;
}

function valueOf(t, limit, elapsedMs) {
  if (limit === 'cost') return costOf(t);
  if (limit === 'tokens') return t.tokens;
  return (elapsedMs || 0) / 60000;
}

// null, or the most pressing limit: any stop beats any warn; among equals the one closest to (or furthest past) its cap.
function check(guard, t, elapsedMs) {
  if (!guard || !t || t.stopped) return null;
  let best = null;
  for (const limit of LIMITS) {
    const cap = guard[KEY[limit]];
    if (!(cap > 0)) continue;
    const value = valueOf(t, limit, elapsedMs);
    const ratio = value / cap;
    let level = null;
    if (ratio >= 1) level = 'stop';
    else if (ratio >= WARN_AT && !t.warned[limit]) level = 'warn';
    if (!level) continue;
    const rank = (level === 'stop' ? 10 : 0) + ratio;
    if (!best || rank > best.rank) best = { level, limit, value, cap, rank };
  }
  if (!best) return null;
  if (best.level === 'warn') t.warned[best.limit] = true;
  else t.stopped = true;
  return { level: best.level, limit: best.limit, value: best.value, cap: best.cap };
}

// Raise or lower a live shift's caps. Warnings re-arm for every limit whose cap went up (or was turned off).
// Would this event stop the shift? Asked before it is counted, so the event itself can still say so.
const wouldStop = (guard, t, ev, elapsedMs) => check(guard, addEvent({ ...t, warned: { ...t.warned } }, ev), elapsedMs)?.level === 'stop';

function updateGuard(t, oldGuard, newGuard) {
  for (const limit of LIMITS) {
    const k = KEY[limit];
    const a = (oldGuard && oldGuard[k]) || 0;
    const b = newGuard[k] || 0;
    if (b === 0 || b > a) delete t.warned[limit];
  }
}

// ---------- copy ----------
function fmtTokens(n) {
  n = Math.max(0, Number(n) || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (n >= 1000) return Math.floor(n / 1000) + 'k';
  return String(Math.round(n));
}
const fmtUsd = (n) => '$' + (Math.max(0, Number(n) || 0)).toFixed(2);
const fmtMin = (n) => {
  const v = Math.max(0, Number(n) || 0);
  return (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)) + '';
};
function fmtPair(limit, value, cap) {
  if (limit === 'cost') return { used: fmtUsd(value), cap: fmtUsd(cap), unit: '' };
  if (limit === 'tokens') return { used: fmtTokens(value), cap: fmtTokens(cap), unit: ' tokens' };
  return { used: fmtMin(value), cap: fmtMin(cap), unit: ' minutes' };
}
function warnText({ limit, value, cap }) {
  const p = fmtPair(limit, value, cap);
  const unit = limit === 'tokens' ? ' token' : limit === 'minutes' ? ' minute' : '';
  return `Heads up: this shift has used ${p.used} of its ${p.cap}${unit} limit.`;
}
function stopText({ limit, value, cap }, round = false) {
  const p = fmtPair(limit, value, cap);
  return `Stopped by its limit: ${p.used} of ${p.cap}${p.unit}. ${round ? 'The next round starts by itself.' : 'Continue this session to keep going.'} The Limits button under your order changes the limit for new shifts.`;
}

module.exports = {
  WARN_AT, LIMITS, KEY, normalizeGuard, hasCaps, estimateCost, tokensOf, createTally, addEvent, costOf, check, wouldStop,
  updateGuard, fmtTokens, warnText, stopText,
};

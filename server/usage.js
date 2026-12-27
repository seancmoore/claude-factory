'use strict';
// What all factories together have used: money in half-hour steps, and the last reading of the two usage windows of the
// plan (5 hours and a week). Pure; index.js feeds it and saves it as data/usage.json. It has a file of its own because the
// shift list forgets old shifts, and because Claude Code reports a session's cost as one growing number: every shift that
// continues a session starts from what the earlier ones had cost, so adding up the shifts would count it again.

const STEP = 30 * 60000;
const KEEP_MS = 9 * 864e5; // a week, and a little more
const KEEP_SESSIONS = 1000;
const WEEK = 7 * 864e5;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const good = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const share = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : null);

function load(raw) {
  const r = obj(raw), u = { spent: {}, sessions: {}, rate: null };
  for (const [k, v] of Object.entries(obj(r.spent))) if (good(v) && good(+k)) u.spent[k] = v;
  for (const [k, v] of Object.entries(obj(r.sessions))) if (good(obj(v).usd)) u.sessions[k] = { usd: v.usd, at: +v.at || 0 };
  if (r.rate && typeof r.rate === 'object') setRate(u, r.rate, +r.rate.at || 0);
  return u;
}

function add(u, usd, at) {
  if (!good(usd)) return;
  const k = Math.floor(at / STEP) * STEP;
  u.spent[k] = (u.spent[k] || 0) + usd;
  for (const old of Object.keys(u.spent)) if (+old < k - KEEP_MS) delete u.spent[old];
}
function remember(u, session, usd, at) {
  u.sessions[session] = { usd, at };
  const ids = Object.keys(u.sessions);
  if (ids.length > KEEP_SESSIONS) for (const id of ids.sort((a, b) => u.sessions[a].at - u.sessions[b].at).slice(0, ids.length - KEEP_SESSIONS)) delete u.sessions[id];
}

// A turn has ended: usd is what the whole session has cost so far.
function book(u, session, usd, at) {
  if (!session || !good(usd)) return;
  const had = u.sessions[session]?.usd || 0;
  // A little less than we had is our own estimate of a stopped turn, which was too high: the next turns make up for it.
  // Far less means that the session's count has started again.
  const fresh = usd < had / 2;
  if (!fresh && usd <= had) return;
  add(u, fresh ? usd : usd - had, at);
  remember(u, session, usd, at);
}
// A shift was stopped in the middle of a turn, so that turn never reported its cost: our estimate stands in for it.
function bookTail(u, session, usd, at) {
  if (!good(usd)) return;
  add(u, usd, at);
  if (session) remember(u, session, (u.sessions[session]?.usd || 0) + usd, at);
}
// At the start: whatever the shift list knows and this ledger does not (its first start; a time with an older version).
function catchUp(u, jobs) {
  const list = jobs.filter((j) => !j.demo && j.sessionId && good(j.costUsd)).sort((a, b) => (a.endedAt || a.createdAt) - (b.endedAt || b.createdAt));
  for (const j of list) if (j.costUsd > (u.sessions[j.sessionId]?.usd || 0)) book(u, j.sessionId, j.costUsd, j.endedAt || j.createdAt || 0);
}

// resets: epoch ms, or null when Claude Code did not say.
function setRate(u, ev, at) {
  const last = u.rate || {};
  const five = share(ev.fiveHour), week = share(ev.sevenDay);
  if (five == null && week == null) return;
  u.rate = {
    fiveHour: five ?? last.fiveHour ?? null, fiveHourReset: (five == null ? last.fiveHourReset : ev.fiveHourReset) || null,
    sevenDay: week ?? last.sevenDay ?? null, sevenDayReset: (week == null ? last.sevenDayReset : ev.sevenDayReset) || null,
    at,
  };
}

const since = (u, from) => Object.entries(u.spent).reduce((n, [k, v]) => (+k >= from ? n + v : n), 0);
const cents = (n) => Math.round(n * 100) / 100;
// What a page shows. open: the estimate for the turns that are running. The week is the plan's own week when we know it.
function view(u, open, now) {
  const day = new Date(now).setHours(0, 0, 0, 0), r = u.rate;
  const window = (used, reset) => (used == null ? null : reset && reset <= now ? { used: 0, reset: null, over: reset } : { used, reset });
  const end = r?.sevenDayReset;
  const week = Math.floor((!end ? now - WEEK : end > now ? end - WEEK : end) / STEP) * STEP;
  return {
    today: cents(since(u, day) + open), week: cents(since(u, week) + open), weekFrom: week, estimate: open > 0,
    fiveHour: r ? window(r.fiveHour, r.fiveHourReset) : null, sevenDay: r ? window(r.sevenDay, r.sevenDayReset) : null, at: r ? r.at : null,
  };
}

module.exports = { load, book, bookTail, catchUp, setRate, view, STEP };

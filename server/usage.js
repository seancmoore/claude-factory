'use strict';
// What all factories together have used: money in half-hour steps, and the last reading of the two usage windows of the
// plan (5 hours and a week). Pure; index.js feeds it and saves it as data/usage.json. It has a file of its own because the
// shift list forgets old shifts, and because Claude Code reports a session's cost as one growing number: every shift that
// continues a session starts from what the earlier ones had cost, so adding up the shifts would count it again. Claude Code
// saves that number when it ends by itself. After a shift that was stopped the count goes on from the last one saved, which can be
// 0: the next process is asked for it (index.js askCount); one too old to say is taken to go on from the last clean end.

const STEP = 30 * 60000;
const KEEP_MS = 9 * 864e5; // a week, and a little more
const KEEP = 1000; // sessions, and shifts
const WEEK = 7 * 864e5;

const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const good = (n) => typeof n === 'number' && Number.isFinite(n) && n > 0;
const share = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : null);

function load(raw) {
  const r = obj(raw), u = { spent: {}, sessions: {}, runs: {}, rate: null };
  for (const [k, v] of Object.entries(obj(r.spent))) if (good(v) && good(+k)) u.spent[k] = v;
  for (const [k, v] of Object.entries(obj(r.sessions))) if (share(obj(v).usd) != null) u.sessions[k] = { usd: v.usd, tail: share(v.tail) || 0, at: +v.at || 0 };
  for (const [k, v] of Object.entries(obj(r.runs))) if (good(obj(v).usd)) u.runs[k] = { usd: v.usd, over: !!v.over, at: +v.at || 0 };
  if (r.rate && typeof r.rate === 'object') setRate(u, r.rate, +r.rate.at || 0);
  return u;
}

function add(u, usd, at) {
  if (!good(usd)) return;
  const k = Math.floor(at / STEP) * STEP;
  u.spent[k] = (u.spent[k] || 0) + usd;
  for (const old of Object.keys(u.spent)) if (+old < k - KEEP_MS) delete u.spent[old];
}
function remember(map, id, entry) {
  map[id] = entry;
  const ids = Object.keys(map);
  if (ids.length > KEEP) for (const old of ids.sort((a, b) => map[a].at - map[b].at).slice(0, ids.length - KEEP)) delete map[old];
}

// What a session had cost before the shift that now reports `usd`: its last clean end (and what we had estimated after it),
// 0 when the count has started again, null when this ledger does not know the session.
function before(u, session, usd) {
  const s = u.sessions[session];
  return s ? (s.usd <= usd ? Math.min(usd, s.usd + s.tail) : 0) : null;
}
// A turn of a shift has ended: usd is what its session has cost by now, as Claude Code counts it.
function book(u, shift, session, usd, at) {
  if (!good(usd)) return;
  const run = u.runs[shift];
  let from = run ? run.usd : before(u, session, usd) ?? 0;
  if (from > usd) from = 0; // the count has started again
  add(u, usd - from, at);
  remember(u.runs, shift, { usd, over: false, at });
}
// Claude Code has saved its count of a session: the next process that opens the session goes on from it.
function saved(u, session, usd, tail, at) {
  if (session) remember(u.sessions, session, { usd, tail: good(tail) ? tail : 0, at });
}
// A shift is over. tail: our estimate for a turn that never reported its cost. clean: Claude Code ended by itself, and so
// has saved its count for the shift that continues the session; lost: the part of ours that is not in that count.
function close(u, shift, session, { tail = 0, clean = false, lost = 0 } = {}, at) {
  add(u, tail, at);
  const run = u.runs[shift];
  if (!run || run.over) return;
  run.over = true;
  if (clean) saved(u, session, run.usd - lost, tail, at);
}
// At the start: whatever the shift list knows and this ledger does not (its first start; a time with an older version).
function catchUp(u, jobs) {
  const when = (j) => j.endedAt || j.createdAt || 0;
  for (const j of jobs.filter((x) => !x.demo && good(x.costUsd)).sort((a, b) => when(a) - when(b))) {
    const run = u.runs[j.id];
    if (run?.over) continue;
    if (!run || j.costUsd > run.usd) book(u, j.id, j.sessionId, j.costUsd, when(j));
    close(u, j.id, j.sessionId, { clean: j.status === 'done' }, when(j));
  }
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
  let end = r?.sevenDayReset || now;
  while (end < now) end += WEEK; // the reading is from an earlier week
  const week = Math.floor((end - WEEK) / STEP) * STEP;
  return {
    today: cents(since(u, day) + open), week: cents(since(u, week) + open), weekFrom: week, estimate: open > 0,
    fiveHour: r ? window(r.fiveHour, r.fiveHourReset) : null, sevenDay: r ? window(r.sevenDay, r.sevenDayReset) : null, at: r ? r.at : null,
  };
}

module.exports = { load, before, book, saved, close, catchUp, setRate, view, STEP };

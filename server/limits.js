// Parses Claude usage-limit messages such as
//   "You've hit your session limit · resets 2:30am (America/New_York)"
//   "You've hit your weekly limit · resets Dec 8, 2pm (Europe/London)"
// into an epoch-ms reset time, so a shift can resume itself when the limit clears.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIMIT_RE = /(hit your .*limit|usage limit|rate limit|limit reached)/i;
// Far-off resets carry a year ("resets Jan 2, 2027, 2pm (TZ)"); the hour must not be read out of the year.
const RESET_RE = /resets\s+(?:at\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?(?!\d)\s*(am|pm)?\s*(?:\(([^)]+)\))?/i;
// A date with no time ("resets Jan 2, 2027 (TZ)") gives null: no hour is guessed.
const IN_RE = /resets\s+in\s+(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i;

function wallParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = Number(p.value);
  return o;
}

// UTC offset (ms) of tz at instant ms, rounded to the minute.
function offsetAt(ms, tz) {
  const w = wallParts(ms, tz);
  const wall = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((wall - (ms - (((ms % 1000) + 1000) % 1000))) / 60000) * 60000;
}

// Wall-clock time in tz (given as a Date.UTC-style number) -> real instant. Uses the target's own offset,
// so a reset across a DST change lands on the right hour.
function wallToInstant(wall, tz, now) {
  let t = wall - offsetAt(now, tz);
  for (let i = 0; i < 2; i++) t = wall - offsetAt(t, tz);
  return t;
}

function isLimitMessage(text) {
  return LIMIT_RE.test(String(text || ''));
}

function parseReset(text, now = Date.now()) {
  text = String(text || '');
  // Older CLI form: "Claude AI usage limit reached|1765432800" (epoch seconds or ms).
  const ep = text.match(/\|\s*(\d{10,13})(?!\d)/);
  if (ep) return ep[1].length <= 10 ? Number(ep[1]) * 1000 : Number(ep[1]);
  const rel = text.match(IN_RE);
  if (rel && (rel[1] || rel[2])) return now + ((+rel[1] || 0) * 60 + (+rel[2] || 0)) * 60000;
  const m = text.match(RESET_RE);
  if (!m) return null;
  const [, mon, day, yearRaw, hh, mm, ampm, tzRaw] = m;
  let tz = (tzRaw || '').trim();
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined }); } catch { tz = ''; }
  if (!tz) tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  let hour = Number(hh) % 12;
  if (ampm && ampm.toLowerCase() === 'pm') hour += 12;
  if (!ampm) hour = Number(hh);
  const minute = Number(mm || 0);
  const w = wallParts(now, tz);
  const wallNow = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  let target;
  if (mon && MONTHS.includes(mon.toLowerCase().slice(0, 3))) {
    const mi = MONTHS.indexOf(mon.toLowerCase().slice(0, 3));
    if (yearRaw) target = Date.UTC(Number(yearRaw), mi, Number(day), hour, minute);
    else {
      target = Date.UTC(w.year, mi, Number(day), hour, minute);
      if (target - wallNow < -86400000) target = Date.UTC(w.year + 1, mi, Number(day), hour, minute);
    }
  } else {
    target = Date.UTC(w.year, w.month - 1, w.day, hour, minute);
    if (target <= wallNow) target += 86400000;
  }
  return wallToInstant(target, tz, now);
}

module.exports = { parseReset, isLimitMessage };

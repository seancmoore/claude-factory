// Parses Claude usage-limit messages such as
//   "You've hit your session limit · resets 2:30am (America/New_York)"
//   "You've hit your weekly limit · resets Dec 8, 2pm (Europe/London)"
// into an epoch-ms reset time, so a shift can resume itself when the limit clears.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIMIT_RE = /(hit your .*limit|usage limit|rate limit|limit reached)/i;
const RESET_RE = /resets\s+(?:at\s+)?(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:\(([^)]+)\))?/i;
const IN_RE = /resets\s+in\s+(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i;

function wallParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const o = {};
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = Number(p.value);
  return o;
}

function isLimitMessage(text) {
  return LIMIT_RE.test(String(text || ''));
}

function parseReset(text, now = Date.now()) {
  text = String(text || '');
  const rel = text.match(IN_RE);
  if (rel && (rel[1] || rel[2])) return now + ((+rel[1] || 0) * 60 + (+rel[2] || 0)) * 60000;
  const m = text.match(RESET_RE);
  if (!m) return null;
  const [, mon, day, hh, mm, ampm, tzRaw] = m;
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
    target = Date.UTC(w.year, mi, Number(day), hour, minute);
    if (target - wallNow < -86400000) target = Date.UTC(w.year + 1, mi, Number(day), hour, minute);
  } else {
    target = Date.UTC(w.year, w.month - 1, w.day, hour, minute);
    if (target <= wallNow) target += 86400000;
  }
  return now + (target - wallNow);
}

module.exports = { parseReset, isLimitMessage };

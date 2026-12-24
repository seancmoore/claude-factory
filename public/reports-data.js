// Reports: every answer the crew gave, one entry per conversation. Pure and DOM-free (test/reports.test.js); the sheet
// itself is reports.js.
//
// A conversation is one Claude session. An order that ran into a usage limit, a restart or a Continue is several shifts
// in the Shift log but one piece of work, so it is one report here, under the name of its first order.

const SAVE_BLOCK = /```factory-save[^\n]*\n[\s\S]*?```\n?/g;
const stripSaves = (t) => String(t || '').replace(SAVE_BLOCK, '').trim();

// The one-line notice Claude Code gives instead of an answer when a limit is hit (events carry limitHit; the shift list
// only has the text).
export const isLimitText = (s) => { s = String(s || ''); return s.length < 200 && /\b(hit|reached) your\b.*\blimit\b|\blimit reached\b/i.test(s); };

export function firstLine(text) {
  for (const l of String(text || '').split('\n')) {
    const t = l.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s?)/, '').replace(/\*\*|__|`/g, '').trim();
    if (t && !/^\||^[\-=\s:]+$/.test(t)) return t; // not a table row, a rule or a code fence
  }
  return '';
}

const OVER = new Set(['finished', 'open', 'limit', 'failed', 'interrupted']); // states worth a "new" mark

// jobs: the shift list, newest first. live: Set of ids. schedule: planned resumes. busy(id): is a shift that has answered
// still working in the background? -> reports, the ones on the floor first, then by when they last did something.
export function groupReports(jobs, live = new Set(), schedule = [], busy = () => false) {
  const by = new Map();
  for (const j of jobs || []) {
    if (!j || j.demo) continue;
    const key = j.sessionId || j.id;
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(j);
  }
  const out = [];
  for (const [key, list] of by) {
    const on = list.find((j) => live.has(j.id)) || null;
    const turns = list.reduce((n, j) => n + (j.turns || 0), 0);
    if (!turns && !on) continue; // never got to an answer
    const j = on || list[0];
    const plan = on ? null : (schedule || []).find((s) => list.some((x) => x.id === s.jobId));
    const paused = plan || (on && on.pausedUntil ? { at: on.pausedUntil } : null);
    let state;
    if (paused) state = 'paused';
    else if (on) state = on.status === 'waiting' && !busy(on.id) ? 'open' : 'working';
    else if (j.status === 'failed' || j.status === 'interrupted' || j.status === 'stopped') state = j.status;
    else state = isLimitText(j.resultPreview) ? 'limit' : 'finished';
    const said = list.find((x) => x.turns);
    const preview = said && !isLimitText(said.resultPreview) ? firstLine(stripSaves(said.resultPreview)) : '';
    out.push({
      key, id: j.id, jobs: list, live: !!on, state, resumeAt: paused ? paused.at : null,
      title: list[list.length - 1].title || 'Untitled order',
      at: on ? Infinity : j.endedAt || j.createdAt || 0,
      startedAt: list[list.length - 1].createdAt || 0,
      cwd: j.cwd || '', workers: list.reduce((n, x) => n + (x.workers || 0), 0), turns, preview,
      sig: `${list[0].id}:${turns}`, over: OVER.has(state) && !!(preview || turns > 1), // one that failed without a word is the inbox's news, not a report
      canPickUp: !!(on || j.sessionId),
    });
  }
  return out.sort((a, b) => (a.at === b.at ? b.startedAt - a.startedAt : b.at - a.at));
}

// What the owner has read: { key: sig }. The first time ever, only what finished in the last day counts as new.
export function firstSeen(reports, now = Date.now()) {
  const seen = {};
  for (const r of reports) if (!r.live && now - r.at > 864e5) seen[r.key] = r.sig;
  return seen;
}
export const isNew = (r, seen) => r.over && seen[r.key] !== r.sig;
// Forget reports that are gone, so the note never grows for ever.
export function pruneSeen(seen, reports) {
  const keep = new Set(reports.map((r) => r.key)), out = {};
  for (const k of Object.keys(seen)) if (keep.has(k)) out[k] = seen[k];
  return out;
}

export function matches(r, q) {
  q = String(q || '').trim().toLowerCase();
  if (!q) return true;
  const hay = `${r.title} ${r.preview} ${r.cwd} ${r.jobs.map((j) => `${j.prompt || ''} ${j.resultPreview || ''}`).join(' ')}`.toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

// What the Foreman said last in the turn that is still going: { at, text }, or null once it has been answered.
export function progressOf(events, meta = {}) {
  for (let i = (events || []).length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.kind === 'job.result') return null;
    if (ev.kind !== 'foreman.text') continue;
    const text = stripSaves(ev.text);
    if (text) return { at: (meta.createdAt || 0) + (ev.t || 0), text };
  }
  return null;
}

// One shift's answers, oldest first: { at, order, auto, text, error }. order is what was asked since the last answer
// (null: the crew came back on its own, a background worker had finished). Limit notices and empty turns are not answers.
// A shift that was cut off before any answer gives its last words, marked partial.
export function answersOf(events, meta = {}) {
  const out = [];
  const t0 = meta.createdAt || 0;
  let order = null, auto = false, words = null;
  for (const ev of events || []) {
    const at = t0 + (ev.t || 0);
    if (ev.kind === 'job.created') { order = ev.prompt || meta.prompt || null; auto = !!(ev.resumedFromJob || meta.resumedFromJob); }
    else if (ev.kind === 'job.message') { if (!ev.auto && ev.text) { order = ev.text; auto = false; } }
    else if (ev.kind === 'foreman.text') { const text = stripSaves(ev.text); if (text) words = { at, text }; }
    else if (ev.kind === 'job.result') {
      const text = stripSaves(ev.result);
      if (ev.limitHit || !text || isLimitText(text)) continue;
      out.push({ at, order, auto, text, error: !!ev.isError });
      order = null; auto = false; words = null;
    }
  }
  if (!out.length && words) out.push({ at: words.at, order, auto, text: words.text, error: false, partial: true });
  return out;
}

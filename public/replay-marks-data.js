// Replay chapters, the pure half: which moments of a saved shift deserve a tick on the replay scrub bar, how ticks
// that would overlap merge, and where a jump lands. DOM-free; the UI lives in replay-marks.js and the tests load this
// file in node (test/replay-marks.test.js).
//
// A mark is { t, kind, label, workerId }. Kinds: start, order, hire, failed, report, answer, error, limit, problem, end.

const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).trimEnd() + '…' : s; };

// Worker names the way app.js identify() hands them out: a saved hire (its id is the spawn's `type`) gets the hire's
// name (numbered from its second copy), everybody else gets identity(index of the spawn). Returns Map id -> name.
export function inferNames(events, { identity } = {}) {
  const names = new Map();
  let crew = [];
  const count = {};
  for (const ev of events || []) {
    if (ev.kind === 'job.created') crew = ev.crew || [];
    if (ev.kind !== 'worker.spawn' || names.has(ev.workerId)) continue;
    const hire = crew.find((c) => c.id === ev.type);
    let name;
    if (hire) { const n = (count[hire.id] = (count[hire.id] || 0) + 1); name = hire.name + (n > 1 ? ' ' + n : ''); }
    else name = identity ? identity(names.size)?.name : null;
    names.set(ev.workerId, name || ev.description || 'Worker');
  }
  return names;
}

const nameFrom = (names, id, fallback) => {
  const n = names && (typeof names.get === 'function' ? names.get(id) : names[id]);
  return n || fallback || 'A worker';
};

export function buildMarks(events, { names } = {}) {
  const out = [];
  const add = (ev, kind, label, workerId = null) => out.push({ t: Math.max(0, +ev.t || 0), kind, label, workerId });
  const descr = new Map(); // workerId -> description (the fallback name)
  const background = new Set();
  const reported = new Set();
  let started = false;
  const who = (id) => nameFrom(names, id, descr.get(id));
  for (const ev of events || []) {
    if (!ev || !ev.kind) continue;
    if (!started) { started = true; add(ev, 'start', 'Shift started'); }
    switch (ev.kind) {
      case 'job.message':
        if (!ev.auto && ev.text) add(ev, 'order', 'Order: ' + clip(ev.text, 60));
        break;
      case 'worker.spawn':
        if (descr.has(ev.workerId)) break;
        descr.set(ev.workerId, ev.description);
        if (ev.background) background.add(ev.workerId);
        add(ev, 'hire', ev.woken ? who(ev.workerId) + ' is back at work' : 'Hired ' + who(ev.workerId), ev.workerId);
        break;
      case 'worker.backgrounded': background.add(ev.workerId); break;
      case 'worker.reopened': // called back with a message: their next finish is a new report
        background.add(ev.workerId);
        reported.delete(ev.workerId);
        add(ev, 'hire', who(ev.workerId) + ' is back at work', ev.workerId);
        break;
      case 'worker.handback':
        reported.add(ev.workerId);
        add(ev, 'report', who(ev.workerId) + ' reported', ev.workerId);
        break;
      case 'worker.done':
        if (ev.status === 'failed') add(ev, 'failed', who(ev.workerId) + ' failed', ev.workerId);
        // A background worker has no hand-back: its finish is its report.
        else if (ev.status === 'completed' && background.has(ev.workerId) && !reported.has(ev.workerId)) {
          reported.add(ev.workerId);
          add(ev, 'report', who(ev.workerId) + ' reported', ev.workerId);
        }
        break;
      case 'job.result':
        if (ev.limitHit) add(ev, 'limit', 'Usage limit hit');
        else if (ev.isError) add(ev, 'error', 'Turn ended with an error');
        else add(ev, 'answer', 'Answer');
        break;
      case 'job.stderr':
        add(ev, 'problem', 'Problem: ' + clip(ev.text, 60));
        break;
      case 'job.end':
        add(ev, 'end', ev.status === 'done' ? 'Clocked out' : ev.status === 'stopped' ? 'Stopped' : 'Shift ended (' + (ev.status || 'unknown') + ')');
        break;
      default: break;
    }
  }
  // Stable: events of one millisecond keep their order.
  return out.map((m, i) => [m, i]).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([m]) => m);
}

// The colour a merged tick takes: the most important kind in it.
export const PRIORITY = ['failed', 'error', 'limit', 'problem', 'answer', 'order', 'report', 'hire', 'end', 'start'];

const GROUPS = { hire: (n) => `Hired ${n} workers`, report: (n) => `${n} workers reported`, failed: (n) => `${n} workers failed` };

// Merge marks closer than minGapPx (measured from the previous mark, so a burst chains into one tick).
// Each tick: { t (earliest), tEnd (latest), kind, kinds, count, labels, marks }. Several hires (reports, failures)
// in one tick read as one line, "Hired 11 workers".
export function clusterMarks(marks, dur, widthPx, minGapPx = 6) {
  const px = (t) => (dur > 0 ? (t / dur) * widthPx : 0);
  const out = [];
  let cur = null;
  let lastPx = -Infinity;
  for (const m of marks || []) {
    const x = px(m.t);
    if (!cur || x - lastPx >= minGapPx) { cur = { t: m.t, tEnd: m.t, marks: [] }; out.push(cur); }
    cur.marks.push(m);
    cur.tEnd = m.t;
    lastPx = x;
  }
  for (const c of out) {
    const kinds = [...new Set(c.marks.map((m) => m.kind))];
    c.kinds = kinds;
    c.kind = PRIORITY.find((k) => kinds.includes(k)) || kinds[0];
    c.count = c.marks.length;
    const labels = [];
    const seen = new Set();
    for (const m of c.marks) {
      const n = GROUPS[m.kind] ? c.marks.filter((x) => x.kind === m.kind).length : 1;
      if (n > 1) { if (!seen.has(m.kind)) { seen.add(m.kind); labels.push(GROUPS[m.kind](n)); } }
      else labels.push(m.label);
    }
    c.labels = labels;
  }
  return out;
}

// The mark to jump to from `head`: the first one strictly after head + 250 ms (dir 1), or the last one strictly
// before head - 750 ms (dir -1; the slack lets a playing replay go back past the chapter it just entered).
export function nextMark(marks, head, dir) {
  if (!marks || !marks.length) return null;
  if (dir >= 0) return marks.find((m) => m.t > head + 250) || null;
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i].t < head - 750) return marks[i];
  return null;
}

// Slider value (0..1000) for time t: rounded up, so the seek lands at or after the event and the event is applied.
export function toScrub(t, dur) {
  if (!(dur > 0)) return 0;
  let v = Math.max(0, Math.min(1000, Math.ceil((t / dur) * 1000)));
  if (v < 1000 && (v / 1000) * dur < t) v++; // floating point: app.js seeks to value / 1000 * dur
  return v;
}

export function fmtTime(ms) {
  const s = Math.floor(Math.max(0, ms || 0) / 1000);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}

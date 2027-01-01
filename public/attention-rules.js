// Attention inbox rules: which factory events need the owner, and the inbox list itself.
// Pure and DOM-free so node:test can import it (see test/attention.test.js). The UI lives in attention.js.

export const MAX_ITEMS = 50;
export const LEVELS = ['info', 'warn', 'error'];

const clip = (s, n) => {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;
};
const titleOf = (job) => clip((job && (job.title || job.prompt)) || 'Your shift', 90);

// 12-hour clock: "2:30 AM". Takes a Date or epoch ms. Local time, like everything else on the page.
export function fmtClock12(ms) {
  const d = ms instanceof Date ? ms : new Date(Number(ms));
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

// ---------- does a shift wait for the owner, or go on by itself? (Shift log, Harbor) ----------
// The server's plans say it, not the shift: a plan that was cancelled or given up leaves the shift waiting for the owner.
// A standing order's next round (kind 'round') is a new shift, so the last one is not waiting for it.
export function withPlans(jobs, schedule) {
  const plans = new Map((schedule || []).filter((p) => p.kind !== 'round').map((p) => [p.jobId, p]));
  return plans.size ? jobs.map((j) => (plans.has(j.id) ? { ...j, plan: plans.get(j.id) } : j)) : jobs;
}
const PAUSED = { limit: 'Paused for the usage limit', network: 'Lost the connection', restart: 'Cut off by a restart' };
// An answered shift with helpers or commands still at work in the background (the server keeps `behind` on its row) does not wait
// for the owner yet. The panels say the same (waitState in app.js).
function behindWord(j) {
  const { workers = 0, commands = 0 } = (j && j.status === 'waiting' && j.behind) || {};
  return workers ? `Answered, ${workers} still working` : commands ? `Answered, ${commands} command${commands === 1 ? '' : 's'} running` : '';
}
// j: a shift from withPlans(). live: is it still open? -> { cls, word }, or null for one that works or is over.
export function shiftWait(j, live, now = Date.now()) {
  const p = j.status === 'running' ? null : j.plan;
  if (!p) return !live || j.status !== 'waiting' ? null : behindWord(j) ? { cls: 'working', word: behindWord(j) } : { cls: 'waiting', word: 'Waiting for you' };
  const why = p.offline ? 'network' : Object.hasOwn(PAUSED, p.kind) ? p.kind : 'limit', d = new Date(p.at);
  const day = d.toDateString() === new Date(now).toDateString() ? '' : ` on ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
  const at = p.at > now && !p.offline ? `at ${fmtClock12(d)}${day}` : '';
  const then = why === 'network' ? (at ? `, next try ${at}` : ' once it is back') : at && ` ${at}`;
  return { cls: 'paused', word: `${PAUSED[why]}, goes on by itself${then}` };
}

// "just now", "2 min ago", "3 hr ago", "yesterday", "4 days ago".
export function relTime(at, now = Date.now()) {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

// One factory event (+ its /api/state job row, which may be undefined) -> null or { kind, level, title, body }.
export function classify(ev, job) {
  if (!ev || typeof ev !== 'object') return null;
  switch (ev.kind) {
    case 'job.status':
      // A turn cut off by a pause is no answer: job.paused says it. Only the server's mark counts, not a pause on the row: a
      // turn the Foreman starts by himself meanwhile may end in a real question. A server from before the mark: one item too many.
      if (ev.status !== 'waiting' || ev.cut) return null;
      return { kind: 'answered', level: 'info', title: behindWord(job) || 'Answer ready', body: titleOf(job) };
    case 'job.free': // what still worked behind the answer has ended, and the Foreman had nothing to add
      return { kind: 'answered', level: 'info', title: 'Waiting for you', body: titleOf(job) };
    case 'job.paused': {
      const at = fmtClock12(ev.resumeAt);
      if (ev.why === 'network') return { kind: 'paused', level: 'warn', title: 'Lost the connection to Claude', body: 'Carries on by itself once it is back' };
      return { kind: 'paused', level: 'warn', title: 'Paused for the usage limit', body: at ? `Picks back up at ${at}` : 'Picks back up when the limit resets' };
    }
    case 'job.end': {
      if (ev.status !== 'failed' && ev.status !== 'interrupted') return null; // done, or stopped by the owner
      return {
        kind: 'failed', level: 'error',
        title: ev.status === 'failed' ? 'Shift failed' : 'Shift interrupted',
        body: ev.error ? clip(ev.error, 140) : titleOf(job),
      };
    }
    case 'job.result': {
      if (ev.limitHit) return null; // job.paused says it, with the time
      const denied = [...new Set((ev.permissionDenials || []).filter(Boolean).map(String))];
      if (denied.length) {
        return { kind: 'blocked', level: 'warn', title: 'Tools were blocked', body: `Blocked: ${denied.join(', ')}. The shift's access mode does not allow ${denied.length > 1 ? 'them' : 'it'}.` };
      }
      // The same for a lost connection, but only with the server's mark: an error no retry follows (given up, switched off, or
      // a server from before the mark) still shows.
      if (ev.cut) return null;
      if (ev.isError) return { kind: 'failed', level: 'error', title: 'Turn ended with an error', body: ev.result ? clip(ev.result, 140) : titleOf(job) };
      // A real shift says it is ready with job.status waiting; a scripted demo never waits, so its answer is the cue.
      if (job && job.demo) return { kind: 'answered', level: 'info', title: 'Answer ready', body: titleOf(job) };
      return null;
    }
    case 'worker.done': {
      const status = ev.status || 'completed';
      // completed is good news; paused is covered by job.paused, or by worker.cut if the shift went on.
      if (status === 'completed' || status === 'paused') return null;
      const summary = clip(ev.summary, 120);
      return { kind: 'worker', level: 'warn', title: 'A worker stopped', body: summary ? `${status}: ${summary}` : `${status}: ${titleOf(job)}` };
    }
    case 'worker.cut':
      return { kind: 'worker', level: 'warn', title: 'A worker was interrupted', body: clip(ev.reason, 140) || titleOf(job) };
    default:
      return null;
  }
}

// The same event (job + seq) never makes two items, whatever classify says about it.
export function dedupeKey(item, ev) {
  return `${ev && ev.job}:${ev && ev.seq}`;
}

// Inbox list: newest first, at most MAX_ITEMS, no two items with the same id. Returns a new array.
export function addItem(list, item, max = MAX_ITEMS) {
  if (!item || list.some((x) => x.id === item.id)) return list;
  return [item, ...list].slice(0, max);
}

// Drop items whose shift was deleted. Items younger than `grace` ms are kept: the jobs list can trail a new shift.
export function pruneItems(list, jobIds, now = Date.now(), grace = 15000) {
  const ids = jobIds instanceof Set ? jobIds : new Set(jobIds);
  return list.filter((x) => ids.has(x.job) || now - x.at < grace);
}

export const unreadCount = (list) => list.reduce((n, x) => n + (x.read ? 0 : 1), 0);

// Read back what localStorage held: keep only well formed items, newest first, capped.
export function sanitize(raw, max = MAX_ITEMS) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const x of raw) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || typeof x.job !== 'string' || seen.has(x.id)) continue;
    if (!LEVELS.includes(x.level) || typeof x.title !== 'string') continue;
    seen.add(x.id);
    out.push({ id: x.id, job: x.job, kind: String(x.kind || ''), level: x.level, title: x.title, body: String(x.body || ''), at: Number(x.at) || 0, read: !!x.read, demo: !!x.demo });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, max);
}

// Suppressed: the shift is the one in the panels and the page is visible. Still listed, but no badge or ping.
export function suppressed(ev, view) {
  return !!view && !view.hidden && view.mode !== 'idle' && view.viewing === ev.job;
}

// Desktop notification? Warnings, errors and answers, never a suppressed one.
export function wantsNotify(item, isSuppressed) {
  return !isSuppressed && (item.level === 'warn' || item.level === 'error' || item.kind === 'answered');
}

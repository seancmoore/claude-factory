// Problems panel data (public/problems-data.js): every error, blocked tool and failed worker of one shift, merged,
// ordered and paired with a one-sentence fix. Pure ES module: no DOM, no window, so node tests can load it.
//
// collectProblems(events, meta) -> { items, counts: { error, warn } }
//   items: [{ id, severity: 'error'|'warn'|'info', kind, title, detail, workerId, t, hint, count, tool, summary }]
//   meta:  { mode, cwd, autoResume } (mode and cwd fall back to the shift's job.created event)
// hintFor(item, meta) -> one plain sentence, or null

export const SEVERITY = ['error', 'warn', 'info'];
const RANK = { error: 0, warn: 1, info: 2 };
const SHELL = new Set(['Bash', 'PowerShell']);
const EDITS = new Set(['Edit', 'Write', 'NotebookEdit', 'MultiEdit']);
const DETAIL_MAX = 2000;

const str = (v) => (v == null ? '' : String(v));
const clip = (s, n = DETAIL_MAX) => { s = str(s).trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const firstLine = (s) => str(s).trim().split(/\r?\n/).find((l) => l.trim()) || '';

export function hintFor(item, meta = {}) {
  if (!item) return null;
  const mode = meta.mode;
  if (item.kind === 'denied') {
    if (SHELL.has(item.tool) && (mode === 'readonly' || mode === 'edits')) {
      return 'Access was Read only, which blocks shell commands. Pick Full (commands too) under Access, then Run again from the Shift log.';
    }
    if (EDITS.has(item.tool) && mode === 'readonly') return 'Pick Read + edit files under Access.';
  }
  if (item.kind === 'limit') {
    return meta.autoResume ? 'The factory will auto-resume when the limit resets (see Shift log).' : 'Turn on Auto-resume in Hiring hall, Settings.';
  }
  if (item.kind === 'worker' && item.severity === 'warn') return 'The usage limit, the connection or a busy API stopped this worker. The Foreman can continue it, or hire a new one.';
  const text = `${str(item.title)}\n${str(item.detail)}`;
  if (/File has not been read yet/.test(text)) return 'Claude Code needs a Read before an Edit; usually harmless, the worker retries.';
  if (/Folder not found/.test(text)) return 'Pick an existing folder in the composer.';
  if (/ENOENT|no such file|not found/i.test(text)) {
    return meta.cwd ? `A path did not exist. Check the Folder the shift ran in: ${meta.cwd}.` : 'A path did not exist. Check the Folder the shift ran in.';
  }
  if (/rate.?limit|429|overloaded|529/i.test(text)) return 'The API was busy. Claude Code retries on its own.';
  return null;
}

export function collectProblems(events, meta = {}) {
  const list = Array.isArray(events) ? events : [];
  const m = { ...meta };
  const created = list.find((e) => e && e.kind === 'job.created');
  if (created) {
    if (m.mode == null) m.mode = created.mode;
    if (m.cwd == null) m.cwd = created.cwd;
  }
  const tools = new Map(); // toolId -> { name, summary, workerId }
  const byKey = new Map(); // merge key -> item
  const workerItem = new Map(); // workerId -> its failed-worker item (handback and done fold into one)
  const items = [];
  const add = (it, key) => {
    const k = key || `${it.kind}|${it.tool || ''}|${str(it.detail).slice(0, 80)}`;
    const had = byKey.get(k);
    if (had) { had.count += it.count || 1; return had; }
    const item = { id: `${it.kind}-${items.length + 1}`, severity: 'error', title: '', detail: '', workerId: null, t: 0, hint: null, count: 1, tool: null, summary: '', ...it };
    byKey.set(k, item);
    items.push(item);
    return item;
  };
  const failWorker = (ev, detail) => {
    const had = workerItem.get(ev.workerId);
    if (had) { if (!had.detail && detail) had.detail = clip(detail); return; }
    workerItem.set(ev.workerId, add({ kind: 'worker', title: 'Worker failed', detail: clip(detail), workerId: ev.workerId || null, t: ev.t || 0 }, `worker|${ev.workerId}`));
  };

  for (const ev of list) {
    if (!ev || typeof ev !== 'object') continue;
    switch (ev.kind) {
      case 'worker.tool':
      case 'foreman.tool':
        if (ev.toolId) tools.set(ev.toolId, { name: ev.name || 'Tool', summary: ev.summary || '', workerId: ev.workerId || null });
        break;
      case 'worker.toolResult':
      case 'foreman.toolResult': {
        if (!ev.isError) break;
        const tool = tools.get(ev.toolId) || { name: 'Tool', summary: '', workerId: ev.workerId || null };
        add({
          kind: 'tool', severity: 'warn', tool: tool.name, title: `${tool.name} failed`, summary: clip(tool.summary, 200),
          detail: clip(ev.preview), workerId: ev.workerId || tool.workerId || null, t: ev.t || 0,
        });
        break;
      }
      case 'worker.handback':
        if (ev.isError && !ev.reason) failWorker(ev, ev.report); // with a reason it was cut off: worker.done says so
        break;
      case 'worker.done':
        if (ev.status === 'failed') failWorker(ev, ev.summary);
        else if (ev.status === 'paused' && ev.reason) add({ kind: 'worker', severity: 'warn', title: 'Worker interrupted', detail: clip(ev.reason), workerId: ev.workerId || null, t: ev.t || 0 }, `cut|${ev.workerId}`);
        break;
      case 'job.result': {
        if (ev.limitHit) {
          add({ kind: 'limit', severity: 'warn', title: 'Usage limit hit', detail: clip(firstLine(ev.result)), t: ev.t || 0 }, 'limit');
        } else if (ev.isError) {
          add({ kind: 'result', title: 'Turn ended with an error', detail: clip(ev.result || ev.subtype || ''), t: ev.t || 0 });
        }
        const denials = Array.isArray(ev.permissionDenials) ? ev.permissionDenials : [];
        const per = new Map();
        for (const d of denials) { const name = str(d) || 'tool'; per.set(name, (per.get(name) || 0) + 1); }
        for (const [name, n] of per) {
          add({ kind: 'denied', tool: name, title: `${name} was blocked`, detail: `Claude Code was not allowed to use ${name} in this shift.`, count: n, t: ev.t || 0 }, `denied|${name}`);
        }
        break;
      }
      case 'job.stderr': {
        const text = str(ev.text).trim();
        if (!text) break;
        const warn = /^Heads up/.test(text);
        add({ kind: 'stderr', severity: warn ? 'warn' : 'error', title: warn ? 'Heads up' : 'Error output', detail: clip(text), t: ev.t || 0 });
        break;
      }
      case 'job.end':
        if (ev.status === 'failed') add({ kind: 'end', title: 'Shift failed', detail: clip(ev.error || ''), t: ev.t || 0 });
        else if (ev.status === 'interrupted') add({ kind: 'end', severity: 'warn', title: 'Shift interrupted', detail: clip(ev.error || 'The shift stopped before it finished.'), t: ev.t || 0 });
        break;
      default:
    }
  }
  for (const it of items) it.hint = hintFor(it, m);
  items.sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.t - b.t);
  const counts = { error: 0, warn: 0 };
  for (const it of items) if (it.severity in counts) counts[it.severity]++;
  return { items, counts };
}

// "m:ss" from shift start (h:mm:ss past an hour).
export function clock(ms) {
  const s = Math.max(0, Math.floor((+ms || 0) / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

// Plain text for pasting into an issue. name(workerId) gives a worker's display name.
export function plainText(items, name = () => '') {
  if (!items.length) return 'No problems in this shift.';
  return items.map((it) => {
    const who = it.workerId ? name(it.workerId) : it.kind === 'tool' ? 'Foreman' : '';
    const lines = [`[${it.severity}] ${it.title}${it.count > 1 ? ` (x${it.count})` : ''} at ${clock(it.t)}${who ? ` (${who})` : ''}`];
    if (it.summary) lines.push(`  ${it.summary}`);
    if (it.detail) lines.push(...it.detail.split(/\r?\n/).map((l) => `  ${l}`));
    if (it.hint) lines.push(`  Fix: ${it.hint}`);
    return lines.join('\n');
  }).join('\n\n');
}

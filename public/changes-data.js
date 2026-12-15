// Files changed: which files a shift's workers edited, what changed, and where two workers touched the same file.
// Pure and DOM-free (no imports), so node tests can load it through a data: URL like insights-data.js.
// Input is what GET /api/jobs/:id/transcript?worker= returns, one entry per worker:
//   collectChanges([{ worker: 'foreman' | agentToolUseId, name, items }])
// lineDiff(oldText, newText, { context, maxLines }) -> [{ lines: [{ t: ' ' | '-' | '+', s }] }]

export const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const MAX_CELLS = 250000; // old lines x new lines above this: no LCS, show the whole block as removed then added

// Grouping key for a path: forward slashes, lower-case drive letter, no "./" prefix, no doubled or trailing slashes.
export function normPath(p) {
  let s = String(p ?? '').trim().replace(/\\/g, '/');
  s = s.replace(/^([A-Za-z]):/, (_, d) => d.toLowerCase() + ':');
  s = s.replace(/(?!^)\/{2,}/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  if (s.length > 1 && !/^[a-z]:\/$/.test(s)) s = s.replace(/\/+$/, '');
  return s;
}

// The tool's file path, whatever the input key (Edit/Write/MultiEdit: file_path, NotebookEdit: notebook_path).
export function pathOf(input) {
  const i = input && typeof input === 'object' ? input : {};
  const p = i.file_path ?? i.notebook_path ?? i.path ?? '';
  return typeof p === 'string' ? p : String(p);
}

const str = (v) => (v == null ? '' : typeof v === 'string' ? v : String(v));

// First readable line of an error result, without the <tool_use_error> wrapper Claude Code puts around it.
export function firstLine(text) {
  const s = str(text).replace(/<\/?tool_use_error>/g, '');
  const line = s.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || 'Failed';
  return line.length > 200 ? line.slice(0, 199) + '…' : line;
}

// One tool item -> its ops (MultiEdit gives one per edits[] entry).
function opsFor(item) {
  const name = item.name;
  const input = item.input && typeof item.input === 'object' ? item.input : {};
  const path = pathOf(input);
  if (name === 'Write') return [{ kind: 'write', path, oldText: '', newText: str(input.content) }];
  if (name === 'Edit') return [{ kind: 'edit', path, oldText: str(input.old_string), newText: str(input.new_string), replaceAll: !!input.replace_all }];
  if (name === 'NotebookEdit') {
    const mode = str(input.edit_mode) || 'replace';
    return [{ kind: 'notebook', path, oldText: '', newText: mode === 'delete' ? '' : str(input.new_source), cell: str(input.cell_id), mode }];
  }
  // MultiEdit
  const edits = Array.isArray(input.edits) ? input.edits.filter((e) => e && typeof e === 'object') : [];
  if (!edits.length) return [{ kind: 'edit', path, oldText: '', newText: '' }];
  return edits.map((e) => ({ kind: 'edit', path, oldText: str(e.old_string), newText: str(e.new_string), replaceAll: !!e.replace_all }));
}

export function collectChanges(transcripts) {
  const list = Array.isArray(transcripts) ? transcripts.filter((t) => t && typeof t === 'object') : [];
  // Results can only pair with a tool in the same transcript, but tool ids are unique anyway: one map for all.
  const results = new Map();
  for (const t of list) {
    for (const it of Array.isArray(t.items) ? t.items : []) {
      if (it && it.kind === 'result' && it.toolId && !results.has(it.toolId)) results.set(it.toolId, it);
    }
  }
  const files = new Map(); // key -> file
  for (const t of list) {
    const worker = t.worker == null ? 'foreman' : String(t.worker);
    const name = str(t.name) || (worker === 'foreman' ? 'Foreman' : 'Worker');
    for (const it of Array.isArray(t.items) ? t.items : []) {
      if (!it || it.kind !== 'tool' || !EDIT_TOOLS.has(it.name)) continue;
      const res = it.id ? results.get(it.id) : null;
      const ok = res ? !res.isError : null;
      const error = res && res.isError ? firstLine(res.text) : null;
      for (const o of opsFor(it)) {
        const key = normPath(o.path) || '(no path)';
        let f = files.get(key);
        if (!f) files.set(key, (f = { path: key, display: o.path || '(no path)', ops: [], workers: [], workerIds: [], conflict: false, failed: 0 }));
        f.ops.push({ worker, name, tool: it.name, toolId: it.id || null, ...o, ok, error });
        if (!f.workerIds.includes(worker)) { f.workerIds.push(worker); f.workers.push(name); }
      }
    }
  }
  const out = [...files.values()];
  const totals = { files: out.length, ops: 0, failed: 0, conflicts: 0 };
  for (const f of out) {
    f.failed = f.ops.filter((o) => o.ok === false).length;
    f.conflict = new Set(f.ops.filter((o) => o.ok !== false).map((o) => o.worker)).size >= 2;
    totals.ops += f.ops.length;
    totals.failed += f.failed;
    if (f.conflict) totals.conflicts++;
  }
  return { files: out, totals };
}

const splitLines = (s) => {
  s = str(s);
  if (s === '') return [];
  const a = s.split(/\r?\n/);
  if (a.length > 1 && a[a.length - 1] === '') a.pop(); // a trailing newline is not an extra empty line
  return a;
};

// Line diff as hunks with `context` unchanged lines around each change. At most `maxLines` lines come back in all;
// when lines were cut the last hunk carries `cut` (how many). Above MAX_CELLS of LCS work it does not align lines.
export function lineDiff(oldText, newText, { context = 3, maxLines = 400 } = {}) {
  const a = splitLines(oldText), b = splitLines(newText);
  let script;
  // Common head and tail cost nothing, and an Edit's old/new strings usually share most of their lines.
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf), bm = b.slice(pre, b.length - suf);
  const head = a.slice(0, pre).map((s) => ({ t: ' ', s }));
  const tail = a.slice(a.length - suf).map((s) => ({ t: ' ', s }));
  if (am.length * bm.length > MAX_CELLS) {
    script = [...head, ...am.map((s) => ({ t: '-', s })), ...bm.map((s) => ({ t: '+', s })), ...tail];
  } else {
    script = [...head, ...lcsScript(am, bm), ...tail];
  }
  if (!script.some((l) => l.t !== ' ')) return [];
  // Group into hunks: keep `context` lines on each side of a change, merge hunks whose context touches.
  const keep = new Uint8Array(script.length);
  for (let i = 0; i < script.length; i++) {
    if (script[i].t === ' ') continue;
    for (let j = Math.max(0, i - context); j <= Math.min(script.length - 1, i + context); j++) keep[j] = 1;
  }
  const hunks = [];
  let cur = null;
  let total = 0, cut = 0;
  for (let i = 0; i < script.length; i++) {
    if (!keep[i]) { cur = null; continue; }
    if (total >= maxLines) { cut++; continue; }
    if (!cur) hunks.push((cur = { lines: [] }));
    cur.lines.push(script[i]);
    total++;
  }
  if (cut && hunks.length) hunks[hunks.length - 1].cut = cut;
  return hunks;
}

// Classic LCS table on lines; deletions before insertions inside each changed run.
function lcsScript(a, b) {
  const n = a.length, m = b.length;
  if (!n) return b.map((s) => ({ t: '+', s }));
  if (!m) return a.map((s) => ({ t: '-', s }));
  const W = m + 1;
  const dp = new Uint32Array((n + 1) * W);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * W + j] = a[i] === b[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { out.push({ t: ' ', s: a[i] }); i++; j++; }
    else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) { out.push({ t: '-', s: a[i] }); i++; }
    else { out.push({ t: '+', s: b[j] }); j++; }
  }
  while (i < n) out.push({ t: '-', s: a[i++] });
  while (j < m) out.push({ t: '+', s: b[j++] });
  return out;
}

// Distinct edited paths in a shift's live event list (worker.tool / foreman.tool events). Used for the button badge
// without fetching any transcript. Returns the number of keys added to `seen` (a Set of normalized paths).
export function countEventPaths(events, seen, from = 0) {
  let added = 0;
  for (let i = from; i < (events ? events.length : 0); i++) {
    const ev = events[i];
    if (!ev || (ev.kind !== 'worker.tool' && ev.kind !== 'foreman.tool') || !EDIT_TOOLS.has(ev.name)) continue;
    const key = normPath(pathOf(ev.input)) || '(no path)';
    if (!seen.has(key)) { seen.add(key); added++; }
  }
  return added;
}

// Shift dossier: one readable markdown file for a shift (order, crew, answer, problems). Pure: no fs.
//
// buildMarkdown(meta, events) -> string
//   meta: the shift's entry in data/jobs/index.json (may be partial for a live shift)
//   events: the factory events from <id>.events.jsonl, in order

// Same pattern as SAVE_BLOCK in public/app.js: crew-save blocks are plumbing, not part of the answer.
const SAVE_BLOCK = /```factory-save[^\n]*\n[\s\S]*?```\n?/g;
const stripSaves = (t) => String(t || '').replace(SAVE_BLOCK, '').trim();

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "Dec 14, 7:16 PM" in the server's local time (written by hand so ICU spacing never leaks in).
function fmtWhen(ms) {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return '';
  const h = d.getHours() % 12 || 12;
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}
function fmtDur(ms) {
  const s = Math.floor(Math.max(0, ms || 0) / 1000);
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
const ACCESS = { readonly: 'Read only', edits: 'Read + edit', full: 'Full access', demo: 'Demo' };

// Push a markdown block's own headings down `by` levels (outside code fences), so a report's "## Findings"
// nests under its worker instead of breaking the dossier's outline.
function nest(text, by) {
  let fence = false;
  return String(text || '').split('\n').map((l) => {
    if (/^\s*```/.test(l)) fence = !fence;
    if (fence) return l;
    return l.replace(/^(#{1,6})(\s)/, (_, h, sp) => '#'.repeat(Math.min(6, h.length + by)) + sp);
  }).join('\n');
}
const oneLine = (s, n = 160) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};
// Tool summaries are raw text (globs, regexes, shell): escape what markdown would eat.
const plain = (s) => String(s).replace(/([\\`*_[\]<>|])/g, '\\$1');
// No em dashes in anything we write, including text that came from the crew.
const noEmDash = (s) => s.replace(/\s*\u2014\s*/g, ', ');

// The events a dossier is made of; the rest (thinking, tokens, progress) is most of a history.
const KINDS = ['job.created', 'job.message', 'job.result', 'job.end', 'worker.spawn', 'worker.reopened', 'worker.handback', 'worker.done',
  'worker.tool', 'foreman.tool', 'worker.toolResult', 'foreman.toolResult', 'crew.ready'];

function buildMarkdown(meta = {}, events = []) {
  meta = meta || {};
  events = Array.isArray(events) ? events : [];
  const created = events.find((e) => e.kind === 'job.created') || {};
  const savedNow = events.flatMap((e) => (e.kind === 'crew.ready' && e.hires) || []); // saved in this shift
  const crewSnap = [...savedNow, ...(Array.isArray(created.crew) ? created.crew : [])];
  const demo = meta.demo ?? created.demo ?? false;

  // Crew, in hiring order.
  const workers = new Map();
  const hireCount = {};
  let nth = 0;
  for (const ev of events) {
    if (ev.kind !== 'worker.spawn' || workers.has(ev.workerId)) continue;
    nth++;
    const hire = crewSnap.find((c) => c.id === ev.type);
    let name = `Worker ${nth}`;
    if (hire) {
      const n = (hireCount[hire.id] = (hireCount[hire.id] || 0) + 1);
      name = hire.name + (n > 1 ? ' ' + n : '');
    }
    workers.set(ev.workerId, { id: ev.workerId, name, type: ev.type || 'agent', description: ev.description || '', parent: ev.parentWorker || null, background: !!ev.background, tools: [], status: null, report: '', summary: '' });
  }
  const toolById = new Map();
  const foremanTools = [];
  const results = [];
  const orders = [];
  let toolCount = 0;
  let lastT = 0;
  for (const ev of events) {
    if (ev.t != null) lastT = Math.max(lastT, ev.t);
    switch (ev.kind) {
      case 'worker.tool': case 'foreman.tool': {
        toolCount++;
        const t = { name: ev.name || 'tool', summary: ev.summary || '', isError: false, preview: '', owner: ev.kind === 'worker.tool' ? workers.get(ev.workerId) : null };
        toolById.set(ev.toolId, t);
        if (t.owner) t.owner.tools.push(t); else foremanTools.push(t);
        break;
      }
      case 'worker.toolResult': case 'foreman.toolResult': {
        const t = toolById.get(ev.toolId);
        if (t) { t.isError = !!ev.isError; t.preview = ev.preview || ''; }
        break;
      }
      case 'worker.spawn': {
        const p = ev.parentWorker && workers.get(ev.parentWorker);
        if (p) p.tools.push({ name: 'Agent', summary: `Hired ${workers.get(ev.workerId).name}: ${ev.description || ''}`, isError: false });
        break;
      }
      case 'worker.reopened': { const w = workers.get(ev.workerId); if (w) w.status = null; break; }
      case 'worker.handback': { const w = workers.get(ev.workerId); if (w && ev.report) w.report = ev.report; break; }
      case 'worker.done': {
        const w = workers.get(ev.workerId);
        if (w) { w.status = ev.status || 'completed'; if (ev.summary) w.summary = ev.summary; }
        break;
      }
      case 'job.message': if (!ev.auto && ev.text) orders.push(ev.text); break;
      case 'job.result': results.push(ev); break;
      default: break;
    }
  }
  const last = results[results.length - 1];
  const end = [...events].reverse().find((e) => e.kind === 'job.end');

  const title = oneLine(meta.title || created.prompt || meta.prompt || 'Shift', 120) || 'Shift';
  const prompt = String(created.prompt || meta.prompt || '').trim();
  const status = (end && end.status) || meta.status || 'running';
  const model = meta.model || meta.modelName || '';
  const mode = meta.mode || created.mode || (demo ? 'demo' : '');
  const folder = meta.cwd || created.cwd || '';
  const duration = meta.durationMs != null ? meta.durationMs : lastT;
  const cost = meta.costUsd != null ? meta.costUsd : last ? last.costUsd : null;

  const facts = [
    meta.createdAt ? fmtWhen(meta.createdAt) : '',
    status + (demo ? ' (demo)' : ''),
    `factory ${meta.profileName || created.profileName || 'Auto'}`,
    model ? `model ${model}` : '',
    mode ? `access ${ACCESS[mode] || mode}` : '',
    folder && folder !== 'demo' ? `folder ${folder}` : '',
    `${fmtDur(duration)} long`,
    `${workers.size} ${workers.size === 1 ? 'worker' : 'workers'}`,
    `${toolCount || meta.tools || 0} tool calls`,
    `${results.length || meta.turns || 0} ${(results.length || meta.turns) === 1 ? 'turn' : 'turns'}`,
    !demo && cost != null && Number.isFinite(Number(cost)) ? `$${Number(cost).toFixed(2)}` : '',
  ].filter(Boolean);

  const out = [`# ${title}`, '', facts.join(' · '), ''];

  out.push('## Order', '', prompt || '_No order text._', '');
  for (const o of orders) out.push(`**Follow-up:** ${String(o).trim()}`, '');

  out.push('## Crew', '');
  if (!workers.size) out.push('_Nobody was hired. The foreman handled this one alone._', '');
  for (const w of workers.values()) {
    const by = w.parent && workers.get(w.parent);
    out.push(`### ${w.name} · ${w.type}`, '');
    const notes = [w.status ? `Status: ${w.status}` : 'Status: still working', by ? `hired by ${by.name}` : '', w.background ? 'ran in the background' : ''].filter(Boolean).join(', ');
    out.push(`**${oneLine(w.description, 200) || 'Worker'}**`, '', notes + '.', '');
    if (w.tools.length) {
      for (const t of w.tools) out.push(`- ${t.name}: ${plain(oneLine(t.summary, 140))}${t.isError ? ' (error)' : ''}`);
      out.push('');
    }
    const report = stripSaves(w.report || w.summary);
    if (report) out.push('**Report**', '', nest(report, 3), '');
  }
  if (foremanTools.length) {
    out.push('**Foreman tool calls**', '');
    for (const t of foremanTools) out.push(`- ${t.name}: ${plain(oneLine(t.summary, 140))}${t.isError ? ' (error)' : ''}`);
    out.push('');
  }

  out.push('## Answer', '');
  const answer = last ? stripSaves(last.result) : '';
  if (last && last.isError) out.push(last.limitHit ? '_The usage limit was hit._' : '_The turn ended with an error._', '');
  out.push(answer ? nest(answer, 2) : '_No answer yet._', '');

  const problems = [];
  for (const w of workers.values()) if (w.status && w.status !== 'completed') problems.push(`- ${w.name} (${oneLine(w.description, 80)}) ended ${w.status}.`);
  for (const w of [{ name: 'Foreman', tools: foremanTools }, ...workers.values()]) {
    for (const t of w.tools) if (t.isError) problems.push(`- ${w.name} · ${t.name} failed: ${plain(oneLine(t.summary, 80))}${t.preview ? ` (${plain(oneLine(t.preview, 120))})` : ''}`);
  }
  const denied = [...new Set(results.flatMap((r) => r.permissionDenials || []))];
  if (denied.length) problems.push(`- Blocked by permissions: ${denied.join(', ')}.`);
  if (end && end.error) problems.push(`- The shift ended with an error: ${oneLine(end.error, 300)}`);
  if (problems.length) out.push('## Problems', '', ...problems, '');

  out.push('---', '', '_Exported from Lotlworks._', '');
  return noEmDash(out.join('\n'));
}

module.exports = { KINDS, buildMarkdown, fmtWhen, stripSaves };

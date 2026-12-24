// Full transcripts from a shift's raw Claude stream (data/jobs/<id>.raw.jsonl). Pure: no fs, no clock.
//
// buildTranscript(rawLines, { worker }) -> { worker, items }
//   worker: an Agent (or Task) tool_use id, a helper's own id (task_id = agent_id: one woken with SendMessage that was
//   hired in an earlier shift), or 'foreman' (lines without a parent_tool_use_id).
//   items, in stream order:
//     { kind: 'prompt', text }                          the worker's ticket (Agent input.prompt), always first
//     { kind: 'text', text }                            assistant text
//     { kind: 'thinking', text }                        only when the raw line carries thinking text
//     { kind: 'tool', id, name, input }                 a tool call with its full input
//     { kind: 'result', toolId, isError, text, truncated }  a tool result, capped at RESULT_CAP characters
// listWorkers(rawLines) -> [{ id, description, subagentType, parent }] from every Agent/Task tool_use and woken helper.
// Lines that do not parse are skipped (a live shift's last line may be half written).

const AGENT_TOOLS = new Set(['Agent', 'Task']);
const RESULT_CAP = 20000;

function parseLines(rawLines) {
  const out = [];
  for (const line of rawLines || []) {
    if (line && typeof line === 'object') { out.push(line); continue; }
    const s = String(line ?? '').trim();
    if (!s) continue;
    try {
      const v = JSON.parse(s);
      if (v && typeof v === 'object' && !Array.isArray(v)) out.push(v);
    } catch { /* skipped */ }
  }
  return out;
}

const blocksOf = (m) => {
  const c = m.message?.content;
  if (Array.isArray(c)) return c.filter((b) => b && typeof b === 'object');
  if (typeof c === 'string' && c.trim()) return [{ type: 'text', text: c }];
  return [];
};

// The same flattening as normalize.js resultPreview, but whitespace is kept and the cap is much higher.
function flattenResult(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c && c.type === 'text' ? String(c.text ?? '') : `[${c && c.type ? c.type : 'item'}]`)).join('\n');
  try { return JSON.stringify(content); } catch { return String(content); }
}

// A helper's start: task_started of an agent task. One helper starts again with the same task_id each time it is woken.
const agentStart = (m) => m.type === 'system' && m.subtype === 'task_started' && m.task_id && (m.task_type === 'local_agent' || m.task_type === 'remote_agent');

function listWorkers(rawLines) {
  const seen = new Map();
  const tasks = new Set();
  for (const m of parseLines(rawLines)) {
    if (agentStart(m) && !tasks.has(m.task_id)) {
      tasks.add(m.task_id);
      // started by its own Agent call: listed there already. Woken from an earlier shift: listed by its own id.
      if (m.tool_use_id && !seen.has(m.tool_use_id)) seen.set(m.task_id, { id: m.task_id, description: String(m.description || 'Worker'), subagentType: String(m.subagent_type || 'general-purpose'), parent: null });
    }
    if (m.type !== 'assistant') continue;
    for (const c of blocksOf(m)) {
      if (c.type !== 'tool_use' || !AGENT_TOOLS.has(c.name) || !c.id || seen.has(c.id)) continue;
      const inp = c.input || {};
      seen.set(c.id, { id: c.id, description: String(inp.description || 'Worker'), subagentType: String(inp.subagent_type || 'general-purpose'), parent: m.parent_tool_use_id || null });
    }
  }
  return [...seen.values()];
}

function buildTranscript(rawLines, { worker } = {}) {
  const lines = parseLines(rawLines);
  const foreman = !worker || worker === 'foreman';
  const items = [];
  const taskId = foreman ? null : (lines.find((m) => agentStart(m) && m.tool_use_id === worker) || {}).task_id;
  const mine = (m) => (foreman ? !m.parent_tool_use_id : m.parent_tool_use_id === worker || m.agent_id === worker);
  const mineStart = (m) => !foreman && agentStart(m) && (m.task_id === worker || m.task_id === taskId);

  if (!foreman) {
    // The ticket comes from the Agent call that hired this worker (on the parent's line, wherever it is).
    for (const m of lines) {
      if (m.type !== 'assistant') continue;
      const c = blocksOf(m).find((b) => b.type === 'tool_use' && b.id === worker);
      if (c) { items.push({ kind: 'prompt', text: String(c.input?.prompt ?? c.input?.description ?? '') }); break; }
    }
  }
  const lastPrompt = () => { for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'prompt') return items[i].text; return null; };

  for (const m of lines) {
    // What it was woken with (its first start repeats the ticket, and then adds nothing)
    if (mineStart(m) && String(m.prompt || '').trim() && String(m.prompt).trim() !== String(lastPrompt() ?? '').trim()) items.push({ kind: 'prompt', text: String(m.prompt) });
    if ((m.type !== 'assistant' && m.type !== 'user') || !mine(m)) continue;
    for (const c of blocksOf(m)) {
      if (m.type === 'assistant') {
        if (c.type === 'text' && String(c.text ?? '').trim()) items.push({ kind: 'text', text: String(c.text) });
        else if (c.type === 'thinking' && String(c.thinking ?? '').trim()) items.push({ kind: 'thinking', text: String(c.thinking) });
        else if (c.type === 'tool_use') items.push({ kind: 'tool', id: c.id || null, name: String(c.name || 'tool'), input: c.input && typeof c.input === 'object' ? c.input : {} });
      } else if (c.type === 'tool_result') {
        const full = flattenResult(c.content);
        const truncated = full.length > RESULT_CAP;
        items.push({ kind: 'result', toolId: c.tool_use_id || null, isError: !!c.is_error, text: truncated ? full.slice(0, RESULT_CAP) : full, truncated });
      } else if (c.type === 'text' && String(c.text ?? '').trim()) {
        // A user line with text: the order itself (or a subagent's opening prompt, which repeats the ticket).
        const text = String(c.text);
        if (text.trim() !== String(lastPrompt() ?? '').trim()) items.push({ kind: 'prompt', text });
      }
    }
  }
  return { worker: foreman ? 'foreman' : worker, items };
}

module.exports = { buildTranscript, listWorkers, flattenResult, RESULT_CAP };

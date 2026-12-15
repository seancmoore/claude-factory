// Turns Claude Code `--output-format stream-json --verbose` lines into factory events.
// One Normalizer per job. feed(rawObject) returns an array of factory events.
//
// Raw shapes (verified against claude 2.1.296, see CLAUDE.md):
//   system/init, system/thinking_tokens, system/task_started|task_progress|task_updated|task_notification,
//   assistant {message.content[text|thinking|tool_use], parent_tool_use_id, agent_id}
//   user {message.content[tool_result|text], parent_tool_use_id}
//   rate_limit_event, result

const { parseReset, isLimitMessage } = require('./limits');

const AGENT_TOOLS = new Set(['Agent', 'Task']);

const STATION_OF = {
  Read: 'archive', Glob: 'archive', Grep: 'archive', LS: 'archive', NotebookRead: 'archive',
  Edit: 'workbench', Write: 'workbench', MultiEdit: 'workbench', NotebookEdit: 'workbench',
  Bash: 'engine', PowerShell: 'engine', BashOutput: 'engine', KillShell: 'engine', Monitor: 'engine', TaskStop: 'engine',
  WebSearch: 'antenna', WebFetch: 'antenna',
  TodoWrite: 'planning', TaskCreate: 'planning', TaskUpdate: 'planning', TaskList: 'planning',
  EnterPlanMode: 'planning', ExitPlanMode: 'planning',
  AskUserQuestion: 'office',
};

function stationFor(name) {
  if (!name) return 'desk';
  if (STATION_OF[name]) return STATION_OF[name];
  if (name.startsWith('mcp__') || name === 'Skill' || name === 'ToolSearch' || name.startsWith('Artifact')) return 'switchboard';
  return 'switchboard';
}

const base = (p) => (p ? String(p).split(/[\\/]/).filter(Boolean).pop() : '');
const clip = (s, n) => {
  s = String(s ?? '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

// Short human label for a tool call, shown in the worker's speech bubble.
function summarize(name, input = {}) {
  switch (name) {
    case 'Read': return `Reading ${base(input.file_path)}`;
    case 'Glob': return `Finding ${clip(input.pattern, 40)}`;
    case 'Grep': return `Searching "${clip(input.pattern, 32)}"`;
    case 'LS': return `Listing ${base(input.path)}`;
    case 'Edit': case 'MultiEdit': return `Editing ${base(input.file_path)}`;
    case 'Write': return `Writing ${base(input.file_path)}`;
    case 'NotebookEdit': return `Editing ${base(input.notebook_path)}`;
    case 'Bash': case 'PowerShell': return `$ ${clip(input.command, 48)}`;
    case 'WebSearch': return `Searching web: ${clip(input.query, 40)}`;
    case 'WebFetch': return `Fetching ${clip((input.url || '').replace(/^https?:\/\//, ''), 44)}`;
    case 'TodoWrite': return `Updating plan (${(input.todos || []).length} items)`;
    case 'Skill': return `Using skill ${clip(input.skill, 30)}`;
    case 'ToolSearch': return 'Loading tools';
    case 'AskUserQuestion': return 'Asking you a question';
    case 'Agent': case 'Task': return `Hiring: ${clip(input.description, 40)}`;
    default:
      if (name.startsWith('mcp__')) {
        const [, server, tool] = name.split('__');
        return `${clip(server.replace(/^claude_ai_/, ''), 18)}: ${clip(tool, 26)}`;
      }
      return clip(name, 40);
  }
}

function resultPreview(content) {
  if (content == null) return '';
  if (typeof content === 'string') return clip(content, 600);
  if (Array.isArray(content)) {
    return clip(content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n'), 600);
  }
  return clip(JSON.stringify(content), 600);
}

// Agent hand-backs arrive wrapped in a harness frame; strip it so the report reads cleanly.
function stripHandback(text) {
  const marker = 'The report follows:';
  const i = text.indexOf(marker);
  if (i === -1) return text;
  return text.slice(i + marker.length).replace(/^\n/, '').replace(/^ {2}/gm, '');
}

function compactInput(input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (typeof v === 'string') out[k] = v.length > 1500 ? v.slice(0, 1500) + '…' : v;
    else if (Array.isArray(v)) out[k] = v.length > 30 ? `[${v.length} items]` : v;
    else out[k] = v;
  }
  return out;
}

class Normalizer {
  constructor() {
    this.workers = new Map(); // tool_use_id -> { id, taskId, done }
    this.taskToWorker = new Map(); // task_id -> tool_use_id
    this.toolOwner = new Map(); // tool_use_id (non-agent) -> worker id or null (foreman)
    this.sessionId = null;
    this.seenUsage = new Set();
  }

  ownerOf(parentToolUseId) {
    return parentToolUseId && this.workers.has(parentToolUseId) ? parentToolUseId : null;
  }

  feed(m) {
    const ev = [];
    const push = (kind, data) => ev.push({ kind, ...data });

    if (m.type === 'system') {
      switch (m.subtype) {
        case 'init':
          this.sessionId = m.session_id;
          push('job.init', {
            sessionId: m.session_id, model: m.model, cwd: m.cwd, permissionMode: m.permissionMode,
            toolCount: (m.tools || []).length, agents: m.agents || [], version: m.claude_code_version,
          });
          break;
        case 'thinking_tokens':
          push('foreman.thinking', { tokens: m.estimated_tokens });
          break;
        case 'task_started': {
          const wid = m.tool_use_id;
          if (!wid) break;
          this.taskToWorker.set(m.task_id, wid);
          const w = this.workers.get(wid);
          if (w) {
            w.taskId = m.task_id;
            if (m.is_backgrounded) w.background = true;
            push('worker.started', { workerId: wid, taskId: m.task_id, background: !!m.is_backgrounded, depth: m.spawn_depth || 1 });
          } else {
            // task_started without a visible tool_use (e.g. nested): register it now
            this.workers.set(wid, { id: wid, taskId: m.task_id, done: false, background: !!m.is_backgrounded });
            push('worker.spawn', {
              workerId: wid, taskId: m.task_id, type: m.subagent_type || 'agent', description: m.description || 'Worker',
              prompt: m.prompt || '', background: !!m.is_backgrounded, depth: m.spawn_depth || 1, parentWorker: null,
            });
          }
          break;
        }
        case 'task_progress': {
          const wid = m.tool_use_id || this.taskToWorker.get(m.task_id);
          if (!wid || !this.workers.has(wid)) break;
          push('worker.progress', {
            workerId: wid, activity: m.description || '', lastTool: m.last_tool_name || null,
            tokens: m.usage?.total_tokens ?? null, toolUses: m.usage?.tool_uses ?? null, durationMs: m.usage?.duration_ms ?? null,
          });
          break;
        }
        case 'task_updated': {
          const wid = this.taskToWorker.get(m.task_id);
          const st = m.patch?.status;
          if (wid && st && ['completed', 'failed', 'killed', 'cancelled', 'error'].includes(st)) {
            push('worker.status', { workerId: wid, status: st });
          }
          break;
        }
        case 'task_notification': {
          const wid = m.tool_use_id || this.taskToWorker.get(m.task_id);
          const w = wid && this.workers.get(wid);
          if (!w || w.done) break;
          w.done = true;
          push('worker.done', {
            workerId: wid, status: m.status || 'completed', summary: m.summary || '',
            tokens: m.usage?.total_tokens ?? null, toolUses: m.usage?.tool_uses ?? null, durationMs: m.usage?.duration_ms ?? null,
          });
          break;
        }
        default:
          break;
      }
      return ev;
    }

    if (m.type === 'assistant') {
      const owner = this.ownerOf(m.parent_tool_use_id);
      for (const c of m.message?.content || []) {
        if (c.type === 'text' && c.text?.trim()) {
          push(owner ? 'worker.text' : 'foreman.text', { workerId: owner, text: c.text });
        } else if (c.type === 'thinking') {
          push(owner ? 'worker.thinking' : 'foreman.thinking', { workerId: owner });
        } else if (c.type === 'tool_use') {
          if (AGENT_TOOLS.has(c.name)) {
            const inp = c.input || {};
            this.workers.set(c.id, { id: c.id, taskId: null, done: false, background: !!inp.run_in_background });
            this.toolOwner.set(c.id, owner);
            push('worker.spawn', {
              workerId: c.id, type: inp.subagent_type || 'general-purpose', description: inp.description || 'Worker',
              prompt: inp.prompt || '', background: !!inp.run_in_background, model: inp.model || null,
              parentWorker: owner, depth: owner ? 2 : 1,
            });
          } else {
            this.toolOwner.set(c.id, owner);
            push(owner ? 'worker.tool' : 'foreman.tool', {
              workerId: owner, toolId: c.id, name: c.name, station: stationFor(c.name),
              summary: summarize(c.name, c.input), input: compactInput(c.input),
            });
          }
        }
      }
      // Each content block arrives as its own line repeating the message usage; count each message once.
      const u = m.message?.usage;
      const msgId = m.message?.id;
      if (u && (!msgId || !this.seenUsage.has(msgId))) {
        if (msgId) this.seenUsage.add(msgId);
        const usage = {
          model: m.message.model || null, output: u.output_tokens || 0, inputRaw: u.input_tokens || 0,
          cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0,
        };
        usage.input = usage.inputRaw + usage.cacheRead + usage.cacheWrite;
        if (owner) push('worker.usage', { workerId: owner, ...usage });
        else push('foreman.usage', usage);
      }
      return ev;
    }

    if (m.type === 'user') {
      const owner = this.ownerOf(m.parent_tool_use_id);
      const content = Array.isArray(m.message?.content) ? m.message.content : [];
      for (const c of content) {
        if (c.type !== 'tool_result') continue;
        const tid = c.tool_use_id;
        if (this.workers.has(tid)) {
          // The Agent tool returned to its caller. Foreground: this is the hand-back report.
          const w = this.workers.get(tid);
          const text = stripHandback(resultPreview(c.content));
          // Background is decided from what we know (run_in_background, task_started.is_backgrounded) or the
          // launch-ack wording itself. Foreground reports often end with "agentId: ..." or mention "background".
          const bgAck = !w.done && (w.background || /^\s*async agent launched/i.test(text));
          if (bgAck) {
            w.background = true;
            push('worker.backgrounded', { workerId: tid });
          } else {
            const fullText = Array.isArray(c.content) ? c.content.map((x) => x.text || '').join('\n') : String(c.content ?? '');
            push('worker.handback', { workerId: tid, isError: !!c.is_error, report: stripHandback(fullText).slice(0, 8000) });
            if (!w.done) {
              w.done = true;
              push('worker.done', { workerId: tid, status: c.is_error ? 'failed' : 'completed', summary: stripHandback(fullText).slice(0, 4000) });
            }
          }
        } else {
          const toolOwner = this.toolOwner.has(tid) ? this.toolOwner.get(tid) : owner;
          push(toolOwner ? 'worker.toolResult' : 'foreman.toolResult', {
            workerId: toolOwner, toolId: tid, isError: !!c.is_error, preview: resultPreview(c.content),
          });
        }
      }
      return ev;
    }

    if (m.type === 'rate_limit_event') {
      const w = m.rate_limit_info?.unifiedWindows || {};
      push('job.rate', {
        fiveHour: w.five_hour?.utilization ?? null, sevenDay: w.seven_day?.utilization ?? null,
        status: m.rate_limit_info?.status,
      });
      return ev;
    }

    if (m.type === 'result') {
      const u = m.usage || {};
      const modelUsage = {};
      for (const [model, mu] of Object.entries(m.modelUsage || {})) {
        modelUsage[model] = {
          costUSD: mu.costUSD ?? null, input: mu.inputTokens || 0, output: mu.outputTokens || 0,
          cacheRead: mu.cacheReadInputTokens || 0, cacheWrite: mu.cacheCreationInputTokens || 0,
        };
      }
      const limitHit = !!m.is_error && isLimitMessage(m.result);
      push('job.result', {
        modelUsage, limitHit, resetAt: limitHit ? parseReset(m.result) : null,
        isError: !!m.is_error, subtype: m.subtype, result: m.result ?? '', costUsd: m.total_cost_usd ?? null,
        durationMs: m.duration_ms ?? null, numTurns: m.num_turns ?? null,
        tokens: { input: (u.input_tokens || 0), cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0, output: u.output_tokens || 0 },
        permissionDenials: (m.permission_denials || []).map((d) => d.tool_name || d.toolName || 'tool'),
        sessionId: m.session_id,
      });
      // The turn is over: foreground workers are finished. Background workers keep running into later turns.
      for (const w of this.workers.values()) {
        if (!w.done && !w.background) { w.done = true; push('worker.done', { workerId: w.id, status: limitHit ? 'paused' : m.is_error ? 'failed' : 'completed', summary: '' }); }
      }
      return ev;
    }

    return ev;
  }

  // Process exited: close out stragglers.
  finish(status) {
    const ev = [];
    const st = status === 'stopped' ? 'killed' : status === 'failed' || status === 'interrupted' ? 'failed' : 'completed';
    for (const w of this.workers.values()) {
      if (!w.done) { w.done = true; ev.push({ kind: 'worker.done', workerId: w.id, status: st, summary: '' }); }
    }
    return ev;
  }
}

module.exports = { Normalizer, stationFor, summarize };

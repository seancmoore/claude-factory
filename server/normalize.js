// Turns Claude Code `--output-format stream-json --verbose` lines into factory events.
// One Normalizer per job. feed(rawObject) returns an array of factory events.
//
// Raw shapes (verified against claude 2.1.296, see docs/NOTES.md):
//   system/init, system/thinking_tokens, system/task_started|task_progress|task_updated|task_notification,
//   assistant {message.content[text|thinking|tool_use], parent_tool_use_id, agent_id}
//   A helper woken with SendMessage (claude 2.1.354): a new task_started with the helper's old task_id, whose tool_use_id
//   is the SendMessage call. Its own lines keep the parent_tool_use_id of the Agent call that first hired it, which may be
//   in an earlier shift; agent_id is always its task_id. So a helper is known by its task_id, never by the waking call.
//   user {message.content[tool_result|text], parent_tool_use_id}
//   rate_limit_event, result

const { parseReset, isLimitMessage } = require('./limits');
const { isConnectionTrouble } = require('./overnight');

const AGENT_TOOLS = new Set(['Agent', 'Task']);
// Tool results that only say a worker was started (or parked at a permission prompt), not its report:
// "Async agent launched successfully", "Cloud agent launched.", "The agent has not finished. It is waiting ...".
const LAUNCH_ACK = /^\s*(async agent launched|cloud agent launched|the agent has not finished)/i;

// A helper the usage limit or the network stopped did not fail, it can be continued: it ends as 'paused'. Claude Code
// (2.1.354) reports it as `failed`, a foreground one is also handed back as if it had finished. Both begin with its own
// words for it. What a helper says about its work (a service that refused the connection) is not looked at.
const isCutOff = (text) => isLimitMessage(text) || isConnectionTrouble(text);
const CUT_RE = /^\s*(?:Agent ".*" failed: )?Agent terminated early due to an (API error: .*)/i;
const cutReason = (text) => { const s = String(text || '').match(CUT_RE)?.[1]; return isCutOff(s) ? clip(s, 200) : ''; };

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
function summarize(name, input) {
  // input can be null (a malformed or empty tool_use); a default parameter only covers undefined.
  if (!input || typeof input !== 'object') input = {};
  name = String(name || 'tool');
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

// Tool input as carried on worker.tool / foreman.tool events (log, SSE, client history, export). The full input
// stays in raw.jsonl for transcripts, so this is clipped all the way down: nested strings, long arrays and deep
// objects, with the whole thing kept to about INPUT_CAP bytes of JSON (a MultiEdit or MCP payload can be megabytes).
const INPUT_CAP = 6000;
function compactValue(v, depth, lim) {
  if (typeof v === 'string') {
    const n = depth <= 1 ? lim.top : lim.nested; // depth 1 = a top-level field of the input
    return v.length > n ? v.slice(0, n) + '…' : v;
  }
  if (v === null || typeof v !== 'object') return v;
  if (depth >= lim.depth) return Array.isArray(v) ? `[${v.length} items]` : '{…}';
  if (Array.isArray(v)) {
    const out = v.slice(0, lim.items).map((x) => compactValue(x, depth + 1, lim));
    if (v.length > lim.items) out.push(`[+${v.length - lim.items} more]`);
    return out;
  }
  const out = {};
  const keys = Object.keys(v);
  for (const k of keys.slice(0, lim.keys)) out[k] = compactValue(v[k], depth + 1, lim);
  if (keys.length > lim.keys) out['…'] = `+${keys.length - lim.keys} more keys`;
  return out;
}
function compactInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const tiers = [
    { top: 1500, nested: 300, items: 10, keys: 40, depth: 3 },
    { top: 400, nested: 80, items: 4, keys: 20, depth: 2 },
    { top: 120, nested: 40, items: 2, keys: 10, depth: 1 },
  ];
  let out;
  for (const lim of tiers) {
    out = compactValue(input, 0, lim);
    if (JSON.stringify(out).length <= INPUT_CAP) return out;
  }
  return out;
}

class Normalizer {
  constructor() {
    this.workers = new Map(); // worker id (the hiring Agent call, or the task_id of a helper from an earlier shift) -> { id, taskId, done, cut, type, job }
    this.taskToWorker = new Map(); // task_id -> worker id
    this.toolOwner = new Map(); // tool_use_id (non-agent) -> worker id or null (foreman)
    this.sessionId = null;
    this.seenUsage = new Map(); // message id -> highest usage seen so far
  }

  // Is some ancestor of w a background worker that has not finished?
  underLiveBackground(w) {
    const seen = new Set();
    for (let p = w.parent && this.workers.get(w.parent); p && !seen.has(p.id); p = p.parent && this.workers.get(p.parent)) {
      seen.add(p.id);
      if (p.background && !p.done) return true;
    }
    return false;
  }

  close(w, status) {
    w.done = true;
    w.cut = status === 'paused';
    w.orphan = this.bossIsDone(w); // as it is now: a boss that finishes later knew of it
    w.told = false;
    return status;
  }

  // Was it hired by a helper that has finished since? One that was cut off itself is still to be continued.
  bossIsDone(w) {
    const boss = w.parent && this.workers.get(w.parent);
    return !!boss && boss.done && !boss.cut;
  }

  // The helpers that did not get to finish: cut off, and (`open`) still at work in a session that may close on them. One
  // hired by another helper is that one's business, unless that one had finished by then: nobody else is left to name it.
  unfinished(open = true) {
    return [...this.workers.values()].filter((w) => (w.cut ? !w.parent || w.orphan : open && !w.done && (!w.parent || this.bossIsDone(w)))).map((w) => ({ id: w.taskId, type: w.type, job: w.job }));
  }

  // A message to the Foreman names those cut off by now.
  tell() {
    for (const w of this.workers.values()) w.told = !!w.cut;
  }

  // The Foreman finished a turn. He knows of the helpers he was told about; one cut off during this turn is news to him still.
  settle() {
    for (const w of this.workers.values()) if (w.told) w.cut = false; else w.told = !!w.cut;
  }

  descendsFrom(w, ancestorId) {
    const seen = new Set();
    for (let p = w.parent; p && !seen.has(p); p = this.workers.get(p)?.parent) {
      if (p === ancestorId) return true;
      seen.add(p);
    }
    return false;
  }

  // Whose line is this? By the hiring call, else by the helper's own id (agent_id is its task_id).
  ownerOf(m) {
    if (!m.parent_tool_use_id) return null;
    if (this.workers.has(m.parent_tool_use_id)) return m.parent_tool_use_id;
    return this.taskToWorker.get(m.agent_id) || null;
  }

  // The worker a task_* line is about: by task_id first, because a woken helper's tool_use_id is the waking call's.
  workerOfTask(m) {
    const wid = this.taskToWorker.get(m.task_id) || m.tool_use_id;
    return wid && this.workers.has(wid) ? wid : null;
  }

  // Is this task_started about a subagent? Newer CLIs say so in task_type, also when a plain tool call (SendMessage)
  // woke it. Older ones send no task_type: then anything whose tool_use_id we saw as a plain tool call is not one.
  isAgentTask(m) {
    if (m.task_type) return m.task_type === 'local_agent' || m.task_type === 'remote_agent';
    return !this.toolOwner.has(m.tool_use_id);
  }

  // stderr: what Claude Code said there during this turn. An error result may be empty.
  feed(m, stderr = '') {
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
          let wid = this.workerOfTask(m) || m.tool_use_id;
          if (!wid) break;
          const w = this.workers.get(wid);
          // Shells, monitors and MCP tasks get task_started too (task_type local_bash, mcp_task, ...). Their
          // tool_use_id is a plain tool call, not a worker: leave them alone.
          if (!w && !this.isAgentTask(m)) break;
          // Woken by a plain tool call, and hired before this shift began: known by its own id, the call keeps its own.
          const woken = !w && this.toolOwner.has(wid);
          if (woken) wid = m.task_id;
          this.taskToWorker.set(m.task_id, wid);
          if (w) {
            w.taskId = m.task_id;
            if (m.is_backgrounded) w.background = true;
            if (w.done) {
              w.done = w.cut = false;
              push('worker.reopened', {
                workerId: wid, taskId: m.task_id, type: m.subagent_type || 'agent', description: m.description || 'Worker', prompt: m.prompt || '', background: !!w.background,
              });
              break;
            }
            push('worker.started', { workerId: wid, taskId: m.task_id, background: !!m.is_backgrounded, depth: m.spawn_depth || 1 });
          } else {
            // task_started without a visible tool_use (e.g. nested): register it now
            const pw = m.parent_task_id ? this.taskToWorker.get(m.parent_task_id) : null;
            const parentWorker = pw && this.workers.has(pw) ? pw : null;
            this.workers.set(wid, { id: wid, taskId: m.task_id, done: false, background: !!m.is_backgrounded, parent: parentWorker, type: m.subagent_type || 'agent', job: clip(m.description || 'Worker', 120) });
            push('worker.spawn', {
              workerId: wid, taskId: m.task_id, type: m.subagent_type || 'agent', description: m.description || 'Worker',
              prompt: m.prompt || '', background: !!m.is_backgrounded, depth: m.spawn_depth || (parentWorker ? 2 : 1), parentWorker,
              ...(woken ? { woken: true } : {}),
            });
          }
          break;
        }
        case 'task_progress': {
          const wid = this.workerOfTask(m);
          if (!wid) break;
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
          const wid = this.workerOfTask(m);
          const w = wid && this.workers.get(wid);
          if (!w || w.done) break;
          const reason = cutReason(m.summary), status = this.close(w, reason ? 'paused' : m.status || 'completed');
          push('worker.done', {
            workerId: wid, status, ...(reason ? { reason, summary: '' } : { summary: m.summary || '' }), // Claude Code's own text calls it failed
            tokens: m.usage?.total_tokens ?? null, toolUses: m.usage?.tool_uses ?? null, durationMs: m.usage?.duration_ms ?? null,
          });
          // Its foreground helpers cannot outlive it (normally their hand-backs came first): close any left open.
          for (const x of this.workers.values()) {
            if (x.done || x.background || !this.descendsFrom(x, wid) || this.underLiveBackground(x)) continue;
            push('worker.done', { workerId: x.id, status: this.close(x, status), summary: '' });
          }
          break;
        }
        default:
          break;
      }
      return ev;
    }

    if (m.type === 'assistant') {
      const owner = this.ownerOf(m);
      for (const c of m.message?.content || []) {
        if (c.type === 'text' && c.text?.trim()) {
          push(owner ? 'worker.text' : 'foreman.text', { workerId: owner, text: c.text });
        } else if (c.type === 'thinking') {
          push(owner ? 'worker.thinking' : 'foreman.thinking', { workerId: owner });
        } else if (c.type === 'tool_use') {
          if (AGENT_TOOLS.has(c.name)) {
            const inp = c.input || {};
            this.toolOwner.set(c.id, owner);
            const known = this.workers.get(c.id);
            if (known) {
              // task_started got here first and already spawned this worker: keep its task id and background flag.
              if (inp.run_in_background) known.background = true;
              if (owner && !known.parent) known.parent = owner;
              push('worker.update', {
                workerId: c.id, type: inp.subagent_type || 'general-purpose', description: inp.description || 'Worker',
                prompt: inp.prompt || '', background: !!known.background, model: inp.model || null, parentWorker: owner,
              });
              continue;
            }
            this.workers.set(c.id, { id: c.id, taskId: null, done: false, background: !!inp.run_in_background, parent: owner, type: inp.subagent_type || 'general-purpose', job: clip(inp.description || 'Worker', 120) });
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
      // Each content block arrives as its own line repeating the message usage, and earlier lines can carry a
      // partial output_tokens. Keep the highest count seen per message id and emit only the growth, so the sum of
      // usage events is the message's final usage, counted once.
      const u = m.message?.usage;
      const msgId = m.message?.id;
      if (u) {
        const cur = {
          output: u.output_tokens || 0, inputRaw: u.input_tokens || 0,
          cacheRead: u.cache_read_input_tokens || 0, cacheWrite: u.cache_creation_input_tokens || 0,
        };
        const prev = msgId ? this.seenUsage.get(msgId) : null;
        const usage = { model: m.message.model || null };
        let grew = !prev;
        for (const k of Object.keys(cur)) {
          const top = prev ? Math.max(prev[k], cur[k]) : cur[k];
          usage[k] = prev ? top - prev[k] : top;
          if (usage[k] > 0) grew = true;
          cur[k] = top;
        }
        if (msgId) this.seenUsage.set(msgId, cur);
        if (grew) {
          usage.input = usage.inputRaw + usage.cacheRead + usage.cacheWrite;
          if (owner) push('worker.usage', { workerId: owner, ...usage });
          else push('foreman.usage', usage);
        }
      }
      return ev;
    }

    if (m.type === 'user') {
      const owner = this.ownerOf(m);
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
          // An error is never a launch ack: a background launch that failed (unknown type, subagent limit, denied)
          // has no task and no notification coming, so it is handed back as failed right here.
          // A fast background worker can finish (task_notification) before its launch ack arrives: the ack is still
          // never a report, it is just dropped.
          const bgAck = !c.is_error && (w.background || LAUNCH_ACK.test(text));
          if (bgAck) {
            w.background = true;
            if (!w.done) push('worker.backgrounded', { workerId: tid });
          } else {
            const fullText = Array.isArray(c.content) ? c.content.map((x) => x.text || '').join('\n') : String(c.content ?? '');
            const report = stripHandback(fullText), reason = cutReason(report), cut = reason ? { reason } : {};
            push('worker.handback', { workerId: tid, isError: !!c.is_error, report: report.slice(0, 8000), ...cut });
            if (!w.done) {
              push('worker.done', { workerId: tid, status: this.close(w, reason ? 'paused' : c.is_error ? 'failed' : 'completed'), summary: report.slice(0, 4000), ...cut });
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
      const at = (x) => (x?.resetsAt > 0 ? x.resetsAt * 1000 : null);
      push('job.rate', {
        fiveHour: w.five_hour?.utilization ?? null, sevenDay: w.seven_day?.utilization ?? null,
        fiveHourReset: at(w.five_hour), sevenDayReset: at(w.seven_day),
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
        // A run that never got as far as init (offline, say) reports a made-up session: nothing can be resumed from it.
        sessionId: this.sessionId ? m.session_id : null,
      });
      // The turn is over: foreground workers are finished. Background workers keep running into later turns, and so
      // do the helpers they hired (foreground to their parent, but the parent is still running them).
      const end = !m.is_error ? 'completed' : isCutOff(m.result || stderr) ? 'paused' : 'failed';
      for (const w of this.workers.values()) {
        if (!w.done && !w.background && !this.underLiveBackground(w)) push('worker.done', { workerId: w.id, status: this.close(w, end), summary: '' });
      }
      return ev;
    }

    return ev;
  }

  // Process exited: close out stragglers. paused: the shift waits for the usage limit or the connection and goes on later.
  finish(status, paused = false) {
    const ev = [];
    const st = status === 'stopped' ? 'killed' : paused ? 'paused' : status === 'failed' || status === 'interrupted' ? 'failed' : 'completed';
    for (const w of this.workers.values()) {
      if (!w.done) ev.push({ kind: 'worker.done', workerId: w.id, status: this.close(w, st), summary: '' });
    }
    return ev;
  }
}

module.exports = { Normalizer, stationFor, summarize };

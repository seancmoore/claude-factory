'use strict';
// Standing orders: work that goes on until the owner stops it. Each round is a new Claude session that reads a short state
// file, does one batch, saves and ends; the next round starts by itself. A new session every time, never --resume: a
// resumed session sends its whole history again, and a long one costs more to reopen than a round of work does.
// Pure; index.js keeps the timers and starts the shifts.
const crypto = require('crypto');

const MIN = 60000;
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

// A new order, or `old` with the fields `body` names changed.
function clean(body, old = null) {
  const b = { ...(old || {}), ...(body || {}) };
  const o = {
    id: old ? old.id : 'so-' + crypto.randomBytes(3).toString('hex'),
    title: text(b.title, 60), prompt: text(b.prompt, 20000), cwd: text(b.cwd, 500), stateFile: text(b.stateFile, 500),
    mode: ['readonly', 'edits', 'full'].includes(b.mode) ? b.mode : 'edits',
    effort: EFFORTS.includes(b.effort) ? b.effort : '',
    profileId: text(b.profileId, 80) || 'auto',
    maxWorkers: Math.max(0, Math.min(64, Number(b.maxWorkers) || 0)),
    allTools: b.allTools === true, // also connectors (MCP), skills and every other tool: a dearer start for each round
    on: old ? old.on : true, round: old ? old.round : 0, weak: old ? old.weak : 0, idle: old ? old.idle : 0,
    lastJobId: old ? old.lastJobId : null, createdAt: old ? old.createdAt : Date.now(),
  };
  if (!o.prompt) throw bad('The order is empty');
  if (!o.cwd) throw bad('A standing order needs a folder');
  if (!o.stateFile) throw bad('A standing order needs a state file');
  if (o.mode === 'readonly') throw bad('A standing order has to write its state file: give it Read + edit or Full access');
  if (!o.title) o.title = o.prompt.replace(/\s+/g, ' ').slice(0, 60);
  return o;
}

// What a round costs is mostly its conversation, sent again with every step. So: a small start, short waits, short outputs.
const LEAN_TOOLS = ['Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'Agent', 'SendMessage', 'TaskStop', 'WebSearch', 'WebFetch'];
const LEAN_ARGS = ['--strict-mcp-config', '--disable-slash-commands', '--tools', LEAN_TOOLS.join(',')];
const LEAN_ENV = { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' };
const ROUND_ENV = {
  CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000', // it summarises itself here instead of growing on
  CLAUDE_CODE_PROMPT_CACHE_TTL: '5m', // the hour-long cache costs more to write and rounds rarely pause
};
// For every shift. The workers' cache lives 5 minutes: a command that holds one up for longer makes it pay for its whole
// conversation again. After 4.5 minutes the command goes on in the background. A worker in the foreground hears of
// its end only while it is still at work, and its report stops the command: the working rules (crew.js) tell it to wait. Where the owner has
// switched background tasks off there is nothing to move to and the command would be killed, so there the limit stays theirs.
function shiftEnv(own = {}) {
  const noBackground = !/^(|0|false|no|off)$/i.test(String(own.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS ?? '').trim());
  return noBackground ? {} : { BASH_MAX_TIMEOUT_MS: '270000' };
}

const IDLE_WORD = 'ROUND: NOTHING LEFT';
function roundPrompt(o, round) {
  return `${o.prompt}

---
This is round ${round} of a standing order. It repeats until the owner stops it, and every round is a new session with no memory of the last.
1. Read ${o.stateFile} first. It says what is done, what is next and what to avoid. Do not re-read old transcripts, whole logs or files it does not point to.
2. Do ONE batch: the next items in it, sized to finish in about 30 to 60 minutes. Save results as you go, because a usage limit can cut a round off at any moment.
3. Before you finish, rewrite ${o.stateFile} (under 6 KB, replace old news instead of adding to it): done, next steps in order, dead ends, anything only the owner can decide.
4. No single command or wait over 4 minutes: run longer work in the background with its output in a file, and look at it in between. Print only what you need: count, grep or tail instead of whole outputs.
5. Wait for every worker and background command, and close what you started (browsers, servers). Then answer in at most 6 lines: what changed, with numbers.
Never wait for the owner: note the question in the state file and go on with something else. If there is truly nothing useful left to do now, end your answer with the line "${IDLE_WORD}".`;
}

// How long until the next round, and the counters that decide it. Failures and very short rounds back off, so a broken order
// cannot burn through a usage limit; so does an order that says it has nothing left.
function next(o, { isError, result, ms }) {
  if (!isError && String(result || '').includes(IDLE_WORD)) return { wait: Math.min(240, 30 * 2 ** o.idle) * MIN, weak: 0, idle: Math.min(8, o.idle + 1) };
  if (isError || ms < 2 * MIN) return { wait: Math.min(60, 2 * 2 ** o.weak) * MIN, weak: Math.min(8, o.weak + 1), idle: 0 };
  return { wait: 1000, weak: 0, idle: 0 };
}

// Is this round stuck? `quiet`: ms (awake) since it said something or was told something. While a turn, a worker or a
// background command is `open` the patience is long: the longest silence of a working turn in 110 real shifts was about 10
// minutes. The short limit is for one that never said a word, and for one that has nothing open and was told to end but does
// not (a program it started may hold it). Ordinary shifts are the owner's: a dev server may run there on purpose.
const HUNG_MS = Number(process.env.FACTORY_HUNG_MS || 45 * MIN);
const DEAD_MS = Number(process.env.FACTORY_DEAD_MS || 10 * MIN);
function stuck({ round, turn, spoke, closing, open, quiet }) {
  if (!round) return null;
  if (turn) return spoke ? (quiet > HUNG_MS ? 'hung' : null) : quiet > DEAD_MS ? 'mute' : null;
  return closing && quiet > (open ? HUNG_MS : DEAD_MS) ? 'unclosed' : null;
}
const mins = (ms) => `${Math.round(ms / MIN)} minutes`;
const STUCK_TEXT = {
  hung: `The factory stopped this round: it had said nothing for ${mins(HUNG_MS)} in the middle of its work. The next one starts by itself.`,
  mute: `The factory stopped this round: it never said a word in ${mins(DEAD_MS)}. The next one starts by itself.`,
  unclosed: 'The factory ended this round: it had answered, but something it had started kept it open.',
};

// How long a restart waits before it is given up, because planned rounds stand still meanwhile (index.js tryRestart). A round
// is asked to take 30 to 60 minutes, so 90 cover a long one. When only ordinary shifts are left it is 20: one that waits
// for an order is clocked out after 10, so what is still there after 20 is really at work and can go on for hours.
const RESTART_MAX_MS = Number(process.env.FACTORY_RESTART_MAX_MS || 90 * MIN);
const RESTART_ALONE_MS = Number(process.env.FACTORY_RESTART_ALONE_MS || 20 * MIN);
function restartGivenUp({ waited, alone, titles = [] }) {
  const who = titles.length ? ` (${titles.map((s) => `"${String(s).slice(0, 60)}"`).join(', ')})` : '';
  if (alone > RESTART_ALONE_MS) return `an ordinary shift${who} was still at work after ${mins(alone)}`;
  return waited > RESTART_MAX_MS ? `the running shifts${who} were not done after ${mins(waited)}` : null;
}

const load = (list) => (Array.isArray(list) ? list : []).filter((o) => o && o.id && o.prompt && o.cwd && o.stateFile);
const publicOrder = ({ prompt, ...o }) => o;

module.exports = { stuck, STUCK_TEXT, restartGivenUp, clean, roundPrompt, next, load, publicOrder, IDLE_WORD, LEAN_ARGS, LEAN_ENV, ROUND_ENV, shiftEnv };

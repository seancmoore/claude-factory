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

const IDLE_WORD = 'ROUND: NOTHING LEFT';
function roundPrompt(o, round) {
  return `${o.prompt}

---
This is round ${round} of a standing order. It repeats until the owner stops it, and every round is a new session with no memory of the last.
1. Read ${o.stateFile} first. It says what is done, what is next and what to avoid. Do not re-read old transcripts, whole logs or files it does not point to.
2. Do ONE batch: the next items in it, sized to finish in about 30 to 60 minutes. Save results as you go, because a usage limit can cut a round off at any moment.
3. Before you finish, rewrite ${o.stateFile} (under 6 KB, replace old news instead of adding to it): done, next steps in order, dead ends, anything only the owner can decide.
4. Wait for every worker and background command, and close what you started (browsers, servers). Then answer in at most 6 lines: what changed, with numbers.
Never wait for the owner: note the question in the state file and go on with something else. If there is truly nothing useful left to do now, end your answer with the line "${IDLE_WORD}".`;
}

// How long until the next round, and the counters that decide it. Failures and very short rounds back off, so a broken order
// cannot burn through a usage limit; so does an order that says it has nothing left.
function next(o, { isError, result, ms }) {
  if (!isError && String(result || '').includes(IDLE_WORD)) return { wait: Math.min(240, 30 * 2 ** o.idle) * MIN, weak: 0, idle: Math.min(8, o.idle + 1) };
  if (isError || ms < 2 * MIN) return { wait: Math.min(60, 2 * 2 ** o.weak) * MIN, weak: Math.min(8, o.weak + 1), idle: 0 };
  return { wait: MIN, weak: 0, idle: 0 };
}

const load = (list) => (Array.isArray(list) ? list : []).filter((o) => o && o.id && o.prompt && o.cwd && o.stateFile);
const publicOrder = ({ prompt, ...o }) => o;

module.exports = { clean, roundPrompt, next, load, publicOrder, IDLE_WORD };

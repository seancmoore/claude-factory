// Polish round 4 (WS2) render rules. scene3d.js needs a browser, so the pure helpers are cut out of its source and
// run on plain objects: who a crowded room's chip counts, and whose name pill is gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'scene3d.js'), 'utf8').replace(/\r\n/g, '\n');
// The body of the block that starts at `head` (a function header ending in `{`).
function body(head) {
  const start = SRC.indexOf(head);
  assert.ok(start >= 0, `${head} found in scene3d.js`);
  let depth = 0, i = start + head.length - 1, end = i;
  for (; end < SRC.length; end++) { if (SRC[end] === '{') depth++; else if (SRC[end] === '}' && --depth === 0) break; }
  return SRC.slice(i + 1, end);
}
const tagGone = new Function('w', body('function tagGone(w) {'));
const toolRooms = new Set(JSON.parse(SRC.match(/const CROWD_TOOL = new Set\((\[[^\]]*\])\)/)[1].replace(/'/g, '"')));
const crowdCountable = new Function('tagGone', 'CROWD_TOOL', `return function (w, room, occ, occHide) {${body('function crowdCountable(w, room, occ, occHide) {')}}`)(tagGone, toolRooms);

// a worker at a station with its tool open
const at = (o = {}) => ({ state: 'work', cur: { kind: 'tool' }, path: [], alpha: 1, ...o });

test('crowd chip: a tool room counts only present, visible workers with a tool open there', () => {
  assert.ok(toolRooms.has('engine') && toolRooms.has('archive'), 'the tool rooms are listed');
  assert.ok(!toolRooms.has('pods') && !toolRooms.has('lobby'), 'Crew Desks and the Lobby are not tool rooms');
  assert.equal(crowdCountable(at(), 'engine', 0, 0.6), true, 'running a tool at the station');
  assert.equal(crowdCountable(at({ doneQueued: true }), 'engine', 0, 0.6), false, 'done: wears the check mark, not "running"');
  assert.equal(crowdCountable(at({ cur: { kind: 'exit' }, state: 'idle' }), 'engine', 0, 0.6), false, 'clocking out');
  assert.equal(crowdCountable(at({ cur: { kind: 'exit' }, alpha: 0.4 }), 'engine', 0, 0.6), false, 'fading out');
  assert.equal(crowdCountable(at({ state: 'think', cur: { kind: 'think' } }), 'engine', 0, 0.6), false, 'thinking, no tool open');
  assert.equal(crowdCountable(at({ state: 'idle', cur: null }), 'engine', 0, 0.6), false, 'idle, no tool open');
  assert.equal(crowdCountable(at({ path: [{ x: 1, y: 2 }] }), 'engine', 0, 0.6), false, 'walking');
  assert.equal(crowdCountable(at({ state: 'hidden' }), 'engine', 0, 0.6), false, 'not on the floor');
  assert.equal(crowdCountable(at({ gone: true }), 'engine', 0, 0.6), false, 'gone');
  assert.equal(crowdCountable(at(), 'engine', 0.8, 0.6), false, 'hidden behind a wall or a machine');
  assert.equal(crowdCountable(at(), 'engine', 0.4, 0.6), true, 'partly hidden still counts');
});

test('crowd chip: Crew Desks counts everyone visibly at their place, not those leaving or hidden', () => {
  assert.equal(crowdCountable(at({ state: 'think', cur: { kind: 'think' } }), 'pods', 0, 0.6), true, 'thinking at the desk');
  assert.equal(crowdCountable(at({ state: 'idle', cur: null }), 'pods', 0, 0.6), true, 'standing at the desk');
  assert.equal(crowdCountable(at({ state: 'idle', cur: null, doneQueued: true }), 'pods', 0, 0.6), false, 'done');
  assert.equal(crowdCountable(at({ state: 'idle', cur: null }), 'pods', 1, 0.6), false, 'hidden by the desk row or a wall');
  // the chip's number is the number of counted workers in the room: 2 visible + 1 hidden + 1 done = "2"
  const room = [at({ state: 'think', cur: { kind: 'think' } }), at({ state: 'idle', cur: null }), at({ state: 'idle', cur: null }), at({ state: 'idle', cur: null, doneQueued: true })];
  const occ = [0, 0.2, 1, 0];
  assert.equal(room.filter((w, i) => crowdCountable(w, 'pods', occ[i], 0.6)).length, 2);
});

test('name pills: none for a worker off the floor or fading out at the time clock', () => {
  assert.equal(tagGone(at()), false);
  assert.equal(tagGone(at({ gone: true })), true);
  assert.equal(tagGone(at({ state: 'hidden' })), true);
  assert.equal(tagGone(at({ state: 'gone' })), true);
  assert.equal(tagGone(at({ cur: { kind: 'exit' }, alpha: 0.5 })), true);
  assert.equal(tagGone(at({ cur: { kind: 'exit' }, alpha: 1 })), false, 'walking to the clock still has a name');
});

test('crowd entries taken from the pool start empty (a stale worker list over-counted "4 running")', () => {
  const fn = body('  crowdRooms() {');
  assert.match(fn, /pool\.pop\(\) \|\| \{ ws: \[\], feet: \[\] \}\)\); c\.ws\.length = 0; c\.feet\.length = 0;/);
  assert.match(fn, /crowdCountable\(w, r, v\.occ \|\| 0, OCC_HIDE\)/, 'the room chip counts through crowdCountable');
});

test('name pills ride on the drawn head and nudge at most 6 px', () => {
  const nudge = +SRC.match(/TAG_NUDGE = (\d+)/)[1];
  assert.ok(nudge <= 6);
  const offs = JSON.parse(SRC.match(/const OFF_TAG = (\[.*\]);/)[1].replace(/TAG_NUDGE/g, String(nudge)));
  for (const [dx, dy] of offs) assert.ok(Math.hypot(dx, dy) <= Math.hypot(6, 4) + 1e-9 && Math.abs(dx) <= 6 && Math.abs(dy) <= 6);
  const loop = body('  renderOverlay() {');
  assert.match(loop, /const top = show && this\.headTop\(v\.parts\);/, 'anchored on the head-top this frame');
  assert.doesNotMatch(loop, /tagQ\.push\(\{[^}]*y: Math\.round\(feet\[1\] \+ 6\)/, 'no longer under the feet');
});

test('the floor fit keeps the whole slab (no crop)', () => {
  assert.match(SRC, /const fitCrop = \(\) => 0;/);
  const fm = +SRC.match(/const FIT_MARGIN = (\d+)/)[1];
  assert.ok(fm >= 12, 'at least 12 px margin');
});

test('a room label counts everybody you can see in the room, walkers too', () => {
  const one = SRC.match(/function headCountable\(w\) \{.*\}/)[0];
  const f = new Function('tagGone', `${one}; return headCountable;`)(tagGone);
  assert.equal(f(at({ state: 'think', cur: { kind: 'think' } })), true, 'thinking counts');
  assert.equal(f(at({ doneQueued: true })), true, 'done but still standing there');
  assert.equal(f(at({ path: [{ x: 1, y: 2 }] })), true, 'walking through');
  assert.equal(f(at({ cur: { kind: 'exit' }, state: 'idle' })), true, 'leaving, still in sight');
  assert.equal(f(at({ state: 'hidden' })), false);
  assert.match(SRC, /const n = key === 'office' \? 0 : heads\[key\] \|\| 0;/, 'one rule, crowded or not');
});

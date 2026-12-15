// Regression tests for sim audit pass 1: hidden sub-hires, slow-frame catch-up, long tools, and finished
// workers who never got a desk.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SIM_FILE = path.join(__dirname, '..', 'public', 'sim.js');
let loading = null;
const loadSim = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(SIM_FILE).toString('base64')).then((mod) => ({ mod }), (e) => ({ mod: null, why: e.message })));
const simTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await loadSim();
  if (!mod) assert.fail(`cannot import public/sim.js on Node ${process.version}: ${why}`); // a load error fails, never skips
  assert.equal(typeof mod.FloorSim, 'function', 'sim.js exports FloorSim');
  assert.ok(Number.isInteger(mod.DESK_PLACES) && mod.DESK_PLACES > 0, 'sim.js exports DESK_PLACES');
  await fn(mod, t);
});

const DT = 1 / 30;
const FROZEN = { now: () => 0 };
const worker = (id, extra = {}) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'job ' + id, ...extra });
function step(sim, seconds, each) { for (let i = 0; i < Math.ceil(seconds / DT); i++) { sim.update(DT); if (each) each(); } }
function stepUntil(sim, cond, seconds = 60) { for (let i = 0; i < seconds / DT && !cond(); i++) sim.update(DT); return cond(); }

simTest('a sub-hire with thinking and a tool queued before its first step stays hidden until its walk starts', ({ FloorSim }) => {
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('P'));
  step(sim, 8);
  sim.tool('P', { toolId: 'p1', station: 'archive', summary: 'Reading', name: 'Read' });
  assert.ok(stepUntil(sim, () => sim.workers.get('P').state === 'work'), 'the parent is working in the archive');
  sim.spawn(worker('C', { parentWorker: 'P' }));
  sim.thinking('C');
  sim.tool('C', { toolId: 'c1', station: 'engine', summary: '$ ls', name: 'Bash' });
  const c = sim.workers.get('C');
  let shown = false;
  step(sim, 15, () => {
    const visible = sim.solids().some((s) => s.id === 'C');
    assert.equal(visible, c.state !== 'hidden');
    if (visible && !shown) { shown = true; assert.ok(c.walk && c.walk.started, `C appeared in state ${c.state} without a planned walk in`); }
  });
  assert.ok(shown, 'C did come in');
  assert.ok(!c.queue.some((q) => q.kind === 'think') , 'the thinking that waited behind the tool has run');
  assert.equal(sim.squeezes, 0);
});

simTest('a steady 10 fps tab keeps the floor on wall time (the renderer clamps dt to 50 ms)', ({ FloorSim }) => {
  for (const fps of [10, 15, 30]) {
    const clock = { t: 0 };
    const sim = new FloorSim({ now: () => clock.t });
    sim.update(0.05);
    const frames = fps * 20;
    for (let i = 0; i < frames; i++) { clock.t += 1000 / fps; sim.update(Math.min(0.05, 1 / fps)); }
    assert.ok(Math.abs(sim.time - (0.05 + 20)) < 0.01, `${fps} fps: 20 s of wall time is ${sim.time.toFixed(2)} s of floor time`);
  }
  // Frame jitter (dt measured on another clock than now()) does not add up to the floor running fast.
  const clock = { t: 0 };
  const sim = new FloorSim({ now: () => clock.t });
  sim.update(0.016);
  for (let i = 0; i < 600; i++) { clock.t += i % 2 ? 13 : 20; sim.update(i % 2 ? 0.02 : 0.013); }
  assert.ok(Math.abs(sim.time - (0.016 + 300 * 0.033)) < 0.03, `jittery frames stay on wall time (got ${sim.time.toFixed(3)})`);
});

simTest('a tool still running after 45 s keeps its worker at the station until the result arrives', ({ FloorSim }) => {
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  step(sim, 8);
  sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ npm test', name: 'Bash' });
  const a = sim.workers.get('a');
  assert.ok(stepUntil(sim, () => a.state === 'work'));
  step(sim, 120);
  assert.equal(a.state, 'work', 'still working two minutes in');
  assert.equal(a.cur && a.cur.toolId, 't1');
  assert.equal(a.spot.room, 'engine');
  sim.toolResult('a', 't1', true);
  step(sim, 0.5);
  assert.notEqual(a.cur && a.cur.toolId, 't1', 'the result closes the tool');
  assert.equal(a.bubble && a.bubble.kind, 'err', 'and its error is shown');
});

simTest('a finished worker who never got a desk still hands in the report and clocks out', ({ FloorSim, DESK_PLACES }) => {
  const sim = new FloorSim(FROZEN);
  const ids = [];
  for (let i = 0; i <= DESK_PLACES; i++) { ids.push('w' + i); sim.spawn(worker('w' + i)); }
  step(sim, 40);
  const last = sim.workers.get(ids[DESK_PLACES]);
  assert.equal(last.hasDesk, false, 'the last hire is waiting outside for a place');
  assert.equal(last.state, 'hidden');
  sim.done(last.id, 'completed');
  let delivered = false;
  sim.onDeliver = (w) => { if (w === last) delivered = true; };
  assert.ok(stepUntil(sim, () => last.gone, 60), 'the deskless worker clocks out');
  assert.ok(delivered, 'and delivered the report first');
  for (const id of ids.slice(0, DESK_PLACES)) assert.equal(sim.workers.get(id).hasDesk, true);
  assert.equal(sim.deskUse.filter((x) => x === last.id).length, 0, 'it never took a desk');
  assert.equal(sim.squeezes, 0);
});

// Sim audit pass 2: parallel tool results, settle() for workers with no desk, opt-in spread-out catch-up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SIM_FILE = path.join(__dirname, '..', 'public', 'sim.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(SIM_FILE).toString('base64')));
const worker = (id) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'job ' + id });

function clocked(FloorSim, opts = {}) {
  const clock = { t: 0 };
  const sim = new FloorSim({ now: () => clock.t, ...opts });
  const run = (s) => { for (let i = 0; i < Math.round(s * 30); i++) { clock.t += 1000 / 30; sim.update(1 / 30); } };
  return { sim, clock, run };
}

test('parallel tool calls: a tool closed before its result gets no check mark, and its later failure shows', async () => {
  const { FloorSim } = await load();
  const { sim, run } = clocked(FloorSim);
  sim.spawn(worker('a'));
  run(12);
  const floats = [];
  const orig = sim.floatText.bind(sim);
  sim.floatText = (x, y, text, ...rest) => { floats.push(text); return orig(x, y, text, ...rest); };
  sim.tool('a', { toolId: 'build', station: 'engine', summary: 'npm run build' });
  sim.tool('a', { toolId: 'read', station: 'archive', summary: 'Read x' });
  run(10);
  assert.equal(sim.workers.get('a').cur && sim.workers.get('a').cur.toolId, 'read', 'moved on to the second call');
  assert.deepEqual(floats, [], 'no result yet, so no check mark for the build');
  sim.toolResult('a', 'build', true);
  assert.ok(floats.includes('!'), 'the failed build is shown');
  assert.equal(floats.filter((f) => f === '✓').length, 0);
  sim.toolResult('a', 'build', true);
  assert.equal(floats.filter((f) => f === '!').length, 1, 'shown once');
  sim.toolResult('a', 'read', false);
  run(5);
  assert.equal(floats.filter((f) => f === '✓').length, 1, 'only the read gets a check');
});

test('settle(): a worker with no Crew Desks place keeps only the walk in and an unfinished last tool', async () => {
  const { FloorSim, DESK_PLACES } = await load();
  const { sim, run } = clocked(FloorSim);
  sim.update(0.05);
  sim.instant = true;
  const ST = ['archive', 'engine', 'workbench', 'antenna', 'planning'];
  const n = DESK_PLACES + 2;
  for (let i = 0; i < n; i++) {
    const id = 'w' + i;
    sim.spawn(worker(id));
    for (let k = 0; k < 8; k++) {
      sim.tool(id, { toolId: id + 't' + k, station: ST[k % 5], summary: 's' + k });
      if (!(i === n - 1 && k === 7)) sim.toolResult(id, id + 't' + k, false); // the last worker's last tool is still running
    }
  }
  sim.settle();
  sim.instant = false;
  const late = sim.workers.get('w' + DESK_PLACES);
  const last = sim.workers.get('w' + (n - 1));
  assert.equal(late.hasDesk, false);
  assert.equal(late.queue.filter((a) => a.kind === 'tool').length, 0, 'finished tools are not replayed');
  assert.ok(late.queue.some((a) => a.kind === 'settle'), 'still walks in to a desk later');
  assert.deepEqual(last.queue.filter((a) => a.kind === 'tool').map((a) => a.toolId), ['w' + (n - 1) + 't7'], 'only the running tool is kept');

  sim.done('w0', 'completed');
  sim.done('w1', 'completed');
  const visits = [];
  let prev = null;
  for (let i = 0; i < 1800; i++) {
    run(1 / 30);
    const c = late.cur;
    if (c && c.kind === 'tool' && c.arrived && c !== prev) { visits.push(c.station); prev = c; }
  }
  assert.deepEqual(visits, [], 'the late worker does not act out old tools');
  assert.ok(late.hasDesk, 'got a freed desk');
  assert.equal(sim.squeezes, 0);
});

test('opts.catchupSlices spreads a long catch-up over frames without losing floor time', async () => {
  const { FloorSim, CATCHUP_STEP } = await load();
  const { sim, clock } = clocked(FloorSim, { catchupSlices: 100 });
  sim.update(0.05);
  clock.t += 30000;
  sim.update(0.05);
  assert.ok(Math.abs(sim.time - (0.05 + 100 * CATCHUP_STEP + 0.05)) < 1e-6, `one frame runs at most 100 slices (got ${sim.time})`);
  assert.equal(sim.quiet, false);
  for (let i = 0; i < 10; i++) { clock.t += 50; sim.update(0.05); }
  assert.ok(Math.abs(sim.time - (0.05 + 30.5)) < 1e-6, `the rest is played over the next frames (got ${sim.time})`);
  // Off by default: the whole catch-up runs in one frame, as before.
  const one = clocked(FloorSim);
  one.sim.update(0.05);
  one.clock.t += 30000;
  one.sim.update(0.05);
  assert.ok(Math.abs(one.sim.time - 30.05) < 1e-6);
});

// Sim audit pass 3: a full station no longer stalls a worker's queue, a stale backlog is collapsed, and settle()
// never replays a tool that finished long ago.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SIM_FILE = path.join(__dirname, '..', 'public', 'sim.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(SIM_FILE).toString('base64')));
const worker = (id) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'job ' + id });

function clocked(FloorSim) {
  const clock = { t: 0 };
  const sim = new FloorSim({ now: () => clock.t });
  const run = (s, each) => { for (let i = 0; i < Math.round(s * 30); i++) { clock.t += 1000 / 30; sim.update(1 / 30); each && each(); } };
  return { sim, run };
}

test('a full station does not hold up a worker whose tool is done and who has newer work', async () => {
  const { FloorSim, SLOTS, OVERFLOW } = await load();
  const { sim, run } = clocked(FloorSim);
  const room = SLOTS.engine.length + (OVERFLOW.engine || []).length;
  for (let i = 0; i <= room; i++) sim.spawn(worker('w' + i));
  run(15);
  // Everyone else holds an engine spot with a long run that has no result.
  for (let i = 0; i < room; i++) sim.tool('w' + i, { toolId: 't' + i, station: 'engine', summary: 'npm test' });
  run(8);
  const id = 'w' + room;
  sim.tool(id, { toolId: 'x1', station: 'engine', summary: 'ls' });
  run(1);
  sim.toolResult(id, 'x1', false);
  sim.tool(id, { toolId: 'x2', station: 'archive', summary: 'Read' });
  sim.toolResult(id, 'x2', false);
  sim.tool(id, { toolId: 'x3', station: 'workbench', summary: 'Edit' });
  let reached = false;
  run(15, () => { const w = sim.workers.get(id); if (w.cur && w.cur.toolId === 'x3' && w.cur.arrived) reached = true; });
  assert.ok(reached, 'the worker got to the workbench tool instead of waiting on the full engine room');
  assert.equal(sim.squeezes, 0);
});

test('a worker who waited outside for a desk does not replay every queued tool', async () => {
  const { FloorSim, DESK_PLACES } = await load();
  const { sim, run } = clocked(FloorSim);
  const n = (DESK_PLACES || 15) + 1;
  for (let i = 0; i < n; i++) sim.spawn(worker('w' + i));
  run(20);
  const id = 'w' + (n - 1);
  const w = sim.workers.get(id);
  assert.equal(w.hasDesk, false);
  const st = ['archive', 'engine', 'workbench', 'antenna'];
  for (let k = 0; k < 40; k++) { sim.tool(id, { toolId: 'k' + k, station: st[k % 4], summary: 's' }); run(0.5); sim.toolResult(id, 'k' + k, false); run(0.5); }
  sim.done('w0', 'completed');
  let t = 0;
  while ((w.queue.some((a) => a.kind === 'tool') || (w.cur && w.cur.kind === 'tool')) && t < 300) { run(1); t++; }
  assert.ok(t < 30, `backlog drained in ${t} s`);
  assert.equal(sim.squeezes, 0);
});

test('settle() leaves a worker at the desk when their last tool finished long ago, and replays no failure', async () => {
  const { FloorSim, deskSpot } = await load();
  const sim = new FloorSim({ now: () => 0 });
  sim.instant = true;
  sim.spawn(worker('a'));
  sim.tool('a', { toolId: 't1', station: 'engine', summary: 'npm test' });
  sim.toolResult('a', 't1', true);
  for (let i = 0; i < 5; i++) sim.text('a', 'writing the report part ' + i);
  sim.settle();
  sim.instant = false;
  const a = sim.workers.get('a');
  assert.equal(a.state, 'idle');
  assert.deepEqual([a.x, a.y], [deskSpot(a.desk).x, deskSpot(a.desk).y]);
  const floats = [];
  const orig = sim.floatText.bind(sim);
  sim.floatText = (x, y, text, ...rest) => { floats.push(text); return orig(x, y, text, ...rest); };
  for (let i = 0; i < 60; i++) sim.update(1 / 30);
  assert.deepEqual(floats, []);
  assert.ok(!a.bubble || a.bubble.text !== 'That failed, adjusting');
});

test('settle() still poses a worker at the station of a newest tool, closing its old result quietly', async () => {
  const { FloorSim } = await load();
  const sim = new FloorSim({ now: () => 0 });
  sim.instant = true;
  sim.spawn(worker('a'));
  sim.tool('a', { toolId: 't1', station: 'engine', summary: 'npm test' });
  sim.toolResult('a', 't1', true);
  sim.settle();
  sim.instant = false;
  const a = sim.workers.get('a');
  assert.equal(a.state, 'work');
  assert.equal(a.cur && a.cur.station, 'engine');
  const floats = [];
  const orig = sim.floatText.bind(sim);
  sim.floatText = (x, y, text, ...rest) => { floats.push(text); return orig(x, y, text, ...rest); };
  for (let i = 0; i < 90; i++) sim.update(1 / 30);
  assert.equal(a.cur, null, 'the finished tool closed');
  assert.deepEqual(floats, [], 'no second "!" for an old failure');
  // A running tool (no result) still shows at its station after settle().
  sim.instant = true;
  sim.tool('a', { toolId: 't2', station: 'archive', summary: 'Read' });
  sim.text('a', 'still reading');
  sim.settle();
  sim.instant = false;
  assert.equal(a.cur && a.cur.toolId, 't2');
});

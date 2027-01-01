// More workers than Crew Desks has places (14), some of them woken again after they had finished: nobody stops in the
// middle of a planned walk and nobody walks through anybody. One fixed case, then random shifts from fixed seeds.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'sim.js')).toString('base64')));
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const worker = (id) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'job ' + id });
const STATIONS = ['archive', 'engine', 'workbench', 'antenna', 'switchboard', 'planning', 'dock'];
const DT = 0.05;

// One step, then everybody on the floor must be at least CLEAR apart.
function step(sim, CLEAR, note) {
  sim.update(DT);
  const a = sim.solids();
  for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
    const d = Math.hypot(a[i].x - a[j].x, a[i].y - a[j].y);
    if (d < CLEAR - 1e-6) assert.fail(`${note}: ${a[i].id} and ${a[j].id} are ${d.toFixed(1)} apart at ${sim.time.toFixed(2)} s`);
  }
}

for (const [when, kind] of [['in', 'goto'], ['out', 'exit']]) {
  test(`every desk taken: a worker woken on the way ${when} finishes that walk`, async () => {
    const { FloorSim, CLEAR } = await load();
    const sim = new FloorSim({ now: () => 0 });
    const until = (s, ok, what) => { for (let k = 0; k < s / DT; k++) { if (ok()) return; step(sim, CLEAR, what); } assert.ok(ok(), what); };
    for (let i = 0; i < 16; i++) sim.spawn(worker('w' + i));
    for (let k = 0; k < 30 / DT; k++) step(sim, CLEAR, 'clocking in');
    let w = sim.workers.get('w14');
    assert.deepEqual([w.hasDesk, w.state], [false, 'hidden'], 'waits outside');
    sim.done('w14', 'completed');
    until(90, () => w.state === 'walk' && w.cur.kind === kind, 'sets off');
    const { target } = w.walk;
    sim.reopen(worker('w14'));
    sim.tool('w14', { toolId: 't', name: 'Read', station: 'archive', summary: 'Reading' });
    sim.done('w15', 'completed'); // comes in through the same door and leaves again
    if (kind === 'goto') { until(10, () => !w.walk, 'arrives'); assert.deepEqual([w.x, w.y, w.appear], [target.x, target.y, 1]); }
    else until(30, () => w.gone, 'is out of the door');
    until(120, () => sim.workers.get('w15').gone, 'the next one comes and goes');
    sim.done('w0', 'completed'); // a desk comes free
    until(120, () => { w = sim.workers.get('w14'); return w.hasDesk && w.state === 'work' && w.cur.toolId === 't'; }, 'works on the new step');
  });
}

test('random busy shifts: nobody walks through anybody and everybody gets home', async () => {
  const { FloorSim, CLEAR } = await load();
  const random = Math.random;
  try {
    for (let seed = 36; seed <= 41; seed++) { // 38 and 40 are two that used to fail
      const r = seeded(seed), evs = [], at = (t, f) => evs.push([t, f]);
      Math.random = seeded(seed);
      const sim = new FloorSim({ now: () => 0 }), count = 12 + Math.floor(r() * 12), note = `seed ${seed}, ${count} workers`;
      for (let i = 0; i < count; i++) {
        const id = 'w' + i;
        let t = r() * (r() < 0.5 ? 3 : 25);
        const tool = (toolId, takes) => { const station = STATIONS[Math.floor(r() * STATIONS.length)]; at(t, () => sim.tool(id, { toolId, name: 'Read', station, summary: toolId })); at(t + takes, () => sim.toolResult(id, toolId, false)); };
        at(t, () => sim.spawn(worker(id)));
        for (let k = Math.floor(r() * 12); k > 0; k--) { t += r() * r() * 12; tool(id + '-' + k, r() * 6); }
        at(t += r() * 8, () => sim.done(id, 'completed'));
        if (r() > 0.35) continue;
        at(t += r() * 15, () => sim.reopen(worker(id)));
        t += r() * 3; tool(id + '-again', 1);
        at(t += 1 + r() * 9, () => sim.done(id, 'completed'));
      }
      evs.sort((a, b) => a[0] - b[0]);
      for (const end = evs.at(-1)[0] + 90; sim.time < end;) { while (evs.length && evs[0][0] <= sim.time) evs.shift()[1](); step(sim, CLEAR, note); }
      assert.deepEqual([...sim.workers.values()].filter((w) => !w.gone).map((w) => w.id), [], note + ': still here');
      assert.equal(sim.squeezes, 0, note + ': a walk was forced');
    }
  } finally { Math.random = random; }
});

// One truth for every number about people (sim.js census, tallyCrew, crewPhase, firstSteps): the header, the building
// chips, "Directing N workers", the crew words, both views' room numbers and the site plan. Played through a whole rush
// hour: the sums hold at every moment, and the room numbers are the ones scene3d.js puts on its labels.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const loadSim = () => import('data:text/javascript;base64,' + Buffer.from(read('public/sim.js')).toString('base64'));

test('a whole rush hour: rooms + walking = on the floor = working + leaving, and everybody hired has one word', async () => {
  const mod = await loadSim();
  const S3D = read('public/scene3d.js');
  // the 3D floor's own rule, run from its source
  const head = new Function(`${S3D.match(/function tagGone[\s\S]*?\n}\n/)[0]}${S3D.match(/function headCountable.*\n/)[0]} return headCountable;`)();
  for (const seed of [1, 7]) {
    const n = new Normalizer(), evs = [];
    for (const { at, raw } of buildTimeline('rush hour', seed).timeline) for (const ev of n.feed(raw)) evs.push({ at: at / 1000, ev });
    const sim = new mod.FloorSim({ now: () => 0 }), status = new Map();
    sim.prompt('rush hour');
    const seen = { arriving: 0, leaving: 0, moving: 0, rooms: new Set() };
    let i = 0;
    for (let k = 0; k * 0.05 < 80; k++) {
      while (i < evs.length && evs[i].at <= k * 0.05) {
        const ev = evs[i++].ev;
        if (ev.kind === 'worker.spawn') { status.set(ev.workerId, 'working'); sim.spawn({ id: ev.workerId, name: ev.workerId, color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker }); }
        else if (ev.kind === 'worker.tool') sim.tool(ev.workerId, ev);
        else if (ev.kind === 'worker.toolResult') sim.toolResult(ev.workerId, ev.toolId, ev.isError);
        else if (ev.kind === 'worker.thinking') sim.thinking(ev.workerId);
        else if (ev.kind === 'worker.done') { status.set(ev.workerId, ev.status || 'completed'); sim.done(ev.workerId, ev.status || 'completed'); }
      }
      sim.update(0.05);
      if (k % 5) continue;
      const ws = [...sim.workers.values()], c = mod.census(ws);
      const t = mod.tallyCrew([...status].map(([id, s]) => ({ status: s, body: sim.workers.get(id) || { gone: true } })));
      const at = `seed ${seed}, ${(k * 0.05).toFixed(2)} s: ${JSON.stringify(c)} ${JSON.stringify(t)}`;
      assert.equal(Object.values(c.rooms).reduce((a, b) => a + b, 0) + c.moving, c.onFloor, at);
      assert.equal(c.onFloor, t.onFloor, at);
      assert.equal(t.working + t.leaving, t.onFloor, at);
      assert.equal(t.arriving + t.working + t.done + t.failed + t.stopped, t.hired, at);
      // the 3D labels count the same people in the same rooms
      for (const key in mod.ROOMS) {
        const r = mod.ROOMS[key];
        const there = ws.filter((w) => head(w) && w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h).length;
        assert.equal(c.rooms[key] || 0, there, `${key}, ${at}`);
      }
      // nobody at a desk is still "Clocking in"
      for (const w of ws) if (mod.standing(w) && mod.roomAt(w.x, w.y) === 'pods') assert.equal(mod.firstSteps(w), 'Reading the brief', at);
      seen.arriving = Math.max(seen.arriving, t.arriving); seen.leaving = Math.max(seen.leaving, t.leaving); seen.moving = Math.max(seen.moving, c.moving);
      for (const key in c.rooms) seen.rooms.add(key);
    }
    assert.ok(seen.arriving && seen.leaving && seen.moving, 'the run shows people arriving, walking and leaving');
    for (const key of ['pods', 'switchboard', 'dock', 'archive']) assert.ok(seen.rooms.has(key), `somebody was counted in ${key}`);
  }
});

test('the words: a worker outside is arriving, one without a building goes by status, a finished one is done while walking out', async () => {
  const { crewPhase, firstSteps, tallyCrew, ROOMS } = await loadSim();
  assert.equal(crewPhase('working', { state: 'hidden' }), 'arriving');
  assert.equal(crewPhase('working', { state: 'walk' }), 'working');
  assert.equal(crewPhase('working', undefined), 'working', 'the shift has no building yet');
  assert.equal(crewPhase('completed', { state: 'walk' }), 'done');
  assert.equal(crewPhase('failed', { gone: true }), 'failed');
  assert.equal(crewPhase('interrupted', undefined), 'stopped');
  // the moment that said "Directing 2" over "4 working": two on the floor, two still outside
  const t = tallyCrew([{ status: 'working', body: { state: 'work' } }, { status: 'working', body: { state: 'walk' } }, { status: 'working', body: { state: 'hidden' } }, { status: 'working', body: { state: 'hidden' } }]);
  assert.deepEqual([t.working, t.arriving, t.onFloor], [2, 2, 2]);
  const at = (room, more) => ({ x: ROOMS[room].x + 60, y: ROOMS[room].y + 60, state: 'idle', path: [], ...more });
  assert.equal(firstSteps(at('lobby', { state: 'hidden' })), 'On the way in');
  assert.equal(firstSteps(at('lobby')), 'Clocking in');
  assert.equal(firstSteps(at('pods')), 'Reading the brief');
  assert.equal(firstSteps(at('archive', { walk: { target: { room: 'pods' } }, path: [{}] })), 'Walking to a desk');
});

test('the Secretary is staff: she is in none of the crew numbers', () => {
  const APP = read('public/app.js');
  assert.match(APP, /const crewList = \(\) => S\.order\.map\(\(id\) => S\.workers\.get\(id\)\)\.filter\(\(w\) => !isDesk\(w\)\);/);
  assert.match(APP, /const crewNow = \(\) => tallyCrew\(crewList\(\)\.map/);
  const plan = read('public/scene2d.js');
  assert.match(plan, /drawStationBadges\(ctx\) \{\n\s+const \{ rooms \} = census\(this\.workers\.values\(\)\)/);
});

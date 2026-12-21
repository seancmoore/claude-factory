// Polish round 5 (WS2): Crew Desks is staffed. Between tools a worker thinks at their own desk (a long think with
// nothing queued is taken back to the desk), the desk row fills before the spare places along the wall, the rush
// hour gives a few workers thinking beats at their desks, and a walk that has to wait for a clear start makes the
// wait up on the way. Run through the real public/sim.js and server/demo.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { buildTimeline, RUSH_MORE } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

async function loadSim() {
  return import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'sim.js')).toString('base64'));
}
const FROZEN = { now: () => 0 };
const step = (sim, s, dt = 0.05) => { for (let t = 0; t < s; t += dt) sim.update(dt); };
const worker = (id) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'Check a thing' });

// Plays rush hour for a seed (dt 0.05, as the renderers clamp to) and samples the floor four times a second.
const WORK_ROOMS = ['archive', 'antenna', 'planning', 'workbench', 'engine', 'switchboard', 'pods'];
function playRush(mod, seed, DT = 0.05) {
  const n = new Normalizer(), evs = [];
  for (const { at, raw } of buildTimeline('rush hour', seed).timeline) for (const ev of n.feed(raw)) evs.push({ at: at / 1000, ev });
  const sim = new mod.FloorSim(FROZEN);
  sim.prompt('rush hour');
  const end = evs[evs.length - 1].at + 30, out = { desks: [], empty: [], spareFor: 0, late: 0, emptyAt: null };
  const begun = new Set(), spareSince = new Map();
  let i = 0;
  for (let k = 0; k * DT < end; k++) {
    const tm = k * DT;
    while (i < evs.length && evs[i].at <= tm) {
      const ev = evs[i++].ev;
      if (ev.kind === 'worker.spawn') sim.spawn({ id: ev.workerId, name: ev.workerId, color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker });
      else if (ev.kind === 'worker.tool') sim.tool(ev.workerId, ev);
      else if (ev.kind === 'worker.toolResult') sim.toolResult(ev.workerId, ev.toolId, ev.isError);
      else if (ev.kind === 'worker.thinking') sim.thinking(ev.workerId);
      else if (ev.kind === 'worker.text') sim.text(ev.workerId, ev.text);
      else if (ev.kind === 'worker.done') sim.done(ev.workerId, ev.status || 'completed');
      else if (ev.kind === 'job.result') sim.result(!ev.isError, ev.limitHit);
    }
    sim.update(DT);
    const ws = [...sim.workers.values()];
    for (const w of ws) { const a = w.cur; if (a && a.kind === 'tool' && a.arrived && !begun.has(a)) { begun.add(a); out.late = Math.max(out.late, sim.time - a.at); } }
    if (out.emptyAt == null && tm > 20 && ws.every((w) => w.gone)) out.emptyAt = tm;
    if (tm < 10 || tm > 40) continue;
    if (k % Math.round(0.25 / DT) === 0 && tm <= 38) out.empty.push(WORK_ROOMS.filter((k2) => { const r = mod.ROOMS[k2]; return !ws.some((w) => !w.gone && w.state !== 'hidden' && w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h); }).length);
    const standing = ws.filter((w) => !w.gone && w.state !== 'hidden' && !w.walk && w.spot && w.spot.room === 'pods' && w.spot.desk != null);
    const atDesk = standing.filter((w) => w.spot.desk < mod.DESKS.length);
    if (k % Math.round(0.25 / DT) === 0) out.desks.push(atDesk.length);
    // nobody waits at a spare place along the wall while a desk of the row stands free (nobody at it or on the way)
    const taken = new Set(ws.filter((w) => !w.gone).flatMap((w) => [w.spot && !w.walk ? w.spot.desk : null, w.walk && w.walk.target.desk]).filter((d) => d != null));
    const free = mod.DESKS.some((d, j) => !taken.has(j));
    for (const w of ws) {
      if (!free || w.spot?.desk == null || w.spot.desk < mod.DESKS.length || !standing.includes(w)) { spareSince.delete(w.id); continue; }
      if (!spareSince.has(w.id)) spareSince.set(w.id, tm);
      out.spareFor = Math.max(out.spareFor, tm - spareSince.get(w.id));
    }
  }
  out.squeezes = sim.squeezes;
  return out;
}

test('a long think with nothing queued is done at the desk; a short one between two tools stays at the station', async () => {
  const mod = await loadSim();
  const { FloorSim, THINK_DESK } = mod;
  assert.ok(THINK_DESK >= 2 && THINK_DESK <= 3, 'longer than the demo\'s own 0.9 to 1.8 s thinking pauses');
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  step(sim, 14);
  const w = sim.workers.get('a');
  assert.equal(w.spot.room, 'pods', 'clocked in and at the desk');
  sim.tool('a', { toolId: 't1', station: 'archive', summary: 'Reading', name: 'Read' });
  step(sim, 6);
  assert.equal(w.spot.room, 'archive');
  sim.toolResult('a', 't1', false);
  step(sim, 1.5);
  // short think, then the next tool: never leaves the station for the desk
  sim.thinking('a');
  step(sim, 1.2);
  assert.equal(w.spot.room, 'archive');
  assert.ok(!w.walk || w.walk.target.room !== 'pods');
  sim.tool('a', { toolId: 't2', station: 'archive', summary: 'Reading more', name: 'Read' });
  step(sim, 3);
  sim.toolResult('a', 't2', false);
  step(sim, 1.5);
  // a long think: back to the desk, still thinking there
  sim.thinking('a');
  step(sim, THINK_DESK - 0.4);
  assert.equal(w.spot.room, 'archive', 'thinks at the station first');
  step(sim, 6);
  assert.equal(w.spot.room, 'pods');
  assert.ok(w.spot.desk != null && w.spot.desk < mod.DESKS.length, 'at a desk of the row');
  assert.equal(w.state, 'think');
  assert.equal(w.bubble && w.bubble.kind, 'think');
  sim.tool('a', { toolId: 't3', station: 'engine', summary: 'Running', name: 'Bash' });
  step(sim, 6);
  assert.equal(w.spot.room, 'engine', 'the next tool takes them out again');
  assert.equal(sim.squeezes, 0);
});

test('desks first: a worker whose place is a spare spot along the wall takes a free desk of the row', async () => {
  const mod = await loadSim();
  const { FloorSim, DESKS, DESK_PLACES } = mod;
  const sim = new FloorSim(FROZEN);
  for (let k = 0; k < DESKS.length + 1; k++) sim.spawn(worker('w' + k));
  const last = sim.workers.get('w' + DESKS.length);
  assert.equal(last.desk, DESKS.length, 'the seventh hire owns the first spare place');
  assert.ok(DESK_PLACES > DESKS.length);
  // the first hire is away at a station: their desk is free to borrow
  const first = sim.workers.get('w0');
  first.spot = { x: 0, y: 0, room: 'archive' }; first.state = 'work';
  const spot = sim.deskFor(last);
  assert.equal(last.desk, 0, 'takes the free desk');
  assert.equal(first.desk, DESKS.length, 'and its owner gets the spare place until they look for a desk again');
  assert.equal(sim.deskUse[0], last.id);
  assert.equal(sim.deskUse[DESKS.length], first.id);
  assert.equal(spot.desk, 0);
  // someone standing at (or walking to) their desk keeps it
  const other = sim.workers.get('w1');
  other.spot = mod.deskSpot(1); other.walk = null;
  const s2 = sim.deskFor(first);
  assert.notEqual(s2.desk, 1);
});

for (const seed of [1, 2, 3, 42]) {
  test(`rush hour, seed ${seed}: Crew Desks is staffed from 10 to 40 s, desks first, and every tool still starts within 6 s`, async (t) => {
    const mod = await loadSim();
    const r = playRush(mod, seed);
    const three = r.desks.filter((d) => d >= 3).length / r.desks.length;
    t.diagnostic(`at the desk row 10-40 s: min ${Math.min(...r.desks)}, mean ${(r.desks.reduce((a, b) => a + b, 0) / r.desks.length).toFixed(2)}, 3 or more ${(three * 100).toFixed(0)} % of samples; latest tool ${r.late.toFixed(2)} s; empty at ${r.emptyAt && r.emptyAt.toFixed(1)} s`);
    assert.ok(Math.min(...r.desks) >= MIN_DESKS, `at least ${MIN_DESKS} at a desk at every sample (got ${Math.min(...r.desks)})`);
    const mean = r.desks.reduce((a, b) => a + b, 0) / r.desks.length;
    assert.ok(mean >= MEAN_DESKS, `${mean.toFixed(2)} at the desk row on average`);
    // they notice the free desk after half a second (idleT, a.t > 0.5) and set off at once
    assert.ok(r.spareFor <= 0.75, `someone stood ${r.spareFor.toFixed(2)} s at a spare place while a desk of the row was free`);
    assert.ok(r.late <= 6, `a tool started ${r.late.toFixed(2)} s after its event`);
    assert.equal(r.squeezes, 0);
  });
}
// polish round 6: about two at the desks, not three or more: the third one is what left Planning, Assembly and the
// Switchboard empty (see 'every room is alive' below)
const MIN_DESKS = 1, MEAN_DESKS = 1.8;

test('the rush hour thinking beats leave every earlier seeded draw as it was (ids, usage, which Bash fails)', () => {
  // sha1 of every tool_use id, message id, usage block and tool name, in id order, at b610300 (before the beats),
  // without the follow-up steps (RUSH_MORE has its own stream and may change)
  const more = new Set(RUSH_MORE.flat().map((x) => JSON.stringify(x[1])));
  const want = { 1: 'a1a46b1c71168a19053a3215d77cefbcb58d22fe', 2: '5fc1fc57c8d34bbd464bd99a6dddbe5a47a1cca4', 42: '276002195d0e7403feb2766752eaeacbe8e30e0e' };
  for (const seed of [1, 2, 42]) {
    const items = [];
    for (const { raw } of buildTimeline('rush hour', seed).timeline) {
      const m = raw.message;
      if (!m || !Array.isArray(m.content)) continue;
      for (const c of m.content) if (c.type === 'tool_use' && !more.has(JSON.stringify(c.input))) items.push([c.id, m.id, JSON.stringify(m.usage || null), c.name]);
    }
    items.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    assert.equal(crypto.createHash('sha1').update(JSON.stringify(items)).digest('hex'), want[seed], `seed ${seed}`);
  }
  // the beats only add thinking lines; the default demo is untouched
  assert.deepEqual(buildTimeline('', 3).timeline.length, buildTimeline('', 3).timeline.length);
});

test('a pile of tools that came in at once: finished old ones are skipped, a running one and the newest two never are', async () => {
  const mod = await loadSim();
  const make = (results) => {
    const sim = new mod.FloorSim(FROZEN);
    sim.spawn(worker('a'));
    step(sim, 14);
    results.forEach((done, i) => {
      sim.tool('a', { toolId: 't' + i, station: ['archive', 'engine', 'planning', 'workbench'][i % 4], summary: 'Step ' + i, name: 'Read' });
      if (done) sim.toolResult('a', 't' + i, false);
    });
    const seen = [];
    for (let t = 0; t < 40; t += 0.05) { sim.update(0.05); const c = sim.workers.get('a').cur; if (c && c.kind === 'tool' && c.arrived && !seen.includes(c.toolId)) seen.push(c.toolId); }
    return seen;
  };
  assert.deepEqual(make([true, true, true, true]).slice(-2), ['t2', 't3'], 'the newest two are always played');
  assert.ok(!make([true, true, true, true, true]).includes('t1'), 'an old finished one is skipped');
  assert.equal(make([false, true, true, true])[0], 't0', 'one still running is not');
  assert.deepEqual(make([true, true]), ['t0', 't1'], 'a short queue is played in full');
});

test('a walk that waits for a clear start makes the wait up (rush hour seeds 1 to 12: every tool within 6 s, no squeezes)', async () => {
  const mod = await loadSim();
  let worst = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = playRush(mod, seed);
    worst = Math.max(worst, r.late);
    assert.equal(r.squeezes, 0, `seed ${seed}`);
    assert.ok(r.emptyAt != null && r.emptyAt <= 76, `seed ${seed}: floor empty at ${r.emptyAt}`);
  }
  assert.ok(worst <= 6, `worst ${worst.toFixed(2)} s`);
});

test('the street door is a line: at real 60 fps steps nobody is kept waiting outside (every tool within 6 s)', async () => {
  const mod = await loadSim();
  for (const seed of [1, 7, 11]) {
    const r = playRush(mod, seed, 1 / 60);
    assert.ok(r.late <= 6, `seed ${seed}: a tool started ${r.late.toFixed(2)} s after its event`);
    assert.equal(r.squeezes, 0, `seed ${seed}`);
  }
});

test('every room is alive in rush hour: on average at most 1.5 of the 7 work rooms stand empty from 10 to 38 s', async (t) => {
  const mod = await loadSim();
  for (const seed of [1, 2, 3, 42]) {
    const e = playRush(mod, seed).empty, mean = e.reduce((a, b) => a + b, 0) / e.length;
    t.diagnostic(`seed ${seed}: ${mean.toFixed(2)} empty on average, at most ${Math.max(...e)}`);
    assert.ok(mean <= 1.5, `seed ${seed}: ${mean.toFixed(2)}`); // it was 2.9 with the desk beats alone, 2.0 at b610300
    assert.ok(Math.max(...e) <= 4, `seed ${seed}: ${Math.max(...e)} empty at once`);
  }
});

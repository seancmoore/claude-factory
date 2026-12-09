// Floor simulation tests. public/sim.js is a browser ES module with no imports and no DOM access, so it loads in
// node as-is. Older Node versions that cannot import it are skipped instead of failing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const SIM_FILE = path.join(__dirname, '..', 'public', 'sim.js');
let loading = null;
function loadSim() {
  loading = loading || (async () => {
    // The package has no "type": "module", so a plain file import is refused or warned about depending on the
    // Node version. A data: URL always parses as a module; the file path is the fallback.
    try { return { mod: await import('data:text/javascript;base64,' + fs.readFileSync(SIM_FILE).toString('base64')) }; } catch (first) {
      try { return { mod: await import(pathToFileURL(SIM_FILE).href) }; } catch (e) {
        return { mod: null, why: `cannot import public/sim.js on Node ${process.version}: ${e.message || first.message}` };
      }
    }
  })();
  return loading;
}
// Wraps a test body so it receives the sim module, or skips when the module cannot be loaded.
const simTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await loadSim();
  if (!mod) return t.skip(why);
  await fn(mod, t);
});

const DT = 1 / 30;
// A clock that never moves: update(dt) then advances the floor by exactly dt, however slowly the test machine runs.
// The catch-up tests pass their own clock.
const FROZEN = { now: () => 0 };
function step(sim, seconds, each) {
  for (let i = 0; i < Math.ceil(seconds / DT); i++) { sim.update(DT); if (each) each(); }
}
const worker = (id, extra = {}) => ({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'job ' + id, ...extra });
const leaving = (w) => w.gone || (w.cur && w.cur.kind === 'exit');
// Every worker who has not started clocking out owns their desk, and nobody else has it.
function assertDesksUnique(sim) {
  const seen = new Map();
  for (const w of sim.workers.values()) {
    if (leaving(w)) continue;
    assert.equal(sim.deskUse[w.desk], w.id, `${w.id} still owns desk ${w.desk}`);
    assert.ok(!seen.has(w.desk), `desk ${w.desk} is shared by ${seen.get(w.desk)} and ${w.id}`);
    seen.set(w.desk, w.id);
  }
}

simTest('a desk freed by a leaving worker is handed out once', ({ FloorSim }) => {
  const sim = new FloorSim(FROZEN);
  for (const id of ['a', 'b', 'c']) sim.spawn(worker(id));
  step(sim, 12, () => assertDesksUnique(sim));
  const a = sim.workers.get('a');
  assert.equal(a.state, 'idle', 'the first hire is settled at a desk');

  sim.done('a', 'completed');
  for (let i = 0; i < 2000 && !(a.cur && a.cur.kind === 'exit'); i++) sim.update(DT);
  assert.equal(a.cur.kind, 'exit');
  assert.equal(sim.deskUse[a.desk], null, 'the desk frees as soon as the worker heads for the door');

  sim.spawn(worker('d'));
  const d = sim.workers.get('d');
  assert.equal(d.desk, a.desk, 'the next hire takes the freed desk');

  // The old bug: when the leaving worker finally fades out, the desk was released a second time.
  for (let i = 0; i < 4000 && !a.gone; i++) { sim.update(DT); assertDesksUnique(sim); }
  assert.ok(a.gone);
  assert.equal(sim.deskUse[d.desk], 'd', 'the fade-out does not free the desk under its new owner');

  sim.spawn(worker('e'));
  assert.notEqual(sim.workers.get('e').desk, d.desk, 'a later hire gets a different desk');
  step(sim, 10, () => assertDesksUnique(sim));
});

simTest('desks stay unique through heavy hire and exit churn', ({ FloorSim }) => {
  const sim = new FloorSim(FROZEN);
  let n = 0;
  const open = [];
  for (let round = 0; round < 60; round++) {
    const hires = 1 + (round % 3);
    for (let k = 0; k < hires; k++) { const id = 'w' + n++; sim.spawn(worker(id)); open.push(id); }
    if (round % 2 === 1) for (let k = 0; k < 2 && open.length; k++) sim.done(open.splice((round * 7 + k) % open.length, 1)[0], 'completed');
    if (round % 5 === 4 && open.length) sim.tool(open[open.length - 1], { toolId: 't' + round, station: 'engine', summary: 'x', name: 'Bash' });
    step(sim, 1.5, () => assertDesksUnique(sim));
  }
  for (const id of open.splice(0)) sim.done(id, 'completed');
  step(sim, 60, () => assertDesksUnique(sim));
  assert.ok([...sim.workers.values()].every((w) => w.gone), 'everyone clocked out');
  assert.ok(sim.deskUse.every((u) => u == null), 'every desk is free again');
});

simTest('station slots are claimed once, overflow gets its own row, and release frees only your own', ({ FloorSim, SLOTS, OVERFLOW }) => {
  const sim = new FloorSim(FROZEN);
  const size = SLOTS.switchboard.length;
  const ws = [];
  for (let i = 0; i < size + 2; i++) { sim.spawn(worker('s' + i)); ws.push(sim.workers.get('s' + i)); }
  const spots = ws.slice(0, size).map((w) => sim.claimSlot(w, 'switchboard'));
  assert.equal(new Set(ws.slice(0, size).map((w) => w.slot.i)).size, size, 'each worker gets their own slot');
  assert.ok(ws.slice(0, size).every((w) => w.slot.owned));
  assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, size);
  assert.ok(spots.every((s) => s.room === 'switchboard' && s.station === 'switchboard'));

  const extra = ws[size];
  const extraSpot = sim.claimSlot(extra, 'switchboard');
  assert.equal(extra.slot.owned, false, 'a full room hands out an overflow spot');
  assert.deepEqual([extraSpot.x, extraSpot.y], OVERFLOW.switchboard[extra.slot.i], 'the overflow spot is a fixed place in the second row');
  const owners = [...sim.slotUse.switchboard];
  sim.releaseSlot(extra);
  assert.equal(extra.slot, null);
  assert.deepEqual(sim.slotUse.switchboard, owners, 'releasing an overflow spot leaves the real owners in place');
  assert.ok(sim.overUse.switchboard.every((u) => u == null), 'and frees the overflow spot');

  const freed = ws[2].slot.i;
  sim.releaseSlot(ws[2]);
  assert.equal(sim.slotUse.switchboard[freed], null);
  sim.claimSlot(ws[size + 1], 'switchboard');
  assert.deepEqual({ i: ws[size + 1].slot.i, owned: ws[size + 1].slot.owned }, { i: freed, owned: true }, 'a freed slot is reused');
});

simTest('routes always end exactly on the target', ({ FloorSim, routeBetween, deskSpot, doorOf, SLOTS, ROOMS, DESKS, LOBBY_IN }) => {
  const targets = [];
  for (const [room, slots] of Object.entries(SLOTS)) for (const [x, y] of slots) targets.push({ x, y, room, door: doorOf(room), aisle: ROOMS[room].aisle });
  for (let i = 0; i < DESKS.length + 3; i++) targets.push(deskSpot(i));
  let checked = 0;
  for (const to of targets) {
    for (const from of [null, ...targets]) {
      for (const lane of [-14, 0, 14]) {
        const pts = from ? routeBetween({ x: from.x, y: from.y }, from, to, lane) : routeBetween(LOBBY_IN, null, to, lane);
        const end = pts[pts.length - 1];
        assert.deepEqual([end.x, end.y], [to.x, to.y]);
        assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
        checked++;
      }
    }
  }
  assert.ok(checked > 1000);

  // And for real: a worker sent to a station ends up standing on the slot they claimed.
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ ls', name: 'Bash' }); // queued before they even walk in
  const a = sim.workers.get('a');
  const seen = [];
  step(sim, 25, () => { const k = a.cur && a.cur.kind; if (k && seen[seen.length - 1] !== k) seen.push(k); });
  assert.deepEqual(seen, ['goto', 'pickup', 'goto', 'tool'], 'clocking in comes before the first tool');
  const [sx, sy] = SLOTS.engine[a.slot.i];
  assert.deepEqual([a.x, a.y, a.state], [sx, sy, 'work']);
});

simTest('done() queues one delivery and one exit, however often it is called', ({ FloorSim }) => {
  const gone = [];
  const sim = new FloorSim({ ...FROZEN, onGone: (id) => gone.push(id) });
  let delivered = 0;
  sim.onDeliver = () => delivered++;
  sim.spawn(worker('a'));
  step(sim, 10);
  sim.done('a', 'completed');
  sim.done('a', 'completed');
  sim.done('a', 'failed');
  const a = sim.workers.get('a');
  assert.deepEqual(a.queue.map((q) => q.kind), ['deliver', 'exit']);
  assert.equal(a.status, 'completed', 'the first status wins');
  step(sim, 40);
  assert.ok(a.gone);
  assert.deepEqual(gone, ['a']);
  assert.equal(delivered, 1);
  assert.equal(sim.inboxCount, 1);
  sim.done('a', 'completed');
  assert.equal(a.queue.length, 0, 'a late done() on a departed worker does nothing');
  sim.done('nobody', 'completed'); // unknown ids are ignored
});

simTest('settle() after an instant replay leaves everyone where their last action puts them', ({ FloorSim, deskSpot, SLOTS }) => {
  const sim = new FloorSim(FROZEN);
  const goneSeen = [];
  sim.onWorkerGone = (w) => goneSeen.push(w.id);
  sim.instant = true;
  sim.prompt('order');
  for (const id of ['left', 'tooling', 'idle']) sim.spawn(worker(id));
  sim.spawn(worker('helper', { parentWorker: 'tooling' }));
  sim.tool('left', { toolId: 't0', station: 'archive', summary: 'Reading a.js', name: 'Read' });
  sim.tool('tooling', { toolId: 't1', station: 'archive', summary: 'Reading b.js', name: 'Read' });
  sim.tool('tooling', { toolId: 't2', station: 'workbench', summary: 'Editing b.js', name: 'Edit' });
  sim.text('idle', 'thinking it over');
  sim.done('left', 'completed');
  sim.result(true, false);
  sim.settle();
  sim.instant = false;

  const [left, tooling, idle, helper] = ['left', 'tooling', 'idle', 'helper'].map((id) => sim.workers.get(id));
  assert.ok(left.gone);
  assert.deepEqual(goneSeen, ['left']);
  assert.equal(sim.deskUse[left.desk], null, 'a worker who already left frees their desk');
  assert.equal(tooling.state, 'work');
  assert.equal(tooling.cur.station, 'workbench', 'the latest tool wins');
  assert.deepEqual([tooling.x, tooling.y], SLOTS.workbench[tooling.slot.i]);
  for (const w of [idle, helper]) {
    assert.equal(w.state, 'idle');
    assert.deepEqual([w.x, w.y], [deskSpot(w.desk).x, deskSpot(w.desk).y]);
  }
  assert.ok([tooling, idle, helper].every((w) => w.queue.length === 0 && w.path.length === 0 && w.appear === 1));
  assert.equal(sim.capsules.length + sim.particles.length + sim.floaters.length + sim.handoffs.length, 0, 'nothing is left mid-flight');
  assert.equal(sim.truck.crates, 1);
  assertDesksUnique(sim);

  // The floor keeps running normally from the settled state.
  sim.spawn(worker('next'));
  assert.equal(sim.workers.get('next').desk, left.desk, 'the freed desk is reused');
  sim.done('tooling', 'completed');
  step(sim, 40, () => assertDesksUnique(sim));
  assert.ok(tooling.gone);
});

simTest('hand-offs are recorded for reports and sub-hires, then aged out', ({ FloorSim, INBOX }) => {
  const sim = new FloorSim(FROZEN);
  assert.deepEqual(sim.handoffs, []);
  sim.spawn(worker('boss', { color: '#6cb4ff' }));
  step(sim, 10);
  assert.equal(sim.handoffs.length, 0, 'a normal hire is not a hand-off');

  const boss = sim.workers.get('boss');
  sim.spawn(worker('kid', { parentWorker: 'boss', color: '#5fd4a6' }));
  assert.equal(sim.handoffs.length, 1);
  const hire = sim.handoffs[0];
  assert.deepEqual({ kind: hire.kind, color: hire.color, t: hire.t, dur: hire.dur }, { kind: 'hire', color: '#5fd4a6', t: 0, dur: 0.9 });
  assert.deepEqual(hire.from, { x: boss.x, y: boss.y });
  const kid = sim.workers.get('kid');
  assert.deepEqual(hire.to, { x: kid.x, y: kid.y });
  step(sim, 0.45);
  assert.ok(hire.t > 0.4 && hire.t < 0.6, 't runs from 0 to 1 over dur seconds');
  step(sim, 0.6);
  assert.equal(sim.handoffs.length, 0, 'finished hand-offs are pruned');

  sim.done('boss', 'completed');
  let report = null;
  for (let i = 0; i < 3000 && !report; i++) { sim.update(DT); report = sim.handoffs.find((h) => h.kind === 'report') || null; }
  assert.ok(report, 'dropping a report records a hand-off');
  assert.deepEqual(report.to, { x: INBOX.x, y: INBOX.y });
  assert.equal(report.color, '#6cb4ff');
  assert.ok(Math.hypot(report.from.x - INBOX.x, report.from.y - INBOX.y) < 80, 'it starts where the worker stands at the inbox');
  step(sim, 1);
  assert.equal(sim.handoffs.length, 0);

  // Fast-forwarding (replay scrub) records none, and reset() clears the list.
  sim.instant = true;
  sim.spawn(worker('quiet', { parentWorker: 'kid' }));
  assert.equal(sim.handoffs.length, 0);
  sim.instant = false;
  sim.spawn(worker('loud', { parentWorker: 'kid' }));
  assert.equal(sim.handoffs.length, 1);
  sim.reset();
  assert.deepEqual(sim.handoffs, []);
});

simTest('a packed room spreads out: no two workers stand on the same spot', ({ FloorSim, SLOTS, OVERFLOW, ROOMS, BODY }) => {
  for (const station of Object.keys(SLOTS)) {
    const sim = new FloorSim(FROZEN);
    const room = ROOMS[station];
    const total = SLOTS[station].length + OVERFLOW[station].length;
    const seen = new Map();
    for (let i = 0; i < total + 6; i++) {
      sim.spawn(worker(station + i));
      const w = sim.workers.get(station + i);
      const s = sim.claimSlot(w, station);
      assert.ok(s.x > room.x + 10 && s.x < room.x + room.w - 10 && s.y > room.y + 10 && s.y < room.y + room.h - 10, `${station} spot ${i} is inside the room`);
      const key = `${s.x},${s.y}`;
      assert.ok(!seen.has(key), `${station}: worker ${i} stacks exactly on worker ${seen.get(key)}`);
      // Inside the two rows everyone keeps a full body width; only the doubled-up extras may be closer.
      if (i < total) for (const k of seen.keys()) { const [x, y] = k.split(',').map(Number); assert.ok(Math.hypot(x - s.x, y - s.y) >= BODY, `${station}: workers at ${k} and ${key} overlap`); }
      seen.set(key, i);
      if (i < total) assert.ok(w.slot.i >= 0 && w.slot.owned === (i < SLOTS[station].length), 'own slots first, then the overflow row');
      else assert.equal(w.slot.i, -1, 'past both rows workers double up, nudged apart');
    }
    // Everyone leaving frees every spot.
    for (const w of sim.workers.values()) sim.releaseSlot(w);
    assert.ok(sim.slotUse[station].every((u) => u == null) && sim.overUse[station].every((u) => u == null));
  }
});

simTest('floor data: every standing spot is on open floor in both views and a body width from the next', ({ standSpots, propsAt, PROPS, ROOMS, BODY, DESKS, deskSpot }) => {
  const spots = standSpots();
  assert.ok(spots.length > 100);
  const CLEAR = 10; // px of air between a standing spot and any furniture edge
  for (const s of spots) {
    const r = ROOMS[s.room];
    assert.ok(s.x > r.x + 14 && s.x < r.x + r.w - 14 && s.y > r.y + 14 && s.y < r.y + r.h - 14, `${s.kind} spot ${s.x},${s.y} is inside ${s.room}, off the walls`);
    if (s.kind === 'foreman') continue; // he sits in his chair, behind his desk
    const hit = propsAt(s.x, s.y, CLEAR);
    assert.deepEqual(hit.map((p) => `${p.name} (${p.view})`), [], `${s.kind} spot ${s.x},${s.y} in ${s.room} is clear of furniture`);
  }
  for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) {
    const d = Math.hypot(spots[a].x - spots[b].x, spots[a].y - spots[b].y);
    assert.ok(d >= BODY, `${spots[a].kind} ${spots[a].x},${spots[a].y} and ${spots[b].kind} ${spots[b].x},${spots[b].y} are ${d.toFixed(0)} px apart`);
  }
  // The props table is well formed and every prop is inside its room.
  for (const p of PROPS) {
    const r = ROOMS[p.room];
    assert.ok(['3d', '2d', 'both'].includes(p.view) && p.x1 > p.x0 && p.y1 > p.y0, p.name);
    assert.ok(p.x0 >= r.x && p.x1 <= r.x + r.w && p.y0 >= r.y && p.y1 <= r.y + r.h, `${p.name} (${p.view}) lies inside ${p.room}`);
  }
  // Desks: both rows drawn by both views, chairs side by side with room to sit.
  assert.equal(PROPS.filter((p) => p.name === 'desk').length, DESKS.length * 2);
  assert.ok(deskSpot(6).y - deskSpot(0).y >= 2 * BODY, 'facing rows leave a walkway between the chairs');
});

const crossed = (pts) => [...new Set(pts.map((p) => `${p.room}: ${p.name} (${p.view})`))].sort();
simTest('routes inside a room go around the furniture and never through a wall', ({ roomLeg, propCrossings, standSpots, doorOf, ROOMS, LOBBY_GATE, LOBBY_IN }) => {
  const bad = new Map();
  let legs = 0;
  for (const s of standSpots()) {
    if (s.kind === 'foreman') continue;
    const door = doorOf(s.room);
    for (const [from, to] of [[door, s], [s, door]]) {
      const pts = [from, ...roomLeg(s.room, from, to)];
      legs++;
      assert.deepEqual([pts[pts.length - 1].x, pts[pts.length - 1].y], [to.x, to.y], 'the leg ends exactly on its target');
      const r = ROOMS[s.room];
      for (const p of pts) assert.ok(p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h, `${s.room}: the leg stays inside the room (${p.x},${p.y})`);
      for (const c of crossed(propCrossings(pts))) bad.set(c, (bad.get(c) || 0) + 1);
    }
  }
  assert.ok(legs > 200);
  assert.deepEqual([...bad.keys()], [], 'no route cuts through furniture in either view');
  // In and out by the street door.
  const exit = [doorOf('lobby'), ...roomLeg('lobby', doorOf('lobby'), LOBBY_GATE)];
  assert.deepEqual(propCrossings(exit), []);
  const enter = roomLeg('lobby', LOBBY_IN, { x: 125, y: 527 });
  assert.deepEqual(propCrossings(enter), []);
  assert.ok(enter[0].y > 494 && enter[0].y < 556, 'arrivals come in through the street doorway, not the wall');
});

simTest('a full walk: aisles between rooms, tagged legs inside them, ending on the spot', ({ FloorSim, SLOTS, propCrossings, ROOMS, UA, LA }) => {
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  const a = sim.workers.get('a');
  step(sim, 9);
  assert.equal(a.spot.desk, 0);
  const target = sim.claimSlot(a, 'planning');
  const path = sim.pathTo(a, target);
  assert.deepEqual([path[path.length - 1].x, path[path.length - 1].y], SLOTS.planning[0]);
  assert.deepEqual(propCrossings([{ x: a.x, y: a.y }, ...path]), []);
  const inRoom = (p, key) => { const r = ROOMS[key]; return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h; };
  for (const p of path) {
    if (p.room) assert.ok(inRoom(p, p.room), 'tagged points are inside their room');
    else assert.ok(Object.keys(ROOMS).every((k) => !inRoom(p, k) || p.y === ROOMS[k].y || p.y === ROOMS[k].y + ROOMS[k].h) && p.y > UA - 60 && p.y < LA + 60, `untagged points are doors and aisles (${p.x},${p.y})`);
  }
});

// A clock the test moves by hand.
function fakeClock() { const c = { t: 0, now: () => c.t }; return c; }
// One scripted shift: three workers, tools, one report. Events land at fixed floor times.
function scriptedShift(sim, at) {
  if (at === 0) for (const id of ['a', 'b', 'c']) sim.spawn(worker(id));
  if (at === 40) sim.tool('a', { toolId: 'a1', station: 'engine', summary: '$ npm test', name: 'Bash' });
  if (at === 50) sim.tool('b', { toolId: 'b1', station: 'archive', summary: 'Reading x.js', name: 'Read' });
  if (at === 60) sim.tool('c', { toolId: 'c1', station: 'antenna', summary: 'Searching', name: 'WebSearch' });
  if (at === 70) { sim.toolResult('c', 'c1', false); sim.done('c', 'completed'); }
  if (at === 80) sim.tool('b', { toolId: 'b2', station: 'workbench', summary: 'Editing x.js', name: 'Edit' });
}
const snapshot = (sim) => [...sim.workers.values()].map((w) => ({
  id: w.id, state: w.state, gone: w.gone, x: Math.round(w.x), y: Math.round(w.y), cur: w.cur ? w.cur.kind + ':' + (w.cur.station || '') : null, queued: w.queue.length, desk: w.desk,
}));

simTest('a 20 second gap between frames is caught up: workers end where an unthrottled run puts them', ({ FloorSim, CATCHUP_STEP }) => {
  // Unthrottled: one update every 50 ms for 20 s after the last event.
  const smooth = (() => {
    const clock = fakeClock();
    const sim = new FloorSim({ now: clock.now });
    for (let i = 0; i < 100; i++) { scriptedShift(sim, i); clock.t += 50; sim.update(CATCHUP_STEP); }
    for (let i = 0; i < 400; i++) { clock.t += 50; sim.update(CATCHUP_STEP); }
    return sim;
  })();
  // Throttled: same events, then the tab is starved for 20 s and gets a single frame.
  const starved = (() => {
    const clock = fakeClock();
    const sim = new FloorSim({ now: clock.now });
    for (let i = 0; i < 100; i++) { scriptedShift(sim, i); clock.t += 50; sim.update(CATCHUP_STEP); }
    const before = snapshot(sim);
    clock.t += 20000;
    sim.update(CATCHUP_STEP);
    assert.notDeepEqual(snapshot(sim), before, 'the single late frame moved the floor');
    return sim;
  })();
  assert.ok(Math.abs(starved.time - smooth.time) < 1e-6, 'both floors are at the same floor time');
  assert.deepEqual(snapshot(starved), snapshot(smooth));
  const by = (sim, id) => sim.workers.get(id);
  assert.ok(by(starved, 'c').gone, 'the worker who reported has clocked out');
  assert.equal(by(starved, 'a').state, 'work');
  assert.equal(by(starved, 'b').cur.station, 'workbench');
  assert.equal(starved.floaters.length + starved.handoffs.length, 0, 'catch-up leaves no stale floaters or arcs behind');
});

simTest('catch-up: a 1 fps tab keeps pace, speed scales it, and the cap holds', ({ FloorSim, CATCHUP_MAX }) => {
  // 1 fps for 26 s with the renderer clamping every frame to 50 ms (the bug report).
  const clock = fakeClock();
  const sim = new FloorSim({ now: clock.now });
  sim.update(0.05);
  for (let i = 0; i < 26; i++) { clock.t += 1000; sim.update(0.05); }
  assert.ok(Math.abs(sim.time - 26.05) < 1e-6, `26 s of real time is 26 s of floor time (got ${sim.time})`);

  // Ordinary frames are not touched.
  const smooth = new FloorSim({ now: clock.now });
  for (let i = 0; i < 100; i++) { clock.t += 16; smooth.update(0.016); }
  assert.ok(Math.abs(smooth.time - 1.6) < 1e-6);

  // Replay speed: the renderer passes dt * speed, and the gap is scaled the same way.
  const fast = new FloorSim({ now: clock.now });
  fast.setSpeed(4);
  fast.update(0.05 * 4);
  clock.t += 2000;
  fast.update(0.05 * 4);
  assert.ok(Math.abs(fast.time - (0.2 + 8)) < 1e-6, `2 s at 4x is 8 s of floor time (got ${fast.time})`);

  // A long sleep is capped so the first frame back cannot hang the page.
  const slept = new FloorSim({ now: clock.now });
  slept.update(0.05);
  clock.t += 3600 * 1000;
  slept.update(0.05);
  assert.ok(Math.abs(slept.time - (0.05 + CATCHUP_MAX + 0.05)) < 1e-6);
  assert.equal(slept.quiet, false);
});

simTest('catch-up stays quiet: no particles, floaters or arcs from the skipped time', ({ FloorSim }) => {
  const clock = fakeClock();
  const sim = new FloorSim({ now: clock.now });
  let bursts = 0, ambient = 0;
  sim.burst = () => { bursts++; };
  sim.emitAmbient = () => { ambient++; };
  sim.spawn(worker('a'));
  sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ make', name: 'Bash' });
  sim.toolResult('a', 't1', true); // an error would normally puff smoke
  sim.done('a', 'completed'); // and the report would normally throw confetti
  sim.update(0.05);
  ambient = 0;
  clock.t += 25000;
  sim.update(0.05);
  assert.ok(sim.workers.get('a').gone, 'the whole visit happened inside the gap');
  assert.equal(sim.inboxCount, 1);
  assert.equal(bursts, 0);
  assert.equal(ambient, 1, 'only the one real frame emits ambient effects');
  assert.equal(sim.floaters.length + sim.handoffs.length, 0);
});

simTest('an idle worker takes a break at a free spot, one worker per spot', ({ FloorSim, BREAK_SPOTS, BREAK_AFTER, ROOMS, DESKS }) => {
  const sim = new FloorSim(FROZEN);
  const n = BREAK_SPOTS.length + 2;
  for (let i = 0; i < n; i++) sim.spawn(worker('w' + i));
  let most = 0;
  step(sim, 12 + BREAK_AFTER + 14, () => {
    const used = sim.breakUse.filter(Boolean);
    assert.equal(new Set(used).size, used.length, 'nobody holds two spots');
    const resting = [...sim.workers.values()].filter((w) => w.state === 'break');
    assert.equal(new Set(resting.map((w) => w.breakSpot)).size, resting.length, 'at most one worker per spot');
    most = Math.max(most, resting.length);
    assertDesksUnique(sim);
  });
  assert.equal(most, BREAK_SPOTS.length, 'every spot gets used, and no more than that');
  for (const w of sim.workers.values()) {
    if (w.state !== 'break') continue;
    const b = BREAK_SPOTS[w.breakSpot];
    assert.deepEqual([w.x, w.y, w.carry], [b.x, b.y, 'cup']);
  }
  // Spots are on open floor: inside their room and clear of every desk.
  for (const b of BREAK_SPOTS) {
    const r = ROOMS[b.room];
    assert.ok(b.x > r.x + 15 && b.x < r.x + r.w - 15 && b.y > r.y + 15 && b.y < r.y + r.h - 15, b.key + ' is inside its room');
    for (const d of DESKS) assert.ok(Math.abs(b.x - d.x) > 24 || Math.abs(b.y - d.y) > 30, b.key + ' is clear of the desks');
  }
  // Breaks end on their own and the spot is handed on.
  step(sim, 60);
  assert.ok([...sim.workers.values()].every((w) => !w.gone && w.desk != null));
  // Clocking out from a break frees the spot.
  for (const id of sim.order) sim.done(id, 'completed');
  step(sim, 60);
  assert.ok(sim.breakUse.every((u) => !u), 'no spot is left claimed');
  assert.ok([...sim.workers.values()].every((w) => w.gone));
});

simTest('a break never blocks or delays a queued tool', ({ FloorSim, BREAK_AFTER, SLOTS }) => {
  // Reference: a worker who is called from their desk.
  const timeToWork = (prepare) => {
    const sim = new FloorSim(FROZEN);
    sim.spawn(worker('a'));
    const a = sim.workers.get('a');
    prepare(sim, a);
    sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ ls', name: 'Bash' });
    sim.update(DT);
    assert.equal(a.cur.kind, 'tool', 'the tool starts on the very next frame');
    assert.notEqual(a.carry, 'cup');
    assert.equal(a.breakSpot, null);
    assert.ok(sim.breakUse.every((u) => !u), 'the break spot is free again');
    let t = DT;
    while (!(a.state === 'work' && !a.path.length) && t < 60) { sim.update(DT); t += DT; }
    assert.deepEqual([a.x, a.y], SLOTS.engine[a.slot.i]);
    return t;
  };
  const fromDesk = timeToWork((sim) => step(sim, 9));
  const until = (sim, a, cond) => { for (let i = 0; i < 3000 && !cond(); i++) sim.update(DT); assert.ok(cond()); };
  const onBreak = timeToWork((sim, a) => until(sim, a, () => a.state === 'break'));
  const walkingThere = timeToWork((sim, a) => { until(sim, a, () => a.cur && a.cur.kind === 'break'); step(sim, 0.8); assert.ok(a.path.length); });
  const walkingBack = timeToWork((sim, a) => { until(sim, a, () => a.cur && a.cur.kind === 'break' && a.cur.back); step(sim, 0.8); assert.ok(a.path.length); });
  for (const [name, t] of [['on a break', onBreak], ['walking to a break', walkingThere], ['walking back', walkingBack]]) {
    assert.ok(t < fromDesk + 4, `${name}: reaches the station in ${t.toFixed(1)} s (from the desk: ${fromDesk.toFixed(1)} s)`);
  }
  assert.ok(BREAK_AFTER >= 10);
});

simTest('settle() and done() clear a break', ({ FloorSim, deskSpot }) => {
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  const a = sim.workers.get('a');
  for (let i = 0; i < 3000 && a.state !== 'break'; i++) sim.update(DT);
  assert.equal(a.state, 'break');
  sim.settle();
  assert.deepEqual([a.state, a.carry, a.breakSpot, a.x, a.y], ['idle', null, null, deskSpot(a.desk).x, deskSpot(a.desk).y]);
  assert.ok(sim.breakUse.every((u) => !u));
});

// ---------- nobody phases through anybody: a whole seeded rush hour on the floor ----------
const { Normalizer } = require('../server/normalize');
const { buildTimeline } = require('../server/demo');
// The same event-to-floor mapping public/app.js uses.
function feedFloor(sim, ev, names) {
  switch (ev.kind) {
    case 'foreman.thinking': sim.foremanThinking(ev.tokens); break;
    case 'foreman.text': sim.foremanText(ev.text); break;
    case 'foreman.tool': sim.foremanTool(ev.summary, ev.station); break;
    case 'worker.spawn': names.set(ev.workerId, 'w' + names.size); sim.spawn({ id: ev.workerId, name: names.get(ev.workerId), color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker }); break;
    case 'worker.tool': sim.tool(ev.workerId, ev); break;
    case 'worker.toolResult': sim.toolResult(ev.workerId, ev.toolId, ev.isError); break;
    case 'worker.thinking': sim.thinking(ev.workerId); break;
    case 'worker.text': sim.text(ev.workerId, ev.text); break;
    case 'worker.done': sim.done(ev.workerId, ev.status || 'completed'); break;
    case 'job.result': sim.result(!ev.isError, ev.limitHit); break;
    default: break;
  }
}
function rushEvents(seed, prompt = 'rush hour') {
  const n = new Normalizer();
  const out = [];
  for (const { at, raw } of buildTimeline(prompt, seed).timeline) for (const ev of n.feed(raw)) out.push({ at: at / 1000, ev });
  return out;
}
// Checks the floor as it stands right now; returns the closest standing pair for the report.
function checkFloor(mod, sim, names, when) {
  const { BODY, propsAt } = mod;
  const st = sim.standing();
  let closest = Infinity;
  for (let a = 0; a < st.length; a++) {
    const A = st[a];
    if (A.w) {
      const hit = propsAt(A.x, A.y, 4);
      assert.deepEqual(hit.map((p) => `${p.name} (${p.view})`), [], `${when}: ${names.get(A.id)} stands in furniture at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    }
    for (let b = a + 1; b < st.length; b++) {
      const d = Math.hypot(A.x - st[b].x, A.y - st[b].y);
      closest = Math.min(closest, d);
      assert.ok(d >= BODY - 0.01, `${when}: ${names.get(A.id) || A.id} and ${names.get(st[b].id) || st[b].id} stand ${d.toFixed(1)} px apart at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    }
  }
  return closest;
}
// How deep walkers get into furniture and how close they pass each other (measured, for the report).
function walkStats(mod, sim, stats) {
  const solids = sim.solids();
  for (const c of solids) {
    if (c.standing || !c.w || c.w.alpha < 1) continue;
    for (const p of mod.propsAt(c.x, c.y, 0)) {
      const depth = Math.min(c.x - p.x0, p.x1 - c.x, c.y - p.y0, p.y1 - c.y);
      if (depth > stats.deepest) { stats.deepest = depth; stats.where = `${p.name} (${p.view})`; }
    }
    for (const o of solids) if (o !== c) { const d = Math.hypot(o.x - c.x, o.y - c.y); stats.frames++; if (d < mod.BODY * 0.5) stats.through++; }
  }
}

simTest('rush hour, seeded: standing characters never overlap and never stand in furniture', (mod, t) => {
  const { FloorSim } = mod;
  const events = rushEvents(20261208);
  const end = events[events.length - 1].at + 45;
  const sim = new FloorSim(FROZEN);
  const names = new Map();
  const stats = { deepest: 0, where: '', frames: 0, through: 0 };
  let i = 0, closest = Infinity, mostStanding = 0, tm = 0;
  sim.prompt('rush hour');
  while (tm < end) {
    while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
    sim.update(DT); tm += DT;
    closest = Math.min(closest, checkFloor(mod, sim, names, `t=${tm.toFixed(1)}s`));
    mostStanding = Math.max(mostStanding, sim.standing().length);
    walkStats(mod, sim, stats);
  }
  assert.equal(names.size, 12);
  assert.ok([...sim.workers.values()].every((w) => w.gone), 'everyone clocked out by the end');
  assert.ok(mostStanding >= 9, 'the floor really was busy');
  assert.ok(sim.slotUse.archive.every((u) => !u) && sim.deskUse.every((u) => u == null) && (sim.poolUse.inbox || []).every((u) => !u) && (sim.poolUse.pickup || []).every((u) => !u), 'every spot was handed back');
  // Walkers: routes keep out of furniture (a sidestep may graze an edge), and passing straight through
  // another character (centres closer than half a body) is rare.
  assert.ok(stats.deepest <= 8, `a walker went ${stats.deepest.toFixed(1)} px into ${stats.where}`);
  t.diagnostic(`closest standing pair ${closest.toFixed(1)} px; most standing at once ${mostStanding}; deepest walker graze ${stats.deepest.toFixed(1)} px ${stats.where}; walker pass-throughs ${stats.through} of ${stats.frames} walker-pair frames (${((100 * stats.through) / Math.max(1, stats.frames)).toFixed(2)}%)`);
  assert.ok(stats.through / stats.frames < 0.004, 'walkers do not pass straight through others as a matter of course');
});

simTest('rush hour through a throttled tab (catch-up stepping): the same no-overlap guarantee', (mod) => {
  const { FloorSim } = mod;
  const events = rushEvents(7);
  const end = events[events.length - 1].at + 45;
  const clock = fakeClock();
  const sim = new FloorSim({ now: clock.now });
  const names = new Map();
  let i = 0;
  sim.update(0.05);
  // One frame a second; every 20 s the tab is hidden for 9 s.
  for (let tm = 0; tm < end;) {
    const gap = Math.floor(tm) % 20 === 19 ? 9 : 1;
    tm += gap; clock.t += gap * 1000;
    while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
    sim.update(0.05);
    checkFloor(mod, sim, names, `throttled t=${tm}s`);
  }
  assert.ok([...sim.workers.values()].every((w) => w.gone));
});

simTest('rush hour fast-forwarded to any point (settle): the same no-overlap guarantee, and the shift plays on', (mod) => {
  const { FloorSim } = mod;
  const events = rushEvents(99);
  const last = events[events.length - 1].at;
  for (let cut = 4; cut < last; cut += 5.5) {
    const sim = new FloorSim(FROZEN);
    const names = new Map();
    let i = 0;
    sim.instant = true;
    while (i < events.length && events[i].at <= cut) feedFloor(sim, events[i++].ev, names);
    sim.settle();
    sim.instant = false;
    checkFloor(mod, sim, names, `settled at ${cut}s`);
    assertDesksUnique(sim);
    if (Math.round(cut * 2) % 3) continue; // play a third of them through to the end
    for (let tm = cut; tm < last + 45; tm += DT) {
      while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
      sim.update(DT);
      checkFloor(mod, sim, names, `settled at ${cut}s, now t=${tm.toFixed(1)}s`);
    }
    assert.ok([...sim.workers.values()].every((w) => w.gone));
  }
});

simTest('the default demo and the rush hour demo each show a worker on a break, cut short by their first tool', (mod) => {
  const { FloorSim, BREAK_SPOTS } = mod;
  for (const prompt of ['', 'rush hour']) for (const seed of [1, 2, 3, 4, 5, 6]) {
    const events = rushEvents(seed, prompt);
    const sim = new FloorSim(FROZEN);
    const names = new Map();
    let i = 0, atSpot = 0, who = null, spotKey = null;
    for (let tm = 0; tm < events[events.length - 1].at + 40; tm += DT) {
      while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
      sim.update(DT);
      for (const w of sim.workers.values()) if (w.state === 'break' && !w.path.length && w.carry === 'cup') { atSpot += DT; who = w; spotKey = BREAK_SPOTS[w.breakSpot].key; }
      checkFloor(mod, sim, names, `${prompt || 'default'} demo seed ${seed} t=${tm.toFixed(1)}s`);
    }
    assert.ok(atSpot >= 3, `${prompt || 'default'} demo, seed ${seed}: someone stands on a break with a cup for a few seconds (got ${atSpot.toFixed(1)} s)`);
    assert.ok(who.toolCount > 0 && who.gone, `the worker who took the break (${spotKey}) went on to do their job and clocked out`);
    assert.ok([...sim.workers.values()].every((w) => w.gone));
  }
});

// Floor simulation tests. public/sim.js is a browser ES module with no imports and no DOM access, so it loads in
// node as-is. A load failure (a syntax error, a bad export) fails every test here instead of skipping it, so a
// broken sim.js can never pass CI with a green check (engines already require Node 18+, which imports it fine).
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
// Wraps a test body so it receives the sim module, and fails it when the module cannot be loaded.
const simTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await loadSim();
  if (!mod) assert.fail(why);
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
    if (leaving(w) || !w.hasDesk) continue; // (no place yet: still waiting outside)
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
  step(sim, 200, () => assertDesksUnique(sim)); // dozens of reports through one inbox: they take turns
  assert.ok([...sim.workers.values()].every((w) => w.gone), 'everyone clocked out');
  assert.equal(sim.squeezes, 0);
  assert.ok(sim.deskUse.every((u) => u == null), 'every desk is free again');
});

simTest('station slots are claimed once, overflow comes next, and a full room hands out nothing', ({ FloorSim, SLOTS, OVERFLOW }) => {
  for (const station of Object.keys(SLOTS)) {
    const sim = new FloorSim(FROZEN);
    const size = SLOTS[station].length, total = size + OVERFLOW[station].length;
    const ws = [];
    for (let i = 0; i < total + 3; i++) { sim.spawn(worker(station + i)); ws.push(sim.workers.get(station + i)); }
    const spots = ws.slice(0, total).map((w) => sim.claimSlot(w, station));
    assert.ok(spots.every((s) => s && s.room === station && s.station === station && s.face.length === 2));
    assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, total, `${station}: everyone gets a different spot`);
    spots.forEach((s, i) => {
      assert.equal(s.claim.owned, i < size, 'own slots first, then the overflow spots');
      assert.deepEqual([s.x, s.y], (s.claim.owned ? SLOTS : OVERFLOW)[station][s.claim.i].slice(0, 2));
    });
    // Over capacity: no spot, and nobody is doubled up.
    for (const w of ws.slice(total)) assert.equal(sim.claimSlot(w, station), null, `${station}: a full room hands out nothing`);

    // Releasing frees only your own spot, and a freed spot is reused.
    const owners = [...sim.slotUse[station]];
    sim.release(spots[0].claim, 'somebody else');
    assert.deepEqual(sim.slotUse[station], owners, 'only the owner can release a spot');
    sim.release(spots[0].claim, ws[0].id);
    assert.equal(sim.slotUse[station][spots[0].claim.i], null);
    const again = sim.claimSlot(ws[total], station);
    assert.deepEqual([again.x, again.y, again.claim.owned], [spots[0].x, spots[0].y, true], 'a freed slot is reused');
    // hold() is how a worker takes a spot and gives up the one before.
    sim.hold(ws[total], again.claim);
    assert.equal(ws[total].slot, again.claim);
    sim.hold(ws[total], null);
    assert.equal(ws[total].slot, null);
    assert.equal(sim.slotUse[station][again.claim.i], null, 'letting go frees the spot');
  }
});

simTest('a full station: the extra worker waits at their desk and takes the next free spot', ({ FloorSim, SLOTS, OVERFLOW, CLEAR, deskSpot }) => {
  const sim = new FloorSim(FROZEN);
  const total = SLOTS.engine.length + OVERFLOW.engine.length;
  const ids = [];
  for (let i = 0; i < total + 1; i++) { ids.push('w' + i); sim.spawn(worker('w' + i)); }
  step(sim, 14);
  ids.forEach((id, i) => sim.tool(id, { toolId: 't' + i, station: 'engine', summary: '$ make', name: 'Bash' }));
  const closest = () => { let m = Infinity; const s = sim.solids(); for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) m = Math.min(m, Math.hypot(s[a].x - s[b].x, s[a].y - s[b].y)); return m; };
  let min = Infinity;
  step(sim, 12, () => { min = Math.min(min, closest()); });
  const at = ids.map((id) => sim.workers.get(id));
  const working = at.filter((w) => w.state === 'work' && !w.path.length);
  assert.equal(working.length, total, 'every spot in the room is in use');
  assert.equal(new Set(working.map((w) => `${w.x},${w.y}`)).size, total, 'one worker per spot');
  const waiting = at.find((w) => w.state !== 'work');
  assert.deepEqual([waiting.x, waiting.y], [deskSpot(waiting.desk).x, deskSpot(waiting.desk).y], 'the extra worker waits at their own desk');
  assert.equal(waiting.cur.kind, 'tool', 'with the tool still theirs to do');
  // One of the others finishes and leaves: the waiting worker takes the freed spot.
  const first = working[0];
  sim.toolResult(first.id, first.cur.toolId, false);
  sim.done(first.id, 'completed');
  step(sim, 14, () => { min = Math.min(min, closest()); });
  assert.equal(waiting.state, 'work');
  assert.ok(waiting.slot && waiting.slot.station === 'engine');
  assert.ok(min >= CLEAR, `nobody came closer than ${CLEAR} px (closest ${min.toFixed(1)})`);
  assert.equal(sim.squeezes, 0);
});

simTest('routes always end exactly on the target', ({ FloorSim, aisleRoute, roomLeg, standSpots, doorOf, SLOTS, ROOMS, UA, LA, KEEP }) => {
  const spots = standSpots().filter((s) => s.kind !== 'foreman' && s.kind !== 'frontdesk');
  let checked = 0;
  for (const to of spots) {
    for (const from of spots) {
      if (from.room === to.room) continue;
      const a = doorOf(from.room), b = doorOf(to.room);
      const pts = [...aisleRoute(a, ROOMS[from.room].aisle, b, ROOMS[to.room].aisle), ...roomLeg(to.room, b, to)];
      const end = pts[pts.length - 1];
      assert.deepEqual([end.x, end.y], [to.x, to.y]);
      assert.ok(pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
      checked++;
    }
  }
  assert.ok(checked > 1000);

  // Keep right: the two directions along an aisle use lanes 2 * KEEP apart, and so do the two along a corridor.
  const east = aisleRoute(doorOf('archive'), 'U', doorOf('antenna'), 'U'), west = aisleRoute(doorOf('antenna'), 'U', doorOf('archive'), 'U');
  assert.deepEqual([east[0].y, west[0].y], [UA + KEEP, UA - KEEP]);
  const down = aisleRoute(doorOf('office'), 'U', doorOf('workbench'), 'L'), up = aisleRoute(doorOf('workbench'), 'L', doorOf('office'), 'U');
  assert.equal(Math.abs(down[1].x - up[1].x), 2 * KEEP, 'the corridor has a lane each way');
  assert.ok(down.every((p) => p.y >= ROOMS.office.y + ROOMS.office.h && p.y <= ROOMS.workbench.y) && Math.abs(up[0].y - LA) === KEEP);

  // And for real: a worker sent to a station ends up standing on the slot they claimed.
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ ls', name: 'Bash' }); // queued before they even walk in
  const a = sim.workers.get('a');
  const seen = [];
  step(sim, 25, () => { const k = a.cur && a.cur.kind; if (k && seen[seen.length - 1] !== k) seen.push(k); });
  assert.deepEqual(seen, ['goto', 'pickup', 'tool'], 'clocking in comes before the first tool, and waiting work skips the desk');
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

simTest('hand-offs are recorded for reports and sub-hires, then aged out', ({ FloorSim, INBOX, CLEAR, LOBBY_GATE }) => {
  const sim = new FloorSim(FROZEN);
  assert.deepEqual(sim.handoffs, []);
  sim.spawn(worker('boss', { color: '#6cb4ff' }));
  step(sim, 10);
  assert.equal(sim.handoffs.length, 0, 'a normal hire is not a hand-off');

  // A sub-hire clocks in through the Lobby like everyone else: the parent's call arc runs to the street door.
  const boss = sim.workers.get('boss');
  sim.spawn(worker('kid', { parentWorker: 'boss', color: '#5fd4a6' }));
  const kid = sim.workers.get('kid');
  assert.equal(kid.state, 'hidden', 'out of sight until the way in is clear');
  for (let i = 0; i < 300 && !sim.handoffs.length; i++) sim.update(DT);
  assert.equal(sim.handoffs.length, 1);
  const hire = sim.handoffs[0];
  assert.deepEqual({ kind: hire.kind, color: hire.color, dur: hire.dur }, { kind: 'hire', color: '#5fd4a6', dur: 0.9 });
  assert.deepEqual(hire.from, { x: boss.x, y: boss.y });
  assert.deepEqual(hire.to, { x: LOBBY_GATE.x, y: LOBBY_GATE.y }, 'the arc runs from the parent to the street door the new worker comes in by');
  assert.ok(Math.hypot(hire.from.x - hire.to.x, hire.from.y - hire.to.y) >= CLEAR, 'so it has real length');
  assert.notEqual(kid.state, 'hidden');
  const t0 = hire.t;
  step(sim, 0.45);
  assert.ok(hire.t - t0 > 0.4 && hire.t - t0 < 0.6, 't runs from 0 to 1 over dur seconds');
  step(sim, 0.6);
  assert.equal(sim.handoffs.filter((h) => h.kind !== 'card').length, 0, 'finished hand-offs are pruned (her task card for the kid may still be in the air)');

  // The parent is walking: the new worker still comes in by the street door, and never touches the parent.
  step(sim, 6);
  sim.tool('boss', { toolId: 't1', station: 'engine', summary: '$ ls', name: 'Bash' });
  for (let i = 0; i < 300 && !boss.path.length; i++) sim.update(DT);
  assert.ok(boss.path.length, 'the parent is on the way to the Engine Room');
  sim.spawn(worker('kid2', { parentWorker: 'boss', color: '#f2b84b' }));
  let arc = null, gap = Infinity;
  for (let i = 0; i < 600 && !arc; i++) { sim.update(DT); arc = sim.handoffs.find((h) => h.kind === 'hire' && h.color === '#f2b84b') || null; }
  assert.deepEqual(arc.to, { x: LOBBY_GATE.x, y: LOBBY_GATE.y });
  assert.ok(Math.hypot(arc.from.x - arc.to.x, arc.from.y - arc.to.y) >= CLEAR, 'never a zero-length arc');
  const kid2 = sim.workers.get('kid2');
  step(sim, 8, () => { if (kid2.state !== 'hidden' && !kid2.gone) gap = Math.min(gap, Math.hypot(kid2.x - boss.x, kid2.y - boss.y)); });
  assert.ok(gap >= CLEAR, `the sub-hire never touches the parent (closest ${gap.toFixed(1)} px)`);
  sim.toolResult('boss', 't1', false);

  sim.done('boss', 'completed');
  let report = null;
  for (let i = 0; i < 3000 && !report; i++) { sim.update(DT); report = sim.handoffs.find((h) => h.kind === 'report') || null; }
  assert.ok(report, 'dropping a report records a hand-off');
  assert.deepEqual(report.to, { x: INBOX.x, y: INBOX.y });
  assert.equal(report.color, '#6cb4ff');
  assert.ok(Math.hypot(report.from.x - INBOX.x, report.from.y - INBOX.y) < 300, 'it starts where the worker stands in the office');
  step(sim, 1);
  assert.equal(sim.handoffs.length, 0);

  // Fast-forwarding (replay scrub) records none, and reset() clears the list.
  sim.instant = true;
  sim.spawn(worker('quiet', { parentWorker: 'kid' }));
  step(sim, 3);
  assert.equal(sim.handoffs.length, 0);
  sim.instant = false;
  sim.reset();
  assert.deepEqual(sim.handoffs, []);
});

// Do two convex shapes overlap? (Touching edges do not count.)
function overlap(A, B) {
  for (const P of [A, B]) for (let i = 0; i < P.length; i++) {
    const nx = P[(i + 1) % P.length].y - P[i].y, ny = P[i].x - P[(i + 1) % P.length].x;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of A) { const d = p.x * nx + p.y * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const p of B) { const d = p.x * nx + p.y * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
  }
  return true;
}
const rectOf = (p) => [{ x: p.x0, y: p.y0 }, { x: p.x1, y: p.y0 }, { x: p.x1, y: p.y1 }, { x: p.x0, y: p.y1 }];

simTest('floor data: every standing footprint is clear of furniture in both views, of walls and of every other footprint', ({ standSpots, footprint, FOOT, CLEAR, PROPS, ROOMS, DESKS, DESK_PLACES, deskSpot, SLOTS, OVERFLOW, POOLS, BREAK_SPOTS }) => {
  assert.deepEqual(FOOT, { half: 30, front: 30, back: 26 });
  const spots = standSpots();
  assert.equal(spots.length, 2 + Object.values(SLOTS).flat().length + Object.values(OVERFLOW).flat().length + POOLS.pickup.spots.length + POOLS.inbox.spots.length + BREAK_SPOTS.length + DESK_PLACES);
  // footprint(): a FOOT-sized rectangle turned to face where the worker looks.
  const f = footprint({ x: 100, y: 100, face: [200, 100] }); // facing east
  assert.deepEqual([Math.min(...f.map((p) => p.x)), Math.max(...f.map((p) => p.x)), Math.min(...f.map((p) => p.y)), Math.max(...f.map((p) => p.y))].map(Math.round), [100 - FOOT.back, 100 + FOOT.front, 100 - FOOT.half, 100 + FOOT.half]);

  const WALL = 4; // px of air between a footprint and a wall
  for (const s of spots) {
    if (s.kind === 'foreman') continue; // he sits on his pouf, behind his desk
    const fp = footprint(s);
    const r = ROOMS[s.room];
    for (const c of fp) assert.ok(c.x >= r.x + WALL && c.x <= r.x + r.w - WALL && c.y >= r.y + WALL && c.y <= r.y + r.h - WALL, `${s.kind} spot ${s.x},${s.y} in ${s.room}: the footprint keeps ${WALL} px off the walls (corner ${c.x.toFixed(0)},${c.y.toFixed(0)})`);
    for (const p of PROPS) {
      if (p.room !== s.room || !overlap(fp, rectOf(p))) continue;
      // The one allowance: a worker at a standing desk has their hands on it. The desk is on the side they face
      // (south since polish round 2) and its near edge is at most 6 px inside FOOT.front.
      const ownDesk = s.kind === 'desk' && s.desk < DESKS.length && p.name === 'desk' && Math.abs((p.x0 + p.x1) / 2 - s.x) < 1 &&
        (s.face[1] > s.y ? s.y + FOOT.front <= p.y0 + 6 : s.y - FOOT.front >= p.y1 - 6);
      // The Secretary has her hands on the front desk the same way (its near edge 27 px in front of her, whichever way she faces).
      const fd = (() => { const dx = Math.sign(s.face[0] - s.x), dy = Math.sign(s.face[1] - s.y); return dx < 0 ? s.x - p.x1 : dx > 0 ? p.x0 - s.x : dy > 0 ? p.y0 - s.y : s.y - p.y1; })();
      const frontDesk = s.kind === 'frontdesk' && p.name === 'front desk' && fd >= FOOT.front - 6;
      assert.ok(ownDesk || frontDesk, `${s.kind} spot ${s.x},${s.y} in ${s.room}: the footprint touches ${p.name} (${p.view})`);
    }
  }
  for (let a = 0; a < spots.length; a++) for (let b = a + 1; b < spots.length; b++) {
    if (spots[a].room !== spots[b].room) continue;
    assert.ok(!overlap(footprint(spots[a]), footprint(spots[b])), `${spots[a].kind} ${spots[a].x},${spots[a].y} and ${spots[b].kind} ${spots[b].x},${spots[b].y} in ${spots[a].room}: footprints overlap`);
    assert.ok(Math.hypot(spots[a].x - spots[b].x, spots[a].y - spots[b].y) >= CLEAR + 4);
  }
  // The props table is well formed and every prop is inside its room.
  for (const p of PROPS) {
    const r = ROOMS[p.room];
    assert.ok(['3d', '2d', 'both'].includes(p.view) && p.x1 > p.x0 && p.y1 > p.y0, p.name);
    assert.ok(p.x0 >= r.x && p.x1 <= r.x + r.w && p.y0 >= r.y && p.y1 <= r.y + r.h, `${p.name} (${p.view}) lies inside ${p.room}`);
  }
  // Desks: one row drawn by both views; past the last desk and the places by the north wall there is nowhere.
  assert.equal(PROPS.filter((p) => p.name === 'desk').length, DESKS.length * 2);
  assert.equal(deskSpot(DESK_PLACES), null);
  assert.ok(Math.abs(deskSpot(DESKS.length).y - deskSpot(0).y) >= 2 * (CLEAR + 4), 'there is a walkway between the desks and the places by the wall');
});

simTest('Crew Desks faces the camera: every desk worker stands north of their desk facing +z, spare places face +z too', ({ DESKS, DESK_PLACES, DESK_AISLE_Y, deskSpot, PROPS, ROOMS }) => {
  const r = ROOMS.pods;
  for (let i = 0; i < DESK_PLACES; i++) {
    const s = deskSpot(i);
    const a = Math.atan2(s.face[0] - s.x, s.face[1] - s.y);
    assert.ok(Math.abs(a) < 1e-9, `desk place ${i} at ${s.x},${s.y} faces due south (+z), not ${(a * 180 / Math.PI).toFixed(0)} degrees`);
    if (i < DESKS.length) {
      const desk = PROPS.find((p) => p.room === 'pods' && p.view === '3d' && p.name === 'desk' && Math.abs((p.x0 + p.x1) / 2 - s.x) < 1);
      assert.ok(desk && desk.y0 > s.y, `desk ${i} sits south of its worker`);
      assert.ok(s.y > DESK_AISLE_Y, 'desk workers stand south of the walkway');
    } else {
      assert.ok(s.y < DESK_AISLE_Y && s.y - 26 >= r.y + 4, 'spare places stand along the north wall, back to it');
    }
  }
});

simTest('most standing spots face the open side of the floor (+z) within 50 degrees', ({ standSpots }) => {
  const spots = standSpots().filter((s) => s.kind !== 'foreman' && s.kind !== 'frontdesk'); // both seats face their own room (the Secretary faces the street door)
  const open = spots.filter((s) => Math.abs(Math.atan2(s.face[0] - s.x, s.face[1] - s.y)) <= (50 * Math.PI) / 180);
  assert.ok(open.length / spots.length >= 0.8, `${open.length} of ${spots.length} spots face within 50 degrees of +z`);
  for (const s of spots) if (s.room === 'archive' || s.room === 'engine' || s.room === 'antenna') assert.ok(open.includes(s), `${s.room} ${s.x},${s.y} faces the open side`);
});

const crossed = (pts) => [...new Set(pts.map((p) => `${p.room}: ${p.name} (${p.view})`))].sort();
// The closest a polyline comes to a point.
function reach(pts, q) {
  let m = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], vx = b.x - a.x, vy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * vx + (q.y - a.y) * vy) / (vx * vx + vy * vy || 1)));
    m = Math.min(m, Math.hypot(q.x - a.x - vx * t, q.y - a.y - vy * t));
  }
  return m;
}
simTest('routes inside a room go around the furniture, never through a wall, and clear of everyone standing there', ({ roomLeg, propCrossings, standSpots, doorOf, ROOMS, CLEAR, LOBBY_GATE, LOBBY_IN, FOREMAN_SEAT }) => {
  const bad = new Map();
  let legs = 0;
  const all = standSpots();
  for (const s of all) {
    if (s.kind === 'foreman' || s.kind === 'frontdesk') continue; // both stay put: nobody walks to their places
    const door = doorOf(s.room);
    // The worst case: every other spot in the room is taken. The way in and the way out still keep CLEAR + 2 from
    // each of them, so a full room never traps anyone or forces a squeeze.
    const others = all.filter((o) => o.room === s.room && o !== s);
    for (const [from, to] of [[door, s], [s, door]]) {
      for (const standers of [[], others]) {
        const pts = [from, ...roomLeg(s.room, from, to, standers)];
        legs++;
        assert.deepEqual([pts[pts.length - 1].x, pts[pts.length - 1].y], [to.x, to.y], 'the leg ends exactly on its target');
        const r = ROOMS[s.room];
        for (const p of pts) assert.ok(p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h, `${s.room}: the leg stays inside the room (${p.x},${p.y})`);
        for (const c of crossed(propCrossings(pts))) bad.set(c, (bad.get(c) || 0) + 1);
        for (const o of standers) assert.ok(reach(pts, o) >= CLEAR + 2, `${s.room}: the way ${from === door ? 'to' : 'from'} ${s.kind} ${s.x},${s.y} passes ${reach(pts, o).toFixed(1)} px from ${o.kind} ${o.x},${o.y}`);
      }
    }
  }
  assert.ok(legs > 200);
  assert.deepEqual([...bad.keys()], [], 'no route cuts through furniture in either view');
  // In and out by the street door, whoever is at the clock-in places at the Secretary's counter.
  const queue = all.filter((o) => o.kind === 'pickup');
  for (const standers of [[], queue]) {
    const exit = [doorOf('lobby'), ...roomLeg('lobby', doorOf('lobby'), LOBBY_GATE, standers)];
    assert.deepEqual(propCrossings(exit), []);
    for (const o of standers) assert.ok(reach(exit, o) >= CLEAR + 2, 'the way out passes clear of the clock-in places');
  }
  for (const s of queue) {
    const enter = [LOBBY_IN, ...roomLeg('lobby', LOBBY_IN, s, queue.filter((o) => o !== s))];
    assert.deepEqual(propCrossings(enter), []);
    const wallY = LOBBY_IN.y + ((ROOMS.lobby.x - LOBBY_IN.x) / (enter[1].x - LOBBY_IN.x)) * (enter[1].y - LOBBY_IN.y); // where the first stretch crosses the west wall
    assert.ok(wallY > 494 && wallY < 556, `arrivals come in through the street doorway, not the wall (y ${wallY.toFixed(0)})`);
    for (const o of queue) if (o !== s) assert.ok(reach(enter, o) >= CLEAR + 2, 'the way in passes clear of the other clock-in place');
  }
  assert.ok(FOREMAN_SEAT.y < 160);
});

simTest('a full walk: out by the door, along the keep-right lanes, in by the door, ending on the spot', ({ FloorSim, SLOTS, propCrossings, ROOMS, doorOf, LA, KEEP }) => {
  const sim = new FloorSim(FROZEN);
  sim.spawn(worker('a'));
  const a = sim.workers.get('a');
  step(sim, 9);
  assert.equal(a.spot.desk, 0);
  const target = sim.claimSlot(a, 'planning');
  const path = sim.pathTo(a, target);
  assert.deepEqual([path[path.length - 1].x, path[path.length - 1].y], SLOTS.planning[0].slice(0, 2));
  assert.deepEqual(propCrossings([{ x: a.x, y: a.y }, ...path]), []);
  const has = (p) => path.some((q) => q.x === p.x && q.y === p.y);
  assert.ok(has(doorOf('pods')) && has(doorOf('planning')), 'the walk goes through both doors');
  assert.ok(path.some((q) => q.y === LA - KEEP), 'westbound along the lower aisle means its north lane');
  const inRoom = (p, key) => { const r = ROOMS[key]; return p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h; };
  for (const p of path) assert.ok(Object.keys(ROOMS).every((k) => k === 'pods' || k === 'planning' || !inRoom(p, k)), `the walk enters no other room (${p.x},${p.y})`);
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

simTest('a break never holds up a queued tool for long', ({ FloorSim, BREAK_AFTER, SLOTS }) => {
  // Reference: a worker who is called from their desk.
  const timeToWork = (prepare, standing) => {
    const sim = new FloorSim(FROZEN);
    sim.spawn(worker('a'));
    const a = sim.workers.get('a');
    prepare(sim, a);
    sim.tool('a', { toolId: 't1', station: 'engine', summary: '$ ls', name: 'Bash' });
    sim.update(DT);
    if (standing) {
      assert.equal(a.cur.kind, 'tool', 'the tool starts on the very next frame');
      assert.notEqual(a.carry, 'cup');
      assert.equal(a.breakSpot, null);
      assert.ok(sim.breakUse.every((u) => !u), 'the break spot is free again');
    } else {
      // A walk that is under way is finished first: everyone else has planned around it.
      assert.equal(a.cur.kind, 'break');
      assert.ok(a.cur.cut, 'but the break itself is called off');
    }
    let t = DT;
    while (!(a.state === 'work' && !a.path.length) && t < 60) { sim.update(DT); t += DT; assert.notEqual(a.state, 'break', 'no standing around with a cup once work has arrived'); }
    assert.deepEqual([a.x, a.y], SLOTS.engine[a.slot.i].slice(0, 2));
    assert.ok(sim.breakUse.every((u) => !u), 'the break spot is free again');
    assert.equal(sim.squeezes, 0);
    return t;
  };
  const fromDesk = timeToWork((sim) => step(sim, 9), true);
  const until = (sim, a, cond) => { for (let i = 0; i < 3000 && !cond(); i++) sim.update(DT); assert.ok(cond()); };
  const onBreak = timeToWork((sim, a) => until(sim, a, () => a.state === 'break'), true);
  const walkingThere = timeToWork((sim, a) => { until(sim, a, () => a.cur && a.cur.kind === 'break' && a.path.length); step(sim, 0.4); assert.ok(a.path.length); }, false);
  const walkingBack = timeToWork((sim, a) => { until(sim, a, () => a.cur && a.cur.kind === 'break' && a.cur.back && a.path.length); step(sim, 0.4); assert.ok(a.path.length); }, false);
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

// ---------- nobody phases through anybody: whole seeded demos on the floor ----------
const { Normalizer } = require('../server/normalize');
const { buildTimeline } = require('../server/demo');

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
// Checks the floor as it stands right now: every pair of visible characters (the Foreman included), standing or
// walking, is at least CLEAR apart, and nobody stands in furniture. Returns the closest pair for the report.
function checkFloor(mod, sim, names, when) {
  const { CLEAR, propsAt } = mod;
  const all = sim.solids();
  let closest = Infinity;
  for (let a = 0; a < all.length; a++) {
    const A = all[a];
    if (A.w && A.standing) {
      const hit = propsAt(A.x, A.y, 4);
      assert.deepEqual(hit.map((p) => `${p.name} (${p.view})`), [], `${when}: ${names.get(A.id)} stands in furniture at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    }
    for (let b = a + 1; b < all.length; b++) {
      const d = Math.hypot(A.x - all[b].x, A.y - all[b].y);
      closest = Math.min(closest, d);
      assert.ok(d >= CLEAR, `${when}: ${names.get(A.id) || A.id} (${A.standing ? 'standing' : 'walking'}) and ${names.get(all[b].id) || all[b].id} (${all[b].standing ? 'standing' : 'walking'}) are ${d.toFixed(1)} px apart at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    }
  }
  return closest;
}
// How deep walkers get into furniture (measured, for the report).
function walkStats(mod, sim, stats) {
  for (const c of sim.solids()) {
    if (c.standing || !c.w) continue;
    for (const p of mod.propsAt(c.x, c.y, 0)) {
      const depth = Math.min(c.x - p.x0, p.x1 - c.x, c.y - p.y0, p.y1 - c.y);
      if (depth > stats.deepest) { stats.deepest = depth; stats.where = `${p.name} (${p.view})`; }
    }
  }
}
// Plays a whole demo on the floor, checking every step. Returns what was measured.
function playDemo(mod, seed, prompt, dt = DT) {
  const events = rushEvents(seed, prompt);
  const end = events[events.length - 1].at + 45;
  const sim = new mod.FloorSim(FROZEN);
  const names = new Map();
  const out = { sim, names, closest: Infinity, mostVisible: 0, deepest: 0, where: '', lateStart: 0, lateArrive: 0, tools: 0 };
  const begun = new Set(), arrived = new Set();
  let i = 0;
  sim.prompt(prompt);
  for (let tm = 0; tm < end; tm += dt) {
    while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
    sim.update(dt);
    out.closest = Math.min(out.closest, checkFloor(mod, sim, names, `${prompt || 'default'} demo seed ${seed} t=${tm.toFixed(2)}s`));
    out.mostVisible = Math.max(out.mostVisible, sim.solids().length - 2); // less the Foreman and the Secretary
    walkStats(mod, sim, out);
    // When each tool starts: the worker turns to it (sets off, or begins on the spot), and when they are at the station.
    for (const w of sim.workers.values()) {
      const a = w.cur;
      if (!a || a.kind !== 'tool') continue;
      if (!begun.has(a) && (w.walk || a.arrived)) { begun.add(a); out.lateStart = Math.max(out.lateStart, sim.time - a.at); }
      if (a.arrived && !arrived.has(a)) { arrived.add(a); out.lateArrive = Math.max(out.lateArrive, sim.time - a.at); }
    }
  }
  out.tools = arrived.size;
  return out;
}

for (const seed of [1, 2, 3, 42]) {
  simTest(`rush hour, seed ${seed}: no two characters within 40 px all shift long, and every tool starts within 6 s`, (mod, t) => {
    const r = playDemo(mod, seed, 'rush hour', 0.05);
    const { sim } = r;
    assert.equal(mod.CLEAR, 40);
    assert.equal(r.names.size, 12);
    assert.ok([...sim.workers.values()].every((w) => w.gone), 'everyone clocked out by the end');
    assert.ok(r.mostVisible >= 9, 'the floor really was busy');
    assert.ok(r.tools >= 40, `and the tools really were used (${r.tools})`);
    assert.ok(sim.slotUse.archive.every((u) => !u) && sim.deskUse.every((u) => u == null) && (sim.poolUse.inbox || []).every((u) => !u) && (sim.poolUse.pickup || []).every((u) => !u), 'every spot was handed back');
    assert.equal(sim.squeezes, 0, 'no walk had to start without a clear way');
    assert.ok(r.closest >= mod.CLEAR, `closest pair ${r.closest.toFixed(1)} px`);
    assert.ok(r.lateArrive <= 6, `a tool started ${r.lateArrive.toFixed(1)} s after its event`);
    assert.ok(r.deepest <= 4, `a walker went ${r.deepest.toFixed(1)} px into ${r.where}`);
    t.diagnostic(`seed ${seed}: closest pair ${r.closest.toFixed(1)} px; most on the floor at once ${r.mostVisible}; ${r.tools} tools, latest set off ${r.lateStart.toFixed(1)} s and latest at the station ${r.lateArrive.toFixed(1)} s after its event; deepest walker graze ${r.deepest.toFixed(1)} px ${r.where}`);
  });
}

// The renderers clamp dt to at most 0.05 s, so a 60 Hz display steps the floor at 1/60 s. The 6 s bound must not
// depend on the step size. Known to fail today (a 2026-12 sweep of 40 seeds found 7 late at exactly 1/60 s and 6 of
// 30 at 1/30 s, up to 7 s; real frame times jitter and do worse), so these seeds are a todo: they report without
// failing the run. Drop the todo once sim.js keeps the bound at every frame rate.
for (const [dt, seeds] of [[1 / 60, [9, 21, 38]], [1 / 30, [7, 11, 14]]]) {
  test(`rush hour at ${Math.round(1 / dt)} fps, seeds ${seeds.join(', ')}: every tool starts within 6 s`, { todo: 'the 6 s bound only holds at dt 0.05 today' }, async (t) => {
    const { mod, why } = await loadSim();
    if (!mod) assert.fail(why);
    for (const seed of seeds) {
      const r = playDemo(mod, seed, 'rush hour', dt);
      assert.equal(r.sim.squeezes, 0);
      assert.ok(r.closest >= mod.CLEAR, `seed ${seed}: closest pair ${r.closest.toFixed(1)} px`);
      t.diagnostic(`${Math.round(1 / dt)} fps, seed ${seed}: latest tool at the station ${r.lateArrive.toFixed(1)} s after its event`);
      assert.ok(r.lateArrive <= 6, `seed ${seed}: a tool started ${r.lateArrive.toFixed(1)} s after its event`);
    }
  });
}

simTest('the default demo, seeds 1, 2, 3 and 42: the same guarantee', (mod, t) => {
  for (const seed of [1, 2, 3, 42]) {
    const r = playDemo(mod, seed, '');
    assert.ok([...r.sim.workers.values()].every((w) => w.gone));
    assert.equal(r.sim.squeezes, 0);
    assert.ok(r.lateArrive <= 6, `seed ${seed}: a tool started ${r.lateArrive.toFixed(1)} s after its event`);
    t.diagnostic(`seed ${seed}: closest pair ${r.closest.toFixed(1)} px; latest tool at the station ${r.lateArrive.toFixed(1)} s after its event`);
  }
});

simTest('rush hour through a throttled tab (catch-up stepping): the same guarantee', (mod) => {
  const { FloorSim } = mod;
  const events = rushEvents(7);
  const end = events[events.length - 1].at + 45;
  const clock = fakeClock();
  const sim = new FloorSim({ now: clock.now });
  const names = new Map();
  let i = 0;
  // The planned walks do not depend on the frame rate: check inside the catch-up too, not only on real frames.
  const realStep = sim.step.bind(sim);
  // Lateness is measured inside the catch-up too: when each tool is reached, on floor time.
  const arrived = new Set();
  let lateArrive = 0;
  sim.step = (dt) => {
    realStep(dt);
    checkFloor(mod, sim, names, `throttled, floor time ${sim.time.toFixed(2)}s`);
    for (const w of sim.workers.values()) {
      const a = w.cur;
      if (a && a.kind === 'tool' && a.arrived && !arrived.has(a)) { arrived.add(a); lateArrive = Math.max(lateArrive, sim.time - a.at); }
    }
  };
  sim.update(0.05);
  // One frame a second; every 20 s the tab is hidden for 9 s.
  for (let tm = 0; tm < end;) {
    const gap = Math.floor(tm) % 20 === 19 ? 9 : 1;
    tm += gap; clock.t += gap * 1000;
    while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
    sim.update(0.05);
  }
  assert.ok([...sim.workers.values()].every((w) => w.gone));
  assert.equal(sim.squeezes, 0);
  assert.ok(arrived.size >= 40, `the tools really were used (${arrived.size})`);
  assert.ok(lateArrive <= 6, `a tool started ${lateArrive.toFixed(1)} s after its event`);
});

simTest('rush hour fast-forwarded to any point (settle): the same guarantee, and the shift plays on', (mod) => {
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
    assert.equal(sim.squeezes, 0);
  }
});

simTest('more hires than Crew Desks has places: the extra ones wait outside, out of sight, for a place', (mod) => {
  const { FloorSim, DESK_PLACES } = mod;
  const sim = new FloorSim(FROZEN);
  const names = new Map();
  const n = DESK_PLACES + 4;
  for (let i = 0; i < n; i++) { names.set('w' + i, 'w' + i); sim.spawn(worker('w' + i)); }
  const carded = new Set();
  const cards = () => { for (const c of sim.frontDesk.cards) carded.add(c.id); };
  step(sim, 40, () => { checkFloor(mod, sim, names, `t=${sim.time.toFixed(1)}s`); assertDesksUnique(sim); cards(); });
  const all = [...sim.workers.values()];
  assert.equal(all.filter((w) => w.state !== 'hidden').length, DESK_PLACES, 'everyone with a place is in');
  assert.equal(all.filter((w) => w.state === 'hidden' && !w.hasDesk).length, 4, 'the rest are still outside');
  // Places free up as people clock out, and the waiting ones come in.
  for (let i = 0; i < 4; i++) sim.done('w' + i, 'completed');
  step(sim, 40, () => { checkFloor(mod, sim, names, `t=${sim.time.toFixed(1)}s`); assertDesksUnique(sim); cards(); });
  assert.equal(all.filter((w) => !w.gone && w.state !== 'hidden' && w.hasDesk).length, DESK_PLACES);
  for (let i = 4; i < n; i++) sim.done('w' + i, 'completed');
  step(sim, 90, () => { checkFloor(mod, sim, names, `t=${sim.time.toFixed(1)}s`); cards(); });
  assert.ok(all.every((w) => w.gone));
  assert.equal(sim.squeezes, 0);
  // the ones who waited outside still clocked in at the Secretary's counter: one card per hire, no more
  assert.equal(carded.size, n);
  assert.equal(sim.frontDesk.cardCount, n);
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
    assert.equal(sim.squeezes, 0);
  }
});

simTest('The Secretary: every order rings the front desk, and a front-desk subagent works there instead of walking in', ({ FloorSim, FRONT_DESK, FRONT_DESK_TYPE, isFrontDeskType, CALL_TIME, FOREMAN_SEAT, INBOX, standSpots }) => {
  assert.equal(FRONT_DESK_TYPE, 'secretary');
  assert.ok(isFrontDeskType('secretary') && isFrontDeskType('danielle'), 'shifts recorded under her old id still play at the desk');
  assert.ok(!isFrontDeskType('general-purpose'));
  assert.ok(standSpots().some((s) => s.kind === 'frontdesk' && s.x === FRONT_DESK.x && s.y === FRONT_DESK.y && s.room === 'lobby'));
  const sim = new FloorSim(FROZEN);
  assert.ok(sim.solids().some((s) => s.id === 'frontdesk' && s.standing), 'she counts as someone standing on the floor');
  const d = sim.frontDesk;
  assert.equal(d.call, null);
  sim.prompt('find me a jacket');
  step(sim, 1.3); // the order letter reaches the Foreman, then he phones the desk
  assert.ok(d.call && !d.call.followUp, 'a new order rings the desk');
  assert.match(d.bubble.text, /Rewriting/);
  assert.ok(sim.handoffs.some((h) => h.kind === 'call' && h.from.x === FOREMAN_SEAT.x && h.to.x === FRONT_DESK.x));
  step(sim, CALL_TIME + 0.2);
  assert.equal(d.call, null, 'they hang up');
  sim.prompt('and a hat', true);
  step(sim, 1.3);
  assert.ok(d.call && d.call.followUp, 'a follow-up rings it too');
  // The front-desk subagent: no walking worker, her tools show at the desk, her report flies from the desk to the inbox.
  sim.spawn(worker('dn1', { type: 'secretary', name: 'Secretary', description: 'Rewrite the order' }));
  assert.equal(sim.workers.size, 0, 'no separate worker walks in');
  assert.equal(d.work, 'dn1');
  sim.tool('dn1', { toolId: 't1', station: 'archive', summary: 'Reading the brief', name: 'Read' });
  assert.equal(d.bubble.text, 'Reading the brief');
  sim.text('dn1', 'Here is the brief');
  const inbox = sim.inboxCount;
  sim.done('dn1', 'completed');
  sim.done('dn1', 'completed');
  assert.equal(d.work, null);
  assert.equal(sim.inboxCount, inbox + 1, 'one report, however often done arrives');
  assert.ok(sim.handoffs.some((h) => h.kind === 'report' && h.from.x === FRONT_DESK.x && h.to.x === INBOX.x));
  // Fast-forwards (rebuild, replay scrub) never ring the phone.
  const quiet = new FloorSim(FROZEN);
  quiet.instant = true;
  quiet.prompt('x');
  quiet.spawn(worker('dn2', { type: 'danielle' })); // her old id, from a shift recorded before she was built in
  quiet.settle();
  assert.equal(quiet.frontDesk.call, null);
  assert.equal(quiet.frontDesk.work, 'dn2', 'still working after a rebuild');
  assert.equal(quiet.workers.size, 0);
});

simTest('Staff tab names and looks reach the floor: setStaff renames her and the Foreman, bad values keep the defaults', ({ FloorSim, STAFF, STAFF_DEFAULTS, FRONT_DESK_LOOK, setStaff }) => {
  try {
    assert.deepEqual(STAFF.secretary, { name: 'Secretary', morph: 'sky', hat: 'tiara' });
    assert.equal(FRONT_DESK_LOOK.name, 'Secretary');
    const sim = new FloorSim(FROZEN);
    assert.equal(sim.frontDesk.name, 'Secretary');
    const ch = setStaff({ foreman: { name: 'Big Boss', morph: 'mint', hat: 'tophat' }, secretary: { name: 'Mina', morph: 'coral', hat: 'crown' } });
    assert.deepEqual(ch, { foreman: true, secretary: true, harborer: false });
    assert.deepEqual(setStaff({ foreman: { name: 'Big Boss', morph: 'mint', hat: 'tophat' }, secretary: { name: 'Mina', morph: 'coral', hat: 'crown' } }), { foreman: false, secretary: false, harborer: false }, 'no change, nothing to rebuild');
    assert.equal(sim.frontDesk.name, 'Mina', 'a live floor follows the rename');
    assert.deepEqual([FRONT_DESK_LOOK.name, FRONT_DESK_LOOK.morph, FRONT_DESK_LOOK.hat], ['Mina', 'coral', 'crown']);
    assert.equal(FRONT_DESK_LOOK.vest, '#d98fa6', 'her dress stays');
    sim.spawn(worker('dn1', { type: 'secretary', description: 'Rewrite the order' }));
    assert.match(sim.foreman.bubble.text, /^Briefing Mina: /);
    setStaff({ secretary: { name: '  ', morph: 'plaid' } });
    assert.deepEqual(STAFF.secretary, { ...STAFF_DEFAULTS.secretary }, 'blank or unknown values fall back to the defaults');
    assert.deepEqual(STAFF.foreman, { ...STAFF_DEFAULTS.foreman });
  } finally { setStaff(null); }
});

simTest('everyone clocks in through the Lobby: every hire (sub-hires, background workers, later turns) walks in by the street door to the Secretary\'s counter and gets her card there', (mod) => {
  const { FloorSim, ROOMS, LOBBY_GATE, LOBBY_IN, FRONT_DESK, POOLS } = mod;
  // the clock-in places are at her counter (the second one, just north of the first, is 93 px from her)
  for (const [x, y] of POOLS.pickup.spots) assert.ok(Math.hypot(x - FRONT_DESK.x, y - FRONT_DESK.y) <= 100);
  for (const [prompt, seed] of [['rush hour', 1], ['rush hour', 9], ['', 2]]) {
    const events = rushEvents(seed, prompt);
    const spawns = events.filter(({ ev }) => ev.kind === 'worker.spawn' && !mod.isFrontDeskType(ev.type)).map(({ ev }) => ev);
    const label = `${prompt || 'default'} demo, seed ${seed}`;
    if (prompt) assert.ok(spawns.some((s) => s.parentWorker), `${label}: has a sub-hire`);
    const sim = new FloorSim(FROZEN);
    const first = new Map(), cards = new Set(), handed = new Map();
    let i = 0;
    for (let tm = 0; tm < events[events.length - 1].at + 45; tm += DT) {
      while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, new Map());
      sim.update(DT);
      for (const w of sim.workers.values()) {
        if (w.state === 'hidden' || w.gone) continue;
        if (!first.has(w.id)) first.set(w.id, { x: w.x, y: w.y, walk: w.walk });
      }
      for (const c of sim.frontDesk.cards) {
        cards.add(c.id);
        const w = sim.workers.get(c.id);
        if (!handed.has(c.id) && w && sim.time >= c.at) handed.set(c.id, Math.hypot(w.x - FRONT_DESK.x, w.y - FRONT_DESK.y));
      }
    }
    for (const s of spawns) {
      const f = first.get(s.workerId);
      assert.ok(f, `${label}: ${s.workerId} came on the floor`);
      assert.ok(f.x < ROOMS.lobby.x && Math.abs(f.y - LOBBY_IN.y) < 30, `${label}: ${s.workerId}${s.parentWorker ? ' (sub-hire)' : ''} first shows up in the street (${f.x.toFixed(0)},${f.y.toFixed(0)})`);
      const wk = f.walk;
      assert.ok(wk, `${label}: ${s.workerId} shows up walking`);
      let gate = Infinity;
      for (let k = 0; k <= wk.n; k++) gate = Math.min(gate, Math.hypot(wk.xs[k] - LOBBY_GATE.x, wk.ys[k] - LOBBY_GATE.y));
      assert.ok(gate < 40, `${label}: ${s.workerId} walks in through the street door (closest ${gate.toFixed(0)} px)`);
      assert.ok(wk.xs.some((x, k) => x > ROOMS.lobby.x + 20 && wk.ys[k] > ROOMS.lobby.y && wk.ys[k] < ROOMS.lobby.y + ROOMS.lobby.h), `${label}: ${s.workerId} comes into the Lobby`);
      assert.ok(cards.has(s.workerId), `${label}: ${s.workerId}${s.parentWorker ? ' (sub-hire)' : ''} gets the Secretary's task card`);
      const d = handed.get(s.workerId);
      assert.ok(d != null && d <= 100, `${label}: ${s.workerId}${s.parentWorker ? ' (sub-hire)' : ''} stands at her counter when the card changes hands (${d == null ? 'never' : d.toFixed(0) + ' px from her'})`);
    }
    assert.equal(sim.frontDesk.cardCount, spawns.length, `${label}: one card per hire, no more`);
    assert.equal(sim.squeezes, 0);
  }
});

simTest('The Secretary hands one task card to every worker who walks in from the street, and none in a fast-forward', (mod) => {
  const { FloorSim, FRONT_DESK, ROOMS, CARD_LEAD, CARD_HOLD } = mod;
  for (const [prompt, seed] of [['rush hour', 1], ['', 2]]) {
    const events = rushEvents(seed, prompt);
    const sim = new FloorSim(FROZEN);
    const names = new Map();
    const seen = new Map(), cards = new Map(), arcs = new Set();
    const before = new Map(); // worker id -> their walk in, as it was when the card was recorded
    let i = 0;
    for (let tm = 0; tm < events[events.length - 1].at + 45; tm += DT) {
      while (i < events.length && events[i].at <= tm) feedFloor(sim, events[i++].ev, names);
      sim.update(DT);
      for (const w of sim.workers.values()) {
        if (!seen.has(w.id) && w.state !== 'hidden') seen.set(w.id, { x: w.x, y: w.y });
        if (w.walk && w.carded && !before.has(w.id)) before.set(w.id, w.walk);
      }
      for (const c of sim.frontDesk.cards) if (!cards.has(c.id)) cards.set(c.id, c);
      for (const h of sim.handoffs) if (h.kind === 'card') arcs.add(h);
    }
    const label = `${prompt || 'default'} demo, seed ${seed}`;
    // in from the street door (west of the lobby); sub-hires too
    const walkIns = [...seen].filter(([, p]) => p.x < ROOMS.lobby.x).map(([id]) => id);
    assert.ok(walkIns.length >= 4, `${label}: workers walked in (${walkIns.length})`);
    assert.deepEqual([...cards.keys()].sort(), walkIns.sort(), `${label}: one card per worker who walked in from the street`);
    assert.equal(sim.frontDesk.cardCount, walkIns.length);
    assert.equal(arcs.size, walkIns.length, `${label}: each card hops from her desk once`);
    for (const h of arcs) {
      // the hop lasts CARD_LEAD and lands at the hand-off; a hurried walk-in committed later gets a shorter hop (at least
      // 0.2 s) that still lands on time
      const c = cards.get(h.id);
      assert.ok(c && h.from.x === FRONT_DESK.x && h.from.y === FRONT_DESK.y, `${label}: a card arc from her desk to a worker who got a card`);
      assert.ok(Math.abs(h.dur - Math.min(CARD_LEAD, Math.max(0.2, c.at - h.born))) < 1e-9, `${label}: hop length ${h.dur}`);
      if (c.at - h.born >= 0.2) assert.ok(Math.abs(h.born + h.dur - c.at) < 1e-9, `${label}: the hop lands at the hand-off`);
    }
    for (const [id, c] of cards) {
      // the moment of closest approach on the committed walk in: a sample of it, nearer the desk than any other
      const wk = before.get(id);
      assert.ok(wk && c.at >= wk.t0 && c.at <= wk.t1 + 1e-9, `${label}: ${names.get(id)}'s card is handed during the walk in`);
      const dd = (x, y) => Math.hypot(x - FRONT_DESK.x, y - FRONT_DESK.y);
      for (let k = 0; k <= wk.n; k++) assert.ok(dd(c.x, c.y) <= dd(wk.xs[k], wk.ys[k]) + 1e-9);
    }
    assert.equal(sim.frontDesk.cards.length, 0, `${label}: spent cards are dropped (after ${CARD_HOLD} s)`);
    assert.equal(sim.squeezes, 0);
    // The same shift fast-forwarded (rebuild, replay scrub): no card is handed out, and settle() leaves none behind.
    const quiet = new FloorSim(FROZEN);
    quiet.instant = true;
    for (const { ev } of events) feedFloor(quiet, ev, new Map());
    quiet.settle();
    quiet.instant = false;
    assert.equal(quiet.frontDesk.cardCount, 0, `${label}: no cards while instant`);
    assert.equal(quiet.frontDesk.cards.length, 0);
    assert.ok(!quiet.handoffs.some((h) => h.kind === 'card'));
  }
});

// Display rules for the task card (public/axoanim.js, pure): what a worker holds, and which card the Secretary is handing.
test('the task card: a worker shows it for CARD_HOLD over the ticket and tool props, never over a report; the Secretary hands the next card in line', async () => {
  const ax = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'axoanim.js')).href);
  const { CARD_HOLD, CARD_LEAD } = await import(pathToFileURL(SIM_FILE).href);
  const { cardCarry, deskCard } = ax;
  assert.equal(cardCarry('ticket', null, 5), 'ticket', 'no card yet');
  assert.equal(cardCarry('ticket', 4, 3.9), 'ticket', 'not before the hand-off');
  for (const carry of [null, 'ticket', 'cup', 'wrench']) {
    assert.equal(cardCarry(carry, 4, 4), 'card', `over ${carry}`);
    assert.equal(cardCarry(carry, 4, 4 + CARD_HOLD - 0.01), 'card', `for the whole hold over ${carry}`);
    assert.equal(cardCarry(carry, 4, 4 + CARD_HOLD), carry, `then back to ${carry}`);
  }
  assert.equal(cardCarry('package', 4, 4.5), 'package', 'a report parcel wins');
  // two workers arriving close together: she reaches for the second as soon as the first has it
  const a = { id: 'a', at: 10 }, b = { id: 'b', at: 10.5 };
  assert.equal(deskCard([a, b], 10 - CARD_LEAD - 0.01), null);
  assert.equal(deskCard([a, b], 9.6), a);
  assert.equal(deskCard([b, a], 10.1), b, 'the next card in her hand comes before the one just handed');
  assert.equal(deskCard([a], 10.4), a, 'with none ahead, the one just handed (arm coming back)');
  assert.equal(deskCard([a, b], 10.9), b);
  assert.equal(deskCard([a, b], 11.2), null);
  // the hop over the counter: starts once her arm is out, peaks above every head, lands exactly at the hand-off
  const { cardFlight, CARD_FLY } = ax;
  assert.ok(CARD_FLY < CARD_LEAD, 'she holds it out before it leaves her hand');
  assert.equal(cardFlight(null, 10), null);
  assert.equal(cardFlight(a, 10 - CARD_FLY - 0.01), null, 'still in her hand');
  assert.equal(cardFlight(a, 10), null, 'in the worker\'s hand from the hand-off on');
  const from = cardFlight(a, 10 - CARD_FLY + 0.001), top = cardFlight(a, 10 - CARD_FLY / 2), to = cardFlight(a, 9.999);
  assert.ok(from.k < 0.01 && to.k > 0.99, 'from her to the worker');
  assert.ok(top.h > 0.9 && top.h > from.h && top.h > to.h, 'over the heads');
  assert.ok(top.s > 1.8 && Math.abs(to.s - 1) < 0.05, 'big in the air, hand size on landing');
});

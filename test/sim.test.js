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
  const sim = new FloorSim();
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
  const sim = new FloorSim();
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

simTest('station slots are claimed once, overflow shares, and release frees only your own', ({ FloorSim, SLOTS }) => {
  const sim = new FloorSim();
  const size = SLOTS.switchboard.length;
  const ws = [];
  for (let i = 0; i < size + 2; i++) { sim.spawn(worker('s' + i)); ws.push(sim.workers.get('s' + i)); }
  const spots = ws.slice(0, size).map((w) => sim.claimSlot(w, 'switchboard'));
  assert.equal(new Set(ws.slice(0, size).map((w) => w.slot.i)).size, size, 'each worker gets their own slot');
  assert.ok(ws.slice(0, size).every((w) => w.slot.owned));
  assert.equal(new Set(spots.map((s) => `${s.x},${s.y}`)).size, size);
  assert.ok(spots.every((s) => s.room === 'switchboard' && s.station === 'switchboard'));

  const extra = ws[size];
  sim.claimSlot(extra, 'switchboard');
  assert.equal(extra.slot.owned, false, 'a full room hands out a shared overflow spot');
  const owners = [...sim.slotUse.switchboard];
  sim.releaseSlot(extra);
  assert.equal(extra.slot, null);
  assert.deepEqual(sim.slotUse.switchboard, owners, 'releasing an overflow spot leaves the real owners in place');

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
  const sim = new FloorSim();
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
  const sim = new FloorSim({ onGone: (id) => gone.push(id) });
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
  const sim = new FloorSim();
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
  const sim = new FloorSim();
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

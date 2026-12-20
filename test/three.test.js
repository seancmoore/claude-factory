// Three factories at once. Each building on the block gets its own FloorSim (public/sim.js); these tests run three
// of them in one process, stepped in the same loop the way the renderers do, and prove that no building can tell
// the other two are there. Same loading trick and same seeded demos (server/demo.js through server/normalize.js)
// as test/sim.test.js.
//
// The key idea: a "plan" says what happens in each building (which seeded demo starts when, a reset, a throttled
// clock). runBlock() plays a plan with all three buildings together, or with only one of them (`only`). The run
// with one building alone happens in a second imported copy of sim.js, so it shares no module-level state (the
// roomGrid and roomLeg caches are the only such state there is) with the three that run together; one reference
// gets a brand new copy to itself, so a cold cache is compared too. Every simulation step of every building
// is fingerprinted; "isolated" means the fingerprints of a building are identical, step for step, in both runs.
//
// Randomness. sim.js calls Math.random() for looks only: a worker's phase and blink, particles, and the pin-board
// notes counter (sim.stickies, bumped in emitAmbient() when a random draw comes in under dt * 1.2). There is one
// Math.random for the whole process, so two runs of the very same floor already differ in those (a floor alone
// run twice has a different sim.stickies after half a minute), and three floors in one loop draw from it in a
// different order than one alone. That is not one building affecting another, but it does make runs impossible
// to compare. So every building here has its own seeded stream, and Math.random is swapped to it for exactly
// the time that building's sim is being fed or stepped (turn()). With that, the comparison covers everything,
// the cosmetic state included (digest), and nothing had to be left out of it. A second digest (core) holds only
// what places and moves characters; one test runs the block on the real shared Math.random and shows that core
// is still identical, which is the proof that the randomness never reaches the planner.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { Normalizer } = require('../server/normalize');
const { buildTimeline } = require('../server/demo');

const SIM_FILE = path.join(__dirname, '..', 'public', 'sim.js');
const BLOCK_FILE = path.join(__dirname, '..', 'public', 'block.js');
let copies = 0;
// A new, separate instance of the sim module on every call (the trailing comment makes the URL unique).
async function importSim() {
  const n = copies++;
  try { return { mod: await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(SIM_FILE, 'utf8') + `\n// copy ${n}\n`).toString('base64')) }; } catch (first) {
    try { return { mod: await import(pathToFileURL(SIM_FILE).href + '?copy=' + n) }; } catch (e) {
      return { mod: null, why: `cannot import public/sim.js on Node ${process.version}: ${e.message || first.message}` };
    }
  }
}
let loading = null, loadingRef = null;
const loadSim = () => (loading = loading || importSim());
const loadRef = () => (loadingRef = loadingRef || importSim()); // the copy the runs alone share
// Wraps a test body so it receives the shared sim module (the one all three buildings use), and fails it when the
// module cannot be loaded (never a skip: a broken sim.js must not pass CI).
const threeTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await loadSim();
  if (!mod) assert.fail(why);
  await fn(mod, t);
});

const DT = 0.05; // the longest frame the renderers step (they clamp to it; 60 Hz steps 1/60), as in sim.test.js's rush hours
const LATE = 6; // seconds: every tool starts within this of its event (the bound sim.test.js uses)
const BUSY = 6; // workers on one floor for it to count as busy

// ---------- one random stream per building ----------
function mulberry32(a) {
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// The stream is named after the building's label, so a building keeps it wherever it is in the stepping order.
const streamFor = (label) => mulberry32(crypto.createHash('md5').update('stream ' + label).digest().readUInt32LE(0));
// Math.random is replaced once, for this test file's process only (node --test runs every file in its own), by a
// switch: it hands out the real generator's numbers unless a building's turn is on.
const sharedRandom = Math.random;
let drawing = sharedRandom;
Math.random = () => drawing();
// Runs fn with Math.random drawing from the building's own stream (b.rand; null = the shared one stays).
// Everything that touches a building's sim goes through here: creating it, feeding it events, stepping it.
function turn(b, fn) {
  if (!b.rand) return fn();
  const before = drawing;
  drawing = b.rand;
  try { return fn(); } finally { drawing = before; }
}

// ---------- seeded demos ----------
const demoCache = new Map();
function demoEvents(prompt, seed) {
  const key = prompt + '|' + seed;
  if (!demoCache.has(key)) {
    const n = new Normalizer();
    const out = [];
    for (const { at, raw } of buildTimeline(prompt, seed).timeline) for (const ev of n.feed(raw)) out.push({ at: at / 1000, ev });
    demoCache.set(key, out);
  }
  return demoCache.get(key);
}
const lastAt = (s) => { const e = demoEvents(s.prompt, s.seed); return e[e.length - 1].at; };
// Worker ids are prefixed with the building's label. Demos with the same seed reuse the same raw ids, and the
// prefix is what lets checkClaims() tell whose worker holds a spot.
function feedFloor(b, ev) {
  const { sim } = b;
  const id = ev.workerId && b.label + '/' + ev.workerId;
  switch (ev.kind) {
    case 'foreman.thinking': sim.foremanThinking(ev.tokens); break;
    case 'foreman.text': sim.foremanText(ev.text); break;
    case 'foreman.tool': sim.foremanTool(ev.summary, ev.station); break;
    case 'worker.spawn': sim.spawn({ id, name: 'w' + sim.order.length, color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker && b.label + '/' + ev.parentWorker }); break;
    case 'worker.tool': sim.tool(id, ev); break;
    case 'worker.toolResult': sim.toolResult(id, ev.toolId, ev.isError); break;
    case 'worker.thinking': sim.thinking(id); break;
    case 'worker.text': sim.text(id, ev.text); break;
    case 'worker.done': sim.done(id, ev.status || 'completed'); break;
    case 'job.result': sim.result(!ev.isError, ev.limitHit); break;
    default: break;
  }
}

// ---------- what is checked on every step ----------
const visible = (sim) => sim.solids().length - 2; // less the Foreman and the Secretary
const allGone = (sim) => [...sim.workers.values()].every((w) => w.gone);
const tablesOf = (sim) => [
  ['desk', sim.deskUse], ['break', sim.breakUse],
  ...Object.entries(sim.slotUse).map(([k, u]) => ['slot ' + k, u]),
  ...Object.entries(sim.overUse).map(([k, u]) => ['overflow ' + k, u]),
  ...Object.entries(sim.poolUse).map(([k, u]) => ['pool ' + k, u]),
];
const claimsHeld = (sim) => tablesOf(sim).reduce((n, [, use]) => n + use.filter(Boolean).length, 0);

// Every pair of visible characters (the Foreman included) is at least CLEAR apart and nobody stands in furniture.
function checkFloor(b, when) {
  const { CLEAR, propsAt } = b.mod;
  const all = b.sim.solids();
  let closest = Infinity;
  for (let a = 0; a < all.length; a++) {
    const A = all[a];
    if (A.w && A.standing) assert.deepEqual(propsAt(A.x, A.y, 4).map((p) => `${p.name} (${p.view})`), [], `${when()}: ${A.id} stands in furniture at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    for (let c = a + 1; c < all.length; c++) {
      const d = Math.hypot(A.x - all[c].x, A.y - all[c].y);
      if (d < closest) closest = d;
      if (d < CLEAR) assert.fail(`${when()}: ${A.id} (${A.standing ? 'standing' : 'walking'}) and ${all[c].id} (${all[c].standing ? 'standing' : 'walking'}) are ${d.toFixed(1)} px apart at ${A.x.toFixed(0)},${A.y.toFixed(0)}`);
    }
  }
  return closest;
}
// Spot claims never leak: every desk, slot, overflow spot, pool place and break spot that is taken in this
// building is taken by a worker of this building who is still here, and what a worker holds is theirs in the table.
function checkClaims(b, when) {
  const { sim } = b;
  for (const [name, use] of tablesOf(sim)) for (let k = 0; k < use.length; k++) {
    const id = use[k];
    if (!id) continue;
    if (typeof id !== 'string' || !id.startsWith(b.label + '/')) assert.fail(`${when()}: ${name} ${k} is held by ${id}, who does not work in ${b.label}`);
    const w = sim.workers.get(id);
    if (!w || w.gone) assert.fail(`${when()}: ${name} ${k} is held by ${id}, who is ${w ? 'gone' : 'not on this floor'}`);
  }
  for (const w of sim.workers.values()) {
    if (!w.id.startsWith(b.label + '/')) assert.fail(`${when()}: ${w.id} is on the floor of ${b.label}`);
    const c = w.held;
    if (!c) continue;
    const use = c.kind === 'slot' ? (c.owned ? sim.slotUse : sim.overUse)[c.station] : c.kind === 'pool' ? sim.poolUse[c.name] : sim.breakUse;
    if (!use || use[c.i] !== w.id) assert.fail(`${when()}: ${w.id} holds ${c.kind} ${c.station || c.name || ''} ${c.i} but the table says ${use && use[c.i]}`);
  }
}
// ---------- fingerprints ----------
// A 53-bit fingerprint of a list of values, exact to the last bit of every number (two 32-bit mixes over the raw
// IEEE halves). Hashing strings of the same values with md5 took more time than the simulation itself.
const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
let h1 = 0, h2 = 0;
function num(x) {
  f64[0] = x;
  h1 = Math.imul(h1 ^ u32[0], 0x9e3779b1); h1 = ((h1 << 13) | (h1 >>> 19)) ^ u32[1];
  h2 = (Math.imul(h2 ^ u32[1], 0x85ebca6b) + u32[0]) | 0; h2 ^= h2 >>> 15;
}
// A string goes in as a number worked out from its characters once (ids and state names come by every step).
const strings = new Map();
function str(v) {
  if (v == null) return num(-0.25);
  let c = strings.get(v);
  if (c === undefined) { let a = 0x811c9dc5, b = v.length; for (let i = 0; i < v.length; i++) { a = Math.imul(a ^ v.charCodeAt(i), 0x01000193); b = (Math.imul(b, 31) + v.charCodeAt(i)) | 0; } c = -1 - ((a >>> 0) + (b >>> 12) * 4294967296); strings.set(v, c); }
  num(c);
}
const flag = (v) => num(v ? 0.75 : 0.5);
// Anything else (the spot tables, occupancy): arrays and plain objects of the above.
function put(v) {
  if (typeof v === 'number') num(v);
  else if (v == null || typeof v === 'string') str(v);
  else if (typeof v === 'boolean') flag(v);
  else if (Array.isArray(v)) { num(v.length + 0.125); for (let i = 0; i < v.length; i++) put(v[i]); }
  else { for (const k in v) { str(k); put(v[k]); } num(0.0625); }
}
const taken = () => (h1 >>> 0) + (h2 >>> 11) * 4294967296;
// Everything that decides where anyone is or goes.
function putCore(sim) {
  num(sim.time); num(sim.speed); num(sim.squeezes); num(sim.inboxCount); str(sim.shift.state); str(sim.foreman.state);
  str(sim.truck.state); num(sim.truck.x); num(sim.truck.crates); num(sim.capsules.length); num(sim.handoffs.length); num(sim.floaters.length);
  put(sim.deskUse); put(sim.slotUse); put(sim.overUse); put(sim.poolUse); put(sim.breakUse); put(sim.occupancy);
  for (const id of sim.order) {
    const w = sim.workers.get(id), a = w.cur, c = w.held;
    str(id); str(w.state); num(w.x); num(w.y); num(w.face); num(w.alpha); num(w.appear); flag(w.gone); flag(w.ready); num(w.desk); flag(w.hasDesk);
    str(w.carry); num(w.hurry); num(w.idleT); num(w.path.length);
    if (c) { str(c.kind); str(c.station || c.name); num(c.i); flag(c.owned); } else str(null);
    if (w.walk) { num(w.walk.t0); num(w.walk.t1); num(w.walk.n); } else str(null);
    if (a) { str(a.kind); str(a.station); str(a.toolId); flag(a.arrived); put(a.result); } else str(null);
    num(w.queue.length);
    for (const q of w.queue) { str(q.kind); str(q.toolId); }
  }
}
// The state that is fed by Math.random() and only ever drawn: pin-board notes, blinks, sway phases, particles.
function putLooks(sim) {
  put(sim.stickies); put(sim.foreman.blink); put(sim.particles.length);
  for (const p of sim.particles) { put(p.kind); put(p.x); put(p.y); put(p.life); put(p.max); }
  for (const id of sim.order) { const w = sim.workers.get(id); put(w.phase); put(w.blink); }
}
// { core, all }: core covers putCore() only, all covers the looks as well.
function fingerprint(sim) {
  h1 = 0x811c9dc5; h2 = 0x1b873593;
  putCore(sim);
  const core = taken();
  putLooks(sim);
  return { core, all: taken() };
}
const SEPARATE = ['workers', 'order', 'particles', 'capsules', 'floaters', 'handoffs', 'slotUse', 'overUse', 'poolUse', 'breakUse', 'deskUse', 'stationLight', 'occupancy', 'foreman', 'truck', 'shift'];
// No two buildings share a container, a spot table or a worker object.
function assertSeparate(live) {
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const A = live[i].sim, B = live[j].sim;
    assert.notEqual(A, B);
    for (const key of SEPARATE) assert.ok(A[key] !== B[key], `${live[i].label} and ${live[j].label} share sim.${key}`);
    const tables = new Set(tablesOf(A).map(([, use]) => use));
    for (const [name, use] of tablesOf(B)) assert.ok(!tables.has(use), `${live[i].label} and ${live[j].label} share the ${name} table`);
    const people = new Set(A.workers.values());
    for (const w of B.workers.values()) assert.ok(!people.has(w), `${w.id} is on two floors`);
  }
}

// ---------- one building ----------
const newStats = (s) => ({ ...s, closest: Infinity, most: 0, lateStart: 0, lateArrive: 0, tools: 0, squeezes: 0, begun: new Set(), arrived: new Set(), due: new Map() });
// plan: { label, shifts: [{ prompt, seed, at }], throttle }. throttle: this building's tab gets one frame a second
// and is hidden for `hide` seconds every `every` seconds, on its own injected clock; without it the clock never
// moves, so update(dt) advances the floor by exactly dt. sharedRandom: no stream of its own (see turn()).
function openBuilding(mod, plan, sharedRandom = false) {
  const clock = { t: 0 };
  const b = { mod, label: plan.label, plan, clock, rand: sharedRandom ? null : streamFor(plan.label), sim: null, events: [], i: 0, t0: 0, next: 0, nextFrame: 0, started: false, shifts: [], shift: newStats({ idle: true }), digest: [], core: [], times: [], gone: [] };
  b.sim = turn(b, () => new mod.FloorSim({ now: () => clock.t, onGone: (id) => b.gone.push(id) }));
  // Checked after every simulation step, the quiet catch-up steps inside update() included.
  const real = b.sim.step.bind(b.sim);
  b.sim.step = (dt) => { real(dt); observe(b); };
  return b;
}
function observe(b) {
  const { sim } = b, st = b.shift;
  const when = () => `${b.label}, ${st.idle ? 'idle' : `${st.prompt || 'default'} demo seed ${st.seed}`}, floor time ${sim.time.toFixed(2)}s`;
  st.closest = Math.min(st.closest, checkFloor(b, when));
  checkClaims(b, when);
  st.most = Math.max(st.most, visible(sim));
  st.squeezes = sim.squeezes;
  // When each tool starts: the worker turns to it (sets off, or begins on the spot), and when they are at the station.
  // Counted, as in sim.test.js, from the floor time the event was fed at (a.at). A throttled building gets the
  // events of a whole gap in one frame, before the floor has caught up, so a.at is up to the length of the gap too
  // early there; for it the count starts at the moment the event happened in the demo.
  for (const w of sim.workers.values()) {
    const a = w.cur;
    if (!a || a.kind !== 'tool') continue;
    const from = b.plan.throttle ? Math.max(a.at, st.due.get(a.toolId) ?? a.at) : a.at;
    if (!st.begun.has(a) && (w.walk || a.arrived)) { st.begun.add(a); st.lateStart = Math.max(st.lateStart, sim.time - from); }
    if (a.arrived && !st.arrived.has(a)) { st.arrived.add(a); st.lateArrive = Math.max(st.lateArrive, sim.time - from); st.tools++; }
  }
  const print = fingerprint(sim);
  b.core.push(print.core);
  b.digest.push(print.all);
  b.times.push(sim.time);
}
function feedDue(b, tm) {
  while (b.i < b.events.length && b.events[b.i].at + b.t0 <= tm) {
    const e = b.events[b.i++];
    if (e.ev.kind === 'worker.tool') b.shift.due.set(e.ev.toolId, e.at + b.t0);
    feedFloor(b, e.ev);
  }
}
// Starts a demo in the building. A building that has had a shift is cleared first, the way app.js clearFloor() does
// it (reset + setSpeed(1)). catchUp: the shift has been running elsewhere (it waited in line), so its events so
// far are replayed instantly and settled, like app.js rebuild(). Nothing of this may show in any other building.
function startShift(b, s, others, tm, catchUp) {
  const before = others.map((o) => fingerprint(o.sim));
  if (b.started) {
    b.sim.reset();
    b.sim.setSpeed(1);
    assert.equal(b.sim.workers.size + b.sim.order.length + claimsHeld(b.sim) + b.sim.capsules.length + b.sim.handoffs.length + b.sim.squeezes + b.sim.inboxCount, 0, `${b.label}: reset() leaves an empty floor`);
  }
  b.started = true;
  b.shift = newStats(s);
  b.shifts.push(b.shift);
  b.events = demoEvents(s.prompt, s.seed);
  b.i = 0;
  b.t0 = s.at;
  if (catchUp) b.sim.instant = true;
  b.sim.prompt(s.prompt || 'demo');
  if (catchUp) { feedDue(b, tm); b.sim.settle(); b.sim.instant = false; }
  assert.deepEqual(others.map((o) => fingerprint(o.sim)), before, `starting a shift in ${b.label} changed nothing in the other buildings`);
}
// One loop iteration for one building. Returns false when its (throttled) tab got no frame this time.
function frame(b, n, dt, live) {
  const tm = n * dt;
  const th = b.plan.throttle;
  if (th) {
    if (n < b.nextFrame) return false;
    b.clock.t = tm * 1000;
    b.nextFrame = n + Math.round((Math.floor(tm) % th.every === th.every - 1 ? th.hide : 1) / dt);
  }
  turn(b, () => {
    while (b.next < b.plan.shifts.length && b.plan.shifts[b.next].at <= tm) startShift(b, b.plan.shifts[b.next++], live.filter((o) => o !== b), tm);
    feedDue(b, tm);
    b.sim.update(dt);
  });
  return true;
}
const planEnd = (p) => Math.max(0, ...p.shifts.map((s) => s.at + lastAt(s))) + 45 + (p.throttle ? p.throttle.hide + 2 : 0);

// ---------- the whole block ----------
// Plays plan.buildings in one loop, building after building inside every iteration. only: just that building
// (same loop, same number of iterations), which is the reference the interleaved run is compared with.
// plan.sharedRandom: every building draws from the one real Math.random, as in the browser.
function runBlock(mod, plan, only = null) {
  const dt = plan.dt || DT;
  const steps = Math.ceil((plan.seconds || Math.max(...plan.buildings.map(planEnd))) / dt);
  const buildings = plan.buildings.map((p, k) => (only == null || only === k ? openBuilding(mod, p, plan.sharedRandom) : null));
  const live = buildings.filter(Boolean);
  let allBusy = 0;
  assertSeparate(live);
  for (let n = 0; n < steps; n++) {
    for (const b of live) frame(b, n, dt, live);
    if (live.length === plan.buildings.length && live.every((b) => visible(b.sim) >= BUSY)) allBusy++;
    if (n % 100 === 99) assertSeparate(live);
  }
  assertSeparate(live);
  return { buildings, allBusy: allBusy * dt, steps };
}
// The same building alone, in a copy of sim.js that no interleaved run ever touches (fresh: that nothing has).
async function alone(plan, k, fresh = false) {
  const { mod } = await (fresh ? importSim() : loadRef());
  return runBlock(mod, plan, k).buildings[k];
}
// key: 'digest' (everything, the cosmetic state included) or 'core' (only what places and moves characters).
function firstDifference(got, want, key = 'digest') {
  for (let i = 0; i < Math.max(got[key].length, want[key].length); i++) if (got[key][i] !== want[key][i]) return i;
  return -1;
}
function assertSameRun(got, want, what, key = 'digest') {
  assert.ok(got[key].length > 100, `${what}: the run was sampled (${got[key].length} steps)`);
  const at = firstDifference(got, want, key);
  assert.ok(at < 0, `${what}: differs from the reference run at step ${at} of ${want[key].length} (floor time ${at < 0 ? 0 : (want.times[at] ?? got.times[at]).toFixed(2)}s)`);
  assert.equal(got[key].length, want[key].length);
  assert.deepEqual(got.gone, want.gone, `${what}: the same workers clocked out, in the same order`);
}
// The no-phasing guarantees of sim.test.js for one finished shift on one floor.
function assertGuarantees(b, st, t, { workers, complete = true, late = LATE } = {}) {
  const what = `${b.label}, ${st.prompt || 'default'} demo seed ${st.seed}`;
  assert.ok(st.closest >= b.mod.CLEAR, `${what}: closest pair ${st.closest.toFixed(1)} px`);
  assert.equal(st.squeezes, 0, `${what}: no walk had to start without a clear way`);
  assert.ok(st.lateArrive <= late, `${what}: a tool started ${st.lateArrive.toFixed(1)} s after its event`);
  if (complete) {
    assert.ok(allGone(b.sim), `${what}: everyone clocked out by the end`);
    assert.equal(claimsHeld(b.sim), 0, `${what}: every spot was handed back`);
    assert.ok(st.tools > 0, `${what}: tools were used`);
    if (workers) assert.equal(b.sim.workers.size, workers, `${what}: ${workers} workers`);
    assert.equal(b.gone.filter((id) => !id.startsWith(b.label + '/')).length, 0, `${what}: onGone only ever named this building's workers`);
  }
  if (t) t.diagnostic(`${what}: closest pair ${st.closest.toFixed(1)} px; most on the floor at once ${st.most}; ${st.tools} tools, latest at the station ${st.lateArrive.toFixed(1)} s after its event`);
}

// Runs are reused between tests (the reference runs most of all).
const runs = new Map();
const once = (key, fn) => { if (!runs.has(key)) runs.set(key, fn()); return runs.get(key); };
const together = (mod, name, plan) => once('together ' + name, () => runBlock(mod, plan));
const reference = (name, plan, k) => once(`alone ${name} ${k}`, () => alone(plan, k, name === 'rush3' && k === 0));

const RUSH3 = { buildings: [1, 2, 3].map((seed, k) => ({ label: 'B' + k, shifts: [{ prompt: 'rush hour', seed, at: 0 }] })) };
// Different demos, out of step with each other: rush hour, the default demo and the shopping crew.
const MIXED = { buildings: [
  { label: 'B0', shifts: [{ prompt: 'rush hour', seed: 42, at: 0 }] },
  { label: 'B1', shifts: [{ prompt: '', seed: 7, at: 6.37 }] },
  { label: 'B2', shifts: [{ prompt: 'shopping', seed: 5, at: 13.1 }, { prompt: 'rush hour', seed: 9, at: 70.02 }] },
] };

threeTest('three rush hours at once, one per building: nobody within 40 px of anyone, no squeezes, every tool within 6 s', (mod, t) => {
  const r = together(mod, 'rush3', RUSH3);
  assert.equal(mod.CLEAR, 40);
  for (const b of r.buildings) {
    assert.equal(b.shifts.length, 1);
    assertGuarantees(b, b.shift, t, { workers: 12 });
    assert.ok(b.shift.most >= 9, `${b.label}: the floor really was busy (${b.shift.most})`);
    assert.ok(b.shift.tools >= 40, `${b.label}: and the tools really were used (${b.shift.tools})`);
    assert.equal(b.gone.length, 12);
  }
  assert.ok(r.allBusy >= 20, `all three floors were busy at the same moment for a good while (${r.allBusy.toFixed(1)} s with ${BUSY}+ workers on each)`);
  t.diagnostic(`${r.steps} loop iterations; all three floors had ${BUSY}+ workers at once for ${r.allBusy.toFixed(1)} s`);
});

threeTest('three different demos at once (rush hour, default, shopping then rush hour): the same guarantee in every building', (mod, t) => {
  const r = together(mod, 'mixed', MIXED);
  const [b0, b1, b2] = r.buildings;
  assertGuarantees(b0, b0.shift, t, { workers: 12 });
  assertGuarantees(b1, b1.shift, t);
  assert.equal(b2.shifts.length, 2, 'the third building ran two shifts');
  assertGuarantees(b2, b2.shifts[0], t, { complete: false });
  assertGuarantees(b2, b2.shifts[1], t, { workers: 12 });
  assert.ok(r.buildings.every((b) => b.shifts.every((s) => s.most >= 3)), 'every shift had a crew on the floor');
});

threeTest('isolation: a building stepped between two busy neighbours has exactly the trajectory it has alone', async (mod, t) => {
  for (const [name, plan] of [['rush3', RUSH3], ['mixed', MIXED]]) {
    const r = together(mod, name, plan);
    for (let k = 0; k < 3; k++) {
      const solo = await reference(name, plan, k);
      assert.notEqual(solo.mod, mod, 'the reference ran in its own copy of sim.js');
      assertSameRun(r.buildings[k], solo, `${name}, building ${k}`);
      assert.deepEqual(fingerprint(r.buildings[k].sim), fingerprint(solo.sim), 'and ends in the same state');
    }
    t.diagnostic(`${name}: ${r.buildings.map((b) => b.digest.length).join(' + ')} steps identical to the runs alone`);
  }
  // The digest is not blind: another seed, or the same seed a moment later, gives another trajectory.
  const a = await reference('rush3', RUSH3, 0), b = await reference('rush3', RUSH3, 1);
  assert.notDeepEqual(a.digest, b.digest);
  const late = await alone({ seconds: a.digest.length * DT, buildings: RUSH3.buildings.map((p) => ({ ...p, shifts: [{ ...p.shifts[0], at: 0.5 }] })) }, 0);
  assert.equal(late.digest.length, a.digest.length);
  assert.notDeepEqual(late.digest, a.digest);
});

threeTest('isolation does not depend on the order the buildings are stepped in', async (mod) => {
  // The same three rush hours with the buildings listed, and so stepped, the other way round.
  const plan = { buildings: [...RUSH3.buildings].reverse() };
  const r = runBlock(mod, plan);
  for (let k = 0; k < 3; k++) assertSameRun(r.buildings[k], await reference('rush3', RUSH3, 2 - k), `reversed, ${r.buildings[k].label}`);
});

threeTest('on the one shared Math.random, as in the browser: only looks differ from the run alone, never where anyone is', async (mod, t) => {
  // No streams here: three rush hours draw from the real Math.random in turn. Whatever those draws are, every
  // position, walk, claim and queue in every building is what it is in the (seeded) run alone.
  const r = runBlock(mod, { ...RUSH3, sharedRandom: true });
  for (let k = 0; k < 3; k++) {
    const b = r.buildings[k], solo = await reference('rush3', RUSH3, k);
    assert.equal(b.rand, null);
    assertSameRun(b, solo, `building ${k}, planner state`, 'core');
    assertGuarantees(b, b.shift, null, { workers: 12 });
    // And the full digest does see the random state: this is the difference the streams are there to remove
    // (the unfinished version of this file compared sim.stickies across runs on the shared generator).
    const at = firstDifference(b, solo);
    assert.ok(at >= 0, 'the cosmetic state follows the generator');
    t.diagnostic(`${b.label}: planner state identical for ${b.core.length} steps; looks first differ at step ${at} (floor time ${b.times[at].toFixed(2)}s); pin-board notes ${b.sim.stickies} here, ${solo.sim.stickies} alone`);
  }
  assert.equal(drawing, sharedRandom, 'turn() always puts the shared generator back');
});

// B1 is cleared in the middle of its rush hour and a different rush hour starts in it.
const RESET_AT = 21.33;
const WITH_RESET = { buildings: [
  { label: 'B0', shifts: [{ prompt: 'rush hour', seed: 4, at: 0 }] },
  { label: 'B1', shifts: [{ prompt: 'rush hour', seed: 5, at: 0 }, { prompt: 'rush hour', seed: 6, at: RESET_AT }] },
  { label: 'B2', shifts: [{ prompt: '', seed: 8, at: 3.2 }] },
] };
threeTest('reset() in one building mid-shift and a new demo in it: the other two never notice, and no spot claim crosses over', async (mod, t) => {
  const r = together(mod, 'reset', WITH_RESET);
  const [b0, b1, b2] = r.buildings;
  // The cleared building: its first shift was cut off with a full floor, its second runs clean from an empty one.
  assert.equal(b1.shifts.length, 2);
  assert.ok(b1.shifts[0].most >= 6, `the floor was busy when it was cleared (${b1.shifts[0].most} workers)`);
  assert.ok(b1.shifts[0].tools >= 3, 'and tools were in use');
  assertGuarantees(b1, b1.shifts[0], t, { complete: false });
  assertGuarantees(b1, b1.shifts[1], t, { workers: 12 });
  assert.equal(b1.gone.length, 12, 'only the second crew clocked out: the first was cleared away');
  // The neighbours: the usual guarantees, and the same trajectory as alone and as next to a B1 that is never reset.
  assertGuarantees(b0, b0.shift, t, { workers: 12 });
  assertGuarantees(b2, b2.shift, t);
  const plain = { seconds: r.steps * DT, buildings: WITH_RESET.buildings.map((p) => ({ ...p, shifts: p.shifts.slice(0, 1) })) };
  const unreset = runBlock(mod, plain);
  for (const k of [0, 2]) {
    assertSameRun(r.buildings[k], await reference('reset', WITH_RESET, k), `building ${k} alone`);
    assertSameRun(r.buildings[k], unreset.buildings[k], `building ${k} with no reset next door`);
  }
  assertSameRun(b1, await reference('reset', WITH_RESET, 1), 'the building that was reset, alone');
  // Up to the reset B1 ran like the never-reset one; from there on it differs (the reset really happened mid-shift).
  const cut = b1.times.findIndex((x) => x > RESET_AT + DT);
  assert.ok(cut > 100);
  assert.deepEqual(b1.digest.slice(0, cut - 2), unreset.buildings[1].digest.slice(0, cut - 2));
  assert.notDeepEqual(b1.digest.slice(cut), unreset.buildings[1].digest.slice(cut));
});

threeTest('spot claims stay in their own building: filling every spot in one leaves the other two empty', (mod) => {
  const { FloorSim, SLOTS, OVERFLOW, POOLS, BREAK_SPOTS, DESK_PLACES } = mod;
  const sims = [0, 1, 2].map(() => new FloorSim({ now: () => 0 }));
  const bs = sims.map((sim, k) => ({ sim, label: 'B' + k }));
  assertSeparate(bs);
  const fill = (sim, tag) => {
    let n = 0;
    const who = () => { const id = `${tag}/w${n++}`; sim.spawn({ id, name: id, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'x' }); return sim.workers.get(id) || { id }; };
    for (let i = 0; i < DESK_PLACES; i++) who(); // spawn() claims a desk place each
    const w = { id: `${tag}/holder` };
    for (const st of Object.keys(SLOTS)) { for (let i = 0; i < SLOTS[st].length + OVERFLOW[st].length; i++) assert.ok(sim.claimSlot(w, st)); assert.equal(sim.claimSlot(w, st), null); }
    for (const name of Object.keys(POOLS)) { for (let i = 0; i < POOLS[name].spots.length; i++) assert.ok(sim.claimPool(w, name)); assert.equal(sim.claimPool(w, name), null); }
    for (let i = 0; i < BREAK_SPOTS.length; i++) assert.ok(sim.claimBreak(w));
    assert.equal(sim.claimBreak(w), null);
    assert.equal(sim.claimDesk(`${tag}/extra`), -1);
  };
  const total = DESK_PLACES + Object.keys(SLOTS).reduce((n, st) => n + SLOTS[st].length + OVERFLOW[st].length, 0) + Object.values(POOLS).reduce((n, p) => n + p.spots.length, 0) + BREAK_SPOTS.length;
  fill(sims[1], 'B1');
  assert.deepEqual(sims.map(claimsHeld), [0, total, 0], 'a full building next door takes nothing here');
  assert.deepEqual([sims[0].workers.size, sims[2].workers.size], [0, 0]);
  // The neighbours still hand out every one of their own spots, the first ones first.
  fill(sims[0], 'B0');
  fill(sims[2], 'B2');
  assert.deepEqual(sims.map(claimsHeld), [total, total, total]);
  for (const [k, sim] of sims.entries()) for (const [name, use] of tablesOf(sim)) assert.ok(use.every((id) => id.startsWith(`B${k}/`)), `B${k}: ${name} holds only its own workers`);
  // Clearing the middle one frees its spots and nobody else's.
  sims[1].reset();
  assert.deepEqual(sims.map(claimsHeld), [total, 0, total]);
  assert.deepEqual([sims[0].workers.size, sims[1].workers.size, sims[2].workers.size], [DESK_PLACES, 0, DESK_PLACES]);
  assertSeparate(bs);
});

// One building's tab is starved (1 frame a second, hidden 9 s out of every 20) while the other two get every frame.
const THROTTLE = { every: 20, hide: 9 };
const ONE_STARVED = { buildings: [
  { label: 'B0', shifts: [{ prompt: 'rush hour', seed: 11, at: 0 }] },
  { label: 'B1', shifts: [{ prompt: 'rush hour', seed: 7, at: 0 }], throttle: THROTTLE },
  { label: 'B2', shifts: [{ prompt: 'rush hour', seed: 12, at: 2.5 }] },
] };
threeTest('catch-up in one building (a 9 s gap on its injected clock) while the other two step normally: all of the above still holds', async (mod, t) => {
  const r = together(mod, 'starved', ONE_STARVED);
  const [b0, b1, b2] = r.buildings;
  for (const b of r.buildings) assertGuarantees(b, b.shift, t, { workers: 12 });
  // The starved building really did catch up: far fewer frames than the others, about the same floor time, and
  // steps taken in bursts inside single update() calls.
  assert.ok(Math.abs(b1.sim.time - b0.sim.time) < THROTTLE.hide + 1.1, `floor times ${b1.sim.time.toFixed(1)} and ${b0.sim.time.toFixed(1)} s`);
  assert.ok(b1.sim.time > lastAt(ONE_STARVED.buildings[1].shifts[0]), 'the starved floor played its whole shift');
  assert.equal(b0.digest.length, r.steps, 'a building with every frame takes one step per frame');
  assert.ok(b1.digest.length > r.steps * 0.8, `the starved one made up its steps in catch-up (${b1.digest.length} of ${r.steps})`);
  assert.equal(b1.sim.quiet, false);
  for (let k = 0; k < 3; k++) assertSameRun(r.buildings[k], await reference('starved', ONE_STARVED, k), `building ${k}`);
  // And the neighbours are exactly as they would be next to a building that gets every frame.
  const smooth = runBlock(mod, { seconds: r.steps * DT, buildings: ONE_STARVED.buildings.map((p) => ({ label: p.label, shifts: p.shifts })) });
  for (const k of [0, 2]) assertSameRun(r.buildings[k], smooth.buildings[k], `building ${k} next to an unthrottled B1`);
  assert.notDeepEqual(b1.digest, smooth.buildings[1].digest);
  assertGuarantees(b2, b2.shift, null, { workers: 12 });
});

threeTest('the whole tab hidden: all three buildings catch up in the same frame and still do not affect each other', async (mod, t) => {
  // What really happens in a browser: one clock, so every building gets the same gaps.
  const plan = { buildings: [
    { label: 'B0', shifts: [{ prompt: 'rush hour', seed: 21, at: 0 }], throttle: THROTTLE },
    { label: 'B1', shifts: [{ prompt: '', seed: 22, at: 4 }], throttle: THROTTLE },
    { label: 'B2', shifts: [{ prompt: 'rush hour', seed: 23, at: 9 }], throttle: THROTTLE },
  ] };
  const r = runBlock(mod, plan);
  assertGuarantees(r.buildings[0], r.buildings[0].shift, t, { workers: 12 });
  assertGuarantees(r.buildings[1], r.buildings[1].shift, t);
  assertGuarantees(r.buildings[2], r.buildings[2].shift, t, { workers: 12 });
  for (let k = 0; k < 3; k++) assertSameRun(r.buildings[k], await alone(plan, k), `building ${k}`);
});

// ---------- with the app's building assignment (public/block.js) ----------
// app.js routes each shift's events to the sim of the building block.js gave it (floor(b, ...) does nothing for
// b < 0), clears a floor when a shift is seated (clearFloor) and replays a shift that waited in line (rebuild).
// This drives real sims through those rules. The rules themselves are pinned down in test/block.test.js.
threeTest('four shifts, three buildings: each seated shift drives only its own sim, the fourth waits and moves into the first building to finish', async (mod, t) => {
  const block = await import('data:text/javascript;base64,' + fs.readFileSync(BLOCK_FILE).toString('base64'));
  const jobs = new Map([
    ['a', { prompt: 'shopping', seed: 3, at: 0 }], // the short one: finishes first
    ['b', { prompt: 'rush hour', seed: 8, at: 0.5 }],
    ['c', { prompt: '', seed: 9, at: 1 }],
    ['d', { prompt: 'rush hour', seed: 10, at: 20 }], // arrives with every building busy
  ]);
  const seconds = 20 + lastAt(jobs.get('d')) + 45;
  const steps = Math.ceil(seconds / DT);
  const bl = block.createBlock();
  const bs = [0, 1, 2].map((k) => openBuilding(mod, { label: 'B' + k, shifts: [] }));
  const seated = new Map(); // job -> building index
  const ended = new Set();
  const seat = (job, k, tm, catchUp) => { seated.set(job, k); turn(bs[k], () => startShift(bs[k], jobs.get(job), bs.filter((o) => o !== bs[k]), tm, catchUp)); };
  let movedAt = -1, waited = 0, cutA = 0;
  for (let n = 0; n < steps; n++) {
    const tm = n * DT;
    for (const [job, j] of jobs) {
      if (j.asked || j.at > tm) continue;
      j.asked = true;
      const got = block.assign(bl, job);
      assert.deepEqual(got, { building: { a: 0, b: 1, c: 2, d: -1 }[job], evicted: null });
      if (got.building >= 0) seat(job, got.building, tm);
    }
    if (block.waiting(bl).length) {
      assert.deepEqual(block.waiting(bl), ['d']);
      waited++;
      // A waiting shift is on no floor: each building holds exactly its own shift's crew (checkClaims() has
      // already refused any foreign id in a spot table, every step).
      assert.equal(seated.has('d'), false);
      assert.ok(bs.every((b) => b.shifts.length === 1));
    }
    for (const [, k] of seated) turn(bs[k], () => feedDue(bs[k], tm));
    for (const b of bs) turn(b, () => b.sim.update(DT));
    // A shift ends when its last event is in and its crew has clocked out.
    for (const [job, k] of [...seated]) {
      const b = bs[k];
      if (ended.has(job) || b.i < b.events.length || !allGone(b.sim)) continue;
      ended.add(job);
      const digestLen = b.digest.length;
      const moves = block.finish(bl, job);
      if (job !== 'a') { assert.deepEqual(moves, [], 'nobody is waiting any more'); continue; }
      assert.deepEqual(moves, [{ job: 'd', building: 0, evicted: 'a' }]);
      assert.deepEqual([...ended], ['a'], 'the shopping shift is the first to finish');
      cutA = digestLen; movedAt = tm;
      seated.delete('a');
      seat('d', 0, tm, true);
    }
  }
  assert.ok(movedAt > 30 && movedAt < 20 + lastAt(jobs.get('d')) - 10, `the fourth shift moved in mid-shift (at ${movedAt.toFixed(1)} s)`);
  assert.ok(waited * DT > 10, `after waiting in line (${(waited * DT).toFixed(1)} s)`);
  assert.deepEqual([0, 1, 2].map((k) => block.jobIn(bl, k)), ['d', 'b', 'c']);
  assert.deepEqual([...ended].sort(), ['a', 'b', 'c', 'd']);
  assertSeparate(bs);

  // Buildings 1 and 2 never noticed any of it; building 0 ran the shopping shift untouched until the move.
  const plan = { seconds, buildings: ['a', 'b', 'c'].map((job, k) => ({ label: 'B' + k, shifts: [jobs.get(job)] })) };
  for (const k of [1, 2]) assertSameRun(bs[k], await alone(plan, k), `building ${k}`);
  const soloA = await alone(plan, 0);
  assert.ok(cutA > 500);
  assert.deepEqual(bs[0].digest.slice(0, cutA), soloA.digest.slice(0, cutA), 'building 0 before the fourth shift moved in');
  assert.deepEqual(bs[0].gone.slice(0, soloA.gone.length), soloA.gone);
  // The shift that moved in: settled mid-shift onto an empty floor, then played on under the same guarantees.
  const [shopping, rush] = bs[0].shifts;
  assert.equal(bs[0].shifts.length, 2);
  assertGuarantees(bs[0], shopping, t, { complete: false });
  assertGuarantees(bs[0], rush, t, { workers: 12 });
  assert.ok(rush.most >= 6, `it moved in with a crew on the floor (${rush.most})`);
  assertGuarantees(bs[1], bs[1].shift, t, { workers: 12 });
  assertGuarantees(bs[2], bs[2].shift, t);
});

// Polish round 4 (WS1): walking crew turn their head toward the open side (axoanim.js walkTwist), on the floor only.
// The head twist never goes over WALK_HEAD (0.9 rad) and the chest over WALK_CHEST, whatever the heading or the
// glance phase; the lab and animlab (animateWorker without simNow, the 'high' detail pages) get none of it.
// axoanim.js is an ES module that imports ./sim.js; the package has no "type": "module", so both load as data: URLs
// (the sim first, then axoanim with its sim.js import swapped for the loaded sim's exports).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', 'public');
const asData = (src) => 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
let loading = null;
function load() {
  loading = loading || (async () => {
    const sim = await import(asData(fs.readFileSync(path.join(PUB, 'sim.js'), 'utf8')));
    globalThis.__cfCrewR4Sim = sim;
    const src = fs.readFileSync(path.join(PUB, 'axoanim.js'), 'utf8')
      .replace(/import\s*\{([^}]*)\}\s*from\s*'\.\/sim\.js';/, (_, names) => `const {${names}} = globalThis.__cfCrewR4Sim;`);
    return import(asData(src));
  })();
  return loading;
}

// a minimal stand-in for the joint contract of buildAxo(): only what animateWorker writes
function v3() { return { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }, setScalar(s) { this.x = this.y = this.z = s; return this; } }; }
function node() { return { position: v3(), rotation: v3(), scale: v3().setScalar(1), userData: {} }; }
function fakeParts() {
  const P = { root: node(), bob: node(), body: node(), head: node(), tail: node(), tailTip: node() };
  P.arms = [-1, 1].map((side) => ({ piv: node(), hand: node(), side }));
  P.legs = [0, 1, 2, 3].map(() => node());
  P.gills = [-1, 1].map((side) => { const g = node(); g.userData.side = side; return g; });
  return P;
}
// a worker walking a straight path with heading h (radians, the sim's w.face)
function walker(h) {
  return { id: 'w', x: 500, y: 500, face: h, path: [{ x: 0, y: 0 }], state: 'walk', cur: null, appear: 1, blink: 1 };
}
function run(M, h, simNow, secs = 4, id = 'crew-r4') {
  const P = fakeParts(), A = M.createAnim(id, P), w = walker(h);
  let maxHead = 0, maxChest = 0;
  const dt = 1 / 30;
  for (let i = 0; i < secs * 30; i++) {
    w.x += Math.sin(h) * 235 * dt; w.y += Math.cos(h) * 235 * dt;
    M.animateWorker(P, A, w, i * dt, dt, 1, simNow == null ? null : simNow + i * dt);
    maxHead = Math.max(maxHead, Math.abs(A.wkH || 0));
    maxChest = Math.max(maxChest, Math.abs(A.wkC || 0));
  }
  return { A, P, maxHead, maxChest };
}

test('walkTwist: the head twist never exceeds WALK_HEAD, the chest never WALK_CHEST', async () => {
  const M = await load();
  assert.equal(M.WALK_HEAD, 0.9);
  assert.ok(M.WALK_CHEST <= 0.3 + 1e-9);
  for (const seed of ['a', 'b', 'Taz', 'Fern', 'Nova']) {
    const A = M.createAnim(seed, fakeParts());
    for (let h = -Math.PI * 2; h <= Math.PI * 2; h += 0.05) {
      for (let t = 0; t < 6; t += 0.07) {
        const [c, hd] = M.walkTwist(A, h, t);
        assert.ok(Math.abs(hd) <= M.WALK_HEAD + 1e-9, `head ${hd} at h ${h} t ${t}`);
        assert.ok(Math.abs(c) <= M.WALK_CHEST + 1e-9, `chest ${c} at h ${h} t ${t}`);
        assert.ok(Number.isFinite(c) && Number.isFinite(hd));
      }
    }
  }
});

test('walkTwist: turns toward the open side; nothing when already walking toward it', async () => {
  const M = await load();
  const A = M.createAnim('x', fakeParts());
  const [c0, h0] = M.walkTwist(A, M.OPEN_HEADING, 0);
  assert.equal(c0, 0); assert.equal(h0, 0);
  // walking side-on (90 degrees off the open side): a strong, steady turn back toward it, same sign as the gap
  const side = M.OPEN_HEADING - Math.PI / 2;
  const [c1, h1] = M.walkTwist(A, side, 0);
  assert.ok(h1 > 0.8 && c1 > 0.25, `side-on twist ${c1} ${h1}`);
  const [c2, h2] = M.walkTwist(A, M.OPEN_HEADING + Math.PI / 2, 0);
  assert.ok(h2 < -0.8 && c2 < -0.25, `other side ${c2} ${h2}`);
});

test('walkTwist: walking straight away glances back at least 0.6 rad every 1.5 to 2.5 s', async () => {
  const M = await load();
  for (const seed of ['a', 'b', 'Taz', 'Fern']) {
    const A = M.createAnim(seed, fakeParts());
    const h = M.OPEN_HEADING + Math.PI;
    const vals = [];
    for (let t = 0; t < 10; t += 0.02) vals.push(Math.abs(M.walkTwist(A, h, t)[1]));
    const lo = Math.min(...vals), hi = Math.max(...vals);
    assert.ok(hi - lo >= 0.6 - 1e-9, `glance amplitude ${hi - lo} (${seed})`);
    // count glance onsets (crossing the midpoint upward): one per 1.5 to 2.5 s, so 4 to 7 in 10 s
    const mid = (lo + hi) / 2;
    let n = 0;
    for (let i = 1; i < vals.length; i++) if (vals[i - 1] < mid && vals[i] >= mid) n++;
    assert.ok(n >= 3 && n <= 7, `glances in 10 s: ${n} (${seed})`);
  }
});

test('animateWorker: walking on the floor twists the head within the clamp; the lab (no simNow) gets 0', async () => {
  const M = await load();
  for (const h of [0, 1, 2, 2.6, Math.PI, -1.2, -2.8]) {
    const floor = run(M, h, 10);
    assert.ok(floor.maxHead <= M.WALK_HEAD + 1e-9, `floor head ${floor.maxHead} at ${h}`);
    assert.ok(floor.maxChest <= M.WALK_CHEST + 1e-9);
    const lab = run(M, h, null);
    assert.equal(lab.maxHead, 0, `lab head twist at ${h}`);
    assert.equal(lab.maxChest, 0);
  }
  // side-on on the floor: the twist is really there, and the root keeps the path heading (A.turn adds nothing)
  const side = run(M, M.OPEN_HEADING - Math.PI / 2, 10);
  assert.ok(side.maxHead > 0.8, `side-on head ${side.maxHead}`);
  assert.ok(Math.abs(side.A.turn) < 1e-6, `root display turn while walking ${side.A.turn}`);
});

test('the twist eases (a corner never snaps the head)', async () => {
  const M = await load();
  const P = fakeParts(), A = M.createAnim('ease', P), w = walker(M.OPEN_HEADING - Math.PI / 2);
  const dt = 1 / 30;
  let prev = 0, maxStep = 0;
  for (let i = 0; i < 120; i++) {
    if (i === 60) w.face = M.OPEN_HEADING + Math.PI / 2; // a sharp corner: the wanted twist flips sign
    w.x += 5; w.y += 5;
    M.animateWorker(P, A, w, i * dt, dt, 1, 10 + i * dt);
    maxStep = Math.max(maxStep, Math.abs(A.wkH - prev));
    prev = A.wkH;
  }
  assert.ok(maxStep < 0.3, `largest head twist change in one frame ${maxStep}`);
});

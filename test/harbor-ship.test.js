'use strict';
// The harbor on the river (public/harbor3d.js): what the ship, the crane and the van do for each state the harbor panel
// hands over, that a change in the middle of a movement ends right, and that nothing passes through anything on the way.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
const H = (state, waiting = 0, sent = 0, building = 0) => ({ state, waiting, sent, building });
const DT = 1 / 20;
// runs the harbor with its ferry for s seconds, or until done(p) says so
function run(p, s, done, each = () => {}) {
  for (let t = 0; t < s; t += DT) {
    p.ferry = (p.ferry ?? 0) + DT * 0.5 * p.ferryPace(-18 + ((p.ferry ?? 0) % 48));
    const x = -18 + (p.ferry % 48);
    p.step(DT, { ferry: x, truck: false });
    each(p, x);
    if (done && done(p)) return t;
  }
  return done ? assert.fail(`not done after ${s} s: ${p.leg}, deck ${p.deck.length}, quay ${p.quay.length}`) : s;
}
const total = (p) => p.quay.length + p.deck.length;

test('what the page hands over is read with care, and said in words', async () => {
  const { readHarbor, harborWords } = await mod('harbor3d.js');
  assert.deepEqual(readHarbor(undefined), H('locked'));
  assert.deepEqual(readHarbor({ state: 'sunk', waiting: 4 }), H('locked'));
  assert.deepEqual(readHarbor({ state: 'cargo', waiting: '3', sent: -1, building: 9 }), H('cargo', 3, 0, 2));
  assert.deepEqual([H('locked'), H('idle'), H('checking', 2), H('cargo', 1), H('cargo', 30), H('trouble', 2)].map(harborWords), ['Locked', 'No new ideas', 'Checking', '1 new idea', '30 new ideas', 'Needs a look']);
});

test('a page opened late shows each state at rest, and nothing moves in it', async () => {
  const { Harbor, MAX_CRATES } = await mod('harbor3d.js');
  for (const [h, lamp, crates] of [[H('locked'), 'off', 0], [H('idle'), 'on', 0], [H('cargo', 3, 7), 'on', 3], [H('cargo', 40), 'on', MAX_CRATES], [H('trouble', 2), 'red', 2]]) {
    const p = new Harbor(h), pose = () => JSON.stringify([p.ship, p.hook, p.van, p.quay, p.deck]), was = pose();
    assert.deepEqual([p.lamp, p.quay.length, p.resting], [lamp, crates, true], h.state);
    run(p, 20);
    assert.equal(pose(), was, `${h.state} keeps still`);
  }
  const p = new Harbor(H('checking', 2));
  assert.deepEqual([p.lamp, p.moored, p.quay.length], ['turning', false, 2]);
});

test('a check sails for as long as it takes, and its ideas come in as crates the crane lands', async () => {
  const { Harbor } = await mod('harbor3d.js');
  const p = new Harbor(H('idle'));
  p.read(H('checking'));
  run(p, 200);
  assert.ok(!p.moored);
  p.read(H('cargo', 3));
  run(p, 200, () => p.deck.length === 3);
  assert.equal(p.quay.length, 0, 'they come by ship');
  run(p, 200, () => p.resting);
  assert.deepEqual([p.quay.length, p.lamp], [3, 'on']);
  // decided about: the pile shrinks; more ideas without a check seen: the ship fetches them
  p.read(H('cargo', 1)); run(p, 5); assert.equal(total(p), 1);
  p.read(H('cargo', 2)); run(p, 3); assert.ok(!p.moored); run(p, 200, () => p.resting); assert.equal(p.quay.length, 2);
});

test('an idea that is sent leaves the quay on the van to its factory, in either order of the two numbers', async () => {
  const { Harbor } = await mod('harbor3d.js');
  for (const b of [0, 1, 2]) for (const late of [false, true]) {
    const p = new Harbor(H('cargo', 3, 5));
    let far = [0, 0], dropped = 0;
    if (late) { p.read(H('cargo', 3, 6, b)); run(p, 0.3); }
    p.read(H('cargo', 2, 6, b));
    run(p, 120, () => p.resting && p.quay.length === 2, () => { if (p.dropped.length) { dropped = 1; far = p.dropped[0].to; } });
    assert.ok(dropped, 'it was set down');
    assert.ok(b ? far[0] > 1 : far[0] < -1); assert.ok(b === 2 ? far[2] > 5 : far[2] < 0);
  }
  // three at once, one after another; an old counter that starts again sends nothing
  const p = new Harbor(H('cargo', 3, 9));
  p.read(H('idle', 0, 12, 1)); run(p, 300, () => p.resting); assert.equal(total(p), 0);
  p.read(H('idle', 0, 0)); run(p, 5); assert.ok(p.resting);
});

test('a change in the middle of any movement ends in the state it names', async () => {
  const { Harbor } = await mod('harbor3d.js');
  for (const wait of [1, 3, 6, 15, 26, 33, 40, 55, 62, 70, 90, 100]) for (const h of [H('idle'), H('locked'), H('trouble', 2), H('cargo', 2), H('cargo', 11, 1, 2)]) {
    const p = new Harbor(H('idle'));
    p.read(H('checking')); run(p, wait);
    p.read(H('cargo', 5)); run(p, wait);
    p.read(h);
    run(p, 400, () => p.resting && total(p) === Math.min(8, h.waiting) && p.off === 0);
    assert.equal(p.lamp, { idle: 'on', locked: 'off', trouble: 'red', cargo: 'on' }[h.state]);
    assert.deepEqual([p.ship.x, p.ship.z, p.van.x, p.held], [-2.8, -17.75, -3, null]);
  }
});

test('more ideas while the van is still busy leave no crate behind on the deck', async () => {
  const { Harbor } = await mod('harbor3d.js');
  for (let wait = 50; wait < 80; wait += 2) {
    const p = new Harbor(H('idle'));
    p.read(H('cargo', 8, 3)); run(p, wait); // the crane brings crates for the van while the ship comes home with a full deck
    p.read(H('cargo', 10, 3));
    run(p, 500, () => p.resting && p.quay.length === 8);
  }
});

// the real town, built on a stub canvas (as in city-r7.test.js)
async function city() {
  const ctx = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createImageData' || k === 'getImageData' ? (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }) : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  globalThis.document = { createElement() { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx || (c.ctx = ctx())); return c; } };
  globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} };
  const THREE = await mod('vendor/three.module.js'), { City } = await mod('city.js');
  const lots = [[-11.5, 0], [11.5, -7.8], [11.5, 7.8]].map(([x, z]) => ({ x0: x - 9.35, x1: x + 9.35, z0: z - 5.65, z1: z + 5.65, roadZ: z }));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#262046', 30, 80);
  return new City(scene, { lots, truckReach: 10.85, streets: [{ x: 0 }], parks: [] }, {});
}

test('the ship never touches a wall, a moored boat or the ferry; the van keeps to the road; the hook hangs from the jib', async () => {
  const { Harbor, SHIP, VAN, FERRY_Z, vanRoute, vanPose } = await mod('harbor3d.js'), c = await city();
  const P = c.boats.geometry.attributes.position, moored = [...new Set(Array.from({ length: P.count }, (_, i) => `${P.getX(i).toFixed(1)},${P.getZ(i).toFixed(2)}`))].map((q) => q.split(',').map(Number));
  const core = SHIP.half - SHIP.wide, gap = ({ x, z, a }, px, pz) => { const u = Math.max(-core, Math.min(core, (px - x) * Math.cos(a) - (pz - z) * Math.sin(a))); return Math.hypot(px - x - u * Math.cos(a), pz - z + u * Math.sin(a)) - SHIP.wide; };
  for (const start of [0, 11, 24, 37, 45]) {
    const p = new Harbor(H('idle')); p.ferry = start; p.read(H('checking'));
    let k = 0;
    run(p, 260, null, (q, fx) => {
      const S = q.ship, reach = core * Math.abs(Math.sin(S.a)) + SHIP.wide;
      assert.ok(S.z + reach < c.river.near - 0.24 && S.z - reach > c.river.far + 0.24, `a wall at ${S.x.toFixed(1)}`);
      for (let u = -0.85; u <= 0.85; u += 0.17) assert.ok(gap(S, fx + u, FERRY_Z + 0.28) > 0.1 && gap(S, fx + u, FERRY_Z - 0.28) > 0.1, `the ferry at ${fx.toFixed(1)}, ${q.leg}`);
      if (k++ % 20 === 0) for (const [x, z] of moored) assert.ok(gap(S, x, z) > 0.1, `a boat at ${x.toFixed(1)}, ship ${S.x.toFixed(1)}`);
    });
  }
  // the van: a box with its corners, against kerbs, the boulevard's middle strips, parked cars and factory 1's truck in its dock
  const R = c.ring, inRect = ([x, z], x0, x1, z0, z1) => x > x0 && x < x1 && z > z0 && z < z1;
  for (const b of [0, 1, 2]) {
    const r = vanRoute(b);
    for (let at = 0; at < r.pts.length; at += 1) {
      const V = vanPose(r, at), cs = [];
      for (let u = -1; u <= 1; u += 0.25) for (const w of [-1, 1]) cs.push([V.x + u * VAN.half * Math.cos(V.a) + w * VAN.wide * Math.sin(V.a), V.z - u * VAN.half * Math.sin(V.a) + w * VAN.wide * Math.cos(V.a)]);
      for (const q of cs) {
        const say = `factory ${b + 1}, at ${q.map((v) => v.toFixed(2))}`;
        const ringRoad = q[1] > R.z0 && q[1] < R.z0 + c.RW, boulevard = Math.abs(q[0]) < 1.45 && Math.abs(q[1]) < 15, bend = Math.abs(q[0]) < 2.2 && q[1] < -13.4 && q[1] > R.z0;
        assert.ok(ringRoad || boulevard || bend, 'off the road, ' + say);
        for (const [x, z0, z1] of c.median) assert.ok(!inRect(q, x - 0.36, x + 0.36, z0 + 0.15, z1 - 0.15), 'on the middle strip, ' + say);
        for (const [x, z] of c.nearTown.cars) if (Math.abs(x) < 1.5) assert.ok(!inRect(q, x - 0.14, x + 0.14, z - 0.32, z + 0.32), 'in a parked car, ' + say);
        assert.ok(!inRect(q, -4, -0.2, -0.42, 0.42), 'in the truck, ' + say);
      }
    }
  }
  // drawn: the jib stands over the hook, and a locked, an idle and a full harbor draw what they should
  globalThis.factoryHarbor = H('cargo', 8);
  c.setTheme('night'); c.update(DT);
  const h = c.harbor, M = h.cargo.count;
  assert.ok(h.lit.visible && !h.locks.visible && !h.red.visible && !h.lens.visible);
  assert.equal(M, 10, '8 crates, a rope and a hook');
  const tris = [h.hull, h.lit, h.van, h.jib].reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0);
  assert.ok(tris < 6500, `${tris} triangles`);
  for (const m of [h.hull, h.jib, h.van, h.cargo]) assert.ok(m.userData.live && (m.material === c.vcMat || m.material === c.vcMatI));
  c.setView('floor', 0); assert.ok(!h.group.visible); c.update(DT);
  globalThis.factoryHarbor = H('locked');
  c.setView('block'); c.update(DT);
  assert.ok(h.group.visible && h.locks.visible && !h.lit.visible); assert.equal(h.cargo.count, 2);
  delete globalThis.factoryHarbor;
});

test('the ship is about 1.2x its drawn shapes everywhere; the crates keep their size, lie in the hold and meet the hook', async () => {
  const { SHIP, BERTH, MAX_CRATES, deckSlot } = await mod('harbor3d.js'), THREE = await mod('vendor/three.module.js'), c = await city(), h = c.harbor;
  assert.ok(SHIP.half >= 2.42 && SHIP.half <= 2.6, `half ${SHIP.half}`);
  const box = (m) => { m.updateWorldMatrix(true, false); return new THREE.Box3().setFromObject(m, true); };
  globalThis.factoryHarbor = H('idle'); c.setTheme('night'); c.setView('block'); c.update(DT);
  const hull = box(h.hull);
  assert.ok(Math.abs(hull.max.x - BERTH.x - SHIP.half) < 0.05 && Math.abs(BERTH.x - SHIP.half - hull.min.x) < 0.05, `drawn from ${hull.min.x} to ${hull.max.x}`);
  // every crate between the hold's rims (parts(): 0.98 to either side of 0.29, 0.24 wide) and just over its floor (0.355)
  const k = SHIP.scale, crate = new THREE.Box3().setFromBufferAttribute(h.cargo.geometry.attributes.position), size = crate.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 0.42) < 0.01 && Math.abs(size.y - 0.29) < 0.01 && Math.abs(size.z - 0.31) < 0.01, 'a crate is as big as ever');
  for (let i = 0; i < MAX_CRATES; i++) {
    const [x, y, z] = deckSlot(i);
    assert.ok(x - 0.21 > (0.29 - 0.98) * k && x + 0.21 < (0.29 + 0.98) * k && Math.abs(z) + 0.155 < 0.24 * k, `crate ${i} in the hold`);
    if (i < 4) assert.ok(y > 0.355 * k && y < 0.355 * k + 0.05, `crate ${i} on the floor`);
    if (i % 4) assert.ok(x - deckSlot(i - 1)[0] > 0.43, `crate ${i} beside the last`);
  }
  // the crane lands one: where the crate lay on the ship, there it hangs a moment later
  const p = h.plan, m = new THREE.Matrix4(), at = (i) => { h.cargo.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m); };
  p.deck = [p.crate()]; p.now = { ...p.now, waiting: 1 }; p.landed = 1;
  h.draw(); const lay = at(0);
  for (let t = 0; t < 30 && !p.held; t += DT) p.step(DT);
  assert.ok(p.held, 'taken');
  h.draw(); assert.ok(at(2).distanceTo(lay) < 0.02, `hangs at ${at(2).toArray()}, lay at ${lay.toArray()}`); // after the rope and the hook
  delete globalThis.factoryHarbor;
  // the Blueprint draws the same ship: its outline is the first shape it fills
  const { drawHarbor } = await mod('blueprint-art.js');
  let xs = [], out = null;
  const does = { beginPath() { xs = []; }, moveTo(x) { xs.push(x); }, lineTo(x) { xs.push(x); }, quadraticCurveTo(a, b, x) { xs.push(x); }, fill() { out ??= xs; } };
  const [x0] = drawHarbor(new Proxy(does, { get: (t, f) => t[f] || (() => {}) }), { ink: '0,0,0', sheet1: '#000' }, 0.02, H('cargo', 3));
  assert.ok(Math.abs(Math.max(...out) - x0 - SHIP.half) < 1e-9, 'as long on the plan');
});

test('the harbor\'s props: a pier with an office, bollards, rails, a clear bow; nothing in the way of ship, ferry, van, walkers or crane', async () => {
  const { Harbor, SHIP, VAN, BERTH, FERRY_Z, PIER, OFFICE, GANGWAY, quaySlot } = await mod('harbor3d.js'), THREE = await mod('vendor/three.module.js'), c = await city(), h = c.harbor;
  const boxes = h.props.map(([g, m]) => { g.computeBoundingBox(); return g.boundingBox.clone().applyMatrix4(m); });
  // drawn with the street, so only the ropes and the gangway are a mesh more; the office has a lit window
  assert.ok(h.props.every((q) => c.street.includes(q)));
  assert.equal(h.group.children.length, 5, 'ship, van, ropes and gangway, jib, crates');
  assert.ok(h.props.some(([, m, role, glow], i) => role === 'boatWin' && glow > 1 && Math.abs(m.elements[12] - OFFICE.x) < OFFICE.w / 2 && boxes[i].max.z > OFFICE.z + OFFICE.d / 2), 'a lit window to the street');
  const tris = [h.hull, h.lit, h.van, h.jib, h.moor].reduce((n, m) => n + m.geometry.attributes.position.count / 3, 0) + h.props.reduce((n, [g]) => n + (g.index ? g.index.count : g.attributes.position.count) / 3, 0);
  assert.ok(tris < 8000, `${tris} triangles with all props`);
  // against the ship on its whole round, the ferry's lane, the van's road and the walkers
  const core = SHIP.half - SHIP.wide, gap = ({ x, z, a }, px, pz) => { const u = Math.max(-core, Math.min(core, (px - x) * Math.cos(a) - (pz - z) * Math.sin(a))); return Math.hypot(px - x - u * Math.cos(a), pz - z + u * Math.sin(a)) - SHIP.wide; };
  const corners = boxes.flatMap((b) => [[b.min.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.min.z], [b.max.x, b.max.z]]);
  const V = h.moor.geometry.attributes.position, tied = Array.from({ length: V.count }, (_, i) => [V.getX(i), V.getY(i), V.getZ(i)]);
  for (const z of [...corners.map((q) => q[1]), ...tied.map((q) => q[2])]) assert.ok(z < Math.min(c.walkers.z1, c.walkers.z2) - 0.1 && z < VAN.z - 1 && z > FERRY_Z + 1.5, `z ${z.toFixed(2)}`);
  for (const b of boxes) for (let i = 0; i < 8; i++) { const [x, , z] = quaySlot(i); assert.ok(b.max.x < x - 0.21 || b.min.x > x + 0.21 || b.max.z < z - 0.15 || b.min.z > z + 0.15, `in crate slot ${i}`); }
  assert.ok(GANGWAY.x + GANGWAY.half < quaySlot(0)[0] - 0.21, 'the gangway is clear of the first crate');
  // ropes and gangway show while the ship is moored and at no other time; the hook and its crate never meet a prop
  const p = h.plan = new Harbor(H('idle')), seen = new Set();
  const look = (q) => {
    h.draw(); seen.add(h.moor.visible); assert.equal(h.moor.visible, q.moored, q.leg);
    for (const [x, z] of corners) assert.ok(gap(q.ship, x, z) > 0.08, `a prop at ${x.toFixed(2)}, ship ${q.ship.x.toFixed(2)}, ${q.leg}`);
    const [ang, r, y] = q.hook, hx = 1.7 - Math.cos(ang) * r, hz = -16.3 + Math.sin(ang) * r, low = y - (q.held ? 0.28 : 0), hit = (x0, x1, z0, z1, top) => x1 > hx - 0.2 && x0 < hx + 0.2 && z1 > hz - 0.15 && z0 < hz + 0.15 && top > low;
    for (const b of boxes) assert.ok(!hit(b.min.x, b.max.x, b.min.z, b.max.z, b.max.y), `the hook in a prop at ${b.min.x.toFixed(2)}`);
    for (const [x, y2, z] of tied) assert.ok(!hit(x, x, z, z, y2), `the hook in a rope at ${x.toFixed(2)}`);
  };
  p.read(H('checking')); run(p, 60, null, look);
  p.read(H('cargo', 4)); run(p, 200, (q) => q.resting, look);
  p.read(H('cargo', 3, 1, 1)); run(p, 120, (q) => q.resting && q.quay.length === 3, look);
  assert.deepEqual([...seen].sort(), [false, true]);
  // they do hold it: from the ship's side to the quay, and the pier begins behind the stern
  assert.ok(tied.some(([, , z]) => z < BERTH.z + SHIP.wide) && tied.some(([, , z]) => z > c.river.near)); assert.ok(PIER.x1 < BERTH.x - SHIP.half - 0.3);
  // the bow: room for somebody between the winch and the mast
  h.hull.updateWorldMatrix(true, false);
  const P = h.hull.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(h.hull.matrixWorld); const x = v.x - BERTH.x, z = v.z - BERTH.z; assert.ok(!(x > 1.9 && x < 2.34 && Math.abs(z) < 0.3 && v.y > 0.61), `on the bow at ${x.toFixed(2)}, ${z.toFixed(2)}`); }
  // the Blueprint has the pier always, the gangway only at the quay
  const { drawHarbor } = await mod('blueprint-art.js');
  const rects = (state) => { const out = []; drawHarbor(new Proxy({ strokeRect: (...r) => out.push(r) }, { get: (t, f) => t[f] || (() => {}) }), { ink: '0,0,0', sheet1: '#000' }, 0.02, H(state)); return out; };
  for (const [state, there] of [['idle', true], ['locked', true], ['checking', false]]) {
    assert.ok(rects(state).some((r) => r[0] === PIER.x0));
    assert.equal(rects(state).some((r) => r[0] === GANGWAY.x - 0.13), there, state);
  }
});

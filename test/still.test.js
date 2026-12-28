'use strict';
// The kept picture (public/still.js): who counts as moving, and how the samples spread.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const load = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
const LIVE = 1 << 28, STILL = 1 << 27;

async function setup() {
  const THREE = await load('vendor/three.module.js'), { Watch } = await load('still.js');
  const scene = new THREE.Scene(), floor = new THREE.Group();
  scene.add(floor);
  const mesh = (o = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()); Object.assign(m, o); floor.add(m); return m; };
  const w = new Watch();
  let t = 0;
  const frame = () => { scene.updateMatrixWorld(true); return w.scan(scene, floor, (t += 0.016)); };
  return { THREE, scene, mesh, frame, w, land: () => { w.landed = w.frame; }, wait: (s) => { t += s; } };
}

test('a thing that keeps moving becomes live, a thing that stands still stays in the picture', async () => {
  const { mesh, frame, land } = await setup(), a = mesh(), b = mesh();
  frame(); land();
  for (let i = 0; i < 5; i++) { a.position.x += 0.1; frame(); }
  assert.ok(a.layers.mask & LIVE); assert.ok(!(a.layers.mask & STILL));
  assert.ok(b.layers.mask & STILL); assert.ok(!(b.layers.mask & LIVE));
  a.position.x += 0.1;
  assert.strictEqual(frame(), 0, 'live things no longer disturb the picture');
});

test('one change only refreshes the picture', async () => {
  const { mesh, frame, land, w } = await setup(), a = mesh();
  frame(); land(); assert.strictEqual(frame(), 0);
  a.position.y = 2;
  assert.ok(frame() > 0); assert.ok(w.moved > 0, 'its old self has to leave the picture'); assert.strictEqual(frame(), 0);
  assert.ok(a.layers.mask & STILL); assert.ok(a.layers.mask & LIVE, 'drawn on top until the new picture is up');
  land(); frame(); assert.ok(!(a.layers.mask & LIVE));
  a.material.emissiveIntensity = 0.5;
  assert.ok(frame() > 0); assert.strictEqual(w.moved, 0, 'a new colour leaves no ghost'); assert.ok(a.layers.mask & LIVE);
});

test('what is hidden, also by a parent, or taken away is noticed, and so is its return', async () => {
  const { THREE, scene, mesh, frame, w } = await setup(), g = new THREE.Group(), a = mesh(), b = mesh();
  scene.add(g); g.add(a);
  frame(); assert.strictEqual(frame(), 0);
  g.visible = false; assert.ok(frame() > 0); assert.ok(w.moved > 0); assert.strictEqual(frame(), 0);
  g.visible = true; assert.ok(frame() > 0); assert.strictEqual(frame(), 0);
  b.removeFromParent(); assert.ok(frame() > 0); assert.strictEqual(frame(), 0);
});

test('a live thing that keeps still goes back into the picture, later each time', async () => {
  const { mesh, frame, wait } = await setup(), a = mesh();
  const shake = () => { for (let i = 0; i < 5; i++) { a.position.x += 0.1; frame(); } };
  frame(); shake(); assert.ok(!(a.layers.mask & STILL));
  wait(4); frame(); assert.ok(!(a.layers.mask & STILL));
  wait(2); assert.ok(frame() > 0); assert.ok(a.layers.mask & STILL);
  shake(); wait(6); frame(); assert.ok(!(a.layers.mask & STILL), 'the second time it takes longer');
  wait(10); frame(); assert.ok(a.layers.mask & STILL);
});

test('while the scene eases into a new state nothing is taken for alive', async () => {
  const { scene, mesh, w } = await setup(), a = mesh();
  for (let i = 0; i < 20; i++) { a.material.opacity = 1 - i / 40; scene.updateMatrixWorld(true); w.scan(scene, null, i * 0.05, false); }
  assert.ok(a.layers.mask & STILL);
});

test('a glowing screen that flickers is live through its material', async () => {
  const { mesh, frame } = await setup(), a = mesh();
  frame();
  for (let i = 0; i < 5; i++) { a.material.emissiveIntensity = i % 2; frame(); }
  assert.ok(a.layers.mask & LIVE);
});

test('userData.live on a parent covers everything below it, and hidden-layer meshes are left alone', async () => {
  const { THREE, scene, mesh, frame } = await setup(), a = mesh(), g = new THREE.Group(), hidden = mesh();
  g.userData.live = true; g.add(a); scene.add(g);
  hidden.layers.set(30); const was = hidden.layers.mask;
  frame();
  assert.ok(a.layers.mask & LIVE); assert.strictEqual(hidden.layers.mask, was);
  assert.ok(a.layers.mask & 1, 'the per-frame path still draws it');
});

test('samples: the first is the exact picture, the rest spread evenly and the sky stays above ground', async () => {
  const { jitter } = await load('still.js');
  const z = jitter(0);
  assert.deepStrictEqual([z.px, z.py], [0, 0]);
  let sx = 0, sy = 0;
  for (let i = 0; i < 40; i++) {
    const j = jitter(i);
    assert.ok(Math.abs(j.px) <= 0.65 && Math.abs(j.py) <= 0.65);
    assert.ok(j.sky[1] > 0.1); assert.ok(Math.abs(Math.hypot(...j.sky) - 1) < 1e-6);
    sx += j.sky[0]; sy += j.sky[2];
  }
  assert.ok(Math.abs(sx / 40) < 0.08 && Math.abs(sy / 40) < 0.08, 'no side of the sky is favoured');
});

// the picture's life, with a renderer that draws nothing
async function life(o = {}) {
  const THREE = await load('vendor/three.module.js'), { Still, STILL } = await load('still.js');
  const scene = new THREE.Scene(), floor = new THREE.Group(), sun = new THREE.DirectionalLight(), camera = new THREE.PerspectiveCamera(40, 1.6, 0.1, 200);
  sun.castShadow = true; sun.position.set(-9, 12, 6); scene.add(sun, sun.target, floor); camera.position.set(0, 8, 8); camera.lookAt(0, 0, 0);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()), tree = new THREE.Mesh(box.geometry, box.material);
  floor.add(box); scene.add(tree);
  let target = null, draws = 0;
  const r = { extensions: { has: () => o.float !== false }, autoClear: true, shadowMap: { enabled: true, needsUpdate: false }, getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, clear() {}, render() { draws++; if (o.onRender) o.onRender(); }, getClearColor: (c) => c, getClearAlpha: () => 1, setClearColor() {}, properties: { get: () => ({}) } };
  const lamps = { pos: Array.from({ length: 10 }, (_, i) => new THREE.Vector4(0, 1, 0, i ? 0 : 5)), rect: Array.from({ length: 10 }, (_, i) => new THREE.Vector4(0, 0, i ? -1 : 2, i ? -1 : 2)), color: new THREE.Color('#ffc98a'), level: () => 4 };
  const st = new Still(r, scene, camera, { sun, floor, lamps, focus: () => 11, town: () => [tree] });
  st.setSize(64, 40);
  let t = 1000; // (Node 18's performance.now can only be shadowed, not assigned)
  const frame = (n = 1, a = {}) => { Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true }); try { for (let i = 0; i < n; i++) { t += 16; scene.updateMatrixWorld(true); st.update(0.016, a.rest !== false, a.look || 'night', a.view || 'floor', a.near || '', false); if (st.showing) st.show(st.sA); } } finally { delete performance.now; } };
  return { THREE, STILL, st, r, sun, box, tree, camera, lamps, frame, draws: () => draws };
}

test('at rest the picture is taken, faded in and finished; then nothing more is sampled', async () => {
  const { STILL, st, frame, r, sun, tree, lamps, camera } = await life();
  const P = camera.projectionMatrix.clone(), at = sun.position.clone(), M = {};
  sun.shadow.map = M; sun.shadow.needsUpdate = true;
  frame(10); assert.strictEqual(st.phase, 'off');
  frame(200); assert.strictEqual(st.phase, 'up'); assert.ok(st.done); assert.strictEqual(st.n, STILL.samples); assert.strictEqual(st.cover, 1);
  assert.strictEqual(sun.shadow.map, M, 'the normal shadow map is never touched'); assert.ok(sun.shadow.needsUpdate, 'and its own redraw is still due');
  assert.ok(sun.position.equals(at) && camera.projectionMatrix.equals(P) && !tree.castShadow);
  assert.strictEqual(lamps.pos[0].w, 5); assert.ok(Math.abs(st.gain[0] - 5 / 4) < 1e-6, 'the room follows its lamp');
  st.beats = 1; // the early retake after a new view is not what this looks at
  let n = 0; const step = st.step; st.step = function () { n++; return step.call(this); };
  frame(100); assert.strictEqual(n, 0);
  assert.strictEqual(r.autoClear, true);
});

test('a change takes the picture again behind the old one; the frame never falls back to the normal path', async () => {
  const { st, frame, box } = await life();
  frame(210); st.beats = 1; box.position.y = 1; frame();
  assert.ok(st.phase === 'again' || st.dirty);
  let low = 1; for (let i = 0; i < 250; i++) { frame(); low = Math.min(low, st.cover); }
  assert.strictEqual(low, 1); assert.ok(st.done); assert.ok(!(box.layers.mask & LIVE));
});

test('notes pinned up one after another wait on top of the picture, and one picture is taken when they have come to rest', async () => {
  const { THREE, STILL: S, st, frame, box } = await life();
  const notes = new THREE.InstancedMesh(box.geometry, new THREE.MeshStandardMaterial(), 80); notes.count = 3;
  for (let i = 0; i < 80; i++) { notes.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 0, 0)); notes.setColorAt(i, new THREE.Color('#fff')); }
  box.parent.add(notes);
  let again = 0; const f = st.again; st.again = function () { again++; return f.call(this); };
  frame(900); st.beats = 1; st.beatT = 0; again = 0;
  for (let k = 0; k < 8; k++) {
    notes.count++; notes.instanceColor.needsUpdate = true; frame();
    assert.ok(notes.layers.mask & LIVE, 'the new note is seen at once'); assert.ok(notes.layers.mask & STILL); frame(180);
  }
  assert.strictEqual(again, 0);
  frame(Math.ceil(S.grow[0] / 0.016) + 250);
  assert.strictEqual(again, 1); assert.ok(st.done); assert.ok(!(notes.layers.mask & LIVE), 'and it is in the picture');
  for (let k = 0, n = Math.ceil(S.grow[1] / 1.6) + 2; k < n; k++) { notes.count++; frame(100); if (st.beatT > 80) st.beatT = 0; }
  assert.strictEqual(again, 2, 'nor do they wait for ever');
  frame(900); again = 0;
  notes.count--; frame(60); assert.strictEqual(again, 1, 'a note taken down leaves a ghost: at once');
  frame(1000); again = 0; notes.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 3, 0)); notes.instanceMatrix.needsUpdate = true;
  frame(60); assert.strictEqual(again, 1, 'and so does one that moves');
});

test('a set recoloured on every frame is live, see-through or not, and does not hold up the notes; a see-through one that grows is not made to wait', async () => {
  const { THREE, STILL: S, st, frame, box } = await life();
  const set = (n, o) => { const m = new THREE.InstancedMesh(box.geometry, new THREE.MeshStandardMaterial(o), 20); for (let i = 0; i < 20; i++) { m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i, 0, 0)); m.setColorAt(i, new THREE.Color('#fff')); } m.count = n; box.parent.add(m); return m; };
  const pools = set(10, { transparent: true, opacity: 0.5 }), leds = set(10), notes = set(3), glass = set(3, { transparent: true, opacity: 0.5 });
  const live = (m) => !!(m.layers.mask & LIVE) && !(m.layers.mask & STILL);
  const run = (n) => { for (let i = 0; i < n; i++) { pools.instanceColor.needsUpdate = leds.instanceColor.needsUpdate = true; frame(); } };
  let again = 0; const f = st.again; st.again = function () { again++; return f.call(this); };
  run(1200); assert.ok(st.done); assert.ok(live(pools), 'the light pools breathe'); assert.ok(live(leds));
  st.beats = 1; st.beatT = 0; again = 0;
  notes.count++; run(200); assert.strictEqual(again, 0);
  run(Math.ceil(S.grow[0] / 0.016) + 50); assert.strictEqual(again, 1, 'the notes come to rest beside them');
  run(400); again = 0; glass.count++; run(400); assert.strictEqual(again, 1, 'not drawn on top, so the picture is taken at once');
  assert.ok(live(pools));
});

test('a moving camera leaves the picture with a short memory of it, a new theme without one', async () => {
  const { st, frame, camera } = await life();
  frame(210); camera.position.x += 0.1; camera.updateMatrixWorld(); frame();
  assert.strictEqual(st.phase, 'off'); assert.strictEqual(st.leaveK, 1);
  frame(5); assert.ok(st.leaveK < 0.9); frame(14); assert.strictEqual(st.leaveK, 0);
  frame(210); assert.strictEqual(st.phase, 'up'); frame(1, { look: 'day' }); assert.strictEqual(st.phase, 'off'); assert.strictEqual(st.leaveK, 0);
  frame(210, { look: 'day' }); assert.strictEqual(st.phase, 'up');
  st.setSize(80, 50); assert.strictEqual(st.phase, 'off');
});

test('switched off or left alone it gives its memory back, and a machine without float pictures is refused', async () => {
  const { STILL, st, frame, sun, camera } = await life();
  let hold = 0; st.hold.addEventListener('dispose', () => hold++);
  frame(210); st.beats = 1; frame(200 + Math.ceil(STILL.keep / 0.016)); assert.strictEqual(hold, 1, 'the older picture too, while the new one is all there is');
  let drawn = 0; const draw = st.draw; st.draw = function (m, t) { if (t === this.hold) drawn++; return draw.apply(this, arguments); };
  camera.position.x += 0.1; camera.updateMatrixWorld(); frame(); assert.ok(drawn && st.leaveK === 1, 'drawn anew before the way out fades from it'); st.draw = draw;
  frame(210); hold = 0;
  for (const p of ['again', 'in', 'off']) { st.phase = p; st.slim(); assert.strictEqual(hold, 0, `${p}: the older picture is still read`); }
  st.phase = 'up'; st.slim(); assert.strictEqual(hold, 1);
  camera.position.x += 0.1; camera.updateMatrixWorld(); frame();
  let gone = 0; for (const t of st.targets()) t.addEventListener('dispose', () => gone++);
  frame(210); st.beats = 1; frame(200 + Math.ceil(STILL.keep / 0.016)); assert.ok(gone >= 4, 'the working targets after a while'); assert.ok(st.phase === 'up' && st.lean);
  gone = 0; st.on = false; frame(); assert.strictEqual(gone, st.targets().length); assert.strictEqual(st.phase, 'off');
  assert.ok(sun.shadow.camera.layers.mask & 1);
  await assert.rejects(() => life({ float: false }), /float/);
});

test('whatever a draw throws, the camera, the sun and the lamps are put back', async () => {
  let bad = false; const { st, frame, sun, tree, camera, lamps } = await life({ onRender: () => { if (bad) throw new Error('lost'); } });
  frame(25); const P = camera.projectionMatrix.clone(), at = sun.position.clone(); bad = true;
  assert.throws(() => frame()); assert.throws(() => st.step());
  assert.ok(camera.projectionMatrix.equals(P) && sun.position.equals(at) && !tree.castShadow && lamps.pos[0].w === 5);
  assert.strictEqual(lamps.color.getHexString(), 'ffc98a');
});

test('the crew list is sorted into rooms, and who stands outside them throws no lamp shadow', async () => {
  const { st } = await life();
  st.setCrew([{ x: 5, z: 0, r: 0.1, h: 0.6 }, { x: 1, z: 1, r: 0.1, h: 0.6 }, { x: -1, z: 0, r: 0.1, h: 0.6 }]);
  assert.strictEqual(st.crewN, 2); assert.deepStrictEqual(st.crewAt[0].toArray(), [0, 2]); assert.strictEqual(st.crew[0].x, 1);
});

test('a clock hand in a big mesh does not make the mesh live, a wave through all of it does', async () => {
  const { THREE, mesh, frame } = await setup(), a = mesh({ geometry: new THREE.PlaneGeometry(1, 1, 20, 20) }), P = a.geometry.attributes.position;
  frame(); frame();
  for (let i = 0; i < 6; i++) { P.clearUpdateRanges(); P.addUpdateRange(0, 12); P.needsUpdate = true; assert.strictEqual(frame(), 0); }
  for (let i = 0; i < 6; i++) { P.clearUpdateRanges(); P.needsUpdate = true; frame(); }
  assert.ok(!(a.layers.mask & STILL));
});

test('userData.over: in the picture and on top of it', async () => {
  const { mesh, frame, land } = await setup(), a = mesh();
  a.material.userData.over = true; frame(); land(); frame();
  assert.ok((a.layers.mask & STILL) && (a.layers.mask & LIVE));
});

test('what comes and goes while a picture is up never disturbs it; what stays joins it later', async () => {
  const { scene, mesh, w } = await setup(); mesh();
  let t = 0; const scan = (dt = 0.016) => { scene.updateMatrixWorld(true); return w.scan(scene, null, (t += dt), true, true); };
  w.scan(scene, null, t); scan();
  const a = mesh(); assert.strictEqual(scan(), 0); assert.ok(a.layers.mask & LIVE); assert.ok(!(a.layers.mask & STILL));
  a.position.x = 1; assert.strictEqual(scan(), 0);
  a.visible = false; assert.strictEqual(scan(), 0); a.visible = true; assert.strictEqual(scan(), 0); assert.ok(!(a.layers.mask & STILL));
  assert.ok(scan(6) > 0); assert.strictEqual(w.moved, 0); assert.ok(a.layers.mask & STILL);
});

test('the room light has the master switch the kept picture needs', () => {
  const s = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'scene3d.js'), 'utf8');
  assert.match(s, /uRLColor: \{ value: new THREE\.Color\(1, 1, 1\) \}/);
  assert.match(s, /directDiffuse \+= uRLColor \* vRLK/, 'black must take away exactly the lamps\' light');
  assert.match(s, /color: RL\.uRLColor\.value/, 'setupStill() hands it to Still');
});

test('the skyline stays put while the kept picture moves the camera a hair', async () => {
  const THREE = await load('vendor/three.module.js'), { Skyline } = await load('skyline.js');
  const cam = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 200); cam.position.set(2, 14, 18); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const s = Object.create(Skyline.prototype);
  Object.assign(s, { fwd: new THREE.Vector3(), radius: 40, mesh: new THREE.Mesh(), material: { map: null } });
  s.face(cam);
  const was = s.mesh.matrixWorld.toArray();
  cam.matrixWorldAutoUpdate = false; cam.matrixWorld.elements[12] += 0.04; s.face(cam);
  assert.deepStrictEqual(s.mesh.matrixWorld.toArray(), was);
  cam.matrixWorldAutoUpdate = true; s.face(cam);
  assert.notDeepStrictEqual(s.mesh.matrixWorld.toArray(), was);
});

test('day and night share one set of shaders: the tone curve is picked by a number, never compiled in', () => {
  const s = fs.readFileSync(path.join(__dirname, '..', 'public', 'scene3d.js'), 'utf8');
  assert.equal([...s.matchAll(/renderer\.toneMapping = /g)].length, 1);
  assert.match(s, /renderer\.toneMapping = THREE\.CustomToneMapping/);
  assert.equal([...s.matchAll(/toneMappingExposure = /g)].length, 1, 'only setTone writes it, with its sign');
});

// ---------- what a frame at rest costs (2026-12-26) ----------
test('a frame at rest gives three.js the lights, the live things and the picture, not the whole town', async () => {
  const seen = []; let S;
  const { THREE, st, frame, box, sun } = await life({ onRender: () => { if (S) seen.push(S.children.slice()); } });
  S = st.scene; const all = S.children, g = new THREE.Group(), a = new THREE.Mesh(box.geometry, box.material), b = new THREE.Mesh(box.geometry, box.material);
  g.userData.live = true; g.add(a); a.add(b); S.add(g);
  frame(210); seen.length = 0;
  const target = new THREE.WebGLRenderTarget(1, 1); st.show(target);
  assert.deepStrictEqual(seen.at(-1).map((o) => o.name || o.type), ['DirectionalLight', 'Mesh', 'keptPicture'], 'the live thing once, with what hangs on it');
  assert.strictEqual(seen.at(-1)[1], a); assert.strictEqual(S.children, all, 'and the scene is whole again');
  sun.shadow.needsUpdate = true; st.show(target);
  assert.ok(seen.at(-1).includes(st.o.floor), 'everything when the normal shadow map is drawn in it');
});

test('a figure off the screen is not handed to three.js, and it is back the moment it is in view', async () => {
  const { THREE, st, frame, box } = await life(), root = new THREE.Group(), m = new THREE.Mesh(box.geometry, box.material);
  root.userData.live = true; root.userData.reach = 1.6; root.add(m); st.o.floor.add(root);
  frame(210); assert.ok(st.watch.tops.includes(m));
  root.position.x = 90; frame(); assert.ok(!st.watch.tops.includes(m)); assert.ok(st.done, 'nor does the picture care');
  root.position.x = 0; frame(); assert.ok(st.watch.tops.includes(m)); assert.ok(st.done);
});

test('what is new on the frame that leaves for another view belongs to that view, it is not alive', async () => {
  const { THREE, st, frame, box } = await life();
  frame(210); assert.strictEqual(st.phase, 'up');
  const house = new THREE.Mesh(box.geometry, new THREE.MeshStandardMaterial()); st.scene.add(house);
  frame(1, { view: 'town' }); assert.strictEqual(st.phase, 'off');
  frame(210, { view: 'town' }); assert.ok(house.layers.mask & STILL); assert.ok(!(house.layers.mask & LIVE));
});

test('a finished picture is only taken again early when something was still easing in while it was taken', async () => {
  const { st, frame } = await life(); let again = 0; const f = st.again; st.again = function () { again++; return f.call(this); };
  st.ease = '1'; frame(210); assert.ok(st.done); frame(250); assert.strictEqual(again, 0);
  frame(1, { view: 'x' }); frame(60, { view: 'x' }); st.ease = '2'; frame(500, { view: 'x' }); assert.strictEqual(again, 1);
});

test('while change follows on change a picture that is up takes at most one part of a sample every second frame', async () => {
  const { st, frame } = await life();
  frame(210); st.beats = 1; st.cool = 6; st.openT = -1e9; st.again(); st.cool = 6;
  let n = 0; frame(60); const step = st.step; st.step = function () { n++; return step.call(this); };
  assert.ok(st.n < 32); st.cool = 6; frame(20); assert.ok(n <= 10, `${n} parts in 20 frames`); assert.ok(n > 5);
});

test('nothing in the town or on the floor makes three.js look a shader up on every frame', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  // a see-through two-sided material drawn in two passes is marked for a rebuild twice a frame (WebGLRenderer.renderObject)
  for (const f of ['shell.js', 'setdress.js', 'stations.js', 'axo3d.js', 'city.js', 'decor.js', 'town-kit.js', 'fx.js']) for (const l of src(f).split('\n')) {
    if (/ShaderMaterial\(\{ transparent: true, depthWrite: false, blending: THREE\.AdditiveBlending/.test(l)) continue; // a ShaderMaterial is drawn in one pass anyway
    for (const m of l.match(/Material\(\{[^}]*\}/g) || []) if (/side: THREE\.DoubleSide/.test(m) && /transparent: true/.test(m)) assert.match(m, /forceSinglePass: true/, f + ': ' + m.slice(0, 120));
  }
  // one material on plain and on instanced meshes, or on sets with and without instance colours, is rebuilt at every change of kind
  const city = src('city.js');
  assert.ok(!/InstancedMesh\([^;]*this\.vcMat,/.test(city)); assert.ok(!/instanceSet\(\w+, this\.vcMat,/.test(city));
  assert.strictEqual((city.match(/whiten\(/g) || []).length, 3);
});

// What the floor hands to the kept picture. Anything here that is not said to be live would freeze in it.
test('the light shafts, both sides of the glass and the radio rings are drawn on every frame, in their old order', async () => {
  const any = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : any()), apply: () => any(), set: () => true });
  const before = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: any }), createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) };
  try {
    const THREE = await load('vendor/three.module.js'), { setSteps } = await load('setdress.js'), { waveRings } = await load('stations.js'), { shareShaders } = await load('programs.js');
    const world = new THREE.Group(), steps = setSteps({ world, themeName: 'night' });
    let r; do r = steps.next(); while (!r.done);
    const over = world.children.filter((m) => m.renderOrder > 0);
    assert.deepStrictEqual(over.map((m) => [m.renderOrder, m.material.side]), [[3, THREE.DoubleSide], [4, THREE.BackSide], [4, THREE.FrontSide]], 'shafts, then the back of the glass, then its front');
    for (const m of over) assert.ok(m.userData.live && m.material.transparent && !m.material.depthWrite);
    const [, back, front] = over, was = Array.from(back.geometry.attributes.color.array);
    for (const m of [back, front]) m.material.customProgramCacheKey = () => m.material.onBeforeCompile + '|roomlight';
    shareShaders(world); r.value.applyTheme('day'); r.value.applyTheme('night');
    assert.strictEqual(front.geometry, back.geometry, 'one shape for both sides, so a new theme colours both');
    assert.deepStrictEqual(Array.from(back.geometry.attributes.color.array), was);
    const rings = waveRings([-1, 1, -1, 1]);
    assert.ok(rings.material.userData.live && rings.material.forceSinglePass);
  } finally { globalThis.document = before; }
});

test('the floor works its places out once a frame, before anything is drawn, and tells the picture what fades', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'scene3d.js'), 'utf8').replace(/\r\n/g, '\n');
  const order = ['o.updateMatrixWorld();', 'this.scene.matrixWorldAutoUpdate = false;', 'this.crewInstances();', 'this.updateStill(rawDt);', 'this.post.render();', 'finally { this.scene.matrixWorldAutoUpdate = true; }'].map((s) => src.indexOf(s));
  assert.ok(order[0] > 0); assert.deepStrictEqual(order, [...order].sort((a, b) => a - b));
  assert.match(src, /\n      st\.ease = `/);
  const reach = +src.match(/\nconst REACH = ([\d.]+);/)[1];
  assert.ok(reach >= 1.9, "the explorer's lamp beam reaches 1.89 m");
});

test('the renders from the room lamps get everything on the floor that throws a shadow', async () => {
  const { THREE, scene, mesh, frame, w } = await setup(), desk = mesh({ castShadow: true }), sign = mesh(), tree = new THREE.Mesh(desk.geometry, desk.material);
  tree.castShadow = true; scene.add(tree);
  frame(); frame();
  assert.ok(w.casts.includes(desk)); assert.ok(!w.casts.includes(sign), 'it throws none'); assert.ok(!w.casts.includes(tree), 'it stands outside');
});

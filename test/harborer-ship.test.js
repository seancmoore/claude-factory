// The harborer aboard the harbor's ship: always there, always in one piece with it, never in the crane's way, never
// counted. The real scene methods run here on a stand-in scene, without a browser.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
const DT = 1 / 20, STATES = ['locked', 'idle', 'checking', 'cargo', 'trouble'];
const H = (state, waiting = 0) => ({ state, waiting, sent: 0, building: 0 });
const ctx = () => new Proxy({}, {
  get(t, k) {
    if (k in t) return t[k];
    if (k === 'getImageData' || k === 'createImageData') return (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
    if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
    return () => {};
  },
});
const canvas = () => { const c = { width: 1, height: 1, style: {} }; c.getContext = () => (c.ctx ||= ctx()); return c; };
globalThis.document = { createElement: canvas, addEventListener() {}, querySelector: () => null, documentElement: { dataset: {}, style: {} } };
globalThis.Path2D = class { moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} };
globalThis.fetch = () => Promise.reject(new Error('no models here'));
console.info = console.warn = () => {}; // the furniture says that its models are missing

// the real town with the real figure on its ship, and a tag element that only remembers
async function town() {
  const THREE = await mod('vendor/three.module.js'), { City } = await mod('city.js'), { Scene3D } = await mod('scene3d.js');
  const lots = [[-11.5, 0], [11.5, -7.8], [11.5, 7.8]].map(([x, z]) => ({ x0: x - 9.35, x1: x + 9.35, z0: z - 5.65, z1: z + 5.65, roadZ: z }));
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#262046', 30, 80);
  const s = Object.create(Scene3D.prototype), span = {}, em = {};
  s.city = new City(scene, { lots, truckReach: 10.85, streets: [{ x: 0 }], parks: [] }, {});
  s.harborerTag = { querySelector: (q) => (q === 'em' ? em : span), style: { setProperty(k, v) { this[k] = v; } } };
  s.city.setTheme('night'); s.city.setView('block');
  s.buildHarborer();
  return { THREE, s, h: s.city.harbor, scene, span, em };
}
const show = (s, state, waiting) => { globalThis.factoryHarbor = H(state, waiting); s.city.update(DT); s.moveHarborer(DT); };
const mine = (s) => { let n = 0; s.city.harbor.ship.traverse((o) => { if (o === s.harborer.root) n++; }); return n; };
// all his points as they are drawn, in the ship's own frame
function points(THREE, h, P) {
  h.group.updateMatrixWorld(true);
  const back = h.ship.matrixWorld.clone().invert(), out = [];
  P.root.traverseVisible((o) => {
    if (!o.isMesh || [P.blob, P.ring, P.beam].includes(o)) return;
    if (o.isSkinnedMesh) o.skeleton.update();
    for (let i = 0; i < o.geometry.attributes.position.count; i++) out.push(o.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(o.matrixWorld).applyMatrix4(back));
  });
  return out;
}

test('he is aboard in all five states and at every step of a voyage, and faces the quay on the way', async () => {
  const { THREE, s, h } = await town(), { LANE } = await mod('harbor3d.js'), P = s.harborer, at = new THREE.Vector3(), legs = new Set();
  const check = (say) => {
    h.group.updateWorldMatrix(true, true);
    assert.equal(mine(s), 1, say); assert.ok(P.root.visible && h.ship.visible && h.group.visible, say);
    h.ship.worldToLocal(P.root.getWorldPosition(at));
    assert.ok(at.distanceTo(P.root.position) < 1e-6, `off his place, ${say}`);
  };
  for (const state of STATES) { h.away = true; show(s, state, state === 'cargo' ? 4 : 0); check(state); }
  h.away = true; show(s, 'idle', 0);
  for (let t = 0, done = false; t < 300 && !done; t += DT) {
    show(s, t < 60 ? 'checking' : 'cargo', t < 60 ? 0 : 5);
    legs.add(h.plan.leg); check(`${h.plan.leg} at ${t.toFixed(1)} s`);
    done = t > 60 && h.plan.moored;
    if (h.plan.leg === 'west' && h.plan.s > LANE.x + 3 && h.plan.s < LANE.end - 4) assert.ok(Math.cos(h.ship.rotation.y + P.root.rotation.y) > 0.9, 'his back to the quay on the way home');
  }
  assert.ok(h.plan.moored && ['slide', 'east', 'turnE', 'west', 'turnW'].every((l) => legs.has(l)), [...legs].join());
  assert.ok(Math.abs(P.root.rotation.y) < 0.01 || Math.cos(P.root.rotation.y) > 0, 'faces the quay again');
});

test('he is as tall as the wheelhouse or more, and clear of crates, crane hook and rope, waving or not', async () => {
  const { THREE, s, h } = await town(), { animateHarborer } = await mod('axoanim.js'), P = s.harborer, clouds = [[], []], hims = [];
  h.away = true; show(s, 'idle', 0);
  for (const k of [0, 1]) for (let t = 0; t < 30; t += DT) {
    animateHarborer(P, P.anim, t, DT);
    if (Math.round(t / DT) % 15) continue;
    P.root.rotation.y = k * Math.PI; for (const q of points(THREE, h, P)) clouds[k].push(q);
  }
  for (const c of clouds) hims.push(new THREE.Box3().setFromPoints(c));
  const [him] = hims, tall = (him.max.y - him.min.y) * h.ship.scale.y;
  assert.ok(tall > 1.2 && tall < 1.8, `${tall} m`);
  const m = new THREE.Matrix4(), local = new THREE.Matrix4(), box = new THREE.Box3(), unit = new THREE.Box3().setFromBufferAttribute(h.cargo.geometry.attributes.position);
  // at the quay he faces it as built; under way he may be turned round
  const clear = (b, say) => { for (const k of h.plan.moored ? [0] : [0, 1]) if (b.intersectsBox(hims[k])) assert.ok(!clouds[k].some((q) => b.containsPoint(q)), say); };
  h.away = true; show(s, 'idle', 0);
  let held = 0;
  for (let t = 0; t < 400 && !(t > 60 && h.plan.moored && h.plan.resting); t += DT) {
    globalThis.factoryHarbor = t < 30 ? H('checking') : H('cargo', 8); s.city.update(DT);
    h.ship.updateWorldMatrix(true, false); local.copy(h.ship.matrixWorld).invert();
    const p = h.plan, say = `${p.leg} at ${t.toFixed(1)} s`;
    for (let i = 0; i < h.cargo.count; i++) { h.cargo.getMatrixAt(i, m); if (m.elements[0] ** 2 + m.elements[2] ** 2 > 1e-4) clear(box.copy(unit).applyMatrix4(m.premultiply(local)), `crate ${i}, ${say}`); }
    const [ang, r, y] = p.hook, x = 1.7 - Math.cos(ang) * r, z = -16.3 + Math.sin(ang) * r;
    clear(box.set(new THREE.Vector3(x - 0.06, y, z - 0.06), new THREE.Vector3(x + 0.06, y + 3, z + 0.06)).applyMatrix4(local), `hook, ${say}`);
    if (p.held) held++;
  }
  assert.ok(held > 100 && h.plan.quay.length === 8, `the crane landed them: ${held}, ${h.plan.quay.length}`);
});

test('a new name reaches his tag at once, a new look replaces the figure and frees the old one', async () => {
  const { THREE, s, h, span, em } = await town(), { STAFF } = await mod('sim.js'), { harborerTag } = await mod('harbor3d.js'), was = { ...STAFF.harborer };
  assert.deepEqual([harborerTag('Barnacle'), harborerTag('Harborer'), harborerTag(' the harborer ')].map((x) => x[1]), ['Harborer', '', ''], 'never said twice');
  try {
    const first = s.harborer, freed = [];
    for (const [k, o] of Object.entries({ skin: first.skin.geometry, matte: first.matte.geometry, face: first.face && first.face.geometry })) if (o) o.addEventListener('dispose', () => freed.push(k));
    STAFF.harborer.name = 'Barnacle'; s.setStaff({ harborer: true });
    assert.deepEqual([span.textContent, em.textContent, s.harborer === first], ['Barnacle', 'Harborer', true], 'a name alone builds nothing');
    Object.assign(STAFF.harborer, { morph: 'gold', hat: 'tophat' }); s.setStaff({ harborer: true });
    assert.ok(s.harborer !== first && !first.root.parent && mine(s) === 1, 'one figure');
    assert.equal(h.ship.children.filter((o) => o.isGroup).length, 1);
    assert.deepEqual(freed.sort(), ['matte', 'skin'], 'his own body only: the crew shares the rest');
  } finally { Object.assign(STAFF.harborer, was); }
  assert.match(require('node:fs').readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8'), /if \(ch\.secretary \|\| ch\.harborer\) views\.call\('setStaff'/, 'the page passes a change on');
});

test('a new look on any of the staff is drawn only when its shaders are linked, and the last choice counts', async () => {
  const { THREE, s, h } = await town(), { STAFF, FRONT_DESK_LOOK, foremanOf } = await mod('sim.js'), tick = () => new Promise((r) => setTimeout(r, 0));
  const tag = { querySelector: () => ({}), style: { setProperty() {} } }, jobs = [], target = { post: true };
  Object.defineProperty(s, 'shown', { value: 0 });
  Object.assign(s, { floor: new THREE.Group(), deskTag: tag, post: { sceneRT: target }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  let at = null;
  s.renderer = { getRenderTarget: () => at, setRenderTarget(t) { at = t; }, compileAsync(root) { assert.equal(at, target, 'for the target the floor draws into'); return new Promise((done) => jobs.push({ root, done })); } };
  s.buildFrontDeskClerk(); s.seatForeman();
  assert.equal(jobs.length, 0, 'the first figures are linked with the first frame');
  const F = foremanOf(0), kinds = { harborer: [STAFF.harborer, () => s.harborer, h.ship], secretary: [FRONT_DESK_LOOK, () => s.deskParts, s.floor], foreman: [F, () => s.foremanParts, s.floor] };
  for (const [who, [look, now, home]] of Object.entries(kinds)) {
    const was = { ...look }, change = (hat) => { look.hat = hat; s.setStaff({ [who]: true }); }, up = (P) => home.children.includes(P.root);
    try {
      s.linked = true; jobs.length = 0;
      const first = now();
      change('party'); change('antenna');
      assert.ok(now() === first && up(first), `${who}: the old look stays up meanwhile`);
      assert.deepEqual([jobs.length, jobs.some((j) => home.children.includes(j.root))], [2, false], who);
      jobs[1].done(); await tick();
      const second = now();
      assert.ok(second.root === jobs[1].root && up(second) && !up(first), `${who}: then they change places`);
      jobs[0].done(); await tick();
      assert.ok(now() === second && !home.children.includes(jobs[0].root), `${who}: an earlier choice comes too late`);
      // still before the first frame: it goes in at once and is linked with everything else
      s.linked = false; change('party');
      assert.ok(now() !== second && up(now()) && jobs.length === 2, who);
    } finally { Object.assign(look, was); }
  }
  assert.equal(s.floor.children.filter((o) => o.isGroup).length, 2, 'one Secretary, one Foreman');
});

test('the Secretary and the harborer get a new name with their new figure, a name alone at once', async () => {
  const { THREE, s, span, em } = await town(), { STAFF, FRONT_DESK_LOOK } = await mod('sim.js'), tick = () => new Promise((r) => setTimeout(r, 0)), jobs = [], desk = {};
  Object.assign(s, { floor: new THREE.Group(), deskTag: { querySelector: () => desk, style: { setProperty(k, v) { this[k] = v; } } }, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  s.renderer = { getRenderTarget: () => null, setRenderTarget() {}, compileAsync: (root) => new Promise((done) => jobs.push({ root, done })) };
  s.buildFrontDeskClerk(); s.setStaff({ secretary: true, harborer: true });
  s.linked = true;
  const kinds = { secretary: [FRONT_DESK_LOOK, desk, s.deskTag, () => s.deskParts], harborer: [STAFF.harborer, span, s.harborerTag, () => s.harborer] };
  for (const [who, [look, tag, el, now]] of Object.entries(kinds)) {
    const was = { ...look }, first = now(), color = el.style['--c'], set = (o) => { Object.assign(look, o); s.setStaff({ [who]: true }); };
    try {
      jobs.length = 0;
      set({ name: 'Ada' });
      assert.deepEqual([tag.textContent, jobs.length, now() === first], ['Ada', 0, true], `${who}: a name alone builds nothing`);
      set({ name: 'Bea', morph: 'gold', hat: 'party' }); set({ name: 'Cleo' });
      assert.deepEqual([tag.textContent, el.style['--c'], now() === first], ['Ada', color, true], `${who}: nobody else under the new name`);
      assert.equal(jobs.length, 1, `${who}: renamed meanwhile, the figure is built once`);
      if (who === 'secretary') assert.equal(s.deskAs.name, 'Ada', 'so do the label of the Lobby and her bubble');
      jobs[0].done(); await tick();
      assert.ok(tag.textContent === 'Cleo' && el.style['--c'] !== color && now().root === jobs[0].root, `${who}: name, colour and figure together`);
      set({ name: 'Dot', hat: 'antenna' }); set({ hat: 'party' });
      assert.equal(tag.textContent, 'Dot', `${who}: back to the look that is up, there is nothing to wait for`);
      jobs[1].done(); await tick();
      assert.ok(now().root === jobs[0].root, `${who}: and the other one never comes`);
    } finally { Object.assign(look, was); }
  }
  assert.equal(em.textContent, 'Harborer');
});

test('he is drawn live over the kept picture, and is nobody\'s worker', async () => {
  const { s } = await town(), { FloorSim, census } = await mod('sim.js'), sim = new FloorSim();
  assert.ok(s.harborer.root.userData.live && s.harborer.root.userData.reach, 'marked as a figure');
  const count = () => JSON.stringify([census(sim.workers.values()), sim.workers.size]), none = count();
  show(s, 'cargo', 3); s.setStaff({ harborer: true });
  assert.equal(count(), none); assert.equal(sim.workers.size, 0);
});

test('the Blueprint draws him on the ship in every state', async () => {
  const { drawHarbor, drawHarborer } = await mod('blueprint-art.js'), { HARBORER, SHIP } = await mod('harbor3d.js');
  for (const state of STATES) {
    const moves = [], g = new Proxy(ctx(), { get: (t, k) => (k === 'translate' ? (...a) => moves.push(a) : t[k]) }), T = { ink: '0,0,0', sheet1: '#000', outline: '#fff' };
    const ship = drawHarbor(g, T, 0.02, H(state, 2)); moves.length = 0;
    drawHarborer(g, T, ship, { morph: 'mint', hat: 'pirate' });
    assert.ok(Math.abs(moves[0][0] - ship[0]) < HARBORER.x * SHIP.scale && Math.abs(moves[0][1] - ship[1]) < 0.3, state);
  }
});

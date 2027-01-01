// The five industrial stations of the 3D floor: Engine Room, Radio Room, Switchboard, Assembly Line, Shipping Dock.
// scene3d.js calls buildEngine/buildRadio/buildSwitchboard/buildAssembly/buildDock(scene) while it builds the floor.
// Each one sets up the live parts the animation reads (LED and lamp instances, screens, radio waves), draws a simple
// stand-in, and swaps in the real models from assets/models/stations.glb as soon as that has loaded (lazy
// GLTFLoader, like city.js). The GLB is laid out in floor meters, already merged per material; its materials are
// roles: furniture / furnitureHi / wood / metal follow the scene's themed materials (day and night), accent is a
// matte vertex-coloured material, glow an unlit one, screen and livery get canvas textures here. Vertex colours
// carry a baked soft contact shade. Animation contract (read by Scene3D.renderFloor), kept in both the stand-in and
// the models:
//   radio        s.anim.dish (Group, rotation.y), s.anim.dishTip (Mesh, material.emissiveIntensity),
//                s.anim.mastLight (Mesh), s.waves (3 ring handles, one mesh), s.radioScreens (materials, emissiveMap.offset.x)
//   switchboard  s.switchLamps (InstancedMesh + instanceColor), s.switchLampCount, s.cables (rotation.x sways)
//   engine       s.pistons (position.y = 0.74 + stroke), s.flywheel (rotation.x), s.leds + s.ledCount,
//                s.engineScreens (materials, emissiveMap.offset.y)
//   assembly     s.beltRuns, s.beltBoxes (position.x, visible), s.robotArms [{ turn, upper, elbow, tip, phase }]
//   dock         s.truckG (Group, position.x, visible), s.truckCrates (visible), s.dockParcels (Groups), s.dockLamp (emissive)
// Every footprint stays inside the PROPS rows in sim.js (the sim walks around those).

import * as THREE from './vendor/three.module.js';
import { W, H, ROOMS, doorOf } from './sim.js';
import { roleMaterial } from './interior.js';

const S = 0.01;
const X = (x) => (x - W / 2) * S;
const Z = (y) => (y - H / 2) * S;
const TAU = Math.PI * 2;
const FL = 0.065; // where things stand (room floor top is 0.07)
const MODEL_URL = 'assets/models/stations.glb';

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- shared bits ----------
const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  ball: new THREE.SphereGeometry(1, 12, 9),
  // the LED and switch lamp beads (1.3 cm, a few pixels) only ever show their front: a flat hexagon facing +z, 0.6
  // of its scale in front of the door face (6 triangles, was a 64 triangle sphere; polish round 3)
  bead: new THREE.CircleGeometry(1, 6).translate(0, 0, 0.6),
  ring: new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2),
  disc: new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
};
const matCache = new Map();
const mat = (color, o = {}) => {
  const key = color + JSON.stringify(o);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.75, metalness: o.metal ?? 0, emissive: o.emissive || '#000000', emissiveIntensity: o.ei ?? 1 }));
  return matCache.get(key);
};
function put(parent, geo, material, x, y, z, s, o = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (s != null) Array.isArray(s) ? m.scale.set(s[0], s[1], s[2]) : m.scale.setScalar(s);
  if (o.rx) m.rotation.x = o.rx;
  if (o.rz) m.rotation.z = o.rz;
  m.castShadow = o.cast !== false;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
const boxAt = (parent, material, w, h, d, x, y0, z) => put(parent, G.box, material, x, y0 + h / 2, z, [w, h, d]);
const cylAt = (parent, material, r, h, x, y0, z) => put(parent, G.cyl, material, x, y0 + h / 2, z, [r, h, r]);

function group(s, name) {
  const g = new THREE.Group();
  g.name = name;
  s.world.add(g);
  return g;
}

let glowT = null;
function blobTex() {
  if (!glowT) glowT = canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,0.4)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  return glowT;
}

// ---------- the models ----------
let modelPromise = null;
function loadModels() {
  if (!modelPromise) {
    // the file is EXT_meshopt_compression + KHR_mesh_quantization (round 9 diet); the decoder is vendored three r187
    modelPromise = Promise.all([import('./vendor/addons/loaders/GLTFLoader.js'), import('./vendor/addons/libs/meshopt_decoder.module.js')])
      .then(([{ GLTFLoader }, { MeshoptDecoder }]) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(MODEL_URL))
      .catch((e) => { console.warn('stations: models unavailable, keeping the stand-ins', e && e.message); return null; });
  }
  return modelPromise;
}
// Polish round 4 (WS2): scene3d.js awaits this before it builds the floor (like interior.glb), so every room's swap
// below runs in the microtasks right after the build, before the first frame: no stand-in boxes are ever drawn.
// Resolves (never rejects) once the file has loaded or failed.
export function preloadModels() { return loadModels(); }

// Per-scene materials for the models. The themed four follow the scene's themed material (colour, roughness) and
// add vertex colours; only wood keeps its texture (the models carry UVs for wood, screens and livery only), the others
// take the plain colour, un-boosted (applyTheme() brightens textured colours to make up for the texture's shade).
// All of them take the scene's room light (its shader hook is borrowed from a themed material).
// Polish round 3 (WS4): furniture, furnitureHi, metal, accent and glow are one role material (interior.js
// roleMaterial: the role index rides in uv.x, glow is its unlit role), so the static models of all five rooms draw
// as two meshes (roles + wood) and every moving part as one skinned mesh (skinLater). k.mats[role] all point at it;
// k.role[role] is the index.
const kits = new WeakMap();
const THEMED = ['furniture', 'furnitureHi', 'wood', 'metal'];
const ROLES = ['furniture', 'furnitureHi', 'metal', 'accent', 'glow'];
function kitOf(s) {
  let k = kits.get(s);
  if (k) return k;
  const ref = s.tm('metal');
  const lit = (m) => {
    if (!ref.userData.roomLit) return m;
    const own = m.onBeforeCompile, ownKey = m.customProgramCacheKey;
    const roleHook = own !== THREE.Material.prototype.onBeforeCompile ? own : null;
    m.onBeforeCompile = roleHook ? function (sh, r) { roleHook.call(this, sh, r); ref.onBeforeCompile.call(this, sh, r); } : ref.onBeforeCompile; // in this order: the same shader as the interior's roles
    m.customProgramCacheKey = roleHook ? function () { return ownKey.call(this) + '|roomlight'; } : ref.customProgramCacheKey;
    m.userData.roomLit = true;
    return m;
  };
  k = { lit, frame: -1, mats: {}, role: {} };
  k.mats.wood = lit(new THREE.MeshStandardMaterial({ vertexColors: true }));
  k.roles = lit(roleMaterial(ROLES.length, 'stations-roles'));
  ROLES.forEach((key, i) => { k.mats[key] = k.roles; k.role[key] = i; });
  const R = k.roles.userData.roles;
  R.rm[k.role.accent].set(0.72, 0);
  R.unlit[k.role.glow] = 1;
  const tmp = new THREE.Color();
  // once a frame (from the first model mesh drawn): follow the themed materials, which applyTheme() recolours
  k.sync = () => {
    const f = s.renderer ? s.renderer.info.render.frame : 0;
    if (k.frame === f) return;
    k.frame = f;
    for (const key of THEMED) {
      const src = s.tm(key), textured = key === 'wood';
      tmp.copy(src.color);
      if (!textured && src.map && src.userData.boost) tmp.multiplyScalar(1 / src.userData.boost);
      if (!textured) { const i = k.role[key]; R.col[i].copy(tmp); R.rm[i].set(src.roughness, src.metalness); continue; }
      const m = k.mats.wood;
      if (!m.color.equals(tmp)) m.color.copy(tmp);
      m.roughness = src.roughness; m.metalness = src.metalness;
      if (src.map !== m.map || src.roughnessMap !== m.roughnessMap) {
        m.map = src.map; m.roughnessMap = src.roughnessMap;
        m.needsUpdate = true;
      }
    }
  };
  k.sync();
  kits.set(s, k);
  return k;
}

// Take a node out of the loaded file for this scene: a deep clone with role materials, shadows set, every mesh
// checking the theme before it draws (cheap: a string compare).
function takeNode(s, gltf, name, { dyn = false } = {}) {
  const src = gltf.scene.getObjectByName(name);
  if (!src) return null;
  const k = kitOf(s);
  const node = src.clone(true);
  node.traverse((o) => {
    if (!o.isMesh) return;
    const role = o.material && o.material.name;
    if (k.mats[role]) o.material = k.mats[role];
    if (k.role[role] != null) withRole(o.geometry, k.role[role]);
    o.castShadow = !dyn;
    o.receiveShadow = true;
    o.onBeforeRender = k.sync;
    if (dyn) o.userData.dyn = true;
  });
  node.updateMatrixWorld(true);
  return node;
}
// The role index in uv.x (the role material's geometry samples no texture). Geometry is shared by every copy of a
// node, and one geometry always has one role, so writing it once is enough.
function withRole(g, ri) {
  if (g.userData.role === ri) return;
  const n = g.attributes.position.count, uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) uv[i * 2] = ri;
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.userData.role = ri;
}
const meshIn = (node) => { let m = null; node.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; };
function swapIn(s, gltf, fb, names, opts) {
  const parts = {};
  for (const n of names) { const node = takeNode(s, gltf, n, opts && opts[n]); if (!node) return null; parts[n] = node; }
  return parts;
}
function done(s, fb) {
  if (fb && fb.parent) fb.parent.remove(fb);
  s.shadowDirty = Math.max(s.shadowDirty || 0, 3);
}

// Polish round 1 (WS4): the five rooms' static models (nodes engine, radio, switch, assembly, dock) are drawn as one
// mesh per role material for the whole floor instead of five or six meshes a room. Each room hands its static node
// over once it has swapped in; once the world is up (after every room's swap from the same load) all waiting nodes are
// baked into world space and merged by material. Vertex colours carry the tint and baked shade, so nothing changes
// on screen. Animated parts (flywheel, pistons, dish, cables, arms, parcels, truck, screens) are never handed over.
// The floor is built in slices, so the rooms are no longer all swapped within one microtask: the merge waits for
// scene.worldUp (scene3d.js buildWorld), or it came out as two to five meshes of each kind, by chance.
const roomsUp = (s) => s.worldUp || Promise.resolve();
const pendingMerge = new WeakMap();
function mergeLater(s, node) {
  let list = pendingMerge.get(s);
  if (!list) {
    list = [];
    pendingMerge.set(s, list);
    roomsUp(s).then(() => { pendingMerge.delete(s); mergeNodes(s, list); });
  }
  list.push(node);
}
// Float copy of a (possibly quantized) geometry with `matrix` baked in; colours trimmed to rgb, indexed.
function bakeGeometry(src, matrix) {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const size = name === 'color' ? 3 : a.itemSize, arr = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < size; j++) arr[i * size + j] = a.getComponent(i, j);
    g.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  const n = src.attributes.position.count;
  g.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i));
  g.applyMatrix4(matrix);
  return g;
}
function mergeNodes(s, nodes) {
  const world = s.world;
  if (!world) return;
  world.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(world.matrixWorld).invert();
  const groups = new Map();
  for (const node of nodes) {
    if (!node.parent) continue; // the floor was rebuilt meanwhile
    node.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.userData.dyn || Array.isArray(o.material)) return;
      const sig = Object.keys(o.geometry.attributes).sort().map((k) => k + (k === 'color' ? 3 : o.geometry.attributes[k].itemSize)).join();
      const key = o.material.uuid + (o.castShadow ? 'c' : '-') + (o.receiveShadow ? 'r' : '-') + sig;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    });
  }
  const out = new THREE.Group();
  out.name = 'stations-merged';
  const rel = new THREE.Matrix4();
  for (const list of groups.values()) {
    const parts = list.map((m) => bakeGeometry(m.geometry, rel.multiplyMatrices(inv, m.matrixWorld)));
    let nv = 0, ni = 0;
    for (const g of parts) { nv += g.attributes.position.count; ni += g.index.count; }
    const geo = new THREE.BufferGeometry();
    for (const name of Object.keys(parts[0].attributes)) {
      const size = parts[0].attributes[name].itemSize, arr = new Float32Array(nv * size);
      let o = 0;
      for (const g of parts) { arr.set(g.attributes[name].array, o * size); o += g.attributes.position.count; }
      geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    let io = 0, vo = 0;
    for (const g of parts) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io + i] = a[i] + vo; io += a.length; vo += g.attributes.position.count; g.dispose(); }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const first = list[0], mesh = new THREE.Mesh(geo, first.material);
    mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow; mesh.renderOrder = first.renderOrder;
    mesh.onBeforeRender = first.onBeforeRender;
    out.add(mesh);
    for (const m of list) m.parent.remove(m);
  }
  world.add(out);
  s.shadowDirty = Math.max(s.shadowDirty || 0, 3);
}

// Polish round 3 (WS4): every moving part in a role material (flywheel, pistons, dish, cables, arm links, belt
// parcels, the truck and its crates) draws as ONE skinned mesh for the whole floor: each part's mesh is baked into
// it with all its vertices on one bone, and that bone sits where the mesh sat in the node tree. The nodes stay the
// animation handles (scene3d.js turns, moves and hides them exactly as before); a bone of a hidden node (or one under
// a hidden node) scales to zero. Meshes in their own materials (tips, beacon, screens, livery, the truck's blob) stay
// as they are. Like mergeLater, the rooms that load together are gathered until the world is up.
const pendingSkin = new WeakMap();
function skinLater(s, nodes) {
  let list = pendingSkin.get(s);
  if (!list) {
    list = [];
    pendingSkin.set(s, list);
    roomsUp(s).then(() => { pendingSkin.delete(s); skinNodes(s, list); });
  }
  list.push(...nodes);
}
class PartBone extends THREE.Bone {
  constructor(base) { super(); this.base = base; }
  updateMatrixWorld(force) {
    let vis = true;
    for (let q = this.parent; q; q = q.parent) if (!q.visible) { vis = false; break; }
    if (vis) this.scale.copy(this.base); else this.scale.setScalar(0);
    super.updateMatrixWorld(force);
  }
}
function skinNodes(s, nodes) {
  const world = s.world, k = kitOf(s);
  if (!world) return;
  const meshes = [];
  for (const node of nodes) {
    if (!node.parent) continue; // the floor was rebuilt meanwhile
    node.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.material === k.roles) meshes.push(o); });
  }
  if (!meshes.length) return;
  const sk = new THREE.SkinnedMesh(new THREE.BufferGeometry(), k.roles);
  sk.name = 'stations-moving';
  world.add(sk);
  world.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(sk.matrixWorld).invert(), rel = new THREE.Matrix4();
  // each part's rest pose comes from its mesh, not its bone: a part that is hidden now (a crate not loaded yet) has a
  // bone of scale 0, and with that as its rest pose it could never be seen again
  const bones = [], rest = [], parts = [];
  for (const m of meshes) {
    const b = new PartBone(m.scale.clone());
    b.position.copy(m.position); b.quaternion.copy(m.quaternion); b.scale.copy(m.scale);
    m.parent.add(b);
    b.updateMatrixWorld(true);
    parts.push(bakeGeometry(m.geometry, rel.multiplyMatrices(inv, m.matrixWorld)));
    bones.push(b);
    rest.push(m.matrixWorld.clone().invert());
    m.parent.remove(m);
  }
  let nv = 0, ni = 0;
  for (const g of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const geo = sk.geometry, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), uv = new Float32Array(nv * 2);
  const si = new Float32Array(nv * 4) /* floats: see merge() in axo3d.js */, sw = new Float32Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  parts.forEach((g, bi) => {
    const a = g.attributes, n = a.position.count;
    pos.set(a.position.array, vo * 3); nor.set(a.normal.array, vo * 3); uv.set(a.uv.array, vo * 2);
    if (a.color) col.set(a.color.array, vo * 3); else col.fill(1, vo * 3, (vo + n) * 3);
    for (let i = 0; i < n; i++) { si[(vo + i) * 4] = bi; sw[(vo + i) * 4] = 1; }
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i++) idx[io + i] = ix[i] + vo;
    vo += n; io += ix.length;
    g.dispose();
  });
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  sk.bind(new THREE.Skeleton(bones, rest), sk.matrixWorld);
  sk.castShadow = false; sk.receiveShadow = true;
  sk.frustumCulled = false; // parts move about the whole floor; the bind-pose sphere would go stale
  sk.userData.dyn = true;
  sk.onBeforeRender = k.sync;
  s.stationsSkin = sk;
}

// =====================================================================================================
// ENGINE ROOM: boiler with riveted bands, four pumping pistons, a pipe manifold, gauges and a spoked flywheel;
// three server cabinets with LED doors; two terminals on little consoles.
// =====================================================================================================
const LED_CABS = [1624, 1670, 1716];
export function buildEngine(s) {
  const r = ROOMS.engine;
  const live = group(s, 'engine-live');
  // LEDs on the cabinet doors (one instanced draw; the scene blinks them)
  const leds = [];
  for (const cx of LED_CABS) for (let j = 0; j < 8; j++) for (let k = 0; k < 3; k++) leds.push([X(cx) + (k - 1) * 0.07, 0.29 + j * 0.075, Z(760) + 0.226]);
  s.leds = new THREE.InstancedMesh(G.bead, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 1 }), leds.length);
  const o = new THREE.Object3D();
  leds.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.scale.set(0.013, 0.013, 0.006); o.updateMatrix(); s.leds.setMatrixAt(i, o.matrix); s.leds.setColorAt(i, new THREE.Color('#123322')); });
  live.add(s.leds);
  s.ledCount = leds.length;
  s.engineScreens = [0, 1].map((i) => new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#7fe0b0', emissiveIntensity: 0.4, emissiveMap: termTex(1315 + i * 371), roughness: 0.35 }));

  // stand-in
  const fb = group(s, 'engine-fallback');
  boxAt(fb, mat('#5f7d72'), 1.5, 0.55, 0.7, X(r.x + 97), 0.05, Z(r.y + 60));
  s.pistons = [];
  for (let i = 0; i < 4; i++) {
    const p = put(fb, G.cyl, mat('#c7cbe0', { metal: 0.6, rough: 0.35 }), X(r.x + 46 + i * 36), 0.74, Z(r.y + 60), [0.06, 0.24, 0.06]);
    p.userData.dyn = true;
    s.pistons.push(p);
  }
  s.flywheel = put(fb, G.cyl, mat('#34314a'), X(r.x + 180), 0.38, Z(r.y + 60), [0.3, 0.08, 0.3]);
  s.flywheel.rotation.z = Math.PI / 2;
  for (const cx of LED_CABS) boxAt(fb, s.tm('furniture'), 0.4, 1.05, 0.4, X(cx), 0.05, Z(760));
  [1345, 1716].forEach((x, i) => {
    boxAt(fb, s.tm('furnitureHi'), 0.5, 0.42, 0.28, X(x), 0.05, Z(838));
    const sc = put(fb, G.box, s.engineScreens[i], X(x), 0.6, Z(826), [0.4, 0.24, 0.02], { rx: -0.3 });
    sc.castShadow = false;
  });

  loadModels().then((gltf) => {
    if (!gltf) return;
    const names = ['engine', 'engine_flywheel', 'engine_screens', 'engine_piston_0', 'engine_piston_1', 'engine_piston_2', 'engine_piston_3'];
    const dyn = { engine_flywheel: { dyn: true }, engine_piston_0: { dyn: true }, engine_piston_1: { dyn: true }, engine_piston_2: { dyn: true }, engine_piston_3: { dyn: true } };
    const P = swapIn(s, gltf, fb, names, dyn);
    if (!P) return;
    const g = group(s, 'engine-models');
    for (const n of names) g.add(P[n]);
    // both terminal screens are one mesh with one material
    const scr = meshIn(P.engine_screens);
    scr.material = s.engineScreens[0]; scr.castShadow = false;
    s.engineScreens.length = 1;
    P.engine_flywheel.rotation.x = s.flywheel.rotation.x;
    s.flywheel = P.engine_flywheel;
    s.pistons.splice(0, s.pistons.length, ...[0, 1, 2, 3].map((i) => P['engine_piston_' + i]));
    skinLater(s, [P.engine_flywheel, ...s.pistons]);
    mergeLater(s, P.engine);
    done(s, fb);
  });
}

function termTex(seed) {
  return canvasTex(128, 80, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.font = '10px monospace';
    const rnd = mulberry(seed);
    for (let y = 12; y < h; y += 11) g.fillText('$ ' + Array.from({ length: 4 + rnd() * 10 }, () => 'abcdefgnpx01/_-'[(rnd() * 15) | 0]).join(''), 4, y);
  });
}
function waveTex() {
  return canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 1;
    for (let x = 0; x < w; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath();
    for (let x = 0; x < w; x++) g.lineTo(x, h / 2 + Math.sin(x * 0.18) * 14 * Math.sin(x * 0.03));
    g.stroke();
  });
}

// =====================================================================================================
// RADIO ROOM: a parabolic dish on a yoke that turns, feed horn on three struts, a lattice mast with a beacon, and
// four radio desks (radio set with a scope, dials and knobs, a desk mic, headphones).
// =====================================================================================================
// The radio waves as one mesh (polish round 4, WS2): three copies of the unit ring, each tagged by aRing, scaled and
// faded in the vertex shader from its handle (uWS / uWA), additive. Polish round 2's rule stays: they fade out at the
// Radio Room's inner walls (rect = x0, x1, z0, z1 in metres from the dish, kept a little in from the walls). The handles are
// plain objects with the old ring meshes' fields, so Scene3D.renderFloor drives them unchanged.
export function waveRings(rect) {
  const n = G.ring.attributes.position.count, idx = G.ring.index;
  const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 9), ring = new Float32Array(n * 3), ix = [];
  for (let k = 0; k < 3; k++) {
    pos.set(G.ring.attributes.position.array, k * n * 3);
    ring.fill(k, k * n, (k + 1) * n);
    for (let j = 0; j < idx.count; j++) ix.push(idx.getX(j) + k * n);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRing', new THREE.BufferAttribute(ring, 1));
  geo.setIndex(ix);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.7); // the largest ring (scale 2.6)
  const U = { uClip: { value: new THREE.Vector4(...rect) }, uWS: { value: [1, 1, 1] }, uWA: { value: [0, 0, 0] } };
  const m = new THREE.MeshBasicMaterial({ color: '#b59cff', transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true });
  m.userData.live = true; // the rings grow and fade in the shader
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float aRing; uniform float uWS[3]; uniform float uWA[3]; varying vec2 vClipP; varying float vWA;`).replace('#include <begin_vertex>', `#include <begin_vertex>
      int wi = int( aRing + 0.5 );
      float ws = wi == 0 ? uWS[0] : wi == 1 ? uWS[1] : uWS[2];
      vWA = wi == 0 ? uWA[0] : wi == 1 ? uWA[1] : uWA[2];
      transformed.xz *= ws;
      vClipP = transformed.xz * length( modelMatrix[ 0 ].xyz );`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vClipP; varying float vWA; uniform vec4 uClip;`).replace('#include <opaque_fragment>', `
      diffuseColor.a *= vWA * smoothstep( 0.0, 0.25, min( min( vClipP.x - uClip.x, uClip.y - vClipP.x ), min( vClipP.y - uClip.z, uClip.w - vClipP.y ) ) );
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'waveRings';
  const mesh = new THREE.Mesh(geo, m);
  mesh.userData.dyn = true;
  mesh.visible = false;
  const sync = () => {
    let any = false;
    handles.forEach((h, i) => { const on = h.on && h.material.opacity > 0; U.uWS.value[i] = h.scale.x; U.uWA.value[i] = on ? h.material.opacity : 0; any = any || on; });
    mesh.visible = any;
    mesh.position.y = handles[0].position.y;
  };
  const handles = [0, 1, 2].map(() => {
    const h = { scale: new THREE.Vector3(1, 1, 1), position: new THREE.Vector3(0, 0.95, 0), material: { opacity: 0 }, on: false };
    Object.defineProperty(h, 'visible', { get: () => h.on, set: (v) => { h.on = !!v; sync(); } });
    return h;
  });
  mesh.userData.handles = handles;
  return mesh;
}
export function buildRadio(s) {
  const r = ROOMS.antenna;
  const cx = X(r.x + r.w / 2), cz = Z(r.y + 105);
  const live = group(s, 'radio-live');
  s.radioScreens = [0, 1, 2, 3].map(() => new THREE.MeshStandardMaterial({ color: '#0b0d16', emissive: '#b59cff', emissiveIntensity: 0.4, emissiveMap: waveTex(), roughness: 0.35 }));
  // radio waves pulse out of the dish when busy
  // Polish round 4 (WS2, draw diet): the three rings are ONE mesh (one draw, was three). s.waves keeps the contract's
  // three handles (scale, material.opacity, visible, position.y), and the mesh reads them each frame (waveRings).
  const wm = waveRings([X(r.x + 30) - cx, X(r.x + r.w - 30) - cx, Z(r.y + 30) - cz, Z(r.y + r.h - 34) - cz]);
  wm.position.set(cx, 0.95, cz);
  live.add(wm);
  s.waves = wm.userData.handles;

  // stand-in
  const fb = group(s, 'radio-fallback');
  cylAt(fb, s.tm('furnitureHi'), 0.3, 0.12, cx, 0.05, cz);
  cylAt(fb, s.tm('metal'), 0.06, 0.5, cx, 0.17, cz);
  const dish = new THREE.Group();
  dish.position.set(cx, 0.72, cz);
  const bowl = put(dish, new THREE.SphereGeometry(0.38, 24, 10, 0, TAU, 0, 1.0), new THREE.MeshStandardMaterial({ color: '#e8e4ef', roughness: 0.6, side: THREE.DoubleSide }), 0, 0, 0.12, null, { cast: false });
  bowl.rotation.x = Math.PI / 2 + 0.6;
  s.anim.dishTip = put(dish, G.ball, new THREE.MeshStandardMaterial({ color: '#c8b8ff', emissive: '#b59cff', emissiveIntensity: 2 }), 0, 0.27, -0.2, 0.035, { cast: false });
  fb.add(dish);
  s.anim.dish = dish;
  cylAt(fb, s.tm('metal'), 0.025, 1.9, X(1710), 0.05, Z(80));
  s.anim.mastLight = put(fb, G.ball, new THREE.MeshStandardMaterial({ color: '#ff7a6e', emissive: '#ff4a3a', emissiveIntensity: 2 }), X(1710), 2.0, Z(80), 0.045, { cast: false });
  [[1385, 93, 1], [1675, 93, 1], [1356, 301, -1], [1704, 301, -1]].forEach(([x, y, f], i) => {
    boxAt(fb, s.tm('furnitureHi'), 0.62, 0.4, 0.32, X(x), FL, Z(y));
    const sc = put(fb, G.box, s.radioScreens[i], X(x), 0.55, Z(y) - f * 0.08, [0.4, 0.2, 0.02], { cast: false });
    if (f < 0) sc.rotation.y = Math.PI;
  });

  loadModels().then((gltf) => {
    if (!gltf) return;
    const names = ['radio', 'radio_dish', 'radio_beacon', 'radio_screens'];
    const P = swapIn(s, gltf, fb, names, { radio_dish: { dyn: true }, radio_beacon: { dyn: true } });
    if (!P) return;
    const g = group(s, 'radio-models');
    for (const n of names) g.add(P[n]);
    // the four desk scopes are one mesh with one material
    const scr = meshIn(P.radio_screens);
    scr.material = s.radioScreens[0]; scr.castShadow = false;
    s.radioScreens.length = 1;
    const tip = meshIn(P.radio_dish.getObjectByName('radio_tip'));
    tip.material = new THREE.MeshStandardMaterial({ color: '#d9cfff', emissive: '#b59cff', emissiveIntensity: 2 });
    const beacon = meshIn(P.radio_beacon);
    beacon.material = new THREE.MeshStandardMaterial({ color: '#ff8a7e', emissive: '#ff4a3a', emissiveIntensity: 2 });
    P.radio_dish.rotation.y = s.anim.dish.rotation.y;
    s.anim.dish = P.radio_dish;
    s.anim.dishTip = tip;
    s.anim.mastLight = beacon;
    // the waves leave from the dish face
    for (const w of s.waves) w.position.y = 0.86; // (the ring mesh follows its handles' height)
    skinLater(s, [P.radio_dish]);
    mergeLater(s, P.radio);
    done(s, fb);
  });
}

// =====================================================================================================
// SWITCHBOARD: two wooden cord switchboards either side of the door (jack field, a lamp over every jack, keyshelf
// with plug rows and key levers), coiled patch cords hanging in colour, operator chairs.
// =====================================================================================================
const SW_RUNS = [[1124, 1190], [1330, 1396]];
export function buildSwitchboard(s) {
  const r = ROOMS.switchboard;
  const live = group(s, 'switch-live');
  const lamps = [];
  for (const [x0, x1] of SW_RUNS) {
    const cx = X((x0 + x1) / 2);
    for (let row = 0; row < 3; row++) for (let c = 0; c < 6; c++) lamps.push([cx + (c - 2.5) * 0.088, 0.53 + row * 0.105 + 0.045, Z(452) + 0.092]);
    for (let c = 0; c < 6; c++) lamps.push([cx + (c - 2.5) * 0.088, 0.91, Z(452) + 0.092]);
  }
  s.switchLamps = new THREE.InstancedMesh(G.bead, new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.9 }), lamps.length);
  const o = new THREE.Object3D();
  lamps.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.scale.set(0.013, 0.013, 0.008); o.updateMatrix(); s.switchLamps.setMatrixAt(i, o.matrix); s.switchLamps.setColorAt(i, new THREE.Color('#1a2a33')); });
  live.add(s.switchLamps);
  s.switchLampCount = lamps.length;

  // stand-in
  const fb = group(s, 'switch-fallback');
  s.cables = [];
  const cols = ['#d98fa8', '#d9b27a', '#86b9c7', '#93c4a8'];
  SW_RUNS.forEach(([x0, x1], ri) => {
    const cx = X((x0 + x1) / 2), len = (x1 - x0) * S;
    boxAt(fb, s.tm('wood'), len, 1.0, 0.16, cx, FL, Z(452));
    boxAt(fb, s.tm('wood'), len, 0.045, 0.27, cx, 0.42, Z(452) + 0.2);
    for (let c = 0; c < 2; c++) {
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0.01), new THREE.Vector3(0.1, -0.3, 0.1), new THREE.Vector3(0.2, -0.05 - c * 0.08, 0.1));
      const m = put(fb, new THREE.TubeGeometry(curve, 16, 0.006, 5), mat(cols[(ri * 2 + c) % 4]), cx - 0.2 + c * 0.15, 0.74, Z(452) + 0.09, null, { cast: false });
      m.userData.dyn = true;
      s.cables.push(m);
    }
  });
  for (const x of [1140, 1380]) { cylAt(fb, mat('#86b4c2'), 0.1, 0.05, X(x), 0.25, Z(494)); cylAt(fb, s.tm('metal'), 0.018, 0.2, X(x), FL, Z(494)); }

  loadModels().then((gltf) => {
    if (!gltf) return;
    const cables = [0, 1, 2, 3, 4, 5].map((i) => 'switch_cable_' + i);
    const names = ['switch', ...cables];
    const P = swapIn(s, gltf, fb, names, Object.fromEntries(cables.map((n) => [n, { dyn: true }])));
    if (!P) return;
    const g = group(s, 'switch-models');
    for (const n of names) g.add(P[n]);
    s.cables.splice(0, s.cables.length, ...cables.map((n) => P[n]));
    skinLater(s, s.cables);
    mergeLater(s, P.switch);
    done(s, fb);
  });
}

// =====================================================================================================
// ASSEMBLY LINE: two roller conveyors either side of the door with parcels riding them, two friendly robot arms,
// workbenches with a pegboard of tools, a vise and parts bins, a slatted parts crate.
// =====================================================================================================
export function buildAssembly(s) {
  const r = ROOMS.workbench;
  const beltY = r.y + 80;
  const door = doorOf('workbench'), back = door.y === r.y;
  s.beltRuns = back ? [[r.x + 35, door.x - 42], [door.x + 42, r.x + r.w - 35]].filter(([a, b]) => b - a > 80) : [[r.x + 35, r.x + r.w - 35]];

  // stand-in
  const fb = group(s, 'assembly-fallback');
  for (const [x0, x1] of s.beltRuns) {
    const cx = X((x0 + x1) / 2), len = (x1 - x0) * S;
    boxAt(fb, s.tm('metal'), len, 0.06, 0.5, cx, 0.36, Z(beltY));
    for (const lx of [x0 + 10, (x0 + x1) / 2, x1 - 10]) boxAt(fb, s.tm('furniture'), 0.05, 0.3, 0.45, X(lx), FL, Z(beltY));
  }
  s.beltBoxes = [];
  const boxM = mat('#c49a72');
  for (let i = 0; i < 6; i++) { const b = put(fb, G.box, boxM, X(r.x), 0.52, Z(beltY), [0.24, 0.2, 0.24], { cast: false }); b.userData.dyn = true; s.beltBoxes.push(b); }
  s.robotArms = [];
  for (const ax of [r.x + 170, r.x + 400]) {
    const base = new THREE.Group();
    base.position.set(X(ax), 0.05, Z(beltY - 45));
    put(base, G.cyl, mat('#d49a8c'), 0, 0.06, 0, [0.15, 0.12, 0.15]);
    const turn = new THREE.Group(); turn.position.y = 0.12; base.add(turn);
    const upper = new THREE.Group(); turn.add(upper);
    put(upper, G.box, mat('#ece5d8'), 0, 0.25, 0, [0.07, 0.5, 0.07], { cast: false });
    const elbow = new THREE.Group(); elbow.position.y = 0.5; upper.add(elbow);
    put(elbow, G.box, mat('#ece5d8'), 0, 0, 0.18, [0.06, 0.06, 0.36], { cast: false });
    const tip = put(elbow, G.ball, new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ff9a3c', emissiveIntensity: 0.3 }), 0, -0.005, 0.385, 0.03, { cast: false });
    fb.add(base);
    s.robotArms.push({ turn, upper, elbow, tip, phase: ax * 0.01 });
  }
  for (const [x, y] of [[750, 908], [1050, 908]]) boxAt(fb, s.tm('wood'), 1.2, 0.05, 0.36, X(x), 0.38, Z(y));
  boxAt(fb, s.tm('wood'), 0.6, 0.3, 0.2, X(900), FL, Z(994));

  loadModels().then((gltf) => {
    if (!gltf) return;
    const names = ['assembly', 'arm_0', 'arm_1', 'parcel_tpl'];
    const P = swapIn(s, gltf, fb, names, { arm_0: { dyn: true }, arm_1: { dyn: true }, parcel_tpl: { dyn: true } });
    if (!P) return;
    const g = group(s, 'assembly-models');
    g.add(P.assembly, P.arm_0, P.arm_1);
    // the arms keep their pose and phase; each tip gets its own glow
    s.robotArms = s.robotArms.map((old, i) => {
      const a = P['arm_' + i], q = (n) => a.getObjectByName('arm_' + i + '_' + n);
      const turn = q('turn'), upper = q('upper'), elbow = q('elbow');
      turn.rotation.copy(old.turn.rotation); upper.rotation.copy(old.upper.rotation); elbow.rotation.copy(old.elbow.rotation);
      const tip = meshIn(q('tip'));
      tip.material = new THREE.MeshStandardMaterial({ color: '#ffd27a', emissive: '#ff9a3c', emissiveIntensity: 0.3 });
      return { turn, upper, elbow, tip, phase: old.phase };
    });
    // parcels on the belts: clones of the template, bottom on the roller tops
    s.beltBoxes = s.beltBoxes.map((old, i) => {
      const b = i === 0 ? P.parcel_tpl : P.parcel_tpl.clone(true);
      b.position.set(old.position.x, 0.42, Z(beltY));
      b.rotation.y = (i % 3 - 1) * 0.08;
      b.visible = old.visible;
      b.traverse((m) => { if (m.isMesh) m.onBeforeRender = kitOf(s).sync; });
      g.add(b);
      return b;
    });
    skinLater(s, [P.arm_0, P.arm_1, ...s.beltBoxes]);
    mergeLater(s, P.assembly);
    done(s, fb);
  });
}

// =====================================================================================================
// SHIPPING DOCK: a hopper chute under the ship tube, a horizontal roller conveyor out through a ribbed roll-up door
// with a soft lit frame, a pallet of taped boxes, a loaded hand truck, dock bumpers, and the LOTLWORKS truck.
// =====================================================================================================
// The model comes with two boxes standing on the rollers; they go, for the parcels that ride there now (s.dockParcels)
// would pass through them. Cut from the shared source once; a second floor finds nothing left to cut.
function clearBelt(gltf) {
  const dock = gltf.scene.getObjectByName('dock'), v = new THREE.Vector3();
  if (!dock) return;
  dock.updateWorldMatrix(true, true);
  dock.traverse((m) => {
    if (!m.isMesh || !m.material || m.material.name !== 'accent' || !m.geometry.index) return;
    const pos = m.geometry.attributes.position, ix = m.geometry.index.array, keep = [];
    const onBelt = (i) => { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); return v.x > 7.5 && v.x < 8.25 && v.y > 0.39 && v.z > -0.02 && v.z < 0.22; };
    for (let i = 0; i < ix.length; i += 3) if (!(onBelt(ix[i]) && onBelt(ix[i + 1]) && onBelt(ix[i + 2]))) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    if (keep.length < ix.length) m.geometry.setIndex(keep);
  });
}
export function buildDock(s) {
  const r = ROOMS.dock;
  const liveryTex = canvasTex(512, 52, (g, w, h) => {
    g.fillStyle = '#ece5d8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#5f6896'; g.font = '700 34px Inter, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('LOTLWORKS', w / 2, h / 2 + 1);
    g.fillStyle = '#8d97c6'; for (const x of [70, w - 70]) { g.beginPath(); g.arc(x, h / 2, 7, 0, TAU); g.fill(); }
  });
  const livery = new THREE.MeshStandardMaterial({ map: liveryTex, roughness: 0.7 });

  // stand-in
  const fb = group(s, 'dock-fallback');
  boxAt(fb, s.tm('furnitureHi'), 0.34, 0.5, 0.36, X(1614), FL, Z(470));
  boxAt(fb, s.tm('furniture'), 1.35, 0.06, 0.34, X(1682), 0.34, Z(540));
  for (let i = 0; i < 16; i++) put(fb, G.cyl, s.tm('metal'), X(1622 + i * 8.2), 0.39, Z(540), [0.022, 0.32, 0.022], { rx: Math.PI / 2, cast: false });
  const crate = mat('#c49a72');
  for (const [x, y, n] of [[1523, 580, 3], [1583, 590, 2]]) for (let i = 0; i < n; i++) boxAt(fb, crate, 0.26, 0.2, 0.24, X(x), FL + i * 0.2, Z(y));
  const tr = new THREE.Group();
  const white = mat('#ece5d8'), cab = mat('#8d97c6');
  put(tr, G.box, white, 0.7, 0.32, 0, [1.4, 0.16, 0.8]);
  put(tr, G.box, cab, 1.62, 0.45, 0, [0.46, 0.5, 0.78]);
  for (const [x, z] of [[0.32, 0.36], [1.02, 0.36], [1.66, 0.36], [0.32, -0.36], [1.02, -0.36], [1.66, -0.36]]) put(tr, G.cyl, mat('#2e2c38'), x, 0.14, z, [0.14, 0.07, 0.14], { rx: Math.PI / 2 });
  s.truckCrates = [];
  for (let i = 0; i < 3; i++) { const c = put(tr, G.box, crate, 0.3 + i * 0.4, 0.45, 0, 0.26); c.visible = false; s.truckCrates.push(c); }
  tr.position.set(X(r.x + r.w + 8), 0, Z(533));
  fb.add(tr);
  s.truckG = tr;
  // parcels on their way out over the rollers (sim.parcels), and the lamp over the door that lights while one goes
  s.dockParcels = [0, 1, 2].map(() => { const g = new THREE.Group(); put(g, G.box, crate, 0, 0.12, 0, 0.24); g.visible = false; fb.add(g); return g; });
  const live = group(s, 'dock-live');
  s.dockLamp = put(live, G.ball, new THREE.MeshStandardMaterial({ color: '#8a744a', emissive: '#ffa63a', emissiveIntensity: 0, roughness: 0.4 }), X(1748), 1.31, Z(533), 0.06, { cast: false });
  s.dockLamp.userData.live = true;
  // the truck moves, so it gets a soft blob instead of a mapped shadow (kept across the swap)
  const blob = new THREE.Mesh(G.disc, new THREE.MeshBasicMaterial({ map: blobTex(), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false }));
  blob.scale.set(1.3, 1, 0.62); blob.position.set(0.98, 0.012, 0); blob.renderOrder = 1;
  tr.add(blob);

  loadModels().then((gltf) => {
    if (!gltf) return;
    clearBelt(gltf);
    const P = swapIn(s, gltf, fb, ['dock', 'dock_truck'], { dock_truck: { dyn: true } });
    if (!P) return;
    const g = group(s, 'dock-models');
    g.add(P.dock);
    const t = P.dock_truck;
    t.traverse((m) => { if (m.isMesh && m.material && m.material.name === 'livery') { m.material = livery; } });
    t.position.copy(s.truckG.position);
    t.visible = s.truckG.visible;
    t.add(blob);
    g.add(t);
    const crates = [0, 1, 2].map((i) => t.getObjectByName('truck_crate_' + i));
    crates.forEach((c, i) => { c.visible = s.truckCrates[i].visible; });
    s.truckG = t;
    s.truckCrates = crates;
    s.dockParcels = s.dockParcels.map((old) => {
      const p = new THREE.Group(), c = crates[0].clone(true);
      c.position.set(0, 0, 0); c.visible = true;
      p.add(c); p.visible = old.visible;
      g.add(p);
      return p;
    });
    skinLater(s, [t, ...s.dockParcels]);
    mergeLater(s, P.dock);
    done(s, fb);
  });
}

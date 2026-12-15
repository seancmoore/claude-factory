// The city around the factory: a New York style skyline with lit windows, a few landmark-style towers, water
// towers on the roofs, streets with lamps and yellow cabs, and a river in front. Everything outside the
// factory walls lives here so scene3d.js can stay about the factory itself.

import * as THREE from './vendor/three.module.js';
import { Skyline } from './skyline.js';

const TAU = Math.PI * 2;

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Facade texture (day look) + matching window-light texture (night glow), drawn from the same seed.
function facadeTextures() {
  const w = 256, h = 512, cols = 8, rows = 16;
  const day = document.createElement('canvas');
  const night = document.createElement('canvas');
  day.width = night.width = w; day.height = night.height = h;
  const d = day.getContext('2d'), n = night.getContext('2d');
  d.fillStyle = '#d3c4aa'; d.fillRect(0, 0, w, h);
  n.fillStyle = '#000'; n.fillRect(0, 0, w, h);
  const rnd = mulberry(1337);
  const cw = w / cols, rh = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw + cw * 0.18, y = r * rh + rh * 0.2, ww = cw * 0.64, hh = rh * 0.58;
      // day: dusk-blue glass in warm limestone, the odd pane catching the low sun
      const pane = rnd();
      d.fillStyle = '#b3a288'; d.fillRect(x - 2, y - 2, ww + 4, hh + 4);
      d.fillStyle = pane < 0.12 ? '#f6d99a' : pane < 0.55 ? '#5d7694' : '#6f88a6';
      d.fillRect(x, y, ww, hh);
      d.fillStyle = 'rgba(255,255,255,0.22)'; d.fillRect(x, y, ww, hh * 0.28);
      const lit = rnd();
      if (lit < 0.42) {
        const warm = rnd();
        n.fillStyle = warm < 0.7 ? `rgba(255,${200 + rnd() * 40 | 0},${120 + rnd() * 50 | 0},${0.65 + rnd() * 0.35})` : `rgba(${190 + rnd() * 40 | 0},${215 + rnd() * 30 | 0},255,${0.55 + rnd() * 0.35})`;
        n.fillRect(x, y, ww, hh);
      }
    }
    // a floor line between rows
    d.fillStyle = 'rgba(90,60,30,0.14)'; d.fillRect(0, r * rh, w, 2);
  }
  const mk = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t; };
  return { map: mk(day), glow: mk(night) };
}

// Merge many boxes into one geometry. Side-face UVs are scaled to the box size so windows keep a constant size.
// Each box: { x, y, z, w, h, d, ry }  (y = bottom)
function mergeBoxes(boxes, unitW = 2, unitH = 4) {
  const pos = [], nor = [], uv = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const proto = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const P = proto.attributes.position, N = proto.attributes.normal, U = proto.attributes.uv;
  for (const b of boxes) {
    e.set(0, b.ry || 0, 0);
    q.setFromEuler(e);
    m.compose(v.set(b.x, b.y + b.h / 2, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
    nm.getNormalMatrix(m);
    const off = b.uvOff || 0;
    for (let i = 0; i < P.count; i++) {
      const p = new THREE.Vector3(P.getX(i), P.getY(i), P.getZ(i)).applyMatrix4(m);
      pos.push(p.x, p.y, p.z);
      const nn = new THREE.Vector3(N.getX(i), N.getY(i), N.getZ(i)).applyMatrix3(nm).normalize();
      nor.push(nn.x, nn.y, nn.z);
      const face = Math.floor(i / 6); // px, nx, py, ny, pz, nz
      let u = U.getX(i), vv = U.getY(i);
      if (face === 2 || face === 3) { u = 0.005; vv = 0.005; } // roofs: plain facade colour
      else {
        const span = face < 2 ? b.d : b.w;
        u = u * Math.max(0.5, Math.round(span / unitW * 8) / 8) + off;
        vv = vv * (b.h / unitH) + off * 3.7;
      }
      uv.push(u, vv);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

// Merge small static parts into one vertex-coloured geometry (one draw call). Each part: [geometry, Matrix4, color].
function mergeTinted(parts) {
  let n = 0;
  const gs = parts.map(([geo, m, col]) => { const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(m); n += g.attributes.position.count; return [g, new THREE.Color(col)]; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of gs) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3);
    for (let i = 0; i < g.attributes.position.count; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const TM = (x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), new THREE.Vector3(sx, sy, sz));

// Long soft reflections of the lit far bank, drawn once: v = 1 is the far bank, streaks fade toward the viewer.
function reflectionTexture(seed, warm) {
  const w = 1024, h = 256;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const rnd = mulberry(seed);
  // a soft band of city glow hugging the far bank
  const band = g.createLinearGradient(0, 0, 0, h);
  band.addColorStop(0, 'rgba(255,196,128,0.34)'); band.addColorStop(0.3, 'rgba(255,170,120,0.1)'); band.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = band; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 46; i++) {
    const x = rnd() * w, sw = 3 + rnd() * 9, len = h * (0.45 + rnd() * 0.55), a = 0.25 + rnd() * 0.5;
    const col = rnd() < warm ? [255, 205 + (rnd() * 30 | 0), 130 + (rnd() * 50 | 0)] : [190, 215, 255];
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(0.5, `rgba(${col},${a * 0.45})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
        // a column of light broken into short horizontal dashes that scatter as they come toward the viewer
    for (let y = 0; y < len; y += 4) { const k = y / len; if (rnd() < k * 0.45) continue; const ww = sw * (0.7 + rnd() * 0.6 + k * 0.8); g.fillRect(x + (rnd() - 0.5) * (1.5 + k * 7) - ww / 2, y, ww, 2 + rnd() * 1.4); }
    if (x < 30) i--; // keep the seam clean
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export class City {
  // layout: { lots: [{ x0, x1, z0, z1, roadZ }], truckReach, streets: [{ x }], parks: [{ x0, x1, z0, z1 }] } in meters.
  // Each lot is one factory footprint; its truck drives east along z = roadZ, up to truckReach past the lot edge.
  // The ring road (where the cabs loop) goes around the whole block and stays east of every truck's turning point,
  // so no cab ever crosses a truck road. opts.roadMat is the themed asphalt for the truck roads.
  constructor(scene, layout, opts = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.lots = layout.lots;
    this.streets = layout.streets || [];
    this.parks = layout.parks || [];
    const L = this.lots;
    const b = (this.b = { x0: Math.min(...L.map((l) => l.x0)), x1: Math.max(...L.map((l) => l.x1)), z0: Math.min(...L.map((l) => l.z0)), z1: Math.max(...L.map((l) => l.z1)) });
    this.ring = { x0: b.x0 - 1.55, x1: b.x1 + (layout.truckReach || 0) + 0.7, z0: b.z0 - 1.55, z1: b.z1 + 1.55 };
    // every truck road runs from its dock wall to the east side of the ring
    this.roads = L.map((l) => ({ z: l.roadZ, xa: l.x1 - 0.35, xb: this.ring.x1 - 0.7 }));
    this.roadMat = opts.roadMat || new THREE.MeshStandardMaterial({ color: '#1c1f2b', roughness: 0.9 });
    this.time = 0;
    const tex = facadeTextures();
    this.facade = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.glow, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.85 });
    this.metal = new THREE.MeshStandardMaterial({ color: '#c9ced9', metalness: 0.75, roughness: 0.28 });
    this.roofMat = new THREE.MeshStandardMaterial({ color: '#3a3f4f', roughness: 0.95 });
    this.propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.bridgeX = this.ring.x0; // the west side of the ring road carries on over the river
    this.buildSky();
    this.buildStreets();
    this.buildParks();
    this.buildSkyline();
    this.buildRiver();
    this.buildCabs();
  }

  buildSky() {
    this.skyNight = this.gradient(['#05070f', '#0d1430', '#2a2650', '#5a3d5c']);
    this.skyDay = this.gradient(['#7fb2e6', '#a9cdef', '#dfe9f2', '#f4e7d4']);
    // the tall skyline is a painted backdrop all the way around (see skyline.js), wide enough for the whole block
    this.skyline = new Skyline(this.scene, { radius: 62, height: 40 });
  }
  gradient(stops) {
    const c = document.createElement('canvas');
    c.width = 4; c.height = 512;
    const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 512);
    stops.forEach((s, i) => gr.addColorStop(i / (stops.length - 1), s));
    g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // True when (x, z) lies on a truck road (with a margin): nothing is planted there.
  onRoad(x, z, margin = 1) { return this.roads.some((r) => x > r.xa - 0.2 && x < r.xb + margin && Math.abs(z - r.z) < margin); }

  buildStreets() {
    const ring = this.ring, o = new THREE.Object3D();
    // a sidewalk right around each factory
    this.sidewalk = new THREE.MeshStandardMaterial({ color: '#4a4f60', roughness: 0.95 });
    const sw = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.03, 1), this.sidewalk, this.lots.length);
    this.lots.forEach((l, i) => { o.position.set((l.x0 + l.x1) / 2, -0.03, (l.z0 + l.z1) / 2); o.scale.set(l.x1 - l.x0 + 1.4, 1, l.z1 - l.z0 + 1.4); o.updateMatrix(); sw.setMatrixAt(i, o.matrix); });
    o.scale.set(1, 1, 1);
    sw.receiveShadow = true;
    this.group.add(sw);
    // the truck roads: a strip of asphalt from each dock east to the ring road
    for (const r of this.roads) {
      const len = r.xb - r.xa, g = new THREE.BoxGeometry(len, 0.01, 1.5);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * 1.5);
      const m = new THREE.Mesh(g, this.roadMat);
      m.position.set((r.xa + r.xb) / 2, -0.01, r.z);
      m.receiveShadow = true;
      this.group.add(m);
    }
    // street lamps along each sidewalk (north, west and east sides), none where a truck drives
    const lamps = [];
    for (const l of this.lots) {
      for (let x = l.x0 - 0.4; x <= l.x1 + 0.4; x += 2.4) lamps.push([x, l.z0 - 0.55]);
      for (let z = l.z0 + 1.6; z <= l.z1 - 1.6; z += 2.4) { lamps.push([l.x0 - 0.55, z]); lamps.push([l.x1 + 0.55, z]); }
    }
    for (const p of this.parks) for (const [u, v] of [[0.25, 0.3], [0.75, 0.3], [0.25, 0.72], [0.75, 0.72]]) lamps.push([p.x0 + (p.x1 - p.x0) * u, p.z0 + (p.z1 - p.z0) * v, 0.03]);
    const lit = lamps.filter(([x, z]) => !this.onRoad(x, z));
    const poleG = new THREE.CylinderGeometry(0.025, 0.035, 1.1, 6);
    const headG = new THREE.SphereGeometry(0.075, 10, 8);
    this.poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#2b2f3c', roughness: 0.6 }), lit.length);
    this.heads = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd98a', emissiveIntensity: 1.5 }), lit.length);
    this.glows = new THREE.InstancedMesh(new THREE.CircleGeometry(0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffcf7a', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }), lit.length);
    lit.forEach(([x, z, gy = -0.005], i) => {
      o.position.set(x, 0.53, z); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      o.position.set(x, 1.1, z); o.updateMatrix(); this.heads.setMatrixAt(i, o.matrix);
      o.position.set(x, gy, z); o.updateMatrix(); this.glows.setMatrixAt(i, o.matrix);
    });
    this.group.add(this.poles, this.heads, this.glows);
    // lane markings: the ring road, the streets through the block, and the truck roads
    const dashes = [];
    for (let x = ring.x0; x < ring.x1; x += 0.8) { dashes.push([x, ring.z0, 0, -0.012]); dashes.push([x, ring.z1, 0, -0.012]); }
    for (let z = ring.z0; z < ring.z1; z += 0.8) { dashes.push([ring.x0, z, 1, -0.012]); if (!this.roads.some((r) => Math.abs(z - r.z) < 0.9)) dashes.push([ring.x1, z, 1, -0.012]); }
    for (const s of this.streets) for (let z = ring.z0 + 0.8; z < ring.z1 - 0.4; z += 0.8) if (!this.onRoad(s.x, z, 0.9)) dashes.push([s.x, z, 1, -0.012]);
    for (const r of this.roads) for (let x = r.xa + 0.8; x < r.xb - 0.3; x += 0.75) dashes.push([x, r.z, 0, -0.003]);
    const dm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.004, 0.05), new THREE.MeshStandardMaterial({ color: '#d9b25f', emissive: '#d9b25f', emissiveIntensity: 0.25 }), dashes.length);
    dashes.forEach(([x, z, r, y], i) => { o.position.set(x, y, z); o.rotation.set(0, r ? Math.PI / 2 : 0, 0); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); });
    o.rotation.set(0, 0, 0);
    this.lineMat = dm.material;
    this.group.add(dm);
    // crosswalk stripes at the corners
    const cw = [];
    for (const [cx, cz, rot] of [[ring.x0, ring.z0 + 0.9, 0], [ring.x1, ring.z0 + 0.9, 0], [ring.x0, ring.z1 - 0.9, 0], [ring.x1, ring.z1 - 0.9, 0]]) {
      for (let k = -3; k <= 3; k++) cw.push([cx + k * 0.16, cz, rot]);
    }
    const cm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.004, 0.5), new THREE.MeshStandardMaterial({ color: '#d8d6cf', roughness: 0.9 }), cw.length);
    cw.forEach(([x, z], i) => { o.position.set(x, -0.012, z); o.updateMatrix(); cm.setMatrixAt(i, o.matrix); });
    this.group.add(cm);
  }

  // Pocket parks on the empty corners of the block: lawn, a path, low trees, benches and a pond. One mesh.
  buildParks() {
    if (!this.parks.length) return;
    const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 10), ball = new THREE.SphereGeometry(1, 8, 6);
    const parts = [];
    this.parks.forEach((p, pi) => {
      const rnd = mulberry(90 + pi * 7);
      const w = p.x1 - p.x0, d = p.z1 - p.z0, cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
      parts.push([box, TM(cx, -0.005, cz, w, 0.05, d), '#6f7385']); // kerb
      parts.push([box, TM(cx, 0, cz, w - 0.3, 0.05, d - 0.3), '#4f8a5b']); // lawn
      parts.push([box, TM(cx, 0.004, cz, w - 0.3, 0.05, 0.7), '#cdbf9f']); // the long path
      parts.push([box, TM(cx, 0.004, cz, 0.7, 0.05, d - 0.3), '#cdbf9f']);
      // a round pond (or a paved circle) where the paths cross
      parts.push([cyl, TM(cx, 0.03, cz, 1.25, 0.02, 1.25), '#cdbf9f']);
      parts.push([cyl, TM(cx, 0.045, cz, 0.95, 0.03, 0.95), pi % 2 ? '#d9b25f' : '#5f8fc4']);
      if (pi % 2) parts.push([cyl, TM(cx, 0.2, cz, 0.16, 0.34, 0.16), '#8d8fa6'], [ball, TM(cx, 0.44, cz, 0.2, 0.12, 0.2), '#5f8fc4']);
      // benches along the long path
      for (const u of [-0.3, 0.3]) for (const s of [-1, 1]) {
        const bx = cx + u * w, bz = cz + s * 0.52;
        parts.push([box, TM(bx, 0.14, bz, 0.6, 0.04, 0.18), '#9a7450'], [box, TM(bx - 0.24, 0.07, bz, 0.04, 0.12, 0.16), '#3d4258'], [box, TM(bx + 0.24, 0.07, bz, 0.04, 0.12, 0.16), '#3d4258']);
      }
      // trees, kept off the paths and the pond
      let n = 0;
      for (let k = 0; k < 200 && n < 22; k++) {
        const x = p.x0 + 0.6 + rnd() * (w - 1.2), z = p.z0 + 0.6 + rnd() * (d - 1.2), s = 0.75 + rnd() * 0.5;
        if (Math.abs(z - cz) < 0.95 || Math.abs(x - cx) < 0.85 || Math.hypot(x - cx, z - cz) < 1.8) continue;
        parts.push([cyl, TM(x, 0.17, z, 0.045 * s, 0.3, 0.045 * s), '#6b4a34']);
        const green = ['#3f7d52', '#4c9160', '#5aa06a', '#3a7048'][(rnd() * 4) | 0];
        parts.push([ball, TM(x, 0.3 + 0.26 * s, z, 0.3 * s, 0.27 * s, 0.3 * s), green], [ball, TM(x + 0.08 * s, 0.3 + 0.5 * s, z - 0.05 * s, 0.2 * s, 0.19 * s, 0.2 * s), green]);
        n++;
      }
    });
    const m = new THREE.Mesh(mergeTinted(parts), this.propMat);
    m.receiveShadow = true;
    this.group.add(m);
  }

  buildSkyline() {
    const R = this.ring, rnd = mulberry(2026);
    // nothing is built inside the ring road (the infill east of the factories comes after), and the first row
    // in front stays clear of the cab lane
    const clear = { x0: R.x0 - 1.25, x1: R.x1 + 1.25, z0: R.z0 - 1.25, z1: R.z1 + 0.95 };
    const front = clear.z1 + 2.4; // a short row of brownstones in front, nothing taller
    const riverNear = clear.z0, riverFar = clear.z0 - 5.1; // the river behind the block: narrow enough that the lit far bank stays in frame
    this.river = { near: riverNear, far: riverFar };
    this.backZ = riverFar - 17;
    const midZ = (clear.z0 + clear.z1) / 2, rad = this.skyline.radius - 5;
    const boxes = [];
    const roofs = [];
    const tanks = [];
    const step = 2.3;
    const put = (x, z, w, d, h) => {
      const uvOff = rnd();
      boxes.push({ x, y: 0, z, w, h, d, uvOff });
      roofs.push([x, h, z, w, d]);
      if (rnd() < 0.3) tanks.push([x + (rnd() - 0.5) * w * 0.4, h, z + (rnd() - 0.5) * d * 0.4]);
    };
    for (let gz = this.backZ + 1; gz < front; gz += step) {
      for (let gx = -rad; gx <= rad; gx += step) {
        if (Math.hypot(gx, gz) > rad) continue; // stay inside the painted backdrop
        if (rnd() < 0.12) continue; // the odd gap reads as a side street or plaza
        // neighbours on the grid can be as close as step - 0.4 (the jitter below), so no box is wider than that
        const w = Math.min(1.3 + rnd() * 0.8, step - 0.45), d = Math.min(1.3 + rnd() * 0.8, step - 0.45);
        const x = gx + (rnd() - 0.5) * 0.4, z = gz + (rnd() - 0.5) * 0.4;
        if (x + w / 2 > clear.x0 && x - w / 2 < clear.x1 && z + d / 2 > clear.z0 && z - d / 2 < clear.z1) continue;
        if (z + d / 2 > riverFar && z - d / 2 < riverNear) continue; // the river
        if (z > clear.z1 && (x < clear.x0 - 16 || x > clear.x1 + 12)) continue;
        if (z < riverFar && Math.abs(x - this.bridgeX) < 1.5) continue; // the avenue that runs off the bridge
        const across = Math.max(0, riverFar - z); // distance past the far bank
        let h;
        if (z > clear.z1) h = 0.55 + rnd() * 0.5; // brownstones in front
        else if (z > riverNear) h = 0.9 + rnd() * (z > midZ ? 1.4 : 2.6); // flanking the block
        // the skyline across the river: a lower waterfront row, then towers that climb toward midtown
        else h = 1.3 + rnd() * 1.5 + across * 0.15 + (rnd() < 0.1 ? 0.8 : 0);
        put(x, z, w, d, Math.min(h, 3.6));
      }
    }
    // infill inside the ring, east of the factories: low blocks in the bands between the truck roads
    const ex0 = this.b.x1 + 1.3, ex1 = R.x1 - 0.75;
    const edges = [R.z0 + 0.6, ...this.roads.map((r) => r.z).sort((a, b) => a - b).flatMap((z) => [z - 1.3, z + 1.3]), R.z1 - 0.6];
    const cols = Math.floor((ex1 - ex0) / step);
    for (let k = 0; k < edges.length; k += 2) {
      const z0 = edges[k], z1 = edges[k + 1], rows = Math.floor((z1 - z0) / 2.1);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        if (rnd() < 0.1) continue;
        const cell = (z1 - z0) / rows, cw = (ex1 - ex0) / cols;
        const w = Math.min(cw - 0.3, 1.3 + rnd() * 0.8), d = Math.min(cell - 0.25, 1.3 + rnd() * 0.8);
        put(ex0 + (c + 0.5) * cw, z0 + (r + 0.5) * cell, w, d, z0 > midZ + 4 ? 0.6 + rnd() * 0.5 : 0.9 + rnd() * 1.3);
      }
    }
    const city = new THREE.Mesh(mergeBoxes(boxes), this.facade);
    this.group.add(city);
    // roof caps + parapets
    const o = new THREE.Object3D();
    const rm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.roofMat, roofs.length);
    roofs.forEach(([x, y, z, w, d], i) => { o.position.set(x, y + 0.03, z); o.scale.set(w * 1.02, 0.06, d * 1.02); o.updateMatrix(); rm.setMatrixAt(i, o.matrix); });
    this.group.add(rm);
    // wooden water towers: the most New York thing on a roof
    const wood = new THREE.MeshStandardMaterial({ color: '#7a5639', roughness: 0.9 });
    const legM = new THREE.MeshStandardMaterial({ color: '#2d2f38', roughness: 0.7 });
    const barrel = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.22, 0.42, 12), wood, tanks.length);
    const cap = new THREE.InstancedMesh(new THREE.ConeGeometry(0.24, 0.2, 12), wood, tanks.length);
    const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.03, 0.3, 0.03), legM, tanks.length * 4);
    tanks.forEach(([x, y, z], i) => {
      o.scale.set(1, 1, 1);
      o.position.set(x, y + 0.51, z); o.updateMatrix(); barrel.setMatrixAt(i, o.matrix);
      o.position.set(x, y + 0.82, z); o.updateMatrix(); cap.setMatrixAt(i, o.matrix);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b], k) => { o.position.set(x + a * 0.14, y + 0.15, z + b * 0.14); o.updateMatrix(); legs.setMatrixAt(i * 4 + k, o.matrix); });
    });
    this.group.add(barrel, cap, legs);
    // red aircraft lights on the tallest roofs
    const tall = roofs.filter((r) => r[1] > 11);
    this.beacons = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff4040' }), tall.length);
    tall.forEach(([x, y, z], i) => { o.position.set(x, y + 0.12, z); o.updateMatrix(); this.beacons.setMatrixAt(i, o.matrix); });
    this.group.add(this.beacons);
  }

  // Landmark-style towers (original low-poly takes, not replicas): a stepped art-deco spire, a terraced crown,
  // and a tall tapered glass tower.
  landmarks(boxes, roofs) {
    const add = (geo, mat, x, y, z, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; this.group.add(m); return m; };
    // 1. stepped art-deco tower with a mast
    {
      const x = -5, z = this.river.far - 9;
      const tiers = [[3.2, 12], [2.6, 3.6], [2.1, 2.6], [1.6, 1.9], [1.1, 1.2]];
      let y = 0;
      tiers.forEach(([s, h], i) => { boxes.push({ x, y, z, w: s, h, d: s * 0.9, uvOff: i * 0.21 }); roofs.push([x, y + h, z, s, s * 0.9]); y += h; });
      add(new THREE.CylinderGeometry(0.25, 0.4, 1.2, 8), this.metal, x, y + 0.6, z);
      add(new THREE.CylinderGeometry(0.04, 0.09, 3.2, 6), this.metal, x, y + 2.8, z);
      this.mastLight = add(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff5050' }), x, y + 4.45, z);
      this.spireGlow = add(new THREE.CylinderGeometry(0.42, 0.42, 1.25, 8, 1, true), new THREE.MeshBasicMaterial({ color: '#b59cff', transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), x, y + 0.6, z);
    }
    // 2. terraced steel crown
    {
      const x = 8, z = this.river.far - 5;
      boxes.push({ x, y: 0, z, w: 2.4, h: 14, d: 2.4, uvOff: 0.4 });
      roofs.push([x, 14, z, 2.4, 2.4]);
      let y = 14;
      for (let i = 0; i < 5; i++) {
        const r = 1.15 - i * 0.2;
        add(new THREE.CylinderGeometry(r * 0.8, r, 0.55, 4, 1), this.metal, x, y + 0.27, z, Math.PI / 4);
        // arched "windows" glowing on each terrace
        add(new THREE.TorusGeometry(r * 0.86, 0.025, 6, 4, Math.PI * 2), new THREE.MeshBasicMaterial({ color: '#fff0c0' }), x, y + 0.3, z, 0).rotation.x = Math.PI / 2;
        y += 0.55;
      }
      add(new THREE.ConeGeometry(0.18, 2.4, 6), this.metal, x, y + 1.2, z);
    }
    // 3. tall tapered glass tower
    {
      const x = -16, z = this.river.far - 12;
      const glass = new THREE.MeshStandardMaterial({ color: '#7f9dc4', metalness: 0.6, roughness: 0.15, emissive: '#22304f', emissiveIntensity: 0.6 });
      this.glass = glass;
      const t = add(new THREE.CylinderGeometry(0.9, 2.0, 24, 4, 1), glass, x, 12, z, Math.PI / 4);
      t.material.flatShading = true;
      add(new THREE.CylinderGeometry(0.03, 0.08, 5, 6), this.metal, x, 26.5, z);
      add(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }), x, 29, z);
    }
  }

  buildRiver() {
    const { near, far } = this.river;
    const mid = (near + far) / 2, width = near - far;
    // water: darker under the promenade, lifting toward the far bank
    const gc = document.createElement('canvas');
    gc.width = 4; gc.height = 128;
    const gg = gc.getContext('2d');
    const gr = gg.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, '#c9cfe0'); gr.addColorStop(1, '#8f97b4');
    gg.fillStyle = gr; gg.fillRect(0, 0, 4, 128);
    const gt = new THREE.CanvasTexture(gc);
    gt.colorSpace = THREE.SRGBColorSpace;
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#16233b', map: gt, roughness: 0.22, metalness: 0.4 });
    const wide = this.skyline.radius * 2;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(wide, width), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.006, mid); // just above the ground plane
    this.group.add(water);
    // two drifting layers of long reflections from the lit skyline
    this.reflections = [];
    for (let i = 0; i < 2; i++) {
      const tex = reflectionTexture(31 + i * 17, i ? 0.6 : 0.85);
      tex.repeat.set(i ? 3 : 4, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, width - 0.3), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, -0.004 + i * 0.001, mid);
      m.renderOrder = 1;
      this.group.add(m);
      this.reflections.push(m);
    }
    // promenade edges
    this.bankMat = new THREE.MeshStandardMaterial({ color: '#5b5f6e', roughness: 0.9 });
    for (const ez of [near + 0.15, far - 0.15]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.12, 0.35), this.bankMat);
      edge.position.set(0, -0.02, ez);
      this.group.add(edge);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.03, 0.03), this.metal);
    rail.position.set(0, 0.32, near + 0.05);
    this.group.add(rail);

    // a low tied-arch bridge on the west side and a little pier on the east: one vertex-coloured mesh
    const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 8);
    const stone = '#8d8fa6', dark = '#4a4d62', wood = '#9a7450', gold = '#d9b25f';
    const bx = this.bridgeX, span = width + 1.2, parts = [];
    parts.push([box, TM(bx, 0.3, mid, 1.15, 0.1, span), stone]);
    for (const s of [-1, 1]) {
      parts.push([box, TM(bx + s * 0.55, 0.42, mid, 0.05, 0.14, span), dark]);
      const arch = new THREE.TorusGeometry(width * 0.5, 0.045, 6, 28, Math.PI);
      parts.push([arch, TM(bx + s * 0.55, 0.34, mid, 1, 0.34, 1, Math.PI / 2), gold]);
      for (let k = -3; k <= 3; k++) { const u = k / 4, hz = Math.sqrt(1 - u * u) * width * 0.5 * 0.34; parts.push([box, TM(bx + s * 0.55, 0.34 + hz / 2, mid + u * width * 0.5, 0.02, hz, 0.02), dark]); }
    }
    for (const k of [-0.3, 0.3]) parts.push([box, TM(bx, 0.1, mid + k * width, 0.9, 0.4, 0.3), dark]);
    for (const ez of [near + 0.45, far - 0.45]) parts.push([box, TM(bx, 0.15, ez, 1.25, 0.32, 0.5), stone]);
    // pier
    const px = this.b.x1 - 3.4, plen = 1.7;
    parts.push([box, TM(px, 0.12, near - plen / 2, 0.7, 0.05, plen + 0.3), wood]);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) parts.push([cyl, TM(px + s * 0.3, 0.02, near - 0.25 - k * 0.68, 0.04, 0.42, 0.04), dark]);
    parts.push([cyl, TM(px, 0.45, near - plen, 0.018, 0.62, 0.018), dark]);
    this.group.add(new THREE.Mesh(mergeTinted(parts), this.propMat));
    // lamps on the bridge and the pier head
    const lampAt = [[px, 0.78, near - plen]];
    for (const s of [-1, 1]) for (const k of [-0.36, -0.12, 0.12, 0.36]) lampAt.push([bx + s * 0.55, 0.56, mid + k * width]);
    this.riverLamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd98a', emissiveIntensity: 1.8 }), lampAt.length);
    const o = new THREE.Object3D();
    lampAt.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); this.riverLamps.setMatrixAt(i, o.matrix); });
    this.group.add(this.riverLamps);

    // a little ferry crossing the river
    const ferry = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.22, 0.5), new THREE.MeshStandardMaterial({ color: '#e9e4d8', roughness: 0.6 }));
    hull.position.y = 0.06;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 0.4), new THREE.MeshStandardMaterial({ color: '#f2a33a', roughness: 0.5 }));
    deck.position.set(-0.1, 0.27, 0);
    const lights = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.42), new THREE.MeshBasicMaterial({ color: '#fff1c0' }));
    lights.position.set(-0.1, 0.3, 0);
    ferry.add(hull, deck, lights);
    ferry.position.set(-20, -0.05, mid + width * 0.2);
    this.group.add(ferry);
    this.ferry = ferry;
    // and a slow barge working the other way, stacked with crates
    const barge = new THREE.Group();
    const bparts = [[box, TM(0, 0.05, 0, 2.1, 0.2, 0.56), '#3d4258'], [box, TM(0, 0.17, 0, 2.0, 0.03, 0.5), '#6a6f88'], [box, TM(0.78, 0.33, 0, 0.36, 0.34, 0.4), '#e9e4d8'], [box, TM(0.78, 0.52, 0, 0.42, 0.04, 0.46), '#b8323f']];
    ['#c49a68', '#7fa0d8', '#d9b25f', '#c49a68', '#e08d6a'].forEach((c, i) => bparts.push([box, TM(-0.8 + i * 0.3, 0.3 + (i % 2) * 0.02, (i % 2 ? 0.08 : -0.06), 0.26, 0.24, 0.3), c]));
    barge.add(new THREE.Mesh(mergeTinted(bparts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })));
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.3), new THREE.MeshBasicMaterial({ color: '#ffe2a0' }));
    cabin.position.set(0.6, 0.36, 0);
    barge.add(cabin);
    barge.position.set(14, -0.05, mid - width * 0.22);
    this.group.add(barge);
    this.barge = barge;
    // shimmering light streaks on the water
    const n = 110;
    this.streaks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffd98a', transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }), n);
    const rnd = mulberry(77);
    this.streakData = [];
    for (let i = 0; i < n; i++) {
      const s = { x: -30 + rnd() * 60, z: far + 0.4 + rnd() * (width - 0.8), w: 0.3 + rnd() * 1.1, ph: rnd() * TAU };
      this.streakData.push(s);
      o.position.set(s.x, -0.002, s.z); o.scale.set(s.w, 1, 0.04); o.updateMatrix(); this.streaks.setMatrixAt(i, o.matrix);
    }
    this.streaks.renderOrder = 2;
    this.group.add(this.streaks);
  }

  buildCabs() {
    const r = this.ring;
    // a rectangular loop around the block, cabs drive clockwise in the outer lane. All the cabs are two instanced
    // meshes (bodies, lights). They keep their distance from the cab in front, so none drives through another.
    const lane = 0.28;
    const pts = [[r.x0 - lane, r.z0 - lane], [r.x1 + lane, r.z0 - lane], [r.x1 + lane, r.z1 + lane], [r.x0 - lane, r.z1 + lane]];
    this.loop = pts;
    this.loopLen = pts.reduce((L, p, i) => L + Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]), 0);
    const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 10);
    const body = [[box, TM(0, 0.14, 0, 0.58, 0.16, 0.28), '#f5c518'], [box, TM(-0.03, 0.27, 0, 0.3, 0.12, 0.24), '#1d1f27']];
    for (const [x, z] of [[0.18, 0.15], [-0.18, 0.15], [0.18, -0.15], [-0.18, -0.15]]) body.push([cyl, TM(x, 0.06, z, 0.06, 0.04, 0.06, 0, Math.PI / 2), '#1d1f27']);
    const lights = [[box, TM(-0.03, 0.35, 0, 0.1, 0.04, 0.12), '#fff3a0']];
    for (const z of [0.09, -0.09]) lights.push([box, TM(0.3, 0.15, z, 0.02, 0.04, 0.05), '#fff6d8'], [box, TM(-0.3, 0.15, z, 0.02, 0.04, 0.05), '#ff3b3b']);
    const n = 10;
    this.cabBodies = new THREE.InstancedMesh(mergeTinted(body), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), n);
    this.cabLights = new THREE.InstancedMesh(mergeTinted(lights), new THREE.MeshBasicMaterial({ vertexColors: true }), n);
    this.cabBodies.frustumCulled = this.cabLights.frustumCulled = false;
    this.group.add(this.cabBodies, this.cabLights);
    this.cabs = [];
    for (let i = 0; i < n; i++) this.cabs.push({ s: (i / n) * this.loopLen, ph: i * 2.1 });
    this.cabO = new THREE.Object3D();
  }

  pointOnLoop(s, out = [0, 0, 0]) {
    const p = this.loop;
    s = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= L) { const k = s / L; out[0] = a[0] + (b[0] - a[0]) * k; out[1] = a[1] + (b[1] - a[1]) * k; out[2] = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); return out; }
      s -= L;
    }
    out[0] = p[0][0]; out[1] = p[0][1]; out[2] = 0;
    return out;
  }

  setTheme(name) {
    const night = name === 'night';
    this.scene.background = night ? this.skyNight : this.skyDay;
    this.facade.emissiveIntensity = night ? 1.15 : 0;
    this.facade.color.set(night ? '#5a6075' : '#fff3e0');
    this.roofMat.color.set(night ? '#272b38' : '#b9a98c');
    this.sidewalk.color.set(night ? '#3a3f50' : '#cfc5b2');
    this.heads.material.emissiveIntensity = night ? 1.8 : 0.2;
    this.glows.visible = night;
    this.beacons.visible = night;
    this.skyline.setTheme(name);
    this.waterMat.color.set(night ? '#27365f' : '#8fb0cf');
    this.waterMat.roughness = night ? 0.22 : 0.35;
    this.streaks.material.color.set(night ? '#ffd98a' : '#fff4d6');
    this.reflections.forEach((m, i) => { m.material.color.set(night ? '#ffffff' : '#ffe9bd'); m.userData.base = night ? (i ? 0.55 : 0.85) : (i ? 0.2 : 0.3); });
    this.bankMat.color.set(night ? '#5b5f6e' : '#c9bfad');
    this.propMat.color.set(night ? '#8f93b0' : '#ffffff');
    this.riverLamps.material.emissiveIntensity = night ? 1.8 : 0.2;
    if (this.glass) this.glass.emissiveIntensity = night ? 0.6 : 0.05;
    this.lineMat.emissiveIntensity = night ? 0.25 : 0;
    this.night = night;
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    const C = this.cabs, o = this.cabO;
    for (let i = 0; i < C.length; i++) {
      const c = C[i];
      // each cab has its own easy pace, and slows to a stop rather than close on the cab ahead
      const gap = (C[(i + 1) % C.length].s - c.s + this.loopLen * 2) % this.loopLen;
      c.s += (1.3 + Math.sin(t * 0.13 + c.ph) * 0.3) * Math.max(0, Math.min(1, (gap - 1) / 0.8)) * dt;
      const [x, z, a] = this.pointOnLoop(c.s, this.loopPt || (this.loopPt = [0, 0, 0]));
      o.position.set(x, -0.02, z); o.rotation.y = a; o.updateMatrix();
      this.cabBodies.setMatrixAt(i, o.matrix); this.cabLights.setMatrixAt(i, o.matrix);
    }
    this.cabBodies.instanceMatrix.needsUpdate = this.cabLights.instanceMatrix.needsUpdate = true;
    if (this.night) {
      if (this.mastLight) this.mastLight.visible = Math.sin(t * 2.2) > 0;
      this.beacons.visible = Math.sin(t * 1.6) > -0.2;
      if (this.spireGlow) this.spireGlow.material.opacity = 0.25 + Math.sin(t * 0.8) * 0.1;
    }
    this.streaks.material.opacity = (this.night ? 0.26 : 0.16) + Math.sin(t * 1.7) * 0.08;
    // the reflections drift slowly against each other and breathe
    this.reflections.forEach((m, i) => { m.material.map.offset.x = (t * (i ? -0.004 : 0.0028)) % 1; m.material.opacity = m.userData.base * (0.86 + Math.sin(t * (0.9 + i * 0.5) + i * 2) * 0.14); });
    if (this.ferry) { this.ferry.position.x = -24 + ((t * 0.6) % 48); this.ferry.position.y = -0.05 + Math.sin(t * 1.5) * 0.015; }
    if (this.barge) { this.barge.position.x = 22 - ((t * 0.22 + 8) % 44); this.barge.position.y = -0.05 + Math.sin(t * 1.1 + 2) * 0.01; }
  }
}

// ---------- shells: the closed factory buildings on the lots that are not being looked into ----------
// A shell costs four draw calls (walls and roof, windows, status beacon, truck) and has no per-worker meshes.
// What goes on inside shows in its windows: more of them light up, and warmer, as the crew on that floor grows.
export const STATUS_COLORS = { free: '#5d6684', running: '#e2bd6a', waiting: '#8ee6a8', done: '#8fb3ff', failed: '#ff8a80' };
const STATUS_RGB = Object.fromEntries(Object.entries(STATUS_COLORS).map(([k, c]) => [k, new THREE.Color(c)])); // parsed once, copied per frame
const SHELL_H = 1.5; // wall height above the plinth
let shellGeo = null;

function shellGeometry(d) {
  if (shellGeo) return shellGeo;
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
  const hw = d.w / 2, hd = d.d / 2, y0 = 0.035, top = y0 + SHELL_H;
  const brick = '#a9664f', brickDk = '#8d5341', stone = '#d8cbb0', dark = '#2b2f3c', gold = '#d9b25f', roof = '#646a80';
  const parts = [], wins = [];
  const P = (x, y, z, sx, sy, sz, c, geo = box) => parts.push([geo, TM(x, y, z, sx, sy, sz), c]);
  P(0, y0 / 2 - 0.02, 0, d.w + 0.54, y0 + 0.04, d.d + 0.54, '#77747f'); // plinth, the size of the open floor's base slab
  P(0, y0 + SHELL_H / 2, 0, d.w, SHELL_H, d.d, brick);
  P(0, y0 + 0.36, 0, d.w + 0.05, 0.05, d.d + 0.05, stone); // band course
  P(0, top - 0.02, 0, d.w + 0.14, 0.1, d.d + 0.14, stone); // cornice
  P(0, top + 0.09, 0, d.w, 0.14, d.d, brickDk); // parapet
  P(0, top + 0.165, 0, d.w - 0.3, 0.02, d.d - 0.3, roof);
  // corner piers
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P(sx * hw, y0 + SHELL_H / 2, sz * hd, 0.26, SHELL_H, 0.26, brickDk);
  // a window: glass quad just proud of the wall, with a dark frame cross in the wall mesh
  const win = (x, y, z, w, h, axis) => {
    const e = 0.012;
    if (axis === 'z') { const s = Math.sign(z); wins.push([[x - w / 2, y - h / 2, z + s * e], [x + w / 2, y - h / 2, z + s * e], [x + w / 2, y + h / 2, z + s * e], [x - w / 2, y + h / 2, z + s * e]]); P(x, y, z, 0.03, h, 0.05, dark); P(x, y, z, w, 0.03, 0.05, dark); P(x, y - h / 2 - 0.03, z, w + 0.1, 0.05, 0.09, stone); }
    else { const s = Math.sign(x); wins.push([[x + s * e, y - h / 2, z - w / 2], [x + s * e, y - h / 2, z + w / 2], [x + s * e, y + h / 2, z + w / 2], [x + s * e, y + h / 2, z - w / 2]]); P(x, y, z, 0.05, h, 0.03, dark); P(x, y, z, 0.05, 0.03, w, dark); P(x, y - h / 2 - 0.03, z, 0.09, 0.05, w + 0.1, stone); }
  };
  const wy = y0 + 0.9;
  for (let k = 0; k < 12; k++) for (const sz of [-1, 1]) win((k - 5.5) * 1.44, wy, sz * hd, 0.96, 0.62, 'z');
  for (const z of [-3.9, -2.5, 2.5, 3.9]) for (const sx of [-1, 1]) win(sx * hw, wy, z, 0.96, 0.62, 'x');
  // sawtooth skylights on the roof, glazed to the south
  for (const rz of [-2.6, 1.4]) for (let k = 0; k < 4; k++) {
    const x = (k - 1.5) * 4.1;
    P(x, top + 0.38, rz - 0.47, 3.36, 0.44, 0.08, '#6a6f86'); // the upright north side
    P(x, top + 0.2, rz, 3.36, 0.06, 1.0, dark);
    for (const sx of [-1, 1]) P(x + sx * 1.66, top + 0.3, rz - 0.2, 0.05, 0.26, 0.6, '#6a6f86');
    wins.push([[x - 1.62, top + 0.24, rz + 0.5], [x + 1.62, top + 0.24, rz + 0.5], [x + 1.62, top + 0.6, rz - 0.43], [x - 1.62, top + 0.6, rz - 0.43]]);
  }
  // roof plant: a brick stack, two vents and the mast that carries the status beacon
  P(hw - 1.5, top + 0.7, -hd + 1.3, 0.24, 1.1, 0.24, brickDk, cyl); P(hw - 1.5, top + 1.27, -hd + 1.3, 0.28, 0.06, 0.28, stone, cyl);
  for (const x of [-6.2, 6.6]) { P(x, top + 0.33, 3.9, 0.7, 0.32, 0.5, '#8a8fa8'); P(x, top + 0.51, 3.9, 0.2, 0.05, 0.2, dark, cyl); }
  const mast = [-hw + 1.0, top + 0.17, hd - 1.0];
  P(mast[0], mast[1] + 0.06, mast[2], 0.16, 0.12, 0.16, dark, cyl); P(mast[0], mast[1] + 0.45, mast[2], 0.03, 0.9, 0.03, '#8a8fa8', cyl);
  // roll-up dock door on the east wall, street door with an awning on the west wall
  const dz = (d.dock[0] + d.dock[1]) / 2, dw = d.dock[1] - d.dock[0];
  P(hw + 0.01, y0 + 0.52, dz, 0.05, 1.04, dw, '#4a5068');
  for (let i = 0; i < 5; i++) P(hw + 0.04, y0 + 0.14 + i * 0.2, dz, 0.02, 0.03, dw - 0.06, '#363b50');
  for (const z of d.dock) P(hw + 0.03, y0 + 0.55, z, 0.12, 1.1, 0.12, gold);
  P(hw + 0.03, y0 + 1.13, dz, 0.12, 0.14, dw + 0.12, gold);
  const lz = (d.door[0] + d.door[1]) / 2, lw = d.door[1] - d.door[0];
  P(-hw - 0.01, y0 + 0.6, lz, 0.05, 1.2, lw, '#27304c');
  for (const z of d.door) P(-hw - 0.03, y0 + 0.62, z, 0.1, 1.25, 0.1, gold);
  P(-hw - 0.03, y0 + 1.28, lz, 0.1, 0.1, lw + 0.1, gold);
  P(-hw - 0.2, y0 + 1.4, lz, 0.42, 0.05, lw + 0.5, '#b8323f');
  // window quads as plain triangles; each shell colours its own copy
  const pos = new Float32Array(wins.length * 18);
  wins.forEach((q, i) => [0, 1, 2, 0, 2, 3].forEach((v, k) => pos.set(q[v], i * 18 + k * 3)));
  const rnd = mulberry(4242);
  // the truck parked at the dock (same size and colours as the detailed one), origin at its tail
  const tp = [[box, TM(0.7, 0.48, 0, 1.4, 0.06, 0.78), '#ece7db'], [box, TM(0.7, 0.3, 0, 1.4, 0.32, 0.8), '#ece7db'], [box, TM(1.62, 0.42, 0, 0.44, 0.62, 0.8), gold], [box, TM(1.82, 0.56, 0, 0.06, 0.24, 0.66), '#0b0d16'], [box, TM(0.7, 0.3, 0.404, 1.0, 0.1, 0.01), '#b8902f']];
  for (const [x, z] of [[0.25, 0.4], [1.0, 0.4], [1.6, 0.4], [0.25, -0.4], [1.0, -0.4], [1.6, -0.4]]) tp.push([cyl, TM(x, 0.12, z, 0.13, 0.07, 0.13, 0, Math.PI / 2), '#22242e']);
  shellGeo = { body: mergeTinted(parts), winPos: new THREE.BufferAttribute(pos, 3), winCount: wins.length, order: wins.map(() => rnd()), shade: wins.map(() => 0.8 + rnd() * 0.3), truck: mergeTinted(tp), mast: [mast[0], mast[1] + 0.98, mast[2]], height: top + 0.6 };
  return shellGeo;
}

export class Shell {
  // dims (meters, relative to the lot centre): { w, d, dock: [z0, z1], door: [z0, z1], truckX, truckZ }
  constructor(parent, x, z, dims) {
    const g = shellGeometry(dims);
    this.g = g;
    this.dims = dims;
    this.height = g.height;
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    parent.add(this.group);
    // the lid is everything that lifts off and fades when this building is opened up
    this.lid = new THREE.Group();
    this.group.add(this.lid);
    this.bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, emissive: '#e2bd6a', emissiveIntensity: 0 });
    this.body = new THREE.Mesh(g.body, this.bodyMat);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', g.winPos);
    this.winCol = new THREE.BufferAttribute(new Float32Array(g.winCount * 18), 3);
    wg.setAttribute('color', this.winCol);
    this.winMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.windows = new THREE.Mesh(wg, this.winMat);
    this.beaconMat = new THREE.MeshBasicMaterial({ color: STATUS_COLORS.free });
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), this.beaconMat);
    this.beacon.position.set(g.mast[0], g.mast[1], g.mast[2]);
    this.lid.add(this.body, this.windows, this.beacon);
    this.truck = new THREE.Mesh(g.truck, Shell.truckMat || (Shell.truckMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })));
    this.truck.position.set(dims.truckX, 0, dims.truckZ);
    this.group.add(this.truck);
    this.night = true;
    this.status = 'free';
    this.lit = -1;
    this.open = 0;
    this.tmp = new THREE.Color(); this.tmp2 = new THREE.Color();
    this.setActivity(0, false);
  }

  setTheme(night) {
    this.night = night;
    this.bodyMat.color.set(night ? '#9d98b8' : '#ffffff');
    Shell.truckMat.color.set(night ? '#a9a6c0' : '#ffffff');
    this.lit = -1;
    this.setActivity(this.crew || 0, this.busy);
  }
  setStatus(status) { this.status = STATUS_COLORS[status] ? status : 'free'; }
  setHover(on) { this.bodyMat.emissiveIntensity = on ? 0.16 : 0; }

  // crew: workers on this floor; busy: a shift is running. Windows are relit only when the lit count changes.
  setActivity(crew, busy) {
    this.crew = crew; this.busy = busy;
    const g = this.g, frac = crew > 0 ? Math.min(1, 0.3 + crew * 0.07) : busy ? 0.2 : 0.07;
    const lit = Math.round(frac * g.winCount) * 100 + Math.min(12, crew);
    if (lit === this.lit) return;
    this.lit = lit;
    const warm = Math.min(1, crew / 10), a = this.winCol.array;
    for (let i = 0; i < g.winCount; i++) {
      const on = g.order[i] < frac, c = this.tmp;
      if (this.night) { if (on) c.set('#ffe9b8').lerp(this.tmp2.set('#ffa63d'), warm * (0.6 + g.order[i] * 0.4)).multiplyScalar(g.shade[i]); else c.set('#151b30'); }
      else if (on) c.set('#f6dfae').lerp(this.tmp2.set('#ffc46e'), warm * 0.6); else c.set(i % 3 ? '#6f88a6' : '#5d7694');
      for (let k = 0; k < 6; k++) { a[i * 18 + k * 3] = c.r; a[i * 18 + k * 3 + 1] = c.g; a[i * 18 + k * 3 + 2] = c.b; }
    }
    this.winCol.needsUpdate = true;
  }

  // open: 0 = closed building, 1 = lid gone (the open floor is shown in its place). truckX: meters driven east.
  update(t, open, truckX, showTruck) {
    if (open !== this.open) {
      this.open = open;
      const k = 1 - open, see = k > 0.01;
      this.lid.visible = see;
      this.lid.position.y = open * open * 1.1;
      for (const m of [this.bodyMat, this.winMat, this.beaconMat]) { m.opacity = k; const tr = k < 0.999; if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } }
    }
    this.truck.visible = showTruck;
    this.truck.position.x = this.dims.truckX + truckX;
    if (!this.lid.visible) return;
    // the windows breathe a little when there is a crew inside
    this.winMat.color.setScalar(this.crew > 0 ? 1 + Math.sin(t * 2.3 + this.group.position.x) * 0.06 : 1);
    const s = this.status, b = this.beaconMat.color.copy(STATUS_RGB[s]);
    const pulse = s === 'running' ? 0.75 + Math.sin(t * 4) * 0.35 : s === 'waiting' ? (Math.sin(t * 2.4) > 0 ? 1.15 : 0.45) : s === 'failed' ? 0.9 + Math.sin(t * 7) * 0.25 : s === 'done' ? 1 : 0.7;
    b.multiplyScalar(pulse);
    this.beacon.scale.setScalar(s === 'free' ? 0.7 : 1 + (pulse - 0.8) * 0.25);
  }
}

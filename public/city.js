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
  // bounds: the factory footprint in meters {x0, x1, z0, z1}; road: z of the truck road heading east.
  constructor(scene, bounds, opts = {}) {
    this.scene = scene;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.b = bounds;
    this.roadZ = opts.roadZ ?? 0;
    this.time = 0;
    const tex = facadeTextures();
    this.facade = new THREE.MeshStandardMaterial({ map: tex.map, emissiveMap: tex.glow, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.85 });
    this.metal = new THREE.MeshStandardMaterial({ color: '#c9ced9', metalness: 0.75, roughness: 0.28 });
    this.roofMat = new THREE.MeshStandardMaterial({ color: '#3a3f4f', roughness: 0.95 });
    this.bridgeX = bounds.x0 - 1.55; // the west side of the ring road carries on over the river
    this.buildSky();
    this.buildStreets();
    this.buildSkyline();
    this.buildRiver();
    this.buildCabs();
  }

  buildSky() {
    this.skyNight = this.gradient(['#05070f', '#0d1430', '#2a2650', '#5a3d5c']);
    this.skyDay = this.gradient(['#7fb2e6', '#a9cdef', '#dfe9f2', '#f4e7d4']);
    // the tall skyline is a painted backdrop all the way around (see skyline.js)
    this.skyline = new Skyline(this.scene);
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

  buildStreets() {
    const { x0, x1, z0, z1 } = this.b;
    // sidewalk ring right around the factory
    this.sidewalk = new THREE.MeshStandardMaterial({ color: '#4a4f60', roughness: 0.95 });
    const sw = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 1.4, 0.03, z1 - z0 + 1.4), this.sidewalk);
    sw.position.set((x0 + x1) / 2, -0.03, (z0 + z1) / 2);
    sw.receiveShadow = true;
    this.group.add(sw);
    // street lamps along the sidewalk
    const lamps = [];
    for (let x = x0 - 0.4; x <= x1 + 0.4; x += 2.4) { lamps.push([x, z0 - 0.55]); }
    for (let z = z0 + 1.6; z <= z1 - 1.6; z += 2.4) { lamps.push([x0 - 0.55, z]); if (Math.abs(z - this.roadZ) > 1) lamps.push([x1 + 0.55, z]); }
    const poleG = new THREE.CylinderGeometry(0.025, 0.035, 1.1, 6);
    const headG = new THREE.SphereGeometry(0.075, 10, 8);
    this.poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#2b2f3c', roughness: 0.6 }), lamps.length);
    this.heads = new THREE.InstancedMesh(headG, new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffd98a', emissiveIntensity: 1.5 }), lamps.length);
    this.glows = new THREE.InstancedMesh(new THREE.CircleGeometry(0.7, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffcf7a', transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending }), lamps.length);
    const o = new THREE.Object3D();
    lamps.forEach(([x, z], i) => {
      o.position.set(x, 0.53, z); o.updateMatrix(); this.poles.setMatrixAt(i, o.matrix);
      o.position.set(x, 1.1, z); o.updateMatrix(); this.heads.setMatrixAt(i, o.matrix);
      o.position.set(x, -0.005, z); o.updateMatrix(); this.glows.setMatrixAt(i, o.matrix);
    });
    this.group.add(this.poles, this.heads, this.glows);
    // lane markings on the ring road + the truck road east
    const dashes = [];
    const ring = { x0: x0 - 1.55, x1: x1 + 1.55, z0: z0 - 1.55, z1: z1 + 1.55 };
    this.ring = ring;
    for (let x = ring.x0; x < ring.x1; x += 0.8) { dashes.push([x, ring.z0, 0]); dashes.push([x, ring.z1, 0]); }
    for (let z = ring.z0; z < ring.z1; z += 0.8) { dashes.push([ring.x0, z, 1]); if (Math.abs(z - this.roadZ) > 0.9) dashes.push([ring.x1, z, 1]); }
    const dm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.004, 0.05), new THREE.MeshStandardMaterial({ color: '#d9b25f', emissive: '#d9b25f', emissiveIntensity: 0.25 }), dashes.length);
    dashes.forEach(([x, z, r], i) => { o.position.set(x, -0.012, z); o.rotation.set(0, r ? Math.PI / 2 : 0, 0); o.updateMatrix(); dm.setMatrixAt(i, o.matrix); });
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

  buildSkyline() {
    const { x0, x1, z0, z1 } = this.b;
    const rnd = mulberry(2026);
    const clearX0 = x0 - 2.8, clearX1 = x1 + 2.8, clearZ0 = z0 - 2.8;
    const front = z1 + 4.2; // a short row of brownstones in front, nothing taller
    const riverNear = z0 - 2.8, riverFar = z0 - 7.9; // the river behind the factory: narrow enough that the lit far bank stays in frame
    this.river = { near: riverNear, far: riverFar };
    this.backZ = riverFar - 7;
    const boxes = [];
    const roofs = [];
    const tanks = [];
    const occupied = (x, z, w, d) => x + w / 2 > clearX0 && x - w / 2 < clearX1 && z + d / 2 > clearZ0 && z - d / 2 < front;
    const step = 2.3;
    for (let gz = this.backZ + 1; gz < front; gz += step) {
      for (let gx = -44; gx <= 44; gx += step) {
        if (Math.hypot(gx, gz) > 47) continue; // stay inside the painted backdrop
        if (rnd() < 0.12) continue; // the odd gap reads as a side street or plaza
        const w = 1.3 + rnd() * 0.8, d = 1.3 + rnd() * 0.8;
        const x = gx + (rnd() - 0.5) * 0.4, z = gz + (rnd() - 0.5) * 0.4;
        if (occupied(x, z, w, d) && z - d / 2 < z1 + 1.8) continue;
        if (z + d / 2 > riverFar && z - d / 2 < riverNear) continue; // the river
        if (z > z1 + 1.8 && Math.abs(x) > 30) continue;
        if (x > x1 && Math.abs(z - this.roadZ) < 1.6) continue; // keep the truck road open
        if (z < riverFar && Math.abs(x - this.bridgeX) < 1.5) continue; // the avenue that runs off the bridge
        const across = Math.max(0, riverFar - z); // distance past the far bank
        let h;
        if (z > z1 + 1.8) h = 0.55 + rnd() * 0.5; // brownstones in front
        else if (z > riverNear) h = 0.9 + rnd() * (z > (z0 + z1) / 2 ? 1.4 : 2.6); // flanking the factory
        // the skyline across the river: a lower waterfront row, then towers that climb toward midtown
        else h = 1.3 + rnd() * 1.5 + across * 0.15 + (rnd() < 0.1 ? 0.8 : 0);
        h = Math.min(h, 3.6);
        const uvOff = rnd();
        // classic setbacks on taller buildings
        if (h > 7 && rnd() < 0.6) {
          const h1 = h * (0.55 + rnd() * 0.15);
          boxes.push({ x, y: 0, z, w, h: h1, d, uvOff });
          boxes.push({ x, y: h1, z, w: w * 0.72, h: h - h1, d: d * 0.72, uvOff: uvOff + 0.3 });
          roofs.push([x, h1, z, w, d], [x, h, z, w * 0.72, d * 0.72]);
        } else {
          boxes.push({ x, y: 0, z, w, h, d, uvOff });
          roofs.push([x, h, z, w, d]);
          if (h < 7 && rnd() < 0.3) tanks.push([x + (rnd() - 0.5) * w * 0.4, h, z + (rnd() - 0.5) * d * 0.4]);
        }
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
    const water = new THREE.Mesh(new THREE.PlaneGeometry(104, width), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.006, mid); // just above the ground plane
    this.group.add(water);
    // two drifting layers of long reflections from the lit skyline
    this.reflections = [];
    for (let i = 0; i < 2; i++) {
      const tex = reflectionTexture(31 + i * 17, i ? 0.6 : 0.85);
      tex.repeat.set(i ? 3 : 4, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(104, width - 0.3), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, -0.004 + i * 0.001, mid);
      m.renderOrder = 1;
      this.group.add(m);
      this.reflections.push(m);
    }
    // promenade edges
    this.bankMat = new THREE.MeshStandardMaterial({ color: '#5b5f6e', roughness: 0.9 });
    for (const ez of [near + 0.15, far - 0.15]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(104, 0.12, 0.35), this.bankMat);
      edge.position.set(0, -0.02, ez);
      this.group.add(edge);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(104, 0.03, 0.03), this.metal);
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
    this.propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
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
    // a rectangular loop around the block, cabs drive clockwise in the outer lane
    const lane = 0.28;
    const pts = [[r.x0 - lane, r.z0 - lane], [r.x1 + lane, r.z0 - lane], [r.x1 + lane, r.z1 + lane], [r.x0 - lane, r.z1 + lane]];
    this.loop = pts;
    this.loopLen = pts.reduce((L, p, i) => L + Math.hypot(pts[(i + 1) % 4][0] - p[0], pts[(i + 1) % 4][1] - p[1]), 0);
    const yellow = new THREE.MeshStandardMaterial({ color: '#f5c518', roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: '#1d1f27', roughness: 0.3 });
    const head = new THREE.MeshBasicMaterial({ color: '#fff6d8' });
    const tail = new THREE.MeshBasicMaterial({ color: '#ff3b3b' });
    this.cabs = [];
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.16, 0.28), yellow); body.position.y = 0.14;
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.24), dark); top.position.set(-0.03, 0.27, 0);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.12), new THREE.MeshBasicMaterial({ color: '#fff3a0' })); sign.position.set(-0.03, 0.35, 0);
      g.add(body, top, sign);
      for (const z of [0.09, -0.09]) {
        const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.05), head); h1.position.set(0.3, 0.15, z); g.add(h1);
        const t1 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.05), tail); t1.position.set(-0.3, 0.15, z); g.add(t1);
      }
      for (const [x, z] of [[0.18, 0.15], [-0.18, 0.15], [0.18, -0.15], [-0.18, -0.15]]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10), dark); w.rotation.x = Math.PI / 2; w.position.set(x, 0.06, z); g.add(w);
      }
      this.group.add(g);
      this.cabs.push({ g, s: (i / 7) * this.loopLen, v: 1.1 + (i % 3) * 0.25 });
    }
  }

  pointOnLoop(s) {
    const p = this.loop;
    s = ((s % this.loopLen) + this.loopLen) % this.loopLen;
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (s <= L) { const k = s / L; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(-(b[1] - a[1]), b[0] - a[0])]; }
      s -= L;
    }
    return [p[0][0], p[0][1], 0];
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
    for (const c of this.cabs) {
      c.s += c.v * dt;
      const [x, z, a] = this.pointOnLoop(c.s);
      c.g.position.set(x, -0.02, z);
      c.g.rotation.y = a;
    }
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

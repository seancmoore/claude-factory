// Crew portraits for the HTML panels: roster, log, panel headers, Hiring hall. Collectible-figure stickers of the 3D
// crew model (axo3d.js) on a soft disc in the worker's own pastel.
//
// One shared offscreen WebGLRenderer draws every portrait (never a renderer per canvas: browsers cap live WebGL
// contexts). Framing is chosen per size tier and fitted per look from the model's own vertices (head, gills, hat):
//   S  (under 40 css px: roster, feed, stacks)  a sticker. The head fills about 78 % of the disc, eyes at about 52 %
//      of the height, the gill crown inside the circle; the disc is a mask with a small overhang at the top, so the
//      hat (and gill tips) may break the circle by 2 to 3 px.
//   M  (40 to 80 px: templates, big cards)       head and the top of the overalls, turned about 15 degrees, the whole
//      crown in view, a soft contact shadow where the bust meets the disc.
//   L  (bare panel banner)                       the figure from the top of the hat to mid-belly, never cut at the face.
// Each look (morph, hat, face, suit, tier) is rendered in 3D once; every size, theme, status hole and sticker ring is
// then a cheap 2D finish of that render at devicePixelRatio 2, cached and blitted into each <canvas> showing it.
// Cache misses wait in a queue that renders within a small time budget per animation frame, so a busy roster never
// costs the floor a frame. The Hiring hall hero is a live mini turntable on the same renderer, paused while hidden.
// Without WebGL the 2D drawing in scene2d.js (drawAxoPreview) stands in.
//
// Never blank (polish round 1): a canvas is painted the moment it asks. The first-load looks (the waving Foreman, his
// M and S cards, the three sleeping ghosts) ship as pre-rendered stills in assets/ui/ (exact 3D renders of this file,
// made by a script in the local cf-tools folder through renderArt()), drawn at once and swapped for the live render
// when it lands. Any other look shows a disc in its own tint with a soft axolotl silhouette until its render is done.
// The queue renders on-screen canvases first (IntersectionObserver) with a larger minimum budget per frame, and
// prefetchPortraits() renders looks the page will need soon (the Hiring hall's crew) in the background.
// canvas.dataset.por says what is showing: 'ph' placeholder, 'preset' shipped still, 'live' the real render.
//
// CSS hooks (panels.css), read from the canvas's computed style when it is painted:
//   --av-pip: 1    cut a round hole at the lower right for the status pip (CSS paints the pip in that hole, so it can
//                  breathe); the hole leaves a 2 px gap ring of whatever is behind the canvas.
//   --av-ring: <colour>   a 2 px sticker outline round the whole silhouette (overlapping avatar stacks).
//   --ring         the 1 px inner ring of the disc (style.css token).

import * as THREE from './vendor/three.module.js';
import * as AXO from './axo3d.js';
import { morphOf, FRONT_DESK_LOOK } from './sim.js';
import { drawAxoPreview } from './scene2d.js';
import { breathe } from './slices.js';
import { whiten } from './programs.js';

const DPR = 2; // portraits are always drawn for a 2x screen; a 1x screen downsamples them crisply
const FACES = { working: 'focus', completed: 'happy', done: 'happy', failed: 'sad', error: 'sad', stopped: 'sad', interrupted: 'sad' };

// The expression a status shows: working = focus, done = happy, failed = sad, anything else (waiting) neutral.
export const portraitFace = (status) => FACES[status] || 'neutral';
// Done and failed carry a status pip on the frame.
export const portraitPip = (status) => (status === 'completed' || status === 'done' ? 'done' : FACES[status] === 'sad' ? 'failed' : '');

const theme = () => (document.documentElement.dataset.theme === 'day' ? 'day' : 'night');

// ---------- colour helpers ----------
const C1 = new THREE.Color(), C2 = new THREE.Color();
function mixHex(a, b, t) { C1.set(a); C2.set(b); return '#' + C1.lerp(C2, t).getHexString(); }
function desat(hex, k) { C1.set(hex); const h = {}; C1.getHSL(h); C1.setHSL(h.h, h.s * k, h.l); return '#' + C1.getHexString(); }
function hsl(hex) { C1.set(hex); const h = {}; C1.getHSL(h); return h; }
function hslHex(h, s, l) { C1.setHSL(h, s, l); return '#' + C1.getHexString(); }
// Panel header and hero card backdrop (app.js tintVars / paintHeroTint): the worker's body colour, desaturated and
// pushed toward the panel tone. Kept as it was: the hero card is the quality bar.
function discColors(morph, th) {
  const M = morphOf(morph), base = desat(M.ui || M.body, 0.5);
  return th === 'day'
    ? { hi: mixHex(base, '#f6f1ff', 0.5), mid: mixHex(base, '#c7c4d8', 0.6), lo: mixHex(base, '#a3a0bb', 0.66), edge: 'rgba(60,50,90,0.2)' }
    : { hi: mixHex(base, '#4b4e78', 0.62), mid: mixHex(base, '#272a45', 0.74), lo: mixHex(base, '#161828', 0.84), edge: 'rgba(0,0,0,0.4)' };
}
export function portraitTint(morph, th = theme()) { return discColors(morph, th); }

// The avatar disc: a soft radial in the morph's pastel. Night: a dusky mid tone of the hue (light enough to read as
// colour, dark enough that the pastel figure stands off it). Day: light and warm, pushed toward cream.
const DISC = new Map();
function discTint(morph, th) {
  const k = morph + '|' + th;
  if (DISC.has(k)) return DISC.get(k);
  const M = morphOf(morph), H = hsl(M.ui || M.body), body = hsl(M.body);
  const dark = body.l < 0.42; // melanoid: a dark figure wants a lighter disc
  const s = Math.min(0.5, H.s * 0.42 + 0.08);
  let T;
  if (th === 'day') {
    T = {
      hi: mixHex(hslHex(H.h, s + 0.24, 0.84), '#fff1dc', 0.18),
      mid: mixHex(hslHex(H.h, s + 0.2, 0.73), '#f4d3a8', 0.16),
      lo: mixHex(hslHex(H.h, s + 0.14, 0.6), '#d9ae80', 0.18),
      edge: 'rgba(110,80,40,0.22)', shadow: 'rgba(110,80,40,0.28)', hl: 'rgba(255,255,255,0.85)', occl: 'rgba(120,84,40,0.2)',
    };
  } else {
    const L = dark ? 0.68 : 0.46;
    T = {
      hi: mixHex(hslHex(H.h, s, L), '#5a5488', 0.22),
      mid: mixHex(hslHex(H.h, s * 0.9, L - 0.12), '#3a3566', 0.3),
      lo: mixHex(hslHex(H.h, s * 0.8, L - 0.24), '#211d3d', 0.42),
      edge: 'rgba(8,6,20,0.4)', shadow: 'rgba(4,2,14,0.45)', hl: 'rgba(255,255,255,0.34)', occl: 'rgba(10,6,26,0.3)',
    };
  }
  DISC.set(k, T);
  return T;
}

// ---------- the shared stage ----------
let ST = null;
const RIM_DEFAULT = '#ffc79a';
function stage() {
  const st = bareStage();
  if (!st.failed && !st.lit) { // the studio's light, made at the first use or ahead of it (openPortraits)
    st.lit = true;
    try { st.scene.environment = AXO.studioEnvironment(st.renderer, '#ffd9ae', '#aab3ec', st.pmrem); st.scene.environmentIntensity = 0.55; } catch { /* no env: lights alone */ }
  }
  return st;
}
function bareStage() {
  if (ST) return ST;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.debug.checkShaderErrors = /[?&]debug\b/.test(location.search); // see scene3d.js
  } catch { return (ST = { failed: true }); }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ST.lost = true; });
  renderer.domElement.addEventListener('webglcontextrestored', () => { ST.lost = false; regen(); });
  const scene = new THREE.Scene();
  // A soft key from the upper left, a sky fill, a warm rim from the back right (tinted per look) and a faint cool
  // kicker from the back left, so both edges of the head separate from the disc.
  const key = new THREE.DirectionalLight('#ffe6c8', 2.5); key.position.set(-1.7, 2.3, 1.7);
  const fill = new THREE.HemisphereLight('#e4e6ff', '#4b3f55', 0.8);
  const rim = new THREE.DirectionalLight(RIM_DEFAULT, 5.0); rim.position.set(1.8, 1.2, -1.9);
  const rim2 = new THREE.DirectionalLight('#9aa4e0', 1.6); rim2.position.set(-1.9, 0.9, -1.8);
  scene.add(key, fill, rim, rim2);
  const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  ST = { renderer, scene, camera, ortho, lights: { key, fill, rim, rim2 } };
  return ST;
}
// Make the renderer now, in two steps, while the graphics process is idle: what it answers at once then costs seconds
// behind the floor's shaders. The looks themselves still wait for releasePortraits().
export async function openPortraits() {
  await breathe();
  const st = bareStage();
  if (st.failed) return;
  fitBuffer(st, 32, 32);
  await breathe();
  if (st.lit) return;
  st.pmrem = new THREE.PMREMGenerator(st.renderer);
  await AXO.linkStudio(st.renderer, st.pmrem);
  stage();
  st.pmrem.dispose(); st.pmrem = null;
}
export function portraitsAvailable() { return !stage().failed; }

// Pose per tier: stickers face almost front on, cards turn about 15 degrees, the banner a little more.
const POSE = { S: { root: 0.2, head: -0.06, el: 6 }, M: { root: 0.34, head: -0.08, el: 10 }, L: { root: 0.4, head: -0.14, el: 11 } };

// A posed model for a spec. The Foreman wears his headset and suit.
function build(spec, tier = 'L') {
  const M = morphOf(spec.morph);
  const opts = spec.foreman ? { headset: true, vest: '#2b3150', accent: '#e2bd6a', tie: '#b8323f' } : { accent: M.ui };
  // The Secretary (spec.dress): her front-desk dress, as on the floor
  if (spec.dress && !spec.foreman) Object.assign(opts, { vest: FRONT_DESK_LOOK.vest, dress: FRONT_DESK_LOOK.dress });
  if (spec.pirate) opts.pirate = true; // the pirate's coat and hook, as on the floor
  const parts = AXO.buildAxo(spec.morph, spec.hat || 'hardhat', { ...opts, detail: 'high' });
  if (parts.blob) parts.blob.visible = false;
  if (parts.ring) parts.ring.visible = false;
  if (parts.beam) parts.beam.visible = false;
  if (parts.setEyes) parts.setEyes(true);
  const face = spec.face || 'neutral';
  // 'sleep' (visual round 10, the empty Crew panel's ghosts): the neutral face with the eyes shut
  if (typeof parts.setFace === 'function') { try { parts.setFace(face === 'sleep' ? 'neutral' : face); } catch { /* older model without that face */ } }
  else if (face === 'sad' && parts.setMood) parts.setMood(true);
  if (face === 'sleep' && parts.setEyes) parts.setEyes(false);
  if (parts.setGills) parts.setGills(0.6, 0.08);
  const P = POSE[tier] || POSE.L;
  parts.root.rotation.y = P.root;
  if (parts.head) parts.head.rotation.y = P.head;
  // wave (visual round 10): the right arm up and out beside the head, the hand turned toward the viewer (the exit
  // wave of axoanim.js held at its top)
  if (spec.wave && parts.arms && parts.arms[1]) parts.arms[1].piv.rotation.set(-1.15, 0, 1.25);
  // never drawn here, but the warm-up built their shaders too
  for (const m of [parts.blob, parts.ring, parts.beam]) if (m) m.removeFromParent();
  parts.root.traverse((m) => { if (m.isMesh && !Array.isArray(m.material)) { whiten(m.geometry); m.material = AXO.studioTwin(m.material); } });
  return parts;
}
function dropParts(parts) {
  if (parts.ring && parts.ring.material) parts.ring.material.dispose();
  if (parts.skeleton && parts.skeleton.dispose) parts.skeleton.dispose();
}

// World box of the solid model (no shadow blob, ring or lamp beam), for the hero turntable.
const BOX = new THREE.Box3(), TMP = new THREE.Box3();
function solidBox(parts) {
  BOX.makeEmpty();
  parts.root.updateMatrixWorld(true);
  parts.root.traverse((o) => {
    if (!o.isMesh || o === parts.blob || o === parts.ring || o === parts.beam || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    TMP.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    BOX.union(TMP);
  });
  return BOX;
}
// The hero turntable: perspective, about 15 degrees above eye level, the whole figure.
const EL = (15 * Math.PI) / 180;
function frameFull(cam, parts, aspect = 1) {
  const b = solidBox(parts);
  const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
  const half = Math.max((b.max.y - b.min.y) / 2 * 1.06, ((b.max.x - b.min.x) / 2) / aspect);
  cam.aspect = aspect;
  const dist = (half / Math.tan((cam.fov * Math.PI) / 360)) * 1.08;
  cam.position.set(cx, cy + Math.sin(EL) * dist, cz + Math.cos(EL) * dist);
  cam.lookAt(cx, cy, cz);
  cam.updateProjectionMatrix();
}

// ---------- per-look framing, fitted from the model's own vertices ----------
// Vertices are sampled (a few hundred a mesh), skinned gills included, and projected onto the view plane of an
// orthographic camera at the tier's elevation. Classes: skin (head skin), eyes, hat (hat and headset), gills, body.
const V = new THREE.Vector3();
function sampleMesh(mesh, out, minY = -Infinity) {
  const pos = mesh.geometry && mesh.geometry.attributes.position;
  if (!pos) return;
  const step = Math.max(1, Math.floor(pos.count / 180));
  for (let i = 0; i < pos.count; i += step) {
    if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, V); else V.fromBufferAttribute(pos, i);
    V.applyMatrix4(mesh.matrixWorld);
    if (V.y >= minY) out.push(V.x, V.y, V.z);
  }
}
function collect(parts) {
  parts.root.updateMatrixWorld(true);
  const C = { skin: [], eyes: [], hat: [], gills: [], body: [] };
  const skinMat = parts.skin && parts.skin.material;
  const inHat = (o) => { for (let p = o; p; p = p.parent) { if (p === parts.hat) return true; if (p === parts.head) return false; } return false; };
  parts.head.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    if (o === parts.face) sampleMesh(o, C.eyes);
    else if (inHat(o)) sampleMesh(o, C.hat);
    else if (o.material === skinMat) sampleMesh(o, C.skin);
    else if (o !== parts.ink) sampleMesh(o, C.hat); // headset and other head gear
  });
  for (const o of parts.root.children) if (o.isSkinnedMesh && o !== parts.skin) sampleMesh(o, C.gills);
  const hy = new THREE.Vector3(); parts.head.getWorldPosition(hy);
  if (parts.skin) sampleMesh(parts.skin, C.body, hy.y - 0.26);
  C.headY = hy.y;
  return C;
}
// Project world points to view-plane (x, y) for a camera at elevation el (radians) looking down -z.
function project(arr, el) {
  const ce = Math.cos(el), se = Math.sin(el), out = new Float32Array((arr.length / 3) * 2);
  for (let i = 0, j = 0; i < arr.length; i += 3, j += 2) { out[j] = arr[i]; out[j + 1] = arr[i + 1] * ce - arr[i + 2] * se; }
  return out;
}
function extent(a, axis) { let lo = Infinity, hi = -Infinity; for (let i = axis; i < a.length; i += 2) { if (a[i] < lo) lo = a[i]; if (a[i] > hi) hi = a[i]; } return [lo, hi]; }
function meanY(a) { let s = 0; for (let i = 1; i < a.length; i += 2) s += a[i]; return a.length ? s / (a.length / 2) : 0; }

// The disc radius in canvas units (canvas half size = 1), per tier: what is left after the overhang band.
const RHO = { S: 1 - (2 * 2.5) / 32, M: 1 - (2 * 3) / 64 };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// The mask: the disc, swelling upward to the canvas edge so hats and gill tips can break the top of the circle.
const maskR = (rho, up) => rho + (1 - rho) * 0.97 * smooth(-0.1, 0.8, up);

// Fit S and M: the largest scale k (canvas units per meter) whose head, gills and hat sit inside the mask with the eyes
// at the wanted height. Returns { cx, cy, k } in view-plane coordinates.
function fitDisc(C, tier) {
  const el = (POSE[tier].el * Math.PI) / 180, rho = RHO[tier];
  const skin = project(C.skin, el), eyes = project(C.eyes, el), hat = project(C.hat, el), gills = project(C.gills, el);
  const [sx0, sx1] = extent(skin, 0), [gx0, gx1] = extent(gills, 0);
  const cx = (Math.min(sx0, gx0) + Math.max(sx1, gx1)) / 2;
  const eyeY = meanY(eyes.length ? eyes : skin);
  const skinW = sx1 - sx0;
  const tier_ = tier === 'S'
    ? { headFrac: 0.8, eyes: [0.52, 0.54, 0.56, 0.58], gillSlack: 1, skinIn: 0.99 }
    : { headFrac: 0.64, eyes: [0.47, 0.5, 0.53], gillSlack: 0.45, skinIn: 0.95 };
  const kCap = (tier_.headFrac * 2 * rho) / skinW;
  const ok = (k, cy) => {
    const chk = (a, lim) => {
      for (let i = 0; i < a.length; i += 2) {
        const X = (a[i] - cx) * k, Y = (a[i + 1] - cy) * k, d = Math.hypot(X, Y);
        if (d > lim(Y / (d || 1))) return false;
      }
      return true;
    };
    return chk(hat, (up) => maskR(rho, up) * 0.985)
      && chk(gills, (up) => rho + (maskR(rho, up) - rho) * tier_.gillSlack)
      && chk(skin, (up) => (up > 0.3 && hat.length ? maskR(rho, up) * 0.985 : rho * tier_.skinIn));
  };
  // which constraint binds at a scale a touch above the fit (lab diagnostics)
  const why = (k, cy) => { const k2 = k * 1.03; return k >= kCap ? 'head cap' : ['hat', 'gills', 'skin'].filter((n, i) => !okOne(i, k2, cy)).join('+'); };
  const okOne = (i, k, cy) => {
    const a = [hat, gills, skin][i];
    const lim = [(up) => maskR(rho, up) * 0.985, (up) => rho + (maskR(rho, up) - rho) * tier_.gillSlack, (up) => (up > 0.3 && hat.length ? maskR(rho, up) * 0.985 : rho * tier_.skinIn)][i];
    for (let j = 0; j < a.length; j += 2) { const X = (a[j] - cx) * k, Y = (a[j + 1] - cy) * k, d = Math.hypot(X, Y); if (d > lim(Y / (d || 1))) return false; }
    return true;
  };
  let best = null;
  tier_.eyes.forEach((ef, idx) => {
    const cyFor = (k) => eyeY - (1 - 2 * ef) / k;
    let lo = kCap * 0.3, hi = kCap;
    if (ok(hi, cyFor(hi))) lo = hi;
    else for (let it = 0; it < 13; it++) { const m = (lo + hi) / 2; if (ok(m, cyFor(m))) lo = m; else hi = m; }
    // prefer the ideal eye height unless a lower one buys a clearly bigger head
    const score = lo * (1 - idx * 0.035);
    if (!best || score > best.score) best = { score, k: lo, cy: cyFor(lo), cx, el, head: +(skinW * lo / (2 * rho)).toFixed(3), eye: ef, why: why(lo, cyFor(lo)) };
  });
  return best;
}
// Fit L (the bare banner): from the top of the hat (or crown of gills) to mid-belly, the head and gills in width.
function fitBanner(C) {
  const el = (POSE.L.el * Math.PI) / 180;
  const top = project([...C.hat, ...C.skin, ...C.gills], el), body = project(C.body, el);
  const [x0, x1] = extent(top, 0), [, y1] = extent(top, 1);
  const [bx0, bx1] = extent(body, 0);
  const belly = (C.headY - 0.13) * Math.cos(el); // mid-belly, in view-plane y
  const cx = (Math.min(x0, bx0) + Math.max(x1, bx1)) / 2;
  const k = Math.min(1.9 / (y1 - belly), 1.9 / (Math.max(x1, bx1) - Math.min(x0, bx0)));
  return { k, cx, cy: y1 - 0.92 / k, el };
}

function aimOrtho(cam, f) {
  const ce = Math.cos(f.el), se = Math.sin(f.el);
  // view basis: right (1,0,0), up (0, ce, -se), toward the camera (0, se, ce)
  const T = new THREE.Vector3(f.cx, f.cy * ce, -f.cy * se);
  cam.position.set(T.x, T.y + se * 4, T.z + ce * 4);
  cam.up.set(0, ce, -se);
  cam.lookAt(T);
  const h = 1 / f.k;
  cam.left = -h; cam.right = h; cam.top = h; cam.bottom = -h; cam.near = 0.5; cam.far = 8;
  cam.updateProjectionMatrix();
}

// ---------- the 2D finish ----------
function eggPath(g, c, R, top) {
  g.beginPath();
  for (let i = 0; i <= 96; i++) {
    const a = (i / 96) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    const r = R + (top - R) * 0.97 * smooth(-0.1, 0.8, -dy);
    if (i) g.lineTo(c + dx * r, c + dy * r); else g.moveTo(c + dx * r, c + dy * r);
  }
  g.closePath();
}
let scratch = null, scratch2 = null;
function scratchCanvas(px, which) {
  let c = which ? scratch2 : scratch;
  if (!c) { c = document.createElement('canvas'); if (which) scratch2 = c; else scratch = c; }
  if (c.width !== px || c.height !== px) { c.width = c.height = px; }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.filter = 'none';
  g.clearRect(0, 0, px, px);
  return [c, g];
}
const PIP_R = 4, PIP_GAP = 2, PIP_IN = 4.5; // css px: an 8 px dot, a 2 px gap ring, centred 4.5 px in from the corner

function decorate(g, px, spec, art, th, fx) {
  if (spec.bare) { // just the figure, for a panel header that paints its own tinted backdrop
    if (art) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, px, px); }
    return;
  }
  const tier = fx.tier, c = px / 2, R = RHO[tier] * c, D = discTint(spec.morph, th);
  // the disc, with a soft drop shadow, lighter up and to the left where the key light comes from
  g.save();
  if (!fx.ring) { g.shadowColor = D.shadow; g.shadowBlur = Math.max(1.5, px * 0.05); g.shadowOffsetY = Math.max(1, px * 0.02); } // a sticker ring replaces the shadow
  const grad = g.createRadialGradient(c - R * 0.32, c - R * 0.42, R * 0.05, c, c, R * 1.04);
  grad.addColorStop(0, D.hi); grad.addColorStop(0.45, D.mid); grad.addColorStop(1, D.lo);
  g.fillStyle = grad;
  g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fill();
  g.restore();
  g.save();
  g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.clip();
  if (tier === 'M') { // contact shadow where the bust meets the bottom of the disc
    const oc = g.createRadialGradient(c, px * 1.02, 0, c, px * 1.02, R * 0.9);
    oc.addColorStop(0, D.occl); oc.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = oc; g.fillRect(0, 0, px, px);
  }
  // inner top highlight (bright at the top, gone by the equator) and the 1 px inner ring
  const hl = g.createLinearGradient(0, c - R, 0, c + R * 0.2);
  hl.addColorStop(0, D.hl); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.strokeStyle = hl; g.lineWidth = DPR * 1.5;
  g.beginPath(); g.arc(c, c, R - DPR * 0.75, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
  g.strokeStyle = fx.inner || D.edge; g.lineWidth = DPR;
  g.beginPath(); g.arc(c, c, R - DPR * 0.5, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = D.edge; g.lineWidth = DPR * 0.6;
  g.beginPath(); g.arc(c, c, R - DPR * 0.3, 0, Math.PI * 2); g.stroke();
  g.restore();
  // the figure, masked by the disc but free to break its top
  if (art) {
    const [fc, fg] = scratchCanvas(px, 0);
    fg.imageSmoothingEnabled = true; fg.imageSmoothingQuality = 'high';
    fg.drawImage(art, 0, 0, px, px);
    fg.globalCompositeOperation = 'destination-in';
    eggPath(fg, c, R, c); fg.fill();
    g.drawImage(fc, 0, 0);
  }
  // sticker outline round the whole silhouette (stacks): the alpha dilated by 2 css px, filled, drawn behind
  if (fx.ring) {
    const [rc, rg] = scratchCanvas(px, 1), w = 2 * DPR;
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; rg.drawImage(g.canvas, Math.cos(a) * w, Math.sin(a) * w); }
    rg.globalCompositeOperation = 'source-in'; rg.fillStyle = fx.ring; rg.fillRect(0, 0, px, px);
    g.save(); g.globalCompositeOperation = 'destination-over'; g.drawImage(rc, 0, 0); g.restore();
  }
  // a hole for the status pip (CSS paints the dot in it)
  if (fx.pip) {
    const pc = px - PIP_IN * DPR;
    g.save(); g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(pc, pc, (PIP_R + PIP_GAP) * DPR, 0, Math.PI * 2); g.fill();
    g.restore();
  }
}

// The shared drawing buffer only grows (polish round 3): a resize reallocates it and stalls on the GPU (a 250 ms frame
// in profiles when the Foreman's L banner followed a run of S stickers). Each render draws into the top-left w x h
// corner through the viewport (GL counts y from the bottom) and the 2D copy reads that corner only.
// polish round 6: big enough from the first look for every disc and banner, so it never grows in the middle of a shift
// (one resize there flushed the GPU for 300 ms)
const BUF_MIN = 640;
function fitBuffer(st, w, h) {
  const c = st.renderer.domElement;
  if (c.width < w || c.height < h) st.renderer.setSize(Math.max(c.width, w, BUF_MIN), Math.max(c.height, h, BUF_MIN), false);
  st.renderer.setViewport(0, c.height - h, w, h);
}
const copyOut = (st, g, w, h) => g.drawImage(st.renderer.domElement, 0, 0, w, h, 0, 0, w, h);

// The 3D render of one look (morph, hat, face, suit) at one tier: transparent, shared by every size and theme.
const ART = { S: 128, M: 176, L: 256 };
const FITS = new Map(); // shape key -> framing
const fitKey = (spec, tier) => [spec.hat || 'hardhat', spec.foreman ? 1 : 0, tier, spec.wave ? 'w' : '', spec.dress ? 'd' : '', spec.pirate ? 'p' : ''].join('|');
const stats = { looks: 0, ms: 0, max: 0, first: 0, firstMs: 0, split: [], recent: [] };
export function portraitFits() { return Object.fromEntries([...FITS].map(([k, f]) => [k, { head: f.head, eye: f.eye, why: f.why }])); }
export function portraitStats() { return { ...stats, recent: [...stats.recent], pending: waiting.size, warm, idleQ: idleQ.length }; }
function makeArt(spec, tier) {
  const t0 = performance.now();
  const size = ART[tier], art = document.createElement('canvas');
  art.width = art.height = size;
  const st = stage();
  if (!st.failed && !st.lost) {
    fitBuffer(st, size, size);
    const parts = build(spec, tier);
    // the fit depends on shape only (hat, suit, face, tier), never on the morph's colours: computed once per shape
    const fk = fitKey(spec, tier);
    let f = FITS.get(fk);
    if (!f) { const C = collect(parts); f = tier === 'L' ? fitBanner(C) : fitDisc(C, tier); FITS.set(fk, f); }
    aimOrtho(st.ortho, f);
    const M = morphOf(spec.morph);
    st.lights.rim.color.set(mixHex(RIM_DEFAULT, M.ui || M.body, 0.35));
    const t1 = performance.now();
    st.scene.add(parts.root);
    st.renderer.render(st.scene, st.ortho);
    const t2 = performance.now();
    st.scene.remove(parts.root);
    dropParts(parts);
    copyOut(st, art.getContext('2d'), size, size);
    if (stats.split.length < 16) stats.split.push([Math.round(t1 - t0), Math.round(t2 - t1), Math.round(performance.now() - t2)]);
  } else {
    drawAxoPreview(art, spec.morph, spec.hat || 'hardhat', { size, dpr: 1, mode: 'head', face: spec.face, foreman: spec.foreman });
  }
  const ms = performance.now() - t0;
  stats.looks++; stats.ms += ms; stats.max = Math.max(stats.max, ms);
  stats.recent.push(artKey(spec, tier) + ' ' + Math.round(ms) + 'ms'); if (stats.recent.length > 6) stats.recent.shift();
  return art;
}

// The 3D render of one look, for tools (the cf-tools script that bakes the assets/ui/ stills). tier: 'S' | 'M' | 'L'.
export function renderArt(spec, tier) { return makeArt({ ...spec, face: spec.face || 'neutral' }, tier); }

// ---------- cache + queue ----------
let gen = 0;
const arts = new Map(); // look + tier -> 3D render
const cache = new Map(); // look + tier + size + theme + fx -> finished canvas
const waiting = new Map(); // art key -> { spec, tier, canvases: Set, prefetch } (renders still to do)
const tracked = new Set(); // canvases painted and still on the page, for theme switches
// A canvas that has left the page is let go of: each one held the whole piece of page it sat in (a log line, a card), so a
// page open for days kept every face and every row of every shift it had shown. Looked through when the set has doubled,
// a moment later, so a canvas painted just before it is put in place still counts.
let trackMax = 200, sweeping = false;
export function track(canvas) {
  tracked.add(canvas);
  if (tracked.size <= trackMax || sweeping) return;
  sweeping = true;
  setTimeout(() => {
    sweeping = false;
    for (const c of tracked) if (!c.isConnected) tracked.delete(c);
    trackMax = Math.max(200, tracked.size * 2);
  }, 1000);
}
// The pictures themselves: the looks used last stay, the oldest go (about 30 MB at most; drawn again in a few ms if they come back).
const ARTS_MAX = 240, CACHE_MAX = 480;
export function recent(map, key) { const v = map.get(key); if (v !== undefined) { map.delete(key); map.set(key, v); } return v; }
export function keep(map, key, v, max) { map.set(key, v); if (map.size > max) map.delete(map.keys().next().value); }
const tierOf = (spec, size) => (spec.bare ? 'L' : size < 40 ? 'S' : 'M');
const lookOf = (spec) => [spec.morph, spec.hat || '', spec.face || 'neutral', spec.foreman ? 1 : 0, spec.wave ? 'w' : '', spec.dress ? 'd' : '', spec.pirate ? 'p' : '', gen].join('|');
const artKey = (spec, tier) => lookOf(spec) + '|' + tier;

function blit(canvas, img, por) {
  if (canvas.width !== img.width) canvas.width = img.width;
  if (canvas.height !== img.height) canvas.height = img.height;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, img.width, img.height);
  g.drawImage(img, 0, 0);
  if (canvas.dataset.por !== por) canvas.dataset.por = por;
}

// ---------- first paint: shipped stills, then a tinted silhouette ----------
// Look (morph|hat|face|foreman|wave|tier) -> still in assets/ui/ (transparent webp, the exact renderArt() output).
const PRESETS = {
  'gold|crown|happy|1|w|L': 'por-foreman-wave-L.webp',
  'gold|crown|happy|1||M': 'por-foreman-M.webp',
  'gold|crown|happy|1||S': 'por-foreman-S.webp',
  'pink|hardhat|sleep|0||S': 'por-sleep-pink-S.webp',
  'sky|beanie|sleep|0||S': 'por-sleep-sky-S.webp',
  'mint|cap|sleep|0||S': 'por-sleep-mint-S.webp',
};
export const PRESET_LOOKS = PRESETS; // for the bake script
const presetKey = (s, tier) => [s.morph, s.hat || '', s.face || 'neutral', s.foreman ? 1 : 0, s.wave ? 'w' : '', tier].join('|');
const PIMG = new Map(); // preset key -> { img, ok, canvases: Set }
function presetImage(pk) {
  if (!PRESETS[pk] || typeof Image === 'undefined') return null;
  let P = PIMG.get(pk);
  if (P) return P;
  const img = new Image();
  P = { img, ok: false, canvases: new Set() };
  PIMG.set(pk, P);
  img.onload = () => {
    P.ok = true;
    // canvases still showing the silhouette get the still now (a live render that beat it wins)
    for (const c of P.canvases) if (c.isConnected && c.dataset.por === 'ph' && c._por) { c._porKey = null; paintPortrait(c, { ...c._por.spec, size: c._por.size }); }
    P.canvases.clear();
  };
  img.src = new URL('assets/ui/' + PRESETS[pk], import.meta.url).href;
  return P;
}
if (typeof Image !== 'undefined') for (const pk in PRESETS) presetImage(pk); // fetch them with the page

// The stand-in figure: a soft axolotl head (wide, flat-topped) with three gill stalks a side and, for M and L, the
// shoulders, drawn once per tier and theme in a light tint of its own and laid on the morph's disc.
const SIL = new Map();
function silhouette(tier, th, bare) {
  const k = tier + th + (bare ? 'b' : '');
  if (SIL.has(k)) return SIL.get(k);
  const n = ART[tier], c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  // framing per tier, in units of the canvas: head centre, head half width and half height
  const F = tier === 'S' ? { x: 0.5, y: 0.56, w: 0.33, h: 0.25, body: 0 } : tier === 'M' ? { x: 0.5, y: 0.46, w: 0.27, h: 0.2, body: 1 } : { x: 0.5, y: 0.36, w: 0.25, h: 0.19, body: 1 };
  g.scale(n, n);
  g.fillStyle = bare ? (th === 'day' ? 'rgba(120, 96, 150, 0.22)' : 'rgba(225, 214, 255, 0.16)') : (th === 'day' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(255, 255, 255, 0.17)');
  g.filter = `blur(${(n * 0.012).toFixed(1)}px)`;
  g.beginPath();
  if (F.body) g.ellipse(F.x, F.y + F.h * 2.1, F.w * 0.9, F.h * 1.4, 0, Math.PI, 0); // shoulders, cut by the canvas edge
  g.fill();
  // the head: a soft superellipse, flatter on top
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const x = F.x + Math.sign(ca) * Math.pow(Math.abs(ca), 0.7) * F.w;
    const y = F.y + Math.sign(sa) * Math.pow(Math.abs(sa), sa < 0 ? 0.6 : 0.85) * F.h;
    if (i) g.lineTo(x, y); else g.moveTo(x, y);
  }
  g.fill();
  // gill stalks: three a side from the upper flank of the head, fanning from up-and-out (top) to out (bottom), each
  // with a round tuft at its tip
  g.strokeStyle = g.fillStyle; g.lineCap = 'round'; g.lineWidth = F.w * 0.15;
  const GILL = [[0.6, -0.62, 0.78, 0.5], [1.05, -0.28, 0.92, 0.46], [1.45, 0.06, 0.98, 0.38]]; // angle from up, y, x, length
  for (const side of [-1, 1]) for (const [ang, gy, gx, gl] of GILL) {
    const x0 = F.x + side * F.w * gx, y0 = F.y + F.h * gy, len = F.w * gl;
    const x1 = x0 + Math.sin(ang) * len * side, y1 = y0 - Math.cos(ang) * len;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.beginPath(); g.arc(x1, y1, F.w * 0.12, 0, Math.PI * 2); g.fill();
  }
  SIL.set(k, c);
  return c;
}
// Polish round 3: the stand-in is the look's own 2D figure (scene2d.js drawAxoPreview, the no-WebGL portrait) in its
// real colours and hat, so a crew card early in a busy shift shows that worker at once, never a pale disc. Drawn once
// per look and tier (a few ms of 2D paths); the soft silhouette stays as the fallback if the sketch throws. It is out
// of focus on purpose: sharp, it read as a second, flat drawing style that was then swapped for the painted portrait;
// blurred, the same colours simply come into focus (comeIntoFocus). Most looks are ready before anyone is hired
// (app.js prefetchCrewLooks) and never show it.
const SKETCH = new Map();
function sketch(s, tier) {
  const k = [s.morph, s.hat || '', s.face || 'neutral', s.foreman ? 1 : 0, s.wave ? 'w' : '', tier].join('|');
  if (SKETCH.has(k)) return SKETCH.get(k);
  let c = null;
  try {
    const n = ART[tier];
    c = document.createElement('canvas');
    // S: head and shoulders filling the sticker; M and L: a little more of the figure
    const inner = document.createElement('canvas');
    drawAxoPreview(inner, s.morph, s.hat || 'hardhat', { size: n, dpr: 1, mode: 'head', face: s.face === 'sleep' ? 'neutral' : s.face, foreman: s.foreman, sleep: s.face === 'sleep' });
    c.width = c.height = n;
    const z = tier === 'S' ? 1.22 : tier === 'M' ? 1.08 : 1.0, dy = tier === 'S' ? 0.06 : tier === 'M' ? 0.1 : 0.04;
    const cg = c.getContext('2d');
    cg.filter = `blur(${(n * 0.055).toFixed(1)}px)`;
    cg.drawImage(inner, n * (1 - z) / 2, n * (1 - z) / 2 + n * dy, n * z, n * z);
  } catch { c = null; }
  keep(SKETCH, k, c, 60);
  return c;
}
function placeholder(s, px, th, fx) {
  const out = document.createElement('canvas');
  out.width = out.height = px;
  decorate(out.getContext('2d'), px, s, sketch(s, fx.tier) || silhouette(fx.tier, th, s.bare), th, fx);
  return out;
}
function finish(spec, px, th, art, fx) {
  const out = document.createElement('canvas');
  out.width = out.height = px;
  decorate(out.getContext('2d'), px, spec, art, th, fx);
  return out;
}
// CSS hooks for this canvas (see the header).
// paintAvatars (app.js) reads every canvas's hooks before it paints any, so the style is computed once per batch
export function portraitHooks(canvas, spec) { return hooks(canvas, spec); }
function hooks(canvas, spec) {
  let cs = null;
  try { cs = getComputedStyle(canvas); } catch { /* detached */ }
  const get = (n) => (cs ? cs.getPropertyValue(n).trim() : '');
  return { pip: !!spec.status && get('--av-pip') === '1', ring: get('--av-ring'), inner: get('--ring') };
}

const EXPRESSIONS = ['focus', 'neutral', 'happy', 'sad'];
function otherFace(s, tier) {
  for (const face of EXPRESSIONS) { const a = arts.get(artKey({ ...s, face }, tier)); if (a) return a; }
  return null;
}

// Paint a portrait into a canvas. spec: { morph, hat, face?, status?, foreman?, size?, bare?, theme? } (size in CSS px;
// default the canvas's laid-out width; bare: the figure alone on a transparent canvas, no disc; theme: 'night' or
// 'day' to override the page theme). A look already rendered is drawn at once; a new look joins the queue.
export function paintPortrait(canvas, spec) {
  const size = spec.size || canvas.clientWidth || parseFloat(canvas.style.width) || 32;
  const px = Math.round(size * DPR), th = spec.theme || theme();
  const s = { ...spec, face: spec.face || (spec.status ? portraitFace(spec.status) : 'neutral') };
  const pre = s.hooks; delete s.hooks; // read ahead by the caller; never kept (a theme switch changes them)
  const tier = tierOf(s, size), fx = s.bare ? { tier } : { tier, ...(pre || hooks(canvas, s)) };
  const ak = artKey(s, tier);
  const key = [ak, px, th, s.bare ? 'bare' : '', fx.pip ? 'pip' : '', fx.ring || '', fx.inner || ''].join('|');
  canvas._por = { spec: s, size };
  if (canvas._porKey === key && canvas.width === px) return;
  canvas._porKey = key;
  track(canvas);
  let img = recent(cache, key);
  const art = img ? null : recent(arts, ak);
  if (!img && art) { img = finish(s, px, th, art, fx); keep(cache, key, img, CACHE_MAX); cache.delete(key + '|pre'); cache.delete(key + '|ph'); } // the stand-ins have done their work
  if (img) { blit(canvas, img, 'live'); if (io) io.unobserve(canvas); return; }
  // not rendered yet: the shipped still if there is one, else the tinted silhouette, never an empty box
  const P = presetImage(presetKey(s, tier));
  if (P && P.ok) {
    let pre = cache.get(key + '|pre');
    if (!pre) { pre = finish(s, px, th, P.img, fx); keep(cache, key + '|pre', pre, CACHE_MAX); }
    blit(canvas, pre, 'preset');
  } else if (otherFace(s, tier)) {
    // the same worker, painted, with another expression (working, then done): stands in until the new face is drawn
    blit(canvas, finish(s, px, th, otherFace(s, tier), fx), 'preset');
  } else {
    let ph = cache.get(key + '|ph');
    if (!ph) { ph = placeholder(s, px, th, fx); keep(cache, key + '|ph', ph, CACHE_MAX); }
    blit(canvas, ph, 'ph');
    if (P) P.canvases.add(canvas);
  }
  let job = waiting.get(ak);
  if (!job) { job = { spec: s, tier, canvases: new Set() }; waiting.set(ak, job); }
  job.canvases.add(canvas);
  if (io) io.observe(canvas);
  wake();
}

// Render these looks in the background before anything shows them (the Hiring hall's crew), so opening it during a
// busy shift finds them ready. specs: [{ morph, hat, face?, foreman?, wave?, bare?, size }] (size in CSS px picks the
// tier as paintPortrait does). They wait behind every look a canvas is asking for.
export function prefetchPortraits(specs) {
  for (const spec of specs || []) {
    if (!spec || !spec.morph) continue;
    const s = { ...spec, hat: spec.hat || 'hardhat', face: spec.face || 'neutral' };
    const tier = tierOf(s, spec.size || 32), ak = artKey(s, tier);
    if (arts.has(ak)) continue;
    const job = waiting.get(ak);
    if (job) job.prefetch = true;
    else waiting.set(ak, { spec: s, tier, canvases: new Set(), prefetch: true });
  }
  if (waiting.size) wake();
}
// Render these looks in idle time (requestIdleCallback, one look per idle period with at least 12 ms left), for the
// heavy panel banners: the Foreman's L and the crew's L. Opening a panel then only blits a cached render instead of
// building and drawing a high-detail figure (and linking its shaders) in the click's frame. A look marked `urgent`
// (the Foreman's L, asked for once the arrival has landed on a quiet floor) goes first and, if the page never goes
// idle (a slow GPU keeps every frame busy), still renders after 1.5 s: one long frame on the quiet floor instead of
// on the click. Every other look waits for real idle time.
const idleQ = [];
let idleOn = false;
export function prewarmPortraits(specs) {
  for (const spec of specs || []) {
    if (!spec || !spec.morph) continue;
    const s = { ...spec, hat: spec.hat || 'hardhat', face: spec.face || 'neutral' };
    delete s.urgent;
    const tier = tierOf(s, spec.size || 32);
    if (spec.urgent) idleQ.unshift({ s, tier, urgent: true }); else idleQ.push({ s, tier });
  }
  pumpIdle();
}
function pumpIdle() {
  if (idleOn || !idleQ.length || typeof window === 'undefined') return;
  idleOn = true;
  const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 16, didTimeout: true }), 200));
  idle((dl) => {
    idleOn = false;
    if (!warm) { warmPortraits(); setTimeout(pumpIdle, 300); return; }
    if (dl.timeRemaining() < 12 && !(dl.didTimeout && idleQ[0] && idleQ[0].urgent)) { pumpIdle(); return; }
    const J = idleQ.shift();
    if (J) {
      const ak = artKey(J.s, J.tier);
      if (!arts.has(ak)) { waiting.delete(ak); keep(arts, ak, makeArt(J.s, J.tier), ARTS_MAX); }
    }
    pumpIdle();
  }, idleQ[0] && idleQ[0].urgent ? { timeout: 1500 } : undefined);
}

// Which canvases are on screen: their looks render first.
const io = typeof IntersectionObserver !== 'undefined'
  ? new IntersectionObserver((es) => { let any = false; for (const e of es) { e.target._onScreen = e.isIntersecting; any = any || e.isIntersecting; } if (any && waiting.size) wake(); })
  : null;

// Repaint every portrait still on the page (theme switch). Old pictures stay up until the new ones arrive.
export function repaintPortraits() {
  for (const c of [...tracked]) {
    if (!c.isConnected) { tracked.delete(c); continue; }
    const p = c._por;
    if (p) paintPortrait(c, { ...p.spec, size: p.size });
  }
}
function regen() { gen++; arts.clear(); cache.clear(); repaintPortraits(); if (hero) hero.rebuild = true; }

// GLB model from axo3d.js: when it lands, every cached portrait is redrawn once with it.
if (AXO.axoReady && typeof AXO.axoReady.then === 'function') AXO.axoReady.then(() => { if (cache.size || tracked.size) regen(); if (hero) hero.rebuild = true; }, () => {});

// ---------- the Hiring hall hero: a live mini turntable ----------
let hero = null;
// Show a live, slowly swaying full figure in a canvas until another hero replaces it or the canvas leaves the page.
// spec: { morph, hat, face?, wave? }. Rendering pauses while the canvas is hidden or the tab is in the background.
export function heroPortrait(canvas, spec) {
  if (hero && hero.canvas === canvas && hero.key === spec.morph + '|' + spec.hat + '|' + (spec.face || '')) return;
  stopHero();
  const st = stage();
  if (st.failed) {
    const w = canvas.clientWidth || 200, h = canvas.clientHeight || 260;
    canvas.width = w * DPR; canvas.height = h * DPR;
    drawAxoPreview(canvas, spec.morph, spec.hat, { size: w, dpr: DPR, mode: 'full', wave: spec.wave, face: spec.face });
    return;
  }
  hero = { canvas, spec, key: spec.morph + '|' + spec.hat + '|' + (spec.face || ''), parts: null, t0: performance.now(), last: 0, rebuild: true };
  wake();
}
export function stopHero() {
  if (hero && hero.parts) { stage().scene.remove(hero.parts.root); dropParts(hero.parts); }
  hero = null;
}
function heroFrame(now) {
  const h = hero, st = stage();
  if (!h.canvas.isConnected) { stopHero(); return false; }
  if (document.hidden || h.canvas.offsetParent === null || st.lost) return true; // paused, keep the loop alive
  if (now - h.last < 32) return true; // about 30 fps is plenty for a slow sway
  h.last = now;
  const w = h.canvas.clientWidth, hh = h.canvas.clientHeight;
  if (!w || !hh) return true;
  const pw = Math.round(w * DPR), ph = Math.round(hh * DPR);
  if (h.rebuild || !h.parts || h.aspect !== pw / ph) {
    if (h.parts && h.rebuild) { dropParts(h.parts); h.parts = null; }
    if (!h.parts) h.parts = build({ ...h.spec, face: h.spec.face || 'happy' }, 'L');
    h.rebuild = false;
    // frame once, at the middle of the sway, so the camera never breathes with the turn
    h.cam = h.cam || new THREE.PerspectiveCamera(22, 1, 0.05, 20);
    h.parts.root.rotation.y = 0.42;
    if (h.parts.head) h.parts.head.rotation.y = -0.16;
    frameFull(h.cam, h.parts, (h.aspect = pw / ph));
  }
  const t = (now - h.t0) / 1000, p = h.parts;
  // idle sway: 0.35 rad either side at 0.43 rad/s, a peak turn speed of 0.15 rad/s
  p.root.rotation.y = 0.42 + Math.sin(t * 0.43) * 0.35;
  if (p.bob) p.bob.position.y = Math.sin(t * 1.6) * 0.004;
  if (p.setGills) p.setGills(t * 2.2, 0.12);
  if (p.setEyes) p.setEyes(t % 4.2 > 0.12);
  if (h.spec.wave && p.arms && p.arms[1]) p.arms[1].piv.rotation.set(-0.55, 0.3 + Math.sin(t * 3) * 0.3, 1.75 + Math.sin(t * 3) * 0.15);
  const M = morphOf(h.spec.morph);
  st.lights.rim.color.set(mixHex(RIM_DEFAULT, M.ui || M.body, 0.35));
  fitBuffer(st, pw, ph);
  st.scene.add(p.root);
  st.renderer.render(st.scene, h.cam);
  st.scene.remove(p.root);
  if (h.canvas.width !== pw) h.canvas.width = pw;
  if (h.canvas.height !== ph) h.canvas.height = ph;
  const g = h.canvas.getContext('2d');
  g.clearRect(0, 0, pw, ph);
  copyOut(st, g, pw, ph);
  return true;
}

// One loop for both: queued portraits, one 3D render a frame at most (on-screen looks first, then looks for canvases
// off screen or hidden, then prefetched looks), plus the hero. Every canvas already shows its stand-in meanwhile.
let looping = false;
function wake() { if (!looping) { looping = true; requestAnimationFrame(loop); } }
// A job's canvases that still want its look; the job's priority: 2 on screen, 1 wanted, 0 prefetch only.
function liveOf(ak, job) {
  const live = [];
  for (const c of job.canvases) {
    if (c.isConnected && c._por && c._porKey && c._porKey.startsWith(ak + '|')) live.push(c);
    else job.canvases.delete(c);
  }
  return live;
}
function nextJob(can = null) {
  let best = null;
  for (const [ak, job] of waiting) {
    if (can && !can(job.spec)) continue;
    const live = liveOf(ak, job);
    const pri = live.some((c) => c._onScreen) ? 2 : live.length ? 1 : job.prefetch ? 0 : -1;
    if (pri < 0) { waiting.delete(ak); continue; }
    if (!best || pri > best.pri) best = { ak, job, live, pri };
    if (pri === 2) break;
  }
  return best;
}
// The stand-in sharpens into the portrait instead of being swapped for it.
const calm = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
function comeIntoFocus(c) {
  if (!c._onScreen || !c.animate || (calm && calm.matches)) return;
  c.animate([{ filter: 'blur(1.6px)', opacity: 0.75 }, { filter: 'blur(0)', opacity: 1 }], { duration: 280, easing: 'ease-out' });
}
function renderJob(J) {
  waiting.delete(J.ak);
  keep(arts, J.ak, makeArt(J.job.spec, J.job.tier), ARTS_MAX);
  for (const c of J.live) {
    const was = c.dataset.por;
    c._porKey = null;
    if (io) io.unobserve(c);
    paintPortrait(c, { ...c._por.spec, size: c._por.size });
    if (was === 'ph') comeIntoFocus(c);
  }
}
function loop(now) {
  if (held) { looping = false; return; } // releasePortraits() wakes it
  const t0 = performance.now();
  if (waiting.size && !stats.first) stats.first = t0;
  if (!warm) { // shaders still compiling in parallel: wait for them rather than block the page on a sync compile
    warmPortraits();
    // looks whose hat is through already need not wait for the other hats (a busy page took 10 s and more for all)
    const J = ready.size && waiting.size ? nextJob((s) => ready.has(warmKey(s))) : null;
    if (J) renderJob(J);
    looping = false; // warm-up wakes the loop after each hat and when it is done
    if (J) wake();
    return;
  }
  // polish round 3: never more than one 3D render a frame (the stand-in sketch already shows every look)
  if (waiting.size) {
    const J = nextJob();
    if (J) renderJob(J);
  }
  if (stats.first && !waiting.size && !stats.firstMs) stats.firstMs = performance.now() - stats.first;
  let more = waiting.size > 0;
  if (hero && heroFrame(now)) more = true;
  looping = false;
  if (more) wake();
}
// Warm-up: build the stage and compile the crew's shaders off the critical path, as soon as the page is idle. On
// Windows (ANGLE) the first compile costs seconds; compileAsync lets the driver do it in parallel, so the first
// roster paint finds every program ready and costs only a few ms a look.
let warmed = null, warm = false, held = true;
const ready = new Set(); // hats already compiled and drawn once: their looks can be rendered while the rest warm up
const warmKey = (s) => (s.foreman ? 'foreman' : s.hat || 'hardhat') + (s.dress ? '|d' : '') + (s.pirate ? '|p' : '');
// the crew's usual hats first
const WARM_HATS = ['hardhat', 'explorer', 'beret', 'antenna', 'beanie', 'cap', 'tophat', 'chef', 'visor', 'none', 'bucket', 'flower', 'party', 'tiara', 'pirate'];
export function warmPortraits() {
  if (warmed) return warmed;
  const st = stage();
  if (st.failed) { warm = true; return (warmed = Promise.resolve(false)); }
  // idle slices (an idle deadline, or at most 80 ms of waiting when the page is never idle), several builds a slice
  const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 16));
  const step = () => new Promise((res) => idle(res, { timeout: 80 }));
  const models = [];
  const run = (async () => {
    const looks = WARM_HATS.map((hat, i) => ({ morph: i % 2 ? 'melanoid' : 'pink', hat, face: 'focus' }));
    looks.push({ morph: 'gold', hat: 'crown', foreman: true, face: 'happy' });
    let dl = await step(), t = performance.now();
    for (const L of looks) {
      if (performance.now() - t > Math.max(6, (dl && dl.timeRemaining && dl.timeRemaining()) || 0)) { dl = await step(); t = performance.now(); }
      const p = build(L, 'S');
      FITS.set(fitKey(L, 'S'), fitDisc(collect(p), 'S')); // the roster's framings, ready before the roster
      p.root.position.x = models.length * 0.7; st.scene.add(p.root); models.push(p);
    }
    // polish round 5: one look at a time, each linked and drawn before the next is asked for. All fifteen at once held
    // the page for 1 to 2 s, and on a busy machine that landed in the first seconds of a shift.
    for (const p of models) p.root.visible = false;
    for (let i = 0; i < models.length; i++) {
      const p = models[i];
      await step();
      p.root.visible = true;
      if (st.renderer.compileAsync) await st.renderer.compileAsync(p.root, st.ortho, st.scene);
      else st.renderer.compile(p.root, st.ortho, st.scene);
      // then one tiny real draw: ANGLE (D3D11) builds its per-draw shader variants on first use
      await step();
      // a portrait may have been rendered in between: aim again
      fitBuffer(st, 32, 32);
      aimOrtho(st.ortho, { cx: models.length * 0.35, cy: 0.45, k: 0.2, el: 0.1 });
      p.root.visible = true;
      st.renderer.render(st.scene, st.ortho);
      p.root.visible = false;
      ready.add(warmKey(looks[i]));
      if (waiting.size) wake();
    }
    const probe = document.createElement('canvas'); probe.width = probe.height = 32;
    copyOut(st, probe.getContext('2d'), 32, 32); // and the first WebGL to 2D copy
  })();
  const done = () => { for (const p of models) { st.scene.remove(p.root); dropParts(p); } warm = true; if (waiting.size || hero) wake(); return true; };
  return (warmed = run.then(done, done));
}
// Polish round 5: on the app page the portrait renderer (a second GL context and its shaders) starts once the floor has
// drawn its first frame (app.js liftVeil), so it never competes with it; the shipped stills and sketches show until
// then. HOLD_MAX is a safety net.
const HOLD_MAX = 25000;
export function releasePortraits() {
  if (!held) return;
  held = false;
  setTimeout(() => { try { warmPortraits(); } catch { /* the queue compiles on demand */ } }, 0);
}
if (typeof window !== 'undefined') { if (document.getElementById('floorVeil')) setTimeout(releasePortraits, HOLD_MAX); else releasePortraits(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && (hero || waiting.size)) wake(); });

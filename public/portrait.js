// Crew portraits for the HTML panels: roster, log, panel headers, Hiring hall. Trading-card style head-and-shoulders
// renders of the 3D crew model (axo3d.js) on a soft disc in the worker's own tint.
//
// One shared offscreen WebGLRenderer draws every portrait (never a renderer per canvas: browsers cap live WebGL
// contexts). Each look (morph, hat, face, suit) is rendered in 3D once at 256 px; every size, theme and status pip
// is then a cheap 2D finish of that render at devicePixelRatio 2, cached and blitted into each <canvas> showing it. Cache misses wait in a queue
// that renders at most one portrait per animation frame, so a busy roster never costs the floor a frame.
// The Hiring hall hero is a live mini turntable on the same renderer, paused while it is hidden.
// Without WebGL the 2D drawing in scene2d.js (drawAxoPreview) stands in.

import * as THREE from './vendor/three.module.js';
import * as AXO from './axo3d.js';
import { morphOf } from './sim.js';
import { drawAxoPreview } from './scene2d.js';

const DPR = 2; // portraits are always drawn for a 2x screen; a 1x screen downsamples them crisply
const PIP = { done: '#8fb3ff', failed: '#ff8a80' }; // the same blue and red as STATUS_COLORS in city.js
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
// The disc behind a portrait: the worker's body colour, desaturated and pushed toward the panel tone so the (light,
// pastel) axolotl stands off it and the disc stands off the card.
function discColors(morph, th) {
  const M = morphOf(morph), base = desat(M.ui || M.body, 0.5);
  return th === 'day'
    ? { hi: mixHex(base, '#f6f1ff', 0.5), mid: mixHex(base, '#c7c4d8', 0.6), lo: mixHex(base, '#a3a0bb', 0.66), edge: 'rgba(60,50,90,0.2)' }
    : { hi: mixHex(base, '#4b4e78', 0.62), mid: mixHex(base, '#272a45', 0.74), lo: mixHex(base, '#161828', 0.84), edge: 'rgba(0,0,0,0.4)' };
}
export function portraitTint(morph, th = theme()) { return discColors(morph, th); }

// ---------- the shared stage ----------
let ST = null;
function stage() {
  if (ST) return ST;
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch { return (ST = { failed: true }); }
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ST.lost = true; });
  renderer.domElement.addEventListener('webglcontextrestored', () => { ST.lost = false; regen(); });
  const scene = new THREE.Scene();
  try { scene.environment = AXO.studioEnvironment(renderer, '#ffd9ae', '#aab3ec'); scene.environmentIntensity = 0.55; } catch { /* no env: lights alone */ }
  // Warm key from the front left, a soft sky fill, and a cool rim from behind so skin and gills glow at the edge.
  const key = new THREE.DirectionalLight('#ffc98a', 2.7); key.position.set(-1.5, 1.7, 2.1);
  const fill = new THREE.HemisphereLight('#e4e6ff', '#4b3f55', 0.75);
  const rim = new THREE.DirectionalLight('#8f9ad8', 5.2); rim.position.set(1.7, 1.3, -2.0);
  const rim2 = new THREE.DirectionalLight('#8f9ad8', 2.6); rim2.position.set(-1.9, 0.9, -1.8);
  scene.add(key, fill, rim, rim2);
  const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
  ST = { renderer, scene, camera, lights: { key, fill, rim, rim2 } };
  return ST;
}
export function portraitsAvailable() { return !stage().failed; }

// A posed model for a spec. Heads turn three quarters to the viewer; the Foreman wears his headset and suit.
function build(spec) {
  const M = morphOf(spec.morph);
  const opts = spec.foreman ? { headset: true, vest: '#2b3150', accent: '#e2bd6a', tie: '#b8323f' } : { accent: M.ui };
  const parts = AXO.buildAxo(spec.morph, spec.hat || 'hardhat', opts);
  if (parts.blob) parts.blob.visible = false;
  if (parts.ring) parts.ring.visible = false;
  if (parts.beam) parts.beam.visible = false;
  if (parts.setEyes) parts.setEyes(true);
  const face = spec.face || 'neutral';
  if (typeof parts.setFace === 'function') { try { parts.setFace(face); } catch { /* older model without that face */ } }
  else if (face === 'sad' && parts.setMood) parts.setMood(true);
  if (parts.setGills) parts.setGills(0.6, 0.08);
  parts.root.rotation.y = 0.4;
  if (parts.head) parts.head.rotation.y = -0.16;
  if (spec.wave && parts.arms && parts.arms[1]) parts.arms[1].piv.rotation.set(-0.3, 0, 2.3);
  return parts;
}
function dropParts(parts) { if (parts.ring && parts.ring.material) parts.ring.material.dispose(); }

// World box of the solid model (no shadow blob, ring or lamp beam), or of one subtree.
const BOX = new THREE.Box3(), TMP = new THREE.Box3();
function solidBox(parts, node) {
  BOX.makeEmpty();
  parts.root.updateMatrixWorld(true);
  (node || parts.root).traverse((o) => {
    if (!o.isMesh || o === parts.blob || o === parts.ring || o === parts.beam || !o.visible) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    TMP.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
    BOX.union(TMP);
  });
  return BOX;
}

// Camera about 15 degrees above eye level, looking at the head and shoulders ('head') or the whole figure ('full').
const EL = (15 * Math.PI) / 180;
function frame(cam, parts, mode, aspect = 1) {
  let cx, cy, cz, half;
  if (mode === 'full') {
    const b = solidBox(parts);
    cx = (b.min.x + b.max.x) / 2; cy = (b.min.y + b.max.y) / 2; cz = (b.min.z + b.max.z) / 2;
    half = Math.max((b.max.y - b.min.y) / 2 * 1.06, ((b.max.x - b.min.x) / 2) / aspect);
  } else {
    const b = solidBox(parts, parts.head);
    const hy = new THREE.Vector3(); parts.head.getWorldPosition(hy);
    const top = b.max.y + 0.012, bottom = hy.y - 0.18;
    cx = (b.min.x + b.max.x) / 2; cy = (top + bottom) / 2 + 0.008; cz = (b.min.z + b.max.z) / 2; // a touch high: the circle is narrow at the top, where the hat is
    half = Math.max((top - bottom) / 2, (b.max.x - b.min.x) / 2 * 0.92) * 1.1; // gill tips may touch the rim: the face matters more
  }
  cam.aspect = aspect;
  const dist = (half / Math.tan((cam.fov * Math.PI) / 360)) * (mode === 'full' ? 1.08 : 1.02);
  cam.position.set(cx, cy + Math.sin(EL) * dist, cz + Math.cos(EL) * dist);
  cam.lookAt(cx, cy, cz);
  cam.updateProjectionMatrix();
}

// ---------- the 2D frame around a render ----------
function decorate(g, px, spec, art, th) {
  if (spec.bare) { // just the figure, for a panel header that paints its own tinted backdrop
    if (art) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, px, px); }
    return;
  }
  const r = px / 2, D = discColors(spec.morph, th);
  // the disc: a soft radial in the worker's tint, lighter up and to the left where the key light comes from
  const grad = g.createRadialGradient(r * 0.72, r * 0.62, r * 0.05, r, r, r);
  grad.addColorStop(0, D.hi); grad.addColorStop(0.55, D.mid); grad.addColorStop(1, D.lo);
  g.save();
  g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.clip();
  g.fillStyle = grad; g.fillRect(0, 0, px, px);
  // a faint warm floor glow behind the shoulders
  const glow = g.createRadialGradient(r, px * 1.02, 0, r, px * 1.02, r * 1.1);
  glow.addColorStop(0, th === 'day' ? 'rgba(255,240,215,0.55)' : 'rgba(255,201,138,0.22)'); glow.addColorStop(1, 'rgba(255,201,138,0)');
  g.fillStyle = glow; g.fillRect(0, 0, px, px);
  if (art) { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(art, 0, 0, px, px); }
  // inner highlight: 1 css px, bright at the top, fading out by the equator
  const hl = g.createLinearGradient(0, 0, 0, px);
  hl.addColorStop(0, th === 'day' ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.42)'); hl.addColorStop(0.5, 'rgba(255,255,255,0.06)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.strokeStyle = hl; g.lineWidth = DPR * 1.6;
  g.beginPath(); g.arc(r, r, r - DPR * 0.8, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = D.edge; g.lineWidth = DPR * 0.8;
  g.beginPath(); g.arc(r, r, r - DPR * 0.2, 0, Math.PI * 2); g.stroke();
  g.restore();
  const pip = spec.status && PIP[portraitPip(spec.status)];
  if (pip && px >= 40) {
    // inside the round frame, at its lower right, ringed in the card colour
    const pr = Math.max(DPR * 2.8, px * 0.1), ring = DPR * 1.2, d = (r - pr - DPR * 0.5) * Math.SQRT1_2, x = r + d, y = r + d;
    g.fillStyle = th === 'day' ? '#ffffff' : '#20253a';
    g.beginPath(); g.arc(x, y, pr + ring, 0, Math.PI * 2); g.fill();
    g.fillStyle = pip;
    g.beginPath(); g.arc(x, y, pr, 0, Math.PI * 2); g.fill();
  }
}

// The 3D render of one look (morph, hat, face, suit): ART px square, transparent, shared by every size and theme.
const ART = 256;
function makeArt(spec) {
  const art = document.createElement('canvas');
  art.width = art.height = ART;
  const st = stage();
  if (!st.failed && !st.lost) {
    st.renderer.setSize(ART, ART, false);
    const parts = build(spec);
    st.scene.add(parts.root);
    frame(st.camera, parts, 'head');
    st.renderer.render(st.scene, st.camera);
    st.scene.remove(parts.root);
    dropParts(parts);
    art.getContext('2d').drawImage(st.renderer.domElement, 0, 0);
  } else {
    drawAxoPreview(art, spec.morph, spec.hat || 'hardhat', { size: ART, dpr: 1, mode: 'head', face: spec.face, foreman: spec.foreman });
  }
  return art;
}
// A finished portrait: the art on its disc, with highlight and pip, at one size and theme (cheap 2D work).
function finish(spec, px, th, art) {
  const out = document.createElement('canvas');
  out.width = out.height = px;
  decorate(out.getContext('2d'), px, spec, art, th);
  return out;
}

// ---------- cache + queue ----------
let gen = 0;
const arts = new Map(); // look key -> 3D render
const cache = new Map(); // look + size + theme + pip -> finished canvas
const waiting = new Map(); // look key -> { spec, canvases: Set } (renders still to do, one a frame)
const tracked = new Set(); // canvases painted since the last regen, for theme switches and the GLB swap
const lookOf = (spec) => [spec.morph, spec.hat || '', spec.face || 'neutral', spec.foreman ? 1 : 0, gen].join('|');
const keyOf = (spec, px, th) => lookOf(spec) + '|' + portraitPip(spec.status) + '|' + px + '|' + th + (spec.bare ? '|bare' : '');

function blit(canvas, img) {
  if (canvas.width !== img.width) canvas.width = img.width;
  if (canvas.height !== img.height) canvas.height = img.height;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, img.width, img.height);
  g.drawImage(img, 0, 0);
}

// Paint a portrait into a canvas. spec: { morph, hat, face?, status?, foreman?, size?, bare? } (size in CSS px; default
// the canvas's laid-out width; bare: the figure alone on a transparent canvas, no disc, highlight or pip). A look already rendered is drawn at once; a new look joins the queue.
export function paintPortrait(canvas, spec) {
  const size = spec.size || canvas.clientWidth || parseFloat(canvas.style.width) || 32;
  const px = Math.round(size * DPR), th = theme();
  const s = { ...spec, face: spec.face || (spec.status ? portraitFace(spec.status) : 'neutral') };
  const key = keyOf(s, px, th);
  canvas._por = { spec: s, size };
  if (canvas._porKey === key && canvas.width === px) return;
  canvas._porKey = key;
  tracked.add(canvas);
  let img = cache.get(key);
  const art = img ? null : arts.get(lookOf(s));
  if (!img && art) { img = finish(s, px, th, art); cache.set(key, img); }
  if (img) { blit(canvas, img); return; }
  const look = lookOf(s);
  let job = waiting.get(look);
  if (!job) { job = { spec: s, canvases: new Set() }; waiting.set(look, job); }
  job.canvases.add(canvas);
  wake();
}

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
    if (!h.parts) h.parts = build({ ...h.spec, face: h.spec.face || 'happy' });
    h.rebuild = false;
    // frame once, at the middle of the sway, so the camera never breathes with the turn
    h.cam = h.cam || new THREE.PerspectiveCamera(22, 1, 0.05, 20);
    h.parts.root.rotation.y = 0.42;
    frame(h.cam, h.parts, 'full', (h.aspect = pw / ph));
  }
  const t = (now - h.t0) / 1000, p = h.parts;
  // idle sway: 0.35 rad either side at 0.43 rad/s, a peak turn speed of 0.15 rad/s
  p.root.rotation.y = 0.42 + Math.sin(t * 0.43) * 0.35;
  if (p.bob) p.bob.position.y = Math.sin(t * 1.6) * 0.004;
  if (p.setGills) p.setGills(t * 2.2, 0.12);
  if (p.setEyes) p.setEyes(t % 4.2 > 0.12);
  if (h.spec.wave && p.arms && p.arms[1]) p.arms[1].piv.rotation.set(-0.3, 0, 2.2 + Math.sin(t * 3) * 0.18);
  st.renderer.setSize(pw, ph, false);
  st.scene.add(p.root);
  st.renderer.render(st.scene, h.cam);
  st.scene.remove(p.root);
  if (h.canvas.width !== pw) h.canvas.width = pw;
  if (h.canvas.height !== ph) h.canvas.height = ph;
  const g = h.canvas.getContext('2d');
  g.clearRect(0, 0, pw, ph);
  g.drawImage(st.renderer.domElement, 0, 0);
  return true;
}

// One loop for both: at most one queued portrait per frame, plus the hero while it is shown.
let looping = false;
function wake() { if (!looping) { looping = true; requestAnimationFrame(loop); } }
function loop(now) {
  let more = false;
  const it = waiting.entries().next();
  if (!it.done) {
    const [look, job] = it.value;
    waiting.delete(look);
    const live = [...job.canvases].filter((c) => c._por && lookOf(c._por.spec) === look);
    if (live.length) {
      arts.set(look, makeArt(job.spec));
      for (const c of live) { c._porKey = null; paintPortrait(c, { ...c._por.spec, size: c._por.size }); }
    }
    more = waiting.size > 0;
  }
  if (hero && heroFrame(now)) more = true;
  looping = false;
  if (more) wake();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && (hero || waiting.size)) wake(); });

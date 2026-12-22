// Crew and Foreman motion: pure pose functions over the joint contract of buildAxo() (axo3d.js).
//
//   const A = createAnim(id, parts)          once per character (a small struct of springs and timers)
//   animateWorker(parts, A, w, t, dt, k)     every frame for a FloorSim worker (sets root scale and every joint)
//   animateForeman(parts, A, f, t, dt, ev, phone)   every frame for the Foreman (ev.report = a report just landed;
//                                            phone 0..1 = on the phone to the front desk, see callEnv)
//   animateFrontDesk(parts, A, d, t, dt, phone, card, yaw)   every frame for the Secretary at the front desk (d = sim.frontDesk;
//                                            card = the task card she is handing out, yaw = toward its worker)
//   clipPlayer(parts, name) / poseClip(parts, name, t)   animlab: plays a named clip; poseClip replays 0..t exactly
//   dressCrew(parts, THREE)                  once per character: slim soft-glow selection ring + foot-sized contact shadow
//
// Rules: nothing here allocates per frame; variation comes from a hash of the worker id (never Math.random); the
// head never looks at the camera; sim timing is read, never changed. Stride phase comes from the distance actually
// travelled (w.x, w.y), so feet keep pace with catch-up steps and hurries.
// Joint contract: root, bob, head, arms[{ piv, hand, side }], tail, gills (userData.base, i, side), setEyes, setMood,
// carry, ring, blob. Optional (newer model): legs as 4 hip pivots [FL, FR, BL, BR] (or 2), body, tailTip,
// setFace(neutral|happy|focus|sad|surprised). Every optional joint is guarded, and a single-mesh legs[0] still rocks.
import { DESKS, CALL_TIME, CARD_LEAD, CARD_HOLD } from './sim.js';

// ---------- in-scene dressing: selection ring and contact shadow ----------
// The ring is a slim soft glow just outside the feet (a flat textured quad, so no extra draw call against the old
// ring mesh). Gold only when selected; the scene tints it the worker's colour on hover.
let RING = null;
function ringAssets(THREE) {
  if (RING) return RING;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const r = Math.hypot(x - 127.5, y - 127.5) / 128;
    const core = Math.exp(-Math.pow((r - 0.8) / 0.045, 2)); // the slim line
    const halo = Math.exp(-Math.pow((r - 0.8) / 0.14, 2)) * 0.35; // its soft glow
    const a = Math.min(1, core + halo) * (r < 1 ? 1 : 0);
    const i = (y * 256 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  RING = { tex, geo };
  return RING;
}
export function dressCrew(P, THREE, radius = 0.23) {
  if (P.ring) {
    const R = ringAssets(THREE);
    P.ring.geometry = R.geo;
    P.ring.material = new THREE.MeshBasicMaterial({ map: R.tex, color: '#e2bd6a', transparent: true, depthWrite: false, toneMapped: false, fog: false });
    P.ring.scale.setScalar(radius * 2 / 0.8); // the line sits at 0.8 of the quad's half width
    P.ring.position.y = 0.01;
    P.ring.renderOrder = 1;
  }
  // contact shadow sized to the feet (the model's disc was sized to the gills): about 0.78 of it
  if (P.blob) { const r = P.blob.scale.x * 0.78; P.blob.userData.footR = r; P.blob.scale.set(r, 1, r * 0.92); }
}

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const x = clamp((v - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const fract = (x) => x - Math.floor(x);
// cheap deterministic noise in [0, 1) from a number and the worker's seed
const rnd = (n, s) => fract(Math.sin(n * 12.9898 + s * 78.233) * 43758.5453);

export function hashId(id) {
  let h = 2166136261;
  const s = String(id);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}

// Base stride: floor pixels per full walk cycle (two footfalls) at normal pace (sim WALK_SPEED 235 px/s), so about
// 4.5 cycles a second. Faster walks lengthen the stride with the square root of the speed: cadence rises gently and
// the feet never skate against the distance covered.
const STRIDE = 52;
const BASE_SPEED = 235;

// A damped spring on one scalar, stored on the anim struct as key + 'v'.
function spring(A, key, target, k, damp, dt) {
  const vk = key + 'V';
  const x = A[key], v = A[vk] + ((target - x) * k - A[vk] * damp) * dt;
  A[vk] = v; A[key] = x + v * dt;
  return A[key];
}

export function createAnim(id, P) {
  const seed = hashId(id);
  const legs = P.legs || [];
  const A = {
    seed, rate: 0.92 + seed * 0.16, off: seed * 37,
    lx: null, ly: null, lface: null, cycle: seed, spd: 0, walk: 0, wasWalking: false, startT: 9, stopT: 9,
    lean: 0, leanV: 0, roll: 0, rollV: 0, gill: 0, gillV: 0, tail: 0, tailV: 0, tip: 0, tipV: 0,
    headY: 0, headYV: 0, headX: 0, headXV: 0, sway: 0, swayV: 0,
    pop: 1, popping: false, errT: 9, celebrT: 9, cheerT: 9, turn: 0, read: 0, turnWant: 0, show: 0, showV: 0, showH: 0, showHV: 0, showSide: 0, waveT: 0, cardAt: null, face: '', lastResult: null, dropped: false, sad: false,
    // rest values of every joint we touch (the model may give them a non-zero pose)
    base: {
      bobY: P.bob.position.y, bobX: P.bob.position.x,
      arms: P.arms.map((a) => [a.piv.rotation.x, a.piv.rotation.y, a.piv.rotation.z]),
      head: [P.head.rotation.x, P.head.rotation.y, P.head.rotation.z],
      tail: P.tail ? P.tail.rotation.y : 0, tailX: P.tail ? P.tail.rotation.x : 0,
      tip: P.tailTip ? P.tailTip.rotation.y : 0,
      legs: legs.map((l) => [l.rotation.x, l.rotation.z, l.position.y]),
      body: P.body ? [P.body.scale.x, P.body.scale.y, P.body.scale.z] : null,
      blob: P.blob ? P.blob.userData.footR || P.blob.scale.x : 0,
    },
    // pose scratch (filled every frame, no allocation)
    arm: [[0, 0, 0], [0, 0, 0]],
  };
  return A;
}

function setFace(P, A, name) {
  if (A.face === name) return;
  A.face = name;
  if (P.setFace) P.setFace(name);
  else if (P.setMood) P.setMood(name === 'sad');
}

// ---------- the shared pose writer ----------
// Each frame a pose is assembled into these channels, then written to the joints in one place (apply()).
const Q = {
  bobY: 0, bobX: 0, roll: 0, pitch: 0, yaw: 0, sy: 1, sxz: 1,
  headX: 0, headY: 0, headZ: 0, tail: 0, tip: 0, gillLift: 0, gillTrail: 0,
  legPhase: -1, legAmp: 0, legLift: 0, scale: 1,
};
function resetQ() {
  Q.bobY = 0; Q.bobX = 0; Q.roll = 0; Q.pitch = 0; Q.yaw = 0; Q.sy = 1; Q.sxz = 1;
  Q.headX = 0; Q.headY = 0; Q.headZ = 0; Q.tail = 0; Q.tip = 0; Q.gillLift = 0; Q.gillTrail = 0;
  Q.legPhase = -1; Q.legAmp = 0; Q.legLift = 0; Q.scale = 1;
}

function apply(P, A) {
  const B = A.base;
  P.bob.position.y = B.bobY + Q.bobY;
  P.bob.position.x = B.bobX + Q.bobX;
  P.bob.rotation.set(Q.pitch, Q.yaw, Q.roll);
  if (P.body) {
    // squash through the body group (origin at the feet; head, arms and tail ride it)
    P.body.scale.set(B.body[0] * Q.sxz, B.body[1] * Q.sy, B.body[2] * Q.sxz);
  } else P.bob.scale.set(Q.sxz, Q.sy, Q.sxz);
  for (let i = 0; i < P.arms.length && i < 2; i++) {
    const a = P.arms[i].piv, b = B.arms[i], p = A.arm[i];
    a.rotation.set(b[0] + p[0], b[1] + p[1], b[2] + p[2]);
  }
  P.head.rotation.set(B.head[0] + Q.headX, B.head[1] + Q.headY, B.head[2] + Q.headZ);
  if (P.tail) { P.tail.rotation.y = B.tail + Q.tail; P.tail.rotation.x = B.tailX; }
  if (P.tailTip) P.tailTip.rotation.y = B.tip + Q.tip;
  for (const g of P.gills) {
    const s = g.userData.side || 1;
    g.rotation.z = (g.userData.base || 0) + Q.gillLift * s;
    g.rotation.y = Q.gillTrail * s;
  }
  const legs = P.legs || [];
  if (legs.length > 1) {
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i], b = B.legs[i];
      if (Q.legPhase < 0) { L.rotation.x = b[0]; L.rotation.z = b[1]; L.position.y = b[2]; continue; }
      // diagonal pairs: FL + BR together, FR + BL half a cycle later (two legs: alternate)
      const pair = legs.length >= 4 ? (i === 0 || i === 3 ? 0 : 0.5) : i * 0.5;
      const lp = TAU * (Q.legPhase + pair);
      const swing = Math.sin(lp), lift = Math.max(0, Math.cos(lp));
      // contract: positive x swings the foot forward; the swing leads, a little tuck while the foot is up
      L.rotation.x = b[0] + swing * Q.legAmp + lift * lift * 0.2 * Q.legAmp;
      L.rotation.z = b[1];
      L.position.y = b[2] + lift * lift * Q.legLift;
    }
  } else if (legs.length === 1) {
    // the old one-piece legs: rock side to side so each side lifts in turn
    const L = legs[0], b = B.legs[0];
    if (Q.legPhase < 0) { L.rotation.x = b[0]; L.rotation.z = b[1]; L.position.y = b[2]; }
    else {
      const lp = TAU * Q.legPhase;
      L.rotation.z = b[1] + Math.sin(lp) * 2.2 * Q.legAmp * 0.12;
      L.rotation.x = b[0] + Math.cos(lp * 2) * 0.04 * (Q.legAmp > 0 ? 1 : 0);
      L.position.y = b[2] + Math.abs(Math.cos(lp)) * Q.legLift * 0.4;
    }
  }
  if (P.blob) {
    // the contact shadow tightens and fades a touch as the feet leave the floor
    const up = clamp(Q.bobY / 0.12, 0, 1);
    const r = A.base.blob * (1 - up * 0.35);
    P.blob.scale.set(r, 1, r * 0.92);
  }
}

// ---------- gestures, u = the worker's own clock ----------
// Seen from 50 degrees above, a chibi's short arms read only when they leave the body's outline: every gesture
// swings them out to the side (out) and forward or up (fwd), and puts the rest into the body and head, which is
// what carries at 20 px. limbs(A, leftOut, leftFwd, rightOut, rightFwd, leftTwist, rightTwist): out and fwd are
// radians from hanging straight down; with out past 1.57 the arm is above the shoulder and fwd > 0 tips it forward.
function limbs(A, lo, lf, ro, rf, lt = 0, rt = 0) {
  const L = A.arm[0], R = A.arm[1];
  L[0] = lf; L[1] = lt; L[2] = -lo; R[0] = rf; R[1] = rt; R[2] = ro;
}
function gesture(A, station, u) {
  const s = A.seed;
  switch (station) {
    case 'archive': {
      // every few seconds: reach high to the shelf; between: book held out, the other hand flips pages, head down.
      // Polish round 2: the Archive spots face the room (+z), so a reader stands facing out with the book and only
      // turns round to the shelf for the reach (A.turnWant, a half turn on the spot about the floor point, so the
      // footprint is the same either way), then turns back to read toward the camera.
      // A trip to the shelf every 36 s takes about 2.5 s of it (turn round 0.4 s, reach, turn back), so a reader
      // shows the face about 93 % of the time.
      const c = fract(u / 36 + s);
      const reach = smooth(0, 0.012, c) * (1 - smooth(0.03, 0.045, c));
      A.turnWant = (s < 0.5 ? Math.PI : -Math.PI) * (1 - smooth(0.05, 0.062, c) * (1 - smooth(0.985, 0.996, c)));
      const fl = fract(u * 0.8), flip = smooth(0, 0.3, fl) * (1 - smooth(0.4, 0.75, fl));
      limbs(A, 0.5 + flip * 0.7 + reach * 0.85, -1.2 + flip * 0.3 - reach * 0.5, 0.7, -1.25);
      Q.headX = 0.22 - reach * 0.6; Q.headZ = -0.08 * flip + reach * 0.1;
      Q.bobY = reach * 0.03; Q.sy = 1 + reach * 0.04; Q.sxz = 1 - reach * 0.02;
      Q.roll = reach * 0.08 - flip * 0.03; Q.pitch = 0.05 - reach * 0.08;
      return;
    }
    case 'antenna': {
      // left hand cupped at the ear, head tipped into it; the right hand holds the radio out and tunes it
      const tune = Math.sin(u * 2.4 + s * 5) * 0.6;
      const listen = Math.sin(u * 1.3 + s * 3);
      limbs(A, 1.35, -0.85, 0.85, -1.1, 0, tune * 0.6);
      Q.headZ = 0.24 + listen * 0.05; Q.headX = 0.08; Q.headY = 0.12 + tune * 0.05;
      Q.roll = 0.06 + listen * 0.02; Q.bobX = -0.006;
      return;
    }
    case 'engine': {
      // two-handed wrench: a slow heave with the whole body twisting into it, then a quick reset
      const c = fract(u * 0.7 + s);
      const pull = c < 0.65 ? smooth(0, 0.65, c) : 1 - smooth(0.65, 1, c);
      limbs(A, 0.95 - pull * 0.35, -1.2 - pull * 0.2, 0.65 + pull * 0.5, -1.2 + pull * 0.25);
      Q.yaw = -0.24 + pull * 0.48; Q.roll = (pull - 0.5) * 0.1;
      Q.headX = 0.2; Q.headY = -Q.yaw * 0.4;
      Q.bobY = -pull * 0.012; Q.sy = 1 - pull * 0.035; Q.sxz = 1 + pull * 0.018;
      return;
    }
    case 'switchboard': {
      // plug a cord: a wide reach to one side, a push, back to centre, then the other side
      const c = fract(u * 0.5 + s);
      const side = c < 0.5 ? -1 : 1, k = fract(c * 2);
      const reach = smooth(0, 0.3, k) * (1 - smooth(0.7, 1, k));
      const push = smooth(0.32, 0.42, k) * (1 - smooth(0.48, 0.6, k));
      const L = side < 0 ? reach : 0, R = side > 0 ? reach : 0;
      limbs(A, 0.3 + L * 1.25 + push * (side < 0 ? 0.25 : 0), -0.6 - L * 0.7, 0.3 + R * 1.25 + push * (side > 0 ? 0.25 : 0), -0.6 - R * 0.7);
      Q.yaw = side * reach * 0.32; Q.headY = side * reach * 0.25; Q.headX = 0.06;
      Q.roll = side * reach * 0.09; Q.bobX = side * reach * 0.012;
      return;
    }
    case 'planning': {
      // point high at the board, three taps, a step back to look; clipboard held at the side
      const c = fract(u * 0.35 + s);
      const point = smooth(0, 0.12, c) * (1 - smooth(0.78, 0.92, c));
      const tap = c > 0.18 && c < 0.7 ? Math.pow(Math.max(0, Math.sin(u * TAU * 2.4)), 3) : 0;
      limbs(A, 0.35 + point * (0.9 + tap * 0.12), -0.2 - point * (1.3 + tap * 0.25), 0.75, -1.0);
      Q.headX = -0.18 * point + 0.05; Q.headZ = 0.06 * Math.sin(u * 0.9);
      Q.pitch = tap * 0.03 - (1 - point) * 0.04; Q.yaw = point * 0.12; Q.roll = point * 0.05;
      Q.sy = 1 + point * 0.02;
      return;
    }
    case 'workbench': {
      // tighten: both hands on a wheel, turning it hand over hand, a dip on each turn
      const c = fract(u * 1.0 + s);
      const tw = Math.sin(c * TAU);
      limbs(A, 0.85 + tw * 0.35, -1.0 - tw * 0.3, 0.85 - tw * 0.35, -1.0 + tw * 0.3);
      Q.headX = 0.34; Q.yaw = tw * 0.12; Q.roll = tw * 0.04;
      Q.bobY = -Math.abs(tw) * 0.012; Q.sy = 1 - Math.abs(tw) * 0.025; Q.sxz = 1 + Math.abs(tw) * 0.012;
      return;
    }
    case 'desk': {
      // typing in bursts: alternating taps at about 6 Hz, a small nod, a pause to read now and then
      const burst = fract(u / 5.5 + s) < 0.72;
      const tL = burst ? Math.pow(Math.max(0, Math.sin(u * TAU * 3 + s)), 2) : 0;
      const tR = burst ? Math.pow(Math.max(0, Math.sin(u * TAU * 3 + s + Math.PI)), 2) : 0;
      limbs(A, 0.7 + tL * 0.12, -1.25 + tL * 0.3, 0.7 + tR * 0.12, -1.25 + tR * 0.3);
      Q.headX = 0.14 + (burst ? Math.sin(u * TAU * 1.5) * 0.04 : -0.08); Q.pitch = 0.05;
      Q.headZ = burst ? 0 : Math.sin(u * 0.8) * 0.08;
      Q.bobY = (tL + tR) * 0.004;
      return;
    }
    case 'deliver': {
      // heave the box up to the chute
      const up = smooth(0, 0.3, u);
      limbs(A, 0.55 + up * 0.2, -1.3 - up * 0.9, 0.55 + up * 0.2, -1.3 - up * 0.9);
      Q.headX = -0.22 * up; Q.bobY = up * 0.03; Q.sy = 1 + up * 0.05; Q.sxz = 1 - up * 0.02; Q.pitch = -0.06 * up;
      return;
    }
    default: {
      // thoughtful tapping: one hand out tapping, the other on the hip; slow nod
      const tap = Math.pow(Math.max(0, Math.sin(u * TAU * 1.6 + s * 4)), 2);
      limbs(A, 0.55, 0.35, 0.8 + tap * 0.1, -1.1 + tap * 0.35);
      Q.headX = 0.14 + Math.sin(u * 1.2) * 0.06; Q.headZ = 0.07; Q.roll = -0.03;
    }
  }
}

// ---------- idle life ----------
function idle(A, t, relaxed) {
  const u = t * A.rate + A.off;
  // weight shift every few seconds, held, then eased across
  const per = 3.4 + A.seed * 2;
  const n = Math.floor(u / per);
  const want = (rnd(n, A.seed) - 0.5) * 0.1;
  const roll = spring(A, 'sway', want, 9, 5, A._dt);
  Q.roll += roll; Q.bobX += roll * 0.12;
  // occasional look around: hold a glance for a while, sometimes straight ahead (never at the camera)
  const lper = 2.6 + A.seed * 2.2, ln = Math.floor((u + 1.3) / lper);
  const r = rnd(ln + 0.5, A.seed);
  Q.headY = r < 0.35 ? 0 : (r - 0.67) * (relaxed ? 1.4 : 1.1);
  Q.headX += (rnd(ln + 0.25, A.seed) - 0.6) * 0.14;
  // slow gill fan and a lazy tail
  Q.gillLift += Math.sin(u * 1.4) * 0.1;
  Q.tail += Math.sin(u * 0.9) * 0.22;
  Q.tip += Math.sin(u * 0.9 - 0.8) * 0.28;
}

// ---------- the worker ----------
export function animateWorker(P, A, w, t, dt, k = 1, simNow = null) {
  const wallDt = clamp(dt, 0, 0.25); // the open-side turn eases on the wall clock, so a slow frame never stalls it
  dt = clamp(dt, 0, 0.05);
  A._dt = dt;
  resetQ();
  const cur = w.cur;
  const kind = cur ? cur.kind : null;
  const walking = w.path && w.path.length > 0;
  const u = t * A.rate + A.off;

  // distance travelled this frame drives the stride
  let d = 0;
  if (A.lx != null) { d = Math.hypot(w.x - A.lx, w.y - A.ly); if (d > 60) d = 0; } // a jump (rebuild, floor switch) is not a step
  A.lx = w.x; A.ly = w.y;
  if (dt > 0) A.spd += ((walking ? d / dt : 0) - A.spd) * Math.min(1, dt * 10);
  // turning rate for the head lag
  let turn = 0;
  if (A.lface != null && dt > 0) { turn = w.face - A.lface; while (turn > Math.PI) turn -= TAU; while (turn < -Math.PI) turn += TAU; turn /= dt; }
  A.lface = w.face;

  // walk start / stop timers
  if (walking && !A.wasWalking) A.startT = 0;
  if (!walking && A.wasWalking) A.stopT = 0;
  A.wasWalking = walking;
  A.startT += dt; A.stopT += dt;
  A.walk += ((walking ? 1 : 0) - A.walk) * Math.min(1, dt * 12);

  // story beats from the sim
  if (cur && cur.kind === 'tool' && cur.result === 'error' && A.lastResult !== cur) { A.lastResult = cur; A.errT = 0; }
  if (kind === 'deliver' && cur.dropped && !A.dropped) { A.dropped = true; A.celebrT = 0; }
  if (kind !== 'deliver') A.dropped = false;
  A.errT += dt; A.celebrT += dt;
  // spawn pop: from the moment the worker starts to appear
  if ((w.appear || 0) < 1 && !A.popping && (w.appear || 0) > 0) { A.popping = true; A.pop = 0; }
  if (A.popping) { A.pop += dt; if (A.pop > 0.7) A.popping = false; }

  const carry = cardCarry(w.carry, A.cardAt, t);
  const exiting = kind === 'exit';
  let face = 'neutral';

  if (walking) {
    const sp = Math.max(60, A.spd);
    const ratio = sp / BASE_SPEED;
    const parcel = carry === 'package';
    const stride = STRIDE * Math.sqrt(Math.max(0.5, ratio)) * (parcel ? 0.85 : 1);
    A.cycle += d / stride;
    const p = A.cycle, s1 = Math.sin(TAU * p), c1 = Math.cos(TAU * p);
    const hi = Math.abs(c1); // body high mid-swing, low at each footfall
    const fall = Math.pow(1 - hi, 4);
    const amp = clamp(0.75 + ratio * 0.25, 0.75, 1.2);
    Q.bobY = hi * 0.028 * amp;
    Q.sy = 1 - fall * 0.04; Q.sxz = 1 + fall * 0.02;
    Q.roll = s1 * 0.105;
    Q.yaw = s1 * 0.09;
    Q.legPhase = fract(p); Q.legAmp = 0.55 * amp; Q.legLift = 0.03;
    const swing = s1 * 0.6 * amp;
    if (parcel) limbs(A, 0.22, -1.45, 0.22, -1.45); // both hands hold the report out in front
    else if (carry && carry !== 'ticket') limbs(A, 0.25, swing, 0.45, -1.0 - s1 * 0.12);
    else limbs(A, 0.28, swing, 0.28, -swing);
    Q.headZ = -s1 * 0.06; // the head stays level against the roll
    Q.tail = -Math.sin(TAU * p - 0.7) * 0.34;
    Q.tip = -Math.sin(TAU * p - 1.6) * 0.5;
    Q.gillLift = -0.06 + Math.sin(TAU * p * 2) * 0.06;
    if (exiting) face = 'happy';
  } else if (exiting) {
    // at the desk before the walk, or fading out on the street: a wave goodbye
    const wv = Math.sin(u * TAU * 1.7);
    limbs(A, 0.15, 0, 1.3 + wv * 0.3, -0.75, 0, wv * 0.4);
    idle(A, t, false);
    Q.headZ = -0.1; Q.roll = -0.05 + wv * 0.02; Q.headY = 0;
    face = 'happy';
  } else if (A.celebrT < 1.0) {
    // report in: a crouch, a little hop with both arms up, a squashy landing
    const c = A.celebrT / 1.0;
    const hop = Math.max(0, Math.sin(clamp((c - 0.12) / 0.6, 0, 1) * Math.PI));
    const crouch = c < 0.12 ? Math.sin((c / 0.12) * Math.PI) : 0;
    const land = c > 0.72 ? Math.sin(clamp((c - 0.72) / 0.28, 0, 1) * Math.PI) : 0;
    Q.bobY = hop * 0.1 - crouch * 0.015 - land * 0.01;
    Q.sy = 1 + hop * 0.07 - crouch * 0.07 - land * 0.06; Q.sxz = 1 - hop * 0.03 + (crouch + land) * 0.03;
    const up = smooth(0.05, 0.25, c) * (1 - smooth(0.85, 1, c));
    limbs(A, 0.2 + up * 1.2, -up * 0.5, 0.2 + up * 1.2, -up * 0.5);
    Q.headX = -0.18 * up; Q.gillLift = 0.25 * hop;
    face = 'happy';
  } else if (w.state === 'work' && kind === 'tool') {
    gesture(A, cur.station, u);
    face = 'focus';
    Q.gillLift += Math.sin(u * 2.1) * 0.06;
    Q.tail += Math.sin(u * 1.3) * 0.14;
  } else if (w.state === 'think') {
    // hand on chin, head tilted well over, a slow sway and a far-off look
    limbs(A, 0.45, 0.3, 0.1, -1.6, 0, -0.5);
    Q.headZ = 0.2 + Math.sin(u * 0.8) * 0.05; Q.headX = -0.14; Q.headY = Math.sin(u * 0.45) * 0.2;
    Q.roll = 0.05 + Math.sin(u * 0.8) * 0.02; Q.tail = Math.sin(u * 1.5) * 0.2;
    Q.gillLift = Math.sin(u * 1.1) * 0.08;
    face = 'focus';
  } else if (w.state === 'break') {
    // a slow sip and a relaxed lean on one hip, free hand on the hip
    const sip = Math.max(0, Math.sin(u * 0.9));
    limbs(A, 0.7, 0.5, 0.45 + sip * 0.25, -1.0 - sip * 0.9);
    idle(A, t, true);
    Q.roll += 0.08; Q.bobX += 0.012; Q.pitch = -0.06;
    Q.headZ = -0.06 + Math.sin(u * 1.1 + 0.6) * 0.05; Q.headX -= sip * 0.2;
  } else if (kind === 'deliver' && !cur.dropped) {
    gesture(A, 'deliver', cur.t || 0);
  } else {
    const atDesk = w.spot && w.spot.room === 'pods' && w.spot.desk != null && w.spot.desk < DESKS.length;
    if (atDesk && !kind) { idle(A, t, false); gesture(A, 'desk', u); Q.headY *= 0.3; face = 'focus'; }
    else {
      idle(A, t, false);
      const sw = Math.sin(u * 0.7) * 0.03;
      if (carry === 'package') limbs(A, 0.22, -1.45, 0.22, -1.45);
      else if (carry && carry !== 'ticket') limbs(A, 0.18 + sw, 0, 0.45, -0.85);
      else if (carry === 'ticket') limbs(A, 0.18 + sw, 0, 0.35, -0.6);
      else limbs(A, 0.18 + sw, 0, 0.18 + sw, 0);
    }
  }

  // breathing, about 0.3 Hz, whenever the feet are still
  if (!walking) { const br = 0.5 + 0.5 * Math.sin(u * TAU * 0.3); Q.sy *= 1 + br * 0.015; Q.sxz *= 1 - br * 0.004; }

  // The Secretary's task card just landed in their hand (scene sets A.cardAt): they hold it up at chest height, over the
  // counter's ledge where the floor camera sees it, for most of a second, then lower it as they walk off; a quick nod
  // and a smile
  if (carry === 'card') {
    const c = t - A.cardAt, e = smooth(0, 0.2, c) * (1 - smooth(0.75, CARD_HOLD, c)), R = A.arm[1];
    R[0] = lerp(R[0], -1.5, e); R[1] = lerp(R[1], 0.2, e); R[2] = lerp(R[2], 0.9, e);
  }
  if (A.cardAt != null) {
    const c = t - A.cardAt;
    if (c >= 0 && c < 0.9) { const e = Math.sin((c / 0.9) * Math.PI); Q.headX += 0.16 * e; Q.headZ += 0.05 * e; face = 'happy'; }
  }

  // error: a brief droop, arms hanging, gills down
  if (A.errT < 1.5) {
    const e = Math.sin(clamp(A.errT / 1.5, 0, 1) * Math.PI);
    Q.headX += 0.4 * e; Q.sy *= 1 - 0.07 * e; Q.sxz *= 1 + 0.03 * e; Q.gillLift -= 0.4 * e; Q.pitch += 0.08 * e; Q.bobY -= 0.012 * e;
    for (const a of A.arm) { a[0] *= 1 - e; a[1] *= 1 - e; a[2] *= 1 - e * 0.8; }
    face = 'sad';
  }

  // anticipation lean at the start, a settle overshoot at the stop (underdamped spring on the pitch)
  const leanWant = walking ? (A.startT < 0.15 ? 0.18 : 0.08 + clamp(A.spd / BASE_SPEED - 1, 0, 2) * 0.04) : 0;
  Q.pitch += spring(A, 'lean', leanWant, 120, 8, dt);
  if (walking && A.startT < 0.15) { const a = Math.sin((A.startT / 0.15) * Math.PI); Q.sy *= 1 - 0.06 * a; Q.sxz *= 1 + 0.03 * a; }
  if (!walking && A.stopT < 0.35) { const a = Math.sin((A.stopT / 0.35) * Math.PI) * (1 - A.stopT / 0.35); Q.sy *= 1 - 0.04 * a; Q.sxz *= 1 + 0.02 * a; }

  // secondary motion: tail, tail tip and gills trail on springs; the head lags on turns
  const tailT = Q.tail + clamp(-turn * 0.06, -0.4, 0.4);
  Q.tail = spring(A, 'tail', tailT, 90, 8, dt);
  Q.tip = spring(A, 'tip', Q.tip + Q.tail * 0.6, 60, 5, dt);
  Q.gillTrail = spring(A, 'gill', A.walk * 0.13 * clamp(A.spd / BASE_SPEED, 0.6, 1.6), 50, 4.5, dt); // polish round 6: 0.13 (was 0.34: the stalks swept back into the skull and their tips came out behind)
  Q.gillLift += -A.gillV * 0.02;
  Q.headY += spring(A, 'headY', clamp(-turn * 0.07, -0.35, 0.35), 80, 10, dt);

  // scale: spawn pop with squash and stretch overshoot, exit wave then shrink
  let sc = 1;
  if (A.popping || (w.appear || 0) < 1) {
    const a = clamp(A.pop / 0.6, 0, 1);
    const grow = a < 0.4 ? smooth(0, 0.4, a) : 1;
    sc = 0.2 + 0.8 * grow;
    const wob = a < 0.4 ? 0 : Math.sin(((a - 0.4) / 0.6) * Math.PI * 2.5) * (1 - a) * 1.6;
    Q.sy *= 1 + (a < 0.4 ? 0.25 * grow : 0) * (1 - a) + wob * 0.14;
    Q.sxz *= 1 - wob * 0.07;
    if (a < 0.5) face = 'surprised';
  }
  if (exiting && !walking) {
    const al = w.alpha == null ? 1 : w.alpha;
    sc *= al > 0.45 ? 1 : smooth(0, 0.45, al);
    if (al < 0.45) { Q.sy *= 1 + (0.45 - al) * 0.5; Q.sxz *= 1 - (0.45 - al) * 0.4; }
  }
  P.root.scale.setScalar(k * sc * (simNow != null ? FLOOR_SCALE : 1)); // visual only: the sim footprint is unchanged
  if (P.carry) P.carry.position.x = carry === 'package' ? -0.07 : 0; // the report sits between both hands

  // on the floor (simNow given) the narrowed 'focus' eyes and small mouth vanish at 28 px: the floor shows the
  // neutral face (open eyes, smile) instead; the lab and animlab poses keep 'focus'
  setFace(P, A, simNow != null && face === 'focus' ? 'neutral' : face);
  if (P.setEyes) P.setEyes(!(w.blink < 0));
  // the reading turn (archive): eased, back to the sim's heading the moment anything else happens or they walk
  const read = walking ? (A.read = 0) : (A.read += (A.turnWant - A.read) * (1 - Math.exp(-wallDt / 0.16))); // wall clock, like the open-side turn
  // the open side (polish round 1): standing still, a worker whose heading points away from +z (the floor's south,
  // where the default camera stands; a fixed direction, never the camera) turns toward it (showTurn: at most 70
  // degrees), plus up to SHOW_HEAD more in the head, so the face reads three-quarter while the hands stay at the station. Eased in about
  // 0.4 s after arriving, eased out in the last 0.3 s before a planned walk sets off (simNow, the sim clock). Display only: w.face is untouched.
  const soon = w.walk && !w.walk.started && (simNow == null || w.walk.t0 - simNow < 0.3); // a planned walk about to start
  const want = walking || soon ? null : showTurn(A, w.face); // the reading turn is its own (A.read); this is the sim heading only
  const ek = 1 - Math.exp(-wallDt / (want ? 0.14 : 0.08)); // in: about 0.4 s to 95 %, out: about 0.25 s
  A.show += ((want ? want[0] : 0) - A.show) * ek;
  A.showH += ((want ? want[1] : 0) - A.showH) * ek;
  A.turn = read + A.show;
  Q.headY = Q.headY * (1 - Math.min(1, Math.abs(A.showH) / SHOW_HEAD) * 0.5) + A.showH;
  // on the floor (simNow given) a standing worker holds the chin up a touch while turned out, so the face reads
  // from above; the lab and animlab poses are unchanged
  if (simNow != null) Q.headX -= SHOW_CHIN * Math.min(1, (Math.abs(A.show) + Math.abs(A.showH)) / 0.6);
  // polish round 2: standing on the floor, every head-down gesture (typing, reading, tightening) is cut to a third and the
  // chin lifted a touch (FLOOR_CHIN), so from the camera's height the eyes and smile stay under the hat brim
  if (simNow != null && !walking) Q.headX = Q.headX * 0.35 - FLOOR_CHIN;
  // polish round 4 (WS1): walking on the floor the root keeps the path heading (feet and path stay honest) and the
  // chest and head twist toward OPEN_HEADING (walkTwist), eased on the wall clock so a corner never snaps it; the
  // chin lifts WALK_CHIN. The lab and animlab (simNow null) get none of it.
  if (walking) A.walkT = (A.walkT || 0) + wallDt;
  const wt = walking && simNow != null ? walkTwist(A, w.face, A.walkT) : null;
  const wk = 1 - Math.exp(-wallDt / (wt ? WALK_EASE : 0.08));
  A.wkC = (A.wkC || 0) + ((wt ? wt[0] : 0) - (A.wkC || 0)) * wk;
  A.wkH = (A.wkH || 0) + ((wt ? wt[1] : 0) - (A.wkH || 0)) * wk;
  if (simNow != null) {
    Q.yaw += A.wkC;
    Q.headY += A.wkH;
    if (walking) Q.headX -= WALK_CHIN * A.walk;
  }
  A.turnWant = 0;
  apply(P, A);
}

// Turn toward the open side of the floor (OPEN_HEADING, near +z) for a standing heading h: [root, head] in radians,
// signed. A heading within SHOW_FREE of it needs nothing; others turn the root at most SHOW_ROOT (50 degrees; polish round 2: the
// standing spots now face +z themselves, so a big twist is never needed and would read as a body twisted off its
// station), plus up to SHOW_HEAD in the head. A worker facing nearly straight away keeps the side it picked
// (A.showSide, seeded) while the heading stays within 0.12 rad of facing straight away, so a wobble never flips it.
// OPEN_HEADING is the open side as a fixed heading: +z turned 0.56 rad toward +x, the yaw of the default fitted
// camera (scene3d.js HERO_THETA, polish round 2). A fixed direction, never read from the camera: an orbit does not
// change it. The standing spots themselves face +z (sim.js); this display turn only covers the last 32 degrees.
// Polish round 3: the fit's yaw is 0.38 rad (22 degrees; scene3d.js HERO_THETA imports OPEN_HEADING) and a still
// worker turns up to 70 degrees (SHOW_ROOT 1.22) toward it, so the crew at stations that face a wall or machine reads
// three-quarter instead of showing a back; the head adds up to 34 degrees (SHOW_HEAD 0.6, was 0.45) for one facing straight away.
export const SHOW_CHIN = 0.14, SHOW_ROOT = 1.22, SHOW_HEAD = 0.6, SHOW_FREE = 0.15, OPEN_HEADING = 0.38;
// Polish round 2: the floor draws the crew this much larger than the sim footprint scale (display only; FOOT, CLEAR
// and every spot are unchanged). The Foreman gets FOREMAN_FLOOR_SCALE on top of scene3d's 1.55.
export const FLOOR_SCALE = 1.28, FOREMAN_FLOOR_SCALE = 1.15, FLOOR_CHIN = 0.08;
// Polish round 4 (WS1): walking on the floor (floor only; 0 in the lab and animlab) the chest turns up to WALK_CHEST and
// the head up to WALK_HEAD (never more) toward OPEN_HEADING, eased over WALK_EASE s. Walking away from it (the heading
// over WALK_AWAY rad off), the head holds WALK_AWAY_BASE and glances back GLANCE more every 1.5 to 2.5 s (seeded).
export const WALK_HEAD = 0.9, WALK_CHEST = 0.3, WALK_CHIN = 0.12, WALK_AWAY = 2.3, WALK_AWAY_BASE = 0.3, GLANCE = 0.6, WALK_EASE = 0.2;
// Polish round 5 (WS1): the glance period is GLANCE_PER + seed * GLANCE_SPREAD (1.5 to 2.0 s) and the glance holds
// about 60 % of it, so a walker seen from behind shows a cheek or an eye at least every 0.8 s.
export const GLANCE_PER = 1.5, GLANCE_SPREAD = 0.5;
const WALK_OUT = [0, 0];
// [chest, head] yaw in radians, signed, for a walker with heading h after wt seconds of walking (pure but for the
// side it keeps on A.walkSide, so a worker walking straight away never flips side on a wobble).
export function walkTwist(A, h, wt = 0) {
  let d = OPEN_HEADING - h;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  const ad = Math.abs(d);
  if (ad < SHOW_FREE) { WALK_OUT[0] = WALK_OUT[1] = 0; return WALK_OUT; }
  if (!A.walkSide || ad < Math.PI - 0.25) A.walkSide = ad >= Math.PI - 0.25 ? (A.seed < 0.5 ? 1 : -1) : Math.sign(d) || 1;
  const s = A.walkSide, eff = s === Math.sign(d) ? ad : TAU - ad;
  const chest = Math.min(WALK_CHEST, (eff - SHOW_FREE) * 0.3);
  const full = Math.min(WALK_HEAD, Math.max(0, eff - SHOW_FREE - chest));
  const away = smooth(WALK_AWAY, WALK_AWAY + 0.5, eff);
  const per = GLANCE_PER + A.seed * GLANCE_SPREAD; // a glance every 1.5 to 2.0 s (polish round 5: was 1.5 to 2.5)
  const c = fract(wt / per + A.seed * 0.37);
  const g = smooth(0, 0.1, c) * (1 - smooth(0.55, 0.67, c)); // turn, hold about 60 % of the period, turn back
  const head = Math.min(WALK_HEAD, lerp(full, Math.min(full, WALK_AWAY_BASE), away) + away * g * GLANCE);
  WALK_OUT[0] = s * chest;
  WALK_OUT[1] = s * head;
  return WALK_OUT;
}
const SHOW_OUT = [0, 0];
function showTurn(A, h) {
  let d = OPEN_HEADING - h;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  const ad = Math.abs(d);
  if (ad < SHOW_FREE) { SHOW_OUT[0] = SHOW_OUT[1] = 0; return SHOW_OUT; }
  if (!A.showSide || ad < Math.PI - 0.12) A.showSide = ad >= Math.PI - 0.12 ? (A.seed < 0.5 ? 1 : -1) : Math.sign(d) || 1;
  const s = A.showSide, eff = s === Math.sign(d) ? ad : TAU - ad; // how far the open side is, the way this worker turns
  const r = clamp(eff - SHOW_FREE, 0, SHOW_ROOT);
  SHOW_OUT[0] = s * r;
  SHOW_OUT[1] = s * Math.min(SHOW_HEAD, Math.max(0, eff - r - 0.6));
  return SHOW_OUT;
}

// ---------- the Foreman ----------
// f: sim.foreman ({ state: idle|thinking|typing|tool|dispatching, blink }); report: true on the frame a report lands.
export function animateForeman(P, A, f, t, dt, report, phone = 0) {
  dt = clamp(dt, 0, 0.05);
  A._dt = dt;
  resetQ();
  const u = t + A.off;
  if (report) A.celebrT = 0;
  A.celebrT += dt;
  let face = 'neutral';
  const st = f.state;
  if (st === 'typing') {
    // calm typing at about 7 Hz, alternating taps, a small nod
    const tL = Math.pow(Math.max(0, Math.sin(u * TAU * 3.5)), 2), tR = Math.pow(Math.max(0, Math.sin(u * TAU * 3.5 + Math.PI)), 2);
    limbs(A, 0.6 + tL * 0.08, -1.2 + tL * 0.22, 0.6 + tR * 0.08, -1.2 + tR * 0.22);
    Q.headX = 0.12 + Math.sin(u * TAU * 0.9) * 0.03; Q.pitch = 0.04;
    face = 'focus';
  } else if (st === 'dispatching') {
    // point out to the floor: a firm double jab, then hold it
    const c = fract(u * 0.7);
    const jab = Math.pow(Math.max(0, Math.sin(c * TAU * 2)), 2) * (c < 0.5 ? 1 : 0);
    limbs(A, 0.45, -0.3, 0.75 + jab * 0.1, -1.35 - jab * 0.2);
    Q.yaw = -0.14; Q.headY = -0.12; Q.headX = 0.1; Q.pitch = 0.06 + jab * 0.03; Q.roll = -0.03;
    face = 'happy';
  } else if (st === 'thinking') {
    limbs(A, 0.45, -0.6, 0.55, -1.7, 0, -0.6);
    Q.headZ = 0.16 + Math.sin(u * 0.9) * 0.05; Q.headX = -0.14; Q.headY = Math.sin(u * 0.6) * 0.28;
    face = 'focus';
  } else if (st === 'tool') {
    const press = Math.pow(Math.max(0, Math.sin(u * TAU * 1.2)), 2);
    limbs(A, 0.7, -1.0 - press * 0.15, 0.7, -1.0);
    Q.headX = 0.14; face = 'focus';
  } else {
    // lean back, hands resting on the desk edge, a slow look around the office
    limbs(A, 0.55, -0.7, 0.55, -0.7);
    idle(A, t, true);
    Q.pitch = -0.08; Q.headX -= 0.04;
    face = foremanIdle(A, u, face);
  }
  if (phone > 0) face = phonePose(A, phone, u, face);
  if (P.mug) P.mug.visible = st !== 'typing' && st !== 'tool' && phone < 0.3;
  // shift complete (scene3d sets A.cheerT = 0): two small hops with both arms up, beaming
  if (A.cheerT < 1.5) {
    A.cheerT += dt;
    const c = Math.min(1, A.cheerT / 1.5), up = smooth(0, 0.12, c) * (1 - smooth(0.78, 1, c));
    Q.bobY += Math.abs(Math.sin(c * Math.PI * 2)) * 0.05 * (1 - c * 0.5);
    Q.sy *= 1 + Math.sin(c * Math.PI * 4) * 0.03;
    limbs(A, lerp(0.55, 2.2, up), lerp(-0.7, -0.15, up), lerp(0.55, 2.2, up), lerp(-0.7, -0.15, up));
    Q.headX -= 0.1 * up; Q.pitch -= 0.04 * up;
    face = 'happy';
  }
  if (A.celebrT < 1.6) {
    const c = A.celebrT / 1.6, e = Math.sin(c * Math.PI);
    Q.bobY += Math.max(0, Math.sin(c * Math.PI * 3)) * 0.025 * (1 - c);
    Q.headZ += 0.1 * e;
    face = 'happy';
  }
  // breathing for everyone
  Q.sy *= 1 + (0.5 + 0.5 * Math.sin(u * TAU * 0.28)) * 0.012;
  Q.tail = spring(A, 'tail', Math.sin(u * 1.6) * 0.2, 60, 6, dt);
  Q.tip = spring(A, 'tip', Q.tail * 0.8 + Math.sin(u * 1.6 - 1) * 0.15, 50, 5, dt);
  Q.gillLift += Math.sin(u * 2.2) * 0.08;
  setFace(P, A, face);
  if (P.setEyes) P.setEyes(!(f.blink < 0));
  // on the floor he reads FOREMAN_FLOOR_SCALE larger than the scale scene3d sets each frame (never compounded, even
  // if a caller stops resetting it); the animation lab keeps the model's own size
  if (!A.lab) {
    const sx = P.root.scale.x;
    if (A.fmBase == null || Math.abs(sx - A.fmBase * FOREMAN_FLOOR_SCALE) > 1e-6) A.fmBase = sx;
    P.root.scale.setScalar(A.fmBase * FOREMAN_FLOOR_SCALE);
  }
  apply(P, A);
}

// ---------- the phone call (the Secretary's front desk) ----------
// How far into a phone call { at, dur } (sim seconds) someone is at sim time now: 0 hung up, 1 handset at the ear.
// Lifting and hanging up take 0.35 s each. The scene shows the handset (setCarry 'phone') above about 0.3.
export function callEnv(call, now) {
  if (!call) return 0;
  const c = now - call.at;
  if (c < 0 || c > call.dur) return 0;
  return smooth(0, 0.35, c) * (1 - smooth(call.dur - 0.35, call.dur, c));
}
// The right mitten comes up to the cheek under the handset (setCarry 'phone' puts it at the side of the head), the head
// tips into it, a small talking nod; the left arm rests. Blended over whatever pose is underneath by k.
function phonePose(A, k, u, face) {
  const L = A.arm[0], R = A.arm[1];
  R[0] = lerp(R[0], -1.7, k); R[2] = lerp(R[2], 0.8, k); R[1] = lerp(R[1], -0.3, k);
  L[0] = lerp(L[0], -0.6, k); L[2] = lerp(L[2], -0.45, k);
  Q.headZ = lerp(Q.headZ, -0.16, k);
  Q.headY *= 1 - k;
  Q.headX = lerp(Q.headX, 0.02 + Math.sin(u * TAU * 1.7) * 0.05, k);
  Q.roll += -0.03 * k;
  return k > 0.5 ? (Math.sin(u * 3.1) > 0.2 ? 'happy' : 'neutral') : face;
}

// ---------- The Secretary, the front desk ----------
// d: sim.frontDesk ({ work, typingUntil, bubble, call }); t is sim time. She types while she works as a secretary
// subagent (or just had a tool), otherwise idles behind the counter: breathing, weight shifts, look-arounds and blinks
// from her own clock (never Math.random), and a friendly smile now and then.
// Polish round 5 (WS1): greet the floor. Idle (no call, no typing, no hire walking in from the street), her chest
// turns up to DESK_TURN_CHEST and her head up to DESK_TURN_HEAD more toward the open side (OPEN_HEADING, the same
// fixed direction the crew turns to; nothing reads the camera), eased over about DESK_TURN_EASE s. Every
// DESK_GLANCE_PER s of her own clock she glances back at the street door for DESK_GLANCE_HOLD s. Display only: her
// root, FRONT_DESK and the yaw scene3d passes are untouched; the turn is layered on the pose.
export const DESK_TURN_CHEST = 0.6, DESK_TURN_HEAD = 1.0, DESK_TURN_EASE = 0.4, DESK_GLANCE_PER = 9, DESK_GLANCE_HOLD = 1.3;
// during a glance the head keeps this share of its turn (the chest all of it), so even then a cheek and an eye show
export const DESK_GLANCE_HEAD = 0.35;
// polish round 6: on a call, typing or with a hire walking in she keeps this share of the turn [chest, head]: hands and
// shoulders to the counter, face three-quarter to the floor (she was a blue back of a head for all of a rush hour)
export const DESK_BUSY = 0.8, DESK_BUSY_TURN = [0.6, 0.95];
// Is a hire on the way in from the street (a task card not handed over yet, or just handed)? sim.frontDesk.cards.
function hireComing(d, t) {
  const cards = d.cards;
  if (!cards) return false;
  for (let i = 0; i < cards.length; i++) if (t <= cards[i].at + 0.6) return true;
  return false;
}
// The wanted greet turn at sim time t: DESK_BUSY (a call, typing, a hire on the way in), 1 turned to the
// floor, 0.5 a glance back toward the door (mostly the head: the chest stays turned and the head keeps
// DESK_GLANCE_HEAD of its turn, so even then she shows a cheek and an eye).
// Pure: exported for tests.
export function deskTurnWant(A, d, t, phone = 0) {
  if (phone > 0 || d.call && t >= d.call.at - 0.2 && t <= d.call.at + d.call.dur) return DESK_BUSY;
  if (d.work != null || t < (d.typingUntil || 0)) return DESK_BUSY;
  if (hireComing(d, t)) return DESK_BUSY;
  const c = fract((t * A.rate + A.off) / DESK_GLANCE_PER + A.seed * 0.53);
  return c < DESK_GLANCE_HOLD / DESK_GLANCE_PER ? 0.5 : 1;
}
// [chest, head] yaw in radians, signed, for her desk heading h (the root's yaw) at full turn.
const DESK_OUT = [0, 0];
export function deskTurn(h) {
  let dd = OPEN_HEADING - h;
  while (dd > Math.PI) dd -= TAU;
  while (dd < -Math.PI) dd += TAU;
  const s = Math.sign(dd) || 1, a = Math.abs(dd);
  const chest = Math.min(DESK_TURN_CHEST, a * 0.4);
  DESK_OUT[0] = s * chest;
  DESK_OUT[1] = s * Math.min(DESK_TURN_HEAD, Math.max(0, a - chest - 0.2));
  return DESK_OUT;
}
// How far (rad) the Secretary's chin comes up while she is turned to the floor: the camera looks down on her desk, and at
// 0.08 her eyes sat at the very bottom of her head (polish round 7).
const DESK_CHIN = 0.22;
export function animateFrontDesk(P, A, d, t, dt, phone = 0, card = null, yaw = 0) {
  dt = clamp(dt, 0, 0.05);
  A._dt = dt;
  resetQ();
  const u = t * A.rate + A.off;
  let face = 'neutral';
  const busy = d.work != null || t < (d.typingUntil || 0);
  // the greet turn (critically damped toward 0 or 1, about DESK_TURN_EASE s either way); the lab (A.lab) never turns
  // two springs: the chest (A.greet) turns for a glance too, the head (A.greetH) only when fully turned
  const want = A.lab ? 0 : deskTurnWant(A, d, t, phone), on = want === DESK_BUSY,
    wantC = on ? DESK_BUSY_TURN[0] : want > 0 ? 1 : 0, wantH = on ? DESK_BUSY_TURN[1] : want >= 1 ? 1 : want > 0 ? DESK_GLANCE_HEAD : 0;
  if (A.greet == null) { A.greet = wantC; A.greetV = 0; A.greetH = wantH; A.greetHV = 0; }
  const wk = 9 / DESK_TURN_EASE;
  spring(A, 'greet', wantC, wk * wk / 4, wk, dt);
  spring(A, 'greetH', wantH, wk * wk / 4, wk, dt);
  if (A.greet < 0.001 && wantC === 0) { A.greet = 0; A.greetV = 0; }
  if (A.greetH < 0.001 && wantH === 0) { A.greetH = 0; A.greetHV = 0; }
  const g = clamp(A.greet, 0, 1.05);
  if (busy) {
    // quick typing on the counter, alternating taps, eyes on the work
    const tL = Math.pow(Math.max(0, Math.sin(u * TAU * 4)), 2), tR = Math.pow(Math.max(0, Math.sin(u * TAU * 4 + Math.PI)), 2);
    limbs(A, 0.55 + tL * 0.08, -1.15 + tL * 0.22, 0.55 + tR * 0.08, -1.15 + tR * 0.22);
    Q.headX = 0.14 + Math.sin(u * TAU * 0.8) * 0.03; Q.pitch = 0.05;
    Q.headY = Math.sin(u * 0.5) * 0.12;
    face = 'focus';
  } else {
    // hands resting on the counter, a slow look round the lobby, a smile every so often
    limbs(A, 0.5, -0.85, 0.5, -0.85);
    idle(A, t, true);
    // the smile (closed-eye arcs) only while she looks at the door, so turned to the floor her eyes read
    if (fract(u / 11 + A.seed) < 0.22 && A.greetH < 0.75) face = 'happy';
  }
  if (g > 0) {
    // turned to the floor: the look-around shrinks to a gentle sway, the chin lifts so the face and tiara read
    const [tc, th] = deskTurn(P.root ? P.root.rotation.y : -Math.PI / 2);
    const gc = g, gh = clamp(A.greetH, 0, 1.05);
    Q.headY *= 1 - 0.7 * gh;
    Q.yaw += tc * gc;
    Q.headY += th * gh;
    Q.headX -= DESK_CHIN * gc;
  }
  // the task card: she turns toward the worker and holds it out in her right hand, then settles back (the phone wins)
  const r = phone > 0.3 ? 0 : cardReach(card, t);
  if (r > 0) {
    let y = yaw;
    while (y > Math.PI) y -= TAU;
    while (y < -Math.PI) y += TAU;
    y = clamp(y, -1.2, 1.2);
    const R = A.arm[1];
    // the arm comes up and out over the counter's ledge, so the card is held above it toward the worker
    R[0] = lerp(R[0], -1.8, r); R[1] = lerp(R[1], 0.15, r); R[2] = lerp(R[2], 0.5, r);
    Q.yaw += y * 0.35 * r; Q.headY = lerp(Q.headY, Q.headY * 0.7 + y * 0.2, r); // polish round 6: a look, not a full turn away
    Q.headX = lerp(Q.headX, 0.04, r);
    Q.pitch += 0.05 * r; Q.roll -= 0.03 * r;
    face = 'happy';
  }
  if (phone > 0) face = phonePose(A, phone, u, face);
  Q.sy *= 1 + (0.5 + 0.5 * Math.sin(u * TAU * 0.3)) * 0.014;
  Q.tail = spring(A, 'tail', Math.sin(u * 1.5) * 0.22, 60, 6, dt);
  Q.tip = spring(A, 'tip', Q.tail * 0.8 + Math.sin(u * 1.5 - 1) * 0.15, 50, 5, dt);
  Q.gillLift += Math.sin(u * 2) * 0.08;
  setFace(P, A, face);
  if (P.setEyes) P.setEyes(face === 'happy' || fract(u / (3.3 + A.seed * 1.4)) > 0.04);
  apply(P, A);
}

// ---------- the task card ----------
// card: { at } from sim.frontDesk.cards (sim seconds). How far the Secretary's arm is out at sim time now: up over the
// CARD_LEAD seconds before the hand-off, back down in half a second after it.
export function cardReach(card, now) {
  if (!card) return 0;
  const c = now - card.at;
  if (c < -CARD_LEAD || c > 0.6) return 0;
  return smooth(-CARD_LEAD, -CARD_LEAD * 0.4, c) * (1 - smooth(0.1, 0.6, c));
}
// The card's hop over the counter: it leaves her hand CARD_FLY seconds before the hand-off and lands in the worker's at
// it. Any hand held out is hidden under these wide heads from the floor camera, so the card itself rises above them and
// grows on the way. Returns null, or { k: 0..1 along the way, h: height in m, s: scale, tilt }. Pure.
export const CARD_FLY = 0.55;
export function cardFlight(card, now) {
  if (!card) return null;
  const u = (now - card.at) / CARD_FLY + 1;
  if (!(u >= 0 && u < 1)) return null;
  const up = Math.sin(u * Math.PI);
  return { k: smooth(0, 1, u), h: 0.42 + 0.62 * up, s: 1 + 1.1 * up, tilt: 0.22 * Math.sin(u * TAU) };
}
// The card the Secretary is busy with at time t (cards: sim.frontDesk.cards): the earliest one still in her hand (t before
// its hand-off, within CARD_LEAD of it), else the one she handed over most recently (up to 0.6 s ago, her arm coming
// back). So a second worker arriving right behind the first gets their own hand-off. Pure.
export function deskCard(cards, t) {
  let ahead = null, past = null;
  for (const c of cards) {
    if (t < c.at) { if (t >= c.at - CARD_LEAD && (!ahead || c.at < ahead.at)) ahead = c; }
    else if (t <= c.at + 0.6 && (!past || c.at > past.at)) past = c;
  }
  return ahead || past;
}
// What a worker holds: the card for CARD_HOLD seconds after it is handed over (cardAt, sim seconds). It shows over the
// hiring ticket and over a tool prop (a worker whose tool is already waiting heads straight off with it), and gives
// way only to the report parcel ('package').
export function cardCarry(carry, cardAt, now) {
  if (cardAt == null || carry === 'package') return carry;
  const c = now - cardAt;
  return c >= 0 && c < CARD_HOLD ? 'card' : carry;
}

// The Foreman's quiet-office loop (visual round 10): every 24 s of his own clock he sips from his mug, shuffles the
// papers on his clipboard, gives a big yawn and has a happy look round the room; between beats the relaxed idle above
// plays. Arms are blended in and out of each beat (env), so nothing snaps. Pure function of u: no state, no random.
const FM_LOOP = 24;
function foremanIdle(A, u, face) {
  const c = fract(u / FM_LOOP) * FM_LOOP;
  const env = (a, b) => smooth(a, a + 0.6, c) * (1 - smooth(b - 0.6, b, c));
  const L = A.arm[0], R = A.arm[1];
  // sip: the mug (right hand) comes up to the mouth, head tips back, eyes close contentedly
  const sip = env(0.5, 3.6);
  if (sip > 0) {
    const tilt = smooth(1.2, 1.8, c) * (1 - smooth(2.6, 3.1, c));
    R[0] = lerp(R[0], -1.95 - tilt * 0.15, sip); R[2] = lerp(R[2], 0.42, sip); R[1] = lerp(R[1], -0.25, sip);
    Q.headX -= 0.1 * sip + 0.08 * tilt; Q.headY *= 1 - sip;
    if (tilt > 0.3) face = 'happy';
  }
  // papers: the clipboard (left hand) comes up in front, flicked through twice, head down to read
  const pap = env(6.5, 10);
  if (pap > 0) {
    const flick = Math.pow(Math.max(0, Math.sin((c - 6.5) * TAU * 0.9)), 3);
    L[0] = lerp(L[0], -1.35 - flick * 0.12, pap); L[2] = lerp(L[2], -0.42 + flick * 0.1, pap);
    R[0] = lerp(R[0], -1.25 + flick * 0.25, pap); R[2] = lerp(R[2], 0.35 + flick * 0.15, pap);
    Q.headX += 0.2 * pap; Q.headY *= 1 - pap; Q.headZ += flick * 0.05 * pap;
    face = pap > 0.5 ? 'focus' : face;
  }
  // yawn: arms stretch out and up, head back, mouth round, then a little shake
  const yawn = env(13, 15.8);
  if (yawn > 0) {
    L[0] = lerp(L[0], -0.35, yawn); L[2] = lerp(L[2], -1.7, yawn);
    R[0] = lerp(R[0], -0.35, yawn); R[2] = lerp(R[2], 1.7, yawn);
    Q.headX -= 0.22 * yawn; Q.headY *= 1 - yawn; Q.sy *= 1 + 0.035 * yawn; Q.pitch -= 0.05 * yawn;
    Q.headZ += Math.sin(c * 9) * 0.04 * smooth(15, 15.4, c);
    if (yawn > 0.5) face = 'surprised';
  }
  // a happy look round the office: a slow sweep left to right, beaming
  const look = env(18.5, 22);
  if (look > 0) {
    Q.headY = lerp(Q.headY, Math.sin((c - 18.5) / 3.5 * Math.PI * 1.5) * 0.5, look);
    Q.headX -= 0.06 * look;
    if (look > 0.4) face = 'happy';
  }
  return face;
}
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- clips for the animation lab ----------
// Each clip describes a fake worker over time; poseClip() replays it from 0 at a fixed 1/60 s step so a frozen time
// (?t=) is the same pose on every load.
export const CLIPS = {
  idle: { label: 'Idle' },
  walk: { label: 'Walk' },
  hurry: { label: 'Hurry' },
  startstop: { label: 'Start and stop', len: 3 },
  carry: { label: 'Carry report' },
  archive: { label: 'Archive', station: 'archive' },
  antenna: { label: 'Radio Room', station: 'antenna' },
  engine: { label: 'Engine Room', station: 'engine' },
  switchboard: { label: 'Switchboard', station: 'switchboard' },
  planning: { label: 'Planning', station: 'planning' },
  workbench: { label: 'Assembly Line', station: 'workbench' },
  desk: { label: 'Crew Desks' },
  office: { label: 'Generic', station: 'office' },
  deliver: { label: 'Shipping', len: 2.2 },
  think: { label: 'Thinking' },
  rest: { label: 'Break' },
  error: { label: 'Error', len: 2.4 },
  celebrate: { label: 'Celebrate', len: 2.4 },
  spawn: { label: 'Spawn', len: 1.6 },
  exit: { label: 'Exit', len: 2.4 },
  'fm-idle': { label: 'Foreman idle', foreman: 'idle' },
  'fm-typing': { label: 'Foreman typing', foreman: 'typing' },
  'fm-dispatch': { label: 'Foreman hiring', foreman: 'dispatching' },
  'fm-think': { label: 'Foreman thinking', foreman: 'thinking' },
  'fm-report': { label: 'Foreman report', foreman: 'idle', len: 2.4 },
  'fm-phone': { label: 'Foreman on the phone', foreman: 'idle', phone: true, len: 3.4 },
  'dn-idle': { label: 'Secretary idle', desk: 'idle' },
  'dn-typing': { label: 'Secretary typing', desk: 'typing' },
  'dn-phone': { label: 'Secretary on the phone', desk: 'idle', phone: true, len: 3.4 },
  'dn-card': { label: 'Secretary hands a card', desk: 'idle', card: true, len: 3 },
  // the other side of dn-card: the worker takes it at the same moment (1.2 s), holds it up, lowers it and walks off
  'dn-take': { label: 'Worker takes the card', len: 3.4 },
};
const CARRY_FOR = { archive: 'book', workbench: 'wrench', engine: 'laptop', antenna: 'radio', planning: 'clipboard', switchboard: 'plug' };

// The fake worker for a clip at time t (mutates and returns w).
export function clipWorker(name, t, w) {
  const C = CLIPS[name] || {};
  const len = C.len || 1e9;
  const tt = C.len ? t % len : t;
  w.path = w.path || [];
  w.path.length = 0;
  w.state = 'idle'; w.cur = null; w.carry = null; w.appear = 1; w.alpha = 1; w.face = 0; w.spot = null;
  w.blink = fract(t / 3.7) < 0.04 ? -0.1 : 1;
  let speed = 0;
  if (name === 'walk' || name === 'carry') speed = 235;
  if (name === 'hurry') speed = 235 * 2.8;
  if (name === 'startstop') speed = tt > 0.6 && tt < 1.8 ? 235 : 0;
  if (name === 'dn-take') speed = tt > 2.3 ? 235 : 0;
  if (speed) { w.path.length = 1; w.path[0] = 1; }
  if (name === 'carry') { w.carry = 'package'; w.cur = { kind: 'deliver', t: 0 }; }
  if (C.station) { w.state = 'work'; w.cur = { kind: 'tool', station: C.station, result: null }; w.carry = CARRY_FOR[C.station] || null; }
  if (name === 'desk') w.spot = { room: 'pods', desk: 0 };
  if (name === 'dn-take') w.carry = 'ticket';
  if (name === 'think') { w.state = 'think'; w.cur = { kind: 'think' }; }
  if (name === 'rest') { w.state = 'break'; w.cur = { kind: 'break' }; w.carry = 'cup'; }
  if (name === 'error') { w.state = 'work'; w.cur = w._errAct || (w._errAct = { kind: 'tool', station: 'engine', result: null }); w.carry = 'laptop'; w.cur.result = tt > 0.6 ? 'error' : null; if (tt < 0.05) w._errAct = null; }
  if (name === 'deliver' || name === 'celebrate') {
    // sim timing: the box drops 0.35 s after arriving, the action ends at 0.9 s
    const act = w._del || (w._del = { kind: 'deliver', t: 0, dropped: false });
    act.t = name === 'celebrate' ? 0.3 + tt : tt - 0.5;
    if (act.t < 0) { w.cur = null; w.carry = 'package'; }
    else { act.dropped = act.t > 0.35; w.cur = act.t > 0.9 ? null : act; w.carry = act.dropped ? null : 'package'; }
  }
  if (name === 'spawn') { w.appear = clamp((tt - 0.3) * 3, 0, 1); }
  if (name === 'exit') { w.cur = { kind: 'exit' }; w.alpha = clamp(1 - (tt - 1.4) / 0.5, 0, 1); }
  w.x = (w.x || 0); w.y = w.y || 0;
  w._speed = speed;
  return w;
}

// A clip player: step(t, dt) advances the clip on parts P. poseClip() replays from 0 to t at a fixed 1/60 s step on a
// fresh struct, so a frozen time (?t=) is the same pose on every load.
export function clipPlayer(P, name, id = 'lab') {
  const C = CLIPS[name] || {};
  const A = createAnim(id + ':' + name, P);
  A.lab = true; // the animation lab keeps the model's own scale (no FOREMAN_FLOOR_SCALE)
  const w = { x: 0, y: 0 }, f = { state: C.foreman || 'idle', blink: 1 };
  const d = { work: C.desk === 'typing' ? 'lab' : null, typingUntil: 0 }, call = { at: 0.3, dur: CALL_TIME };
  const card = { at: 1.2 }; // dn-card: the hand-off, a little to her right (yaw 0.7)
  let fired = false;
  return {
    A, w,
    step(s, dt) {
      // phone clips: the handset rides the right hand (the lab sets the carry from w.carry)
      const phone = C.phone ? callEnv(call, C.len ? s % C.len : s) : 0;
      w.carry = phone > 0.3 ? 'phone' : null;
      if (C.card) {
        // the card rides her hand until the hand-off, then is gone (the worker has it)
        const tt = C.len ? s % C.len : s;
        if (tt >= card.at - CARD_LEAD && tt < card.at) w.carry = 'card';
        animateFrontDesk(P, A, d, tt, dt, phone, card, 0.7);
        return;
      }
      if (C.desk) { animateFrontDesk(P, A, d, s, dt, phone); return; }
      if (C.foreman) {
        const tt = C.len ? s % C.len : s;
        if (name === 'fm-report' && tt < 0.4) fired = false;
        const report = name === 'fm-report' && tt >= 0.4 && !fired;
        if (report) fired = true;
        f.blink = fract(s / 4.1) < 0.035 ? -0.1 : 1;
        animateForeman(P, A, f, s, dt, report, phone);
        return;
      }
      clipWorker(name, s, w);
      // dn-take: the card lands at the same 1.2 s as dn-card's hand-off (A.cardAt in clip seconds, like the scene's sim time)
      if (name === 'dn-take') { const tt = s % C.len; A.cardAt = tt >= card.at ? s - tt + card.at : null; }
      w.x += w._speed * dt; // walk in place: distance is fed in, the root stays put
      animateWorker(P, A, w, s, dt, 1);
      if (name === 'dn-take') w.carry = cardCarry(w.carry, A.cardAt, s); // what the lab shows in the hand
    },
  };
}
export function poseClip(P, name, t, id = 'lab') {
  const pl = clipPlayer(P, name, id), step = 1 / 60;
  const n = Math.round(t / step);
  for (let i = 0; i <= n; i++) pl.step(i * step, step);
  return pl;
}

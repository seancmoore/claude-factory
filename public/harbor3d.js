// The harbor on the river in the block view: a cargo ship that shows how the watch over saved ideas is doing. The page's
// harbor panel sets globalThis.factoryHarbor = { state, waiting, sent, building }; this file only reads it.
//   locked: dark under a tarp, a chain and a lit padlock sign; checking: out along the river and back, lamp turning;
//   cargo: the crane lands one crate for each waiting idea; sent: a small truck takes one to that factory; trouble: a red lamp.
// The first half (Harbor) is plain numbers: Node tests it and the Blueprint reads its words. The second (HarborArt)
// draws it, with the shapes and materials city.js hands over, so this file needs no three.js of its own.
// Round the berth stand a pier with the harbor office, a light and a flag; ropes and a gangway hold the ship while it is moored.

const STATES = ['locked', 'idle', 'checking', 'cargo', 'trouble'];
export const MAX_CRATES = 8; // drawn; the label always says the true number
export const BERTH = { x: -2.8, z: -17.75 }, LANE = { x: -2.2, z: -18.95, end: 34, swing: 0.65 }, FERRY_Z = -20.2; // the ship's way out lies between the near boats and the ferry; swing: how far off the lane it turns, in the middle of the river
// How much bigger the ship is than the shapes in parts(): its size, its hold, its wake, its label and its click area all follow.
const K = 1.2;
export const SHIP = { scale: K, half: 2.1 * K, wide: 0.47 * K }, VAN = { x: -3.0, z: -14.6, half: 0.48, wide: 0.18 };
const CRANE = { x: 1.7, z: -16.3 }, CARRY = 1.85, HOME = { x: -2.2, z: -17.5, y: 2.35 };
const CW = 0.42, CH = 0.28, CD = 0.3, DECK_Y = 0.38, BED_Y = 0.15;
const TURN_GAP = [LANE.x - SHIP.half - 1.9, LANE.x + SHIP.half + 1.4]; // the ferry's x while the ship swings round in front of the quay: not in here
// What stands still round the berth, clear of the ship's way out, the crates and the walkers (z -16.25 and nearer the street).
// PIER: its deck; way: the gap in the quay's railing on to it. GANGWAY: beside the house, aft of the first crate. LINES: from the
// ship (its own shapes' metres) to the bollards on the coping, stern line, spring, spring, bow line.
export const PIER = { x0: -8.4, x1: -5.8, z0: -18.15, z1: -16.98, y: 0.27, way: [-6.75, -6.05] }, OFFICE = { x: -7.42, z: -17.68, w: 0.96, d: 0.66 };
export const GANGWAY = { x: -3.81, half: 0.13, way: [-4.0, -3.62] }, BOLLARD = { z: -16.95, xs: [-5.55, -4.3, -1.45, 0.1] };
const LINES = [[-1.86, 0], [-1.86, 1], [1.42, 2], [1.42, 3]], LINE_Z = 0.33;
const COLOURS = ['crateA', 'crateB', 'craneB', 'crateC'];

export function readHarbor(h = globalThis.factoryHarbor) {
  const n = (v) => Math.max(0, Math.floor(Number(v) || 0)), state = h && STATES.includes(h.state) ? h.state : 'locked';
  return { state, waiting: state === 'locked' ? 0 : n(h.waiting), sent: n(h && h.sent), building: Math.min(2, n(h && h.building)) };
}
export function harborWords({ state, waiting }) {
  if (state === 'locked') return 'Locked';
  if (state === 'checking') return 'Checking';
  if (state === 'trouble') return 'Needs a look';
  return waiting ? `${waiting} new idea${waiting === 1 ? '' : 's'}` : 'No new ideas';
}
// The harborer's place on the ship, in its own shapes' metres: the bow deck. He is larger than life (about 1.5 m, and his
// hat bigger still): at a true 0.7 m he would be a speck in the town view, and at 1 m only his head could be made out. scene3d.js puts him there as a child of `ship`.
export const HARBORER = { x: 1.81, y: 0.475, z: 0, size: 1.75, hat: 1.7 };
// He turns with the ship, and on the way home, when its other side faces the town, he turns on his heel to the quay.
export const harborerYaw = (leg) => (leg === 'west' ? Math.PI : 0);
// His tag: the name, and the role unless the name already says it.
export const harborerTag = (name) => [name, /^(the )?harborer$/i.test(name.trim()) ? '' : 'Harborer'];
export const openHarbor = () => globalThis.dispatchEvent(new CustomEvent('harbor:open'));

const ease = (u) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };
const mix = (a, b, u) => a + (b - a) * u;
export const deckSlot = (i) => [(-0.4 + (i % 4) * 0.46) * K, DECK_Y * K + CH * (i >> 2), 0]; // on the ship: its hold grows with it, the crates do not
export const quaySlot = (i) => [-3.4 + (i % 4) * 0.55, 0.02 + CH * (i >> 2), CRANE.z - 0.17];
// the crane's hook goes round its foot: angle from due west (toward the street is +), reach, height of the load's top
const polar = ([x, y, z]) => [Math.atan2(z - CRANE.z, CRANE.x - x), Math.hypot(x - CRANE.x, z - CRANE.z), y];

// The van's round to factory b, as points 0.06 m apart, on the right-hand side of the streets that are there: down the
// boulevard, round the end of its middle strip, back up, and past its own place on the ring road, into which it reverses.
export function vanRoute(b) {
  const pts = [], Z = VAN.z, W = 0.7, put = (x, z) => { const q = pts[pts.length - 1]; if (!q || Math.hypot(x - q[0], z - q[1]) > 1e-6) pts.push([x, z]); };
  const line = (x, z) => { const q = pts[pts.length - 1], n = Math.ceil(Math.hypot(x - q[0], z - q[1]) / 0.06), [a, c] = q; for (let k = 1; k <= n; k++) put(mix(a, x, k / n), mix(c, z, k / n)); };
  const arc = (cx, cz, r, a, e) => { const n = Math.ceil(Math.abs(e - a) * r / 0.06); for (let k = 0; k <= n; k++) { const t = mix(a, e, k / n); put(cx + Math.cos(t) * r, cz + Math.sin(t) * r); } };
  const Q = Math.PI / 2;
  let stop = 0;
  put(VAN.x, Z); line(-W - 0.7, Z); arc(-W - 0.7, Z + 0.7, 0.7, -Q, 0);
  if (b === 2) { // past the nose of factory 1's truck, which stands across this lane
    line(-W, -1.5);
    for (let z = -1.5; z <= 1.5; z += 0.04) put(-W + ease((z + 1.5) / 1.2) - ease((z - 0.3) / 1.2), z);
    line(-W, 13.1); arc(0, 13.1, W, 2 * Q, 0); line(W, 7.8); stop = pts.length - 1;
  } else {
    if (b === 0) { line(-W, -2.5); stop = pts.length - 1; }
    line(-W, -1.42); arc(0, -1.42, W, 2 * Q, 0);
    if (b === 1) { line(W, -7.8); stop = pts.length - 1; }
  }
  line(W, Z + 0.7); arc(W + 0.7, Z + 0.7, 0.7, 2 * Q, 3 * Q); line(2.6, Z);
  const turn = pts.length - 1;
  line(VAN.x, Z);
  return { pts, stop, turn, kerb: [b ? 1.85 : -1.8, 0.02, b === 0 ? -2.5 : b === 1 ? -7.8 : 7.8] };
}
const ROUTES = [];

// Where everything in the harbor is. step() moves it on, rest() puts it straight into its end state.
export class Harbor {
  constructor(h = readHarbor()) { this.colour = 0; this.rest(h); }
  crate(at = 1) { return { role: COLOURS[this.colour++ % COLOURS.length], size: at }; }
  rest(h) {
    this.now = h; this.landed = h.waiting; this.off = 0;
    this.deck = []; this.quay = Array.from({ length: Math.min(MAX_CRATES, h.waiting) }, () => this.crate());
    this.sends = []; this.job = null; this.held = null; this.dropped = []; // dropped: crates on a factory's kerb, about to be taken in
    this.hook = polar([HOME.x, HOME.y, HOME.z]);
    this.van = { x: VAN.x, z: VAN.z, a: 0, at: 0, v: 0, crate: null, route: null };
    this.leg = 'slide'; this.u = h.state === 'checking' ? 1 : 0; this.v = 0; this.home = false;
    this.ship = { x: 0, z: 0, a: 0 }; this.place();
  }
  get lamp() { const s = this.now.state; return s === 'locked' ? 'off' : s === 'trouble' ? 'red' : s === 'checking' ? 'turning' : 'on'; }
  get moored() { return this.leg === 'slide' && this.u === 0; }
  get resting() { return this.moored && !this.deck.length && !this.job && !this.sends.length && !this.van.route && !this.dropped.length; }
  get have() { return this.quay.length + this.deck.length + (this.held ? 1 : 0) - this.sends.length; }
  read(h) {
    const was = this.now;
    // unlocked: what lies here is simply there, only a check is seen to start
    if (was.state === 'locked' && this.resting) { this.rest(h); if (h.state === 'checking') { this.u = 0; this.place(); } return; }
    this.now = h;
    for (let k = Math.min(3, h.sent - was.sent); k > 0 && h.state !== 'locked'; k--) if (this.sends.length < 3) this.sends.push(h.building);
    if (h.waiting !== was.waiting || h.sent !== was.sent) this.off = 0;
    this.landed = h.state === 'trouble' && this.moored ? h.waiting : Math.min(this.landed, h.waiting); // above it: ideas that are still to come in by ship
  }
  step(dt, { ferry = 99, truck = false } = {}) {
    this.stepCrates(dt); this.stepCrane(dt); this.stepShip(dt, ferry); this.stepVan(dt, truck);
  }

  // Crates that come and go without the crane: new ones on the ship's deck, and a pile put right after a decision.
  stepCrates(dt) {
    const want = Math.min(MAX_CRATES, this.now.waiting), grow = (c) => { c.size = Math.min(1, c.size + dt * 2.5); };
    if (this.now.waiting > this.landed && this.home) { while (this.have < want) this.deck.push(this.crate(0)); this.landed = this.now.waiting; }
    this.deck.forEach(grow); this.quay.forEach(grow);
    // one too many goes at any time: beside a full quay the crane cannot land it, and with it on deck the ship never sails for the rest
    this.off = !this.job && (this.have > want || (this.have < want && this.now.waiting <= this.landed)) ? this.off + dt : 0;
    if (this.off > 0.6) { // a moment's patience: `sent` and `waiting` may arrive one after the other
      if (this.have < want) this.quay.push(this.crate(0));
      else { const list = this.deck.length ? this.deck : this.quay, c = list[list.length - 1]; if (!c) this.sends.length = 0; else if ((c.size -= dt * 7) <= 0) list.pop(); }
    }
    for (const d of this.dropped) { d.t += dt; if (d.t > 2.2) d.size = Math.max(0, 1 - (d.t - 2.2) * 2); }
    if (this.dropped.length && !this.dropped[0].size) this.dropped.shift();
  }

  // One lift at a time: land a crate from the ship, or load one on the van. Each leg is [reach for, act at its end].
  stepCrane(dt) {
    if (!this.job) {
      if (this.deck.length && this.moored && this.quay.length < MAX_CRATES) this.lift('land', deckSlot(this.deck.length - 1).map((v, i) => v + [BERTH.x, 0, BERTH.z][i]), quaySlot(this.quay.length));
      else if (this.sends.length && !this.van.route && !this.van.crate) { if (!this.quay.length) this.quay.push(this.crate(0)); this.lift('load', quaySlot(this.quay.length - 1), [VAN.x - 0.16, BED_Y, VAN.z]); }
      else if (Math.abs(this.hook[2] - HOME.y) > 0.01) this.job = { kind: 'home', legs: [[polar([HOME.x, HOME.y, HOME.z])]], from: this.hook, u: 0 };
      else return;
    }
    const J = this.job, [to, act] = J.legs[0], f = J.from, T = Math.max(0.25, Math.abs(to[0] - f[0]) / 0.55, Math.abs(to[1] - f[1]) / 1.6, Math.abs(to[2] - f[2]) / 1.5);
    J.u = Math.min(1, J.u + dt / T);
    this.hook = f.map((v, i) => mix(v, to[i], ease(J.u)));
    if (J.u < 1) return;
    if (act === 'take') { this.held = (J.kind === 'land' ? this.deck : this.quay).pop() || this.crate(); this.held.size = 1; }
    if (act === 'drop') { if (J.kind === 'land') this.quay.push(this.held); else { this.van.crate = this.held; this.van.b = this.sends.shift() ?? 0; } this.held = null; }
    J.legs.shift(); J.from = to; J.u = 0;
    if (!J.legs.length) this.job = null;
  }
  lift(kind, a, b) {
    const at = (p, y) => { const q = polar(p); q[2] = y ?? p[1] + CH; return q; };
    this.job = { kind, from: this.hook, u: 0, legs: [[at(a, CARRY)], [at(a), 'take'], [at(a, CARRY)], [at(b, CARRY)], [at(b), 'drop'], [at(b, CARRY)]] };
  }

  // Out sideways into the lane, east past the last boat, round, back west, round in front of the quay, and in.
  stepShip(dt, ferry) {
    const owed = this.now.waiting > this.landed, away = (this.now.state === 'checking' || owed) && !this.deck.length;
    if (this.leg === 'slide') {
      const go = away && !(this.job && this.job.kind === 'land') ? 1 : -1;
      this.u = Math.max(0, Math.min(1, this.u + (go * dt) / 4.5));
      if (this.u === 1) { this.leg = 'east'; this.home = false; this.s = LANE.x; this.v = 0; } else if (this.u === 0) this.home = false;
    } else if (this.leg === 'east' || this.leg === 'west') {
      const east = this.leg === 'east', left = east ? LANE.end - this.s : this.s - LANE.x, top = this.now.state === 'checking' ? 1.7 : 2.6;
      this.v = Math.min(this.v + 0.4 * dt, top, Math.sqrt(0.8 * Math.max(0, left)) + 0.03);
      this.s += (east ? 1 : -1) * Math.min(left, this.v * dt);
      if (left < 0.01 && (east || !this.ferryNear(ferry))) { this.leg = east ? 'turnE' : 'turnW'; this.u = 0; this.v = 0; if (east) this.home = true; }
    } else if ((this.u += dt / 7) >= 1) {
      const west = this.leg === 'turnW';
      this.u = 1; this.leg = west ? (away ? 'east' : 'slide') : 'west';
      if (west && away) this.home = false;
    }
    this.place();
  }
  place() {
    const S = this.ship, e = ease(this.u), turn = this.leg === 'turnE' || this.leg === 'turnW';
    if (this.leg === 'slide') { S.x = mix(BERTH.x, LANE.x, e); S.z = mix(BERTH.z, LANE.z, e); S.a = 0; }
    else { S.x = turn ? (this.leg === 'turnE' ? LANE.end : LANE.x) : this.s; S.z = LANE.z - (turn ? LANE.swing * Math.sin(Math.PI * e) : 0); S.a = turn ? Math.PI * (e + (this.leg === 'turnW' ? 1 : 0)) : this.leg === 'east' ? 0 : Math.PI; }
  }
  ferryNear(x) { return x > TURN_GAP[0] && x < TURN_GAP[1]; }
  // How fast the ferry goes: it waits while the ship swings round, and hurries out of the way of a ship that is waiting.
  ferryPace(x) {
    if (this.leg === 'turnW') return x > TURN_GAP[0] - 0.6 && x < TURN_GAP[1] ? 0 : 1;
    return this.leg === 'west' && this.s < 14 && this.ferryNear(x) ? 2.2 : 1;
  }

  stepVan(dt, truck) {
    const V = this.van;
    if (!V.route) { if (!V.crate || this.job) return; V.route = ROUTES[V.b] || (ROUTES[V.b] = vanRoute(V.b)); V.at = V.v = V.wait = 0; }
    const { pts, stop, turn, kerb } = V.route, STEP = 0.06, i = Math.min(pts.length - 1, Math.floor(V.at)), next = V.crate ? stop : i < turn ? turn : pts.length - 1;
    // factory 1's truck is out on its lane across the boulevard: wait before it
    let left = (next - V.at) * STEP;
    if (truck && i < turn) for (let k = i; k < Math.min(turn, i + 50); k++) if (Math.abs(pts[k][1]) < 1.9 && Math.abs(pts[i][1]) >= 1.9) { left = Math.min(left, (k - i) * STEP - 0.4); break; }
    if (left > 0.02) {
      V.v = Math.min(V.v + 1.4 * dt, i >= turn ? 1.1 : 2.1, Math.sqrt(2.4 * left) + 0.03);
      V.at = Math.min(next, V.at + (V.v * dt) / STEP);
    } else if (next - V.at < 0.5) {
      V.v = 0; V.wait += dt;
      if (V.wait > 0.5 && V.crate) { V.wait = 0; this.dropped.push({ ...V.crate, t: 0, from: [V.x, BED_Y, V.z], to: kerb, size: 1 }); V.crate = null; }
      else if (next === turn && V.wait > 0.3) { V.wait = 0; V.at = turn + 0.01; }
      else if (next === pts.length - 1) { V.route = null; V.x = VAN.x; V.z = VAN.z; V.a = 0; return; }
    } else V.v = 0;
    vanPose(V.route, V.at, V);
  }
}
// The van at point `at` of its route: its two axles follow the line, so it turns like a car. Backwards it looks ahead still.
export function vanPose({ pts, turn }, at, out = {}) {
  const P = (k) => { const c = Math.max(0, Math.min(pts.length - 1, k)), i = Math.floor(c), n = pts[Math.min(pts.length - 1, i + 1)], u = c - i, x = mix(pts[i][0], n[0], u), z = mix(pts[i][1], n[1], u); return k < 0 ? [x + k * 0.06, z] : [x, z]; };
  if (at >= turn) { [out.x, out.z] = P(at); out.a = 0; return out; }
  const r = P(at - 4), f = at + 4 > turn ? [P(turn)[0] + (at + 4 - turn) * 0.06, P(turn)[1]] : P(at + 4);
  out.x = (r[0] + f[0]) / 2; out.z = (r[1] + f[1]) / 2; out.a = Math.atan2(-(f[1] - r[1]), f[0] - r[0]);
  return out;
}

// ---------- drawing ----------
// Small shapes used twice, each pushed on to a list of parts, all facing the street (+z).
const anchor = (out, { TM, BOX }, x, y, z, s, role, glow) => { // s: its height
  out.push([BOX, TM(x, y, z, 0.1 * s, 0.84 * s, 0.1 * s), role, glow], [BOX, TM(x, y + 0.24 * s, z, 0.46 * s, 0.1 * s, 0.1 * s), role, glow], [BOX, TM(x, y + 0.44 * s, z, 0.17 * s, 0.17 * s, 0.1 * s, 0, 0, Math.PI / 4), role, glow]);
  for (let k = 0; k < 6; k++) { const a = Math.PI * (1.08 + 0.168 * k); out.push([BOX, TM(x + Math.cos(a) * 0.38 * s, y - 0.06 * s + Math.sin(a) * 0.38 * s, z, 0.23 * s, 0.11 * s, 0.1 * s, 0, 0, a + Math.PI / 2), role, glow]); }
};
const buoy = (out, { TM, BOX }, x, y, z, r) => { for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * 2 * Math.PI; out.push([BOX, TM(x + Math.cos(a) * r, y + Math.sin(a) * r, z, r * 0.86, r * 0.46, 0.035, 0, 0, a + Math.PI / 2), (k >> 1) % 2 ? 'craneA' : 'ferry']); } };
const flag = (out, { TM, BOX }, x, y, z, w, h, role) => { for (let k = 0; k < 3; k++) for (const s of [-1, 0, 1]) out.push([BOX, TM(x + (k + 0.5) * (w / 3), y + s * (h / 3) + [0.01, -0.01, 0.012][k], z + (k % 2 ? 0.012 : -0.012), w / 3 + 0.004, h / 3, 0.012, k % 2 ? 0.25 : -0.25), s ? role : 'ferry']); };
const bar = ({ THREE, BOX }, a, b, w, role) => { const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), L = d.length(); return [BOX, new THREE.Matrix4().compose(p.addScaledVector(d, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(w, L, w)), role]; };

// The pier west of the berth: the harbor office with its lit window and a sign, a light, a flag, barrels and a net; and the bollards.
function quayProps({ TM, BOX, CYL8, CYL10, BALL6 }) {
  const out = [], kit = { TM, BOX }, { x0, x1, z0, z1, y, way } = PIER, { x, z, w, d } = OFFICE, n = 13, step = (x1 - x0) / n, cz = (z0 + z1) / 2, Q = Math.PI / 4;
  for (let k = 0; k < n; k++) out.push([BOX, TM(x0 + (k + 0.5) * step, y - 0.03, cz, step - 0.02, 0.06, z1 - z0), k % 3 === 1 ? 'bench' : 'boatWood']);
  for (const s of [z0 + 0.05, z1 - 0.25]) out.push([BOX, TM((x0 + x1) / 2, y - 0.1, s, x1 - x0 - 0.04, 0.1, 0.08), 'bench']);
  for (const px of [x0, (x0 + x1) / 2, x1]) out.push([CYL8, TM(px, 0.17, z0, 0.07, 0.44, 0.07), 'bench'], [CYL8, TM(px, 0.41, z0, 0.08, 0.04, 0.08), 'craneB']);
  for (const [k, sz] of [[0, 1], [1, 2]]) out.push([BOX, TM((way[0] + way[1]) / 2, [0.05, 0.11][k], [-16.47, -16.6][k], way[1] - way[0], [0.08, 0.2][k], 0.14 * sz), 'boatWood']); // two steps up
  // the office: cream walls on a dark foot, a red gable roof, a lit window and a door on the street side
  const top = y + 0.56, front = z + d / 2;
  out.push([BOX, TM(x, y + 0.04, z, w + 0.05, 0.08, d + 0.05), 'iron'], [BOX, TM(x, y + 0.3, z, w, 0.52, d), 'ferry'], [BOX, TM(x, top, z, w - 0.01, d * Math.SQRT1_2, d * Math.SQRT1_2, 0, Q), 'ferry']);
  for (const s of [-1, 1]) out.push([BOX, TM(x, top + d / 4 - 0.01, z + s * (d / 4 + 0.05), w + 0.18, 0.05, d * Math.SQRT1_2 + 0.12, 0, s * Q), 'craneA']);
  out.push([BOX, TM(x - 0.17, y + 0.33, front, 0.46, 0.32, 0.03), 'craneA'], [BOX, TM(x - 0.17, y + 0.33, front + 0.012, 0.38, 0.24, 0.02), 'boatWin', 1.35], [BOX, TM(x - 0.17, y + 0.33, front + 0.02, 0.025, 0.24, 0.02), 'craneA']);
  out.push([BOX, TM(x + 0.29, y + 0.26, front, 0.22, 0.4, 0.03), 'tugHull'], [BOX, TM(x + 0.29, y + 0.36, front + 0.012, 0.12, 0.12, 0.02), 'boatWin', 1.2], [BOX, TM(x + w / 2, y + 0.33, z, 0.02, 0.22, 0.3), 'boatWin', 1.3]);
  // its sign: a lit anchor on a dark board over the ridge
  const sy = top + d / 2 + 0.27;
  for (const s of [-1, 1]) out.push([BOX, TM(x + s * 0.2, sy - 0.2, z - 0.04, 0.04, 0.5, 0.04), 'iron']);
  out.push([BOX, TM(x, sy, z, 0.6, 0.54, 0.05), 'craneB'], [BOX, TM(x, sy, z + 0.02, 0.53, 0.47, 0.04), 'cabDark']); anchor(out, kit, x, sy, z + 0.05, 0.4, 'festA', 1.7);
  // the harbor light: a banded post with a green lamp, on the pier's outer corner
  const lx = x0 + 0.14, lz = z0 + 0.18;
  for (let k = 0; k < 5; k++) out.push([CYL8, TM(lx, y + 0.1 + k * 0.2, lz, 0.1 - k * 0.008, 0.2, 0.1 - k * 0.008), k % 2 ? 'ferry' : 'craneA']);
  out.push([CYL8, TM(lx, y + 1.01, lz, 0.13, 0.03, 0.13), 'iron'], [BALL6, TM(lx, y + 1.11, lz, 0.09, 0.1, 0.09), 'crateC', 2.4], [CYL8, TM(lx, y + 1.22, lz, 0.08, 0.04, 0.08), 'iron']);
  out.push([CYL8, TM(x1 - 0.12, y + 0.68, z0 + 0.14, 0.022, 1.36, 0.022), 'craneB']); flag(out, kit, x1 - 0.11, y + 1.2, z0 + 0.14, 0.46, 0.3, 'craneA');
  // three barrels, and a net hung up to dry with its floats
  const keg = (bx, by, bz, role, a = 0) => { out.push([CYL10, TM(bx, by, bz, 0.1, 0.26, 0.1, 0, 0, a), role]); for (const e of [-0.07, 0.07]) out.push([CYL10, TM(bx - Math.sin(a) * e, by + Math.cos(a) * e, bz, 0.107, 0.025, 0.107, 0, 0, a), 'iron']); };
  keg(-6.78, y + 0.13, -17.95, 'crateB'); keg(-6.55, y + 0.13, -17.95, 'craneA'); keg(-6.66, y + 0.36, -17.95, 'boatWood', Math.PI / 2);
  const nx = -6.2, nz = -17.72, nw = 0.44;
  for (const s of [-1, 1]) out.push([BOX, TM(nx + s * nw / 2, y + 0.25, nz, 0.035, 0.5, 0.035), 'bench']);
  out.push([BOX, TM(nx, y + 0.48, nz, nw + 0.1, 0.035, 0.035), 'bench']);
  for (let k = 0; k < 9; k++) for (const s of [-1, 1]) { // crossing cords, cut off at the posts
    const c = (k - 4) * 0.09, lo = Math.max(-0.18, s * c - 0.18), hi = Math.min(0.18, s * c + 0.18); // the cord's x runs with s * its height
    if (hi - lo > 0.05) out.push([BOX, TM(nx + s * (lo + hi) / 2, y + 0.29 + (lo + hi) / 2 - s * c, nz + 0.02, 0.018, (hi - lo) * Math.SQRT2, 0.018, 0, 0, -s * Q), 'awnB']);
  }
  for (let k = 0; k < 4; k++) out.push([BALL6, TM(nx - 0.18 + k * 0.12, y + 0.1, nz + 0.03, 0.035, 0.035, 0.035), 'crateA']);
  for (const bx of BOLLARD.xs) out.push([CYL8, TM(bx, 0.32, BOLLARD.z, 0.06, 0.16, 0.06), 'iron'], [CYL8, TM(bx, 0.41, BOLLARD.z, 0.085, 0.04, 0.085), 'craneB']);
  return out;
}
// Ropes from the ship's bitts to the bollards, each with some slack, and a gangway with two rails and steps to the quay.
function mooring(kit) {
  const { TM, BOX } = kit, out = [], gx = GANGWAY.x, a = [-17.3, 0.46], b = [-16.74, 0.29];
  for (const [sx, i] of LINES) {
    const p = [BERTH.x + sx * K, 0.4 * K, BERTH.z + LINE_Z * K], q = [BOLLARD.xs[i], 0.35, BOLLARD.z], at = (t) => p.map((v, j) => mix(v, q[j], t) - (j === 1 ? 0.28 * t * (1 - t) : 0));
    for (let k = 0; k < 5; k++) out.push(bar(kit, at(k / 5), at((k + 1) / 5), 0.032, 'craneB'));
  }
  const mid = (a[0] + b[0]) / 2, tilt = Math.atan2(a[1] - b[1], b[0] - a[0]), L = Math.hypot(a[0] - b[0], a[1] - b[1]);
  out.push([BOX, TM(gx, (a[1] + b[1]) / 2, mid, GANGWAY.half * 2, 0.03, L, 0, tilt), 'boatWood']);
  for (const s of [-1, 1]) {
    const x = gx + s * (GANGWAY.half - 0.014);
    out.push([BOX, TM(x, (a[1] + b[1]) / 2 + 0.2, mid, 0.028, 0.028, L, 0, tilt), 'craneB']);
    for (const [z, y] of [a, b]) out.push([BOX, TM(x, y + 0.1, z + (z < mid ? 0.02 : -0.02), 0.028, 0.22, 0.028), 'craneB']);
  }
  for (const [z, h] of [[-16.65, 0.2], [-16.51, 0.1]]) out.push([BOX, TM(gx, h / 2 + 0.012, z, GANGWAY.half * 2, h, 0.15), 'boatWood']);
  return out;
}

// kit: { THREE, TM, rbox, slab, mergeParts, BOX, CYL8, CYL10, BALL6, OCT6 } from city.js. Everything is vertex coloured
// in the city's own two materials, so no shader is new; the crates, the rope and the hook are one instanced mesh.
export class HarborArt {
  constructor(city, kit, jib) {
    const { THREE } = kit, live = (m) => { m.userData.live = true; m.receiveShadow = true; return m; };
    this.city = city; this.plan = new Harbor(); this.key = ''; this.t = 0; this.shadow = false;
    this.group = new THREE.Group(); this.ship = new THREE.Group(); this.ship.scale.setScalar(K);
    city.group.add(this.group); this.group.add(this.ship);
    const P = this.parts(kit), mesh = (parts, to) => { const m = live(city.vc(parts)); to.add(m); return m; };
    this.hull = mesh(P.hull, this.ship); this.lit = mesh(P.lit, this.ship); this.locks = mesh(P.locks, this.ship); this.red = mesh(P.red, this.ship); this.lens = mesh(P.lens, this.ship);
    this.lens.position.set(-1.35, 1.27, 0);
    this.van = mesh(P.van, this.group);
    this.moor = mesh(mooring(kit), this.group); // ropes and gangway: only while the ship lies at the quay
    this.props = quayProps(kit); // these never move: they join the street's own mesh, no draw more
    city.street.push(...this.props);
    this.jib = mesh(jib.parts, this.group); this.jib.position.set(CRANE.x, 0, CRANE.z);
    this.at = jib.at; this.reach = Array.from({ length: 25 }, (_, k) => { const p = jib.at(k / 24); return [Math.hypot(p[0], p[2]), Math.atan2(p[2], -p[0]), p[1]]; });
    const box = kit.mergeParts(P.crate);
    city.painted.push(box);
    this.cargo = live(new THREE.InstancedMesh(box, city.vcMatI, 34));
    this.cargo.frustumCulled = false;
    this.group.add(this.cargo);
    this.o = new THREE.Object3D(); this.c = new THREE.Color(); this.up = new THREE.Vector3(0, 1, 0); this.d = new THREE.Vector3();
    this.draw();
  }
  parts({ TM, rbox, slab, BOX, CYL8, CYL10, BALL6 }) {
    const hull = [], lit = [], win = (x, y, z, w, h, d) => lit.push([BOX, TM(x, y, z, w, h, d), 'boatWin', 1.3]);
    // a coaster: a red boot top under a dark hull, a cream strake, a raised bow, an open hold and the house aft
    hull.push([slab(4.0, 0.86, 0.12, 0.42, 0.03, 6, 1), TM(0, -0.05, 0), 'tugHull'], [slab(4.2, 0.94, 0.24, 0.46, 0.03, 6, 1), TM(0, 0.06, 0), 'houseboat'], [slab(4.16, 0.9, 0.05, 0.45, 0.015, 6, 1), TM(0, 0.29, 0), 'craneB']);
    hull.push([slab(0.62, 0.8, 0.17, 0.4, 0.03, 6, 1), TM(1.74, 0.3, 0), 'houseboat'], [slab(0.6, 0.76, 0.03, 0.38, 0.01, 6, 1), TM(1.74, 0.46, 0), 'craneB'], [rbox(0.1, 0.03, 0.06, 0.01), TM(2.06, 0.4, 0), 'iron'], [rbox(0.1, 0.08, 0.3, 0.02), TM(1.43, 0.52, 0), 'iron']);
    for (const s of [-1, 1]) { hull.push([BOX, TM(0.29, 0.38, s * 0.26, 2.0, 0.12, 0.04), 'iron'], [BOX, TM(0.29 + s * 1.0, 0.38, 0, 0.04, 0.12, 0.56), 'iron']); for (const x of [-1.2, -0.2, 0.8]) hull.push([CYL8, TM(x, 0.17, s * 0.47, 0.06, 0.03, 0.06, 0, Math.PI / 2), 'tire']); }
    hull.push([BOX, TM(0.29, 0.345, 0, 1.96, 0.02, 0.5), 'boatWood']);
    hull.push([rbox(0.86, 0.36, 0.72, 0.05), TM(-1.38, 0.5, 0), 'tugCab'], [rbox(0.94, 0.04, 0.8, 0.02), TM(-1.38, 0.69, 0), 'boatRoof'], [rbox(0.56, 0.32, 0.6, 0.05), TM(-1.27, 0.86, 0), 'tugCab'], [rbox(0.66, 0.045, 0.7, 0.02), TM(-1.27, 1.04, 0), 'boatRoof']);
    hull.push([CYL10, TM(-1.72, 0.92, 0, 0.13, 0.46, 0.13), 'craneA'], [CYL10, TM(-1.72, 1.04, 0, 0.135, 0.08, 0.135), 'craneB'], [CYL10, TM(-1.72, 1.17, 0, 0.14, 0.05, 0.14), 'iron'], [CYL8, TM(-1.35, 1.14, 0, 0.05, 0.16, 0.05), 'iron']);
    win(-0.975, 0.9, 0, 0.01, 0.12, 0.46); for (const s of [-1, 1]) { win(-1.27, 0.9, s * 0.305, 0.4, 0.12, 0.01); for (const x of [-1.66, -1.38, -1.1]) win(x, 0.53, s * 0.365, 0.15, 0.11, 0.01); }
    lit.push([BALL6, TM(2.09, 0.45, 0, 0.045, 0.045, 0.045), 'festA', 1.8]);
    // rails along the hold with a lifebuoy on each, an anchor on either bow, bitts for the ropes, an ensign at the stern.
    // The bow deck between the winch (1.48) and the lamp on the stem (2.04) stays open: the harborer stands there (HARBORER)
    for (const s of [-1, 1]) {
      hull.push([BOX, TM(0.33, 0.52, s * 0.42, 1.98, 0.028, 0.028), 'craneB'], [BOX, TM(0.33, 0.43, s * 0.42, 1.98, 0.018, 0.018), 'craneB']);
      for (let k = 0; k <= 5; k++) hull.push([BOX, TM(-0.66 + k * 0.396, 0.43, s * 0.42, 0.028, 0.19, 0.028), 'craneB']);
      buoy(hull, { TM, BOX }, 0.92, 0.45, s * 0.45, 0.1); anchor(hull, { TM, BOX }, 1.74, 0.37, s * 0.425, 0.22, 'craneB');
      for (const x of [-1.86, 1.42]) hull.push([CYL8, TM(x, 0.38, s * LINE_Z, 0.045, 0.1, 0.045), 'iron']);
    }
    hull.push([CYL8, TM(-2.0, 0.66, 0.2, 0.014, 0.66, 0.014), 'craneB']); flag(hull, { TM, BOX }, -1.99, 0.88, 0.2, 0.3, 0.19, 'crateB');
    // locked: a tarp roped over the hold, dark panes, a chain across to the house and a board with a lit padlock over it
    const locks = [[rbox(1.96, 0.26, 0.72, 0.1, 2), TM(0.29, 0.46, 0), 'awnB'], [BOX, TM(-0.97, 0.9, 0, 0.02, 0.12, 0.46), 'glass']];
    for (const s of [-1, 1]) { locks.push([BOX, TM(-1.27, 0.9, s * 0.303, 0.4, 0.12, 0.01), 'glass']); for (const x of [-1.66, -1.38, -1.1]) locks.push([BOX, TM(x, 0.53, s * 0.363, 0.15, 0.11, 0.01), 'glass']); }
    for (const x of [-0.45, 0.05, 0.55, 1.05]) locks.push([BOX, TM(x, 0.47, 0, 0.025, 0.27, 0.735), 'craneB']);
    for (const x of [-0.12, 0.7]) locks.push([CYL8, TM(x, 0.8, 0.2, 0.022, 0.6, 0.022), 'iron']);
    locks.push([rbox(1.12, 1.0, 0.08, 0.05), TM(0.29, 1.4, 0.2), 'tire'], [rbox(0.5, 0.38, 0.05, 0.05), TM(0.29, 1.24, 0.25), 'festA', 1.5], [BOX, TM(0.29, 1.24, 0.28, 0.07, 0.15, 0.01), 'tire']);
    for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; locks.push([rbox(0.085, 0.085, 0.05, 0.02), TM(0.29 + Math.cos(a) * 0.15, 1.5 + Math.sin(a) * 0.17, 0.25), 'festA', 1.5]); }
    for (let k = 0; k <= 22; k++) { const t = k / 22; locks.push([BOX, TM(mix(-0.92, 1.5, t), 0.86 - 1.1 * t * (1 - t) - 0.24 * t, 0.42, 0.085, k % 2 ? 0.05 : 0.02, k % 2 ? 0.02 : 0.05), 'lampHead', 0.25]); }
    const red = [[CYL8, TM(-1.35, 1.24, 0, 0.09, 0.05, 0.09), 'iron'], [BALL6, TM(-1.35, 1.36, 0, 0.14, 0.14, 0.14), 'tail', 2.4]];
    const lens = [[rbox(0.2, 0.17, 0.17, 0.04), TM(0, 0.05, 0), 'iron'], [CYL8, TM(0.11, 0.05, 0, 0.075, 0.03, 0.075, 0, 0, Math.PI / 2), 'festA', 2.4]];
    const van = [[BOX, TM(0, 0.09, 0, 0.92, 0.05, 0.3), 'iron'], [rbox(0.6, 0.04, 0.36, 0.01), TM(-0.16, 0.13, 0), 'boatWood'], [rbox(0.28, 0.27, 0.34, 0.05), TM(0.31, 0.23, 0), 'craneA'], [BOX, TM(0.36, 0.29, 0, 0.17, 0.09, 0.345), 'cabDark'], [rbox(0.24, 0.03, 0.32, 0.01), TM(0.3, 0.37, 0), 'craneB'], [BOX, TM(0.13, 0.21, 0, 0.02, 0.14, 0.34), 'craneB']];
    for (const s of [-1, 1]) { for (const x of [0.29, -0.27]) van.push([CYL10, TM(x, 0.06, s * 0.13, 0.06, 0.06, 0.06, 0, Math.PI / 2), 'tire']); van.push([BOX, TM(0.455, 0.15, s * 0.11, 0.012, 0.035, 0.05), 'headlight', 1.2], [BOX, TM(-0.465, 0.13, s * 0.13, 0.012, 0.03, 0.05), 'tail', 0.8]); }
    const crate = [[rbox(CW, CH, CD, 0.02), TM(0, 0, 0), '#ffffff']];
    for (const x of [-0.13, 0.13]) crate.push([BOX, TM(x, 0, 0, 0.035, CH * 1.03, CD * 1.03), '#b9b3a8']);
    return { hull, lit, locks, red, lens, van, crate };
  }
  // dt: seconds; ferry: its x; truck: factory 1's truck is out of its dock. Returns how fast the ferry may go.
  update(dt, ferry, truck, calm) {
    const p = this.plan, h = readHarbor(), key = `${h.state}|${h.waiting}|${h.sent}|${h.building}`;
    if (this.away) { this.away = false; p.rest(h); this.key = ''; } // back from a factory floor: the state as it is now
    const news = key !== this.key;
    if (news) { this.key = key; if (calm || !this.known) p.rest(h); else p.read(h); this.known = !!globalThis.factoryHarbor; }
    this.t += dt;
    if (!calm) p.step(dt, { ferry, truck });
    const moving = !calm && !(p.resting && !p.off && p.quay.every((c) => c.size === 1));
    if (moving || news || this.moved) this.draw();
    this.moved = moving;
    const bob = !calm && p.lamp !== 'off' && p.lamp !== 'red' ? Math.sin(this.t * 1.0) * 0.012 : 0;
    this.ship.position.y = bob;
    if (p.lamp === 'turning' && !calm) this.lens.rotation.y = this.t * 1.6;
    return p.ferryPace(ferry);
  }
  // Its three rows of the city's flat lights on the water: rings at the quay, a wake under way, the lamp that searches.
  decals(dec, i) {
    const p = this.plan, S = p.ship, o = this.o, way = p.leg === 'east' || p.leg === 'west' ? Math.min(1, p.v / 1.7) : 0;
    const put = (x, z, a, w, d, on) => { o.position.set(x, 0.01, z); o.rotation.set(0, a, 0); o.scale.set(on ? w : 1e-4, 1, on ? d : 1e-4); o.updateMatrix(); dec.setMatrixAt(i++, o.matrix); };
    const L = 4.6 * K * way, aft = 1.9 * K + L / 2, b = this.lens.rotation.y + S.a, lamp = 1.35 * K, lx = S.x - lamp * Math.cos(S.a), lz = S.z + lamp * Math.sin(S.a);
    put(S.x, S.z - 0.6 * K, 0, 6.4 * K, 3.1 * K, p.moored && p.lamp !== 'off');
    put(S.x - Math.cos(S.a) * aft, S.z + Math.sin(S.a) * aft, S.a, L, 2.4 * K * way, way > 0.05);
    put(lx + Math.cos(b) * 2.4 * K, lz - Math.sin(b) * 2.4 * K, b, 4.6 * K, 2.2 * K, p.lamp === 'turning');
  }
  draw() {
    const p = this.plan, S = p.ship, lamp = p.lamp, V = p.van, o = this.o;
    this.ship.position.set(S.x, this.ship.position.y, S.z); this.ship.rotation.y = S.a;
    this.lit.visible = lamp !== 'off'; this.locks.visible = lamp === 'off' && !p.deck.length; this.red.visible = lamp === 'red'; this.lens.visible = lamp === 'turning'; this.moor.visible = p.moored;
    this.van.position.set(V.x, 0, V.z); this.van.rotation.y = V.a;
    // the trolley runs out along the jib until it hangs over the hook
    const [ang, r, y] = p.hook, R = this.reach;
    let k = 1;
    while (k < R.length - 1 && R[k][0] < r) k++;
    const u = Math.max(0, Math.min(1, (r - R[k - 1][0]) / (R[k][0] - R[k - 1][0]))), turn = mix(R[k - 1][1], R[k][1], u), top = mix(R[k - 1][2], R[k][2], u);
    this.jib.rotation.y = ang - turn;
    const hx = CRANE.x - Math.cos(ang) * r, hz = CRANE.z + Math.sin(ang) * r;
    let n = 0;
    const put = (role, x, y2, z, s = 1, a = 0) => { o.position.set(x, y2, z); o.rotation.set(0, a, 0); o.scale.setScalar(Math.max(1e-4, s)); o.updateMatrix(); this.cargo.setMatrixAt(n, o.matrix); this.cargo.setColorAt(n++, this.c.set(this.city.roleColor(role))); };
    const rod = (x0, y0, z0, x1, y1, z1, w) => { const L = this.d.set(x1 - x0, y1 - y0, z1 - z0).length(); o.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); o.quaternion.setFromUnitVectors(this.up, this.d.normalize()); o.scale.set(w / CW, L / CH, w / CD); o.updateMatrix(); this.cargo.setMatrixAt(n, o.matrix); this.cargo.setColorAt(n++, this.c.set(this.city.roleColor('iron'))); };
    const pile = (list, slot, fx) => list.forEach((c, i) => { const q = slot(i); fx(c, q[0], q[1] + (CH / 2) * c.size, q[2]); });
    pile(p.quay, quaySlot, (c, x, y2, z) => put(c.role, x, y2, z, c.size));
    const ca = Math.cos(S.a), sa = Math.sin(S.a);
    pile(p.deck, deckSlot, (c, x, y2, z) => put(c.role, S.x + x * ca + z * sa, y2, S.z - x * sa + z * ca, c.size, S.a));
    if (V.crate) put(V.crate.role, V.x - 0.16 * Math.cos(V.a), BED_Y + CH / 2, V.z + 0.16 * Math.sin(V.a), 1, V.a);
    for (const d of p.dropped) { const e = ease(d.t / 0.9), q = d.from.map((v, i) => mix(v, d.to[i], e)); put(d.role, q[0], q[1] + (CH / 2) * d.size + 0.35 * Math.sin(Math.PI * e), q[2], d.size, Math.PI / 2); }
    const block = y + 0.3;
    rod(hx, block, hz, hx, top, hz, 0.022); rod(hx, block - 0.06, hz, hx, block + 0.1, hz, 0.11);
    if (p.held) { put(p.held.role, hx, y - CH / 2, hz); for (const s of [-1, 1]) rod(hx, block, hz, hx + s * 0.18, y, hz, 0.016); }
    this.cargo.count = n;
    this.cargo.instanceMatrix.needsUpdate = true; this.cargo.instanceColor.needsUpdate = true;
    // shadows are drawn once, for what lies still
    const casts = p.resting, sig = `${casts}|${p.quay.length}|${lamp === 'off'}`;
    for (const m of [this.hull, this.jib, this.van, this.cargo, this.moor]) m.castShadow = casts;
    if (sig !== this.sig) { this.sig = sig; this.shadow = true; }
  }
}

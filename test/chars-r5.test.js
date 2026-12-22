// Polish round 5 (WS1): characters with faces.
// - The Secretary's greet turn (axoanim.js animateFrontDesk / deskTurnWant): she faces the street door during a call,
//   while typing and while a hire walks in; idle, she is turned toward the open side for 65 % or more of the time.
//   Display only: the turn rides bob.rotation.y / head.rotation.y, never her root.
// - Floor hats (axo3d.js): open crowns are closed from below at floor detail, and FLOOR_HAT keeps the hat narrower
//   than the head; the tiara is never shrunk into the head.
// axoanim.js and axo3d.js are ES modules; they load as data: URLs with their imports swapped (see crew-r4.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUB = path.join(__dirname, '..', 'public');
const asData = (src) => 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
let loading = null;
function load() {
  loading = loading || (async () => {
    const sim = await import(asData(fs.readFileSync(path.join(PUB, 'sim.js'), 'utf8')));
    globalThis.__cfCharsR5Sim = sim;
    const src = fs.readFileSync(path.join(PUB, 'axoanim.js'), 'utf8')
      .replace(/import\s*\{([^}]*)\}\s*from\s*'\.\/sim\.js';/, (_, names) => `const {${names}} = globalThis.__cfCharsR5Sim;`);
    return { sim, M: await import(asData(src)) };
  })();
  return loading;
}

function v3() { return { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }, setScalar(s) { this.x = this.y = this.z = s; return this; } }; }
function node() { return { position: v3(), rotation: v3(), scale: v3().setScalar(1), userData: {} }; }
function deskParts(sim) {
  const P = { root: node(), bob: node(), body: node(), head: node(), tail: node(), tailTip: node() };
  P.arms = [-1, 1].map((side) => ({ piv: node(), hand: node(), side }));
  P.legs = [0, 1, 2, 3].map(() => node());
  P.gills = [-1, 1].map((side) => { const g = node(); g.userData.side = side; return g; });
  const F = sim.FRONT_DESK;
  P.root.rotation.y = Math.atan2(F.face[0] - F.x, F.face[1] - F.y); // what scene3d sets (-pi/2, facing the door)
  return P;
}
const desk = () => ({ work: null, typingUntil: 0, call: null, cards: [], bubble: null });
// Runs the desk at 30 fps from t0 to t1 (sim seconds); returns per-frame bob yaw (the chest turn toward the open side).
function run(M, P, A, d, t0, t1, each) {
  const dt = 1 / 30, out = [];
  for (let t = t0; t < t1; t += dt) {
    if (each) each(t, d);
    M.animateFrontDesk(P, A, d, t, dt, M.callEnv(d.call, t), null, 0);
    out.push({ t, yaw: P.bob.rotation.y, head: P.head.rotation.y, greet: A.greet });
  }
  return out;
}

test('desk turn: idle, she is turned toward the open side for 65 % or more of the time', async () => {
  const { sim, M } = await load();
  for (const id of ['frontdesk', 'a', 'Secretary']) {
    const P = deskParts(sim), A = M.createAnim(id, P), d = desk();
    const f = run(M, P, A, d, 0, 60);
    const want = M.deskTurn(P.root.rotation.y);
    assert.ok(want[0] > 0.5 && want[0] <= M.DESK_TURN_CHEST + 1e-9, `chest turn ${want[0]}`);
    assert.ok(want[1] > 0.8 && want[1] <= M.DESK_TURN_HEAD + 1e-9, `head turn ${want[1]}`);
    // turned = chest and head both more than half way to the open side
    const turned = f.filter((s) => s.yaw > want[0] * 0.5 && s.head > want[1] * 0.4).length / f.length;
    assert.ok(turned >= 0.65, `turned ${(turned * 100).toFixed(1)} % of idle time (${id})`);
    // and she glances back at the door now and then (not frozen)
    assert.ok(turned < 0.97, `never glances back (${id}): ${turned}`);
    // her root never turns (FRONT_DESK facing data stays)
    assert.equal(P.root.rotation.y, Math.atan2(sim.FRONT_DESK.face[0] - sim.FRONT_DESK.x, sim.FRONT_DESK.face[1] - sim.FRONT_DESK.y));
  }
});

test('desk turn: shoulders to the counter, face to the floor during a call, while typing and while a hire walks in', async () => {
  const { sim, M } = await load();
  const EASE = M.DESK_TURN_EASE + 0.1;
  const P = deskParts(sim), A = M.createAnim('frontdesk', P), d = desk();
  run(M, P, A, d, 0, 5); // settle idle
  // polish round 6: the chest keeps DESK_BUSY_TURN[0] of its turn and the head most of its own, so her face reads
  const [tc, th] = M.deskTurn(P.root.rotation.y);
  const busy = (s) => s.yaw < tc * 0.85 && s.yaw > tc * 0.35 && s.head > th * 0.5;
  // a call from t 10 for CALL_TIME
  const call = run(M, P, A, d, 5, 10 + sim.CALL_TIME, (t, dd) => { if (t >= 10 && !dd.call) dd.call = { at: 10, dur: sim.CALL_TIME }; });
  for (const s of call) if (s.t >= 10 + EASE) assert.ok(s.yaw < tc * 0.85 && s.yaw > tc * 0.35, `on the call at ${s.t.toFixed(2)}: yaw ${s.yaw}`);
  d.call = null;
  run(M, P, A, d, 10 + sim.CALL_TIME, 20);
  // typing (her own front-desk subagent)
  d.work = 'sec-1';
  const typing = run(M, P, A, d, 20, 26);
  for (const s of typing) if (s.t >= 20 + EASE) assert.ok(busy(s), `typing at ${s.t.toFixed(2)}: yaw ${s.yaw}`);
  d.work = null; d.typingUntil = 29;
  const typing2 = run(M, P, A, d, 26, 29);
  for (const s of typing2) assert.ok(busy(s), `typingUntil at ${s.t.toFixed(2)}`);
  run(M, P, A, d, 29, 34);
  // a hire walking in from the street: their card is handed over at t 40
  d.cards.push({ id: 'w1', at: 40, x: 120, y: 536, color: '#fff', flown: false });
  const hire = run(M, P, A, d, 34, 40.6);
  for (const s of hire) if (s.t >= 34 + EASE) assert.ok(busy(s), `hire walking in at ${s.t.toFixed(2)}: yaw ${s.yaw}`);
  // after it all, she turns back to the floor
  d.cards.length = 0;
  const after = run(M, P, A, d, 40.6, 52);
  assert.ok(after.some((s) => s.yaw > 0.5), 'turns back toward the floor afterwards');
});

test('desk turn eases (no snap) and the lab never turns', async () => {
  const { sim, M } = await load();
  const P = deskParts(sim), A = M.createAnim('frontdesk', P), d = desk();
  let prev = null, maxStep = 0;
  run(M, P, A, d, 0, 40, (t, dd) => { dd.work = Math.floor(t / 5) % 2 ? 'x' : null; });
  for (const s of run(M, P, A, d, 40, 60, (t, dd) => { dd.work = Math.floor(t / 5) % 2 ? 'x' : null; })) {
    if (prev != null) maxStep = Math.max(maxStep, Math.abs(s.yaw - prev));
    prev = s.yaw;
  }
  assert.ok(maxStep < 0.12, `largest chest step in one frame ${maxStep}`);
  const L = deskParts(sim), B = M.createAnim('frontdesk', L); B.lab = true;
  const lab = run(M, L, B, desk(), 0, 20);
  assert.ok(lab.every((s) => Math.abs(s.yaw) < 1e-9), 'the animation lab keeps her facing');
});

test('walk glance period: a back-facing walker glances at least every 2 s', async () => {
  const { M } = await load();
  assert.ok(M.GLANCE_PER + M.GLANCE_SPREAD <= 2.0 + 1e-9);
  assert.ok(M.GLANCE_PER >= 1.5 - 1e-9);
});

// ---- hats (axo3d.js source checks: the module needs a DOM canvas to build) ----
const AXO = fs.readFileSync(path.join(PUB, 'axo3d.js'), 'utf8');
test('floor hats: open crowns are closed from below, the tiara is never shrunk, hats stay narrower than the head', () => {
  const fh = AXO.match(/export const FLOOR_HAT = \{([^}]*)\}/);
  assert.ok(fh, 'FLOOR_HAT');
  const num = (k) => Number(fh[1].match(new RegExp(k + ':\\s*([0-9.]+)'))[1]);
  const scale = num('scale');
  assert.ok(scale >= 0.6 && scale <= 0.7, `FLOOR_HAT.scale ${scale}`);
  // the widest brimmed hat (explorer brim radius 0.225 m) stays narrower than the head (half width 0.218 m)
  assert.ok(0.225 * scale < 0.218, 'hat narrower than the head');
  assert.ok(num('seat') >= 0 && num('seat') < 0.02, 'seat');
  assert.ok(num('tiara') >= 1.2, 'tiara taller on the floor');
  // the dome hats without a closed brim (cap, beanie) get a closing disc from below at floor detail
  for (const hat of ['beanie', 'cap']) {
    const body = AXO.slice(AXO.indexOf(`  ${hat}: (G) =>`), AXO.indexOf('\n  ', AXO.indexOf(']]],', AXO.indexOf(`  ${hat}: (G) =>`))));
    assert.match(body, /\.\.\.shut\(G,/, `${hat} crown closed`);
  }
  assert.match(AXO, /const shut = \(G, y, rx, rz, c\) => \(LOD === 'floor' \?/, 'closing disc only at floor detail');
  // floor scaling skips the tiara, and floor hats are seated on the scalp
  assert.match(AXO, /hatName !== 'bucket' && hatName !== 'tiara'\) \{/);
  assert.match(AXO, /hatG\.position\.y \+= seatHat\(hatName, hatG\)/);
});

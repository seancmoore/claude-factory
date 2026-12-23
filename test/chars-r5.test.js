// Polish round 5 (WS1): characters with faces.
// - The Secretary faces the floor's open side with her head straight (23 Dec 2026; the greet turn is gone).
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

test('front desk: the desk faces the open side and her head stays straight: idle, on a call, typing, while hires walk in', async () => {
  const { sim, M } = await load();
  const F = sim.FRONT_DESK, P = deskParts(sim), A = M.createAnim('frontdesk', P), d = desk();
  assert.ok(Math.abs(P.root.rotation.y) < 1e-9, 'the desk faces straight south');
  const all = [
    ...run(M, P, A, d, 0, 60),
    ...run(M, P, A, d, 60, 70, (t, dd) => { dd.call = { at: 61, dur: sim.CALL_TIME }; }),
    ...run(M, P, A, d, 70, 90, (t, dd) => { dd.call = null; dd.work = 'sec-1'; }),
    ...run(M, P, A, d, 90, 100, (t, dd) => { dd.work = null; dd.cards = [{ id: 'w1', at: 95, x: 120, y: 536, color: '#fff', flown: false }]; }),
  ];
  const head = Math.max(...all.map((s) => Math.abs(s.head))), chest = Math.max(...all.map((s) => Math.abs(s.yaw)));
  assert.ok(head < 0.15, `head turned ${head.toFixed(2)} rad`);
  assert.ok(chest < 0.15, `chest turned ${chest.toFixed(2)} rad`);
  assert.equal(P.root.rotation.y, Math.atan2(F.face[0] - F.x, F.face[1] - F.y));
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

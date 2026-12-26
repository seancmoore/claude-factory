// Visual round 12: the baked floor light and the set's rules (bakelight.js, roomlook.js, setdress.js, decor.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let bakeLight, BL_PAD, LOOK, LANTERNS, NOOKS, ROOMS, W, H, UA, LA, CORRIDORS, standSpots;
// Node 18 reads a .js test as CommonJS, so the page's modules are loaded here and not with a top import.
const loaded = (async () => {
  ({ bakeLight, BL_PAD } = await import('../public/bakelight.js'));
  ({ LOOK, LANTERNS, NOOKS } = await import('../public/roomlook.js'));
  ({ ROOMS, W, H, UA, LA, CORRIDORS, standSpots } = await import('../public/sim.js'));
  b = bakeLight(); step = (W + 2 * BL_PAD) / b.w;
})();

const src = (f) => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
let b, step;
const at = (x, y) => { const i = Math.floor((x + BL_PAD) / step), j = Math.floor((y + BL_PAD) / step), k = (j * b.w + i) * 4; return [...b.data.slice(k, k + 4)]; };
const lum = (x, y) => { const p = at(x, y); return p[0] + p[1] + p[2]; };

test('every room has a full row in the colour script and its lamps hang inside it', async () => {
  await loaded;
  assert.deepEqual(Object.keys(LOOK).sort(), Object.keys(ROOMS).sort());
  for (const [key, L] of Object.entries(LOOK)) {
    const r = ROOMS[key];
    for (const f of ['paper', 'stripe', 'dado', 'outer', 'outerLo', 'amb']) assert.match(L[f], /^#[0-9a-f]{6}$/, key + ' ' + f);
    for (const f of ['cap', 'floor']) assert.equal(L[f].length, 2, key + ' ' + f + ' is [night, day]');
    assert.ok(L.lamps.length, key + ' has a lamp');
    for (const [x, y] of L.lamps) assert.ok(x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h, `${key}: lamp at ${x},${y}`);
  }
});

test('the light is pooled: under the key lamp it is far brighter than in the darkest corner', async () => {
  await loaded;
  for (const [key, r] of Object.entries(ROOMS)) {
    const [x, y] = LOOK[key].lamps[0];
    const corners = [[r.x + 14, r.y + 14], [r.x + r.w - 14, r.y + 14], [r.x + 14, r.y + r.h - 14], [r.x + r.w - 14, r.y + r.h - 14]].map(([a, c]) => lum(a, c));
    assert.ok(lum(x, y) > Math.min(...corners) * 1.5, `${key}: ${lum(x, y)} against ${corners}`);
  }
});

test('nowhere on the floor is black, and the street gets none of the light', async () => {
  await loaded;
  for (const s of standSpots()) assert.ok(lum(s.x, s.y) > 90, `${s.kind} ${s.room} at ${s.x},${s.y}: ${lum(s.x, s.y)}`);
  for (const x of [100, 900, 1700]) for (const y of [UA, LA]) assert.ok(lum(x, y) > 90, `corridor ${x},${y}`);
  for (const x of CORRIDORS) assert.ok(lum(x, (UA + LA) / 2) > 90, `corridor ${x}`);
  assert.equal(lum(-BL_PAD + 2, -BL_PAD + 2), 0);
  assert.equal(lum(W + BL_PAD - 3, H + BL_PAD - 3), 0);
  assert.ok(LANTERNS.length && NOOKS.length);
});

test('decor never borrows the floor material\'s shader hook, and what moves by itself is marked live', async () => {
  await loaded;
  assert.doesNotMatch(src('decor.js'), /lit\.onBeforeCompile|scene\.roomMats/);
  assert.match(src('setdress.js'), /userData\.live = true/);
});

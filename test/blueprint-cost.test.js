// What a frame of the Blueprint may cost, counted in calls to the canvas: the block's plan is only drawn when it shows
// something new, people standing still are copies of finished pictures, and the boards are not painted every frame.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let calls = 0, made = 0, clock = 1000;
function context() {
  return new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return (s) => ({ width: String(s).length * 7 });
      if (k === 'createImageData' || k === 'getImageData') return (...a) => ({ data: new Uint8ClampedArray(4 * a[a.length - 2] * a[a.length - 1]) });
      if (/Gradient/.test(String(k))) return () => ({ addColorStop() {} });
      // a real canvas throws on these two
      if (k === 'arc' || k === 'arcTo') return (...a) => { calls++; if (a[k === 'arc' ? 2 : 4] < 0) throw new RangeError(`${k}: the radius is negative`); };
      if (k === 'drawImage') return (img) => { calls++; if (!img.width || !img.height) throw new RangeError('drawImage: a canvas without a size'); };
      return () => { calls++; };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
function canvas() {
  let c2d = null;
  return { width: 0, height: 0, style: {}, parentElement: { clientWidth: 1200, clientHeight: 760 }, addEventListener() {}, getContext() { return c2d || (c2d = context()); } };
}
async function blueprint() {
  globalThis.document = { createElement: () => { made++; return canvas(); }, hidden: false, hasFocus: () => true };
  globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.ResizeObserver = class { observe() {} };
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true }); // (a plain assignment does nothing on Node 18)
  const { Scene2D } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'scene2d.js')).href);
  const s = new Scene2D(canvas(), {});
  const frame = () => { clock += 1000 / 30; s.update(1 / 30); const was = calls; if (s.blockView) s.drawBlock(); else s.draw(); return calls - was; };
  const play = (secs) => { let n = 0, most = 0; for (let i = 0; i < secs * 30; i++) { const c = frame(); n += c; most = Math.max(most, c); } return { mean: n / (secs * 30), most }; };
  return { s, frame, play };
}
const hire = (s, n) => { for (let i = 0; i < n; i++) s.sims[0].spawn({ id: 'w' + i, name: 'Worker ' + i, color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'Check a thing' }); };

test('the site plan is drawn again only when it shows something new', async () => {
  const { s, frame, play } = await blueprint();
  s.showBlock();
  assert.ok(frame() > 100, 'the first frame draws it');
  play(1);
  assert.equal(play(2).most, 0, 'nothing happens: the canvas is not touched');
  s.hoverB = 1;
  assert.ok(frame() > 10, 'a building under the pointer gets its ring');
  assert.equal(frame(), 0);
  s.setBuildingInfo(2, { status: 'running', title: 'Fix the roof' });
  assert.ok(frame() > 10, 'a shift starts');
  assert.equal(frame(), 0);
  s.sims[1].workers.set('x', { x: 900, y: 500, state: 'idle', gone: false, path: [], queue: [], phase: 0, blink: 1 });
  assert.ok(frame() > 10, 'somebody is on a floor');
  s.setTheme('day');
  assert.ok(frame() > 100, 'the other sheet');
  // the same canvas showed a floor meanwhile
  s.blockView = false; s.draw(); s.blockView = true;
  assert.ok(frame() > 10, 'back from a floor');
  assert.equal(frame(), 0);
});

test('people standing at work cost a few copies a frame, not their whole drawing', async () => {
  const { s, play } = await blueprint();
  play(1);
  const empty = play(4).mean;
  hire(s, 6);
  for (let i = 0; i < 6; i++) s.sims[0].tool('w' + i, { toolId: 't' + i, name: 'Read', summary: 'Reading', station: ['archive', 'engine'][i % 2] });
  play(26); // in from the street, to the stations, through every pose
  const there = [...s.workers.values()];
  assert.ok(there.every((w) => w.state === 'work' && !w.path.length), there.map((w) => w.state).join());
  made = 0;
  const busy = play(8).mean;
  // their drawing is about 180 calls; every second frame of each would be over 500 here
  assert.ok(busy - empty < 6 * 45, `${Math.round(empty)} calls a frame with nobody, ${Math.round(busy)} with six at work`);
  assert.ok(made < 30, `${made} new bitmaps in 8 s`);
  assert.ok(s.poseBytes < 12.1e6, `${s.poseBytes} bytes of kept poses`);
});

test('zoomed in, where more poses are wanted than may be kept, they do not push each other out', async () => {
  const morphs = ['pink', 'gold', 'blue', 'mint', 'lavender', 'wild'], hats = ['hardhat', 'explorer', 'beret', 'antenna', 'beanie', 'cap', 'chef', 'visor', 'bucket', 'flower', 'party'];
  const { s, play } = await blueprint();
  for (let i = 0; i < 11; i++) {
    s.sims[0].spawn({ id: 'w' + i, name: 'W' + i, color: '#aabbcc', morph: morphs[i % 6], hat: hats[i], type: 'general-purpose', description: 'x' });
    s.sims[0].tool('w' + i, { toolId: 't' + i, name: 'Read', summary: 'r', station: ['archive', 'engine', 'workbench', 'antenna', 'planning'][i % 5] });
  }
  s.cam.tz = 1.3; s.cam.fitted = false;
  play(30);
  let painted = 0;
  const kept = s.kept;
  s.kept = function (key, size, res, mid, paint, must) { return kept.call(this, key, size, res, mid, (g) => { painted++; paint(g); }, must); };
  const { mean } = play(8);
  assert.ok(painted < 8 * 30, `${painted} pictures painted in 8 s`);
  assert.ok(mean < 2200, `${Math.round(mean)} calls a frame; drawn afresh it is about 2150`);
  assert.ok(s.poseBytes < 12.1e6);
});

test('a token that has not used its own bitmap for a while does not show an old pose', async () => {
  const { s } = await blueprint();
  const holder = {}, o = { morph: { body: '#f28ba8', gill: '#ffffff', ui: '#f28ba8' }, hat: 'hardhat', t: 0, phase: 0, outline: '#fff' };
  const drawn = () => { const was = calls; s.tokenBitmap(holder, 1, o); return calls > was; };
  for (const start of [10, 11]) {
    s.frame = start; drawn();
    s.frame = start + 40; assert.ok(drawn(), 'after a pause it is painted again, on even and odd frames');
  }
});

test('a Blueprint nobody looks at gives its layers and poses back', async () => {
  const { s, play } = await blueprint();
  play(2);
  assert.ok(s.detail && s.poses.size > 0);
  s.setActive(false);
  assert.ok(!s.detail && !s.site && !s.stills && !s.poses && !s.poseBytes);
  s.setActive(true);
  play(1);
  assert.ok(s.detail && s.poses.size > 0, 'and makes them again');
});

test('the boards, the inbox and the parked truck are copied, and painted again when they change', async () => {
  const { s, frame, play } = await blueprint();
  for (let i = 0; i < 8; i++) s.sims[0].pinResult(i % 3 > 0);
  s.sims[0].inboxCount = 5;
  play(20); // the Foreman and the Secretary have been through their poses
  const c = s.stills.boards, quiet = play(1).mean;
  assert.equal(s.stills.boards, c, 'the same copy frame after frame');
  s.sims[0].pinResult(false);
  const c1 = frame(); assert.ok(c1 > quiet + 50, `a new result: painted once (${c1} and ${Math.round(quiet)} calls)`);
  assert.notEqual(s.stills.boards, c);
  assert.ok(quiet < 260, `${Math.round(quiet)} calls a frame on an empty floor`);
});

test('the ship on the plan is drawn again when the harbor has news, and a click on its plate opens the harbor', async () => {
  const { s, frame, play } = await blueprint();
  s.showBlock(); play(1);
  for (const h of [{ state: 'idle' }, { state: 'checking' }, { state: 'cargo', waiting: 3 }, { state: 'cargo', waiting: 2 }, { state: 'trouble' }]) {
    globalThis.factoryHarbor = h;
    assert.ok(frame() > 10, h.state);
    assert.equal(frame(), 0);
    const p = s.shipPlate;
    assert.ok(s.pickShip(p.x + 5, p.y + 5) && s.pickShip(p.sx, p.sy) && !s.pickShip(p.x - 60, p.y + 90));
    for (const q of s.plates) assert.ok(p.x > q.x + q.w || p.x + p.w < q.x || p.y > q.y + q.h || p.y + p.h < q.y, 'on a building\'s plate');
  }
  // a narrow panel: still on the sheet, still beside the buildings' plates
  s.canvas.parentElement.clientWidth = 386; s.resize();
  for (const h of [{ state: 'idle' }, { state: 'cargo', waiting: 6 }]) {
    globalThis.factoryHarbor = h; frame();
    const p = s.shipPlate;
    assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= s.cw, JSON.stringify(p));
    for (const q of s.plates) assert.ok(p.x > q.x + q.w || p.x + p.w < q.x || p.y > q.y + q.h || p.y + p.h < q.y, 'on a building\'s plate');
  }
  delete globalThis.factoryHarbor;
});

test('a rounded box smaller than its radius is drawn rounder, one with no or a negative size not at all', async () => {
  const { rr } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'blueprint-art.js')).href);
  const radii = (w, h) => {
    const seen = [];
    rr({ beginPath() {}, moveTo() {}, closePath() {}, arcTo(...a) { seen.push(a[4]); } }, 5, 5, w, h, 12);
    return seen;
  };
  assert.deepEqual(radii(40, 30), [12, 12, 12, 12]);
  assert.deepEqual(radii(10, 4), [2, 2, 2, 2]);
  for (const [w, h] of [[-1.14, 9], [9, -1.14], [-3, -3], [0, 9], [NaN, 9]]) assert.deepEqual(radii(w, h), [], `${w} by ${h}`);
});

test('a panel of any size, down to none, is drawn without an error, and the plan comes back when it grows', async () => {
  const { s, frame } = await blueprint();
  const panel = s.canvas.parentElement;
  s.focus = 0; s.hoverB = 1;
  for (const w of [0, 1, 20, 274, 314, 344]) for (const h of [0, 1, 20, 36, 45, 60, 75, 90, 100, 144, 660]) {
    panel.clientWidth = w; panel.clientHeight = h; s.resize();
    for (const block of [true, false]) { s.blockView = block; assert.doesNotThrow(frame, `${w} by ${h}, ${block ? 'town' : 'floor'}`); }
  }
  // too low for the plan: bare paper, and nothing on it to click
  s.showBlock();
  panel.clientWidth = 314; panel.clientHeight = 660; s.resize(); frame();
  assert.equal(s.plates.length, 3);
  panel.clientHeight = 36; s.resize();
  assert.ok(frame() > 0, 'the paper is there');
  for (let x = 0; x < 314; x += 6) for (let y = 0; y < 36; y += 6) assert.ok(s.pickBuilding(x, y) < 0 && s.pickPen(x, y) < 0 && !s.pickShip(x, y), `${x}, ${y}`);
  panel.clientHeight = 660; s.resize();
  assert.ok(frame() > 100 && s.plates.length === 3, 'drawn again');
});

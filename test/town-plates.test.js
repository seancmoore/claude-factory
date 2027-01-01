// The name plates of the 2D town in small panels: none covers another or leaves the paper, and every building can be tapped.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = (f) => import(pathToFileURL(path.join(__dirname, '..', 'public', f)).href);
let clock = 1000;
// letters a little wider than Inter's, in proportion to the size
const wide = (font, s) => String(s).length * 0.57 * parseFloat(/([\d.]+)px/.exec(font || '10px')[1]);
function canvas(texts) {
  const c2d = new Proxy({}, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'measureText') return (s) => ({ width: wide(t.font, s) });
      if (k === 'createImageData' || k === 'getImageData') return (...a) => ({ data: new Uint8ClampedArray(4 * a[a.length - 2] * a[a.length - 1]) });
      if (/^create.*Gradient$/.test(k)) return () => ({ addColorStop() {} });
      if (k === 'fillText') return (s, x, y) => { if (texts && s) { const w = wide(t.font, s); texts.push({ s, x: t.textAlign === 'center' ? x - w / 2 : x, y, w, mid: t.textAlign === 'center' }); } };
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  const on = {};
  return { width: 0, height: 0, style: {}, on, parentElement: { clientWidth: 1200, clientHeight: 760 }, addEventListener(k, f) { on[k] = f; }, setPointerCapture() {}, getContext: () => c2d, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
}
async function town(opts = {}) {
  globalThis.document = { createElement: () => canvas(), hidden: false, hasFocus: () => true };
  globalThis.window = { devicePixelRatio: 1, addEventListener() {} };
  globalThis.requestAnimationFrame = () => 0;
  globalThis.ResizeObserver = class { observe() {} };
  globalThis.DOMRect = class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } };
  Object.defineProperty(performance, 'now', { value: () => clock, configurable: true, writable: true });
  const { Scene2D } = await mod('scene2d.js'), { setFactories } = await mod('names.js');
  const texts = [], cv = canvas(texts), s = new Scene2D(cv, opts);
  s.showBlock();
  const draw = (w, h) => {
    if (w) { cv.parentElement.clientWidth = w; cv.parentElement.clientHeight = h; s.resize(); }
    clock += 40; texts.length = 0; s.site && (s.site.shows = null); s.drawBlock();
  };
  const people = (i, n) => { s.sims[i].workers.clear(); for (let k = 0; k < n; k++) s.sims[i].workers.set('x' + k, { x: 900, y: 500, state: 'idle', gone: false, path: k % 2 ? [{ x: 1, y: 1 }] : [], queue: [], phase: 0, blink: 1 }); };
  const name = (names) => setFactories(names.map((n) => ({ name: n })));
  return { s, cv, texts, draw, people, name };
}
const LONG = ['Northern lights workshop', 'WWWWWWWWWWWWWWWWWWWWWWWW', 'Weekend paper and prints'];
const HARBOR = [{ state: 'locked' }, { state: 'idle' }, { state: 'checking' }, { state: 'cargo', waiting: 12 }, { state: 'trouble' }];
const HEIGHTS = [76, 80, 90, 100, 110, 119, 120, 135, 150, 175, 200, 215, 230, 260, 300, 340, 420, 520, 660];
const busy = ({ s, people }, on) => { for (let i = 0; i < 3; i++) { people(i, on ? 9 + i : 0); s.setBuildingInfo(i, on ? { status: 'running', title: 'Compare every winter jacket in the shop' } : { status: 'free', title: '' }); } };
const over = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

function check(s, texts, at) {
  const all = [...s.plates, s.shipPlate, s.harborerPlate].filter(Boolean);
  assert.equal(s.plates.length, 3, at);
  for (const p of all) assert.ok(p.x >= 0 && p.y >= 0 && p.x + p.w <= s.cw && p.y + p.h <= s.ch, `${at}: off the paper ${JSON.stringify(p)}`);
  all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(!over(p, q), `${at}: ${JSON.stringify(p)} covers ${JSON.stringify(q)}`)));
  // nothing written sticks out of its plate (centred: the numbers, on plates and on the roofs)
  for (const t of texts) if (!t.mid) { const p = all.find((q) => t.y > q.y && t.y < q.y + q.h && t.x >= q.x && t.x <= q.x + q.w); if (p) assert.ok(t.x + t.w <= p.x + p.w, `${at}: "${t.s}" leaves its plate`); }
}

for (const [phone, w] of [[320, 274], [360, 314], [390, 344]]) test(`${phone} px: no plate covers another or leaves the paper, and each building has its own place to tap`, async () => {
  const t = await town(), { s, texts, draw, name } = t;
  for (const h of HEIGHTS) for (const names of [['', '', ''], LONG]) for (const harbor of HARBOR) {
    globalThis.factoryHarbor = harbor; name(names);
    const at = `${w}x${h} ${names[0] || 'short'} ${harbor.state}`;
    busy(t, false); draw(w, h); check(s, texts, at);
    const still = JSON.stringify(s.plates);
    busy(t, true); draw(); check(s, texts, at + ' busy');
    assert.equal(JSON.stringify(s.plates), still, `${at}: a plate moved or grew because people came in`);
    const { cells } = s.siteLayout();
    for (let i = 0; i < 3; i++) {
      const p = s.plates[i], c = cells[i];
      assert.ok(p.h >= 24 && p.w >= 60, `${at}: big enough for a finger`);
      for (const [x, y] of [[p.x + 2, p.y + 2], [p.x + p.w / 2, p.y + p.h / 2], [p.x + p.w - 2, p.y + p.h - 2], [c.x + c.w / 2, c.y + c.h / 2]]) assert.equal(s.pickBuilding(x, y), i, `${at}: a tap at ${x}, ${y}`);
      s.plates.forEach((q) => assert.ok(!over(q, c), `${at}: a plate on building ${i + 1}`));
      assert.ok(!s.pickShip(p.x + p.w / 2, p.y + p.h / 2) && !s.pickShip(c.x + c.w / 2, c.y + c.h / 2), at);
      assert.ok(texts.some((q) => q.s === String(i + 1) && over({ ...q, h: 1 }, p)), `${at}: its number`);
    }
    assert.ok(s.pickShip(s.shipPlate.x + 5, s.shipPlate.y + 5), at);
  }
  delete globalThis.factoryHarbor; name([]);
});

test('from a phone to the widest narrow panel, plates stay apart and on the paper at every size', async () => {
  const t = await town(), { s, texts, draw, name } = t;
  busy(t, true);
  for (const names of [['', '', ''], LONG]) for (const state of ['idle', 'checking']) {
    globalThis.factoryHarbor = { state }; name(names);
    for (let w = 260; w <= 720; w += 20) for (let h = 76; h <= 900; h += 32) { draw(w, h); check(s, texts, `${w}x${h} ${names[0]} ${state}`); }
  }
  delete globalThis.factoryHarbor; name([]);
});

const WIDE = [721, 798, 886, 978, 1100, 1233, 1318, 1560, 1865, 2500];

test('a wide, low window (a phone held sideways, or a laptop with the order box open): plates stay apart and on the paper, a tap opens the right building', async () => {
  const t = await town(), { s, texts, draw, name } = t;
  let low = 0;
  for (const names of [['', '', ''], LONG]) for (const on of [false, true]) for (const state of ['idle', 'cargo']) {
    globalThis.factoryHarbor = { state, waiting: 12 }; name(names); busy(t, on);
    for (const w of WIDE) for (let h = 76; h <= 420; h += 8) {
      draw(w, h);
      const L = s.siteLayout(), at = `${w}x${h} ${names[0]} ${on ? 'busy' : ''} ${state}`;
      if (!L.slots) continue;
      low++; check(s, texts, at);
      // the title block, where there is one, covers neither a building nor a plate
      const tb = { x: w - 20 - 820 * L.tb, y: h - 18 - 168 * L.tb, w: 820 * L.tb, h: 168 * L.tb };
      if (L.tb) for (const p of [...s.plates, s.shipPlate, ...L.cells]) assert.ok(!over(p, tb), `${at}: the title block over ${JSON.stringify(p)}`);
      for (let i = 0; i < 3; i++) {
        const p = s.plates[i], c = L.cells[i];
        for (const [x, y] of [[p.x + 2, p.y + 2], [p.x + p.w / 2, p.y + p.h / 2], [p.x + p.w - 2, p.y + p.h - 2], [c.x + c.w / 2, c.y + c.h / 2]]) assert.equal(s.pickBuilding(x, y), i, `${at}: a tap at ${x}, ${y}`);
      }
    }
  }
  assert.ok(low > 2000, `${low} low panels`);
  for (const [w, h] of [[1318, 329], [1233, 371], [798, 238]]) { draw(w, h); assert.ok(s.siteLayout().slots, `${w}x${h}: 1366x768, 1280x800 and 844x390`); }
  delete globalThis.factoryHarbor; name([]);
});

test('a wide panel with room for them keeps the full plates beside their buildings', async () => {
  const { s, draw } = await town();
  for (const [w, h] of [[1234, 420], [1234, 660], [1318, 609], [1233, 645], [1865, 582], [1865, 900], [978, 448], [721, 560]]) {
    draw(w, h);
    const L = s.siteLayout();
    assert.ok(!L.slots && L.cells.length === 3, `${w}x${h}`);
    L.cells.forEach((c, i) => {
      const p = s.plates[i];
      assert.ok(Math.abs(p.x + p.w / 2 - c.x - c.w / 2) < 0.01 && Math.abs(p.y - (i === 2 ? c.y + c.h + 12 : c.y - 62)) < 0.01, `${w}x${h}: plate ${i + 1}`);
    });
  }
});

test('an upright phone with the order box open: the box leaves a town to see and tap, and its buttons stay in sight', async () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
  const block = /@media \(max-width: 760px\) and \(max-height: 780px\) and \(orientation: portrait\) \{([\s\S]*?)\n\}/.exec(css)[1].replace(/\r/g, '');
  const m = /body\.view-2d\[data-order="compose"\] \.order \{ max-height: max\((\d+)rem, calc\(100vh - (\d+)px - 2 \* var\(--gap\) - (\d+)rem\)\); scroll-padding-block: \.5rem 7\.5rem; \}/.exec(block).slice(1).map(Number);
  assert.match(block, /\.order > \.actions \{ position: sticky; bottom: calc\(1px - 1rem\);/);
  assert.match(block, /\.opt-crew input\[type="range"\] \{ transition: none; \}/, 'Tab to "Up to": it has its width before the focus is scrolled to');
  const { s, texts, draw } = await town(), gaps = 2 * 0.7 * 16; // --gap on a phone (world.css)
  for (const [w, h] of [[320, 480], [320, 568], [320, 640], [320, 700], [320, 780], [360, 640], [390, 664]]) {
    const box = Math.max(m[0] * 16, h - m[1] - gaps - m[2] * 16), panel = Math.floor(h - 100 - gaps - box);
    draw(w - 46, panel); check(s, texts, `${w}x${h}`);
    for (let i = 0; i < 3; i++) assert.equal(s.pickBuilding(s.plates[i].x + 5, s.plates[i].y + 5), i, `${w}x${h}`);
  }
});

test('a phone held sideways with the order box open: the town stands beside the box, every building to see and tap', async () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8').replace(/\r/g, '');
  const block = /@media \(min-width: 560px\) and \(max-height: 450px\) and \(orientation: landscape\) \{([\s\S]*?)\n\}/.exec(css)[1];
  const [max, vw] = /--side: min\((\d+)rem, (\d+)vw\)/.exec(block).slice(1).map(Number);
  assert.match(block, /\.order \{ left: auto; right: var\(--gap\); transform: none; width: var\(--side\);/);
  assert.match(block, /\.sheet2d \{ right: calc\(var\(--side\) \+ var\(--gap\) \+ 1\.6rem\); bottom: calc\(var\(--gap\) \* 1\.5\); \}/);
  assert.match(block, /\.order > \.actions \{ position: sticky; bottom: calc\(1px - 1rem\);/, 'its buttons stay in sight');
  const { s, texts, draw } = await town();
  for (const [w, h] of [[667, 375], [844, 390], [932, 430]]) {
    const gap = (w > 760 ? 1.15 : 0.7) * 14.5, side = Math.min(max * 14.5, (w * vw) / 100);
    draw(Math.floor(w - 23 - side - gap - 23), Math.floor(h - 100 - gap * 1.5)); check(s, texts, `${w}x${h}`);
    for (let i = 0; i < 3; i++) assert.equal(s.pickBuilding(s.plates[i].x + 5, s.plates[i].y + 5), i, `${w}x${h}`);
  }
});

test('should plates ever overlap, a tap goes to the one on top', async () => {
  const { s, draw } = await town();
  draw(1234, 660);
  const [p, q] = s.plates;
  Object.assign(q, { x: p.x + 40, y: p.y + 20, penX: p.x + q.w + 20, penY: p.y + 36 });
  assert.equal(s.pickBuilding(p.x + 10, p.y + 10), 0);
  assert.equal(s.pickBuilding(p.x + 60, p.y + 30), 1);
  Object.assign(p, { penX: p.x + 60, penY: p.y + 30 });
  assert.equal(s.pickPen(p.penX, p.penY), -1, 'not the pencil under the plate on top');
  assert.equal(s.pickPen(q.penX, q.penY), 1);
});

test('the name box may stay open while the window shrinks until there is no plan left', async () => {
  let at = null;
  const { s, cv, draw } = await town({ onRename: (b, rect) => { at = rect; } });
  draw(314, 660);
  const p = s.plates[0], tap = { clientX: p.penX, clientY: p.penY, pointerId: 1 };
  cv.on.pointerdown(tap); cv.on.pointerup(tap);
  assert.equal(at().width, p.w);
  draw(314, 36);
  assert.equal(s.plates, null);
  assert.ok(!at(), 'no place: the box stays where it is');
  draw(314, 660);
  assert.equal(at().width, p.w);
});

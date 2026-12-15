// Regression tests for render-area audit pass 3: roster avatars squashed to the 300x150 canvas default when painted
// before insertion, particle buffers re-uploaded whole every frame, and the foreman's tag and bubble frozen on
// screen when his anchor goes behind the camera. scene3d/axo3d need a browser, so their code runs on stubs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
// The body of the block that starts at `head` (a method or function header ending in `{`).
function body(file, head, open = head.length - 1) {
  const s = src(file);
  const start = s.indexOf(head);
  assert.ok(start >= 0, `${head} found in ${file}`);
  let depth = 0, i = start + open, end = i;
  for (; end < s.length; end++) { if (s[end] === '{') depth++; else if (s[end] === '}' && --depth === 0) break; }
  return s.slice(i + 1, end);
}

test('axo3d: a portrait painted before its canvas is in the page never uses the 300x150 default', () => {
  const portraitSize = new Function('canvas', 'opts = {}', body('axo3d.js', 'export function portraitSize(canvas, opts = {}) {'));
  const detached = { clientWidth: 0, clientHeight: 0, width: 300, height: 150, hasAttribute: () => false };
  assert.equal(portraitSize(detached), null, 'unknown size: the caller waits for layout');
  assert.deepEqual(portraitSize(detached, { size: 34 }), [34, 34]);
  assert.deepEqual(portraitSize({ ...detached, clientWidth: 34, clientHeight: 34 }), [34, 34]);
  const attrs = { ...detached, width: 96, height: 96, hasAttribute: (a) => a === 'width' || a === 'height' };
  assert.deepEqual(portraitSize(attrs), [96, 96]);
  const fn = src('axo3d.js');
  assert.match(fn, /if \(!size\) \{[\s\S]*requestAnimationFrame\(\(\) => renderPortrait\(/, 'a detached canvas is painted again on the next frame');
  assert.doesNotMatch(fn, /canvas\.clientWidth \|\| canvas\.width/, 'no fallback to the canvas default size');
});

test('3D: particles upload only their live slots, and nothing while empty', async () => {
  // fx.js Particles; its constructor needs a browser (the atlas), so the pool is built on the prototype by hand
  const FX = await import('data:text/javascript;base64,' + Buffer.from(src('fx.js').replace(/from '\.\/vendor\//g, "from '" + new URL('../public/vendor/', 'file:///' + __dirname.replace(/\\/g, '/') + '/').href)).toString('base64'));
  const max = 900, F = (k = 1) => new Float32Array((max + 1) * k);
  const mkAttr = (itemSize) => ({ itemSize, ranges: [], needsUpdate: false, clearUpdateRanges() { this.ranges.length = 0; }, addUpdateRange(start, count) { this.ranges.push({ start, count }); } });
  const attrs = { position: mkAttr(3), rgba: mkAttr(4), aux: mkAttr(4), vel: mkAttr(3) };
  const P = Object.assign(Object.create(FX.Particles.prototype), {
    max, n: 0, keep: 1, rr: 0,
    x: F(), y: F(), z: F(), vx: F(), vy: F(), vz: F(), age: F(), life: F(), size: F(), alpha: F(),
    r: F(), g: F(), b: F(), rot: F(), spin: F(), frame: F(), curve: F(), grav: F(), drag: F(), wob: F(), wobF: F(), ph: F(), align: F(), floorY: F(),
    aPos: new Float32Array(max * 3), aCol: new Float32Array(max * 4), aAux: new Float32Array(max * 4), aVel: new Float32Array(max * 3),
    geo: { attributes: attrs, setDrawRange() {} }, points: { visible: false },
  });
  P.update(1 / 60);
  for (const a of Object.keys(attrs)) assert.equal(attrs[a].needsUpdate, false, `${a}: an empty floor uploads nothing`);
  assert.equal(P.points.visible, false);
  for (let k = 0; k < 5; k++) P.spawn(0, 0, 1, 0, 0, 0, 0, 0.1, 2, '#ffffff');
  for (let f = 0; f < 3; f++) P.update(1 / 60); // frames not drawn must not pile up ranges
  for (const a of Object.keys(attrs)) {
    assert.equal(attrs[a].needsUpdate, true);
    assert.deepEqual(attrs[a].ranges, [{ start: 0, count: 5 * attrs[a].itemSize }], `${a}: only the 5 live slots`);
  }
});

test('3D: the foreman tag and bubble hide when his anchor is off screen', () => {
  const fn = body('scene3d.js', '  renderOverlay() {');
  // the overlay layout (visual rounds): the tag is a layout item while his anchor is on screen, faded out otherwise
  assert.match(fn, /if \(fp && [^\n]*\{[\s\S]*?\} else setOp\(this\.foremanTag, 0\);/, 'tag hidden when fp is null');
  assert.match(fn, /if \(fh && this\.foreman\.bubble\) this\.bubbleItem\([^\n]*\n\s*else this\.paintBubble\(this\.foremanBubble, null\)/, 'bubble cleared when fh is null');
});

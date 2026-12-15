// Regression tests for render-area audit pass 3: roster avatars squashed to the 300x150 canvas default when painted
// before insertion, particle buffers re-uploaded whole every frame, and the foreman's tag and bubble frozen on
// screen when his anchor goes behind the camera. scene3d/axo3d need a browser, so their code runs on stubs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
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

test('3D: particles upload only their live slots, and nothing while empty', () => {
  const update = new Function('PARTICLE_ATTRS', 'dt', body('scene3d.js', '  update(dt) {\n    const L = this.list;', '  update(dt) '.length));
  const mkAttr = (itemSize) => ({ itemSize, ranges: [], needsUpdate: false, clearUpdateRanges() { this.ranges.length = 0; }, addUpdateRange(start, count) { this.ranges.push({ start, count }); } });
  const attrs = { position: mkAttr(3), rgba: mkAttr(4), psize: mkAttr(1) };
  const P = {
    list: [], pos: new Float32Array(900 * 3), col: new Float32Array(900 * 4), size: new Float32Array(900),
    geo: { attributes: attrs, setDrawRange() {} },
  };
  const names = ['position', 'rgba', 'psize'];
  update.call(P, names, 1 / 60);
  for (const a of names) assert.equal(attrs[a].needsUpdate, false, `${a}: an empty floor uploads nothing`);
  for (let k = 0; k < 5; k++) P.list.push({ x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 2, r: 1, g: 1, b: 1, size: 0.1 });
  for (let f = 0; f < 3; f++) update.call(P, names, 1 / 60); // frames not drawn must not pile up ranges
  for (const a of names) {
    assert.equal(attrs[a].needsUpdate, true);
    assert.deepEqual(attrs[a].ranges, [{ start: 0, count: 5 * attrs[a].itemSize }], `${a}: only the 5 live slots`);
  }
});

test('3D: the foreman tag and bubble hide when his anchor is off screen', () => {
  const fn = body('scene3d.js', '  renderOverlay() {');
  assert.match(fn, /if \(fp\) \{[^\n]*\}\s*else this\.foremanTag\.style\.display = 'none'/, 'tag hidden when fp is null');
  assert.match(fn, /if \(fh\) \{[\s\S]*?\}\s*else this\.paintBubble\(this\.foremanBubble, null\)/, 'bubble cleared when fh is null');
});

// Polish round 5 render rules that can be checked without a browser: the pure helper is cut out of scene3d.js, and
// the first frame's shader link and the warm-ups are checked in source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('scene3d.js'), APP = read('app.js'), POR = read('portrait.js');
const PX = +SRC.match(/const DESK_MERGE_PX = (\d+)/)[1];
const fn = SRC.match(/function deskMerge\(a, b, closeIn, was\) \{[\s\S]*?\n\}/)[0];
const deskMerge = new Function('DESK_MERGE_PX', `${fn}; return deskMerge;`)(PX);

test('the Secretary\'s name folds into the Lobby label when the two pills are close, and splits zoomed in', () => {
  const label = [100, 100, 160, 124], at = (gap) => [160 + gap, 100, 240 + gap, 124];
  assert.equal(deskMerge(label, at(0), false, false), true, 'touching');
  assert.equal(deskMerge(label, [120, 110, 200, 134], false, false), true, 'overlapping');
  assert.equal(deskMerge(label, at(PX), false, false), true, 'at the limit');
  assert.equal(deskMerge(label, at(PX + 1), false, false), false, 'past the limit');
  assert.equal(deskMerge(label, at(PX + 14), false, true), true, 'once merged it stays merged a little longer');
  assert.equal(deskMerge(label, at(PX + 15), false, true), false);
  assert.equal(deskMerge(label, [100, 124 + PX + 1, 160, 150 + PX], false, false), false, 'far apart up and down counts too');
  assert.equal(deskMerge(label, at(0), true, true), false, 'zoomed in: two pills');
  assert.equal(deskMerge(null, at(0), false, false), false, 'a pill that is not on screen');
});

test('first frame: shaders are linked for the target the floor draws into, before it draws', () => {
  assert.match(SRC, /!\(this\.active && !this\.linked && this\.linkFirst\(\)\)/, 'the loop waits for the link');
  const cf = SRC.match(/\n  compileFor\(root\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(cf, /this\.post\.sceneRT/);
  assert.match(cf, /finally \{ r\.setRenderTarget\(prev\); \}/, 'the target is always put back');
  const lf = SRC.match(/\n  linkFirst\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(lf, /LINK_MAX \* 1000\) this\.linked = true/, 'never waits for ever');
  assert.match(lf, /\.then\(done, done\)/, 'a failed compile still draws');
});

test('warm-ups stay out of the first frame and out of a shift\'s opening', () => {
  assert.match(APP, /function liftVeil\(\) \{[\s\S]*?whenSettled\(\(\) => \{ releasePortraits\(\);/, 'portraits start once the floor has drawn and its shaders are through');
  assert.match(POR, /setTimeout\(releasePortraits, HOLD_MAX\)/, 'and at the latest after HOLD_MAX');
  assert.match(APP, /afterHiring\(prewarmFloorPrograms\)/);
  assert.match(APP, /afterHiring\(\(\) => \{ drawHiddenOnce\(parts\.splice\(0, HIDDEN_SLICE\)\)/, 'hidden parts a few at a time');
});

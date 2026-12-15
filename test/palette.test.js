// Command palette matcher tests. public/palette-match.js is pure, so it loads in node.
// The palette UI itself (public/palette.js) is checked in a real browser with the screenshot harness.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'palette-match.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')).then((mod) => ({ mod }), (e) => ({ mod: null, why: e.message })));
const pTest = (name, fn) => test(name, async (t) => {
  const { mod, why } = await load();
  if (!mod) assert.fail(`cannot import public/palette-match.js on Node ${process.version}: ${why}`); // fail, never skip
  await fn(mod, t);
});

pTest('word starts beat letters buried inside words', ({ score }) => {
  const a = score('rh', 'rush hour'), b = score('rh', 'search here');
  assert.ok(a > b, `rush hour ${a} should beat search here ${b}`);
  assert.ok(b > 0);
});

pTest('no subsequence means 0', ({ score }) => {
  assert.equal(score('xyz', 'rush hour'), 0);
  assert.equal(score('hr', 'h'), 0);
  assert.equal(score('ruhs', 'rush'), 0); // order matters
  assert.equal(score('', 'anything'), 0);
  assert.equal(score('a', ''), 0);
});

pTest('case-insensitive, spaces in the query ignored', ({ score }) => {
  assert.ok(score('BLUEPRINT', 'Blueprint') > 0);
  assert.equal(score('replay rush', 'Replay: rush hour'), score('replayrush', 'Replay: rush hour'));
  assert.ok(score('replay rush', 'Replay: rush hour · Dec 14, 7:16 PM · done') > 0);
});

pTest('consecutive runs beat scattered letters', ({ score }) => {
  assert.ok(score('rush', 'rush hour') > score('rush', 'rxuxsxh'));
  assert.ok(score('set', 'Hiring hall: Settings') > score('set', 'Start a shift, then'));
});

pTest('camelCase humps count as word starts', ({ score }) => {
  assert.ok(score('fp', 'foremanPanel') > score('fp', 'foremanxpanel'));
});

pTest('the best placement wins, not the first one found', ({ score }) => {
  // Greedy would take the "r" in "Replay" and scatter the rest; the DP finds the "rush" run.
  assert.ok(score('rush', 'Replay: rush hour') >= score('rush', 'abcdefg rush'));
  assert.ok(score('rush', 'Replay: rush hour') > score('rush', 'Replay: xuxsxh'));
});

pTest('rank: empty query returns the items unchanged', ({ rank }) => {
  const items = [{ l: 'b' }, { l: 'a' }, { l: 'c' }];
  assert.equal(rank('', items, 'l'), items);
  assert.equal(rank('   ', items, 'l'), items);
});

pTest('rank: drops non-matches, best first, ties keep original order', ({ rank }) => {
  const items = ['search here', 'xylophone', 'rush hour', 'Rush Hour', 'rush hour'];
  assert.deepEqual(rank('rh', items), ['rush hour', 'Rush Hour', 'rush hour', 'search here']);
  const objs = [{ id: 1, label: 'Fit floor' }, { id: 2, label: 'Fit floor' }, { id: 3, label: 'Fit floor' }];
  assert.deepEqual(rank('fit', objs, 'label').map((o) => o.id), [1, 2, 3]);
  assert.deepEqual(rank('fit', objs, (o) => o.label).map((o) => o.id), [1, 2, 3]);
});

pTest('rank: at most 50 results', ({ rank, MAX }) => {
  assert.equal(MAX, 50);
  const items = Array.from({ length: 80 }, (_, i) => `Worker: axo ${i}`);
  const out = rank('worker', items);
  assert.equal(out.length, 50);
  assert.deepEqual(out, items.slice(0, 50)); // all tie, so the first 50 in order
});

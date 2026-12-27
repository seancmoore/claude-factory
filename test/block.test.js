// Building assignment rules (public/block.js): which shift gets which of the three buildings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'block.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const blockTest = (name, fn) => test(name, async () => fn(await load()));
const seats = (m, b) => b.slots.map((_, i) => m.jobIn(b, i));

blockTest('three buildings, all free at first', (m) => {
  const b = m.createBlock();
  assert.equal(m.BUILDINGS, 3);
  assert.deepEqual(seats(m, b), [null, null, null]);
  assert.equal(m.buildingOf(b, 'a'), -1);
  assert.deepEqual(m.waiting(b), []);
});

blockTest('first free building wins', (m) => {
  const b = m.createBlock();
  assert.deepEqual(m.assign(b, 'a'), { building: 0, evicted: null });
  assert.deepEqual(m.assign(b, 'b'), { building: 1, evicted: null });
  assert.deepEqual(m.assign(b, 'c'), { building: 2, evicted: null });
  assert.deepEqual(seats(m, b), ['a', 'b', 'c']);
  assert.ok(m.isBusy(b, 0) && m.isBusy(b, 1) && m.isBusy(b, 2));
});

blockTest('assigning the same shift twice keeps its building', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b');
  assert.deepEqual(m.assign(b, 'a'), { building: 0, evicted: null });
  assert.deepEqual(seats(m, b), ['a', 'b', null]);
});

blockTest('a finished shift keeps its building while a free one is left', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b');
  assert.deepEqual(m.finish(b, 'a'), []);
  assert.equal(m.buildingOf(b, 'a'), 0);
  assert.equal(m.isBusy(b, 0), false);
  assert.deepEqual(m.assign(b, 'c'), { building: 2, evicted: null }); // the free one, not the finished one
  assert.deepEqual(seats(m, b), ['a', 'b', 'c']);
});

blockTest('with no free building the oldest finished one is reused', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b'); m.assign(b, 'c');
  m.finish(b, 'b'); m.finish(b, 'a'); // b finished first
  assert.deepEqual(m.assign(b, 'd'), { building: 1, evicted: 'b' });
  assert.deepEqual(m.assign(b, 'e'), { building: 0, evicted: 'a' });
  assert.deepEqual(seats(m, b), ['e', 'd', 'c']);
  assert.equal(m.buildingOf(b, 'a'), -1);
});

blockTest('a fourth live shift waits and moves in when one finishes', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b'); m.assign(b, 'c');
  assert.deepEqual(m.assign(b, 'd'), { building: -1, evicted: null });
  assert.deepEqual(m.assign(b, 'd'), { building: -1, evicted: null }); // asking again does not queue it twice
  assert.deepEqual(m.waiting(b), ['d']);
  assert.deepEqual(m.finish(b, 'b'), [{ job: 'd', building: 1, evicted: 'b' }]);
  assert.deepEqual(seats(m, b), ['a', 'd', 'c']);
  assert.deepEqual(m.waiting(b), []);
  assert.ok(m.isBusy(b, 1));
});

blockTest('the line is first come first served and nobody jumps it', (m) => {
  const b = m.createBlock();
  for (const j of ['a', 'b', 'c', 'd', 'e']) m.assign(b, j);
  assert.deepEqual(m.waiting(b), ['d', 'e']);
  assert.deepEqual(m.finish(b, 'c'), [{ job: 'd', building: 2, evicted: 'c' }]);
  assert.deepEqual(m.waiting(b), ['e']);
  assert.deepEqual(m.assign(b, 'f'), { building: -1, evicted: null });
  assert.deepEqual(m.waiting(b), ['e', 'f']);
  assert.deepEqual(m.finish(b, 'a'), [{ job: 'e', building: 0, evicted: 'a' }]);
  assert.deepEqual(m.finish(b, 'b'), [{ job: 'f', building: 1, evicted: 'b' }]);
  assert.deepEqual(seats(m, b), ['e', 'f', 'd']);
});

blockTest('a shift that ends while waiting leaves the line', (m) => {
  const b = m.createBlock();
  for (const j of ['a', 'b', 'c', 'd', 'e']) m.assign(b, j);
  assert.deepEqual(m.finish(b, 'd'), []);
  assert.deepEqual(m.waiting(b), ['e']);
  assert.deepEqual(m.finish(b, 'a'), [{ job: 'e', building: 0, evicted: 'a' }]);
});

blockTest('finishing twice does not make a shift look newer', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b'); m.assign(b, 'c');
  m.finish(b, 'a'); m.finish(b, 'b'); m.finish(b, 'a');
  assert.deepEqual(m.assign(b, 'd'), { building: 0, evicted: 'a' });
});

blockTest('a replay takes a free or finished building the same way, and holds it while open', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b');
  assert.deepEqual(m.assign(b, 'old'), { building: 2, evicted: null }); // replay of an old shift: the free one
  assert.deepEqual(m.assign(b, 'c'), { building: -1, evicted: null }); // an open replay is not evicted
  assert.deepEqual(m.release(b, 'old'), [{ job: 'c', building: 2, evicted: null }]); // closing it frees the building
  m.finish(b, 'a');
  assert.deepEqual(m.assign(b, 'old2'), { building: 0, evicted: 'a' }); // no free one: the finished one
});

blockTest('replaying a finished shift that still has its building reuses that building', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b');
  m.finish(b, 'b');
  assert.deepEqual(m.assign(b, 'b'), { building: 1, evicted: null });
  assert.ok(m.isBusy(b, 1));
  assert.deepEqual(m.release(b, 'b'), []);
  assert.deepEqual(seats(m, b), ['a', null, null]);
});

blockTest('release of a waiting shift only takes it out of the line', (m) => {
  const b = m.createBlock();
  for (const j of ['a', 'b', 'c', 'd']) m.assign(b, j);
  assert.deepEqual(m.release(b, 'd'), []);
  assert.deepEqual(m.waiting(b), []);
  assert.deepEqual(seats(m, b), ['a', 'b', 'c']);
});

blockTest('after a refresh live shifts are seated by start order', (m) => {
  const jobs = [{ id: 'z', createdAt: 100 }, { id: 'm', createdAt: 300 }, { id: 'a', createdAt: 200 }, { id: 'q', createdAt: 400 }];
  const order = m.startOrder(['q', 'm', 'a', 'z'], jobs);
  assert.deepEqual(order, ['z', 'a', 'm', 'q']);
  const b = m.createBlock();
  assert.deepEqual(order.map((id) => m.assign(b, id).building), [0, 1, 2, -1]);
  // the same set in any order seats the same way
  assert.deepEqual(m.startOrder(['a', 'z', 'q', 'm'], jobs), order);
  // ties go by id; shifts the job list does not know go last, in the order given
  assert.deepEqual(m.startOrder(['b', 'a'], [{ id: 'a', createdAt: 5 }, { id: 'b', createdAt: 5 }]), ['a', 'b']);
  assert.deepEqual(m.startOrder(['x2', 'x1', 'a'], [{ id: 'a', createdAt: 5 }]), ['a', 'x2', 'x1']);
});

blockTest('a building the owner picked is used when it is free, otherwise the usual rules apply', (m) => {
  const b = m.createBlock();
  assert.deepEqual(m.assign(b, 'a'), { building: 0, evicted: null });
  assert.deepEqual(m.assign(b, 'b', 2), { building: 2, evicted: null }); // picked building 3 although 2 is free
  assert.deepEqual(m.assign(b, 'c', 0), { building: 1, evicted: null }); // building 1 is taken: first free one
  assert.deepEqual(m.assign(b, 'd', 1), { building: -1, evicted: null }); // all busy: the line
  assert.deepEqual(m.assign(m.createBlock(), 'x', 7), { building: 0, evicted: null }); // no such building
});

blockTest('a continued shift goes on in the building it was in, whatever else is free', (m) => {
  const b = m.createBlock();
  m.assign(b, 'a'); m.assign(b, 'b');
  assert.equal(m.takeOver(b, 'b', 'c'), -1, 'still at work there');
  m.finish(b, 'b');
  assert.equal(m.takeOver(b, 'b', 'c'), 1, 'not the free third one');
  assert.deepEqual(seats(m, b), ['a', 'c', null]);
  assert.ok(m.isBusy(b, 1));
  assert.equal(m.takeOver(b, 'gone', 'd'), -1);
  assert.equal(m.takeOver(b, 'c', 'a'), -1, 'one that has a building keeps it');
});

'use strict';
// Every factory has its own Foreman, and a shift stays in the factory the server gave it (server/buildings.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pick, moveIn } = require('../server/buildings');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, 'public', f), 'utf8').replace(/\r\n/g, '\n');
const load = (f) => import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'public', f)).toString('base64'));
const APP = read('app.js');
const fnSource = (name) => { const m = APP.match(new RegExp(`\\nfunction ${name}\\([\\s\\S]*?\\n\\}\\n`)); assert.ok(m, name); return m[0]; };

test('a shift gets the building picked for it, else the one it was in, else the quietest free one', () => {
  const j = (id, building, more = {}) => ({ id, building, createdAt: 1, endedAt: 2, ...more });
  const next = { id: 'n', createdAt: 9 };
  assert.equal(pick(next, 2, [], []), 2);
  assert.equal(pick(next, 2, [j('a', 2)], []), 0, 'somebody is at work there');
  for (const junk of [7, -1, 1.5, '1', null, undefined]) assert.equal(pick(next, junk, [], []), 0);
  assert.equal(pick({ ...next, resumeFrom: 's1' }, null, [], [j('a', 1, { sessionId: 's1' })]), 1, 'a reply goes on where the shift was');
  assert.equal(pick({ ...next, resumeFrom: 's1' }, null, [j('b', 1)], [j('a', 1, { sessionId: 's1' })]), 0);
  assert.equal(pick({ ...next, standing: { id: 'o1', round: 2 } }, null, [], [j('b', 1, { standing: { id: 'o2', round: 1 } }), j('a', 2, { standing: { id: 'o1', round: 1 } })]), 2, 'the next round of a standing order');
  assert.equal(pick(next, null, [], [j('a', 0, { endedAt: 50 }), j('b', 1, { endedAt: 20 }), j('c', 2, { endedAt: 30 })]), 1);
  assert.equal(pick(next, null, [j('a', 0), j('b', 1), j('c', 2)], []), null, 'all taken: in line');
});

test('a building that comes free goes to the shift that has waited longest', () => {
  const live = [{ id: 'late', createdAt: 5, building: null }, { id: 'a', createdAt: 1, building: 0 }, { id: 'b', createdAt: 2, building: 2 }, { id: 'early', createdAt: 4, building: null }];
  assert.deepEqual(moveIn(live, live).map((m) => m.id), ['early']);
  assert.deepEqual(live.map((m) => m.building), [null, 0, 2, 1]);
});

test('the line on the page moves up into the buildings the server gave', async () => {
  const m = await load('block.js'), block = m.createBlock();
  for (const id of ['a', 'b', 'c', 'x', 'y']) m.assign(block, id);
  const given = {};
  block.want = (job) => given[job];
  given.y = 1; // the server let y in first, where b was
  assert.deepEqual(m.finish(block, 'b').map((v) => [v.job, v.building]), [['y', 1]]);
  assert.deepEqual(m.finish(block, 'c').map((v) => [v.job, v.building]), [['x', 2]], 'not told: the usual rules');
});

test('a replay in line has no say in which building it gets', () => {
  const want = new Function('S', 'tracks', APP.match(/\nblock\.want = (.*?); \/\//)[1].replace(/^/, 'return '))({ jobs: [{ id: 'live', building: 2 }, { id: 'old', building: 0 }] }, new Map([['live', {}], ['old', { replay: {} }]]));
  assert.deepEqual([want('live'), want('old'), want('unheard of')], [2, null, undefined]);
});

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
test('API: each factory keeps its own Foreman, and the shift that starts there says so', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-foremen-'));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ staff: { foreman: { name: 'Big Boss', morph: 'mint', hat: 'tophat' } }, factories: [{ name: 'Shop' }] }));
  const base = `http://127.0.0.1:${await freePort()}`;
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, FACTORY_PORT: base.split(':')[2], FACTORY_DATA: data, FACTORY_WORKSPACE: path.join(data, 'ws'), FACTORY_ONLINE_HOST: 'off' }, stdio: 'ignore' });
  t.after(async () => { await new Promise((r) => { proc.once('exit', r); proc.kill(); }); fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const call = async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'x-factory': '1' }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const state = async () => (await call('GET', '/api/state')).body;
  for (let i = 0; ; i++) { try { await state(); break; } catch (e) { if (i > 100) throw e; await new Promise((r) => setTimeout(r, 100)); } }
  const old = { name: 'Big Boss', morph: 'mint', hat: 'tophat' };
  assert.deepEqual((await state()).factories, [{ name: 'Shop', foreman: old }, { name: '', foreman: old }, { name: '', foreman: old }], 'the one Foreman of before runs all three');

  const r = await call('PUT', '/api/factories/2', { foreman: { name: ' Night  Owl ', morph: 'black' } });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.factories.map((f) => f.foreman), [old, old, { name: 'Night Owl', morph: 'black', hat: 'tophat' }]);
  assert.equal(r.body.factories[0].name, 'Shop', 'the names stay');
  for (const foreman of [{ morph: 'plaid' }, { hat: 'fez' }, { name: 5 }, 'x']) assert.equal((await call('PUT', '/api/factories/2', { name: 'No', foreman })).status, 400, JSON.stringify(foreman));
  assert.equal((await state()).factories[2].name, '', 'a refused change changes nothing');
  assert.deepEqual((await call('PUT', '/api/factories/2', { foreman: null })).body.factories[2].foreman, { name: 'Foreman', morph: 'gold', hat: 'crown' });
  await call('PUT', '/api/staff', { foreman: { name: 'All' } });
  assert.deepEqual((await state()).factories.map((f) => [f.foreman.name, f.foreman.morph]), [['All', 'mint'], ['All', 'mint'], ['All', 'gold']], 'the shared setting reaches every factory');

  const start = async (building) => (await call('POST', '/api/jobs', { demo: true, building })).body.job;
  const a = await start(1), b = await start(1);
  assert.equal(a.building, 1);
  assert.equal(b.building, 0, 'taken: the next free one');
  assert.equal((await call('GET', `/api/jobs/${a.id}/events`)).body.events.find((e) => e.kind === 'job.created').building, 1);
  assert.equal((await state()).jobs.find((j) => j.id === a.id).building, 1, 'a page that loads later seats it there too');
});

test('page: STAFF.foreman is the Foreman of the factory on screen', async () => {
  const m = await load('sim.js');
  const def = { ...m.STAFF_DEFAULTS.foreman }, owl = { name: 'Night Owl', morph: 'black', hat: 'none' };
  assert.equal(m.setForemen([{ name: '' }, { name: '' }, { name: '', foreman: owl }]), true);
  assert.equal(m.setForemen([{ name: 'x' }, { name: '' }, { name: '', foreman: { ...owl } }]), false, 'a factory was renamed, not its Foreman');
  assert.deepEqual(m.STAFF.foreman, def);
  assert.equal(m.showForeman(1), false, 'the same man');
  assert.equal(m.showForeman(2), true);
  assert.deepEqual(m.STAFF.foreman, owl);
  assert.equal(m.showForeman(-1), false);
  assert.deepEqual(m.foremanOf(0), def);
  assert.equal(m.setForemen(undefined), true, 'an older server sends none');
  assert.deepEqual(m.STAFF.foreman, def);
  const { MORPHS } = require('../server/crew');
  assert.deepEqual(Object.keys(m.MORPHS).sort(), [...MORPHS].sort(), 'server and page know the same colours');
});

test('page: a shift sits where the server put it, unless somebody is still at work there', async () => {
  const m = await load('block.js'), b = m.createBlock();
  m.assign(b, 'old'); m.finish(b, 'old');
  assert.deepEqual(m.seatIn(b, 'a', 0), { building: 0, evicted: 'old' });
  assert.deepEqual(m.seatIn(b, 'b', 0), { building: -1, evicted: null });
  assert.deepEqual(m.seatIn(b, 'a', 1), { building: -1, evicted: null }, 'it has one already');
  assert.deepEqual(m.seatIn(b, 'b', 9), { building: -1, evicted: null });
  assert.deepEqual(m.seatIn(b, 'b', 2), { building: 2, evicted: null });
  assert.equal(m.jobIn(b, 1), null);
});

test('page: the order box shows the steps of the shift on screen only', () => {
  const box = { lcFeed: { innerHTML: 'old' } };
  const S = { step: '', instant: true };
  const run = new Function('S', '$', 'esc', 'document', fnSource('paintStep') + fnSource('ticker') + 'return { ticker, paintStep };');
  const page = run(S, (id) => box[id], (s) => s.replace(/</g, '&lt;'), { createElement: () => { throw new Error('no row'); } });
  page.ticker('Boss · $ <ls>', '#fff', true);
  assert.equal(S.step, '<b>Boss</b> · $ &lt;ls>', 'remembered while the panels are rebuilt');
  assert.equal(box.lcFeed.innerHTML, 'old');
  page.paintStep(S.step);
  assert.equal(box.lcFeed.innerHTML, S.step);
  page.ticker('New shift started in Factory 2', '#fff');
  assert.equal(box.lcFeed.innerHTML, '<b>Boss</b> · $ &lt;ls>', 'news of another factory stays out');
  assert.match(fnSource('resetPanels'), /paintStep\(''\);/);
  assert.match(fnSource('attachPanels'), /paintStep\(S\.step\);/);
  assert.doesNotMatch(read('layout.js'), /lcFeed/);
});

// Naming the three buildings: cleaning, storage and API (server/names.js), and the page's side of it (public/names.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const names = require('../server/names');
const { remove } = require('./rig');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const page = () => import(pathToFileURL(path.join(ROOT, 'public', 'names.js')).href);
const ch = String.fromCharCode;

test('a name is cleaned: trimmed, one line, no hidden characters, 24 at most', () => {
  const c = (v, i = 0) => names.cleanName(v, i);
  assert.equal(c('  Big   Shop '), 'Big Shop');
  assert.equal(c('Line' + ch(10) + 'two' + ch(9) + 'x'), 'Line two x');
  assert.equal(c('a' + ch(0) + ch(27) + 'b' + ch(0x202e) + 'c' + ch(0x200b)), 'abc');
  assert.equal(c('x'.repeat(40)), 'x'.repeat(24));
  assert.equal(c('x'.repeat(23) + ' y'), 'x'.repeat(23), 'no space left at the cut');
  assert.equal([...c('\u{1F98E}'.repeat(30))].length, 24, 'an emoji is never cut in half');
  assert.equal(c('a' + ch(0xd83e)), 'a');
  assert.equal(c('<b>R&D</b> "x"'), '<b>R&D</b> "x"', 'markup is only text: the page escapes it');
  for (const v of ['', '   ', ch(7), null, undefined, 5, {}, []]) assert.equal(c(v), '', JSON.stringify(v));
});

test('the default name typed in is the default, for its own building only', () => {
  assert.equal(names.cleanName('factory 1', 0), '');
  assert.equal(names.cleanName('FACTORY 3', 2), '');
  assert.equal(names.cleanName('Factory 2', 0), 'Factory 2');
});

test('records: one object per building, junk becomes the default, unknown fields stay on disk but are not served', () => {
  const empty = [{ name: '' }, { name: '' }, { name: '' }];
  for (const raw of [undefined, null, 'x', {}, [], [null, 'Shop', ['a']], [{}, {}, {}, { name: 'fourth' }]]) assert.deepEqual(names.normalizeFactories(raw), empty, JSON.stringify(raw));
  const list = names.normalizeFactories([{ name: ' Shop ', profile: 'later' }]);
  assert.deepEqual(list, [{ name: 'Shop', profile: 'later' }, { name: '' }, { name: '' }]);
  assert.deepEqual(names.publicFactories(list), [{ name: 'Shop' }, { name: '' }, { name: '' }]);
});

test('page: defaults, an older server without the field, and what counts as a change', async () => {
  const { factoryName, setFactories } = await page();
  assert.deepEqual([0, 1, 2].map(factoryName), ['Factory 1', 'Factory 2', 'Factory 3']);
  assert.equal(setFactories(undefined), false);
  assert.equal(setFactories([{ name: '' }, null, { name: 7 }]), false);
  assert.equal(setFactories([{ name: '' }, { name: 'Shop' }]), true);
  assert.deepEqual([0, 1, 2].map(factoryName), ['Factory 1', 'Shop', 'Factory 3']);
  assert.equal(setFactories([{ name: '' }, { name: 'Shop' }, { name: '' }]), false);
  assert.equal(setFactories([]), true, 'back to the defaults');
});

test('billboard: the default keeps its size, any name fits, a long one takes two lines when that is bigger', async () => {
  const { signLayout } = await page();
  const per = (k) => (t, s) => t.length * s * k; // k: letter width as a share of the size
  const lay = (t, k = 0.72) => signLayout(t, per(k), { maxW: 936 });
  const one = lay('FACTORY 1');
  assert.deepEqual([one.lines, one.size], [['FACTORY 1'], 132]);
  assert.deepEqual(lay('WEEKLY MARKET RESEARCH X').lines, ['WEEKLY MARKET', 'RESEARCH X'], 'the evener split');
  const long = lay('THE LONGEST NAME ALLOWED');
  assert.equal(long.lines.length, 2);
  assert.equal(long.lines.join(' '), 'THE LONGEST NAME ALLOWED');
  assert.equal(lay('W'.repeat(24), 1.05).lines.length, 1, 'one word is never broken');
  for (const t of ['W'.repeat(24), 'WWWWWWWWWWW WWWWWWWWWWWW', 'A B C D E F G H I J K L', 'I', '']) {
    const r = lay(t, 1.05);
    assert.ok(r.size > 20 && r.size <= 132);
    for (const l of r.lines) assert.ok(per(1.05)(l, r.size) <= 936, `${t} is not clipped`);
    if (r.lines.length > 1) assert.ok(r.size * 1.04 * 2 <= 164, 'two lines fit the board height');
  }
});

test('no "Building N" is left on screen, and names go into HTML escaped', () => {
  for (const f of ['app.js', 'palette.js', 'scene2d.js', 'scene3d.js']) assert.doesNotMatch(read('public/' + f), /[Bb]uilding (\$\{|' \+)/, f);
  const app = read('public/app.js');
  assert.match(app, /<b>\$\{esc\(name\)\}<\/b>/);
  assert.match(app, /esc\(`Rename \$\{name\}`\)/);
  assert.match(app, /<b>\$\{esc\(factoryName\(target\)\)\} is free/);
  assert.doesNotMatch(read('public/scene3d.js'), /innerHTML[^\n]*factoryName/);
});

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer();
  srv.on('error', reject);
  srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
});
async function startServer(data) {
  const port = await freePort(), base = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: path.join(data, 'ws'), FACTORY_ONLINE_HOST: 'off' }, stdio: 'ignore' });
  const state = () => fetch(base + '/api/state').then((r) => r.json());
  for (let i = 0; ; i++) { try { await state(); break; } catch (e) { if (i > 100) { proc.kill(); throw e; } await new Promise((r) => setTimeout(r, 100)); } }
  const put = async (i, body, headers = { 'x-factory': '1' }) => {
    const r = await fetch(`${base}/api/factories/${i}`, { method: 'PUT', headers, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  return { base, state, put, stop: () => new Promise((r) => { proc.once('exit', r); proc.kill(); }) };
}

test('API: old data gets the defaults, a rename is cleaned, pushed to open pages and survives a restart', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-names-'));
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ idleMinutes: 7 }));
  let s = await startServer(data);
  t.after(async () => { await s.stop().catch(() => {}); await remove(data); });
  const boss = { name: 'Foreman', morph: 'gold', hat: 'crown' }, named = (...names) => names.map((name) => ({ name, foreman: boss })); // the Foremen: foremen.test.js
  assert.deepEqual((await s.state()).factories, named('', '', ''));

  const abort = new AbortController();
  const reader = (await fetch(s.base + '/api/stream', { signal: abort.signal })).body.getReader();
  let seen = '';
  const until = async (re) => { while (!re.test(seen)) { const { value, done } = await reader.read(); assert.ok(!done); seen += Buffer.from(value).toString('utf8'); } };
  await until(/"type":"hello".*"factories":\[/);

  const r = await s.put(1, { name: '  The   Shop ', profile: 'nope' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.factories, named('', 'The Shop', ''));
  await until(/"type":"factories","factories":\[\{"name":"",[^[]*\{"name":"The Shop"/);
  abort.abort();

  assert.equal((await s.put(1, { name: 5 })).status, 400);
  assert.equal((await s.put(1, {})).status, 400);
  assert.equal((await s.put(3, { name: 'x' })).status, 404);
  assert.equal((await s.put(1, { name: 'x' }, {})).status, 403, 'another site cannot rename');

  const file = path.join(data, 'config.json');
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const onDisk = async (want) => {
    for (let i = 0; i < 200 && JSON.stringify(saved().factories) !== JSON.stringify(want); i++) await new Promise((r2) => setTimeout(r2, 50));
    assert.deepEqual(saved().factories, want);
  };
  // the name has to be on disk before it is taken away: without it the file looks as it did before, saved or not
  assert.equal((await s.put(0, { name: 'Gone soon' })).status, 200);
  await onDisk(named('Gone soon', 'The Shop', ''));
  assert.deepEqual((await s.put(0, { name: ' ' })).body.factories[0], named('')[0], 'empty = back to the default');
  const want = named('', 'The Shop', '');
  await onDisk(want);
  assert.equal(saved().idleMinutes, 7, 'the other settings stay');
  await s.stop();
  s = await startServer(data);
  assert.deepEqual((await s.state()).factories, want);
});

'use strict';
// An ended shift's raw stream is kept gzipped: nothing in it may change, and it reads like a plain one (server/log.js).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { packLog, openPacked } = require('../server/log');
const H = require('../server/history');
const { rig, job, wait } = require('./rig');

const say = (text) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }) + '\n';
const LONG = Array.from({ length: 3000 }, (_, i) => say(`line ${i} é`)).join('');
const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pack-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  return (name, text) => { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; };
};
const read = async (s) => { const all = []; for await (const b of s) all.push(b); return Buffer.concat(all).toString('utf8'); };

test('a packed log is smaller, reads the same, and gives the same transcript lines', async (t) => {
  const file = temp(t), f = file('a.raw.jsonl', LONG), text = (l) => l.map((x) => x.message.content[0].text);
  const plain = [...await H.rawLines(f)];
  await packLog(f);
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['a.raw.jsonl.gz']);
  assert.ok(fs.statSync(f + '.gz').size < LONG.length / 3);
  assert.equal(await read(await openPacked(f)), LONG);
  assert.deepEqual(await H.rawLines(f), plain, 'also for a transcript that was open meanwhile');
  H.forget(f);
  assert.deepEqual(text(await H.rawLines(f)), text(plain));
  assert.equal(await H.rawLines(f), await H.rawLines(f), 'unpacked once, not at every question');
  H.forget(f);
  const small = file('b.raw.jsonl', say('one'));
  await packLog(small);
  assert.ok(fs.existsSync(small) && !fs.existsSync(small + '.gz'), 'a short one stays as it is');
  await assert.rejects(H.rawLines(path.join(path.dirname(f), 'none')), { code: 'ENOENT' });
});

test('the plain log stays when packing fails or reads back differently', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const file = temp(t), f = file('a.raw.jsonl', LONG), left = () => fs.readdirSync(path.dirname(f));
  const bad = t.mock.method(zlib, 'createGzip', () => { const z = new zlib.Gzip(); z.write(say('not in the shift')); return z; });
  await packLog(f);
  bad.mock.restore();
  assert.deepEqual(left(), ['a.raw.jsonl']);
  const full = t.mock.method(fs.promises, 'rename', async () => { throw Object.assign(new Error('no'), { code: 'EIO' }); });
  await packLog(f);
  full.mock.restore();
  assert.deepEqual(left(), ['a.raw.jsonl']);
  assert.equal(fs.readFileSync(f, 'utf8'), LONG);
  assert.equal(said.mock.callCount(), 2);
});

test('the pack is on the disk for certain before it counts, and counts before the plain log goes', async (t) => {
  const f = temp(t)('a.raw.jsonl', LONG), did = [], { open, rename, rm } = fs.promises;
  t.mock.method(fs.promises, 'open', async (p, mode) => {
    const fh = await open(p, mode), sync = fh.sync;
    if (mode === 'r+') fh.sync = async () => { await sync.call(fh); did.push('sync'); };
    return fh;
  });
  t.mock.method(fs.promises, 'rename', async (...a) => { await rename(...a); did.push('rename'); });
  t.mock.method(fs.promises, 'rm', async (p, o) => { await rm(p, o); if (p === f) did.push('rm'); });
  await packLog(f);
  assert.deepEqual(did, ['sync', 'rename', 'rm']);
});

test('a plain log that somebody holds is deleted at the next try, and a whole pack is never written over', async (t) => {
  const said = t.mock.method(console, 'error', () => {});
  const f = temp(t)('a.raw.jsonl', LONG), left = () => fs.readdirSync(path.dirname(f)), { rm } = fs.promises;
  const held = t.mock.method(fs.promises, 'rm', async (p, o) => { if (p === f) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return rm(p, o); });
  await packLog(f);
  held.mock.restore();
  assert.deepEqual(left(), ['a.raw.jsonl', 'a.raw.jsonl.gz']);
  assert.match(said.mock.calls[0].arguments[0], /is packed, but its plain file could not be deleted/);
  fs.writeFileSync(f, LONG.slice(0, LONG.length / 2)); // a power cut could leave it like this
  await packLog(f);
  assert.deepEqual(left(), ['a.raw.jsonl', 'a.raw.jsonl.gz'], 'they differ: both stay');
  assert.equal(await read(await openPacked(f)), LONG);
  assert.equal((await H.rawLines(f)).length, 3000, 'the pack was checked, so it is what gets read');
  fs.writeFileSync(f, LONG);
  await packLog(f);
  assert.deepEqual(left(), ['a.raw.jsonl.gz']);
});

test('of a damaged pack everything that still comes out is shown, and the plain log is taken if it is there', async (t) => {
  const mixed = Array.from({ length: 6000 }, (_, i) => say(`line ${i} ${Math.sin(i)}`)).join('');
  const f = temp(t)('a.raw.jsonl', mixed), text = (l) => l.map((x) => x.message.content[0].text);
  const whole = text(await H.rawLines(f));
  await packLog(f);
  H.forget(f);
  const gz = fs.readFileSync(f + '.gz');
  fs.writeFileSync(f + '.gz', gz.subarray(0, Math.floor(gz.length * 0.9)));
  const some = await H.rawLines(f);
  assert.equal(some.damaged, true);
  assert.ok(some.length > 5000 && some.length < 6000, some.length + ' lines');
  assert.deepEqual(text(some), whole.slice(0, some.length));
  H.forget(f);
  const flipped = Buffer.from(gz); flipped[gz.length >> 1] ^= 1;
  fs.writeFileSync(f + '.gz', flipped);
  assert.ok((await H.rawLines(f)).damaged);
  H.forget(f);
  fs.writeFileSync(f, mixed);
  const all = await H.rawLines(f);
  assert.deepEqual([all.damaged, all.length], [undefined, 6000]);
  await packLog(f);
  assert.equal(await read(await openPacked(f)), mixed, 'packed anew');
});

describe('packing in the server', { concurrency: 3 }, () => { // side by side, each with its own server, port and folder

test('a shift is packed once it has ended, and its transcript, download and removal go on as before', async (t) => {
  const r = await rig(t, ['chatty']), jobs = path.join(r.dir, 'data', 'jobs');
  const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting');
  const raw = path.join(jobs, own.id + '.raw.jsonl'), get = async (p) => (await fetch(`http://127.0.0.1:${r.port}/api/jobs/${own.id}/${p}`)).text();
  const before = [await get('raw'), JSON.parse(await get('transcript?worker=foreman')).items];
  assert.ok(before[1].length);
  await wait(100);
  assert.ok(fs.existsSync(raw), 'not while it can still write');
  await r.req('POST', `/api/jobs/${own.id}/end`);
  await r.until(() => fs.existsSync(raw + '.gz') && !fs.existsSync(raw));
  assert.equal(await get('raw'), before[0]);
  assert.deepEqual(JSON.parse(await get('transcript?worker=foreman')).items, before[1]);
  await r.req('DELETE', `/api/jobs/${own.id}`);
  assert.deepEqual(fs.readdirSync(jobs).filter((f) => f.startsWith(own.id)), []);
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/api/jobs/${own.id}/raw`)).status, 404);
});

test('what a crash left is packed at the next start; logs from before there were packs stay as they are', async (t) => {
  const r = await rig(t, ['chatty']), jobs = path.join(r.dir, 'data', 'jobs'), index = path.join(jobs, 'index.json'), list = () => { try { return JSON.parse(fs.readFileSync(index, 'utf8')); } catch { return []; } };
  const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting');
  await r.until(() => list()[0]?.status === 'waiting');
  await r.kill();
  const raw = path.join(jobs, own.id + '.raw.jsonl'), old = path.join(jobs, 'old.raw.jsonl');
  for (const f of [raw, old]) fs.writeFileSync(f + '.gz.tmp', 'half a pack');
  fs.writeFileSync(old, LONG);
  const { packs, ...before } = list()[0];
  assert.equal(packs, true);
  fs.writeFileSync(index, JSON.stringify([{ ...before, id: 'old', status: 'done' }, ...list()]));
  await r.boot();
  await r.until(() => fs.existsSync(raw + '.gz') && !fs.existsSync(raw));
  assert.deepEqual(fs.readdirSync(jobs).filter((f) => f.includes('.raw.')).sort(), [own.id + '.raw.jsonl.gz', 'old.raw.jsonl'].sort()); // the old one was first in the list
});

test('packing waits for the last line, and a shift that is being packed can be removed at once', async (t) => {
  const pre = temp(t)('slow.js', `const fs = require('fs'), zlib = require('zlib'), { Transform } = require('stream');
if (process.argv[1]?.endsWith('index.js')) {
  const create = fs.createWriteStream, gzip = zlib.createGzip;
  fs.createWriteStream = (f, o) => { // the raw log reaches the disk late
    const s = create(f, o), { _write, _writev } = s;
    if (f.endsWith('.raw.jsonl')) { s._write = (...a) => setTimeout(() => _write.apply(s, a), 700); s._writev = (...a) => setTimeout(() => _writev.apply(s, a), 700); }
    return s;
  };
  Object.defineProperty(zlib, 'createGzip', { value: () => fs.existsSync(__filename + '.on') ? new Transform({ transform(b, e, cb) { this.push(b); fs.writeFileSync(__filename + '.busy', ''); setTimeout(cb, 60000).unref(); } }) : gzip() });
}`).replace(/\\/g, '/');
  const r = await rig(t, ['chatty'], { NODE_OPTIONS: `--require "${pre}"` }), jobs = path.join(r.dir, 'data', 'jobs');
  const shift = async (n) => {
    const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
    await r.until(async () => (await job(r, n)).status === 'waiting');
    await r.req('POST', `/api/jobs/${own.id}/end`);
    return own.id;
  };
  const first = path.join(jobs, await shift(0) + '.raw.jsonl');
  await r.until(() => fs.existsSync(first + '.gz') && !fs.existsSync(first));
  const lines = (await read(await openPacked(first))).trim().split('\n');
  assert.equal(JSON.parse(lines.at(-1)).type, 'result');
  fs.writeFileSync(pre + '.on', '');
  const id = await shift(1);
  await r.until(() => fs.existsSync(pre + '.busy'));
  const at = Date.now();
  await r.req('DELETE', `/api/jobs/${id}`);
  assert.ok(Date.now() - at < 20000, 'it did not wait for the packing');
  await wait(300);
  assert.deepEqual(fs.readdirSync(jobs).filter((f) => f.startsWith(id)), []);
});

});

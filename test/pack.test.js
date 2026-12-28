'use strict';
// An ended shift's raw stream is kept gzipped: nothing in it may change, and it reads like a plain one (server/log.js).
const test = require('node:test');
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

'use strict';
// Long histories are read and sent in pieces: the thread that reads them also streams the live shifts (server/history.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Writable } = require('stream');
const H = require('../server/history');

const ID = '20260101000000-abcd';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-hist-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const line = (seq, kind, extra = {}) => JSON.stringify({ kind, ...extra, seq, t: seq * 10, job: ID });
function file(name, text) { const f = path.join(dir, name); fs.writeFileSync(f, text); return f; }
// Collects an answer; counts the bytes read from disk and the biggest piece written.
async function answer(fn, opts = {}) {
  const parts = [], got = { read: 0, biggest: 0 };
  const res = new Writable({ highWaterMark: 1000, write(c, e, cb) { parts.push(c); got.biggest = Math.max(got.biggest, c.length); setImmediate(cb); }, ...opts });
  res.writeHead = (s) => { got.status = s; };
  const open = fs.promises.open;
  fs.promises.open = async (...a) => { const fh = await open(...a), read = fh.read.bind(fh); fh.read = async (...b) => { const r = await read(...b); got.read += r.bytesRead; return r; }; return fh; };
  try { await fn(res); } finally { fs.promises.open = open; }
  got.body = JSON.parse(Buffer.concat(parts).toString('utf8'));
  return got;
}

const long = 'é'.repeat(1500000); // one line longer than a piece, and characters that must not be cut in two
const events = [line(1, 'job.created', { prompt: 'go' })];
for (let i = 2; i <= 6000; i++) events.push(line(i, i % 50 ? 'worker.tool' : 'worker.spawn', { input: { q: `"seq":9${i}`, kind: 'x', pad: 'y'.repeat(500) } }));
events.push(line(6001, 'foreman.text', { text: long }), line(6002, 'job.end', { status: 'done' }));
const whole = file('whole.jsonl', events.join('\n') + '\n');

test('a whole history goes out complete, in pieces, without the lines a crash or a full disk cut short', async () => {
  const a = await answer((res) => H.sendEvents(res, whole, ID));
  assert.deepEqual(a.body.events.map((e) => e.seq), events.map((_, i) => i + 1));
  assert.equal(a.body.events[6000].text, long);
  assert.ok(a.biggest < 4.5e6 && a.read > 6e6, 'never the whole file at once');
  const torn = file('torn.jsonl', [events[0], events[1].slice(0, 200), '', events[2], events[3].slice(0, 90)].join('\n'));
  assert.deepEqual((await answer((res) => H.sendEvents(res, torn, ID))).body.events.map((e) => e.seq), [1, 3]);
  assert.deepEqual((await answer((res) => H.sendEvents(res, file('none.jsonl', ''), ID))).body.events, []);
});

test('?after reads the end of the file only; ?kinds picks by the event\'s own kind', async () => {
  const f = file('short.jsonl', events.slice(0, 6000).join('\n') + '\n');
  const a = await answer((res) => H.sendEvents(res, f, ID, { after: 5990 }));
  assert.deepEqual(a.body.events.map((e) => e.seq), [5991, 5992, 5993, 5994, 5995, 5996, 5997, 5998, 5999, 6000]);
  assert.ok(a.read < 400000, `read ${a.read} of ${fs.statSync(f).size} bytes`);
  assert.equal((await answer((res) => H.sendEvents(res, whole, ID, { after: 3 }))).body.events.length, 5999);
  const k = await answer((res) => H.sendEvents(res, whole, ID, { kinds: ['job.created', 'worker.spawn'] }));
  assert.equal(k.body.events.length, 121);
  assert.deepEqual((await H.readEvents(whole, ID, ['job.created'])).map((e) => e.kind), ['job.created', 'job.end'], 'and the newest one, for the length');
});

test('a reader that goes away ends the reading', async () => {
  let n = 0;
  const res = new Writable({ highWaterMark: 10, write(c, e, cb) { if (++n > 2) this.destroy(); else cb(); } });
  res.writeHead = () => {};
  await H.sendEvents(res, whole, ID);
  assert.ok(res.destroyed);
});

test('a raw stream is read on from where it was, and only what a transcript needs is kept', async () => {
  const say = (text) => JSON.stringify({ type: 'assistant', uuid: 'u', message: { usage: {}, content: [{ type: 'text', text }] }, tool_use_result: 'x'.repeat(1000) });
  const f = file('raw.jsonl', say('one') + '\n{"type":"system","subtype":"thinking_tokens"}\n' + say('two').slice(0, 40));
  const a = await H.rawLines(f);
  assert.deepEqual(a, [{ type: 'assistant', parent_tool_use_id: undefined, agent_id: undefined, message: { content: [{ type: 'text', text: 'one' }] } }]);
  fs.appendFileSync(f, say('two').slice(40)); // complete, but its line end is still to come
  assert.equal((await H.rawLines(f)).length, 2);
  fs.appendFileSync(f, '\n' + say('three') + '\n');
  const got = await answer(async (res) => { const l = await H.rawLines(f); assert.deepEqual(l.map((x) => x.message.content[0].text), ['one', 'two', 'three']); await H.sendList(res, { from: 0 }, 'items', l); });
  assert.ok(got.read < 1500, 'only the new part is read');
  assert.equal(got.body.items.length, 3);
  assert.equal((await answer((res) => H.sendList(res, { a: 1 }, 'items', Array(3000).fill('z'.repeat(1000))))).biggest < 600000, true);
  H.forget(f);
});

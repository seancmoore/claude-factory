'use strict';
// A full disk or a missing folder costs a shift's log the lines on their way, not everything that comes after (server/log.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openLog } = require('../server/log');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const end = (log) => new Promise((r) => log.end(r));

test('a log goes on by itself after a failed write, and after its folder comes back', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const errors = [], opts = { again: 30, onError: (e) => errors.push(e.message) };
  let stream;
  const create = fs.createWriteStream;
  t.mock.method(fs, 'createWriteStream', (...a) => (stream = create(...a)));

  const f = path.join(dir, 'a.jsonl'), log = openLog(f, opts);
  log.write('one\n');
  await new Promise((r) => log.synced(r));
  assert.equal(fs.readFileSync(f, 'utf8'), 'one\n', 'synced: on disk');
  fs.appendFileSync(f, 'tw'); // the disk was full in the middle of this line
  stream.destroy(new Error('ENOSPC'));
  await wait(5);
  log.write('three\n');
  await new Promise((r) => log.synced(r)); // never hangs, also with nothing to write to
  await wait(80);
  log.write('four\n');
  await end(log);
  assert.equal(fs.readFileSync(f, 'utf8'), 'one\ntw\nthree\nfour\n');
  assert.deepEqual(errors, ['ENOSPC']);

  const g = path.join(dir, 'gone', 'b.jsonl'), late = openLog(g, opts);
  late.write('lost\n');
  await wait(20);
  late.write('kept\n');
  fs.mkdirSync(path.dirname(g));
  await end(late); // the shift ended before the next try: written now
  assert.equal(fs.readFileSync(g, 'utf8'), '\nkept\n');
  const never = openLog(path.join(dir, 'no', 'c.jsonl'), opts);
  await wait(20);
  never.write('x\n');
  await end(never);
});

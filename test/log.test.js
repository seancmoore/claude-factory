'use strict';
// A full disk or a missing folder costs a shift's log nothing (server/log.js).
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
  assert.equal(fs.readFileSync(f, 'utf8'), 'one\nthree\nfour\n', 'the half line is written over');
  assert.deepEqual(errors, ['ENOSPC']);

  const g = path.join(dir, 'gone', 'b.jsonl'), late = openLog(g, opts);
  late.write('first\n');
  await wait(20);
  late.write('kept\n');
  fs.mkdirSync(path.dirname(g));
  await end(late); // the shift ended before the next try: written now
  assert.equal(fs.readFileSync(g, 'utf8'), 'first\nkept\n');
  const never = openLog(path.join(dir, 'no', 'c.jsonl'), opts);
  await wait(20);
  never.write('x\n');
  await end(never);
});

test('no line is lost or doubled while a disk is full for several tries', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-log-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
  const real = { write: fs.write, writev: fs.writev };
  let full = false;
  // a full disk takes the first few bytes, then nothing
  t.mock.method(fs, 'write', (fd, buf, off, len, pos, cb) => (full
    ? real.write(fd, buf, off, Math.min(3, len), pos, () => cb(Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }), 0)) : real.write(fd, buf, off, len, pos, cb)));
  t.mock.method(fs, 'writev', (fd, bufs, pos, cb) => (full ? process.nextTick(cb, Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }), 0) : real.writev(fd, bufs, pos, cb)));
  const f = path.join(dir, 'x.jsonl');
  let errors = 0;
  const log = openLog(f, { again: 30, onError: () => { errors++; } }), all = [];
  for (let i = 0; i < 60; i++) {
    if (i === 10) full = true;
    if (i === 45) full = false;
    all.push(`line ${i}\n`);
    log.write(all[i]);
    await wait(8);
  }
  await end(log);
  assert.ok(errors >= 3, `${errors} tries failed`);
  assert.equal(fs.readFileSync(f, 'utf8'), all.join(''));
});

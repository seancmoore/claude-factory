'use strict';
// The last save at closing can come at any moment of an ordinary one. The file must be whole then, and hold the last save.
// Runs the real functions of server/index.js. The ordinary save is held still at the moment in question, not left to luck.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '../server/index.js'), 'utf8').replace(/\r\n/g, '\n');
const code = SRC.slice(SRC.indexOf('const RENAME_RETRY'), SRC.indexOf('let jobs = readJSON'));
const OLD = { list: 'older '.repeat(2000) }, LAST = { list: 'last' };

// A folder of its own, and the save functions on top of `faked` (what differs from the real fs).
function setUp(t, faked) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-save-')), file = path.join(dir, 'index.json');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  const errors = [];
  const api = new Function('fs', 'console', `let owner = true, shuttingDown = false; ${code}
    return { save: writeJSONAtomic, last: flushSync, close: () => { shuttingDown = true; }, busy: (f) => writers.get(f).busy };`)({ ...fs, ...faked }, { error: (m) => errors.push(m) });
  const idle = async () => { for (let i = 0; i < 1000 && api.busy(file); i++) await new Promise((r) => setTimeout(r, 5)); assert.equal(api.busy(file), false, 'the ordinary save ended'); };
  return { api, file, errors, idle, now: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}
const no = (code) => Object.assign(new Error(code), { code });

test('the last save comes while an ordinary one is half written', async (t) => {
  let goOn;
  const s = setUp(t, { writeFile: (f, text, cb) => {
    const fd = fs.openSync(f, 'w');
    fs.writeSync(fd, text.slice(0, 5000));
    goOn = () => { fs.writeSync(fd, text.slice(5000)); fs.closeSync(fd); cb(null); };
  } });
  s.api.save(s.file, () => OLD);
  s.api.close();
  assert.ok(s.api.last(s.file, LAST), s.errors.join());
  goOn();
  await s.idle();
  assert.deepEqual(s.now(), LAST);
  assert.deepEqual(s.errors, []);
});

test('the last save comes while an ordinary one is put in place', async (t) => {
  let asked = false;
  const s = setUp(t, { // the system takes its time with a rename it was given in the background
    rename: (a, b, cb) => { asked = true; setTimeout(() => fs.rename(a, b, cb), 50); },
    renameSync: (a, b) => { asked = true; fs.renameSync(a, b); },
  });
  s.api.save(s.file, () => OLD);
  while (!asked) await new Promise(setImmediate);
  s.api.close();
  assert.ok(s.api.last(s.file, LAST), s.errors.join());
  await s.idle();
  assert.deepEqual(s.now(), LAST);
});

test('the last save comes while an ordinary one waits to try its rename again', async (t) => {
  let refused = 0;
  const refuse = () => (refused++ ? null : no('EPERM'));
  const s = setUp(t, {
    rename: (a, b, cb) => { const e = refuse(); if (e) return cb(e); fs.rename(a, b, cb); },
    renameSync: (a, b) => { const e = refuse(); if (e) throw e; fs.renameSync(a, b); },
  });
  s.api.save(s.file, () => OLD);
  while (!refused) await new Promise(setImmediate);
  s.api.close();
  assert.ok(s.api.last(s.file, LAST), s.errors.join());
  await s.idle();
  assert.deepEqual(s.now(), LAST);
});

test('a last save that fails does not stop the ordinary one, and a later ordinary save works again', async (t) => {
  let fail = true;
  const s = setUp(t, { writeFileSync: (...a) => { if (fail) throw no('ENOSPC'); fs.writeFileSync(...a); } });
  s.api.save(s.file, () => OLD);
  assert.equal(s.api.last(s.file, LAST), false);
  await s.idle();
  assert.deepEqual(s.now(), OLD);
  fail = false;
  assert.ok(s.api.last(s.file, LAST));
  s.api.save(s.file, () => OLD); // a restart that was given up: the server goes on and saves again
  await s.idle();
  assert.deepEqual(s.now(), OLD);
});

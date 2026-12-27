'use strict';
// The word on a factory's sign over the town: a Foreman who works alone is at work, not "Starting" for an hour.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const app = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const signWord = new Function(app.match(/\nfunction signWord\([\s\S]*?\n\}\n/)[0] + 'return signWord;')();

test('a running factory says Starting only until its first tool call', () => {
  const run = { status: 'running' };
  assert.equal(signWord(run, 0, 0), 'Starting');
  assert.equal(signWord(run, 0, 1), 'Foreman at work');
  assert.equal(signWord(run, 0, 1, 'Big Boss'), 'Big Boss at work');
  assert.equal(signWord(run, 3, 40), '3 on the floor');
  assert.equal(signWord({ status: 'running', wait: { kind: 'busy', word: 'Waiting' } }, 0, 5), 'Foreman at work');
});

test('a shift that waits, ended or failed says so', () => {
  assert.equal(signWord({ status: 'waiting', wait: { kind: 'finished', word: 'Finished' } }, 0, 9), 'Finished');
  assert.equal(signWord({ status: 'done' }, 0, 9), 'Done');
  assert.equal(signWord({ status: 'failed' }, 2, 9), 'Failed');
});

test('the sign asks the shift that is in the building', () => {
  assert.match(app, /signWord\(info, ws\.length, trackIn\(b\)\?\.toolIds\.size \|\| 0, foremanOf\(b\)\.name\)/);
});

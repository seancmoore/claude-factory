'use strict';
// Claude's output stream: cutting it into lines, and leaving pictures out of the log.
const test = require('node:test');
const assert = require('node:assert/strict');
const { lineSplitter, dropPictures } = require('../server/lines');

test('lines come out whole however the chunks fall', () => {
  const text = '{"a":1}\r\n\n  {"b":"é"}\n' + 'x'.repeat(50) + '\nunfinished';
  for (let size = 1; size <= text.length; size++) {
    const got = [], feed = lineSplitter((l) => got.push(l));
    for (let i = 0; i < text.length; i += size) feed(text.slice(i, i + size));
    assert.deepEqual(got, ['{"a":1}', '{"b":"é"}', 'x'.repeat(50)], `chunks of ${size}`);
  }
});

test('a picture leaves the line, everything else stays', () => {
  const pic = 'iVBOR/+0'.repeat(1000) + '==';
  const msg = { type: 'user', message: { content: [{ type: 'tool_result', content: [{ type: 'text', text: 'before' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pic } }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: pic } }] }] }, tool_use_result: { type: 'image', file: { base64: pic, type: 'image/png' } }, after: 'end' };
  const line = dropPictures(JSON.stringify(msg));
  assert.ok(line.length < 500);
  for (const c of [msg.message.content[0].content[1], msg.message.content[0].content[2]]) c.source.data = '';
  msg.tool_use_result.file.base64 = '';
  assert.deepEqual(JSON.parse(line), msg);
});

test('text that only looks like a picture is kept', () => {
  const words = 'some words, not base64. '.repeat(200), pic = 'QUJD'.repeat(1000);
  for (const o of [{ base64: 1, data: words }, { base64: 'short', data: 'QUJD' }, { text: `base64 "data":"${pic}"` }, { data: pic, note: 'no key word here' }]) {
    const s = JSON.stringify(o);
    assert.equal(dropPictures(s), s);
  }
});

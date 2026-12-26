'use strict';
// Reading Claude's output stream. Pure.

// Cuts a stream of text chunks into lines. Only the new chunk is searched: a line with a picture in it runs to megabytes
// and arrives in dozens of chunks, and searching from its start each time made a long shift cost seconds.
function lineSplitter(onLine) {
  let parts = [];
  return (chunk) => {
    let start = 0;
    for (let i = chunk.indexOf('\n'); i !== -1; i = chunk.indexOf('\n', start)) {
      parts.push(chunk.slice(start, i));
      start = i + 1;
      const line = (parts.length === 1 ? parts[0] : parts.join('')).trim();
      parts = [];
      if (line) onLine(line);
    }
    if (start < chunk.length) parts.push(chunk.slice(start));
  };
}

// Takes the bytes of pictures out of one line of JSON. Nothing here shows them, and they are most of a log. A key inside a
// text is escaped (\"data\"), so only real base64 fields match; the line stays valid JSON.
const PICTURE_MIN = 2000;
const KEYS = ['"data":"', '"base64":"'];
const BASE64 = /^[A-Za-z0-9+/=]+$/;
function dropPictures(line) {
  if (line.length < PICTURE_MIN || !line.includes('base64')) return line;
  for (const key of KEYS) {
    const out = [];
    let from = 0;
    for (let i = line.indexOf(key); i !== -1; i = line.indexOf(key, i)) {
      const a = i + key.length, b = line.indexOf('"', a);
      if (b === -1) break;
      if (b - a >= PICTURE_MIN && BASE64.test(line.slice(a, a + 200)) && BASE64.test(line.slice(b - 200, b))) { out.push(line.slice(from, a)); from = b; }
      i = b;
    }
    if (from) line = out.join('') + line.slice(from);
  }
  return line;
}

module.exports = { lineSplitter, dropPictures };

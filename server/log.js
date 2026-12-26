'use strict';
// A shift's log file. A full disk, or a folder that is away for a while, costs nothing: a line stays in memory until it is
// known to be on disk (up to WAIT_MAX in all), and the file is opened again until it works. (The stream alone would stay
// closed after its first error, and the rest of the shift be missing from its history.)
const fs = require('fs');

const WAIT_MAX = 16e6; // characters
const AGAIN_MS = 5000;

function openLog(file, { onError = () => {}, again = AGAIN_MS } = {}) {
  let out = null, timer = null, ended = false;
  let queue = [], size = 0; // not known to be on disk, oldest first
  let good = 0; // bytes that are
  function open() {
    // From the last good byte on: what a failed write left half done is written over with the same lines.
    const me = out = fs.createWriteStream(file, good ? { flags: 'r+', start: good } : { flags: 'w' }), from = good;
    me.done = (s) => { good = from + me.bytesWritten; queue.shift(); size -= s.length; };
    me.on('error', (e) => {
      if (out === me) out = null;
      if (e.code === 'ENOENT') good = 0; // the file is gone: start it again
      onError(e);
      if (!ended) { timer = setTimeout(open, again); timer.unref(); }
    });
    if (queue.length) { queue = [queue.join('')]; put(queue[0]); }
  }
  function put(s) {
    const me = out;
    me.write(s, (e) => { if (!e && out === me) me.done(s); });
  }
  open();
  return {
    write(s) {
      if (ended || (!out && size + s.length > WAIT_MAX)) return;
      queue.push(s); size += s.length;
      if (out) put(s);
    },
    // Calls back when everything written so far is on disk, or cannot be.
    synced(cb) { if (out && !ended) out.write('', () => cb()); else cb(); },
    end(cb = () => {}) {
      if (ended) return cb();
      ended = true;
      clearTimeout(timer);
      if (!out && queue.length) open(); // one more try
      if (out) out.end(() => cb()); else cb();
    },
  };
}

module.exports = { openLog };

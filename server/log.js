'use strict';
// A shift's log file. A full disk, or a folder that is away for a moment, costs the lines that were on their way: what comes
// after waits in memory (up to WAIT_MAX) and the file is opened again until it works. (The stream alone would stay closed,
// and the rest of the shift be missing from its history.)
const fs = require('fs');

const WAIT_MAX = 16e6; // characters
const AGAIN_MS = 5000;

function openLog(file, { onError = () => {}, again = AGAIN_MS } = {}) {
  let out = null, timer = null, waiting = [], size = 0, ended = false;
  function open(flags) {
    const me = out = fs.createWriteStream(file, { flags });
    me.on('error', (e) => {
      out = null;
      onError(e);
      if (!ended) { timer = setTimeout(reopen, again); timer.unref(); }
    });
  }
  function reopen() {
    open('a');
    out.write('\n' + waiting.join('')); // the last line may have been cut short
    waiting = []; size = 0;
  }
  open('w');
  return {
    write(s) {
      if (ended) return;
      if (out) out.write(s); else if ((size += s.length) <= WAIT_MAX) waiting.push(s);
    },
    // Calls back when everything written so far is on disk, or cannot be.
    synced(cb) { if (out && !ended) out.write('', () => cb()); else cb(); },
    end(cb = () => {}) {
      if (ended) return cb();
      ended = true;
      clearTimeout(timer);
      if (!out && waiting.length) reopen();
      if (out) out.end(() => cb()); else cb();
    },
  };
}

module.exports = { openLog };

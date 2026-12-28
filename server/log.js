'use strict';
// A shift's log file. A full disk, or a folder that is away for a while, costs nothing: a line stays in memory until it is
// known to be on disk (up to WAIT_MAX in all), and the file is opened again until it works. (The stream alone would stay
// closed after its first error, and the rest of the shift be missing from its history.)
const fs = require('fs');
const zlib = require('zlib');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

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

// The raw stream of an ended shift is kept gzipped (a quarter of the size). It is only read again for a transcript or a
// download. The plain file goes once the packed one is on the disk and reads back the same; until then both may be there.
const PACK_MIN = 64 * 1024; // bytes; less is not worth it
async function hashOf(...from) {
  const h = crypto.createHash('sha256');
  await pipeline(...from, h);
  return h.digest('hex');
}
async function packLog(file) {
  const gz = file + '.gz', tmp = gz + '.tmp';
  try {
    if ((await fs.promises.stat(file)).size < PACK_MIN) return;
    await pipeline(fs.createReadStream(file), zlib.createGzip(), fs.createWriteStream(tmp));
    const fh = await fs.promises.open(tmp, 'r+');
    try { await fh.sync(); } finally { await fh.close(); }
    if (await hashOf(fs.createReadStream(file)) !== await hashOf(fs.createReadStream(tmp), zlib.createGunzip())) throw new Error('it reads back differently');
    await fs.promises.rename(tmp, gz);
    await fs.promises.rm(file);
  } catch (e) { // the plain file stays, and is what gets read
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    if (e.code !== 'ENOENT') console.error('A shift log stays unpacked:', e.message);
  }
}
// A packed log as a stream of its plain text; throws ENOENT when there is none.
async function openPacked(file) {
  const fh = await fs.promises.open(file + '.gz', 'r');
  const out = zlib.createGunzip({ chunkSize: 1 << 18 });
  pipeline(fh.createReadStream(), out).catch(() => {}); // whoever reads `out` gets the error
  return out;
}

module.exports = { openLog, packLog, openPacked };

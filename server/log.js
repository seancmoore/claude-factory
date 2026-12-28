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
// Reads the file through the given streams. It is closed when this returns, also after an error: Windows keeps the name of a
// deleted file for as long as somebody holds it.
async function through(file, signal, ...to) {
  const fh = await fs.promises.open(file, 'r');
  try { await pipeline(fh.createReadStream(), ...to, { signal }); } finally { await fh.close(); }
}
async function hashOf(file, signal, ...unpack) {
  const h = crypto.createHash('sha256');
  await through(file, signal, ...unpack, h);
  return h.digest('hex');
}
// signal: the shift is being removed, stop and leave nothing half done.
async function packLog(file, signal) {
  const gz = file + '.gz', tmp = gz + '.tmp', unpacked = (f) => hashOf(f, signal, zlib.createGunzip());
  let packed = false;
  try {
    if ((await fs.promises.stat(file)).size < PACK_MIN) return;
    const plain = await hashOf(file, signal);
    // Both are there when somebody held the plain file the last time. A pack that is whole is never written over.
    const old = await unpacked(gz).catch((e) => { if (e.code === 'ENOENT' || damaged(e)) return null; throw e; });
    if (old && old !== plain) throw new Error('it differs from its pack');
    if (!old) {
      const out = await fs.promises.open(tmp, 'w');
      try { await through(file, signal, zlib.createGzip(), out.createWriteStream()); } finally { await out.close(); }
      const fh = await fs.promises.open(tmp, 'r+');
      try { await fh.sync(); } finally { await fh.close(); }
      if (await unpacked(tmp) !== plain) throw new Error('it reads back differently');
      signal?.throwIfAborted();
      await fs.promises.rename(tmp, gz);
    }
    packed = true;
    await fs.promises.rm(file);
  } catch (e) { // the plain file stays
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    if (e.code === 'ENOENT' || signal?.aborted) return;
    console.error(packed ? 'A shift log is packed, but its plain file could not be deleted yet:' : 'A shift log stays unpacked:', e.message);
  }
}
const damaged = (e) => String(e.code).startsWith('Z_'); // what gunzip says of a pack that is not whole
// A packed log as a stream of its plain text; throws ENOENT when there is none.
async function openPacked(file, chunkSize = 1 << 18) {
  const fh = await fs.promises.open(file + '.gz', 'r');
  const out = zlib.createGunzip({ chunkSize });
  pipeline(fh.createReadStream(), out).catch(() => {}); // whoever reads `out` gets the error
  return out;
}
// What still comes out of a damaged pack, in small pieces: gunzip gives up in the middle of one.
async function salvage(file) {
  const out = await openPacked(file, 1 << 12), all = [];
  await new Promise((r) => out.on('data', (b) => all.push(b)).on('error', r).on('end', r));
  return all;
}

module.exports = { openLog, packLog, openPacked, salvage, damaged };

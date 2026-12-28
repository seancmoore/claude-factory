'use strict';
// Reading a shift's saved history. A long shift is tens of megabytes, and the same thread streams the live ones: so a file
// is read in pieces, a line that is not asked for is never made into text or an object, and an answer goes out in pieces.
const fs = require('fs');
const { dropPictures } = require('./lines');
const { openPacked, salvage, damaged } = require('./log');

const CHUNK = 1 << 20;
const NL = 10, COMMA = 44;

async function* pieces(fh, at) {
  for (;;) {
    const buf = Buffer.allocUnsafe(CHUNK);
    const { bytesRead } = await fh.read(buf, 0, CHUNK, at);
    if (!bytesRead) return;
    at += bytesRead;
    yield buf.subarray(0, bytesRead);
  }
}
// The file in buffers of whole lines, from byte `at` on. The last one may lack its line end (a shift that is still written).
const wholeLines = (fh, at = 0) => inLines(pieces(fh, at));
async function* inLines(source) {
  let parts = [];
  for await (const buf of source) {
    const end = buf.lastIndexOf(NL) + 1;
    parts.push(end ? buf.subarray(0, end) : buf);
    if (!end) continue; // one line longer than a piece
    yield parts.length > 1 ? Buffer.concat(parts) : parts[0];
    parts = end < buf.length ? [buf.subarray(end)] : [];
  }
  if (parts.length) yield Buffer.concat(parts);
}
// Calls each(from, to) for every line in the buffer that is not empty.
function eachLine(buf, each) {
  for (let a = 0; a < buf.length;) {
    let b = buf.indexOf(NL, a);
    if (b === -1) b = buf.length;
    if (b > a) each(a, b);
    a = b + 1;
  }
}

// emit() (index.js) writes the kind first and the event's own seq, t and job last. A tool's input can hold any of those
// names too, so they are only looked for at the two ends of a line.
const SEQ_TAIL = /,"seq":(\d+),"t":-?\d+,"job":"[\w-]+"\}\s*$/;
function seqOf(buf, a, b) {
  const s = buf.toString('latin1', Math.max(a, b - 200), b).match(SEQ_TAIL);
  if (s) return Number(s[1]);
  try { return Number(JSON.parse(buf.toString('utf8', a, b)).seq) || 0; } catch { return 0; }
}
const at = (buf, what, a) => buf.compare(what, 0, what.length, a, Math.min(buf.length, a + what.length)) === 0;
// Is this line an event, and one that was asked for? A line cut short by a crash or a full disk is not.
function wanted(id, kinds) {
  const tail = Buffer.from(`"job":"${id}"}`);
  const heads = (kinds || []).map((k) => Buffer.from(`{"kind":"${k}"`));
  return (buf, a, b) => {
    if (heads.length && !heads.some((h) => at(buf, h, a))) return false;
    if (b - a > tail.length && at(buf, tail, b - tail.length)) return true;
    try { JSON.parse(buf.toString('utf8', a, b)); return true; } catch { return false; }
  };
}
// Where to start reading for the events after `seq`: steps back from the end until it meets an older one.
async function startOf(fh, seq) {
  const { size } = await fh.stat();
  const buf = Buffer.allocUnsafe(1 << 16);
  for (let back = 1 << 18; back < size; back *= 4) {
    const from = size - back;
    const { bytesRead } = await fh.read(buf, 0, buf.length, from);
    const a = buf.subarray(0, bytesRead).indexOf(NL) + 1, b = a ? buf.subarray(0, bytesRead).indexOf(NL, a) : -1;
    if (b === -1) continue; // in the middle of a very long line
    const n = seqOf(buf, a, b);
    if (n && n <= seq) return from + a;
  }
  return 0;
}

// Writes to an answer and waits while the reader is behind. False: the reader is gone.
function write(res, data) {
  if (res.destroyed || res.writableEnded) return false;
  if (res.write(data)) return true;
  return new Promise((resolve) => {
    const done = () => { res.off('drain', done); res.off('close', done); resolve(!res.destroyed); };
    res.on('drain', done); res.on('close', done);
  });
}

// Answers {"events":[...]}. The lines are JSON already: they go out as they are, a line end turned into a comma.
async function sendEvents(res, file, id, { after = 0, kinds = [] } = {}) {
  const fh = await fs.promises.open(file, 'r');
  try {
    const want = wanted(id, kinds);
    const from = after > 0 ? await startOf(fh, after) : 0;
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.write('{"events":[');
    let first = true;
    for await (const buf of wholeLines(fh, from)) {
      const out = [];
      let a0 = -1, b0 = -1; // lines next to each other go out as one piece
      eachLine(buf, (a, b) => {
        if ((after > 0 && seqOf(buf, a, b) <= after) || !want(buf, a, b)) return;
        if (a0 >= 0 && b0 === a - 1) { buf[b0] = COMMA; b0 = b; return; }
        if (a0 >= 0) out.push(buf.subarray(a0, b0));
        if (!first) out.push(Buffer.from(','));
        first = false; a0 = a; b0 = b;
      });
      if (a0 >= 0) out.push(buf.subarray(a0, b0));
      if (out.length && !await write(res, out.length > 1 ? Buffer.concat(out) : out[0])) return;
    }
    res.end(']}');
  } finally { await fh.close(); }
}

// The events as objects, only the kinds asked for (none: all) and the newest one, which says how long the shift has run.
async function readEvents(file, id, kinds = []) {
  const events = [];
  let last = null;
  const fh = await fs.promises.open(file, 'r');
  try {
    const want = wanted(id, kinds), any = wanted(id);
    for await (const buf of wholeLines(fh)) {
      let a0 = -1, b0 = -1;
      eachLine(buf, (a, b) => {
        if (want(buf, a, b)) { try { events.push(JSON.parse(buf.toString('utf8', a, b))); } catch { /* damaged */ } }
        if (any(buf, a, b)) { a0 = a; b0 = b; }
      });
      if (a0 >= 0) last = buf.toString('utf8', a0, b0);
    }
  } finally { await fh.close(); }

  try { const e = JSON.parse(last); if (e.seq !== events[events.length - 1]?.seq) events.push(e); } catch { /* none, or damaged */ }
  return events;
}

// ---------- the raw stream, for transcripts ----------
// What a transcript is made of, and nothing else: a line also repeats every edited file whole (tool_use_result).
function slim(v) {
  if (v.type === 'system') return v.subtype === 'task_started' ? v : null;
  if (v.type !== 'assistant' && v.type !== 'user') return null;
  return { type: v.type, parent_tool_use_id: v.parent_tool_use_id, agent_id: v.agent_id, message: { content: v.message?.content } };
}
function parseRaw(s) {
  if (s.startsWith('{"type":"system"') && !s.includes('"task_started"')) return null;
  try { const v = JSON.parse(dropPictures(s)); return v && typeof v === 'object' ? slim(v) : null; } catch { return null; }
}
// The transcript sheet polls a live shift every few seconds, and Files changed asks once for every worker of a shift. So the
// lines of the last few shifts are kept for a minute after the last question, and only what a file has grown by is read.
const KEEP = 3, KEEP_MS = 60000;
const kept = new Map(); // file -> { read, half, lines, mtimeMs, packed, chain, timer }, least recently used first
function forget(file) {
  const e = kept.get(file);
  if (e) { clearTimeout(e.timer); kept.delete(file); }
}
function takeLines(e, buf) {
  if (e.half) { buf = Buffer.concat([e.half, buf]); e.half = null; }
  eachLine(buf, (a, b) => {
    const v = parseRaw(buf.toString('utf8', a, b).trim());
    if (v) e.lines.push(v); else if (b === buf.length) e.half = buf.subarray(a); // not finished yet
  });
}
async function catchUp(e, file) {
  if (e.packed) return e.lines; // it does not change any more
  // The pack first (log.js): it was checked when it was made. The plain file can go between two looks.
  const pack = () => openPacked(file).catch(() => null), plain = () => fs.promises.open(file, 'r');
  let fh = null, packed = await pack();
  if (!packed) fh = await plain().catch(async (err) => { if (!(packed = await pack())) throw err; return null; });
  if (packed) {
    const again = () => { e.read = 0; e.half = null; e.lines = []; };
    again();
    try {
      for await (const buf of inLines(packed)) takeLines(e, buf);
      e.packed = true;
      return e.lines;
    } catch (err) {
      if (!damaged(err)) throw err;
      again();
      fh = await plain().catch(() => null);
      if (!fh) { // the only copy: what still comes out of it
        for await (const buf of inLines(await salvage(file))) takeLines(e, buf);
        e.half = null; e.packed = e.lines.damaged = true;
        return e.lines;
      }
    }
  }
  try {
    const st = await fh.stat();
    if (st.size < e.read || (st.size === e.read && st.mtimeMs !== e.mtimeMs)) { e.read = 0; e.half = null; e.lines = []; } // another file by now
    e.mtimeMs = st.mtimeMs;
    if (st.size === e.read) return e.lines;
    for await (const buf of wholeLines(fh, e.read)) { e.read += buf.length; takeLines(e, buf); }
    return e.lines;
  } finally { await fh.close(); }
}
// The lines have `damaged` set when the pack is, and its end is missing.
function rawLines(file) {
  const e = kept.get(file) || { read: 0, half: null, lines: [], mtimeMs: 0, chain: Promise.resolve(), timer: null };
  kept.delete(file);
  kept.set(file, e);
  clearTimeout(e.timer);
  e.timer = setTimeout(() => forget(file), KEEP_MS);
  e.timer.unref();
  while (kept.size > KEEP) forget(kept.keys().next().value);
  const step = e.chain.then(() => catchUp(e, file));
  e.chain = step.catch(() => forget(file));
  return step;
}

// Answers { ...head, [key]: list } without making one text of it all.
async function sendList(res, head, key, list) {
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  let s = JSON.stringify(head).slice(0, -1) + `${Object.keys(head).length ? ',' : ''}"${key}":[`;
  for (let i = 0; i < list.length; i++) {
    s += (i ? ',' : '') + JSON.stringify(list[i]);
    if (s.length < CHUNK / 4) continue;
    if (!await write(res, s)) return;
    s = '';
    await new Promise(setImmediate); // the live shifts first
  }
  res.end(s + ']}');
}

module.exports = { sendEvents, readEvents, rawLines, forget, sendList };

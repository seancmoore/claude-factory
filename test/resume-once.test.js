// A shift that hits the usage limit twice in one pause is resumed once (22 Dec 2026: the first notice's timer stayed
// armed when the second replaced its entry, so two copies of one shift ran in the same folder).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, '../server/index.js'), 'utf8').replace(/\r\n/g, '\n');
const fn = (name) => SRC.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}\\n`))[0];

function rig() {
  let now = 0, n = 0;
  const timers = new Map(), fired = [];
  const env = {
    setTimeout: (f, ms) => { timers.set(++n, { f, at: now + ms }); return n; },
    clearTimeout: (id) => timers.delete(id),
    Date: { now: () => now },
    crypto: { randomBytes: () => ({ toString: () => `id${++n}` }) },
    onFire: (e) => fired.push(e.id),
  };
  const api = new Function(...Object.keys(env), `
    let schedule = []; const scheduleTimers = new Map(), live = new Map();
    const RESUME_MIN_MS = 1000, PLAN_MIN_MS = 1000, RESUME_MAX_TRIES = 6, RESUME_MAX_FAILS = 3, RESUME_RETRY_MS = 1000;
    const saveSchedule = () => {}, pushJobs = () => {}, emit = () => {}, broadcast = () => {}, parseReset = () => null;
    const fireSchedule = (e) => { onFire(e); dropEntry(e); };
    const fireWhenOnline = (e) => fireSchedule(e);
    ${fn('scheduleResume')} ${fn('entryFor')} ${fn('plan')} ${fn('armSchedule')} ${fn('dropEntry')} ${fn('cancelSchedule')}
    return { scheduleResume, cancelSchedule, entries: () => schedule, timers: scheduleTimers };`)(...Object.values(env));
  const run = (ms) => { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.f(); } };
  return { api, fired, run };
}
const shift = (id) => ({ meta: { id, sessionId: 's-' + id, title: id } });

test('two limit notices for one shift: one entry, one timer, one resume', () => {
  const { api, fired, run } = rig(), a = shift('a'), b = shift('b');
  api.scheduleResume(a, 60000); api.scheduleResume(b, 60000); api.scheduleResume(a, 60000);
  assert.equal(api.entries().length, 2);
  assert.equal(api.timers.size, 2, 'the replaced timer is gone');
  run(200000); run(200000);
  assert.equal(fired.length, 2, 'each shift once');
});

test('a cancelled resume never fires', () => {
  const { api, fired, run } = rig();
  api.scheduleResume(shift('a'), 60000); api.cancelSchedule('a'); run(200000);
  assert.deepEqual(fired, []);
});

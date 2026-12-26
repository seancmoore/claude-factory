// The floor simulation may get faster but never different. The seeded rush hour is played through public/sim.js and held
// against a recording (test/sim-same.json): who changes state when, and where everybody is every second.
// A change of behaviour that is meant: SIM_RECORD=1 node --test test/sim-same.test.js writes the recording again.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

const FILE = path.join(__dirname, 'sim-same.json');
const loadSim = () => import('data:text/javascript;base64,' + fs.readFileSync(path.join(__dirname, '..', 'public', 'sim.js')).toString('base64'));
const seeded = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// hidden: [from, to] seconds in which no frame comes, so the sim has to play the lost time at once (update()'s catch-up)
function play(mod, seed, DT, hidden) {
  const n = new Normalizer(), evs = [], log = [], where = {};
  for (const { at, raw } of buildTimeline('rush hour', seed).timeline) for (const ev of n.feed(raw)) evs.push({ at: at / 1000, ev });
  const random = Math.random;
  Math.random = seeded(seed);
  try {
    let clock = 0;
    const sim = new mod.FloorSim({ now: () => clock });
    sim.prompt('rush hour');
    const end = evs[evs.length - 1].at + 25, was = new Map(), names = new Map();
    let i = 0;
    for (let k = 0; k * DT < end; k++) {
      const tm = k * DT;
      while (i < evs.length && evs[i].at <= tm) {
        const ev = evs[i++].ev, id = ev.workerId;
        if (ev.kind === 'worker.spawn') { names.set(id, 'w' + names.size); sim.spawn({ id, name: names.get(id), color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker }); }
        else if (ev.kind === 'worker.tool') sim.tool(id, ev);
        else if (ev.kind === 'worker.toolResult') sim.toolResult(id, ev.toolId, ev.isError);
        else if (ev.kind === 'worker.thinking') sim.thinking(id);
        else if (ev.kind === 'worker.text') sim.text(id, ev.text);
        else if (ev.kind === 'worker.done') sim.done(id, ev.status || 'completed');
        else if (ev.kind === 'job.result') sim.result(!ev.isError, ev.limitHit);
      }
      clock = tm * 1000;
      if (hidden && tm > hidden[0] && tm < hidden[1]) continue;
      sim.update(DT);
      for (const w of sim.workers.values()) {
        const now = [w.state, w.cur ? w.cur.kind : '-', (w.cur && w.cur.station) || '-', w.carry || '-', w.desk, w.bubble ? w.bubble.kind : '-', w.path.length ? 'walks' : '-'].join(' ');
        if (was.get(w.id) !== now) { was.set(w.id, now); log.push(`${k} ${names.get(w.id)} ${now}`); }
      }
      const lit = Object.keys(sim.stationLight).filter((s) => sim.stationLight[s] > 0.3).join(' ');
      const rest = [sim.truck.state, sim.truck.crates, sim.inboxCount, sim.stickies, sim.foreman.state, sim.capsules.length, sim.handoffs.length, sim.floaters.length, sim.squeezes].join(' ');
      if (was.get('rest') !== rest) { was.set('rest', rest); log.push(`${k} floor ${rest} lit ${lit}`); }
      if (k % Math.round(1 / DT) === 0) for (const w of sim.workers.values()) {
        const at = [Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10], list = where[names.get(w.id)] || (where[names.get(w.id)] = []), last = list[list.length - 1];
        if (!last || last[1] !== at[0] || last[2] !== at[1]) list.push([k, ...at]);
      }
    }
  } finally { Math.random = random; }
  return { log, where };
}

const RUNS = { 'thirty frames a second': [1, 1 / 30, null], 'sixty frames a second': [2, 1 / 60, null], 'a tab hidden for twelve seconds': [3, 1 / 30, [18, 30]] };
test('the seeded rush hour plays exactly as recorded', async (t) => {
  const mod = await loadSim();
  const got = Object.fromEntries(Object.entries(RUNS).map(([name, a]) => [name, play(mod, ...a)]));
  // the log is one string of lines: small to keep and easy to read in a diff
  if (process.env.SIM_RECORD) fs.writeFileSync(FILE, JSON.stringify(got, null, 0).replace(/"where"/g, '\n"where"') + '\n');
  const want = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  for (const name of Object.keys(RUNS)) await t.test(name, () => {
    const a = want[name], b = got[name];
    for (let i = 0; i < Math.max(a.log.length, b.log.length); i++) assert.equal(b.log[i], a.log[i], `line ${i} (step, who, what)`);
    assert.deepEqual(Object.keys(b.where), Object.keys(a.where));
    for (const who of Object.keys(a.where)) {
      assert.equal(b.where[who].length, a.where[who].length, `${who}: as many places`);
      a.where[who].forEach((p, i) => { const q = b.where[who][i]; assert.ok(q[0] === p[0] && Math.abs(q[1] - p[1]) <= 0.21 && Math.abs(q[2] - p[2]) <= 0.21, `${who} at step ${p[0]}: ${q} for ${p}`); });
    }
  });
});

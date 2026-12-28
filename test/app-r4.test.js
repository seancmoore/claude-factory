// Polish round 4 (WS4): one "on the floor" count everywhere, the Foreman's idle panel, a rush hour that stays busy,
// and the Blueprint site plan's focus outline off the gold. app.js needs a DOM, so its rules are run from their own
// source where they are pure and otherwise pinned by the code that carries them (as in app-fixes-*.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const APP = read('app.js');
const S2D = read('scene2d.js');
const S3D = read('scene3d.js');

function fnSource(src, name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, `${name} not found`);
  return m[0];
}

test('crewOnFloor: walked in and not yet left (hidden walk-ins and gone leavers do not count)', async () => {
  const { onTheFloor } = await loadSim();
  const crewOnFloor = new Function('onTheFloor', `${fnSource(APP, 'crewOnFloor')}; return crewOnFloor;`)(onTheFloor);
  const ws = [
    { state: 'hidden' }, // hired, still outside (or waiting for a Crew Desks place)
    { state: 'walk' }, { state: 'work' }, { state: 'break' },
    { state: 'leaving' }, // clocking out, still walking to the door: on the floor
    { state: 'gone', gone: true },
  ];
  assert.equal(crewOnFloor(ws), 4);
  assert.equal(crewOnFloor(new Map(ws.map((w, i) => [i, w])).values()), 4, 'takes any iterable (sim.workers.values())');
  assert.equal(crewOnFloor([]), 0);
});

test('every on-the-floor number uses the same rule from the scene on screen', () => {
  assert.match(fnSource(APP, 'crewOnFloor'), /onTheFloor\(w\)/, 'the rule itself lives in sim.js');
  assert.match(read('sim.js'), /export const onTheFloor = \(w\) => !!w && !w\.gone && w\.state !== 'hidden'/);
  const onFloor = fnSource(APP, 'onFloor');
  assert.match(onFloor, /crewOnFloor\(/);
  assert.match(fnSource(APP, 'bodiesIn'), /view === '3d' && scene3d \? scene3d : scene2d/, 'counts the sims of the scene being shown');
  // header: on the floor of the viewed shift's building over everyone hired, plain text (no count-up)
  const head = fnSource(APP, 'paintFloorCount');
  assert.match(head, /onFloor\(viewedBuilding\(\)\)/);
  assert.match(head, /const n = crewList\(\)\.length/);
  assert.doesNotMatch(head, /status === 'working'/, 'status words belong to the Crew panel only');
  assert.match(fnSource(APP, 'renderPanels'), /paintFloorCount\(\)/);
  assert.doesNotMatch(APP, /tickText\(\$\('stWorkers'\)/);
  // building chips and the perf readout
  assert.match(fnSource(APP, 'renderBuildings'), /const n = free \? 0 : onFloor\(b\), count = `<em title="On the floor">\$\{n\}<\/em>`;/);
  assert.match(fnSource(APP, 'perfTick'), /workers: onFloor\(S\.focus\)/);
  // repainted the frame a body walks in or out, not only on events
  const watch = fnSource(APP, 'watchFloorCounts');
  assert.match(watch, /onFloor\(b\)/);
  assert.match(watch, /paintFloorCount\(\);\s*renderBuildings\(\);/);
  assert.match(fnSource(APP, 'join3D'), /scenes\.unshift\(s3\)[\s\S]*watchFloorCounts\(\);/, 'started again after the 3D scene so it reads the sims after they step');
  // never two watches: started twice, one goes on (a frame that rests first has no number to cancel, so the watch counts its starts)
  let due = [];
  const ask = (f) => due.push(f);
  const start = new Function('onFloor', 'requestAnimationFrame', 'nextFrame', `let floorSeen = [], floorWatch = 0, view = '3d'; const BUILDINGS = 1, S = { order: [], workers: new Map(), meta: null }, perf = {};
    const viewedBuilding = () => 0, watched = () => true, paintFloorCount = () => {}, renderBuildings = () => {}; ${watch}; return watchFloorCounts;`)(() => 0, ask, ask);
  start(); start();
  for (let i = 0; i < 3; i++) { const now = due; due = []; for (const f of now) f(i * 40); assert.equal(due.length, 1, 'never two watches'); }
  // the Blueprint site plan and the 3D block labels count the same way
  const plan = S2D.slice(S2D.indexOf('for (const c of L.cells) {'));
  assert.match(S2D, /const crowds = this\.sims\.map\(\(sim\) => census\(sim\.workers\.values\(\)\)\);/);
  assert.match(plan, /^[\s\S]+?const \{ onFloor: n, rooms: occ, moving \} = crowds\[c\.i\];/);
  assert.match(plan, /let count = n \? `\$\{n\} on the floor\$\{moving \? `, \$\{moving\} walking` : ''\}` : 'nobody on the floor';/);
  assert.match(S3D, /for \(const w of sim\.workers\.values\(\)\) if \(!w\.gone && w\.state !== 'hidden'\) crew\+\+;/);
});

test('the Foreman panel opens off the clock with no shift, and its tokens never contradict the header', () => {
  const pick = APP.slice(APP.indexOf('onPick: (id) => {'), APP.indexOf('onHover:'));
  assert.match(pick, /if \(id === 'foreman' && !tr\) \{ S\.foremanIdle = true; selectWorker\('foreman'\); return; \}/);
  assert.match(fnSource(APP, 'selectWorker'), /if \(id !== 'foreman'\) S\.foremanIdle = false;/);
  assert.match(fnSource(APP, 'renderForemanDetail'), /if \(S\.foremanIdle \|\| !S\.meta\) return renderForemanIdle\(box\);/);
  const idle = fnSource(APP, 'renderForemanIdle');
  for (const s of ['Off the clock', 'Last shift', 'No shifts yet', 'Start a shift', 'Watch a demo', 'foremanLook()']) assert.ok(idle.includes(s), s);
  assert.doesNotMatch(idle, /—/, 'no em dashes in copy');
  // the panel's token tile is the header's number (same sum, same formatter)
  assert.match(APP, /tickText\(\$\('stTokens'\), \[st\.tokensOut \+ sumWorkerTokens\(\)\], \(\[n\]\) => fmtNum\(n\)\)/);
  assert.match(fnSource(APP, 'foremanSummary'), /shiftTokens: stt\.tokensOut \+ sumWorkerTokens\(\)/);
  assert.match(fnSource(APP, 'renderForemanDetail'), /statTile\('Shift tokens', fmtNum\(f\.shiftTokens\)/);
});

test('Saved crew intro: a Your crew row fills the space under the templates', () => {
  assert.match(fnSource(APP, 'crewIntro'), /\$\{yourCrew\(\)\}/);
  const yc = fnSource(APP, 'yourCrew');
  assert.match(yc, /class="yc-item" data-h=/);
  assert.match(yc, /data-h="__new"/);
  assert.match(APP, /querySelectorAll\('\.hl-item\[data-h\], \.yc-item\[data-h\]'\)/, 'its faces open the worker like the list rows');
});

test('Blueprint site plan: the focused building is outlined in the lavender accent, never gold', () => {
  const at = S2D.indexOf('// selection: a soft lavender ring');
  assert.ok(at > 0);
  const block = S2D.slice(at, at + 1800);
  assert.doesNotMatch(block, /T\.gold/);
  assert.match(block, /SITE_ACCENT\[this\.themeName\]/);
  assert.match(S2D, /const SITE_ACCENT = \{ night: '#b4a8f4', day: '#6e62b8' \};/);
});

// The rush hour demo through the real floor simulation: busy for longer, empty at about 70 s, seeded.
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');
async function loadSim() {
  const file = path.join(__dirname, '..', 'public', 'sim.js');
  return import('data:text/javascript;base64,' + fs.readFileSync(file).toString('base64'));
}
function playRush(mod, seed) {
  const n = new Normalizer();
  const evs = [];
  for (const { at, raw } of buildTimeline('rush hour', seed).timeline) for (const ev of n.feed(raw)) evs.push({ at: at / 1000, ev });
  const sim = new mod.FloorSim({ now: () => 0 });
  sim.prompt('rush hour');
  const DT = 0.05, end = evs[evs.length - 1].at + 30, on = {};
  let i = 0, hires = 0, sixth = null, still = null, emptyAt = null;
  for (let k = 0; k * DT < end; k++) {
    const tm = k * DT;
    while (i < evs.length && evs[i].at <= tm) {
      const ev = evs[i++].ev;
      if (ev.kind === 'worker.spawn') { hires++; if (hires === 6) sixth = tm; sim.spawn({ id: ev.workerId, name: 'w' + hires, color: '#f28ba8', morph: 'pink', type: ev.type, description: ev.description, parentWorker: ev.parentWorker }); }
      else if (ev.kind === 'worker.tool') sim.tool(ev.workerId, ev);
      else if (ev.kind === 'worker.toolResult') sim.toolResult(ev.workerId, ev.toolId, ev.isError);
      else if (ev.kind === 'worker.thinking') sim.thinking(ev.workerId);
      else if (ev.kind === 'worker.text') sim.text(ev.workerId, ev.text);
      else if (ev.kind === 'worker.done') sim.done(ev.workerId, ev.status || 'completed');
      else if (ev.kind === 'job.result') sim.result(!ev.isError, ev.limitHit);
    }
    sim.update(DT);
    const ws = [...sim.workers.values()];
    const count = ws.filter((w) => !w.gone && w.state !== 'hidden').length;
    if (k % 20 === 0) on[Math.round(tm)] = count;
    if (sixth != null && still == null && tm >= sixth + 6) still = ws.filter((w) => !w.gone && w.state !== 'hidden' && !w.walk && !(w.path && w.path.length)).length;
    if (emptyAt == null && tm > 20 && ws.every((w) => w.gone)) emptyAt = tm;
  }
  return { on, still, emptyAt, hires, squeezes: sim.squeezes, last: evs[evs.length - 1].at };
}

test('rush hour, seed 1: 10+ of 12 on the floor at 10 s, 8+ from 28 to 32 s, 5+ at 40 s, empty by about 70 s', async (t) => {
  const mod = await loadSim();
  const r = playRush(mod, 1);
  t.diagnostic(`on the floor: ${JSON.stringify(r.on)}; still 6 s after the sixth hire ${r.still}; empty at ${r.emptyAt && r.emptyAt.toFixed(1)} s; last event ${r.last.toFixed(1)} s`);
  assert.equal(r.hires, 12);
  assert.ok(r.on[10] >= 10, `10 s: ${r.on[10]}`);
  for (const s of [28, 29, 30, 31, 32]) assert.ok(r.on[s] >= 8, `${s} s: ${r.on[s]}`);
  assert.ok(r.on[40] >= 5, `40 s: ${r.on[40]}`);
  assert.ok(r.emptyAt != null && r.emptyAt <= 74, `floor empty at ${r.emptyAt}`);
  assert.ok(r.still >= 7, `6 s after the sixth hire ${r.still} of 11 stand at a station or desk`);
  assert.equal(r.squeezes, 0);
});

test('rush hour stays busy on other seeds too, and stays seeded', async () => {
  const mod = await loadSim();
  for (const seed of [2, 3, 42]) {
    const r = playRush(mod, seed);
    assert.ok(r.on[10] >= 9 && r.on[30] >= 8 && r.on[40] >= 5, `seed ${seed}: ${JSON.stringify(r.on)}`);
    assert.ok(r.emptyAt <= 76, `seed ${seed}: empty at ${r.emptyAt}`);
    assert.ok(r.still >= 7, `seed ${seed}: ${r.still} still at +6 s`);
  }
  assert.deepEqual(buildTimeline('rush hour', 5).timeline, buildTimeline('rush hour', 5).timeline);
});

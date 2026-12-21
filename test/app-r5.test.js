// Polish round 5 (WS2): one count rule per number (Foreman panel, Crew rail, Main terminal card, header), the 5h chip
// in a demo, one plural rule for "(N items)", the Staff tab fitted to its cards, and avatars painted a few a frame.
// app.js needs a DOM, so its pure rules run from their own source and the rest is pinned by the code that carries it
// (as in app-r4.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n');
const APP = read('public/app.js');
const CSS = read('public/style.css');
function fnSource(src, name) {
  const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, `${name} not found`);
  return m[0];
}

test('plural: "(1 item)", never "(1 items)", on every event summary the app shows', () => {
  const { tidySummary, tidyEvent } = new Function(`${fnSource(APP, 'plural')}${fnSource(APP, 'tidySummary')}${fnSource(APP, 'tidyEvent')}; return { tidySummary, tidyEvent };`)();
  assert.equal(tidySummary('Updating plan (1 items)'), 'Updating plan (1 item)');
  assert.equal(tidySummary('Updating plan (2 items)'), 'Updating plan (2 items)');
  assert.equal(tidySummary('Updating plan (0 items)'), 'Updating plan (0 items)');
  const ev = { kind: 'worker.tool', summary: 'Updating plan (1 items)' };
  assert.equal(tidyEvent(ev).summary, 'Updating plan (1 item)');
  assert.equal(tidyEvent({ kind: 'x' }).summary, undefined);
  // live events and every loaded history (rebuilds, replays) go through it before anything reads them
  assert.match(fnSource(APP, 'deliver'), /^function deliver\(tr, ev\) \{\n  tidyEvent\(ev\);/);
  assert.match(fnSource(APP, 'loadTrack'), /tr\.events = events\.map\(tidyEvent\);/);
  // and no copy in the app itself says "(1 items)" or "1 tools"
  for (const f of ['public/app.js', 'public/scene3d.js', 'public/scene2d.js', 'public/sim.js', 'public/index.html', 'server/demo.js']) {
    assert.doesNotMatch(read(f), /\(1 items\)/, f);
  }
  // the rush hour's TodoWrite with one todo really comes through as "(1 item)"
  const { buildTimeline } = require('../server/demo');
  const { Normalizer } = require('../server/normalize');
  const n = new Normalizer();
  const sums = [];
  for (const { raw } of buildTimeline('rush hour', 1).timeline) for (const e of n.feed(raw)) if (e.summary) sums.push(tidySummary(e.summary));
  assert.ok(sums.some((s) => /\(1 item\)/.test(s)), 'the demo has a one-todo plan');
  assert.ok(sums.every((s) => !/\(1 items\)/.test(s)));
});

test('status words: the Crew rail and the Main terminal card say the same thing ("10 working · 1 done · 1 failed")', () => {
  const BAD = "const BAD_ST = new Set(['failed', 'error', 'killed', 'interrupted', 'stopped']);";
  assert.ok(APP.includes(BAD));
  const mk = new Function('S', `${BAD}${fnSource(APP, 'crewTally')}${fnSource(APP, 'crewWords')}; return crewWords;`);
  const workers = new Map([['a', { status: 'working' }], ['b', { status: 'completed' }], ['c', { status: 'failed' }], ['d', { status: 'working' }]]);
  const crewWords = mk({ order: ['a', 'b', 'c', 'd'], workers });
  assert.deepEqual(crewWords(2), ['2 working', '1 done', '1 failed'], 'the word on the worker\'s own card');
  workers.set('e', { status: 'killed' });
  assert.deepEqual(mk({ order: ['a', 'c', 'e'], workers })(1), ['1 working', '1 failed', '1 stopped']);
  assert.deepEqual(mk({ order: ['b'], workers })(0), ['1 done']);
  assert.match(fnSource(APP, 'renderPanels'), /\$\('crewCount'\)\.textContent = !S\.order\.length \? 'Nobody hired yet' : crewWords\(working\)\.join\(' · '\);/);
  assert.match(fnSource(APP, 'renderLiveCard'), /const bits = crewWords\(working\);/);
});

test('"Directing N" follows the header: on the floor of the building on screen, repainted the frame it changes', () => {
  const card = fnSource(APP, 'renderLiveCard');
  assert.match(card, /const floorN = onFloor\(viewedBuilding\(\)\);/);
  assert.match(card, /const k = Math\.min\(floorN, working\); title = `Directing \$\{k\} \$\{k === 1 \? 'worker' : 'workers'\}`/, 'never more than are still working');
  assert.doesNotMatch(card, /Directing \$\{working\}/);
  assert.match(fnSource(APP, 'watchFloorCounts'), /renderLiveCard\(workingCount\(\), S\.stats \|\| freshStats\(\)\)/);
  assert.match(fnSource(APP, 'paintFloorCount'), /onFloor\(viewedBuilding\(\)\)/, 'the header\'s own rule');
});

test('Foreman panel: Hires is every worker this shift, Tool calls is the header\'s number, each tooltip says how', () => {
  const fm = fnSource(APP, 'renderForemanDetail');
  assert.match(fm, /statTile\('Hires', String\(f\.hires\)/);
  assert.match(fm, /hired by him, \$\{f\.hires - f\.hired\.length\} by his crew/);
  assert.match(fm, /statTile\('Tool calls', fmtNum\(f\.shiftTools\), `The whole shift, crew included \(the same number as the header/);
  assert.match(fm, /His own: \$\{plural\(f\.hired\.length, 'hire'\)\} and \$\{plural\(f\.tools\.length, 'tool'\)\}/);
  const sum = fnSource(APP, 'foremanSummary');
  assert.match(sum, /hires: S\.order\.length, shiftTools: stt\.tools/);
  // the summary line counts workers the same way
  assert.match(APP, /<span>\$\{S\.order\.length\} \$\{S\.order\.length === 1 \? 'worker' : 'workers'\}<\/span><span>\$\{st\.tools\} tool calls<\/span>/);
  // the header's tool calls are plain text (no count-up), so they never trail the card or the panel
  assert.doesNotMatch(APP, /tickText\(\$\('stTools'\)/);
  assert.match(fnSource(APP, 'renderPanels'), /const toolsText = fmtNum\(st\.tools\), stTools = \$\('stTools'\);/);
});

test('5h chip: "demo" for the whole of a demo shift, never n/a then a scripted %', () => {
  const chip = fnSource(APP, 'paintLimitChip');
  assert.match(chip, /if \(S\.meta\?\.demo\) \{ text = 'demo';/);
  assert.match(chip, /else if \(S\.rate && S\.rate\.fiveHour != null\)/);
  const $ = (id) => els[id];
  const els = { stLimit: { textContent: 'n/a', closest: () => ({ title: '' }) }, stLimitBar: { style: {} } };
  const paint = new Function('S', '$', `${chip}; return paintLimitChip;`);
  paint({ meta: { demo: true }, rate: { fiveHour: 0.12 } }, $)();
  assert.equal(els.stLimit.textContent, 'demo');
  paint({ meta: { demo: false }, rate: { fiveHour: 0.12 } }, $)();
  assert.equal(els.stLimit.textContent, '12%');
  paint({ meta: null, rate: null }, $)();
  assert.equal(els.stLimit.textContent, 'n/a');
  assert.match(fnSource(APP, 'renderPanels'), /paintLimitChip\(\);/);
  assert.equal((APP.match(/\$\('stLimit'\)/g) || []).length, 1, 'nothing else writes the chip');
});

test('Staff tab: the sheet fits its cards (no empty band, no stray rule) and the banner keeps headroom', () => {
  assert.match(CSS, /\.sheet \.hall-card:has\(\.staff\) \{ height: auto;/);
  assert.match(CSS, /\.staff \.hall-actions \{ border-top: 0;/);
  assert.match(CSS, /\.staff \.hall-actions:has\(\.hall-msg:empty\) \{ display: none; \}/);
  assert.match(CSS, /\.staff-dh \{ min-height: 160px; \}/);
  assert.match(CSS, /\.staff-dh \.dh-art \{ align-self: flex-end; \}/);
  // 146 px portrait on the floor of a 160 px banner (2 px under the edge): 16 px above it, the fit keeps 4 % more
  const art = CSS.match(/\.staff-dh \.dh-art \{ width: (\d+)px; height: (\d+)px; margin: 0 0 -(\d+)px/);
  assert.ok(art && 160 - (+art[2] - +art[3]) >= 8);
});

test('avatars are painted a few a frame (no burst of dozens in one frame), and the live card\'s faces are kept in step', () => {
  const pa = fnSource(APP, 'paintAvatars');
  assert.match(pa, /if \(S\.instant\) \{/, 'a rebuild or replay scrub still paints at once');
  assert.match(pa, /requestAnimationFrame\(pumpAvatars\)/);
  const pump = fnSource(APP, 'pumpAvatars');
  assert.match(pump, /AV_BATCH/);
  assert.match(pump, /AV_FRAME_MS/);
  assert.match(APP, /const AV_BATCH = 2, AV_FRAME_MS = 3, AV_SLOW_MS = 16;/);
  const sync = fnSource(APP, 'syncLiveCrew');
  assert.match(sync, /if \(el\._look !== look\)/, 'a face is repainted only when its look or status changes');
  assert.doesNotMatch(fnSource(APP, 'renderLiveCard'), /setHTML\(\$\('lcCrew'\)/);
  // the opt-in frame profiler stays off unless started
  assert.match(APP, /on: false, until: 0, frames: \[\]/);
  assert.match(APP, /window\.factory = \{.*\bprof \};/);
});

// A finished shift that stays open for a follow-up looks finished, never stuck (app.js waitState), and the pickers are
// honest about one model for the whole crew. app.js needs a DOM: its pure rules run from their own source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
function fnSource(name) {
  const m = APP.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, `${name} not found`);
  return m[0];
}
const waitState = new Function(`${fnSource('waitState')}; return waitState;`)();
const MIN = 60000, T0 = 1e12;
const track = (o) => ({ status: 'waiting', working: new Set(), startAt: T0, waitT: 5 * MIN, ended: false, replay: false, ...o });

test('finished: says so, and how long it stays open, counted from the answer', () => {
  const w = waitState(track(), 30, 0, T0 + 12 * MIN);
  assert.equal(w.kind, 'finished');
  assert.equal(w.word, 'Finished');
  assert.equal(w.title, 'Finished, waiting for your next order');
  assert.equal(w.closes, 'Closes itself in 23 min');
  // saving the idle minutes starts the wait again on the server (server/index.js armIdle)
  assert.equal(waitState(track(), 30, T0 + 10 * MIN, T0 + 12 * MIN).min, 28);
  assert.equal(waitState(track(), 30, 0, T0 + 99 * MIN).closes, 'Closes itself any moment now');
  assert.equal(waitState(track(), 600, 0, T0 + 5 * MIN).closes, 'Closes itself in 10 hours');
  assert.equal(waitState(track(), 0, 0, T0 + 99 * MIN).closes, 'Stays open until you clock out', '0 minutes: the server never closes it');
  assert.equal(waitState(track(), undefined, 0, T0 + 5 * MIN).min, 10, 'the server\'s default');
});

test('not finished: running, ended, replayed, still at work in the background, paused, or stopped on an error', () => {
  assert.equal(waitState(track({ status: 'running' }), 30, 0, T0), null);
  assert.equal(waitState(track({ ended: true }), 30, 0, T0), null);
  assert.equal(waitState(track({ replay: true }), 30, 0, T0), null);
  assert.equal(waitState(null, 30, 0, T0), null);
  const busy = waitState(track({ working: new Set(['a', 'b']) }), 30, 0, T0);
  assert.equal(busy.kind, 'busy');
  assert.equal(busy.word, '2 still working');
  assert.equal(busy.closes, 'Stays open until that is done');
  const cmd = waitState(track({ commands: 1 }), 10, 0, T0 + 30 * MIN);
  assert.deepEqual([cmd.kind, cmd.word, cmd.title], ['busy', 'Command running', 'Answered, 1 command running']);
  assert.equal(waitState(track({ commands: 0, bgAt: 9 * MIN }), 10, 0, T0 + 12 * MIN).min, 7, 'counted from when the last command ended');
  const paused = waitState(track({ paused: T0 + 90 * MIN }), 30, 0, T0 + 6 * MIN);
  assert.equal(paused.kind, 'paused');
  assert.equal(paused.min, 4, 'a limit pause closes after 5 minutes at most');
  assert.equal(waitState(track({ turnBad: true }), 30, 0, T0).kind, 'error');
});

test('it shows in the Main terminal head, the pill, the building chip and the live tab, and its clock stands still', () => {
  assert.match(HTML, /id="waitNote"/);
  assert.match(fnSource('renderWaitNote'), /wait\.title[\s\S]*wait\.closes/);
  assert.match(fnSource('renderStatus'), /renderWaitNote\(S\.mode === 'live' \? wait : null\)/);
  assert.match(fnSource('renderStatus'), /wait && wait\.kind !== 'busy' \? st\(\)\.startAt \+ \(viewedTrack\(\)\.waitT \|\| 0\)/);
  assert.match(fnSource('buildingInfo'), /wait && wait\.kind === 'busy' \? 'running' : status/);
  assert.match(fnSource('renderBuildings'), /class="fin-w"/);
  assert.match(fnSource('renderLiveTabs'), /done \? esc\(wait\.word\)/);
  // the wait is dated by the shift's own events, so a page opened later says the same
  const note = fnSource('note');
  assert.match(note, /if \(ev\.status !== 'waiting'\) backToWork\(tr, ev\); else tr\.waitT = ev\.t \?\? tr\.lastT;/);
  assert.match(APP, /S\.idleArmedAt = Date\.now\(\);/);
});

test('the time spent waiting for the next order is left out of the shift time', () => {
  const back = new Function(`${fnSource('backToWork')}; return backToWork;`)();
  const tr = { waitT: 9000, idleMs: 0, lastT: 9000 };
  back(tr, { t: 500000 });
  assert.deepEqual([tr.idleMs, tr.waitT], [491000, null]);
  back(tr, { t: 600000 }); // working already: nothing to add
  assert.equal(tr.idleMs, 491000);
  assert.match(fnSource('renderStatus'), /- \(viewedTrack\(\)\?\.idleMs \|\| 0\)/);
});

test('one model for the whole crew: the pickers say it decides, the head names the model that runs', () => {
  const modelName = new Function(`${APP.match(/const MODEL_FAMILY = .*\n/)[0]}${fnSource('modelName')}; return modelName;`)();
  assert.equal(modelName('claude-opus-5-6'), 'Opus 5.6');
  assert.equal(modelName('claude-sonnet-4-5-20250929'), 'Sonnet 4.5');
  assert.equal(modelName('claude-opus-4-20250514'), 'Opus 4');
  assert.equal(modelName('haiku'), 'Haiku');
  assert.equal(modelName('demo-foreman'), 'demo-foreman');
  assert.match(APP, /\$\('sessionLabel'\)\.textContent = `\$\{STAFF\.foreman\.name\} · \$\{modelName\(ev\.model\)\}/, 'from job.init: what Claude Code really runs');
  const paint = fnSource('paintCrewModel');
  assert.match(paint, /opt\.model\.disabled = !!id;/);
  assert.match(HTML, /id="optModelForced"/);
  for (const id of ['heModel', 'pfModel']) assert.match(APP, new RegExp(`<select id="${id}" \\$\\{forcedModel\\(\\) \\? 'disabled' : ''\\}>[\\s\\S]{0,260}\\$\\{forcedModelHint\\(\\)\\}</label>`), id);
});

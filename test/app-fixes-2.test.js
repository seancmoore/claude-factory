// Audit pass 2 regressions for public/app.js. app.js needs a DOM, so the pure seating helper is run from its own
// source against block.js, and the event-handler fixes are pinned by the shape of the code that carries them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const APP = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const BLOCK = path.join(__dirname, '..', 'public', 'block.js');
const loadBlock = () => import('data:text/javascript;base64,' + fs.readFileSync(BLOCK).toString('base64'));

function fnSource(name) {
  const m = APP.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`));
  assert.ok(m, `${name} not found in app.js`);
  return m[0];
}
async function assignAvoiding() {
  const m = await loadBlock();
  return { m, fn: new Function('assign', fnSource('assignAvoiding') + '; return assignAvoiding;')(m.assign) };
}
const seats = (m, b) => b.slots.map((_, i) => m.jobIn(b, i));

test('seat: a shift from elsewhere does not take the free building the owner picked', async () => {
  const { m, fn } = await assignAvoiding();
  const b = m.createBlock();
  m.assign(b, 'A');
  // owner clicked building 2 (index 1); another tab's shift X arrives
  const r = fn(b, 'X', -1, 1);
  assert.equal(r.building, 2);
  assert.deepEqual(seats(m, b), ['A', null, 'X']);
  // the owner's own order then gets the building they picked
  assert.equal(fn(b, 'MINE', 1, -1).building, 1);
});

test('seat: a reusable finished building is used before the picked free one', async () => {
  const { m, fn } = await assignAvoiding();
  const b = m.createBlock();
  m.assign(b, 'A'); m.assign(b, 'B');
  m.finish(b, 'A');
  const r = fn(b, 'X', -1, 2);
  assert.equal(r.building, 0);
  assert.equal(r.evicted, 'A');
  assert.equal(b.slots[2], null);
});

test('seat: the picked building is handed over only when it is the last one left', async () => {
  const { m, fn } = await assignAvoiding();
  const b = m.createBlock();
  m.assign(b, 'A'); m.assign(b, 'B');
  const r = fn(b, 'X', -1, 2);
  assert.equal(r.building, 2);
  assert.deepEqual(m.waiting(b), []);
  // and with nothing free at all it waits in line as usual
  assert.equal(fn(b, 'Y', -1, 2).building, -1);
  assert.deepEqual(m.waiting(b), ['Y']);
});

test('seat: no target behaves exactly like assign', async () => {
  const { m, fn } = await assignAvoiding();
  const b = m.createBlock();
  assert.equal(fn(b, 'A', -1, -1).building, 0);
  assert.equal(fn(b, 'B', -1, -1).building, 1);
  assert.equal(fn(b, 'A', -1, 1).building, 0); // already seated keeps its building
});

test('composer: one order in flight; Enter during IME composition does not submit', () => {
  const key = APP.match(/\$\('prompt'\)\.addEventListener\('keydown'[\s\S]*?\n}\);/)[0];
  assert.match(key, /isComposing/);
  assert.match(key, /!sending/);
  const submit = APP.match(/\$\('composer'\)\.addEventListener\('submit'[\s\S]*?\n}\);/)[0];
  assert.match(submit, /if \(sending\) return;[\s\S]*sending = true;[\s\S]*finally \{\s*sending = false;/);
  // the armed-demo path is guarded too
  assert.ok(submit.indexOf('sending = true') < submit.indexOf('startDemo'));
  const neu = APP.match(/\$\('btnNew'\)\.onclick = async \(\) => \{[\s\S]*?\n};/)[0];
  assert.match(neu, /if \(sending\) return;[\s\S]*sending = true;[\s\S]*sending = false/);
  // renderStatus must not re-enable the button mid-send
  assert.match(fnSource('renderStatus'), /\$\('btnSend'\)\.disabled = sending;/);
});

test('live events: a shift from elsewhere does not take over the composer while the owner is writing', () => {
  const src = fnSource('onLiveEvent');
  assert.match(src, /busyElsewhere[\s\S]*!mine && \$\('prompt'\)\.value\.trim\(\) !== ''/);
});

test('hall: a crew broadcast does not rebuild the hall under a focused field', () => {
  assert.match(APP, /msg\.type === 'crew'\) \{[^}]*refreshHall\(\)/);
  const r = fnSource('refreshHall');
  assert.match(r, /hallFieldFocused\(\)\) \{ hall\.stale = true; return; \}/);
  assert.match(APP, /\$\('hall'\)\.addEventListener\('focusout'/);
});

test('hall: asking the foreman to build one warns about unsaved edits and keeps typed text', () => {
  const src = fnSource('askForemanToBuild');
  assert.match(src, /if \(hall\.dirty && !confirmDiscard\('row'\)\) return;/);
  assert.match(src, /lead \+ had/);
});

test('shortcuts: modifier chords and keys typed over the Hiring hall are not app shortcuts', () => {
  const h = APP.match(/document\.addEventListener\('keydown', \(e\) => \{[\s\S]*?\n}\);/)[0];
  const mod = h.indexOf('if (e.ctrlKey || e.metaKey || e.altKey) return;');
  assert.ok(mod > 0, 'no early return on modifiers');
  assert.ok(mod > h.indexOf("e.key === 'Escape'"), 'Escape must still be handled first');
  assert.ok(mod < h.indexOf("e.key === 'f'"), 'modifier check must come before the single-key shortcuts');
  assert.match(h, /if \(sheetOpen\(\$\('hall'\)\)\) return;/);
});

'use strict';
// The harborer: the third built-in staff member, one for all factories and only there to look at (server/staff.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rig, ROOT } = require('./rig');
const crew = require('../server/crew');
const staff = require('../server/staff');
const frontDesk = require('../server/front-desk');
const APP = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
const load = (f) => import('data:text/javascript;base64,' + fs.readFileSync(path.join(ROOT, 'public', f)).toString('base64'));
const line = (start) => { const l = APP.split('\n').find((x) => x.startsWith(start)); assert.ok(l, start); return l; };
const DEF = { name: 'Harborer', morph: 'mint', hat: 'pirate' };

test('the harborer can be renamed, restyled and reset, and nothing else', () => {
  const D = staff.normalizeStaff(undefined);
  assert.deepEqual(D.harborer, DEF);
  const next = staff.applyStaffPatch(D, { harborer: { name: '  Salty   Pete ', morph: 'coral', hat: 'none' } });
  assert.deepEqual(next, { ...D, harborer: { name: 'Salty Pete', morph: 'coral', hat: 'none' } }, 'the other two stay');
  assert.deepEqual(staff.applyStaffPatch(next, { harborer: null }), D);
  assert.deepEqual(staff.applyStaffPatch(next, { secretary: { name: 'Mina' } }).harborer, next.harborer);
  for (const bad of ['Pete', 5, [], { name: '' }, { name: 'x'.repeat(25) }, { name: '<b>Pete</b>' }, { name: 'a\nb' }, { morph: 'plaid' }, { hat: 'sombrero' }, { pirate: false }, { prompt: 'x' }]) {
    assert.throws(() => staff.applyStaffPatch(D, { harborer: bad }), (e) => e.status === 400, JSON.stringify(bad));
  }
  assert.throws(() => staff.applyStaffPatch(D, { pirate: {} }), /only foreman, secretary and harborer/);
});

test('no prompt mentions the harborer, by role or by name', () => {
  const c = crew.seedCrew(), profile = c.profiles[0], named = { ...staff.normalizeStaff(undefined), harborer: { ...DEF, name: 'Zanzibar' } };
  const { harborer, ...two } = named;
  for (const p of [null, profile]) for (const readonly of [false, true]) for (const round of [false, true]) {
    const all = (s) => [crew.foremanPrompt({ maxWorkers: 4, profile: p, crew: c, staff: s, round, readonly }), JSON.stringify(crew.agentsFor(p, c, { staff: s, round }))].join('\n');
    assert.equal(all(named), all(two), 'the same prompts with and without the role');
    assert.doesNotMatch(all(named), /harborer|zanzibar/i);
  }
  assert.doesNotMatch(crew.workerRules() + frontDesk.PROMPT, /harborer/i);
  assert.ok(!c.hires.some((h) => /harborer/i.test(h.id + h.name)), 'not in the crew for hire');
});

test('an older config gets the default harborer, and a new name is still there after a restart', async (t) => {
  const r = await rig(t), file = path.join(r.dir, 'data', 'config.json');
  await r.kill();
  const old = { foreman: { name: 'Big Boss', morph: 'mint', hat: 'tophat' }, secretary: { name: 'Mina', morph: 'coral', hat: 'crown' } };
  fs.writeFileSync(file, JSON.stringify({ staff: old }));
  await r.boot();
  assert.deepEqual((await r.state()).staff, { ...old, harborer: DEF }, 'the two of before are kept');
  const mine = { name: 'Salty Pete', morph: 'sky', hat: 'beanie' };
  assert.deepEqual((await r.req('PUT', '/api/staff', { harborer: mine })).staff.harborer, mine);
  assert.match((await r.req('PUT', '/api/staff', { harborer: { hat: 'sombrero' } })).error, /Unknown hat/);
  await r.until(() => r.saved('config.json').staff?.harborer?.name === 'Salty Pete');
  await r.kill();
  await r.boot();
  const st = await r.state();
  assert.deepEqual(st.staff, { ...old, harborer: mine });
  assert.deepEqual(st.staffDefaults.harborer, DEF);
});

test('page: the same default as the server, and the name and look follow the settings', async () => {
  const m = await load('sim.js');
  assert.deepEqual(JSON.parse(JSON.stringify(m.STAFF_DEFAULTS)), JSON.parse(JSON.stringify(staff.STAFF_DEFAULTS)));
  const mine = { name: 'Salty Pete', morph: 'sky', hat: 'beanie' };
  assert.deepEqual(m.setStaff({ harborer: mine }), { foreman: false, secretary: false, harborer: true });
  assert.deepEqual(m.STAFF.harborer, mine);
  assert.equal(m.setStaff({ harborer: { ...mine } }).harborer, false, 'no change, nothing to repaint');
  assert.equal(m.setStaff({}).harborer, true, 'a server from before the role');
  assert.deepEqual(m.STAFF.harborer, DEF);
});

test('page: a portrait carries the pirate outfit, whatever the hat', () => {
  const look = new Function('esc', `${line('const STAFF_OUTFIT =')}\n${line('const staffLook =')}\nreturn staffLook;`)(String);
  assert.match(look('harborer', { ...DEF, hat: 'none' }), /data-hat="none" data-pirate="1"/);
  assert.match(look('secretary', DEF), /data-dress="1"/);
  assert.match(look('foreman', DEF), /data-fm="1"/);
  const attrs = new Function('esc', 'isDesk', 'hatOf', 'FRONT_DESK_LOOK', `${line('const avAttrs =')}\nreturn avAttrs;`)(String, () => false, (w) => w.hat, {});
  assert.match(attrs({ ...DEF, pirate: true }), /data-pirate="1"/);
  assert.doesNotMatch(attrs(DEF), /pirate="1"/, 'a crew member with the hat keeps the overalls');
  const lookOf = new Function(`${line('const lookOf =')}\nreturn lookOf;`)();
  assert.notEqual(lookOf({ className: 'av', dataset: { pirate: '1' } }), lookOf({ className: 'av', dataset: {} }), 'a kept picture is never the wrong outfit');
  assert.match(APP, /pirate: d\.pirate === '1'/);
});

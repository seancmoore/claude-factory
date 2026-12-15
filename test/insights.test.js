// Shift insights data (public/insights-data.js): ranges, demos, per-day series, tables, crew and top lists.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', 'public', 'insights-data.js');
let loading = null;
const load = () => (loading = loading || import('data:text/javascript;base64,' + fs.readFileSync(FILE).toString('base64')));
const insTest = (name, fn) => test(name, async () => fn(await load()));

// A fixed "now": 3:00 PM local time on Dec 14 2026. Times below are local too, so the tests hold in any time zone.
const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(14, 15);
const MIN = 60 * 1000;
let n = 0;
const job = (o) => ({ id: 'j' + ++n, title: 'shift ' + n, status: 'done', demo: false, workers: 1, tools: 2, turns: 1, costUsd: 1, durationMs: 10 * MIN, profileId: 'auto', profileName: 'Auto', model: '', ...o });

insTest('range boundaries are local calendar days', (m) => {
  const late = job({ createdAt: at(13, 23, 59) }); // 11:59 PM yesterday
  const early = job({ createdAt: at(14, 0, 0) }); // midnight today
  const old = job({ createdAt: at(7, 23, 59) }); // one minute before the 7-day window
  const edge = job({ createdAt: at(8, 0, 0) }); // first moment of the 7-day window
  const ids = (r) => m.summarize([late, early, old, edge], null, { range: r, now: NOW });
  assert.equal(ids('today').totals.shifts, 1);
  assert.equal(ids('7d').totals.shifts, 3); // late, early, edge; not the one at 11:59 PM Dec 7
  assert.equal(ids('30d').totals.shifts, 4);
  assert.equal(ids('all').totals.shifts, 4);
  assert.equal(m.summarize([late], null, { range: 'today', now: NOW }).totals.shifts, 0);
  assert.equal(m.summarize([late], null, { range: '7d', now: NOW }).totals.shifts, 1);
});

insTest('demos are left out unless asked for', (m) => {
  const jobs = [job({ createdAt: at(14, 9) }), job({ createdAt: at(14, 10), demo: true, costUsd: 0, workers: 12, tools: 50 })];
  const off = m.summarize(jobs, null, { range: 'today', now: NOW });
  assert.equal(off.totals.shifts, 1);
  assert.equal(off.totals.workers, 1);
  const on = m.summarize(jobs, null, { range: 'today', now: NOW, includeDemos: true });
  assert.equal(on.totals.shifts, 2);
  assert.equal(on.totals.workers, 13);
  assert.equal(on.totals.tools, 52);
  assert.ok(on.top.costliest.some((r) => r.demo));
});

insTest('byDay is zero-filled, oldest first, with labels', (m) => {
  const s = m.summarize([job({ createdAt: at(12, 8), costUsd: 2.5 }), job({ createdAt: at(12, 9), costUsd: 0.5 }), job({ createdAt: at(14, 1) })], null, { range: '7d', now: NOW });
  assert.equal(s.byDay.length, 7);
  assert.deepEqual(s.byDay.map((d) => d.day), ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14']);
  assert.equal(s.byDay[0].label, 'Dec 8');
  assert.deepEqual(s.byDay[4], { day: '2026-12-12', label: 'Dec 12', shifts: 2, cost: 3, timeMs: 20 * MIN });
  assert.deepEqual(s.byDay[5], { day: '2026-12-13', label: 'Dec 13', shifts: 0, cost: 0, timeMs: 0 });
  assert.equal(m.summarize([], null, { range: 'today', now: NOW }).byDay.length, 1);
  assert.equal(m.summarize([], null, { range: '30d', now: NOW }).byDay.length, 30);
  assert.deepEqual(m.summarize([], null, { range: 'all', now: NOW }).byDay, []);
});

insTest("'all' charts the most recent 30 days that have data", (m) => {
  const near = m.summarize([job({ createdAt: at(10, 9) })], null, { range: 'all', now: NOW });
  assert.equal(near.byDay.length, 5); // Dec 10 through today, zero-filled
  const spread = [];
  for (let i = 0; i < 40; i++) spread.push(job({ createdAt: new Date(2026, 6, 1 + i * 3, 12).getTime() }));
  const far = m.summarize(spread, null, { range: 'all', now: NOW });
  assert.equal(far.byDay.length, 30);
  assert.ok(far.byDay.every((d) => d.shifts === 1));
  assert.equal(far.totals.shifts, 40);
});

insTest('successRate is null without done or failed shifts', (m) => {
  const none = m.summarize([job({ createdAt: at(14, 9), status: 'stopped' })], null, { range: 'today', now: NOW });
  assert.equal(none.totals.successRate, null);
  assert.equal(none.totals.stopped, 1);
  assert.equal(m.summarize([], null, { range: 'today', now: NOW }).totals.successRate, null);
  const mixed = m.summarize([
    job({ createdAt: at(14, 9) }), job({ createdAt: at(14, 9) }), job({ createdAt: at(14, 9), status: 'failed' }),
    job({ createdAt: at(14, 9), status: 'interrupted' }), job({ createdAt: at(14, 9), isError: true }),
  ], null, { range: 'today', now: NOW });
  assert.equal(mixed.totals.done, 2);
  assert.equal(mixed.totals.failed, 3);
  assert.equal(mixed.totals.successRate, 0.4);
});

insTest('a running shift counts time up to now', (m) => {
  const s = m.summarize([
    job({ createdAt: NOW - 7 * MIN, status: 'running', durationMs: undefined, costUsd: undefined }),
    job({ createdAt: NOW - 30 * MIN, status: 'waiting', durationMs: undefined }),
    job({ createdAt: at(14, 9), durationMs: 5 * MIN }),
  ], null, { range: 'today', now: NOW });
  assert.equal(s.totals.timeMs, 42 * MIN);
  assert.equal(s.totals.live, 2);
  assert.equal(s.top.longest[0].timeMs, 30 * MIN);
  assert.equal(s.top.longest[0].live, true);
});

insTest('missing cost counts as 0 in totals but stays null in top lists', (m) => {
  const s = m.summarize([job({ createdAt: at(14, 9), costUsd: undefined }), job({ createdAt: at(14, 10), costUsd: 0.75 })], null, { range: 'today', now: NOW });
  assert.equal(s.totals.cost, 0.75);
  assert.equal(s.totals.priced, 1);
  assert.equal(s.top.costliest[0].cost, 0.75);
  assert.equal(s.top.costliest[1].cost, null);
  assert.equal(s.byDay[0].cost, 0.75);
});

insTest('byFactory sorts by cost, then shifts; byModel falls back to Default', (m) => {
  const s = m.summarize([
    job({ createdAt: at(14, 9), profileId: 'shop', profileName: 'Personal shopping', costUsd: 2 }),
    job({ createdAt: at(14, 9), profileId: 'code', profileName: 'Code', costUsd: 2 }),
    job({ createdAt: at(14, 9), profileId: 'code', profileName: 'Code', costUsd: 0, status: 'failed' }),
    job({ createdAt: at(14, 9), costUsd: 3, modelName: 'claude-opus-4-5-20251101', durationMs: 4 * MIN }),
    job({ createdAt: at(14, 9), costUsd: 0, model: 'sonnet' }),
  ], null, { range: 'today', now: NOW });
  assert.deepEqual(s.byFactory.map((f) => f.key), ['auto', 'code', 'shop']);
  const code = s.byFactory[1];
  assert.equal(code.shifts, 2);
  assert.equal(code.failRate, 0.5);
  assert.equal(code.avgTimeMs, 10 * MIN);
  assert.equal(s.byFactory[0].label, 'Auto');
  assert.deepEqual(s.byModel.map((x) => [x.key, x.label]), [['Default', 'Default'], ['claude-opus-4-5-20251101', 'Opus 4.5'], ['sonnet', 'Sonnet']]);
  assert.equal(s.byModel[0].cost, 4);
});

insTest('crew is the top 8 saved hires by hires', (m) => {
  const hires = [];
  for (let i = 0; i < 11; i++) hires.push({ id: 'h' + i, name: 'H' + i, title: 't', color: 'gold', hat: 'cap', stats: { hires: i % 5, shifts: i, lastAt: i } });
  hires.push({ id: 'nostats', name: 'No stats' }, null, { name: 'no id' });
  const s = m.summarize([], { hires }, { range: 'today', now: NOW });
  assert.equal(s.crew.length, 8);
  assert.deepEqual(s.crew.map((c) => c.hires), [4, 4, 3, 3, 2, 2, 1, 1]);
  assert.equal(s.crew[0].id, 'h9'); // ties go to more shifts
  assert.deepEqual(Object.keys(s.crew[0]).sort(), ['color', 'hat', 'hires', 'id', 'lastAt', 'name', 'shifts', 'title']);
});

insTest('never throws on junk input', (m) => {
  for (const jobs of [null, undefined, 'x', [null, 1, 'a', {}, { createdAt: 'soon' }, { createdAt: at(14, 9) }]]) {
    const s = m.summarize(jobs, { hires: 'nope' }, { range: 'bogus', now: NOW });
    assert.equal(s.range, '7d');
    assert.equal(s.byDay.length, 7);
    assert.ok(s.totals.shifts <= 1);
  }
  const s = m.summarize([{ createdAt: at(14, 9) }], undefined, { range: 'today', now: NOW });
  assert.equal(s.totals.shifts, 1);
  assert.equal(s.totals.timeMs, 0);
  assert.equal(s.byFactory[0].label, 'Auto');
  assert.equal(s.byModel[0].label, 'Default');
});

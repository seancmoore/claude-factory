'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const U = require('../server/usage');

const H = 3600e3, NOW = new Date(2026, 11, 27, 15, 10).getTime();
const today = (u, open = 0, now = NOW) => U.view(u, open, now).today;

test('a session is paid once, however many shifts carry it on', () => {
  const u = U.load(null);
  U.book(u, 'a', 2, NOW);
  U.book(u, 'a', 5, NOW); // the count goes on from the turns before
  U.book(u, 'a', 5, NOW);
  U.book(u, 'b', 1, NOW);
  assert.equal(today(u), 6);
  U.book(u, 'a', 0.5, NOW); // far less than before: the count has started again
  assert.equal(today(u), 6.5);
  U.book(u, null, 9, NOW);
  U.book(u, 'a', NaN, NOW);
  assert.equal(today(u), 6.5);
});

test('a turn that was stopped counts by its estimate, and the next real number makes up for it', () => {
  const u = U.load(null);
  U.book(u, 'a', 4, NOW);
  U.bookTail(u, 'a', 1, NOW);
  assert.equal(today(u), 5);
  U.book(u, 'a', 4.8, NOW); // the estimate was a little high
  assert.equal(today(u), 5);
  U.book(u, 'a', 6, NOW);
  assert.equal(today(u), 6);
});

test('the first start counts what the shift list knows, once, and never a demo', () => {
  const jobs = [
    { id: '3', sessionId: 'a', costUsd: 5, createdAt: NOW - H, endedAt: NOW },
    { id: '2', sessionId: 'a', costUsd: 2, createdAt: NOW - 30 * H, endedAt: NOW - 29 * H },
    { id: 'd', sessionId: 'x', costUsd: 50, demo: true, createdAt: NOW, endedAt: NOW },
    { id: 'n', sessionId: 'q', costUsd: null, createdAt: NOW, endedAt: NOW },
  ];
  const u = U.load(null);
  U.catchUp(u, jobs);
  assert.equal(today(u), 3);
  assert.equal(U.view(u, 0, NOW).week, 5);
  const again = U.load(JSON.parse(JSON.stringify(u)));
  U.catchUp(again, jobs);
  assert.deepEqual(again, u);
});

test('day and week: from midnight, and from the start of the plan\'s own week', () => {
  const u = U.load(null), midnight = new Date(NOW).setHours(0, 0, 0, 0);
  U.book(u, 'a', 1, midnight - 60000);
  U.book(u, 'b', 2, midnight);
  U.book(u, 'c', 4, NOW - 6 * 24 * H);
  assert.equal(today(u), 2);
  assert.equal(today(u, 0.5), 2.5);
  assert.equal(U.view(u, 0, NOW).week, 7);
  U.setRate(u, { fiveHour: 0.03, fiveHourReset: NOW + H, sevenDay: 0.6, sevenDayReset: NOW + 5 * 24 * H }, NOW);
  const v = U.view(u, 0, NOW);
  assert.equal(v.week, 3);
  assert.deepEqual([v.fiveHour.used, v.sevenDay.used, v.at], [0.03, 0.6, NOW]);
});

test('a window that has started again reads 0, and a reading that names one window keeps the other', () => {
  const u = U.load(null);
  assert.equal(U.view(u, 0, NOW).fiveHour, null);
  U.setRate(u, { fiveHour: null, sevenDay: null }, NOW);
  assert.equal(u.rate, null);
  U.setRate(u, { fiveHour: 0.9, fiveHourReset: NOW + H, sevenDay: 0.6, sevenDayReset: NOW + 9 * H }, NOW);
  U.setRate(u, { fiveHour: 0.95, fiveHourReset: NOW + H, sevenDay: null }, NOW);
  assert.equal(u.rate.sevenDay, 0.6);
  const v = U.view(u, 0, NOW + 2 * H);
  assert.deepEqual([v.fiveHour.used, v.fiveHour.over, v.sevenDay.used], [0, NOW + H, 0.6]);
});

test('a damaged file, and what is too old, are dropped', () => {
  const u = U.load({ spent: { x: 1, [NOW]: 'a', [U.STEP]: 3 }, sessions: { a: null, b: { usd: 2 } }, rate: 'no' });
  assert.deepEqual(u, { spent: { [U.STEP]: 3 }, sessions: { b: { usd: 2, at: 0 } }, rate: null });
  U.book(u, 'c', 1, NOW);
  assert.equal(Object.keys(u.spent).length, 1);
  assert.deepEqual(U.load([]), { spent: {}, sessions: {}, rate: null });
});

test('the bar at the top shows all factories together', () => {
  const app = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const fn = (name) => { const i = app.indexOf(`function ${name}(`); return app.slice(i, app.indexOf('\n}\n', i) + 3); };
  const els = {};
  const $ = (id) => (els[id] ||= { textContent: '', style: {}, parentElement: null, closest() { return this.chip ||= { title: '', hot: false, classList: { toggle(_, on) { els[id].chip.hot = on; } } }; } });
  const S = { usage: null, live: new Set(['1', '2', '3']), jobs: [{ id: '1', status: 'running' }, { id: '2', status: 'running' }, { id: '3', status: 'waiting' }], meta: { demo: true } };
  const paint = new Function('S', '$', 'say', `${fn('money')}; return paintTotals;`)(S, $, (el, t) => { el.textContent = t; });
  paint();
  assert.deepEqual([els.stLimit.textContent, els.stWeek.textContent, els.stToday.textContent], ['n/a', 'n/a', '$0.00']);
  const now = Date.now();
  S.usage = { today: 12.5, week: 2930.4, weekFrom: now, estimate: true, at: now, fiveHour: { used: 0.034, reset: now + H }, sevenDay: { used: 0.81, reset: now + H } };
  paint();
  assert.deepEqual([els.stToday.textContent, els.stWeekCost.textContent, els.stBusy.textContent], ['≈$12.50', '≈$2,930', '2']);
  assert.deepEqual([els.stLimit.textContent, els.stLimitBar.style.width, els.stLimit.chip.hot], ['3%', '3%', false]);
  assert.deepEqual([els.stWeek.textContent, els.stWeekBar.style.width, els.stWeek.chip.hot], ['81%', '81%', true]);
  S.usage.fiveHour.reset = now - 1;
  paint();
  assert.equal(els.stLimit.textContent, '0%');
  assert.match(els.stLimit.chip.title, /started again/);
});

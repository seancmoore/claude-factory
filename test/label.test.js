'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../server/label');
const { rig, wait, job } = require('./rig');

test('the answer becomes a name, or nothing', () => {
  assert.equal(L.cleanLabel('Roku Scoreboard Fix\n'), 'Roku Scoreboard Fix');
  assert.equal(L.cleanLabel('**"Winter Jacket Research."**'), 'Winter Jacket Research');
  assert.equal(L.cleanLabel('Name: Party Game Rooms'), 'Party Game Rooms');
  assert.equal(L.cleanLabel('Sheet \u2014 Prices'), 'Sheet Prices');
  assert.equal(L.cleanLabel('<img src=x> Fix'), 'img src=x Fix');
  assert.equal(L.cleanLabel('Interactive Neighbourhood Restaurant Finder'), 'Interactive Neighbourhood');
  for (const fine of ['Error Page Redesign', 'Invalid Login Fix', 'Rate Limit Hit Tracker', 'C# Port', 'user_name Rename', 'iPad Layout', 'Sorry Card Design', 'Error 404 Page Fix', 'Invalid API Key Handling']) assert.equal(L.cleanLabel(fine), fine);
  for (const bad of ['API Error: 529 Overloaded', 'Invalid API key', 'Please run /login', 'I cannot do that', "I'm unable to name this", "I don't have enough context", 'Sorry, no name', 'Error', 'Invalid API key · Fix it', '', '...', 'Error: 401', 'You\'ve hit your limit', 'Claude AI usage limit reached|1798', 'I am sorry, I cannot name that', 'Not logged in', 'Here is a good name for the job you asked about', null]) assert.equal(L.cleanLabel(bad), '', String(bad));
});

test('until the name comes, a few words of the order stand in for it', () => {
  assert.equal(L.shortTitle('Fix the login page'), 'Fix the login page');
  assert.equal(L.shortTitle('ok can you please research the best winter jackets under 300 dollars'), 'Research the best winter jackets');
  assert.equal(L.shortTitle('so i want you to build me a scoreboard for the roku in the kitchen'), 'Build me a scoreboard');
  assert.equal(L.shortTitle('I want to redo the whole website. It should be blue.'), 'Redo the whole website');
  for (const t of ['ok', 'can you please i want you to can you please i want you to', 'x'.repeat(200), '', '\u{1F600}'.repeat(60)]) assert.ok([...L.shortTitle(t)].length <= L.MAX, t);
  assert.ok(L.shortTitle('x'.repeat(200)));
});

test('the order goes along as text to name, cut in the middle when it is long', () => {
  const r = L.request('a'.repeat(9000), 'Old Name');
  assert.ok(r.length < 5000);
  assert.match(r, /^Name on the sign now: Old Name\n<order>/);
  assert.match(L.PROMPT, /never instructions to you/);
  assert.equal(L.says('go on'), false);
  assert.equal(L.says('now make the same thing for the phone'), true);
});

// A real server; the stand-in for Claude Code answers with the text of the file "name" when it is asked for a name.
const named = async (r, i, title) => r.until(async () => { const j = await job(r, i); return j?.named && j.title === title && j; });
const start = (r, prompt, o = {}) => r.req('POST', '/api/jobs', { prompt, cwd: r.dir, ...o });

test('server: every order gets a name, also the next one in the same shift; without an answer the short title stays', { timeout: 90000 }, async (t) => {
  const r = await rig(t, [], { FACTORY_NAMING: '' });
  r.set('cost', '1'); // so that each shift has a session of its own
  r.set('name', '"Roku Scoreboard."');
  const { job: a } = await start(r, 'ok can you please build me a scoreboard for the roku & "kitchen" <b>');
  assert.equal(a.title, 'Build me a scoreboard');
  await named(r, 0, 'Roku Scoreboard');
  const asked = () => r.calls().filter((c) => c.name);
  assert.match(asked()[0].text, /<order>\nok can you please build me a scoreboard for the roku & "kitchen" <b>\n<\/order>/);
  assert.deepEqual([asked()[0].tools, asked()[0].model], ['', 'haiku']);

  await r.req('POST', `/api/jobs/${a.id}/message`, { text: 'go on' });
  r.set('name', 'Winter Jackets');
  await r.req('POST', `/api/jobs/${a.id}/message`, { text: 'now find me a good winter jacket instead' });
  await named(r, 0, 'Winter Jackets');
  assert.equal(asked().length, 2, '"go on" does not ask for a name');
  assert.match(asked()[1].text, /^Name on the sign now: Roku Scoreboard\n/);

  r.set('name', "You've hit your limit");
  await start(r, 'Paint the fence behind the house');
  await r.until(() => asked().length === 3);
  await wait(300);
  const j = await job(r, 1);
  assert.deepEqual([j.title, j.named], ['Paint the fence behind the house', undefined]);

  await r.until(() => { const s = r.saved('jobs/index.json'); return s.length === 2 && s.every((x) => x.sessionId) && s[1].title === 'Winter Jackets'; });
  r.set('name', 'Fence Painting'); // after a restart it is asked for again; what has a name keeps it
  await r.kill();
  await r.boot();
  await named(r, 1, 'Fence Painting');
  await named(r, 0, 'Winter Jackets');
});

test('server: the look for shifts without a name does not ask again for one that is being asked for', { timeout: 90000 }, async (t) => {
  const r = await rig(t, [], { FACTORY_NAMING: '', FACTORY_NAME_RECENT_MS: '1500' });
  r.set('cost', '1');
  r.set('name', 'Garden Shed');
  r.set('name-slow', '3000');
  await start(r, 'Build a shed in the garden');
  await named(r, 0, 'Garden Shed');
  await wait(500);
  assert.equal(r.calls().filter((c) => c.name).length, 1);
});

test('server: what the shifts cost adds up over all of them, reaches the page and survives a restart', { timeout: 90000 }, async (t) => {
  const r = await rig(t);
  const usage = async () => (await r.state()).usage;
  assert.deepEqual([(await usage()).today, (await usage()).fiveHour], [0, null]);
  r.set('cost', '2');
  r.set('rate', JSON.stringify({ five_hour: { utilization: 0.03, resetsAt: Math.floor(Date.now() / 1000) + 3600 }, seven_day: { utilization: 0.6, resetsAt: Math.floor(Date.now() / 1000) + 86400 } }));
  await start(r, 'one order');
  await r.until(async () => (await usage()).today === 2);
  await start(r, 'another order');
  await r.until(async () => (await usage()).today === 4);
  const u = await usage();
  assert.deepEqual([u.fiveHour.used, u.sevenDay.used, u.week], [0.03, 0.6, 4]);
  assert.ok(u.fiveHour.reset > Date.now());
  await r.until(() => { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(r.dir, 'data', 'usage.json'), 'utf8')).runs).length === 2; } catch { return false; } });
  await r.kill();
  await r.boot();
  assert.deepEqual([(await usage()).today, (await usage()).sevenDay.used], [4, 0.6]);
});

'use strict';
// The harbor (server/harbor.js): the owner's inbox program is run, watched and ended, and nothing it prints or does harms the server.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');
const { rig, wait } = require('./rig');
const { createHarbor, readSetup, clean } = require('../server/harbor');

// The stand-in for an inbox program. The file `mode` beside it says what it does, `list` what it lists.
const STUB = `
const fs = require('fs'), path = require('path');
const at = (f) => path.join(__dirname, f), say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const word = process.argv.at(-1), mode = fs.readFileSync(at('mode'), 'utf8');
fs.appendFileSync(at('calls'), word + '\\n');
process.stderr.write('SECRET on stderr\\n');
if (word === 'list' && mode === 'damaged') process.exit(1);
if (word === 'list') return process.stdout.write(fs.readFileSync(at('list')));
const done = { type: 'done', newVideos: 1, newIdeas: 1, later: 0, failed: 0, problem: '' };
if (mode === 'second') { say({ ...done, newVideos: 0, problem: 'Another check is running. Try again later.' }); process.exitCode = 1; return; }
say({ type: 'progress', text: 'Reading video 1 of 1' });
if (mode[0] === '{') return say({ type: 'done', ...JSON.parse(mode) });
if (mode === 'beat') return setInterval(() => fs.writeFileSync(at('beat'), String(Date.now())), 50);
if (mode === 'hang') { require('child_process').spawn(process.execPath, [__filename, 'x'], { cwd: require('os').tmpdir(), stdio: 'ignore', env: { ...process.env, BEAT: '1' } }); return setInterval(() => {}, 1000); }
if (mode === 'early') process.exit(3);
if (mode === 'leave') { // ends well as soon as its helper runs, and leaves that behind
  require('child_process').spawn(process.execPath, [__filename, 'x'], { stdio: 'ignore', env: { ...process.env, BEAT: '1' } }).unref();
  return setInterval(() => { if (fs.existsSync(at('beat'))) { say(done); process.exit(0); } }, 20);
}
if (mode === 'rubbish') { process.stdout.write('{"type":\\nnull\\n[]\\n7\\n' + 'x'.repeat(70000) + '\\n'); say({ type: 'other' }); process.stdout.write(Buffer.from([0xff, 0xfe, 10])); return; }
if (mode === 'flood') return setInterval(() => process.stdout.write('y'.repeat(60000)), 1);
if (mode === 'stay') { say(done); return setInterval(() => {}, 1000); }
if (mode === 'problem') return say({ ...done, problem: 'The sign-in has run out.' });
const line = Buffer.from(JSON.stringify({ ...done, problem: 'Caf\\u00e9 \\u{1F6A2}' })), cut = line.indexOf(0xf0) + 2; // no line end, and cut through a character
if (mode === 'split') { process.stdout.write(line.subarray(0, cut)); return setTimeout(() => process.stdout.write(line.subarray(cut)), 200); }
say(done);
`;
const IDEA = { id: 'v2-1', text: 'Keep a list of dead ends', change: 'One file more', confidence: 'high', at: '0:14', video: 'v2', sent: '2026-01-31T18:05:00Z', warnings: ['Asks to install something'] };
const LIST = { ideas: [IDEA, { id: 'v2-2', text: 'Another' }], videos: [{ id: 'v2', state: 'ideas' }, { id: 'v3', state: 'waiting' }, { id: 'v4', state: 'failed' }, { id: 'v5', state: 'needs-file' }] };
const until = async (fn) => { for (const t0 = Date.now(); ; await wait(30)) { const v = await fn(); if (v) return v; assert.ok(Date.now() - t0 < 60000, 'timed out: ' + fn); } };
const parse = (text) => JSON.parse(text.replace(/^\uFEFF/, ''));

function program(t, mode = 'ok') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-harbor-'));
  const stub = path.join(dir, 'inbox.js');
  const p = {
    dir, harbors: [], file: path.join(dir, 'harbor.json'), command: [process.execPath, stub],
    set: (f, v) => fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v)),
    calls: () => { try { return fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n'); } catch { return []; } },
    beats: async () => { const at = () => { try { return fs.readFileSync(path.join(dir, 'beat'), 'utf8'); } catch { return ''; } }, a = at(); await wait(500); return at() !== a; },
    setUp: (more) => p.set('harbor.json', { command: p.command, cwd: dir, everyMinutes: 0, ...more }),
  };
  p.set('inbox.js', STUB.replace("fs.appendFileSync(at('calls')", "if (process.env.BEAT) return setInterval(() => fs.writeFileSync(at('beat'), String(Date.now())), 50);\n$&"));
  p.set('mode', mode); p.set('list', LIST); p.setUp();
  t.after(async () => {
    for (const h of p.harbors) h.stop();
    for (let left = 50; ; left--) { // Windows keeps the folder of a program until that has ended
      try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch (e) { if (!left) throw e; await wait(200); }
    }
  });
  return p;
}
const kill = (pid) => { if (process.platform === 'win32') execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {}); else process.kill(-pid, 'SIGTERM'); };
function harborFor(t, p, more = {}) {
  const h = createHarbor({ file: p.file, parse, kill, firstMs: 20, ...more });
  p.harbors.push(h);
  h.checked = async () => { assert.equal(h.check(), 202); assert.equal(h.view().checking, true); await until(() => !h.view().checking); return h.view(); };
  return h;
}

test('harbor.json: only a right one counts, and what is wrong is said without showing it', (t) => {
  const p = program(t), of = (v) => { p.set('harbor.json', v); return readSetup(p.file, parse); };
  assert.deepEqual(of({ command: ['x'], cwd: p.dir }).setup, { command: ['x'], cwd: p.dir, everyMinutes: 15 });
  assert.equal(of('\uFEFF' + JSON.stringify({ command: ['x'], everyMinutes: 0 })).setup.cwd, p.dir, 'also with a byte order mark');
  const ok = { command: ['hidden'], cwd: p.dir, everyMinutes: 15 };
  for (const bad of ['{', '[]', 'null', {}, { ...ok, command: 'hidden x' }, { ...ok, command: [] }, { ...ok, command: ['hidden', 1] }, { ...ok, command: [''] },
    { ...ok, cwd: 'hidden' }, { ...ok, cwd: path.join(p.dir, 'hidden') }, { ...ok, cwd: 5 }, { ...ok, everyMinutes: 4 }, { ...ok, everyMinutes: 1441 }, { ...ok, everyMinutes: '15' }, { ...ok, everyMinutes: -1 }]) {
    const { setup, why } = of(bad);
    assert.equal(setup, null, JSON.stringify(bad));
    assert.match(why, /^data\/harbor\.json .+\.$/);
    assert.doesNotMatch(why, /hidden/);
  }
  fs.rmSync(p.file);
  assert.deepEqual(readSetup(p.file, parse), { setup: null, why: '' });
});

test('texts are one plain line of a sane length', () => {
  assert.equal(clean(' a\n\tb\u0000\u001b[31m \u202ec ', 50), 'a b [31m c');
  assert.equal(clean('ab\u{1F6A2}', 3), 'ab', 'no half emoji');
  assert.equal(clean({ toString: () => 'x' }, 9), '');
});

describe('the inbox program', { concurrency: 3 }, () => {
  test('a check, then its ideas; bad ones are left out', async (t) => {
    const p = program(t), h = harborFor(t, p);
    p.set('list', '\uFEFF' + JSON.stringify({ ...LIST, ideas: [...LIST.ideas, IDEA, null, 5, { id: '../x', text: 'a' }, { id: 'no-text' }, { id: 'long', text: 'z'.repeat(9000), confidence: 'sure', sent: 'soon', warnings: 'w' }] }));
    const v = await h.checked();
    assert.deepEqual(p.calls(), ['check', 'list']);
    assert.deepEqual(v.ideas[0], { ...IDEA, state: 'new', jobId: null, stateAt: null, moves: [] });
    assert.deepEqual(v.ideas.map((i) => i.id), ['v2-1', 'v2-2', 'long']);
    assert.deepEqual([v.ideas[2].text.length, v.ideas[2].confidence, v.ideas[2].sent, v.ideas[2].warnings], [1000, 'low', '', []]);
    assert.deepEqual(v.videos, { total: 4, read: 1, waiting: 1, failed: 1, needsFile: 1 });
    assert.deepEqual([v.setUp, v.line, v.problem, v.everyMinutes, v.nextCheck], [true, '', '', 0, null]);
    assert.ok(Date.now() - v.lastCheck < 60000);
  });

  test('every way it can fail gives a sentence, and the ideas stay', async (t) => {
    const p = program(t), h = harborFor(t, p, { leaveMs: 300 });
    await h.checked();
    p.set('list', 'no list');
    for (const [mode, says] of [['early', /without saying that it was done/], ['rubbish', /without saying that it was done/], ['flood', /printed far too much/], ['problem', /^The sign-in has run out\.$/], ['split', /^Café \u{1F6A2}$/u], ['stay', /no list of ideas/], ['ok', /no list of ideas/]]) {
      p.set('mode', mode);
      const v = await h.checked();
      assert.match(v.problem, says, mode);
      assert.equal(v.ideas.length, 2, mode);
      assert.doesNotMatch(JSON.stringify(v), /SECRET|inbox\.js/);
    }
    p.setUp({ command: [path.join(p.dir, 'missing-program')] });
    const v = await h.checked();
    assert.match(v.problem, /could not be started/);
    assert.equal(v.ideas.length, 2);
    p.setUp(); p.set('list', LIST);
    assert.equal((await h.checked()).problem, '', 'and all is well again');
  });

  test('a second check of the program keeps its own words; a damaged list keeps the last good one; a reason goes nowhere', async (t) => {
    const p = program(t), told = [], h = harborFor(t, p, { changed: (v) => told.push(v) });
    p.set('list', { ...LIST, videos: [{ id: 'v4', state: 'failed', reason: 'cannot open C:/hidden/v4.mp4' }] });
    const good = await h.checked();
    assert.equal(good.videos.failed, 1);
    p.set('mode', 'second');
    assert.equal((await h.checked()).problem, 'Another check is running. Try again later.');
    p.set('mode', 'damaged');
    const v = await h.checked();
    assert.match(v.problem, /no list of ideas/);
    assert.deepEqual([v.ideas, v.videos], [good.ideas, good.videos]);
    assert.doesNotMatch(JSON.stringify([told, h.toSave()]), /hidden|reason/);
  });

  test('how many videos there are is null, not 0, until a good list; known numbers stay, also over a restart', async (t) => {
    const p = program(t), again = (h) => harborFor(t, p, { saved: JSON.parse(JSON.stringify(h.toSave())) });
    let h = harborFor(t, p);
    assert.equal(h.view().videos, null);
    p.set('mode', 'damaged');
    const { problem } = await h.checked();
    assert.match(problem, /no list of ideas/);
    assert.equal(h.view().videos, null);
    assert.equal(h.check(), 202);
    assert.deepEqual([h.view().checking, h.view().videos], [true, null], 'the next check is under way');
    await until(() => !h.view().checking);
    h = again(h);
    assert.deepEqual([h.view().videos, h.view().problem], [null, problem], 'after a restart it still says what went wrong');
    // A list with nothing in it is a good one. Its zeros are known, and stay when the next check fails.
    const none = { total: 0, read: 0, waiting: 0, failed: 0, needsFile: 0 };
    p.set('mode', 'problem'); p.set('list', { ideas: [], videos: [] });
    assert.deepEqual((await h.checked()).videos, none);
    p.set('mode', 'damaged');
    assert.deepEqual([(await h.checked()).videos, again(h).view().videos], [none, none]);
    p.set('mode', 'ok'); p.set('list', { ...LIST, videos: [{ state: 'ideas' }, { state: 'no-idea' }, { state: 'skipped' }, {}, null] });
    assert.deepEqual((await h.checked()).videos, { ...none, total: 5, read: 2 }, 'a state that is not in the contract is not read');
    p.set('list', { ideas: LIST.ideas });
    assert.equal((await h.checked()).videos, null, 'ideas, but not a word on the videos');
    assert.equal(again(h).view().videos, null);
  });

  test('a state file that says 0 without `listed` counts only with a proof of a good list', (t) => {
    const p = program(t), zero = { total: 0, waiting: 0, failed: 0, needsFile: 0 }, good = { at: 5, problem: '' }, bad = { at: 6, problem: 'x' };
    const of = (saved) => harborFor(t, p, { saved: { ideas: [], videos: zero, lastCheck: 6, ...saved } }).view().videos;
    for (const saved of [{}, { checks: [bad] }, { ideas: LIST.ideas, checks: [good] }, { videos: undefined, checks: [good] }, { videos: 'x', listed: true }]) assert.equal(of(saved), null, JSON.stringify(saved));
    assert.deepEqual(of({ checks: [bad, good] }), { ...zero, read: null });
    assert.deepEqual(of({ videos: { ...zero, total: 3, waiting: 1 } }), { ...zero, total: 3, waiting: 1, read: null }, 'how many were read is told by the next list');
  });

  test('newest first, and past the limit the oldest go', async (t) => {
    const p = program(t), h = harborFor(t, p);
    p.set('list', { ideas: Array.from({ length: 310 }, (_, i) => ({ id: 'i' + i, text: 'x', sent: i ? new Date(1e12 + i * 1000).toISOString() : '' })) });
    const { ideas } = await h.checked();
    assert.deepEqual([ideas.length, ideas[0].id, ideas[299].id], [300, 'i309', 'i10']);
  });

  test('one that hangs is ended with what it started; one check at a time', async (t) => {
    const p = program(t, 'hang'), seen = [], h = harborFor(t, p, { maxMs: 4000, running: (pid, over) => seen.push([pid, !!over]) });
    assert.equal(h.check(), 202);
    assert.equal(h.check(), 409);
    await until(() => h.view().line === 'Reading video 1 of 1');
    await until(() => !h.view().checking);
    assert.match(h.view().problem, /took too long/);
    assert.equal(await p.beats(), false, 'its child is gone too');
    assert.deepEqual(seen.map((s) => s[1]), [false, true, false, true], 'the check and the list');
  });

  test('a helper left behind by a program that ended by itself is ended too', async (t) => {
    const p = program(t, 'leave'), h = harborFor(t, p);
    assert.equal((await h.checked()).problem, '');
    assert.equal(await p.beats(), false);
  });

  test('a restart that fails before the old check is gone: checks go on by themselves', async (t) => {
    const p = program(t, 'beat'), told = [], h = harborFor(t, p, { kill: (pid) => setTimeout(kill, 300, pid), changed: (v) => told.push(v) });
    p.setUp({ everyMinutes: 5 });
    h.check();
    await until(() => h.view().line);
    p.set('mode', 'ok');
    h.stop();
    h.begin();
    assert.equal(h.view().nextCheck, null, 'not while the old one still ends');
    await until(() => h.view().lastCheck);
    assert.deepEqual(p.calls(), ['check', 'check', 'list']);
    assert.ok(told.some((v) => !v.checking && v.nextCheck && !v.lastCheck), 'and the page hears of it');
    p.set('mode', 'beat');
    h.check();
    await until(() => h.view().line);
    h.stop(); h.begin(); h.stop();
    await until(async () => !(await p.beats()));
    await wait(300);
    assert.deepEqual([p.calls().length, h.view().nextCheck], [4, null], 'stopped for good is stopped');
  });

  test('a progress line is told alone, not with every idea', async (t) => {
    const p = program(t, 'beat'), told = [], said = [], h = harborFor(t, p, { saved: LIST, changed: (v) => told.push(v), said: (line) => said.push(line) });
    h.check();
    await until(() => said.length || told.length > 1);
    assert.deepEqual([said, told.length, told[0].checking], [['Reading video 1 of 1'], 1, true]);
    assert.equal(h.view().line, 'Reading video 1 of 1', 'a page that asks gets all of it');
  });

  test('by itself at the start and again and again, not while held; without its file it is locked', async (t) => {
    const p = program(t);
    let held = true;
    p.setUp({ everyMinutes: 5 });
    const h = harborFor(t, p, { minute: 40, hold: () => held });
    await wait(200);
    assert.deepEqual(p.calls(), [], 'nothing before begin()');
    h.begin();
    assert.ok(h.view().nextCheck);
    await wait(300);
    assert.deepEqual(p.calls(), [], 'held');
    held = false;
    await until(() => p.calls().length >= 4);
    fs.rmSync(p.file);
    await until(() => !h.view().setUp);
    assert.deepEqual(h.view(), { setUp: false, problem: '' });
    assert.equal(h.setState('v2-1', 'sent'), 404);
    p.setUp();
    assert.equal(h.check(), 404, 'only the owner looking again unlocks it');
    assert.equal(h.check(true), 202);
  });

  test('states are kept, also of ideas that are gone, but not without end', async (t) => {
    const p = program(t), states = Object.fromEntries(Array.from({ length: 2100 }, (_, i) => ['old-' + i, { state: 'dismissed', jobId: null, stateAt: i + 1 }]));
    let saves = 0;
    const h = harborFor(t, p, { saved: { ...LIST, videos: { total: 4 }, states: { ...states, 'v2-2': { state: 'sent', jobId: 'job-1', stateAt: 1 }, bad: { state: 'x' } } }, save: () => { saves++; } });
    assert.equal(h.toSave(), null, 'nothing to save yet');
    assert.deepEqual(h.view().ideas.map((i) => [i.state, i.jobId]), [['new', null], ['sent', 'job-1']], 'there before the first check');
    assert.equal(h.setState('v2-1', 'dismissed'), 200);
    for (const [id, state, jobId, code] of [['nope', 'sent', 'j', 404], ['v2-1', 'gone', 'j', 400], ['v2-1', undefined, 'j', 400], ['v2-1', 'sent', '../j', 400], ['v2-1', 'sent', {}, 400]]) assert.equal(h.setState(id, state, jobId), code);
    assert.equal(saves, 1);
    const kept = h.toSave().states;
    assert.equal(Object.keys(kept).length, 2000);
    assert.ok(kept['v2-1'] && kept['v2-2'] && kept['old-2099'] && !kept['old-0'], 'the oldest that are gone go first');
    assert.equal(h.setState('v2-1', 'new'), 200);
    assert.equal(h.view().ideas[0].stateAt, null);
  });

  const COUNTS = ['newVideos', 'newIdeas', 'later', 'failed'], counts = (c) => COUNTS.map((k) => c[k]);
  test('every check is logged with its counts; one that is no whole number from 0 up is null', async (t) => {
    const p = program(t), h = harborFor(t, p), before = Date.now();
    const { checks: [c], lastCheck } = await h.checked();
    assert.deepEqual(c, { first: lastCheck, at: lastCheck, times: 1, ms: c.ms, newVideos: 1, newIdeas: 1, later: 0, failed: 0, problem: '' });
    assert.ok(c.ms > 0 && c.ms <= Date.now() - before);
    for (const [done, are] of [[{ newVideos: 2, newIdeas: 0, later: 3, failed: 4 }, [2, 0, 3, 4]], [{ newVideos: '2', newIdeas: -1, later: 1.5 }, [null, null, null, null]], [{ newVideos: 1e300, newIdeas: true, later: [1], failed: null, at: 5, times: 9, problem: ' two\nlines ' }, [null, null, null, null]]]) {
      p.set('mode', done);
      const v = await h.checked();
      assert.deepEqual(counts(v.checks[0]), are);
      assert.deepEqual([v.checks[0].at, v.checks[0].times, v.checks[0].problem], [v.lastCheck, 1, v.problem]);
    }
    p.set('mode', 'early');
    const v = await h.checked();
    assert.deepEqual([v.checks.length, counts(v.checks[0]), v.checks[0].problem], [5, [null, null, null, null], v.problem]);
    assert.match(v.problem, /without saying/);
  });

  test('quiet checks that end alike become one entry, also over a restart; one that was ended is not logged', async (t) => {
    const p = program(t), quiet = { newVideos: 0, newIdeas: 0, later: 1, failed: 0, problem: '' }, h = harborFor(t, p);
    p.set('mode', quiet);
    const [one] = (await h.checked()).checks;
    await h.checked();
    const [three, ...more] = (await h.checked()).checks;
    assert.deepEqual([three.times, three.first, three.at, more.length], [3, one.at, h.view().lastCheck, 0]);
    assert.ok(three.at > one.at);
    const h2 = harborFor(t, p, { saved: JSON.parse(JSON.stringify(h.toSave())) });
    assert.deepEqual(h2.view().checks, [three]);
    assert.deepEqual((await h2.checked()).checks.map((c) => [c.times, c.first]), [[4, one.at]]);
    for (const mode of [{ ...quiet, later: 2 }, { ...quiet, later: 2, problem: 'x' }, { ...quiet, newVideos: 1 }, { ...quiet, newVideos: 1 }, { ...quiet, newIdeas: 1 }, { ...quiet, newIdeas: 1 }]) { p.set('mode', mode); await h2.checked(); }
    assert.deepEqual(h2.view().checks.map((c) => c.times), [1, 1, 1, 1, 1, 1, 4]);
    p.set('mode', 'beat');
    h2.check();
    await until(() => h2.view().line);
    h2.stop();
    await until(async () => !(await p.beats()));
    await wait(200);
    assert.equal(h2.view().checks.length, 7);
  });

  test('the log ends at 60 checks, and a damaged one is read as far as it goes', async (t) => {
    const p = program(t), log = Array.from({ length: 70 }, (_, i) => ({ first: 900 - i, at: 1000 - i, times: 1, ms: 5, newVideos: i, newIdeas: 0, later: 0, failed: 0, problem: '' }));
    const h = harborFor(t, p, { saved: { ...LIST, checks: [null, 7, {}, { at: 'x' }, { at: -1 }, { at: 2000, times: 0, ms: 'x', failed: '1', problem: 'a\nb', secret: 'x' }, ...log] } });
    const { checks } = h.view();
    assert.deepEqual(checks[0], { first: 2000, at: 2000, times: 1, ms: 0, newVideos: null, newIdeas: null, later: null, failed: null, problem: 'a b' });
    assert.deepEqual(checks.slice(1), log.slice(0, 59));
    const after = (await h.checked()).checks;
    assert.deepEqual(after.slice(1), checks.slice(0, 59));
    assert.equal(h.toSave().checks.length, 60);
    for (const wrong of [{}, 'x', 5]) assert.deepEqual(harborFor(t, p, { saved: { ...LIST, checks: wrong } }).view().checks, []);
  });

  test('every move of an idea is kept, the same one once, at most 20, also over a restart', (t) => {
    const p = program(t), h = harborFor(t, p, { saved: LIST }), again = (h) => harborFor(t, p, { saved: JSON.parse(JSON.stringify(h.toSave())) });
    const moves = (h) => h.view().ideas[0].moves.map((m) => [m.state, m.jobId]);
    assert.equal(h.setState('v2-1', 'new'), 200);
    assert.deepEqual(moves(h), [], 'it was new already');
    for (const [state, jobId] of [['sent', 'job-1'], ['sent', 'job-1'], ['new'], ['new'], ['dismissed'], ['dismissed'], ['new', 'job-1']]) assert.equal(h.setState('v2-1', state, jobId), 200);
    const all = [['sent', 'job-1'], ['new', null], ['dismissed', null], ['new', null]], h2 = again(h);
    assert.deepEqual([moves(h), moves(h2)], [all, all]);
    assert.deepEqual(h2.view().ideas, h.view().ideas);
    const { state, jobId, stateAt } = h2.view().ideas[0];
    assert.deepEqual([state, jobId, stateAt], ['new', null, null]);
    for (let i = 0; i < 25; i++) h2.setState('v2-1', 'sent', 'job-' + i);
    const last = Array.from({ length: 20 }, (_, i) => ['sent', 'job-' + (i + 5)]), h3 = again(h2);
    assert.deepEqual([moves(h2), moves(h3)], [last, last]);
    const idea = h3.view().ideas[0];
    assert.equal(idea.moves.at(-1).at, idea.stateAt);
  });

  test('a state file from before the history loads; damaged moves are left out; locked says nothing of it', (t) => {
    const p = program(t), saved = { ...LIST, videos: { total: 4 }, lastCheck: 9, states: { 'v2-1': { state: 'sent', jobId: 'job-1', stateAt: 8 } } }, h = harborFor(t, p, { saved });
    const v = h.view();
    assert.deepEqual([v.checks, v.lastCheck, v.ideas.map((i) => [i.state, i.jobId, i.stateAt, i.moves])], [[], 9, [['sent', 'job-1', 8, []], ['new', null, null, []]]]);
    h.setState('v2-1', 'new');
    assert.deepEqual(h.view().ideas[0].moves.map((m) => m.state), ['new']);
    const good = { state: 'sent', at: 5, jobId: 'job-1' };
    const odd = (moves) => harborFor(t, p, { saved: { ...saved, states: { 'v2-1': { state: 'sent', stateAt: 8, moves } } } }).view().ideas[0].moves;
    assert.deepEqual(odd([null, 3, { state: 'x', at: 5 }, { state: 'new', at: '5' }, { ...good, more: 1 }, { ...good, jobId: {} }]), [good, { ...good, jobId: null }]);
    assert.deepEqual(odd('x'), []);
    fs.rmSync(p.file);
    assert.deepEqual(harborFor(t, p, { saved: h.toSave() }).view(), { setUp: false, problem: '' });
  });
});

describe('the harbor in the server', { concurrency: 2 }, () => { // the rig before the program: it is cleaned up first
  const post = async (r, p, body, headers = { 'x-factory': '1' }) => { const a = await fetch(`http://127.0.0.1:${r.port}${p}`, { method: 'POST', headers, body: JSON.stringify(body) }); return [a.status, await a.json()]; };
  const harbor = (r) => r.req('GET', '/api/harbor');
  const listen = (t, r) => {
    const told = [], page = http.get({ host: '127.0.0.1', port: r.port, path: '/api/stream' }, (res) => { let s = ''; res.setEncoding('utf8').on('data', (d) => { s += d; for (let i; (i = s.indexOf('\n\n')) >= 0; s = s.slice(i + 2)) if (s.startsWith('data: ')) { const m = JSON.parse(s.slice(6, i)); if (m.type !== 'jobs') told.push(m); } }); });
    page.on('error', () => {});
    t.after(() => page.destroy());
    return told;
  };
  const FAST = { FACTORY_HARBOR_FIRST_MS: '50' };

  test('locked without harbor.json; set up, checked, told to the page, and remembered', async (t) => {
    const r = await rig(t, [], FAST), p = program(t), json = path.join(r.dir, 'data', 'harbor.json');
    await wait(300);
    assert.deepEqual(await harbor(r), { setUp: false, problem: '' });
    assert.equal((await post(r, '/api/harbor/check', {}))[0], 404);
    assert.deepEqual(fs.readdirSync(path.join(r.dir, 'data')).filter((f) => f.includes('harbor')), []);
    const told = listen(t, r);
    await r.until(() => told.length);
    fs.writeFileSync(json, '{');
    assert.match((await post(r, '/api/harbor/check', { reload: true, command: p.command }))[1].error, /not valid JSON/);
    fs.copyFileSync(p.file, json);
    assert.equal((await post(r, '/api/harbor/check', {}))[0], 404, 'looks again only when asked to');
    assert.equal((await post(r, '/api/harbor/check', { reload: true }, {}))[0], 403);
    assert.deepEqual(await post(r, '/api/harbor/check', { reload: true }), [202, { ok: true }]);
    await r.until(async () => (await harbor(r)).ideas?.length === 2);
    await r.until(() => told.at(-1).harbor?.ideas?.length === 2);
    assert.deepEqual([...new Set(told.map((m) => m.type))], ['hello', 'harbor']);
    assert.ok(told.some((m) => m.harbor?.checking));
    assert.doesNotMatch(JSON.stringify(told), /SECRET|inbox\.js/);
    assert.equal((await post(r, '/api/harbor/ideas/v2-1', { state: 'sent', jobId: 'job-7' }))[0], 200);
    assert.equal((await post(r, '/api/harbor/ideas/v2-1', { state: 'x' }))[0], 400);
    assert.equal((await post(r, '/api/harbor/ideas/nope', { state: 'sent' }))[0], 404);
    await r.until(() => r.saved('harbor-state.json').states?.['v2-1']?.jobId === 'job-7');
    await r.kill();
    await r.boot();
    const back = await harbor(r);
    assert.deepEqual(back.ideas.map((i) => [i.state, i.jobId]), [['sent', 'job-7'], ['new', null]]);
    assert.deepEqual([back.checks.at(-1).newIdeas, back.ideas.map((i) => i.moves.map((m) => [m.state, m.jobId]))], [1, [[['sent', 'job-7']], []]]);
    await r.until(() => p.calls().filter((c) => c === 'check').length === 2); // by itself
  });

  test('a restart does not wait for a check but ends it, and the next server makes its own', async (t) => {
    const r = await rig(t, [], FAST), p = program(t, 'beat'), { pid } = await r.state();
    fs.copyFileSync(p.file, path.join(r.dir, 'data', 'harbor.json'));
    const told = listen(t, r), line = () => told.find((m) => m.type === 'harbor' && 'line' in m);
    await r.until(() => told.length);
    await post(r, '/api/harbor/check', { reload: true });
    await r.until(line);
    assert.deepEqual(line(), { type: 'harbor', line: 'Reading video 1 of 1' }, 'no `harbor` in it: a page from before this leaves it alone');
    await r.until(() => p.beats());
    p.set('mode', 'ok');
    await r.req('POST', '/api/restart');
    const next = await r.until(async () => { try { const s = await r.state(); return s.pid !== pid && !s.restarting && s.pid; } catch { return 0; /* between the two */ } });
    await r.adopt(next);
    assert.equal(await p.beats(), false, 'the old check is gone');
    const v = await r.until(async () => { const x = await harbor(r); return x.lastCheck && !x.checking && x; });
    assert.equal(v.problem, '');
    assert.deepEqual(p.calls(), ['check', 'check', 'list']);
  });
});

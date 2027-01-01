'use strict';
// POST /api/restart: nothing is cut off, the orders go on in the new server, and whatever goes wrong one server is always there.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, remove, wait, job, ROOT } = require('./rig');

describe('restart', { concurrency: 3 }, () => { // side by side: they mostly wait, each with its own server, port and folder

for (const [how, script] of [['by itself', 'server/index.js'], ['by its launcher', 'bin/lotlworks.js'], ['by its launcher under the old name', 'bin/claude-factory.js']]) {
  test(`a restart when idle: the round finishes, none starts, a new server (started ${how}) goes on with the order`, async (t) => {
    const r = await rig(t, ['hang'], {}, script);
    const away = (m) => r.req(m, '/api/restart');
    const old = (await r.state()).pid;
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length === 1);
    const { live, restarting } = await away('POST');
    assert.equal(live.length, 1); assert.equal(restarting, true);
    await wait(400);
    assert.equal((await r.state()).restarting, true, 'it waits for the round');
    assert.deepEqual(await away('DELETE'), { restarting: false, live }, 'and can be taken back');
    assert.equal((await r.state()).restarting, undefined);
    await away('POST');
    fs.rmSync(path.join(r.dir, 'hang'));
    fs.writeFileSync(path.join(r.dir, 'go'), ''); // the round goes on
    const pid = await r.until(async () => { try { const s = await r.state(); return s.pid !== old && s.pid; } catch { return 0; /* between the two */ } });
    if (script.startsWith('server')) await r.adopt(pid); else assert.equal(r.started().exitCode, null, 'the launcher stays');
    const first = await job(r, 0);
    assert.equal(first.status, 'done', 'the round was not cut off');
    await r.until(() => r.calls().length >= 3);
    assert.ok(r.calls().every((c) => !c.resume));
    assert.match(r.calls()[1].text, /This is round 2/);
  });
}

test('a new version that does not load is not switched to; a restart needs the header', async (t) => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-app-'));
  t.after(() => remove(app));
  fs.cpSync(path.join(ROOT, 'server'), path.join(app, 'server'), { recursive: true });
  const r = await rig(t, [], {}, path.join(app, 'server/index.js'));
  const { pid } = await r.state();
  assert.equal((await fetch(`http://127.0.0.1:${r.port}/api/restart`, { method: 'POST' })).status, 403);
  assert.equal((await r.state()).restarting, undefined);
  fs.appendFileSync(path.join(app, 'server/names.js'), '\n}');
  assert.equal((await r.req('POST', '/api/restart')).restarting, true);
  await r.until(async () => !(await r.state()).restarting);
  assert.equal((await r.state()).pid, pid, 'the old one goes on');
});

const copy = (t) => { // a factory whose files can be changed under it, as an update does
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-app-'));
  t.after(() => remove(app));
  for (const d of ['server', 'bin']) fs.cpSync(path.join(ROOT, d), path.join(app, d), { recursive: true });
  const f = path.join(app, 'server/index.js');
  return { app, atStart: (code) => fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('const PORT = ', () => `${code}\nconst PORT = `)) };
};
const goesOn = async (r, pid) => { // the old server gave the restart up and works on
  await r.until(async () => { try { return (await r.state()).restartNote; } catch { return false; /* its port is closed for a moment */ } });
  const s = await r.state(), n = r.calls().length;
  assert.equal(s.pid, pid);
  assert.equal(s.restarting, undefined);
  await r.until(() => r.calls().length >= n + 2);
  return s.restartNote.text;
};

for (const script of ['server/index.js', 'bin/lotlworks.js']) {
  test(`a new version that dies at its start changes nothing (${script})`, async (t) => {
    const c = copy(t), r = await rig(t, [], {}, path.join(c.app, script));
    const { pid } = await r.state();
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length);
    c.atStart("throw new Error('broken on arrival');");
    await r.req('POST', '/api/restart');
    assert.match(await goesOn(r, pid), /did not start/);
    assert.match(r.log(), /Restart given up/);
    assert.match(r.log(), /broken on arrival/, 'what the new one said is in the log');
  });
}

// Sessions of the order that started while another one still worked: with two servers at work every round comes twice.
const overlaps = (r) => {
  const end = new Map(r.finished().map((f) => [f.pid, f.t])), all = r.calls();
  return all.flatMap((a) => all.filter((b) => b.pid !== a.pid && b.t > a.t && b.t < (end.get(a.pid) ?? Infinity)));
};
const there = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const answer = async (r) => { try { return await r.state(); } catch { return {}; /* nobody on the port for a moment */ } };

for (const script of ['server/index.js', 'bin/lotlworks.js']) {
  test(`one restart right after the other: one server at a time owns the orders (${script})`, async (t) => {
    // The old one looks at the new one again after 2 seconds and ends. A slow computer may not get here in that time, so once
    // it has had its first answer it is held at its next look until we have seen both.
    const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'hold.js').replace(/\\/g, '/'), hold = pre + '.on';
    t.after(() => remove(path.dirname(pre)));
    fs.writeFileSync(pre, `const http = require('http'), fs = require('fs'), get = http.get; let up = false;
http.get = (o, cb) => {
  if (o.path !== '/api/pid') return get(o, cb);
  while (up && fs.existsSync(__filename + '.on')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  return get(o, (res) => { up = true; cb(res); });
};`);
    const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"` }, script), seen = [(await r.state()).pid];
    // The rounds are counted first: if the old one is still there after that, none of them may be the new one's.
    const noneStarts = (old, n) => { const now = r.calls().length; if (there(old)) assert.equal(now, n, 'nor does it start a round'); };
    r.set('slow', 1500);
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length);
    for (let i = 0; i < 2; i++) {
      fs.writeFileSync(hold, '');
      assert.equal((await r.req('POST', '/api/restart')).restarting, true, 'the first one, and then the one that took over');
      const s = await r.until(async () => { const x = await answer(r); return x.pid && !seen.includes(x.pid) && x; });
      const old = seen.at(-1), n = r.calls().length;
      seen.push(s.pid);
      assert.equal(there(old), true, 'the old one watches the new one');
      assert.equal(s.restarting, true);
      assert.match((await r.req('POST', '/api/restart')).error, /restarting/, 'on standby it takes no orders, and no restart either');
      for (const t0 = Date.now(); Date.now() - t0 < 2500; await wait(50)) { // longer than those 2 seconds
        assert.equal((await r.state()).restarting, true, 'on standby for as long as the old one is there');
        noneStarts(old, n);
      }
      assert.equal(there(old), true, 'the old one was there all the time');
      fs.rmSync(hold);
      await r.until(async () => { const x = await r.state(); assert.equal(x.pid, s.pid); noneStarts(old, n); return !x.restarting; });
      await r.until(() => !there(old)); // it owns the orders once the old one has ended
    }
    if (script.startsWith('server')) await r.adopt(seen.at(-1)); else assert.equal(r.started().exitCode, null, 'the launcher stays');
    const n = r.calls().length;
    await r.until(() => r.calls().length >= n + 2);
    assert.deepEqual(overlaps(r), []);
    assert.equal((await r.state()).standing[0].round, r.calls().length);
  });

  test(`a new version that dies moments after it came up has started nothing (${script})`, async (t) => {
    const c = copy(t), r = await rig(t, [], {}, path.join(c.app, script));
    const { pid } = await r.state();
    r.set('slow', 2500);
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length);
    c.atStart("setTimeout(() => { throw new Error('dies a little later'); }, 1900);");
    await r.req('POST', '/api/restart');
    await goesOn(r, pid);
    assert.match(r.log(), /dies a little later/);
    assert.deepEqual(overlaps(r), []);
    assert.equal((await r.state()).standing[0].round, r.calls().length, 'every session is a round this server knows of');
  });
}

test('a server that was itself started by a restart gives a later one up as well', async (t) => {
  const c = copy(t), r = await rig(t, [], {}, path.join(c.app, 'server/index.js')), first = (await r.state()).pid;
  await r.req('POST', '/api/restart');
  const { pid } = await r.until(async () => { const x = await answer(r); return x.pid !== first && x.pid && !x.restarting && x; });
  await r.adopt(pid);
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length);
  c.atStart("throw new Error('broken on arrival');");
  await r.req('POST', '/api/restart');
  assert.match(await goesOn(r, pid), /did not start/);
});

test('a new version that is slow to go: the old one starts nothing until it is gone', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'slow-kill.js').replace(/\\/g, '/');
  t.after(() => remove(path.dirname(pre)));
  fs.writeFileSync(pre, `const cp = require('child_process'), run = cp.execFile, kill = process.kill, say = console.error, held = []; // it goes only once the server has said that it waits
cp.execFile = function (c, ...a) { if (c !== 'taskkill') return run.call(cp, c, ...a); held.push(() => run.call(cp, c, ...a)); };
process.kill = (pid, s) => (s === 'SIGTERM' ? held.push(() => { try { kill.call(process, pid, s); } catch { /* gone */ } }) : kill.call(process, pid, s));
console.error = (...a) => { say(...a); if (/has not ended yet/.test(a[0])) setTimeout(() => held.splice(0).forEach((f) => f()), 1000); };`);
  const c = copy(t), r = await rig(t, [], { FACTORY_HANDOVER_MS: '1500', NODE_OPTIONS: `--require "${pre}"` }, path.join(c.app, 'server/index.js'));
  const { pid } = await r.state(), mark = path.join(r.dir, 'next.pid');
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length);
  c.atStart(`fs.writeFileSync(${JSON.stringify(mark)}, String(process.pid)); setInterval(() => {}, 1000); return;`);
  await r.req('POST', '/api/restart');
  const next = Number(await r.until(() => { try { return fs.readFileSync(mark, 'utf8'); } catch { return ''; } })), n = r.calls().length;
  await r.until(() => { const on = there(next); if (on) assert.equal(r.calls().length, n); return !on; }, 60000);
  await r.until(() => /has not ended yet\. No round starts until it has/.test(r.log())); // its line can reach us after the news that the other one is gone
  await goesOn(r, pid);
});

for (const script of ['server/index.js', 'bin/lotlworks.js']) {
  test(`the number of the old server may belong to another program at once (${script})`, async (t) => {
    const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'all-alive.js').replace(/\\/g, '/');
    t.after(() => remove(path.dirname(pre)));
    fs.writeFileSync(pre, 'const kill = process.kill; process.kill = (pid, s) => (s === 0 ? true : kill.call(process, pid, s));');
    const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"` }, script), { pid } = await r.state();
    await r.req('POST', '/api/restart');
    const next = await r.until(async () => { const x = await answer(r); return x.pid !== pid && x.pid && !x.restarting && x.pid; }, 15000);
    if (script.startsWith('server')) await r.adopt(next);
    await r.req('POST', '/api/standing', r.order);
    await r.until(() => r.calls().length >= 2);
  });
}

test('a save that failed is not tried again once the new server has the files', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'no-rename.js').replace(/\\/g, '/');
  t.after(() => remove(path.dirname(pre)));
  // the ordinary save of the shift list always fails; the last one before the hand-over (index.json.last.tmp) works
  fs.writeFileSync(pre, `const fs = require('fs'), real = fs.renameSync;
fs.renameSync = (a, b) => { if (!String(a).endsWith('index.json.tmp')) return real(a, b); fs.appendFileSync(__filename + '.log', process.pid + ' ' + Date.now() + '\\n'); throw Object.assign(new Error('no'), { code: 'EIO' }); };`);
  const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"` });
  const { pid } = await r.state();
  await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting' && fs.existsSync(pre + '.log'));
  const { id } = await job(r, 0);
  await r.req('POST', '/api/restart');
  await r.req('POST', `/api/jobs/${id}/end`);
  const next = await r.until(async () => { const x = await answer(r); return x.pid !== pid && x.pid; }), up = Date.now();
  assert.equal((await job(r, 0)).status, 'done', 'the last save was made');
  await r.adopt(next);
  const late = fs.readFileSync(pre + '.log', 'utf8').trim().split('\n').map((l) => l.split(' ').map(Number)).filter(([p, at]) => p === pid && at > up);
  assert.deepEqual(late, []);
});

// The server is closed while an ordinary save of the shift list is being written, or waits for somebody who holds the file.
for (const [when, code] of Object.entries({
  'is written': "const real = fs.writeFile; fs.writeFile = (f, v, cb) => { real(f, v, cb); if (String(f).endsWith('index.json.tmp') && v.includes('prompt')) process.emit('SIGINT'); };",
  'waits to be renamed': "const real = fs.renameSync; fs.renameSync = (a, b) => { if (!String(a).endsWith('index.json.tmp') || !fs.readFileSync(a, 'utf8').includes('prompt')) return real(a, b); setImmediate(() => process.emit('SIGINT')); throw Object.assign(new Error('held'), { code: 'EPERM' }); };",
})) {
  test(`a save that comes too late at closing leaves nothing behind (it ${when})`, async (t) => {
    const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'late.js').replace(/\\/g, '/');
    t.after(() => remove(path.dirname(pre)));
    fs.writeFileSync(pre, "const fs = require('fs'); " + code);
    const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"` });
    await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
    await r.until(() => r.started().exitCode != null);
    assert.equal(r.saved('jobs/index.json').length, 1, 'the last save was made');
    assert.deepEqual(fs.readdirSync(path.join(r.dir, 'data/jobs')).filter((f) => f.endsWith('.tmp')), []);
  });
}

test('a new version that never answers is ended, and the old one goes on', async (t) => {
  const c = copy(t), r = await rig(t, [], { FACTORY_HANDOVER_MS: '3000' }, path.join(c.app, 'server/index.js'));
  const { pid } = await r.state(), mark = path.join(r.dir, 'next.beats');
  await r.req('POST', '/api/standing', r.order);
  c.atStart(`setInterval(() => fs.appendFileSync(${JSON.stringify(mark)}, '.'), 50); return;`);
  await r.req('POST', '/api/restart');
  assert.match(await goesOn(r, pid), /did not answer/);
  // Not asked by its number: Windows may have given that to another process by now.
  const beats = () => fs.existsSync(mark) ? fs.statSync(mark).size : 0, n = beats();
  await wait(1000);
  assert.equal(beats(), n, 'it is gone');
});

test('a new server the system refuses to start: the old one goes on', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'throw.js').replace(/\\/g, '/');
  t.after(() => remove(path.dirname(pre)));
  fs.writeFileSync(pre, "const cp = require('child_process'), real = cp.spawn; cp.spawn = function (cmd, a, o) { if (o && o.detached && String(a.at(-1)).endsWith('index.js')) throw Object.assign(new Error('spawn ENOMEM'), { code: 'ENOMEM' }); return real.apply(this, arguments); };");
  const r = await rig(t, [], { NODE_OPTIONS: `--require "${pre}"` });
  const { pid } = await r.state();
  await r.req('POST', '/api/standing', r.order);
  await r.req('POST', '/api/restart');
  assert.match(await goesOn(r, pid), /ENOMEM/);
});

test('an ordinary shift that works on and on holds a restart up for a while only', async (t) => {
  const r = await rig(t, ['hang'], { FACTORY_TICK_MS: '300', FACTORY_RESTART_ALONE_MS: '3000' });
  const { pid } = await r.state();
  const { job: own } = await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).sessionId);
  await wait(300);
  r.unset('hang');
  await r.req('POST', '/api/standing', r.order);
  await r.until(() => r.calls().length >= 2);
  await r.req('POST', '/api/restart');
  assert.match(await goesOn(r, pid), /ordinary shift \(".+"\) was still at work/);
  assert.match(r.log(), /Restart given up/);
  assert.ok((await r.state()).live.includes(own.id), 'the shift itself is left alone');
  await r.req('POST', `/api/jobs/${own.id}/stop`);
});

test('how long a restart waits', () => {
  const { restartGivenUp: g } = require('../server/standing'), min = 60000;
  assert.equal(g({ waited: 60 * min, alone: 0 }), null, 'a round of an hour is waited for');
  assert.equal(g({ waited: 60 * min, alone: 19 * min }), null);
  assert.match(g({ waited: 25 * min, alone: 21 * min }), /ordinary/);
  assert.match(g({ waited: 91 * min, alone: 0 }), /not done/);
});

test('asking again and again does not put a restart off', async (t) => {
  const r = await rig(t);
  await r.req('PUT', '/api/settings', { idleMinutes: 0.05 }); // 3 seconds
  const { pid } = await r.state();
  await r.req('POST', '/api/jobs', { prompt: 'x', cwd: r.dir });
  await r.until(async () => (await job(r, 0)).status === 'waiting');
  const next = await r.until(async () => {
    try { const s = await r.state(); if (s.pid !== pid) return s.pid; if (!s.restarting || s.live.length) await r.req('POST', '/api/restart'); } catch { /* between the two */ }
    return 0;
  }, 20000);
  await r.adopt(next);
});

test('an open page says that a restart waits, or that it was given up', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8').replace(/\r\n/g, '\n');
  const el = { textContent: '', classList: { on: false, toggle(c, v) { this.on = v; } } };
  const show = new Function('say', '$', 'fmtClock', `${app.match(/function renderRestartNote[^]*?\n\}\n/)[0]}; return renderRestartNote;`)((e, s) => { e.textContent = s; }, () => el, () => '5:23 PM');
  show({ restarting: true });
  assert.match(el.textContent, /update waits/); assert.equal(el.classList.on, false);
  show({ restartNote: { text: 'the new version did not start', at: Date.now() } });
  assert.match(el.textContent, /5:23 PM: the new version did not start/);
  const startNote = { text: 'A note was not followed.', at: Date.now() };
  show({ restarting: true, startNote });
  assert.match(el.textContent, /^An update waits .* A note was not followed\.$/);
  show({ startNote });
  assert.deepEqual([el.textContent, el.classList.on], ['A note was not followed.', false]);
  show({});
  assert.deepEqual([el.textContent, el.classList.on], ['', true]);
});

});

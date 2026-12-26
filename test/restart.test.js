'use strict';
// POST /api/restart: nothing is cut off, the orders go on in the new server, and whatever goes wrong one server is always there.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { rig, wait, job, ROOT } = require('./rig');

for (const [how, script] of [['by itself', 'server/index.js'], ['by its launcher', 'bin/claude-factory.js']]) {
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
    assert.equal((await away('DELETE')).restarting, false, 'and can be taken back');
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
  t.after(() => fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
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
  t.after(() => fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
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

for (const script of ['server/index.js', 'bin/claude-factory.js']) {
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

test('a new version that never answers is ended, and the old one goes on', async (t) => {
  const c = copy(t), r = await rig(t, [], { FACTORY_HANDOVER_MS: '3000' }, path.join(c.app, 'server/index.js'));
  const { pid } = await r.state(), mark = path.join(r.dir, 'next.pid');
  await r.req('POST', '/api/standing', r.order);
  c.atStart(`fs.writeFileSync(${JSON.stringify(mark)}, String(process.pid)); setInterval(() => {}, 1000); return;`);
  await r.req('POST', '/api/restart');
  assert.match(await goesOn(r, pid), /did not answer/);
  assert.throws(() => process.kill(Number(fs.readFileSync(mark, 'utf8')), 0), 'it is gone');
});

test('a new server the system refuses to start: the old one goes on', async (t) => {
  const pre = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cf-pre-')), 'throw.js').replace(/\\/g, '/');
  t.after(() => fs.rmSync(path.dirname(pre), { recursive: true, force: true }));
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
  assert.match(await goesOn(r, pid), /ordinary shift was still at work/);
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
  show({});
  assert.deepEqual([el.textContent, el.classList.on], ['', true]);
});

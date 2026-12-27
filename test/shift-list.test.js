'use strict';
// The shift list is long after some weeks: an open page is sent the rows that changed, not the whole list each time.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn } = require('child_process');

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

test('a page that asks for rows can rebuild the list from them; one that does not gets all of it', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-list-')), port = await freePort(), B = `http://127.0.0.1:${port}`;
  fs.mkdirSync(path.join(data, 'jobs'));
  const old = Array.from({ length: 60 }, (_, i) => ({ id: `2026010100${10 + i}00-aaaa`, prompt: 'p'.repeat(5000), title: 'old', status: 'done', createdAt: i }));
  fs.writeFileSync(path.join(data, 'jobs/index.json'), JSON.stringify(old));
  const proc = spawn(process.execPath, [path.join(__dirname, '../server/index.js')], { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, env: { ...process.env, FACTORY_PORT: String(port), FACTORY_DATA: data, FACTORY_WORKSPACE: path.join(data, 'ws'), FACTORY_ONLINE_HOST: 'off' } });
  const reqs = [];
  t.after(async () => { reqs.forEach((r) => r.destroy()); const gone = new Promise((r) => proc.once('exit', r)); proc.kill(); await gone; fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('is open at')) r(); }));
  const listen = (q) => {
    const got = { list: null, sizes: [], ended: false, rows: new Map() };
    reqs.push(http.get(`${B}/api/stream${q}`, (res) => {
      let b = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        b += d;
        for (let i; (i = b.indexOf('\n\n')) >= 0; b = b.slice(i + 2)) {
          if (!b.startsWith('data: ')) continue;
          const text = b.slice(6, i), m = JSON.parse(text);
          if (m.type === 'jobs') { got.sizes.push(text.length); got.live = m.live; }
          // as connect() in public/app.js does it
          if (m.rows) { for (const j of m.rows) got.rows.set(j.id, j); m.jobs = m.ids.map((id) => got.rows.get(id)).filter(Boolean); }
          if (m.jobs) { got.rows = new Map(m.jobs.map((j) => [j.id, j])); got.list = m.jobs; }
        }
      });
    }).on('error', () => {}));
    return got;
  };
  const rows = listen('?rows=1'), all = listen('');
  const until = async (fn) => { for (const t0 = Date.now(); !await fn();) { assert.ok(Date.now() - t0 < 20000, 'timed out: ' + fn); await new Promise((r) => setTimeout(r, 50)); } };
  await until(() => rows.list && all.list);
  const post = (u, method, body) => fetch(B + u, { method, headers: { 'x-factory': '1' }, body: body && JSON.stringify(body) }).then((r) => r.json());
  const { job } = await post('/api/jobs', 'POST', { demo: true, prompt: 'hello', seed: 1, speed: 4 });
  await until(() => rows.live?.includes(job.id));
  await post(`/api/jobs/${job.id}/stop`, 'POST');
  await post(`/api/jobs/${old[5].id}`, 'DELETE');
  await until(() => rows.list.length === 60 && !rows.live.length && all.list.length === 60 && !all.live.length);
  const { jobs } = await (await fetch(B + '/api/state')).json();
  assert.equal(jobs[0].status, 'stopped');
  assert.deepEqual(rows.list, jobs);
  assert.deepEqual(all.list, jobs);
  assert.ok(Math.max(...rows.sizes) < 8000, 'rows: ' + rows.sizes);
  assert.ok(Math.min(...all.sizes) > 250000);
  assert.match(fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), /new EventSource\('\/api\/stream\?rows=1'\)/);
});

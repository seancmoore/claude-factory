// The Shipping Dock has a job: whatever leaves the building is worked there (sim.js shipsOut and stationOf), in the panels
// as on the floor, and every demo ships something. The floor guarantees are held in sim.test.js and sim-r5.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildTimeline } = require('../server/demo');
const { Normalizer } = require('../server/normalize');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const loadSim = () => import('data:text/javascript;base64,' + Buffer.from(read('public/sim.js')).toString('base64'));

test('commands that ship go to the dock, commands that only read or mention it do not', async () => {
  const { shipsOut, stationOf } = await loadSim();
  const yes = ['git push', 'git push -u origin main', 'git -C "/a b" push origin x', 'cd app && git push', 'git add -A; git commit -m "x"; git push', 'gh pr create --title "a"',
    'gh pr merge 12', 'gh release create v1', 'npm publish', 'npm run deploy', 'npx firebase deploy --only hosting', 'vercel --prod', 'docker push me/app', 'TOKEN=1 git push', 'scp a.zip host:/srv', 'rsync -a dist/ me@host:/srv'];
  const no = ['git status', 'grep "git push" notes.md', 'echo git push', 'git stash push -m wip', 'git push --dry-run', 'git log --grep push', 'npm run build', 'npm test', 'docker build .', 'rsync -a a/ b/', 'gh pr view 12', '', undefined];
  for (const command of yes) for (const name of ['Bash', 'PowerShell']) assert.ok(shipsOut(name, { command }), `${name}: ${command}`);
  for (const command of no) assert.ok(!shipsOut('Bash', { command }), `${command}`);
  assert.equal(stationOf({ name: 'Bash', input: { command: 'git push' }, station: 'engine' }), 'dock');
  assert.equal(stationOf({ name: 'Bash', input: { command: 'npm run build' }, station: 'engine' }), 'engine');
});

test('sending, publishing and handing over go to the dock, reading a connector does not', async () => {
  const { shipsOut, stationOf } = await loadSim();
  for (const n of ['SendUserFile', 'SendMessage', 'PushNotification', 'Artifact', 'mcp__slack__send_message', 'mcp__mail__sendEmail', 'mcp__github__create_pull_request', 'mcp__github__add_issue_comment', 'mcp__site__publish_files']) assert.ok(shipsOut(n, {}), n);
  for (const n of ['Read', 'Edit', 'Skill', 'WebFetch', 'mcp__github__get_issue', 'mcp__sentry__list_events', 'mcp__forum__get_post', 'mcp__drive__list_shared_drives', 'mcp__drive__create_file', 'mcp__slack__search_messages', '', undefined]) assert.ok(!shipsOut(n, {}), String(n));
  assert.equal(stationOf({ name: 'mcp__github__get_issue', station: 'switchboard' }), 'switchboard');
  assert.equal(stationOf({ name: 'Odd', station: 'nowhere' }), 'switchboard');
});

test('the panels and the floor agree on where it happened, for live events and for shifts recorded before', async () => {
  const { stationOf } = await loadSim();
  const APP = read('public/app.js');
  const src = APP.match(/function placeEvent[\s\S]*?\n/)[0];
  const place = new Function('stationOf', `${src}; return placeEvent;`)(stationOf);
  assert.equal(place({ kind: 'worker.tool', name: 'Bash', input: { command: 'git push' }, station: 'engine' }).station, 'dock');
  assert.equal(place({ kind: 'worker.tool', name: 'Bash', input: { command: 'ls' }, station: 'engine' }).station, 'archive');
  assert.equal(place({ kind: 'job.status', status: 'waiting' }).station, undefined);
  assert.match(APP, /function takeEvent\(ev\) \{ return placeEvent\(tidyEvent\(ev\)\); \}/);
  assert.match(APP, /tr\.events = events\.map\(takeEvent\);/);
});

test('handing over files reads as words, not as the tool\'s name', () => {
  const APP = read('public/app.js');
  const src = ['plural', 'tidySummary', 'tidyEvent', 'handOver'].map((n) => APP.match(new RegExp(`function ${n}\\([^\\n]*(?:}\\n|\\n[\\s\\S]*?\\n}\\n)`))[0]).join('');
  const tidy = new Function(`${src}; return tidyEvent;`)();
  const say = (input) => tidy({ kind: 'worker.tool', summary: 'SendUserFile', input }).summary;
  assert.equal(say({ file_path: 'reports/latency.html' }), 'Handing over latency.html');
  assert.equal(say({ files: ['a\\b\\guide.md', 'c.md'] }), 'Handing over guide.md');
  assert.equal(say({}), 'Handing over the files');
  assert.equal(tidy({ kind: 'worker.tool', summary: 'Updating plan (1 items)' }).summary, 'Updating plan (1 item)');
});

test('a worker carries the parcel to the dock, works there, and it leaves with the truck', async () => {
  const { FloorSim, SLOTS, OVERFLOW } = await loadSim();
  assert.equal(SLOTS.dock.length, 1);
  assert.equal(OVERFLOW.dock.length, 0);
  const sim = new FloorSim({ now: () => 0 });
  sim.spawn({ id: 'a', name: 'a', color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'Ship it' });
  const step = (s) => { for (let t = 0; t < s; t += 0.05) sim.update(0.05); };
  step(14);
  const w = sim.workers.get('a'), crates = sim.truck.crates;
  sim.tool('a', { toolId: 't', name: 'Bash', input: { command: 'git push' }, station: 'engine', summary: '$ git push' });
  step(1);
  assert.equal(w.carry, 'package');
  step(7);
  assert.equal(w.spot.room, 'dock');
  assert.equal(w.state, 'work');
  assert.equal(w.carry, null, 'it is on the conveyor now');
  sim.toolResult('a', 't', false);
  step(1.5);
  assert.equal(sim.truck.crates, crates + 1);
});

test('every demo that builds something ships it: five times in the rush hour', async () => {
  const { stationOf } = await loadSim();
  const ships = (prompt) => {
    const n = new Normalizer();
    let k = 0;
    for (const { raw } of buildTimeline(prompt, 1).timeline) for (const ev of n.feed(raw)) if (ev.kind === 'worker.tool' && stationOf(ev) === 'dock') k++;
    return k;
  };
  assert.equal(ships('rush hour'), 5);
  assert.ok(ships('') >= 1, 'the default demo');
  assert.ok(ships('audit the page') >= 1);
});

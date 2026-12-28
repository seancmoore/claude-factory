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

test('the parcel waits for the result, rides to the truck, and the label says what left', async () => {
  const { FloorSim, BELT, shipping, parcelAt, parcelsSeen } = await loadSim();
  const sim = new FloorSim({ now: () => 0 });
  const step = (s) => { for (let t = 0; t < s; t += 0.05) sim.update(0.05); };
  const push = (id, name = 'Bash') => { sim.tool('a', { toolId: id, name, input: { command: 'git push' }, summary: 's' }); step(1); while (sim.parcels.length === 0) step(0.05); };
  sim.spawn({ id: 'a', name: 'a', color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'Ship it' });
  step(14);
  push('t');
  step(3);
  assert.equal(sim.parcels[0].state, 'wait');
  assert.equal(shipping(sim.parcels), null, 'no lamp and no label before the tool has succeeded');
  sim.toolResult('a', 't', false);
  let x = 0, words = null;
  for (let t = 0; t < 8; t += 0.05) {
    sim.update(0.05);
    const p = shipping(sim.parcels);
    if (!p) continue;
    const at = parcelAt(p);
    words = p.words;
    assert.ok(at.x >= x && at.x >= BELT.x && at.h >= 0.3, 'only onward, never under the rollers or the truck bed');
    x = at.x;
  }
  assert.equal(words, 'Pushed');
  assert.ok(x >= BELT.truckX, 'it ends in the truck');
  assert.deepEqual([sim.loaded, sim.truck.crates, sim.parcels.length], [1, 1, 0], 'and then nothing is left that moves');

  push('bad', 'SendMessage');
  sim.toolResult('a', 'bad', true);
  for (let t = 0; t < 3; t += 0.05) { sim.update(0.05); assert.equal(shipping(sim.parcels), null, 'what failed is not said to have left'); }
  assert.deepEqual([sim.loaded, sim.parcels.length], [1, 0]);

  sim.parcels = [1, 2, 3, 4, 5].map((id) => ({ id, state: 'next', t: 0, words: 'Pushed' }));
  let most = 0;
  for (let t = 0; t < 30; t += 0.05) { sim.update(0.05); most = Math.max(most, parcelsSeen(sim.parcels).length); }
  assert.ok(most > 1 && most <= 3, `${most} drawn at once`);
  assert.deepEqual([sim.loaded, sim.parcels.length], [6, 0]);
});

test('the label names every kind of shipment in plain words', async () => {
  const { shipWords } = await loadSim();
  const sh = (command) => shipWords('Bash', { command });
  assert.deepEqual(['git add -A; git push', 'gh pr create --title "a"', 'gh pr merge 12', 'npm publish', 'npx firebase deploy --only hosting', 'vercel --prod', 'scp a.zip host:/srv'].map(sh),
    ['Pushed', 'Pull request sent', 'Pull request merged', 'Package published', 'Deployed', 'Deployed', 'Files uploaded']);
  assert.deepEqual(['SendMessage', 'SendUserFile', 'mcp__slack__send_message', 'mcp__github__create_pull_request', 'mcp__github__add_issue_comment', 'Odd'].map((n) => shipWords(n, {})),
    ['Message sent', 'File handed over', 'Message sent', 'Pull request sent', 'Comment sent', 'Sent']);
});

test('jumping through a recording leaves no parcel on its way, only what is in the truck', async () => {
  const { FloorSim } = await loadSim();
  const sim = new FloorSim({ now: () => 0 });
  sim.parcels = [{ id: 't', state: 'ride', t: 1, words: 'Pushed' }];
  sim.truck.crates = 2;
  sim.settle();
  assert.deepEqual([sim.parcels.length, sim.loaded], [0, 2]);
});

test('a part of the floor that is hidden while the moving parts are joined keeps a rest pose (the truck\'s crates)', () => {
  const src = read('public/stations.js').match(/function skinNodes[\s\S]*?\n}\n/)[0];
  assert.match(src, /rest\.push\(m\.matrixWorld\.clone\(\)\.invert\(\)\)/);
  assert.match(src, /new THREE\.Skeleton\(bones, rest\)/);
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

// A shell command is worked in the room that does that job (sim.js shellRoom, stationOf): looking in the Archive, writing
// at Assembly, fetching in the Radio Room, testing and trying out in the Test Lab; the Engine Room runs everything else.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const loadSim = () => import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(__dirname, '..', 'public', 'sim.js'), 'utf8')).toString('base64'));

const CASES = {
  archive: ['ls -la', 'cd "/c/a b" && ls | head -5', 'cat a.md; echo ---; sed -n 1,20p b.md', 'grep -rn "npm test" src | wc -l', 'git status --short && git log --oneline | head', 'git -C /c/x diff --stat',
    'n=$(grep -n "x" a.js | cut -d: -f1); sed -n "${n}p" a.js', 'find . -name "*.js" 2>/dev/null | sort', 'for f in a b; do cat $f; done', 'Get-Content a.txt | Select-Object -First 5', 'cat a.txt 2>&1 | tail -3'],
  workbench: ['cat > a.py <<\'EOF\'\nimport os\nos.system("npm test")\nEOF', 'mkdir -p out && cp a b', 'sed -i "s/a/b/" x.js', 'echo hi > note.txt', 'mv a b && ls',
    'python - <<\'E\'\ns=open("a.js").read()\nopen("a.js","w").write(s)\nE', 'node -e "require(\'fs\').writeFileSync(\'a\',\'b\')"', 'Set-Content a.txt "x"'],
  antenna: ['curl -s https://example.com/a.json | head', 'cd /tmp && wget https://example.com/x.zip', 'for u in a b; do curl -sL "https://example.com/$u" -o $u; done', 'Invoke-WebRequest https://example.com'],
  planning: ['npm test', 'npm run lint', 'cd app && npx vitest run', 'node --test', 'node --check a.js', 'pytest -q | tail -5', 'python -m pytest', 'cargo test', 'npx tsc --noEmit',
    'node -e "console.log(1)"', 'python - <<\'E\'\nprint(1)\nE', 'cat a.json | python -c "import json,sys; print(len(json.load(sys.stdin)))"', 'npm test > log.txt; tail log.txt'],
  engine: ['npm run build', 'npm install', 'node server/index.js', 'python build.py --all', 'git commit -m "x"', 'docker compose up -d', 'make', 'curl -s http://127.0.0.1:8080/api', 'sleep 5', 'some-odd-tool --x', 'echo "npm test"'],
  dock: ['git push', 'npm test && git push'],
};

test('each kind of shell command has its room', async () => {
  const { stationOf } = await loadSim();
  for (const [room, list] of Object.entries(CASES)) for (const command of list) assert.equal(stationOf({ name: 'Bash', input: { command }, station: 'engine' }), room, command);
});

test('only shell commands move, and a command that is missing or odd stays in the Engine Room', async () => {
  const { stationOf } = await loadSim();
  assert.equal(stationOf({ name: 'TaskStop', input: {}, station: 'engine' }), 'engine');
  for (const input of [undefined, null, {}, { command: '' }, { command: 42 }, { command: '((((' }, { command: "'" }]) assert.equal(stationOf({ name: 'Bash', input, station: 'engine' }), 'engine');
  assert.equal(stationOf({ name: 'TodoWrite', input: {}, station: 'planning' }), 'planning');
  assert.equal(stationOf({ name: 'Edit', input: {}, station: 'workbench' }), 'workbench');
});

test('a very long command is judged quickly', async () => {
  const { stationOf } = await loadSim();
  const long = ['a '.repeat(50000), '"'.repeat(50001), '<<E\n'.repeat(5000), 'x=$('.repeat(20000), 'cat ' + '>'.repeat(50000), 'sed ' + '-x '.repeat(20000)];
  for (const command of long) { const t = process.hrtime.bigint(); stationOf({ name: 'Bash', input: { command }, station: 'engine' }); const ms = Number(process.hrtime.bigint() - t) / 1e6; assert.ok(ms < 1500, `${command.slice(0, 12)} took ${ms.toFixed(0)} ms`); }
});

test('results from the Test Lab go up on its boards, passed or failed, newest kept', async () => {
  const { FloorSim, MARKS_MAX } = await loadSim();
  const sim = new FloorSim({ now: () => 0 });
  sim.spawn({ id: 'a', name: 'a', color: '#f28ba8', morph: 'pink', type: 'general-purpose', description: 'Check it' });
  const step = (s) => { for (let t = 0; t < s; t += 0.05) sim.update(0.05); };
  step(14);
  assert.deepEqual(sim.marks, []);
  const run = (id, command, failed) => { sim.tool('a', { toolId: id, name: 'Bash', input: { command }, station: 'engine', summary: '$ ' + command }); step(6); sim.toolResult('a', id, failed); step(1.5); };
  run('t1', 'npm test', false);
  assert.equal(sim.workers.get('a').spot.room, 'planning');
  run('t2', 'npm test', true);
  run('t3', 'npm run build', true);
  assert.deepEqual(sim.marks, [true, false], 'a failed build is not a test result');
  for (let i = 0; i < 20; i++) sim.pinResult(true);
  assert.equal(sim.marks.length, MARKS_MAX);
  assert.equal(sim.stickies, MARKS_MAX);
  sim.reset();
  assert.deepEqual(sim.marks, []);
});

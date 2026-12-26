'use strict';
// index.html asks for every module at once. A module missing from its lists is found late, one inside the other; one that
// is no longer imported would be loaded for nothing. So the lists must be exactly what the pages import.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PUB = path.join(__dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8').replace(/\r\n/g, '\n');
const HTML = read('index.html');

function graph(root, dynamic) {
  const seen = new Set(), queue = [root];
  while (queue.length) {
    const f = queue.shift();
    if (seen.has(f)) continue;
    seen.add(f);
    const src = read(f), found = [...src.matchAll(/^(?:(?:import|export)\b[^;'"]*\bfrom |import |[^\n;'"]*\} from )'(\.[^']+)'/gm)];
    if (dynamic) found.push(...src.matchAll(/\bimport\('(\.[^']+)'\)/g));
    for (const m of found) queue.push(path.posix.join(path.posix.dirname(f), m[1]));
  }
  return seen;
}

test('index.html preloads exactly the modules app.js imports, and the rest of the 3D floor only off the Blueprint', () => {
  const app = graph('app.js', false), floor = graph('scene3d.js', true);
  assert.ok(app.has('vendor/three.core.js') && floor.has('city.js') && floor.has('vendor/addons/loaders/GLTFLoader.js'), 'the import lines are read');
  const links = [...HTML.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  assert.deepEqual(links.sort(), [...app].filter((f) => f !== 'app.js').sort());
  const script = HTML.match(/if \(!document\.documentElement\.classList\.contains\('boot-2d'\)\) \{([\s\S]*?)<\/script>/)[1];
  const list = script.match(/`([^`]+)`/)[1].trim().split(/\s+/).map((f) => f + '.js');
  assert.deepEqual(list.sort(), [...floor].filter((f) => !app.has(f)).sort());
});

test('the preloaded models are the ones the floor waits for before it is built', () => {
  assert.match(HTML, /\['interior', 'stations'\]/);
  for (const [f, m] of [['interior.js', 'interior'], ['stations.js', 'stations']]) assert.ok(read(f).includes(`assets/models/${m}.glb'`));
});

// Polish round 7 render rules that can be checked without a browser: pure helpers are cut out of scene3d.js, the rest is
// checked in source.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8').replace(/\r\n/g, '\n');
const SRC = read('scene3d.js'), POST = read('post.js'), SIM = read('sim.js');
const [, HOME_BACK, SPOT_BUSY] = SRC.match(/const HOME_BACK = ([\d.]+), SPOT_BUSY = ([\d.]+)/).map(Number);
const fn = SRC.match(/function pickSpot\(n, fits, soft, cur, homeFor\) \{[\s\S]*?\n\}/)[0];
const pickSpot = new Function('HOME_BACK', 'SPOT_BUSY', `${fn}; return pickSpot;`)(HOME_BACK, SPOT_BUSY);
const method = (name) => SRC.match(new RegExp(`\\n  ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n`))[0];
const none = () => 0;

test('room label places: home when free, else the first free place, else nowhere', () => {
  assert.equal(pickSpot(5, () => true, none, -1, 0), 0);
  assert.equal(pickSpot(5, (i) => i > 1, none, -1, 0), 2);
  assert.equal(pickSpot(5, () => false, none, 3, 0), -1);
});

test('room label places: it stays put while it fits and goes home once home has been clear for a while', () => {
  assert.equal(pickSpot(5, () => true, none, 3, HOME_BACK - 0.1), 3, 'home only just clear');
  assert.equal(pickSpot(5, () => true, none, 3, HOME_BACK), 0);
  assert.equal(pickSpot(5, (i) => i !== 3, none, 3, 0), 0, 'someone walks into its place');
});

test('room label places: a place someone is about to walk through loses to a clear one further down', () => {
  const soft = (i) => (i === 0 ? 1 : 0);
  assert.equal(pickSpot(5, () => true, soft, -1, 0), 1);
  assert.equal(pickSpot(5, (i) => i === 0, soft, -1, 0), 0, 'but beats having no label');
  assert.equal(pickSpot(20, (i) => i === 0 || i > SPOT_BUSY, soft, -1, 0), 0, 'and beats one much further down');
});

test('heads are taken places before any chip is placed, the Foreman\'s and the Secretary\'s too', () => {
  const lay = method('layoutOverlay');
  const heads = lay.indexOf('of this.ovBodies'), chips = lay.indexOf('for (const it of items)');
  assert.ok(heads > 0 && heads < chips);
  const ov = method('renderOverlay');
  assert.match(ov, /takeHead\(this\.deskParts, 'secretary'\)/);
  assert.match(ov, /takeHead\(this\.foremanParts, 'foreman'\)/);
  assert.match(ov, /takeHead\(v\.parts, w\.id\)/);
});

test('softWalk reads the planned walk at the sim\'s own sample step', () => {
  assert.equal(SRC.match(/WALK_TICK = ([\d.]+)/)[1], SIM.match(/const TICK = ([\d.]+)/)[1]);
});

test('floor shadow frame: nothing of the near town casts into it', () => {
  const m = method('setShadowFrame');
  for (const k of ['nearBlocks', 'nearRoofs', 'parked', 'blocks']) assert.ok(m.includes(`cast(this.city.${k})`), k);
});

test('what the first hires draw through is built with the floor, so the background compile links it', () => {
  const c = SRC.match(/\n  \*build\(\) \{[\s\S]*?\n  \}\n/)[0];
  assert.ok(c.indexOf('this.buildFrontDeskClerk()') < c.indexOf('this.warmCrew()'));
  const w = method('warmCrew');
  for (const k of ['faceInst(m)', 'carryInst(', 'P.beam', 'cardFlyers']) assert.ok(w.includes(k), k);
  assert.match(method('warmDraw'), /isReady/, 'never drawn before it is linked');
});

test('night grade: contrast eases into black instead of cutting to it, and joins smoothly at the pivot', () => {
  assert.match(POST, /lo = uPivot \* pow\(max\(c\.rgb, vec3\(0\.0\)\) \/ uPivot, vec3\(uContrast\)\)/);
  const p = 0.45, k = 1.38, lo = (x) => p * (x / p) ** k, hi = (x) => (x - p) * k + p;
  assert.ok(Math.abs(lo(p) - hi(p)) < 1e-9);
  assert.ok(Math.abs((lo(p) - lo(p - 1e-4)) / 1e-4 - k) < 1e-2, 'same slope');
  assert.ok(lo(0.1) > 0.04 && hi(0.1) < 0);
});

test('a group chip may touch the hats it stands for, and the selected worker always keeps a name', () => {
  const tags = method('placeTags');
  assert.match(tags, /quick: true, own: ids,/, 'the fold owns every head in its group');
  assert.match(tags, /force: t\.sel, must: t\.sel/);
  const lay = method('layoutOverlay');
  assert.match(lay, /own === p\.own \|\| \(own\.has && own\.has\(p\.own\)\)/);
  assert.match(lay, /if \(oi < 0 && it\.must\) oi = 0;/);
});

test('name pill places: the head first, and never further aside than half the pill', () => {
  const OFF_TAG = [[0, 0]];
  const spots = new Function('OFF_TAG', `return ({${method('tagSpots')}}).tagSpots;`)(OFF_TAG);
  const el = {}, a = spots(el, 60);
  assert.deepEqual(a[0], [0, 0]);
  for (const [dx, dy] of a) assert.ok(Math.abs(dx) < 30 && dy <= 0 && dy >= -30, `${dx}, ${dy}`);
  assert.equal(spots(el, 60), a, 'the same list from frame to frame, so a pill keeps its place');
  assert.notEqual(spots(el, 70), a);
  assert.equal(spots(el, 70, 64.4).filter(([, dy]) => dy === 64).length, 3, 'three places under the feet');
});

test('an opened building leaves no dither dots: the wall cut ends a full band under the slab', () => {
  const m = read('shell.js').match(/g\.top \+ ([\d.]+) - \(g\.top \+ ([\d.]+)\) \* smooth\(0\.05, ([\d.]+), open\)/).slice(1).map(Number);
  const cut = m[0] - m[1]; // at open = 1, metres above the slab
  assert.ok((cut + 0.1) / 0.45 + 0.5 <= 0, 'nothing drawn down to 10 cm under the slab');
  assert.ok(m[2] < 1);
});

test('blueprint: tags and bubbles keep off the staff, their nameplates and other people', () => {
  const S2 = read('scene2d.js');
  const cut = (name) => S2.match(new RegExp(`\\n  ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n`))[0];
  assert.match(cut('drawNameTags'), /concat\(this\.staffRects\(\)\)/);
  assert.match(cut('drawBubbles'), /!staff\.some\(\(r\) => hit\(rect, r, -2\)\) && !bodies\.some\(\(p\) => p\.id !== w\.id/);
});

test('finished cards stay readable and the log keeps one mask', () => {
  const css = read('panels.css');
  assert.match(css, /\.wcard\.done \{ opacity: 1; \}/);
  assert.equal((css.match(/#log[^{]*\{[^}]*mask-image/g) || []).length, 1);
});

test('a group chip without room gives the names back, and plates never cover people', () => {
  const tags = method('placeTags');
  assert.match(tags, /g\.length < FOLD_MIN/);
  assert.ok(tags.indexOf('t.folded = true') > tags.indexOf('OV_NOW - el.wantT > FOLD_TRY'), 'names go only once the chip may show');
  const S2 = read('scene2d.js');
  assert.ok(S2.indexOf('this.drawStationBadges(ctx);') < S2.indexOf('this.drawWorker(ctx, w);'));
  assert.doesNotMatch(S2, /drawPlates/);
});

test('Engine Room glyphs are always a real character', () => {
  assert.match(read('sim.js'), /GLYPHS\[\(Math\.random\(\) \* GLYPHS\.length\) \| 0\]/);
});

test('the full-screen effect shaders link with the first frame, not inside it', () => {
  assert.match(read('scene3d.js'), /Promise\.all\(\[this\.compileFor\(this\.firstSeen\(\)\), this\.post \? this\.post\.compileAsync\(\) : null\]\)/);
  assert.match(read('fx.js'), /this\.points\.userData\.linkEarly = true;/);
  assert.match(read('scene3d.js'), /o\.userData\.linkEarly && !o\.visible/, 'the hidden particle pools too');
  assert.match(read('scene3d.js'), /r\.info\.programs\.every\(\(p\) => !p\.isReady \|\| p\.isReady\(\)\)/, 'the sky light waits for an empty build queue');
  const post = read('post.js'), body = post.match(/\n  compileAsync\(\) \{[\s\S]*?\n  \}\r?\n/)[0];
  for (const m of ['gtaoMaterial', 'pdMaterial', 'b.bright', 'b.down', 'b.up', 'this.tiltH', 'this.tiltV', 'this.grade']) assert.ok(body.includes(m), m);
  assert.match(body, /finally \{ r\.setRenderTarget\(prev\); \}/);
  assert.match(body, /geo\.deleteAttribute\('normal'\)/, 'the same program as the real passes, not a twin');
});

test('a quality switch that rebuilds every shader links them first; a newer choice wins', async () => {
  const { inSlices } = await import('../public/slices.js');
  const src = ['changeTier', '\\*linkTier', '\\*compileParts'].map(method).join(',\n');
  const make = (enabled, linked = true) => {
    let free; const log = [];
    const programs = [{ isReady: () => true, getUniforms() { log.push('read'); }, getAttributes() {} }, { isReady: () => false, getUniforms() { log.push('read one that still links'); } }];
    const r = { info: { programs }, shadowMap: { enabled }, rt: 'old', getRenderTarget: () => r.rt, setRenderTarget(t) { r.rt = t; }, compileAsync() {}, compile(root) { const k = []; root.traverse((o) => k.push(o.name)); log.push(`link ${k} shadow ${r.shadowMap.enabled} for ${r.rt}`); } };
    const o = new Function('TIERS', 'THREE', 'LINK_MAX', 'setTimeout', 'inSlices', `return ({${src}});`)({ low: {}, balanced: { post: true, shadow: 1024 }, high: { post: true, shadow: 2048 } }, { Object3D: class {} }, 20, () => {}, inSlices);
    return Object.assign(o, { renderer: r, linked, log, post: enabled ? {} : null, firstSeen: () => ({ traverseVisible: (f) => 'abcde'.split('').forEach((name) => f({ name, material: {} })) }), skyTwin: () => ({ name: 'sky' }),
      makePost: () => ({ sceneRT: 'post', setTier() {}, compileAsync() { log.push('link post'); }, dispose() { log.push('dispose post'); } }), setupStill() {},
      programsIdle: () => new Promise((f) => { free = f; }), setTier(t, post) { log.push('set ' + t + (post ? ' with its post' : '')); r.shadowMap.enabled = t !== 'low'; this.post = t === 'low' ? null : post || {}; }, free: () => free() });
  };
  const tick = async () => { for (let i = 0; i < 20; i++) await new Promise((f) => setImmediate(f)); };
  let s = make(true);
  s.changeTier('low'); await tick();
  assert.deepEqual(s.log, ['link a,b,c,d shadow false for null', 'link e,sky shadow false for null'], 'the old tier keeps drawing; the sky is linked too');
  assert.equal(s.renderer.shadowMap.enabled, true); assert.equal(s.renderer.rt, 'old');
  s.free(); await tick();
  assert.deepEqual(s.log.slice(2), ['read', 'set low'], 'only once nothing is left in the queue');
  s = make(false); s.changeTier('high'); await tick(); s.free(); await tick();
  assert.deepEqual(s.log, ['link a,b,c,d shadow true for post', 'link e,sky shadow true for post', 'link post', 'read', 'set high with its post']);
  s = make(true); s.changeTier('high'); assert.deepEqual(s.log, ['set high'], 'same shaders: at once');
  s = make(true, false); s.changeTier('low'); assert.deepEqual(s.log, ['set low'], 'nothing drawn yet: at once');
  s = make(true, false); s.linkT0 = 5; s.changeTier('low'); assert.equal(s.linkT0, 0, 'and the first frame waits for the new shaders');
  s = make(false); s.changeTier('high'); await tick(); s.changeTier('low'); s.free(); await tick();
  assert.deepEqual(s.log.slice(3), ['set low', 'dispose post'], 'the earlier choice is dropped, and its post stack with it');
  s = make(false); for (const step of s.compileParts([{}, {}], { shadow: true, gone: () => true })) assert.fail('goes on: ' + step);
  assert.deepEqual(s.log, [], 'and links nothing more');
});

test('a change of quality does not paint the town again, and the sky has the shader three.js will ask for', () => {
  assert.ok(!method('setTier').includes('this.applyTheme'));
  assert.match(method('setTier'), /this\.tierLook\(\)/);
  assert.match(method('applyTheme'), /this\.tierLook\(\)/);
  // WebGLBackground in three.js: when one of these changes, skyTwin() has to follow
  const three = read('vendor/three.module.js'), at = three.indexOf("name: 'BackgroundMaterial'"), own = three.slice(at, at + 900), twin = method('skyTwin');
  assert.ok(at > 0);
  for (const k of ['depthTest: false', 'depthWrite: false', 'fog: false', "deleteAttribute\\( ?'normal' ?\\)", 'return this\\.uniforms\\.t2D\\.value', "name: 'BackgroundMaterial'"]) { assert.match(twin, new RegExp(k)); assert.match(own, new RegExp(k)); }
  assert.match(three.slice(at, at + 1500), /toneMapped = ColorManagement\.getTransfer\( background\.colorSpace \) !== SRGBTransfer/);
});

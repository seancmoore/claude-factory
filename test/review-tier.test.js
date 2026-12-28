'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(__dirname, '..', 'scripts', 'review-tier.mjs');
const flow = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.github', 'flow.json'), 'utf8'));
const load = () => import('../scripts/review-tier.mjs');
const file = (p, additions = 1, deletions = 0, more = {}) => ({ path: p, additions, deletions, ...more });

test('a glob: * stays in its folder, ** does not, and a dot is a dot', async () => {
  const { matches } = await load();
  for (const [glob, p] of [['server/**', 'server/a/b.js'], ['docs/**/*.md', 'docs/a.md'], ['docs/**/*.md', 'docs/x/y/a.md'], ['**/CLAUDE.md', 'CLAUDE.md'], ['release/*', 'release/v3.1.0']]) assert.ok(matches(glob, p), `${glob} ${p}`);
  for (const [glob, p] of [['server/**', 'my/server/a.js'], ['release/*', 'release/a/b'], ['package.json', 'packagexjson'], ['package.json', 'public/package.json'], ['**/CLAUDE.md', 'NOTCLAUDE.md'], ['bin/**', 'BIN/x']]) assert.ok(!matches(glob, p), `${glob} ${p}`);
  assert.ok(matches('bin/**', 'BIN/x', true));
});

test('each path gets its number, and the strictest file decides', async () => {
  const { tierFor } = await load();
  const reviews = (...files) => tierFor({ flow, files }).reviews;
  const expected = {
    'docs/NOTES.md': 0, 'docs/hero.jpg': 0,
    'docs/ART_BIBLE.md': 1, 'docs/CLAUDE.md': 1, 'CLAUDE.md': 1, 'README.md': 1, 'CONTRIBUTING.md': 1, 'public/app.js': 1, 'test/a.test.js': 1, 'server/index.js': 1,
    'docs/tool.js': 2, 'server/guard.js': 2, 'public/md.js': 2, 'public/MD.js': 2, 'bin/claude-factory.js': 2, 'scripts/x.mjs': 2, '.github/flow.json': 2, '.githooks/pre-push': 2, '.claude/settings.json': 2, 'public/.claude/settings.json': 2, 'package.json': 2,
    'LICENSE': 2, 'new-folder/x.js': 2, 'Server/index.js': 2,
  };
  for (const [p, n] of Object.entries(expected)) assert.equal(reviews(file(p)), n, p);
  assert.equal(reviews(file('docs/NOTES.md'), file('public/app.js')), 1);
  assert.equal(reviews(file('docs/NOTES.md'), file('public/app.js'), file('bin/x')), 2);
  assert.equal(reviews(), 2, 'an empty list is not a free pass');
});

test('server/ has one review up to 60 lines, all its files together', async () => {
  const { tierFor } = await load();
  assert.equal(tierFor({ flow, files: [file('server/a.js', 30, 10), file('server/b.js', 20), file('public/app.js', 200)] }).reviews, 1);
  const over = tierFor({ flow, files: [file('server/a.js', 30, 10), file('server/b.js', 21)] });
  assert.equal(over.reviews, 2);
  assert.match(over.reasons.join(), /61 lines in server/);
});

test('a renamed file counts under both names', async () => {
  const { tierFor } = await load();
  const moved = (previousPath, p) => tierFor({ flow, files: [file(p, 0, 0, { previousPath })] });
  assert.equal(moved('bin/x.js', 'public/x.js').reviews, 2);
  assert.equal(moved('public/x.js', 'bin/x.js').reviews, 2);
  assert.equal(moved('public/x.js', 'public/y.js').reviews, 1);
  assert.match(moved('test/a.test.js', 'public/a.js').reasons.join(), /moved out of the tests: test\/a\.test\.js/);
});

test('a PR that removes more test lines than it adds gets two', async () => {
  const { tierFor } = await load();
  assert.equal(tierFor({ flow, files: [file('test/a.test.js', 5, 5)] }).reviews, 1);
  const less = tierFor({ flow, files: [file('test/a.test.js', 5, 1), file('test/b.test.js', 0, 5)] });
  assert.equal(less.reviews, 2);
  assert.match(less.reasons.join(), /\(6\) than it adds \(5\)/);
});

test('over 400 lines is refused; docs and third-party files do not count', async () => {
  const { tierFor } = await load();
  const refuse = (...files) => tierFor({ flow, files }).refuse;
  assert.deepEqual(refuse(file('public/app.js', 300, 100), file('docs/NOTES.md', 900), file('public/vendor/three.core.js', 9000)), []);
  assert.match(refuse(file('public/app.js', 300, 101)).join(), /401 changed lines, the limit is 400/);
  assert.equal(refuse(file('public/app.js', 401, 0, { previousPath: 'docs/a.md' })).length, 1, 'both names must be free');
});

test('a fork always gets two and may not touch what runs on the maintainer side', async () => {
  const { tierFor } = await load();
  const fork = (...files) => tierFor({ flow, files, fork: true });
  assert.deepEqual(fork(file('docs/NOTES.md')), { reviews: 2, refuse: [], reasons: ['from a fork'] });
  for (const p of ['.github/workflows/ci.yml', '.GitHub/x', 'scripts/x', '.claude/settings.json', 'package.json']) assert.match(fork(file(p)).refuse.join(), /a fork may not change/, p);
  assert.equal(fork(file('public/x', 0, 0, { previousPath: 'scripts/x' })).refuse.length, 1);
  assert.deepEqual(tierFor({ flow, files: [file('scripts/x')] }).refuse, []);
});

test('the PR text can raise the number, never lower it', async () => {
  const { tierFor, askedForIn } = await load();
  assert.equal(tierFor({ flow, files: [file('docs/a.md')], askedFor: 2 }).reviews, 2);
  assert.equal(tierFor({ flow, files: [file('bin/x')], askedFor: 1 }).reviews, 2);
  assert.equal(askedForIn('Why\n\nReviews: 2\r\nReviews: 0'), 2);
  assert.equal(askedForIn('**Reviews:** 2'), 2);
  for (const none of [null, '', 'I had Reviews: 2 before', 'Reviews: 20', 'Reviews: 0']) assert.equal(askedForIn(none), 0, String(none));
});

test('a release needs none, if only the version line changes', async () => {
  const { tierFor } = await load();
  const patch = '@@ -1,4 +1,4 @@\n {\n-  "version": "3.0.0",\n+  "version": "3.1.0",\n   "x": 1';
  const release = (more, input) => tierFor({ flow, branch: 'release/v3.1.0', files: [file('package.json', 1, 1, { patch, ...more })], ...input }).reviews;
  assert.equal(release(), 0);
  assert.equal(release({}, { branch: 'feat/x' }), 2);
  assert.equal(release({}, { fork: true }), 2);
  assert.equal(release({ patch: patch.replace('"3.1.0",', '"3.1.0", "bin": "x",') }), 2);
  assert.equal(release({ patch: undefined }), 2);
});

test('a real PR: rules from the base branch, every page of files, nothing written', async () => {
  const { tierOfPull } = await load();
  const calls = [];
  const gh = (pull, rules) => (args) => {
    calls.push(args.join(' '));
    if (args.some((a) => a.includes('/files'))) return '{"path":"docs/a.md","additions":1,"deletions":0}\n{"path":"docs/b.md","additions":1,"deletions":0}\n';
    if (!args.some((a) => a.includes('/contents/'))) return JSON.stringify(pull);
    if (rules) return JSON.stringify(rules);
    throw Object.assign(new Error('gh'), { stderr: 'gh: Not Found (HTTP 404)' });
  };
  const pull = { body: '', changed_files: 2, base: { ref: 'main', repo: { full_name: 'a/b' } }, head: { ref: 'feat/x', repo: { full_name: 'a/b' } } };
  assert.equal(tierOfPull(7, gh(pull, flow)).reviews, 0);
  assert.ok(calls.some((c) => c.includes('flow.json?ref=main')) && calls.some((c) => c.includes('--paginate')));
  assert.ok(calls.every((c) => !/ (-X|--method|-f|-F|--input)/.test(c)));
  assert.match(tierOfPull(7, gh(pull)).reasons.join(), /no \.github\/flow\.json/);
  assert.equal(tierOfPull(7, gh({ ...pull, head: { ref: 'x', repo: null } }, flow)).reviews, 2, 'a deleted fork is a fork');
  const cut = tierOfPull(7, gh({ ...pull, changed_files: 3001 }, flow));
  assert.deepEqual([cut.reviews, cut.refuse.length], [2, 1]);
  assert.equal(spawnSync(process.execPath, [script, '--help']).status, 2);
});

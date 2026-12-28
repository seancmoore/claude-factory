'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const flow = require('../.github/flow.json');

const scripts = path.join(__dirname, '..', 'scripts');
let run, realGh, blobHash, firstFailure;
test.before(async () => { ({ run, realGh, blobHash, firstFailure } = await import('../scripts/merge-pr.mjs')); });

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
let minute = 0;
const time = () => new Date(Date.UTC(2026, 0, 1, 0, minute++)).toISOString();
const raw = (body, login = 'crew', edited = false, created_at = time()) => ({ user: login && { login }, body, created_at, updated_at: edited ? 'later' : created_at, html_url: 'https://example.test/c' });
const verdict = (reviewer, word = 'APPROVE', sha = HEAD) => `Reviewer: ${reviewer}\nCommit: ${sha}\nVERDICT: ${word}`;
const both = () => [raw(verdict('pr-reviewer')), raw(verdict('code-reviewer'))];
const check = (over) => ({ __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: 'https://example.test/actions/runs/1/job/19', ...over });
const running = { statusCheckRollup: [check({ status: 'QUEUED', conclusion: '' })] };
const http = (code) => Object.assign(new Error('gh failed'), { stderr: `gh: no (HTTP ${code})\n` });
const ownFiles = () => fs.readdirSync(scripts).map((name) => ({ name, sha: blobHash(fs.readFileSync(path.join(scripts, name))) }));

/** A pretend GitHub. views: the pull request on each reading, the last one stays. late: comments after the first reading. broken: part of a call that fails. */
function hub({ views = [{}], comments = both(), late = [], files = ['bin/x'], base = flow, own = ownFiles(), roles = { crew: 'admin' }, merge, after = { state: 'MERGED', mergeCommit: { oid: 'c'.repeat(40) } }, broken, blocked = 0, log = '', tierHead = HEAD } = {}) {
  const calls = [], lines = [], naps = [];
  let looks = 0, clock = 0;
  const gh = (args) => {
    const line = args.join(' ');
    calls.push(line);
    if (broken && line.includes(broken)) throw http(502);
    if (line.includes('/claude-factory/contents/scripts')) { if (!own) throw http(404); return JSON.stringify(own); }
    if (line.includes('/contents/.github/flow.json?ref=main')) { if (!base) throw http(404); return JSON.stringify(base); }
    if (line.startsWith('repo view')) return '{"defaultBranchRef":{"name":"main"}}';
    if (line.startsWith('pr view 34 --json mergeStateStatus')) return JSON.stringify({ mergeStateStatus: blocked-- > 0 ? 'BLOCKED' : 'CLEAN' });
    if (line.startsWith('pr view 34 --json state,mergeCommit')) return JSON.stringify(after);
    if (line.startsWith('pr view 34 ')) {
      return JSON.stringify({ state: 'OPEN', isDraft: false, isCrossRepository: false, baseRefName: 'main', headRefOid: HEAD, mergeable: 'MERGEABLE', body: 'Closes #12', additions: 1, deletions: 0, statusCheckRollup: [check()], ...views[Math.min(looks++, views.length - 1)] });
    }
    if (line.includes('/files?')) return files.map((f) => JSON.stringify({ path: f, additions: 1, deletions: 0 })).join('\n');
    if (/pulls\/34$/.test(line)) return JSON.stringify({ base: { ref: 'main', repo: { full_name: 'crew/app' } }, head: { ref: 'feat/x', sha: tierHead, repo: { full_name: 'crew/app' } }, changed_files: files.length, body: '' });
    if (line.includes('/issues/34/comments')) { const all = [...comments, ...(looks > 1 ? late : [])]; return JSON.stringify([all.slice(0, 100), all.slice(100)]); }
    const who = line.match(/collaborators\/(.+)\/permission/)?.[1];
    if (who) { if (!roles[who]) throw http(404); return JSON.stringify({ permission: roles[who] }); }
    if (line.includes('/jobs/19/logs')) return log;
    if (line.includes(`-X POST repos/{owner}/{repo}/statuses/${HEAD} `)) return '';
    if (line.startsWith('pr merge')) { if (merge) throw merge; return ''; }
    throw new Error(`unexpected: gh ${line}`);
  };
  const sleep = async (s) => { naps.push(s); clock += s * 1000; };
  return { calls, lines, naps, go: (...argv) => run(argv, { gh, sleep, now: () => clock, log: (l) => lines.push(l) }), text: () => lines.join('\n'),
    /** What was changed on GitHub, in order. */
    writes: () => calls.filter((c) => /POST|^pr merge/.test(c)).map((c) => c.match(/state=(\w+) -f context=gate /)?.[1] ?? c),
  };
}
const MERGE = `pr merge 34 --squash --match-head-commit ${HEAD}`;
const expect = async (github, code, writes, pattern = /./, ...argv) => {
  const h = hub(github);
  assert.equal(await h.go('34', ...argv), code, h.text());
  assert.deepEqual(h.writes(), writes, h.text());
  assert.match(h.text(), pattern);
  return h;
};

test('it sets the status, then squashes exactly the commit that was judged', async () => {
  assert.equal((await expect({}, 0, ['success', MERGE], /^Merged #34 as ccccccc\.$/)).lines.length, 1);
  assert.deepEqual((await expect({ blocked: 2 }, 0, ['success', MERGE])).naps, [2, 2]); // GitHub has to see the status first
  await expect({ files: ['public/a.js'], comments: [raw(verdict('pr-reviewer'))] }, 0, ['success', MERGE]);
  await expect({ files: ['docs/a.md'], comments: [] }, 0, ['success', MERGE]);
  await expect({ base: null }, 0, ['success', MERGE]);
  await expect({ views: [{ mergeable: 'UNKNOWN' }, {}] }, 0, ['success', MERGE]);
});

test('--check and --wait change nothing at all', async () => {
  await expect({}, 0, [], /^Would merge: #34 at aaaaaaa, reviews needed: 2 \(always two: bin\/x\)$/, '--check');
  await expect({ comments: [] }, 1, [], /^Refused.*\n- No verdict from pr-reviewer\.\n- No verdict from code-reviewer\.$/, '--check');
  await expect({ views: [{ isCrossRepository: true }] }, 0, [], /Would pass, and the maintainer/, '--check');
  await expect({}, 0, [], /^Green: #34 at aaaaaaa$/, '--wait');
  await expect({ views: [{ statusCheckRollup: [check({ conclusion: 'FAILURE' })] }] }, 1, [], /^Red/, '--wait');
});

test('a real refusal sets the status to failure, what is not finished does not', async () => {
  const [one, two] = both();
  const refused = [{ comments: [] }, { views: [{ statusCheckRollup: [] }] },
    { comments: [raw(one.body, 'crew', true), two] }, { base: { ...flow, base: 'develop' } }, { files: ['public/a.js'], comments: [two] },
    { views: [{ ...running, isDraft: true }] }, { comments: [one, two, ...Array.from({ length: 100 }, () => raw('hm')), raw(verdict('code-reviewer', 'CHANGES'))] }, // the last one is on page 2
    { files: ['bin/x', 'bin/y'], base: { ...flow, maxLines: 1 } },
  ];
  for (const github of refused) await expect(github, 1, ['failure'], /^Refused: #34/);
  for (const views of [[running], [{ mergeable: 'UNKNOWN' }]]) await expect({ views }, 2, [], /^Not finished yet/);
  await expect({ views: [{ state: 'MERGED' }] }, 1, [], /not open/);
  await expect({ comments: [], broken: 'POST' }, 1, ['failure'], /could not be set to failure/);
  await expect({ views: [{ statusCheckRollup: [check(), { __typename: 'StatusContext', context: 'gate', state: 'FAILURE' }] }] }, 0, ['success', MERGE]); // the refusal before
});

test('only accounts that can write to the repo approve or block', async () => {
  const [one, two] = both();
  const roles = { crew: 'write', reader: 'read', null: 'write', 'crew[bot]': 'write' }; // null: a deleted account
  for (const login of ['reader', 'gone', null, 'crew[bot]']) {
    await expect({ roles, comments: [raw(one.body, login), two] }, 1, ['failure'], /1 comment\(s\).*ignored[^]*No verdict from pr-reviewer/);
    await expect({ roles, comments: [one, two, raw(verdict('pr-reviewer', 'CHANGES'), login), raw('My verdict is no', login)] }, 0, ['success', MERGE], /2 comment\(s\)/);
  }
  await expect({ roles: { crew: 'read' } }, 1, ['failure'], /No verdict from pr-reviewer/);
});

test('a fork gets the status and the maintainer merges it; a note-only check is printed and does not refuse', async () => {
  for (const isCrossRepository of [true, undefined]) await expect({ views: [{ isCrossRepository }] }, 0, ['success'], /the maintainer merges this one\.$/);
  await expect({ views: [{ statusCheckRollup: [check(), check({ name: 'macos', workflowName: 'macOS', conclusion: 'CANCELLED' })] }] }, 0, ['success', MERGE], /^Note: macos: cancelled/);
});

test('GitHub cannot be read: nothing is merged', async () => {
  for (const broken of ['contents/scripts', 'flow.json', 'pr view', 'pulls/34', '/files', '/comments', '/permission']) await expect({ broken }, 1, [], /Could not read GitHub, so nothing was merged: gh: no \(HTTP 502\)$/);
  await expect({ broken: 'flow.json' }, 1, [], /Could not read/, '--wait');
  await expect({ broken: 'POST' }, 1, ['success', 'failure'], /nothing was merged/);
});

test('what changes between judging and merging stops the merge', async () => {
  await expect({ views: [{}, { headRefOid: OLD }] }, 1, [], /new commit/);
  await expect({ tierHead: OLD }, 1, ['failure'], /worked out for commit b{40}, not for the head/);
  await expect({ comments: both(), late: [raw(verdict('code-reviewer', 'CHANGES'))] }, 1, ['failure'], /code-reviewer asks for changes/);
  await expect({ views: [{}, running] }, 2, [], /not finished/);
});

test('a merge that fails turns the status back, and an unknown result is not called "not merged"', async () => {
  const [no, silent] = [new Error('Head branch was modified'), Object.assign(new Error('gh gave no answer'), { timedOut: true })];
  await expect({ merge: no, after: { state: 'OPEN' } }, 1, ['success', MERGE, 'failure'], /^Not merged, GitHub refused #34: Head branch was modified$/);
  for (const merge of [no, silent]) await expect({ merge }, 0, ['success', MERGE], /^Merged/); // it did go through
  for (const github of [{ after: { state: 'OPEN' } }, { after: { state: 'OPEN' }, merge: silent }, { after: {}, merge: no }, { broken: 'mergeCommit', merge: no }]) {
    const h = await expect(github, 1, ['success', MERGE, 'failure'], /was sent, but its result is not known.*Look at it on GitHub/);
    assert.doesNotMatch(h.text(), /not merged|nothing was merged/i);
  }
});

test('a copy of the gate that is not the one on the default branch only checks', async () => {
  for (const name of ['gate-rules.mjs', 'merge-pr.mjs', 'review-tier.mjs']) {
    const own = ownFiles().map((f) => (f.name === name ? { ...f, sha: OLD } : f));
    const h = await expect({ own }, 1, [], /^Refused #34: this copy of the gate is not the one/);
    assert.ok(h.text().includes(name) && h.calls.length === 1);
    await expect({ own }, 0, [], /^Note: this copy[^]*Would merge/, '--check');
  }
  for (const own of [null, [], [{ name: 'review-tier.mjs', sha: OLD }]]) await expect({ own }, 1, [], /has no gate yet/);
  for (const text of ['hello\n', 'hello\r\n']) assert.equal(blobHash(Buffer.from(text)), 'ce013625030ba8dba906f756967f9e9ca394464a'); // git hash-object
});

test('--wait is silent, stays under 4 minutes, and ends with one line', async () => {
  const waits = async (views, code, line, seconds, more) => {
    const h = await expect({ views, ...more }, code, [], line, '--wait');
    assert.equal(h.lines.length, 1);
    assert.equal(h.naps.reduce((a, b) => a + b, 0), seconds);
  };
  await waits([running, running, {}], 0, /^Green/, 30);
  await waits([running], 2, /^Still running: #34 at aaaaaaa: test$/, 210);
  const none = { statusCheckRollup: [] };
  await waits([none], 2, /test \(not started\)$/, 210);
  await waits([{ ...none, mergeable: 'CONFLICTING' }], 1, /conflicts with its base$/, 0);
  const unit = check({ name: 'unit', conclusion: 'FAILURE' });
  await waits([{ statusCheckRollup: [unit] }, { statusCheckRollup: [unit, check({ conclusion: 'FAILURE', detailsUrl: '' })] }], 1, /^Red: #34 at aaaaaaa: unit: a \(b\); test$/, 15, { log: '2026-01-01T00:00:00.1Z     not ok 2 - a (b)\n' });
  await waits([{ statusCheckRollup: [check({ name: 'unit' })] }], 1, /CI has no job `test`$/, 60);
  await waits([{ statusCheckRollup: [unit, ...running.statusCheckRollup] }], 1, /^Red: .*unit\. Still running: test$/, 210, { broken: '/logs' });
  await waits([{ statusCheckRollup: [check(), check({ name: 'macos', status: 'QUEUED' })] }], 0, /^Green/, 0);
});

test('the first failed test is found in a log of node:test or pytest', () => {
  const cases = { 'ok 1 - a\nnot ok 2 - b # TODO\n    not ok 1 - in c\nnot ok 3 - c': 'in c', '\x1b[31m✖ d e (4.5ms)\x1b[39m\r\n✖ failing tests:': 'd e', '✖ failing tests:': '', 'FAILED tests/test_a.py::test_b - assert 1': 'tests/test_a.py::test_b', 'all fine': '' };
  for (const [log, name] of Object.entries(cases)) assert.equal(firstFailure(log), name);
});

test('gh: an answer, an error, and silence; wrong usage never reaches it', async () => {
  const command = process.execPath;
  assert.equal(realGh(['-p', '1'], { command }), '1\n');
  assert.throws(() => realGh(['-e', 'setTimeout(() => {}, 20000)'], { command, timeout: 300 }), { message: 'gh gave no answer within 0.3 seconds', timedOut: true });
  assert.throws(() => realGh(['-e', 'console.error("HTTP 404"); process.exit(1)'], { command }), (e) => /HTTP 404/.test(e.stderr));
  const h = hub();
  for (const argv of [[], ['abc'], ['34', '35'], ['34', '--force'], ['0'], ['34', '--check', '--wait']]) assert.deepEqual([await h.go(...argv), h.calls], [1, []]);
  const started = spawnSync(command, [path.join(scripts, 'merge-pr.mjs')], { encoding: 'utf8' });
  assert.deepEqual([started.status, started.stdout.slice(0, 5)], [1, 'Usage']);
});

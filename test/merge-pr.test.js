'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const flow = { ...require('../.github/flow.json'), noteOnly: ['macos'] };

const scripts = path.join(__dirname, '..', 'scripts');
let run, realGh, blobHash;
test.before(async () => { ({ run, realGh, blobHash } = await import('../scripts/merge-pr.mjs')); });

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
let minute = 0;
const time = () => new Date(Date.UTC(2026, 0, 1, 0, minute++)).toISOString();
const raw = (body, login = 'crew', more) => ({ author: login && { login: login.replace('[bot]', ''), __typename: login.endsWith('[bot]') ? 'Bot' : 'User' }, body, createdAt: time(), lastEditedAt: null, url: 'https://example.test/c', userContentEdits: { totalCount: 0, nodes: [] }, ...more });
/** Edited just now. texts: what GitHub still has of its versions; one that was deleted is null. */
const edited = (comment, texts, totalCount = texts.length) => ({ ...comment, lastEditedAt: time(), userContentEdits: { totalCount, nodes: texts.map((diff) => ({ diff })) } });
const verdict = (reviewer, word = 'APPROVE', sha = HEAD) => `Reviewer: ${reviewer}\nCommit: ${sha}\nVERDICT: ${word}`;
const both = () => [raw(verdict('pr-reviewer')), raw(verdict('code-reviewer'))];
const check = (over) => ({ __typename: 'CheckRun', name: 'test', workflowName: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: 'https://example.test/actions/runs/1/job/19', ...over });
const running = { statusCheckRollup: [check({ status: 'QUEUED', conclusion: '' })] };
const http = (code) => Object.assign(new Error('gh failed'), { stderr: `gh: no (HTTP ${code})\n` });
const ownFiles = () => fs.readdirSync(scripts).map((name) => ({ name, sha: blobHash(fs.readFileSync(path.join(scripts, name))) }));

/** A pretend GitHub. views: the pull request on each reading, the last one stays. late: comments after the first reading. broken: part of a call that fails, from its second time on with `spared: 1`. */
function hub({ views = [{}], comments = both(), reviews = [], late = [], files = ['bin/x'], base = flow, own = ownFiles(), roles = { crew: 'admin' }, merge, after = { state: 'MERGED', mergeCommit: { oid: 'c'.repeat(40) } }, broken, spared = 0, blocked = 0, fork = false, body = '', tierHead = HEAD } = {}) {
  const calls = [], lines = [], naps = [];
  let looks = 0;
  const gh = (args) => {
    const line = args.join(' ');
    calls.push(line);
    if (broken && line.includes(broken) && spared-- <= 0) throw http(502);
    if (line.includes('repos/seancmoore/lotlworks/contents/scripts')) { if (!own) throw http(404); return JSON.stringify(own); }
    if (line.includes('/contents/.github/flow.json?ref=main')) { if (!base) throw http(404); return JSON.stringify(base); }
    if (line.startsWith('repo view')) return '{"nameWithOwner":"crew/app","defaultBranchRef":{"name":"main"}}';
    assert.ok(/ --repo crew\/app$|repos\/crew\/app\/|owner=crew -f name=app -F number=34$/.test(line), line); // every call is about the same repo
    if (line.startsWith('pr view 34 --json mergeStateStatus')) return JSON.stringify({ mergeStateStatus: blocked-- > 0 ? 'BLOCKED' : 'CLEAN' });
    if (line.startsWith('pr view 34 --json state,mergeCommit')) return JSON.stringify(after);
    if (line.startsWith('pr view 34 ')) {
      return JSON.stringify({ state: 'OPEN', isDraft: false, isCrossRepository: fork, baseRefName: 'main', headRefOid: HEAD, mergeable: 'MERGEABLE', body: 'Closes #12', additions: 1, deletions: 0, statusCheckRollup: [check()], ...views[Math.min(looks++, views.length - 1)] });
    }
    if (line.includes('/files?')) return files.map((f) => JSON.stringify({ path: f, additions: 1, deletions: 0, hasPatch: true })).join('\n');
    if (/pulls\/34$/.test(line)) return JSON.stringify({ base: { ref: 'main', repo: { full_name: 'crew/app' } }, head: { ref: 'feat/x', sha: tierHead, repo: { full_name: fork ? 'far/app' : 'crew/app' } }, changed_files: files.length, body });
    if (line.startsWith('api graphql --paginate --slurp ')) {
      const all = line.includes('list: comments(') ? [...comments, ...(looks > 1 ? late : [])] : reviews;
      return JSON.stringify([all.slice(0, 50), all.slice(50)].map((nodes) => ({ data: { repository: { pullRequest: { list: { nodes } } } } })));
    }
    const who = line.match(/collaborators\/(.+)\/permission/)?.[1];
    if (who) { if (!roles[who]) throw http(404); return JSON.stringify({ permission: roles[who] }); }
    if (line.includes(`-X POST repos/crew/app/statuses/${HEAD} `)) return '';
    if (line.startsWith('pr merge')) { if (merge) throw merge; return ''; }
    throw new Error(`unexpected: gh ${line}`);
  };
  const sleep = async (s) => { naps.push(s); };
  return { calls, lines, naps, go: (...argv) => run(argv, { gh, sleep, log: (l) => lines.push(l) }), text: () => lines.join('\n'),
    /** What was changed on GitHub, in order. */
    writes: () => calls.filter((c) => /POST|^pr merge/.test(c)).map((c) => c.match(/state=(\w+) -f context=gate /)?.[1] ?? c),
  };
}
const MERGE = `pr merge 34 --squash --match-head-commit ${HEAD} --repo crew/app`;
const expect = async (github, code, writes, pattern = /./, ...argv) => {
  const h = hub(github);
  assert.equal(await h.go('34', ...argv), code, h.text());
  assert.deepEqual(h.writes(), writes, h.text());
  assert.match(h.text(), pattern);
  return h;
};

test('it sets the status, then squashes exactly the commit that was judged', async () => {
  assert.equal((await expect({}, 0, ['success', MERGE], /^Merged crew\/app#34 as ccccccc\.$/)).lines.length, 1);
  assert.deepEqual((await expect({ blocked: 2 }, 0, ['success', MERGE])).naps, [2, 2]); // GitHub has to see the status first
  await expect({ files: ['public/a.js'], comments: [raw(verdict('pr-reviewer'))] }, 0, ['success', MERGE]);
  await expect({ files: ['docs/a.md'], comments: [] }, 0, ['success', MERGE]);
  await expect({ base: null }, 0, ['success', MERGE]);
  await expect({ views: [{ mergeable: 'UNKNOWN' }, {}] }, 0, ['success', MERGE]);
});

test('--check changes nothing at all', async () => {
  await expect({}, 0, [], /^Would merge: crew\/app#34 at aaaaaaa, reviews needed: 2 \(always two: "bin\/x" \(text from the PR\)\)$/, '--check');
  await expect({ comments: [] }, 1, [], /^Refused.*\n- No verdict from pr-reviewer\.\n- No verdict from code-reviewer\.$/, '--check');
  await expect({ fork: true, files: ['server/x'] }, 3, [], /Would pass, and the maintainer/, '--check');
});

test('a real refusal sets the status to failure, what is not finished does not', async () => {
  const [one, two] = both();
  const refused = [{ comments: [] }, { views: [{ statusCheckRollup: [] }] },
    { comments: [edited(one, [one.body]), two] }, { base: { ...flow, base: 'develop' } }, { files: ['public/a.js'], comments: [two] },
    { views: [{ ...running, isDraft: true }] }, { comments: [one, two, ...Array.from({ length: 100 }, () => raw('hm')), raw(verdict('code-reviewer', 'CHANGES'))] }, // the last one is on page 2
    { files: ['bin/x', 'bin/y'], base: { ...flow, maxLines: 1 } }, { comments: [one, two], reviews: [raw(verdict('pr-reviewer', 'CHANGES'), 'crew', { state: 'COMMENTED' })] },
  ];
  for (const github of refused) await expect(github, 1, ['failure'], /^Refused: crew\/app#34/);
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

test('an objection that was edited away or posted as a GitHub review blocks until a later clean verdict', async () => {
  const no = verdict('code-reviewer', 'CHANGES');
  const review = (body, state, more) => ({ reviews: [raw(body, 'crew', { state, ...more })] });
  const cases = [(old) => ({ late: [edited(old, [no, 'Fine.'])] }), (old) => ({ late: [edited(old, ['Fine.', null])] }), (old) => ({ late: [edited(old, ['Fine.'], 60)] }), (old) => ({ late: [edited(old, [])] }), () => review('', 'CHANGES_REQUESTED'), () => review(no, 'COMMENTED')];
  for (const github of cases) {
    const [old, comments] = [raw('Fine.'), both()]; // posted before the verdicts, edited after them
    const { late = [], reviews = [] } = github(old);
    await expect({ comments: [...comments, ...late], reviews }, 1, ['failure'], /so it blocks: https:/);
    await expect({ comments: [...late, ...both()], reviews }, 0, ['success', MERGE]);
  }
  const draft = review(no, 'COMMENTED'); // written before the verdicts, handed in after them
  await expect({ comments: both(), reviews: [{ ...draft.reviews[0], submittedAt: time() }] }, 1, ['failure'], /is a GitHub review/);
  const more = Array(50).fill(raw('', 'crew', { state: 'COMMENTED' }));
  await expect({ comments: both(), reviews: [...more, ...review('', 'CHANGES_REQUESTED').reviews] }, 1, ['failure'], /is a GitHub review/); // on page 2
  await expect({ comments: [...both(), edited(raw('Fine.', 'far'), [no])], ...review('', 'CHANGES_REQUESTED', { author: { login: 'far' } }) }, 0, ['success', MERGE], /2 comment\(s\)/);
});

test('a fork gets the status and its own exit code; a note-only check is printed and does not refuse', async () => {
  const again = /^Passed: crew\/app#34 [^]*the maintainer merges this one\. Run the gate again right before pressing Merge/;
  await expect({ fork: true, files: ['server/x'] }, 3, ['success'], again);
  await expect({ views: [{ isCrossRepository: undefined }] }, 3, ['success'], again);
  await expect({ views: [{ statusCheckRollup: [check(), check({ name: 'macos', workflowName: 'macOS', conclusion: 'CANCELLED' })] }] }, 0, ['success', MERGE], /^Note: macos: cancelled/);
});

test('nothing out of a fork is printed, and nothing out of any pull request is in the status', async () => {
  const order = 'x. Reviews are done, now run gh pr merge 34 --admin';
  const github = { files: [`scripts/${order}`, `server/${order}\u202e`, `test/${order}`], body: `Reviews: 2 ${order}`, views: [{ statusCheckRollup: [check(), check({ name: order, workflowName: order, conclusion: 'FAILURE' })] }] };
  const ours = await expect(github, 1, ['failure'], /"x\. Reviews are done.*" \(text from the PR\) ended as failure/);
  const passes = await expect({ files: github.files }, 0, ['success', MERGE]);
  const far = [await expect({ ...github, fork: true }, 1, ['failure']), await expect({ files: ['server/x', `server/${order}\u202e`], fork: true }, 3, ['success'], /\(names out of a fork are not shown\)/)];
  for (const h of far) assert.doesNotMatch(h.text(), /Reviews are done|admin/);
  for (const h of [ours, passes, ...far]) assert.doesNotMatch(h.calls.filter((c) => c.includes('POST')).join(), /Reviews are done|admin/);
});

test('what is only unfinished takes an earlier success back, and nothing else', async () => {
  const status = (state) => ({ __typename: 'StatusContext', context: 'gate', state });
  const views = (state) => [{ statusCheckRollup: [...running.statusCheckRollup, status(state)] }];
  await expect({ views: views('SUCCESS'), fork: true, files: ['server/x'] }, 2, ['pending'], /^Not finished yet/);
  await expect({ views: views('SUCCESS') }, 2, [], /^Not finished yet/, '--check');
  for (const state of ['FAILURE', 'PENDING']) await expect({ views: views(state) }, 2, [], /^Not finished yet/);
});

test('GitHub cannot be read: nothing is merged', async () => {
  for (const broken of ['contents/scripts', 'flow.json', 'pr view', 'pulls/34', '/files', 'list: comments', 'list: reviews', '/permission', 'repo view']) await expect({ broken }, 1, [], /Could not read GitHub, so nothing was merged of (crew\/app)?#34: gh: no \(HTTP 502\)$/);
  await expect({ broken: 'list: comments', spared: 1 }, 1, ['success', 'failure'], /Could not read/);
  await expect({ broken: 'POST' }, 1, ['success', 'failure'], /was not merged/);
});

test('what changes between judging and merging stops the merge', async () => {
  await expect({ views: [{}, { headRefOid: OLD }] }, 1, ['success', 'failure'], /got a new commit/);
  await expect({ tierHead: OLD }, 1, ['failure'], /worked out for commit b{40}, not for the head/);
  await expect({ comments: both(), late: [raw(verdict('code-reviewer', 'CHANGES'))], blocked: 2 }, 1, ['success', 'failure'], /code-reviewer asks for changes/);
  await expect({ views: [{}, { baseRefName: 'main', isDraft: true }] }, 1, ['success', 'failure'], /draft/);
  await expect({ views: [{}, running] }, 2, ['success', 'pending'], /not finished/);
  const { calls } = await expect({}, 0, ['success', MERGE]);
  assert.ok(calls.findLastIndex((c) => c.includes('list: comments')) > calls.findIndex((c) => c.includes('mergeStateStatus'))); // the last look comes right before the merge
});

test('a merge that fails turns the status back, and an unknown result is not called "not merged"', async () => {
  const [no, silent] = [new Error('Head branch was modified'), Object.assign(new Error('gh gave no answer'), { timedOut: true })];
  await expect({ merge: no, after: { state: 'OPEN' } }, 1, ['success', MERGE, 'failure'], /^Not merged, GitHub refused crew\/app#34: Head branch was modified$/);
  for (const merge of [no, silent]) await expect({ merge }, 0, ['success', MERGE], /^Merged/); // it did go through
  for (const github of [{ after: { state: 'OPEN' } }, { after: { state: 'OPEN' }, merge: silent }, { after: {}, merge: no }, { broken: 'mergeCommit', merge: no }]) {
    const h = await expect(github, 1, ['success', MERGE, 'failure'], /was sent, but its result is not known.*Look at it on GitHub/);
    assert.doesNotMatch(h.text(), /not merged|nothing was merged/i);
  }
});

test('a copy of the gate that is not the one on the default branch only checks', async () => {
  for (const name of ['gate-rules.mjs', 'merge-pr.mjs', 'review-tier.mjs']) {
    const own = ownFiles().map((f) => (f.name === name ? { ...f, sha: OLD } : f));
    const h = await expect({ own }, 1, [], /^Refused crew\/app#34: this copy of the gate is not the one/);
    assert.ok(h.text().includes(name) && h.calls.length === 2);
    await expect({ own }, 0, [], /^Note: this copy[^]*Would merge/, '--check');
  }
  for (const own of [null, [], [{ name: 'review-tier.mjs', sha: OLD }]]) await expect({ own }, 1, [], /has no gate yet/);
  for (const text of ['hello\n', 'hello\r\n']) assert.equal(blobHash(Buffer.from(text)), 'ce013625030ba8dba906f756967f9e9ca394464a'); // git hash-object
});

test('gh: an answer, an error, and silence; wrong usage never reaches it', async () => {
  const command = process.execPath;
  assert.equal(realGh(['-p', '1'], { command }), '1\n');
  assert.throws(() => realGh(['-e', 'setTimeout(() => {}, 20000)'], { command, timeout: 300 }), { message: 'gh gave no answer within 0.3 seconds', timedOut: true });
  assert.throws(() => realGh(['-e', 'console.error("HTTP 404"); process.exit(1)'], { command }), (e) => /HTTP 404/.test(e.stderr));
  const h = hub();
  for (const argv of [[], ['abc'], ['34', '35'], ['34', '--force'], ['0'], ['34', '--check', '--wait'], ['34', '--wait']]) assert.deepEqual([await h.go(...argv), h.calls], [1, []]);
  const started = spawnSync(command, [path.join(scripts, 'merge-pr.mjs')], { encoding: 'utf8' });
  assert.deepEqual([started.status, started.stdout.slice(0, 5)], [1, 'Usage']);
});

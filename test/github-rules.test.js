'use strict';
// scripts/github-rules.mjs against a stand-in for `gh`: no network, and every write is counted.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = import('../scripts/github-rules.mjs');

const copy = (v) => JSON.parse(JSON.stringify(v));

/** GitHub as this script sees it: keeps rulesets, and like the real one adds settings nobody sent. */
function github(rulesets = [], { hideBypass = false, broken = '' } = {}) {
  const live = new Map(copy(rulesets).map((r, i) => [i + 1, { ...r, id: i + 1 }]));
  const writes = [];
  let next = 100;
  const gh = (args, input) => {
    if (args[0] === 'repo') return JSON.stringify({ nameWithOwner: 'someone/some-repo', defaultBranchRef: { name: 'main' } });
    if (broken) throw Object.assign(new Error('gh failed'), { stderr: broken });
    const method = args[1] === '-X' ? args[2] : 'GET', path = args[1] === '-X' ? args[3] : args[1];
    if (path === 'repos/someone/some-repo/branches/flow-trial') return '{}';
    const [, id, query] = path.match(/^repos\/someone\/some-repo\/rulesets(?:\/(\d+))?(\?.*)?$/) || assert.fail(`HTTP 404 ${path}`);
    if (method !== 'GET') writes.push(`${method} ${id || 'new'}`);
    if (method === 'DELETE') return live.delete(+id), '';
    if (method !== 'GET') {
      const r = JSON.parse(input), key = id ? +id : next++;
      for (const x of r.rules) if (x.type === 'pull_request') Object.assign(x.parameters, { required_reviewers: [], dismissal_restriction: { enabled: false, allowed_actors: [] } });
      live.set(key, { ...r, id: key, source: 'someone/some-repo' });
      return JSON.stringify(live.get(key));
    }
    if (!id) return assert.ok(query), JSON.stringify([...live.values()].map(({ id: n, name }) => ({ id: n, name })));
    const { bypass_actors, ...rest } = live.get(+id);
    return JSON.stringify(hideBypass ? rest : { ...rest, bypass_actors });
  };
  return { gh, live, writes };
}

async function go(argv, hub) {
  const { run } = await load, lines = [];
  return { code: run(argv, { gh: hub.gh, log: (l) => lines.push(l) }), text: lines.join('\n') };
}

test('the files ask for what CONTRIBUTING.md promises', async () => {
  const [main, tags, ...more] = (await load).readFiles();
  assert.equal(more.length, 0);
  const rule = (set, type) => set.rules.find((r) => r.type === type);
  for (const set of [main, tags]) assert.deepEqual([set.enforcement, set.bypass_actors], ['active', []]);
  assert.deepEqual(main.rules.map((r) => r.type).sort(), ['deletion', 'non_fast_forward', 'pull_request', 'required_linear_history', 'required_status_checks']);
  assert.deepEqual(rule(main, 'pull_request').parameters.allowed_merge_methods, ['squash']);
  assert.equal(rule(main, 'pull_request').parameters.required_approving_review_count, 0);
  assert.deepEqual(rule(main, 'required_status_checks').parameters.required_status_checks.map((c) => c.context), ['test']);
  assert.equal(tags.target, 'tag');
  assert.deepEqual(tags.rules.map((r) => r.type).sort(), ['deletion', 'update']);
});

test('--check: missing rules are named, and nothing is written', async () => {
  const hub = github(), { code, text } = await go(['--check'], hub);
  assert.equal(code, 1);
  assert.match(text, /"main": missing on GitHub\n"version tags": missing on GitHub/);
  assert.deepEqual(hub.writes, []);
});

test('--check: settings GitHub adds by itself and another order are no difference', async () => {
  const files = (await load).readFiles();
  files[0].rules.reverse();
  files[0].rules.find((r) => r.type === 'pull_request').parameters.required_reviewers = [];
  files[1].rules.find((r) => r.type === 'update').parameters = { update_allows_fetch_and_merge: false };
  const { code, text } = await go(['--check'], github(files));
  assert.equal(code, 0, text);
});

test('--check: every way to weaken the rules is seen', async () => {
  const files = (await load).readFiles();
  const rule = (set, type) => set.rules.find((r) => r.type === type).parameters;
  const cases = [
    [([m]) => { m.enforcement = 'disabled'; }, /enforcement: file "active", GitHub "disabled"/],
    [([m]) => { m.bypass_actors = [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }]; }, /bypass_actors: file \[\], GitHub .*RepositoryRole/],
    [([m]) => { m.rules = m.rules.filter((r) => r.type !== 'deletion'); }, /rules, deletion: missing on GitHub/],
    [([m]) => { rule(m, 'pull_request').allowed_merge_methods.push('merge'); }, /allowed_merge_methods: file \["squash"\], GitHub \["merge", "squash"\]/],
    [([m]) => { delete rule(m, 'required_status_checks').required_status_checks[0].integration_id; }, /required_status_checks: file .*15368.*, GitHub \[\{context: "test"\}\]/],
    [([m]) => { m.conditions.ref_name.exclude = ['refs/heads/main']; }, /exclude: file \[\], GitHub \["refs\/heads\/main"\]/],
    [([, t]) => { t.rules.push({ type: 'creation' }); }, /"version tags", rules, creation: on GitHub, not in the file/],
    [(all) => { all.push({ ...copy(all[0]), name: 'left over' }); }, /"left over": on GitHub, not in the files/],
  ];
  for (const [weaken, line] of cases) {
    const live = copy(files);
    weaken(live);
    const { code, text } = await go(['--check'], github(live));
    assert.equal(code, 1, String(line));
    assert.match(text, line);
    assert.match(text, /: 1 difference/);
  }
});

test('--check: a bypass list this login may not see is not called empty', async () => {
  const { code, text } = await go(['--check'], github((await load).readFiles(), { hideBypass: true }));
  assert.equal(code, 1);
  assert.match(text, /hidden from this login/);
});

test('--check: an answer GitHub refuses is never "all fine"', async () => {
  const { code, text } = await go(['--check'], github([], { broken: 'HTTP 403: Upgrade to GitHub Pro' }));
  assert.equal(code, 2);
  assert.match(text, /Could not finish: HTTP 403/);
});

test('without --yes, for the real branch or with odd words nothing is written', async () => {
  const cases = [[1, '--apply'], [1, '--trial', 'flow-trial'], [1, '--trial', 'main', '--yes'], [1, '--trial', '~ALL', '--yes'], [1, '--trial', 'rel*', '--yes'],
    [2, '--trial', 'no-such-branch', '--yes'], [2, '--trial', '--yes'], [2], [2, '--yes'], [2, '--aply', '--yes'], [2, '--check', '--apply', '--yes']];
  for (const [want, ...argv] of cases) {
    const hub = github(), { code, text } = await go(argv, hub);
    assert.equal(code, want, `${argv.join(' ')}: ${text}`);
    assert.deepEqual(hub.writes, [], argv.join(' '));
  }
});

test('--apply creates what is missing, repairs what is there, and reads it back', async () => {
  const hub = github();
  assert.equal((await go(['--apply', '--yes'], hub)).code, 0);
  assert.deepEqual(hub.writes, ['POST new', 'POST new']);
  hub.live.get(100).enforcement = 'disabled';
  assert.equal((await go(['--check'], hub)).code, 1);
  const { code, text } = await go(['--apply', '--yes'], hub);
  assert.equal(code, 0, text);
  assert.deepEqual(hub.writes.slice(2), ['PUT 100', 'PUT 101']);
});

test('--trial puts the rules of main on the scratch branch only, --remove-trial takes away only those', async () => {
  const hub = github((await load).readFiles());
  assert.equal((await go(['--trial', 'flow-trial', '--yes'], hub)).code, 0);
  const trial = hub.live.get(100), main = hub.live.get(1);
  assert.deepEqual(trial.conditions.ref_name.include, ['refs/heads/flow-trial']);
  assert.deepEqual(trial.rules.map((r) => r.type), main.rules.map((r) => r.type));
  assert.match((await go(['--check'], hub)).text, /"main \(trial\)": on GitHub, not in the files/);
  assert.equal((await go(['--remove-trial'], hub)).code, 0);
  assert.deepEqual(hub.writes, ['POST new', 'DELETE 100']);
  assert.deepEqual([...hub.live.values()].map((r) => r.name), ['main', 'version tags']);
  assert.match((await go(['--remove-trial'], hub)).text, /no trial to remove/);
});

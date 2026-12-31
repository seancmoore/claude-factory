'use strict';
// scripts/github-rules.mjs against a stand-in for `gh`: no network, and every write is counted.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs'), { join } = require('node:path');
const load = import('../scripts/github-rules.mjs');

const REPO = 'repos/someone/some-repo', APPROVAL = `${REPO}/actions/permissions/fork-pr-contributor-approval`;
const settings = () => ({
  [REPO]: { allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false, delete_branch_on_merge: true },
  [APPROVAL]: { approval_policy: 'all_external_contributors' },
});
const copy = (v) => JSON.parse(JSON.stringify(v));

/** GitHub as this script sees it: keeps rulesets, and like the real one adds settings nobody sent. `stored` may change what is kept. */
function github(rulesets = [], { hideBypass = false, broken = '', set = settings(), ran = [{ name: 'test', app: { id: 15368 } }], stored = (v) => v } = {}) {
  const live = new Map(copy(rulesets).map((r, i) => [i + 1, { ...r, id: i + 1 }]));
  const writes = [];
  let next = 100;
  const gh = (args, input) => {
    if (args[0] === 'repo') return JSON.stringify({ nameWithOwner: 'someone/some-repo', defaultBranchRef: { name: 'main' } });
    if (broken) throw Object.assign(new Error('gh failed'), { stderr: broken });
    const method = args[1] === '-X' ? args[2] : 'GET', path = args[1] === '-X' ? args[3] : args[1];
    if (path === `${REPO}/branches/flow-trial`) return '{}';
    if (path === `${REPO}/commits/heads/main/check-runs?per_page=100`) return JSON.stringify({ check_runs: ran });
    if (set[path]) {
      if (method === 'GET') return JSON.stringify(set[path]);
      assert.equal(method, path === REPO ? 'PATCH' : 'PUT');
      writes.push(path === REPO ? 'merging' : 'approval');
      return Object.assign(set[path], stored(JSON.parse(input))), '';
    }
    const [, id, query] = path.match(/^repos\/someone\/some-repo\/rulesets(?:\/(\d+))?(\?.*)?$/) || assert.fail(`HTTP 404 ${path}`);
    if (method !== 'GET') writes.push(`${method} ${id || 'new'}`);
    if (method === 'DELETE') return live.delete(+id), '';
    if (method !== 'GET') {
      const r = JSON.parse(input), key = id ? +id : next++;
      for (const x of r.rules) if (x.type === 'pull_request') Object.assign(x.parameters, { require_extra_approval_for_unattributed_changes: true, required_reviewers: [], dismissal_restriction: { enabled: false, allowed_actors: [] } });
      live.set(key, { ...stored(r), id: key, source: 'someone/some-repo' });
      return JSON.stringify(live.get(key));
    }
    if (!id) return assert.ok(query), JSON.stringify([...live.values()].map(({ id: n, name }) => ({ id: n, name })));
    const { bypass_actors, ...rest } = live.get(+id);
    return JSON.stringify(hideBypass ? rest : { ...rest, bypass_actors });
  };
  return { gh, live, writes, set };
}

async function go(argv, hub, sleep = () => {}) {
  const { run } = await load, before = [], after = []; // the first write
  return { code: run(argv, { gh: hub.gh, sleep, log: (l) => (hub.writes.length ? after : before).push(l) }), before: before.join('\n'), after: after.join('\n'), text: [...before, ...after].join('\n') };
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
  assert.deepEqual(main.conditions.ref_name, { include: ['~DEFAULT_BRANCH'], exclude: [] });
  assert.deepEqual(tags.conditions.ref_name, { include: ['refs/tags/v*'], exclude: [] });
  for (const text of [readFileSync(join(__dirname, '../CONTRIBUTING.md'), 'utf8'), (await go([], github())).text]) assert.match(text, /needs[^.]* admin access/);
  // Left alone, the form must not already say what the merge gate looks for: a number, or a reason without "<".
  const form = readFileSync(join(__dirname, '../.github/pull_request_template.md'), 'utf8').replace(/<!--[^]*?-->/g, '');
  assert.match(form, /^Closes #\nNo issue: <reason>$/m);
  assert.equal(tags.target, 'tag');
  assert.deepEqual(tags.rules.map((r) => r.type).sort(), ['deletion', 'update']);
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
    [(all, set) => { set[REPO].allow_squash_merge = false; }, /pull requests, allow_squash_merge: wanted true, GitHub false/],
    [(all, set) => { set[REPO].allow_merge_commit = true; }, /allow_merge_commit: wanted false, GitHub true/],
    [(all, set) => { set[REPO].allow_rebase_merge = true; }, /allow_rebase_merge: wanted false, GitHub true/],
    [(all, set) => { set[REPO].delete_branch_on_merge = false; }, /delete_branch_on_merge: wanted true, GitHub false/],
    [(all, set) => { delete set[REPO].allow_merge_commit; }, /allow_merge_commit: .*hides it from this login/],
    [(all, set) => { set[APPROVAL].approval_policy = 'first_time_contributors'; }, /approval_policy: wanted "all_external_contributors", GitHub "first_time_contributors"/],
  ];
  for (const [weaken, line] of cases) {
    const live = copy(files), set = settings();
    weaken(live, set);
    const { code, text } = await go(['--check'], github(live, { set }));
    assert.equal(code, 1, String(line));
    assert.match(text, line);
    assert.match(text, /: 1 difference/);
  }
});

test('--check: a bypass list this login may not see is not called empty, an answer GitHub refuses never "all fine"', async () => {
  const hidden = await go(['--check'], github((await load).readFiles(), { hideBypass: true }));
  assert.equal(hidden.code, 1);
  assert.match(hidden.text, /hidden from this login/);
  const refused = await go(['--check'], github([], { broken: 'HTTP 403: Upgrade to GitHub Pro' }));
  assert.equal(refused.code, 2);
  assert.match(refused.text, /Could not finish: HTTP 403/);
});

test('--check, and without --yes, for the real branch or with odd words nothing is written', async () => {
  const cases = [[1, '--check'], [1, '--apply'], [1, '--trial', 'flow-trial'], [1, '--trial', 'main', '--yes'], [1, '--trial', '~ALL', '--yes'], [1, '--trial', 'rel*', '--yes'],
    [2, '--trial', 'no-such-branch', '--yes'], [2, '--trial', '--yes'], [2], [2, '--yes'], [2, '--aply', '--yes'], [2, '--check', '--apply', '--yes']];
  for (const [want, ...argv] of cases) {
    const hub = github(), { code, text } = await go(argv, hub);
    assert.equal(code, want, `${argv.join(' ')}: ${text}`);
    assert.deepEqual(hub.writes, [], argv.join(' '));
  }
});

test('a required check that did not run on main, from that app, stops --apply and --trial', async () => {
  for (const ran of [[], [{ name: 'test (ubuntu-latest, 22)', app: { id: 15368 } }], [{ name: 'test', app: { id: 7 } }]]) {
    for (const argv of [['--apply', '--yes'], ['--trial', 'flow-trial', '--yes']]) {
      const hub = github([], { ran }), { code, text } = await go(argv, hub);
      assert.equal(code, 1);
      assert.match(text, /required check "test" of app 15368 is not on the newest commit of main.*First merge/);
      assert.deepEqual(hub.writes, []);
    }
  }
});

test('--apply and --trial fail when GitHub stored something else, and name a write that broke off', async () => {
  const off = (v) => v.rules ? { ...v, enforcement: 'disabled' } : v, open = (v) => v.approval_policy ? { approval_policy: 'first_time_contributors' } : v;
  const broke = (when) => (v) => when(v) ? assert.fail('HTTP 502') : v, unsure = (what, again) => new RegExp(`^Could not finish: HTTP 502\\nFailed while writing "${what}": .*may or may not be stored.*Nothing after it was written.*--check, then ${again} again\\.$`, 'm');
  const cases = [[1, 4, off, /"main", enforcement: file "active", GitHub "disabled"/, '--apply'], [1, 4, open, /approval_policy: wanted/, '--apply'], [1, 1, off, /"main \(trial\)", enforcement/, '--trial', 'flow-trial'],
    [2, 2, broke((v) => v.approval_policy), unsure('workflows from forks', '--apply --yes'), '--apply'], [2, 3, broke((v) => v.name === 'main'), unsure('main', '--apply --yes'), '--apply'],
    [2, 1, broke((v) => v.rules), unsure('main \\(trial\\)', '--trial flow-trial --yes'), '--trial', 'flow-trial'],
    [2, 4, (v, set) => (v.target === 'tag' && delete set[APPROVAL], v), /HTTP 404.*\nEverything was written, but reading it back failed.*--check/, '--apply']];
  for (const [want, writes, stored, line, ...argv] of cases) {
    const set = settings(), hub = github([], { stored: (v) => stored(v, set), set }), { code, after, text } = await go([...argv, '--yes'], hub);
    assert.equal(code, want, text);
    assert.match(after, line);
    assert.equal(hub.writes.length, writes, text); // a write that failed counts, one after it would too
  }
});

test('--apply creates what is missing, repairs what is there, and reads it back', async () => {
  const hub = github([], { set: { [REPO]: { ...settings()[REPO], allow_merge_commit: true }, [APPROVAL]: { approval_policy: 'first_time_contributors' } } });
  const first = await go(['--apply', '--yes'], hub);
  assert.equal(first.code, 0, first.text);
  assert.match(first.before, /^someone\/some-repo today.*\n"main": missing.*\n"version tags": missing.*\n.*allow_merge_commit: wanted false, GitHub true\n.*approval_policy/);
  assert.deepEqual(hub.writes, ['merging', 'approval', 'POST new', 'POST new']);
  assert.deepEqual(hub.set, settings());
  hub.live.get(100).enforcement = 'disabled', hub.live.delete(101); // half there, as after a write that broke off
  assert.equal((await go(['--check'], hub)).code, 1);
  const { code, text } = await go(['--apply', '--yes'], hub);
  assert.equal(code, 0, text);
  assert.deepEqual(hub.writes.slice(6), ['PUT 100', 'POST new']);
});

test('after a write a difference counts only if it stays: GitHub needs a moment to show what was stored', async () => {
  const stale = (v) => v.rules ? { ...v, enforcement: 'disabled' } : v;
  for (const argv of [['--apply', '--yes'], ['--trial', 'flow-trial', '--yes']]) {
    const slow = github([], { stored: stale }), waits = [];
    const { code, after } = await go(argv, slow, (seconds) => {
      if (waits.push(seconds) === 2) for (const r of slow.live.values()) r.enforcement = 'active';
    });
    assert.equal(code, 0, after);
    assert.equal(waits.length, 2);
    assert.doesNotMatch(after, /difference|enforcement/, 'what was gone a moment later is not reported');

    let slept = 0;
    const wrong = await go(argv, github([], { stored: stale }), (seconds) => { slept += seconds; });
    assert.equal(wrong.code, 1);
    assert.ok(slept >= 5 && slept <= 20, `${slept} seconds`);
    assert.match(wrong.after, new RegExp(`difference\\(s\\), still there after ${slept} seconds$`));
    assert.equal(wrong.after.match(/"main[^"]*", enforcement/g).length, 1, 'each difference is said once');
  }
  await go(['--check'], github(), () => assert.fail('--check wrote nothing, so it does not wait'));
});

test('after a write a failed read is tried again too, and only the last one counts; --check does not wait', async () => {
  for (const argv of [['--apply', '--yes'], ['--trial', 'flow-trial', '--yes']]) {
    for (const [good, code] of [[2, 0], [Infinity, 2]]) { // the reads are back after two pauses, or never
      const hub = github(), { gh } = hub, writes = argv[0] === '--apply' ? 4 : 1;
      let pauses = 0;
      hub.gh = (args, input) => (hub.writes.length === writes && args[1] !== '-X' && pauses < good ? assert.fail('HTTP 502') : gh(args, input));
      const got = await go(argv, hub, () => { pauses++; });
      assert.equal(got.code, code, got.text);
      assert.equal(hub.writes.length, writes, 'only the reading is repeated');
      assert.equal(pauses, code ? 5 : 2);
      if (code) assert.match(got.after, /\nCould not finish: HTTP 502\nEverything was written, but reading it back failed.*--check/);
      else assert.doesNotMatch(got.after, /502|difference/, 'a read that worked a moment later is not reported');
    }
  }
  assert.equal((await go(['--check'], github([], { broken: 'HTTP 502' }), () => assert.fail('--check wrote nothing, so it does not wait'))).code, 2);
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

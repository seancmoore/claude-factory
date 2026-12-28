// The merge gate: the only way a pull request is merged. It works for the repo of the folder it is run from.
//   node scripts/merge-pr.mjs 34           merge it, or refuse and print every reason
//   node scripts/merge-pr.mjs 34 --check   say what would happen; changes nothing at all
//   node scripts/merge-pr.mjs 34 --wait    wait for the running checks, under 4 minutes, then one line; changes nothing either
// Exit codes: 0 merged, would be merged, or green. 1 refused, red, or GitHub could not be read. 2 still running.
// The rules are in gate-rules.mjs, the number of reviews in review-tier.mjs, the lists in .github/flow.json of the BASE branch.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { judge, readVerdict, sortChecks, STATUS, toChecks } from './gate-rules.mjs';
import { tierOfPull } from './review-tier.mjs';

const FACTORY = 'seancmoore/claude-factory'; // its default branch has the one true copy of these files
const OWN_FILES = ['gate-rules.mjs', 'merge-pr.mjs', 'review-tier.mjs'];
const PR_FIELDS = 'state,isDraft,isCrossRepository,baseRefName,headRefOid,mergeable,body,additions,deletions,statusCheckRollup';
const LAST_LOOK = 210; // seconds; with the reading itself --wait stays under 4 minutes
const PAUSE = 15;

const short = (sha) => String(sha).slice(0, 7);
const reason = (error) => String(error.stderr || error.message).trim();
const is404 = (error) => /HTTP 404/.test(error.stderr || '');

/** The whole command. Everything from outside comes in through the second argument, so the tests can fake it. gh is not async. */
export async function run(argv, { gh = realGh, sleep = realSleep, now = Date.now, log = console.log } = {}) {
  const say = (text) => log(text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')); // one line, whatever a stranger called a check
  const [number, flag, ...rest] = [...argv].sort((a, b) => a.startsWith('-') - b.startsWith('-'));
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length || ![undefined, '--check', '--wait'].includes(flag)) {
    say('Usage: node scripts/merge-pr.mjs <number of the pull request> [--check | --wait]');
    return 1;
  }
  try {
    if (flag === '--wait') return await waitForChecks(number, { gh, sleep, now, say });
    return await decide(number, flag === '--check', { gh, sleep, say });
  } catch (error) {
    say(`Could not read GitHub, so nothing was merged: ${reason(error)}`);
    return 1;
  }
}

// ---------------------------------------------------------------- reading

const viewOf = (number, fields, gh) => JSON.parse(gh(['pr', 'view', number, '--json', fields]));

function flowOf(base, gh) {
  try {
    return JSON.parse(gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/.github/flow.json?ref=${encodeURIComponent(base)}`]));
  } catch (error) { if (!is404(error)) throw error; }
  return null;
}

/** Every comment, each with `canWrite`: may its author write to this repo? Only asked for those that say something about verdicts. */
function commentsOf(number, gh) {
  const pages = JSON.parse(gh(['api', '--paginate', '--slurp', `repos/{owner}/{repo}/issues/${number}/comments?per_page=100`]));
  if (!Array.isArray(pages) || !pages.every(Array.isArray)) throw new Error('GitHub gave no list of comments');
  const known = new Map();
  const canWrite = (login) => {
    if (!login || /\[bot\]$/.test(login)) return false;
    if (!known.has(login)) {
      try {
        known.set(login, ['admin', 'write'].includes(JSON.parse(gh(['api', `repos/{owner}/{repo}/collaborators/${login}/permission`])).permission));
      } catch (error) { if (!is404(error)) throw error; }
    }
    return known.get(login) === true;
  };
  return pages.flat().map((c) => ({
    author: c.user?.login ?? '', body: c.body ?? '', createdAt: c.created_at, url: c.html_url, edited: c.updated_at !== c.created_at,
    canWrite: readVerdict(c.body) !== null && canWrite(c.user?.login),
  }));
}

function look(number, gh) {
  const pr = viewOf(number, PR_FIELDS, gh); // head and checks come out of one call, so they belong together
  if (pr.state !== 'OPEN') return { pr, problems: judge({ pr }), notes: [] };
  const flow = flowOf(pr.baseRefName, gh);
  const defaultBranch = flow ? '' : JSON.parse(gh(['repo', 'view', '--json', 'defaultBranchRef'])).defaultBranchRef.name;
  const tier = tierOfPull(number, gh);
  const comments = commentsOf(number, gh);
  const checks = toChecks(pr.statusCheckRollup);
  const notes = sortChecks(checks, flow?.noteOnly).notes.map((c) => `${c.name}: ${c.conclusion ?? c.status} (does not count)`);
  const ignored = comments.filter((c) => !c.canWrite && readVerdict(c.body)).length;
  if (ignored) notes.push(`${ignored} comment(s) about verdicts by accounts that cannot write here were ignored`);
  return { pr, tier, notes, problems: judge({ pr, flow, defaultBranch, tier, comments, checks }) };
}

/** Why this copy of the gate may not judge, or ''. An old copy has old rules, a changed one has no rules. */
function whyNotThisCopy(gh) {
  let list = [];
  try { list = JSON.parse(gh(['api', `repos/${FACTORY}/contents/scripts`])); } catch (error) { if (!is404(error)) throw error; }
  if (!list.some((f) => f.name === 'merge-pr.mjs')) return `the default branch of ${FACTORY} has no gate yet, so this copy cannot be compared with it`;
  const changed = OWN_FILES.filter((name) => list.find((f) => f.name === name)?.sha !== blobHash(readFileSync(new URL(name, import.meta.url))));
  return changed.length ? `this copy of the gate is not the one on the default branch of ${FACTORY} (${changed.join(', ')}). Bring that folder up to date` : '';
}

/** What `git hash-object` says of a file with LF line ends. */
export function blobHash(bytes) {
  const content = Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
  return createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');
}

// ---------------------------------------------------------------- merging

async function decide(number, check, { gh, sleep, say }) {
  const stale = whyNotThisCopy(gh);
  if (stale && !check) { say(`Refused #${number}: ${stale}.`); return 1; }
  if (stale) say(`Note: ${stale}.`);

  let seen = look(number, gh);
  for (let i = 0; i < 5 && seen.pr.state === 'OPEN' && seen.pr.mergeable === 'UNKNOWN'; i++) { await sleep(3); seen = look(number, gh); }
  const { pr, tier } = seen;
  const sha = pr.headRefOid;
  const fork = pr.isCrossRepository !== false;
  /** Sets the commit status; '' or why it could not. */
  const post = (state, text) => {
    try {
      gh(['api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${sha}`, '-f', `state=${state}`, '-f', `context=${STATUS}`, '-f', `description=${text.slice(0, 140)}`]);
      return '';
    } catch (error) { return reason(error); }
  };
  const fail = (text) => { const why = post('failure', text); if (why) say(`The status \`${STATUS}\` could not be set to failure: ${why}`); };
  const refuse = (problems) => {
    const real = problems.filter((p) => !p.pending);
    say(`${real.length ? 'Refused' : 'Not finished yet'}: #${number} at ${short(sha)}`);
    for (const p of problems) say(`- ${p.text}`);
    if (real.length && !check && pr.state === 'OPEN' && sha) fail(real[0].text);
    return real.length ? 1 : 2;
  };

  for (const note of seen.notes) say(`Note: ${note}.`);
  if (seen.problems.length) return refuse(seen.problems);
  const passed = `#${number} at ${short(sha)}, reviews needed: ${tier.reviews} (${tier.reasons.join('; ')})`;
  if (check) { say(`Would ${fork ? 'pass, and the maintainer merges this one' : 'merge'}: ${passed}`); return 0; }

  const again = look(number, gh); // somebody may have posted CHANGES or pushed in the meantime
  if (again.pr.headRefOid !== sha) { say(`Refused: #${number} got a new commit. It needs CI and new verdicts.`); return 1; }
  if (again.problems.length) return refuse(again.problems);

  const why = post('success', `Reviews needed and given: ${tier.reviews}`);
  if (why) { fail('The gate could not finish'); say(`Refused: the status \`${STATUS}\` could not be set, so nothing was merged: ${why}`); return 1; }
  if (fork) { say(`Passed: ${passed}. It comes from a fork: the maintainer merges this one.`); return 0; }
  return merge({ number, sha, fail, gh, sleep, say });
}

async function merge({ number, sha, fail, gh, sleep, say }) {
  for (let i = 0; i < 5; i++) { // GitHub needs a moment to see the new status
    try { if (viewOf(number, 'mergeStateStatus', gh).mergeStateStatus !== 'BLOCKED') break; } catch { /* the merge itself will tell */ }
    await sleep(2);
  }
  let failure;
  try { gh(['pr', 'merge', number, '--squash', '--match-head-commit', sha]); } catch (error) { failure = error; }
  // The command can fail after the merge went through, and the other way round. Only GitHub's state counts.
  const refusedByGitHub = failure && !failure.timedOut;
  let after = {};
  for (let i = 0; i < 3; i++) {
    try { after = viewOf(number, 'state,mergeCommit', gh); } catch { after = {}; }
    if (after.state === 'MERGED') { say(`Merged #${number} as ${short(after.mergeCommit?.oid)}.`); return 0; }
    if (after.state && refusedByGitHub) break;
    await sleep(3);
  }
  fail('The merge did not go through');
  say(after.state && refusedByGitHub ? `Not merged, GitHub refused #${number}: ${reason(failure)}`
    : `The merge of #${number} was sent, but its result is not known${failure ? ` (${reason(failure)})` : ''}. Look at it on GitHub before doing anything else.`);
  return 1;
}

// ---------------------------------------------------------------- waiting

async function waitForChecks(number, { gh, sleep, now, say }) {
  const start = now();
  let noteOnly;
  for (;;) {
    const pr = viewOf(number, 'headRefOid,baseRefName,mergeable,statusCheckRollup', gh);
    noteOnly ??= flowOf(pr.baseRefName, gh)?.noteOnly ?? [];
    const checks = toChecks(pr.statusCheckRollup);
    const { running, red, missing } = sortChecks(checks, noteOnly);
    const waited = (now() - start) / 1000;
    const conflict = missing && pr.mergeable === 'CONFLICTING';
    const noSuchJob = missing && waited >= 60 && checks.some((c) => c.workflow === 'CI'); // CI ran and ended without it
    const ended = !running.length && (!missing || conflict || noSuchJob);
    if (!ended && waited + PAUSE <= LAST_LOOK) { await sleep(PAUSE); continue; }

    const at = `#${number} at ${short(pr.headRefOid)}`;
    const open = [...running.map((c) => c.name), ...(missing ? ['test (not started)'] : [])].join(', ');
    const failed = red.map((c, i) => c.name + (i < 5 ? testNameOf(c, gh) : ''));
    if (ended && conflict) failed.push('no CI, because it conflicts with its base');
    else if (ended && missing) failed.push('CI has no job `test`');
    if (failed.length) { say(`Red: ${at}: ${failed.join('; ')}${ended ? '' : `. Still running: ${open}`}`); return 1; }
    say(ended ? `Green: ${at}` : `Still running: ${at}: ${open}`);
    return ended ? 0 : 2;
  }
}

function testNameOf({ url }, gh) {
  const job = url.match(/\/actions\/runs\/\d+\/job\/(\d+)/)?.[1];
  if (!job) return '';
  try { return firstFailure(gh(['api', `repos/{owner}/{repo}/actions/jobs/${job}/logs`])).replace(/^(?=.)/, ': '); } catch { return ''; }
}

/** The name of the first failed test in a job log, or ''. Knows node:test (`not ok 1 - x`, `✖ x (3ms)`) and pytest (`FAILED x`). */
export function firstFailure(log) {
  for (const raw of log.split('\n')) {
    const line = raw.replace(/^\uFEFF?\d{4}-\S+Z /, '').replace(/\x1b\[[\d;]*m/g, '').trimEnd();
    const name = line.match(/^\s*not ok \d+ - (.+)$/)?.[1] ?? line.match(/^\s*✖ (.+?)(?: \([\d.]+ms\))?$/)?.[1] ?? line.match(/^FAILED (\S+)/)?.[1];
    if (name && name !== 'failing tests:' && !/ # (?:SKIP|TODO)\b/i.test(name)) return name.slice(0, 120);
  }
  return '';
}

/** Runs gh. An answer that never comes is an error, so the gate cannot hang. */
export function realGh(args, { command = 'gh', timeout = 60_000 } = {}) {
  try {
    return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    if (error.code === 'ETIMEDOUT') throw Object.assign(new Error(`gh gave no answer within ${timeout / 1000} seconds`), { timedOut: true });
    throw error;
  }
}

const realSleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await run(process.argv.slice(2));

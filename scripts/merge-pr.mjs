// The merge gate: the only way a pull request is merged. It works for the repo of the folder it is run from.
//   node scripts/merge-pr.mjs 34           merge it, or refuse and print every reason
//   node scripts/merge-pr.mjs 34 --check   say what would happen; changes nothing at all
// Exit codes: 0 merged, or would be merged. 1 refused, or GitHub could not be read. 2 not finished yet, waiting may help.
//   3 passed but NOT merged: it comes from a fork, and the maintainer merges it (--check gives 3 as well).
// The rules are in gate-rules.mjs, the number of reviews in review-tier.mjs, the lists in .github/flow.json of the BASE branch.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { judge, readComment, ruleOnly, sortChecks, STATUS, toChecks } from './gate-rules.mjs';
import { tierOfPull } from './review-tier.mjs';

const FACTORY = 'seancmoore/lotlworks'; // its default branch has the one true copy of these files
const OWN_FILES = ['gate-rules.mjs', 'merge-pr.mjs', 'review-tier.mjs'];
const PR_FIELDS = 'state,isDraft,isCrossRepository,baseRefName,headRefOid,mergeable,body,additions,deletions,statusCheckRollup';

export const short = (sha) => String(sha).slice(0, 7);
export const oneLine = (text) => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, ' '); // whatever a stranger called a check
export const reason = (error) => String(error.stderr || error.message).trim();
/** What GitHub does not have is null; any other error stays one. */
const orNull = (read) => { try { return read(); } catch (error) { if (/HTTP 404/.test(error.stderr || '')) return null; throw error; } };

/** The whole command. Everything from outside comes in through the second argument, so the tests can fake it. gh is not async. */
export async function run(argv, { gh = realGh, sleep = realSleep, log = console.log } = {}) {
  const say = (text) => log(oneLine(text));
  const [number, flag, ...rest] = [...argv].sort((a, b) => a.startsWith('-') - b.startsWith('-'));
  if (!/^[1-9]\d*$/.test(number ?? '') || rest.length || ![undefined, '--check'].includes(flag)) {
    say('Usage: node scripts/merge-pr.mjs <number of the pull request> [--check]');
    return 1;
  }
  let name = `#${number}`;
  try {
    const here = inRepo(gh);
    name = here.repo + name;
    return await decide(number, name, flag === '--check', { ...here, sleep, say });
  } catch (error) {
    say(`Could not read GitHub, so nothing was merged of ${name}: ${reason(error)}`);
    return 1;
  }
}

// ---------------------------------------------------------------- reading

/** The repo of the current folder, and a gh that names it in every call, so that all of them are about the one that is printed. */
export function inRepo(gh) {
  const { nameWithOwner: repo, defaultBranchRef } = JSON.parse(gh(['repo', 'view', '--json', 'nameWithOwner,defaultBranchRef']));
  const bound = (args) => gh([...args.map((a) => a.replace('{owner}/{repo}', repo)), ...(args[0] === 'pr' ? ['--repo', repo] : [])]);
  return { repo, defaultBranch: defaultBranchRef?.name, gh: bound };
}

export const viewOf = (number, fields, gh) => JSON.parse(gh(['pr', 'view', number, '--json', fields]));

export const flowOf = (base, gh) => orNull(() => JSON.parse(gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/.github/flow.json?ref=${encodeURIComponent(base)}`])));

// `diff` of an edit is the whole text of that version; the first text is among them once there was an edit.
const REMARKS = (list, more) => `query($owner: String!, $name: String!, $number: Int!, $endCursor: String) { repository(owner: $owner, name: $name) { pullRequest(number: $number) {
  list: ${list}(first: 50, after: $endCursor) { pageInfo { hasNextPage endCursor }
    nodes { author { login __typename } body url createdAt lastEditedAt ${more} userContentEdits(first: 50) { totalCount nodes { diff } } } } } } }`;

// Known limit: a deleted comment is not read, and any worker could delete one, because all of them share one GitHub account.
/** Every comment and GitHub review, as judge() wants them. Who may write is only asked for those that say something about verdicts. */
function remarksOf(number, repo, gh) {
  const [owner, name] = repo.split('/');
  const read = (list, more) => JSON.parse(gh(['api', 'graphql', '--paginate', '--slurp', '-f', `query=${REMARKS(list, more)}`, '-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `number=${number}`]))
    .flatMap((page) => page.data.repository.pullRequest.list.nodes);
  const known = new Map();
  const canWrite = (login) => {
    if (!login || /\[bot\]$/.test(login)) return false;
    if (!known.has(login)) known.set(login, orNull(() => JSON.parse(gh(['api', `repos/{owner}/{repo}/collaborators/${login}/permission`])))?.permission);
    return ['admin', 'write'].includes(known.get(login));
  };
  return [...read('comments', ''), ...read('reviews', 'state submittedAt')].map((c) => {
    const texts = c.userContentEdits?.nodes.map((edit) => edit.diff ?? null) ?? []; // null: that version was deleted
    if (!texts.length || texts.length !== c.userContentEdits.totalCount) texts.push(null);
    const remark = {
      author: `${c.author?.login ?? ''}${c.author?.__typename === 'Bot' ? '[bot]' : ''}`, body: c.body ?? '', url: c.url, state: c.state,
      at: [c.createdAt, c.submittedAt, c.lastEditedAt].filter(Boolean).sort().at(-1), versions: c.lastEditedAt ? texts : undefined,
    };
    return { ...remark, canWrite: readComment(remark) !== null && canWrite(remark.author) };
  });
}

function look(number, { repo, defaultBranch, gh }) {
  const pr = viewOf(number, PR_FIELDS, gh); // head and checks come out of one call, so they belong together
  if (pr.state !== 'OPEN') return { pr, problems: judge({ pr }), notes: [] };
  const flow = flowOf(pr.baseRefName, gh);
  const tier = tierOfPull(number, gh);
  const comments = remarksOf(number, repo, gh);
  const checks = toChecks(pr.statusCheckRollup);
  const notes = sortChecks(checks, flow?.noteOnly).notes.map((c) => `${c.name}: ${c.conclusion ?? c.status} (does not count)`);
  const ignored = comments.filter((c) => !c.canWrite && readComment(c)).length;
  if (ignored) notes.push(`${ignored} comment(s) about verdicts by accounts that cannot write here were ignored`);
  return { pr, tier, notes, problems: judge({ pr, flow, defaultBranch, tier, comments, checks }) };
}

/** Why this copy of the gate may not judge, or ''. An old copy has old rules, a changed one has no rules. */
function whyNotThisCopy(gh) {
  const list = orNull(() => JSON.parse(gh(['api', `repos/${FACTORY}/contents/scripts`]))) ?? [];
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

async function decide(number, name, check, here) {
  const { gh, sleep, say } = here;
  const stale = whyNotThisCopy(gh);
  if (stale && !check) { say(`Refused ${name}: ${stale}.`); return 1; }
  if (stale) say(`Note: ${stale}.`);

  const lookWell = async () => {
    let seen = look(number, here);
    for (let i = 0; i < 5 && seen.pr.state === 'OPEN' && seen.pr.mergeable === 'UNKNOWN'; i++) { await sleep(3); seen = look(number, here); }
    return seen;
  };
  const seen = await lookWell();
  const { pr, tier } = seen;
  const sha = pr.headRefOid;
  const fork = pr.isCrossRepository !== false;
  /** Sets the commit status, and says so if it could not. */
  const set = (state, text) => {
    try { gh(['api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${sha}`, '-f', `state=${state}`, '-f', `context=${STATUS}`, '-f', `description=${text}`]); return true; }
    catch (error) { say(`The status \`${STATUS}\` of ${name} could not be set to ${state}: ${reason(error)}`); return false; }
  };
  let passing = (pr.statusCheckRollup ?? []).some((c) => c.context === STATUS && c.state === 'SUCCESS');
  const refuse = (problems) => {
    const real = problems.filter((p) => !p.pending).length;
    say(`${real ? 'Refused' : 'Not finished yet'}: ${name} at ${short(sha)}`);
    for (const p of problems) say(`- ${p.text}`);
    if (!check && pr.state === 'OPEN' && sha) { // anybody can read a status: only our own words in it
      if (real) set('failure', `Refused for ${real} reason(s), --check prints them`);
      else if (passing) set('pending', 'Not finished yet, run the gate again');
    }
    return real ? 1 : 2;
  };

  for (const note of seen.notes) say(`Note: ${note}.`);
  if (seen.problems.length) return refuse(seen.problems);
  const passed = `${name} at ${short(sha)}, reviews needed: ${tier.reviews} (${tier.reasons.map((why) => ruleOnly(why, fork)).join('; ')})`;
  if (check) { say(`Would ${fork ? 'pass, and the maintainer merges this one' : 'merge'}: ${passed}`); return fork ? 3 : 0; }

  if (!set('success', `Reviews needed and given: ${tier.reviews}`)) { set('failure', 'The gate could not finish'); say(`Refused: ${name} was not merged.`); return 1; }
  passing = true;
  if (fork) { say(`Passed: ${passed}. It comes from a fork: the maintainer merges this one. Run the gate again right before pressing Merge: a later objection does not change the status by itself.`); return 3; }

  for (let i = 0; i < 5; i++) { // GitHub needs a moment to see the new status
    try { if (viewOf(number, 'mergeStateStatus', gh).mergeStateStatus !== 'BLOCKED') break; } catch { /* the merge itself will tell */ }
    await sleep(2);
  }
  // Somebody may have posted CHANGES, pushed, or changed the base in the meantime.
  const last = await lookWell().catch((error) => { set('failure', 'The gate could not finish'); throw error; });
  if (last.pr.headRefOid !== sha) { set('failure', 'There is a newer commit'); say(`Refused: ${name} got a new commit. It needs CI and new verdicts.`); return 1; }
  if (last.problems.length) return refuse(last.problems);
  return merge({ number, name, sha, set, gh, sleep, say });
}

async function merge({ number, name, sha, set, gh, sleep, say }) {
  let failure;
  try { gh(['pr', 'merge', number, '--squash', '--match-head-commit', sha]); } catch (error) { failure = error; }
  // The command can fail after the merge went through, and the other way round. Only GitHub's state counts.
  const refusedByGitHub = failure && !failure.timedOut;
  let after = {};
  for (let i = 0; i < 3; i++) {
    try { after = viewOf(number, 'state,mergeCommit', gh); } catch { after = {}; }
    if (after.state === 'MERGED') { say(`Merged ${name} as ${short(after.mergeCommit?.oid)}.`); return 0; }
    if (after.state && refusedByGitHub) break;
    await sleep(3);
  }
  set('failure', 'The merge did not go through');
  say(after.state && refusedByGitHub ? `Not merged, GitHub refused ${name}: ${reason(failure)}`
    : `The merge of ${name} was sent, but its result is not known${failure ? ` (${reason(failure)})` : ''}. Look at it on GitHub before doing anything else.`);
  return 1;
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

export const realSleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await run(process.argv.slice(2));

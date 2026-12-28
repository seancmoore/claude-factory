// How many reviews does a pull request need: 0, 1 or 2? Decided from its changed paths and size alone.
//   node scripts/review-tier.mjs 34     one line: the number and why (reads GitHub through gh, writes nothing)
// The lists are in .github/flow.json, always taken from the PR's BASE branch: a PR cannot lower its own bar.
// What is not known counts as the strict case: a path on no list, a missing flow.json, a fork that is gone.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Globs: * is anything within one folder, ** anything at all, "**/" also no folder. Nothing else is special.
// anyCase is for the strict lists: on Windows and macOS PUBLIC/MD.JS lands on public/md.js.
export function matches(glob, path, anyCase = false) {
  const re = glob.replace(/\*\*\/|\*\*|\*|[^*]+/g, (part) =>
    ({ '**/': '(?:[^]*/)?', '**': '[^]*', '*': '[^/]*' })[part] ?? part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${re}$`, anyCase ? 'i' : '').test(path);
}

const onList = (list, path, anyCase) => (list || []).some((glob) => matches(glob, path, anyCase));
const linesOf = (files) => files.reduce((sum, f) => sum + f.additions + f.deletions, 0);
const namesOf = (f) => (f.previousPath && f.previousPath !== f.path ? [f.path, f.previousPath] : [f.path]);
const say = (paths) => {
  const all = [...new Set(paths)].map((p) => p.replace(/[\x00-\x1f\x7f-\x9f]/g, '?')); // a stranger picks these names
  return all.slice(0, 3).join(', ') + (all.length > 3 ? ` and ${all.length - 3} more` : '');
};

// A release PR changes the version line of package.json and nothing else. Needs the branch name and the patch.
function onlyTheVersion(flow, files, branch) {
  const [f] = files;
  if (!flow.noReviewReleaseBranch || !matches(flow.noReviewReleaseBranch, branch || '')) return false;
  if (files.length !== 1 || f.path !== 'package.json' || namesOf(f).length > 1) return false;
  const changed = (f.patch || '').split('\n').filter((line) => /^[+-]/.test(line));
  return changed.length === 2 && changed.every((line) => /^[+-]\s*"version": "\d+\.\d+\.\d+",?\r?$/.test(line));
}

// files: [{ path, previousPath, additions, deletions, patch }]. askedFor: the number from "Reviews: 2" in the PR text.
// branch and patch are only needed to know a release PR. refuse: why it may not be merged at all, whoever reviews it.
export function tierFor({ flow, files, fork = false, askedFor = 0, branch = '' }) {
  if (!flow) return { reviews: 2, refuse: [], reasons: ['no .github/flow.json on the base branch'] };
  const refuse = [];
  const votes = [];
  const vote = (reviews, why, paths) => { if (!paths || paths.length) votes.push({ reviews, why: paths ? `${why}: ${say(paths)}` : why }); };

  const counted = linesOf(files.filter((f) => !namesOf(f).every((p) => onList(flow.linesNotCounted, p))));
  if (!(counted <= flow.maxLines)) refuse.push(`${counted} changed lines, the limit is ${flow.maxLines}`);
  const names = files.flatMap(namesOf);
  const forbidden = fork ? names.filter((p) => onList(flow.forkMayNotTouch, p, true)) : [];
  if (forbidden.length) refuse.push(`a fork may not change ${say(forbidden)}`);

  if (fork) vote(2, 'from a fork');
  if (!files.length) vote(2, 'no changed files to judge');
  if (onlyTheVersion(flow, files, branch)) vote(0, 'a release: only the version line');
  else {
    const two = names.filter((p) => onList(flow.alwaysTwoReviews, p, true));
    const rest = names.filter((p) => !two.includes(p));
    const limits = Object.entries(flow.oneReviewUpToLines || {});
    const limited = (p) => limits.some(([glob]) => matches(glob, p));
    vote(2, 'always two', two);
    for (const [glob, most] of limits) {
      const lines = linesOf(files.filter((f) => namesOf(f).some((p) => matches(glob, p))));
      const paths = rest.filter((p) => matches(glob, p));
      if (paths.length) vote(lines <= most ? 1 : 2, `${lines} lines in ${glob}, one review up to ${most}`);
    }
    const one = rest.filter((p) => !limited(p) && onList(flow.oneReview, p));
    const none = rest.filter((p) => !limited(p) && !one.includes(p) && onList(flow.noReview, p));
    vote(1, 'one review', one);
    vote(0, 'no review', none);
    vote(2, 'on no list', rest.filter((p) => !limited(p) && !one.includes(p) && !none.includes(p)));
  }

  const isTest = (p) => onList(flow.testPaths, p);
  const tests = files.filter((f) => namesOf(f).some(isTest));
  const added = tests.reduce((sum, f) => sum + f.additions, 0);
  const removed = tests.reduce((sum, f) => sum + f.deletions, 0);
  if (removed > added) vote(2, `removes more test lines (${removed}) than it adds (${added})`);
  vote(2, 'moved out of the tests', tests.filter((f) => !isTest(f.path)).map((f) => f.previousPath));
  if (askedFor > 0) vote(Math.min(2, askedFor), 'asked for in the PR text');

  const reviews = Math.max(...votes.map((v) => v.reviews));
  return { reviews, refuse, reasons: votes.filter((v) => v.reviews === reviews).map((v) => v.why) };
}

// "Reviews: 2" on a line of its own in the PR text, the highest if there are several. 0 when nobody asked.
export function askedForIn(text) {
  return Math.max(0, ...[...(text || '').matchAll(/^[\s>*_-]*Reviews:[\s*_]*([0-2])\b/gim)].map((m) => Number(m[1])));
}

const runGh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

// Reads one PR of the repo in the current folder and judges it. Only GET calls.
export function tierOfPull(number, gh = runGh) {
  const pull = JSON.parse(gh(['api', `repos/{owner}/{repo}/pulls/${number}`]));
  const files = gh(['api', '--paginate', `repos/{owner}/{repo}/pulls/${number}/files?per_page=100`, '--jq',
    '.[] | {path: .filename, previousPath: .previous_filename, additions, deletions, patch: (if .filename == "package.json" then .patch else null end)}'])
    .split('\n').filter(Boolean).map((line) => JSON.parse(line));
  let flow = null;
  try {
    flow = JSON.parse(gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/.github/flow.json?ref=${encodeURIComponent(pull.base.ref)}`]));
  } catch (err) {
    if (!/HTTP 404/.test(err.stderr || '')) throw err;
  }
  const fork = pull.head.repo?.full_name !== pull.base.repo.full_name; // a deleted fork has no repo at all
  const tier = tierFor({ flow, files, fork, askedFor: askedForIn(pull.body), branch: pull.head.ref });
  if (files.length !== pull.changed_files) { // GitHub lists 3000 files at most
    tier.reviews = 2;
    tier.refuse.push(`GitHub listed ${files.length} of ${pull.changed_files} changed files`);
  }
  return tier;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const number = process.argv[2] || '';
  if (!/^[1-9]\d*$/.test(number)) {
    console.error('Usage: node scripts/review-tier.mjs <number of the pull request>');
    process.exit(2);
  }
  try {
    const { reviews, refuse, reasons } = tierOfPull(number);
    console.log(`${reviews} ${reviews === 1 ? 'review' : 'reviews'} for #${number}: ${reasons.join('; ')}${refuse.length ? `. REFUSED: ${refuse.join('; ')}` : ''}`);
  } catch (err) {
    console.error(`Could not read #${number}: ${String(err.stderr || err.message).trim()}`);
    process.exit(1);
  }
}
